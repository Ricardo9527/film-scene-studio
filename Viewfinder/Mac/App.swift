import AppKit
import SwiftUI
import UniformTypeIdentifiers

@main
@MainActor
enum FilmSceneApp {
    static func main() {
        let args = CommandLine.arguments
        if args.count == 3, args[1] == "--mcp-inspect" { MCPService.inspect(args[2]) }
        NSApplication.shared.appearance = NSAppearance(named:.darkAqua)
        if args.contains("--verify-unified") { UnifiedCheck.run() }
        if args.contains("--verify-atlas-connection") {
            Task {
                switch await AtlasAPIClient.testConnection() {
                case .success(let text): print(text);exit(0)
                case .failure(let text): print(text);exit(1)
                default: exit(1)
                }
            }
            NSApp.run()
            exit(1)
        }
        StudioApplication.run()
    }
}

#if !STUDIO_APP
// Retain SwiftUI's normal window delegate and defer its usual close path only
// while the original Chisel editor has a pending save to flush.
private struct OriginalWindowCloseBarrier: NSViewRepresentable {
    let store: AppStore
    func makeNSView(context: Context) -> Observer {
        let view = Observer()
        view.store = store
        return view
    }
    func updateNSView(_ view: Observer, context: Context) {}
    static func dismantleNSView(_ view: Observer, coordinator: ()) { view.uninstall() }

    final class Observer: NSView, NSWindowDelegate {
        weak var store: AppStore?
        private weak var owner: NSWindow?
        private weak var previous: (any NSWindowDelegate)?
        private var saving = false
        private var allowClose = false

        func uninstall() {
            if let owner, owner.delegate === self { owner.delegate = previous }
            owner = nil
        }
        override func viewDidMoveToWindow() {
            super.viewDidMoveToWindow()
            uninstall()
            guard let window else { return }
            owner = window
            previous = window.delegate
            window.delegate = self
        }
        override nonisolated func responds(to selector: Selector!) -> Bool {
            if super.responds(to: selector) { return true }
            return MainActor.assumeIsolated { previous?.responds(to: selector) == true }
        }
        override nonisolated func forwardingTarget(for selector: Selector!) -> Any? {
            MainActor.assumeIsolated { previous }
        }
        func windowShouldClose(_ sender: NSWindow) -> Bool {
            if allowClose || store?.flushOriginalChisel == nil {
                return previous?.windowShouldClose?(sender) ?? true
            }
            guard !saving, let store, let flush = store.flushOriginalChisel else { return false }
            saving = true
            Task { [weak self, weak sender] in
                defer { self?.saving = false }
                do {
                    try await flush()
                    guard let self, let sender, owner === sender else { return }
                    allowClose = true
                    sender.performClose(nil)
                    allowClose = false
                } catch {
                    store.bannerError = "保存 Chisel 布景失败：\(error.localizedDescription)"
                }
            }
            return false
        }
    }
}

#endif

// MARK: - Borderless Window Chrome & Native Titlebar Drag Strip

struct WindowChromeConfigurator: NSViewRepresentable {
    func makeNSView(context: Context) -> NSView {
        ChromeObserverView()
    }

    func updateNSView(_ nsView: NSView, context: Context) {}

    private final class ChromeObserverView: NSView {
        override func viewDidMoveToWindow() {
            super.viewDidMoveToWindow()
            guard let window else { return }
            WindowChromeConfigurator.apply(to:window)
        }
    }
    @MainActor static func apply(to window:NSWindow) {
        window.titlebarAppearsTransparent = true
        window.titleVisibility = .hidden
        window.styleMask.insert(.fullSizeContentView)
        window.isMovableByWindowBackground = false
    }
}

struct WindowDragStrip: NSViewRepresentable {
    func makeNSView(context: Context) -> NSView {
        DragStripView()
    }

    func updateNSView(_ nsView: NSView, context: Context) {}

    private final class DragStripView: NSView {
        override var mouseDownCanMoveWindow: Bool { false }

        override func mouseDown(with event: NSEvent) {
            guard let window else { return }
            WindowDragStrip.drag(window,event)
        }
    }
    @MainActor static func drag(_ window:NSWindow,_ event:NSEvent) {
        if event.clickCount == 2 {
            let action = UserDefaults.standard.persistentDomain(forName: UserDefaults.globalDomain)?["AppleActionOnDoubleClick"] as? String
            switch action {
            case "Minimize":
                window.miniaturize(nil)
            case "None":
                break
            default:
                window.zoom(nil)
            }
        } else {
            window.performDrag(with: event)
        }
    }
}

#if !STUDIO_APP
// Retained for the original component test fixtures.

struct RootWindowView: View {
    @ObservedObject var store: AppStore

    private struct ChiselLocation: Hashable {
        let storage: ObjectIdentifier
        let session: UUID

        init(storage: ProjectStorage, session: SessionRecord) {
            self.storage = ObjectIdentifier(storage)
            self.session = session.id
        }
    }
    @State private var displayedChisel: ChiselLocation?
    @StateObject private var chiselPrewarmer = OriginalChiselPrewarmer()
    private var chiselLocation: ChiselLocation? {
        guard let storage = store.storage, let session = store.editingSession, session.tool == .chisel else { return nil }
        return .init(storage: storage, session: session)
    }

    var body: some View {
        ZStack(alignment: .top) {
            Group {
                switch store.route {
                case .home:
                    Color.clear
                case .creating, .editor:
                    if let session = store.editingSession {
                        if session.tool == .viewfinder {
                            ViewfinderSession(store:store,session:session)
                                .id(session.id)
                                .transition(.opacity)
                        } else if session.tool != .chisel {
                            UpcomingToolWorkspace(store: store, session: session)
                                .id(session.id)
                                .transition(.opacity)
                        }
                    } else {
                        HomeView(store: store)
                            .onAppear { store.returnHome() }
                    }
                }
            }

            if let storage = store.storage,
               let session = chiselLocation == nil ? store.chiselHomeSession : store.editingSession {
                let target = ChiselLocation(storage: storage, session: session)
                let visible = displayedChisel == target && chiselLocation == target
                // Selecting a tool may prepare the last session before the user hits New.
                let mayUsePublicRuntime = chiselLocation != nil || session.id != store.selectedSessionID
                OriginalChiselWorkspace(store: store, storage: storage, session: session, prewarmer: chiselPrewarmer,
                                        mayUsePublicRuntime: mayUsePublicRuntime) {
                    guard chiselLocation == target else { return }
                    displayedChisel = target
                }
                .background {
                    if chiselLocation == target { OriginalWindowCloseBarrier(store: store) }
                }
                .id(target)
                .allowsHitTesting(visible)
                .accessibilityHidden(!visible)
                .transition(.identity)
            }

            // Keep the home view mounted while WebKit paints behind it. An
            // opacity transition on a newly created WebView flashes its backing.
            if store.route == .home || (chiselLocation != nil && displayedChisel != chiselLocation) {
                HomeView(store: store)
                    .allowsHitTesting(store.route == .home)
                    .accessibilityHidden(store.route != .home)
                    .transition(.identity)
            }
            if let transfer = store.transfer, store.route == .home || store.editingSession?.tool == .chisel {
                HStack { ProgressView().controlSize(.small); Text(transfer) }.padding(10).toolSurface().padding(.top,48)
            }
            if let error = store.bannerError {
                HStack(spacing: 10) {
                    Image(systemName: "exclamationmark.triangle.fill")
                        .foregroundStyle(StudioTheme.warning)
                    Text(error)
                        .font(.system(size: 12))
                        .foregroundStyle(StudioTheme.text1)
                    Button {
                        withAnimation(.easeOut(duration: 0.18)) {
                            store.bannerError = nil
                        }
                    } label: {
                        Image(systemName: "xmark")
                            .font(.system(size: 10, weight: .bold))
                            .foregroundStyle(StudioTheme.text2)
                    }
                    .buttonStyle(.plain)
                }
                .padding(.horizontal, 14)
                .padding(.vertical, 8)
                .studioPopoverSurface(radius: 8)
                .padding(.top, 12)
                .transition(.move(edge: .top).combined(with: .opacity))
            }
        }
        .frame(minWidth: 880, minHeight: 580)
        .preferredColorScheme(.dark)
        .tint(StudioTheme.text1)
        .background(WindowChromeConfigurator())
        .sheet(isPresented: $store.isCreatingProject) {
            NewProjectSheet(store: store)
        }
        .onAppear { chiselPrewarmer.update(for: store) }
        .onDisappear { chiselPrewarmer.cancel() }
        .onChange(of: store.route) { _, route in
            if route == .home { displayedChisel = nil }
            chiselPrewarmer.update(for: store)
        }
        .onChange(of: store.chiselHomeSession?.id) { _, _ in chiselPrewarmer.update(for: store) }
        .animation(chiselLocation == nil ? .snappy(duration: 0.28) : nil, value: store.route)
    }
}

// MARK: - Viewfinder Workspace

// Keep the chosen tool when a completed render replaces the frame manifest.
private struct ViewfinderSession: View {
    @ObservedObject var store: AppStore
    let session: SessionRecord
    @State private var tab: DockTab = .render
    @StateObject private var sceneState = ScenePanelState()
    @StateObject private var frameInspector = FrameInspectorState()
    @State private var playback = VideoPlaybackBookmark()
    private struct WorkspaceID: Hashable {
        let storage: ObjectIdentifier?
        let manifest: String?
    }
    var body: some View {
        CameraWorkspace(store:store,session:session,tab:$tab,sceneState:sceneState,playback:playback)
            .id(WorkspaceID(storage:store.storage.map(ObjectIdentifier.init),manifest:store.storage?.workspaceManifest(session)))
            .environmentObject(frameInspector)
            .onChange(of:tab) { _,next in
                if next != .video { playback.frame = nil }
                sceneState.hover.clear()
            }
    }
}

struct CameraWorkspace: View {
    @ObservedObject var store: AppStore
    let session: SessionRecord

    @StateObject private var model = ViewportModel()
    @EnvironmentObject private var frameInspector: FrameInspectorState
    @Binding var tab: DockTab
    @ObservedObject var sceneState: ScenePanelState
    var playback = VideoPlaybackBookmark()
    @State private var isLeaving = false
    @State private var nameDraft: String?
    @State private var incomingImages: [PhotoInput]?
    @State private var draftPhoto: PhotoDraft?
    @State private var loadingPhoto = false
    @State private var committingPhoto = false
    @State private var cropError: String?
    @State private var panel: WorkspacePanel?
    @State private var typing = false
    @State private var windowWidth: CGFloat = 1200
    @State private var inspectorNarrowOpen = false
    @AppStorage("viewfinder.inspector.open") private var inspectorPreferred = true
    private var projectName: String {
        store.currentProject?.name ?? "Film Scene"
    }

    private var sceneAvailable: Bool { !session.usesStartPage || session.viewfinderStart?.poseJob != nil }
    private var inspectorAvailable: Bool { session.hasPhotoStrip }
    private var narrow: Bool { windowWidth < Self.collapseBelow }
    private var inspectorShown: Bool { inspectorAvailable && (frameInspector.isReplacing || (narrow ? inspectorNarrowOpen : inspectorPreferred)) }
    /// The saved focus region while the reconstruct inspector is editing it; drives the left region pane.
    private var editingRegion: SplatRegion? {
        guard model.editingSplatRegion, session.displayedSplat == nil,
              let region = session.splatRegion, region.valid else { return nil }
        return region
    }
    private var dockDisabled: Bool { model.reading == nil || model.problem != nil || loadingPhoto || store.transfer != nil }
    /// Below this window width the inspector collapses so the viewer keeps its room.
    static let collapseBelow: CGFloat = 1100

    private func show(_ next: WorkspacePanel?) {
        guard !frameInspector.isPicking else { return }
        model.run("stop")
        panel = next
        if next == nil { model.focus() }
    }

    private func toggleScene() {
        guard !frameInspector.isPicking else { return }
        if panel != nil { show(nil) }
        sceneState.toggle()
    }

    private func toggleInspector() {
        guard !frameInspector.isReplacing else { return }
        withAnimation(.snappy(duration: 0.22)) {
            if narrow { inspectorNarrowOpen.toggle() } else { inspectorPreferred.toggle() }
        }
    }

    private var viewer: some View {
        VStack(spacing: 0) {
            if !session.usesStartPage {
                ViewerHeader(model: model, panel: panel, ready: model.reading != nil && model.problem == nil,
                             refs: session.viewfinderMedia?.referenceFrames != nil,
                             editingRegion: editingRegion != nil, show: show)
                    .disabled(store.transfer != nil)
            }
            ZStack(alignment: .top) {
                Viewport(model:model, session:session, sceneFolder:nil, splat:session.visibleSplat(panelOpen:tab == .reconstruct) == nil ? nil : store.splatURL(for:session),
                         batchRunning:session.jobs.batch.map { store.generationTasks[$0.id] != nil } ?? false, referenceStorage:store.storage)
                    .frame(maxWidth:.infinity,maxHeight:.infinity)
                if let transfer = store.transfer, !store.exporting {
                    HStack { ProgressView().controlSize(.small); Text(transfer) }
                        .padding(10).toolSurface().padding(.top,14)
                }
                if session.usesStartPage && model.problem == nil {
                    ViewfinderStartPanel(store: store, session: session, nameDraft: $nameDraft,
                                         confirmName: confirmName, incomingImages: $incomingImages)
                        .onDrop(of:[UTType.fileURL, .image],isTargeted:nil,perform:receiveStartDrop)
                        .frame(maxWidth:.infinity,maxHeight:.infinity).disabled(store.transfer != nil)
                }
                if model.loadingSplat != nil && !model.hasLoadedSplat {
                    HStack { SplatSpinner(); Text("正在加载高斯场景") }.padding(12).toolSurface()
                        .frame(maxWidth:.infinity,maxHeight:.infinity).allowsHitTesting(false)
                }
                if tab == .video, model.videoOutput, let take = session.activeVideo?.output {
                    VideoPreview(model:model,store:store,session:session,take:take)
                }
                if tab == .video && !model.videoFull && session.videos.contains(where:{!$0.takes.isEmpty}) {
                    VideoResults(store:store,model:model,session:session)
                        .padding(.trailing,12).padding(.bottom,10)
                        .frame(maxWidth:.infinity,maxHeight:.infinity,alignment:.bottomTrailing)
                }
                if sceneAvailable, sceneState.open, panel == nil {
                    GeometryReader { geo in
                        SceneTreePanel(state:sceneState,store:store,model:model,session:session,
                                       maxHeight:geo.size.height-20)
                            .padding(.leading,10).padding(.top,10)
                            .frame(maxWidth:.infinity,maxHeight:.infinity,alignment:.topLeading)
                    }
                }
                if tab == .render && session.hasPhotoStrip {
                    FrameInspectorOverlay(model:model)
                }
                if let problem = model.problem, !(frameInspector.isPicking && frameInspector.pickerView == .coverage) {
                    VStack(spacing: 12) {
                        Text(problem)
                        Button("重新载入取景框") { model.reload() }
                    }.foregroundStyle(StudioTheme.text1).buttonStyle(StudioButtonStyle()).padding(20).studioPopoverSurface(radius: 10).padding(.top,80)
                }
            }
            .background(StudioTheme.surround)
            .clipped()
            if !session.usesStartPage && !session.hasPhotoStrip {
                LensBar(model:model,ready:model.reading != nil && model.problem == nil)
            }
        }
        .frame(maxWidth: .infinity, maxHeight: .infinity)
    }

    private var workspace: some View {
        VStack(spacing: 0) {
            WorkspaceToolbar(store: store, model: model, session: session, frames: store.frames(for: session),
                             projectName: projectName, sceneOpen: sceneState.open, sceneAvailable: sceneAvailable,
                             panel: panel, inspectorOpen: inspectorShown, inspectorAvailable: inspectorAvailable,
                             idle: store.transfer == nil && !typing, ready: model.reading != nil && model.problem == nil,
                             show: show, toggleScene: toggleScene, toggleInspector: toggleInspector,
                             leave: leaveToHome, rename: { store.editName($0) }, leaving: isLeaving)
                .disabled(frameInspector.isPicking)
            VStack(spacing: 0) {
                HStack(spacing: 0) {
                    if let region = editingRegion {
                        SplatRegionEditor(store: store, model: model, session: session, region: region)
                            .frame(width: SplatRegionEditor.width)
                            .disabled(store.transfer != nil)
                            .transition(.move(edge: .leading).combined(with: .opacity))
                        Rectangle().fill(StudioTheme.seam).frame(width: 1)
                    }
                    viewer
                    if inspectorShown {
                        Rectangle().fill(StudioTheme.seam).frame(width: 1)
                        ViewfinderDock(store:store,model:model,session:session,frames:store.frames(for:session),
                                       tab:$tab,receive:receive,remove:remove,playback:playback,
                                       openPalette:{ show(panel == .palette ? nil : .palette) })
                            .frame(width: ViewfinderDock.width)
                            .disabled(dockDisabled && !frameInspector.isReplacing)
                            .transition(.move(edge: .trailing).combined(with: .opacity))
                    }
                }
                if session.hasPhotoStrip {
                    Rectangle().fill(StudioTheme.seam).frame(height: 1)
                    PhotoStrip(store:store,model:model,session:session,frames:store.frames(for:session),
                               receive:receive,remove:remove)
                        .frame(height: PhotoStrip.height)
                        .disabled(dockDisabled && !frameInspector.isPicking)
                }
            }
            .overlay {
                if sceneAvailable {
                    WorkspacePanelLayer(store: store, model: model, session: session, scene: sceneState,
                                        panel: $panel, typing: $typing, editingRegion: editingRegion != nil,
                                        inspectorWidth: inspectorShown ? ViewfinderDock.width + 1 : 0,
                                        show: show, toggleScene: toggleScene)
                        .allowsHitTesting(panel != nil)
                }
            }
        }
        .background(StudioTheme.seam)
        .onGeometryChange(for: CGFloat.self) { $0.size.width } action: { width in
            if (width < Self.collapseBelow) != narrow { inspectorNarrowOpen = false }
            windowWidth = width
        }
    }

    private var regionOverlay: SplatRegion? {
        guard tab == .reconstruct, model.editingSplatRegion, model.reading != nil, model.problem == nil,
              session.displayedSplat == nil, session.viewfinderMedia?.referenceFrames != nil,
              let region = session.splatRegion, region.valid else { return nil }
        return region
    }

    private var readyPickerRequest: InspectorReportRequest? {
        guard frameInspector.isPicking, model.reading != nil, model.problem == nil,
              model.appliedReferenceManifest == session.viewfinderMedia?.referenceFrames else { return nil }
        return frameInspector.pickerReportRequest
    }

    private var trackedWorkspace: some View {
        workspace
        .task(id:readyPickerRequest) { [request=readyPickerRequest] in
            if let request { await frameInspector.loadPickerCoverage(request,model:model) }
        }
        .onChange(of:frameInspector.isPicking) { _, picking in
            model.run("referencePickMode",argument:String(picking))
        }
        .onChange(of:frameInspector.isReplacing) { _, replacing in
            if replacing { tab = .render; panel = nil; sceneState.open = false }
        }
        .onChange(of:inspectorShown) { _, shown in if !shown { frameInspector.clearInspection() } }
        .onChange(of:regionOverlay) { _,overlay in model.showSplatRegion(overlay) }
        .onChange(of:sceneState.open) { _,open in
            model.sceneHierarchyOpen = open
            model.run("sceneTreeOpen",argument:String(open))
            if open, sceneState.selection.isEmpty, model.reading != nil {
                sceneState.photosChanged(model.selection,in:store.sceneEdit(session),active:model.selectedFrame)
            }
        }
        .onChange(of:tab) { old,next in
            if next != .render { frameInspector.clearInspection() }
            if old == .video && next != .video { refreshSceneHelpers(resetVideoMode:true) }
        }
        .onChange(of:session.pendingMultiPhoto?.requestID) { old, new in
            if let old, old != new {
                sceneState.selection.removeAll { $0 == "intake:" + old.uuidString }
            }
        }
        .onChange(of:sceneState.selection) { _,_ in refreshSceneSelection() }
        .onChange(of:model.selectedRender) { _,id in
            if id != nil { sceneState.selection.removeAll() }
        }
        .onChange(of:model.selection) { _,ids in
            if sceneState.open || ids.isEmpty == false {
                sceneState.photosChanged(ids,in:store.sceneEdit(session),active:model.selectedFrame)
            }
        }
        .onChange(of:model.reading != nil) { _,ready in
            if ready {
                refreshSceneHelpers()
                model.run("referencePickMode",argument:String(frameInspector.isPicking))
            }
        }
        .onChange(of:session.sceneHierarchy) { _,_ in refreshSceneHelpers() }
        .onChange(of:session.videos.map(\.geometry)) { _,_ in refreshSceneHelpers() }
        .onChange(of:session.videos.flatMap(\.takes).filter(\.done).map(\.id)) { before,after in
            let ready = Set(after).subtracting(before)
            sceneState.unread.formUnion(session.videos.filter { $0.takes.contains { ready.contains($0.id) } }.map(\.id))
        }
    }

    var body: some View {
        trackedWorkspace
        .onChange(of:model.splatError) { _,error in
            if let error {
                store.bannerError = error
                store.displaySplat(nil,in:session.id)
            }
        }
        .sheet(item:$draftPhoto) { draft in
            photoImportSheet(draft)
        }
        .ignoresSafeArea(.all, edges: .top)
        .onAppear { bindWorkspaceActions() }
        .onChange(of:session.viewfinderMedia?.referenceFrames) { _,_ in
            model.changeReferenceSource(session,owner:store.storage)
            bindWorkspaceActions()
        }
        .onChange(of:model.appliedReferenceManifest) { _,manifest in
            if MCPService.shared.viewport === model { MCPService.shared.boundManifest = manifest }
            if manifest != nil, manifest == session.viewfinderMedia?.referenceFrames {
                frameInspector.refreshPickingView(model:model)
            }
        }
    }

    private func bindWorkspaceActions() {
        model.sceneHierarchyOpen = sceneState.open
        model.restoreSceneSelection = { refreshSceneSelection(reveal:false) }
        model.sceneCommand = sceneCommand
        model.sceneKeyCommand = handleSceneKey
        model.sceneVideoEvent = observeSceneVideo
        model.scenePhotoPick = { i,toggle,range in
            guard currentRevision, let live = store.editingSession, live.id == session.id, sceneState.open else { return }
            let edit = store.sceneEdit(live)
            guard edit.frames.indices.contains(i) else { return }
            var modifiers: NSEvent.ModifierFlags = []
            if toggle { modifiers.insert(.command) }
            if range { modifiers.insert(.shift) }
            sceneState.select(SceneHierarchy.photoID(edit.frames[i]),in:edit.tree,modifiers:modifiers)
            let display = Set(sceneState.selection.compactMap(edit.frameIndex))
            sceneState.viewportSelection = display
        }
        model.scenePhotoHover = { i in
            let e = store.sceneEdit(session)
            let id = i.flatMap { e.frames.indices.contains($0) ? SceneHierarchy.photoID(e.frames[$0]) : nil }
            sceneState.hover.pointInViewport(id)
        }
        sceneState.hover.highlightViewport = { [weak viewport = model, weak appStore = store] id in
            let photo = id.flatMap { $0.hasPrefix("photo:") ? appStore?.sceneEdit(session).frameIndex($0) : nil }
            let video = id.flatMap { $0.hasPrefix("photo:") ? nil : SceneHierarchy.uuid($0) }
            viewport?.setSceneHover(photo:photo,video:video)
        }
        store.importCameraPath = { sceneCommand("import") }
        store.confirmImportName = session.usesStartPage ? confirmName : nil
        model.editHistory = { [weak store = store] redo in if !frameInspector.isPicking { store?.moveHistory(redo:redo) } }
        model.toggleFrames = { indices in if currentRevision && !frameInspector.isPicking { store.toggleFrames(indices) } }
        MCPService.shared.viewport = model
        MCPService.shared.localEditInspector = frameInspector
        MCPService.shared.boundStorage = store.storage
        MCPService.shared.boundSession = session.id
        MCPService.shared.boundManifest = model.appliedReferenceManifest
        store.captureObservation = { [weak model = model] in await model?.capturePose() }
        model.receiveFile = receive
        model.deleteFrames = remove
        model.removeRender = { target in
            if currentRevision { store.removeTarget(target,session:session.id) }
        }
        let origin = store.storage
        store.replayFrames = { [weak model = model] edits in model?.applyFrames(edits) }
        model.commitSplatRegion = { [weak store = store, weak origin] previous,box in
            guard let store, store.storage === origin, currentRevision, let live = store.editingSession,
                  live.id == session.id, live.displayedSplat == nil, live.splatRegion == previous,
                  live.viewfinderMedia?.referenceFrames == session.viewfinderMedia?.referenceFrames else { return false }
            return store.setSplatRegion(box,in:live.id)
        }
        model.commitSceneHandles = { [weak store = store, weak origin] changes in
            guard let store, store.storage === origin, currentRevision, let live = store.editingSession, live.id == session.id,
                  live.viewfinderMedia?.referenceFrames == session.viewfinderMedia?.referenceFrames else { return false }
            return store.changeScene(live.id,"调整场景变换") { $0.transformHandles(changes) }
        }
        model.commitFrames = { [weak store = store, weak origin] edits in
            guard let store, store.storage === origin, currentRevision, store.editingSession?.id == session.id,
                  store.editingSession?.viewfinderMedia?.referenceFrames == session.viewfinderMedia?.referenceFrames else { return false }
            return store.editFrames(edits)
        }
        model.poseChanged = { [weak origin] pose in
            guard !frameInspector.isReplacing, store.storage === origin, currentRevision, store.editingSession?.id == session.id,
                  store.editingSession?.viewfinderMedia?.referenceFrames == session.viewfinderMedia?.referenceFrames,
                  store.editingSession?.cameraState != pose else { return }
            _ = store.saveEditor(.init(sessionID: session.id, name: nil, pose: pose, preview: nil))
        }
        store.captureEditor = {
            guard !store.isCreatingSession else { return nil }
            return await captureChanges()
        }
    }

    private func refreshSceneSelection(reveal: Bool = true) {
        guard let live = store.editingSession, live.id == session.id, model.reading != nil else { return }
        let edit = store.sceneEdit(live)
        let selection = sceneState.selection
        let ids = selection.compactMap(edit.frameIndex)
        if Set(ids) != model.selection { sceneState.viewportSelection = Set(ids) }
        model.run("selectScenePhotos",argument:model.videoJSON(ids))
        let mixed = selection.count > 1 && (ids.count != selection.count || edit.tree.roots(selection).count != selection.count)
        if mixed || edit.tree.node(selection.last)?.kind == .group {
            model.run("selectSceneBranch",argument:model.videoJSON(selection))
            return
        }
        if let id = selection.last, let row = edit.tree.node(id) {
            let pathID = row.kind == .path ? id : row.kind == .camera && row.camera == nil ? row.parent : nil
            if let pathID, let index = edit.pathIndex(pathID) {
                let path = live.scenePath(edit.paths[index])
                if reveal {
                    store.selectVideoPath(path.id,in:live.id)
                    sceneState.unread.remove(path.id)
                    if tab == .video {
                        let output = row.kind == .path && path.output != nil
                        if model.videoOutput != output { model.resetVideo(); model.videoOutput = output }
                    }
                }
                model.run("selectSceneVideo",argument:model.videoJSON(path.id)+","+model.videoJSON(selection.compactMap(SceneHierarchy.uuid)))
            } else if let key = row.camera {
                model.run("selectSceneVideo",argument:model.videoJSON(key.id)+","+model.videoJSON([key.id]))
            } else {
                model.run("clearSceneVideoSelection")
            }
        } else {
            model.run("clearSceneVideoSelection")
        }
    }

    private func refreshSceneHelpers(resetVideoMode: Bool = false) {
        guard model.reading != nil, let live = store.editingSession, live.id == session.id else { return }
        let edit = store.sceneEdit(live)
        let protected = edit.tree.protectedIDs
        let locked = edit.frames.indices.filter { protected.contains(SceneHierarchy.photoID(edit.frames[$0])) }
        model.run("setSceneHierarchy",argument:model.videoJSON(edit.tree.handleNodes(edit.frames)))
        model.setScenePhotoLocks(locked)
        model.setScenePhotoOrder(edit.photoOrder)
        if tab != .video {
            let pixels = (live.workFormat ?? .wide).pixels
            let paths = live.videos.map { live.scenePath($0).geometry } + live.detachedSceneCameras
            model.setSceneVideoHelpers(paths,pixels:pixels,resetVideoMode:resetVideoMode)
        }
        if sceneState.open || live.sceneHierarchy != nil || !sceneState.selection.isEmpty {
            let intake = live.pendingMultiPhoto?.requestID ?? live.pendingPhoto?.requestID ??
                (live.usesStartPage ? live.viewfinderStart?.poseJob?.requestID : nil)
            let activeIntake = intake.map { "intake:" + $0.uuidString }
            let valid = sceneState.selection.filter { edit.tree.node($0) != nil || $0 == activeIntake }
            if valid != sceneState.selection { sceneState.selection = valid }
            if valid.isEmpty && sceneState.viewportSelection == nil && model.selection.count > 0 {
                sceneState.photosChanged(model.selection,in:edit,active:model.selectedFrame)
            } else {
                refreshSceneSelection(reveal:false)
            }
        }
    }

    private func sceneCommand(_ action: String) {
        guard currentRevision, let live = store.editingSession else { return }
        let ids = sceneState.selection
        let edit = store.sceneEdit(live)
        switch action {
        case "rename":
            if let id = ids.last, edit.tree.node(id) != nil {
                sceneState.open = true
                sceneState.rename = id
            }
        case "recall":
            guard let id = ids.last else { return }
            if let i = edit.frameIndex(id) { model.recall(i); return }
            if let (key,path) = edit.camera(id) {
                let pixels = (live.workFormat ?? .wide).pixels
                let fov = path?.fov ?? edit.tree.node(id)?.fov ?? model.reading?.fov ?? 50
                let fy = Double(pixels[1])/2/tan(fov * .pi/360)
                let camera = RenderCamera(intrinsics:.init(width:pixels[0],height:pixels[1],fx:fy,fy:fy,cx:Double(pixels[0])/2,cy:Double(pixels[1])/2),
                    extrinsics:path?.mapScenePose(key.pose) ?? key.pose)
                model.resetVideo()
                model.videoOutput = false
                model.run("videoRecall",argument:model.videoJSON(camera))
            }
        case "clear":
            sceneState.selection.removeAll()
            model.run("clearSelection")
        case "copy":
            sceneState.clips = edit.clip(ids,toRoot:true)
        case "duplicate","paste":
            var added = [String]()
            let duplicate = action == "duplicate"
            if store.changeScene(live.id,duplicate ? "创建场景副本" : "粘贴场景对象", { e in
                added = e.paste(duplicate ? e.clip(ids,toRoot:false) : sceneState.clips,duplicate:duplicate)
                return !added.isEmpty
            }) { sceneState.selection = added }
        case "delete":
            if ids.contains(where:{ $0.hasPrefix("intake:") }) {
                if let job = live.pendingMultiPhoto {
                    if ids.contains("intake:" + job.requestID.uuidString) { store.cancelMultiImage(live.id) }
                } else { store.cancelPhoto(live.id) }
                sceneState.selection.removeAll()
                return
            }
            if store.changeScene(live.id,"删除场景对象",{ $0.delete(ids) }) { sceneState.selection.removeAll() }
        case "hide":
            store.changeScene(live.id,"切换显隐") { $0.tree.toggle(ids) }
        case "solo":
            store.changeScene(live.id,"切换 Solo") { e in
                e.tree.solo.isEmpty ? e.tree.toggleSolo(ids) : e.tree.exitSolo()
            }
        case "group":
            let group = "group:" + UUID().uuidString
            if store.changeScene(live.id,"新建分组", { e in
                let suggested = ids.last.flatMap { e.tree.node($0) }.flatMap { $0.kind == .group ? $0.id : nil }
                let parent = suggested.flatMap { e.tree.inheritedLock($0) ? nil : $0 }
                let existing = Set(e.tree.children(parent).map(\.name))
                let name = (1...Int.max).lazy.map { "分组 \($0)" }.first { !existing.contains($0) } ?? "分组"
                e.tree.nodes.append(.init(id:group,kind:.group,parent:parent,name:name))
                return true
            }) { sceneState.selection = [group]; sceneState.rename = group }
        case "camera","path","orbit":
            addSceneCamera(action)
        case "import":
            let panel = NSOpenPanel()
            panel.allowedContentTypes = [.json,UTType(filenameExtension:"fbx") ?? .data]
            guard let window = model.web?.window else { return }
            panel.beginSheetModal(for:window) { result in
                if result == .OK, let url = panel.url { importScenePath(url) }
            }
        default: break
        }
    }

    private func addSceneCamera(_ action: String) {
        let owner = store.storage
        Task {
            do {
                let camera = try await model.renderCamera(session.workFormat ?? .wide)
                guard currentRevision, owner === store.storage else { return }
                let fov = min(90,max(25,model.reading?.fov ?? 50))
                if action == "camera" {
                    let key = VideoPath.Key(pose:camera.extrinsics)
                    let id = SceneHierarchy.keyID(key.id)
                    if store.changeScene(session.id,"新建相机", { edit in
                        let parent = sceneState.selection.last.flatMap { edit.tree.node($0) }.flatMap {
                            edit.tree.inheritedLock($0.id) ? nil : $0.id
                        }
                        let number = edit.tree.nodes.filter { $0.kind == .camera }.count+1
                        edit.tree.nodes.append(.init(id:id,kind:.camera,parent:parent,name:"相机 \(number)",camera:key,fov:fov))
                        edit.relocateCameras()
                        return true
                    }) { sceneState.selection = [id] }
                } else {
                    let orbit = action == "orbit"
                    let prefix = orbit ? "环绕" : "相机路径"
                    var n = 1
                    let names = Set(store.editingSession?.videos.map(\.name) ?? [])
                    while names.contains("\(prefix) \(n)") { n += 1 }
                    var path = VideoPath(name:"\(prefix) \(n)",root:camera.extrinsics,radius:orbit ? 3 : nil,
                        fov:fov,closed:orbit)
                    if !orbit { path.keys = [.init(pose:camera.extrinsics)] }
                    insertScenePath(path)
                }
            } catch { store.bannerError = error.localizedDescription }
        }
    }

    private func insertScenePath(_ path: VideoPath) {
        let id = SceneHierarchy.pathID(path.id)
        if store.changeScene(session.id,"新建相机路径", { edit in
            edit.paths.append(path)
            edit.tree.reconcile(frames:edit.frames,hidden:[],paths:edit.paths)
            return true
        }) {
            store.selectVideoPath(path.id,in:session.id)
            sceneState.selection = [id]
            sceneState.open = true
        }
    }

    private func importScenePath(_ url: URL) {
        Task {
            do {
                let path = try await model.parseVideoPath(url)
                guard currentRevision else { return }
                insertScenePath(path)
                tab = .video
            } catch { store.bannerError = "导入相机路径失败。" + error.localizedDescription }
        }
    }

    private func handleSceneKey(_ e: NSEvent) -> Bool {
        guard let window = e.window, window === model.web?.window, window.isKeyWindow,
              window.attachedSheet == nil, NSApp.modalWindow == nil, !(window.firstResponder is NSTextView) else { return false }
        let flags = e.modifierFlags.intersection([.command,.control,.option,.shift])
        if frameInspector.isPicking {
            guard e.keyCode == 49, flags.isEmpty else { return false }
            if !e.isARepeat {
                frameInspector.setPickerView(frameInspector.pickerView == .camera ? .coverage : .camera,model:model)
            }
            return true
        }
        guard model.problem == nil, store.transfer == nil else { return false }
        if e.keyCode == 9 && flags == .command {
            let board = NSPasteboard.general
            if let input = PhotoInput.onPasteboard(board,multiple:true) {
                if !e.isARepeat { receive(input) }
                return true
            }
            if board.types?.contains(.fileURL) == true { return false }
        }
        if model.editingSplatRegion, window.firstResponder === model.web, flags.isEmpty,
           [4,51,117].contains(e.keyCode) { return true }
        // ` (no modifiers) collapses or expands the inspector like the toolbar button.
        // Text fields keep the character: the field editor is an NSTextView and is excluded above.
        if flags.isEmpty, e.charactersIgnoringModifiers == "`", !session.usesStartPage, inspectorAvailable {
            if !e.isARepeat { toggleInspector() }
            return true
        }
        let selected = !sceneState.selection.isEmpty
        let treeActive = sceneState.open || sceneState.selection.contains { !$0.hasPrefix("photo:") }
        let key: String
        switch (e.keyCode,flags) {
        case (3,.option) where selected: key = "recall"
        case (15,.option) where selected: key = "rename"
        case (8,.command) where selected: key = "copy"
        case (9,.command) where !sceneState.clips.isEmpty: key = "paste"
        case (2,.command) where selected: key = "duplicate"
        case (4,[]) where selected && treeActive: key = "hide"
        case (51,[]) where selected && treeActive, (117,[]) where selected && treeActive: key = "delete"
        default: return false
        }
        if !e.isARepeat { sceneCommand(key) }
        return true
    }

    private func observeSceneVideo(_ event: ViewportModel.VideoAction) -> Bool {
        guard let live = store.editingSession, live.id == session.id else { return false }
        let pathID = SceneHierarchy.pathID(event.path)
        if event.action == "hover" {
            sceneState.hover.pointInViewport(event.keys?.first.map(SceneHierarchy.keyID) ?? (event.index == 0 ? pathID : nil),video:true)
            return true
        }
        let edit = store.sceneEdit(live)
        switch event.action {
        case "treeSelection":
            if let keys = event.keys, !keys.isEmpty {
                sceneState.selection = keys.map(SceneHierarchy.keyID)
            } else if edit.tree.node(pathID) != nil {
                sceneState.selection = [pathID]
            } else if let row = edit.tree.node(SceneHierarchy.keyID(event.path)) {
                sceneState.selection = [row.id]
            }
            return true
        case "edit" where tab != .video || edit.tree.node(pathID) == nil:
            guard let keys = event.keys, let poses = event.poses, keys.count == poses.count else { return true }
            store.changeScene(live.id,"调整相机机位") { edit in
                let touched = zip(keys,poses).map { (SceneHierarchy.keyID($0),$1) }
                    .filter { id,pose in edit.camera(id).map { $0.0.pose != pose } ?? false }
                guard !touched.isEmpty, !touched.contains(where:{ edit.tree.protected($0.0) }) else { return false }
                for (id,pose) in touched {
                    let world = edit.camera(id)?.1?.mapScenePose(pose) ?? pose
                    guard edit.transform(id,to:.init(position:world.position,quaternion:world.quaternion,scale:[1,1,1])) else { return false }
                }
                return true
            }
            return true
        case "parent" where tab != .video || edit.tree.node(pathID) == nil:
            if let transform = event.transform {
                let id = edit.tree.node(pathID) != nil ? pathID : SceneHierarchy.keyID(event.path)
                store.changeScene(live.id,"调整场景变换") { $0.transform(id,to:transform) }
            }
            return true
        case "select" where tab != .video:
            if edit.tree.node(pathID) != nil { store.selectVideoPath(event.path,in:live.id) }
            return true
        default: return false
        }
    }

    private var currentRevision: Bool {
        store.editingSession?.id == session.id &&
        store.editingSession?.viewfinderMedia?.referenceFrames == session.viewfinderMedia?.referenceFrames &&
        model.appliedReferenceManifest == session.viewfinderMedia?.referenceFrames
    }

    private func remove(_ indices: Set<Int>) {
        guard currentRevision else { return }
        Task {
            let pose = await model.capturePose()
            guard currentRevision else { return }
            store.deleteFrames(indices,pose:pose)
        }
    }

    private func photoImportSheet(_ draft: PhotoDraft) -> some View {
        VStack(alignment: .leading) {
            switch draft.content {
            case .single(let photo):
                PhotoCropView(photo: photo, locked: draft.format, busy: committingPhoto,
                              cancel: { draftPhoto = nil }) { format, position in
                    commitPhoto {
                        try await store.confirmSinglePhoto(photo, format: format, position: position,
                                                          for: session.id, anchor: draft.anchor)
                    }
                }
            case .multiple(let preview):
                MultiImageStart(preview: preview, locked: draft.format, busy: committingPhoto,
                                autoCaption: false, appending: true, back: { draftPhoto = nil }) { format, positions in
                    commitPhoto {
                        try await store.confirmMultiPhoto(preview, format: format, positions: positions,
                                                         for: session.id, anchor: draft.anchor)
                    }
                }
            }
            if let cropError { Text(cropError).foregroundStyle(.orange) }
        }
        .padding(20).frame(width:570).interactiveDismissDisabled(committingPhoto)
    }

    private func commitPhoto(_ action: @escaping @MainActor () async throws -> Void) {
        guard !committingPhoto else { return }
        committingPhoto = true
        Task {
            defer { committingPhoto = false }
            do {
                try await action()
                draftPhoto = nil
            } catch { cropError = error.localizedDescription }
        }
    }

    private func receiveStartDrop(_ providers: [NSItemProvider]) -> Bool {
        guard currentRevision, store.canImport, !loadingPhoto, let input = PhotoInput.drop(providers) else { return false }
        receive(input)
        return true
    }

    private func receive(_ input: PhotoInput) {
        guard currentRevision, !loadingPhoto, draftPhoto == nil, store.canImport else { return }
        loadingPhoto = true
        let owner = store.storage
        Task {
            defer { loadingPhoto = false }
            do {
                // Freeze the anchor before any provider loads, even when dragging a large group.
                let multiple = input.count > 1
                let anchor = session.hasPhotoStrip ? try await model.intakeAnchor(multiple: multiple) : nil
                let sources = multiple ? try await input.resolvedGroup() : [try await input.resolve()]
                guard store.storage === owner, currentRevision, store.canImport, let first = sources.first else { return }
                if !multiple, case .file(let url) = first {
                    switch url.pathExtension.lowercased() {
                    case "fbx", "json": importScenePath(url); return
                    case "zip": store.importPackage(url, into: session.id); return
                    default: break
                    }
                }
                if session.usesStartPage {
                    incomingImages = sources
                    return
                }
                guard let anchor else { throw ProjectFileError("请在空间参考中追加照片。") }
                let frames = store.frames(for:session)
                var format = session.workFormat
                if let first = frames.first {
                    guard let locked = WorkFormat.allCases.first(where: { $0.pixels == [first.width,first.height] }) else {
                        throw ProjectFileError("当前参考帧尺寸不在 Atlas 的四档分辨率中，可追加同尺寸 ZIP。")
                    }
                    format = locked
                }
                let content: PhotoDraft.Content
                if multiple {
                    content = .multiple(try await PhotoInput.previewGroup(sources))
                } else {
                    let photo = try await Task.detached(priority:.userInitiated) { try first.decode() }.value
                    content = .single(photo)
                }
                guard store.storage === owner, currentRevision, store.canImport else { return }
                cropError = nil
                draftPhoto = PhotoDraft(content:content,anchor:anchor,format:format)
            } catch { if currentRevision { store.bannerError = error.localizedDescription } }
        }
    }

    private func captureChanges() async -> AppStore.EditorChanges {
        if frameInspector.isReplacing {
            let pose = frameInspector.originalObservation(in:store.sceneEdit(session).frames) ?? session.cameraState
            return .init(sessionID:session.id,name:nameDraft,pose:pose,preview:nil)
        }
        let (pose, preview) = session.usesStartPage ? (nil, nil) : await model.captureStateAndSnapshot()
        return AppStore.EditorChanges(sessionID: session.id, name: nameDraft, pose: pose, preview: preview)
    }

    private func confirmName() -> Bool {
        guard let nameDraft else { return true }
        if !nameDraft.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty,
           !store.renameSession(session.id, to: nameDraft) { return false }
        self.nameDraft = nil
        return true
    }

    private func leaveToHome() {
        guard !frameInspector.isPicking else { return }
        guard !isLeaving else { return }
        if session.usesStartPage {
            if !store.isCreatingSession && !confirmName() { return }
            store.returnHome()
            return
        }
        isLeaving = true
        model.run("stop")
        let origin = store.storage
        Task {
            defer { isLeaving = false }
            let changes = await captureChanges()
            guard store.storage === origin, store.editingSession?.id == session.id else { return }
            // A completed import already captured the camera and replaced this viewport.
            if !currentRevision || store.saveEditor(changes) { store.returnHome() }
        }
    }
}

struct HeaderIconButton: View {
    let systemImage: String
    let isActive: Bool
    let helpText: String
    let action: () -> Void

    @State private var isHovered = false

    var body: some View {
        Button(action: action) {
            Image(systemName: systemImage)
                .font(.system(size: 12.5, weight: .medium))
                .foregroundStyle(isActive || isHovered ? StudioTheme.text1 : StudioTheme.text2)
                .frame(width: 26, height: 24)
                .background(
                    isActive ? StudioTheme.active : isHovered ? StudioTheme.hover : .clear,
                    in: RoundedRectangle(cornerRadius: 5, style: .continuous)
                )
                .contentShape(RoundedRectangle(cornerRadius: 5, style: .continuous))
        }
        .buttonStyle(.plain)
        .help(helpText)
        .accessibilityLabel(helpText)
        .onHover { isHovered = $0 }
    }
}

// MARK: - Upcoming Tool Workspace (Relight / Splat to mesh)

struct UpcomingToolWorkspace: View {
    @ObservedObject var store: AppStore
    let session: SessionRecord
    @State private var isBackHovered = false

    var body: some View {
        ZStack(alignment: .top) {
            StudioTheme.surround
                .ignoresSafeArea()

            VStack {
                Spacer()
                VStack(spacing: 16) {
                    RoundedRectangle(cornerRadius: 14, style: .continuous)
                        .fill(session.tool.accentColor.opacity(0.20))
                        .frame(width: 64, height: 64)
                        .overlay {
                            Image(systemName: session.tool.icon)
                                .font(.system(size: 26, weight: .medium))
                                .foregroundStyle(session.tool.accentColor)
                        }
                        .overlay(
                            RoundedRectangle(cornerRadius: 14, style: .continuous)
                                .strokeBorder(session.tool.accentColor.opacity(0.42), lineWidth: 0.75)
                        )

                    Text("\(session.tool.displayName) · \(session.name)")
                        .font(.system(size: 22, weight: .semibold))
                        .tracking(-0.3)

                    Button {
                        store.returnHome()
                    } label: {
                        Text("返回首页")
                            .font(.system(size: 13, weight: .semibold))
                            .foregroundStyle(StudioTheme.goText)
                            .padding(.horizontal, 18)
                            .padding(.vertical, 9)
                            .background(
                                StudioTheme.go,
                                in: RoundedRectangle(cornerRadius: 8, style: .continuous)
                            )
                    }
                    .buttonStyle(.plain)
                    .padding(.top, 6)
                }
                .padding(32)
                Spacer()
            }

            ZStack(alignment: .leading) {
                WindowDragStrip()
                Button {
                    store.returnHome()
                } label: {
                    HStack(spacing: 5) {
                        Image(systemName: "chevron.left")
                            .font(.system(size: 11.5, weight: .semibold))
                        Text("首页")
                            .font(.system(size: 13, weight: .medium))
                    }
                    .foregroundStyle(isBackHovered ? StudioTheme.text1 : StudioTheme.text2)
                    .padding(.horizontal, 8)
                    .padding(.vertical, 5)
                    .background(
                        isBackHovered ? StudioTheme.hover : .clear,
                        in: RoundedRectangle(cornerRadius: 6, style: .continuous)
                    )
                    .contentShape(RoundedRectangle(cornerRadius: 6, style: .continuous))
                }
                .buttonStyle(.plain)
                .padding(.leading, 80)
                .onHover { isBackHovered = $0 }
            }
            .frame(height: 40)
        }
        .ignoresSafeArea(.all, edges: .top)
    }
}

struct ShortcutSheet: View {
    private let shortcuts = [
        ("W / S · A / D", "水平前后、左右移动"), ("Q / E", "升高、降低机位"),
        ("⇧ + 移动键", "慢速微调"), ("← → · ↑ ↓", "原地摇摄、俯仰"),
        (", / .", "上一张、下一张照片"), ("[ / ]", "左右倾斜"), ("左拖 / 右拖", "绕按下处环绕、平移画面"),
        ("滚轮 / 双指滚动", "改变焦距"), ("捏合 / ⌃ 滚轮", "沿光轴推拉机位"),
        ("⌘0", "显示全部")
    ]
    var body: some View {
        VStack(alignment: .leading, spacing: 14) {
            Text("取景操作").font(.system(size: 14, weight: .semibold))
            Grid(alignment: .leading, horizontalSpacing: 22, verticalSpacing: 8) {
                ForEach(shortcuts, id: \.0) { pair in
                    GridRow {
                        Text(pair.0).fontWeight(.medium)
                        Text(pair.1).foregroundStyle(StudioTheme.text2)
                    }
                }
            }.font(.system(size: 12))
        }.padding(20)
    }
}
#endif
