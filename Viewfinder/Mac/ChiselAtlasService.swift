import AppKit
import Foundation

private final class ChiselAtlasRedirects: NSObject, URLSessionTaskDelegate {
    static let reads = AtlasReadPool(deadlineFile:URL.applicationSupportDirectory
        .appendingPathComponent("Film Scene Studio/Atlas-v1/retry-after.json"))
    private static let networks = (0..<4).map { _ in
        let config = URLSessionConfiguration.ephemeral
        config.httpShouldSetCookies = false
        config.httpCookieStorage = nil
        config.urlCredentialStorage = nil
        config.urlCache = nil
        return URLSession(configuration:config,delegate:ChiselAtlasRedirects(),delegateQueue:nil)
    }
    static var network:URLSession { networks[0] }
    @MainActor private static var next = 0

    // Rotate once per asset. Polling and status checks never advance the
    // cursor. Keep injected transports and the shared rate controller intact.
    @MainActor static func outputClient(_ client:AtlasPoseClient) -> AtlasPoseClient {
        guard client.network.delegate is ChiselAtlasRedirects else { return client }
        defer { next = (next + 1) % networks.count }
        return AtlasPoseClient(key:client.key,network:networks[next],reads:client.reads)
    }

    func urlSession(_ session: URLSession, task: URLSessionTask,
                    willPerformHTTPRedirection response: HTTPURLResponse, newRequest request: URLRequest,
                    completionHandler: @escaping (URLRequest?) -> Void) {
        completionHandler(nil)
    }
}

@MainActor
final class ChiselAtlasService {
    typealias Object = [String:Any]
    private let makeClient: () throws -> AtlasPoseClient
    private let pendingDirectory: URL?
    private let assets: ChiselAtlasAssets
    private var outstanding = Set<UUID>()
    private var runningSubmissions = Set<URL>()
    private var cancellationRequests = Set<UUID>()
    private enum Output {
        case file(String,URL?,RenderCamera.Lens? = nil)
        case inlinePNG(String)
        case logDepth(Double,Double,RenderCamera.Lens,URL?)
    }
    private var outputTypes = [UUID:[String:Output]]()
    private var completed = [UUID:Object]()
    private var asking = false
    private struct Transfer {
        let token:UUID
        let task:Task<AtlasDownload.Payload,Error>
        var awaitingConsumer:Bool
    }
    private var downloads = [UUID:[String:Transfer]]()
    private var prefetched = [UUID:[String:Result<String,Error>]]()
    private var polling = [UUID:Task<Operation,Error>]()

    func stopDownloads() {
        for tasks in downloads.values { for transfer in tasks.values { transfer.task.cancel() } }
        downloads.removeAll()
        prefetched.removeAll()
        for task in polling.values { task.cancel() }
    }

    private func source(_ asset:String, type:Output, row:CreditEntry, directory:URL?,
                        client:AtlasPoseClient) -> AtlasDownload? {
        let mime:String, url:URL?, lens:RenderCamera.Lens?, log:Bool
        switch type {
        case .inlinePNG: return nil
        case .file(let expected,let link,let camera): mime = expected; url = link; lens = camera; log = false
        case .logDepth(_,_,let camera,let link): mime = "image/png"; url = link; lens = camera; log = true
        }
        return AtlasDownload(client:client,asset:asset,url:url,directory:directory,expected:mime,
                             identity:row.chiselOperationSeal!,lens:lens,logarithmic:log)
    }

    private func download(_ asset:String, type:Output, row:CreditEntry, directory:URL?,
                          client:AtlasPoseClient, prefetch:Bool = false, verified:String? = nil) -> Task<AtlasDownload.Payload,Error>? {
        let id = row.id
        if let transfer = downloads[id]?[asset] {
            if !prefetch { downloads[id]?[asset]?.awaitingConsumer = false }
            return transfer.task
        }
        guard let source = source(asset,type:type,row:row,directory:directory,
                                  client:ChiselAtlasRedirects.outputClient(client)) else { return nil }
        let token = UUID()
        let task = Task {
            let result:Result<AtlasDownload.Payload,Error>
            do { result = .success(try await source.bytes(verified:verified)) }
            catch { result = .failure(error) }
            if let transfer = downloads[id]?[asset], transfer.token == token {
                // WebKit consumes serially. Preserve a failure for its first
                // consumer or just the verified tag, never the image buffer.
                if !Task.isCancelled && transfer.awaitingConsumer {
                    prefetched[id,default:[:]][asset] = result.map { $0.checkpoint }
                }
                downloads[id]?[asset] = nil
                if downloads[id]?.isEmpty == true { downloads[id] = nil }
            }
            return try result.get()
        }
        downloads[id,default:[:]][asset] = Transfer(token:token,task:task,awaitingConsumer:prefetch)
        return task
    }

    init(pendingDirectory: URL? = URL.applicationSupportDirectory.appendingPathComponent("Film Scene/Chisel-Atlas-v2"),
         assets: ChiselAtlasAssets? = nil,
         makeClient: @escaping () throws -> AtlasPoseClient = {
        try AtlasPoseClient(key:AtlasKeyStore.local.requiredKey(),network:ChiselAtlasRedirects.network,
                            reads:ChiselAtlasRedirects.reads)
    }) {
        self.pendingDirectory = pendingDirectory
        self.makeClient = makeClient
        self.assets = assets ?? .shared
    }

    struct Operation: Codable {
        struct Problem: Codable {
            struct Detail: Codable { let reason:String? }
            let code:Int?, message:String?, details:[Detail]?
        }
        struct Metadata: Codable {
            private enum CodingKeys: String, CodingKey { case state,task,progress }
            let state:String?, task:String?, progress:Double?

            init(from decoder: Decoder) throws {
                let values = try decoder.container(keyedBy:CodingKeys.self)
                state = try? values.decodeIfPresent(String.self,forKey:.state)
                task = try? values.decodeIfPresent(String.self,forKey:.task)
                progress = try? values.decodeIfPresent(Double.self,forKey:.progress)
            }
        }
        struct Asset: Codable {
            let assetId:String
            let link:AtlasOutputLink
            enum CodingKeys:String,CodingKey { case assetId }
            init(from decoder:Decoder) throws {
                let values = try decoder.container(keyedBy:CodingKeys.self)
                assetId = try values.decode(String.self,forKey:.assetId)
                link = try AtlasOutputLink(from:decoder)
            }
        }
        struct Frame: Codable {
            struct Image: Codable {
                let assetId:String?
                let base64:String?
                let link:AtlasOutputLink
                enum CodingKeys:String,CodingKey { case assetId,base64 }
                init(from decoder:Decoder) throws {
                    let values = try decoder.container(keyedBy:CodingKeys.self)
                    assetId = try values.decodeIfPresent(String.self,forKey:.assetId)
                    base64 = try values.decodeIfPresent(String.self,forKey:.base64)
                    link = try AtlasOutputLink(from:decoder)
                }
            }
            let imageAsset:Image?
            let centroidWorld:[Double]?
            let caption:String?
            let camera:RenderCamera?
            let maskAsset:Asset?
            let depth:Depth?
            struct Depth: Codable {
                let depthAsset:Asset?, confidenceAsset:Asset?, logDepthAsset:Asset?
                let zMin:Double?, zMax:Double?
            }
        }
        struct Result: Codable {
            let frames:[Frame]?
            let promptsUsed:[String]?, aspectRatio:String?
            let requestId:String?, promptUsed:String?, enhancedPrompt:String?
            let draftSplat:Asset?, refinedSplats:[String:Asset]?
        }
        let id:String, done:Bool
        let metadata:Metadata?, createdAtSecs:Int?, expiresAtSecs:Int?
        let error:Problem?
        let response:Result?
    }

    /// Testing supplies a local client and a confirmation callback. Production uses a native sheet.
    func handle(_ message:Object, project:ProjectDocument, session:SessionRecord, workspace:URL, ledger:CreditLedger,
                unified: Bool = false, current:() -> Bool, confirm:(ChiselAtlasRequest) async -> Bool,
                recover:(ChiselAtlasPending) async -> Bool = { _ in false }) async throws -> Object {
        guard current() else { throw CancellationError() }
        let scope = ChiselAtlasPending.scope(workspace)
        let folder = pendingDirectory.map { ChiselAtlasPending.folder($0,project:project.id,session:session.id,scope:scope) }
        let rows = ledger.records.values.filter { $0.projectID == project.id && $0.sessionID == session.id }
        if message["action"] as? String == "submit" {
            let req = try ChiselAtlasRequest(message,unified:unified)
            let cache = message["assetCache"] as? [String:String] ?? [:]
            guard !asking, ledger.records[req.id] == nil, outstanding.insert(req.id).inserted else {
                throw ProjectFileError("这次生成请求已在处理。请查看原任务。")
            }
            defer { outstanding.remove(req.id) }
            let signature = try ChiselAtlasPending.fingerprints(for:req)
            let pendingURL = folder.map { ChiselAtlasPending.location($0,task:req.kind.rawValue,signature:signature.family) }
            if let pendingURL, !runningSubmissions.insert(pendingURL).inserted {
                throw ProjectFileError("这次生成请求已在处理。请查看原任务。")
            }
            defer { if let pendingURL { runningSubmissions.remove(pendingURL) } }

            // A cleanup ticket can only veto recovery. It cannot authorize
            // a new submission or bypass an unresolved ledger entry.
            func checkNotSaved(_ row:CreditEntry) throws {
                if unified, let operation = row.operation,
                   (message["savedOperations"] as? [String])?.contains(operation) == true {
                    throw ProjectFileError("上次结果已保存，任务回执未能清理。请检查本机文件权限后重试，本次未提交。")
                }
            }
            let unsettled = rows.filter { $0.state == .submitted || $0.state == .uncertain }
            if unsettled.contains(where: {$0.chiselOrigin == nil}) {
                throw ProjectFileError("旧版 Atlas 任务尚待核对。请在 Atlas Developer 查看原任务再处理。")
            }
            let matches = unsettled.filter { $0.chiselOrigin?.scope == scope && $0.chiselOrigin?.family == signature.family }
            guard matches.count <= 1 else { throw Self.damagedRecovery }
            let unresolved = matches.first
            if let row = unresolved, let operation = row.operation {
                try checkNotSaved(row)
                guard row.chiselOrigin?.fingerprint == signature.exact else {
                    throw ProjectFileError("原任务的种子或输入不同。请从原迭代继续该任务。")
                }
                let client = try makeClient()
                try checkLink(row,operation:operation,scope:scope,client:client,ledger:ledger)
                var used: [String:String]?
                if let pendingURL, let saved = try? ChiselAtlasPending.read(pendingURL),
                   saved.id == row.id, (try? saved.seal(key:client.key)) == row.chiselOrigin?.seal {
                    used = saved.assetCache
                }
                return ["id":operation,"done":false,"assetCache":assets.delta(used,project:cache,recovering:true)]
            }

            if let pendingURL, let saved = try ChiselAtlasPending.read(pendingURL) {
                guard let row = rows.first(where: {$0.id == saved.id}), let origin = row.chiselOrigin,
                      origin.scope == scope, origin.family == signature.family,
                      saved.scope == scope, saved.family == signature.family, saved.task == req.kind.rawValue,
                      origin.fingerprint == saved.fingerprint, row.price == saved.price,
                      unresolved == nil || unresolved?.id == saved.id,
                      ledger.chiselReceiptMatchesDisk(row) else { throw Self.damagedRecovery }
                let client = try makeClient()
                guard try saved.seal(key:client.key) == origin.seal else { throw Self.damagedRecovery }
                try checkNotSaved(row)
                guard saved.fingerprint == signature.exact else {
                    let seed = saved.seed.map { "原任务种子为 \($0)。" } ?? ""
                    throw ProjectFileError("种子与原任务不同。"+seed+"请使用原种子恢复。")
                }
                if let operation = row.operation {
                    try checkLink(row,operation:operation,scope:scope,client:client,ledger:ledger)
                    return ["id":operation,"done":false,"assetCache":assets.delta(saved.assetCache,project:cache,recovering:true)]
                }
                // This duration is the operation history retention, not an idempotency guarantee.
                let age = Date().timeIntervalSince(saved.date)
                guard age >= 0, age < 30 * 24 * 60 * 60 else {
                    throw ProjectFileError("原 Atlas 回执待核对，已超过操作查询保留期。请先查看 Developer 用量。")
                }
                guard row.state == .submitted || row.state == .uncertain,
                      let body = try JSONSerialization.jsonObject(with:saved.body) as? Object else {
                    throw Self.damagedRecovery
                }
                asking = true
                let approved = await recover(saved)
                asking = false
                guard approved, current() else { throw ProjectFileError("已取消恢复原任务。") }
                guard ledger.chiselReceiptMatchesDisk(row),
                      let latest = try ChiselAtlasPending.read(pendingURL),
                      try latest.seal(key:client.key) == origin.seal else { throw Self.damagedRecovery }
                var result = try await submit(client,task:saved.task,body:body,id:saved.id,scope:scope,
                                              pendingURL:pendingURL,ledger:ledger)
                result["assetCache"] = assets.delta(saved.assetCache,project:cache,recovering:true)
                return result
            }
            if unresolved != nil { throw Self.damagedRecovery }

            asking = true
            let approved = await confirm(req)
            asking = false
            guard approved, current() else { throw ProjectFileError("已取消本次生成。") }
            let client = try makeClient()
            ledger.prepare(req.id,req.price,project,session)
            do {
                let resolved = try await assets.resolve(req.files,digests:signature.digests,project:cache,client:client)
                let body = try req.replacingAssets(resolved.ids)
                guard current() else { throw CancellationError() }
                let saved = ChiselAtlasPending(id:req.id,task:req.kind.rawValue,scope:scope,
                    family:signature.family,fingerprint:signature.exact,
                    body:try JSONSerialization.data(withJSONObject:body,options:.sortedKeys),price:req.price,date:Date(),
                    assetCache:resolved.used.isEmpty ? nil : resolved.used)
                if let pendingURL { try saved.write(pendingURL) }
                try ledger.freezeChisel(req.id,origin:.init(scope:scope,family:signature.family,
                    fingerprint:signature.exact,seal:try saved.seal(key:client.key)))
                var result = try await submit(client,task:req.kind.rawValue,body:body,id:req.id,scope:scope,
                                              pendingURL:pendingURL,ledger:ledger)
                result["assetCache"] = assets.delta(resolved.used,project:cache)
                return result
            } catch {
                ledger.interrupted(req.id,error)
                throw error
            }
        }
        guard let id = message["operation"] as? String, ChiselAtlasRequest.identifier(id),
              let row = rows.first(where: {$0.chiselOrigin?.scope == scope && $0.operation == id})
        else { throw ProjectFileError("只能读取原工程位置已确认提交的 Atlas 任务。") }
        let client = try makeClient()
        try checkLink(row,operation:id,scope:scope,client:client,ledger:ledger)
        let directory = folder?.appendingPathComponent("downloads-" + row.id.uuidString,isDirectory:true)
        switch message["action"] as? String {
        case "get", "wait":
            if let cached = completed[row.id] { return cached }
            let wait = message["action"] as? String == "wait"
            let token = UUID()
            let task = Task<Operation,Error> {
                if wait { return try await client.post("operations/" + id + ":wait",["timeoutSecs":30]) }
                return try await client.get("operations/" + id)
            }
            polling[token] = task
            defer { polling[token] = nil }
            let op = try await withTaskCancellationHandler { try await task.value } onCancel: { task.cancel() }
            guard op.id == id else { throw ProjectFileError("Atlas 返回了不同的任务编号。") }
            return try store(op,for:row.id,ledger:ledger)
        case "downloadStatus":
            return ["retryAfter":await client.reads.retryAfter]
        case "prepareOutputs":
            guard let list = message["assets"] as? [String], let types = outputTypes[row.id],
                  list.allSatisfy({ ChiselAtlasRequest.identifier($0) && types[$0] != nil })
            else { throw ProjectFileError("只能下载所选任务的生成结果。") }
            if directory != nil {
                for asset in list where prefetched[row.id]?[asset] == nil {
                    _ = download(asset,type:types[asset]!,row:row,directory:directory,client:client,prefetch:true)
                }
            }
            return ["done":true]
        case "release":
            guard completed[row.id]?["done"] as? Bool == true ||
                  [.success,.failed,.rejected].contains(row.state) else {
                throw ProjectFileError("Atlas 任务尚未结束，已保留恢复记录。")
            }
            if let folder, let origin = row.chiselOrigin {
                // The result is durable. A cache directory we cannot delete
                // must not turn a fresh submission into recovery of this job.
                try ChiselAtlasPending.remove(row.id,in:folder,family:origin.family)
                prefetched[row.id] = nil
                let tasks = downloads[row.id]?.map { $0.value.task } ?? []
                for task in tasks { task.cancel() }
                for task in tasks { _ = await task.result }
                if unified {
                    completed[row.id] = nil
                    outputTypes[row.id] = nil
                }
                if let directory {
                    do { try FileManager.default.removeItem(at:directory) }
                    catch let e as CocoaError where e.code == .fileNoSuchFile || e.code == .fileReadNoSuchFile {}
                }
            }
            return [:]
        case "output", "invalidateOutput":
            guard let asset = message["asset"] as? String, let type = outputTypes[row.id]?[asset],
                  ChiselAtlasRequest.identifier(asset) else { throw ProjectFileError("该素材不属于所选的生成结果。") }
            if message["action"] as? String == "invalidateOutput" {
                guard let checkpoint = message["checkpoint"] as? String, checkpoint.utf8.count == 64,
                      let source = source(asset,type:type,row:row,directory:directory,client:client)
                else { throw ChiselAtlasRequest.bad }
                try source.invalidate(checkpoint)
                return [:]
            }
            let previous = prefetched[row.id]?.removeValue(forKey:asset)
            if prefetched[row.id]?.isEmpty == true { prefetched[row.id] = nil }
            let verified = try previous?.get()
            let order = assets.begin()
            if case .inlinePNG(let encoded) = type {
                return ["bytes":encoded,"mime":"image/png","assetCache":[String:String]()]
            }
            guard let task = download(asset,type:type,row:row,directory:directory,client:client,verified:verified)
                else { throw ChiselAtlasRequest.bad }
            let payload = try await task.value
            let raw = payload.data, digest = payload.digest
            let bytes: Data, mime: String
            switch type {
            case .inlinePNG: throw ChiselAtlasRequest.bad
            case .file(let expected,_,_):
                bytes = raw
                mime = expected == "image/png" && bytes.starts(with:[255,216,255]) ? "image/jpeg" : expected
            case .logDepth(let near,let far,let lens,_):
                // Only the original PNG corresponds to the remote asset ID.
                let tmp = FileManager.default.temporaryDirectory.appendingPathComponent("Chisel-Atlas-" + UUID().uuidString)
                defer { try? FileManager.default.removeItem(at:tmp) }
                try raw.write(to:tmp)
                let linear = tmp.appendingPathExtension("exr")
                defer { try? FileManager.default.removeItem(at:linear) }
                try LinearDepth.decodeLog(tmp,near,far,lens,to:linear,noSurfaceAtZero:true)
                bytes = try Data(contentsOf:linear)
                mime = "image/x-exr"
            }
            guard !bytes.isEmpty else { throw ProjectFileError("Atlas 返回的素材为空。") }
            let cache = assets.output(asset,digest:digest,signer:ChiselAssetSigner(client.key),order:order)
            return ["bytes":bytes.base64EncodedString(),"mime":mime,"assetCache":cache,"checkpoint":payload.checkpoint]
        case "cancel":
            guard completed[row.id] == nil else { return ["status":"finished"] }
            guard cancellationRequests.insert(row.id).inserted else { return ["status":"requested"] }
            do {
                try await client.cancel(id,requestID:row.id)
            } catch {
                cancellationRequests.remove(row.id)
                throw error
            }
            ledger.interrupted(row.id)
            Task { await refreshCancelled(client,id:id,request:row.id,ledger:ledger) }
            return ["status":"requested"]
        default: throw ChiselAtlasRequest.bad
        }
    }

    private static let damagedRecovery = ProjectFileError("Atlas 恢复记录缺失、损坏或与原账本不符。请在 Developer 查看原任务。")

    private func checkLink(_ row: CreditEntry, operation: String, scope: String, client: AtlasPoseClient,
                           ledger: CreditLedger) throws {
        guard row.chiselOrigin?.scope == scope, ledger.chiselReceiptMatchesDisk(row),
              row.chiselOperationSeal == ChiselAtlasPending.operationSeal(scope:scope,request:row.id,operation:operation,key:client.key)
        else { throw Self.damagedRecovery }
    }

    private func submit(_ client: AtlasPoseClient, task: String, body: Object, id: UUID, scope: String,
                        pendingURL: URL?, ledger: CreditLedger) async throws -> Object {
        do {
            let op:Operation = try await client.post("tasks:" + task,body,idempotency:id.uuidString)
            guard ChiselAtlasRequest.identifier(op.id) else { throw URLError(.cannotParseResponse) }
            ledger.accepted(id,op.id,chiselSeal:ChiselAtlasPending.operationSeal(scope:scope,request:id,operation:op.id,key:client.key))
            _ = try store(op,for:id,ledger:ledger)
            return ["id":op.id,"done":false]
        } catch {
            if error is AtlasPoseClient.Rejected || error is AtlasPoseClient.TerminalError, let pendingURL {
                try? FileManager.default.removeItem(at:pendingURL)
            }
            ledger.interrupted(id,error)
            throw error
        }
    }

    private func refreshCancelled(_ client: AtlasPoseClient, id: String, request: UUID, ledger: CreditLedger) async {
        defer { cancellationRequests.remove(request) }
        do {
            while completed[request] == nil {
                let started = Date()
                let op: Operation = try await client.post("operations/" + id + ":wait",["timeoutSecs":30])
                guard op.id == id else { return }
                _ = try store(op,for:request,ledger:ledger)
                if op.done { return }
                if Date().timeIntervalSince(started) < 1 {
                    try await Task.sleep(for:.seconds(1))
                }
            }
        } catch { ledger.interrupted(request) }
    }

    private func store(_ op:Operation, for request:UUID, ledger:CreditLedger) throws -> Object {
        if let cached = completed[request] { return cached }
        let data = try JSONEncoder().encode(op)
        guard var object = try JSONSerialization.jsonObject(with:data) as? Object else { throw URLError(.cannotParseResponse) }
        if op.done {
            if op.error != nil {
                ledger.interrupted(request,AtlasPoseClient.TerminalError(errorDescription:"Atlas 任务未成功。"))
            } else if let res = op.response {
                var types = [String:Output]()
                var result = object["response"] as? Object ?? [:]
                let price = ledger.records[request]?.price
                if price?.task == .image || price?.task == .pose {
                    guard res.frames?.count == price?.quantity else {
                        throw ProjectFileError("Atlas 返回的帧数与请求不符，请继续读取原任务。")
                    }
                }
                if var frames = result["frames"] as? [Object] {
                    for (index,f) in (res.frames ?? []).enumerated() {
                        if ledger.records[request]?.price.task == .caption { continue }
                        guard let image = f.imageAsset else { throw URLError(.cannotParseResponse) }
                        if let id = image.assetId, ChiselAtlasRequest.identifier(id) {
                            types[id] = .file("image/png",image.link.url,f.camera?.intrinsics)
                            frames[index]["imageAsset"] = ["assetId":id]
                        } else if price?.task == .image, let base64 = image.base64,
                                  let encoded = base64.split(separator:",",maxSplits:1).last,
                                  let png = Data(base64Encoded:String(encoded)),
                                  AtlasDownload.validImage(png,expected:"image/png",allowJPEG:false) {
                            // Keep inline results behind the same output boundary as remote assets.
                            let id = "inline_\(request.uuidString)_\(index)"
                            types[id] = .inlinePNG(String(encoded))
                            frames[index]["imageAsset"] = ["assetId":id]
                        } else { throw URLError(.cannotParseResponse) }
                        if price?.task == .pose {
                            guard let camera = f.camera, f.depth != nil,
                                  camera.hasValidCalibration(for:[camera.intrinsics.width,camera.intrinsics.height]) else {
                                throw ProjectFileError("Atlas 估深结果缺少有效的深度或机位，请继续读取原任务。")
                            }
                        }
                        if let mask = f.maskAsset { types[mask.assetId] = .file("image/png",mask.link.url,f.camera?.intrinsics) }
                        if let d = f.depth {
                            if let linear = d.depthAsset {
                                types[linear.assetId] = .file("image/x-exr",linear.link.url,f.camera?.intrinsics)
                            } else if let log = d.logDepthAsset, let near = d.zMin, let far = d.zMax,
                                      let lens = f.camera?.intrinsics, near > 0, far >= near {
                                types[log.assetId] = .logDepth(near,far,lens,log.link.url)
                                // The workspace consumes linear EXR. Keep numeric calibration in the
                                // native conversion and expose the resulting resource as depthAsset.
                                var depth: Object = ["depthAsset":["assetId":log.assetId]]
                                if let confidence = d.confidenceAsset {
                                    depth["confidenceAsset"] = ["assetId":confidence.assetId]
                                }
                                frames[index]["depth"] = depth
                            } else {
                                throw ProjectFileError("Atlas 返回的深度缺少线性素材或有效的对数深度标定。")
                            }
                        }
                        if let c = f.depth?.confidenceAsset { types[c.assetId] = .file("image/png",c.link.url,f.camera?.intrinsics) }
                    }
                    result["frames"] = frames
                    object["response"] = result
                }
                if let draft = res.draftSplat { types[draft.assetId] = .file("application/octet-stream",draft.link.url) }
                for asset in res.refinedSplats?.values ?? [:].values {
                    types[asset.assetId] = .file("application/octet-stream",asset.link.url)
                }
                outputTypes[request] = types
                ledger.success(request)
            } else { throw ProjectFileError("Atlas 已结束任务，缺少结果。") }
            completed[request] = object
            // A terminal failure has no output to persist. Keeping its receipt in the
            // pending folder would permanently redirect identical submissions to it.
            if op.error != nil, let base = pendingDirectory, let row = ledger.records[request],
               let origin = row.chiselOrigin {
                try? ChiselAtlasPending.remove(request,in:ChiselAtlasPending.folder(base,project:row.projectID,
                                            session:row.sessionID,scope:origin.scope),family:origin.family)
            }
        }
        return object
    }

    static func confirmationAlert(_ req:ChiselAtlasRequest) -> NSAlert {
        let sheet = NSAlert()
        sheet.messageText = "提交" + req.price.title + "？"
        let size = req.files.values.reduce(Int64(0)) { $0 + Int64($1.data.count) }
        let total = CreditPrice.digits(req.price.total)
        let output = req.price.format.map { " · " + $0.rawValue } ?? ""
        sheet.informativeText = "预计 " + total + " Atlas Developer 积分（" + req.price.rateLabel + output + "）。\n"
          + req.kind.rawValue + " · " + String(req.frameCount) + " 个机位或帧。将向当前 Key 的 Atlas 项目提交机位、本次提示词及 "
          + String(req.files.count) + " 份素材（" + ByteCountFormatter.string(fromByteCount:size,countStyle:.file) + "）。实际费用以 Atlas 结算为准。"
        if req.kind == .atlasTextToImage {
            let ratio = req.body["aspectRatio"] as? String ?? ""
            sheet.informativeText = "将向当前 Key 的 Atlas 项目提交提示词，生成 \(req.frameCount) 张 \(ratio) 图片。"
                + "\n预计 \(total) Atlas Developer 积分（\(req.price.rateLabel)）。选图后估深另行确认。"
        } else if req.kind == .images2PosedRGBD {
            let volume = ByteCountFormatter.string(fromByteCount:size,countStyle:.file)
            sheet.informativeText = "将向当前 Key 的 Atlas 项目提交本批 \(req.frameCount) 张照片（\(volume)），估算深度和机位。"
                + "\n预计 \(total) Atlas Developer 积分（\(req.price.rateLabel)）。场景描述另行确认。"
        } else if req.kind == .atlasComposePrompt {
            sheet.informativeText = "本次将提交 " + String(req.frameCount) + " 张参考图和原始提示词。"
                + "\n预计 " + total + " Atlas Developer 积分，按一次增强请求计费。图片渲染另行确认。"
                + "\natlasComposePrompt · " + ByteCountFormatter.string(fromByteCount:size,countStyle:.file)
        }
        sheet.addButton(withTitle:"取消")
        sheet.addButton(withTitle:"确认提交 · " + total + " 积分")
        return sheet
    }

    static func recoveryAlert(_ pending: ChiselAtlasPending) -> NSAlert {
        let sheet = NSAlert()
        sheet.messageText = "恢复原任务？"
        let seed = pending.seed.map(String.init) ?? "未指定"
        let credits = CreditPrice.digits(pending.price.total)
        sheet.informativeText = "原报价 \(credits) Atlas Developer 积分（\(pending.price.rateLabel)）。种子 \(seed)。\n"
          + "将用原请求和原幂等键重试提交。Atlas 未公布幂等键保留时间，若原键已失效，可能产生新的费用。"
        sheet.addButton(withTitle:"取消")
        sheet.addButton(withTitle:"恢复原任务")
        return sheet
    }

    static func confirmRecovery(_ pending: ChiselAtlasPending, window: NSWindow) async -> Bool {
        guard window.attachedSheet == nil else { return false }
        return await presentConfirmation(recoveryAlert(pending),window:window)
    }

    static func confirm(_ req:ChiselAtlasRequest, window:NSWindow) async -> Bool {
        guard window.attachedSheet == nil else { return false }
        return await presentConfirmation(confirmationAlert(req),window:window)
    }

    private static func presentConfirmation(_ sheet: NSAlert, window: NSWindow) async -> Bool {
        await withCheckedContinuation { continuation in
            sheet.beginSheetModal(for:window) { continuation.resume(returning:$0 == .alertSecondButtonReturn) }
        }
    }
}
