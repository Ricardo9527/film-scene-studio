import Foundation
import ImageIO

/// One atomic, authenticated checkpoint per complete asset. Authorization is
/// checked against the ledger and the operation's output list before every use.
struct AtlasDownload {
    let client:AtlasPoseClient
    let asset:String
    let url:URL?
    let directory:URL?
    let expected:String
    let identity:String
    let lens:ReferenceFrames.Entry.Camera.Lens?
    let logarithmic:Bool

    struct Payload {
        let data:Data
        let digest:String
        let checkpoint:String
    }

    // Check the decoded plane, including old checkpoints that were accepted
    // on signature bytes alone. A valid file signature says nothing about Z.
    private func valid(_ data:Data) -> Bool {
        Self.validImage(data, expected:expected, lens:lens, logarithmic:logarithmic)
    }

    static func validImage(_ data:Data, expected:String, lens:ReferenceFrames.Entry.Camera.Lens? = nil,
                           logarithmic:Bool = false, allowJPEG:Bool = true) -> Bool {
        let linear = expected == "image/x-exr"
        if !linear && expected != "image/png" { return !data.isEmpty }
        if linear {
            guard data.starts(with:[118,47,49,1]) else { return false }
        } else if !data.starts(with:[137,80,78,71,13,10,26,10]) &&
                  (!allowJPEG || logarithmic || !data.starts(with:[255,216,255])) { return false }
        guard let source = CGImageSourceCreateWithData(data as CFData,nil),
              let image = CGImageSourceCreateImageAtIndex(source,0,nil),
              lens == nil || (image.width == lens?.width && image.height == lens?.height),
              let buffer = image.dataProvider?.data, let bytes = CFDataGetBytePtr(buffer),
              CFDataGetLength(buffer) >= image.bytesPerRow * image.height,
              CGImageSourceGetStatusAtIndex(source,0) == .statusComplete else { return false }
        if !linear && !logarithmic { return true }
        defer { withExtendedLifetime(buffer) {} }
        let bits = image.bitsPerComponent
        guard image.bitsPerPixel == bits, image.bytesPerRow >= image.width * bits / 8,
              linear ? ([16,32].contains(bits) && image.bitmapInfo.contains(.floatComponents))
                     : [8,16].contains(bits) else { return false }
        let big = [CGBitmapInfo.byteOrder16Big,.byteOrder32Big].contains(image.bitmapInfo.intersection(.byteOrderMask))
        for y in 0..<image.height {
            let row = UnsafeRawPointer(bytes.advanced(by:y * image.bytesPerRow))
            for x in 0..<image.width {
                if logarithmic {
                    if bits == 8 ? row.load(fromByteOffset:x,as:UInt8.self) != 0 :
                        row.loadUnaligned(fromByteOffset:x*2,as:UInt16.self) != 0 { return true }
                } else {
                    let z:Float
                    if bits == 32 {
                        let value = row.loadUnaligned(fromByteOffset:x*4,as:UInt32.self)
                        z = Float(bitPattern:big ? value.bigEndian : value.littleEndian)
                    } else {
                        let value = row.loadUnaligned(fromByteOffset:x*2,as:UInt16.self)
                        z = Float(Float16(bitPattern:big ? value.bigEndian : value.littleEndian))
                    }
                    if z.isFinite && z > 0 { return true }
                }
            }
        }
        return false
    }

    private var index:String { ChiselAssetSigner(client.key).index("download/v1/" + identity + "/" + asset) }
    private var file:URL? { directory?.appendingPathComponent(index + ".asset") }

    // Never evict a different asset or a newer replacement after a delayed
    // decoder error in WebKit. The original log PNG owns the checkpoint.
    func invalidate(_ checkpoint:String) throws {
        guard let file, let handle = try? FileHandle(forReadingFrom:file) else { return }
        defer { try? handle.close() }
        if try handle.read(upToCount:64) == Data(checkpoint.utf8) { try FileManager.default.removeItem(at:file) }
    }

    func bytes(verified:String? = nil) async throws -> Payload {
        let signer = ChiselAssetSigner(client.key)
        func payload(_ data:Data) -> Payload {
            let digest = ChiselAtlasPending.digest(data)
            return Payload(data:data,digest:digest,checkpoint:signer.index(index + "/" + digest))
        }
        try Task.checkCancellation()
        if let file, let data = try? Data(contentsOf:file,options:.mappedIfSafe) {
            if data.count > 64 {
                let saved = payload(data.dropFirst(64))
                // Skip re-decoding only when the freshly authenticated bytes
                // match the checkpoint already decoded in this prefetch.
                if data.prefix(64).elementsEqual(saved.checkpoint.utf8),
                   verified == saved.checkpoint || valid(saved.data) { return saved }
            }
            try FileManager.default.removeItem(at:file)
        }
        try Task.checkCancellation()
        let raw = try await client.outputBytes(asset,direct:url)
        guard valid(raw) else { throw ProjectFileError("Atlas 返回的素材格式或深度无效，请继续下载原任务。") }
        let result = payload(raw)
        if let directory, let file {
            try Task.checkCancellation()
            try FileManager.default.createDirectory(at:directory,withIntermediateDirectories:true,
                                                    attributes:[.posixPermissions:0o700])
            try (Data(result.checkpoint.utf8) + raw).write(to:file,options:.atomic)
        }
        return result
    }
}
