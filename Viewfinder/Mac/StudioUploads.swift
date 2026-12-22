import Foundation

/// The page sends one or more parts and discards its token after the reply.
/// Once an archive write starts, only that write owns the temporary file.
@MainActor
final class StudioUploads {
    struct Item {
        let name: String
        let file: URL
        let project: String
        let expectedSize: Int?
    }

    private var pending = [String: Item]()
    private(set) var closed = false
    private(set) var writing = false

    subscript(_ token: String) -> Item? { pending[token] }

    func begin(name: String, project: String, expectedSize: Int? = nil) throws -> String {
        guard !closed else { throw ProjectFileError("工程已关闭。") }
        let token = UUID().uuidString
        let file = FileManager.default.temporaryDirectory.appendingPathComponent(token)
        try Data().write(to: file, options: .withoutOverwriting)
        pending[token] = Item(name: (name as NSString).lastPathComponent, file: file, project: project, expectedSize: expectedSize)
        return token
    }

    func append(_ encoded: String, to token: String) throws {
        guard let item = pending[token], let data = Data(base64Encoded: encoded) else {
            throw ProjectFileError("传输令牌或工程分片无效。")
        }
        let output = try FileHandle(forWritingTo: item.file)
        defer { try? output.close() }
        try output.seekToEnd()
        try output.write(contentsOf: data)
    }

    func discard(_ token: String) {
        if let item = pending.removeValue(forKey: token) { try? FileManager.default.removeItem(at: item.file) }
    }

    func close() {
        closed = true
        for item in pending.values { try? FileManager.default.removeItem(at: item.file) }
        pending.removeAll()
    }

    // Only a backup of the already saved workspace has no upload token.
    func claim(_ token: String?, for project: String) throws -> Item? {
        guard !closed, !writing else { throw ProjectFileError("工程已关闭或正在写入。") }
        if let token {
            guard let item = pending[token], item.project == project else {
                throw ProjectFileError("原工程已关闭，无法覆盖当前工程。")
            }
            // Verify the assembled upload before handing it to a transaction.
            if let expected = item.expectedSize,
               try item.file.resourceValues(forKeys: [.fileSizeKey]).fileSize != expected {
                throw ProjectFileError("工程分片长度不符，未覆盖现有存档。")
            }
            pending[token] = nil
            writing = true
            return item
        }
        writing = true
        return nil
    }

    func finish(_ item: Item?) async {
        if let file = item?.file {
            await Task.detached { try? FileManager.default.removeItem(at: file) }.value
        }
        writing = false
    }
}
