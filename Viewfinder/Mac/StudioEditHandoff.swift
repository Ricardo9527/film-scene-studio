import AppKit
import Darwin
import ImageIO

private struct StudioEditError: LocalizedError {
    let errorDescription: String?
    init(_ message: String) { errorDescription = message }
}

/// One registry per live window. A project file or a web message can never nominate
/// a directory to read. An editor also checks its live project, camera and version
/// before offering a result. Dismissing leaves the temporary export for manual use.
@MainActor final class StudioEditHandoff {
    private var tickets = [String: StudioEditTicket]()
    private let openDraft: (URL) -> Bool

    init(openDraft: @escaping (URL) -> Bool = { NSWorkspace.shared.open($0) }) {
        self.openDraft = openDraft
    }

    func handle(_ request: [String: Any]) async throws -> [String: Any] {
        let id = request["taskID"] as? String ?? ""
        switch request["action"] as? String {
        case "open":
            let input = try StudioEditInput(request)
            let ticket = try await Task.detached { try input.export() }.value
            try Task.checkCancellation()
            tickets[ticket.id] = ticket
            let opened = ticket.draft.map(openDraft) ?? false
            return ["taskID": ticket.id, "folder": ticket.folder.path, "opened": opened]
        case "dismiss":
            tickets.removeValue(forKey: id)
            return ["taskID": id, "dismissed": true]
        case "poll":
            guard let ticket = tickets[id] else { throw StudioEditError("此修改任务已关闭或属于另一个窗口，请手动导回。") }
            let returned = try await Task.detached { try ticket.readResult() }.value
            guard tickets[id] != nil else { throw StudioEditError("此修改任务已关闭。") }
            var reply: [String: Any] = ["taskID": id, "ready": returned != nil]
            if let returned { reply.merge(returned) { _, value in value } }
            return reply
        default:
            throw StudioEditError("无法识别修改照片请求。")
        }
    }
}

private struct StudioEditInput: Sendable {
    let metadata: Data
    let rgb, mask, preview: String
    let depth: String?

    init(_ request: [String: Any]) throws {
        guard let rgb = request["rgb"] as? String, let mask = request["mask"] as? String,
              let preview = request["preview"] as? String, let meta = request["meta"] as? [String: Any],
              let source = meta["sourceAsset"] as? String, !source.isEmpty,
              let scene = request["scene"] as? String, !scene.isEmpty,
              let project = request["project"] as? String, !project.isEmpty,
              let identity = request["identity"] as? String, !identity.isEmpty else {
            throw StudioEditError("修改任务缺少原图、选区或机位版本。")
        }
        self.rgb = rgb
        self.mask = mask
        self.preview = preview
        self.depth = request["depth"] as? String
        let info: [String: Any] = [
            "version": 2, "project": project, "scene": scene, "identity": identity, "meta": meta,
            "sceneName": request["sceneName"] as? String ?? "",
            "scenePrompt": request["scenePrompt"] as? String ?? "",
            "prompt": request["prompt"] as? String ?? ""
        ]
        metadata = try JSONSerialization.data(withJSONObject: info)
    }

    func export() throws -> StudioEditTicket {
        guard var info = try JSONSerialization.jsonObject(with: metadata) as? [String: Any],
              let meta = info["meta"] as? [String: Any],
              let size = meta["sourceSize"] as? [Int], let grid = meta["maskSize"] as? [Int],
              size.count == 2, grid.count == 2, (size + grid).allSatisfy({ $0 > 0 }),
              let image = Data(base64Encoded: rgb), let selection = Data(base64Encoded: mask),
              let marked = Data(base64Encoded: preview) else { throw StudioEditError("原图或选区数据不完整。") }
        let ext = try StudioEditCheck.image(image, sizes: [size], label: "原图", original: true)
        try StudioEditCheck.image(selection, sizes: [grid], label: "画面遮罩")
        try StudioEditCheck.image(marked, sizes: [size, grid], label: "标注预览")
        var files = ["rgb": "original." + ext, "mask": "selection.png", "preview": "preview.png"]
        var contents = ["original." + ext: image, "selection.png": selection, "preview.png": marked]
        if let depth, !depth.isEmpty {
            guard let data = Data(base64Encoded: depth),
                  let camera = meta["camera"] as? [String: Any],
                  let k = camera["intrinsics"] as? [String: Any],
                  k["width"] as? Int == grid[0], k["height"] as? Int == grid[1],
                  camera["extrinsics"] is [String: Any] else {
                throw StudioEditError("深度与当前相机标定不匹配。")
            }
            try StudioEditCheck.exr(data, grid: grid)
            files["depth"] = "depth.exr"
            contents["depth.exr"] = data
        }
        let id = UUID().uuidString
        info["taskID"] = id
        info["files"] = files
        info["maskConvention"] = "白色可修改，黑色保留。全黑表示尚未指定范围。左上原点，与原图同构图，按 meta.maskSize 对齐。"
        info["depthConvention"] = "EXR 为相机 Z 深度，单位米，已应用场景缩放。仅在几何或遮挡改变时建议更新该范围，保留其余深度和相机标定。"
        info["returnExample"] = ["taskID": id, "rgb": "edited.png", "mask": "mask.png",
                                 "prompt": "描述改图后的主体及跨机位外观要求",
                                 "exr": "depth-update.exr", "depthAdvice": "update", "note": "说明建议的范围及原因"]
        info["returnInstructions"] = "请返回任务编号、完整同尺寸 RGB、实际修改范围的 8 位单通道灰度 mask.png，以及独立的 prompt 文本。prompt 根据改后画面描述主体、形状、材质、光照和跨机位一致性，保留各机位自身的构图和遮挡，不写操作步骤。exr、note 可省略，深度建议用 keep、update 或 unsure。先写各文件，最后在同目录原子写入 result.json。"
        contents["task.json"] = try JSONSerialization.data(withJSONObject: info, options: [.prettyPrinted, .sortedKeys])
        let folder = FileManager.default.temporaryDirectory.resolvingSymlinksInPath()
            .appendingPathComponent("FilmSceneStudio-Edit-" + id, isDirectory: true)
        try FileManager.default.createDirectory(at: folder, withIntermediateDirectories: false, attributes: [.posixPermissions: 0o700])
        do {
            let fd = open(folder.path, O_RDONLY | O_DIRECTORY | O_NOFOLLOW | O_CLOEXEC)
            guard fd >= 0 else { throw StudioEditError("无法打开修改任务目录。") }
            let directory = FileHandle(fileDescriptor: fd, closeOnDealloc: true)
            for (name, bytes) in contents {
                let out = openat(directory.fileDescriptor, name, O_WRONLY | O_CREAT | O_EXCL | O_CLOEXEC, 0o400)
                guard out >= 0 else { throw StudioEditError("无法创建修改任务文件 \(name)。") }
                let handle = FileHandle(fileDescriptor: out, closeOnDealloc: true)
                try handle.write(contentsOf: bytes)
                try handle.close()
            }
            return StudioEditTicket(id: id, folder: folder, directory: directory, size: size, grid: grid)
        } catch {
            try? FileManager.default.removeItem(at: folder)
            throw error
        }
    }
}

private struct StudioEditTicket: Sendable {
    let id: String
    let folder: URL
    let directory: FileHandle
    let size, grid: [Int]

    var draft: URL? {
        let text = """
        Film Scene Studio 修改照片任务 \(id)
        请读取 \(folder.appendingPathComponent("task.json").path)，按其中的 files 查阅同目录的原图、画面遮罩、标注预览及已有的相机标定和米制深度。场景描述只作为画面参考。先确认我的修改要求，全黑遮罩表示还未指定范围。
        保持原构图、相机与未选区域，返回完整 \(size[0])×\(size[1]) 的 edited.png。请说明是否建议更新深度，纯颜色或光照变化沿用原深度。请给出 \(grid[0])×\(grid[1]) 的 8 位灰度 mask.png，白色标明实际修改区。仅在有可靠的米制深度时附 depth-update.exr。
        在 result.json 的 prompt 字段里写可直接用于后续生成的改图提示词，遵循 task.json 的 returnInstructions。note 仅写深度建议理由。
        经我确认交回后，按 returnExample 仅填写实际交回的文件，最后原子写入 \(folder.appendingPathComponent("result.json").path)。不要修改原文件、工程或提交付费任务。
        修改要求：
        """
        var link = URLComponents()
        link.scheme = "codex"
        link.host = "threads"
        link.path = "/new"
        link.queryItems = [URLQueryItem(name: "prompt", value: text)]
        link.percentEncodedQuery = link.percentEncodedQuery?.replacingOccurrences(of: "+", with: "%2B")
        return link.url
    }

    // Keep the original directory descriptor pinned for the lifetime of this task.
    // Only literal names reach openat, never a path from the return manifest.
    private func file(_ name: String, marker: Bool = false) throws -> Data? {
        let fd = openat(directory.fileDescriptor, name, O_RDONLY | O_NOFOLLOW | O_NONBLOCK | O_CLOEXEC)
        if fd < 0 {
            if marker && errno == ENOENT { return nil }
            throw StudioEditError("无法安全读取 \(name)，请核对交回文件。")
        }
        let handle = FileHandle(fileDescriptor: fd, closeOnDealloc: true)
        defer { try? handle.close() }
        var statInfo = stat()
        guard fstat(fd, &statInfo) == 0, statInfo.st_mode & S_IFMT == S_IFREG,
              statInfo.st_uid == geteuid(), statInfo.st_nlink == 1, statInfo.st_size > 0 else {
            throw StudioEditError("\(name) 必须是本机当前用户的独立非空文件。")
        }
        guard let data = try handle.readToEnd(), data.count == statInfo.st_size else {
            throw StudioEditError("\(name) 尚未写完，请稍后重试。")
        }
        return data
    }

    func readResult() throws -> [String: String]? {
        guard let marker = try file("result.json", marker: true) else { return nil }
        guard let report = try JSONSerialization.jsonObject(with: marker) as? [String: Any],
              report["taskID"] as? String == id, report["rgb"] as? String == "edited.png",
              report["mask"] == nil || report["mask"] as? String == "mask.png",
              report["exr"] == nil || report["exr"] as? String == "depth-update.exr" else {
            throw StudioEditError("交回的任务编号或文件名不匹配，请核对 result.json。")
        }
        let advice = report["depthAdvice"] as? String ?? "unsure"
        guard ["keep", "update", "unsure"].contains(advice), let photo = try file("edited.png") else {
            throw StudioEditError("请核对改图与深度更新建议。")
        }
        try StudioEditCheck.image(photo, sizes: [size], label: "交回的照片")
        var result = ["rgb": photo.base64EncodedString(), "depthAdvice": advice]
        result["note"] = report["note"] as? String
        if let prompt=(report["prompt"] as? String)?.trimmingCharacters(in:.whitespacesAndNewlines), !prompt.isEmpty {
            result["prompt"]=prompt
        }
        if report["mask"] != nil, let mask = try file("mask.png") {
            try StudioEditCheck.image(mask, sizes: [grid], label: "交回的遮罩")
            result["mask"] = mask.base64EncodedString()
        }
        if report["exr"] != nil, let depth = try file("depth-update.exr") {
            try StudioEditCheck.exr(depth, grid: grid)
            result["exr"] = depth.base64EncodedString()
        }
        return result
    }
}

private enum StudioEditCheck {
    @discardableResult static func image(_ data: Data, sizes: [[Int]], label: String, original: Bool = false) throws -> String {
        let formats = ["public.jpeg": "jpg", "public.png": "png", "org.webmproject.webp": "webp"]
        guard let src = CGImageSourceCreateWithData(data as CFData, nil), let kind = CGImageSourceGetType(src),
              let ext = formats[kind as String], original || ext == "png",
              CGImageSourceGetCount(src) == 1, CGImageSourceGetStatus(src) == .statusComplete,
              let properties = CGImageSourceCopyPropertiesAtIndex(src, 0, nil) as? [CFString: Any],
              let w = properties[kCGImagePropertyPixelWidth] as? Int,
              let h = properties[kCGImagePropertyPixelHeight] as? Int else {
            throw StudioEditError(label + "格式不正确或数据不完整。")
        }
        let orientation = properties[kCGImagePropertyOrientation] as? Int ?? 1
        let dimensions = (5...8).contains(orientation) ? [h, w] : [w, h]
        guard (original || orientation == 1), sizes.contains(dimensions),
              CGImageSourceCreateImageAtIndex(src, 0, [kCGImageSourceShouldCacheImmediately: true] as CFDictionary) != nil,
              CGImageSourceGetStatusAtIndex(src, 0) == .statusComplete else {
            throw StudioEditError(label + "需要完整、对齐的 \(sizes[0][0])×\(sizes[0][1]) 图像。")
        }
        return ext
    }

    // Check the OpenEXR header before transfer. Studio's normal decodeZ path
    // remains responsible for channel decoding and validity of actual samples.
    static func exr(_ data: Data, grid: [Int]) throws {
        let invalid = StudioEditError("EXR 文件不完整或不匹配当前深度网格。")
        guard data.count > 8, data.prefix(4).elementsEqual([0x76, 0x2f, 0x31, 0x01]) else { throw invalid }
        var pos = 8
        func string() throws -> String {
            guard let end = data[pos...].firstIndex(of: 0) else { throw invalid }
            defer { pos = end + 1 }
            return String(decoding: data[pos..<end], as: UTF8.self)
        }
        func int() throws -> Int {
            guard data.count - pos >= 4 else { throw invalid }
            defer { pos += 4 }
            return Int(data.withUnsafeBytes { $0.loadUnaligned(fromByteOffset: pos, as: Int32.self) }.littleEndian)
        }
        var matched = false
        while pos < data.count {
            let name = try string()
            if name.isEmpty {
                guard matched, data.count - pos > 8 else { throw invalid }
                return
            }
            let type = try string()
            let count = try int()
            guard count >= 0, count <= data.count - pos else { throw invalid }
            if name == "dataWindow" {
                guard !matched, type == "box2i", count == 16 else { throw invalid }
                let x = try int(), y = try int(), right = try int(), bottom = try int()
                matched = [right - x + 1, bottom - y + 1] == grid
                if !matched { throw invalid }
            } else { pos += count }
        }
        throw invalid
    }
}
