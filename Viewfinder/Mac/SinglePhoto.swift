import Foundation
import ImageIO
import simd
import UniformTypeIdentifiers

enum WorkFormat: String, Codable, CaseIterable {
    case wide = "16:9", landscape = "4:3", portrait = "3:4", tall = "9:16"
    var pixels: [Int] {
        switch self {
        case .wide: [1280, 720]
        case .landscape: [960, 720]
        case .portrait: [528, 704]
        case .tall: [720, 1280]
        }
    }
    var aspect: Double { Double(pixels[0]) / Double(pixels[1]) }
    static func nearest(_ size: CGSize) -> Self {
        let ratio = log(size.width / size.height)
        return allCases.min { abs(log($0.aspect) - ratio) < abs(log($1.aspect) - ratio) }!
    }
    func rect(in size: CGSize, position: CGPoint) -> CGRect {
        let w = min(size.width, size.height * aspect), h = min(size.height, size.width / aspect)
        return CGRect(x: (size.width - w) * min(1, max(0, position.x)),
                      y: (size.height - h) * min(1, max(0, position.y)), width: w, height: h)
    }
}

struct SinglePhoto {
    let name: String
    let original: Data
    let image: CGImage
    var size: CGSize { CGSize(width: image.width, height: image.height) }

    init(url: URL) throws {
        let scoped = url.startAccessingSecurityScopedResource()
        defer { if scoped { url.stopAccessingSecurityScopedResource() } }
        try self.init(name: url.lastPathComponent, data: Data(contentsOf: url))
    }

    init(name: String, data: Data) throws {
        self.name = name
        original = data
        guard let source = CGImageSourceCreateWithData(original as CFData, nil),
              let props = CGImageSourceCopyPropertiesAtIndex(source, 0, nil) as? [CFString: Any],
              let w = props[kCGImagePropertyPixelWidth] as? Int, let h = props[kCGImagePropertyPixelHeight] as? Int,
              let upright = CGImageSourceCreateThumbnailAtIndex(source, 0, [
                kCGImageSourceCreateThumbnailFromImageAlways: true, kCGImageSourceCreateThumbnailWithTransform: true,
                kCGImageSourceThumbnailMaxPixelSize: max(w,h)
              ] as CFDictionary) else { throw ProjectFileError("无法解码所选照片。") }
        image = upright
    }

    func render(_ format: WorkFormat, position: CGPoint, to url: URL) throws {
        let area = format.rect(in: size, position: position)
        let w = format.pixels[0], h = format.pixels[1], scale = Double(w) / area.width
        guard let ctx = CGContext(data: nil, width: w, height: h, bitsPerComponent: 8, bytesPerRow: 0,
                                  space: CGColorSpace(name: CGColorSpace.sRGB)!,
                                  bitmapInfo: CGImageAlphaInfo.noneSkipLast.rawValue) else { throw CocoaError(.fileWriteUnknown) }
        ctx.setFillColor(CGColor(gray: 0, alpha: 1))
        ctx.fill(CGRect(x: 0, y: 0, width: w, height: h))
        ctx.interpolationQuality = .high
        ctx.draw(image, in: CGRect(x: -area.minX * scale, y: (area.maxY - size.height) * scale,
                                    width: size.width * scale, height: size.height * scale))
        guard let output = ctx.makeImage(), let dest = CGImageDestinationCreateWithURL(url as CFURL, UTType.png.identifier as CFString, 1, nil)
        else { throw CocoaError(.fileWriteUnknown) }
        CGImageDestinationAddImage(dest, output, nil)
        if !CGImageDestinationFinalize(dest) { throw CocoaError(.fileWriteUnknown) }
    }
}

// Atlas places an intake on the ground plane, keeping the inferred camera height.
struct PhotoAnchor: Codable, Equatable {
    let x, z, yaw: Double

    func compose(_ pose: ReferenceFrames.Entry.Camera.Pose) -> ReferenceFrames.Entry.Camera.Pose {
        let turn = simd_quatd(angle: yaw, axis: SIMD3(0,1,0))
        let p = turn.act(SIMD3<Double>(pose.position)) + SIMD3(x,0,z)
        let q = (turn * simd_quatd(vector: SIMD4<Double>(pose.quaternion))).normalized.vector
        return .init(position: [p.x,p.y,p.z], quaternion: [q.x,q.y,q.z,q.w], coordinateSystem: "rub")
    }
}

struct PoseJob: Codable, Equatable {
    let crop: String
    let position: CGPoint
    var anchor: PhotoAnchor?
    var original: String?
    var label: String? = nil
    var requestID = UUID()
    var assetID: String?
    var operationID: String?
    var failure: String?
    var terminalFailure: Bool?
}

final class MultiPhotoPreview {
    static let count = 2...64
    static let center = CGPoint(x: 0.5, y: 0.5)
    static let countMessage = "请选择同一地点、画面有重叠的 2–64 张照片。"

    struct Item {
        let file: URL
        let name: String
        let size: CGSize
        let thumbnail: CGImage
        let fileExtension: String
    }

    let folder: URL
    let items: [Item]
    let archivedPaths: [String]?

    init(urls: [URL], folder: URL, archivedPaths: [String]? = nil) throws {
        guard Self.count.contains(urls.count), archivedPaths.map({ $0.count == urls.count }) ?? true else {
            throw ProjectFileError(Self.countMessage)
        }
        self.folder = folder
        self.archivedPaths = archivedPaths
        var selected = Set<AnyHashable>()
        items = try urls.enumerated().map { index, file in
            try Task.checkCancellation()
            let scoped = file.startAccessingSecurityScopedResource()
            defer { if scoped { file.stopAccessingSecurityScopedResource() } }
            let resolved = file.resolvingSymlinksInPath().standardizedFileURL
            let identifier = (try? resolved.resourceValues(forKeys: [.fileResourceIdentifierKey]).fileResourceIdentifier) as? AnyHashable
            guard selected.insert(identifier ?? AnyHashable(resolved)).inserted else {
                throw ProjectFileError("同一张照片只能在这次导入中选择一次。")
            }
            guard let source = CGImageSourceCreateWithURL(file as CFURL, nil),
                  let info = CGImageSourceCopyPropertiesAtIndex(source, 0, nil) as? [CFString: Any],
                  let width = info[kCGImagePropertyPixelWidth] as? Int,
                  let height = info[kCGImagePropertyPixelHeight] as? Int, width > 0, height > 0,
                  let thumb = CGImageSourceCreateThumbnailAtIndex(source, 0, [
                    kCGImageSourceCreateThumbnailFromImageAlways: true,
                    kCGImageSourceCreateThumbnailWithTransform: true,
                    kCGImageSourceThumbnailMaxPixelSize: 640
                  ] as CFDictionary) else {
                throw ProjectFileError("无法打开照片「\(file.lastPathComponent)」。")
            }
            let rotated = (info[kCGImagePropertyOrientation] as? Int ?? 1) >= 5
            let ext = CGImageSourceGetType(source).flatMap { UTType($0 as String)?.preferredFilenameExtension } ?? "img"
            let fileName = file.lastPathComponent
            let prefix = "\(index + 1)-"
            let name = archivedPaths != nil && fileName.hasPrefix(prefix) ? String(fileName.dropFirst(prefix.count)) : fileName
            let copy = folder.appendingPathComponent("original-\(index + 1)")
            // Copy the bytes while the external input is accessible. Archive filenames use the true format.
            try FileManager.default.copyItem(at: resolved, to: copy)
            return Item(file: copy, name: name,
                        size: CGSize(width: rotated ? height : width, height: rotated ? width : height),
                        thumbnail: thumb, fileExtension: ext)
        }
    }

    deinit { try? FileManager.default.removeItem(at: folder) }
}

struct MultiPoseJob: Codable, Equatable {
    static let captionLimit = 16

    struct Input: Codable, Equatable {
        let id: UUID
        let label: String
        let original: String
        let crop: String
        let position: CGPoint
        var assetID: String?
    }

    var inputs: [Input]
    var anchor: PhotoAnchor?
    var requestID = UUID()
    var operationID: String?
    var captionID: UUID?
    var failure: String?
    var terminalFailure: Bool?

    var needsSubmission: Bool { operationID == nil || terminalFailure == true }
}
