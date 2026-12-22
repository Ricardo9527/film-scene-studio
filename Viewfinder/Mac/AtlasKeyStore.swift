import Darwin
import Foundation

struct AtlasKeyStore {
    enum Source: String {
        case settings = "Film Scene 专用设置"
        case dotenv = "~/.codex/secrets/atlas.env"
    }

    static let local = AtlasKeyStore(home: FileManager.default.homeDirectoryForCurrentUser)
    let home: URL
    var directory: URL { home.appendingPathComponent("Library/Application Support/Film Scene/Settings") }
    var environmentFile: URL { home.appendingPathComponent(".codex/secrets/atlas.env") }
    private var file: URL { directory.appendingPathComponent("atlas-api-key") }

    private func loadSavedKey() throws -> String? {
        let fd = open(file.path, O_RDONLY | O_NOFOLLOW | O_NONBLOCK)
        guard fd >= 0 else {
            if errno == ENOENT { return nil }
            throw POSIXError(POSIXErrorCode(rawValue: errno) ?? .EIO)
        }
        let handle = FileHandle(fileDescriptor: fd, closeOnDealloc: true)
        var info = stat()
        guard fstat(fd, &info) == 0, info.st_mode & S_IFMT == S_IFREG,
              info.st_uid == geteuid(), info.st_mode & 0o777 == 0o600 else {
            throw ProjectFileError("Atlas Key 文件需要是当前用户拥有的普通文件，权限为 0600。")
        }
        let data = try handle.readToEnd() ?? Data()
        guard let key = String(data: data, encoding: .utf8)?.trimmingCharacters(in: .whitespacesAndNewlines),
              !key.isEmpty else { throw ProjectFileError("Atlas Key 文件内容无效，请在设置中重新保存。") }
        return key
    }

    func resolve() throws -> (key: String, source: Source)? {
        if let saved = try loadSavedKey() { return (saved, .settings) }
        let text: String
        do {
            text = try String(contentsOf: environmentFile, encoding: .utf8)
        } catch let error as CocoaError where error.code == .fileReadNoSuchFile {
            return nil
        }
        for line in text.components(separatedBy: .newlines) {
            var assignment = line.trimmingCharacters(in: .whitespaces)
            if assignment.hasPrefix("export"), assignment.dropFirst(6).first?.isWhitespace == true {
                assignment = assignment.dropFirst(6).trimmingCharacters(in: .whitespaces)
            }
            guard let separator = assignment.firstIndex(of: "="),
                  assignment[..<separator].trimmingCharacters(in: .whitespaces) == "WLT_API_KEY" else { continue }
            var value = assignment[assignment.index(after: separator)...].trimmingCharacters(in: .whitespaces)
            if let quote = value.first, quote == "'" || quote == "\"" {
                let tail = value.dropFirst()
                guard let end = tail.firstIndex(of: quote) else { throw ProjectFileError("atlas.env 中 WLT_API_KEY 的引号未闭合。") }
                value = String(tail[..<end])
            } else if let comment = value.firstIndex(of: "#") {
                value = value[..<comment].trimmingCharacters(in: .whitespaces)
            }
            return value.isEmpty ? nil : (value, .dotenv)
        }
        return nil
    }

    func poseClient(network: URLSession = URLSession(configuration: .ephemeral)) throws -> AtlasPoseClient {
        try AtlasPoseClient(key: requiredKey(), network: network)
    }

    func requiredKey() throws -> String {
        guard let key = try resolve()?.key else { throw ProjectFileError("请在设置中保存 Atlas API Key，然后继续。") }
        return key
    }

    func saveKey(_ rawKey: String) throws {
        let key = rawKey.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !key.isEmpty else { throw ProjectFileError("API Key 不能为空。") }
        try FileManager.default.createDirectory(at: directory, withIntermediateDirectories: true,
                                                attributes: [.posixPermissions: 0o700])
        let dir = open(directory.path, O_RDONLY | O_DIRECTORY | O_NOFOLLOW)
        guard dir >= 0 else { throw posixError() }
        defer { close(dir) }
        guard fchmod(dir, 0o700) == 0 else { throw posixError() }

        let temp = ".atlas-" + UUID().uuidString
        let fd = openat(dir, temp, O_WRONLY | O_CREAT | O_EXCL, 0o600)
        guard fd >= 0 else { throw posixError() }
        defer { unlinkat(dir, temp, 0) }
        let handle = FileHandle(fileDescriptor: fd, closeOnDealloc: true)
        guard fchmod(fd, 0o600) == 0 else { throw posixError() }
        try handle.write(contentsOf: Data(key.utf8))
        try handle.close()
        guard renameat(dir, temp, dir, file.lastPathComponent) == 0 else { throw posixError() }
    }

    func deleteKey() throws {
        if unlink(file.path) != 0 && errno != ENOENT { throw posixError() }
    }

    private func posixError() -> POSIXError {
        POSIXError(POSIXErrorCode(rawValue: errno) ?? .EIO)
    }
}

/// Lightweight connectivity verification against the Atlas v2 API.
enum AtlasAPIClient {
    enum ConnectionResult: Equatable {
        case idle
        case testing
        case success(String)
        case failure(String)
    }

    static func testConnection(store: AtlasKeyStore = .local, network: URLSession = .shared) async -> ConnectionResult {
        let key: String
        do { key = try store.requiredKey() }
        catch { return .failure(error.localizedDescription) }
        guard let url = URL(string: "https://api.atlas.worldlabs.ai/api/v2/assets?pageSize=1") else {
            return .failure("Atlas 服务地址无效")
        }

        var request = URLRequest(url: url, timeoutInterval: 15)
        request.httpMethod = "GET"
        request.setValue(key, forHTTPHeaderField: "WLT-Api-Key")
        request.setValue("application/json", forHTTPHeaderField: "Accept")

        do {
            let (_, response) = try await network.data(for: request)
            guard let http = response as? HTTPURLResponse else {
                return .failure("未收到有效的服务响应")
            }
            switch http.statusCode {
            case 200...299:
                return .success("连接成功 · Key 有效并具备资产访问权限")
            case 401:
                return .failure("认证失败 (401) · 请检查 API Key 是否正确或已失效")
            case 403:
                return .failure("权限不足 (403) · 请确认该 Key 已开启资产读取权限")
            case 402:
                return .failure("额度受限 (402) · 项目余额不足或已达消费上限")
            case 429:
                return .failure("请求过于频繁 (429) · 请稍后重试")
            default:
                return .failure("服务返回异常 (HTTP \(http.statusCode))")
            }
        } catch {
            return .failure("无法连接 Atlas 服务 · \(error.localizedDescription)")
        }
    }
}
