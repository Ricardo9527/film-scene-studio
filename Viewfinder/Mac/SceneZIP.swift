import Foundation
import ImageIO

enum SceneZIP {
    typealias Entry = ReferenceFrames.Entry
    struct Asset: Codable { let url: String? }
    struct Depth: Codable {
        var depthAsset: Asset?
        var confidenceAsset: Asset?
        var logDepthAsset: Asset?
        var zMin: Double?
        var zMax: Double?
    }
    struct Frame: Codable { let imageAsset: Asset, camera: Entry.Camera, depth: Depth; var source: String? = nil }
    struct Scene: Codable {
        let version: Int, frames: [Frame], prompt: String
        var cachedCaption: SceneCaption?
    }

    static let fm = FileManager.default
    static func folder() throws -> URL {
        let root = fm.temporaryDirectory.appendingPathComponent(UUID().uuidString)
        try fm.createDirectory(at: root, withIntermediateDirectories: true)
        return root
    }

    // Never unpack archive paths into the filesystem. Only request declared members,
    // stream each into a generated regular file and check the ZIP reader's CRC result.
    static func run(_ executable: String, _ args: [String], in root: URL, output: URL? = nil) throws {
        let task = Process()
        task.executableURL = URL(fileURLWithPath: "/usr/bin/" + executable)
        task.currentDirectoryURL = root
        task.arguments = args
        task.standardInput = FileHandle.nullDevice
        task.environment = ["COPYFILE_DISABLE": "1", "LANG": "en_US.UTF-8"]
        var handle: FileHandle?
        if let output {
            try Data().write(to: output, options: .withoutOverwriting)
            handle = try FileHandle(forWritingTo: output)
            task.standardOutput = handle
        }
        defer { try? handle?.close() }
        try task.run()
        task.waitUntilExit()
        guard task.terminationStatus == 0 else { throw ProjectFileError("无法处理压缩素材：\(args.last ?? executable)") }
    }

    static func photo(_ url: URL, _ k: Entry.Camera.Lens) throws -> String {
        guard let src = CGImageSourceCreateWithURL(url as CFURL, nil),
              let im = CGImageSourceCreateImageAtIndex(src, 0, nil), im.width == k.width, im.height == k.height
        else { throw ProjectFileError("图片尺寸与机位不符：\(url.lastPathComponent)") }
        switch CGImageSourceGetType(src) as String? {
        case "public.jpeg": return "jpg"
        case "public.png": return "png"
        case "org.webmproject.webp": return "webp"
        default: throw ProjectFileError("图片编码不支持：\(url.lastPathComponent)")
        }
    }

    static func read(_ zip: URL, into root: URL, expected: [Int]?) throws -> [Entry] {
        let list = root.appendingPathComponent("members")
        try run("unzip", ["-Z1", zip.path], in: root, output: list)
        let names = try String(contentsOf: list, encoding: .utf8).split(separator: "\n").map(String.init)
        let members = Set(names)
        guard members.count == names.count else { throw ProjectFileError("ZIP 中有重名文件。") }
        func extract(_ path: String?, _ name: String) throws -> URL {
            guard let path, members.contains(path), !path.hasPrefix("-"),
                  path.rangeOfCharacter(from: CharacterSet(charactersIn: "*?[]\r\n")) == nil
            else { throw ProjectFileError("ZIP 缺少本地素材或路径无效：\(path ?? name)") }
            try ProjectStorage.checkKey(path)
            let output = root.appendingPathComponent(name)
            try run("unzip", ["-p", zip.path, path], in: root, output: output)
            return output
        }
        let decoder = JSONDecoder()
        var cameras: [Frame]?, scene: [Frame]?
        if members.contains("cameras.json") {
            cameras = try decoder.decode([Frame].self, from: Data(contentsOf: extract("cameras.json","cameras.json")))
        }
        if members.contains("scene.json") {
            let data = try Data(contentsOf: extract("scene.json","scene.json"))
            if let array = try? decoder.decode([Frame].self, from: data) { scene = array }
            else {
                let document = try decoder.decode(Scene.self, from: data)
                guard document.version == 1 else { throw ProjectFileError("无法读取此版本的场景清单。") }
                scene = document.frames
            }
        }
        if let cameras, let scene, cameras.count != scene.count { throw ProjectFileError("scene.json 与 cameras.json 的帧数不一致。") }
        guard let frames = scene ?? cameras else { throw ProjectFileError("ZIP 根目录缺少 scene.json 或 cameras.json。") }
        guard let first = frames.first?.camera.intrinsics else { throw ProjectFileError("空间参考包没有帧。") }
        let size = expected ?? [first.width,first.height]
        guard frames.allSatisfy({ [$0.camera.intrinsics.width,$0.camera.intrinsics.height] == size }) else {
            throw ProjectFileError("参考帧必须统一为 \(size[0]) × \(size[1])。其他尺寸请新建场景。")
        }
        return try frames.enumerated().map { i, frame in
            let k = frame.camera.intrinsics, pose = frame.camera.extrinsics
            guard pose.coordinateSystem == "rub", pose.position.count == 3, pose.quaternion.count == 4,
                  pose.quaternion.contains(where: { $0 != 0 }), k.fx > 0, k.fy > 0 else {
                throw ProjectFileError("第 \(i+1) 帧相机标定无效，需 RUB 坐标。")
            }
            let local = cameras?[i] ?? frame
            let stem = String(format: "%03d", i+1)
            let file = try extract(local.imageAsset.url, stem)
            let image = stem + "." + (try photo(file,k))
            try fm.moveItem(at: file, to: root.appendingPathComponent(image))
            var confidence: String?
            if let asset = local.depth.confidenceAsset ?? frame.depth.confidenceAsset {
                confidence = stem + "-confidence.png"
                guard try photo(extract(asset.url,confidence!),k) == "png" else { throw ProjectFileError("置信图须为 PNG。") }
            }
            let raw = stem + ".f32", output = root.appendingPathComponent(raw)
            let exr = stem + ".exr"
            if let asset = local.depth.depthAsset {
                _ = try extract(asset.url,exr)
            } else if let log = local.depth.logDepthAsset, let low = local.depth.zMin, let high = local.depth.zMax {
                let png = try extract(log.url,stem + "-log.png")
                try LinearDepth.decodeLog(png, low, high, k, to: root.appendingPathComponent(exr))
            } else { throw ProjectFileError("第 \(i+1) 帧缺少深度。") }
            let geometry = try AtlasPoseClient.convertDepth(root.appendingPathComponent(exr), lens:k, to:output)
            return Entry(label:"机位 \(i+1)", source: frame.source ?? local.source, image:image, depth:raw, confidence:confidence, linear:exr,
                         bounds:[0,0,0,geometry.radius], focusDistance:geometry.focus, camera:frame.camera)
        }
    }

    struct Options {
        var spatial = true, splats = true, includeHidden = false
        func selected(_ count:Int, hidden:[Int]) -> [Int] {
            let excluded = Set(hidden)
            return spatial ? (0..<count).filter { includeHidden || !excluded.contains($0) } : []
        }
    }

    struct Report {
        let url: URL
        let frames, splats: Int
        let failures: [String]
        var total: Int { frames + splats }
    }

    // Read only selected assets from an independent project handle. A missing frame
    // must not prevent the rest of the archive from being exported.
    static func export(project:URL, session:SessionRecord, options:Options, to output:URL) throws -> Report {
        let storage = try ProjectStorage(open:project)
        let prefix = ProjectStorage.sessionPrefix(session.id)
        let media = session.viewfinderMedia
        var entries = [Entry](), failures = [String]()
        if options.spatial, media?.referenceFrames != nil {
            do {
                let all = try storage.sessionEntries(session)
                let included = Set(options.selected(all.count,hidden:media?.hiddenFrames ?? []))
                let order = session.sceneHierarchy?.photoOrder(all) ?? Array(all.indices)
                entries = order.filter(included.contains).map { all[$0] }
            } catch { failures.append("参考帧清单 · " + error.localizedDescription) }
        }
        let spz = options.splats ? (media?.splatPaths ?? []).map { prefix + $0 } : []
        return try package(entries, splatKeys:spz, prompt:media?.importedPrompt ?? session.viewfinderStart?.prompt ?? "",
                           caption:media?.caption, failures:failures, to:output) { name,isSplat,dir in
            let key = isSplat ? name : prefix + name
            try ProjectStorage.checkKey(key)
            let file = dir.appendingPathComponent(UUID().uuidString + "." + (name as NSString).pathExtension)
            try ProjectArchive(project).extract(key,to:file)
            return file
        }
    }

    @discardableResult
    static func write(from root: URL, splat: URL?, to output: URL) throws -> Report {
        let entries = try ReferenceFrames.entries(in:root.appendingPathComponent("frames.json"))
        return try package(entries,splatKeys:splat.map { [$0.path] } ?? [], prompt:"",caption:nil,failures:[],to:output) {
            name,isSplat,_ in isSplat ? URL(fileURLWithPath:name) : try ProjectStorage.local(name,in:root)
        }
    }

    private final class Results: @unchecked Sendable {
        let lock = NSLock()
        var frames = [Int:Frame](), splats = [Int:String](), errors = [Int:String]()
    }

    private static func package(_ entries:[Entry], splatKeys:[String], prompt:String, caption:SceneCaption?,
                                failures:[String], to output:URL,
                                resolve:@escaping @Sendable (String,Bool,URL) throws -> URL) throws -> Report {
        let tmp = try folder()
        defer { try? fm.removeItem(at:tmp) }
        let payload = tmp.appendingPathComponent("payload")
        try fm.createDirectory(at:payload,withIntermediateDirectories:true)
        let results = Results()
        DispatchQueue.concurrentPerform(iterations:entries.count + splatKeys.count) { i in
            let work = tmp.appendingPathComponent(String(i))
            defer { try? fm.removeItem(at:work) }
            do {
                try fm.createDirectory(at:work,withIntermediateDirectories:true)
                if i >= entries.count {
                    let j = i - entries.count
                    let file = try resolve(splatKeys[j],true,work)
                    guard (try file.resourceValues(forKeys:[.fileSizeKey]).fileSize ?? 0) > 0 else { throw ProjectFileError("SPZ 为空") }
                    let path = String(format:"splats/%02d-scene.spz",j+1)
                    try fm.createDirectory(at:payload.appendingPathComponent("splats"),withIntermediateDirectories:true)
                    try fm.copyItem(at:file,to:payload.appendingPathComponent(path))
                    results.lock.withLock { results.splats[j] = path }
                    return
                }
                let e = entries[i], k = e.camera.intrinsics
                guard k.width == entries[0].camera.intrinsics.width, k.height == entries[0].camera.intrinsics.height else {
                    throw ProjectFileError("画幅不一致")
                }
                let stem = String(format:"%03d",i+1)
                let rgb = try resolve(e.image,false,work)
                let name = stem + "." + (try photo(rgb,k))
                let exr = stem + "-depth.exr", target = work.appendingPathComponent(exr)
                if let linear = e.linear { try fm.copyItem(at:resolve(linear,false,work),to:target) }
                else { try LinearDepth.convert(resolve(e.depth,false,work), k, to:target) }
                _ = try AtlasPoseClient.convertDepth(target,lens:k,to:work.appendingPathComponent("verify.f32"))
                var depth = Depth(depthAsset:Asset(url:exr))
                var files = [(rgb,name),(target,exr)]
                if let c = e.confidence {
                    let filename = stem + "-confidence.png", source = try resolve(c,false,work)
                    guard try photo(source,k) == "png" else { throw ProjectFileError("置信图须为 PNG。") }
                    files.append((source,filename))
                    depth.confidenceAsset = Asset(url:filename)
                }
                var pose = e.camera.extrinsics
                pose.coordinateSystem = "rub"
                let frame = Frame(imageAsset:Asset(url:name),camera:Entry.Camera(intrinsics:k,extrinsics:pose),depth:depth,source:e.source)
                do {
                    for (file,path) in files { try fm.copyItem(at:file,to:payload.appendingPathComponent(path)) }
                } catch {
                    for (_,path) in files { try? fm.removeItem(at:payload.appendingPathComponent(path)) }
                    throw error
                }
                results.lock.withLock { results.frames[i] = frame }
            } catch {
                let label = i < entries.count ? entries[i].label : "SPZ " + String(i-entries.count+1)
                results.lock.withLock { results.errors[i] = label + " · " + error.localizedDescription }
            }
        }
        let frames = results.frames.sorted { $0.key < $1.key }.map(\.value)
        let splats = results.splats.sorted { $0.key < $1.key }.map { ["url":$0.value] }
        let errors = failures + results.errors.sorted { $0.key < $1.key }.map(\.value)
        guard !frames.isEmpty || !splats.isEmpty else { throw ProjectFileError(errors.first ?? "没有可导出的项目。") }
        let data = try JSONEncoder().encode(frames)
        try data.write(to:payload.appendingPathComponent("cameras.json"))
        let cached = try JSONSerialization.jsonObject(with:JSONEncoder().encode(caption),options:.fragmentsAllowed)
        let scene: [String:Any] = ["version":1,"frames":try JSONSerialization.jsonObject(with:data),"prompt":prompt,"cachedCaption":cached]
        let index: [String:Any] = ["version":1,"spatial":frames.count,"splats":splats]
        try JSONSerialization.data(withJSONObject:index).write(to:payload.appendingPathComponent("export.json"))
        try JSONSerialization.data(withJSONObject:scene).write(to:payload.appendingPathComponent("scene.json"))
        let zip = tmp.appendingPathComponent("export.zip")
        try run("zip",["-q","-X","-r",zip.path,"."],in:payload)
        try Data(contentsOf:zip,options:.mappedIfSafe).write(to:output,options:.atomic)
        return Report(url:output,frames:frames.count,splats:splats.count,failures:errors)
    }
}
