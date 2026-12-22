import Foundation

/// Only a successful load or a save of the bound document advances this record.
/// The manifest ID protects against another project taking over the same path.
struct StudioResume {
    static let key = "filmscene.studio.resume.v1"
    let url: URL
    let projectID: UUID?
    let expectsWorkspace: Bool

    static func isVerification(_ arguments: [String]) -> Bool {
        arguments.contains { $0.hasPrefix("--verify-") || $0 == "--background-check" }
    }

    static func record(_ url: URL, projectID: UUID, hasWorkspace: Bool) -> [String:String] {
        ["path":url.path, "id":projectID.uuidString, "workspace":String(hasWorkspace)]
    }

    /// No preferences or AppKit recents are read by verification runs. Only
    /// pre-upgrade installations have no record. A cleared/invalid record
    /// must never silently select a different entry from the system list.
    @MainActor static func candidate(verification: Bool, saved: @autoclosure () -> Any?,
                          recent: @autoclosure () -> [URL], directory: URL? = nil) -> Self? {
        guard !verification else { return nil }
        if let value = saved() {
            guard let entry = value as? [String:String],
                  let id = entry["id"].flatMap(UUID.init(uuidString:)),
                  let expectsWorkspace = entry["workspace"].flatMap(Bool.init),
                  let path = entry["path"], path.hasPrefix("/"), !path.contains("\0"),
                  (path as NSString).pathExtension.lowercased() == "filmscene" else { return nil }
            return Self(url:URL(fileURLWithPath:path,isDirectory:false),projectID:id,expectsWorkspace:expectsWorkspace)
        }
        if let url = recent().first(where: { $0.isFileURL && $0.pathExtension.lowercased() == "filmscene" }) {
            return Self(url:url,projectID:nil,expectsWorkspace:false)
        }
        // Older Studio releases only recorded AppKit recents. On the first
        // upgrade that list may be empty. Only consider managed workspaces.
        guard let directory, let files = try? FileManager.default.contentsOfDirectory(
            at:directory,includingPropertiesForKeys:[.isSymbolicLinkKey,.isRegularFileKey],
            options:[.skipsHiddenFiles]) else { return nil }
        var best: (target:Self,date:Date)?
        for file in files where file.pathExtension.lowercased()=="filmscene" {
            guard !file.lastPathComponent.hasPrefix("备份 · "),
                  let attrs=try? file.resourceValues(forKeys:[.isSymbolicLinkKey,.isRegularFileKey]),
                  attrs.isRegularFile==true,attrs.isSymbolicLink != true,
                  let saved=try? ProjectStorage.workspaceSave(at:file,key:UnifiedWindow.key)
            else { continue }
            if let best, best.date > saved.date ||
                (best.date == saved.date && best.target.url.path <= file.path) {continue}
            best=(Self(url:file,projectID:saved.id,expectsWorkspace:true),saved.date)
        }
        return best?.target
    }

    @MainActor
    func load(into store: AppStore) throws {
        guard let values = try? url.resourceValues(forKeys:[.isRegularFileKey]),
              values.isRegularFile == true, FileManager.default.isReadableFile(atPath:url.path)
        else { throw ProjectFileError("找不到文件或无法读取。") }
        try store.loadUnifiedProject(url)
        if let projectID, store.currentProject?.id != projectID {
            throw ProjectFileError("原位置已有其他工程，请手动打开。")
        }
        if expectsWorkspace && store.storage?.hasWorkspace != true {
            throw ProjectFileError("缺少原有的工作区数据。")
        }
    }
}
