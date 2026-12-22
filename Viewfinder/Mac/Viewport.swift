import AppKit
import Observation
import SwiftUI
import WebKit
import UniformTypeIdentifiers

#if !STUDIO_APP
enum PhotoInput {
    case file(URL), files([URL]), image(Data), provider(NSItemProvider), providers([NSItemProvider])

    static func selection(_ urls: [URL]) -> Self? {
        guard let first = urls.first else { return nil }
        return urls.count == 1 ? .file(first) : .files(urls)
    }

    static func drop(_ providers: [NSItemProvider]) -> Self? {
        guard let first = providers.first else { return nil }
        return providers.count == 1 ? .provider(first) : .providers(providers)
    }

    var count: Int {
        switch self {
        case .files(let urls): return urls.count
        case .providers(let providers): return providers.count
        default: return 1
        }
    }

    func resolvedGroup() async throws -> [PhotoInput] {
        guard MultiPhotoPreview.count.contains(count) else { throw ProjectFileError(MultiPhotoPreview.countMessage) }
        let inputs: [PhotoInput]
        switch self {
        case .files(let urls): inputs = urls.map(PhotoInput.file)
        case .providers(let providers): inputs = providers.map(PhotoInput.provider)
        default: throw ProjectFileError(MultiPhotoPreview.countMessage)
        }
        var results = [PhotoInput]()
        for input in inputs {
            try Task.checkCancellation()
            let source = try await input.resolve()
            if case .file(let url) = source, UTType(filenameExtension: url.pathExtension)?.conforms(to: .image) != true {
                throw ProjectFileError("多选时请只选择照片。空间参考 ZIP 请单独导入。")
            }
            results.append(source)
        }
        return results
    }

    static func previewGroup(_ inputs: [PhotoInput]) async throws -> MultiPhotoPreview {
        // Some drag sources offer image bytes instead of file URLs. Keep those files until the preview owns a copy.
        var temp: URL?
        defer { if let temp { try? FileManager.default.removeItem(at: temp) } }
        var urls = [URL]()
        for (index, input) in inputs.enumerated() {
            switch input {
            case .file(let url): urls.append(url)
            case .image(let data):
                if temp == nil { temp = try SceneZIP.folder() }
                guard let temp else { throw CocoaError(.fileWriteUnknown) }
                let url = temp.appendingPathComponent("照片 \(index + 1)")
                try data.write(to: url)
                urls.append(url)
            default: throw ProjectFileError("无法读取拖入的照片。")
            }
        }
        return try await AppStore.previewMultiPhotos(urls)
    }

    func resolve() async throws -> PhotoInput {
        guard case .provider(let provider) = self else { return self }
        let file = provider.hasItemConformingToTypeIdentifier(UTType.fileURL.identifier)
        let imageType = provider.registeredTypeIdentifiers.first { UTType($0)?.conforms(to:.image) == true }
        let type = file ? UTType.fileURL.identifier : (imageType ?? UTType.image.identifier)
        return try await withCheckedThrowingContinuation { continuation in
            provider.loadDataRepresentation(forTypeIdentifier:type) { data, error in
                if let data, file, let url = URL(dataRepresentation:data,relativeTo:nil), url.isFileURL {
                    continuation.resume(returning:.file(url))
                } else if let data, !file {
                    continuation.resume(returning:.image(data))
                } else {
                    continuation.resume(throwing:error ?? ProjectFileError("无法读取拖入的照片。"))
                }
            }
        }
    }

    static func fileInput(on board: NSPasteboard, multiple: Bool) -> Self? {
        guard let urls = board.readObjects(forClasses:[NSURL.self],options:[.urlReadingFileURLsOnly:true]) as? [URL],
              multiple || urls.count == 1 else { return nil }
        return selection(urls)
    }

    static func onPasteboard(_ board: NSPasteboard, multiple: Bool = false) -> Self? {
        if let input = fileInput(on:board,multiple:multiple) { return input }
        if board.types?.contains(.fileURL) != true, let data = board.data(forType:.png) ?? board.data(forType:.tiff) {
            return .image(data)
        }
        return nil
    }

    func decode() throws -> SinglePhoto {
        switch self {
        case .file(let url): return try SinglePhoto(url:url)
        case .image(let bytes):
            let ext = CGImageSourceCreateWithData(bytes as CFData,nil).flatMap { CGImageSourceGetType($0) }
                .flatMap { UTType($0 as String)?.preferredFilenameExtension } ?? "img"
            return try SinglePhoto(name:"粘贴照片." + ext,data:bytes)
        case .files, .providers: throw ProjectFileError(MultiPhotoPreview.countMessage)
        case .provider: throw ProjectFileError("无法读取剪贴板。")
        }
    }
}

#endif

final class BundleAssets: NSObject, WKURLSchemeHandler {
    private let root: URL
    var sessionSplat: URL?
    var sceneFolder: URL?
    private let versionPath = "/reference-updates/" + UUID().uuidString + "/"
    private var versionAssets: [String:URL] = [:]
    private var chiselAssets: [String: URL] = [:]

    func registerChiselAssets(for session: SessionRecord, storage: ProjectStorage) throws {
        let names = Set((session.chisel?.objects ?? []).compactMap(\.assetPath))
        var current = [String: URL]()
        for name in names {
            current[name] = try storage.resource(ChiselGLB.path(sessionID: session.id, name: name))
        }
        // Pending scene loads may still request an older object. Keep previously
        // registered names only for the lifetime of this session's WebView.
        chiselAssets.merge(current, uniquingKeysWith: { _, latest in latest })
    }
    func register(_ frame: ReferenceFrames.Entry, session: UUID, storage: ProjectStorage) throws -> String {
        let prefix = ProjectStorage.sessionPrefix(session)
        let paths = [frame.image,frame.depth] + [frame.confidence].compactMap { $0 }
        for path in paths where versionAssets[path] == nil {
            try ProjectStorage.checkKey(path)
            versionAssets[path] = try storage.resource(prefix + path)
        }
        return "atlas-local://app" + versionPath
    }

    init(_ root: URL, sessionSplat: URL? = nil, sceneFolder: URL?) {
        self.sceneFolder = sceneFolder
        self.root = root.standardizedFileURL
        self.sessionSplat = sessionSplat
    }

    func webView(_ webView: WKWebView, start task: WKURLSchemeTask) {
        guard let url = task.request.url, url.host == "app" else {
            task.didFailWithError(URLError(.badURL)); return
        }
        // Only the current preview's explicitly resolved SPZ is exposed outside the bundle.
        let file: URL
        let mime: String
        if url.path == "/session.spz", let sessionSplat {
            file = sessionSplat
            mime = "application/octet-stream"
        } else {
            if url.path.hasPrefix("/reference-updates/") {
                guard url.path.hasPrefix(versionPath),
                      let registered = versionAssets[String(url.path.dropFirst(versionPath.count))] else {
                    task.didFailWithError(URLError(.fileDoesNotExist)); return
                }
                file = registered
            } else if url.path.hasPrefix("/chisel-assets/") {
                let name = String(url.path.dropFirst("/chisel-assets/".count))
                guard let registered = chiselAssets[name] else {
                    task.didFailWithError(URLError(.fileDoesNotExist)); return
                }
                file = registered
            } else if url.path.hasPrefix("/references/") {
                guard let sceneFolder, let resolved = try? ProjectStorage.local(String(url.path.dropFirst("/references/".count)), in: sceneFolder),
                      ["png", "jpg", "jpeg", "webp", "json", "gz", "f32"].contains(resolved.pathExtension.lowercased()) else {
                    task.didFailWithError(URLError(.fileDoesNotExist)); return
                }
                file = resolved
            } else {
                guard let resolved = try? ProjectStorage.local(String(url.path.dropFirst()), in: root) else {
                    task.didFailWithError(URLError(.fileDoesNotExist)); return
                }
                file = resolved
            }
            let types = ["html": "text/html", "js": "text/javascript", "mjs": "text/javascript", "wasm": "application/wasm", "png": "image/png", "jpg": "image/jpeg", "jpeg": "image/jpeg", "webp": "image/webp",
                         "json": "application/json", "gz": "application/octet-stream", "f32": "application/octet-stream", "glb": "model/gltf-binary"]
            guard let type = types[file.pathExtension.lowercased()] else {
                task.didFailWithError(URLError(.fileDoesNotExist)); return
            }
            mime = type
        }
        do {
            let bytes = try Data(contentsOf: file, options: .mappedIfSafe)
            task.didReceive(URLResponse(url: url, mimeType: mime, expectedContentLength: bytes.count, textEncodingName: mime.hasPrefix("text/") ? "utf-8" : nil))
            task.didReceive(bytes)
            task.didFinish()
        } catch { task.didFailWithError(error) }
    }
    func webView(_ webView: WKWebView, stop task: WKURLSchemeTask) {}
}

#if !STUDIO_APP
struct ViewOptions: Codable {
    var objectSpace = false, centerPivot = false
    var overlay = true, frustums = true, points = true, cap = false, cull = true
    var frustumSize = 1.0, pointSize = 1.0, confidence = 10.0
    var hidden: [Int] = []
    var mode = "fly", invertMouse = false, invertTouch = false
    var flySpeed = 7.0, runSpeed = 3.0, eye = 1.7, jump = 0.5
}

// AppKit can deliver key-up to a different responder, or omit it during
// shortcut tracking. Only sample navigation keys physically down in this view.
@MainActor
final class NavigationRelease {
    private static let codes: [UInt16:String] = [
        0:"KeyA", 1:"KeyS", 2:"KeyD", 13:"KeyW", 12:"KeyQ", 14:"KeyE",
        30:"BracketRight", 33:"BracketLeft", 56:"ShiftLeft", 60:"ShiftRight",
        123:"ArrowLeft", 124:"ArrowRight", 125:"ArrowDown", 126:"ArrowUp"
    ]
    private var watched = Set<UInt16>()
    private var timer: Timer?
    private let isPressed: (UInt16) -> Bool
    private let release: (String?) -> Void

    init(isPressed: @escaping (UInt16) -> Bool = { CGEventSource.keyState(.combinedSessionState,key:$0) },
         release: @escaping (String?) -> Void) {
        self.isPressed = isPressed
        self.release = release
    }

    func press(_ key:UInt16) {
        guard Self.codes[key] != nil, isPressed(key) else { return }
        watched.insert(key)
        guard timer == nil else { return }
        let timer = Timer(timeInterval:0.05,repeats:true) { [weak self] timer in
            MainActor.assumeIsolated {
                guard let self else { timer.invalidate(); return }
                self.reconcile()
            }
        }
        self.timer = timer
        RunLoop.main.add(timer,forMode:.common)
    }

    func lift(_ key:UInt16) {
        guard let code = Self.codes[key] else { return }
        watched.remove(key)
        if watched.isEmpty { timer?.invalidate(); timer = nil }
        release(code)
    }

    func reconcile() {
        for key in watched where !isPressed(key) { lift(key) }
    }

    func cancel() {
        watched.removeAll()
        timer?.invalidate()
        timer = nil
        release(nil)
    }
}

@MainActor
class FilmNavigationWebView: WKWebView {
    var navigationRelease: NavigationRelease?
    override func resignFirstResponder() -> Bool {
        let resigned = super.resignFirstResponder()
        if resigned { navigationRelease?.cancel() }
        return resigned
    }
}

@MainActor
final class FilmNavigationEvents {
    private var keyMonitor: Any?
    private var magnificationMonitor: Any?
    private var inactiveObserver: NSObjectProtocol?
    private let navigation: NavigationRelease

    init(view: FilmNavigationWebView, release: @escaping (String?) -> Void,
         sceneCommand: @escaping (NSEvent) -> Bool = { _ in false },
         magnify: @escaping (Double) -> Bool, stop: @escaping () -> Void) {
        let navigation = NavigationRelease(release: release)
        self.navigation = navigation
        view.navigationRelease = navigation
        keyMonitor = NSEvent.addLocalMonitorForEvents(matching:[.keyDown,.keyUp,.flagsChanged]) { [weak view] event in
            guard let view, let window = view.window, event.window === window else { return event }
            switch event.type {
            case .keyDown:
                if sceneCommand(event) { return nil }
                if window.firstResponder === view, !event.isARepeat,
                   event.modifierFlags.intersection([.command,.option,.control]).isEmpty {
                    navigation.press(event.keyCode)
                }
            case .keyUp:
                navigation.lift(event.keyCode)
            case .flagsChanged:
                if !event.modifierFlags.contains(.shift) && [56,60].contains(event.keyCode) {
                    navigation.lift(56)
                    navigation.lift(60)
                } else if window.firstResponder === view && [56,60].contains(event.keyCode) {
                    navigation.press(event.keyCode)
                }
                navigation.reconcile()
            default: break
            }
            return event
        }
        magnificationMonitor = NSEvent.addLocalMonitorForEvents(matching: .magnify) { [weak view] event in
            guard let view, let window = view.window, event.window === window,
                  view.visibleRect.contains(view.convert(event.locationInWindow, from: nil)) else { return event }
            return magnify(Double(event.magnification)) ? nil : event
        }
        inactiveObserver = NotificationCenter.default.addObserver(
            forName: NSWindow.didResignKeyNotification, object: nil, queue: .main
        ) { [weak view] notification in
            MainActor.assumeIsolated {
                if let window = notification.object as? NSWindow, window === view?.window {
                    view?.navigationRelease?.cancel()
                    stop()
                }
            }
        }
    }

    func detach() {
        if let keyMonitor { NSEvent.removeMonitor(keyMonitor) }
        if let magnificationMonitor { NSEvent.removeMonitor(magnificationMonitor) }
        if let inactiveObserver { NotificationCenter.default.removeObserver(inactiveObserver) }
        keyMonitor = nil
        magnificationMonitor = nil
        inactiveObserver = nil
        navigation.cancel()
    }
}

private final class SceneWebView: FilmNavigationWebView {
    var showAll: (() -> Void)?
    var editHistory: ((Bool) -> Void)?
    var receive: ((PhotoInput) -> Void)?
    override func mouseDown(with event: NSEvent) {
        // WebKit reports a trackpad click-drag as pointerType "mouse".
        let touch = event.subtype == .touch
        evaluateJavaScript("window.viewfinder?.setTouch(\(touch)); void 0",completionHandler:nil)
        super.mouseDown(with:event)
    }
    override func draggingEntered(_ sender: NSDraggingInfo) -> NSDragOperation {
        PhotoInput.fileInput(on:sender.draggingPasteboard,multiple:true) == nil ? [] : .copy
    }
    override func draggingUpdated(_ sender: NSDraggingInfo) -> NSDragOperation { draggingEntered(sender) }
    override func prepareForDragOperation(_ sender: NSDraggingInfo) -> Bool { draggingEntered(sender) == .copy }
    override func performDragOperation(_ sender: NSDraggingInfo) -> Bool {
        guard let input = PhotoInput.fileInput(on:sender.draggingPasteboard,multiple:true), let receive else { return false }
        receive(input)
        return true
    }
    override func performKeyEquivalent(with event: NSEvent) -> Bool {
        let flags = event.modifierFlags.intersection([.command,.option,.control,.shift])
        if flags == .command, event.charactersIgnoringModifiers == "0",
           window?.firstResponder === self, let showAll {
            if !event.isARepeat { showAll() }
            return true
        }
        if event.charactersIgnoringModifiers?.lowercased() == "z", flags == .command || flags == [.command,.shift],
           let editHistory, window?.firstResponder === self {
            editHistory(flags.contains(.shift))
            return true
        }
        if flags == .command, event.charactersIgnoringModifiers == "v", window?.firstResponder === self, let receive {
            if let input = PhotoInput.onPasteboard(.general,multiple:true) {
                receive(input)
                return true
            }
        }
        return super.performKeyEquivalent(with:event)
    }
}

@MainActor
final class ViewportModel: NSObject, ObservableObject, WKScriptMessageHandler, WKNavigationDelegate {
    struct Reading: Equatable {
        let fov: Double, auto: Bool
        let focal: Double
        let height: Double
        let distance: Double
        var gatePercent: Double = 100
    }
    private static let gateSizeKey = "viewfinder.gatePercent"
    @Published var gatePercent: Double? = UserDefaults.standard.object(forKey: ViewportModel.gateSizeKey) as? Double {
        didSet {
            guard oldValue != gatePercent else { return }
            UserDefaults.standard.set(gatePercent,forKey:Self.gateSizeKey)
            applyGatePercent()
        }
    }
    private func applyGatePercent() {
        run("setGatePercent",argument:gatePercent.map { String($0) } ?? "null")
    }
    @Published var options = ViewOptions() { didSet { configure() } }
    var receiveFile: ((PhotoInput) -> Void)?
    var deleteFrames: ((Set<Int>) -> Void)?
    func configure() {
        var current = options
        current.hidden = hiddenFrames
        if let encoded = try? JSONEncoder().encode(current) {
            run("configure",argument:String(decoding:encoded,as:UTF8.self))
        }
    }
    @Published var hasBaseline = false
    @Published private(set) var duplicateRender = false
    @Published var reading: Reading?
    @Published var problem: String?
    @Published private(set) var appliedReferenceManifest: String?
    private var referenceOwner: ProjectStorage?
    private var referenceSession: SessionRecord?
    private var mountedManifest: String?
    private var referenceSerial = 0
    private var pendingMedia = Set<Int>()
    private var mediaProblem: String?

    func bindReferenceSource(_ session: SessionRecord, owner: ProjectStorage?) {
        referenceOwner = owner
        referenceSession = session
    }

    func changeReferenceSource(_ session: SessionRecord, owner: ProjectStorage?) {
        guard let owner, owner === referenceOwner, let previous = referenceSession, previous.id == session.id else { return }
        let before = previous.viewfinderMedia?.referenceFrames, after = session.viewfinderMedia?.referenceFrames
        guard before != after, let before, let after,
              let changed = owner.mediaIndices(session:session.id,from:before,to:after) else { return }
        referenceSession = session
        referenceSerial += 1
        appliedReferenceManifest = nil
        // A switch can be undone while JS still loads it; send the row again even when the requested manifest is back at the start.
        pendingMedia.formUnion(changed)
        if reading != nil { sendReferenceMedia() }
    }

    private func sendReferenceMedia() {
        guard !pendingMedia.isEmpty, let owner = referenceOwner, let session = referenceSession,
              let manifest = session.viewfinderMedia?.referenceFrames, let web, let assets else { return }
        let serial = referenceSerial, indices = pendingMedia.sorted()
        func current() -> Bool {
            referenceSerial == serial && self.web === web && referenceOwner === owner &&
                owner.document.sessions.first(where:{ $0.id == session.id })?.viewfinderMedia?.referenceFrames == manifest
        }
        Task { @MainActor in
            guard current() else { return }
            appliedReferenceManifest = nil
            do {
                let entries = try owner.sessionEntries(session)
                for index in indices {
                    guard current() else { return }
                    guard entries.indices.contains(index) else { throw ProjectFileError("版本对应的机位已改变。") }
                    let frame = entries[index], folder = try assets.register(frame,session:session.id,storage:owner)
                    let object = try JSONSerialization.jsonObject(with:JSONEncoder().encode(frame))
                    let applied = try await web.callAsyncJavaScript(
                        "return await window.viewfinder.updateReferenceMedia(index,frame,folder,revision)",
                        arguments:["index":index,"frame":object,"folder":folder,"revision":serial],in:nil,contentWorld:.page)
                    guard current() else { return }
                    guard applied as? Bool == true else { throw ProjectFileError("视口未能应用最新机位素材。") }
                }
                guard current() else { return }
                pendingMedia.removeAll()
                mountedManifest = manifest
                appliedReferenceManifest = manifest
                if mediaProblem != nil { mediaProblem = nil; problem = nil }
            } catch {
                guard current() else { return }
                mediaProblem = "无法载入该机位版本：" + error.localizedDescription
                problem = mediaProblem
            }
        }
    }

    var editHistory: ((Bool) -> Void)?
    var toggleFrames: ((Set<Int>) -> Void)?
    @Published var selectedFrame = 0
    @Published private(set) var selectedRender: UUID?
    var removeRender: ((UUID) -> Void)?
    struct RenderItem: Encodable, Equatable {
        let id: UUID, camera: RenderCamera, running: Bool
    }
    var renderTargets: [RenderItem] = [] {
        didSet { if oldValue != renderTargets && reading != nil { syncRenderTargets() } }
    }
    private func syncRenderTargets() {
        if let data = try? JSONEncoder().encode(renderTargets) {
            run("setRenderTargets",argument:String(decoding:data,as:UTF8.self))
        }
    }
    func recallRender(_ id:UUID) {
        guard renderTargets.contains(where: { $0.id == id }) else { return }
        run("recallRender",argument:"'"+id.uuidString+"'")
        focus()
    }
    @Published var selection: Set<Int> = [0]
    var commitFrames: (([ReferenceFrames.Edit]) -> Bool)?
    func applyFrames(_ edits: [ReferenceFrames.Edit]) {
        if let data = try? JSONEncoder().encode(edits) {
            run("applyFrames",argument:String(decoding:data,as:UTF8.self))
        }
    }
    var sceneCommand: ((String)->Void)?
    var sceneKeyCommand: ((NSEvent)->Bool)?
    var commitSceneHandles: (([SceneHierarchy.HandleEdit]) -> Bool)?
    var sceneVideoEvent: ((VideoAction)->Bool)?
    var scenePhotoHover: ((Int?)->Void)?
    var scenePhotoPick: ((Int, Bool, Bool)->Void)?
    var sceneHierarchyOpen = false
    var restoreSceneSelection: (() -> Void)?

    func parseVideoPath(_ url: URL) async throws -> VideoPath {
            let data = try Data(contentsOf:url)
            var p = VideoPath(name:url.deletingPathExtension().lastPathComponent,recorded:true)
            if url.pathExtension.lowercased() == "fbx" {
                struct Clip:Decodable { let source:String, duration:Double, count:Int, fov:Double, fps:Double }
                guard let web else { throw ProjectFileError("请等待取景框就绪。") }
                let response:Any? = try await web.callAsyncJavaScript("return await window.viewfinder.importFBX(bytes)",
                    arguments:["bytes":data.base64EncodedString()],in:nil,contentWorld:.page)
                guard let json = response as? String else { throw ProjectFileError("无法读取 FBX 相机。") }
                let clip = try JSONDecoder().decode(Clip.self,from:Data(json.utf8))
                p.source = clip.source; p.duration = clip.duration; p.count = clip.count; p.fov = clip.fov; p.fps = clip.fps
            } else {
                struct Recording: Decodable {
                    struct Frame:Decodable {
                        struct Lens:Decodable { let height,width:Int, fy:Double }
                        let intrinsics:Lens, extrinsics:RenderCamera.Pose
                    }
                    struct Scene:Decodable { let frames:[String],file:String }
                    let kind:String,version:Int,fps:Double,cameras:[Frame],scene:Scene
                }
                let r = try JSONDecoder().decode(Recording.self,from:data)
                guard r.kind == "worldlabs.camera-path",r.version == 1,r.fps > 0,r.fps <= 60,r.cameras.count >= 2,
                      r.cameras.allSatisfy({ $0.extrinsics.coordinateSystem == "rub" && $0.extrinsics.position.count == 3 &&
                          $0.extrinsics.quaternion.count == 4 && $0.intrinsics.fy > 0 && $0.intrinsics.width > 0 && $0.intrinsics.height > 0 })
                else { throw ProjectFileError("请选择有效的 World Labs 相机路径。") }
                let k = r.cameras[0].intrinsics
                p.fov = min(90,max(25,360 * atan(Double(k.height)/2/k.fy) / Double.pi))
                p.keys = r.cameras.map { .init(pose:$0.extrinsics) }
                p.count = p.keys.count; p.fps = r.fps
            }
        return p
    }
    @Published var escapeCount = 0
    struct VideoAction:Decodable {
        let action:String
        let path:UUID
        let poses:[RenderCamera.Pose]?
        let transform:VideoPath.Transform?
        let keys: [UUID]?
        let index: Int?
    }
    func selectVideoInScene(_ path: UUID, keys: [UUID] = []) {
        _ = sceneVideoEvent?(.init(action:"treeSelection",path:path,poses:nil,transform:nil,keys:keys,index:nil))
    }
    var videoAction:((VideoAction)->Void)?
    @Published var showVideoMenu=false
    @Published var videoGate:CGRect?
    var videoCommand:((String)->Void)?
    @Published var videoDisplayedFrame: ReferenceFrames.Entry.VideoFrame?
    @Published var videoIndex = 0
    @Published var videoPlaying = false
    @Published var videoOutput = false
    @Published var videoFollow = true
    @Published var videoFull = false
    var hiddenFrames: [Int] = [] { didSet { if oldValue != hiddenFrames { configure() } } }
    var sceneName: String?
    var usesStartPage = false
    var poseChanged: ((CameraPose) -> Void)?
    var initialCameraState: CameraPose?
    weak var web: WKWebView?
    private var navigationEvents: FilmNavigationEvents?
    private var appliedInitialState = false
    private var assets: BundleAssets?
    private var splatSerial = 0
    @Published private(set) var loadingSplat: URL?
    @Published private(set) var hasLoadedSplat = false
    @Published var splatError: String?
    @Published var editingSplatRegion = false
    @Published private(set) var splatRegionDragging = false
    var commitSplatRegion: ((SplatRegion,SplatRegion) -> Bool)?

    // Live coordinates are observed only by the editor, not by the whole workspace.
    @Observable fileprivate final class RegionPreview {
        var value: SplatRegion?
    }
    private let regionPreview = RegionPreview()
    var liveSplatRegion: SplatRegion? { regionPreview.value }
    private var regionOverlay: SplatRegion?

    private func regionJSON(_ box: SplatRegion) -> String {
        guard let bytes = try? JSONEncoder().encode(box) else { return "null" }
        return String(decoding:bytes,as:UTF8.self)
    }

    func showSplatRegion(_ region: SplatRegion?) {
        regionOverlay = region
        regionPreview.value = nil
        if region == nil {
            if editingSplatRegion { editingSplatRegion = false }
            if splatRegionDragging { splatRegionDragging = false }
        }
        guard reading != nil else { return }
        run("setSplatRegion",argument:region.map { regionJSON($0) + ",true" } ?? "null,false")
    }

    func previewSplatRegion(_ box: SplatRegion?) {
        guard editingSplatRegion, !splatRegionDragging, let saved = regionOverlay,
              reading != nil, problem == nil else { return }
        if let box {
            guard box.valid else { return }
            run("previewSplatRegion",argument:regionJSON(box))
        } else {
            run("setSplatRegion",argument:regionJSON(saved) + ",true")
        }
    }

    func fitSplatRegion(_ mode: String) async throws -> SplatRegion {
        guard let web, reading != nil, problem == nil, mode == "view" || mode == "scene",
              let json = try await web.callAsyncJavaScript(
                "return JSON.stringify(await window.viewfinder.fitSplatRegion(mode))",
                arguments:["mode":mode],in:nil,contentWorld:.page) as? String,
              let region = try? JSONDecoder().decode(SplatRegion.self,from:Data(json.utf8)),
              region.valid else { throw ProjectFileError("没有可用于框选的点云，请先显示参考帧。") }
        try Task.checkCancellation()
        return region
    }

    private func handleRegionMessage(_ data: [String:Any]) -> Bool {
        if let preview = data["splatRegionPreview"] {
            if splatRegionDragging, editingSplatRegion,
               let bytes = try? JSONSerialization.data(withJSONObject:preview),
               let box = try? JSONDecoder().decode(SplatRegion.self,from:bytes), box.valid {
                regionPreview.value = box
            }
            return true
        }
        if let dragging = data["splatRegionDragging"] as? Bool {
            regionPreview.value = nil
            splatRegionDragging = dragging && editingSplatRegion && regionOverlay != nil
            return true
        }
        if data["splatRegionFinish"] as? Bool == true {
            editingSplatRegion = false
            return true
        }
        guard let raw = data["splatRegionCommit"] else { return false }
        guard editingSplatRegion, splatRegionDragging, let overlay = regionOverlay,
              let bytes = try? JSONSerialization.data(withJSONObject:raw),
              let box = try? JSONDecoder().decode(SplatRegion.self,from:bytes), box.valid,
              commitSplatRegion?(overlay,box) == true else {
            showSplatRegion(regionOverlay)
            return true
        }
        regionOverlay = box
        return true
    }

    func selectSplat(_ url: URL?, force: Bool = false) {
        guard sceneName == "references" || sceneName == "empty", let assets,
              force || url != assets.sessionSplat else { return }
        assets.sessionSplat = url
        splatSerial += 1
        if reading != nil || force { run("selectSplat",argument:"\(splatSerial),\(url != nil)") }
    }

    func attach(root: URL, sceneFolder: URL?, splat: URL?) -> WKWebView {
        let configuration = WKWebViewConfiguration()
        let handler = BundleAssets(root, sessionSplat:splat, sceneFolder:sceneFolder)
        assets = handler
        configuration.setURLSchemeHandler(handler,forURLScheme:"atlas-local")
        configuration.websiteDataStore = .nonPersistent()
        configuration.userContentController.add(self, name: "viewport")
        let view = SceneWebView(frame: .zero, configuration: configuration)
        view.registerForDraggedTypes([.fileURL])
        if !usesStartPage { view.showAll = { [weak self] in self?.showAll() } }
        view.editHistory = { [weak self] redo in self?.editHistory?(redo) }
        view.receive = { [weak self] url in self?.receiveFile?(url) }

        view.navigationDelegate = self
        view.allowsMagnification = false
        view.underPageBackgroundColor = NSColor(StudioTheme.surround)
        web = view
        navigationEvents = FilmNavigationEvents(view: view, release: { [weak view] code in
            let argument = code.map { "'"+$0+"'" } ?? ""
            view?.evaluateJavaScript("window.viewfinder?.releaseNavigation(\(argument)); void 0", completionHandler:nil)
        }, sceneCommand: { [weak self] event in self?.sceneKeyCommand?(event) == true },
        magnify: { [weak self] delta in
            self?.run("magnify", argument: String(delta))
            return true
        }, stop: { [weak self] in self?.run("stop") })
        reload()
        return view
    }

    func reload() {
        referenceSerial += 1
        pendingMedia.removeAll()
        appliedReferenceManifest = nil
        mediaProblem = nil
        if let session = referenceSession, let owner = referenceOwner {
            do { assets?.sceneFolder = try owner.frameFolder(for:session) }
            catch { problem = error.localizedDescription; return }
        }
        mountedManifest = referenceSession?.viewfinderMedia?.referenceFrames
        problem = nil
        reading = nil
        regionOverlay = nil
        regionPreview.value = nil
        if editingSplatRegion { editingSplatRegion = false }
        if splatRegionDragging { splatRegionDragging = false }
        appliedHover = .init()
        sceneVideoGeometry = nil
        scenePhotoLocks = nil
        scenePhotoOrder = nil
        hoverRequestInFlight = false
        appliedInitialState = false
        let suffix = usesStartPage ? "?scene=empty" : (sceneName.map { "?scene=" + $0 } ?? "")
        web?.load(URLRequest(url: URL(string: "atlas-local://app/index.html" + suffix)!))
    }

    func run(_ name: String, argument: String = "") {
        web?.evaluateJavaScript("window.viewfinder?.\(name)(\(argument)); void 0", completionHandler: nil)
    }

    private struct SceneVideoGeometry: Equatable {
        let paths: [VideoPath]
        let pixels: [Int]
    }

    private var sceneVideoGeometry: SceneVideoGeometry?
    private var scenePhotoLocks: [Int]?
    private var scenePhotoOrder: [Int]?

    func setSceneVideoHelpers(_ paths: [VideoPath], pixels: [Int], resetVideoMode: Bool) {
        let geometry = SceneVideoGeometry(paths:paths,pixels:pixels)
        guard resetVideoMode || geometry != sceneVideoGeometry,
              let data = try? JSONEncoder().encode(paths) else { return }
        sceneVideoGeometry = geometry
        let json = String(decoding:data,as:UTF8.self)
        run("setVideo",argument:"null,\(pixels[0]),\(pixels[1]),\(json),false,\(sceneHierarchyOpen)")
    }

    func setScenePhotoLocks(_ indices: [Int]) {
        guard indices != scenePhotoLocks, let data = try? JSONEncoder().encode(indices) else { return }
        scenePhotoLocks = indices
        run("setScenePhotoLocks",argument:String(decoding:data,as:UTF8.self))
    }

    func setScenePhotoOrder(_ indices: [Int]) {
        guard indices != scenePhotoOrder, let data = try? JSONEncoder().encode(indices) else { return }
        scenePhotoOrder = indices
        run("setScenePhotoOrder",argument:String(decoding:data,as:UTF8.self))
    }

    private struct SceneHoverTarget: Equatable {
        var photo: Int?
        var video: UUID?
    }

    private var requestedHover = SceneHoverTarget()
    private var appliedHover = SceneHoverTarget()
    private var hoverRequestInFlight = false

    func setSceneHover(photo: Int?, video: UUID?) {
        requestedHover = .init(photo:photo,video:video)
        updateSceneHover()
    }

    private func updateSceneHover() {
        guard !hoverRequestInFlight, requestedHover != appliedHover, reading != nil, let web else { return }
        let target = requestedHover
        hoverRequestInFlight = true
        let photo = target.photo ?? -1
        let video = target.video.map { "'"+$0.uuidString+"'" } ?? "null"
        web.evaluateJavaScript("window.viewfinder?.highlightSceneHover(\(photo),\(video)); void 0") { [weak self, weak web] _,_ in
            guard let self, let web, self.web === web else { return }
            self.hoverRequestInFlight = false
            self.appliedHover = target
            self.updateSceneHover()
        }
    }

    func focus() { if let web { web.window?.makeFirstResponder(web) } }

    func recall(_ index: Int) { run("recall", argument: String(index)); focus() }
    func selectPhoto(_ index: Int, modifiers: NSEvent.ModifierFlags) {
        run("recall",argument:"\(index),{shiftKey:\(modifiers.contains(.shift)),metaKey:\(modifiers.contains(.command)),ctrlKey:\(modifiers.contains(.control))}")
    }

    func sceneGroupPivot(_ id: String, centerPivot: Bool) async throws -> SceneHierarchy.GroupPivot {
        guard let web, reading != nil, problem == nil,
              let json = try await web.callAsyncJavaScript(
                "return JSON.stringify(window.viewfinder.sceneGroupPivot(id,centerPivot))",
                arguments:["id":id,"centerPivot":centerPivot],in:nil,contentWorld:.page) as? String,
              let result = try? JSONDecoder().decode(SceneHierarchy.GroupPivot.self,from:Data(json.utf8)),
              result.transform.valid, result.pivot.count == 3, result.pivot.allSatisfy(\.isFinite)
        else { throw ProjectFileError("暂时无法取得分组轴心，请等待取景框就绪。") }
        return result
    }

    func renderCamera(_ format: WorkFormat) async throws -> ReferenceFrames.Entry.Camera {
        let size = format.pixels
        guard let web, reading != nil, problem == nil,
              let json = try await web.evaluateJavaScript("JSON.stringify(window.viewfinder.renderCamera(\(size[0]),\(size[1])))") as? String
        else { throw ProjectFileError("请等待取景框就绪。") }
        return try JSONDecoder().decode(ReferenceFrames.Entry.Camera.self,from:Data(json.utf8))
    }

    func intakeAnchor(multiple: Bool = false) async throws -> PhotoAnchor {
        guard let web, let result = try await web.evaluateJavaScript("window.viewfinder.intakeAnchor(\(multiple))") as? [String:Double],
              let x = result["x"], let z = result["z"], let yaw = result["yaw"] else {
            throw ProjectFileError("未能取得当前机位，请等视口加载完成。")
        }
        return PhotoAnchor(x:x,z:z,yaw:yaw)
    }

    func showAll() { run("showAll"); focus() }

    func capturePose() async -> CameraPose? {
        guard let web, reading != nil, problem == nil else { return nil }

        var pose: CameraPose?
        if let jsonString = try? await web.evaluateJavaScript("JSON.stringify(window.viewfinder?.getState() ?? null)") as? String,
           let jsonData = jsonString.data(using: .utf8),
           jsonString != "null" {
            pose = try? JSONDecoder().decode(CameraPose.self, from: jsonData)
        }

        return pose
    }

    func captureStateAndSnapshot() async -> (CameraPose?, Data?) {
        guard let web, reading != nil, problem == nil else { return (nil, nil) }
        let pose = await capturePose()
        var pngData: Data?
        if let dataURL = try? await web.evaluateJavaScript("window.viewfinder?.captureSnapshot() ?? ''") as? String,
           let commaIndex = dataURL.firstIndex(of: ",") {
            let base64 = String(dataURL[dataURL.index(after: commaIndex)...])
            pngData = Data(base64Encoded: base64)
        }

        if pngData == nil {
            let config = WKSnapshotConfiguration()
            if let image = try? await web.takeSnapshot(configuration: config),
               let tiff = image.tiffRepresentation,
               let rep = NSBitmapImageRep(data: tiff) {
                pngData = rep.representation(using: .png, properties: [:])
            }
        }

        return (pose, pngData)
    }

    func userContentController(_ controller: WKUserContentController, didReceive message: WKScriptMessage) {
        guard message.frameInfo.isMainFrame, let data = message.body as? [String: Any] else { return }
        if handleRegionMessage(data) { return }
        if let v = data["video"] as? [String:Any] {
            if v["action"] != nil {
                if let data=try? JSONSerialization.data(withJSONObject:v),
                   let event=try? JSONDecoder().decode(VideoAction.self,from:data),
                   sceneVideoEvent?(event) != true { videoAction?(event) }
                return
            }
            if let g=v["gate"] as? [Double], g.count==4 {
                let rect=CGRect(x:g[0],y:g[1],width:g[2],height:g[3])
                if rect != videoGate { videoGate=rect }
            } else if videoGate != nil { videoGate=nil }
            if let i = v["index"] as? Int { videoIndex = i }
            videoPlaying = v["playing"] as? Bool ?? false
            return
        }
        if let index = data["scenePhotoHover"] as? Int { scenePhotoHover?(index >= 0 ? index : nil); return }
        if let pick = data["scenePhotoPick"] as? [String:Any], let index = pick["index"] as? Int {
            scenePhotoPick?(index,pick["toggle"] as? Bool == true,pick["range"] as? Bool == true)
            return
        }
        if let event = data["splatEvent"] as? String {
            guard data["id"] as? Int == splatSerial else { return }
            loadingSplat = event == "loading" ? assets?.sessionSplat : nil
            hasLoadedSplat = data["hasPrevious"] as? Bool ?? false
            splatError = event == "failed" ? "SPZ 加载失败，请检查文件或切回参考帧。" : nil
            return
        }
        if data["escape"] as? Bool == true { escapeCount += 1; return }
        if let raw = data["removeRender"] as? String, let id = UUID(uuidString:raw) {
            if renderTargets.contains(where: { $0.id == id }) { removeRender?(id) }
            return
        }
        if let ids = data["deleteFrames"] as? [Int] { deleteFrames?(Set(ids)); return }
        if let ids = data["toggleFrames"] as? [Int] { toggleFrames?(Set(ids)); return }
        if data["clearSceneSelection"] as? Bool == true { sceneCommand?("clear"); return }
        if let raw = data["sceneEdits"] {
            guard let bytes = try? JSONSerialization.data(withJSONObject:raw),
                  let edits = try? JSONDecoder().decode([SceneHierarchy.HandleEdit].self,from:bytes),
                  commitSceneHandles?(edits) == true else {
                reload()
                return
            }
            return
        }
        if let raw = data["frameEdits"] {
            guard let bytes = try? JSONSerialization.data(withJSONObject:raw),
                  let edits = try? JSONDecoder().decode([ReferenceFrames.Edit].self,from:bytes),
                  commitFrames?(edits) == true else {
                reload()
                return
            }
            return
        }
        if let raw = data["pose"] as? [String: Any], let bytes = try? JSONSerialization.data(withJSONObject: raw),
           let pose = try? JSONDecoder().decode(CameraPose.self, from: bytes) {
            poseChanged?(pose)
            return
        }
        if let error = data["error"] as? String { problem = error; return }
        if let focal = data["focal"] as? Double, let height = data["height"] as? Double, let distance = data["distance"] as? Double {
            let render = (data["renderTargetID"] as? String).flatMap(UUID.init(uuidString:))
            if selectedRender != render { selectedRender = render }
            if let ids = data["selectedFrames"] as? [Int], Set(ids) != selection { selection = Set(ids) }
            if let index = data["frameIndex"] as? Int, index != selectedFrame { selectedFrame = index }
            if let duplicate = data["duplicateRender"] as? Bool, duplicate != duplicateRender { duplicateRender = duplicate }
            if let available = data["hasBaseline"] as? Bool, hasBaseline != available { hasBaseline = available }
            let isFirstMetrics = (reading == nil)
            if isFirstMetrics {
                applyGatePercent()
                configure()
                syncRenderTargets()
                if let url = assets?.sessionSplat { selectSplat(url,force:true) }
                if !usesStartPage { focus() }
                if !appliedInitialState {
                    appliedInitialState = true
                    if let initialCameraState,
                       let encoded = try? JSONEncoder().encode(initialCameraState),
                       let json = String(data: encoded, encoding: .utf8) {
                        run("setState", argument: json)
                    }
                }
            }
            if problem != nil && mediaProblem == nil { problem = nil }
            reading = Reading(fov:data["fov"] as? Double ?? 50, auto:data["auto"] as? Bool ?? false, focal: focal, height: height, distance: distance, gatePercent:data["gatePercent"] as? Double ?? 100)
            if isFirstMetrics {
                if pendingMedia.isEmpty { appliedReferenceManifest = mountedManifest }
                else { sendReferenceMedia() }
                updateSceneHover()
            }
        }
    }

    func webView(_ webView: WKWebView, didFail navigation: WKNavigation!, withError error: Error) { problem = error.localizedDescription }
    func webView(_ webView: WKWebView, didFailProvisionalNavigation navigation: WKNavigation!, withError error: Error) { problem = error.localizedDescription }
    func webViewWebContentProcessDidTerminate(_ webView: WKWebView) { problem = "取景进程已退出" }

    func detach() {
        referenceSerial += 1
        referenceOwner = nil
        referenceSession = nil
        navigationEvents?.detach()
        navigationEvents = nil
        web?.configuration.userContentController.removeScriptMessageHandler(forName: "viewport")
        web?.navigationDelegate = nil
        toggleFrames = nil
        receiveFile = nil
        deleteFrames = nil
        removeRender = nil
        commitFrames = nil
        poseChanged = nil
        sceneCommand = nil
        sceneKeyCommand = nil
        commitSplatRegion = nil
        regionOverlay = nil
        regionPreview.value = nil
        commitSceneHandles = nil
        sceneVideoEvent = nil
        scenePhotoHover = nil
        scenePhotoPick = nil
        requestedHover = .init()
        appliedHover = .init()
        sceneVideoGeometry = nil
        scenePhotoLocks = nil
        scenePhotoOrder = nil
        hoverRequestInFlight = false
        restoreSceneSelection = nil
        web = nil
    }
}

struct Viewport: NSViewRepresentable {
    let model: ViewportModel
    let session: SessionRecord
    let sceneFolder: URL?
    let splat: URL?
    let batchRunning: Bool
    var referenceStorage: ProjectStorage? = nil
    private var renderItems: [ViewportModel.RenderItem] {
        let jobs = session.jobs
        return (jobs.batch?.active ?? []).map { .init(id:$0.id,camera:$0.camera,running:batchRunning) }
            + (jobs.upcoming + jobs.drafts).map { .init(id:$0.id,camera:$0.camera,running:false) }
    }
    func makeCoordinator() -> ViewportModel { model }
    func makeNSView(context: Context) -> WKWebView {
        model.bindReferenceSource(session,owner:referenceStorage)
        model.usesStartPage = session.usesStartPage
        model.sceneName = session.viewfinderMedia?.referenceFrames != nil ? "references" : (splat == nil ? nil : "splat")
        if session.viewfinderMedia?.emptyContext == true { model.sceneName = "empty" }
        model.initialCameraState = session.cameraState
        model.renderTargets = renderItems
        model.hiddenFrames = session.viewfinderMedia?.hiddenFrames ?? []
        return model.attach(root: Bundle.main.resourceURL!.appendingPathComponent("Web"), sceneFolder: sceneFolder, splat: splat)
    }
    func updateNSView(_ nsView: WKWebView, context: Context) {
        model.selectSplat(splat)
        model.hiddenFrames = session.viewfinderMedia?.hiddenFrames ?? []
        model.renderTargets = renderItems
    }
    static func dismantleNSView(_ nsView: WKWebView, coordinator: ViewportModel) { coordinator.detach() }
}

// MARK: - Full-Bleed Home 3D Preview

@MainActor
final class HomePreviewModel: NSResponder, ObservableObject, WKScriptMessageHandler, WKNavigationDelegate {
    weak var web: WKWebView?
    var onDoubleClickOpen: (() -> Void)?

    enum Phase { case loading, ready, failed }
    @Published private(set) var phase = Phase.loading
    private var sessionID: UUID?
    private var pendingPose: CameraPose?
    private var pendingMode: ToolKind = .viewfinder
    private var lastAppliedPose: CameraPose?
    private var lastAppliedMode: ToolKind?
    private var previewArea: NSTrackingArea?
    private var pointerInside = false

    func attach(root: URL, splat: URL?, sceneFolder: URL?) -> WKWebView {
        let configuration = WKWebViewConfiguration()
        configuration.setURLSchemeHandler(BundleAssets(root, sessionSplat: splat, sceneFolder: sceneFolder), forURLScheme: "atlas-local")
        configuration.websiteDataStore = .nonPersistent()
        configuration.userContentController.add(self, name: "homePreview")

        let view = WKWebView(frame: .zero, configuration: configuration)
        view.navigationDelegate = self
        view.allowsMagnification = false
        view.underPageBackgroundColor = NSColor(StudioTheme.surround)
        web = view

        // This rectangle also covers the SwiftUI controls layered above the page.
        let area = NSTrackingArea(rect: .zero,
                                  options: [.inVisibleRect, .mouseEnteredAndExited, .activeInActiveApp, .enabledDuringMouseDrag],
                                  owner: self, userInfo: nil)
        view.addTrackingArea(area)
        previewArea = area

        lastAppliedPose = nil
        lastAppliedMode = nil
        let sceneQuery = sceneFolder == nil ? "" : "&references=1"
        let query = "?nativeBoundary=1" + (splat == nil ? "" : "&splat=1" + sceneQuery)
        view.load(URLRequest(url: URL(string: "atlas-local://app/preview.html" + query)!))
        return view
    }

    func update(sessionID: UUID?, pose: CameraPose?, mode: ToolKind) {
        let selectionChanged = self.sessionID != sessionID || pendingMode != mode
        self.sessionID = sessionID
        pendingPose = pose
        pendingMode = mode
        guard phase == .ready else { return }

        if lastAppliedMode != mode {
            lastAppliedMode = mode
            applyMode(mode)
        }
        if selectionChanged || lastAppliedPose != pose {
            lastAppliedPose = pose
            applyPose(pose, instant: false, selectionChanged: selectionChanged)
        }
    }

    override func mouseEntered(with event: NSEvent) { updateBoundary(event) }
    override func mouseExited(with event: NSEvent) { updateBoundary(event) }

    private func updateBoundary(_ event: NSEvent) {
        guard let web, let window = web.window, event.window === window else { return }
        let inside = web.visibleRect.contains(web.convert(event.locationInWindow, from: nil))
        guard inside == (event.type == .mouseEntered), inside != pointerInside else { return }
        pointerInside = inside
        if phase == .ready { sendBoundary() }
    }

    private func sendBoundary() {
        web?.evaluateJavaScript("window.homePreview?.setInside(\(pointerInside)); void 0", completionHandler: nil)
    }

    private func applyMode(_ mode: ToolKind) {
        web?.evaluateJavaScript("window.homePreview?.setMode('\(mode.rawValue)'); void 0", completionHandler: nil)
    }

    private func applyPose(_ pose: CameraPose?, instant: Bool, selectionChanged: Bool = false) {
        let arg: String
        if let pose,
           let encoded = try? JSONEncoder().encode(pose),
           let json = String(data: encoded, encoding: .utf8) {
            arg = json
        } else {
            arg = "null"
        }
        let flag = instant ? "true" : "false"
        web?.evaluateJavaScript("window.homePreview?.setPose(\(arg), \(flag), \(selectionChanged)); void 0", completionHandler: nil)
    }

    func userContentController(_ controller: WKUserContentController, didReceive message: WKScriptMessage) {
        guard message.frameInfo.isMainFrame, let data = message.body as? [String: Any] else { return }
        guard message.webView === web else { return }
        if let error = data["error"] as? String {
            phase = .failed
            NSLog("Film Scene preview: %@", error)
            return
        }
        if phase == .loading, data["ready"] as? Bool == true {
            phase = .ready
            lastAppliedMode = pendingMode
            lastAppliedPose = pendingPose
            applyMode(pendingMode)
            applyPose(pendingPose, instant: true)
            if pointerInside { sendBoundary() }
            return
        }
        if let action = data["action"] as? String, action == "open" {
            onDoubleClickOpen?()
        }
    }

    func webView(_ webView: WKWebView, didFail navigation: WKNavigation!, withError error: Error) {
        if webView === web { phase = .failed }
    }

    func webView(_ webView: WKWebView, didFailProvisionalNavigation navigation: WKNavigation!, withError error: Error) {
        if webView === web { phase = .failed }
    }

    func webViewWebContentProcessDidTerminate(_ webView: WKWebView) {
        if webView === web { phase = .failed }
    }

    func detach() {
        if let previewArea { web?.removeTrackingArea(previewArea) }
        previewArea = nil
        pointerInside = false
        web?.configuration.userContentController.removeScriptMessageHandler(forName: "homePreview")
        web?.navigationDelegate = nil
        web?.stopLoading()
        web?.loadHTMLString("", baseURL: nil)
        web = nil
    }
}

struct HomePreviewViewport: NSViewRepresentable {
    let model: HomePreviewModel
    let sessionID: UUID?
    let pose: CameraPose?
    let mode: ToolKind
    let splat: URL?
    let sceneFolder: URL?
    let open: () -> Void

    func makeCoordinator() -> HomePreviewModel { model }

    func makeNSView(context: Context) -> WKWebView {
        model.attach(root: Bundle.main.resourceURL!.appendingPathComponent("Web"), splat: splat, sceneFolder: sceneFolder)
    }

    func updateNSView(_ nsView: WKWebView, context: Context) {
        model.onDoubleClickOpen = open
        model.update(sessionID: sessionID, pose: pose, mode: mode)
    }

    static func dismantleNSView(_ nsView: WKWebView, coordinator: HomePreviewModel) {
        coordinator.detach()
    }
}
#endif
