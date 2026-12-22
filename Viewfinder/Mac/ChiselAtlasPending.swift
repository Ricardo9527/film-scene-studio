import CryptoKit
import Foundation

/// Locally confirmed requests whose receipt or output has yet to reach the editor.
struct ChiselAtlasPending: Codable {
    let id: UUID
    let task, scope, family, fingerprint: String
    let body: Data
    let price: CreditPrice
    let date: Date
    var assetCache: [String:String]? // Optional to preserve pre-cache receipt seals.

    static func digest(_ data: Data) -> String { Data(SHA256.hash(data:data)).base64EncodedString() }

    static func fingerprints(for request: ChiselAtlasRequest) throws -> (family:String,exact:String,digests:[String:String]) {
        let attachments = request.files.mapValues { digest($0.data) }
        var body = try request.replacingAssets(attachments)
        let exact = digest(try JSONSerialization.data(withJSONObject:[request.kind.rawValue,body],options:.sortedKeys))
        // The family finds unresolved records even when a new render would choose a different seed.
        // Only the complete fingerprint, including the seed, authorizes an exact match.
        if var model = body["modelParameters"] as? [String:Any] {
            model.removeValue(forKey:"seed")
            body["modelParameters"] = model.isEmpty ? nil : model
        }
        return (digest(try JSONSerialization.data(withJSONObject:[request.kind.rawValue,body],options:.sortedKeys)),exact,attachments)
    }

    static func scope(_ file: URL) -> String {
        digest(Data(file.standardizedFileURL.resolvingSymlinksInPath().path.utf8))
    }

    private static func seal(_ data: Data, key: String) -> String {
        Data(HMAC<SHA256>.authenticationCode(for:data,using:SymmetricKey(data:Data(key.utf8)))).base64EncodedString()
    }

    func seal(key: String) throws -> String {
        let encoder = JSONEncoder()
        encoder.outputFormatting = .sortedKeys
        return Self.seal(try encoder.encode(self),key:key)
    }

    static func operationSeal(scope: String, request: UUID, operation: String, key: String) -> String {
        seal(Data("operation/\(scope)/\(request.uuidString)/\(operation)".utf8),key:key)
    }

    var seed: Int? {
        guard let json = try? JSONSerialization.jsonObject(with:body) as? [String:Any],
              let model = json["modelParameters"] as? [String:Any] else { return nil }
        return model["seed"] as? Int
    }

    static func folder(_ base: URL, project: UUID, session: UUID, scope: String) -> URL {
        base.appendingPathComponent(project.uuidString).appendingPathComponent(safe(scope)).appendingPathComponent(session.uuidString)
    }

    private static func safe(_ value: String) -> String {
        value.replacingOccurrences(of:"/",with:"_").replacingOccurrences(of:"+",with:"-")
    }

    static func location(_ folder: URL, task: String, signature: String) -> URL {
        folder.appendingPathComponent(task + "-" + safe(signature) + ".json")
    }

    static func read(_ url: URL) throws -> Self? {
        do { return try JSONDecoder().decode(Self.self,from:Data(contentsOf:url)) }
        catch let error as CocoaError where error.code == .fileReadNoSuchFile { return nil }
    }

    func write(_ url: URL) throws {
        try FileManager.default.createDirectory(at:url.deletingLastPathComponent(),withIntermediateDirectories:true,
                                               attributes:[.posixPermissions:0o700])
        try JSONEncoder().encode(self).write(to:url,options:.atomic)
        try FileManager.default.setAttributes([.posixPermissions:0o600],ofItemAtPath:url.path)
    }

    static func remove(_ id: UUID, in folder: URL, family: String) throws {
        // Repeated cleanup may encounter a new operation for the same request
        // family. Only the exact receipt that was saved may be retired.
        let suffix = "-" + safe(family) + ".json"
        do {
            let entries = try FileManager.default.contentsOfDirectory(at:folder,includingPropertiesForKeys:nil)
            for entry in entries where entry.lastPathComponent.hasSuffix(suffix) {
                if try read(entry)?.id == id { try FileManager.default.removeItem(at:entry) }
            }
        } catch let e as CocoaError where e.code == .fileReadNoSuchFile || e.code == .fileNoSuchFile {}
    }
}
