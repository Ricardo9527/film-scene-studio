import SwiftUI
import ImageIO
import UniformTypeIdentifiers

enum ReferenceFrames {
    struct Edit: Codable, Equatable {
        let index: Int
        let position, quaternion: [Double]?
        var calibration: Calibration? = nil
        var label: String? = nil

        struct Calibration: Codable, Equatable {
            let depth: String
            let linear: String?
            let bounds: [Double]
            let focusDistance, fx, fy: Double
            init(_ entry: Entry) {
                depth = entry.depth
                linear = entry.linear
                bounds = entry.bounds
                focusDistance = entry.focusDistance
                fx = entry.camera.intrinsics.fx
                fy = entry.camera.intrinsics.fy
            }
        }
    }

    struct Frame {
        var label: String
        let image: NSImage
        let generated: Bool
        let width, height: Int
        let imageURL: URL?

        func photoFile() throws -> PhotoFile {
            guard let imageURL else { throw ProjectFileError("找不到这张照片。") }
            return try ReferenceFrames.photoFile(url:imageURL,label:label)
        }
    }

    static func photoFile(url:URL,label:String) throws -> PhotoFile {
        let data = try Data(contentsOf:url)
        guard let src = CGImageSourceCreateWithData(data as CFData,nil),
              let id = CGImageSourceGetType(src), let type = UTType(id as String),
              let ext = type.preferredFilenameExtension else { throw ProjectFileError("无法识别这张照片的格式。") }
        let separators = CharacterSet.controlCharacters.union(CharacterSet(charactersIn:"/:"))
        var name = label.components(separatedBy:separators).joined(separator:"-")
            .trimmingCharacters(in:.whitespacesAndNewlines.union(CharacterSet(charactersIn:".")))
        if let suffix = UTType(filenameExtension:(name as NSString).pathExtension), suffix.conforms(to:.image) {
            name = (name as NSString).deletingPathExtension
        }
        return PhotoFile(bytes:data,type:type,name:(name.isEmpty ? "照片" : name) + "." + ext)
    }

    struct PhotoFile {
        let bytes: Data
        let type: UTType
        let name: String

        func write(to destination:URL) throws {
            try bytes.write(to:destination,options:.atomic)
        }
    }

    struct Entry: Codable, Equatable {
        struct VideoFrame: Codable, Equatable {
            let takeID: UUID
            let index: Int
        }

        var label: String
        var sceneID: UUID? = nil
        var replacementIdentity: String? = nil
        var sceneScale: [Double]? = nil
        var source: String? = nil
        var original: String? = nil
        var crop: String? = nil
        var intakeID: UUID? = nil
        var operationID: String? = nil
        var videoFrame: VideoFrame? = nil
        var image: String
        var depth: String
        var confidence: String? = nil
        var linear: String? = nil
        var files: [String] { [image, depth, confidence, linear].compactMap { $0 } }

        func relativeToSession(_ prefix: String) -> Self {
            var e = self
            e.image = prefix + image
            e.depth = prefix + depth
            e.confidence = confidence.map { prefix + $0 }
            e.linear = linear.map { prefix + $0 }
            return e
        }
        var bounds: [Double]
        var focusDistance: Double
        var camera: Camera

        struct Camera: Codable, Equatable {
            var intrinsics: Lens
            var extrinsics: Pose
            struct Lens: Codable, Equatable { let width, height: Int; let fx, fy, cx, cy: Double }
            struct Pose: Codable, Equatable { let position, quaternion: [Double]; var coordinateSystem: String? }
        }
    }

    static func entries(in manifest: URL) throws -> [Entry] {
        let entries = try JSONDecoder().decode([Entry].self, from: Data(contentsOf: manifest))
        guard !entries.isEmpty else { throw ProjectFileError("参考机位清单为空。") }
        for entry in entries {
            let lens = entry.camera.intrinsics
            guard lens.width > 0, lens.height > 0, lens.fx > 0, lens.fy > 0,
                  entry.focusDistance > 0, entry.bounds.count == 4, entry.bounds[3] >= 0,
                  entry.camera.extrinsics.position.count == 3, entry.camera.extrinsics.quaternion.count == 4
            else { throw ProjectFileError("参考机位参数无效：\(entry.label)") }
            for file in entry.files { try ProjectStorage.checkKey(file) }
            guard entry.camera.extrinsics.coordinateSystem?.lowercased() ?? "rub" == "rub",
                  entry.camera.extrinsics.quaternion.contains(where: { $0 != 0 }) else {
                throw ProjectFileError("机位坐标或旋转无效：\(entry.label)")
            }
        }
        return entries
    }

    static func frames(in root: URL) -> [Frame] {
        guard let entries = try? entries(in: root.appendingPathComponent("frames.json")) else { return [] }
        return entries.map { entry in
            let url = try? ProjectStorage.local(entry.image, in: root)
            let image = url.flatMap { NSImage(contentsOf: $0) } ?? NSImage(size: NSSize(width: 1,height: 1))
            let k = entry.camera.intrinsics
            return Frame(label: entry.label, image: image, generated: entry.source == "generated", width: k.width, height: k.height, imageURL: url)
        }
    }
}
