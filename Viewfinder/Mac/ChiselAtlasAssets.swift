import CryptoKit
import Foundation

/// Only opaque authenticated references leave the native client. The index binds the
/// exact attachment digest (also used by the receipt) to the current key.
struct ChiselAssetSigner {
    private let key: SymmetricKey
    init(_ secret:String) { key = SymmetricKey(data:Data(secret.utf8)) }

    private func sign(_ text:String) -> String {
        HMAC<SHA256>.authenticationCode(for:Data(text.utf8),using:key)
            .map { String(format:"%02x",$0) }.joined()
    }
    func index(_ digest:String) -> String { sign("atlas/bytes/v1/" + digest) }
    func token(_ id:String, at index:String) -> String {
        id + "." + sign("atlas/asset/v1/\(index)/\(id)")
    }
    func verified(_ token:String?, at index:String) -> String? {
        guard let token, let dot = token.firstIndex(of:".") else { return nil }
        let id = String(token[..<dot])
        guard ChiselAtlasRequest.identifier(id), token == self.token(id,at:index) else { return nil }
        return id
    }
}

/// Process-local coordination only. Project entries have no local expiry date.
/// A shared task owns each index until validation or replacement finishes.
@MainActor final class ChiselAtlasAssets {
    typealias Cache = [String:String]
    static let shared = ChiselAtlasAssets()
    private var current = [String:(order:UInt64,token:String)]()
    private var resolving = [String:Task<String,Error>]()
    private var serial:UInt64 = 0

    func begin() -> UInt64 {
        serial += 1
        return serial
    }

    // A download started earlier may finish after another request repaired the ID.
    func output(_ id:String, digest:String, signer:ChiselAssetSigner, order:UInt64) -> Cache {
        let index = signer.index(digest)
        if let newer = current[index], newer.order > order { return [index:newer.token] }
        let token = signer.token(id,at:index)
        current[index] = (order,token)
        return [index:token]
    }

    // Re-read after the paid POST, which can finish out of order. For a recovered
    // receipt preserve a newer project entry until the next ordinary validation.
    func delta(_ used:Cache?, project:Cache, recovering:Bool = false) -> Cache {
        var result = Cache()
        for (index,token) in used ?? [:] {
            if recovering && project[index] != nil { continue }
            let latest = current[index]?.token ?? token
            if latest != project[index] { result[index] = latest }
        }
        return result
    }

    func resolve(_ files:[String:ChiselAtlasRequest.Attachment], digests:Cache,
                 project:Cache, client:AtlasPoseClient) async throws -> (ids:Cache,used:Cache) {
        let signer = ChiselAssetSigner(client.key)
        let indices = digests.mapValues(signer.index)
        var pending = [String:ChiselAtlasRequest.Attachment]()
        var jobs = [String:Task<String,Error>]()
        var candidates = Cache()
        for (local,file) in files {
            guard let index = indices[local] else { throw ChiselAtlasRequest.bad }
            if let job = resolving[index] { jobs[index] = job; continue }
            if pending[index] != nil { continue }
            pending[index] = file
            candidates[index] = signer.verified(current[index]?.token ?? project[index],at:index)
        }

        // Register all jobs before the first suspension. Independent submitters
        // share both the metadata lookup and any upload, never a paid POST.
        let order = begin()
        let ids = Set(candidates.values)
        let check = Task {
            do { return try await client.existingAssets(ids) }
            catch {
                let reason = (error as? ProjectFileError)?.localizedDescription
                    ?? ((error as? URLError).map { "网络错误（\($0.errorCode)）。" } ?? "响应格式异常。")
                throw ProjectFileError("Atlas 素材核对失败（\(ids.count) 项），未提交生成。\(reason)")
            }
        }
        for (index,file) in pending {
            let candidate = candidates[index]
            let job = Task<String,Error> {
                defer { resolving[index] = nil }
                let present = try await check.value
                let id:String
                if let candidate, present.contains(candidate) {
                    id = candidate
                } else {
                    // A stale asset must never replay the original create response.
                    id = try await client.asset(file.data,ext:file.ext,uploadKey:"vf-" + UUID().uuidString).assetId
                    guard id != candidate, ChiselAtlasRequest.identifier(id) else {
                        throw ProjectFileError("Atlas 未返回有效的新素材编号，未提交生成。")
                    }
                }
                if let newer = current[index], newer.order > order,
                   let newerID = signer.verified(newer.token,at:index) { return newerID }
                current[index] = (order,signer.token(id,at:index))
                return id
            }
            resolving[index] = job
            jobs[index] = job
        }
        var resolved = Cache(), used = Cache()
        for (index,job) in jobs {
            let id = try await job.value
            resolved[index] = id
            used[index] = signer.token(id,at:index)
        }
        try Task.checkCancellation()
        return (try indices.mapValues { index in
            guard let id = resolved[index] else { throw ChiselAtlasRequest.bad }
            return id
        },used)
    }
}
