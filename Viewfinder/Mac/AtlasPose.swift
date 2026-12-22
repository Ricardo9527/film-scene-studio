import Foundation
import ImageIO

struct AtlasPoseClient {
    let key: String
    let network: URLSession
    let reads: AtlasReadPool
    init(key: String, network: URLSession = URLSession(configuration: .ephemeral), reads:AtlasReadPool = .shared) {
        self.reads = reads
        self.key = key
        self.network = network
    }

    struct Identifier: Decodable { let id: String }
    struct Asset: Codable { let assetId: String }
    struct Frame: Codable {
        let imageAsset: Asset, camera: ReferenceFrames.Entry.Camera, depth: Depth
        let centroidWorld: [Double]?
        let maskAsset: Asset?
        struct Depth: Codable { let depthAsset: Asset, confidenceAsset: Asset? }
    }
    struct Operation: Decodable {
        let id: String, done: Bool
        let response: Result?, error: Problem?
        struct Result: Decodable { let frames: [Frame] }
        struct Problem: Decodable { let message: String?; let code: Int? }
    }
    struct Rejected: LocalizedError { let errorDescription: String? }
    struct TerminalError: LocalizedError {
        let errorDescription: String?
    }

    private func data(_ request: URLRequest, requireOK: Bool = false) async throws -> Data {
        let path = request.url?.lastPathComponent ?? ""
        let readOnly = request.httpMethod == "GET" || path.hasSuffix(":wait") || path.hasSuffix(":createReadUrl")
        let (data, response) = try await readOnly ? reads.data(request,network:network) : network.data(for:request)
        guard let http = response as? HTTPURLResponse else { throw URLError(.badServerResponse) }
        if [429,503].contains(http.statusCode), request.url?.lastPathComponent == "tasks:posedImages2Splats" {
            if http.statusCode == 429 { throw Rejected(errorDescription:"服务繁忙，请稍后继续原任务。") }
            throw ProjectFileError("服务繁忙，请稍后继续原任务。")
        }
        if [400,422].contains(http.statusCode), request.url?.lastPathComponent == "tasks:posedImages2Splats" {
            throw TerminalError(errorDescription:"Atlas 未接受重建请求，请检查参考图、深度和机位。")
        }
        if http.statusCode == 422 && request.url?.lastPathComponent == "tasks:atlasGenerate" {
            throw TerminalError(errorDescription:"Atlas 未接受这次渲染（422）。请检查本次参考图与深度的尺寸、目标机位和视图预算，调整后重新提交。")
        }
        guard (requireOK ? http.statusCode == 200 : (200..<300).contains(http.statusCode)) else {
            let message = "Atlas 请求失败（HTTP \(http.statusCode)）。" +
                ([401,403].contains(http.statusCode) ? "请检查设置中的 API Key 及权限。" :
                    http.statusCode == 402 ? "请检查项目余额。" : "请稍后重试。")
            if request.url?.lastPathComponent.hasPrefix("tasks:") == true,
               [400,401,402,403,422,429].contains(http.statusCode) { throw Rejected(errorDescription:message) }
            throw ProjectFileError(message)
        }
        return data
    }

    func post<T: Decodable>(_ path: String, _ body: [String: Any], idempotency: String? = nil) async throws -> T {
        let base = URL(string: "https://api.atlas.worldlabs.ai/api/v2/")!
        var req = URLRequest(url: base.appendingPathComponent(path))
        req.httpMethod = "POST"
        req.setValue(key, forHTTPHeaderField: "WLT-Api-Key")
        req.setValue(idempotency, forHTTPHeaderField: "Idempotency-Key")
        req.setValue("application/json", forHTTPHeaderField: "Content-Type")
        req.httpBody = try JSONSerialization.data(withJSONObject: body, options: [.sortedKeys])
        return try JSONDecoder().decode(T.self, from: await data(req))
    }

    func get<T: Decodable>(_ path: String) async throws -> T {
        let base = URL(string: "https://api.atlas.worldlabs.ai/api/v2/")!
        var request = URLRequest(url:base.appendingPathComponent(path))
        request.setValue(key,forHTTPHeaderField:"WLT-Api-Key")
        return try JSONDecoder().decode(T.self,from:await data(request))
    }

    /// Only an authoritative, well-formed batch response establishes absence.
    func existingAssets(_ ids: Set<String>) async throws -> Set<String> {
        struct Record: Decodable { let id: String, state: String }
        struct Batch: Decodable { let assets: [Record] }
        let list = Array(ids)
        return try await withThrowingTaskGroup(of:Set<String>.self) { group in
            for start in stride(from:0,to:list.count,by:100) {
                let batch = list[start..<min(start+100,list.count)]
                group.addTask {
                    var url = URLComponents(string:"https://api.atlas.worldlabs.ai/api/v2/assets:batchGet")!
                    url.queryItems = batch.map { URLQueryItem(name:"ids",value:$0) }
                    var request = URLRequest(url:url.url!,cachePolicy:.reloadIgnoringLocalCacheData)
                    request.setValue(key,forHTTPHeaderField:"WLT-Api-Key")
                    let bytes = try await data(request,requireOK:true)
                    let records = try JSONDecoder().decode(Batch.self,from:bytes).assets
                    let found = Set(records.map { $0.id })
                    guard found.count == records.count, found.isSubset(of:batch) else {
                        throw URLError(.cannotParseResponse)
                    }
                    // A deleted asset can be replaced. Never guess when the
                    // service reports an incomplete or unfamiliar state.
                    guard records.allSatisfy({ $0.state == "READY" || $0.state == "DELETED" }) else {
                        throw ProjectFileError("Atlas 素材状态尚未就绪，请稍后再试。")
                    }
                    return Set(records.compactMap { $0.state == "READY" ? $0.id : nil })
                }
            }
            var present = Set<String>()
            for try await found in group { present.formUnion(found) }
            return present
        }
    }

    func upload(_ file: URL, requestID: UUID) async throws -> String {
        let base64 = try Data(contentsOf: file).base64EncodedString()
        let asset: Identifier = try await post("assets", ["asset": ["displayName": "viewfinder-crop.png",
            "base64": "data:image/png;base64," + base64]], idempotency: "photo-" + requestID.uuidString)
        return asset.id
    }

    func submit(asset: String, format: WorkFormat, requestID: UUID) async throws -> Operation {
        try await submit(assets: [asset], format: format, requestID: requestID)
    }

    func submit(assets: [String], format: WorkFormat, requestID: UUID) async throws -> Operation {
        try await post("tasks:images2PosedRGBD", ["frames": assets.map { ["imageAsset": ["assetId": $0]] },
            "canonicalizeToFirstFrame": false, "targetResolution": format.pixels], idempotency: requestID.uuidString)
    }

    func cancel(_ operationID: String, requestID: UUID) async throws {
        struct Acknowledgment: Decodable {}
        let _: Acknowledgment = try await post("operations/\(operationID):cancel",
            ["requestId":requestID.uuidString, "reason":"Cancelled in Film Scene"])
    }

    func frame(for id: String) async throws -> Frame {
        try await frames(for: id, expected: 1)[0]
    }

    func frames(for id: String, expected: Int) async throws -> [Frame] {
        while true {
            let op: Operation = try await post("operations/\(id):wait", ["timeoutSecs": 30])
            guard op.id == id else { throw ProjectFileError("Atlas 返回的操作编号不匹配。") }
            if op.done {
                if op.error != nil { throw TerminalError(errorDescription: "Atlas 已结束任务，未能生成深度。") }
                guard let frames = op.response?.frames, frames.count == expected else {
                    throw ProjectFileError(expected == 1 ? "Atlas 缺少单图参考帧。" : "返回的帧数与导入照片不符，可继续读取原任务。")
                }
                return frames
            }
            try await Task.sleep(for: .seconds(1))
        }
    }

    func outputBytes(_ asset:String, direct:URL?) async throws -> Data {
        struct Link: Decodable { let readUrl: URL }
        // Do not forward API credentials to the storage host, even after a
        // refresh. Only an unusable or expired direct link warrants signing.
        func fetch(_ url:URL, refreshed:Bool = false) async throws -> (Data,Int) {
            guard AtlasOutputLink.valid(url) else { throw URLError(.badURL) }
            let request = URLRequest(url:url,cachePolicy:.reloadIgnoringLocalCacheData)
            let (data,response) = try await reads.data(request,network:network,priority:refreshed)
            guard let http = response as? HTTPURLResponse else { throw URLError(.badServerResponse) }
            return (data,http.statusCode)
        }
        if let direct, AtlasOutputLink.valid(direct) {
            let (data,status) = try await fetch(direct)
            if status == 200 { return data }
            guard [400,401,403,404,410].contains(status) else {
                throw ProjectFileError("Atlas 素材下载失败（HTTP \(status)）。请继续原任务。")
            }
        }
        let link:Link = try await post("assets/\(asset):createReadUrl",[:])
        let (data,status) = try await fetch(link.readUrl,refreshed:true)
        guard status == 200 else { throw ProjectFileError("Atlas 素材下载失败（HTTP \(status)）。请继续原任务。") }
        return data
    }

    func download(_ asset: Asset, to url: URL) async throws {
        try await outputBytes(asset.assetId,direct:nil).write(to:url,options:.atomic)
    }

    func materialize(_ frame: Frame, format: WorkFormat, folder: URL) async throws -> [String] {
        let k = frame.camera.intrinsics
        guard [k.width, k.height] == format.pixels, k.fx > 0, k.fy > 0,
              frame.camera.extrinsics.coordinateSystem?.lowercased() == "rub" || frame.camera.extrinsics.coordinateSystem == nil
        else { throw ProjectFileError("标定画幅或坐标系与参考帧不匹配。") }
        let image = folder.appendingPathComponent("rgb.png"), depth = folder.appendingPathComponent("linear.exr")
        async let rgb: Void = download(frame.imageAsset, to: image)
        async let exr: Void = download(frame.depth.depthAsset, to: depth)
        var files = ["linear.exr", "depth.f32", "frames.json", "atlas-frame.json"]
        try JSONEncoder().encode(frame).write(to: folder.appendingPathComponent("atlas-frame.json"))
        if let confidence = frame.depth.confidenceAsset {
            try await download(confidence, to: folder.appendingPathComponent("confidence.png"))
            files.append("confidence.png")
        }
        if let mask = frame.maskAsset {
            try await download(mask, to: folder.appendingPathComponent("mask.png"))
            files.append("mask.png")
        }
        _ = try await (rgb, exr)
        guard let photo = CGImageSourceCreateWithURL(image as CFURL, nil),
              let pixels = CGImageSourceCreateImageAtIndex(photo, 0, nil), pixels.width == k.width, pixels.height == k.height
        else { throw ProjectFileError("返回照片尺寸与标定不符。") }
        let imageName: String
        switch CGImageSourceGetType(photo) as String? {
        case "public.png": imageName = "rgb.png"
        case "public.jpeg": imageName = "rgb.jpg"
        case "org.webmproject.webp": imageName = "rgb.webp"
        default: throw ProjectFileError("无法识别 Atlas 返回照片的编码。")
        }
        if imageName != image.lastPathComponent { try FileManager.default.moveItem(at: image, to: folder.appendingPathComponent(imageName)) }
        files.append(imageName)
        let geometry = try Self.convertDepth(depth, lens: k, to: folder.appendingPathComponent("depth.f32"))
        let entry = ReferenceFrames.Entry(label: "原始机位", image: imageName, depth: "depth.f32",
            confidence: frame.depth.confidenceAsset == nil ? nil : "confidence.png", linear: "linear.exr",
            bounds: [0, 0, 0, geometry.radius], focusDistance: geometry.focus, camera: frame.camera)
        let manifest = folder.appendingPathComponent("frames.json")
        try JSONEncoder().encode([entry]).write(to: manifest)
        _ = try ReferenceFrames.entries(in: manifest)
        return files
    }

    // ImageIO exposes Atlas's single Y channel as top-down linear half or single floats.
    static func convertDepth(_ url: URL, lens k: ReferenceFrames.Entry.Camera.Lens, to output: URL?, allowEmpty: Bool = false) throws -> (focus: Double, radius: Double) {
        guard let src = CGImageSourceCreateWithURL(url as CFURL, nil),
              let im = CGImageSourceCreateImageAtIndex(src, 0, nil),
              im.width == k.width, im.height == k.height, [16,32].contains(im.bitsPerComponent), im.bitsPerPixel == im.bitsPerComponent,
              im.bitmapInfo.contains(.floatComponents), im.bytesPerRow >= k.width * (im.bitsPerPixel / 8),
              let buffer = im.dataProvider?.data, CFDataGetLength(buffer) >= im.bytesPerRow * k.height,
              let raw = CFDataGetBytePtr(buffer) else { throw ProjectFileError("线性 EXR 的尺寸或通道无效：\(url.lastPathComponent)") }
        var grid = [Float](repeating: 0, count: k.width * k.height)
        let big = [CGBitmapInfo.byteOrder16Big, .byteOrder32Big].contains(im.bitmapInfo.intersection(.byteOrderMask))
        var far = 0.0, sum = 0.0, count = 0
        for y in 0..<k.height {
            let row = raw.advanced(by: y * im.bytesPerRow)
            for x in 0..<k.width {
                let z: Float
                if im.bitsPerPixel == 32 {
                    let bits = UnsafeRawPointer(row).loadUnaligned(fromByteOffset:4*x,as:UInt32.self)
                    z = Float(bitPattern: big ? bits.bigEndian : bits.littleEndian)
                } else {
                    let bits = UnsafeRawPointer(row).loadUnaligned(fromByteOffset:2*x,as:UInt16.self)
                    z = Float(Float16(bitPattern: big ? bits.bigEndian : bits.littleEndian))
                }
                if z.isFinite && z > 0 {
                    grid[y*k.width+x] = z
                    far = max(far, Double(z))
                    sum += Double(z)
                    count += 1
                }
            }
        }
        guard count > 0 || allowEmpty else { throw ProjectFileError("深度图缺少有效采样。") }
        if let output { try grid.withUnsafeBytes { try Data($0).write(to: output) } }
        if count == 0 { return (1,0) }
        let center = Double(grid[(k.height/2)*k.width + k.width/2])
        let dx = max(abs(k.cx), abs(Double(k.width)-k.cx)) / k.fx
        let dy = max(abs(k.cy), abs(Double(k.height)-k.cy)) / k.fy
        return (center > 0 ? center : sum / Double(count), far * sqrt(1 + dx*dx + dy*dy))
    }
}

extension AtlasPoseClient {
    struct TextImageOperation: Decodable {
        struct Result: Decodable {
            struct Frame: Decodable {
                struct ImageAsset: Decodable {
                    let assetId: String?
                    let base64: String?
                }
                let imageAsset: ImageAsset
            }
            let frames: [Frame]
            let promptUsed: String?
            let promptsUsed: [String]?
            let aspectRatio: String?
        }

        let id: String
        let done: Bool
        let response: Result?
        let error: Operation.Problem?
    }

    func submitTextImages(_ request: TextImageStart.Request, id: UUID) async throws -> TextImageOperation {
        try await post("tasks:atlasTextToImage", [
            "prompt": request.prompt,
            "aspectRatio": request.format.rawValue,
            "numSamples": request.count
        ], idempotency: id.uuidString)
    }

    func waitTextImages(_ id: String, initial: TextImageOperation?) async throws -> TextImageOperation.Result {
        var current = initial
        while true {
            try Task.checkCancellation()
            if current?.done != true {
                current = try await post("operations/\(id):wait", ["timeoutSecs": 30])
            }
            guard let operation = current, operation.id == id else {
                throw ProjectFileError("Atlas 返回的操作编号不匹配。")
            }
            if operation.done {
                if operation.error != nil {
                    throw TerminalError(errorDescription: "Atlas 已结束任务，未能生成起始图。")
                }
                guard let response = operation.response else {
                    throw ProjectFileError("Atlas 缺少起始图结果。")
                }
                return response
            }
            try await Task.sleep(for: .seconds(1))
        }
    }

    func downloadTextImage(_ asset: TextImageOperation.Result.Frame.ImageAsset, to url: URL) async throws {
        if let id = asset.assetId, !id.isEmpty {
            try await download(Asset(assetId: id), to: url)
        } else if let base64 = asset.base64,
                  let encoded = base64.split(separator: ",", maxSplits: 1).last,
                  let bytes = Data(base64Encoded: String(encoded)) {
            try bytes.write(to: url)
        } else {
            throw ProjectFileError("Atlas 缺少起始图原件。")
        }
        guard let image = CGImageSourceCreateWithURL(url as CFURL, nil),
              CGImageSourceGetType(image) as String? == "public.png",
              CGImageSourceCreateImageAtIndex(image, 0, nil) != nil else {
            throw ProjectFileError("Atlas 返回的起始图无法读为 PNG。")
        }
    }
}
