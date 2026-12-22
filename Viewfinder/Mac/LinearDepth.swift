import Foundation
import ImageIO

enum LinearDepth {
    typealias Lens = ReferenceFrames.Entry.Camera.Lens
    static func decodeLog(_ png: URL, _ low: Double, _ high: Double, _ k: Lens, to target: URL,
                          noSurfaceAtZero: Bool = false) throws {
        guard low.isFinite, high.isFinite, low > 0, high >= low,
              let src = CGImageSourceCreateWithURL(png as CFURL,nil),
              let im = CGImageSourceCreateImageAtIndex(src,0,nil), im.width == k.width, im.height == k.height,
              [8,16].contains(im.bitsPerPixel), im.bitsPerComponent == im.bitsPerPixel,
              let data = im.dataProvider?.data, let bytes = CFDataGetBytePtr(data),
              im.bytesPerRow >= k.width * im.bitsPerPixel / 8,
              CFDataGetLength(data) >= im.bytesPerRow * k.height else {
            throw ProjectFileError("对数深度需要与照片同尺寸的 8 或 16 位灰度 PNG 和有效的深度范围。")
        }
        let sixteenBit = im.bitsPerPixel == 16
        let littleEndian = im.bitmapInfo.contains(.byteOrder16Little)
        let white = sixteenBit ? 65535 : 255
        let table = (0...white).map { sample -> Float16 in
            if sample == 0 && noSurfaceAtZero { return 0 }
            return Float16(low * pow(high/low,1-Double(sample)/Double(white)))
        }
        var values = [Float16]()
        values.reserveCapacity(k.width * k.height)
        for y in 0..<k.height {
            for x in 0..<k.width {
                let offset = y * im.bytesPerRow + x * (sixteenBit ? 2 : 1)
                let a = Int(bytes[offset])
                let sample: Int
                if sixteenBit {
                    let b = Int(bytes[offset+1])
                    sample = littleEndian ? a | (b << 8) : (a << 8) | b
                } else { sample = a }
                values.append(table[sample])
            }
        }
        try write(values,k,to:target)
    }

    static func convert(_ source: URL, _ k: Lens, to target: URL, requirePositive: Bool = false) throws {
        let raw = target.deletingLastPathComponent().appendingPathComponent(UUID().uuidString)
        defer { try? FileManager.default.removeItem(at:raw) }
        if source.pathExtension != "f32" {
            try SceneZIP.run("gzip",["-dc",source.path],in:raw.deletingLastPathComponent(),output:raw)
        }
        let data = try Data(contentsOf:source.pathExtension == "f32" ? source : raw)
        guard data.count == k.width*k.height*4 else { throw ProjectFileError("深度采样数与机位不符。") }
        let values = data.withUnsafeBytes { $0.bindMemory(to:Float.self).map { Float16($0) } }
        if requirePositive && !values.contains(where: { $0.isFinite && $0 > 0 }) {
            throw ProjectFileError("深度图缺少有效采样。")
        }
        try write(values,k,to:target)
    }

    static func scaleRaw(_ source: URL, _ k: Lens, by scale: Double, to target: URL) throws {
        let raw = target.deletingLastPathComponent().appendingPathComponent(UUID().uuidString)
        defer { try? FileManager.default.removeItem(at:raw) }
        if source.pathExtension != "f32" {
            try SceneZIP.run("gzip",["-dc",source.path],in:raw.deletingLastPathComponent(),output:raw)
        }
        var data = try Data(contentsOf:source.pathExtension == "f32" ? source : raw)
        guard data.count == k.width*k.height*4 else { throw ProjectFileError("深度采样数与机位不符。") }
        data.withUnsafeMutableBytes { buffer in
            let values = buffer.bindMemory(to:Float.self)
            for i in values.indices { values[i] *= Float(scale) }
        }
        try data.write(to:target)
    }

    static func write(_ grid: [Float16], _ k: Lens, to target: URL) throws {
        let data = grid.withUnsafeBytes { Data($0) }
        try write(data,k,bits:16,rowBytes:k.width*2,bitmapInfo:[.byteOrder16Little,.floatComponents],to:target)
    }

    private static func write(_ data: Data, _ k: Lens, bits: Int, rowBytes: Int,
                              bitmapInfo: CGBitmapInfo, to target: URL) throws {
        guard let provider = CGDataProvider(data:data as CFData),
              let image = CGImage(width:k.width,height:k.height,bitsPerComponent:bits,bitsPerPixel:bits,
                  bytesPerRow:rowBytes,space:CGColorSpace(name:CGColorSpace.linearGray)!,
                  bitmapInfo:bitmapInfo,provider:provider,decode:nil,shouldInterpolate:false,intent:.defaultIntent),
              let dest = CGImageDestinationCreateWithURL(target as CFURL,"com.ilm.openexr-image" as CFString,1,nil)
        else { throw ProjectFileError("无法创建线性深度图。") }
        CGImageDestinationAddImage(dest,image,nil)
        guard CGImageDestinationFinalize(dest) else { throw ProjectFileError("写入 EXR 失败。") }
    }
}

extension LinearDepth {
    static func normalizedMaskRect(_ rect: CGRect) -> CGRect? {
        guard [rect.origin.x, rect.origin.y, rect.size.width, rect.size.height].allSatisfy(\.isFinite) else { return nil }
        let bounds = CGRect(x:0,y:0,width:1,height:1)
        let rect = rect.standardized
        let clipped = bounds.contains(rect) ? rect : bounds.intersection(rect)
        return clipped.isEmpty ? nil : clipped
    }

    // CGRect and raw depth rows both use the upper-left image origin.
    static func writeMasked(_ entry: ReferenceFrames.Entry, storage: ProjectStorage, session: UUID,
                            rects: [CGRect], folder: URL) throws -> URL {
        let rects = rects.compactMap(normalizedMaskRect)
        guard !rects.isEmpty else { throw ProjectFileError("请先在画面内框选修改区域。") }
        let prefix = ProjectStorage.sessionPrefix(session), k = entry.camera.intrinsics
        var bytes: Data
        let bits: Int, rowBytes: Int
        let bitmapInfo: CGBitmapInfo
        if let linear = entry.linear {
            let url = try storage.resource(prefix+linear)
            guard let source = CGImageSourceCreateWithURL(url as CFURL,nil),
                  let image = CGImageSourceCreateImageAtIndex(source,0,nil),
                  image.width == k.width, image.height == k.height,
                  [16,32].contains(image.bitsPerComponent), image.bitsPerPixel == image.bitsPerComponent,
                  image.bitmapInfo.contains(.floatComponents), image.bytesPerRow >= k.width*image.bitsPerPixel/8,
                  let samples = image.dataProvider?.data, CFDataGetLength(samples) >= image.bytesPerRow*k.height else {
                throw ProjectFileError("线性 EXR 的尺寸或通道无效：\(url.lastPathComponent)")
            }
            bytes = samples as Data
            bits = image.bitsPerComponent
            rowBytes = image.bytesPerRow
            bitmapInfo = image.bitmapInfo
        } else {
            let archived = try storage.resource(prefix+entry.depth)
            let source: URL
            if archived.pathExtension == "f32" { source = archived }
            else {
                let raw = folder.appendingPathComponent("original.f32")
                try SceneZIP.run("gzip",["-dc",archived.path],in:folder,output:raw)
                source = raw
            }
            bytes = try Data(contentsOf:source)
            bits = 32
            rowBytes = k.width * MemoryLayout<Float>.size
            bitmapInfo = [.byteOrder32Little,.floatComponents]
            guard bytes.count == rowBytes*k.height else {
                throw ProjectFileError("原机位深度采样数与照片不一致。")
            }
        }

        let pixelRects = rects.map { rect in
            let x = max(0,Int(floor(rect.minX*CGFloat(k.width))))..<min(k.width,Int(ceil(rect.maxX*CGFloat(k.width))))
            let y = max(0,Int(floor(rect.minY*CGFloat(k.height))))..<min(k.height,Int(ceil(rect.maxY*CGFloat(k.height))))
            return (x:x,y:y)
        }.sorted { $0.x.lowerBound < $1.x.lowerBound }
        let pixelBytes = bits/8
        bytes.withUnsafeMutableBytes { (buffer: UnsafeMutableRawBufferPointer) in
            guard let base = buffer.baseAddress else { return }
            let firstRow = pixelRects.map(\.y.lowerBound).min() ?? 0
            let endRow = pixelRects.map(\.y.upperBound).max() ?? 0
            for y in firstRow..<endRow {
                let row = base.advanced(by:y*rowBytes)
                var end = 0
                for rect in pixelRects where rect.y.contains(y) {
                    let start = max(end,rect.x.lowerBound)
                    guard start < rect.x.upperBound else { continue }
                    end = rect.x.upperBound
                    row.advanced(by:start*pixelBytes)
                        .initializeMemory(as:UInt8.self,repeating:0,count:(end-start)*pixelBytes)
                }
            }
        }
        let out = folder.appendingPathComponent("masked.exr")
        try write(bytes,k,bits:bits,rowBytes:rowBytes,bitmapInfo:bitmapInfo,to:out)
        return out
    }
}
