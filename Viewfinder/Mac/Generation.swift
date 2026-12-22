import Foundation
import CryptoKit
import ImageIO

typealias RenderCamera = ReferenceFrames.Entry.Camera

struct GenerationState: Codable, Equatable {
    var seed = 42, locked = false, enhance = true
    var revision = UUID()
    var captionInputs: [String]?
    var initialCaption = false
    var caption: Job?
    var batch: Job?
    var waiting = [Target]()
    // Optional fields keep archives made before staging readable.
    var staged: [Target]?
    var queued: [Job]?
    var drafts: [Target] { staged ?? [] }
    var upcoming: [Target] { waiting + (queued ?? []).flatMap(\.active) }
    var pendingTargets: [Target] { (batch?.active ?? []) + upcoming + drafts }
    var count: Int { pendingTargets.count }
    var projected: Int { count - (batch?.failure == nil ? 0 : batch?.active.count ?? 0) }
    var quote: CreditPrice { .render(max(1,drafts.count)) }

    struct Meter {
        let enabled, pending: Int
        var ready: Bool { enabled >= 12 }
        var expected: Bool { !ready && enabled + pending >= 12 }
        func breathes(reduced: Bool) -> Bool { expected && !reduced }
    }

    static func captionIssue(_ count: Int) -> String? {
        if count == 0 { return "请先显示一张参考照片。" }
        if count > 32 { return "本次生成描述启用了 \(count) 张照片。请将本次参考集调整到 1–32 张后再生成描述。" }
        return nil
    }

    struct Target: Codable, Identifiable, Equatable {
        var id = UUID()
        let camera: RenderCamera
        let prompt: String, revision: UUID
        let seed: Int, enhance: Bool
    }

    struct Job: Codable, Identifiable, Equatable {
        var id = UUID()
        var targets = [Target]()
        var removed = Set<UUID>()
        var active: [Target] { targets.filter { !removed.contains($0.id) } }
        var captioning: Bool { targets.isEmpty }
        var inputs: [String]?
        var body: Data?
        var operation: String?
        var failure: String?
        var terminal = false
        var started = Date()
        var revision: UUID?
        var enhanced = false
        var multiIntakeCaption: Bool?
        var references: [ReferenceFrames.Entry]?
        var savedCaption: String?
    }
}

extension RenderCamera {
    func matches(_ other: Self) -> Bool {
        let k = intrinsics, m = other.intrinsics
        let a = extrinsics, b = other.extrinsics
        guard k.width == m.width, k.height == m.height, a.position.count == 3, a.quaternion.count == 4,
              b.position.count == 3, b.quaternion.count == 4 else { return false }
        let dot = zip(a.quaternion,b.quaternion).reduce(0.0) { $0 + $1.0 * $1.1 }
        return abs(abs(dot)-1) < 1e-6 &&
            zip(a.position,b.position).allSatisfy { abs($0-$1) < 1e-5 } &&
            zip([k.fx,k.fy,k.cx,k.cy],[m.fx,m.fy,m.cx,m.cy]).allSatisfy { abs($0-$1) < 1e-3 }
    }

    func isVideoResult(for target: Self) -> Bool {
        hasValidCalibration(for: [target.intrinsics.width, target.intrinsics.height])
    }

    func hasValidCalibration(for pixels: [Int]) -> Bool {
        let k = intrinsics, pose = extrinsics
        return [k.width, k.height] == pixels &&
            [k.fx,k.fy,k.cx,k.cy].allSatisfy(\.isFinite) && k.fx > 0 && k.fy > 0 &&
            pose.position.count == 3 && pose.position.allSatisfy(\.isFinite) &&
            pose.quaternion.count == 4 && abs(pose.quaternion.reduce(0) { $0+$1*$1 }-1) < 1e-5 &&
            (pose.coordinateSystem?.lowercased() ?? "rub") == "rub"
    }

}

// Atlas Generate → Explore generation settings (https://docs.atlas.worldlabs.ai/atlas-generate).
// The service chooses up to 16 evenly spaced keyframes. The widest step spans
// the largest gap between them. Projected views are used only on the short route.
struct RenderBudget {
    let widest, limit: Int
    let separateDepth: Bool

    init(context: Int, targets: Int, format: WorkFormat) {
        let projected = context <= 16 && targets <= 32 && format != .tall
        let keys = min(16, targets)
        let gap = keys > 1 ? (targets - 2) / (keys - 1) : 0
        widest = context + (projected ? targets : 0) + keys - 1 + gap
        limit = projected ? 79 : 127
        separateDepth = !projected || context > 11
    }
}

extension ProjectStorage {
    func enabled(_ session: SessionRecord, includingSoloOverrides: Bool = true) throws -> [ReferenceFrames.Entry] {
        let media = includingSoloOverrides ? session.viewfinderMedia : session.archivedViewfinderMedia
        let hidden = Set(media?.hiddenFrames ?? [])
        let entries = try sessionEntries(session)
        let order = session.sceneHierarchy?.photoOrder(entries) ?? Array(entries.indices)
        return order.compactMap { hidden.contains($0) ? nil : entries[$0] }
    }

    func importedIDs(_ session: SessionRecord, includingSoloOverrides: Bool = true) throws -> [String] {
        Self.importedIDs(session,entries:try enabled(session,includingSoloOverrides:includingSoloOverrides))
    }

    static func importedIDs(_ s: SessionRecord, entries: [ReferenceFrames.Entry]) -> [String] {
        let first = s.viewfinderStart?.poseJob
        if s.usesStartPage {
            if let first { return [first.crop] }
            if let multi = s.viewfinderStart?.multiJob { return multi.inputs.map(\.crop) }
        }
        return entries.filter { $0.source != "generated" }.map { entry in
            if let first, entry.image.hasPrefix("references/\(first.requestID.uuidString)/") { return first.crop }
            if let multi = s.viewfinderStart?.multiJob, entry.operationID == multi.operationID, let crop = entry.crop {
                return crop
            }
            return entry.image
        }
    }

    func captionEntries(_ session: SessionRecord) throws -> [ReferenceFrames.Entry] {
        let entries = try enabled(session)
        if let issue = GenerationState.captionIssue(entries.count) { throw ProjectFileError(issue) }
        return entries
    }

    func validate(_ s: SessionRecord, targets: [RenderCamera], frozen: [ReferenceFrames.Entry]? = nil, returnDepth: Bool = true) throws -> [ReferenceFrames.Entry] {
        let entries = try frozen ?? enabled(s)
        guard let first = entries.first else { throw ProjectFileError("请先添加或显示至少一张参考照片。") }
        let k = first.camera.intrinsics
        guard entries.allSatisfy({ $0.camera.intrinsics.width == k.width && $0.camera.intrinsics.height == k.height }) else {
            throw ProjectFileError("请停用分辨率不一致的参考帧。")
        }
        guard let camera = targets.first else { throw ProjectFileError("缺少目标机位。") }
        let lens = camera.intrinsics
        guard let format = WorkFormat.allCases.first(where: { $0.pixels == [lens.width,lens.height] }),
              targets.allSatisfy({ [$0.intrinsics.width,$0.intrinsics.height] == format.pixels }) else {
            throw ProjectFileError("本次渲染的目标机位须使用同一档 Atlas 输出分辨率。")
        }
        try Self.validateGeneration(context:entries.map(\.camera),targets:targets,format:format,returnDepth:returnDepth)
        let prefix = Self.sessionPrefix(s.id)
        for e in entries {
            guard let url = try? resource(prefix + (e.linear ?? e.depth)),
                  let size = try? url.resourceValues(forKeys:[.fileSizeKey]).fileSize, size > 0 else {
                throw ProjectFileError("参考帧缺少深度，请停用或重新导入。")
            }
        }
        return entries
    }

    static func validateGeneration(context: [RenderCamera], targets: [RenderCamera], format: WorkFormat, returnDepth: Bool) throws {
        guard let k = context.first?.intrinsics else { throw ProjectFileError("请先添加或显示至少一张参考照片。") }
        let budget = RenderBudget(context:context.count, targets:targets.count, format:format)
        guard budget.widest <= budget.limit else {
            let remaining = context.count - (budget.widest - budget.limit)
            let action: String
            if remaining < 1 {
                action = "请减少本次目标机位。"
            } else {
                action = "请将本次启用参考减至 \(remaining) 张以内" + (targets.count > 1 ? "，或减少目标机位。" : "。")
            }
            throw ProjectFileError("本次渲染使用 \(context.count) 张参考、\(targets.count) 个目标，最宽步骤需要 \(budget.widest) 个视图，超出预算 \(budget.limit)。" + action)
        }
        guard returnDepth else { return }
        if budget.separateDepth {
            guard Double(k.width) / Double(k.height) == format.aspect else {
                throw ProjectFileError("本次需要单独重建深度，请使用与目标画幅一致的参考帧。")
            }
            for t in targets {
                let l = t.intrinsics
                guard abs(l.cx - Double(l.width)/2) <= Double(l.width)/20, abs(l.cy - Double(l.height)/2) <= Double(l.height)/20
                else { throw ProjectFileError("此批次重建深度要求主点偏移在 5% 以内。") }
            }
        }
        guard let p = targets.first?.extrinsics.position else { return }
        guard (targets + context).contains(where: { c in
            zip(p,c.extrinsics.position).reduce(0.0) { $0 + pow($1.0-$1.1,2) } > 1e-12
        }) else { throw ProjectFileError("请平移相机后再渲染。仅转动或变焦无法恢复深度。") }
    }
}

extension AtlasPoseClient {
    struct Answer: Decodable {
        let id: String, done: Bool
        let error: Operation.Problem?
        let response: Output?
        struct Output: Decodable {
            let frames: [Frame]?
            let promptUsed: String?
        }
    }
    // Compose returns per-image captions in frames, unlike the RGBD generation response.
    struct CaptionAnswer: Decodable {
        let id: String, done: Bool
        let error: Operation.Problem?
        let response: Output?
        struct Output: Decodable { let enhancedPrompt: String }
    }
    struct Input {
        let rgb: URL, depth: URL?, camera: RenderCamera
        let convert: Bool
    }
    struct Context: Encodable {
        let imageAsset: Asset, camera: RenderCamera?, depth: Frame.Depth?
    }
    struct Request: Encodable {
        var prompt: String?
        var frames: [Context]?
        var contextFrames: [Context]?
        var targetCameras: [RenderCamera]?
        var enhancePrompt: Bool?
        var returnDepth: Bool?
        var modelParameters: [String:Int]?
    }
    func asset(_ url: URL, ext: String) async throws -> Asset {
        try await asset(Data(contentsOf:url),ext:ext)
    }
    func asset(_ bytes: Data, ext: String, uploadKey: String? = nil) async throws -> Asset {
        let name = "viewfinder." + ext
        let id: Identifier
        if bytes.count < 10*1024*1024 {
            id = try await post("assets",["asset":["displayName":name,"base64":bytes.base64EncodedString()]],
                                idempotency:uploadKey ?? ("vf-" + SHA256.hash(data:bytes).map { String(format:"%02x",$0) }.joined()))
        } else {
            id = try await post("assets",["asset":["displayName":name]],idempotency:uploadKey)
            struct Upload: Decodable { let uploadUrl: URL, method: String, headers: [String:String] }
            let path = "assets/" + id.id
            let mime = ext == "jpg" ? "image/jpeg" : ext == "exr" ? "image/x-exr" : "image/"+ext
            let upload: Upload = try await post(path+":createUploadUrl",["contentType":mime,"contentLength":bytes.count])
            guard upload.uploadUrl.scheme == "https" else { throw URLError(.badURL) }
            var request = URLRequest(url:upload.uploadUrl)
            request.httpMethod = upload.method
            request.allHTTPHeaderFields = upload.headers
            let (_,response) = try await network.upload(for:request,from:bytes)
            guard let http = response as? HTTPURLResponse, (200..<300).contains(http.statusCode) else { throw URLError(.badServerResponse) }
            let _: Identifier = try await post(path+":completeUpload",[:])
        }
        return Asset(assetId:id.id)
    }

    func contexts(_ inputs: [Input], caption: Bool) async throws -> [Context] {
        try await withThrowingTaskGroup(of:(Int,Context).self) { group in
            for (i,input) in inputs.enumerated() {
                group.addTask {
                    let k = input.camera.intrinsics
                    let ext = try SceneZIP.photo(input.rgb,k)
                    async let rgb = asset(input.rgb,ext:ext)
                    var depth: Frame.Depth?
                    if let url = input.depth {
                        let temp = try SceneZIP.folder()
                        defer { try? FileManager.default.removeItem(at:temp) }
                        let exr = input.convert ? temp.appendingPathComponent("depth.exr") : url
                        if input.convert { try LinearDepth.convert(url,k,to:exr) }
                        depth = try await .init(depthAsset:asset(exr,ext:"exr"),confidenceAsset:nil)
                    }
                    return try await (i,Context(imageAsset:rgb,camera:caption ? nil : input.camera,depth:depth))
                }
            }
            var ordered = [Int:Context]()
            for try await (i,value) in group { ordered[i] = value }
            return ordered.sorted { $0.key < $1.key }.map(\.value)
        }
    }

    func submitJob(_ job: GenerationState.Job) async throws -> String {
        guard let data = job.body, let body = try JSONSerialization.jsonObject(with:data) as? [String:Any] else {
            throw ProjectFileError("缺少已保存的请求。")
        }
        let id: Identifier = try await post(job.captioning ? "tasks:atlasComposePrompt" : "tasks:atlasGenerate",
                                             body,idempotency:job.id.uuidString)
        return id.id
    }
    func waitJob(_ id: String, caption: Bool) async throws -> (String?,[Frame]) {
        while true {
            try Task.checkCancellation()
            let path = "operations/\(id):wait"
            if caption {
                let op: CaptionAnswer = try await post(path,["timeoutSecs":30])
                guard op.id == id else { throw URLError(.badServerResponse) }
                if op.done {
                    guard op.error == nil else {
                        throw TerminalError(errorDescription:"生成描述失败。")
                    }
                    guard let text = op.response?.enhancedPrompt, !text.isEmpty else { throw URLError(.cannotParseResponse) }
                    return (text,[])
                }
            } else {
                let op: Answer = try await post(path,["timeoutSecs":30])
                guard op.id == id else { throw URLError(.badServerResponse) }
                if op.done {
                    guard op.error == nil else {
                        throw TerminalError(errorDescription:"Atlas 已结束任务，未能生成新视角。")
                    }
                    guard let output = op.response else { throw URLError(.cannotParseResponse) }
                    return (output.promptUsed,output.frames ?? [])
                }
            }
        }
    }
}

extension AtlasPoseClient {
    struct VideoResponse: Decodable {
        struct Output: Decodable {
            struct Frame: Decodable {
                let imageAsset: Asset
                let camera: RenderCamera?
                let depth: AtlasPoseClient.Frame.Depth?
            }
            let frames: [Frame]
            let promptUsed: String?
        }
        let id: String
        let done: Bool
        let error: Operation.Problem?
        let response: Output?
    }
    func waitVideo(_ operation:String) async throws -> VideoResponse.Output {
        while true {
            try Task.checkCancellation()
            let result:VideoResponse = try await post("operations/\(operation):wait",["timeoutSecs":30])
            guard result.id == operation else { throw URLError(.badServerResponse) }
            if !result.done { continue }
            if result.error != nil { throw TerminalError(errorDescription:"Atlas 未能生成视频，请检查路径与参考后重试。") }
            guard let output = result.response else { throw URLError(.cannotParseResponse) }
            return output
        }
    }
}

// Persist the immutable inputs, accepted request and candidate media before changing a live photo.
enum ReplacementVersion: String, Codable, CaseIterable, Hashable {
    case original, edited, generated
}

struct ReplacementVersionCatalog: Equatable {
    struct Item: Identifiable, Equatable {
        struct ID: Hashable {
            let version: ReplacementVersion
            let recordID: UUID
        }

        let id: ID
        /// The record whose media is used by default, and the available depths in creation order.
        let recordID: UUID
        let recordIDs: [UUID]
        let entry: ReferenceFrames.Entry
        var version: ReplacementVersion { id.version }
    }

    private enum EditedImage: Hashable {
        case pixels(String), path(String)
    }

    let items: [Item]
    let activeID: Item.ID?

    init(records: [FrameReplacement], fingerprints: [String:String], live: ReferenceFrames.Entry?) {
        func key(_ record: FrameReplacement) -> EditedImage {
            (record.editedFingerprint ?? fingerprints[record.editedImage]).map(EditedImage.pixels)
                ?? .path(record.editedImage)
        }
        func matches(_ entry: ReferenceFrames.Entry) -> Bool {
            live?.image == entry.image && live?.depth == entry.depth
        }
        let successes = records.filter { $0.generated != nil }
        guard let original = records.first, !successes.isEmpty else {
            items = []
            activeID = nil
            return
        }
        let originalID = Item.ID(version:.original,recordID:original.id)
        var catalog = [Item(id:originalID,recordID:original.id,recordIDs:[original.id],entry:original.original)]
        var active = matches(original.original) ? originalID : nil
        let groups = Dictionary(grouping:successes,by:key)
        for record in successes {
            if let group = groups[key(record)], group.first?.id == record.id {
                let preferred = group.enumerated().max { lhs, rhs in
                    func priority(_ item: (offset: Int, element: FrameReplacement)) -> (Int, Int, Int) {
                        if let order = item.element.editedAdoptionOrder { return (2,order,item.offset) }
                        if item.element.active == .edited { return (1,item.element.isCurrent == true ? 1 : 0,item.offset) }
                        return (0,0,item.offset)
                    }
                    return priority(lhs) < priority(rhs)
                }?.element ?? record
                if let entry = preferred.entry(for:.edited) {
                    let id = Item.ID(version:.edited,recordID:record.id)
                    catalog.append(Item(id:id,recordID:preferred.id,recordIDs:group.map(\.id),entry:entry))
                    if active == nil, group.contains(where:{ $0.entry(for:.edited).map(matches) == true }) {
                        active = id
                    }
                }
            }
            if let entry = record.generated {
                let id = Item.ID(version:.generated,recordID:record.id)
                catalog.append(Item(id:id,recordID:record.id,recordIDs:[record.id],entry:entry))
                if active == nil, matches(entry) { active = id }
            }
        }
        items = catalog
        activeID = active
    }
}

struct ReplacementPromptInput {
    let bytes: Data
    let ext: String
    let direction: String?
    let signature: String

    init(image: URL, direction: String) throws {
        let prompt = direction.trimmingCharacters(in:.whitespacesAndNewlines).isEmpty ? nil : direction
        guard (prompt?.unicodeScalars.count ?? 0) <= 4500 else {
            throw ProjectFileError("改图方向最多 4500 字符。")
        }
        let accessed = image.startAccessingSecurityScopedResource()
        defer { if accessed { image.stopAccessingSecurityScopedResource() } }
        let data = try Data(contentsOf:image)
        guard let source = CGImageSourceCreateWithData(data as CFData,nil) else {
            throw ProjectFileError("无法读取要描述的改图。")
        }
        switch CGImageSourceGetType(source) as String? {
        case "public.jpeg": ext = "jpg"
        case "public.png": ext = "png"
        case "org.webmproject.webp": ext = "webp"
        default: throw ProjectFileError("改图提示词支持 JPEG、PNG 与 WebP。")
        }
        bytes = data
        self.direction = prompt
        var hash = SHA256()
        hash.update(data:Data(SHA256.hash(data:data)))
        hash.update(data:Data((prompt ?? "").utf8))
        signature = hash.finalize().map { String(format:"%02x",$0) }.joined()
    }

    func request(using client: AtlasPoseClient) async throws -> Data {
        let image = try await client.asset(bytes,ext:ext)
        let frame = AtlasPoseClient.Context(imageAsset:image,camera:nil,depth:nil)
        return try JSONEncoder().encode(AtlasPoseClient.Request(prompt:direction,frames:[frame]))
    }
}

struct FrameReplacement: Codable, Equatable, Identifiable {
    var id: UUID { job.id }
    var groupID: UUID { operationGroupID ?? id }
    let targetID, referenceID: String
    let original, reference: ReferenceFrames.Entry
    let editedImage, maskedDepth: String
    private let rect: CGRect?
    private let regions: [CGRect]?
    private var operationGroupID: UUID?
    private let lockedSeed: Bool?
    private let enteredPrompt: String?
    var seed: Int? { job.targets.first?.seed }
    var seedLocked: Bool { lockedSeed ?? false }
    var rects: [CGRect] { regions ?? rect.map { [$0] } ?? [] }
    var promptOverride: String? {
        let text = enteredPrompt ?? job.targets.first?.prompt
        return text?.isEmpty == false ? text : nil
    }
    var job: GenerationState.Job
    var generated: ReferenceFrames.Entry?
    var active: ReplacementVersion?
    var isCurrent: Bool?
    var depthFamily: String?
    var dispatched: Bool?
    var editedFingerprint: String?
    var editedAdoptionOrder: Int?
    var isPending: Bool { generated == nil && !job.terminal }

    private enum CodingKeys: String, CodingKey {
        case targetID, referenceID, original, reference, editedImage, maskedDepth, rect, job
        case generated, active, isCurrent, depthFamily, editedFingerprint, editedAdoptionOrder
        case operationGroupID, enteredPrompt, dispatched
        case regions = "rects"
        case lockedSeed = "seedLocked"
    }

    init(targetID: String, referenceID: String, original: ReferenceFrames.Entry, reference: ReferenceFrames.Entry,
         editedImage: String, maskedDepth: String, rects: [CGRect], job: GenerationState.Job,
         groupID: UUID? = nil, promptOverride: String? = nil, seedLocked: Bool = false) {
        self.targetID = targetID
        self.referenceID = referenceID
        self.original = original
        self.reference = reference
        self.editedImage = editedImage
        self.maskedDepth = maskedDepth
        // Keep the first rectangle in the legacy field so older builds can open the saved task.
        self.rect = rects.first
        self.regions = rects
        self.job = job
        self.operationGroupID = groupID
        self.lockedSeed = seedLocked
        self.enteredPrompt = promptOverride ?? ""
        self.dispatched = false
    }

    func regenerating(avoiding priorSeeds: Set<Int>) throws -> Self {
        guard generated != nil, let target = job.targets.first else {
            throw ProjectFileError("替换结果尚未就绪。")
        }
        var seed = target.seed
        if !seedLocked {
            repeat { seed = Int.random(in:0...Int(Int32.max)) } while priorSeeds.contains(seed)
        }
        var next = self
        next.operationGroupID = groupID
        next.job = GenerationState.Job(targets:[.init(camera:target.camera,prompt:target.prompt,
                                                      revision:target.revision,seed:seed,enhance:target.enhance)])
        next.generated = nil
        next.active = nil
        next.isCurrent = nil
        next.editedAdoptionOrder = nil
        next.dispatched = false
        return next
    }

    static func depthFamily(_ path: String, targetID: String, records: [Self]?) -> String {
        let found = records?.first { $0.targetID == targetID && ($0.original.depth == path || $0.generated?.depth == path) }
        return found?.depthFamily ?? found?.original.depth ?? path
    }

    func matchesAnchor(_ current: ReferenceFrames.Entry, records: [Self]?) -> Bool {
        current.camera.intrinsics == original.camera.intrinsics &&
            Self.depthFamily(current.depth,targetID:targetID,records:records) == (depthFamily ?? original.depth)
    }

    func entry(for version: ReplacementVersion) -> ReferenceFrames.Entry? {
        if version == .original { return original }
        guard var result = generated else { return nil }
        if version == .edited { result.image = editedImage }
        return result
    }

    var assetPaths: [String] {
        original.files + reference.files + (generated?.files ?? []) + [editedImage,maskedDepth]
    }

    static func fingerprint(image: URL) throws -> String {
        let decoded = try SinglePhoto(url:image).image
        let width = decoded.width, height = decoded.height
        let format = CGBitmapInfo.byteOrder32Big.rawValue | CGImageAlphaInfo.premultipliedLast.rawValue
        guard let colors = CGColorSpace(name:CGColorSpace.sRGB),
              let bitmap = CGContext(data:nil,width:width,height:height,bitsPerComponent:8,bytesPerRow:width * 4,
                                     space:colors,bitmapInfo:format), let pixels = bitmap.data else {
            throw ProjectFileError("无法读取改图像素。")
        }
        bitmap.setBlendMode(.copy)
        bitmap.interpolationQuality = .none
        bitmap.draw(decoded,in:CGRect(x:0,y:0,width:width,height:height))
        var hash = SHA256()
        hash.update(data:Data("\(width)x\(height)\n".utf8))
        hash.update(bufferPointer:UnsafeRawBufferPointer(start:pixels,count:bitmap.bytesPerRow * height))
        return hash.finalize().map { String(format:"%02x",$0) }.joined()
    }
}
