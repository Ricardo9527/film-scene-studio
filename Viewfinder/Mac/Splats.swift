import Foundation

struct SplatRegion: Codable, Equatable {
    var frame: RenderCamera.Pose
    var halfExtents: [Double]

    private var quaternionNormSquared: Double {
        frame.quaternion.reduce(0) { $0 + $1 * $1 }
    }

    var valid: Bool {
        (frame.coordinateSystem?.lowercased() ?? "rub") == "rub" &&
        frame.position.count == 3 && frame.position.allSatisfy(\.isFinite) &&
        frame.quaternion.count == 4 && abs(quaternionNormSquared - 1) <= 1e-6 &&
        halfExtents.count == 3 && halfExtents.allSatisfy { $0.isFinite && $0 > 0 }
    }

    fileprivate var atlasRegion: Self {
        let norm = quaternionNormSquared.squareRoot()
        return .init(frame:.init(position:frame.position,
                                 quaternion:frame.quaternion.map { $0 / norm },coordinateSystem:"rub"),
                     halfExtents:halfExtents)
    }
}

enum SplatMode: String, Codable, CaseIterable {
    case draft, refined
    var title: String { self == .draft ? "草稿" : "精修" }
    var price: String { CreditPrice.digits(CreditPrice.splat(self).total) }
    func actionTitle(seconds:Int? = nil) -> String {
        CreditPrice.splat(self).action(seconds.map { "确认（\($0)）" } ?? "生成\(title)")
    }
    var limit: Int { self == .draft ? 32 : 512 }

    func issue(_ cameras: [RenderCamera]) -> String? {
        let count = cameras.count
        guard count >= 2 else { return "当前有 \(count) 张有效帧，请显示至少 2 张带线性深度的照片。" }
        guard count <= limit else {
            return "当前 \(count) 张，\(title)最多 \(limit) 张。请在照片栏选中多余帧，按 H 停用至少 \(count-limit) 张。"
        }
        let grids = cameras.map { [$0.intrinsics.width,$0.intrinsics.height] }
        guard WorkFormat.allCases.contains(where: { $0.pixels == grids[0] }),
              grids.allSatisfy({ $0 == grids[0] }) else {
            return "当前 \(count) 张。请按 H 停用网格不符的帧，统一为 1280×720、720×1280、960×720 或 528×704。"
        }
        return nil
    }
}

struct SplatPrompt: Codable, Equatable {
    let text: String?
    let source: String
    init(_ session: SessionRecord, use: Bool) {
        func valid(_ s: String) -> Bool { !s.trimmingCharacters(in:.whitespacesAndNewlines).isEmpty }
        if !use { text = nil; source = "不发送提示词" }
        else if let saved = session.viewfinderMedia?.caption, !saved.stale, valid(saved.text) {
            text = saved.text; source = "已保存的场景描述（增强文本）"
        } else if valid(session.scenePrompt) {
            text = session.scenePrompt; source = "当前原文"
        } else { text = nil; source = "暂无有效文本，请先填写场景描述" }
    }
}

struct SplatJob: Codable, Identifiable, Equatable {
    struct Frame: Codable, Equatable {
        let image, depth: String
        let convert: Bool
        let camera: RenderCamera
        init(_ e: ReferenceFrames.Entry) {
            image = e.image
            depth = e.linear ?? e.depth
            convert = e.linear == nil
            camera = e.camera
        }
    }
    struct Result: Codable, Equatable {
        let path: String
        let count: String?
    }
    var id = UUID()
    let mode: SplatMode
    let prompt: SplatPrompt
    let frames: [Frame]
    let regionOfInterest: SplatRegion?
    var started = Date()
    var body: Data?
    var operation: String?
    var failure: String?
    var terminal = false
    var results = [Result]()
    var pending: Bool { !terminal && results.isEmpty }
}

extension SessionRecord {
    var reconstructions: [SplatJob] { splatJobs ?? [] }
    func visibleSplat(panelOpen: Bool) -> String? {
        hasPhotoStrip && !panelOpen ? nil : displayedSplat
    }
    var displayedSplat: String? {
        hasPhotoStrip && showSplat != true ? nil : viewfinderMedia?.splat
    }
}

extension ProjectStorage {
    func splatInput(_ frame: SplatJob.Frame, session: UUID) throws -> AtlasPoseClient.Input {
        let prefix = Self.sessionPrefix(session)
        return try .init(rgb:resource(prefix+frame.image),depth:resource(prefix+frame.depth),
                         camera:frame.camera,convert:frame.convert)
    }
}

struct SplatSelection {
    let enabled: [SplatJob.Frame]
    let frames: [SplatJob.Frame]

    @MainActor static func inspect(_ session: SessionRecord, in storage: ProjectStorage) async throws -> Self {
        let enabled = try storage.enabled(session).map(SplatJob.Frame.init)
        let inputs = enabled.map { try? storage.splatInput($0,session:session.id) }
        let valid = await withTaskGroup(of:Int?.self) { group in
            for (index,input) in inputs.enumerated() {
                guard let input, let depth = input.depth else { continue }
                group.addTask {
                    do {
                        try Task.checkCancellation()
                        let k = input.camera.intrinsics
                        _ = try SceneZIP.photo(input.rgb,k)
                        if input.convert {
                            let tmp = try SceneZIP.folder()
                            defer { try? FileManager.default.removeItem(at:tmp) }
                            try LinearDepth.convert(depth,k,to:tmp.appendingPathComponent("depth.exr"),requirePositive:true)
                        } else {
                            _ = try AtlasPoseClient.convertDepth(depth,lens:k,to:nil)
                        }
                        return index
                    } catch { return nil }
                }
            }
            var indices = Set<Int>()
            for await i in group { if let i { indices.insert(i) } }
            return indices
        }
        try Task.checkCancellation()
        return Self(enabled:enabled,frames:enabled.indices.filter(valid.contains).map { enabled[$0] })
    }
}

extension AtlasPoseClient {
    struct SplatRequest: Encodable {
        let posedFrames: [Context]
        let refine: Bool
        let prompt: String?
        var enhancePrompt: Bool?
        let regionOfInterest: SplatRegion?
        init(_ job: SplatJob, contexts: [Context]) {
            posedFrames = contexts
            refine = job.mode == .refined
            prompt = job.prompt.text
            enhancePrompt = prompt == nil ? nil : false
            regionOfInterest = job.regionOfInterest?.atlasRegion
        }
    }
    struct SplatOperation: Decodable {
        let id: String, done: Bool
        let error: Operation.Problem?
        let response: Output?
        struct Output: Decodable {
            let draftSplat: Asset?
            let refinedSplats: [String:Asset]?
        }
    }
    func submitSplat(_ job: SplatJob) async throws -> String {
        guard let bytes = job.body, let body = try JSONSerialization.jsonObject(with:bytes) as? [String:Any]
        else { throw ProjectFileError("缺少重建请求。") }
        let result: Identifier = try await post("tasks:posedImages2Splats",body,idempotency:job.id.uuidString)
        return result.id
    }
    func waitSplat(_ id: String, mode: SplatMode) async throws -> [(String?,Asset)] {
        while true {
            try Task.checkCancellation()
            let op: SplatOperation = try await post("operations/\(id):wait",["timeoutSecs":30])
            guard op.id == id else { throw URLError(.badServerResponse) }
            if !op.done { continue }
            if let error = op.error {
                if error.code == 8 { throw TerminalError(errorDescription:"服务繁忙，任务已结束。") }
                throw TerminalError(errorDescription:"\(mode.title)重建失败。" + (error.message ?? ""))
            }
            if mode == .draft, let asset = op.response?.draftSplat { return [(nil,asset)] }
            if mode == .refined, let assets = op.response?.refinedSplats, !assets.isEmpty {
                return assets.sorted { $0.key.localizedStandardCompare($1.key) == .orderedAscending }.map { ($0.key,$0.value) }
            }
            throw ProjectFileError("Atlas 未返回\(mode.title) SPZ，已保留任务编号。")
        }
    }
}

// Monotonic time and single-consumer tickets keep button and timer on the same path.
struct SplatConfirmation {
    let id = UUID()
    let mode: SplatMode
    let session: SessionRecord
    let start: TimeInterval
    func remaining(_ now: TimeInterval) -> Double { min(5,max(0,5-(now-start))) }
    static func take(_ pending: inout Self?, id: UUID, session: SessionRecord?, valid: Bool) -> SplatMode? {
        guard let ticket = pending, ticket.id == id else { return nil }
        pending = nil
        return valid && session == ticket.session ? ticket.mode : nil
    }
}

enum SplatExport {
    static func write(_ source:URL, to url:URL, ply:Bool, converter:URL?) throws {
        if !ply {
            try Data(contentsOf:source,options:.mappedIfSafe).write(to:url,options:.atomic)
            return
        }
        guard let converter else { throw ProjectFileError("缺少 PLY 转换器。") }
        let temp = try SceneZIP.folder()
        defer { try? FileManager.default.removeItem(at:temp) }
        let output = temp.appendingPathComponent("result.ply")
        let task = Process()
        task.executableURL = converter
        task.arguments = [source.path,output.path]
        task.standardInput = FileHandle.nullDevice
        try task.run()
        task.waitUntilExit()
        guard task.terminationReason == .exit, task.terminationStatus == 0 else {
            throw ProjectFileError("SPZ 转换失败，请检查文件和可用磁盘空间。")
        }
        try Data(contentsOf:output,options:.mappedIfSafe).write(to:url,options:.atomic)
    }
}
