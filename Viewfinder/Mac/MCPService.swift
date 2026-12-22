import AppKit
import Network
import CryptoKit
import WebKit
import ImageIO
import UniformTypeIdentifiers

private typealias Object = [String:Any]
private func encode(_ value:Object) throws -> Data {
    try JSONSerialization.data(withJSONObject:value,options:[.sortedKeys,.withoutEscapingSlashes])
}
private func json<T:Encodable>(_ value:T) throws -> Any {
    try JSONSerialization.jsonObject(with:JSONEncoder().encode(value),options:.fragmentsAllowed)
}

#if !STUDIO_APP
enum ChiselHistoryAction: String { case undo, redo }

@MainActor protocol ChiselMCPWorkspace: AnyObject {
    var mcpReady: Bool { get }
    var agentCameraIDs: Set<String> { get }
    var canUndo: Bool { get }
    var canRedo: Bool { get }
    func chiselSceneStatus() async throws -> (revision: String, dirty: Bool)
    func captureChiselViewport() async throws -> (png: Data, revision: String)
    func chiselControls(section:String?, operation:Any?, revision:String) async throws -> [String: Any]
    func originalChiselTool(_ payload: Any, revision: String) async throws -> [String: Any]
    func readChiselScene(revision: String) async throws -> [String: Any]
    func captureChiselLayers(_ options: [String:Any], revision: String) async throws -> [String: Any]
    func editChiselScene(_ operations: Any, revision: String) async throws -> [String: Any]
    func importChiselModel(path: String, position: [Double]?, parentID: String, revision: String) async throws -> [String: Any]
    func previewChisel(_ options: [String: Any], revision: String) async throws -> [String: Any]
    func applyChiselHistory(_ action: ChiselHistoryAction, revision: String) async throws
}

#endif

// Each connection is a single authenticated request.
@MainActor final class MCPService {
    static let shared = MCPService()
    private let instance = UUID().uuidString
    private let token = UUID().uuidString + UUID().uuidString
    private var listener: NWListener?
    private let studio = StudioMCP()
    // Legacy archives may still contain saved camera plans.
    private let blockoutDepth = BlockoutDepthService()
    #if !STUDIO_APP
    private weak var store: AppStore?
    weak var boundStorage: ProjectStorage?
    weak var viewport: ViewportModel?
    weak var localEditInspector: FrameInspectorState?
    var boundSession: UUID?
    var boundManifest: String?
    private weak var chiselViewport: (any ChiselMCPWorkspace)?
    private weak var chiselStorage: ProjectStorage?
    private var chiselSession: UUID?
    private var trial = ChiselTrialReview()
    private var blockoutPlan: BlockoutPlan?
    private var blockoutValidated = false
    private var blockoutReady: Bool {
        guard blockoutValidated, let plan = blockoutPlan else { return false }
        if plan.mode != .photo { return true }
        guard let camera = plan.cameraID else { return false }
        return chiselViewport?.agentCameraIDs.contains(camera) == true
    }
    private var blockoutQuote: String?
    // A check is read-only. Only the latest report from this activation can be accepted.
    private var pendingReview: (id: String, revision: String, sceneRevision: String, plan: BlockoutPlan)?
    private static let originalReads: Set<String> = ["get_scene","check_view","check_edits","capture",
        "read_design_note","chisel_guide","download","read_attachment","export_chat"]
    private static let originalWrites: Set<String> = ["run_script","answer_errand","set_plan","ask_user","propose_memory"]
    private weak var revisionStorage: ProjectStorage?
    private var storageActivation = UUID()
    private var editing = false
    private var sequence: UInt64 = 0
    private var alignmentPreviews = [UUID:AlignmentPreview]()
    private var variant: String { store == nil ? "studio" : "main" }
    #else
    private let variant = "studio"
    #endif

    private var descriptor: URL {
        if let path = ProcessInfo.processInfo.environment["FILM_SCENE_SERVICE_FILE"] { return URL(fileURLWithPath:path) }
        return FileManager.default.homeDirectoryForCurrentUser
            .appendingPathComponent("Library/Application Support/Film Scene/MCP", isDirectory: true)
            .appendingPathComponent("studio-service.json")
    }

    #if !STUDIO_APP
    func start(_ store:AppStore) {
        if self.store !== store {
            revisionStorage = nil
            chiselViewport = nil
            chiselStorage = nil
            chiselSession = nil
        }
        self.store = store
        startListener()
    }

    #endif

    func startStudio() {
        startListener()
    }

    private func startListener() {
        guard listener == nil else { return }
        do {
            let parameters = NWParameters.tcp
            parameters.requiredLocalEndpoint = .hostPort(host:"127.0.0.1",port:.any)
            let server = try NWListener(using:parameters)
            listener = server
            server.stateUpdateHandler = { [weak self,weak server] state in
                Task { @MainActor in
                    guard let self, let server, self.listener === server else { return }
                    switch state {
                    case .ready:
                        guard let port = server.port else { return }
                        do { try self.publish(port.rawValue) }
                        catch { self.stop(); NSLog("Film Scene MCP discovery failed: %@",error.localizedDescription) }
                    case .failed(let error):
                        self.stop()
                        NSLog("Film Scene MCP listener failed: %@",error.localizedDescription)
                    default: break
                    }
                }
            }
            server.newConnectionHandler = { [weak self] connection in
                Task { @MainActor in self?.accept(connection) }
            }
            server.start(queue:.main)
        } catch { NSLog("Film Scene MCP unavailable: %@",error.localizedDescription) }
    }

    #if !STUDIO_APP
    func bindChiselViewport(_ viewport: any ChiselMCPWorkspace, storage: ProjectStorage?, sessionID: UUID) {
        guard let store, let storage, store.storage === storage,
              !store.isCreatingSession, let session = store.editingSession,
              session.id == sessionID, session.tool == .chisel else { return }
        if chiselViewport !== viewport || chiselStorage !== storage || chiselSession != sessionID {
            trial = ChiselTrialReview()
            blockoutPlan = BlockoutPlan.load(storage,session:sessionID)
            pendingReview = nil
            blockoutQuote = nil
            if let plan = blockoutPlan, plan.mode == .photo {
                blockoutValidated = plan.cameraID != nil && plan.referenceID.map { blockoutDepth.isReady($0,storage:storage) } == true
            } else {
                blockoutValidated = blockoutPlan != nil
            }
        }
        chiselViewport = viewport
        chiselStorage = storage
        chiselSession = sessionID
    }

    func unbindChiselViewport(_ viewport: any ChiselMCPWorkspace) {
        guard chiselViewport === viewport else { return }
        chiselViewport = nil
        chiselStorage = nil
        chiselSession = nil
    }

    #endif

    private func publish(_ port:UInt16) throws {
        let dir = descriptor.deletingLastPathComponent()
        try FileManager.default.createDirectory(at:dir,withIntermediateDirectories:true,attributes:[.posixPermissions:0o700])
        let data = try encode(["service":"film-scene-v1","variant":variant,"instance":instance,"pid":getpid(),"port":port,"token":token])
        let temp = dir.appendingPathComponent("."+instance)
        guard FileManager.default.createFile(atPath:temp.path,contents:nil,attributes:[.posixPermissions:0o600]) else {
            throw CocoaError(.fileWriteNoPermission)
        }
        defer { try? FileManager.default.removeItem(at:temp) }
        let file = try FileHandle(forWritingTo:temp)
        try file.write(contentsOf:data)
        try file.close()
        guard rename(temp.path,descriptor.path) == 0 else { throw CocoaError(.fileWriteUnknown) }
    }

    func stop() {
        listener?.cancel()
        listener = nil
        if let data = try? Data(contentsOf:descriptor),
           let info = try? JSONSerialization.jsonObject(with:data) as? Object, info["instance"] as? String == instance {
            try? FileManager.default.removeItem(at:descriptor)
        }
    }

    private func accept(_ connection:NWConnection) {
        connection.start(queue:.main)
        connection.send(content:Data((instance+"\n").utf8),completion:.contentProcessed { error in
            if error != nil { connection.cancel() }
        })
        let auth = Data((token+"\n").utf8)
        connection.receive(minimumIncompleteLength:auth.count,maximumLength:auth.count) { data,_,_,_ in
            guard data == auth else { connection.cancel(); return }
            Task { @MainActor in self.receive(connection,InputBuffer()) }
        }
    }

    // One mutable buffer per connection. Re-copying the complete prefix for each
    // packet made a GLB or RGBD import quadratic in the size of the attachment.
    @MainActor private final class InputBuffer { var bytes = Data() }
    private func receive(_ connection:NWConnection,_ input:InputBuffer) {
        connection.receive(minimumIncompleteLength:1,maximumLength:65536) { data,_,end,error in
            Task { @MainActor in
                guard let data, error == nil else { connection.cancel(); return }
                input.bytes.append(data)
                if !data.contains(10) {
                    if end { connection.cancel() } else { self.receive(connection,input) }
                    return
                }
                let output: Data
                do {
                    output = try encode(await self.response(input.bytes))
                } catch {
                    output = (try? encode(["error":error.localizedDescription])) ?? Data()
                }
                connection.send(content:output,contentContext:.finalMessage,isComplete:true,
                    completion:.contentProcessed { _ in connection.cancel() })
            }
        }
    }

    private func response(_ bytes:Data) async throws -> Object {
        #if !STUDIO_APP
        if store != nil { return try await handle(try JSONDecoder().decode(Request.self,from:bytes)) }
        #endif
        return try await studio.handle(bytes,instance:instance)
    }

    #if !STUDIO_APP
    private struct Request:Decodable {
        let name:String, args:Args
    }
    private struct Args:Decodable {
        var action, revision, sessionID, targetID, prompt, path:String?
        var position, target, quaternion:[Double]?
        var fov, roll, cropX, cropY:Double?
        var index, seed, frameNumber:Int?
        var taskID, frameName, name:String?
        var section, mode, parentID, referenceID, asset: String?
        var confirmModeChange: Bool?
        var regions: [BlockoutPlan.Region]?
        var reviewID, note: String?
        var operation: [String:ChiselMCPValue]?
        var operations:[[String: ChiselMCPValue]]?
        var pathID, cameraID, iterationID:String?
        var width, height:Int?
        var frame:Int?
        var capture, review:Bool?
        var confirmed:Bool?
        var rects:[EditRect]?
        var indices:[Int]?
        var frameNumbers:[Int]?
        var poses:[AlignmentPose]?
        var previewID:UUID?
        var confirmApply:Bool?
        var locked, enhance, clearCaption, confirmPaid, confirmDelete:Bool?
    }

    #endif

    private static func job(_ item:GenerationState.Job?,_ store:AppStore?) -> Any {
        guard let item else { return NSNull() }
        return ["id":item.id.uuidString,"running":store?.generationTasks[item.id] != nil,
                "operation":item.operation ?? "","failure":item.failure ?? "","terminal":item.terminal,
                "targets":item.active.map { $0.id.uuidString }] as Object
    }

    private static func describe(_ s:SessionRecord,_ storage:ProjectStorage,_ store:AppStore?) throws -> Object {
        let hidden = Set(s.viewfinderMedia?.hiddenFrames ?? [])
        let entries = try storage.sessionEntries(s)
        let frames:[Object] = try entries.enumerated().map { i,e in
            ["index":i,"frameNumber":i+1,"name":e.label,"visible":!hidden.contains(i),"source":e.source ?? "import",
             "camera":try json(e.camera),"depth":e.depth,"image":e.image,"linearDepth":e.linear ?? ""]
        }
        let state = s.jobs
        let queue = (state.batch?.active ?? []) + state.waiting
        let targets:[Object] = try queue.map { t in
            ["id":t.id.uuidString,"camera":try json(t.camera),"waiting":state.waiting.contains(t)]
        }
        return ["sessionID":s.id.uuidString,"name":s.name,"frames":frames,"prompt":s.scenePrompt,
                "caption":try json(s.viewfinderMedia?.caption),"savedCamera":try json(s.cameraState),
                "settings":["seed":state.seed,"locked":state.locked,"enhance":state.enhance] as Object,
                "estimatedCredits":["rate":CreditPrice.version,"addPhoto":CreditPrice.pose(true).total,
                    "caption":CreditPrice.caption(false).total,"render":state.renderPriceLabel,
                    "renderFirst":CreditPrice.render(1).first,"renderAdditional":CreditPrice.render(1).extra,
                    "resumeRender":(state.batch?.operation != nil && state.batch?.terminal != true ? "继续原任务" : state.batchPrice.map { CreditPrice.digits($0.total) } ?? "无批次"),
                    "resumeCaption":(state.caption == nil ? "无任务" : state.caption?.operation != nil && state.caption?.terminal != true ? "继续原任务" : CreditPrice.digits(CreditPrice.caption(false).total))] as Object,
                "captionJob":job(state.caption,store),"renderJob":job(state.batch,store),"targets":targets,
                "photoPending":s.hasPendingPhoto,"photoRunning":store?.poseIsRunning(s.id) == true]
    }

    private static func describeChisel(_ session:SessionRecord, _ storage: ProjectStorage) -> Object {
        ["sessionID":session.id.uuidString,"name":session.name,"tool":session.tool.rawValue,"workspace":"original",
         "hasSavedScene":storage.containsAsset(ProjectStorage.originalChiselDocumentKey(session.id))]
    }

    private static func overview(_ doc:ProjectDocument) -> Object {
        let sessions:[Object] = doc.sessions.map { ["sessionID":$0.id.uuidString,"name":$0.name,"tool":$0.tool.rawValue] }
        return ["projectID":doc.id.uuidString,"project":doc.name,"sessions":sessions]
    }

    static func inspect(_ path:String) -> Never {
        do {
            let storage = try ProjectStorage(open:URL(fileURLWithPath:path))
            if storage.hasWorkspace {
                FileHandle.standardOutput.write(try encode(StudioMCP.inspect(storage)))
                exit(0)
            }
            var info = overview(storage.document)
            info["offline"] = true
            info["viewfinders"] = try storage.document.sessions.filter { $0.tool == .viewfinder }.map { try describe($0,storage,nil) }
            info["chiselSessions"] = storage.document.sessions.filter { $0.tool == .chisel }.map { session -> Object in
                var result = describeChisel(session, storage)
                if let plan = BlockoutPlan.load(storage,session:session.id) {
                    var state: Object = ["mode":plan.mode.rawValue,"ready":plan.mode != .photo]
                    if let ref = plan.referenceID, let id = plan.cameraID,
                       let camera = shared.blockoutDepth.cachedCamera(ref,storage:storage) {
                        state["ready"] = true
                        state["referenceID"] = ref
                        state["cameraID"] = id
                        state["camera"] = camera
                    }
                    if plan.mode == .photo {
                        state["visualReview"] = plan.visualReview
                        state["regions"] = try? json(plan.review?.regions ?? [])
                    }
                    result["blockout"] = state
                }
                return result
            }
            FileHandle.standardOutput.write(try encode(info))
        } catch { FileHandle.standardOutput.write((try? encode(["error":error.localizedDescription])) ?? Data()) }
        exit(0)
    }

}

#if !STUDIO_APP
// The original viewport and its controller are exercised only by component tests.
extension MCPService {
    private func model(_ s:SessionRecord) -> ViewportModel? {
        guard s.tool == .viewfinder, let viewport, viewport.reading != nil, viewport.problem == nil, viewport.web != nil,
              store?.storage === boundStorage, boundSession == s.id, boundManifest == s.viewfinderMedia?.referenceFrames, !s.usesStartPage else { return nil }
        return viewport
    }

    private func live(_ model:ViewportModel, command:Object? = nil) async throws -> Object {
        guard let web = model.web else { throw ProjectFileError("取景框已关闭。") }
        let value:Any? = try await withCheckedThrowingContinuation { continuation in
            web.callAsyncJavaScript("return await window.viewfinder.operatorView(command)",
                arguments:["command":command as Any? ?? NSNull()],in:nil,in:.page) { result in
                continuation.resume(with:result)
            }
        }
        guard let result = value as? Object else { throw ProjectFileError("Viewfinder 尚未就绪。") }
        return result
    }

    private func boundChisel(_ session:SessionRecord, _ storage:ProjectStorage) -> (any ChiselMCPWorkspace)? {
        guard session.tool == .chisel, store?.storage === storage, chiselStorage === storage, chiselSession == session.id,
              chiselViewport?.mcpReady == true else { return nil }
        return chiselViewport
    }

    private func captureChisel(_ store:AppStore) async throws -> Object {
        guard !store.isCreatingSession, let origin = store.storage,
              let session = store.editingSession, session.tool == .chisel else {
            throw ProjectFileError("请先打开 Chisel 场景。")
        }
        guard let viewport = boundChisel(session,origin) else {
            throw ProjectFileError("Chisel 视口尚未就绪。")
        }
        let capture = try await viewport.captureChiselViewport()
        guard store.storage === origin, !store.isCreatingSession, store.editingSession?.id == session.id,
              boundChisel(session,origin) === viewport else {
            throw ProjectFileError("Chisel 视口已变化，请重新读取工程后截图。")
        }
        guard capture.png.starts(with:[137,80,78,71,13,10,26,10]) else {
            throw ProjectFileError("Chisel 视口未返回有效的 PNG。")
        }
        return ["projectID":origin.document.id.uuidString,"sessionID":session.id.uuidString,
                "sceneRevision":capture.revision,"png":capture.png.base64EncodedString()]
    }

    private func snapshot(_ store:AppStore) async throws -> Object {
        guard let origin = store.storage, let doc = store.currentProject else { return ["project":NSNull(),"ready":false] }
        // A copied or reopened file can carry the same project and session IDs.
        if revisionStorage !== origin {
            revisionStorage = origin
            storageActivation = UUID()
        }
        let activation = storageActivation
        let route = store.route
        let initial = store.editingSession
        var info = Self.overview(doc)
        info["ready"] = false
        info["route"] = store.isCreatingSession ? "draft" : initial == nil ? "home" : "editor"
        if let s = initial, !store.isCreatingSession, s.tool == .chisel {
            var active = Self.describeChisel(s,origin)
            if let viewport = boundChisel(s,origin) {
                let state = try await viewport.chiselSceneStatus()
                guard store.storage === origin, store.route == route, store.editingSession == s,
                      boundChisel(s,origin) === viewport else {
                    throw ProjectFileError("Chisel 视口已变化，请重新读取工程。")
                }
                active["blockout"] = blockoutStatus
                active["sceneRevision"] = state.revision
                active["dirty"] = state.dirty
                active["history"] = ["canUndo":viewport.canUndo,"canRedo":viewport.canRedo]
                info["ready"] = true
            }
            info["active"] = active
        } else if let s = initial, !store.isCreatingSession, s.tool == .viewfinder {
            var details = try Self.describe(s,origin,store)
            details["tool"] = s.tool.rawValue
            if let model = model(s) {
                let hidden = s.viewfinderMedia?.hiddenFrames ?? []
                if model.hiddenFrames != hidden { model.hiddenFrames = hidden }
                let view = try await live(model)
                guard store.storage === origin, store.route == route, store.editingSession == s, self.model(s) === model else {
                    throw ProjectFileError("视口已变化，请重新读取。")
                }
                if let inspector = localEditInspector, inspector.stage == .edit,
                   let target = inspector.targetID, inspector.editedURL != nil {
                    details["localEditDraft"] = ["stage":"draft","frameID":target,"rectCount":inspector.rects.count,
                        "awaitingRegionConfirmation":inspector.agentRegionsPending] as Object
                }
                details["view"] = view
                info["ready"] = view["moving"] as? Bool == false
            }
            info["active"] = details
        }
        info["instance"] = instance
        info["file"] = origin.location.path
        info["sequence"] = sequence
        var revisionState = info
        revisionState["storageActivation"] = activation.uuidString
        revisionState["lastOpened"] = initial?.lastOpenedAt?.timeIntervalSinceReferenceDate
        if let s = initial, s.tool == .viewfinder {
            // Locking and reparenting can invalidate a pose solve without changing the visible cameras.
            revisionState["viewfinderUpdated"] = s.updatedAt.timeIntervalSinceReferenceDate
        }
        info["revision"] = SHA256.hash(data:try encode(revisionState)).map { String(format:"%02x",$0) }.joined()
        return info
    }

    private func handle(_ request:Request) async throws -> Object {
        guard let storage = chiselStorage, let session = store?.editingSession,
              boundChisel(session,storage) != nil else { return try await dispatch(request) }
        let tool: String
        if request.name == "original_film_scene_chisel", case let .string(name)? = request.args.operation?["name"],
           Self.originalReads.contains(name) || Self.originalWrites.contains(name) {
            tool = name
        } else if ChiselTrialReview.commands.contains(request.name) {
            tool = request.name
        } else { return try await dispatch(request) }
        let start = ProcessInfo.processInfo.systemUptime
        let record = trial
        do {
            var result = try await dispatch(request)
            let error = (result["original"] as? Object)?["isError"] as? Bool == true
            let actions: [String] = tool == "edit_film_scene_chisel" ? (request.args.operations ?? []).compactMap {
                if case let .string(name)? = $0["action"] { return name }
                return nil
            } : []
            record.record(tool, elapsed:ProcessInfo.processInfo.systemUptime-start, failed:error,
                          changed:result["changed"] as? Bool == true, actions:actions)
            if tool == "get_film_scene_chisel", request.args.review == true {
                guard record === trial else { throw CancellationError() }
                result["review"] = record.summary
            }
            return result
        } catch {
            if record === trial { record.record(tool, elapsed:ProcessInfo.processInfo.systemUptime-start, failed:true) }
            throw error
        }
    }

    private func dispatch(_ request:Request) async throws -> Object {
        guard let store else { throw ProjectFileError("Film Scene 尚未打开。") }
        let name = request.name, a = request.args
        if name == "get_film_scene_service_status" {
            return ["running":true,"service":"film-scene-v1","variant":variant,"version":Bundle.main.infoDictionary?["CFBundleShortVersionString"] as? String ?? "test",
                    "chiselProtocol":6, "expectedAdapter":"1.9.0"]
        }
        if name == "get_film_scene_project" { return try await snapshot(store) }
        if name == "get_film_scene_edit_source" { return try editSource(a,store) }
        if name == "capture_film_scene_chisel" { return try await captureChisel(store) }
        if name == "original_film_scene_chisel" {
            // Keep a complete original call (including any subcalls) on this activation.
            guard !editing, !store.isCreatingSession, store.transfer == nil,
                  let storage = store.storage, let session = store.editingSession,
                  let viewport = boundChisel(session, storage), let op = a.operation,
                  case let .string(tool)? = op["name"], case .object? = op["arguments"],
                  op.count == 2 else { throw ProjectFileError("请打开可用的 Chisel 布景并等待当前操作结束。") }
            let reads = Self.originalReads, writes = Self.originalWrites
            guard reads.contains(tool) || writes.contains(tool) else { throw ProjectFileError("未知 Chisel 入口。") }
            if writes.contains(tool) {
                guard NSApp.modalWindow == nil, NSApp.windows.allSatisfy({ $0.attachedSheet == nil }) else {
                    throw ProjectFileError("请先完成当前交互。")
                }
            }
            editing = true
            defer { editing = false }
            let info = try await snapshot(store)
            guard (reads.contains(tool) && a.revision == nil) || a.revision == info["revision"] as? String,
                  let active = info["active"] as? Object, let rev = active["sceneRevision"] as? String,
                  active["dirty"] as? Bool == false, store.editingSession?.id == session.id,
                  boundChisel(session,storage) === viewport else {
                throw ProjectFileError("STALE_REVISION 请等到保存完成并重新读取场景。")
            }
            var scoped = op
            scoped["blockoutReady"] = .bool(blockoutReady && blockoutPlan?.needsRegions == false)
            var result = try await viewport.originalChiselTool(try json(scoped), revision:rev)
            if result["changed"] as? Bool == true { sequence &+= 1 }
            let current = try await snapshot(store)
            guard !store.isCreatingSession, store.editingSession?.id == session.id,
                  boundChisel(session,storage) === viewport, let now = current["active"] as? Object,
                  let currentRev = now["sceneRevision"] as? String, now["dirty"] as? Bool == false,
                  result["revision"] as? String == currentRev else {
                throw ProjectFileError("STALE_REVISION 场景已变化，请先检查实际结果，勿直接重试。")
            }
            result["revision"] = current["revision"]
            result["sceneRevision"] = currentRev
            result["projectID"] = storage.document.id.uuidString
            result["sessionID"] = session.id.uuidString
            result["history"] = now["history"]
            result["blockout"] = blockoutStatus
            return result
        }
        if name == "get_film_scene_chisel" || name == "get_film_scene_chisel_controls" || name == "capture_film_scene_camera_layers" {
            let info = try await snapshot(store)
            guard let storage = store.storage, let session = store.editingSession,
                  let viewport = boundChisel(session,storage), let active = info["active"] as? Object,
                  let sceneRevision = active["sceneRevision"] as? String,
                  active["sessionID"] as? String == session.id.uuidString else {
                throw ProjectFileError("请打开 Chisel 场景并等待视口就绪。")
            }
            var result: Object
            if name == "get_film_scene_chisel_controls" {
                result = try await viewport.chiselControls(section:a.section ?? "summary",operation:nil,revision:sceneRevision)
            } else if name == "capture_film_scene_camera_layers" {
                guard a.revision == info["revision"] as? String, active["dirty"] as? Bool == false else {
                    throw ProjectFileError("STALE_REVISION 请在场景保存后重新读取工程。")
                }
                guard let camera = a.cameraID, !camera.isEmpty,
                      (a.width == nil) == (a.height == nil), (a.width ?? 1) > 0, (a.height ?? 1) > 0 else {
                    throw ProjectFileError("请提供有效的相机 ID 与成对的正整数宽高。")
                }
                var options: Object = ["cameraID":camera, "width":a.width ?? 1280, "height":a.height ?? 720]
                options["iterationID"] = a.iterationID
                result = try await viewport.captureChiselLayers(options,revision:sceneRevision)
                let latest = try await viewport.chiselSceneStatus()
                guard latest.revision == sceneRevision, !latest.dirty else {
                    throw ProjectFileError("STALE_REVISION 采集时场景已发生变化，请重新取景。")
                }
            } else {
                result = try await viewport.readChiselScene(revision:sceneRevision)
            }
            guard boundChisel(session,storage) === viewport, store.editingSession?.id == session.id,
                  !store.isCreatingSession else {
                throw ProjectFileError("STALE_REVISION Chisel 场景已变化，请重新读取工程。")
            }
            result["projectID"] = storage.document.id.uuidString
            result["sessionID"] = session.id.uuidString
            result["sceneRevision"] = sceneRevision
            result["revision"] = info["revision"]
            result["history"] = active["history"]
            result["blockout"] = active["blockout"]
            return result
        }
        if name == "capture_film_scene_view" {
            guard let s = store.editingSession, let model = model(s) else { throw ProjectFileError("请先打开取景场景。") }
            let result = try await live(model,command:["action":"capture"])
            guard store.editingSession?.id == s.id, self.model(s) === model else { throw CancellationError() }
            return result
        }
        guard !editing, store.transfer == nil, !store.isCreatingSession, NSApp.modalWindow == nil,
              NSApp.windows.allSatisfy({ $0.attachedSheet == nil }) else { throw ProjectFileError("请先完成正在进行的编辑。") }
        editing = true
        defer { editing = false }
        let info = try await snapshot(store)
        guard let revision = a.revision, revision == info["revision"] as? String, let storage = store.storage else {
            throw ProjectFileError("STALE_REVISION 请重新读取工程，检查当前项目和场景。")
        }
        if name == "get_film_scene_alignment_sources" || name == "stage_film_scene_alignment" || name == "apply_film_scene_alignment" {
            guard let s = store.editingSession, s.viewfinderMedia?.referenceFrames != nil,
                  let model = model(s), info["ready"] as? Bool == true else {
                throw ProjectFileError("请打开 Viewfinder 参考帧，等待加载和镜头移动结束。")
            }
            return try alignment(name,a,revision,store,s,storage,model)
        }
        if name == "blockout_visual_review" {
            return try await reviewBlockout(a, info:info, storage:storage, store:store)
        }
        if name == "prepare_film_scene_blockout" {
            return try await prepareBlockout(a, info:info, storage:storage, store:store)
        }
        if name == "create_film_scene_chisel" {
            guard store.route == .home, let name = a.name,
                  !name.trimmingCharacters(in:.whitespacesAndNewlines).isEmpty else {
                throw ProjectFileError("请在项目首页提供 Chisel 场景名称。")
            }
            let session = try store.createChisel(name:name)
            sequence &+= 1
            var result = Self.describeChisel(session,storage)
            result["applied"] = true
            result["refresh"] = "get_film_scene_project"
            return result
        }
        if name == "edit_film_scene_chisel" || name == "control_film_scene_chisel" || name == "preview_film_scene_chisel" ||
            name == "import_film_scene_chisel_glb" {
            guard let session = store.editingSession, let viewport = boundChisel(session,storage),
                  let sceneRevision = (info["active"] as? Object)?["sceneRevision"] as? String else {
                throw ProjectFileError("请等待原版 Chisel 视口就绪。")
            }
            var result: Object
            if name == "control_film_scene_chisel" {
                guard let op = a.operation else {throw ProjectFileError("请选择编辑器操作。")}
                if BlockoutPlan.createsGeometry(op) { try requireBlockout() }
                if case .string("prepareImageRender")? = op["action"], blockoutPlan?.needsAcceptance == true {
                    throw ProjectFileError("VISUAL_REVIEW_REQUIRED 照片粗模须先通过 review_film_scene_blockout 逐区复核并验收。")
                }
                result = try await viewport.chiselControls(section:nil,operation:try json(op),revision:sceneRevision)
            } else if name == "import_film_scene_chisel_glb" {
                guard let path = a.path else { throw ProjectFileError("请提供本地 GLB 模型路径。") }
                try requireBlockout()
                guard let parent = a.parentID, !parent.isEmpty else { throw ProjectFileError("导入模型前请先创建分组并传 parentID。") }
                result = try await viewport.importChiselModel(path:path,position:a.position,parentID:parent,revision:sceneRevision)
            } else if name == "preview_film_scene_chisel" {
                var options: Object = [:]
                options["action"] = a.action
                options["pathID"] = a.pathID
                options["frame"] = a.frame
                options["capture"] = a.capture
                result = try await viewport.previewChisel(options, revision:sceneRevision)
            } else {
                guard let operations = a.operations, (1...64).contains(operations.count) else {
                    throw ProjectFileError("请提供一组 Chisel 操作。")
                }
                if operations.count == 1, operations[0].count == 1,
                   case let .string(actionName)? = operations[0]["action"], let action = ChiselHistoryAction(rawValue:actionName) {
                    try await viewport.applyChiselHistory(action, revision:sceneRevision)
                    result = ["action":action.rawValue]
                } else {
                    if operations.contains(where:BlockoutPlan.createsGeometry) { try requireBlockout() }
                    result = try await viewport.editChiselScene(try json(operations), revision:sceneRevision)
                }
            }
            guard !store.isCreatingSession, store.editingSession?.id == session.id,
                  boundChisel(session,storage) === viewport else {
                throw ProjectFileError("Chisel 场景已变化，请重新读取工程。")
            }
            sequence &+= 1
            result["applied"] = true
            result["projectID"] = storage.document.id.uuidString
            result["sessionID"] = session.id.uuidString
            result["refresh"] = "get_film_scene_chisel"
            result["blockout"] = blockoutStatus
            if name == "import_film_scene_chisel_glb" || name == "control_film_scene_chisel" {
                let current = try await snapshot(store)
                guard !store.isCreatingSession, store.editingSession?.id == session.id,
                      boundChisel(session,storage) === viewport else {
                    throw ProjectFileError("Chisel 场景已变化，请重新读取工程。")
                }
                result["revision"] = current["revision"]
                result["sceneRevision"] = (current["active"] as? Object)?["sceneRevision"]
                result["blockout"] = blockoutStatus
            }
            return result
        }
        if name == "return_film_scene_edit" {
            guard let session = store.editingSession, let model = model(session), info["ready"] as? Bool == true else {
                throw ProjectFileError("请打开原取景场景，等待视口就绪后重试。")
            }
            let result = try await receiveEdit(a,store,session,storage,model)
            sequence &+= 1
            return result
        }
        if name == "open_film_scene_session" {
            if a.sessionID == "home", let s = store.editingSession, s.tool == .chisel {
                if let leave = store.leaveOriginalChisel { try await leave() }
                else { store.returnHome() }
            } else if a.sessionID == "home", info["ready"] as? Bool == true, let s = store.editingSession, let capture = store.captureEditor {
                let changes = await capture()
                guard store.storage === storage, store.editingSession?.id == s.id, let changes, store.saveEditor(changes) else {
                    throw ProjectFileError("未能保存当前机位。")
                }
                store.returnHome()
            } else {
                guard store.route == .home, let id = UUID(uuidString:a.sessionID ?? ""),
                      storage.document.sessions.contains(where: { $0.id == id && ($0.tool == .viewfinder || $0.tool == .chisel) }) else {
                    throw ProjectFileError("请先返回首页，再打开有效的 Viewfinder 或 Chisel 场景。")
                }
                try store.enterSession(id)
                guard store.editingSession?.id == id else { throw ProjectFileError("打开场景失败。") }
            }
        } else {
            guard let s = store.editingSession, let model = model(s), info["ready"] as? Bool == true else {
                throw ProjectFileError("请等待 Viewfinder 加载和镜头移动结束。")
            }
            try await apply(name,a,store,s,storage,model)
        }
        sequence &+= 1
        return ["applied":true,"action":name,"refresh":"get_film_scene_project"]
    }

    private func apply(_ name:String,_ a:Args,_ store:AppStore,_ s:SessionRecord,
                       _ storage:ProjectStorage,_ model:ViewportModel) async throws {
        let id = s.id
        let invalid = ProjectFileError("无效操作或参数，请重新读取当前工程。")
        func authorized() throws {
            guard a.confirmPaid == true else { throw ProjectFileError("使用 Atlas 前需要明确授权费用。") }
        }
        func checkCurrent() throws {
            guard store.storage === storage, store.editingSession == s, self.model(s) === model else { throw CancellationError() }
        }
        let previousError = store.bannerError
        switch name {
        case "move_film_scene_camera":
            var command:Object = ["action":a.action ?? ""]
            switch a.action {
            case "recall":
                guard let i = a.index, try storage.sessionEntries(s).indices.contains(i) else { throw invalid }
                command["index"] = i
            case "lookAt":
                guard a.position != nil || a.target != nil || a.fov != nil || a.roll != nil else { throw invalid }
                for v in [a.position,a.target].compactMap({$0}) where v.count != 3 { throw invalid }
                if let fov = a.fov, !(10...120).contains(fov) { throw invalid }
                command["position"] = a.position
                command["target"] = a.target
                command["roll"] = a.roll
                command["fov"] = a.fov
            case "showAll": break
            default: throw invalid
            }
            let result = try await live(model,command:command)
            guard store.storage === storage, store.editingSession?.id == id, self.model(s) === model,
                  let raw = result["pose"] as? Object else { throw CancellationError() }
            let pose = try JSONDecoder().decode(CameraPose.self,from:encode(raw))
            guard store.saveEditor(.init(sessionID:id,name:nil,pose:pose,preview:nil)) else { throw invalid }
        case "edit_film_scene_frames":
            if a.action == "undo" || a.action == "redo" {
                let redo = a.action == "redo"
                let before = store.history.past.count
                store.moveHistory(redo:redo)
                guard before != store.history.past.count else { throw ProjectFileError("没有可用的历史操作。") }
                return
            }
            let indices = Set(a.indices ?? [])
            guard !indices.isEmpty, indices.isSubset(of:Set(try storage.sessionEntries(s).indices)) else { throw invalid }
            switch a.action {
            case "show","hide":
                let hidden = Set(s.viewfinderMedia?.hiddenFrames ?? [])
                let change = a.action == "show" ? indices.intersection(hidden) : indices.subtracting(hidden)
                if !change.isEmpty { store.toggleFrames(change) }
                model.hiddenFrames = store.editingSession?.viewfinderMedia?.hiddenFrames ?? []
            case "delete":
                guard a.confirmDelete == true, let pose = await model.capturePose() else { throw invalid }
                try checkCurrent()
                store.deleteFrames(indices,pose:pose)
            case "pose":
                guard indices.count == 1, let i = indices.first, let p = a.position, p.count == 3,
                      let q = a.quaternion, q.count == 4 else { throw invalid }
                let norm = sqrt(q.reduce(0){$0+$1*$1})
                guard norm.isFinite, norm > 0 else { throw invalid }
                let edits = [ReferenceFrames.Edit(index:i,position:p,quaternion:q.map{$0/norm})]
                guard store.editFrames(edits) else { throw invalid }
                model.applyFrames(edits)
            default: throw invalid
            }
        case "import_film_scene_zip":
            guard store.canImport, let path = a.path, path.hasPrefix("/"), path.lowercased().hasSuffix(".zip") else { throw invalid }
            try await store.appendPackage(URL(fileURLWithPath:path),into:id)
        case "set_film_scene_settings":
            guard s.hasPhotoStrip, s.jobs.caption == nil, (a.seed ?? 0) >= 0,
                  a.prompt != nil || a.clearCaption == true || a.seed != nil || a.locked != nil || a.enhance != nil else { throw invalid }
            let changed = a.prompt != nil && a.prompt != s.scenePrompt
            let clear = a.clearCaption == true
            if s.viewfinderMedia?.caption != nil && !clear && (changed || a.enhance != nil) {
                throw ProjectFileError("保留现有 Caption 时不能改写原文或调整增强。")
            }
            try store.changeGeneration(id) { state,session in
                if changed || clear {
                    state.revision = UUID()
                    state.captionInputs = nil
                    session.viewfinderMedia?.caption = nil
                    if let prompt = a.prompt { session.viewfinderMedia?.importedPrompt = prompt }
                }
                if let seed = a.seed { state.seed = seed }
                if let locked = a.locked { state.locked = locked }
                if let enhance = a.enhance { state.enhance = enhance }
            }
        case "generate_film_scene_caption":
            try authorized()
            guard s.jobs.caption == nil, !store.poseIsRunning(id) else { throw invalid }
            _ = try storage.captionEntries(s)
            store.generateCaption(id)
            guard store.editingSession?.jobs.caption != nil else { throw invalid }
        case "render_film_scene_view":
            try authorized()
            guard let format = try s.workFormat ?? storage.sessionEntries(s).first.flatMap({ e in
                WorkFormat.allCases.first { $0.pixels == [e.camera.intrinsics.width,e.camera.intrinsics.height] }
            }) else { throw invalid }
            let camera = try await model.renderCamera(format)
            try checkCurrent()
            _ = try storage.validate(s,targets:s.jobs.waiting.map(\.camera) + [camera])
            store.enqueue(camera,for:id)
            guard store.editingSession?.jobs.count == s.jobs.count+1 else { throw invalid }
        case "add_film_scene_photo":
            try authorized()
            guard let path = a.path, path.hasPrefix("/"), let format = s.workFormat, !s.hasPendingPhoto,
                  s.viewfinderMedia?.referenceFrames != nil else { throw invalid }
            let x = a.cropX ?? 0.5, y = a.cropY ?? 0.5
            guard (0...1).contains(x), (0...1).contains(y) else { throw invalid }
            let anchor = try await model.intakeAnchor()
            let photo = try await Task.detached { try SinglePhoto(url:URL(fileURLWithPath:path)) }.value
            try checkCurrent()
            try await store.confirmSinglePhoto(photo,format:format,position:CGPoint(x:x,y:y),for:id,anchor:anchor)
        case "control_film_scene_job":
            switch a.action {
            case "removeTarget":
                guard let target = UUID(uuidString:a.targetID ?? ""),
                      ((s.jobs.batch?.active ?? []) + s.jobs.waiting).contains(where: { $0.id == target }) else { throw invalid }
                store.removeTarget(target,session:id)
            case "discardCaption":
                guard s.jobs.caption != nil else { throw invalid }
                store.discardCaption(id)
            case "resumeCaption","resumeRender":
                try authorized()
                let caption = a.action == "resumeCaption"
                guard let job = caption ? s.jobs.caption : s.jobs.batch, store.generationTasks[job.id] == nil else { throw invalid }
                store.runJob(id,caption:caption)
            default: throw invalid
            }
        default: throw invalid
        }
        if let error = store.bannerError, error != previousError { throw ProjectFileError(error) }
    }
}

extension MCPService {
    private struct AlignmentPose: Decodable {
        let frameNumber: Int
        let position, quaternion: [Double]

        func edit() throws -> ReferenceFrames.Edit {
            let norm = sqrt(quaternion.reduce(0) { $0 + $1 * $1 })
            guard position.count == 3, position.allSatisfy(\.isFinite),
                  quaternion.count == 4, norm.isFinite, norm > 0 else {
                throw ProjectFileError("照片 \(frameNumber) 的位置或旋转无效。")
            }
            return .init(index:frameNumber-1,position:position,quaternion:quaternion.map { $0 / norm })
        }
    }

    // Alternatives for one revision share the immutable frame array. An ID never holds a project open.
    private struct AlignmentPreview {
        let revision: String
        let activation, project, session: UUID
        let frames: [ReferenceFrames.Entry]
        let edits: [ReferenceFrames.Edit]
    }

    private func alignment(_ name:String,_ a:Args,_ revision:String,_ store:AppStore,_ s:SessionRecord,
                           _ storage:ProjectStorage,_ model:ViewportModel) throws -> Object {
        // Recheck after snapshot's asynchronous WebKit read. Validation and the batch save are synchronous.
        let running = store.generationTasks.keys
        let jobs = [s.jobs.batch?.id,s.jobs.caption?.id].compactMap { $0 }
        guard store.transfer == nil, !store.isCreatingSession, NSApp.modalWindow == nil,
              NSApp.windows.allSatisfy({ $0.attachedSheet == nil }), localEditInspector?.isReplacing != true,
              !model.videoPlaying, !model.videoOutput, !model.editingSplatRegion, model.loadingSplat == nil,
              !s.hasPendingPhoto, !store.poseIsRunning(s.id), !jobs.contains(where:running.contains),
              !s.reconstructions.contains(where:{ running.contains($0.id) }),
              !s.videos.contains(where:{ $0.pending.map { running.contains($0.id) } == true }),
              s.replacements?.contains(where:{ running.contains($0.id) }) != true else {
            throw ProjectFileError("请先完成当前场景的编辑、播放或生成任务，再进行照片配准。")
        }
        let scene = store.sceneEdit(s)
        let frames = scene.frames
        func validate(_ numbers:[Int], moving:Bool) throws {
            guard !numbers.isEmpty, Set(numbers).count == numbers.count,
                  numbers.allSatisfy({ $0 > 0 && $0 <= frames.count }) else {
                throw ProjectFileError("请提供当前场景中不重复的照片编号，从 1 开始。")
            }
            let hidden = Set(s.viewfinderMedia?.hiddenFrames ?? [])
            let visible = scene.tree.visibleIDs
            let locked = scene.tree.protectedIDs
            let parents = Set(scene.tree.nodes.compactMap(\.parent))
            let children = Set(scene.tree.nodes.filter { $0.parent != nil }.map(\.id))
            for number in numbers {
                let entry = frames[number-1], id = SceneHierarchy.photoID(entry)
                guard !hidden.contains(number-1), visible.contains(id) else {
                    throw ProjectFileError("请先显示照片 \(number)，再进行配准。")
                }
                guard !moving || !locked.contains(id) else {
                    throw ProjectFileError("照片 \(number) 已锁定，只能用作固定参考。")
                }
                guard !parents.contains(id), !children.contains(id), (entry.sceneScale ?? [1,1,1]) == [1,1,1] else {
                    throw ProjectFileError("照片 \(number) 有父子关系或非默认缩放。配准仅支持独立且未缩放的照片。")
                }
            }
        }
        switch name {
        case "get_film_scene_alignment_sources":
            let numbers = a.frameNumbers ?? []
            try validate(numbers,moving:false)
            let prefix = ProjectStorage.sessionPrefix(s.id)
            // Only the authenticated local adapter receives these paths. Use exactly the WebView's RGBD pair.
            let sources:[Object] = try numbers.map { number in
                let entry = frames[number-1]
                return ["frameNumber":number,"name":entry.label,"camera":try json(entry.camera),
                        "imagePath":try storage.resource(prefix+entry.image).path,
                        "depthPath":try storage.resource(prefix+entry.depth).path]
            }
            return ["revision":revision,"frames":sources]
        case "stage_film_scene_alignment":
            let poses = a.poses ?? []
            try validate(poses.map(\.frameNumber),moving:true)
            let edits = try poses.map { try $0.edit() }
            let id = UUID()
            if alignmentPreviews.values.first?.revision != revision { alignmentPreviews.removeAll() }
            alignmentPreviews[id] = AlignmentPreview(revision:revision,activation:storageActivation,
                project:storage.document.id,session:s.id,frames:frames,edits:edits)
            return ["previewID":id.uuidString,"revision":revision]
        case "apply_film_scene_alignment":
            guard a.confirmApply == true else { throw ProjectFileError("请先明确确认采用这份配准预览。") }
            guard let id = a.previewID, let preview = alignmentPreviews[id], preview.revision == revision,
                  preview.activation == storageActivation, preview.project == storage.document.id,
                  preview.session == s.id, preview.frames == frames else {
                throw ProjectFileError("STALE_REVISION 配准预览已失效，请重新预览。")
            }
            let numbers = preview.edits.map { $0.index + 1 }
            try validate(numbers,moving:true)
            guard store.editFrames(preview.edits) else { throw ProjectFileError("未能保存配准机位，请检查工程和预览。") }
            // changeScene already replays hierarchy edits through the editor's replayFrames callback.
            if s.sceneHierarchy == nil || store.replayFrames == nil { model.applyFrames(preview.edits) }
            alignmentPreviews.removeAll()
            sequence &+= 1
            return ["applied":true,"previewID":id.uuidString,"frameNumbers":numbers,"refresh":"get_film_scene_project"]
        default: throw ProjectFileError("未知的配准操作。")
        }
    }
}

extension MCPService {
    private struct EditRect: Decodable {
        let x,y,width,height: Double

        func checked() throws -> CGRect {
            guard [x,y,width,height].allSatisfy({ $0.isFinite && (0...1).contains($0) }),
                  width > 0, height > 0, x+width <= 1, y+height <= 1 else {
                throw ProjectFileError("选区须为左上原点、完整落在 0 到 1 范围内的非空矩形。")
            }
            return CGRect(x:x,y:y,width:width,height:height)
        }
    }

    // Only the app creates these local tickets. All reads of image bytes resolve the active card through
    // ProjectStorage, never a path supplied by an agent or recorded in a ticket.
    private struct EditBinding: Codable, Equatable {
        let project: UUID, location: String, session: UUID, frameID: String
        let image: String, depth: String, sourceDigest: String
        let replacement: UUID?, version: ReplacementVersion?
    }

    private struct EditSource {
        let binding: EditBinding
        let file: ReferenceFrames.PhotoFile
        let width,height: Int
    }

    private func directory(_ name:String) throws -> URL {
        let dir = try ProjectStorage.local(name,in:descriptor.deletingLastPathComponent())
        try FileManager.default.createDirectory(at:dir,withIntermediateDirectories:true,
                                               attributes:[.posixPermissions:0o700])
        return dir
    }

    private func loadBinding(_ id:String) throws -> EditBinding {
        guard let uuid = UUID(uuidString:id) else { throw ProjectFileError("局部修改任务编号无效。") }
        let path = try ProjectStorage.local(uuid.uuidString+".json",in:directory("LocalEditTasks"))
        guard let data = try? Data(contentsOf:path), let binding = try? JSONDecoder().decode(EditBinding.self,from:data) else {
            throw ProjectFileError("未找到这个局部修改任务。请使用这台 Mac 上 Film Scene 提供的任务编号。")
        }
        return binding
    }

    func retireLocalEditTask(_ id:String) {
        guard let uuid = UUID(uuidString:id) else { return }
        do {
            let path = try ProjectStorage.local(uuid.uuidString+".json",in:directory("LocalEditTasks"))
            try FileManager.default.removeItem(at:path)
        } catch let error as NSError where error.domain == NSCocoaErrorDomain && error.code == NSFileNoSuchFileError {
            return
        } catch {
            store?.bannerError = "未能注销局部修改任务：" + error.localizedDescription
        }
    }

    private func register(_ binding:EditBinding) throws -> String {
        let id = UUID().uuidString
        let path = try ProjectStorage.local(id+".json",in:directory("LocalEditTasks"))
        try JSONEncoder().encode(binding).write(to:path,options:.withoutOverwriting)
        return id
    }

    private func original(_ entry:ReferenceFrames.Entry, session:SessionRecord, storage:ProjectStorage) throws -> EditSource {
        let url = try storage.resource(ProjectStorage.sessionPrefix(session.id)+entry.image)
        let file = try ReferenceFrames.photoFile(url:url,label:entry.label)
        guard let image = CGImageSourceCreateWithData(file.bytes as CFData,nil),
              let properties = CGImageSourceCopyPropertiesAtIndex(image,0,nil) as? [CFString:Any],
              let width = properties[kCGImagePropertyPixelWidth] as? Int,
              let height = properties[kCGImagePropertyPixelHeight] as? Int,
              width == entry.camera.intrinsics.width, height == entry.camera.intrinsics.height else {
            throw ProjectFileError("原图像素与当前机位标定不一致，请检查工程素材。")
        }
        let frameID = SceneHierarchy.photoID(entry)
        let version = session.replacements?.first { $0.targetID == frameID && $0.isCurrent == true }
        let digest = SHA256.hash(data:file.bytes).map { String(format:"%02x",$0) }.joined()
        let binding = EditBinding(project:storage.document.id,location:storage.location.path,session:session.id,
            frameID:frameID,image:entry.image,depth:entry.depth,sourceDigest:digest,replacement:version?.id,version:version?.active)
        return EditSource(binding:binding,file:file,width:width,height:height)
    }

    private func currentIndex(_ binding:EditBinding, in entries:[ReferenceFrames.Entry],
                              session:SessionRecord, storage:ProjectStorage) throws -> Int {
        guard storage.document.id == binding.project, storage.location.path == binding.location, session.id == binding.session else {
            throw ProjectFileError("任务属于另一个工程或场景。请打开原取景场景后重试。")
        }
        guard let index = entries.firstIndex(where:{ SceneHierarchy.photoID($0) == binding.frameID }) else {
            throw ProjectFileError("原机位已移除。请重新为目标照片建立任务。")
        }
        return index
    }

    func createLocalEditTask(sessionID:UUID,targetID:String) throws -> String {
        guard let store, let storage = store.storage, let session = store.editingSession,
              session.id == sessionID, let index = store.sceneEdit(session).frameIndex(targetID) else {
            throw ProjectFileError("请选择当前取景场景中的目标照片。")
        }
        let entry = store.sceneEdit(session).frames[index]
        return try register(original(entry,session:session,storage:storage).binding)
    }

    private func editSource(_ a:Args,_ store:AppStore) throws -> Object {
        guard !store.isCreatingSession, let session = store.editingSession, session.tool == .viewfinder,
              let storage = store.storage else { throw ProjectFileError("请打开目标取景场景。") }
        guard [a.taskID != nil,a.frameNumber != nil,a.frameName != nil].filter({$0}).count <= 1,
              a.path == nil else { throw ProjectFileError("请使用一个任务编号、照片编号或照片名指定原图。") }

        let entries = store.sceneEdit(session).frames
        let binding = try a.taskID.map(loadBinding)
        let index: Int
        if let binding {
            index = try currentIndex(binding,in:entries,session:session,storage:storage)
        } else if let number = a.frameNumber {
            guard number > 0, number <= entries.count else { throw ProjectFileError("照片编号超出本场景范围。") }
            index = number - 1
        } else if let name = a.frameName {
            let matches = entries.indices.filter { entries[$0].label == name }
            guard matches.count == 1 else {
                throw ProjectFileError(matches.isEmpty ? "没有同名照片，请核对照片名称或编号。" : "有多张同名照片，请指定照片编号。")
            }
            index = matches[0]
        } else if let inspector = localEditInspector, model(session) != nil, inspector.isReplacing,
                  let id = inspector.targetID, let target = entries.firstIndex(where:{SceneHierarchy.photoID($0) == id}) {
            index = target
        } else {
            guard let model = model(session), model.selectedRender == nil, model.selection.count == 1,
                  let selected = model.selection.first, entries.indices.contains(selected) else {
                throw ProjectFileError("请指定照片编号或名称，或在取景场景中单独选中一张照片。")
            }
            index = selected
        }
        let source = try original(entries[index],session:session,storage:storage)
        if let binding, binding != source.binding { throw Self.staleEdit }
        let taskID:String
        if let supplied = a.taskID, let id = UUID(uuidString:supplied) { taskID = id.uuidString }
        else if model(session) != nil, let waiting = localEditInspector?.localEditTaskID,
                (try? loadBinding(waiting)) == source.binding { taskID = waiting }
        else { taskID = try register(source.binding) }

        guard let ext = source.file.type.preferredFilenameExtension, let mime = source.file.type.preferredMIMEType else {
            throw ProjectFileError("无法识别原图格式。")
        }
        // Keep the export outside the live archive cache so writing a variation never modifies the project.
        let path = try ProjectStorage.local(source.binding.sourceDigest+"."+ext,in:directory("Originals"))
        if !FileManager.default.fileExists(atPath:path.path) || (try? Data(contentsOf:path)) != source.file.bytes {
            try source.file.write(to:path)
        }
        try FileManager.default.setAttributes([.posixPermissions:0o400],ofItemAtPath:path.path)
        return ["taskID":taskID,"projectID":storage.document.id.uuidString,"sessionID":session.id.uuidString,
                "frameID":source.binding.frameID,"frameNumber":index+1,"frameName":entries[index].label,
                "width":source.width,"height":source.height,"sourcePath":path.path,
                "mimeType":mime,"data":source.file.bytes.base64EncodedString()]
    }

    private static var staleEdit: ProjectFileError {
        ProjectFileError("照片版本已变化。请为当前版本重新建立局部修改任务。")
    }

    private func receiveEdit(_ a:Args,_ store:AppStore,_ session:SessionRecord,
                             _ storage:ProjectStorage,_ model:ViewportModel) async throws -> Object {
        guard a.confirmed == true else { throw ProjectFileError("回传前请确认改图成品。") }
        guard let taskID = a.taskID.flatMap(UUID.init(uuidString:))?.uuidString, let path = a.path, path.hasPrefix("/"), !path.contains("\0"),
              let inspector = localEditInspector else { throw ProjectFileError("回传需要任务编号、本地改图和已打开的取景检查器。") }
        let rects = try (a.rects ?? []).map { try $0.checked() }
        let binding = try loadBinding(taskID)
        let entries = store.sceneEdit(session).frames
        let index = try currentIndex(binding,in:entries,session:session,storage:storage)
        let entry = entries[index]
        guard try original(entry,session:session,storage:storage).binding == binding else { throw Self.staleEdit }
        let url = URL(fileURLWithPath:path).standardizedFileURL.resolvingSymlinksInPath()
        guard (try? url.resourceValues(forKeys:[.isRegularFileKey]).isRegularFile) == true else {
            throw ProjectFileError("请提供已保存到本机的改图文件。")
        }
        let frames = store.frames(for:session)
        guard frames.indices.contains(index) else { throw Self.staleEdit }
        try await inspector.receiveLocalEdit(taskID:taskID,url:url,rects:rects,index:index,entry:entry,frame:frames[index],
                                             session:session.id,entries:entries,model:model) {
            guard store.storage === storage, let live = store.editingSession, live.id == session.id,
                  self.model(live) === model, self.localEditInspector === inspector else {
                throw ProjectFileError("取景工作区已切换，请回到原场景后重试。")
            }
            // Reference manifests are immutable. A structural or version change during decoding requires
            // a fresh request so the existing frame indices are never applied to a different card.
            guard live.viewfinderMedia?.referenceFrames == session.viewfinderMedia?.referenceFrames else {
                throw ProjectFileError("导入期间机位列表或画面版本有变化。请重新读取工程后重试。")
            }
            return live
        }
        return ["applied":true,"status":"draft","taskID":taskID,"frameNumber":index+1,"frameName":entry.label,
                "rectCount":inspector.rects.count,"refresh":"get_film_scene_project"]
    }
}

extension MCPService {
    private var blockoutStatus: Object {
        var result: Object = ["mode": blockoutPlan?.mode.rawValue ?? "unset",
                              "ready": blockoutReady, "tool":"prepare_film_scene_blockout",
                              "requiresGroup":true,"photoCredits":CreditPrice.pose(true).total]
        result["referenceID"] = blockoutPlan?.referenceID
        result["cameraID"] = blockoutPlan?.cameraID
        result["visualReview"] = blockoutPlan?.visualReview
        return result
    }

    private func requireBlockout() throws {
        if blockoutReady {
            if blockoutPlan?.needsRegions == true {
                throw ProjectFileError("VISUAL_PLAN_REQUIRED 请用 review_film_scene_blockout 的 source 查看原图，再用 plan 登记构件清单。")
            }
            return
        }
        if blockoutPlan?.mode == .photo {
            throw ProjectFileError("REFERENCE_DEPTH_REQUIRED 照片还原须先完成原图估深和机位标定。请用 prepare_film_scene_blockout 继续。")
        }
        throw ProjectFileError("BLOCKOUT_SETUP_REQUIRED 请先调用 prepare_film_scene_blockout，按任务选择 photo、text 或 style。")
    }

    private func prepareBlockout(_ a: Args, info: Object, storage: ProjectStorage, store: AppStore) async throws -> Object {
        guard let session = store.editingSession, let viewport = boundChisel(session,storage),
              let active = info["active"] as? Object, let rev = active["sceneRevision"] as? String,
              active["dirty"] as? Bool == false else {
            throw ProjectFileError("请先打开布景，等视口就绪并完成保存。")
        }
        guard let mode = BlockoutPlan.Mode(rawValue:a.mode ?? "") else {
            throw ProjectFileError("请选择 photo（还原照片）、style（只借风格）或 text（文字搭景）。")
        }
        let activation = storageActivation
        func current() -> Bool {
            storageActivation == activation && store.storage === storage && store.editingSession?.id == session.id &&
                !store.isCreatingSession && boundChisel(session,storage) === viewport
        }
        func bind(_ plan: BlockoutPlan, ready: Bool) throws {
            guard current() else { throw CancellationError() }
            if plan != blockoutPlan { try plan.save(storage,session:session.id) }
            if blockoutPlan != plan || blockoutReady != ready {
                pendingReview = nil
                sequence &+= 1
            }
            blockoutPlan = plan
            blockoutValidated = ready
        }
        var result: Object = ["mode":mode.rawValue,"ready":true,"status":"ready","estimatedCredits":0]
        if mode == .photo {
            let ref = a.referenceID ?? (a.path == nil ? blockoutPlan?.referenceID : nil)
            guard a.path != nil || ref != nil else { throw ProjectFileError("photo 需要绝对路径 path 或工程内已有的 referenceID。") }
            if a.confirmPaid == true {
                guard let id = a.referenceID, id == blockoutQuote, a.path != nil else {
                    throw ProjectFileError("QUOTE_REQUIRED 请先用原图 path 获取报价，用户确认后携带原 path 和 referenceID。")
                }
            }
            let previous = blockoutPlan
            // Selecting a replacement invalidates the old task before any I/O.
            // A failed estimate must never leave the previous text/photo gate open.
            if !blockoutReady || previous?.mode != .photo || ref != previous?.referenceID || a.path != nil {
                try bind(BlockoutPlan(mode:.photo,referenceID:ref),ready:false)
            }
            blockoutQuote = nil
            result = try await blockoutDepth.handle(path:a.path,referenceID:ref,confirmPaid:a.confirmPaid == true,
                asset:a.asset,storage:storage,session:session,ledger:store.credits,current:current)
            guard current(), let id = result["referenceID"] as? String else { throw CancellationError() }
            let after = try await viewport.chiselSceneStatus()
            guard current(), after.revision == rev, !after.dirty else {
                throw ProjectFileError("STALE_REVISION 估深期间布景已变化。请刷新后复用已存结果。")
            }
            if result["ready"] as? Bool == true {
                guard let cam = result["camera"] as? Object else { throw BlockoutDepthCache.damaged }
                let idOfCamera = try await ensureReferenceCamera(cam, referenceID:id, previous:previous, viewport:viewport, revision:rev)
                try bind(.photo(referenceID:id,cameraID:idOfCamera,previous:previous),ready:true)
                result["cameraID"] = idOfCamera
            } else {
                try bind(BlockoutPlan(mode:.photo,referenceID:id),ready:false)
                if result["status"] as? String == "needsConfirmation" { blockoutQuote = id }
            }
        } else {
            guard a.path == nil, a.asset == nil, a.referenceID == nil, a.confirmPaid != true else {
                throw ProjectFileError("text 和 style 无需估深，请勿附带照片或付费参数。")
            }
            guard blockoutPlan?.mode != .photo || a.confirmModeChange == true else {
                throw ProjectFileError("REFERENCE_DEPTH_REQUIRED 当前是照片还原。只有用户改为文字或仅借风格时，才可用 confirmModeChange 切换。")
            }
            try bind(BlockoutPlan(mode:mode),ready:true)
            blockoutQuote = nil
        }
        let latest = try await snapshot(store)
        guard current() else { throw CancellationError() }
        result["revision"] = latest["revision"]
        result["projectID"] = storage.document.id.uuidString
        result["sessionID"] = session.id.uuidString
        result["mode"] = mode.rawValue
        result["blockout"] = blockoutStatus
        result["ready"] = blockoutReady
        return result
    }

    private func reviewBlockout(_ a: Args, info: Object, storage: ProjectStorage, store: AppStore) async throws -> Object {
        guard let session = store.editingSession, let viewport = boundChisel(session,storage),
              let active = info["active"] as? Object, let sceneRevision = active["sceneRevision"] as? String,
              let revision = a.revision, active["dirty"] as? Bool == false,
              blockoutReady, var plan = blockoutPlan, plan.mode == .photo,
              let referenceID = plan.referenceID, let cameraID = plan.cameraID else {
            throw ProjectFileError("REFERENCE_DEPTH_REQUIRED 请打开已保存的布景，用 prepare_film_scene_blockout 完成照片估深和机位标定。")
        }
        guard let source = try BlockoutDepthCache(referenceID).load(storage),
              let report = source.geometry, let geometry = try JSONSerialization.jsonObject(with:report) as? Object,
              let intrinsics = geometry["intrinsics"] as? Object, let camera = geometry["camera"] as? Object,
              let depth = source.output["depth.f32"] else { throw BlockoutDepthCache.damaged }
        let pixels = source.request.format.pixels
        let stale = ProjectFileError("STALE_REVISION 布景或清单已变化，请重新读取并复核。")
        var result: Object = [:]
        var current = info
        switch a.action {
        case "source":
            result["cropPNG"] = source.crop.base64EncodedString()
            result["geometry"] = geometry
        case "plan":
            try plan.planRegions(a.regions ?? [],width:pixels[0],height:pixels[1])
            result["geometry"] = geometry
            result["referenceDepthF32"] = depth.base64EncodedString()
        case "check":
            try requireBlockout()
            pendingReview = nil
            let scene = try await viewport.readChiselScene(revision:sceneRevision)
            guard let nodes = scene["nodes"] as? [Object],
                  nodes.contains(where:{ $0["id"] as? String == cameraID && matchesReferenceCamera($0,camera) }) else {
                throw ProjectFileError("REFERENCE_CAMERA_MOVED 参考机位已移动，须先恢复原标定或重新准备参考机位。")
            }
            let options: Object = ["cameraID":cameraID,"width":pixels[0],"height":pixels[1],"referenceIntrinsics":intrinsics]
            result = try await viewport.captureChiselLayers(options,revision:sceneRevision)
            current = try await snapshot(store)
            guard current["revision"] as? String == revision, blockoutPlan == plan,
                  boundChisel(session,storage) === viewport else { throw stale }
            let reference = try JSONDecoder().decode(RenderCamera.self,from:report)
            guard result["cameraID"] as? String == cameraID, result["width"] as? Int == pixels[0],
                  result["height"] as? Int == pixels[1], let captured = result["camera"] as? Object,
                  let pose = try? JSONDecoder().decode(RenderCamera.self,from:encode(captured)),
                  pose.hasValidCalibration(for:pixels), pose.matches(reference) else {
                throw ProjectFileError("REFERENCE_CALIBRATION_MISMATCH 采集结果与参考照片的机位或画幅不一致。")
            }
            let id = UUID().uuidString
            pendingReview = (id,revision,sceneRevision,plan)
            result["nodes"] = nodes.map { $0.filter { ["id","name","kind","parentID"].contains($0.key) } }
            result["reviewID"] = id
            result["cropPNG"] = source.crop.base64EncodedString()
            result["geometry"] = geometry
            result["referenceDepthF32"] = depth.base64EncodedString()
        case "accept":
            guard let pendingReview, pendingReview.id == a.reviewID, pendingReview.plan == plan,
                  pendingReview.revision == revision, pendingReview.sceneRevision == sceneRevision else { throw stale }
            guard let note = a.note?.trimmingCharacters(in:.whitespacesAndNewlines), !note.isEmpty else {
                throw ProjectFileError("请填写逐区复核结论。")
            }
            plan.review?.acceptance = .init(reviewID:pendingReview.id,sceneRevision:sceneRevision,note:note)
            result["reviewID"] = pendingReview.id
        default: throw ProjectFileError("请选择 source、plan、check 或 accept。")
        }
        if a.action == "plan" || a.action == "accept" {
            try plan.save(storage,session:session.id)
            blockoutPlan = plan
            pendingReview = nil
            sequence &+= 1
            current = try await snapshot(store)
            guard store.storage === storage, store.editingSession?.id == session.id,
                  boundChisel(session,storage) === viewport, blockoutPlan == plan,
                  let latest = current["active"] as? Object, latest["sceneRevision"] as? String == sceneRevision,
                  latest["dirty"] as? Bool == false else { throw stale }
        }
        result["revision"] = current["revision"]
        result["projectID"] = storage.document.id.uuidString
        result["sessionID"] = session.id.uuidString
        result["sceneRevision"] = sceneRevision
        result["cameraID"] = cameraID
        result["referenceID"] = referenceID
        result["regions"] = try json(plan.review?.regions ?? [])
        result["blockout"] = blockoutStatus
        return result
    }

    private func matchesReferenceCamera(_ item: Object, _ camera: Object) -> Bool {
        func close(_ a: [Double], _ b: [Double]) -> Bool {
            a.count == b.count && zip(a,b).allSatisfy { abs($0 - $1) < 1e-5 }
        }
        guard item["kind"] as? String == "camera",
              let p = item["position"] as? [Double], let t = item["target"] as? [Double],
              let angle = item["fov"] as? Double, let r = item["roll"] as? Double,
              let eye = camera["from"] as? [Double], let target = camera["lookAt"] as? [Double],
              let fov = camera["fov"] as? Double, let roll = camera["roll"] as? Double else { return false }
        return close(p,eye) && close(t,target) && close([angle,r],[fov,roll])
    }

    // Never overwrite a hand-moved camera. Recover the matching one after undo,
    // reopen or a lost response, preferring the existing binding over a namesake.
    private func ensureReferenceCamera(_ camera: Object, referenceID: String, previous: BlockoutPlan?,
                                       viewport: any ChiselMCPWorkspace, revision: String) async throws -> String {
        guard let eye = camera["from"] as? [Double], let target = camera["lookAt"] as? [Double],
              let fov = camera["fov"] as? Double, let roll = camera["roll"] as? Double,
              (5...160).contains(fov), eye.count == 3, target.count == 3 else {
            throw ProjectFileError("参考相机超出可用范围，请检查原图标定。")
        }
        let name = "参考机位 · " + String(referenceID.prefix(10))
        let scene = try await viewport.readChiselScene(revision:revision)
        let known = previous?.referenceID == referenceID ? previous?.cameraID : nil
        let nodes = scene["nodes"] as? [Object] ?? []
        if let known, nodes.contains(where:{ $0["id"] as? String == known && matchesReferenceCamera($0,camera) }) {
            return known
        }
        for item in nodes where item["name"] as? String == name && matchesReferenceCamera(item,camera) {
            if let id = item["id"] as? String { return id }
        }
        let op: Object = ["action":"addCamera","name":name,"ref":"reference","position":eye,
                          "target":target,"fov":fov,"roll":roll]
        let saved = try await viewport.editChiselScene([op], revision:revision)
        guard let id = (saved["refs"] as? [String:String])?["reference"] else {
            throw ProjectFileError("未取得参考机位，请刷新后复用本次估深。")
        }
        return id
    }
}
#endif
