import CryptoKit
import Foundation
import ImageIO
import SQLite3
import UniformTypeIdentifiers

/// A project-wide immutable input followed by a single atomic result. Neither
/// a session switch nor moving the .filmscene changes a successful reference.
struct BlockoutDepthCache {
    typealias Object = [String:Any]
    static let damaged = ProjectFileError("参考估深缓存缺失、损坏或版本不匹配。已停止自动付费，请核对原任务。")
    static let position = CGPoint(x: 0.5,y: 0.5)
    static let outputs = ["linear.exr","depth.f32","depth.png","geometry.json"]
    static let inputs = ["request.json","original","crop.png"]
    static func digest(_ data: Data) -> String {
        SHA256.hash(data: data).map { String(format: "%02x",$0) }.joined()
    }
    let id: String
    var prefix: String { "blockout-depth/\(id)/" }

    init(_ id: String) throws {
        guard id.utf8.count == 64, id.utf8.allSatisfy({ (48...57).contains($0) || (97...102).contains($0) })
        else { throw ProjectFileError("无效的参考图编号。") }
        self.id = id
    }

    struct Request: Codable {
        let version: Int
        let requestID: UUID
        let referenceID, cropDigest: String
        let format: WorkFormat
        let size: CGSize
        var crop: Object {
            let rect = format.rect(in:size,position:BlockoutDepthCache.position)
            return ["originalSize":[Int(size.width),Int(size.height)], "format":format.rawValue,
                    "pixels":format.pixels, "rect":[Double(rect.minX),Double(rect.minY),Double(rect.width),Double(rect.height)],
                    "origin":"upright top left", "sha256":cropDigest]
        }
    }

    struct Contents {
        let request: Request
        let original, crop: Data
        var geometry: Data?
        var output = [String:Data]()

        func asset(_ name: String, workspace: URL) throws -> Object {
            let bytes: Data, filename: String, mime: String
            switch name {
            case "original":
                guard let source = CGImageSourceCreateWithData(original as CFData,nil),
                      let raw = CGImageSourceGetType(source), let type = UTType(raw as String),
                      type.conforms(to:.image) else { throw BlockoutDepthCache.damaged }
                bytes = original
                filename = "original." + (type.preferredFilenameExtension ?? "img")
                mime = type.preferredMIMEType ?? "application/octet-stream"
            case "crop":
                bytes = crop; filename = "crop.png"; mime = "image/png"
            default:
                guard let entry = ["depth":("depth.png","image/png"),"linear":("linear.exr","image/x-exr"),
                                   "raw":("depth.f32","application/octet-stream")][name],
                      let data = output[entry.0] else { throw ProjectFileError("参考深度尚未就绪。") }
                bytes = data; filename = entry.0; mime = entry.1
            }
            let url = try ProjectStorage.local("blockout-export/\(request.referenceID)/" + filename,in:workspace)
            try FileManager.default.createDirectory(at:url.deletingLastPathComponent(),withIntermediateDirectories:true)
            try bytes.write(to:url,options:.atomic)
            return ["assetPath":url.path, "assetMimeType":mime, "asset":name]
        }
    }

    // Read the archive itself. ProjectStorage.resource may already contain
    // extracted bytes predating an external edit to the open database.
    func load(_ storage: ProjectStorage, includeResult: Bool = true) throws -> Contents? {
        let db = try ProjectArchive(storage.location)
        func bytes(_ file: String) throws -> Data {
            var data = Data(), part: Int64 = 0
            try db.run("SELECT part,bytes FROM assets WHERE path=? ORDER BY part",[.text(prefix+file)]) { row in
                guard sqlite3_column_int64(row,0) == part, let raw = sqlite3_column_blob(row,1) else { throw Self.damaged }
                data.append(raw.assumingMemoryBound(to:UInt8.self),count:Int(sqlite3_column_bytes(row,1)))
                part += 1
            }
            guard !data.isEmpty else { throw Self.damaged }
            return data
        }
        return try db.transaction(write:false) {
            guard try db.contains(prefix+"request.json") else {
                guard try !db.contains(prefix+"result.json") else { throw Self.damaged }
                return nil
            }
            let record = try bytes("request.json")
            let request = try JSONDecoder().decode(Request.self,from:record)
            let original = try bytes("original"), crop = try bytes("crop.png")
            guard request.version == 1, request.referenceID == id, Self.digest(original) == id,
                  request.size.width > 0, request.size.height > 0,
                  request.size.width <= Double(UInt32.max), request.size.height <= Double(UInt32.max),
                  request.format == WorkFormat.nearest(request.size), request.cropDigest == Self.digest(crop)
            else { throw Self.damaged }
            var result = Contents(request:request,original:original,crop:crop)
            guard includeResult, try db.contains(prefix+"result.json") else { return result }
            let sums = try JSONDecoder().decode([String:String].self, from:bytes("result.json"))
            guard sums["request.json"] == Self.digest(record) else { throw Self.damaged }
            for file in Self.outputs {
                let data = try bytes(file)
                guard Self.digest(data) == sums[file] else { throw Self.damaged }
                result.output[file] = data
            }
            guard let report = result.output["geometry.json"], let raw = result.output["depth.f32"] else { throw Self.damaged }
            let geometry = try JSONDecoder().decode(BlockoutDepthGeometry.self,from:report)
            let camera = RenderCamera(intrinsics:geometry.intrinsics,extrinsics:geometry.extrinsics)
            let pixels = request.format.pixels
            guard camera.hasValidCalibration(for:pixels), geometry.depthStats.validPixels > 0,
                  geometry.depthStats.totalPixels == pixels[0]*pixels[1], !geometry.samples.isEmpty,
                  raw.count == pixels[0]*pixels[1]*4,
                  raw.withUnsafeBytes({ $0.bindMemory(to:Float.self).contains { $0.isFinite && $0 > 0 } })
            else { throw Self.damaged }
            result.geometry = report
            return result
        }
    }

    func prepare(_ photo: SinglePhoto, in folder: URL) throws -> Contents {
        let format = WorkFormat.nearest(photo.size)
        let url = folder.appendingPathComponent("crop.png")
        try photo.render(format,position:Self.position,to:url)
        let crop = try Data(contentsOf:url)
        let request = Request(version:1,requestID:UUID(),referenceID:id,cropDigest:Self.digest(crop),
                              format:format,size:photo.size)
        return Contents(request:request,original:photo.original,crop:crop)
    }

    private func stageInput(_ contents: Contents, in folder: URL) throws {
        try contents.original.write(to:folder.appendingPathComponent("original"))
        try JSONEncoder().encode(contents.request).write(to:folder.appendingPathComponent("request.json"))
    }

    func saveInput(_ contents: Contents, in folder: URL, storage: ProjectStorage) throws {
        try stageInput(contents,in:folder)
        // INSERT's unique asset key is also the cross-process claim before the
        // paid request. A competing writer loses the entire transaction.
        try storage.save(storage.document,files:files(Self.inputs,in:folder))
    }

    func saveResult(_ geometry: BlockoutDepthGeometry, in folder: URL, storage: ProjectStorage,
                    request: Request, newInput: Contents? = nil) throws {
        try JSONEncoder().encode(geometry).write(to:folder.appendingPathComponent("geometry.json"))
        var sums = [String:String]()
        for name in Self.outputs { sums[name] = Self.digest(try Data(contentsOf:folder.appendingPathComponent(name))) }
        let record = folder.appendingPathComponent(newInput == nil ? "saved-request.json" : "request.json")
        if let newInput { try stageInput(newInput,in:folder) }
        else { try ProjectArchive(storage.location).extract(prefix+"request.json",to:record) }
        let data = try Data(contentsOf:record)
        let saved = try JSONDecoder().decode(Request.self,from:data)
        guard saved.requestID == request.requestID, saved.referenceID == id, saved.cropDigest == request.cropDigest
        else { throw Self.damaged }
        sums["request.json"] = Self.digest(data)
        try JSONEncoder().encode(sums).write(to:folder.appendingPathComponent("result.json"))
        let names = Self.outputs + ["result.json"]
        let writing = newInput == nil ? names : Self.inputs + names
        try storage.save(storage.document,files:files(writing,in:folder),
                         removingAssets:newInput == nil ? names.map { prefix+$0 } : [])
    }

    private func files(_ names:[String], in folder: URL) -> [String:URL] {
        Dictionary(uniqueKeysWithValues:names.map { (prefix+$0,folder.appendingPathComponent($0)) })
    }
}
