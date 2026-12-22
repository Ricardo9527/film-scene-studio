import Foundation

// Compiled only by the optional cross-platform archive test. All arguments
// are disposable test files. Use the actual Mac project reader and writer.
@main @MainActor
struct StorageMacRoundtrip {
    static func main() async throws {
        let paths = CommandLine.arguments.dropFirst().map { URL(fileURLWithPath: $0) }
        let source = try ProjectStorage(open: paths[0])
        let windows = try ProjectStorage(open: paths[1])
        let key = ProjectStorage.workspaceKey
        let expected = try Data(contentsOf: source.resource(key), options: .mappedIfSafe)
        let result = try Data(contentsOf: windows.resource(key), options: .mappedIfSafe)
        guard expected == result, source.document.id == windows.document.id,
              source.document.sessions == windows.document.sessions else {
            throw ProjectFileError("Windows 另存后的工作区或原生会话不匹配。")
        }
        let edited = try ProjectStorage(open: paths[2])
        let changed = try Data(contentsOf: edited.resource(key), options: .mappedIfSafe)
        guard changed != expected, edited.document.id == windows.document.id else {
            throw ProjectFileError("Windows 编辑的副本未保留工程身份或内容未变。")
        }
        let mac = try await ProjectStorage.saveWorkspace(origin: edited, upload: edited.resource(key),
            target: paths[3], copy: false, restoredMarker: "unified/restored-copy")
        guard let mac, try Data(contentsOf: mac.resource(key), options: .mappedIfSafe) == changed else {
            throw ProjectFileError("Mac 回写失败。")
        }
        print("Mac roundtrip verified \(expected.count) bytes")
    }
}
