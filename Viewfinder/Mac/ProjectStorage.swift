import Foundation
import Darwin

/// Preserve the project manifest while storing each independently edited session in its own row.
private struct ManifestRows {
    typealias Object = [String: Any]
    static func json(_ value: Any) throws -> Data {
        try JSONSerialization.data(withJSONObject: value, options: [.sortedKeys, .withoutEscapingSlashes])
    }
    static func object(_ data: Data) throws -> Object {
        guard let value = try JSONSerialization.jsonObject(with: data) as? Object else {
            throw CocoaError(.fileReadCorruptFile)
        }
        return value
    }
    static func split(_ data: Data) throws -> [String: Data] {
        var header = try object(data)
        guard let sessions = header["sessions"] as? [Object] else { throw CocoaError(.fileReadCorruptFile) }
        var rows = [String: Data](), ids = [String]()
        for session in sessions {
            guard let id = (session["id"] as? String).flatMap(UUID.init(uuidString:))?.uuidString,
                  rows[id] == nil else { throw CocoaError(.fileReadCorruptFile) }
            rows[id] = try json(session)
            ids.append(id)
        }
        header["sessions"] = ids
        rows["project"] = try json(header)
        return rows
    }
    static func join(_ rows: [String: Data]) throws -> Data {
        guard let bytes = rows["project"] else { throw CocoaError(.fileReadCorruptFile) }
        var header = try object(bytes)
        guard let ids = header["sessions"] as? [String], Set(ids).count == ids.count,
              rows.count == ids.count + 1 else { throw CocoaError(.fileReadCorruptFile) }
        header["sessions"] = try ids.map { id -> Object in
            guard let data = rows[id], let uuid = UUID(uuidString: id),
                  let session = try? object(data), (session["id"] as? String).flatMap(UUID.init(uuidString:)) == uuid
            else { throw CocoaError(.fileReadCorruptFile) }
            return session
        }
        return try json(header)
    }

    // Apply only edits made by this model, retaining extra fields from existing manifests.
    static func applying(old: Object, new: Object, to stored: Object) -> Object {
        var result = stored
        for key in Set(old.keys).union(new.keys) {
            if let previous = old[key] as? NSObject, previous.isEqual(new[key]) { continue }
            if let before = old[key] as? Object, let after = new[key] as? Object, let raw = result[key] as? Object {
                result[key] = applying(old: before, new: after, to: raw)
            } else {
                result[key] = new[key]
            }
        }
        return result
    }
}

final class ProjectStorage {
    private struct ProjectHeader: Decodable {
        let schemaVersion: Int
        let id: UUID
        let name: String
        let createdAt: Date
        let updatedAt: Date
        let lastOpenedSessionId: UUID?
        let lastOpenedSessionByTool: [String: UUID]
        let sessions: [UUID]
    }

    static let fm = FileManager.default
    let location: URL
    let workspace: URL
    let replacementImages: ReplacementImageCache
    private(set) var document: ProjectDocument
    static let workspaceKey = "unified/workspace-v1.zip"
    private var revision: ProjectArchive.SaveRevision?
    private var workspaceParts: Int64
    private var observation: ProjectArchive.Observation?
    var hasWorkspace: Bool { workspaceParts > 0 }
    private var rows: [String: Data]
    private var cachedPaths = Set<String>()
    private var frameFolders: [String: URL] = [:]

    private var entryCache: [UUID:(manifest:String, frames:[ReferenceFrames.Entry])] = [:]

    // Only a committed media substitution joins this family. Other frame-manifest changes keep their own workspace.
    private struct MediaRevision {
        let root: String, parent: String, index: Int
    }
    private var mediaRevisions: [UUID: [String: MediaRevision]] = [:]

    func workspaceManifest(_ session: SessionRecord) -> String? {
        guard let key = session.viewfinderMedia?.referenceFrames else { return nil }
        return mediaRevisions[session.id]?[key]?.root ?? key
    }

    func registerMediaRevision(from old: SessionRecord, to new: SessionRecord, index: Int, frames: [ReferenceFrames.Entry]) {
        guard old.id == new.id, let before = old.viewfinderMedia?.referenceFrames,
              let after = new.viewfinderMedia?.referenceFrames, before != after else { return }
        entryCache[new.id] = (after,frames)
        mediaRevisions[new.id,default:[:]][after] = MediaRevision(root:workspaceManifest(old) ?? before,
                                                                  parent:before,index:index)
    }

    /// Find the rows touched across coalesced switches and both directions of undo.
    func mediaIndices(session: UUID, from: String, to: String) -> Set<Int>? {
        if from == to { return [] }
        let links = mediaRevisions[session] ?? [:]
        guard (links[from]?.root ?? from) == (links[to]?.root ?? to) else { return nil }
        if let step = links[to], step.parent == from { return [step.index] }
        if let step = links[from], step.parent == to { return [step.index] }
        var ancestry: Set<String> = [from], cursor = from
        while let step = links[cursor] { cursor = step.parent; ancestry.insert(cursor) }
        var indices = Set<Int>()
        cursor = to
        while !ancestry.contains(cursor), let step = links[cursor] {
            indices.insert(step.index); cursor = step.parent
        }
        let common = cursor
        cursor = from
        while cursor != common, let step = links[cursor] {
            indices.insert(step.index); cursor = step.parent
        }
        return indices
    }

    static func encoded(_ doc: ProjectDocument) throws -> Data {
        let enc = JSONEncoder()
        enc.dateEncodingStrategy = .iso8601
        enc.outputFormatting = [.prettyPrinted, .sortedKeys]
        var archive = doc
        for i in doc.sessions.indices where doc.sessions[i].sceneHierarchy?.unmodifiedSoloHiddenFrames != nil {
            archive.sessions[i].viewfinderMedia = doc.sessions[i].archivedViewfinderMedia
        }
        return try enc.encode(archive)
    }

    init(open url: URL) throws {
        location = url.standardizedFileURL.resolvingSymlinksInPath()
        replacementImages = ReplacementImageCache(archive:location)
        guard location.pathExtension.lowercased() == "filmscene" else { throw ProjectFileError("请选择 .filmscene 项目文件。") }
        let db = try ProjectArchive(location)
        (rows, revision, workspaceParts, observation) = try db.transaction(write:false) {
            try db.run("SELECT bytes FROM assets LIMIT 0")
            let parts = try db.partCount(Self.workspaceKey)
            return (try db.manifest(), try db.saveRevision(), parts, parts > 0 ? try ProjectArchive.Observation(db) : nil)
        }
        if revision?.hasWorkspace == true && workspaceParts == 0 {
            throw ProjectFileError("缺少原有的工作区数据。")
        }
        workspace = Self.fm.temporaryDirectory.appendingPathComponent("FilmScene-" + UUID().uuidString, isDirectory: true)
        let dec = JSONDecoder()
        dec.dateDecodingStrategy = .iso8601
        document = try dec.decode(ProjectDocument.self, from: ManifestRows.join(rows))
        guard document.schemaVersion == 1 else { throw ProjectFileError("不支持的项目版本：\(document.schemaVersion)") }
    }

    // Only the Studio worker may use the observation connection and archive
    // cache during a save or backup. Keep the live binding and its UI caches
    // on the main actor. Reopening the file would lose PRAGMA data_version.
    private var workspaceIOActive = false
    private var ownsWorkspace = true
    private static var workspaceBusy: ProjectFileError { ProjectFileError("工程正在保存或备份，请稍后再试。") }

    private init(workspaceWorker source: ProjectStorage) {
        location = source.location
        workspace = source.workspace
        ownsWorkspace = false
        replacementImages = source.replacementImages
        document = source.document
        rows = source.rows
        revision = source.revision
        workspaceParts = source.workspaceParts
        cachedPaths = source.cachedPaths
        observation = source.observation
        source.observation = nil
        source.workspaceIOActive = true
    }

    deinit { if ownsWorkspace { try? Self.fm.removeItem(at: workspace) } }

    // One-way ownership handoff only. The worker is never read on the main
    // actor between dispatch and completion. The live store is never sent.
    private struct WorkspaceTransfer: @unchecked Sendable {
        let storage: ProjectStorage?
    }

    @MainActor
    static func withWorkspaceIO<T: Sendable>(origin: ProjectStorage?,
        _ operation: @escaping @Sendable (ProjectStorage?) throws -> T) async throws -> T {
        guard origin?.workspaceIOActive != true else { throw workspaceBusy }
        let transfer = WorkspaceTransfer(storage: origin.map(ProjectStorage.init(workspaceWorker:)))
        defer {
            if let origin, let worker = transfer.storage {
                // save() advances these fields only after COMMIT. On failure
                // hand the original connection back for a conflict-safe retry.
                origin.observation = worker.observation
                origin.document = worker.document
                origin.rows = worker.rows
                origin.revision = worker.revision
                origin.workspaceParts = worker.workspaceParts
                origin.cachedPaths = worker.cachedPaths
                origin.workspaceIOActive = false
            }
        }
        return try await Task.detached(priority: .userInitiated) {
            try operation(transfer.storage)
        }.value
    }

    /// A nil target saves in place. A copy never replaces the live binding.
    @MainActor
    static func saveWorkspace(origin: ProjectStorage?, upload: URL, target: URL?, copy: Bool,
                              restoredMarker: String) async throws -> ProjectStorage? {
        let result = try await withWorkspaceIO(origin: origin) { worker -> WorkspaceTransfer in
            func write(_ storage: ProjectStorage) throws {
                var document = storage.document
                document.updatedAt = Date()
                try storage.save(document, files: [workspaceKey: upload], removingAssets: [workspaceKey, restoredMarker])
            }
            guard let target else {
                guard let worker, !copy else { throw ProjectFileError("缺少工程保存位置。") }
                try write(worker)
                worker.cacheSavedAsset(workspaceKey, from: upload)
                return WorkspaceTransfer(storage: nil)
            }
            if let worker {
                try worker.saveAs(to: target, editCopy: write)
            } else {
                try createUnified(name: target.deletingPathExtension().lastPathComponent, at: target, write: write)
            }
            guard !copy else { return WorkspaceTransfer(storage: nil) }
            let bound = try ProjectStorage(open: target)
            bound.cacheSavedAsset(workspaceKey, from: upload)
            return WorkspaceTransfer(storage: bound)
        }
        return copy ? nil : result.storage ?? origin
    }

    // SQLite needs write access beside the archive for its rollback journal.
    // Let missing or unreadable files report their own errors.
    var isReadOnly: Bool {
        Self.fm.isReadableFile(atPath: location.path) &&
            (!Self.fm.isWritableFile(atPath: location.path) ||
             !Self.fm.isWritableFile(atPath: location.deletingLastPathComponent().path))
    }

    func editableCopy(in directory: URL) -> URL {
        let source = location.deletingPathExtension().lastPathComponent
        let name = (source.hasPrefix(".") || source.utf8.count > 220 ? "工程" : source) + " 可编辑副本"
        var number = 1
        while true {
            let suffix = number == 1 ? "" : " \(number)"
            let url = directory.appendingPathComponent(name + suffix + ".filmscene", isDirectory: false)
            if !Self.fm.fileExists(atPath: url.path) { return url }
            number += 1
        }
    }

    func saveEditableCopy(to target: URL) throws -> ProjectStorage {
        guard Self.fm.isWritableFile(atPath: target.deletingLastPathComponent().path) else {
            throw ProjectFileError("所选目录不可写，请选择其他保存位置。")
        }
        guard !Self.fm.fileExists(atPath: target.path) else {
            throw ProjectFileError("已有同名文件，请选择其他名称或目录。")
        }
        try saveAs(to: target)
        let copy = try ProjectStorage(open: target)
        guard !copy.isReadOnly else { throw ProjectFileError("副本仍为只读，请选择其他保存位置。") }
        return copy
    }

    private static func checkedHeader(at url: URL) throws -> ProjectHeader {
        let values = try url.resourceValues(forKeys: [.isRegularFileKey, .isHiddenKey])
        guard url.pathExtension.lowercased() == "filmscene", !url.lastPathComponent.hasPrefix("."),
              values.isRegularFile == true, values.isHidden != true else {
            throw CocoaError(.fileReadUnsupportedScheme)
        }
        let (json, sessionKeys) = try ProjectArchive(url).projectHeader()
        let decoder = JSONDecoder()
        decoder.dateDecodingStrategy = .iso8601
        let header = try decoder.decode(ProjectHeader.self, from: json)
        guard header.schemaVersion == 1, sessionKeys.count == header.sessions.count,
              sessionKeys == Set(header.sessions.map(\.uuidString)) else { throw CocoaError(.fileReadCorruptFile) }
        return header
    }

    static func indexEntry(at url: URL) throws -> ProjectEntry {
        let header = try checkedHeader(at:url)
        return ProjectEntry(id: header.id, name: header.name, folderPath: url.path, lastVisitedAt: .distantPast)
    }

    // Copying an old archive into Projects must not make it the latest save.
    static func workspaceSave(at url: URL, key: String) throws -> (id:UUID, date:Date)? {
        let header = try checkedHeader(at:url)
        guard try ProjectArchive(url).contains(key) else { return nil }
        return (header.id,header.updatedAt)
    }

    static func checkKey(_ key: String) throws {
        guard !key.contains("\\"), !key.contains(":"), !key.contains("\0"),
              key.components(separatedBy: "/").allSatisfy({ !$0.isEmpty && $0 != "." && $0 != ".." }) else {
            throw ProjectFileError("无效的项目素材路径：\(key)")
        }
    }

    static func local(_ key: String, in root: URL) throws -> URL {
        try checkKey(key)
        let base = root.standardizedFileURL.resolvingSymlinksInPath()
        let url = base.appendingPathComponent(key).standardizedFileURL.resolvingSymlinksInPath()
        guard url.path.hasPrefix(base.path + "/") else { throw ProjectFileError("素材路径超出项目：\(key)") }
        return url
    }

    /// The host discards its upload immediately after saving. Keep its immutable
    /// APFS clone in the existing resource cache so a later backup can read it
    /// without extracting a full second ZIP. On other volumes resource() falls back.
    func cacheSavedAsset(_ key: String, from upload: URL) {
        guard !workspaceIOActive,!cachedPaths.contains(key),let url=try? Self.local(key,in:workspace) else {return}
        do {try Self.fm.createDirectory(at:url.deletingLastPathComponent(),withIntermediateDirectories:true)}
        catch {return}
        if clonefile(upload.path,url.path,UInt32(CLONE_NOFOLLOW))==0 {cachedPaths.insert(key)}
    }

    func resource(_ key: String) throws -> URL {
        guard !workspaceIOActive else { throw Self.workspaceBusy }
        let url = try Self.local(key, in: workspace)
        if !cachedPaths.contains(key) {
            try ProjectArchive(location).extract(key, to: url)
            cachedPaths.insert(key)
        }
        guard (try? url.resourceValues(forKeys: [.isRegularFileKey]).isRegularFile) == true else {
            throw ProjectFileError("缺少素材：\(key)")
        }
        return url
    }

    static func originalChiselDocumentKey(_ sessionID: UUID) -> String {
        sessionPrefix(sessionID) + "chisel/original.scene"
    }

    func originalChiselDocument(_ sessionID: UUID) throws -> URL? {
        let key = Self.originalChiselDocumentKey(sessionID)
        guard try ProjectArchive(location).contains(key) else { return nil }
        return try resource(key)
    }

    func containsAsset(_ key: String) -> Bool {
        (try? ProjectArchive(location).contains(key)) == true
    }

    func referenceEntries(_ manifest: URL, prefix: String) throws -> ([ReferenceFrames.Entry], Bool) {
        var entries = try ReferenceFrames.entries(in: manifest)
        let archive = try ProjectArchive(location)
        var enriched = false
        for i in entries.indices {
            // Earlier single-photo and Torii archives stored sidecars alongside the RGB.
            let stem = (entries[i].image as NSString).deletingPathExtension
            let single = stem == "rgb"
            let confidence = single ? "confidence.png" : stem + "-confidence.png"
            let linear = single ? "linear.exr" : stem + "-depth.exr"
            if entries[i].confidence == nil, (try? archive.contains(prefix + confidence)) == true {
                entries[i].confidence = confidence
                enriched = true
            }
            if entries[i].linear == nil, !entries[i].depth.hasSuffix("/scene-depth.f32"),
               (try? archive.contains(prefix + linear)) == true {
                entries[i].linear = linear
                enriched = true
            }
        }
        return (entries,enriched)
    }

    /// Version selection changes asset paths on an existing row and keeps metadata written by newer clients.
    func preserveFrameMetadata(from old: SessionRecord, staged: URL) throws {
        guard let key = old.viewfinderMedia?.referenceFrames else { throw ProjectFileError("缺少原机位清单。") }
        let original = try Data(contentsOf:resource(Self.sessionPrefix(old.id)+key))
        let known = try JSONEncoder().encode(JSONDecoder().decode([ReferenceFrames.Entry].self,from:original))
        guard let raw = try JSONSerialization.jsonObject(with:original) as? [ManifestRows.Object],
              let before = try JSONSerialization.jsonObject(with:known) as? [ManifestRows.Object],
              let after = try JSONSerialization.jsonObject(with:Data(contentsOf:staged)) as? [ManifestRows.Object],
              before.count == after.count, raw.count == after.count else { throw ProjectFileError("参考帧已发生变化。") }
        let merged = after.indices.map { ManifestRows.applying(old:before[$0],new:after[$0],to:raw[$0]) }
        try JSONSerialization.data(withJSONObject:merged).write(to:staged,options:.atomic)
    }

    // Flatten only the paths. Read the latest edited manifest for every structural change.
    func sessionEntries(_ session: SessionRecord) throws -> [ReferenceFrames.Entry] {
        guard let key = session.viewfinderMedia?.referenceFrames else { return [] }
        if let cached = entryCache[session.id], cached.manifest == key { return cached.frames }
        let dir = (key as NSString).deletingLastPathComponent
        let relative = dir.isEmpty ? "" : dir + "/"
        let prefix = Self.sessionPrefix(session.id)
        let entries = try referenceEntries(resource(prefix + key), prefix: prefix + relative).0
        let frames = entries.map { $0.relativeToSession(relative) }
        entryCache[session.id] = (key,frames)
        return frames
    }

    func frameFolder(for session: SessionRecord) throws -> URL? {
        guard let relative = session.viewfinderMedia?.referenceFrames else { return nil }
        let key = Self.sessionPrefix(session.id) + relative
        if let dir = frameFolders[key] { return dir }
        let manifest = try resource(key)
        let prefix = String(key.prefix(through: key.lastIndex(of: "/")!))
        let (entries,enriched) = try referenceEntries(manifest,prefix:prefix)
        for path in Set(entries.flatMap(\.files)) { _ = try resource(prefix + path) }
        var folder = manifest.deletingLastPathComponent()
        if enriched || manifest.lastPathComponent != "frames.json" {
            // Immutable manifest revisions share asset bytes, even after repeated ZIP appends.
            folder = workspace.appendingPathComponent(UUID().uuidString)
            try Self.fm.createDirectory(at: folder, withIntermediateDirectories: true)
            for path in Set(entries.flatMap(\.files)) {
                let file = try Self.local(path, in: folder)
                try Self.fm.createDirectory(at: file.deletingLastPathComponent(), withIntermediateDirectories: true)
                try Self.fm.linkItem(at: resource(prefix + path), to: file)
            }
            try JSONEncoder().encode(entries).write(to: folder.appendingPathComponent("frames.json"))
        }
        frameFolders[key] = folder
        return folder
    }

    static func sessionPrefix(_ id: UUID) -> String { "sessions/" + id.uuidString + "/" }

    // Patch selected fields in place, preserving unknown fields and earlier assets and paths.
    func editFrames(_ edits: [ReferenceFrames.Edit], in session: SessionRecord,
                    saving next: ProjectDocument, files: [String:URL] = [:]) throws -> [ReferenceFrames.Edit] {
        guard let path = session.viewfinderMedia?.referenceFrames,
              !edits.isEmpty,
              Set(edits.map(\.index)).count == edits.count else { throw ProjectFileError("参考帧选择已失效。") }
        let key = Self.sessionPrefix(session.id) + path
        let source = try resource(key)
        let display = frameFolders[key]?.appendingPathComponent("frames.json") ?? source
        let entries = try ReferenceFrames.entries(in: source)
        let previous = try edits.map { edit -> ReferenceFrames.Edit in
            guard entries.indices.contains(edit.index) else { throw ProjectFileError("参考帧选择已失效。") }
            let entry = entries[edit.index]
            let label = edit.label == nil ? nil : entry.label
            guard let position = edit.position, let quaternion = edit.quaternion else {
                guard edit.position == nil, edit.quaternion == nil, edit.calibration == nil, label != nil else {
                    throw ProjectFileError("参考机位参数无效。")
                }
                return .init(index:edit.index,position:nil,quaternion:nil,label:label)
            }
            guard position.count == 3, quaternion.count == 4,
                  position.allSatisfy(\.isFinite), quaternion.allSatisfy(\.isFinite),
                  quaternion.contains(where: { $0 != 0 }) else { throw ProjectFileError("参考机位参数无效。") }
            let pose = entry.camera.extrinsics
            return .init(index:edit.index,position:pose.position,quaternion:pose.quaternion,
                         calibration:edit.calibration == nil ? nil : .init(entry),label:label)
        }
        func patch(_ url: URL) throws -> Data {
            guard var frames = try JSONSerialization.jsonObject(with:Data(contentsOf:url)) as? [[String:Any]],
                  frames.count == entries.count else { throw ProjectFileError("参考机位清单已更改。") }
            for edit in edits {
                if let label = edit.label { frames[edit.index]["label"] = label }
                guard let position = edit.position, let quaternion = edit.quaternion else { continue }
                guard var camera = frames[edit.index]["camera"] as? [String:Any],
                      var pose = camera["extrinsics"] as? [String:Any] else { throw ProjectFileError("缺少参考机位。") }
                pose["position"] = position
                pose["quaternion"] = quaternion
                if let c = edit.calibration {
                    try Self.checkKey(c.depth)
                    guard var lens = camera["intrinsics"] as? [String:Any] else { throw ProjectFileError("缺少参考机位内参。") }
                    lens["fx"] = c.fx
                    lens["fy"] = c.fy
                    camera["intrinsics"] = lens
                    frames[edit.index]["depth"] = c.depth
                    frames[edit.index]["linear"] = c.linear
                    frames[edit.index]["bounds"] = c.bounds
                    frames[edit.index]["focusDistance"] = c.focusDistance
                }
                camera["extrinsics"] = pose
                frames[edit.index]["camera"] = camera
            }
            return try JSONSerialization.data(withJSONObject:frames)
        }
        let bytes = try patch(source)
        let rendered = display == source ? nil : try patch(display)
        try save(next,files:files,frameManifest:(key,bytes))
        // The live WebView reuses its loaded depth. Materialize links to the
        // archived depth revision next time the folder is requested.
        if edits.contains(where:{ $0.calibration != nil }) { frameFolders.removeValue(forKey:key) }
        do {
            try bytes.write(to:source,options:.atomic)
            try rendered?.write(to:display,options:.atomic)
        } catch {
            // The database has committed. Rematerialize the cache on the next read.
            cachedPaths.remove(key)
            frameFolders.removeValue(forKey:key)
        }
        return previous
    }

    /// New resources and their manifest references are committed together.
    func save(_ next: ProjectDocument, files: [String: URL] = [:], preview: (String, Data)? = nil,
              deleting session: UUID? = nil, frameManifest: (String,Data)? = nil, removingAssets: [String] = []) throws {
        let before = try ManifestRows.split(Self.encoded(document))
        let after = try ManifestRows.split(Self.encoded(next))
        var updated = rows
        for (key, bytes) in after where before[key] != bytes {
            if let old = before[key], let raw = rows[key] {
                updated[key] = try ManifestRows.json(ManifestRows.applying(old: ManifestRows.object(old),
                    new: ManifestRows.object(bytes), to: ManifestRows.object(raw)))
            } else { updated[key] = bytes }
        }
        for key in before.keys where after[key] == nil { updated[key] = nil }
        for key in files.keys { try Self.checkKey(key) }
        let previewURL = try preview.map { try Self.local($0.0, in: workspace) }
        let db = try ProjectArchive(location, writable: true)
        let (nextRevision, nextParts, nextObservation) = try db.transaction { () -> (ProjectArchive.SaveRevision, Int64, ProjectArchive.Observation?) in
            try verifyCurrent(db)
            for (key, value) in updated where rows[key] != value { try db.set(key, value) }
            if let session {
                let prefix = Self.sessionPrefix(session)
                try db.run("DELETE FROM manifest WHERE key=?", [.text(session.uuidString)])
                try db.run("DELETE FROM assets WHERE path>=? AND path<?",
                           [.text(prefix), .text(String(prefix.dropLast()) + "0")])
            }
            // Keep the previous ZIP parts for byte comparisons until commit.
            // Plain inserts still reject an unexpected existing asset.
            let replacesWorkspace = removingAssets.contains(Self.workspaceKey) && files[Self.workspaceKey] != nil
            for key in removingAssets {
                try Self.checkKey(key)
                if replacesWorkspace && key == Self.workspaceKey { continue }
                try db.run("DELETE FROM assets WHERE path=?", [.text(key)])
            }
            for (key, url) in files {
                if replacesWorkspace && key == Self.workspaceKey {
                    try db.replaceWorkspace(key, from: url)
                } else {
                    try db.insert(key, from: url)
                }
            }
            if let (key, bytes) = frameManifest { try db.replace(key,bytes:bytes) }
            if let (key, bytes) = preview { try db.replace(key, bytes: bytes) }
            let parts = try db.partCount(Self.workspaceKey)
            let revision = ProjectArchive.SaveRevision(id:UUID(), hasWorkspace:parts > 0)
            try db.setSaveRevision(revision)
            // A connection's own commit leaves data_version unchanged.
            // Capture it before releasing the write lock, never after.
            return (revision, parts, parts > 0 ? try ProjectArchive.Observation(db) : nil)
        }
        // Never advance our in-memory snapshot if COMMIT failed.
        observation = nextObservation
        revision = nextRevision
        workspaceParts = nextParts
        if let preview, let url = previewURL {
            cachedPaths.remove(preview.0)
            try? Self.fm.removeItem(at: url)
        }
        for key in removingAssets where cachedPaths.remove(key) != nil {
            if let url = try? Self.local(key, in: workspace) {
                try? Self.fm.removeItem(at: url)
            }
        }
        if let (key,_) = frameManifest {
            for (id,cached) in entryCache where Self.sessionPrefix(id) + cached.manifest == key { entryCache[id] = nil }
        }
        if let session { entryCache[session] = nil; mediaRevisions[session] = nil }
        rows = updated
        document = next
        if let session {
            let dir = workspace.appendingPathComponent(Self.sessionPrefix(session))
            try? Self.fm.removeItem(at: dir)
        }
    }

    private static var changedExternally: ProjectFileError { ProjectFileError("项目已在别处更改，请重新打开后再保存。") }

    private func verifyCurrent(_ db: ProjectArchive) throws {
        guard !workspaceIOActive else { throw Self.workspaceBusy }
        // Older writers may preserve the manifest, part count and revision.
        guard try observation?.isCurrent() != false, try db.saveRevision() == revision, try db.manifest() == rows,
              try db.partCount(Self.workspaceKey) == workspaceParts else { throw Self.changedExternally }
    }

    // The caller pins a read transaction while copying the matching native resources.
    func backupManifest(_ db: ProjectArchive) throws -> [String: Data] {
        try verifyCurrent(db)
        return rows
    }

    // Build and check a sibling file before publishing. RENAME_EXCL protects a new name
    // if another process creates it after the save panel closes.
    private static func publish(to destination: URL, replacing: Bool, build: (URL) throws -> Void) throws {
        guard destination.pathExtension.lowercased() == "filmscene" else { throw ProjectFileError("请选择 .filmscene 文件。") }
        let folder = destination.deletingLastPathComponent()
        let staging = folder.appendingPathComponent(".FilmScene-" + UUID().uuidString + ".filmscene")
        defer { try? fm.removeItem(at: staging) }
        try build(staging)
        _ = try ProjectStorage(open: staging)
        // A hot journal belongs to its database. Never attach it to a replacement.
        for suffix in ["-journal", "-wal", "-shm"] where fm.fileExists(atPath: destination.path + suffix) {
            throw ProjectFileError("目标项目正在使用或等待恢复，请先打开并关闭它。")
        }
        if replacing, let existing = try? ProjectArchive(destination, writable: true) {
            // SQLite locks a live destination and rolls back an interrupted replacement.
            try ProjectArchive(staging).copy(into: existing)
            return
        }
        let rc = replacing ? rename(staging.path, destination.path)
                           : renamex_np(staging.path, destination.path, UInt32(RENAME_EXCL))
        guard rc == 0 else { throw NSError(domain: NSPOSIXErrorDomain, code: Int(errno)) }
    }

    static func createUnified(name:String,at target:URL,replacing:Bool = false,write:(ProjectStorage)throws->Void) throws {
        try publish(to:target,replacing:replacing){url in
            let db=try ProjectArchive(url,create:true)
            let rows=try ManifestRows.split(encoded(ProjectDocument(name:name)))
            try db.transaction{for (k,v) in rows{try db.set(k,v)}}
            try write(ProjectStorage(open:url))
        }
    }

    static func create(_ document: ProjectDocument, at target: URL, replacing: Bool = false) throws {
        let rows = try ManifestRows.split(encoded(document))
        try publish(to: target, replacing: replacing) { stage in
            let db = try ProjectArchive(stage, create: true)
            try db.transaction { for (key, value) in rows { try db.set(key, value) } }
        }
    }

    func saveAs(to target: URL, replacing: Bool = false, editCopy: ((ProjectStorage) throws -> Void)? = nil) throws {
        if target.standardizedFileURL.resolvingSymlinksInPath() == location {
            throw ProjectFileError("另存为请选择新的文件位置或名称。")
        }
        try Self.publish(to: target, replacing: replacing) { stage in
            do {
                let db = try ProjectArchive(stage, create: true)
                let source = try ProjectArchive(location)
                try source.transaction(write: false) {
                    try verifyCurrent(source)
                    try source.copy(into: db)
                }
            }
            if let editCopy { try editCopy(ProjectStorage(open: stage)) }
        }
    }

}


/// Chisel imports self-contained glTF 2.0 triangle meshes. The original asset
/// is stored unchanged; WebKit decodes the modeling geometry for white mode.
enum ChiselGLB {
    private typealias Object = [String: Any]

    static func isAssetName(_ name: String) -> Bool {
        name.count == 40 && name.hasSuffix(".glb") && UUID(uuidString: String(name.dropLast(4))) != nil
    }

    static func path(sessionID: UUID, name: String) throws -> String {
        guard isAssetName(name) else { throw ProjectFileError("GLB 素材标识无效。") }
        return ProjectStorage.sessionPrefix(sessionID) + "chisel/models/" + name
    }

    static func copyForOriginalWorkspace(_ source: URL, to target: URL) throws {
        guard source.isFileURL, source.pathExtension.lowercased() == "glb",
              try source.resourceValues(forKeys:[.isRegularFileKey]).isRegularFile == true else {
            throw ProjectFileError("请选择本地 GLB 模型文件。")
        }
        try FileManager.default.createDirectory(at:target.deletingLastPathComponent(),withIntermediateDirectories:false,
                                                attributes:[.posixPermissions:0o700])
        try FileManager.default.copyItem(at:source,to:target)
        try validate(target, requireEmbedded: true)
    }

    static func validate(_ url: URL, requireEmbedded: Bool = false) throws {
        guard url.isFileURL, url.pathExtension.lowercased() == "glb",
              try url.resourceValues(forKeys: [.isRegularFileKey]).isRegularFile == true else {
            throw ProjectFileError("请选择本地 GLB 模型文件。")
        }
        let data = try Data(contentsOf: url, options: .mappedIfSafe)
        let invalid = ProjectFileError("GLB 文件缺少有效的 glTF 2.0 网格或已损坏。")
        func word(_ offset: Int) -> UInt32 {
            data.withUnsafeBytes { UInt32(littleEndian: $0.loadUnaligned(fromByteOffset: offset, as: UInt32.self)) }
        }
        guard data.count >= 28, word(0) == 0x46546C67, word(4) == 2, Int(word(8)) == data.count,
              word(16) == 0x4E4F534A else { throw invalid }
        let bin = 20 + Int(word(12))
        guard bin + 8 <= data.count, word(bin + 4) == 0x004E4942,
              bin + 8 + Int(word(bin)) <= data.count,
              let json = try? JSONSerialization.jsonObject(with: data[20..<bin]) as? Object,
              let asset = json["asset"] as? Object, asset["version"] as? String == "2.0",
              let buffers = json["buffers"] as? [Object], buffers.count == 1,
              let views = json["bufferViews"] as? [Object], let accessors = json["accessors"] as? [Object],
              let scenes = json["scenes"] as? [Object], let nodes = json["nodes"] as? [Object],
              let meshes = json["meshes"] as? [Object] else { throw invalid }
        guard buffers[0]["uri"] == nil,
              (json["extensionsRequired"] as? [String] ?? []).allSatisfy({
                  $0 == "KHR_mesh_quantization" || $0 == "EXT_mesh_gpu_instancing" || $0.hasPrefix("KHR_materials_") ||
                  $0 == "KHR_texture_transform" || $0 == "KHR_texture_basisu" ||
                  $0 == "EXT_texture_webp" || $0 == "EXT_texture_avif" || $0 == "KHR_lights_punctual"
              }) else {
            throw ProjectFileError("请选择自包含 GLB。请在导出时关闭 Draco、Meshopt 或其他必需的网格扩展。")
        }
        if requireEmbedded {
            func embedded(_ value: Any) -> Bool {
                if let list = value as? [Any] { return list.allSatisfy(embedded) }
                guard let object = value as? Object else { return true }
                if let reference = object["uri"] {
                    let types = ["png","jpeg","webp","avif","ktx2"]
                    guard let uri = reference as? String,
                          types.contains(where:{uri.hasPrefix("data:image/\($0);base64,")}) else { return false }
                }
                return object.values.allSatisfy(embedded)
            }
            guard embedded(json) else { throw ProjectFileError("GLB 必须内嵌模型和贴图素材。") }
        }
        let binBytes = Int(word(bin))
        guard let bufferBytes = buffers[0]["byteLength"] as? Int, bufferBytes > 0, bufferBytes <= binBytes,
              views.allSatisfy({ view in
                  let start = view["byteOffset"] as? Int ?? 0
                  let count = view["byteLength"] as? Int ?? 0
                  return view["buffer"] as? Int == 0 && start >= 0 && start <= bufferBytes &&
                         count > 0 && count <= bufferBytes - start
              }) else { throw invalid }

        let componentSizes = [5120:1, 5121:1, 5122:2, 5123:2, 5125:4, 5126:4]
        let componentCounts = ["SCALAR":1, "VEC2":2, "VEC3":3, "VEC4":4, "MAT4":16]
        func fitsView(_ index: Int, offset: Int, count: Int, width: Int, component: Int, interleaved: Bool) -> Bool {
            guard views.indices.contains(index), offset >= 0, count > 0, offset % component == 0,
                  let bytes = views[index]["byteLength"] as? Int, bytes >= width, offset <= bytes - width else {
                return false
            }
            let stride = interleaved ? views[index]["byteStride"] as? Int ?? width : width
            let start = views[index]["byteOffset"] as? Int ?? 0
            return stride >= width && stride % component == 0 && start % component == 0 &&
                   count - 1 <= (bytes - offset - width) / stride
        }
        var checked = Set<Int>()
        func checkAccessor(_ index: Int) throws {
            guard accessors.indices.contains(index) else { throw invalid }
            guard checked.insert(index).inserted else { return }
            let accessor = accessors[index]
            guard let componentType = accessor["componentType"] as? Int, let component = componentSizes[componentType],
                  let type = accessor["type"] as? String, let components = componentCounts[type],
                  let count = accessor["count"] as? Int, count > 0 else { throw invalid }
            let width = component * components
            if let view = accessor["bufferView"] as? Int {
                guard fitsView(view, offset: accessor["byteOffset"] as? Int ?? 0, count: count,
                               width: width, component: component, interleaved: true) else { throw invalid }
            } else if accessor["sparse"] == nil { throw invalid }
            if let sparse = accessor["sparse"] as? Object {
                guard let length = sparse["count"] as? Int, length <= count,
                      let indices = sparse["indices"] as? Object, let values = sparse["values"] as? Object,
                      let indexView = indices["bufferView"] as? Int, let valueView = values["bufferView"] as? Int,
                      let indexType = indices["componentType"] as? Int, [5121, 5123, 5125].contains(indexType),
                      let indexSize = componentSizes[indexType],
                      fitsView(indexView, offset: indices["byteOffset"] as? Int ?? 0, count: length,
                               width: indexSize, component: indexSize, interleaved: false),
                      fitsView(valueView, offset: values["byteOffset"] as? Int ?? 0, count: length,
                               width: width, component: component, interleaved: false) else { throw invalid }
            }
        }

        let sceneIndex = json["scene"] as? Int ?? 0
        guard scenes.indices.contains(sceneIndex), let roots = scenes[sceneIndex]["nodes"] as? [Int] else { throw invalid }
        var pending = roots
        var seen = Set<Int>()
        var hasTriangles = false
        while let id = pending.popLast() {
            guard nodes.indices.contains(id), seen.insert(id).inserted else { throw invalid }
            let node = nodes[id]
            for (key, count) in [("matrix",16),("translation",3),("scale",3),("rotation",4)] where node[key] != nil {
                guard let vector = node[key] as? [Double], vector.count == count, vector.allSatisfy(\.isFinite) else {
                    throw invalid
                }
            }
            if let ext = node["extensions"] as? Object, let instances = ext["EXT_mesh_gpu_instancing"] as? Object {
                guard let attributes = instances["attributes"] as? [String: Int] else { throw invalid }
                for accessor in attributes.values { try checkAccessor(accessor) }
            }
            pending.append(contentsOf: node["children"] as? [Int] ?? [])
            guard let mesh = node["mesh"] as? Int else { continue }
            guard meshes.indices.contains(mesh), let primitives = meshes[mesh]["primitives"] as? [Object] else { throw invalid }
            for primitive in primitives {
                let mode = primitive["mode"] as? Int ?? 4
                guard (4...6).contains(mode) else { continue }
                let extensions = primitive["extensions"] as? Object ?? [:]
                if extensions["KHR_draco_mesh_compression"] != nil {
                    throw ProjectFileError("请关闭 Draco 压缩后重新导出 GLB。")
                }
                guard let attributes = primitive["attributes"] as? Object, let position = attributes["POSITION"] as? Int,
                      accessors.indices.contains(position), accessors[position]["type"] as? String == "VEC3",
                      let count = accessors[position]["count"] as? Int, count >= 3 else { throw invalid }
                let triangleVertexCount: Int
                if let indices = primitive["indices"] as? Int {
                    try checkAccessor(indices)
                    guard accessors[indices]["type"] as? String == "SCALAR",
                          let count = accessors[indices]["count"] as? Int, count >= 3,
                          let component = accessors[indices]["componentType"] as? Int,
                          [5121,5123,5125].contains(component) else { throw invalid }
                    triangleVertexCount = count
                } else { triangleVertexCount = count }
                guard mode != 4 || triangleVertexCount % 3 == 0 else { throw invalid }
                for value in attributes.values {
                    guard let accessor = value as? Int else { throw invalid }
                    try checkAccessor(accessor)
                    guard accessors[accessor]["count"] as? Int == count else { throw invalid }
                }
                if let targets = primitive["targets"] as? [[String: Int]] {
                    for accessor in targets.flatMap({ $0.values }) { try checkAccessor(accessor) }
                }
                hasTriangles = true
            }
        }
        guard hasTriangles else { throw ProjectFileError("GLB 的默认场景没有可导入的三角网格。") }
    }
}

/// Resolve legacy image identities once per open archive, off the app's main actor.
actor ReplacementImageCache {
    private let archive: URL
    private var cached: [String:String] = [:]

    init(archive: URL) { self.archive = archive }

    func fingerprints(session: UUID, paths: Set<String>) -> [String:String] {
        let prefix = ProjectStorage.sessionPrefix(session)
        let keys = paths.map { prefix + $0 }
        let missing = Set(keys.filter { cached[$0] == nil })
        if !missing.isEmpty && !Task.isCancelled {
            for (key,value) in Self.read(missing,archive:archive) { cached[key] = value }
        }
        return Dictionary(uniqueKeysWithValues:paths.compactMap { path in cached[prefix + path].map { (path,$0) } })
    }

    func prepare(image: URL, session: UUID, paths: Set<String>) throws -> (String,[String:String]) {
        try Task.checkCancellation()
        let fingerprint = try FrameReplacement.fingerprint(image:image)
        return (fingerprint,fingerprints(session:session,paths:paths))
    }

    static func read(_ keys: Set<String>, archive: URL) -> [String:String] {
        guard !keys.isEmpty, let reader = try? ProjectArchive(archive), let tmp = try? SceneZIP.folder() else { return [:] }
        defer { try? FileManager.default.removeItem(at:tmp) }
        let file = tmp.appendingPathComponent("image")
        var values: [String:String] = [:]
        for key in keys {
            guard !Task.isCancelled else { break }
            defer { try? FileManager.default.removeItem(at:file) }
            do {
                try reader.extract(key,to:file)
                values[key] = try FrameReplacement.fingerprint(image:file)
            } catch { continue }
        }
        return values
    }
}
