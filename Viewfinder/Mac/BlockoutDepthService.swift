import Foundation
import ImageIO

@MainActor
final class BlockoutDepthService {
    typealias Object = [String:Any]
    private let makeClient: () throws -> AtlasPoseClient
    private static var active = Set<String>()
    private static let price = CreditPrice.quote(.pose) ?? .pose(true)

    init(makeClient: @escaping () throws -> AtlasPoseClient = { try AtlasKeyStore.local.poseClient() }) {
        self.makeClient = makeClient
    }

    func isReady(_ referenceID: String, storage: ProjectStorage) -> Bool {
        (try? BlockoutDepthCache(referenceID).load(storage)?.geometry) != nil
    }

    func cachedCamera(_ referenceID: String, storage: ProjectStorage) -> Object? {
        guard let geometry = try? BlockoutDepthCache(referenceID).load(storage)?.geometry,
              let data = try? JSONSerialization.jsonObject(with:geometry) as? Object else { return nil }
        return data["camera"] as? Object
    }

    func handle(path: String?, referenceID: String?, confirmPaid: Bool, asset: String?,
                storage: ProjectStorage, session: SessionRecord, ledger: CreditLedger,
                current: () -> Bool) async throws -> Object {
        func check() throws {
            try Task.checkCancellation()
            guard session.tool == .chisel, current() else {
                throw ProjectFileError("STALE_REVISION 请重新读取当前布景。")
            }
        }
        try check()
        if let asset, !["original","crop","depth","linear","raw"].contains(asset) {
            throw ProjectFileError("未知参考图资源。")
        }
        let input: Data?
        if let path {
            guard path.hasPrefix("/"), !path.contains("\0"),
                  try URL(fileURLWithPath:path).resourceValues(forKeys:[.isRegularFileKey]).isRegularFile == true
            else { throw ProjectFileError("请选择本机参考图文件。") }
            input = try Data(contentsOf:URL(fileURLWithPath:path))
        } else { input = nil }
        guard let id = input.map(BlockoutDepthCache.digest) ?? referenceID, referenceID == nil || id == referenceID
        else { throw ProjectFileError("缺少原图或原图已改变，请重新核对报价。") }
        let cache = try BlockoutDepthCache(id)
        let scope = "blockout-depth/\(storage.document.id.uuidString)/\(id)"
        var info: Object = ["referenceID":id, "ready":false, "estimatedCredits":0,
                            "task":"images2PosedRGBD", "caption":false, "version":1]
        guard Self.active.insert(scope).inserted else {
            info["status"] = "processing"
            return info
        }
        defer { Self.active.remove(scope) }
        let folder = FileManager.default.temporaryDirectory.appendingPathComponent(UUID().uuidString,isDirectory:true)
        try FileManager.default.createDirectory(at:folder,withIntermediateDirectories:true,attributes:[.posixPermissions:0o700])
        defer { try? FileManager.default.removeItem(at:folder) }

        let stored: BlockoutDepthCache.Contents?
        do { stored = try cache.load(storage) }
        catch {
            // A damaged output may only be restored from a verified, accepted
            // operation. Never let a validation failure become a fresh charge.
            guard let pending = try cache.load(storage,includeResult:false) else { throw error }
            stored = pending
        }
        let source: BlockoutDepthCache.Contents
        if let stored { source = stored }
        else {
            guard let input else { throw ProjectFileError("该工程没有这张参考图，请重新提供原图路径。") }
            source = try await Task.detached(priority:.userInitiated) {
                try cache.prepare(SinglePhoto(name:"original",data:input),in:folder)
            }.value
        }
        try check()
        let request = source.request, token = request.requestID
        info["crop"] = request.crop
        func result(_ contents: BlockoutDepthCache.Contents, cached: Bool) throws -> Object {
            guard let geometry = contents.geometry,
                  let values = try JSONSerialization.jsonObject(with:geometry) as? Object else { throw BlockoutDepthCache.damaged }
            var reply = info.merging(values) { _, new in new }
            reply["status"] = "ready"
            reply["ready"] = true
            reply["cached"] = cached
            reply["depthEncoding"] = "Camera Z (m), top-down Float32 LE, 0 invalid. Pixel centres at (x+0.5, y+0.5)."
            reply["depthPreview"] = "PNG, near white, far dark, invalid black, log p05…p95"
            reply["world"] = "RUB, Y up, camera looks along local -Z. Monocular scale is estimated."
            if let asset { reply.merge(try contents.asset(asset,workspace:storage.workspace)) { _,new in new } }
            return reply
        }
        if source.geometry != nil { return try result(source,cached:true) }

        let previous = ledger.records[token]
        let price = Self.price
        if stored == nil {
            if let geometry = try await reuseViewfinder(source,storage:storage,folder:folder) {
                try check()
                try cache.saveResult(geometry,in:folder,storage:storage,request:request,newInput:source)
                guard let output = try cache.load(storage) else { throw BlockoutDepthCache.damaged }
                info["reusedViewfinder"] = true
                return try result(output,cached:true)
            }
            guard !ledger.entries.contains(where: {
                $0.chiselOrigin?.scope == scope && $0.state != .rejected && $0.state != .unsent
            }) else { throw BlockoutDepthCache.damaged }
            info["estimatedCredits"] = price.total
            guard confirmPaid else {
                info["status"] = "needsConfirmation"
                if let asset, asset == "original" || asset == "crop" {
                    info.merge(try source.asset(asset,workspace:storage.workspace)) { _,new in new }
                }
                return info
            }
        } else if previous?.operation == nil {
            info["status"] = "uncertain"
            info["requestID"] = token.uuidString
            info["message"] = "缺少可核对的 Atlas 操作编号。请在 Developer 核对原请求，已停止重复提交。"
            return info
        }

        guard !storage.isReadOnly else { throw ProjectFileError("请先保存可编辑工程副本。",isReadOnly:true) }
        let client = try makeClient()
        let operation: String
        var immediate: AtlasPoseClient.Frame?
        if let previous, let known = previous.operation {
            guard previous.projectID == storage.document.id, previous.chiselOrigin?.scope == scope,
                  previous.chiselOrigin?.fingerprint == request.cropDigest, ledger.chiselReceiptMatchesDisk(previous),
                  ChiselAtlasRequest.identifier(known),
                  previous.chiselOperationSeal == ChiselAtlasPending.operationSeal(scope:scope,request:token,
                                                                                   operation:known,key:client.key)
            else { throw BlockoutDepthCache.damaged }
            operation = known
        } else {
            guard stored == nil, confirmPaid else { throw BlockoutDepthCache.damaged }
            try check()
            let upload = try await client.upload(folder.appendingPathComponent("crop.png"),requestID:token)
            guard ChiselAtlasRequest.identifier(upload) else { throw URLError(.cannotParseResponse) }
            try check()
            try cache.saveInput(source,in:folder,storage:storage)
            ledger.prepare(token,price,storage.document,session)
            do {
                let seal = ChiselAtlasPending.operationSeal(scope:scope,request:token,operation:upload,key:client.key)
                try ledger.freezeChisel(token,origin:.init(scope:scope,family:id,fingerprint:request.cropDigest,seal:seal))
                let op = try await client.submit(asset:upload,format:request.format,requestID:token)
                guard ChiselAtlasRequest.identifier(op.id) else { throw URLError(.cannotParseResponse) }
                operation = op.id
                ledger.accepted(token,op.id,chiselSeal:ChiselAtlasPending.operationSeal(scope:scope,
                                                  request:token,operation:op.id,key:client.key))
                if op.done, op.error != nil { throw AtlasPoseClient.TerminalError(errorDescription:"Atlas 单图估深失败。") }
                if op.done, let frames = op.response?.frames, frames.count == 1 { immediate = frames[0] }
            } catch {
                ledger.interrupted(token,error)
                // Only a definite rejection or failed local freeze permits another quote.
                if error is AtlasPoseClient.Rejected || ledger.records[token]?.state == .unsent {
                    try storage.save(storage.document,removingAssets:BlockoutDepthCache.inputs.map { cache.prefix+$0 })
                }
                throw error
            }
        }

        do {
            let frame: AtlasPoseClient.Frame
            if let immediate { frame = immediate }
            else { frame = try await client.frame(for:operation) }
            ledger.success(token)
            guard frame.camera.hasValidCalibration(for:request.format.pixels),
                  ChiselAtlasRequest.identifier(frame.depth.depthAsset.assetId)
            else { throw ProjectFileError("Atlas 缺少有效深度或机位与裁切不匹配。") }
            try await client.download(frame.depth.depthAsset,to:folder.appendingPathComponent("linear.exr"))
            let geometry = try await BlockoutDepthGeometry.make(frame.camera,format:request.format,folder:folder)
            try check()
            try cache.saveResult(geometry,in:folder,storage:storage,request:request)
            guard let output = try cache.load(storage) else { throw BlockoutDepthCache.damaged }
            return try result(output,cached:false)
        } catch {
            ledger.interrupted(token,error)
            throw error
        }
    }

    private func reuseViewfinder(_ source: BlockoutDepthCache.Contents, storage: ProjectStorage,
                                 folder: URL) async throws -> BlockoutDepthGeometry? {
        let format = source.request.format
        for session in storage.document.sessions where session.tool == .viewfinder {
            let prefix = ProjectStorage.sessionPrefix(session.id)
            for entry in (try? storage.sessionEntries(session)) ?? [] {
                // The first single upload stores its crop in the intake job.
                // Later appends and multi-image imports store it on the entry.
                let first = session.viewfinderStart?.poseJob
                let initial = first.flatMap { entry.image.hasPrefix("references/\($0.requestID.uuidString)/") ? $0.crop : nil }
                guard entry.source != "generated", entry.camera.hasValidCalibration(for:format.pixels),
                      let crop = initial ?? (entry.source == "upload" ? entry.crop : nil),
                      let linear = entry.linear,
                      let url = try? storage.resource(prefix + crop), let bytes = try? Data(contentsOf:url),
                      bytes == source.crop || Self.equalPixels(bytes,source.crop,format:format),
                      let exr = try? storage.resource(prefix + linear), let data = try? Data(contentsOf:exr)
                else { continue }
                try Task.checkCancellation()
                try data.write(to:folder.appendingPathComponent("linear.exr"),options:.atomic)
                if let geometry = try? await BlockoutDepthGeometry.make(entry.camera,format:format,folder:folder) {
                    return geometry
                }
            }
        }
        return nil
    }

    // ImageIO may change a PNG's ancillary chunks between macOS versions.
    private static func equalPixels(_ a: Data, _ b: Data, format: WorkFormat) -> Bool {
        func rgba(_ data: Data) -> Data? {
            guard let source = CGImageSourceCreateWithData(data as CFData,nil),
                  CGImageSourceGetType(source) as String? == "public.png",
                  let image = CGImageSourceCreateImageAtIndex(source,0,nil),
                  [image.width,image.height] == format.pixels,
                  let ctx = CGContext(data:nil,width:image.width,height:image.height,bitsPerComponent:8,
                                      bytesPerRow:image.width*4,space:CGColorSpace(name:CGColorSpace.sRGB)!,
                                      bitmapInfo:CGImageAlphaInfo.premultipliedLast.rawValue) else { return nil }
            ctx.draw(image,in:CGRect(x:0,y:0,width:image.width,height:image.height))
            guard let pointer = ctx.data else { return nil }
            return Data(bytes:pointer,count:image.height*image.width*4)
        }
        guard let first = rgba(a) else { return false }
        return first == rgba(b)
    }
}
