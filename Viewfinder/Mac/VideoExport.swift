import AVFoundation
import ImageIO
import UniformTypeIdentifiers
import simd

enum VideoExport {
    enum Mode:String, CaseIterable {
        case movie = "下载 MP4", png = "当前帧 PNG", assets = "素材包 ZIP"
        case composition = "合成展示 MP4", still = "合成展示 PNG", path = "相机路径 MP4", diagram = "相机路径 PNG"
        var ext:String {
            switch self { case .assets:return "zip"; case .png,.still,.diagram:return "png"; default:return "mp4" }
        }
    }
    static func write(_ project:URL,_ id:UUID,_ take:VideoTake,_ mode:Mode,_ index:Int,_ target:URL) async throws {
        let tmp = try SceneZIP.folder()
        defer { try? FileManager.default.removeItem(at:tmp) }
        let archive = try ProjectArchive(project)
        let root = tmp.appendingPathComponent("assets")
        let prefix = ProjectStorage.sessionPrefix(id)
        let output = tmp.appendingPathComponent("export."+mode.ext)
        let cameras = take.outputCameras
        guard let lens = cameras.first?.intrinsics, take.done, take.fps > 0 else { throw ProjectFileError("没有可导出的成片。") }
        let width = lens.width, height = lens.height
        func read(_ i:Int) throws -> CGImage {
            let file = root.appendingPathComponent(String(format:"outputs/frame-%04d.png",i+1))
            try archive.extract(prefix+take.image(i),to:file)
            guard let source = CGImageSourceCreateWithURL(file as CFURL,nil), let image = CGImageSourceCreateImageAtIndex(source,0,nil)
            else { throw ProjectFileError("无法打开第 \(i+1) 帧。") }
            if mode == .assets && CGImageSourceGetType(source) as String? != "public.png" { try png(image,file) }
            return image
        }
        func draw(_ i:Int,_ context:CGContext) throws {
            let rect = CGRect(x:0,y:0,width:width,height:height)
            if mode != .path && mode != .diagram { context.draw(try read(i),in:rect) }
            if [.composition,.still,.path,.diagram].contains(mode) {
                diagram(cameras,i,context,rect,mode == .composition || mode == .still)
            }
        }
        if mode.ext == "png" {
            guard let c = CGContext(data:nil,width:width,height:height,bitsPerComponent:8,bytesPerRow:0,
                space:CGColorSpaceCreateDeviceRGB(),bitmapInfo:CGImageAlphaInfo.noneSkipLast.rawValue) else { throw ProjectFileError("无法建立画布。") }
            try draw(min(cameras.count-1,max(0,index)),c)
            guard let image = c.makeImage() else { throw ProjectFileError("无法读取画面。") }
            try png(image,output)
        } else {
            let movie = mode == .assets ? root.appendingPathComponent("video.mp4") : output
            try FileManager.default.createDirectory(at:root,withIntermediateDirectories:true)
            try await encode(movie,width,height,cameras.count,take.fps,draw)
            if mode == .assets {
                try package(archive,prefix,take,root)
                try SceneZIP.run("zip",["-q","-X","-r",output.path,"."],in:root)
            }
        }
        try Data(contentsOf:output,options:.mappedIfSafe).write(to:target,options:.atomic)
    }
    private static func png(_ image:CGImage,_ file:URL) throws {
        guard let dest = CGImageDestinationCreateWithURL(file as CFURL,UTType.png.identifier as CFString,1,nil) else { throw ProjectFileError("无法写入 PNG。") }
        CGImageDestinationAddImage(dest,image,nil)
        guard CGImageDestinationFinalize(dest) else { throw ProjectFileError("保存 PNG 失败。") }
    }
    private static func package(_ archive:ProjectArchive,_ prefix:String,_ take:VideoTake,_ root:URL) throws {
        struct Item:Encodable { let imageAsset:SceneZIP.Asset,camera:RenderCamera,depth:SceneZIP.Depth? }
        struct Manifest:Encodable {
            let version = 1
            let fps:Double,inputs:[Item],frames:[Item],requestId:String?,promptUsed:String?
            let videoAsset = SceneZIP.Asset(url:"video.mp4")
            let settings:Settings
            struct Settings:Encodable { let seed:Int,prompt:String,enhancePrompt:Bool,returnDepth:Bool }
        }
        var inputs = [Item]()
        for (i,e) in take.references.enumerated() {
            let stem = String(format:"inputs/frame-%04d",i+1)
            let original = root.appendingPathComponent(stem)
            try archive.extract(prefix+e.image,to:original)
            let name = stem+"."+(try SceneZIP.photo(original,e.camera.intrinsics))
            try FileManager.default.moveItem(at:original,to:root.appendingPathComponent(name))
            let depth = stem+"-depth.exr", url = root.appendingPathComponent(depth)
            if let linear = e.linear { try archive.extract(prefix+linear,to:url) }
            else {
                let raw = root.appendingPathComponent(stem+".f32")
                try archive.extract(prefix+e.depth,to:raw)
                try LinearDepth.convert(raw,e.camera.intrinsics,to:url)
                try FileManager.default.removeItem(at:raw)
            }
            inputs.append(Item(imageAsset:.init(url:name),camera:e.camera,depth:.init(depthAsset:.init(url:depth))))
        }
        let frames = try take.outputCameras.enumerated().map { i,c in
            let stem = String(format:"outputs/frame-%04d",i+1)
            var depth: SceneZIP.Depth?
            if take.hasDepth {
                let name = stem+"-depth.exr"
                try archive.extract(prefix+take.depth(i),to:root.appendingPathComponent(name))
                depth = .init(depthAsset:.init(url:name))
            }
            return Item(imageAsset:.init(url:stem+".png"),camera:c,depth:depth)
        }
        let scene = Manifest(fps:take.fps,inputs:inputs,frames:frames,requestId:take.operation,promptUsed:take.promptUsed,
                             settings:.init(seed:take.seed,prompt:take.prompt,enhancePrompt:take.enhance,returnDepth:take.hasDepth))
        try JSONEncoder().encode(scene).write(to:root.appendingPathComponent("scene.json"))
    }
    private static func diagram(_ cameras:[RenderCamera],_ i:Int,_ c:CGContext,_ rect:CGRect,_ inset:Bool) {
        let side = min(rect.width,rect.height)
        let box = inset ? CGRect(x:side*0.04,y:side*0.04,width:side*0.34,height:side*0.34) : rect
        c.setFillColor(inset ? StudioTheme.Export.diagramInset : StudioTheme.Export.diagram); c.fill(box)
        func project(_ v:SIMD3<Double>) -> CGPoint { CGPoint(x:v.x-v.z*0.55,y:v.y-v.z*0.45-v.x*0.24) }
        let points = cameras.map { project(SIMD3<Double>($0.extrinsics.position)) }
        let bounds = points.reduce(CGRect.null) { $0.union(CGRect(origin:$1,size:.zero)) }
        let scale = min(box.width/max(0.001,bounds.width),box.height/max(0.001,bounds.height))*0.72
        let path = points.map { CGPoint(x:box.midX+($0.x-bounds.midX)*scale,y:box.midY+($0.y-bounds.midY)*scale) }
        c.setStrokeColor(StudioTheme.Export.path); c.setLineWidth(3)
        c.addLines(between:path); c.strokePath()
        let q = simd_quatd(vector:SIMD4<Double>(cameras[i].extrinsics.quaternion))
        let dir = project(q.act([0,0,-1]))
        c.translateBy(x:path[i].x,y:path[i].y); c.rotate(by:atan2(dir.y,dir.x))
        let r = min(box.width,box.height)*0.055
        c.setFillColor(StudioTheme.Export.camera)
        c.addLines(between:[CGPoint(x:r,y:0),CGPoint(x:-r*0.6,y:r*0.65),CGPoint(x:-r*0.6,y:-r*0.65)])
        c.fillPath()
    }
    private static func encode(_ url:URL,_ w:Int,_ h:Int,_ count:Int,_ fps:Double,_ draw:(Int,CGContext)throws->Void) async throws {
        let writer = try AVAssetWriter(outputURL:url,fileType:.mp4)
        let input = AVAssetWriterInput(mediaType:.video,outputSettings:[AVVideoCodecKey:AVVideoCodecType.h264,AVVideoWidthKey:w,AVVideoHeightKey:h])
        let adaptor = AVAssetWriterInputPixelBufferAdaptor(assetWriterInput:input,sourcePixelBufferAttributes:[
            kCVPixelBufferPixelFormatTypeKey as String:kCVPixelFormatType_32BGRA,kCVPixelBufferWidthKey as String:w,kCVPixelBufferHeightKey as String:h])
        writer.add(input)
        let error = ProjectFileError("无法编码视频。")
        guard writer.startWriting() else { throw writer.error ?? error }
        writer.startSession(atSourceTime:.zero)
        defer { if writer.status == .writing { writer.cancelWriting() } }
        func time(_ i:Int) -> CMTime { CMTime(seconds:Double(i)/fps,preferredTimescale:600000) }
        for i in 0..<count {
            while !input.isReadyForMoreMediaData {
                guard writer.status == .writing else { throw writer.error ?? error }
                try await Task.sleep(for:.milliseconds(1))
            }
            try autoreleasepool {
                var buffer:CVPixelBuffer?
                guard let pool = adaptor.pixelBufferPool,CVPixelBufferPoolCreatePixelBuffer(nil,pool,&buffer) == kCVReturnSuccess,let buffer else { throw error }
                CVPixelBufferLockBaseAddress(buffer,[])
                do {
                    defer { CVPixelBufferUnlockBaseAddress(buffer,[]) }
                    guard let c = CGContext(data:CVPixelBufferGetBaseAddress(buffer),width:w,height:h,bitsPerComponent:8,
                        bytesPerRow:CVPixelBufferGetBytesPerRow(buffer),space:CGColorSpaceCreateDeviceRGB(),
                        bitmapInfo:CGBitmapInfo.byteOrder32Little.rawValue | CGImageAlphaInfo.noneSkipFirst.rawValue) else { throw error }
                    try draw(i,c)
                }
                guard adaptor.append(buffer,withPresentationTime:time(i)) else { throw writer.error ?? error }
            }
        }
        writer.endSession(atSourceTime:time(count))
        input.markAsFinished()
        await writer.finishWriting()
        guard writer.status == .completed else { throw writer.error ?? error }
    }
}
