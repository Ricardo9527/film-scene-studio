import Foundation
import UniformTypeIdentifiers

enum ChiselArchive {
    static let contentType = UTType(filenameExtension: "chisel") ?? UTType.zip

    static func stage(_ source: URL, in temporary: URL) throws -> URL {
        guard source.pathExtension.lowercased() == "chisel" else {
            throw ProjectFileError("请选择 .chisel 文件。")
        }
        let file = source.resolvingSymlinksInPath()
        guard try file.resourceValues(forKeys: [.isRegularFileKey]).isRegularFile == true else {
            throw ProjectFileError("无法读取 Chisel 文件。")
        }
        let copy = temporary.appendingPathComponent("scene.chisel")
        try FileManager.default.copyItem(at: file, to: copy)

        // Read individual ZIP members. The archive never chooses a destination path.
        let membersFile = temporary.appendingPathComponent("members")
        try SceneZIP.run("unzip", ["-Z1", copy.path], in: temporary, output: membersFile)
        let list = try String(contentsOf: membersFile, encoding: .utf8).split(separator: "\n").map(String.init)
        let entries = Set(list)
        guard entries.count == list.count, entries.contains("scene.json") else {
            throw ProjectFileError("Chisel 归档缺少场景清单或包含同名文件。")
        }
        let sceneFile = temporary.appendingPathComponent("scene.json")
        try SceneZIP.run("unzip", ["-p", copy.path, "scene.json"], in: temporary, output: sceneFile)
        struct Scene: Decodable {
            let version: Int
            let minReader: Int?
        }
        let bytes = try Data(contentsOf: sceneFile, options: .mappedIfSafe)
        guard let scene = try? JSONDecoder().decode(Scene.self, from: bytes),
              let object = try? JSONSerialization.jsonObject(with: bytes) as? [String: Any],
              object["nodes"] is [Any] else {
            throw ProjectFileError("无法读取 Chisel 场景清单。")
        }
        // This is the same reader version as the bundled Chisel scene decoder.
        let readerVersion = 33
        guard scene.version <= readerVersion || (scene.minReader ?? Int.max) <= readerVersion else {
            throw ProjectFileError("此文件需要更新版本的 Chisel。")
        }
        if entries.contains("outputs/index.json") {
            let index = temporary.appendingPathComponent("index.json")
            try SceneZIP.run("unzip", ["-p", copy.path, "outputs/index.json"], in: temporary, output: index)
            let assets = try JSONDecoder().decode([String: String].self, from: Data(contentsOf: index))
            guard assets.keys.allSatisfy({ id in entries.contains("outputs/" + id) }) else {
                throw ProjectFileError("Chisel 归档缺少输出素材。")
            }
        }
        let tested = temporary.appendingPathComponent("validated")
        try SceneZIP.run("unzip", ["-tqq", copy.path], in: temporary, output: tested)
        return copy
    }

    static func name(_ url: URL) -> String {
        let stem = url.deletingPathExtension().lastPathComponent
        let name = (stem.hasPrefix("Chisel_") ? String(stem.dropFirst("Chisel_".count)) : stem)
            .trimmingCharacters(in: .whitespacesAndNewlines)
        return name.isEmpty ? ToolKind.chisel.sessionDefaultPrefix : name
    }
}
