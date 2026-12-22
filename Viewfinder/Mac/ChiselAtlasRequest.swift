import Foundation

struct ChiselImageApproval {
    let id: UUID
    let credits: Int

    static func consume(_ pending: inout Self?, for request: ChiselAtlasRequest) -> Bool {
        guard let approval = pending, approval.id == request.id else { return false }
        pending = nil
        return request.kind == .atlasChisel && request.price.total <= approval.credits
    }
}

/// Only these task schemas cross from the bundled Chisel page into the native Atlas client.
/// Asset IDs here are local attachments. The native client replaces them after confirmation.
struct ChiselAtlasRequest {
    typealias Object = [String:Any]
    enum Kind: String {
        case atlasChisel, atlasGenerate, posedImages2Splats, atlasComposePrompt
        case atlasTextToImage, images2PosedRGBD
    }
    struct Attachment { let data: Data, ext: String }
    let kind: Kind
    let body: Object
    let files: [String:Attachment]
    let price: CreditPrice
    let frameCount: Int
    let id: UUID

    private enum FrameInput { case chisel, chiselContext, rgbd }

    static let bad = ProjectFileError("Chisel 任务输入无效。请检查提示词、机位、图像和深度。")
    static func identifier(_ value: String) -> Bool {
        !value.isEmpty && value.utf8.allSatisfy { (48...57).contains($0) || (65...90).contains($0) ||
            (97...122).contains($0) || $0 == 45 || $0 == 95 }
    }
    static func keys(_ object: Object, _ allowed: Set<String>) throws {
        guard Set(object.keys).isSubset(of: allowed) else { throw bad }
    }
    static func boolean(_ value: Any?) throws -> Bool? {
        guard let value else { return nil }
        guard let n = value as? NSNumber, CFGetTypeID(n) == CFBooleanGetTypeID() else { throw bad }
        return n.boolValue
    }

    init(_ message:Object, unified: Bool = false) throws {
        guard let name = message["task"] as? String, let kind = Kind(rawValue:name),
              let rawId = message["requestId"] as? String, let id = UUID(uuidString:rawId),
              let body = message["body"] as? Object, let rawFiles = message["files"] as? [String:Object] else { throw Self.bad }
        self.kind = kind
        self.id = id
        var attachments = [String:Attachment]()
        var referenced = Set<String>()
        var maskKeys = Set<String>()
        var requiredFormats = [String:Set<String>]()
        func asset(_ ref:Any?, format:String? = nil) throws {
            guard let ref = ref as? Object, ref.count == 1, let key = ref["assetId"] as? String,
                  key.hasPrefix("asset_"), Self.identifier(key), rawFiles[key] != nil else { throw Self.bad }
            referenced.insert(key)
            if let format { requiredFormats[key,default:[]].insert(format) }
        }
        func lens(_ value:Any?, sizes:[[Int]]?) throws -> RenderCamera {
            guard let value = value as? Object else { throw Self.bad }
            try Self.keys(value, ["intrinsics","extrinsics"])
            guard let k = value["intrinsics"] as? Object, let pose = value["extrinsics"] as? Object else { throw Self.bad }
            try Self.keys(k, ["width","height","fx","fy","cx","cy"])
            try Self.keys(pose, ["position","quaternion","coordinateSystem"])
            let camera = try JSONDecoder().decode(RenderCamera.self, from:JSONSerialization.data(withJSONObject:value))
            let size = [camera.intrinsics.width,camera.intrinsics.height]
            guard camera.hasValidCalibration(for:size), size.allSatisfy({$0 > 0}),
                  sizes?.contains(size) ?? true else { throw Self.bad }
            return camera
        }
        let grids = [[1280,720],[720,1280],[960,720],[528,704]]
        func frame(_ row:Object, input:FrameInput, sizes:[[Int]]?) throws -> RenderCamera {
            let camera = try lens(row["camera"], sizes:sizes)
            if input == .chiselContext {
                try Self.keys(row, ["camera","imageAsset"])
                try asset(row["imageAsset"])
                return camera
            }
            try Self.keys(row, ["camera","imageAsset","depth","maskAsset"])
            if input == .rgbd || row["imageAsset"] != nil { try asset(row["imageAsset"]) }
            if unified && input == .chisel {
                for ref in [row["maskAsset"],(row["depth"] as? Object)?["maskAsset"]] {
                    if let key=(ref as? Object)?["assetId"] as? String {maskKeys.insert(key)}
                }
            }
            if let mask = row["maskAsset"] { try asset(mask) }
            if let d = row["depth"] as? Object {
                try Self.keys(d, input == .chisel ? ["depthAsset","logDepthAsset","zMin","zMax","maskAsset"]
                                               : ["depthAsset","confidenceAsset"])
                if let linear = d["depthAsset"] {
                    guard d["logDepthAsset"] == nil, d["zMin"] == nil, d["zMax"] == nil else { throw Self.bad }
                    try asset(linear,format:"exr")
                } else {
                    guard input == .chisel, let near = d["zMin"] as? Double, let far = d["zMax"] as? Double,
                          near.isFinite, far.isFinite, near > 0, far >= near else { throw Self.bad }
                    try asset(d["logDepthAsset"],format:"png")
                }
                if input == .chisel && row["maskAsset"] != nil && d["maskAsset"] != nil && row["imageAsset"] == nil {
                    throw Self.bad
                }
                for key in ["maskAsset","confidenceAsset"] where d[key] != nil { try asset(d[key]) }
            } else if input == .rgbd || row["depth"] != nil || (row["maskAsset"] != nil && row["imageAsset"] == nil) {
                throw Self.bad
            }
            return camera
        }

        func size(_ camera:RenderCamera) -> [Int] {
            [camera.intrinsics.width,camera.intrinsics.height]
        }

        let returnDepth = try Self.boolean(body["returnDepth"]) ?? false
        _ = try Self.boolean(body["enhancePrompt"])
        if let text = body["prompt"], !(text is String) { throw Self.bad }
        if let params = body["modelParameters"] {
            guard let params = params as? Object else { throw Self.bad }
            try Self.keys(params, kind == .atlasGenerate ? ["seed","numSteps"] : ["seed"])
            for value in params.values {
                guard let n = value as? NSNumber, CFGetTypeID(n) != CFBooleanGetTypeID(),
                      n.doubleValue.isFinite, n.doubleValue == n.doubleValue.rounded() else { throw Self.bad }
            }
        }
        let renderKeys:Set<String> = ["contextFrames","enhancePrompt","prompt","returnDepth","modelParameters"]
        switch kind {
        case .atlasTextToImage:
            try Self.keys(body, ["prompt","aspectRatio","numSamples"])
            guard unified, let prompt = body["prompt"] as? String,
                  !prompt.trimmingCharacters(in:.whitespacesAndNewlines).isEmpty,
                  let aspect = body["aspectRatio"] as? String, WorkFormat(rawValue:aspect) != nil,
                  let number = body["numSamples"] as? NSNumber, CFGetTypeID(number) != CFBooleanGetTypeID(),
                  let count = body["numSamples"] as? Int, TextImageStart.Request.counts.contains(count),
                  let quote = CreditPrice.quote(.image,count:count,output:.rgb) else { throw Self.bad }
            frameCount = count
            price = quote
        case .images2PosedRGBD:
            try Self.keys(body, ["frames","canonicalizeToFirstFrame","targetResolution"])
            guard unified, let frames = body["frames"] as? [Object], (1...64).contains(frames.count),
                  try Self.boolean(body["canonicalizeToFirstFrame"]) == false,
                  let size = body["targetResolution"] as? [Int], grids.contains(size),
                  let quote = CreditPrice.quote(.pose,count:frames.count) else { throw Self.bad }
            for row in frames {
                try Self.keys(row, ["imageAsset"])
                try asset(row["imageAsset"])
            }
            frameCount = frames.count
            price = quote
        case .atlasComposePrompt:
            try Self.keys(body, ["frames", "prompt"])
            guard let frames = body["frames"] as? [Object],
                  GenerationState.captionIssue(frames.count) == nil else { throw Self.bad }
            for row in frames {
                try Self.keys(row, ["imageAsset"])
                try asset(row["imageAsset"], format:"png")
            }
            frameCount = frames.count
            price = CreditPrice.quote(.caption)!
        case .atlasChisel:
            try Self.keys(body,renderKeys.union(["targetFrames","voxelSize","voxelGridOrientation","styleReferenceImageAsset"]))
            guard let prompt = body["prompt"] as? String, !prompt.trimmingCharacters(in:.whitespacesAndNewlines).isEmpty,
                  let targets = body["targetFrames"] as? [Object], (1...1440).contains(targets.count) else { throw Self.bad }
            let cameras = try targets.map { try frame($0,input:.chisel,sizes:[[1280,720]]) }
            let fields: [(Object) -> Bool] = [
                { $0["depth"] != nil }, { $0["imageAsset"] != nil }, { $0["maskAsset"] != nil },
                { ($0["depth"] as? Object)?["maskAsset"] != nil }
            ]
            guard let first = targets.first,
                  fields.allSatisfy({ field in targets.allSatisfy { field($0) == field(first) } }) else { throw Self.bad }
            if returnDepth {
                guard (2...256).contains(cameras.count),
                      cameras.dropFirst().contains(where: {$0.extrinsics.position != cameras[0].extrinsics.position}) else { throw Self.bad }
            }
            if let style = body["styleReferenceImageAsset"] { try asset(style) }
            if let voxel = body["voxelSize"] {
                guard let size = voxel as? Double, size.isFinite, size >= 0 else { throw Self.bad }
            }
            if let orientation = body["voxelGridOrientation"] {
                guard let name = orientation as? String, ["world","gauge"].contains(name) else { throw Self.bad }
            }
            let context = body["contextFrames"] as? [Object] ?? []
            if body["contextFrames"] != nil && !(body["contextFrames"] is [Object]) { throw Self.bad }
            for f in context { _ = try frame(f,input:.chiselContext,sizes:nil) }
            let targetsCost = first["depth"] != nil || first["imageAsset"] != nil ? 4 : 1
            guard targets.count * targetsCost + context.count <= 128 else {
                throw ProjectFileError("公开 Atlas Chisel 单次最多处理 128 个视图单位。带深度或图片的目标每帧占 4 个，参考图和纯机位目标各占 1 个。")
            }
            frameCount = targets.count
            price = CreditPrice.quote(.chisel,count:targets.count,output:returnDepth ? .rgbd : .rgb)!
        case .atlasGenerate:
            try Self.keys(body,renderKeys.union(["targetCameras"]))
            guard let targets = body["targetCameras"] as? [Object], !targets.isEmpty,
                  let context = body["contextFrames"] as? [Object], !context.isEmpty else { throw Self.bad }
            let targetCameras = try targets.map { try lens($0,sizes:grids) }
            let contextCameras = try context.map { try frame($0,input:.rgbd,sizes:nil) }
            let targetSize = size(targetCameras[0]), contextSize = size(contextCameras[0])
            guard targetCameras.allSatisfy({size($0) == targetSize}),
                  contextCameras.allSatisfy({size($0) == contextSize}) else { throw Self.bad }
            if unified, let format = WorkFormat.allCases.first(where: { $0.pixels == targetSize }) {
                try ProjectStorage.validateGeneration(context:contextCameras,targets:targetCameras,
                                                      format:format,returnDepth:returnDepth)
            } else if returnDepth {
                let centers = Set((targetCameras + contextCameras).map { $0.extrinsics.position })
                guard centers.count > 1 else { throw ProjectFileError("返回深度需要不同位置的机位。") }
                if targetSize == [720,1280] || context.count > 11 || targets.count > 32 {
                    guard Double(contextSize[0]) / Double(contextSize[1]) == Double(targetSize[0]) / Double(targetSize[1]),
                          targetCameras.allSatisfy({
                              let k = $0.intrinsics
                              return abs(k.cx / Double(k.width) - 0.5) <= 0.05 &&
                                  abs(k.cy / Double(k.height) - 0.5) <= 0.05
                          }) else { throw ProjectFileError("此深度视频需要同画幅参考图，目标主点须在中心 5% 内。") }
                }
            }
            frameCount = targets.count
            if unified, let quote = CreditPrice.quote(.render,count:targets.count,output:returnDepth ? .rgbd : .rgb) {
                price = quote
            } else {
                price = .video(targets.count,returnDepth:returnDepth)
            }
        case .posedImages2Splats:
            try Self.keys(body,["posedFrames","refine","prompt","enhancePrompt","regionOfInterest"])
            if let roi = body["regionOfInterest"] {
                guard unified, let region = roi as? Object, let pose = region["frame"] as? Object else { throw Self.bad }
                try Self.keys(region, ["frame","halfExtents"])
                try Self.keys(pose, ["position","quaternion","coordinateSystem"])
                let decoded = try JSONDecoder().decode(SplatRegion.self,from:JSONSerialization.data(withJSONObject:region))
                guard decoded.valid, decoded.frame.coordinateSystem == "rub" else { throw Self.bad }
            }
            guard let refine = try Self.boolean(body["refine"]), let frames = body["posedFrames"] as? [Object],
                  (2...(refine ? 512 : 32)).contains(frames.count) else { throw Self.bad }
            var sizes = Set<[Int]>()
            for f in frames {
                let camera = try frame(f,input:.rgbd,sizes:grids)
                sizes.insert([camera.intrinsics.width,camera.intrinsics.height])
            }
            guard sizes.count == 1 else { throw Self.bad }
            frameCount = frames.count
            price = .splat(refine ? .refined : .draft)
        }
        guard Set(rawFiles.keys) == referenced else { throw Self.bad }
        for (key,file) in rawFiles {
            guard let encoded = file["bytes"] as? String, let bytes = Data(base64Encoded:encoded), !bytes.isEmpty else { throw Self.bad }
            let prefix = Array(bytes.prefix(12))
            let ext:String
            if prefix.starts(with:[137,80,78,71,13,10,26,10]) { ext = "png" }
            else if prefix.starts(with:[255,216,255]) { ext = "jpg" }
            else if prefix.starts(with:[118,47,49,1]) { ext = "exr" }
            else if prefix.starts(with:Array("RIFF".utf8)), prefix.suffix(4).elementsEqual("WEBP".utf8) { ext = "webp" }
            else { throw ProjectFileError("Atlas 输入须为 PNG、JPEG、WebP 或线性 EXR。") }
            if maskKeys.contains(key) {
                // IHDR dimensions 1280 x 720, 8-bit grayscale, no alpha.
                guard ext=="png",bytes.count>32,
                      bytes[12..<26].elementsEqual([73,72,68,82,0,0,5,0,0,0,2,208,8,0]) else {
                    throw ProjectFileError("遮罩需要 1280 × 720 的 8 位单通道灰度 PNG，已停止提交。")
                }
            }
            if kind == .images2PosedRGBD && ext != "png" && ext != "jpg" {
                throw ProjectFileError("照片估深需要 PNG 或 JPEG。")
            }
            guard requiredFormats[key]?.allSatisfy({$0 == ext}) ?? true else {
                throw ProjectFileError("深度编码与请求字段不一致，请检查线性 EXR 或对数 PNG。")
            }
            attachments[key] = .init(data:bytes,ext:ext)
        }
        files = attachments
        self.body = body
    }

    func replacingAssets(_ ids:[String:String]) throws -> Object {
        func visit(_ value:Any) throws -> Any {
            if let object = value as? Object {
                if let local = object["assetId"] as? String {
                    guard let remote = ids[local] else { throw Self.bad }
                    return ["assetId":remote]
                }
                return try object.mapValues(visit)
            }
            if let array = value as? [Any] { return try array.map(visit) }
            return value
        }
        return try body.mapValues(visit)
    }
}
