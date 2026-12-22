import AppKit
import WebKit

/// The native document owns the file binding. The page owns the active scene,
/// its edit history and camera. Never let either revision stand in for the other.
@MainActor final class StudioMCP {
    typealias Object = [String:Any]
    private struct Binding: Equatable {
        let window: UUID
        let document: String
        let archive: ObjectIdentifier?
        let location: URL?
        let file: UInt64?
        let volume: dev_t?

        @MainActor init(_ host:UnifiedWindow) throws {
            window = host.id
            document = host.documentToken
            archive = host.archive.map(ObjectIdentifier.init)
            location = host.archive?.location
            if let location {
                var info = stat()
                guard lstat(location.path,&info) == 0, info.st_mode & S_IFMT == S_IFREG else {
                    throw ProjectFileError("STALE_REVISION 工程文件已移动或无法读取，请重新打开。")
                }
                file = info.st_ino
                volume = info.st_dev
            } else {
                file = nil
                volume = nil
            }
        }
    }

    private struct Revision: Equatable {
        let binding: Binding
        let scene: String?
        let value: String
    }
    private var issued: Revision?
    // The page also checks its own scene token. A file replacement or first
    // document binding can change the native token with no change in the page.
    private var checked: (revision: String, reviewID: String)?
    private var revision = UUID().uuidString
    private let reads: Set<String> = [
        "get_film_scene_project","get_film_scene_chisel","get_film_scene_chisel_controls",
        "capture_film_scene_view","capture_film_scene_chisel","get_film_scene_edit_source",
        "get_scene","check_view","check_edits","capture","read_design_note","chisel_guide",
        "download","read_attachment","export_chat"
    ]

    func handle(_ data:Data, instance:String) async throws -> Object {
        guard let request = try JSONSerialization.jsonObject(with:data) as? Object,
              let name = request["name"] as? String, var args = request["args"] as? Object else {
            throw ProjectFileError("无效的 Studio MCP 请求。")
        }
        let window = UnifiedWindow.first
        if name == "get_film_scene_service_status" {
            return ["running":true,"service":"film-scene-v1","variant":"studio","instance":instance,
                    "version":Bundle.main.infoDictionary?["CFBundleShortVersionString"] as? String ?? "test",
                    "chiselProtocol":6,"expectedAdapter":"1.12.0",
                    "ready":window?.canInteract == true && window?.mcpActive != true]
        }
        guard let host = window, host.canInteract, !host.mcpActive,
              NSApp.modalWindow == nil, !StudioApplication.shared.awaitingLaunch else {
            throw ProjectFileError("NOT_READY 请打开 Studio 工程并等待当前操作完成。")
        }
        let before = try Binding(host)
        let stale = ProjectFileError("STALE_REVISION 当前工程或场景已更改，请重新读取 get_film_scene_project。")
        if !reads.contains(name) || args["revision"] != nil {
            guard let issued, issued.binding == before, args["revision"] as? String == revision else { throw stale }
            // Reject changes made by a second application before dispatching
            // any edit. The file transaction repeats this check at commit.
            if let storage = host.archive {
                do { _ = try storage.backupManifest(ProjectArchive(storage.location)) }
                catch { throw stale }
            }
            args["revision"] = issued.value
        }
        let review = name == "blockout_visual_review" ? args["action"] as? String : nil
        if review == "accept" {
            guard let checked, checked.revision == revision,
                  checked.reviewID == args["reviewID"] as? String else { throw stale }
        } else if review == "check" || review == "plan" {
            checked = nil
        }
        // The native profile is authoritative. Never promote instructions
        // from a document to the global list when opening a shared project.
        let memoryKey = "studio.chisel.approvedRules.v1"
        let preferences = CommandLine.arguments.contains("--verify-mcp") ? nil : UserDefaults.standard
        let notes = preferences?.array(forKey:memoryKey) as? [[String:String]] ?? []
        if name == "propose_memory" || name == "get_film_scene_chisel" {
            args["studioMemory"] = notes
        }
        host.mcpActive = true
        defer { host.mcpActive = false }
        // No script text or function name is interpolated. The page checks
        // args.revision synchronously against its own active scene before edits.
        let reply = try await host.web.callAsyncJavaScript("""
          try {
            if (typeof globalThis.filmSceneMCP !== 'function') throw Error('NOT_READY Studio 工作区尚未就绪。')
            return JSON.stringify(await globalThis.filmSceneMCP(name,args))
          } catch (e) { return JSON.stringify({error:String(e?.message || e)}) }
          """,arguments:["name":name,"args":args],in:nil,contentWorld:.page)
        guard let raw = reply as? String,
              var body = try JSONSerialization.jsonObject(with:Data(raw.utf8)) as? Object else {
            throw ProjectFileError("Studio 返回的数据无效。")
        }
        if let message = body["error"] as? String { throw ProjectFileError(message) }
        let after = try Binding(host)
        // An initial checkpoint may have bound a previously unsaved project
        // to its first file. Replacing an existing binding needs a fresh read.
        guard host === UnifiedWindow.first, before.document == after.document,
              before.archive == nil || before == after else { throw stale }
        guard let value = body["sceneRevision"] as? String, !value.isEmpty else {
            throw ProjectFileError("Studio 未返回场景版本，请重新读取。")
        }
        let current = Revision(binding:after,scene:body["sessionID"] as? String,value:value)
        if current != issued {
            issued = current
            revision = UUID().uuidString
        }
        if let note = body.removeValue(forKey:"acceptedStudioRule") as? [String:String],
           name == "propose_memory", args["scope"] as? String == "global",
           note["quote"] == args["quote"] as? String, note["note"] == args["note"] as? String,
           note["id"] != nil, note["at"] != nil {
            preferences?.set(notes + [note],forKey:memoryKey)
        }
        if review == "check", let id = body["reviewID"] as? String,
           let gate = body["gate"] as? Object, gate["version"] as? Int == 1 {
            checked = (revision, id)
        } else if review == "accept" {
            checked = nil
        }
        body["instance"] = instance
        body["revision"] = revision
        body["projectPath"] = after.location?.path as Any? ?? NSNull()
        if body["path"] == nil { body["path"] = body["projectPath"] }
        if let archive = host.archive {
            body["projectID"] = archive.document.id.uuidString
        } else if body["projectID"] == nil {
            body["projectID"] = host.id.uuidString + "-" + host.documentToken
        }
        return body
    }

    /// Read only the unified manifest. Never restore a live renderer, resume
    /// jobs, extract paths supplied by the ZIP or hand out a writable revision.
    static func inspect(_ storage:ProjectStorage) throws -> Object {
        let folder = try SceneZIP.folder()
        defer { try? FileManager.default.removeItem(at:folder) }
        let file = folder.appendingPathComponent("manifest.json")
        let zip = folder.appendingPathComponent("workspace.zip")
        try ProjectArchive(storage.location).extract(UnifiedWindow.key,to:zip)
        try SceneZIP.run("unzip",["-p",zip.path,"manifest.json"],in:folder,output:file)
        guard let manifest = try JSONSerialization.jsonObject(with:Data(contentsOf:file,options:.mappedIfSafe)) as? Object,
              manifest["version"] as? Int == 2, let project = manifest["project"] as? Object,
              let scenes = project["scenes"] as? [String:Object],
              let selected = project["current"] as? String, scenes[selected] != nil else {
            throw ProjectFileError("Studio 工作区缺少场景清单或版本不受支持。")
        }
        let sessions: [Object] = scenes.keys.sorted().map { key in
            let scene = scenes[key]!
            return ["sessionID":key,"name":scene["name"] as? String ?? key,"tool":"studio",
                    "cameraCount":(scene["cams"] as? [Any])?.count ?? 0,
                    "modelCount":(scene["models"] as? [Any])?.count ?? 0,
                    "pathCount":(scene["paths"] as? [Any])?.count ?? 0]
        }
        return ["offline":true,"variant":"studio","path":storage.location.path,
                "projectID":storage.document.id.uuidString,"project":storage.location.deletingPathExtension().lastPathComponent,
                "sessions":sessions,"sessionID":selected,"active":sessions.first { $0["sessionID"] as? String == selected }!,
                "assetCount":(manifest["photos"] as? [Any])?.count ?? 0]
    }
}
