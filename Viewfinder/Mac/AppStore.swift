import simd
import AppKit
import ImageIO
import Foundation
import UniformTypeIdentifiers

extension UTType {
    static let filmScene = UTType(exportedAs: "local.filmscene.project", conformingTo: .data)
}

@MainActor
final class AppStore: ObservableObject {
    @Published private(set) var projects: [ProjectEntry] = []
    @Published private(set) var recentProjects: [ProjectEntry] = []
    @Published private(set) var projectDirectory: URL
    @Published private(set) var projectDirectoryIssue: String?
    @Published var isCreatingProject = false
    let defaultProjectDirectory: URL
    @Published private(set) var currentProject: ProjectDocument?
    @Published private(set) var currentProjectURL: URL?
    @Published var selectedTool: ToolKind = .viewfinder
    @Published var selectedSessionID: UUID?
    @Published var route: AppRoute = .home
    @Published private(set) var previewRevision: [UUID: Int] = [:]

    @Published private(set) var keySource: AtlasKeyStore.Source?
    @Published private(set) var keyReadError: String?
    var hasAPIKey: Bool { keySource != nil }
    @Published var bannerError: String?
    private(set) var storage: ProjectStorage?
    @Published private(set) var runningPoses = Set<URL>()
    @Published private(set) var generationTasks = [UUID:Task<Void,Never>]()
    private struct ReplacementPromptKey: Hashable {
        let archive: URL
        let project: UUID
        let session: UUID
        let signature: String
    }
    // The caller's cancellation handler may run off the main actor.
    private final class ReplacementPromptCallers: @unchecked Sendable {
        private let lock = NSLock()
        private var ids = Set<UUID>()
        func add(_ id: UUID) { _ = lock.withLock { ids.insert(id) } }
        func remove(_ id: UUID) { _ = lock.withLock { ids.remove(id) } }
        var hasActiveCaller: Bool { lock.withLock { !ids.isEmpty } }
    }
    private struct ReplacementPromptRun {
        let callers: ReplacementPromptCallers
        let task: Task<(UUID,String),Error>
    }
    private var replacementPromptTasks = [ReplacementPromptKey: ReplacementPromptRun]()
    @Published private var textImageTasks: [URL: Task<Void, Never>] = [:]
    private var poseTasks: [URL: Task<Void,Never>] = [:]
    private var chiselHistory = [UUID: ChiselHistory]()
    private var frameCache: [String: (manifest: String, frames: [ReferenceFrames.Frame])] = [:]
    struct EditorChanges {
        let sessionID: UUID
        let name: String?
        let pose: CameraPose?
        let preview: Data?
    }
    var captureEditor: (() async -> EditorChanges?)?
    var flushOriginalChisel: (() async throws -> Void)?
    var leaveOriginalChisel: (() async throws -> Void)?
    var detachOriginalChisel: (() -> Void)?
    var originalChiselBindingID: UUID?
    private var nextChiselSessionID = UUID()
    @Published private var preparingNewChisel = false
    var captureObservation: (() async -> CameraPose?)?
    var revealAddedPhoto: String?
    private let poseClient: () throws -> AtlasPoseClient
    let credits: CreditLedger
    private let defaults: UserDefaults

    private let recentProjectsDefaultsKey = "filmscene.recentProjects.v1"
    private let lastProjectPathDefaultsKey = "filmscene.lastProjectPath.v1"
    private let projectDirectoryDefaultsKey = "filmscene.projectDirectory.v1"
    private let fileManager = FileManager.default
    private let preparesDefaultDirectory: Bool
    private let courtyardURL: URL?
    private var openedProjects: [ProjectEntry] = []
    private var projectScan: Task<Void, Never>?
    private var projectScanID = UUID()
    private var restoringInitialProject = false
    private let chooseEditableCopy: (@MainActor (URL) -> URL?)?
    private var choosingEditableCopy = false

    private lazy var encoder: JSONEncoder = {
        let enc = JSONEncoder()
        enc.dateEncodingStrategy = .iso8601
        enc.outputFormatting = [.prettyPrinted, .sortedKeys]
        return enc
    }()

    private lazy var decoder: JSONDecoder = {
        let dec = JSONDecoder()
        dec.dateDecodingStrategy = .iso8601
        return dec
    }()

    init(defaults: UserDefaults = .standard, loadInitial: Bool = true, ledger: CreditLedger? = nil,
         defaultProjectDirectory: URL? = nil, legacyProjectsDirectory: URL? = nil,
         chooseEditableCopy: (@MainActor (URL) -> URL?)? = nil,
         poseClient: @escaping () throws -> AtlasPoseClient = {
        try AtlasKeyStore.local.poseClient()
    }) {
        self.credits = ledger ?? CreditLedger(folder:loadInitial ? CreditLedger.local : nil)
        self.poseClient = poseClient
        self.chooseEditableCopy = chooseEditableCopy
        self.defaults = defaults
        let fm = FileManager.default
        let documents = fm.urls(for: .documentDirectory, in: .userDomainMask).first
            ?? fm.homeDirectoryForCurrentUser.appendingPathComponent("Documents", isDirectory: true)
        let primary = (defaultProjectDirectory ?? documents.appendingPathComponent("Film Scene/Projects", isDirectory: true)).standardizedFileURL
        self.defaultProjectDirectory = primary
        self.projectDirectory = defaults.string(forKey: projectDirectoryDefaultsKey).map {
            URL(fileURLWithPath: $0, isDirectory: true).standardizedFileURL
        } ?? primary
        self.preparesDefaultDirectory = loadInitial || defaultProjectDirectory != nil
        let support = fm.urls(for: .applicationSupportDirectory, in: .userDomainMask).first
            ?? fm.homeDirectoryForCurrentUser.appendingPathComponent("Library/Application Support", isDirectory: true)
        let legacy = legacyProjectsDirectory ?? (loadInitial ? support.appendingPathComponent("Film Scene/Projects", isDirectory: true) : nil)
        self.courtyardURL = legacy?.appendingPathComponent("雕塑庭院.filmscene")
        openedProjects = loadSavedProjectEntries()
        guard loadInitial else { return }
        refreshAPIKeyStatus()
        loadInitialProjects()
    }

    // MARK: - Derived State

    var currentToolSessions: [SessionRecord] {
        guard let project = currentProject else { return [] }
        return project.sessions
            .filter { $0.tool == selectedTool }
            .sorted { $0.createdAt < $1.createdAt }
    }

    var selectedSession: SessionRecord? {
        guard let id = selectedSessionID else { return nil }
        return currentProject?.sessions.first { $0.id == id }
    }

    var chiselHomeSession: SessionRecord? {
        guard route == .home, selectedTool == .chisel, let project = currentProject else { return nil }
        if !preparingNewChisel, let session = selectedSession, session.tool == .chisel { return session }
        // Reserve the identity for a possible New click. Only createChisel writes the session.
        return SessionRecord(id: nextChiselSessionID, name: nextChiselTitle(in: project), tool: .chisel,
                             createdAt: .distantPast, updatedAt: .distantPast, chiselWorkspace: .original)
    }

    var editingSession: SessionRecord? {
        switch route {
        case .creating(let projectID, let draft):
            return currentProject?.id == projectID ? draft : nil
        case .editor(let projectID, let sessionID):
            guard currentProject?.id == projectID else { return nil }
            return currentProject?.sessions.first { $0.id == sessionID }
        case .home:
            return nil
        }
    }

    var isCreatingSession: Bool {
        if case .creating = route { return true }
        return false
    }

    // MARK: - API Key Status

    func refreshAPIKeyStatus() {
        do {
            keySource = try AtlasKeyStore.local.resolve()?.source
            keyReadError = nil
        } catch {
            keyReadError = "读取 Atlas Key 失败：" + error.localizedDescription
            keySource = nil
        }
    }

    // MARK: - Project Lifecycle

    func loadInitialProjects() {
        restoringInitialProject = currentProject == nil
        refreshProjects()
    }

    func setProjectDirectory(_ url: URL?) throws {
        let next = (url ?? defaultProjectDirectory).standardizedFileURL
        let isDefault = next.path == defaultProjectDirectory.path
        if !isDefault { try ProjectDirectoryIndex.checkDirectory(next) }
        if isDefault {
            defaults.removeObject(forKey: projectDirectoryDefaultsKey)
        } else {
            defaults.set(next.path, forKey: projectDirectoryDefaultsKey)
        }
        if projectDirectory.path != next.path {
            projectDirectory = next
            projectDirectoryIssue = nil
            let openedPaths = Set(openedProjects.map(\.folderPath))
            publishProjects(projects.filter { openedPaths.contains($0.folderPath) || $0.folderPath == courtyardURL?.path })
        }
        refreshProjects()
    }

    func refreshProjects() {
        projectScan?.cancel()
        let scanID = UUID()
        projectScanID = scanID
        let usingDefault = projectDirectory.path == defaultProjectDirectory.path
        let createDefault = usingDefault && preparesDefaultDirectory
        let directory = usingDefault && !preparesDefaultDirectory ? nil : projectDirectory
        let history = openedProjects.map(\.folderPath)
        let courtyard = courtyardURL
        let createCourtyard = restoringInitialProject && usingDefault && history.isEmpty

        projectScan = Task.detached(priority: .userInitiated) { [weak self] in
            let index = ProjectDirectoryIndex.scan(directory: directory, createDefault: createDefault,
                                                   history: history, courtyard: courtyard, createCourtyard: createCourtyard)
            guard !Task.isCancelled else { return }
            await self?.applyProjectScan(index, id: scanID)
        }
    }

    private func applyProjectScan(_ index: ProjectDirectoryIndex, id: UUID) {
        guard id == projectScanID else { return }
        projectScan = nil
        projectDirectoryIssue = index.issue
        publishProjects(index.entries)
        guard restoringInitialProject, currentProject == nil else { return }
        restoringInitialProject = false
        let preferredPath = defaults.string(forKey: lastProjectPathDefaultsKey).map(standardizedPath)
        let candidates = projects.filter { $0.folderPath == preferredPath }
            + recentProjects + projects.filter { $0.folderPath == index.courtyardPath }
        var attempted = Set<String>()
        for entry in candidates where attempted.insert(entry.folderPath).inserted {
            if let opened = try? ProjectStorage(open: URL(fileURLWithPath: entry.folderPath)) {
                openValidatedProject(opened, recordVisit: preferredPath == nil)
                break
            }
        }
    }

    func selectProject(entry: ProjectEntry) {
        openProject(at: URL(fileURLWithPath: entry.folderPath))
    }

    func openProject(at picked: URL) {
        guard !choosingEditableCopy else { return }
        // A Finder open takes precedence over any startup scan still in flight.
        restoringInitialProject = false
        afterSavingOriginalChisel { self.loadProject(at: picked) }
    }

    // Native file commands and close actions must observe the same save barrier
    // as the WebView's Home button, including the editor's pending debounce.
    func afterSavingOriginalChisel(_ action: @escaping @MainActor () -> Void) {
        guard let flush = flushOriginalChisel else {
            action()
            return
        }
        let binding = originalChiselBindingID
        Task {
            do {
                try await flush()
                guard originalChiselBindingID == binding else { return }
                action()
            } catch {
                bannerError = "保存 Chisel 布景失败：\(error.localizedDescription)"
            }
        }
    }

    private func loadProject(at picked: URL) {
        do {
            openValidatedProject(try ProjectStorage(open: picked))
        } catch {
            bannerError = "无法打开项目「\(picked.lastPathComponent)」：\(error.localizedDescription)"
        }
    }

    private func openValidatedProject(_ opened: ProjectStorage, recordVisit: Bool = true) {
        if opened.isReadOnly {
            openEditableCopy(of: opened)
        } else {
            activateProject(opened, recordVisit: recordVisit)
        }
    }

    @discardableResult
    private func openEditableCopy(of source: ProjectStorage) -> Bool {
        guard !choosingEditableCopy else { return false }
        guard let chooseEditableCopy else {
            bannerError = "当前工程为只读，请在 Film Scene 中另存为可编辑副本。"
            return false
        }
        choosingEditableCopy = true
        defer { choosingEditableCopy = false }
        let previous = storage
        let previousRoute = route
        let suggestion = source.editableCopy(in: projectDirectory)
        guard let target = chooseEditableCopy(suggestion), storage === previous, route == previousRoute else { return false }
        do {
            activateProject(try source.saveEditableCopy(to: target))
            return true
        } catch {
            bannerError = "另存可编辑副本失败：\(error.localizedDescription)"
            return false
        }
    }

    private func activateProject(_ opened: ProjectStorage, recordVisit: Bool = true) {
        let doc = opened.document
        restoringInitialProject = false
        history = History()
        chiselHistory.removeAll()
        lastExport = nil
        exportIssue = nil
        generationTasks.values.forEach { $0.cancel() }
        generationTasks.removeAll()
        detachOriginalChisel?()
        preparingNewChisel = false
        nextChiselSessionID = UUID()
        storage = opened
        currentProject = doc
        currentProjectURL = opened.location
        captureEditor = nil
        flushOriginalChisel = nil
        leaveOriginalChisel = nil
        detachOriginalChisel = nil
        originalChiselBindingID = nil
        confirmImportName = nil
        frameCache.removeAll()
        previewRevision.removeAll()
        if recordVisit {
            registerProjectEntry(doc: doc, folderURL: opened.location)
            if projectScan != nil { refreshProjects() }
        }

        // 找到该项目最近一次实际打开的 Session，或者预览最近创建的一项。
        let session = doc.sessions.first { $0.id == doc.lastOpenedSessionId }
            ?? doc.sessions.max { $0.createdAt < $1.createdAt }
        selectedTool = session?.tool ?? .viewfinder
        selectedSessionID = session?.id
        if route != .home { route = .home }
    }

    func createProjectWithPanel() {
        afterSavingOriginalChisel { self.isCreatingProject = true }
    }

    func createProject(named input: String, in directory: URL) throws {
        let name = try ProjectDirectoryIndex.projectName(input)
        let folder = directory.standardizedFileURL
        if preparesDefaultDirectory && folder.path == defaultProjectDirectory.path {
            try ProjectDirectoryIndex.prepareDefault(folder)
        }
        try ProjectDirectoryIndex.checkDirectory(folder)
        guard fileManager.isWritableFile(atPath: folder.path) else {
            throw ProjectFileError("项目目录不可写：\(folder.path)")
        }
        let target = folder.appendingPathComponent(name + ".filmscene", isDirectory: false)
        guard !fileManager.fileExists(atPath: target.path) else {
            throw ProjectFileError("已有同名项目「\(name)」，请选择其他名称或目录。")
        }
        do {
            try ProjectStorage.create(ProjectDocument(name: name), at: target)
        } catch let error as NSError where error.domain == NSPOSIXErrorDomain && error.code == Int(EEXIST) {
            throw ProjectFileError("已有同名项目「\(name)」，请选择其他名称或目录。")
        } catch {
            throw ProjectFileError("无法在「\(folder.path)」创建项目：\(error.localizedDescription)")
        }
        activateProject(try ProjectStorage(open: target))
    }

    static func chooseEditableCopyWithPanel(_ suggestion: URL) -> URL? {
        let alert = NSAlert()
        alert.messageText = "当前工程为只读"
        alert.informativeText = "此工程无法直接保存修改，请另存为可编辑副本后继续。"
        alert.addButton(withTitle: "另存为可编辑副本")
        alert.addButton(withTitle: "取消").keyEquivalent = "\u{1b}"
        guard alert.runModal() == .alertFirstButtonReturn else { return nil }
        let panel = savePanel(title: "另存为可编辑副本", name: suggestion.deletingPathExtension().lastPathComponent)
        panel.directoryURL = suggestion.deletingLastPathComponent()
        return panel.runModal() == .OK ? panel.url : nil
    }

    private static func savePanel(title: String, name: String) -> NSSavePanel {
        let panel = NSSavePanel()
        panel.title = title
        panel.allowedContentTypes = [.filmScene]
        panel.canCreateDirectories = true
        panel.nameFieldStringValue = name + ".filmscene"
        return panel
    }

    func saveAsWithPanel() {
        guard let storage else { return }
        let panel = Self.savePanel(title: "项目另存为", name: storage.document.name)
        guard panel.runModal() == .OK, let target = panel.url else { return }
        let replace = fileManager.fileExists(atPath: target.path)
        Task {
            do {
                try await flushOriginalChisel?()
                let edit = await captureEditor?()
                guard self.storage === storage else { return }
                try storage.saveAs(to: target, replacing: replace) { copy in
                    if let edit { try self.apply(edit, to: copy) }
                }
                loadProject(at: target)
            } catch { bannerError = "另存失败：\(error.localizedDescription)" }
        }
    }

    // Shared document storage, with a separate asset for the unified editor.
    // Keep legacy sessions and unknown manifest fields intact.
    func publishUnifiedSave(_ source: ProjectStorage) {
        guard storage === source else { return }
        currentProject = source.document
    }
    func loadUnifiedProject(_ file: URL) throws {
        let checked = try ProjectStorage(open:file)
        storage = checked
        currentProject = checked.document
        currentProjectURL = checked.location
        selectedSessionID = checked.document.lastOpenedSessionId
    }

    func openProjectWithPanel() {
        let panel = NSOpenPanel()
        panel.title = "打开 Film Scene 项目"
        panel.message = "选择 .filmscene 项目文件"
        panel.canChooseDirectories = false
        panel.canChooseFiles = true
        panel.allowsMultipleSelection = false
        panel.allowedContentTypes = [.filmScene]
        guard panel.runModal() == .OK, let picked = panel.url else { return }
        openProject(at: picked)
    }

    func revealCurrentProjectInFinder() {
        guard let url = currentProjectURL else { return }
        NSWorkspace.shared.activateFileViewerSelecting([url])
    }

    // MARK: - Tool & Session Navigation (PRD Section 3)

    func prepareNewChiselSession() {
        guard route == .home, selectedTool == .chisel, selectedSession?.tool == .chisel,
              !preparingNewChisel else { return }
        preparingNewChisel = true
    }

    func selectTool(_ tool: ToolKind) {
        preparingNewChisel = false
        selectedTool = tool
        guard let doc = currentProject else {
            selectedSessionID = nil
            return
        }

        let toolSessions = doc.sessions.filter { $0.tool == tool }
        if let lastForTool = doc.lastOpenedSessionByTool[tool.rawValue],
           let match = toolSessions.first(where: { $0.id == lastForTool }) {
            selectedSessionID = match.id
        } else if let latest = toolSessions.max(by: { $0.createdAt < $1.createdAt }) {
            selectedSessionID = latest.id
        } else {
            selectedSessionID = nil
        }
    }

    /// Single-clicking a bottom card only switches the hero preview on Home without updating recent-open history.
    func previewSession(_ sessionID: UUID) {
        guard let doc = currentProject,
              doc.sessions.contains(where: { $0.id == sessionID }) else { return }
        preparingNewChisel = false
        selectedSessionID = sessionID
    }

    /// Enters the editor for a Session and updates project/tool recent-open history.
    func openSession(_ sessionID: UUID) {
        do {
            do {
                try enterSession(sessionID)
            } catch let error as ProjectFileError where error.isReadOnly {
                guard let storage, openEditableCopy(of: storage) else { return }
                try enterSession(sessionID)
            }
        } catch {
            bannerError = "自动保存项目失败：\(error.localizedDescription)"
        }
    }

    // Noninteractive entry point shared with MCP. Only the UI may offer Save As.
    func enterSession(_ sessionID: UUID) throws {
        guard let storage, var doc = currentProject,
              let index = doc.sessions.firstIndex(where: { $0.id == sessionID }) else { return }
        guard !storage.isReadOnly else {
            throw ProjectFileError("当前工程为只读，请在 Film Scene 中另存为可编辑副本。", isReadOnly: true)
        }

        let now = Date()
        doc.sessions[index].lastOpenedAt = now
        doc.sessions[index].updatedAt = now
        doc.lastOpenedSessionId = sessionID
        doc.lastOpenedSessionByTool[doc.sessions[index].tool.rawValue] = sessionID
        doc.updatedAt = now

        try storage.save(doc)
        currentProject = doc
        selectedTool = doc.sessions[index].tool
        selectedSessionID = sessionID

        if let folderURL = currentProjectURL {
            registerProjectEntry(doc: doc, folderURL: folderURL)
        }
        route = .editor(projectID: doc.id, sessionID: sessionID)
        resumeMultiImageCaption(sessionID)
    }

    func beginSession(tool: ToolKind) {
        guard tool.isAvailable, let storage, !storage.isReadOnly || openEditableCopy(of: storage),
              let doc = currentProject else { return }
        if tool == .chisel {
            guard route == .home else { return }
            do { _ = try createChisel() }
            catch { bannerError = error.localizedDescription }
            return
        }

        let number = doc.sessions.filter { $0.tool == tool }.count + 1
        let now = Date()
        let draft = SessionRecord(id: UUID(), name: "\(tool.sessionDefaultPrefix) \(number)", tool: tool,
                                  createdAt: now, updatedAt: now,
                                  viewfinderMedia: ViewfinderMedia(), viewfinderStart: ViewfinderStart())
        route = .creating(projectID: doc.id, draft: draft)
    }

    private func nextChiselTitle(in project: ProjectDocument) -> String {
        let names = Set(project.sessions.lazy.filter { $0.tool == .chisel }.map(\.name))
        let prefix = ToolKind.chisel.sessionDefaultPrefix
        var number = 1
        while names.contains("\(prefix) \(number)") { number += 1 }
        return "\(prefix) \(number)"
    }

    func createChisel(name: String? = nil) throws -> SessionRecord {
        guard route == .home, let storage, let doc = currentProject else {
            throw ProjectFileError("无法开始新建 Chisel 场景。")
        }
        let title: String
        if let name {
            title = name.trimmingCharacters(in: .whitespacesAndNewlines)
            guard !title.isEmpty else { throw ProjectFileError("请输入布景名称。") }
        } else {
            title = nextChiselTitle(in: doc)
        }

        return try createChiselSession(title: title, in: storage, document: doc, id: name == nil ? nextChiselSessionID : UUID())
    }

    private func createChiselSession(title: String, in storage: ProjectStorage, document: ProjectDocument,
                                     id: UUID = UUID(), archive: URL? = nil) throws -> SessionRecord {
        var doc = document
        let now = Date()
        let session = SessionRecord(id: id, name: title, tool: .chisel, createdAt: now, updatedAt: now,
                                    lastOpenedAt: now, chiselWorkspace: .original)
        doc.sessions.append(session)
        doc.lastOpenedSessionId = session.id
        doc.lastOpenedSessionByTool[ToolKind.chisel.rawValue] = session.id
        doc.updatedAt = now
        let files = archive.map { [ProjectStorage.originalChiselDocumentKey(session.id): $0] } ?? [:]
        try storage.save(doc, files: files)
        if route != .home { returnHome() }
        nextChiselSessionID = UUID()
        currentProject = doc
        selectedTool = .chisel
        selectedSessionID = session.id
        registerProjectEntry(doc: doc, folderURL: storage.location)
        route = .editor(projectID: doc.id, sessionID: session.id)
        return session
    }

    var canImportChiselArchive: Bool {
        storage != nil && transfer == nil && (route == .home || editingSession?.tool == .chisel)
    }

    func importChiselArchiveWithPanel() {
        guard canImportChiselArchive, let origin = storage else { return }
        let previousRoute = route
        let panel = NSOpenPanel()
        panel.title = "打开 Chisel 文件"
        panel.message = "在当前 Film Scene 项目中新建 Chisel 场景。"
        panel.allowedContentTypes = [ChiselArchive.contentType]
        guard panel.runModal() == .OK, let url = panel.url, storage === origin, route == previousRoute else { return }
        Task {
            do { _ = try await importChiselArchive(url) }
            catch is CancellationError {}
            catch { bannerError = "无法打开 Chisel 文件：\(error.localizedDescription)" }
        }
    }

    @discardableResult
    func importChiselArchive(_ url: URL) async throws -> SessionRecord {
        guard canImportChiselArchive, let origin = storage else {
            throw ProjectFileError("请先打开一个 Film Scene 项目。")
        }
        let previousRoute = route
        let binding = originalChiselBindingID
        transfer = "正在读取 Chisel 归档…"
        defer { transfer = nil }
        let temporary = try SceneZIP.folder()
        defer { try? fileManager.removeItem(at: temporary) }
        let file = try await Task.detached { try ChiselArchive.stage(url, in: temporary) }.value
        try Task.checkCancellation()
        guard storage === origin, route == previousRoute, originalChiselBindingID == binding else {
            throw CancellationError()
        }
        try await flushOriginalChisel?()
        guard storage === origin, route == previousRoute, originalChiselBindingID == binding,
              let doc = currentProject else { throw CancellationError() }
        let base = ChiselArchive.name(url)
        let used = Set(doc.sessions.filter { $0.tool == .chisel }.map(\.name))
        var title = base
        var suffix = 2
        while used.contains(title) {
            title = "\(base) \(suffix)"
            suffix += 1
        }
        return try createChiselSession(title: title, in: origin, document: doc, archive: file)
    }

    func exportChiselArchiveWithPanel() {
        guard let origin = storage, let session = editingSession, session.tool == .chisel else { return }
        let panel = NSSavePanel()
        panel.title = "导出 Chisel 文件"
        panel.nameFieldStringValue = session.name + ".chisel"
        panel.allowedContentTypes = [ChiselArchive.contentType]
        guard panel.runModal() == .OK, let url = panel.url, storage === origin,
              editingSession?.id == session.id else { return }
        Task {
            do { try await exportChiselArchive(to: url) }
            catch is CancellationError {}
            catch { bannerError = "无法导出 Chisel 文件：\(error.localizedDescription)" }
        }
    }

    func exportChiselArchive(to url: URL) async throws {
        guard url.pathExtension.lowercased() == "chisel", let origin = storage,
              let session = editingSession, session.tool == .chisel else {
            throw ProjectFileError("请打开 Chisel 场景并选择 .chisel 文件。")
        }
        try await flushOriginalChisel?()
        guard storage === origin, editingSession?.id == session.id else { throw CancellationError() }
        guard let source = try origin.originalChiselDocument(session.id) else {
            throw ProjectFileError("当前 Chisel 场景没有可导出的内容。")
        }
        let bytes = try Data(contentsOf: source, options: .mappedIfSafe)
        try bytes.write(to: url, options: .atomic)
    }

    func saveOriginalChiselDocument(_ file: URL, storage origin: ProjectStorage, sessionID: UUID) throws {
        guard storage === origin, let active = editingSession, active.id == sessionID,
              active.tool == .chisel, var doc = currentProject,
              let index = doc.sessions.firstIndex(where: { $0.id == sessionID }) else {
            throw ProjectFileError("原版 Chisel 场景已关闭。")
        }
        let key = ProjectStorage.originalChiselDocumentKey(sessionID)
        let now = Date()
        doc.updatedAt = now
        doc.sessions[index].updatedAt = now
        let retiredAssets = (doc.sessions[index].chisel?.objects ?? []).compactMap { item -> String? in
            guard let name = item.assetPath else { return nil }
            return try? ChiselGLB.path(sessionID: sessionID, name: name)
        }
        doc.sessions[index].chiselWorkspace = .original
        doc.sessions[index].chisel = nil
        try origin.save(doc, files: [key: file], removingAssets: [key] + retiredAssets)
        currentProject = doc
    }

    private struct ChiselHistory {
        var past: [ChiselScene] = []
        var future: [ChiselScene] = []
    }

    func chiselHistoryState(sessionID: UUID) -> (canUndo: Bool, canRedo: Bool) {
        let state = chiselHistory[sessionID]
        return (state?.past.isEmpty == false, state?.future.isEmpty == false)
    }

    @discardableResult
    func applyChiselOperations(sessionID: UUID, expectedRevision: Int, operations: [ChiselOperation]) throws -> ChiselScene {
        try applyChiselBatch(sessionID: sessionID, expectedRevision: expectedRevision, operations: operations)
    }

    private func applyChiselBatch(sessionID: UUID, expectedRevision: Int, operations: [ChiselOperation],
                                  files: [String: URL] = [:]) throws -> ChiselScene {
        guard case .editor(let projectID, let editingID) = route, editingID == sessionID,
              let storage, var doc = currentProject, doc.id == projectID,
              let i = doc.sessions.firstIndex(where: { $0.id == sessionID && $0.tool == .chisel }) else {
            throw ProjectFileError("请先打开要编辑的 Chisel 布景。")
        }
        guard doc.sessions[i].chiselWorkspace != .original else {
            throw ProjectFileError("此操作适用于 Chisel 兼容工作区。请在原版工作区编辑当前布景。")
        }
        let before = doc.sessions[i].chisel ?? ChiselScene()
        guard before.revision == expectedRevision else { throw ProjectFileError("布景已更新，请查看最新状态后重试。") }
        guard let first = operations.first else { throw ProjectFileError("当前操作没有任何修改。") }
        var scene = before
        var history = chiselHistory[sessionID] ?? ChiselHistory()
        if first.action == .undo || first.action == .redo {
            guard operations == [ChiselOperation(action: first.action)], files.isEmpty else {
                throw ProjectFileError("撤销或重做需要单独提交。")
            }
            if first.action == .undo {
                guard let previous = history.past.popLast() else { throw ProjectFileError("没有可撤销的布景操作。") }
                history.future.append(before)
                scene = previous
            } else {
                guard let next = history.future.popLast() else { throw ProjectFileError("没有可重做的布景操作。") }
                history.past.append(before)
                scene = next
            }
        } else {
            for op in operations {
                if let name = op.assetPath {
                    let key = try ChiselGLB.path(sessionID: sessionID, name: name)
                    guard files[key] != nil || storage.containsAsset(key) else {
                        throw ProjectFileError("请先通过导入模型添加 GLB 素材。")
                    }
                }
                try scene.apply(op)
            }
            if scene.objects != before.objects || scene.style != before.style || scene.groundSurface != before.groundSurface {
                history.past.append(before)
                history.future.removeAll()
            }
        }
        let (revision, overflow) = expectedRevision.addingReportingOverflow(1)
        guard !overflow else { throw ProjectFileError("布景版本号无效。") }
        scene.revision = revision
        doc.sessions[i].chisel = scene
        doc.updatedAt = Date()
        doc.sessions[i].updatedAt = doc.updatedAt
        try storage.save(doc, files: files)
        chiselHistory[sessionID] = history
        currentProject = doc
        return scene
    }

    @discardableResult
    func importChiselGLB(_ url: URL, sessionID: UUID, expectedRevision: Int, position: ChiselVector = .zero,
                         parentID: UUID? = nil) async throws -> ChiselScene {
        guard let origin = storage, let active = editingSession, active.id == sessionID, active.tool == .chisel,
              active.chiselWorkspace != .original, (active.chisel?.revision ?? 0) == expectedRevision else {
            throw ProjectFileError("请重新读取布景后导入 GLB。")
        }
        let temporary = fileManager.temporaryDirectory.appendingPathComponent("FilmScene-Chisel-" + UUID().uuidString,
                                                                            isDirectory: true)
        let id = UUID()
        let name = id.uuidString + ".glb"
        let copy = temporary.appendingPathComponent(name)
        defer { try? fileManager.removeItem(at: temporary) }
        let reading = Task.detached(priority: .userInitiated) {
            let scope = url.startAccessingSecurityScopedResource()
            defer { if scope { url.stopAccessingSecurityScopedResource() } }
            guard url.isFileURL, url.pathExtension.lowercased() == "glb",
                  try url.resourceValues(forKeys: [.isRegularFileKey]).isRegularFile == true else {
                throw ProjectFileError("请选择本地 GLB 模型文件。")
            }
            try FileManager.default.createDirectory(at: temporary, withIntermediateDirectories: true)
            try FileManager.default.copyItem(at: url.resolvingSymlinksInPath(), to: copy)
            try ChiselGLB.validate(copy)
        }
        try await withTaskCancellationHandler { try await reading.value } onCancel: { reading.cancel() }
        try Task.checkCancellation()
        guard storage === origin else { throw CancellationError() }
        let operation = ChiselOperation(action: .add, id: id, name: url.deletingPathExtension().lastPathComponent,
                                       position: position, kind: .imported, parentID: parentID, assetPath: name)
        let key = try ChiselGLB.path(sessionID: sessionID, name: name)
        return try applyChiselBatch(sessionID: sessionID, expectedRevision: expectedRevision,
                                    operations: [operation], files: [key: copy])
    }

    func saveStartDescription(_ description: String, for sessionID: UUID) throws {
        let text = description.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !text.isEmpty else { throw StartInputError.emptyDescription }
        try saveStart(ViewfinderStart(kind: .text, prompt: text), for: sessionID)
    }

    func importStartPhotos(_ urls: [URL], kind: ViewfinderStart.Kind, for sessionID: UUID) async throws {
        guard let origin = storage, editingSession?.id == sessionID else {
            throw CancellationError()
        }
        guard kind == .multiImage && urls.count >= 2
        else { throw StartInputError.photoCount }

        let temporary = fileManager.temporaryDirectory.appendingPathComponent(UUID().uuidString, isDirectory: true)
        defer { try? fileManager.removeItem(at: temporary) }
        let batch = UUID().uuidString
        let staged = temporary.appendingPathComponent(batch, isDirectory: true)
        let copy = Task.detached(priority: .userInitiated) { try copyStartPhotos(urls, into: staged) }
        let names = try await withTaskCancellationHandler {
            try await copy.value
        } onCancel: { copy.cancel() }
        try Task.checkCancellation()
        guard storage === origin else { throw CancellationError() }
        let start = ViewfinderStart(kind: kind, photos: names.map { "imports/\(batch)/\($0)" })
        try saveStart(start, for: sessionID, stagedPhotos: staged)
    }

    private func saveStart(_ input: ViewfinderStart, for sessionID: UUID, stagedPhotos: URL? = nil,
                           format: WorkFormat? = nil, stagedFiles: [String: URL] = [:]) throws {
        // The file picker and copy can finish after the user has left or started another draft.
        guard var doc = currentProject, let storage, let projectFolder = currentProjectURL,
              var session = editingSession, session.id == sessionID, session.usesStartPage else { throw CancellationError() }
        guard session.viewfinderStart?.textImages?.pending == nil else {
            throw ProjectFileError("请先继续或取消当前起始图任务。")
        }

        let now = Date()
        let creating = isCreatingSession
        var start = input
        if start.textImages == nil {
            start.textImages = session.viewfinderStart?.textImages
            start.textImages?.accepted = nil
        }
        let replacedTextIntake = session.viewfinderStart?.poseJob != nil &&
            (start.kind == .text || session.viewfinderStart?.textImages?.accepted != nil)
        let oldCaption = replacedTextIntake ? session.jobs.caption : nil
        if replacedTextIntake {
            session.generation?.caption = nil
            session.generation?.captionInputs = nil
            session.generation?.initialCaption = false
        }
        session.viewfinderStart = start
        session.viewfinderMedia = ViewfinderMedia(firstPhoto: start.poseJob?.crop ?? start.photos.first)
        if let format { session.workFormat = format }
        session.updatedAt = now
        if creating {
            session.createdAt = now
            session.lastOpenedAt = now
            doc.sessions.append(session)
            doc.lastOpenedSessionId = sessionID
            doc.lastOpenedSessionByTool[session.tool.rawValue] = sessionID
        } else if let index = doc.sessions.firstIndex(where: { $0.id == sessionID }) {
            doc.sessions[index] = session
        } else {
            throw CancellationError()
        }
        doc.updatedAt = now

        var files = stagedFiles
        if let stagedPhotos {
            let originals = start.kind == .text && start.textImages?.accepted != nil ? [] : start.photos
            for path in originals + [start.poseJob?.crop].compactMap({ $0 }) {
                let name = (path as NSString).lastPathComponent
                files[ProjectStorage.sessionPrefix(sessionID) + path] = stagedPhotos.appendingPathComponent(name)
            }
        }
        try storage.save(doc, files: files)
        currentProject = doc
        if creating {
            selectedTool = session.tool
            selectedSessionID = sessionID
            registerProjectEntry(doc: doc, folderURL: projectFolder)
            route = .editor(projectID: doc.id, sessionID: sessionID)
        }
        if let oldCaption { stopJob(oldCaption) }
        previewRevision[sessionID, default: 0] += 1
    }

    func confirmSinglePhoto(_ photo: SinglePhoto, format: WorkFormat, position: CGPoint, for id: UUID, anchor: PhotoAnchor? = nil,
                            textSelection: TextImageStart.Selection? = nil) async throws {
        guard let origin = storage, let before = editingSession, before.id == id, !before.hasPendingPhoto,
              before.workFormat.map({ $0 == format }) ?? true,
              !poseIsRunning(id) else { throw CancellationError() }
        let textOriginal: String?
        if let textSelection {
            guard before.usesStartPage, before.viewfinderStart?.textImages?.accepted == nil,
                  before.viewfinderStart?.textImages?.pending == nil,
                  let candidate = before.viewfinderStart?.textImages?.candidate(textSelection)?.1 else {
                throw CancellationError()
            }
            textOriginal = candidate.original
        } else {
            textOriginal = nil
        }
        let batch = UUID().uuidString
        let folder = fileManager.temporaryDirectory.appendingPathComponent(batch)
        try fileManager.createDirectory(at: folder, withIntermediateDirectories: true)
        defer { try? fileManager.removeItem(at: folder) }
        let original = "original-" + photo.name
        try await Task.detached(priority: .userInitiated) {
            if textOriginal == nil { try photo.original.write(to: folder.appendingPathComponent(original)) }
            try photo.render(format, position: position, to: folder.appendingPathComponent("crop.png"))
        }.value
        try Task.checkCancellation()
        guard storage === origin, !poseIsRunning(id) else { throw CancellationError() }
        let prefix = "imports/\(batch)/"
        var start = ViewfinderStart(kind: .singleImage, photos: [prefix + original],
            poseJob: PoseJob(crop: prefix + "crop.png", position: position, label:photo.name))
        if let textSelection, let textOriginal {
            guard let live = editingSession, live.id == id, live.usesStartPage,
                  live.viewfinderStart?.poseJob == before.viewfinderStart?.poseJob,
                  live.viewfinderStart?.textImages?.accepted == nil,
                  var history = live.viewfinderStart?.textImages, history.candidate(textSelection)?.1.original == textOriginal else {
                throw CancellationError()
            }
            history.selected = textSelection
            history.accepted = textSelection
            start.kind = .text
            start.photos = [textOriginal]
            start.textImages = history
            start.poseJob?.original = textOriginal
        }
        if before.hasPhotoStrip {
            guard var doc = currentProject, let session = editingSession, session.id == id,
                  !session.hasPendingPhoto, session.viewfinderMedia?.referenceFrames == before.viewfinderMedia?.referenceFrames,
                  let i = doc.sessions.firstIndex(where: { $0.id == id }), transfer == nil else { throw CancellationError() }
            try validateIntake(session, format: format, in: origin)
            let root = ProjectStorage.sessionPrefix(id) + prefix
            doc.sessions[i].pendingPhoto = PoseJob(crop:prefix+"crop.png", position:position, anchor:anchor, original:prefix+original, label:photo.name)
            doc.sessions[i].workFormat = format
            doc.updatedAt = Date()
            doc.sessions[i].updatedAt = doc.updatedAt
            try origin.save(doc, files:[root+original:folder.appendingPathComponent(original),
                                       root+"crop.png":folder.appendingPathComponent("crop.png")])
            currentProject = doc
        } else {
            try saveStart(start, for:id, stagedPhotos:folder, format:format)
        }
        continuePose(id)
    }

    @discardableResult
    private func validateIntake(_ session: SessionRecord, format: WorkFormat, in storage: ProjectStorage) throws -> [ReferenceFrames.Entry] {
        let entries = try storage.sessionEntries(session)
        guard entries.allSatisfy({ [$0.camera.intrinsics.width,$0.camera.intrinsics.height] == format.pixels }) else {
            throw ProjectFileError("现有参考帧尺寸与 Atlas 支持的工作画幅不匹配。")
        }
        return entries
    }

    func cancelPhoto(_ id: UUID) {
        guard let storage, var doc = currentProject,
              let active = editingSession, active.id == id,
              let i = doc.sessions.firstIndex(where: { $0.id == id }),
              let job = active.pendingPhoto ?? (active.usesStartPage ? active.viewfinderStart?.poseJob : nil) else { return }
        if active.pendingPhoto != nil {
            doc.sessions[i].pendingPhoto = nil
            if active.viewfinderMedia?.emptyContext == true { doc.sessions[i].workFormat = nil }
        } else {
            var retained = active.viewfinderStart?.textImages
            let returningToText = retained?.accepted != nil
            retained?.accepted = nil
            doc.sessions[i].viewfinderStart = .init(kind: returningToText ? .text : .empty, textImages: retained)
            doc.sessions[i].viewfinderMedia?.firstPhoto = nil
            doc.sessions[i].workFormat = nil
            if returningToText {
                doc.sessions[i].viewfinderMedia?.caption = nil
                doc.sessions[i].generation?.caption = nil
                doc.sessions[i].generation?.captionInputs = nil
                doc.sessions[i].generation?.initialCaption = false
            }
        }
        guard persist(doc) else { return }
        if active.viewfinderStart?.textImages?.accepted != nil, active.pendingPhoto == nil,
           let caption = active.jobs.caption { stopJob(caption) }
        credits.interrupted(job.requestID)
        poseTasks[storage.location.appendingPathComponent(id.uuidString)]?.cancel()
        if let op = job.operationID, job.terminalFailure != true {
            Task {
                do { try await poseClient().cancel(op,requestID:job.requestID) }
                catch {
                    if self.storage === storage && editingSession?.id == id {
                        bannerError = "本地追加已取消。云端取消未确认，请在 Atlas 查看任务状态。"
                    }
                }
            }
        }
    }

    func poseIsRunning(_ id: UUID) -> Bool {
        guard let storage else { return false }
        return runningPoses.contains(storage.location.appendingPathComponent(id.uuidString))
    }

    func continuePose(_ id: UUID) {
        guard let origin = storage, let session = origin.document.sessions.first(where: { $0.id == id }),
              let format = session.workFormat,
              var job = session.pendingPhoto ?? (session.usesStartPage ? session.viewfinderStart?.poseJob : nil) else { return }
        let appending = session.pendingPhoto != nil
        let token = origin.location.appendingPathComponent(id.uuidString)
        guard runningPoses.insert(token).inserted else { return }
        poseTasks[token] = Task {
            defer { runningPoses.remove(token); poseTasks[token] = nil }
            var observation: CameraPose?
            var observedManifest: String?
            @MainActor func save(result: (ReferenceFrames.Entry, String, URL, [String:URL])? = nil) throws {
                try Task.checkCancellation()
                // Resolve the live revision after every await. A session can be edited or reopened during inference.
                let target = storage?.location == origin.location ? storage! : origin
                var doc = target.document
                guard doc.id == origin.document.id, let index = doc.sessions.firstIndex(where: { $0.id == id }) else {
                    throw CancellationError()
                }
                let old = doc.sessions[index]
                var next = old, files = [String:URL]()
                if appending {
                    guard old.pendingPhoto?.crop == job.crop, old.hasPhotoStrip else { throw CancellationError() }
                    next.pendingPhoto = job
                } else {
                    guard old.usesStartPage, old.viewfinderStart?.poseJob?.crop == job.crop else { throw CancellationError() }
                    next.viewfinderStart?.poseJob = job
                }
                if let (entry,path,folder,assets) = result {
                    files = assets
                    if appending {
                        try validateIntake(old, format: format, in: target)
                        if let observation, observedManifest == old.viewfinderMedia?.referenceFrames {
                            next.cameraState = observation
                        }
                        var entries = try target.sessionEntries(old)
                        var added = entry.relativeToSession(path)
                        if let anchor = job.anchor { added.camera.extrinsics = anchor.compose(added.camera.extrinsics) }
                        added.source = "upload"
                        added.label = "参考照片 " + String(entries.count + 1)
                        added.original = job.original
                        added.crop = job.crop
                        added.intakeID = job.requestID
                        added.operationID = job.operationID
                        entries.append(added)
                        try stageFrames(entries, session:&next, folder:folder, files:&files)
                        next.pendingPhoto = nil
                        next.workFormat = format
                    } else {
                        next.cameraState = nil
                        if next.viewfinderStart?.textImages?.accepted != nil {
                            var original = entry
                            original.original = job.original
                            original.crop = job.crop
                            original.intakeID = job.requestID
                            original.operationID = job.operationID
                            original.source = "upload"
                            let manifest = folder.appendingPathComponent("frames.json")
                            try JSONEncoder().encode([original]).write(to:manifest)
                        }
                        next.viewfinderMedia?.referenceFrames = path + "frames.json"
                        next.viewfinderMedia?.firstPhoto = path + entry.image
                    }
                }
                doc.updatedAt = Date()
                next.updatedAt = doc.updatedAt
                doc.sessions[index] = next
                try target.save(doc, files: files)
                if target === storage {
                    if appending && result != nil && editingSession?.id == id {
                        revealAddedPhoto = next.viewfinderMedia?.referenceFrames
                        history.record(old,next,"追加参考照片")
                    }
                    currentProject = doc
                    previewRevision[id, default: 0] += 1
                }
            }
            let previous = job.terminalFailure == true ? job.requestID : nil
            do {
                if job.terminalFailure == true {
                    job.requestID = UUID()
                    job.operationID = nil
                    job.terminalFailure = nil
                }
                if job.operationID == nil {
                    credits.prepare(job.requestID,.pose(appending),origin.document,session,retry:previous)
                }
                job.failure = nil
                try save()
                let client = try poseClient()
                let prefix = ProjectStorage.sessionPrefix(id)
                if job.assetID == nil {
                    job.assetID = try await client.upload(origin.resource(prefix + job.crop), requestID: job.requestID)
                    try save()
                }
                if !appending, storage?.location == origin.location, let asset = job.assetID {
                    generateCaption(id,initial:(asset,job.crop),group:credits.records[job.requestID]?.group ?? job.requestID)
                }
                if job.operationID == nil {
                    try Task.checkCancellation()
                    credits.submit(job.requestID,price:.pose(appending))
                    let op = try await client.submit(asset: job.assetID!, format: format, requestID: job.requestID)
                    job.operationID = op.id
                    credits.accepted(job.requestID,op.id)
                    try save()
                }
                let frame = try await client.frame(for: job.operationID!)
                credits.success(job.requestID)
                let folder = fileManager.temporaryDirectory.appendingPathComponent(UUID().uuidString)
                try fileManager.createDirectory(at: folder, withIntermediateDirectories: true)
                defer { try? fileManager.removeItem(at: folder) }
                let names = try await client.materialize(frame, format: format, folder: folder)
                let path = "references/\(job.requestID.uuidString)/"
                let entry = try ReferenceFrames.entries(in: folder.appendingPathComponent("frames.json"))[0]
                let files = Dictionary(uniqueKeysWithValues: names.map { (prefix + path + $0, folder.appendingPathComponent($0)) })
                if appending, storage?.location == origin.location, editingSession?.id == id {
                    observedManifest = editingSession?.viewfinderMedia?.referenceFrames
                    observation = await captureObservation?()
                }
                try save(result:(entry,path,folder,files))
            } catch is CancellationError {
                credits.interrupted(job.requestID)
                return
            } catch {
                credits.interrupted(job.requestID,error)
                // Never persist an NSError URL (signed asset links carry credentials).
                if error is AtlasPoseClient.TerminalError { job.terminalFailure = true }
                job.failure = error is URLError ? "网络连接中断，请检查网络后继续。" : error.localizedDescription
                do { try save() }
                catch is CancellationError { return }
                catch { bannerError = "保存单图任务状态失败：\(error.localizedDescription)" }
            }
        }
    }

    var replayFrames: (([ReferenceFrames.Edit]) -> Void)?

    @discardableResult
    func editFrames(_ edits: [ReferenceFrames.Edit], recording: Bool = true) -> Bool {
        guard transfer == nil, let storage, var doc = currentProject, let session = editingSession,
              let i = doc.sessions.firstIndex(where: { $0.id == session.id }) else { return false }
        guard !recording || edits.allSatisfy({ $0.calibration == nil }) else { return false }
        if recording, session.sceneHierarchy != nil {
            return changeScene(session.id,"调整参考机位") { edit in
                guard edits.allSatisfy({ edit.frames.indices.contains($0.index) && $0.position?.count == 3 && $0.quaternion?.count == 4 }) else { return false }
                let byID = Dictionary(edits.map { (SceneHierarchy.photoID(edit.frames[$0.index]),$0) },uniquingKeysWith:{ _,latest in latest })
                let roots = edit.tree.roots(edits.map { SceneHierarchy.photoID(edit.frames[$0.index]) })
                guard !roots.isEmpty,!roots.contains(where:edit.tree.protected) else { return false }
                for id in roots {
                    guard let item = byID[id], let position = item.position, let quaternion = item.quaternion else { return false }
                    let t = VideoPath.Transform(position:position,quaternion:quaternion,scale:edit.frames[item.index].sceneScale ?? [1,1,1])
                    guard edit.transform(id,to:t) else { return false }
                }
                return true
            }
        }
        doc.updatedAt = Date()
        doc.sessions[i].updatedAt = doc.updatedAt
        do {
            let previous = try storage.editFrames(edits,in:session,saving:doc)
            cachedSceneEntries = nil
            cachedSceneEdit = nil
            currentProject = doc
            if recording {
                history.record(session,doc.sessions[i],"调整参考机位",frames:(previous,edits))
            } else { replayFrames?(edits) }
            previewRevision[session.id,default:0] += 1
            return true
        } catch {
            bannerError = "参考机位保存失败：\(error.localizedDescription)"
            return false
        }
    }

    struct History {
        typealias Frames = (before:[ReferenceFrames.Edit], after:[ReferenceFrames.Edit])
        struct Change {
            let before, after: SessionRecord
            let label: String
            let frames: Frames?
        }
        var past: [Change] = [], future: [Change] = []
        mutating func record(_ old: SessionRecord, _ new: SessionRecord, _ label: String, frames: Frames? = nil) {
            past.append(.init(before:old,after:new,label:label,frames:frames))
            future.removeAll()
        }
    }
    @Published private(set) var history = History()
    @Published private(set) var transfer: String?
    var importCameraPath: (() -> Void)?
    private var cachedSceneEntries: (owner: ProjectStorage, key: String?, entries: [ReferenceFrames.Entry])?
    private var cachedSceneEdit: (session: SessionRecord, owner: ProjectStorage, edit: SceneEdit)?
    var confirmImportName: (() -> Bool)?
    var importTarget: SessionRecord? { route == .home ? selectedSession : editingSession }
    var canImport: Bool {
        guard let s = importTarget, s.tool == .viewfinder else { return false }
        return transfer == nil && !poseIsRunning(s.id) && !s.hasPendingPhoto &&
            !(s.usesStartPage && (s.viewfinderStart?.textImages?.pending != nil || s.viewfinderStart?.multiJob != nil))
    }

    func editName(_ name: String) {
        guard let before = editingSession, !isCreatingSession, renameSession(before.id,to:name),
              let after = editingSession, after.name != before.name else { return }
        history.record(before,after,"重命名场景")
    }

    // Structural revisions only add a manifest. Undo reuses the archived assets and original indices.
    private func stageFrames(_ frames: [ReferenceFrames.Entry], session: inout SessionRecord,
                             folder: URL, files: inout [String:URL]) throws {
        let entries = session.sceneHierarchy == nil ? frames : SceneHierarchy.identifyDuplicates(frames)
        var media = session.viewfinderMedia ?? ViewfinderMedia()
        media.caption?.stale = true
        media.firstPhoto = entries.first?.image
        media.emptyContext = entries.isEmpty ? true : nil
        media.referenceFrames = nil
        if !entries.isEmpty {
            let name = "frames-" + UUID().uuidString + ".json"
            let file = folder.appendingPathComponent(name)
            try JSONEncoder().encode(entries).write(to:file)
            files[ProjectStorage.sessionPrefix(session.id) + name] = file
            media.referenceFrames = name
        } else {
            session.splatRegion = nil
            if !session.hasPendingPhoto && session.jobs.count == 0 { session.workFormat = nil }
        }
        session.viewfinderMedia = media
        Self.syncSceneFrames(&session,entries:entries)
    }

    func deleteFrames(_ indices: Set<Int>, pose: CameraPose? = nil) {
        guard transfer == nil, let storage, var doc = currentProject, let old = editingSession,
              let i = doc.sessions.firstIndex(where: { $0.id == old.id }), !indices.isEmpty else { return }
        if old.sceneHierarchy != nil {
            _ = changeScene(old.id,"删除参考帧") { edit in
                guard indices.isSubset(of:Set(edit.frames.indices)) else { return false }
                return edit.delete(indices.sorted().map { SceneHierarchy.photoID(edit.frames[$0]) })
            }
            return
        }
        do {
            let all = try storage.sessionEntries(old)
            guard indices.isSubset(of: Set(all.indices)) else { return }
            let kept = all.indices.filter { !indices.contains($0) }
            let map = Dictionary(uniqueKeysWithValues: kept.enumerated().map { ($1,$0) })
            var next = old
            next.cameraState = pose ?? old.cameraState
            if let lens = next.cameraState?.frameIndex {
                next.cameraState?.frameIndex = map[lens] ?? -1
            }
            let selected = next.cameraState?.selectedFrames?.compactMap { map[$0] }
            next.cameraState?.selectedFrames = selected
            next.viewfinderMedia?.hiddenFrames = old.viewfinderMedia?.hiddenFrames?.compactMap { map[$0] }
            let folder = try SceneZIP.folder()
            defer { try? fileManager.removeItem(at:folder) }
            var files = [String:URL]()
            let removedImport = indices.contains { all[$0].source != "generated" && !(old.viewfinderMedia?.hiddenFrames ?? []).contains($0) }
            try stageFrames(kept.map { all[$0] },session:&next,folder:folder,files:&files)
            if !removedImport { next.viewfinderMedia?.caption = old.viewfinderMedia?.caption }
            doc.updatedAt = Date()
            next.updatedAt = doc.updatedAt
            doc.sessions[i] = next
            try storage.save(doc,files:files)
            var prior = old
            prior.cameraState = pose ?? old.cameraState
            history.record(prior,next,"删除参考帧")
            currentProject = doc
            previewRevision[old.id,default:0] += 1
        } catch { bannerError = "删除参考帧失败：\(error.localizedDescription)" }
    }

    func toggleFrame(_ index: Int) { toggleFrames([index]) }

    func toggleFrames(_ indices: Set<Int>) {
        guard transfer == nil, let old = editingSession, !indices.isEmpty,
              indices.isSubset(of:Set(frames(for:old).indices)),
              var doc = currentProject, let i = doc.sessions.firstIndex(where: { $0.id == old.id }) else { return }
        if old.sceneHierarchy != nil {
            _ = changeScene(old.id,"切换参考帧显隐") { edit in
                guard indices.isSubset(of:Set(edit.frames.indices)) else { return false }
                return edit.tree.toggle(indices.sorted().map { SceneHierarchy.photoID(edit.frames[$0]) })
            }
            return
        }
        var hidden = Set(old.viewfinderMedia?.hiddenFrames ?? [])
        let hiding = hidden.isDisjoint(with:indices)
        if hiding { hidden.formUnion(indices) } else { hidden.subtract(indices) }
        doc.sessions[i].viewfinderMedia?.hiddenFrames = hidden.sorted()
        do { try refreshCaption(&doc.sessions[i],prior:old) }
        catch { bannerError = error.localizedDescription; return }
        doc.updatedAt = Date()
        doc.sessions[i].updatedAt = doc.updatedAt
        if persist(doc) { history.record(old,doc.sessions[i],hiding ? "停用参考帧" : "启用参考帧") }
    }

    func moveHistory(redo: Bool) {
        guard transfer == nil, var doc = currentProject, let current = editingSession,
              let change = redo ? history.future.last : history.past.last,
              change.before.id == current.id, let i = doc.sessions.firstIndex(where: { $0.id == current.id }) else { return }
        let target = redo ? change.after : change.before
        let opposite = redo ? change.before : change.after
        let versionOnly = target.viewfinderMedia?.referenceFrames != opposite.viewfinderMedia?.referenceFrames &&
            storage?.workspaceManifest(target) == storage?.workspaceManifest(opposite)
        // Preserve jobs added after this history entry and restore adoption preferences alongside the media.
        if target.replacements != opposite.replacements, var records = doc.sessions[i].replacements {
            for saved in target.replacements ?? [] {
                guard let j = records.firstIndex(where:{ $0.id == saved.id }),
                      let prior = opposite.replacements?.first(where:{ $0.id == saved.id }),
                      saved.active != prior.active || saved.isCurrent != prior.isCurrent ||
                        saved.editedAdoptionOrder != prior.editedAdoptionOrder else { continue }
                records[j].active = saved.active
                records[j].isCurrent = saved.isCurrent
                records[j].editedAdoptionOrder = saved.editedAdoptionOrder
            }
            doc.sessions[i].replacements = records
        }
        let restoresSplatRegion = target.splatRegion != opposite.splatRegion
        if restoresSplatRegion { doc.sessions[i].splatRegion = target.splatRegion }
        if restoresSplatRegion && target.viewfinderMedia?.referenceFrames == opposite.viewfinderMedia?.referenceFrames {
            doc.updatedAt = Date()
            doc.sessions[i].updatedAt = doc.updatedAt
            guard persist(doc) else { return }
        } else if (change.frames != nil && change.before.sceneHierarchy != nil) ||
            change.before.sceneHierarchy != change.after.sceneHierarchy ||
            (change.before.sceneHierarchy != nil && change.before.viewfinderMedia?.referenceFrames != change.after.viewfinderMedia?.referenceFrames && change.frames == nil) {
            var next = doc.sessions[i]
            next.sceneHierarchy = target.sceneHierarchy
            if target.videos != opposite.videos {
                next.videoPaths = target.videos.map { saved in
                    var path = saved
                    if let now = current.videos.first(where: { $0.id == saved.id }) {
                        path.takes = now.takes
                        path.selected = now.selected
                    }
                    return path
                }
                next.videoSelection = target.videoSelection
            }
            if target.archivedViewfinderMedia != opposite.archivedViewfinderMedia {
                next.viewfinderMedia = target.viewfinderMedia
                next.viewfinderMedia?.splat = current.viewfinderMedia?.splat
                next.viewfinderMedia?.previousSplats = current.viewfinderMedia?.previousSplats
                next.viewfinderMedia?.importedPrompt = current.viewfinderMedia?.importedPrompt
                if target.viewfinderMedia?.referenceFrames != opposite.viewfinderMedia?.referenceFrames {
                    if !versionOnly { next.cameraState = target.cameraState }
                }
                if !current.hasPendingPhoto { next.workFormat = target.workFormat }
                do { try refreshCaption(&next,prior:current) }
                catch { bannerError = error.localizedDescription; return }
            } else if target.viewfinderMedia?.hiddenFrames != opposite.viewfinderMedia?.hiddenFrames {
                next.viewfinderMedia?.hiddenFrames = target.viewfinderMedia?.hiddenFrames
            }
            if next.viewfinderMedia?.referenceFrames != current.viewfinderMedia?.referenceFrames,
               current.viewfinderMedia?.referenceFrames != opposite.viewfinderMedia?.referenceFrames {
                bannerError = "参考帧在此编辑后已更新。"
                return
            }
            doc.updatedAt = Date()
            next.updatedAt = doc.updatedAt
            doc.sessions[i] = next
            if let frames = change.frames {
                let edits = redo ? frames.after : frames.before
                guard current.viewfinderMedia?.referenceFrames == opposite.viewfinderMedia?.referenceFrames,
                      let storage else { return }
                do {
                    _ = try storage.editFrames(edits,in:current,saving:doc)
                    invalidateSceneFrames(edits,in:current,storage:storage)
                    currentProject = doc
                    let geometry = edits.filter { $0.position != nil }
                    if !geometry.isEmpty { replayFrames?(geometry) }
                } catch { bannerError = error.localizedDescription; return }
            } else if !persist(doc) { return }
            if change.frames?.after.contains(where:{ $0.position != nil }) == true ||
                next.viewfinderMedia?.referenceFrames != current.viewfinderMedia?.referenceFrames ||
                next.viewfinderMedia?.hiddenFrames != current.viewfinderMedia?.hiddenFrames {
                previewRevision[current.id,default:0] += 1
            }
        } else if change.before.videos.map(\.geometry) != change.after.videos.map(\.geometry) {
            // History edits only path geometry. Retain later renders, selection and outstanding jobs.
            var paths=target.videos.map { saved -> VideoPath in
                var restored=saved
                if let now=current.videos.first(where:{ $0.id == saved.id }) {
                    restored.takes=now.takes
                    restored.selected=now.selected
                }
                return restored
            }
            paths += current.videos.filter { p in !p.takes.isEmpty && !paths.contains { $0.id == p.id } }
            doc.sessions[i].videoPaths=paths
            doc.sessions[i].videoSelection=target.videoSelection
            doc.updatedAt=Date()
            doc.sessions[i].updatedAt=doc.updatedAt
            guard persist(doc) else { return }
        } else if let frames = change.frames {
            guard current.viewfinderMedia?.referenceFrames == change.before.viewfinderMedia?.referenceFrames,
                  editFrames(redo ? frames.after : frames.before,recording:false) else { return }
        } else {
            if change.before.name != change.after.name { doc.sessions[i].name = target.name }
            else {
                if current.hasPendingPhoto && !target.hasPhotoStrip { return }
                doc.sessions[i].viewfinderMedia = target.viewfinderMedia
                // Frame undo must not roll back independent cloud results or the selected SPZ.
                doc.sessions[i].viewfinderMedia?.splat = current.viewfinderMedia?.splat
                doc.sessions[i].viewfinderMedia?.previousSplats = current.viewfinderMedia?.previousSplats
                if current.hasPhotoStrip && target.hasPhotoStrip {
                    doc.sessions[i].viewfinderMedia?.importedPrompt = current.viewfinderMedia?.importedPrompt
                    doc.sessions[i].viewfinderMedia?.caption = current.viewfinderMedia?.caption
                    do { try refreshCaption(&doc.sessions[i],prior:current) }
                    catch { bannerError = error.localizedDescription; return }
                }
                if !current.hasPendingPhoto { doc.sessions[i].workFormat = target.workFormat }
                if target.viewfinderMedia?.referenceFrames != current.viewfinderMedia?.referenceFrames {
                    if !versionOnly { doc.sessions[i].cameraState = target.cameraState }
                } else if let index = current.cameraState?.frameIndex, index >= frames(for:target).count {
                    doc.sessions[i].cameraState = target.cameraState
                }
            }
            doc.updatedAt = Date()
            doc.sessions[i].updatedAt = doc.updatedAt
            guard persist(doc) else { return }
            previewRevision[current.id,default:0] += 1
        }
        if redo { history.past.append(history.future.removeLast()) }
        else { history.future.append(history.past.removeLast()) }
    }

    func importResultWithPanel() {
        guard canImport, let session = importTarget else { return }
        let panel = NSOpenPanel()
        panel.title = "导入到「" + session.name + "」"
        panel.allowedContentTypes = route == .home ? [.zip, .json, UTType(filenameExtension:"spz") ?? .data] : [.zip]
        panel.message = route == .home ? "选择空间参考 ZIP、SPZ 或 frames.json。" : "选择带机位、照片和深度的空间参考 ZIP。"
        guard panel.runModal() == .OK, let url = panel.url else { return }
        if url.pathExtension.lowercased() == "zip" { importPackage(url,into:session.id); return }
        do { try importResult(url, into: session.id) }
        catch { bannerError = "导入本地成果失败：\(error.localizedDescription)" }
    }

    func importPackage(_ url: URL, into id: UUID) {
        guard canImport, importTarget?.id == id else { return }
        if editingSession?.usesStartPage == true, confirmImportName?() == false { return }
        guard url.pathExtension.lowercased() == "zip" else { bannerError = "请拖入 Viewfinder 空间参考 ZIP。"; return }
        transfer = "正在导入空间参考…"
        Task {
            defer { transfer = nil }
            do { try await appendPackage(url,into:id) }
            catch is CancellationError { }
            catch { bannerError = "导入失败：\(error.localizedDescription)" }
        }
    }

    func appendPackage(_ url: URL, into id: UUID) async throws {
        guard let origin = storage, let s = importTarget, s.id == id, !poseIsRunning(id) else { throw CancellationError() }
        let creating = isCreatingSession
        let tmp = try SceneZIP.folder()
        defer { try? fileManager.removeItem(at:tmp) }
        let previous = try origin.sessionEntries(s)
        let size = previous.first.map { [$0.camera.intrinsics.width,$0.camera.intrinsics.height] } ?? s.workFormat?.pixels
        let incoming = try await Task.detached(priority:.userInitiated) {
            try SceneZIP.read(url,into:tmp,expected:size)
        }.value
        guard storage === origin, var doc = currentProject, var session = importTarget, session.id == id,
              isCreatingSession == creating, session.viewfinderMedia == s.viewfinderMedia,
              !poseIsRunning(id), session.viewfinderStart == s.viewfinderStart else { throw CancellationError() }
        let old = session, dest = "references/" + UUID().uuidString + "/"
        let manifest = "frames-" + UUID().uuidString + ".json"
        let prefix = ProjectStorage.sessionPrefix(id)
        let combined = previous + incoming.map {
            var entry = $0.relativeToSession(dest)
            entry.sceneID = nil
            entry.replacementIdentity = nil
            return entry
        }
        let index = tmp.appendingPathComponent(manifest)
        try JSONEncoder().encode(combined).write(to:index)
        var files = [prefix + manifest:index]
        for path in incoming.flatMap(\.files) { files[prefix + dest + path] = tmp.appendingPathComponent(path) }
        var media = session.viewfinderMedia ?? ViewfinderMedia()
        if previous.isEmpty, let data = try? Data(contentsOf:tmp.appendingPathComponent("scene.json")),
           let source = try? JSONDecoder().decode(SceneZIP.Scene.self,from:data) {
            media.importedPrompt = source.prompt
            media.caption = source.cachedCaption
            if media.caption != nil {
                var state = session.jobs
                state.captionInputs = combined.filter { $0.source != "generated" }.map(\.image)
                session.generation = state
            }
        } else if !previous.isEmpty && incoming.contains(where: { $0.source != "generated" }) {
            media.caption?.stale = true
        }
        media.emptyContext = nil
        media.referenceFrames = manifest
        if media.firstPhoto == nil { media.firstPhoto = combined[0].image }
        session.viewfinderMedia = media
        Self.syncSceneFrames(&session,entries:combined)
        if previous.isEmpty { session.cameraState = nil }
        let k = combined[0].camera.intrinsics
        session.workFormat = WorkFormat.allCases.first { $0.pixels == [k.width,k.height] }
        doc.updatedAt = Date()
        session.updatedAt = doc.updatedAt
        if creating {
            doc.sessions.append(session)
            doc.lastOpenedSessionId = id
            doc.lastOpenedSessionByTool[ToolKind.viewfinder.rawValue] = id
        } else if let i = doc.sessions.firstIndex(where: { $0.id == id }) { doc.sessions[i] = session }
        else { throw CancellationError() }
        try origin.save(doc,files:files)
        currentProject = doc
        previewRevision[id,default:0] += 1
        if creating {
            selectedSessionID = id
            selectedTool = .viewfinder
            route = .editor(projectID:doc.id,sessionID:id)
        } else if route != .home && !old.usesStartPage { history.record(old,session,"导入空间参考") }
    }

    @Published var lastExport: (session:UUID, report:SceneZIP.Report)?
    @Published var exportIssue: String?
    @Published private(set) var exporting = false
    func saveSplat(_ session:SessionRecord, path:String? = nil, ply:Bool = false) {
        guard transfer == nil, let storage, let key = path ?? session.viewfinderMedia?.splat,
              session.viewfinderMedia?.splatPaths.contains(key) == true else { return }
        guard let file = sessionResource(key,for:session) else { bannerError = "找不到所选 SPZ。"; return }
        let ext = ply ? "ply" : "spz"
        let save = NSSavePanel()
        save.nameFieldStringValue = (session.splatNames?[key] ?? session.name) + "." + ext
        save.allowedContentTypes = [UTType(filenameExtension:ext) ?? .data]
        guard save.runModal() == .OK, let url = save.url else { return }
        transfer = ply ? "正在转换 PLY…" : "正在导出 SPZ…"
        let converter = Bundle.main.url(forAuxiliaryExecutable:"FilmSceneSPZ")
        Task {
            defer { transfer = nil }
            do {
                try await Task.detached {
                    try SplatExport.write(file,to:url,ply:ply,converter:converter)
                }.value
                withExtendedLifetime(storage) {} // Keep extracted assets alive through a project switch.
            } catch { bannerError = "导出失败：" + error.localizedDescription }
        }
    }

    func renameSplat(_ id: UUID, path:String, name:String) {
        let title = name.trimmingCharacters(in:.whitespacesAndNewlines)
        guard !title.isEmpty else { return }
        do {
            try changeGeneration(id) { _,session in
                guard session.viewfinderMedia?.splatPaths.contains(path) == true else { return }
                if session.splatNames == nil { session.splatNames = [:] }
                session.splatNames?[path] = title
            }
        } catch { bannerError = error.localizedDescription }
    }

    func deleteSplat(_ id:UUID, path:String) {
        guard let storage, transfer == nil, var doc = currentProject,
              let index = doc.sessions.firstIndex(where:{ $0.id == id }),
              var media = doc.sessions[index].viewfinderMedia,
              path.lowercased().hasSuffix(".spz"), media.splatPaths.contains(path) else { return }
        let remaining = media.splatPaths.filter { $0 != path }
        var session = doc.sessions[index]
        if media.splat == path { session.showSplat = false }
        media.splat = remaining.last
        media.previousSplats = Array(remaining.dropLast())
        session.viewfinderMedia = media
        session.splatNames?[path] = nil
        session.splatJobs = session.splatJobs?.compactMap { job in
            guard job.results.contains(where:{ $0.path == path }) else { return job }
            var updated = job
            updated.results.removeAll { $0.path == path }
            return updated.results.isEmpty ? nil : updated
        }
        doc.updatedAt = Date()
        session.updatedAt = doc.updatedAt
        doc.sessions[index] = session
        do {
            try storage.save(doc,removingAssets:[ProjectStorage.sessionPrefix(id)+path])
            currentProject = doc
            previewRevision[id,default:0] += 1
        } catch { bannerError = error.localizedDescription }
    }

    func exportScene(_ session: SessionRecord, options:SceneZIP.Options) {
        guard let storage, transfer == nil else { return }
        let panel = NSSavePanel()
        panel.allowedContentTypes = [.zip]
        let date = Date().ISO8601Format().prefix(19).replacingOccurrences(of:":",with:"-").replacingOccurrences(of:"T",with:"-")
        panel.nameFieldStringValue = "viewfinder-" + date + ".zip"
        guard panel.runModal() == .OK, let url = panel.url else { return }
        exporting = true
        transfer = "正在准备 ZIP…"
        lastExport = nil
        exportIssue = nil
        let project = storage.location
        Task {
            defer { transfer = nil; exporting = false }
            do {
                let report = try await Task.detached(priority:.userInitiated) {
                    try SceneZIP.export(project:project,session:session,options:options,to:url)
                }.value
                if self.storage === storage { lastExport = (session.id,report) }
            } catch { if self.storage === storage { exportIssue = error.localizedDescription } }
        }
    }

    func importResult(_ url: URL, into id: UUID) throws {
        guard let storage, var doc = currentProject,
              let index = doc.sessions.firstIndex(where: { $0.id == id && $0.tool == .viewfinder }) else {
            throw CocoaError(.fileNoSuchFile)
        }
        let dest = "outputs/" + UUID().uuidString + "/"
        let prefix = ProjectStorage.sessionPrefix(id) + dest
        var files = [String: URL]()
        var media = doc.sessions[index].viewfinderMedia ?? ViewfinderMedia()
        if url.pathExtension.lowercased() == "spz" {
            media.previousSplats = media.splatPaths
            media.splat = dest + "scene.spz"
            files[prefix + "scene.spz"] = url
        } else if url.lastPathComponent == "frames.json" {
            guard doc.sessions[index].jobs.count == 0, doc.sessions[index].jobs.caption == nil else {
                throw ProjectFileError("请先完成或移除当前生成任务，再替换参考场景。")
            }
            doc.sessions[index].generation = nil
            let entries = try ReferenceFrames.entries(in: url)
            let root = url.deletingLastPathComponent()
            for path in Set(entries.flatMap(\.files)) {
                files[prefix + path] = try ProjectStorage.local(path, in: root)
            }
            files[prefix + "frames.json"] = url
            media.emptyContext = nil
            media.hiddenFrames = nil
            media.importedPrompt = nil
            media.caption = nil
            media.referenceFrames = dest + "frames.json"
            doc.sessions[index].splatRegion = nil
            let k = entries[0].camera.intrinsics
            doc.sessions[index].workFormat = WorkFormat.allCases.first { $0.pixels == [k.width,k.height] }
            doc.sessions[index].cameraState = nil
            if media.firstPhoto == nil { media.firstPhoto = dest + entries[0].image }
        } else { throw ProjectFileError("请选择 SPZ 文件或 frames.json。") }
        doc.sessions[index].viewfinderMedia = media
        doc.updatedAt = Date()
        doc.sessions[index].updatedAt = doc.updatedAt
        try storage.save(doc, files: files)
        currentProject = doc
        previewRevision[id, default: 0] += 1
    }

    @discardableResult
    func renameSession(_ sessionID: UUID, to newName: String) -> Bool {
        let trimmed = newName.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !trimmed.isEmpty else { return false }
        if case .creating(let projectID, var draft) = route, draft.id == sessionID {
            draft.name = trimmed
            route = .creating(projectID: projectID, draft: draft)
            return true
        }
        guard var doc = currentProject, let storage,
              let index = doc.sessions.firstIndex(where: { $0.id == sessionID }) else { return false }
        if doc.sessions[index].name == trimmed { return true }

        doc.sessions[index].name = trimmed
        doc.sessions[index].updatedAt = Date()
        doc.updatedAt = doc.sessions[index].updatedAt
        do {
            try storage.save(doc)
            currentProject = doc
            return true
        } catch {
            bannerError = "保存场景名称失败：\(error.localizedDescription)"
            return false
        }
    }

    func deleteSession(_ sessionID: UUID) {
        guard var doc = currentProject,
              let index = doc.sessions.firstIndex(where: { $0.id == sessionID }) else { return }

        let removed = doc.sessions.remove(at: index)
        if doc.lastOpenedSessionId == sessionID {
            doc.lastOpenedSessionId = doc.sessions
                .filter { $0.lastOpenedAt != nil }
                .max(by: { ($0.lastOpenedAt ?? .distantPast) < ($1.lastOpenedAt ?? .distantPast) })?.id
        }
        if doc.lastOpenedSessionByTool[removed.tool.rawValue] == sessionID {
            doc.lastOpenedSessionByTool[removed.tool.rawValue] = doc.sessions
                .filter { $0.tool == removed.tool && $0.lastOpenedAt != nil }
                .max(by: { ($0.lastOpenedAt ?? .distantPast) < ($1.lastOpenedAt ?? .distantPast) })?.id
        }

        doc.updatedAt = Date()
        guard persist(doc, deleting: sessionID) else { return }
        chiselHistory[sessionID] = nil

        if let storage, let job = removed.viewfinderStart?.textImages?.pending {
            textImageTasks[storage.location.appendingPathComponent(sessionID.uuidString)]?.cancel()
            interruptTextImages(job, sessionID: sessionID, origin: storage)
        }
        for target in removed.jobs.waiting { credits.interrupted(target.id) }
        for take in removed.videos.flatMap(\.takes) { generationTasks.removeValue(forKey:take.id)?.cancel() }
        for job in removed.reconstructions { generationTasks.removeValue(forKey:job.id)?.cancel() }
        for job in [removed.jobs.caption,removed.jobs.batch].compactMap({ $0 }) { stopJob(job) }
        if selectedSessionID == sessionID {
            selectTool(selectedTool)
        }
    }

    // MARK: - Editor Persistence

    private func apply(_ changes: EditorChanges, to storage: ProjectStorage) throws {
        var doc = storage.document
        guard let index = doc.sessions.firstIndex(where: { $0.id == changes.sessionID }) else {
            throw CocoaError(.fileNoSuchFile)
        }
        let original = doc.sessions[index]
        if let name = changes.name?.trimmingCharacters(in: .whitespacesAndNewlines), !name.isEmpty {
            doc.sessions[index].name = name
        }
        if let pose = changes.pose { doc.sessions[index].cameraState = pose }
        var preview: (String, Data)?
        if let png = changes.preview, !png.isEmpty {
            let path = ProjectStorage.sessionPrefix(changes.sessionID) + "preview.png"
            preview = (path, png)
            doc.sessions[index].previewRelativePath = path
        }
        guard doc.sessions[index] != original || preview != nil else { return }
        doc.updatedAt = Date()
        doc.sessions[index].updatedAt = doc.updatedAt
        try storage.save(doc, preview: preview)
    }

    func saveEditor(_ changes: EditorChanges) -> Bool {
        guard let storage else { return false }
        do {
            try apply(changes, to: storage)
            currentProject = storage.document
            previewRevision[changes.sessionID, default: 0] += 1
            return true
        } catch {
            bannerError = "保存机位失败：\(error.localizedDescription)"
            return false
        }
    }

    func returnHome() {
        detachOriginalChisel?()
        preparingNewChisel = false
        history = History()
        captureObservation = nil
        exportIssue = nil
        captureEditor = nil
        flushOriginalChisel = nil
        leaveOriginalChisel = nil
        detachOriginalChisel = nil
        originalChiselBindingID = nil
        confirmImportName = nil
        importCameraPath = nil
        cachedSceneEntries = nil
        cachedSceneEdit = nil
        route = .home
    }

    func frames(for session: SessionRecord) -> [ReferenceFrames.Frame] {
        guard let storage, let manifest = session.viewfinderMedia?.referenceFrames,
              let family = storage.workspaceManifest(session) else { return [] }
        let prefix = ProjectStorage.sessionPrefix(session.id), cacheKey = prefix + family
        let cached = frameCache[cacheKey]
        if let cached, cached.manifest == manifest { return cached.frames }
        guard let entries = try? storage.sessionEntries(session) else { return [] }
        func thumbnail(_ entry: ReferenceFrames.Entry) -> ReferenceFrames.Frame {
            let url = try? storage.resource(prefix + entry.image)
            return .init(label:entry.label,image:url.flatMap(NSImage.init(contentsOf:)) ?? NSImage(size:.init(width:1,height:1)),
                         generated:entry.source == "generated",width:entry.camera.intrinsics.width,
                         height:entry.camera.intrinsics.height,imageURL:url)
        }
        var frames: [ReferenceFrames.Frame]
        if let cached, cached.frames.count == entries.count,
           let changed = storage.mediaIndices(session:session.id,from:cached.manifest,to:manifest) {
            frames = cached.frames
            for i in changed where entries.indices.contains(i) { frames[i] = thumbnail(entries[i]) }
        } else { frames = entries.map(thumbnail) }
        frameCache[cacheKey] = (manifest,frames)
        return frames
    }

    private func invalidateSceneFrames(_ edits: [ReferenceFrames.Edit], in session: SessionRecord, storage: ProjectStorage) {
        cachedSceneEntries = nil
        cachedSceneEdit = nil
        guard edits.contains(where:{ $0.label != nil }), let family = storage.workspaceManifest(session) else { return }
        let key = ProjectStorage.sessionPrefix(session.id) + family
        guard var cached = frameCache[key] else { return }
        for edit in edits where cached.frames.indices.contains(edit.index) {
            if let label = edit.label { cached.frames[edit.index].label = label }
        }
        frameCache[key] = cached
    }

    func sessionResource(_ key: String?, for session: SessionRecord) -> URL? {
        guard let key else { return nil }
        return try? storage?.resource(ProjectStorage.sessionPrefix(session.id) + key)
    }

    func previewImage(for session: SessionRecord) -> NSImage? {
        if session.tool == .viewfinder {
            if session.viewfinderMedia?.emptyContext == true { return nil }
            if let file = sessionResource(session.viewfinderMedia?.firstPhoto ?? session.viewfinderStart?.photos.first, for: session),
               let image = NSImage(contentsOf: file) { return image }
            if let first = frames(for: session).first { return first.image }
        }
        if let relative = session.previewRelativePath, let url = try? storage?.resource(relative) {
            return NSImage(contentsOf: url)
        }
        return nil
    }

    func splatURL(for session: SessionRecord) -> URL? {
        guard session.tool == .viewfinder else { return nil }
        if let path = session.viewfinderMedia?.splat {
            guard let url = sessionResource(path, for: session), url.pathExtension.lowercased() == "spz" else { return nil }
            return url
        }
        return nil
    }

    private func persist(_ doc: ProjectDocument, deleting session: UUID? = nil) -> Bool {
        guard let storage else { return false }
        do {
            try storage.save(doc, deleting: session)
            currentProject = doc
            return true
        } catch {
            bannerError = "自动保存项目失败：\(error.localizedDescription)"
            return false
        }
    }

    func projectLabel(_ entry: ProjectEntry) -> String {
        projects.contains { $0.name == entry.name && $0.folderPath != entry.folderPath }
            ? "\(entry.name) · \(entry.folderPath)" : entry.name
    }

    private func registerProjectEntry(doc: ProjectDocument, folderURL: URL) {
        let entry = ProjectEntry(
            id: doc.id,
            name: doc.name,
            folderPath: folderURL.standardizedFileURL.path,
            lastVisitedAt: Date()
        )
        openedProjects.removeAll { $0.folderPath == entry.folderPath }
        openedProjects.insert(entry, at: 0)
        defaults.set(entry.folderPath, forKey: lastProjectPathDefaultsKey)
        if let data = try? encoder.encode(openedProjects) {
            defaults.set(data, forKey: recentProjectsDefaultsKey)
        }
        publishProjects([entry] + projects.filter { $0.folderPath != entry.folderPath })
    }

    private func loadSavedProjectEntries() -> [ProjectEntry] {
        guard let data = defaults.data(forKey: recentProjectsDefaultsKey),
              let entries = try? decoder.decode([ProjectEntry].self, from: data) else {
            return []
        }
        var paths = Set<String>()
        var result: [ProjectEntry] = []
        for var entry in entries.sorted(by: { $0.lastVisitedAt > $1.lastVisitedAt }) {
            entry.folderPath = standardizedPath(entry.folderPath)
            if paths.insert(entry.folderPath).inserted { result.append(entry) }
        }
        return result
    }

    private func publishProjects(_ entries: [ProjectEntry]) {
        let available = Dictionary(uniqueKeysWithValues: entries.map { ($0.folderPath, $0) })
        let openedPaths = Set(openedProjects.map(\.folderPath))
        let recent = openedProjects.compactMap { visit -> ProjectEntry? in
            available[visit.folderPath].map {
                ProjectEntry(id: $0.id, name: $0.name, folderPath: $0.folderPath, lastVisitedAt: visit.lastVisitedAt)
            }
        }
        let discovered = entries.filter { !openedPaths.contains($0.folderPath) }.sorted {
            let comparison = $0.name.localizedStandardCompare($1.name)
            return comparison == .orderedSame ? $0.folderPath < $1.folderPath : comparison == .orderedAscending
        }
        let all = recent + discovered
        if recentProjects != recent { recentProjects = recent }
        if projects != all { projects = all }
    }

    private func standardizedPath(_ path: String) -> String {
        URL(fileURLWithPath: path).standardizedFileURL.path
    }


}

private struct ProjectDirectoryIndex: Sendable {
    let entries: [ProjectEntry]
    let issue: String?
    let courtyardPath: String?

    static func scan(directory: URL?, createDefault: Bool, history: [String], courtyard: URL?,
                     createCourtyard: Bool) -> Self {
        let fm = FileManager.default
        var issue: String?
        var candidates = history.map { URL(fileURLWithPath: $0) }
        if let directory, !Task.isCancelled {
            do {
                if createDefault { try prepareDefault(directory) }
                try checkDirectory(directory)
                candidates += try fm.contentsOfDirectory(at: directory, includingPropertiesForKeys: nil, options: [.skipsHiddenFiles])
                if !fm.isWritableFile(atPath: directory.path) {
                    issue = "项目目录不可写：\(directory.path)"
                }
            } catch {
                issue = error.localizedDescription
            }
        }
        if let courtyard { candidates.append(courtyard) }

        var entries: [ProjectEntry] = []
        var seen = Set<String>()
        for candidate in candidates where candidate.pathExtension.lowercased() == "filmscene" {
            guard !Task.isCancelled else { break }
            let canonical = candidate.standardizedFileURL.resolvingSymlinksInPath()
            if seen.insert(canonical.path).inserted, isOnAvailableVolume(canonical),
               let entry = try? ProjectStorage.indexEntry(at: canonical) {
                entries.append(entry)
            }
        }
        if entries.isEmpty, createCourtyard, let courtyard, !Task.isCancelled {
            bootstrapCourtyard(at: courtyard)
            let canonical = courtyard.standardizedFileURL.resolvingSymlinksInPath()
            if let sample = try? ProjectStorage.indexEntry(at: canonical) { entries.append(sample) }
        }
        return Self(entries: entries, issue: issue, courtyardPath: courtyard?.standardizedFileURL.resolvingSymlinksInPath().path)
    }

    static func checkDirectory(_ url: URL) throws {
        var isDirectory: ObjCBool = false
        guard url.isFileURL, isOnAvailableVolume(url.standardizedFileURL.resolvingSymlinksInPath()),
              FileManager.default.fileExists(atPath: url.path, isDirectory: &isDirectory), isDirectory.boolValue else {
            throw ProjectFileError("项目目录不可用：\(url.path)")
        }
    }

    private static func isOnAvailableVolume(_ url: URL) -> Bool {
        let parts = url.pathComponents
        guard parts.count >= 3, parts[1] == "Volumes" else { return true }
        let mount = URL(fileURLWithPath: "/Volumes", isDirectory: true).appendingPathComponent(parts[2], isDirectory: true)
        return (try? mount.resourceValues(forKeys: [.volumeURLKey]).volume?.path) == mount.path
    }

    /// Create only the app's two folders below an available system directory.
    static func prepareDefault(_ folder: URL) throws {
        let parent = folder.deletingLastPathComponent()
        try checkDirectory(parent.deletingLastPathComponent())
        for url in [parent, folder] {
            if (try? checkDirectory(url)) != nil { continue }
            do { try FileManager.default.createDirectory(at: url, withIntermediateDirectories: false) }
            catch {
                guard (try? checkDirectory(url)) != nil else {
                    throw ProjectFileError("无法创建项目目录「\(url.path)」：\(error.localizedDescription)")
                }
            }
        }
    }

    static func projectName(_ input: String) throws -> String {
        let suffix = ".filmscene"
        var name = input.trimmingCharacters(in: .whitespacesAndNewlines)
        if name.lowercased().hasSuffix(suffix) {
            name = String(name.dropLast(suffix.count)).trimmingCharacters(in: .whitespacesAndNewlines)
        }
        guard !name.isEmpty, !name.hasPrefix("."), !name.lowercased().hasSuffix(suffix),
              name.rangeOfCharacter(from: CharacterSet(charactersIn: "/\\:").union(.controlCharacters)) == nil else {
            throw ProjectFileError("请输入有效的项目名称。名称不能以点开头、包含路径符号或重复 .filmscene 后缀。")
        }
        return name
    }

    private static func bootstrapCourtyard(at url: URL) {
        let fm = FileManager.default
        guard !fm.fileExists(atPath: url.path) else { return }
        let now = Date()
        let session = SessionRecord(id: UUID(), name: "主庭院取景", tool: .viewfinder, createdAt: now, updatedAt: now,
                                    lastOpenedAt: nil, previewRelativePath: nil, cameraState: nil)
        let doc = ProjectDocument(name: "雕塑庭院", createdAt: now, updatedAt: now, sessions: [session])
        do {
            try prepareDefault(url.deletingLastPathComponent())
            try ProjectStorage.create(doc, at: url)
        } catch {
            // A sample is optional, and an existing project must stay in place.
        }
    }
}

private enum StartInputError: LocalizedError {
    case photoCount, emptyDescription

    var errorDescription: String? {
        switch self {
        case .photoCount: return "单图请选择一张照片，多图重建请选择至少两张有重叠的照片。"
        case .emptyDescription: return "请输入场景描述。"
        }
    }
}

private func copyStartPhotos(_ urls: [URL], into folder: URL) throws -> [String] {
    let files = FileManager.default
    try files.createDirectory(at: folder, withIntermediateDirectories: true)
    return try urls.enumerated().map { index, url in
        try Task.checkCancellation()
        let scoped = url.startAccessingSecurityScopedResource()
        defer { if scoped { url.stopAccessingSecurityScopedResource() } }
        guard let source = CGImageSourceCreateWithURL(url as CFURL, nil),
              CGImageSourceGetCount(source) > 0 else {
            throw CocoaError(.fileReadCorruptFile, userInfo: [NSFilePathErrorKey: url.path])
        }
        let name = "\(index + 1)-\(url.lastPathComponent)"
        try files.copyItem(at: url, to: folder.appendingPathComponent(name))
        return name
    }
}

extension AppStore {
    typealias Job = GenerationState.Job
    typealias Target = GenerationState.Target

    func changeGeneration(_ id: UUID, _ edit: (inout GenerationState,inout SessionRecord) throws -> Void) throws {
        guard let storage, var doc = currentProject, let i = doc.sessions.firstIndex(where: { $0.id == id })
        else { throw CancellationError() }
        var state = doc.sessions[i].jobs
        try edit(&state,&doc.sessions[i])
        doc.sessions[i].generation = state
        doc.updatedAt = Date()
        doc.sessions[i].updatedAt = doc.updatedAt
        try storage.save(doc)
        currentProject = doc
    }

    func updateSettings(_ id: UUID, _ edit: (inout GenerationState) -> Void) {
        do { try changeGeneration(id) { state,_ in edit(&state) } }
        catch { bannerError = error.localizedDescription }
    }

    func clearCaption(_ id: UUID, editing prompt: String? = nil) {
        let job = editingSession?.jobs.caption
        do {
            try changeGeneration(id) { state,s in
                state.revision = UUID()
                state.caption = nil
                state.captionInputs = nil
                s.viewfinderMedia?.caption = nil
                if let prompt { s.viewfinderMedia?.importedPrompt = prompt }
            }
            if let job { stopJob(job) }
        } catch { bannerError = error.localizedDescription }
    }

    func generateCaption(_ id: UUID, initial: (String,String)? = nil, group:UUID? = nil) {
        guard let s = currentProject?.sessions.first(where: { $0.id == id }), let storage,
              s.jobs.caption == nil, initial != nil || !poseIsRunning(id) else { return }
        do {
            var job = Job()
            if let (asset,crop) = initial {
                guard s.needsAutoCaption else { return }
                job.inputs = [crop]
                let frame = AtlasPoseClient.Context(imageAsset:.init(assetId:asset),camera:nil,depth:nil)
                job.body = try JSONEncoder().encode(AtlasPoseClient.Request(prompt:s.scenePrompt.isEmpty ? nil : s.scenePrompt,frames:[frame]))
            } else {
                _ = try storage.captionEntries(s)
            }
            try changeGeneration(id) { state,_ in
                job.revision = state.revision
                state.initialCaption = true
                state.caption = job
            }
            runJob(id,caption:true,group:group)
        } catch { bannerError = error.localizedDescription }
    }

    func stage(_ camera: RenderCamera, for id: UUID) {
        guard let s = editingSession, s.id == id, transfer == nil,
              !s.jobs.pendingTargets.contains(where: { $0.camera.matches(camera) }) else { return }
        do {
            try changeGeneration(id) { state,current in
                let target = Target(camera:camera,prompt:current.scenePrompt,revision:state.revision,
                                    seed:state.seed,enhance:state.enhance)
                state.staged = state.drafts + [target]
            }
        } catch { bannerError = error.localizedDescription }
    }

    // One explicit click owns one immutable input set, even behind an interrupted job.
    func submitRender(_ id: UUID, current: RenderCamera? = nil) {
        guard let s = editingSession, s.id == id, let storage, transfer == nil else { return }
        do {
            let state = s.jobs
            func target(_ camera: RenderCamera) -> Target {
                Target(camera:camera,prompt:s.scenePrompt,revision:state.revision,seed:state.seed,enhance:state.enhance)
            }
            var targets = state.drafts.map { draft in
                var value = target(draft.camera)
                value.id = draft.id
                return value
            }
            if targets.isEmpty, let current { targets = [target(current)] }
            guard !targets.isEmpty else { return }
            var job = Job(targets:targets)
            job.references = try storage.validate(s,targets:targets.map(\.camera))
            job.inputs = try storage.importedIDs(s)
            job.savedCaption = s.viewfinderMedia?.caption?.text
            try changeGeneration(id) { state,_ in
                state.queued = (state.queued ?? []) + [job]
                state.staged = nil
                if !state.locked { state.seed = state.seed == Int.max ? 0 : state.seed + 1 }
            }
            pump(id)
        } catch { bannerError = error.localizedDescription }
    }

    func enqueue(_ camera: RenderCamera, for id: UUID) {
        guard let s = editingSession, s.id == id, let storage, transfer == nil else { return }
        do {
            _ = try storage.validate(s,targets:s.jobs.waiting.map(\.camera) + [camera])
            try changeGeneration(id) { state,current in
                let target = Target(camera:camera,prompt:current.scenePrompt,revision:state.revision,
                                    seed:state.seed,enhance:state.enhance)
                state.waiting.append(target)
                if !state.locked { state.seed = state.seed == Int.max ? 0 : state.seed + 1 }
            }
            if let doc = currentProject, let live = editingSession, live.jobs.batch != nil,
               let target = live.jobs.waiting.last {
                credits.prepare(target.id,.render(1),doc,live,queued:true)
            }
            pump(id)
        } catch { bannerError = error.localizedDescription }
    }

    func pump(_ id: UUID) {
        guard let s = currentProject?.sessions.first(where: { $0.id == id }),
              s.jobs.batch == nil, !s.jobs.upcoming.isEmpty else { return }
        do {
            try changeGeneration(id) { state,_ in
                if !state.waiting.isEmpty {
                    state.batch = Job(targets:state.waiting)
                    state.waiting.removeAll()
                } else {
                    state.batch = state.queued?.removeFirst()
                    state.batch?.started = Date()
                }
            }
            runJob(id,caption:false)
        } catch { bannerError = error.localizedDescription }
    }

    func stopJob(_ job: Job) {
        generationTasks.removeValue(forKey:job.id)?.cancel()
        if let op = job.operation, !job.terminal, let client = try? poseClient() {
            Task { try? await client.cancel(op,requestID:job.id) }
        }
    }

    func removeTarget(_ target: UUID, session id: UUID) {
        var stopped: Job?
        do {
            try changeGeneration(id) { state,_ in
                state.staged?.removeAll { $0.id == target }
                state.queued = state.queued?.compactMap { value in
                    var job = value
                    job.targets.removeAll { $0.id == target }
                    return job.targets.isEmpty ? nil : job
                }
                state.waiting.removeAll { $0.id == target }
                if let job = state.batch, job.active.contains(where: { $0.id == target }) {
                    if job.active.count == 1 { stopped = job; state.batch = nil }
                    else { state.batch?.removed.insert(target) }
                }
            }
            credits.interrupted(target)
            if let stopped { stopJob(stopped); pump(id) }
        } catch { bannerError = error.localizedDescription }
    }

    func runJob(_ id: UUID, caption: Bool, group:UUID? = nil) {
        guard let origin = storage, let s = currentProject?.sessions.first(where: { $0.id == id }),
              var job = caption ? s.jobs.caption : s.jobs.batch, generationTasks[job.id] == nil else { return }
        let previous = job.terminal ? job.id : nil
        if job.terminal {
            job.id = UUID()
            job.operation = nil
            if job.multiIntakeCaption != true { job.body = nil }
            job.terminal = false
            job.started = Date()
        }
        job.failure = nil
        let token = job.id
        let auto = group != nil || job.multiIntakeCaption == true || credits.records[previous ?? token]?.price.kind == .automatic
        if job.operation == nil {
            credits.prepare(token,caption ? .caption(auto) : .render(job.active.count),origin.document,s,
                            group:group,retry:previous,targets:job.targets.map(\.id))
        }
        func current() throws -> SessionRecord {
            try Task.checkCancellation()
            guard origin === storage, let live = origin.document.sessions.first(where: { $0.id == id }),
                  (caption ? live.jobs.caption : live.jobs.batch)?.id == token else { throw CancellationError() }
            return live
        }
        func save() throws {
            try changeGeneration(id) { state,_ in
                if caption { state.caption = job }
                else { job.removed = state.batch?.removed ?? []; state.batch = job }
            }
        }
        do { try save() } catch { credits.interrupted(token); bannerError = error.localizedDescription; return }
        generationTasks[token] = Task {
            defer { if storage === origin { generationTasks[token] = nil } }
            do {
                let client = try poseClient()
                let prefix = ProjectStorage.sessionPrefix(id)
                while job.body == nil {
                    let source = try current()
                    let entries = caption ? try origin.captionEntries(source) :
                        try (job.references ?? origin.validate(source,targets:job.active.map(\.camera)))
                    if job.references == nil { job.inputs = try origin.importedIDs(source) }
                    let inputs = try entries.map { e in
                        AtlasPoseClient.Input(rgb:try origin.resource(prefix+e.image),
                            depth:caption ? nil : try origin.resource(prefix+(e.linear ?? e.depth)),
                            camera:e.camera,convert:e.linear == nil)
                    }
                    let context = try await client.contexts(inputs,caption:caption)
                    let live = try current()
                    var request = AtlasPoseClient.Request()
                    if !caption {
                        // Once a submission may have reached Atlas, body and target order stay immutable.
                        job.targets = live.jobs.batch?.active ?? []
                        job.removed = []
                        guard !job.targets.isEmpty else { throw CancellationError() }
                        let latest = try origin.validate(live,targets:job.targets.map(\.camera),frozen:job.references)
                        guard entries.map(\.image) == latest.map(\.image) else { continue }
                        request.contextFrames = zip(context,latest).map { input,entry in
                            var camera = entry.camera
                            camera.extrinsics.coordinateSystem = "rub"
                            return .init(imageAsset:input.imageAsset,camera:camera,depth:input.depth)
                        }
                    }
                    if let first = job.targets.first {
                        let saved = job.references != nil ? job.savedCaption : (first.prompt == live.scenePrompt ? live.viewfinderMedia?.caption?.text : nil)
                        request.prompt = saved ?? first.prompt
                        request.enhancePrompt = saved == nil && first.enhance
                        request.modelParameters = ["seed":first.seed]
                        request.returnDepth = true
                        request.targetCameras = job.targets.map(\.camera)
                        job.enhanced = request.enhancePrompt == true
                        job.revision = first.revision
                    } else {
                        request.prompt = source.scenePrompt
                        request.frames = context
                    }
                    if request.prompt?.trimmingCharacters(in:.whitespacesAndNewlines).isEmpty == true { request.prompt = nil }
                    job.body = try JSONEncoder().encode(request)
                    try save()
                }
                if job.operation == nil {
                    _ = try current()
                    credits.submit(token,price:caption ? .caption(auto) : .render(job.targets.count))
                    job.operation = try await client.submitJob(job)
                    credits.accepted(token,job.operation)
                    _ = try current()
                    try save()
                }
                guard let operation = job.operation else { throw ProjectFileError("缺少云端操作编号。") }
                let (text,frames) = try await client.waitJob(operation,caption:caption)
                credits.success(token)
                let source = try current()
                let tmp = try SceneZIP.folder()
                defer { try? FileManager.default.removeItem(at:tmp) }
                var assets = [String:URL]()
                var added = [UUID:ReferenceFrames.Entry]()
                if !caption {
                    guard frames.count == job.targets.count else { throw ProjectFileError("返回帧数与机位不符，已保留原操作。") }
                    let excluded = source.jobs.batch?.removed ?? []
                    let pairs = zip(job.targets,frames).filter { !excluded.contains($0.0.id) }
                    try await withThrowingTaskGroup(of:(UUID,ReferenceFrames.Entry,[String:URL]).self) { group in
                        for (target,frame) in pairs {
                            guard target.camera.matches(frame.camera),
                                  let format = WorkFormat.allCases.first(where: { $0.pixels == [frame.camera.intrinsics.width,frame.camera.intrinsics.height] })
                            else { throw ProjectFileError("返回的机位或内参与请求不符，已保留原操作。") }
                            group.addTask {
                                let dir = tmp.appendingPathComponent(target.id.uuidString)
                                try FileManager.default.createDirectory(at:dir,withIntermediateDirectories:true)
                                let files = try await client.materialize(frame,format:format,folder:dir)
                                let path = "references/\(target.id.uuidString)/"
                                var entry = try ReferenceFrames.entries(in:dir.appendingPathComponent("frames.json"))[0].relativeToSession(path)
                                entry.source = "generated"
                                entry.operationID = operation
                                entry.intakeID = target.id
                                return (target.id,entry,Dictionary(uniqueKeysWithValues:files.map { (prefix+path+$0,dir.appendingPathComponent($0)) }))
                            }
                        }
                        for try await (target,entry,files) in group {
                            added[target] = entry
                            assets.merge(files) { _,new in new }
                        }
                    }
                }
                let observation = !caption && editingSession?.id == id ? await captureObservation?() : nil
                let old = try current()
                var next = old
                if caption { next.generation?.caption = nil }
                else {
                    var all = try origin.sessionEntries(old)
                    for target in old.jobs.batch?.active ?? [] {
                        guard var entry = added[target.id] else { throw ProjectFileError("缺少生成帧。") }
                        entry.label = "新视角 \(all.count + 1)"
                        all.append(entry)
                    }
                    assets = assets.filter { path,_ in all.contains { path.hasPrefix(prefix+($0.image as NSString).deletingLastPathComponent+"/") } }
                    if let observation, editingSession?.id == id { next.cameraState = observation }
                    try stageFrames(all,session:&next,folder:tmp,files:&assets)
                    next.viewfinderMedia?.caption = old.viewfinderMedia?.caption
                    next.generation?.batch = nil
                }
                if let text, !text.isEmpty, old.jobs.revision == job.revision,
                   caption || (job.enhanced && old.viewfinderMedia?.caption == nil) {
                    let inputs = try origin.importedIDs(old)
                    next.viewfinderMedia?.caption = SceneCaption(text:text,stale:Set(inputs) != Set(job.inputs ?? []))
                    next.generation?.captionInputs = job.inputs
                    if caption { next.generation?.revision = UUID() }
                }
                var doc = origin.document
                guard let i = doc.sessions.firstIndex(where: { $0.id == id }) else { throw CancellationError() }
                doc.updatedAt = Date()
                next.updatedAt = doc.updatedAt
                doc.sessions[i] = next
                try origin.save(doc,files:assets)
                if !caption, editingSession?.id == id {
                    history.record(old,next,"生成新视角")
                    revealAddedPhoto = next.viewfinderMedia?.referenceFrames
                }
                currentProject = doc
                if !caption { previewRevision[id,default:0] += 1; pump(id) }
            } catch {
                credits.interrupted(token,error)
                guard (try? current()) != nil else { return }
                job.terminal = error is AtlasPoseClient.TerminalError
                job.failure = error is URLError ? "网络中断，可继续原任务。" :
                    error is DecodingError ? "Atlas 响应格式异常，已保留任务。" : error.localizedDescription
                do { try save() } catch { bannerError = error.localizedDescription }
            }
        }
    }

    private func refreshCaption(_ session: inout SessionRecord, prior: SessionRecord) throws {
        guard let storage, let caption = prior.viewfinderMedia?.caption else { return }
        if prior.jobs.captionInputs == nil && caption.stale {
            session.viewfinderMedia?.caption = caption
            return
        }
        let baseline = try prior.jobs.captionInputs ?? storage.importedIDs(prior,includingSoloOverrides:false)
        if session.generation == nil { session.generation = GenerationState() }
        session.generation?.captionInputs = baseline
        let visible = try storage.importedIDs(session,includingSoloOverrides:false)
        session.viewfinderMedia?.caption = SceneCaption(text:caption.text,stale:Set(visible) != Set(baseline))
    }
}

extension AppStore {
    func discardCaption(_ id: UUID) {
        guard let job = editingSession?.jobs.caption else { return }
        do {
            try changeGeneration(id) { state,_ in state.caption = nil }
            stopJob(job)
        } catch { bannerError = error.localizedDescription }
    }
}

extension AppStore {
    @discardableResult
    func setSplatRegion(_ region: SplatRegion?, in id: UUID) -> Bool {
        guard transfer == nil, var doc = currentProject, let session = editingSession, session.id == id,
              session.tool == .viewfinder, let i = doc.sessions.firstIndex(where: { $0.id == id }) else { return false }
        if let region, !region.valid || session.viewfinderMedia?.referenceFrames == nil { return false }
        guard session.splatRegion != region else { return true }
        doc.updatedAt = Date()
        doc.sessions[i].updatedAt = doc.updatedAt
        doc.sessions[i].splatRegion = region
        guard persist(doc) else { return false }
        history.record(session,doc.sessions[i],region == nil ? "清除重建重点区域" : "设置重建重点区域")
        return true
    }

    func startSplat(_ id: UUID, mode: SplatMode, selection: SplatSelection, usePrompt: Bool) {
        guard let storage, let session = editingSession, session.id == id,
              !session.reconstructions.contains(where: { $0.pending }) else { return }
        do {
            guard try storage.enabled(session).map(SplatJob.Frame.init) == selection.enabled else {
                throw ProjectFileError("参考帧已变化，请重新打开高斯重建核对。")
            }
            if let issue = mode.issue(selection.frames.map(\.camera)) { throw ProjectFileError(issue) }
            let prompt = SplatPrompt(session,use:usePrompt)
            if usePrompt && prompt.text == nil { throw ProjectFileError(prompt.source) }
            guard session.splatRegion?.valid != false else { throw ProjectFileError("重建重点区域无效，请重新设置。") }
            let job = SplatJob(mode:mode,prompt:prompt,frames:selection.frames,regionOfInterest:session.splatRegion)
            try changeGeneration(id) { _, live in live.splatJobs = [job] + live.reconstructions }
            resumeSplat(id,token:job.id)
        } catch { bannerError = error.localizedDescription }
    }

    func resumeSplat(_ id: UUID, token: UUID) {
        guard let origin = storage, generationTasks[token] == nil,
              let source = origin.document.sessions.first(where: { $0.id == id }),
              var job = source.reconstructions.first(where: { $0.id == token }),
              job.pending else { return }

        if job.operation == nil && job.body == nil && job.regionOfInterest?.valid == false {
            bannerError = "这份任务的重建重点区域无效。"
            return
        }
        if job.operation == nil { credits.prepare(token,.splat(job.mode),origin.document,source) }
        func persistJob(files: [String:URL] = [:]) throws {
            try Task.checkCancellation()
            var doc = origin.document
            guard origin === storage, let i = doc.sessions.firstIndex(where: { $0.id == id }),
                  let j = doc.sessions[i].reconstructions.firstIndex(where: { $0.id == token && $0.pending })
            else { throw CancellationError() }
            doc.sessions[i].splatJobs?[j] = job
            if !files.isEmpty {
                var media = doc.sessions[i].viewfinderMedia ?? ViewfinderMedia()
                var paths = media.splatPaths
                let viewing = doc.sessions[i].displayedSplat
                paths += job.results.map(\.path)
                media.splat = viewing ?? paths.last
                media.previousSplats = paths.filter { $0 != media.splat }
                doc.sessions[i].viewfinderMedia = media
            }
            doc.updatedAt = Date()
            doc.sessions[i].updatedAt = doc.updatedAt
            try origin.save(doc,files:files)
            currentProject = doc
        }

        generationTasks[token] = Task {
            defer { if storage === origin { generationTasks[token] = nil } }
            do {
                job.failure = nil
                let client = try poseClient()
                if job.operation == nil {
                    if job.body == nil {
                        let inputs = try job.frames.map { try origin.splatInput($0,session:id) }
                        let frames = try await client.contexts(inputs,caption:false)
                        job.body = try JSONEncoder().encode(AtlasPoseClient.SplatRequest(job,contexts:frames))
                    }
                    // Persist the exact request before crossing the billing boundary.
                    try persistJob()
                    credits.submit(token,price:.splat(job.mode))
                    job.operation = try await client.submitSplat(job)
                    credits.accepted(token,job.operation)
                    try persistJob()
                }
                guard let op = job.operation else { throw ProjectFileError("缺少重建任务编号。") }
                let outputs = try await client.waitSplat(op,mode:job.mode)
                credits.success(token)
                let tmp = try SceneZIP.folder()
                defer { try? FileManager.default.removeItem(at:tmp) }
                let prefix = ProjectStorage.sessionPrefix(id)
                var files = [String:URL]()
                var results = [SplatJob.Result]()
                for (index,output) in outputs.enumerated() {
                    let name = "\(index).spz"
                    let path = "outputs/\(token.uuidString)/" + name
                    let file = tmp.appendingPathComponent(name)
                    try await client.download(output.1,to:file)
                    guard (try file.resourceValues(forKeys:[.fileSizeKey]).fileSize ?? 0) > 0 else {
                        throw ProjectFileError("SPZ 下载为空，请继续原任务。")
                    }
                    files[prefix+path] = file
                    results.append(.init(path:path,count:output.0))
                }
                job.results = results
                try persistJob(files:files)
                previewRevision[id,default:0] += 1
            } catch {
                credits.interrupted(token,error)
                guard !Task.isCancelled, storage === origin else { return }
                job.results = []
                job.terminal = error is AtlasPoseClient.TerminalError
                job.failure = error is URLError ? "网络中断，可继续原任务。" :
                    error is DecodingError ? "Atlas 响应格式异常，已保留任务。" : error.localizedDescription
                do { try persistJob() } catch { bannerError = error.localizedDescription }
            }
        }
    }

    func displaySplat(_ path: String?, in id: UUID) {
        do {
            try changeGeneration(id) { _, session in
                if let path {
                    guard var media = session.viewfinderMedia, media.splatPaths.contains(path),
                          sessionResource(path,for:session) != nil else { throw ProjectFileError("找不到所选 SPZ。") }
                    media.previousSplats = media.splatPaths.filter { $0 != path }
                    media.splat = path
                    session.viewfinderMedia = media
                }
                session.showSplat = path != nil
            }
        } catch { bannerError = error.localizedDescription }
    }
}

extension AppStore {
    func selectVideoPath(_ id: UUID, in session: UUID) {
        guard editingSession?.videoSelection != id else { return }
        do { try changeGeneration(session) { _,s in s.videoSelection = id } }
        catch { bannerError = error.localizedDescription }
    }

    func changePaths(_ session:UUID,_ label:String,_ change:(inout SessionRecord)->Void) throws {
        guard let before=editingSession, before.id==session else { throw CancellationError() }
        var proposed = before
        if before.sceneHierarchy != nil { proposed.videoPaths = sceneEdit(before).paths }
        change(&proposed)
        guard proposed != before else { return }
        if before.sceneHierarchy == nil || before.videos.map(\.geometry) == proposed.videos.map(\.geometry) {
            let next = proposed
            try changeGeneration(session) { _,s in
                s.videoPaths = next.videoPaths
                s.videoSelection = next.videoSelection
            }
            if let after=editingSession,before.videos.map(\.geometry) != after.videos.map(\.geometry) {
                history.record(before,after,label)
            }
            return
        }
        if changeScene(session,label,{ edit in
            let prior = edit.paths
            let removed = prior.filter { old in !proposed.videos.contains { $0.id == old.id } }
            if !removed.isEmpty && !edit.delete(removed.map { SceneHierarchy.pathID($0.id) }) { return false }
            for next in proposed.videos {
                let id = SceneHierarchy.pathID(next.id)
                guard let old = prior.first(where:{ $0.id == next.id }),
                      let index = edit.pathIndex(id) else { edit.paths.append(next); continue }
                if old == next { continue }
                if old.manual {
                    let retained = Set(next.keys.map(\.id))
                    guard old.keys.allSatisfy({ retained.contains($0.id) }) else { return false }
                }
                let pose = old.sceneOrigin
                let oldKeys = Dictionary(uniqueKeysWithValues:old.keys.map{ ($0.id,$0) })
                if old.parent != next.parent {
                    guard edit.transform(id,to:next.parent ?? pose) else { return false }
                }
                let scalarChanges = old.radius != next.radius || old.tilt != next.tilt ||
                    old.count != next.count || old.fov != next.fov || old.fps != next.fps || old.closed != next.closed
                if scalarChanges && edit.tree.protected(id) { return false }
                if next.keys.contains(where:{ oldKeys[$0.id] == nil }) && edit.tree.inheritedLock(id) { return false }
                for key in next.keys {
                    let keyID = SceneHierarchy.keyID(key.id)
                    if let previous = oldKeys[key.id], previous.pose != key.pose {
                        let world = old.mapScenePose(key.pose)
                        guard edit.transform(keyID,to:.init(position:world.position,quaternion:world.quaternion,scale:[1,1,1])) else { return false }
                    }
                    if let previous = oldKeys[key.id], previous.hidden != key.hidden {
                        edit.tree.toggle([keyID],hidden:key.hidden)
                    }
                }
                if old.hidden != next.hidden { edit.tree.toggle([id],hidden:next.hidden) }
                if old.name != next.name { edit.tree.change(id) { $0.name = next.name } }
                edit.paths[index] = next
                edit.tree.reconcile(frames:edit.frames,hidden:[],paths:edit.paths)
            }
            edit.tree.reconcile(frames:edit.frames,hidden:[],paths:edit.paths)
            edit.relocateCameras()
            return true
        }) {
            if let id = proposed.videoSelection { selectVideoPath(id,in:session) }
        }
    }

    func editVideo(_ session: UUID, _ change: (inout VideoPath) -> Void) {
        do {
            try changePaths(session,"编辑视频路径") { s in
                guard let id = s.activeVideo?.id, let i = s.videos.firstIndex(where: { $0.id == id }) else { return }
                let old=s.videos[i]
                change(&s.videoPaths![i])
                if let radius = old.radius, !old.keys.isEmpty, old.orbitCalibration == nil,
                   old.radius != s.videoPaths![i].radius || old.tilt != s.videoPaths![i].tilt {
                    s.videoPaths![i].orbitCalibration = .init(radius:radius,tilt:old.tilt)
                }
            }
        } catch { bannerError = error.localizedDescription }
    }

    func startVideo(_ snapshot:SessionRecord, cameras:[RenderCamera]) throws {
        guard let origin = storage, let live = editingSession, live.id == snapshot.id,
              live.activeVideo == snapshot.activeVideo, live.sceneHierarchy == snapshot.sceneHierarchy, live.viewfinderMedia == snapshot.viewfinderMedia,
              live.videoOptions == snapshot.videoOptions, live.scenePrompt == snapshot.scenePrompt, let rawPath = live.activeVideo, cameras.count == rawPath.count,
              let index = live.videos.firstIndex(where: { $0.id == rawPath.id }) else { throw CancellationError() }
        let path = live.scenePath(rawPath)
        let refs = try origin.enabled(live)
        if let issue = path.issue(refs.count) { throw ProjectFileError(issue) }
        let saved = live.viewfinderMedia?.caption?.text
        var options = live.videoOptions ?? VideoOptions()
        _ = try origin.validate(live,targets:cameras,frozen:refs,returnDepth:options.generateDepth)
        let take = VideoTake(fps:path.fps,cameras:cameras,references:refs,prompt:saved ?? live.scenePrompt,
                             enhance:saved == nil && options.enhance,seed:options.seed,returnDepth:options.generateDepth)
        try changeGeneration(live.id) { state,s in
            s.videoPaths![index].takes.append(take)
            if !options.locked { options.seed = options.seed == Int.max ? 0 : options.seed + 1 }
            s.videoOptions = options
        }
        resumeVideo(live.id,path.id,take.id)
    }

    func videoFrameAdded(_ session:SessionRecord, take:UUID, index:Int) -> Bool {
        let source = ReferenceFrames.Entry.VideoFrame(takeID:take,index:index)
        return sceneEdit(session).frames.contains { $0.videoFrame == source }
    }

    func addVideoFrame(_ session:UUID, take:UUID, index:Int) throws {
        guard transfer == nil, let storage, var doc = currentProject, let old = editingSession, old.id == session,
              let i = doc.sessions.firstIndex(where:{ $0.id == session }),
              let output = old.activeVideo?.output, output.id == take, output.done, output.hasDepth,
              output.outputCameras.indices.contains(index) else {
            throw ProjectFileError("请选中带有深度的成片帧。")
        }
        let source = ReferenceFrames.Entry.VideoFrame(takeID:take,index:index)
        var entries = try storage.sessionEntries(old)
        guard !entries.contains(where:{ $0.videoFrame == source }) else { return }
        let prefix = ProjectStorage.sessionPrefix(session)
        let image = try storage.resource(prefix+output.image(index))
        let depth = try storage.resource(prefix+output.depth(index))
        let camera = output.outputCameras[index]
        let ext = try SceneZIP.photo(image,camera.intrinsics)
        let tmp = try SceneZIP.folder()
        defer { try? fileManager.removeItem(at:tmp) }
        let raw = tmp.appendingPathComponent("depth.f32")
        let geometry = try AtlasPoseClient.convertDepth(depth,lens:camera.intrinsics,to:raw)
        let id = UUID(), path = "references/\(id.uuidString)/"
        let name = old.activeVideo?.name ?? "视频"
        let entry = ReferenceFrames.Entry(label:"\(name) · 帧 \(index+1)",sceneID:id,source:"generated",
            operationID:output.operation,videoFrame:source,image:path+"rgb."+ext,depth:path+"depth.f32",linear:path+"linear.exr",
            bounds:[0,0,0,geometry.radius],focusDistance:geometry.focus,camera:camera)
        entries.append(entry)
        var next = old
        var files = [prefix+entry.image:image,prefix+entry.depth:raw,prefix+path+"linear.exr":depth]
        try stageFrames(entries,session:&next,folder:tmp,files:&files)
        next.viewfinderMedia?.caption = old.viewfinderMedia?.caption
        doc.updatedAt = Date()
        next.updatedAt = doc.updatedAt
        doc.sessions[i] = next
        try storage.save(doc,files:files)
        history.record(old,next,"从成片加入空间参考")
        revealAddedPhoto = next.viewfinderMedia?.referenceFrames
        currentProject = doc
        previewRevision[session,default:0] += 1
    }


    func resumeVideo(_ id:UUID,_ path:UUID,_ token:UUID) {
        guard let origin = storage, generationTasks[token] == nil,
              let session = origin.document.sessions.first(where: { $0.id == id }),
              var take = session.videos.first(where: { $0.id == path })?.pending, take.id == token else { return }
        let price = take.price
        if take.operation == nil { credits.prepare(token,price,origin.document,session) }
        func persist(_ files:[String:URL] = [:]) throws {
            try Task.checkCancellation()
            var doc = origin.document
            guard storage === origin, let i = doc.sessions.firstIndex(where: { $0.id == id }),
                  let j = doc.sessions[i].videos.firstIndex(where: { $0.id == path }),
                  let k = doc.sessions[i].videos[j].takes.firstIndex(where: { $0.id == token }) else { throw CancellationError() }
            doc.sessions[i].videoPaths![j].takes[k] = take
            if take.done { doc.sessions[i].videoPaths![j].selected = token }
            doc.updatedAt = Date()
            doc.sessions[i].updatedAt = doc.updatedAt
            try origin.save(doc,files:files)
            currentProject = doc
        }
        generationTasks[token] = Task {
            defer { if storage === origin { generationTasks[token] = nil } }
            do {
                take.failure = nil
                try persist()
                let client = try poseClient()
                let prefix = ProjectStorage.sessionPrefix(id)
                if take.operation == nil {
                    if take.body == nil {
                        let inputs = try take.references.map { entry in
                            var camera = entry.camera
                            camera.extrinsics.coordinateSystem = "rub"
                            return AtlasPoseClient.Input(rgb:try origin.resource(prefix+entry.image),
                                depth:try origin.resource(prefix+(entry.linear ?? entry.depth)),camera:camera,convert:entry.linear == nil)
                        }
                        let context = try await client.contexts(inputs,caption:false)
                        let request = AtlasPoseClient.Request(prompt:take.prompt.trimmingCharacters(in:.whitespacesAndNewlines).isEmpty ? nil : take.prompt,
                            contextFrames:context,targetCameras:take.cameras,enhancePrompt:take.enhance,
                            returnDepth:take.hasDepth,modelParameters:["seed":take.seed])
                        take.body = try JSONEncoder().encode(request)
                        try persist()
                    }
                    guard let data = take.body, let request = try JSONSerialization.jsonObject(with:data) as? [String:Any] else { throw URLError(.badURL) }
                    try Task.checkCancellation()
                    credits.submit(token,price:price)
                    let op:AtlasPoseClient.Identifier = try await client.post("tasks:atlasGenerate",request,idempotency:token.uuidString)
                    take.operation = op.id
                    credits.accepted(token,op.id)
                    try persist()
                }
                guard let op = take.operation else { throw URLError(.badServerResponse) }
                let result = try await client.waitVideo(op)
                credits.success(token)
                guard result.frames.count == take.cameras.count else { throw ProjectFileError("返回帧数与路径不符，请重新读取结果。") }
                let tmp = try SceneZIP.folder()
                defer { try? FileManager.default.removeItem(at:tmp) }
                var files = [String:URL]()
                var cameras = [RenderCamera]()
                let returnDepth = take.hasDepth
                try await withThrowingTaskGroup(of:Void.self) { group in
                    for (i,frame) in result.frames.enumerated() {
                        let key = prefix+take.image(i), url = tmp.appendingPathComponent("\(i).png")
                        let target = take.cameras[i]
                        let camera = frame.camera ?? target
                        guard camera.isVideoResult(for:target) else {
                            throw ProjectFileError("第 \(i+1) 帧的相机尺寸或标定无效，已保留原任务。")
                        }
                        cameras.append(camera)
                        files[key] = url
                        group.addTask {
                            try await client.download(frame.imageAsset,to:url)
                            _ = try SceneZIP.photo(url,camera.intrinsics)
                        }
                        if returnDepth {
                            guard let depth = frame.depth else {
                                throw ProjectFileError("第 \(i+1) 帧缺少深度，已保留原任务。")
                            }
                            let depthURL = tmp.appendingPathComponent("\(i).exr")
                            files[prefix+take.depth(i)] = depthURL
                            group.addTask {
                                try await client.download(depth.depthAsset,to:depthURL)
                                _ = try AtlasPoseClient.convertDepth(depthURL,lens:camera.intrinsics,to:nil,allowEmpty:true)
                            }
                        }
                    }
                    try await group.waitForAll()
                }
                take.resultCameras = cameras == take.cameras ? nil : cameras
                take.promptUsed = result.promptUsed
                take.done = true
                take.body = nil
                try persist(files)
            } catch {
                credits.interrupted(token,error)
                guard !Task.isCancelled, storage === origin else { return }
                take.done = false
                take.terminal = error is AtlasPoseClient.TerminalError
                take.failure = error.localizedDescription
                do { try persist() } catch { bannerError = error.localizedDescription }
            }
        }
    }
}
extension AppStore {
    struct SceneEdit {
        var tree: SceneHierarchy
        var frames: [ReferenceFrames.Entry]
        var paths: [VideoPath]
        var photoOrder: [Int] { tree.photoOrder(frames) }

        func frameIndex(_ id: String) -> Int? {
            frames.firstIndex { SceneHierarchy.photoID($0) == id }
        }

        func pathIndex(_ id: String?) -> Int? {
            paths.firstIndex { SceneHierarchy.pathID($0.id) == id }
        }

        func camera(_ id: String) -> (VideoPath.Key, VideoPath?)? {
            for p in paths where p.manual {
                if let key = p.keys.first(where:{ SceneHierarchy.keyID($0.id) == id }) { return (key,p) }
            }
            return tree.node(id)?.camera.map { ($0,nil) }
        }

        mutating func relocateCameras() {
            var cameras = [String:(VideoPath.Key,VideoPath?)]()
            for path in paths where path.manual {
                for key in path.keys { cameras[SceneHierarchy.keyID(key.id)] = (key,path) }
            }
            for node in tree.nodes {
                if let key = node.camera { cameras[node.id] = (key,nil) }
            }
            for i in paths.indices where paths[i].manual { paths[i].keys.removeAll() }
            for row in tree.rows() where row.node.kind == .camera {
                guard let (stored,from) = cameras[row.id] else { continue }
                var key = stored
                let dest = pathIndex(row.node.parent).flatMap { paths[$0].manual ? $0 : nil }
                let to = dest.map { paths[$0] }
                if from?.id != to?.id {
                    let world = from?.mapScenePose(key.pose) ?? key.pose
                    key.pose = to?.mapScenePose(world,inverse:true) ?? world
                }
                key.hidden = row.node.hidden
                if let dest {
                    paths[dest].keys.append(key)
                    tree.change(row.id) { $0.camera = nil }
                } else {
                    tree.change(row.id) {
                        $0.camera = key
                        if let from, $0.fov == nil { $0.fov = from.fov }
                    }
                }
            }
        }

        mutating func move(_ ids: [String], to drop: SceneHierarchy.Drop) -> Bool {
            let movesCamera = tree.roots(ids).contains { tree.node($0)?.kind == .camera }
            guard tree.move(ids,to:drop) else { return false }
            if movesCamera { relocateCameras() }
            return true
        }

        mutating func transformHandles(_ changes: [SceneHierarchy.HandleEdit]) -> Bool {
            let ids = changes.map(\.id)
            guard !ids.isEmpty, Set(ids).count == ids.count, tree.roots(ids) == ids else { return false }
            for change in changes {
                // An untouched folder has no authored origin. Adopt the on-screen
                // pivot only on the first successful drag, keeping reparenting inert.
                if let origin = change.origin, let row = tree.node(change.id),
                   row.kind == .group, row.groupTransform == nil {
                    let initial = VideoPath.Transform(position:origin,quaternion:[0,0,0,1],scale:[1,1,1])
                    guard initial.valid else { return false }
                    tree.change(change.id) { $0.groupTransform = initial }
                }
                guard transform(change.id,to:change.transform) else { return false }
            }
            return true
        }

        mutating func transform(_ id: String, to target: VideoPath.Transform) -> Bool {
            guard target.valid, !tree.protected(id), let node = tree.node(id) else { return false }
            let original: VideoPath.Transform
            switch node.kind {
            case .group: original = node.groupTransform ?? .identity
            case .photo:
                guard let i = frameIndex(id) else { return false }
                let pose = frames[i].camera.extrinsics
                original = .init(position:pose.position,quaternion:pose.quaternion,scale:frames[i].sceneScale ?? [1,1,1])
            case .path:
                guard let i = pathIndex(id) else { return false }
                original = paths[i].parent ?? paths[i].sceneOrigin
            case .camera:
                guard let (key,path) = camera(id) else { return false }
                let pose = path?.mapScenePose(key.pose) ?? key.pose
                original = .init(position:pose.position,quaternion:pose.quaternion,scale:[1,1,1])
            }
            let delta = target.matrix * original.matrix.inverse
            let affected = tree.subtree(id)
            let before = self
            for member in affected {
                guard let row = tree.node(member) else { continue }
                switch row.kind {
                case .group:
                    guard member == id || row.groupTransform != nil else { continue }
                    let next = member == id ? target : .init(delta * (row.groupTransform ?? .identity).matrix)
                    tree.change(member) { $0.groupTransform = next }
                case .photo:
                    guard let i = frameIndex(member) else { continue }
                    let p = frames[i].camera.extrinsics
                    let next = member == id ? target : .init(delta * VideoPath.Transform(position:p.position,quaternion:p.quaternion,scale:frames[i].sceneScale ?? [1,1,1]).matrix)
                    frames[i].camera.extrinsics = .init(position:next.position,quaternion:next.quaternion,coordinateSystem:p.coordinateSystem)
                    frames[i].sceneScale = next.scale.allSatisfy { abs($0-1) < 1e-10 } ? nil : next.scale
                case .path:
                    guard let i = pathIndex(member) else { continue }
                    paths[i].parent = member == id ? target : .init(delta * (paths[i].parent ?? paths[i].sceneOrigin).matrix)
                case .camera:
                    if member != id, let parent = row.parent, before.pathIndex(parent).map({ before.paths[$0].manual }) == true { continue }
                    guard let (stored,owner) = before.camera(member) else { continue }
                    var key = stored
                    let world = owner?.mapScenePose(key.pose) ?? key.pose
                    let result = VideoPath.scenePose(world,through:delta)
                    key.pose = owner?.mapScenePose(result,inverse:true) ?? result
                    if let owner, let i = paths.firstIndex(where: { $0.id == owner.id }),
                       let j = paths[i].keys.firstIndex(where: { $0.id == key.id }) {
                        paths[i].keys[j] = key
                    } else {
                        tree.change(member) { $0.camera = key }
                    }
                }
            }
            return true
        }

        struct Clip {
            let nodes: [SceneHierarchy.Node]
            let frames: [String:ReferenceFrames.Entry]
            let paths: [String:VideoPath]
        }

        func clip(_ ids: [String], toRoot: Bool) -> [Clip] {
            tree.roots(ids).compactMap { id in
                let set = Set(tree.subtree(id))
                var nodes = tree.rows().map(\.node).filter { set.contains($0.id) }
                guard !nodes.isEmpty else { return nil }
                if toRoot { nodes[0].parent = nil }
                if toRoot, nodes[0].kind == .camera, let (stored,owner) = camera(id) {
                    var key = stored
                    key.pose = owner?.mapScenePose(key.pose) ?? key.pose
                    nodes[0].camera = key
                    nodes[0].fov = owner?.fov ?? nodes[0].fov
                }
                let photos = Dictionary(uniqueKeysWithValues:frames.filter { set.contains(SceneHierarchy.photoID($0)) }.map { (SceneHierarchy.photoID($0),$0) })
                let videos = Dictionary(uniqueKeysWithValues:paths.filter { set.contains(SceneHierarchy.pathID($0.id)) }.map { (SceneHierarchy.pathID($0.id),$0.geometry) })
                return .init(nodes:nodes,frames:photos,paths:videos)
            }
        }

        mutating func paste(_ clips: [Clip], duplicate: Bool) -> [String] {
            var added = [String]()
            for clip in clips {
                guard let root = clip.nodes.first else { continue }
                if tree.inheritedLock(root.parent ?? "") { continue }
                let ids = Dictionary(uniqueKeysWithValues:clip.nodes.map { ($0.id,UUID()) })
                func newID(_ node: SceneHierarchy.Node) -> String {
                    let prefix = node.id.split(separator:":",maxSplits:1)[0]
                    return prefix + ":" + ids[node.id]!.uuidString
                }
                let newIDs = Dictionary(uniqueKeysWithValues:clip.nodes.map { ($0.id,newID($0)) })
                var rows = [SceneHierarchy.Node]()
                for source in clip.nodes {
                    let id = newIDs[source.id]!
                    var node = SceneHierarchy.Node(id:id,kind:source.kind,parent:source.parent.map { newIDs[$0] ?? $0 },
                        name:source.name,hidden:source.hidden,locked:source.locked,groupTransform:source.groupTransform,camera:source.camera,fov:source.fov)
                    if var frame = clip.frames[source.id] {
                        frame.sceneID = ids[source.id]
                        frames.append(frame)
                    }
                    if var path = clip.paths[source.id] {
                        path.id = ids[source.id]!
                        path.keys = !path.manual ? path.keys.map { original in
                            var key = original
                            key.id = UUID()
                            return key
                        } : path.keys.compactMap { key in
                            guard let id = ids[SceneHierarchy.keyID(key.id)] else { return nil }
                            var result = key
                            result.id = id
                            return result
                        }
                        paths.append(path)
                    }
                    if node.camera != nil { node.camera?.id = ids[source.id]! }
                    // A duplicate of an individual attached camera keeps its original local pose.
                    if duplicate && source.id == root.id && source.kind == .camera,
                       let (stored,owner) = camera(source.id), let owner, let i = pathIndex(SceneHierarchy.pathID(owner.id)) {
                        var key = stored
                        key.id = ids[source.id]!
                        paths[i].keys.append(key)
                    }
                    rows.append(node)
                }
                let insertion = duplicate ? tree.nodes.firstIndex { $0.id == root.id }.map { $0 + 1 } : nil
                tree.nodes.insert(contentsOf:rows,at:insertion ?? tree.nodes.endIndex)
                added.append(newIDs[root.id]!)
            }
            relocateCameras()
            return added
        }

        mutating func delete(_ ids: [String]) -> Bool {
            let roots = tree.roots(ids)
            guard !roots.isEmpty,!roots.contains(where:tree.protected) else { return false }
            let gone = Set(roots.flatMap(tree.subtree))
            frames.removeAll { gone.contains(SceneHierarchy.photoID($0)) }
            paths.removeAll { gone.contains(SceneHierarchy.pathID($0.id)) }
            tree.remove(roots)
            relocateCameras()
            return true
        }

        mutating func applyVisibility(to session: inout SessionRecord) {
            session.viewfinderMedia?.hiddenFrames = tree.projectHiddenFrames(frames)
            session.sceneHierarchy = tree
            let nodes = Dictionary(tree.nodes.map { ($0.id,$0) },uniquingKeysWith:{ first,_ in first })
            for i in paths.indices {
                let row = nodes[SceneHierarchy.pathID(paths[i].id)]
                paths[i].hidden = row?.hidden ?? false
                paths[i].name = row?.name ?? paths[i].name
                if paths[i].manual {
                    for j in paths[i].keys.indices {
                        if let row = nodes[SceneHierarchy.keyID(paths[i].keys[j].id)] { paths[i].keys[j].hidden = row.hidden }
                    }
                }
            }
            session.videoPaths = paths
            if let selected = session.videoSelection, !paths.contains(where:{ $0.id == selected }) {
                session.videoSelection = paths.first?.id
            }
        }
    }

    func sceneEdit(_ session: SessionRecord) -> SceneEdit {
        if let cached = cachedSceneEdit, cached.owner === storage, cached.session == session { return cached.edit }
        var entries = [ReferenceFrames.Entry]()
        let key = session.viewfinderMedia?.referenceFrames
        if let storage {
            if let cached = cachedSceneEntries, cached.owner === storage, cached.key == key {
                entries = cached.entries
            } else if let loaded = try? storage.sessionEntries(session) {
                entries = SceneHierarchy.identifyDuplicates(loaded)
                cachedSceneEntries = (storage,key,entries)
            }
        }
        var hierarchy = session.sceneHierarchy ?? SceneHierarchy()
        let paths = session.videos.map(hierarchy.preservingOrbitSamples)
        hierarchy.reconcile(frames:entries,hidden:session.viewfinderMedia?.hiddenFrames ?? [],paths:paths)
        let edit = SceneEdit(tree:hierarchy,frames:entries,paths:paths)
        if let storage { cachedSceneEdit = (session,storage,edit) }
        return edit
    }

    static func syncSceneFrames(_ session: inout SessionRecord, entries: [ReferenceFrames.Entry]) {
        guard var tree = session.sceneHierarchy else { return }
        let identified = SceneHierarchy.identifyDuplicates(entries)
        session.videoPaths = session.videoPaths?.map(tree.preservingOrbitSamples)
        tree.reconcile(frames:identified,hidden:[],paths:session.videos)
        session.viewfinderMedia?.hiddenFrames = tree.projectHiddenFrames(identified)
        session.sceneHierarchy = tree
    }

    @discardableResult
    func changeScene(_ expected: UUID, _ label: String, _ mutate: (inout SceneEdit) -> Bool) -> Bool {
        guard transfer == nil, let storage, var doc = currentProject, let old = editingSession, old.id == expected,
              let i = doc.sessions.firstIndex(where: { $0.id == expected }) else { return false }
        do {
            let starting = sceneEdit(old)
            guard !starting.frames.isEmpty || old.viewfinderMedia?.referenceFrames == nil else {
                throw ProjectFileError("无法读取参考机位清单。")
            }
            var edit = starting
            guard mutate(&edit) else { return false }
            var next = old
            let priorNames = Dictionary(starting.tree.nodes.filter { $0.kind == .photo }.map { ($0.id,$0.name) },
                                        uniquingKeysWith:{ first,_ in first })
            var renamedPhotos = [String:String]()
            for j in edit.frames.indices {
                let id = SceneHierarchy.photoID(edit.frames[j])
                if let prior = priorNames[id], let name = edit.tree.node(id)?.name, name != prior {
                    renamedPhotos[id] = prior
                    edit.frames[j].label = name
                }
            }
            let changedFrames = starting.frames != edit.frames
            guard changedFrames || starting.tree != edit.tree || starting.paths != edit.paths else { return false }

            // Patch labels and camera data in place. Membership changes use a new manifest.
            var frameEdits = [ReferenceFrames.Edit]()
            if changedFrames, starting.frames.count == edit.frames.count {
                for j in edit.frames.indices where starting.frames[j] != edit.frames[j] {
                    var copy = starting.frames[j]
                    let frame = edit.frames[j], pose = frame.camera.extrinsics
                    let changesPose = copy.camera.extrinsics != pose || copy.sceneScale != frame.sceneScale
                    let label = copy.label != frame.label ? frame.label : nil
                    copy.label = frame.label
                    copy.camera.extrinsics = pose
                    copy.sceneScale = frame.sceneScale
                    guard copy == frame else { frameEdits.removeAll(); break }
                    frameEdits.append(.init(index:j,position:changesPose ? pose.position : nil,
                                            quaternion:changesPose ? pose.quaternion : nil,label:label))
                }
            }
            let changedGeometry = changedFrames && (frameEdits.isEmpty || frameEdits.contains { $0.position != nil })
            var treeWithPriorNames = edit.tree
            for (id,name) in renamedPhotos { treeWithPriorNames.change(id) { $0.name = name } }
            if !renamedPhotos.isEmpty && !changedGeometry && treeWithPriorNames == starting.tree && edit.paths == starting.paths {
                next.sceneHierarchy = edit.tree
            } else {
                edit.applyVisibility(to:&next)
            }
            let filesRoot: URL? = try changedGeometry && (frameEdits.isEmpty || edit.frames.contains { $0.sceneScale != nil }) ? SceneZIP.folder() : nil
            defer { if let filesRoot { try? fileManager.removeItem(at:filesRoot) } }
            var files = [String:URL]()
            if let filesRoot {
                let prefix = ProjectStorage.sessionPrefix(old.id)
                let directory = ((old.viewfinderMedia?.referenceFrames ?? "") as NSString).deletingLastPathComponent
                let base = directory.isEmpty || frameEdits.isEmpty ? "" : directory + "/"
                for j in edit.frames.indices {
                    guard let scale = edit.frames[j].sceneScale,
                          frameEdits.isEmpty || frameEdits.contains(where:{ $0.index == j && $0.position != nil }) else { continue }
                    var frame = edit.frames[j]
                    let k = frame.camera.intrinsics
                    let relative = "references/" + UUID().uuidString + "/scene-depth.f32"
                    let result = filesRoot.appendingPathComponent(UUID().uuidString + ".f32")
                    let original = try storage.resource(prefix + frame.depth)
                    try LinearDepth.scaleRaw(original,k,by:scale[2],to:result)
                    files[prefix+base+relative] = result
                    frame.depth = base+relative
                    frame.sceneScale = nil
                    frame.linear = nil
                    frame.camera.intrinsics = .init(width:k.width,height:k.height,fx:k.fx*scale[2]/scale[0],
                                                   fy:k.fy*scale[2]/scale[1],cx:k.cx,cy:k.cy)
                    frame.bounds = zip(frame.bounds.prefix(3),scale).map(*) + [frame.bounds[3] * scale.max()!]
                    frame.focusDistance *= scale[2]
                    edit.frames[j] = frame
                    if let n = frameEdits.firstIndex(where:{ $0.index == j }) {
                        frame.depth = relative
                        frameEdits[n].calibration = .init(frame)
                    }
                }
            }
            if let filesRoot, frameEdits.isEmpty {
                let before = starting.frames.map(SceneHierarchy.photoID)
                let after = edit.frames.map(SceneHierarchy.photoID)
                func remap(_ index: Int) -> Int? {
                    guard before.indices.contains(index) else { return nil }
                    return after.firstIndex(of:before[index])
                }
                if let index = next.cameraState?.frameIndex { next.cameraState?.frameIndex = remap(index) ?? -1 }
                let selected = next.cameraState?.selectedFrames?.compactMap(remap)
                next.cameraState?.selectedFrames = selected
                try stageFrames(edit.frames,session:&next,folder:filesRoot,files:&files)
            }
            let visibilityChanged = Set(old.viewfinderMedia?.hiddenFrames ?? []) != Set(next.viewfinderMedia?.hiddenFrames ?? [])
            let archivedHidden = Set(next.archivedViewfinderMedia?.hiddenFrames ?? [])
            let archivedVisibilityChanged = archivedHidden != Set(old.archivedViewfinderMedia?.hiddenFrames ?? [])
            if let caption = old.viewfinderMedia?.caption, changedGeometry || archivedVisibilityChanged {
                let baseline = try old.jobs.captionInputs ?? storage.importedIDs(old,includingSoloOverrides:false)
                var state = old.jobs
                state.captionInputs = baseline
                next.generation = state
                let visible = edit.frames.enumerated().filter { !archivedHidden.contains($0.offset) }.map(\.element)
                let ids = ProjectStorage.importedIDs(next,entries:visible)
                let stale = Set(ids) != Set(baseline) || (old.jobs.captionInputs == nil && caption.stale)
                next.viewfinderMedia?.caption = .init(text:caption.text,stale:stale)
            }
            guard old != next || !frameEdits.isEmpty else { return false }
            doc.updatedAt = Date()
            next.updatedAt = doc.updatedAt
            doc.sessions[i] = next
            if frameEdits.isEmpty {
                try storage.save(doc,files:files)
                history.record(old,next,label)
            } else {
                let prior = try storage.editFrames(frameEdits,in:old,saving:doc,files:files)
                invalidateSceneFrames(frameEdits,in:old,storage:storage)
                history.record(old,next,label,frames:(prior,frameEdits))
                let geometry = frameEdits.filter { $0.position != nil }
                if !geometry.isEmpty { replayFrames?(geometry) }
            }
            currentProject = doc
            if changedGeometry || visibilityChanged {
                previewRevision[old.id,default:0] += 1
            }
            return true
        } catch {
            bannerError = error.localizedDescription
            return false
        }
    }
}

extension AppStore {
    func textImagesAreRunning(_ id: UUID) -> Bool {
        guard let storage else { return false }
        return textImageTasks[storage.location.appendingPathComponent(id.uuidString)] != nil
    }

    func beginTextImages(_ raw: String, format: WorkFormat, count: Int, for id: UUID) throws {
        guard let session = editingSession, session.id == id, session.usesStartPage,
              session.workFormat.map({ $0 == format }) ?? true, transfer == nil,
              !poseIsRunning(id), !textImagesAreRunning(id) else { throw CancellationError() }
        let prompt = raw.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !prompt.isEmpty else { throw StartInputError.emptyDescription }
        guard TextImageStart.Request.counts.contains(count) else { throw ProjectFileError("请选择 1、2 或 4 张候选图。") }

        var history = session.viewfinderStart?.textImages ?? TextImageStart()
        guard history.pending == nil else { throw ProjectFileError("请继续当前的起始图任务。") }
        let version = TextImageStart.Version(id: UUID(), request: .init(prompt: prompt, format: format, count: count))
        history.versions.append(version)
        history.accepted = nil
        try saveStart(.init(kind: .text, prompt: prompt, textImages: history), for: id)
        resumeTextImages(id)
    }

    func resumeTextImages(_ id: UUID) {
        guard let origin = storage, let session = editingSession, session.id == id,
              let version = session.viewfinderStart?.textImages?.pending,
              session.usesStartPage, session.viewfinderStart?.poseJob == nil,
              !poseIsRunning(id), !textImagesAreRunning(id),
              TextImageStart.Request.counts.contains(version.request.count),
              let price = CreditPrice.quote(.image, count: version.request.count, output: .rgb) else { return }

        let token = origin.location.appendingPathComponent(id.uuidString)
        let projectID = origin.document.id
        let attempt = version.id
        let retry = session.viewfinderStart?.textImages?.versions.dropLast().last
        credits.prepare(attempt, price, origin.document, session, retry: retry?.terminal == true && retry?.request == version.request ? retry?.id : nil)
        textImageTasks[token] = Task {
            defer { textImageTasks[token] = nil }
            var job = version

            @MainActor func save(_ files: [String: URL] = [:]) throws {
                try Task.checkCancellation()
                let target = storage?.location == origin.location ? storage! : origin
                guard target.document.id == projectID else { throw CancellationError() }
                try updateTextImages(in: target, sessionID: id, files: files) { history in
                    guard let index = history.versions.firstIndex(where: { $0.id == attempt }),
                          history.versions[index].pending else { throw CancellationError() }
                    history.versions[index] = job
                    if job.candidates != nil && history.accepted == nil {
                        history.selected = .init(version: attempt, index: 0)
                    }
                }
            }

            do {
                job.failure = nil
                let ledgerOperation = credits.records[attempt]?.operation
                job.operationID = job.operationID ?? ledgerOperation
                try save()
                let client = try poseClient()
                var initial: AtlasPoseClient.TextImageOperation?
                if job.operationID == nil {
                    try Task.checkCancellation()
                    credits.submit(attempt, price: price)
                    initial = try await client.submitTextImages(job.request, id: attempt)
                    job.operationID = initial?.id
                    credits.accepted(attempt, job.operationID)
                    try save()
                } else {
                    credits.accepted(attempt, job.operationID)
                }
                guard let operation = job.operationID, !operation.isEmpty else {
                    throw ProjectFileError("缺少起始图的云端操作编号。")
                }

                typealias ImageAsset = AtlasPoseClient.TextImageOperation.Result.Frame.ImageAsset
                let candidates: [TextImageStart.Candidate]
                let assets: [ImageAsset]
                if let resolved = job.resolvedCandidates {
                    credits.success(attempt)
                    candidates = resolved
                    assets = resolved.map { .init(assetId: $0.assetID, base64: nil) }
                } else {
                    let result = try await client.waitTextImages(operation, initial: initial)
                    credits.success(attempt)
                    guard result.frames.count == job.request.count,
                          result.aspectRatio == nil || result.aspectRatio == job.request.format.rawValue else {
                        throw ProjectFileError("起始图张数或画幅与请求不符，已保留原任务。")
                    }
                    let prefix = "imports/text-images/\(attempt.uuidString)/"
                    let prompts = result.promptsUsed ?? []
                    job.promptUsed = result.promptUsed
                    assets = result.frames.map(\.imageAsset)
                    candidates = assets.enumerated().map { index, asset in
                        let prompt = prompts.indices.contains(index) ? prompts[index] : index == 0 ? result.promptUsed : nil
                        return .init(original: prefix + "\(index + 1).png", assetID: asset.assetId, promptUsed: prompt)
                    }
                    if assets.allSatisfy({ $0.assetId?.isEmpty == false }) {
                        // Asset IDs outlive the operation and its signed file URLs.
                        job.resolvedCandidates = candidates
                        try save()
                    }
                }

                let folder = try SceneZIP.folder()
                defer { try? fileManager.removeItem(at: folder) }
                let destinations = candidates.map { folder.appendingPathComponent(($0.original as NSString).lastPathComponent) }
                try await withThrowingTaskGroup(of: Void.self) { group in
                    for (asset, file) in zip(assets, destinations) {
                        group.addTask { try await client.downloadTextImage(asset, to: file) }
                    }
                    try await group.waitForAll()
                }
                let prefix = ProjectStorage.sessionPrefix(id)
                let files = Dictionary(uniqueKeysWithValues: zip(candidates.map { prefix + $0.original }, destinations))
                job.candidates = candidates
                let resolved = job.resolvedCandidates
                job.resolvedCandidates = nil
                do { try save(files) }
                catch { job.resolvedCandidates = resolved; throw error }
            } catch {
                credits.interrupted(attempt, error)
                guard !Task.isCancelled, !(error is CancellationError) else { return }
                job.candidates = nil
                job.terminal = error is AtlasPoseClient.TerminalError || error is AtlasPoseClient.Rejected
                job.failure = error is URLError ? "网络连接中断，可以继续原起始图任务。" : error.localizedDescription
                do { try save() }
                catch is CancellationError { return }
                catch { bannerError = "保存起始图任务状态失败：\(error.localizedDescription)" }
            }
        }
    }

    func pauseTextImages(_ id: UUID) throws {
        guard let storage, let session = editingSession, session.id == id else { throw CancellationError() }
        let token = storage.location.appendingPathComponent(id.uuidString)
        guard let task = textImageTasks[token] else { return }
        try updateTextImages(in: storage, sessionID: id) { history in
            guard let index = history.versions.lastIndex(where: \.pending) else { throw CancellationError() }
            history.versions[index].failure = "已暂停等待，可以继续原起始图任务。"
        }
        task.cancel()
    }

    func cancelTextImages(_ id: UUID) throws {
        guard let storage, let session = editingSession, session.id == id,
              let job = session.viewfinderStart?.textImages?.pending else { throw CancellationError() }

        try updateTextImages(in: storage, sessionID: id) { history in
            guard let index = history.versions.firstIndex(where: { $0.id == job.id }),
                  history.versions[index].pending else { throw CancellationError() }
            history.versions[index].terminal = true
            history.versions[index].failure = "已取消本轮。"
        }
        textImageTasks[storage.location.appendingPathComponent(id.uuidString)]?.cancel()
        interruptTextImages(job, sessionID: id, origin: storage)
    }

    private func interruptTextImages(_ job: TextImageStart.Version, sessionID: UUID, origin: ProjectStorage) {
        let operation = job.operationID ?? credits.records[job.id]?.operation
        credits.interrupted(job.id)
        guard let operation, credits.records[job.id]?.state != .success else { return }
        Task {
            do { try await poseClient().cancel(operation, requestID: job.id) }
            catch {
                if storage === origin, editingSession?.id == sessionID {
                    bannerError = "本轮已关闭。云端取消未确认，请在 Atlas 查看任务状态。"
                }
            }
        }
    }

    func selectTextImage(_ selection: TextImageStart.Selection, for id: UUID) throws {
        guard let storage, let session = editingSession, session.id == id, session.usesStartPage,
              !poseIsRunning(id), session.viewfinderStart?.textImages?.accepted == nil,
              session.viewfinderStart?.textImages?.pending == nil else { throw CancellationError() }
        try updateTextImages(in: storage, sessionID: id) { history in
            guard history.candidate(selection) != nil else { throw CancellationError() }
            history.selected = selection
        }
    }

    func textImageSource(_ selection: TextImageStart.Selection, for id: UUID) throws -> (URL, String, WorkFormat) {
        guard let storage, let session = editingSession, session.id == id, session.usesStartPage,
              !poseIsRunning(id), session.viewfinderStart?.textImages?.accepted == nil,
              session.viewfinderStart?.textImages?.pending == nil,
              let (version, candidate) = session.viewfinderStart?.textImages?.candidate(selection) else {
            throw CancellationError()
        }
        let url = try storage.resource(ProjectStorage.sessionPrefix(id) + candidate.original)
        let words = version.request.prompt.split(whereSeparator: \.isWhitespace).prefix(6)
        let label = String(words.joined(separator: " ").prefix(80)) + ".png"
        return (url, label, version.request.format)
    }

    private func updateTextImages(in target: ProjectStorage, sessionID: UUID, files: [String: URL] = [:],
                                  _ edit: (inout TextImageStart) throws -> Void) throws {
        var doc = target.document
        guard let i = doc.sessions.firstIndex(where: { $0.id == sessionID }),
              var history = doc.sessions[i].viewfinderStart?.textImages else { throw CancellationError() }
        try edit(&history)
        doc.sessions[i].viewfinderStart?.textImages = history
        doc.updatedAt = Date()
        doc.sessions[i].updatedAt = doc.updatedAt
        try target.save(doc, files: files)
        if target === storage { currentProject = doc }
    }
}

extension AppStore {
    func previewSavedMultiPhotos(_ id: UUID) async throws -> MultiPhotoPreview {
        guard let storage, let session = editingSession, session.id == id,
              let start = session.viewfinderStart, start.kind == .multiImage, start.multiJob == nil else {
            throw CancellationError()
        }
        let root = ProjectStorage.sessionPrefix(id)
        let urls = try start.photos.map { try storage.resource(root + $0) }
        return try await Self.previewMultiPhotos(urls, archivedPaths: start.photos)
    }

    static func previewMultiPhotos(_ urls: [URL], archivedPaths: [String]? = nil) async throws -> MultiPhotoPreview {
        let worker = Task.detached(priority: .userInitiated) {
            let folder = try SceneZIP.folder()
            do { return try MultiPhotoPreview(urls: urls, folder: folder, archivedPaths: archivedPaths) }
            catch { try? FileManager.default.removeItem(at: folder); throw error }
        }
        return try await withTaskCancellationHandler {
            try await worker.value
        } onCancel: { worker.cancel() }
    }

    func confirmMultiPhoto(_ preview: MultiPhotoPreview, format: WorkFormat, positions: [CGPoint], for id: UUID,
                           anchor: PhotoAnchor? = nil) async throws {
        guard MultiPhotoPreview.count.contains(preview.items.count), positions.count == preview.items.count,
              positions.allSatisfy({ (0...1).contains($0.x) && (0...1).contains($0.y) }) else {
            throw ProjectFileError("请检查所选照片及其裁切范围。")
        }
        guard let origin = storage, let before = editingSession, before.id == id,
              before.workFormat.map({ $0 == format }) ?? true, !before.hasPendingPhoto,
              !poseIsRunning(id), transfer == nil else { throw CancellationError() }
        let appending = before.hasPhotoStrip
        if appending {
            guard preview.archivedPaths == nil, let anchor, anchor.x.isFinite, anchor.z.isFinite, anchor.yaw.isFinite else {
                throw ProjectFileError("无法读取这批照片的当前取景机位。")
            }
            try validateIntake(before, format: format, in: origin)
        } else {
            guard before.usesStartPage, before.viewfinderStart?.multiJob == nil,
                  preview.archivedPaths.map({ $0 == before.viewfinderStart?.photos }) ?? true else {
                throw CancellationError()
            }
        }
        let folder = try SceneZIP.folder()
        defer { try? fileManager.removeItem(at: folder) }
        let root = ProjectStorage.sessionPrefix(id)
        let batch = "imports/\(UUID().uuidString)/"
        let worker = Task.detached(priority: .userInitiated) {
            var inputs = [MultiPoseJob.Input]()
            var files = [String: URL]()
            for (index, item) in preview.items.enumerated() {
                try Task.checkCancellation()
                let crop = "crop-\(index + 1).png"
                let target = folder.appendingPathComponent(crop)
                let photo = try SinglePhoto(url: item.file)
                try photo.render(format, position: positions[index], to: target)
                let original: String
                if let archived = preview.archivedPaths {
                    original = archived[index]
                } else {
                    let stem = (item.name as NSString).deletingPathExtension
                    let allowed = CharacterSet.controlCharacters.union(CharacterSet(charactersIn: "/:\\"))
                    let safeStem = stem.components(separatedBy: allowed).joined(separator: "-").prefix(48)
                    original = batch + "\(index + 1)-\(safeStem).\(item.fileExtension)"
                    files[root + original] = item.file
                }
                files[root + batch + crop] = target
                inputs.append(.init(id: UUID(), label: item.name, original: original, crop: batch + crop, position: positions[index]))
            }
            return (inputs, files)
        }
        let (inputs, files) = try await withTaskCancellationHandler {
            try await worker.value
        } onCancel: { worker.cancel() }
        try Task.checkCancellation()
        guard storage === origin, let live = editingSession, live.id == id, !live.hasPendingPhoto,
              live.workFormat.map({ $0 == format }) ?? true, !poseIsRunning(id), transfer == nil else {
            throw CancellationError()
        }
        if appending {
            guard live.hasPhotoStrip, var doc = currentProject,
                  let i = doc.sessions.firstIndex(where: { $0.id == id }) else { throw CancellationError() }
            try validateIntake(live, format: format, in: origin)
            doc.sessions[i].pendingMultiPhoto = .init(inputs: inputs, anchor: anchor)
            doc.sessions[i].workFormat = format
            doc.updatedAt = Date()
            doc.sessions[i].updatedAt = doc.updatedAt
            try origin.save(doc, files: files)
            currentProject = doc
        } else {
            guard live.viewfinderStart == before.viewfinderStart else { throw CancellationError() }
            let start = ViewfinderStart(kind: .multiImage, photos: inputs.map(\.original), multiJob: .init(inputs: inputs))
            try saveStart(start, for: id, format: format, stagedFiles: files)
        }
        continueMultiImage(id)
    }

    func multiImageCaptionCost(_ session: SessionRecord) -> Int {
        session.needsAutoCaption ? CreditPrice.caption(true).total : 0
    }

    private func resumeMultiImageCaption(_ id: UUID) {
        guard let session = currentProject?.sessions.first(where: { $0.id == id }),
              let pose = session.viewfinderStart?.multiJob, let caption = session.jobs.caption,
              caption.id == pose.captionID || caption.multiIntakeCaption == true,
              caption.failure == nil, !caption.terminal else { return }
        runJob(id, caption: true, group: credits.records[pose.requestID]?.group ?? pose.requestID)
    }

    func cancelMultiImage(_ id: UUID) {
        guard let storage, var doc = currentProject, let session = editingSession, session.id == id,
              let job = session.pendingMultiPhoto ?? (session.usesStartPage ? session.viewfinderStart?.multiJob : nil),
              let index = doc.sessions.firstIndex(where: { $0.id == id }) else { return }
        let appending = session.pendingMultiPhoto != nil
        var next = session
        let caption: Job?
        if appending {
            caption = nil
            next.pendingMultiPhoto = nil
            if next.viewfinderMedia?.emptyContext == true && next.jobs.count == 0 { next.workFormat = nil }
        } else {
            caption = session.jobs.caption?.multiIntakeCaption == true ? session.jobs.caption : nil
            next.viewfinderStart?.multiJob = nil
            next.workFormat = nil
            if job.captionID != nil {
                next.viewfinderMedia?.caption = nil
                next.generation?.initialCaption = false
                next.generation?.captionInputs = nil
                next.generation?.caption = nil
            }
        }
        doc.updatedAt = Date()
        next.updatedAt = doc.updatedAt
        doc.sessions[index] = next
        guard persist(doc) else { return }
        credits.interrupted(job.requestID)
        poseTasks[storage.location.appendingPathComponent(id.uuidString)]?.cancel()
        if let caption {
            credits.interrupted(caption.id)
            stopJob(caption)
        }
        guard let op = job.operationID ?? credits.records[job.requestID]?.operation,
              job.terminalFailure != true else { return }
        Task {
            do { try await poseClient().cancel(op, requestID: job.requestID) }
            catch {
                if self.storage === storage, editingSession?.id == id {
                    bannerError = "多图导入已取消。云端取消未确认，请在 Atlas 查看任务状态。"
                }
            }
        }
    }

    func continueMultiImage(_ id: UUID, retryTerminal: Bool = false) {
        guard let origin = storage, let session = origin.document.sessions.first(where: { $0.id == id }),
              let format = session.workFormat,
              var job = session.pendingMultiPhoto ?? (session.usesStartPage ? session.viewfinderStart?.multiJob : nil),
              MultiPhotoPreview.count.contains(job.inputs.count), let intake = job.inputs.first?.id,
              retryTerminal || job.terminalFailure != true else { return }
        let appending = session.pendingMultiPhoto != nil
        let anchor = job.anchor
        guard !appending || anchor != nil else { return }
        let key = origin.location.appendingPathComponent(id.uuidString)
        guard runningPoses.insert(key).inserted else { return }
        poseTasks[key] = Task {
            defer { runningPoses.remove(key); poseTasks[key] = nil }
            let price = appending ? CreditPrice.pose(true, count: job.inputs.count) : CreditPrice.multiPose(job.inputs.count)
            let previous = job.terminalFailure == true ? job.requestID : nil

            @MainActor func save(files: [String: URL] = [:], entries: [ReferenceFrames.Entry]? = nil, folder: URL? = nil,
                                 caption: Job? = nil, observation: CameraPose? = nil, observedManifest: String? = nil) throws {
                try Task.checkCancellation()
                let target = storage?.location == origin.location ? storage! : origin
                var doc = target.document
                guard doc.id == origin.document.id, let i = doc.sessions.firstIndex(where: { $0.id == id }) else {
                    throw CancellationError()
                }
                var old = doc.sessions[i]
                var next = old
                var staged = files
                if appending {
                    guard old.hasPhotoStrip, old.workFormat == format, old.pendingMultiPhoto?.inputs.first?.id == intake else {
                        throw CancellationError()
                    }
                    next.pendingMultiPhoto = job
                } else {
                    guard old.usesStartPage, old.viewfinderStart?.multiJob?.inputs.first?.id == intake else {
                        throw CancellationError()
                    }
                }
                if !appending, var caption, next.needsAutoCaption {
                    var state = next.jobs
                    caption.revision = state.revision
                    state.caption = caption
                    state.initialCaption = true
                    next.generation = state
                    job.captionID = caption.id
                }
                if !appending { next.viewfinderStart?.multiJob = job }
                if let entries, let folder {
                    if appending {
                        let existing = try validateIntake(old, format: format, in: target)
                        if let observation, target === storage, editingSession?.id == id,
                           observedManifest == old.viewfinderMedia?.referenceFrames {
                            next.cameraState = observation
                            old.cameraState = observation
                        }
                        if old.viewfinderMedia?.caption?.stale == false, old.jobs.captionInputs == nil {
                            let hidden = Set(old.archivedViewfinderMedia?.hiddenFrames ?? [])
                            let visible = existing.enumerated().filter { !hidden.contains($0.offset) }.map(\.element)
                            var state = next.jobs
                            state.captionInputs = ProjectStorage.importedIDs(old, entries: visible)
                            next.generation = state
                        }
                        try stageFrames(existing + entries, session: &next, folder: folder, files: &staged)
                        next.pendingMultiPhoto = nil
                        old.pendingMultiPhoto = nil
                        if existing.isEmpty && old.jobs.count == 0 { old.workFormat = nil }
                    } else {
                        next.cameraState = nil
                        try stageFrames(entries, session: &next, folder: folder, files: &staged)
                        if let baseline = next.jobs.captionInputs, next.viewfinderMedia?.caption != nil {
                            let inputs = ProjectStorage.importedIDs(next, entries: entries)
                            next.viewfinderMedia?.caption?.stale = Set(baseline) != Set(inputs)
                        }
                    }
                }
                doc.updatedAt = Date()
                next.updatedAt = doc.updatedAt
                doc.sessions[i] = next
                try target.save(doc, files: staged)
                if target === storage {
                    if appending && entries != nil && editingSession?.id == id {
                        history.record(old, next, "追加参考照片")
                        revealAddedPhoto = next.viewfinderMedia?.referenceFrames
                    }
                    currentProject = doc
                    if entries != nil { previewRevision[id, default: 0] += 1 }
                }
            }

            do {
                if previous != nil {
                    job.requestID = UUID()
                    job.operationID = nil
                    job.terminalFailure = nil
                } else if job.operationID == nil {
                    job.operationID = credits.records[job.requestID]?.operation
                }
                if job.operationID == nil {
                    credits.prepare(job.requestID, price, origin.document, session, retry: previous)
                }
                job.failure = nil
                try save()
                let client = try poseClient()
                let root = ProjectStorage.sessionPrefix(id)
                let remaining = try job.inputs.enumerated().compactMap { index, input -> (Int, URL, UUID)? in
                    guard input.assetID == nil else { return nil }
                    return (index, try origin.resource(root + input.crop), input.id)
                }
                try await withThrowingTaskGroup(of: (Int, String).self) { group in
                    for (index, url, token) in remaining {
                        group.addTask { (index, try await client.upload(url, requestID: token)) }
                    }
                    for try await (index, asset) in group {
                        job.inputs[index].assetID = asset
                        try save()
                    }
                }
                let assets = job.inputs.compactMap(\.assetID)
                guard assets.count == job.inputs.count else { throw ProjectFileError("部分照片尚未上传。") }

                if !appending && job.captionID == nil {
                    let frames = assets.prefix(MultiPoseJob.captionLimit).map {
                        AtlasPoseClient.Context(imageAsset: .init(assetId: $0), camera: nil, depth: nil)
                    }
                    var caption = Job()
                    caption.multiIntakeCaption = true
                    caption.inputs = job.inputs.map(\.crop)
                    caption.body = try JSONEncoder().encode(AtlasPoseClient.Request(prompt: session.scenePrompt.isEmpty ? nil : session.scenePrompt,
                                                                                 frames: frames))
                    try save(caption: caption)
                }
                if !appending, storage?.location == origin.location { resumeMultiImageCaption(id) }

                if job.operationID == nil {
                    try Task.checkCancellation()
                    credits.submit(job.requestID, price: price)
                    let op = try await client.submit(assets: assets, format: format, requestID: job.requestID)
                    job.operationID = op.id
                    credits.accepted(job.requestID, op.id)
                    try save()
                }
                guard let operation = job.operationID else { throw ProjectFileError("缺少云端操作编号。") }
                let frames = try await client.frames(for: operation, expected: job.inputs.count)
                credits.success(job.requestID)
                let folder = try SceneZIP.folder()
                defer { try? fileManager.removeItem(at: folder) }
                var mapped = [Int: ReferenceFrames.Entry]()
                var files = [String: URL]()
                try await withThrowingTaskGroup(of: (Int, ReferenceFrames.Entry, [String: URL]).self) { group in
                    for (index, pair) in zip(job.inputs, frames).enumerated() {
                        let (input, frame) = pair
                        group.addTask {
                            try Task.checkCancellation()
                            guard frame.camera.hasValidCalibration(for: format.pixels) else {
                                throw ProjectFileError("第 \(index + 1) 张照片的标定无效，可继续读取原任务。")
                            }
                            let name = input.id.uuidString
                            let dir = folder.appendingPathComponent(name, isDirectory: true)
                            try FileManager.default.createDirectory(at: dir, withIntermediateDirectories: true)
                            let names = try await client.materialize(frame, format: format, folder: dir)
                            let path = "references/\(name)/"
                            var entry = try ReferenceFrames.entries(in: dir.appendingPathComponent("frames.json"))[0].relativeToSession(path)
                            if frame.depth.confidenceAsset != nil,
                               try SceneZIP.photo(dir.appendingPathComponent("confidence.png"), frame.camera.intrinsics) != "png" {
                                throw ProjectFileError("第 \(index + 1) 张照片的置信图格式无效。")
                            }
                            if let anchor {
                                entry.camera.extrinsics = anchor.compose(entry.camera.extrinsics)
                                guard entry.camera.hasValidCalibration(for: format.pixels) else {
                                    throw ProjectFileError("第 \(index + 1) 张照片的放置机位无效。")
                                }
                            }
                            entry.source = "upload"
                            entry.label = input.label
                            entry.original = input.original
                            entry.crop = input.crop
                            entry.intakeID = input.id
                            entry.operationID = operation
                            let assets = Dictionary(uniqueKeysWithValues: names.map { (root + path + $0, dir.appendingPathComponent($0)) })
                            return (index, entry, assets)
                        }
                    }
                    for try await (index, entry, assets) in group {
                        mapped[index] = entry
                        files.merge(assets) { _, latest in latest }
                    }
                }
                let entries = job.inputs.indices.compactMap { mapped[$0] }
                guard entries.count == job.inputs.count else { throw ProjectFileError("参考帧下载不完整，可继续读取原任务。") }
                var observation: CameraPose?
                var observedManifest: String?
                if appending, storage?.location == origin.location, editingSession?.id == id {
                    observedManifest = editingSession?.viewfinderMedia?.referenceFrames
                    observation = await captureObservation?()
                }
                try save(files: files, entries: entries, folder: folder, observation: observation, observedManifest: observedManifest)
            } catch {
                credits.interrupted(job.requestID, error)
                if Task.isCancelled || error is CancellationError { return }
                if error is AtlasPoseClient.TerminalError { job.terminalFailure = true }
                job.failure = error is URLError ? "网络中断，可继续原任务。" :
                    error is DecodingError ? "Atlas 响应格式异常，可继续读取原任务。" : error.localizedDescription
                do { try save() }
                catch is CancellationError { return }
                catch { if storage?.location == origin.location { bannerError = "保存多图任务失败。\(error.localizedDescription)" } }
            }
        }
    }
}

extension AppStore {
    /// Freeze both calibrated references and the edited RGB before starting any network operation.
    func replacementVersions(sessionID: UUID, targetID: String) async -> ReplacementVersionCatalog? {
        guard let origin = storage, let session = currentProject?.sessions.first(where:{ $0.id == sessionID }) else { return nil }
        let records = (session.replacements ?? []).filter { $0.targetID == targetID }
        let paths = Set(records.filter { $0.generated != nil && $0.editedFingerprint == nil }.map(\.editedImage))
        let fingerprints = paths.isEmpty ? [:] : await origin.replacementImages.fingerprints(session:sessionID,paths:paths)
        guard !Task.isCancelled, storage === origin,
              let latest = currentProject?.sessions.first(where:{ $0.id == sessionID }),
              (latest.replacements ?? []).filter({ $0.targetID == targetID }) == records else { return nil }
        let live = (try? origin.sessionEntries(latest)).map(SceneHierarchy.identifyDuplicates)?
            .first { SceneHierarchy.photoID($0) == targetID }
        return ReplacementVersionCatalog(records:records,fingerprints:fingerprints,live:live)
    }

    @discardableResult
    func submitReplacement(sessionID: UUID, targetID: String, referenceID: String, image: URL,
                           rect: CGRect, prompt: String? = nil, groupID: UUID? = nil,
                           seed: Int? = nil, seedLocked: Bool = false) throws -> UUID {
        try submitReplacement(sessionID:sessionID,targetID:targetID,referenceID:referenceID,image:image,
                              rects:[rect],prompt:prompt,groupID:groupID,seed:seed,seedLocked:seedLocked)
    }

    @discardableResult
    func submitReplacement(sessionID: UUID, targetID: String, referenceID: String, image: URL,
                           rects: [CGRect], prompt: String? = nil, groupID: UUID? = nil,
                           seed: Int? = nil, seedLocked: Bool = false) throws -> UUID {
        try submitReplacement(sessionID:sessionID,targetID:targetID,referenceID:referenceID,image:image,
                              rects:rects,prompt:prompt,groupID:groupID,seed:seed,seedLocked:seedLocked,prepared:nil)
    }

    @discardableResult
    func submitReplacementAsync(sessionID: UUID, targetID: String, referenceID: String, image: URL,
                                rects: [CGRect], prompt: String? = nil, groupID: UUID? = nil,
                                seed: Int? = nil, seedLocked: Bool = false) async throws -> UUID {
        guard let origin = storage, let session = currentProject?.sessions.first(where:{ $0.id == sessionID }) else { throw CancellationError() }
        let paths = legacyReplacementImages(session)
        let prepared = try await origin.replacementImages.prepare(image:image,session:sessionID,paths:paths)
        try Task.checkCancellation()
        guard storage === origin, editingSession?.id == sessionID else { throw CancellationError() }
        return try submitReplacement(sessionID:sessionID,targetID:targetID,referenceID:referenceID,image:image,
                                     rects:rects,prompt:prompt,groupID:groupID,seed:seed,seedLocked:seedLocked,prepared:prepared)
    }

    private func legacyReplacementImages(_ session: SessionRecord) -> Set<String> {
        Set((session.replacements ?? []).filter { !$0.isPending && $0.editedFingerprint == nil }.map(\.editedImage))
    }

    private func submitReplacement(sessionID: UUID, targetID: String, referenceID: String, image: URL,
                                   rects: [CGRect], prompt: String?, groupID: UUID?, seed: Int?, seedLocked: Bool,
                                   prepared: (fingerprint: String, paths: [String:String])?) throws -> UUID {
        guard let origin = storage, let doc = currentProject,
              let index = doc.sessions.firstIndex(where: { $0.id == sessionID }) else { throw CancellationError() }
        let rects = rects.compactMap(LinearDepth.normalizedMaskRect)
        guard !rects.isEmpty else { throw ProjectFileError("请先在画面内框选修改区域。") }
        let s = doc.sessions[index], settings = s.jobs
        let replacementSeed = seed ?? settings.seed
        guard replacementSeed >= 0 else { throw ProjectFileError("请输入非负整数种子。") }
        guard targetID != referenceID else { throw ProjectFileError("请选择另一台参考机位。") }
        try checkPendingReplacement(targetID,in:s)
        let entries = SceneHierarchy.identifyDuplicates(try origin.sessionEntries(s))
        guard let live = entries.first(where:{ SceneHierarchy.photoID($0) == targetID }),
              let ai = entries.firstIndex(where:{ SceneHierarchy.photoID($0) == referenceID }),
              !(s.viewfinderMedia?.hiddenFrames ?? []).contains(ai) else {
            throw ProjectFileError("目标或参考机位已更改，请重新选择。")
        }
        let anchor = s.replacements?.first { $0.groupID == groupID && $0.targetID == targetID }
        if groupID != nil {
            guard let anchor, anchor.matchesAnchor(live,records:s.replacements) else {
                throw ProjectFileError("原机位的深度尺度或镜头标定已更改，请在当前标定下重新生成。")
            }
        }
        let target = anchor?.original ?? live
        let auxiliary = entries[ai], k = target.camera.intrinsics
        _ = try origin.validate(s,targets:[target.camera],frozen:[auxiliary,target])
        guard target.camera.hasValidCalibration(for:[k.width,k.height]),
              auxiliary.camera.hasValidCalibration(for:[k.width,k.height]) else {
            throw ProjectFileError("替换需要有效的相机标定和相同分辨率的参考照片。")
        }
        let tmp = try SceneZIP.folder()
        defer { try? fileManager.removeItem(at:tmp) }
        let maskedDepth = try LinearDepth.writeMasked(target,storage:origin,session:sessionID,rects:rects,folder:tmp)
        let accessed = image.startAccessingSecurityScopedResource()
        defer { if accessed { image.stopAccessingSecurityScopedResource() } }
        let ext = try SceneZIP.photo(image,k)
        let prefix = ProjectStorage.sessionPrefix(sessionID)
        let inputFingerprint = try prepared?.fingerprint ?? FrameReplacement.fingerprint(image:image)
        let known: [String:String]
        if let prepared {
            known = prepared.paths
        } else {
            let keys = Set(legacyReplacementImages(s).map { prefix + $0 })
            known = Dictionary(uniqueKeysWithValues:ReplacementImageCache.read(keys,archive:origin.location)
                .map { (String($0.key.dropFirst(prefix.count)),$0.value) })
        }
        let existingImage = s.replacements?.first { record in
            !record.isPending && (record.editedFingerprint ?? known[record.editedImage]) == inputFingerprint &&
                origin.containsAsset(prefix+record.editedImage)
        }?.editedImage
        var job = Job()
        let override = prompt?.trimmingCharacters(in:.whitespacesAndNewlines) ?? ""
        let savedCaption = s.viewfinderMedia?.caption?.text
        let text: String
        if !override.isEmpty {
            text = override
        } else if let savedCaption, !savedCaption.trimmingCharacters(in:.whitespacesAndNewlines).isEmpty {
            text = savedCaption
        } else {
            text = s.scenePrompt
        }
        job.targets = [Target(camera:target.camera,prompt:text,revision:settings.revision,
                              seed:replacementSeed,enhance:false)]
        let stem = "replacements/" + job.id.uuidString + "/"
        var r = FrameReplacement(targetID:targetID,referenceID:referenceID,original:target,reference:auxiliary,
                                 editedImage:existingImage ?? stem+"edited."+ext,maskedDepth:stem+"masked.exr",rects:rects,job:job,
                                 groupID:groupID,promptOverride:override,seedLocked:seedLocked)
        r.depthFamily = FrameReplacement.depthFamily(target.depth,targetID:targetID,records:s.replacements)
        r.editedFingerprint = inputFingerprint
        var files = [prefix+r.maskedDepth:maskedDepth]
        if existingImage == nil { files[prefix+r.editedImage] = image }
        try Task.checkCancellation()
        return try startReplacement(r,document:doc,index:index,storage:origin,files:files)
    }

    @discardableResult
    func regenerateReplacement(sessionID: UUID, id: UUID) throws -> UUID {
        guard let origin = storage, let doc = currentProject,
              let index = doc.sessions.firstIndex(where:{ $0.id == sessionID }) else { throw CancellationError() }
        let s = doc.sessions[index]
        guard let source = s.replacements?.first(where:{ $0.id == id }), source.generated != nil else {
            throw ProjectFileError("替换结果尚未就绪。")
        }
        try checkPendingReplacement(source.targetID,in:s)
        let entries = SceneHierarchy.identifyDuplicates(try origin.sessionEntries(s))
        guard let live = entries.first(where:{ SceneHierarchy.photoID($0) == source.targetID }),
              source.matchesAnchor(live,records:s.replacements) else {
            throw ProjectFileError("原机位的深度尺度或镜头标定已更改，请在当前标定下重新生成。")
        }
        let priorSeeds = Set((s.replacements ?? []).filter { $0.groupID == source.groupID }
            .compactMap(\.seed))
        return try startReplacement(source.regenerating(avoiding:priorSeeds),document:doc,index:index,storage:origin)
    }

    private func checkPendingReplacement(_ targetID: String, in session: SessionRecord) throws {
        guard session.replacements?.contains(where:{ $0.targetID == targetID && $0.isPending }) != true else {
            throw ProjectFileError("这台机位已有待完成的替换，请继续原任务。")
        }
    }

    private func startReplacement(_ r: FrameReplacement, document: ProjectDocument, index: Int,
                                  storage origin: ProjectStorage, files: [String:URL] = [:]) throws -> UUID {
        var doc = document
        let s = doc.sessions[index]
        doc.sessions[index].replacements = (s.replacements ?? []) + [r]
        doc.updatedAt = Date()
        doc.sessions[index].updatedAt = doc.updatedAt
        try origin.save(doc,files:files)
        currentProject = doc
        resumeReplacement(sessionID:s.id,id:r.id)
        return r.id
    }

    func canDiscardUnsubmittedReplacement(_ record: FrameReplacement) -> Bool {
        guard record.isPending, record.job.operation == nil, record.dispatched != true else { return false }
        guard let receipt = credits.records[record.id] else {
            return record.dispatched == false || record.job.body == nil
        }
        guard receipt.operation == nil else { return false }
        switch receipt.state {
        case .preparing, .queued, .unsent: return true
        default: return false
        }
    }

    func discardUnsubmittedReplacement(sessionID: UUID, id: UUID) throws {
        guard let origin = storage, var document = currentProject,
              let si = document.sessions.firstIndex(where: { $0.id == sessionID }),
              let ri = document.sessions[si].replacements?.firstIndex(where: { $0.id == id }),
              let record = document.sessions[si].replacements?[ri] else { throw CancellationError() }
        guard canDiscardUnsubmittedReplacement(record) else {
            throw ProjectFileError("预览已提交，请等待结果。")
        }
        let draftPrefix = "replacements/"+id.uuidString+"/"
        document.sessions[si].replacements?.remove(at: ri)
        let session = document.sessions[si]
        let stillUsed = Set((session.replacements ?? []).flatMap(\.assetPaths) + (try origin.sessionEntries(session)).flatMap(\.files))
        let assets = [record.editedImage,record.maskedDepth].filter { $0.hasPrefix(draftPrefix) && !stillUsed.contains($0) }
            .map { ProjectStorage.sessionPrefix(sessionID)+$0 }
        let now = Date()
        document.sessions[si].updatedAt = now
        document.updatedAt = now
        try origin.save(document, removingAssets: assets)
        generationTasks.removeValue(forKey:id)?.cancel()
        credits.interrupted(id, CancellationError())
        currentProject = document
    }

    func resumeReplacement(sessionID: UUID, id: UUID) {
        guard let origin = storage, let s = currentProject?.sessions.first(where:{ $0.id == sessionID }),
              var r = s.replacements?.first(where:{ $0.id == id }), r.isPending,
              generationTasks[id] == nil else { return }
        let prefix = ProjectStorage.sessionPrefix(sessionID)
        func currentDocument() throws -> (ProjectDocument,Int,Int) {
            try Task.checkCancellation()
            guard storage === origin, let doc = currentProject,
                  let si = doc.sessions.firstIndex(where:{ $0.id == sessionID }),
                  let ri = doc.sessions[si].replacements?.firstIndex(where:{ $0.id == id }) else { throw CancellationError() }
            return (doc,si,ri)
        }
        func save(files: [String:URL] = [:]) throws {
            var (doc,si,ri) = try currentDocument()
            doc.sessions[si].replacements?[ri] = r
            doc.updatedAt = Date()
            doc.sessions[si].updatedAt = doc.updatedAt
            try origin.save(doc,files:files)
            currentProject = doc
        }
        if r.job.operation == nil {
            // A service receipt can outlive the document write on app termination.
            r.job.operation = credits.records[id]?.operation
        }
        let replayingUncertainSubmission = r.job.operation == nil && !canDiscardUnsubmittedReplacement(r)
        r.job.failure = nil
        if r.job.operation == nil {
            credits.prepare(id,.render(1),origin.document,s,group:r.groupID,targets:r.job.targets.map(\.id))
        }
        generationTasks[id] = Task {
            defer { if storage === origin { generationTasks[id] = nil } }
            do {
                try save()
                let client = try poseClient()
                guard let t = r.job.targets.first, let format = WorkFormat.allCases.first(where: {
                    $0.pixels == [t.camera.intrinsics.width,t.camera.intrinsics.height]
                }) else { throw ProjectFileError("目标机位画幅无效。") }
                if r.job.body == nil && r.job.operation == nil {
                    let a = r.reference
                    let inputs: [AtlasPoseClient.Input] = [
                        .init(rgb:try origin.resource(prefix+a.image),depth:try origin.resource(prefix+(a.linear ?? a.depth)),
                              camera:a.camera,convert:a.linear == nil),
                        .init(rgb:try origin.resource(prefix+r.editedImage),depth:try origin.resource(prefix+r.maskedDepth),
                              camera:t.camera,convert:false)]
                    let ctx = try await client.contexts(inputs,caption:false)
                    var request = AtlasPoseClient.Request()
                    request.contextFrames = ctx
                    request.targetCameras = [t.camera]
                    request.returnDepth = true
                    request.enhancePrompt = t.enhance
                    request.modelParameters = ["seed":t.seed]
                    if !t.prompt.trimmingCharacters(in:.whitespacesAndNewlines).isEmpty { request.prompt = t.prompt }
                    r.job.body = try JSONEncoder().encode(request)
                }
                if r.job.operation == nil {
                    _ = try currentDocument()
                    if r.dispatched != true {
                        // Commit the request and dispatch marker before the billable POST.
                        let previous = r.dispatched
                        r.dispatched = true
                        do { try save() }
                        catch { r.dispatched = previous; throw error }
                    }
                    credits.submit(id,price:.render(1))
                    objectWillChange.send()
                    r.job.operation = try await client.submitJob(r.job)
                    credits.accepted(id,r.job.operation)
                    try save()
                }
                guard let operation = r.job.operation else { throw ProjectFileError("缺少替换操作编号。") }
                let (_,frames) = try await client.waitJob(operation,caption:false)
                credits.success(id)
                _ = try currentDocument()
                guard frames.count == 1, let frame = frames.first,t.camera.matches(frame.camera) else {
                    throw ProjectFileError("返回的画面数量或相机标定与原机位不符。")
                }
                let tmp = try SceneZIP.folder()
                defer { try? self.fileManager.removeItem(at:tmp) }
                let names = try await client.materialize(frame,format:format,folder:tmp)
                let base = "replacements/"+id.uuidString+"/result/"
                var entry = try ReferenceFrames.entries(in:tmp.appendingPathComponent("frames.json"))[0].relativeToSession(base)
                entry.operationID = operation
                entry.source = "generated"
                r.generated = entry
                try save(files:Dictionary(uniqueKeysWithValues:names.map { (prefix+base+$0,tmp.appendingPathComponent($0)) }))
            } catch {
                // A rejected replay alone cannot settle the original submission's receipt.
                let rejected = error is AtlasPoseClient.TerminalError || error is AtlasPoseClient.Rejected
                let unresolved = replayingUncertainSubmission && r.job.operation == nil
                credits.interrupted(id,unresolved ? nil : error)
                guard (try? currentDocument()) != nil else { return }
                r.generated = nil
                r.job.terminal = rejected && !unresolved
                r.job.failure = error is URLError ? "网络中断，请继续原替换任务。" : error.localizedDescription
                do { try save() } catch { bannerError = error.localizedDescription }
            }
        }
    }

    /// Apply only the selected asset set. Reordering, pose edits, naming, tree membership and selection stay on the live card.
    func adoptReplacement(sessionID: UUID, id: UUID, version: ReplacementVersion) throws {
        guard let origin = storage, var doc = currentProject,
              let si = doc.sessions.firstIndex(where: { $0.id == sessionID }),
              let ri = doc.sessions[si].replacements?.firstIndex(where: { $0.id == id }),
              let r = doc.sessions[si].replacements?[ri] else { throw ProjectFileError("替换结果尚未就绪。") }
        let old = doc.sessions[si]
        let records = old.replacements ?? []
        let anchor = records.first(where:{ $0.targetID == r.targetID }) ?? r
        let chosen = version == .original ? anchor : r
        let selectedIndex = records.firstIndex(where:{ $0.id == chosen.id }) ?? ri
        guard (version == .original ? records.contains(where:{ $0.targetID == r.targetID && $0.generated != nil }) : r.generated != nil),
              let media = chosen.entry(for:version) else { throw ProjectFileError("替换结果尚未就绪。") }
        var entries = SceneHierarchy.identifyDuplicates(try origin.sessionEntries(old))
        guard let index = entries.firstIndex(where:{ SceneHierarchy.photoID($0) == r.targetID }) else {
            throw ProjectFileError("原照片已移除，无法将结果采用到这张卡片。")
        }
        let current = entries[index]
        guard chosen.matchesAnchor(current,records:records) else {
            throw ProjectFileError("原机位的深度尺度或镜头标定已更改，请在当前标定下重新生成。")
        }
        if chosen.isCurrent == true && chosen.active == version && current.image == media.image && current.depth == media.depth &&
            (version != .edited || chosen.editedAdoptionOrder != nil) { return }
        var next = old
        for (i,record) in records.enumerated() where record.targetID == r.targetID {
            if record.editedAdoptionOrder == nil && record.active == .edited {
                // Earlier versions retained the last selection of each result but had no adoption order.
                next.replacements?[i].editedAdoptionOrder = record.isCurrent == true ? 0 : i - records.count
            }
            next.replacements?[i].isCurrent = i == selectedIndex
        }
        next.replacements?[selectedIndex].active = version
        if version == .edited {
            let lastAdoption = records.lazy.filter { $0.targetID == r.targetID }.compactMap(\.editedAdoptionOrder).max() ?? 0
            next.replacements?[selectedIndex].editedAdoptionOrder = max(0,lastAdoption) + 1
        }
        entries[index].replacementIdentity = r.targetID
        entries[index].image = media.image
        entries[index].depth = media.depth
        entries[index].linear = media.linear
        entries[index].confidence = media.confidence
        entries[index].bounds = media.bounds
        entries[index].focusDistance = media.focusDistance
        let tmp = try SceneZIP.folder()
        defer { try? fileManager.removeItem(at:tmp) }
        var files = [String:URL]()
        try stageFrames(entries,session:&next,folder:tmp,files:&files)
        if let newKey = next.viewfinderMedia?.referenceFrames,
           let staged = files[ProjectStorage.sessionPrefix(sessionID)+newKey] {
            try origin.preserveFrameMetadata(from:old,staged:staged)
        }
        doc.updatedAt = Date()
        next.updatedAt = doc.updatedAt
        doc.sessions[si] = next
        try origin.save(doc,files:files)
        origin.registerMediaRevision(from:old,to:next,index:index,frames:entries)
        if editingSession?.id == sessionID { history.record(old,next,"切换画面版本") }
        currentProject = doc
        previewRevision[sessionID,default:0] += 1
    }
}

extension AppStore {
    func composeReplacementPrompt(sessionID: UUID, image: URL, direction: String) async throws -> String {
        try Task.checkCancellation()
        guard let origin = storage, editingSession?.id == sessionID else { throw CancellationError() }
        // The inspector can remove its temporary file immediately when the draft is closed.
        let input = try ReplacementPromptInput(image:image,direction:direction)
        let key = ReplacementPromptKey(archive:origin.location,project:origin.document.id,
                                       session:sessionID,signature:input.signature)
        let run: ReplacementPromptRun
        if let existing = replacementPromptTasks[key] {
            run = existing
        } else {
            let callers = ReplacementPromptCallers()
            let task = Task {
                defer { replacementPromptTasks[key] = nil }
                return try await runReplacementPrompt(key,input:input,origin:origin,callers:callers)
            }
            run = ReplacementPromptRun(callers:callers,task:task)
            replacementPromptTasks[key] = run
        }
        let callerID = UUID(), callers = run.callers
        callers.add(callerID)
        defer { callers.remove(callerID) }
        let (id,prompt) = try await withTaskCancellationHandler {
            try await run.task.value
        } onCancel: {
            callers.remove(callerID)
        }
        try Task.checkCancellation()
        guard storage === origin, editingSession?.id == sessionID else { throw CancellationError() }
        if editingSession?.replacementPromptJobs?[key.signature]?.id == id {
            try saveReplacementPromptJob(nil,key:key,origin:origin)
        }
        return prompt
    }

    private func runReplacementPrompt(_ key: ReplacementPromptKey, input: ReplacementPromptInput,
                                      origin: ProjectStorage, callers: ReplacementPromptCallers) async throws -> (UUID,String) {
        guard let session = origin.document.sessions.first(where:{ $0.id == key.session }) else { throw CancellationError() }
        var job = session.replacementPromptJobs?[key.signature] ?? Job()
        var retry: UUID?
        if job.terminal || credits.records[job.id]?.state == .failed {
            retry = job.id
            job = Job()
        }
        let id = job.id
        let client = try poseClient()
        let price = CreditPrice.replacementPrompt
        do {
            if job.body == nil {
                guard callers.hasActiveCaller else { throw CancellationError() }
                job.body = try await input.request(using:client)
                guard callers.hasActiveCaller else { throw CancellationError() }
                try saveReplacementPromptJob(job,key:key,origin:origin)
            }
            credits.prepare(id,price,origin.document,session,retry:retry)
            job.operation = job.operation ?? credits.records[id]?.operation
            if let operation = job.operation {
                credits.accepted(id,operation)
            } else {
                guard storage === origin, editingSession?.id == key.session, callers.hasActiveCaller else {
                    throw CancellationError()
                }
                credits.submit(id,price:price)
                job.operation = try await client.submitJob(job)
                credits.accepted(id,job.operation)
                if storage === origin, currentProject?.sessions.contains(where:{ $0.id == key.session }) == true {
                    try saveReplacementPromptJob(job,key:key,origin:origin)
                }
            }
            guard let operation = job.operation else { throw ProjectFileError("缺少改图提示词操作编号。") }
            let (prompt,_) = try await client.waitJob(operation,caption:true)
            guard let prompt, !prompt.trimmingCharacters(in:.whitespacesAndNewlines).isEmpty else {
                throw ProjectFileError("Atlas 未返回改图提示词。")
            }
            credits.success(id)
            return (id,prompt)
        } catch {
            credits.interrupted(id,error)
            if error is AtlasPoseClient.TerminalError {
                job.terminal = true
                try? saveReplacementPromptJob(job,key:key,origin:origin)
            }
            throw error
        }
    }

    private func saveReplacementPromptJob(_ job: Job?, key: ReplacementPromptKey, origin: ProjectStorage) throws {
        guard storage === origin, var doc = currentProject,
              let index = doc.sessions.firstIndex(where:{ $0.id == key.session }) else { throw CancellationError() }
        var jobs = doc.sessions[index].replacementPromptJobs ?? [:]
        jobs[key.signature] = job
        doc.sessions[index].replacementPromptJobs = jobs.isEmpty ? nil : jobs
        try origin.save(doc)
        currentProject = doc
    }
}
