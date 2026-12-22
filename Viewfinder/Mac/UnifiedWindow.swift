import AppKit
import WebKit
import UniformTypeIdentifiers

private final class WorkspaceWindow: NSWindow {
    var dragRegion = NSRect.zero
    private var lastUserActivation:TimeInterval?
    func consumeActivation() -> Bool {
        defer{lastUserActivation=nil}
        guard let timestamp=lastUserActivation else{return false}
        return ProcessInfo.processInfo.systemUptime-timestamp < 3
    }
    override func sendEvent(_ event:NSEvent) {
        if event.type == .magnify, let web=contentView as? WKWebView {
            // Consume AppKit's event before WebKit can also zoom or emit a wheel event.
            guard isVisible, isKeyWindow, attachedSheet == nil, !web.isHiddenOrHasHiddenAncestor,
                  (delegate as? UnifiedWindow)?.canInteract == true else{return}
            let p=web.convert(event.locationInWindow,from:nil)
            let phase:String
            if event.phase.contains(.cancelled) || !web.visibleRect.contains(p) {phase="cancelled"}
            else if event.phase.contains(.ended) {phase="ended"}
            else if event.phase.contains(.began) {phase="began"}
            else if event.phase.contains(.changed) {phase="changed"}
            else if event.phase.isEmpty {phase="none"}
            else {return}
            // DOM hit testing uses CSS pixels from the top left, independent of Retina scale.
            let x=(p.x-web.bounds.minX)/web.pageZoom
            let y=(web.isFlipped ? p.y-web.bounds.minY : web.bounds.maxY-p.y)/web.pageZoom
            let delta=event.magnification
            guard x.isFinite,y.isFinite,delta.isFinite else{return}
            web.evaluateJavaScript("window.filmStudioMagnify?.(\(delta),\(x),\(y),'\(phase)'); void 0",completionHandler:nil)
            return
        }
        if [.leftMouseDown,.rightMouseDown,.otherMouseDown].contains(event.type),
           let web=contentView as? WKWebView {
            let touch=event.subtype == .touch
            web.evaluateJavaScript("window.filmStudioSetTouch?.(\(touch)); void 0",completionHandler:nil)
        }
        if event.type == .leftMouseDown, attachedSheet == nil,
           !styleMask.contains(.fullScreen), let contentView {
            let p=contentView.convert(event.locationInWindow,from:nil)
            let top=contentView.isFlipped ? p.y : contentView.bounds.height-p.y
            if dragRegion.contains(NSPoint(x:p.x,y:top)) {
                WindowDragStrip.drag(self,event)
                return
            }
        }
        if event.type == .leftMouseUp || (event.type == .keyDown && !event.isARepeat && [36,49,76].contains(event.keyCode)) {
            lastUserActivation=ProcessInfo.processInfo.systemUptime
        }
        super.sendEvent(event)
    }
}

/// Studio binds one document at a time to the live renderer.
@MainActor
final class UnifiedWindow: NSObject, NSWindowDelegate, WKNavigationDelegate, WKUIDelegate, WKScriptMessageHandlerWithReply {
    static var first: UnifiedWindow? { owners.values.first }
    static var focused: UnifiedWindow? { owners.values.first { $0.window.isKeyWindow } }
    private static var owners = [UUID:UnifiedWindow]()
    static let key = ProjectStorage.workspaceKey
    let id = UUID()
    let window: NSWindow
    let web: WKWebView
    private(set) var store: AppStore
    var archive: ProjectStorage?
    private let page: URL
    private lazy var atlas = UnifiedAtlas(store:store)
    private var replies = [String:Data]()
    private var input = Data()
    private(set) var initialized = false
    private(set) var launching:Bool
    private(set) var isSample: Bool
    private(set) var documentToken="window"
    // A request can suspend in WebKit while the user opens a second document.
    // Preserve that user action, but bind it only after the current reply.
    private var afterMCP: (() -> Void)?
    var mcpActive = false {
        didSet {
            if !mcpActive, let action = afterMCP { afterMCP = nil; action() }
        }
    }
    private var approvals=[String:StudioApproval]()
    private(set) var switching = false
    private var candidate: (store:AppStore,sample:Bool)?
    var canInteract:Bool { initialized && !switching && !closing && window.attachedSheet == nil }
    private var selectedFiles=[String:URL]()
    private lazy var editHandoff = check == nil ? StudioEditHandoff() : StudioEditHandoff(openDraft:{_ in true})
    private var seedTicket:(key:String,document:String,phase:String,revision:String,cameras:[String],fresh:Int,resolution:String)?
    private let blockSize=768*1024
    private(set) var closing = false
    private let uploads = StudioUploads()
    private var bindings = [String:ProjectStorage]()
    var check: UnifiedCheck?

    init(_ store:AppStore,sample:Bool,check:UnifiedCheck? = nil,launching:Bool = false) throws {
        self.launching=launching
        self.store=store
        isSample=sample
        self.check=check
        archive = sample ? nil : store.storage
        guard let url=Bundle.main.url(forResource:"Workspace",withExtension:"html",subdirectory:"Unified")
        else {throw ProjectFileError("未找到统一工作区组件。")}
        page=URL(string:"atlas-local://app/"+url.lastPathComponent)!
        let config=WKWebViewConfiguration()
        config.websiteDataStore = .nonPersistent()
        config.setURLSchemeHandler(BundleAssets(url.deletingLastPathComponent(),sceneFolder:nil),forURLScheme:"atlas-local")
        let size=NSSize(width:1450,height:860)
        let options=StudioApplication.shared.preferences.options
        let flags=try JSONEncoder().encode(options)
        let prefs=String(decoding:flags,as:UTF8.self)
        // The current document owns operation polling and result persistence,
        // even when another window covers the viewport.
        config.preferences.inactiveSchedulingPolicy = .none
        config.userContentController.addUserScript(.init(source:"window.filmStudio=true;window.studioLaunching=\(launching);window.studioPreferences=\(prefs)",injectionTime:.atDocumentStart,forMainFrameOnly:true))
        web=WKWebView(frame:NSRect(origin:.zero,size:size),configuration:config)
        window=WorkspaceWindow(contentRect:web.frame,styleMask:[.titled,.closable,.resizable,.miniaturizable],backing:.buffered,defer:false)
        super.init()
        bindings["window"]=archive
        window.isReleasedWhenClosed=false
        WindowChromeConfigurator.apply(to:window)
        window.title=launching ? "Film Scene Studio" : archive?.document.name ?? (sample ? "竹林茶楼" : "未命名工程")
        web.underPageBackgroundColor=NSColor(srgbRed:0.067,green:0.071,blue:0.082,alpha:1)
        window.contentMinSize=NSSize(width:820,height:600)
        window.contentView=web
        window.delegate=self
        window.appearance=NSAppearance(named:.darkAqua)
        web.allowsMagnification=false
        web.navigationDelegate=self;web.uiDelegate=self
        web.configuration.userContentController.addScriptMessageHandler(self,contentWorld:.page,name:"workspace")
        check?.prepare(self)
    }
    func show() {
        Self.owners[id]=self
        if let visible=NSScreen.main?.visibleFrame {
            window.setContentSize(NSSize(width:min(window.frame.width,visible.width),height:min(window.frame.height,visible.height)))
        }
        if check != nil || !window.setFrameUsingName("StudioMainWindow") {window.center()}
        if check == nil,!CommandLine.arguments.contains("--verify-studio") {window.setFrameAutosaveName("StudioMainWindow")}
        if check == nil || !CommandLine.arguments.contains("--background-check") {
            window.makeKeyAndOrderFront(nil)
            window.makeFirstResponder(web)
        }
        web.load(URLRequest(url:page))
    }
    func webView(_ webView:WKWebView,decidePolicyFor action:WKNavigationAction,
                 decisionHandler:@escaping (WKNavigationActionPolicy)->Void) {
        let url=action.request.url
        decisionHandler(action.targetFrame?.isMainFrame == true && url == page && action.navigationType != .reload ? .allow : .cancel)
    }
    func webView(_ webView: WKWebView, runOpenPanelWith parameters: WKOpenPanelParameters,
                 initiatedByFrame frame: WKFrameInfo, completionHandler: @escaping ([URL]?) -> Void) {
        guard frame.isMainFrame,frame.request.url==page else {completionHandler(nil);return}
        let panel=NSOpenPanel()
        panel.allowsMultipleSelection=parameters.allowsMultipleSelection
        panel.canChooseDirectories=parameters.allowsDirectories
        panel.beginSheetModal(for:window){ result in completionHandler(result == .OK ? panel.urls : nil) }
    }
    private func failed(_ error:Error){
        check?.fail(error.localizedDescription)
        NSAlert(error:error).beginSheetModal(for:window){_ in self.window.close()}
    }
    func webView(_ webView:WKWebView,didFail navigation:WKNavigation!,withError error:Error){failed(error)}
    func webView(_ webView:WKWebView,didFailProvisionalNavigation navigation:WKNavigation!,withError error:Error){failed(error)}
    func webViewWebContentProcessDidTerminate(_ view: WKWebView){
        check?.fail("WebKit 进程退出")
        let alert=NSAlert();alert.messageText="工作区进程已退出，请重新打开工程。上次保存仍保留。"
        alert.beginSheetModal(for:window){_ in self.window.close()}
    }
    func save(copy:Bool=false) {
        guard canInteract else{return}
        Task {do{ _ = try await saveSnapshot(copy) }catch{ NSAlert(error:error).runModal() }}
    }
    private func saveSnapshot(_ copy:Bool,all:Bool=false) async throws -> Bool {
        let result:Any? = try await web.callAsyncJavaScript("return await window.filmWorkspace.save(asCopy,all)",arguments:["asCopy":copy,"all":all],in:nil,contentWorld:.page)
        return result as? Bool == true
    }
    func applyPreferences(_ options:StudioOptions) {
        guard initialized else{return}
        web.callAsyncJavaScript("window.filmWorkspace.preferences(values)",arguments:["values":options.dictionary],
                                in:nil,in:.page) { result in
            if case .failure(let error)=result {NSLog("无法应用工作区设置 %@",error.localizedDescription)}
        }
    }

    // The initial renderer is unbound until the last queued Finder or
    // resume request has settled. Never reveal its temporary blank project.
    func finishLaunch(notice:String = "") {
        guard launching, initialized, !switching, !closing else{return}
        launching=false
        web.callAsyncJavaScript("return window.filmWorkspace.finishLaunch(notice)",arguments:["notice":notice],
            in:nil,in:.page) { [weak self] result in
                switch result {
                case .success(let title as String): self?.window.title=title
                case .failure(let error): self?.failed(error)
                default: break
                }
            }
    }

    func bringForward(){
        if window.isMiniaturized {window.deminiaturize(nil)}
        window.makeKeyAndOrderFront(nil)
        window.makeFirstResponder(web)
    }

    func command(_ code:String) {
        guard canInteract else{return}
        Task {
            do {
                _ = try await web.callAsyncJavaScript("await window.filmWorkspace.command(code);return true",
                    arguments:["code":code],in:nil,contentWorld:.page)
            } catch {NSAlert(error:error).runModal()}
        }
    }

    private func noteDocument() {
        window.representedURL=archive?.location
        if (check == nil || check?.testingResume == true),!isSample,let archive {
            StudioApplication.shared.noteDocument(archive)
        }
    }

    /// Preserve the window, renderer, layout and current file while a replacement
    /// is decoded. The file binding changes only after the document loads.
    func replaceDocument(with next:AppStore,sample:Bool) {
        if mcpActive {
            afterMCP = { [weak self] in self?.replaceDocument(with:next,sample:sample) }
            return
        }
        guard canInteract else{return}
        switching=true
        Task {
            var permitted=false
            defer {
                candidate=nil
                input=Data()
                switching=false
                StudioApplication.shared.documentSwitchEnded(self,permitted:permitted)
            }
            do {
                let permit=UUID().uuidString
                guard try await permitLeaving(permit) else{return}
                permitted=true
                if let source=next.storage,StudioRecovery.isBackup(source.location,in:backupDirectory) {
                    let folder=try check?.folder ?? StudioApplication.shared.projectFolder()
                    let restored=try await Task.detached { try StudioRecovery.copy(source,into:folder) }.value
                    try next.loadUnifiedProject(restored)
                }
                let token=UUID().uuidString
                candidate=(next,sample)
                let success=try await web.callAsyncJavaScript("return await window.filmWorkspace.replace(token,permit)",
                    arguments:["token":token,"permit":permit],in:nil,contentWorld:.page)
                guard success as? Bool == true else{return}
                store=next
                archive=next.storage
                isSample=sample
                bindings.removeAll()
                approvals.removeAll()
                documentToken=token
                bindings[token]=archive
                noteDocument()
                // The renderer has decoded the new project. Resume only after its
                // token resolves to the original file for native receipt checks.
                if archive != nil {
                    web.callAsyncJavaScript("window.filmWorkspace.reconnect(token);return true",
                        arguments:["token":token],in:nil,in:.page) { [weak host = self] result in
                            if case .failure = result, let host, host.documentToken == token {
                                host.web.evaluateJavaScript("window.filmNotify('自动接续未启动，请在后台任务中继续。')",completionHandler:nil)
                            }
                        }
                }
                window.makeFirstResponder(web)
            } catch {
                if let check {check.fail(error.localizedDescription)}
                _ = await NSAlert(error:error).beginSheetModal(for:window)
            }
        }
    }

    private func permitLeaving(_ permit:String) async throws -> Bool {
        guard initialized else{return true}
        let state=try await web.callAsyncJavaScript("return await window.filmWorkspace.flush(permit)",arguments:["permit":permit],in:nil,contentWorld:.page) as? String
        switch state {
        case "clean","saved":return true
        case "manual":break
        case "failed":
            if check != nil{return false}
            let alert=NSAlert()
            alert.messageText="无法自动保存工程"
            alert.informativeText="请检查保存位置和可用空间。当前窗口中的更改仍然保留。"
            alert.addButton(withTitle:"继续编辑")
            alert.addButton(withTitle:"另存副本…")
            if alert.runModal() == .alertSecondButtonReturn { _ = try await saveSnapshot(true) }
            return false
        default:
            _ = try await web.evaluateJavaScript("window.filmNotify('工程仍在更新，请稍后再试')")
            return false
        }
        let result=try await web.callAsyncJavaScript("return window.filmWorkspace.pending(true,permit)",arguments:["permit":permit],in:nil,contentWorld:.page)
        guard let pending=result as? [String] else{
            _ = try await web.evaluateJavaScript("window.filmNotify('正在保存工程或提交任务，请稍后再试')")
            return false
        }
        guard !pending.isEmpty else{return true}
        let a=NSAlert()
        a.messageText="要保存对“"+pending.joined(separator:"、")+"”的更改吗？"
        a.informativeText="不保存将丢失本次修改。"
        for t in ["保存","取消","不保存"] {a.addButton(withTitle:t)}
        let choice=check?.nextChoice() ?? a.runModal()
        switch choice {
        case .alertFirstButtonReturn:return try await saveSnapshot(false,all:true)
        case .alertThirdButtonReturn:return true
        default:return false
        }
    }
    func windowShouldClose(_ sender:NSWindow)->Bool{requestClose();return false}
    func requestClose(then:(()->Void)?=nil) {
        guard !closing,!switching else{return}
        closing=true
        if mcpActive {
            afterMCP = { [weak self] in
                self?.closing=false
                self?.requestClose(then:then)
            }
            return
        }
        Task {
            defer{closing=false}
            do{
                let permit=UUID().uuidString
                guard try await permitLeaving(permit) else{return}
                if initialized {
                    let confirmed=try await web.callAsyncJavaScript("return window.filmWorkspace.confirmClose(permit)",
                        arguments:["permit":permit],in:nil,contentWorld:.page)
                    guard confirmed as? Bool == true else{return}
                }
                window.close();then?()
            } catch {NSAlert(error:error).runModal()}
        }
    }
    func windowWillClose(_ notification: Notification){
        StudioApplication.shared.documentSwitchEnded(self,permitted:false)
        atlas.stopDownloads()
        check?.fail("验收窗口已关闭")
        web.configuration.userContentController.removeScriptMessageHandler(forName:"workspace",contentWorld:.page)
        uploads.close()
        Self.owners[id]=nil
    }

    private var backupDirectory:URL {
        (check?.folder ?? URL.applicationSupportDirectory.appendingPathComponent("Film Scene Studio",isDirectory:true))
            .appendingPathComponent("Backups",isDirectory:true)
    }

    private func saveArchive(_ item:StudioUploads.Item, copy:Bool, checkpoint:Bool) async throws -> String {
        let project=item.project,name=item.name,origin=bindings[project]
        let target:URL?
        if !copy,origin?.isReadOnly == false {target=nil}
        else if let check,check.cancelNext{check.cancelNext=false;return ""}
        else if let check,!check.testingResume {target=check.folder.appendingPathComponent("Saved-"+UUID().uuidString+".filmscene")}
        else if (checkpoint || check?.testingResume == true) {
            // First autosave or online request. A read-only source stays intact.
            let folder=try StudioApplication.shared.projectFolder()
            var base=String(name.prefix(64)).replacingOccurrences(of:":",with:"-")
            if base.isEmpty || base.hasPrefix(".") {base="新工程"}
            if origin != nil {base+=" 副本"}
            var url=folder.appendingPathComponent(base+".filmscene")
            var number=2
            while FileManager.default.fileExists(atPath:url.path){
                url=folder.appendingPathComponent(base+" "+String(number)+".filmscene")
                number+=1
            }
            target=url
        } else {
            let panel=NSSavePanel();panel.nameFieldStringValue=name+(origin == nil ? "" : " 副本")+".filmscene"
            panel.allowedContentTypes=[UTType(filenameExtension:"filmscene") ?? .data]
            panel.directoryURL=try StudioApplication.shared.projectFolder()
            panel.title=copy ? "另存工程副本" : "保存工程"
            guard panel.runModal() == .OK,let url=panel.url else{return ""}
            target=url
        }
        // A modal panel can run the main loop. Recheck the binding on both
        // sides of the background operation before publishing any UI changes.
        func checkBinding() throws {
            guard !uploads.closed,project == documentToken,bindings[project] === origin else {
                throw ProjectFileError("工程已关闭或切换。")
            }
        }
        try checkBinding()
        let result=try await ProjectStorage.saveWorkspace(origin:origin,upload:item.file,target:target,
            copy:copy,restoredMarker:StudioRecovery.marker)
        try checkBinding()
        if let result {
            if result === origin {store.publishUnifiedSave(result)}
            else {bindings[project]=result;archive=result;isSample=false}
            noteDocument()
        }
        return (target ?? result?.location)?.lastPathComponent ?? ""
    }

    private func writeArchive(_ op:String, _ args:[String:Any], reply:@escaping(Any?,String?)->Void) {
        guard initialized else {reply(nil,"工作区尚未准备好。");return}
        let stored=op == "backup" && args["stored"] as? Bool == true
        let project=documentToken
        guard !stored || args["project"] as? String == project else {reply(nil,"工程已切换。");return}
        let item:StudioUploads.Item?
        do {
            item=try uploads.claim(stored ? nil : (args["token"] as? String ?? ""),for:project)
        } catch {reply(nil,error.localizedDescription);return}
        let name=item?.name ?? (args["name"] as? String) ?? "未命名工程"
        Task {
            let response:Result<Any,Error>
            do {
                guard !uploads.closed,documentToken == project else {throw ProjectFileError("工程已关闭或切换。")}
                if op == "backup" {
                    let origin=bindings[project],directory=backupDirectory,fallback=id.uuidString+"-"+project
                    let file=item?.file,workspaceKey=Self.key
                    if stored && origin?.hasWorkspace != true {response = .success(NSNull())}
                    else {
                        let result=try await ProjectStorage.withWorkspaceIO(origin:origin) { worker in
                            guard let zip=try stored ? worker?.resource(workspaceKey) : file else {throw ProjectFileError("缺少工程内容。")}
                            return try StudioBackup.write(origin:worker,upload:zip,name:name,directory:directory,fallbackID:fallback)
                        }
                        response = .success(result.lastPathComponent)
                    }
                } else if let item {
                    response = .success(try await saveArchive(item,copy:op=="copy",checkpoint:op=="checkpoint" || op=="autosave"))
                } else {throw ProjectFileError("缺少工程内容。")}
            } catch {response = .failure(error)}
            await uploads.finish(item)
            switch response {
            case .success(let value):reply(value,nil)
            case .failure(let error):reply(nil,error.localizedDescription)
            }
        }
    }

    private func blockCount(_ size:Int) -> Int {
        size / blockSize + (size % blockSize == 0 ? 0 : 1)
    }

    private func encodedBlock(_ data:Data, at index:Int?) -> String? {
        guard let index, index >= 0, index < blockCount(data.count) else { return nil }
        let start=data.startIndex + index * blockSize
        let end=start + min(blockSize,data.endIndex-start)
        return data[start..<end].base64EncodedString()
    }

    // Only the transfer owns this token. Project bindings and single-use
    // approvals are checked before creating the reply, never by the reader.
    private func streamReply(_ data:Data) -> [String:Any] {
        let key=UUID().uuidString
        replies[key]=data
        return ["stream":key,"count":blockCount(data.count),"size":data.count]
    }

    private func process(_ args:[String:Any]) throws -> Any {
        let op=args["op"] as? String ?? ""
        let token=args["token"] as? String ?? ""
        switch op {
        case "load":
            let source=candidate?.store ?? store
            let db=candidate == nil ? archive : source.storage
            let kind:String
            if candidate?.sample ?? isSample {
                guard let file=Bundle.main.url(forResource:"TeaHouse",withExtension:"json",subdirectory:"Unified")
                else {throw ProjectFileError("未找到竹林茶楼示例数据。")}
                input=try Data(contentsOf:file,options:.mappedIfSafe)
                kind="example"
            } else if let db {
                if db.hasWorkspace {
                    input=try Data(contentsOf:db.resource(Self.key),options:.mappedIfSafe);kind="archive"
                } else {
                    guard source.storage === db else{throw ProjectFileError("工程已切换，请重新打开。")}
                    input=try JSONSerialization.data(withJSONObject:source.unifiedInput());kind="native"
                }
            } else {
                input=try JSONSerialization.data(withJSONObject:["id":UUID().uuidString,"name":"未命名工程"])
                kind="native"
            }
            var info:[String:Any]=["kind":kind,"count":blockCount(input.count),"size":input.count,"filename":db?.location.deletingPathExtension().lastPathComponent ?? ""]
            if let db,db.containsAsset(StudioRecovery.marker) {info["restoredID"]=db.document.id.uuidString}
            return info
        case "read":
            guard let part=encodedBlock(input,at:args["i"] as? Int) else{break}
            return part
        case "release":input=Data();return true
        case "ready":
            initialized=true;noteDocument()
            applyPreferences(StudioApplication.shared.preferences.options)
            if let check,!check.testingResume {check.start(self)}
            else {DispatchQueue.main.async {StudioApplication.shared.workspaceReady()}}
            return true
        case "pickedPart":
            guard let file=selectedFiles[token],let index=args["i"] as? Int,index>=0,index<Int.max/blockSize else{break}
            let handle=try FileHandle(forReadingFrom:file)
            defer {try? handle.close()}
            try handle.seek(toOffset:UInt64(index*blockSize))
            return try (handle.read(upToCount:blockSize) ?? Data()).base64EncodedString()
        case "pickedDone":selectedFiles[token]=nil;return true
        case "newProject" where check == nil:StudioApplication.shared.newDocument();return true
        case "example" where check == nil:StudioApplication.shared.demo();return true
        case "saveProject":save();return true
        case "chrome":
            if let host=window as? WorkspaceWindow,
               let left=args["left"] as? Double,let right=args["right"] as? Double,
               let height=args["height"] as? Double {
                host.dragRegion=NSRect(x:left,y:0,width:max(0,right-left),height:height)
            }
            if !launching, let title=args["title"] as? String, !title.isEmpty { window.title=title }
            return true
        case "approveSeedream" where initialized:
            guard (check != nil || (window as? WorkspaceWindow)?.consumeActivation() == true),
                  let phase=args["phase"] as? String,let revision=args["revision"] as? String,
                  let cameras=args["cameras"] as? [String],!cameras.isEmpty,
                  let fresh=args["fresh"] as? Int,let resolution=args["resolution"] as? String
            else{throw SeedreamError("本次点击已失效，请重新点击生成。")}
            let key=UUID().uuidString
            seedTicket=(key,documentToken,phase,revision,cameras,fresh,resolution)
            return key
        case "approve":
            guard (window as? WorkspaceWindow)?.consumeActivation() == true,
                  let approval=StudioApproval(args,document:documentToken) else {return NSNull()}
            approvals=approvals.filter{!$0.value.expired}
            let key=UUID().uuidString
            approvals[key]=approval
            return key
        case "status":
            if let check { return ["configured":check.quoting] }
            store.refreshAPIKeyStatus()
            return ["configured":store.hasAPIKey]
        case "preferences":StudioApplication.shared.settings();return true
        case "settings":StudioApplication.shared.showSettings(.atlas);return true
        case "history" where check == nil:StudioApplication.shared.history();return true
        case "openProject" where check == nil:StudioApplication.shared.openDocument();return true
        case "readAtlas":
            guard let data=replies[token],let part=encodedBlock(data,at:args["i"] as? Int) else{break}
            return part
        case "discardAtlas":replies[token]=nil;return true
        case "begin":
            return try uploads.begin(name:args["name"] as? String ?? "导出",project:args["project"] as? String ?? "",
                                     expectedSize:args["size"] as? Int)
        case "part":
            guard let raw=args["bytes"] as? String else{break}
            try uploads.append(raw,to:token)
            return true
        case "discard":
            uploads.discard(token)
            return true
        case "backupFolder" where check == nil:
            try FileManager.default.createDirectory(at:backupDirectory,withIntermediateDirectories:true)
            return NSWorkspace.shared.open(backupDirectory)
        case "export":
            guard let item=uploads[token] else{break}
            let destination:URL
            if let check {destination=check.folder.appendingPathComponent(item.name)}
            else{
                let panel=NSSavePanel();panel.nameFieldStringValue=item.name
                guard panel.runModal() == .OK,let url=panel.url else{return ""}
                destination=url
            }
            guard destination.pathExtension.lowercased() != "filmscene", !bindings.values.contains(where:{$0.location == destination.standardizedFileURL.resolvingSymlinksInPath()}) else{throw ProjectFileError("请勿覆盖工程文件。")}
            try Data(contentsOf:item.file,options:.mappedIfSafe).write(to:destination,options:.atomic)
            return destination.lastPathComponent
        default:break
        }
        throw ProjectFileError("无法完成工作区文件操作。")
    }

    private func pickFiles(_ args:[String:Any],reply:@escaping(Any?,String?)->Void) {
        guard canInteract else {reply([],nil);return}
        let accept=(args["accept"] as? String ?? "").lowercased().split(separator:",").map(String.init)
        let types=accept.compactMap{type -> UTType? in
            if type.hasPrefix(".") {return UTType(filenameExtension:String(type.dropFirst()))}
            return UTType(mimeType:type)
        }
        let panel=NSOpenPanel()
        panel.allowsMultipleSelection=args["multiple"] as? Bool == true
        panel.canChooseDirectories=false
        panel.allowedContentTypes=types
        panel.title=args["title"] as? String ?? "选择文件"
        panel.prompt="导入"
        let deliver:([URL])->Void = { urls in
            do {
                var files=[[String:Any]]()
                var selected=[String:URL]()
                for url in urls {
                    let id=UUID().uuidString
                    let size=try url.resourceValues(forKeys:[.fileSizeKey]).fileSize ?? 0
                    selected[id]=url
                    files.append(["name":url.lastPathComponent,"token":id,"size":size,
                        "type":UTType(filenameExtension:url.pathExtension)?.preferredMIMEType ?? "application/octet-stream",
                        "count":self.blockCount(size)])
                }
                self.selectedFiles.merge(selected) { _,new in new }
                reply(files,nil)
            }catch{reply(nil,error.localizedDescription)}
        }
        if let check {deliver(check.pickedFiles);return}
        panel.beginSheetModal(for:window){r in deliver(r == .OK ? panel.urls : [])}
    }

    func userContentController(_ userContentController:WKUserContentController,didReceive message:WKScriptMessage,
                               replyHandler:@escaping (Any?,String?)->Void){
        guard message.frameInfo.isMainFrame,message.frameInfo.request.url==page,
              let args=message.body as? [String:Any] else{replyHandler(nil,"无效的窗口请求");return}
        if let check,check.handle(args,self,replyHandler){return}
        if args["op"] as? String == "pickFiles" {
            pickFiles(args,reply:replyHandler)
            return
        }
        if let op=args["op"] as? String,["save","copy","checkpoint","autosave","backup"].contains(op) {
            writeArchive(op,args,reply:replyHandler)
            return
        }
        if args["op"] as? String == "editHandoff" {
            guard initialized,(check==nil || CommandLine.arguments.contains("--editflow")),let token=args["token"] as? String,let item=uploads[token] else{
                replyHandler(nil,"此窗口未连接 Codex。");return
            }
            Task {
                do {
                    guard let request=try JSONSerialization.jsonObject(with:Data(contentsOf:item.file)) as? [String:Any] else{
                        throw ProjectFileError("改图任务无效。")
                    }
                    let result=try await editHandoff.handle(request)
                    if result["rgb"] == nil {replyHandler(result,nil);return}
                    let data=try JSONSerialization.data(withJSONObject:result)
                    replyHandler(streamReply(data),nil)
                }catch{replyHandler(nil,error.localizedDescription)}
            }
            return
        }
        if let op=args["op"] as? String,["seedreamInfo","seedreamSettings","seedreamGenerate"].contains(op) {
            guard initialized else{replyHandler(nil,"此窗口未启用外部图片服务。");return}
            var request:SeedreamRequest?
            if op=="seedreamGenerate" {
                let ticket=seedTicket
                seedTicket=nil
                guard let ticket,ticket.document==documentToken,
                      let token=args["token"] as? String,let file=uploads[token]?.file,
                      let batch=try? JSONDecoder().decode(SeedreamRequest.self,from:Data(contentsOf:file,options:.mappedIfSafe)),
                      ticket.key==batch.approval,ticket.phase==batch.phase,ticket.revision==batch.revision,
                      ticket.cameras==batch.jobs.map({$0.camera}),ticket.fresh==batch.jobs.filter({$0.resume==nil}).count,
                      ticket.resolution==batch.resolution else{replyHandler(nil,"机位或生成选项已变化，请检查后重新点击。未发送。");return}
                request=batch
            }
            if let check {
                do {
                    if op=="seedreamInfo"{replyHandler(check.atmosphereInfo,nil);return}
                    guard op=="seedreamGenerate",let token=args["token"] as? String,let file=uploads[token]?.file else{throw SeedreamError("仅限离线验证。")}
                    let data=try check.atmosphereResult(file)
                    replyHandler(streamReply(data),nil)
                }catch{replyHandler(nil,error.localizedDescription)}
                return
            }
            if op=="seedreamInfo"{replyHandler(SeedreamSettings.info,nil);return}
            guard canInteract else{replyHandler(nil,"请先完成窗口中的操作。");return}
            if op=="seedreamSettings" {
                StudioApplication.shared.showSettings(.seedream)
                replyHandler(SeedreamSettings.info,nil)
                return
            }
            guard let token=args["token"] as? String,let item=uploads[token],bindings[item.project] != nil else{
                replyHandler(nil,"请先保存当前工程。");return
            }
            Task {
                do{
                    guard let request else{throw SeedreamError("未收到生成内容。")}
                    let data=try await SeedreamSettings.generate(request){[weak target = self.web] text in
                        guard let web=target else{return}
                        let _:Any? = try? await web.callAsyncJavaScript("window.filmSeedreamStatus?.(label);return true",arguments:["label":text],in:nil,contentWorld:.page)
                    }
                    replyHandler(streamReply(data),nil)
                }catch{replyHandler(nil,error.localizedDescription)}
            }
            return
        }
        if args["op"] as? String == "atlas" {
            guard initialized,
                  let token=args["token"] as? String, let item=uploads[token],
                  let workspace=bindings[item.project]?.location else {
                replyHandler(nil,"请先保存当前工程再使用 Atlas。");return
            }
            Task {
                do {
                    let data=try Data(contentsOf:item.file,options:.mappedIfSafe)
                    guard let request=try JSONSerialization.jsonObject(with:data) as? [String:Any] else {
                        throw ProjectFileError("无效的 Atlas 请求。")
                    }
                    let approval=(request["approval"] as? String).flatMap{approvals.removeValue(forKey:$0)}
                    if let check {
                        let result=try await check.decline(request,workspace:workspace,ledger:store.credits,approval:approval)
                        replyHandler(result,nil)
                        return
                    }
                    let result=try await atlas.handle(request,workspace:workspace,window:window,approval:approval)
                    // Keep large binary outputs off the WebKit reply channel as a single string.
                    if result["bytes"] != nil {
                        let data=try JSONSerialization.data(withJSONObject:result)
                        replyHandler(streamReply(data),nil)
                    } else { replyHandler(result,nil) }
                } catch { replyHandler(nil,error.localizedDescription) }
            }
            return
        }
        do{replyHandler(try process(args),nil)}catch{replyHandler(nil,error.localizedDescription)}
    }
}
