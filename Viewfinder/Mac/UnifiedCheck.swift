import AppKit
import WebKit

// AppKit has no public magnify event constructor. Drive the real window dispatch
// path from the isolated viewport check without posting events to the system.
private final class StudioPinchEvent: NSEvent {
    var point=NSPoint.zero
    var delta:CGFloat=0
    var pinchPhase:NSEvent.Phase = .changed
    override var type:NSEvent.EventType { .magnify }
    override var phase:NSEvent.Phase { pinchPhase }
    override var magnification:CGFloat { delta }
    override var locationInWindow:NSPoint { point }
}

/// Runs the production host with a disposable copy and no production MCP registration,
/// account access, project history updates or generation service.
@MainActor
final class UnifiedCheck {
    let folder=FileManager.default.temporaryDirectory.appendingPathComponent("FilmScene-Studio-QA-"+UUID().uuidString,isDirectory:true)
    var sample=true
    var testingResume=false
    // Launch through the production delegate with an isolated preferences
    // domain, no AppKit recents, no account access and no visible window.
    static func resumeFixture() -> (check:UnifiedCheck,defaults:UserDefaults,folder:URL)? {
        guard CommandLine.arguments.contains("--verify-resume"),
              CommandLine.arguments.contains("--background-check") else{return nil}
        let check=UnifiedCheck()
        check.testingResume=true
        guard let raw=ProcessInfo.processInfo.environment["STUDIO_RESUME_TEST"],
              let uuid=UUID(uuidString:raw),
              let defaults=UserDefaults(suiteName:"Studio-Resume-"+uuid.uuidString)
        else {check.fail("Missing resume fixture")}
        let root=FileManager.default.temporaryDirectory.appendingPathComponent("Studio-Resume-"+uuid.uuidString)
        return (check,defaults,root)
    }

    // Run after --verify-project-folder in the same disposable resume suite.
    // Use the real AppKit open callback and WebKit replacement, then simulate
    // a manual-save prompt without displaying a sheet.
    private func verifyOpenQueue(_ host:UnifiedWindow) async throws {
        let studio=StudioApplication.shared
        let root=try studio.projectFolder()
        let b=root.appendingPathComponent("B-"+UUID().uuidString+".filmscene")
        let c=root.appendingPathComponent("C-"+UUID().uuidString+".filmscene")
        try ProjectStorage.create(ProjectDocument(name:"B"),at:b)
        try ProjectStorage.create(ProjectDocument(name:"C"),at:c)
        func waitForIdle() async throws {
            while studio.awaitingLaunch || !host.canInteract {
                try await Task.sleep(for:.milliseconds(10))
            }
        }
        func open(_ url:URL) { studio.application(NSApp,open:[url]) }
        while !host.switching && studio.awaitingLaunch {
            try await Task.sleep(for:.milliseconds(1))
        }
        guard host.initialized,host.switching,host.archive == nil else {fail("未进入启动恢复切换")}
        open(b)
        guard studio.awaitingLaunch else {fail("启动恢复时丢失打开请求")}
        open(c)
        try await waitForIdle()
        guard host.archive?.location == c.resolvingSymlinksInPath() else {fail("未打开最后一次显式请求")}
        open(b)
        try await waitForIdle()
        guard host.archive?.location == b.resolvingSymlinksInPath() else {fail("普通打开请求失败")}
        let token=host.documentToken
        _ = try await host.web.evaluateJavaScript("""
            window.filmWorkspace.flush=async()=> 'manual'
            window.filmWorkspace.pending=()=>['未保存的测试修改']
            true
            """)
        choices=[.alertSecondButtonReturn,.alertThirdButtonReturn]
        open(c)
        studio.newDocument()
        try await waitForIdle()
        guard choices.count==1,host.documentToken==token else {fail("取消后重复提示或替换了工程")}
        choices=[.alertSecondButtonReturn]
        host.requestClose()
        open(c)
        try await waitForIdle()
        guard choices.isEmpty,host.documentToken==token else {fail("打开请求抢占了关闭检查")}
        print("PASS open queue · last Finder request, normal open, cancel and close")
    }

    func verifyResume() async {
        guard let host=UnifiedWindow.first else{fail("no host")}
        do{
            if CommandLine.arguments.contains("--verify-open-queue") {
                try await verifyOpenQueue(host)
            }
            while StudioApplication.shared.awaitingLaunch || !host.canInteract {
                try await Task.sleep(for:.milliseconds(70))
            }
            if CommandLine.arguments.contains("--verify-project-folder") {
                let studio=StudioApplication.shared
                let folder=try studio.projectFolder().resolvingSymlinksInPath()
                let panel=try studio.projectOpenPanel()
                guard panel.directoryURL?.resolvingSymlinksInPath().path == folder.path,
                      host.archive == nil else { fail("打开工程起始位置不符或不是空白工程") }
                let result=try await host.web.callAsyncJavaScript("return await window.filmWorkspace.save()", arguments:[:],in:nil,contentWorld:.page)
                guard result as? Bool == true, let archive=host.archive,
                      archive.location.deletingLastPathComponent().path == folder.path,
                      archive.containsAsset(UnifiedWindow.key) else {fail("新工程位置不符")}
                print("PASS project folder",archive.location.path)
            }
            let launchOK=try await host.web.evaluateJavaScript("""
              window.qaLaunchCovered===true && !window.studioLaunching &&
              getComputedStyle(document.querySelector('#studioOpening')).display==='none' &&
              getComputedStyle(document.querySelector('#app')).visibility==='visible'
              """)
            guard launchOK as? Bool == true else {fail("启动时露出空白工程或未结束加载")}
            print("PASS startup · only opening status until ready")
            let visible=host.window.isVisible
            let js="JSON.stringify({title:document.title,tiles:document.querySelectorAll('#strip [data-tile]').length,blank:!!document.querySelector('#studioStart:not([hidden])'),loading:!!document.querySelector('.loadingProject')})"
            let metrics=try await host.web.evaluateJavaScript(js) as? String ?? ""
            print("RESUME",host.archive?.location.lastPathComponent ?? "-",metrics,"visible",visible)
            fflush(stdout)
            exit(visible ? 1 : 0)
        }catch{fail(error.localizedDescription)}
    }

    var cancelNext=false
    var pickedFiles=[URL]()
    var choices=[NSApplication.ModalResponse]()
    func nextChoice()->NSApplication.ModalResponse {choices.isEmpty ? .alertSecondButtonReturn : choices.removeFirst()}
    let documents=CommandLine.arguments.contains("--documents")
    var quoting:Bool {documents || CommandLine.arguments.contains("--quotes")}
    private var testInterrupted=false
    var atmosphereInfo:[String:String] {
        ["revision":"fixture","name":"茶楼 · 离线验证","model":"Seedream 5.5 模拟响应"]
    }
    // Isolated test host only. No settings, API key, or network session.
    func atmosphereResult(_ url:URL)throws->Data{
        guard CommandLine.arguments.contains("--atmosphere"),let file=Bundle.main.url(forResource:"TeaHouse",withExtension:"json",subdirectory:"Unified"),
              let input=try JSONSerialization.jsonObject(with:Data(contentsOf:file)) as? [String:Any],
              let photos=input["data"] as? [[String:Any]] else{throw SeedreamError("缺少验收素材")}
        let request=try JSONDecoder().decode(SeedreamRequest.self,from:Data(contentsOf:url))
        try request.validate()
        var results=[SeedreamService.Result]()
        for job in request.jobs {
            let cam=job.camera
            guard let photo=photos.first(where:{$0["no"] as? String==cam}),
                  let rgb=photo["day"] as? String,request.inputs["rgb"+cam]==rgb else{throw SeedreamError("原图错误")}
            if request.phase=="B"{
                guard request.inputs["hero"]==photos.last?["night"] as? String,
                      job.refs==["hero","depth"+cam,"rgb"+cam],cam != "05",
                      !request.prompt.contains("雨后试验") else{throw SeedreamError("模板 B 参考图或文字错误")}
                if cam=="03" && !testInterrupted {
                    testInterrupted=true
                    results.append(.init(camera:cam,task:"fixture-03",error:"模拟下载中断"));continue
                }
                if cam=="03" && job.resume != "fixture-03" {throw SeedreamError("重复提交测试任务")}
            }else{
                guard cam=="05",job.refs==["rgb05","depth05"],request.prompt.contains("雨后试验") else{throw SeedreamError("主图参数错误")}
            }
            results.append(.init(camera:cam,bytes:photo["night"] as? String,mime:"image/png",task:"fixture-"+cam))
        }
        print("QA",request.phase,request.jobs.map{$0.camera});fflush(stdout)
        return try JSONEncoder().encode(results)
    }
    private var rendererID:ObjectIdentifier?
    private var initialFrame=NSRect.zero
    private var quotes = [[String:Any]]()
    func decline(_ request:[String:Any],workspace:URL,ledger:CreditLedger,approval:StudioApproval? = nil) async throws -> [String:Any] {
        guard quoting else {throw CancellationError()}
        let service=ChiselAtlasService(pendingDirectory:nil,makeClient:{throw CancellationError()})
        let safe=UnifiedAtlas(ledger:ledger,service:service,configured:{true})
        return try await safe.handle(request,workspace:workspace,current:{true},confirm:{ req in
            let row:[String:Any]=["task":req.kind.rawValue,"price":req.price.total,"frames":req.frameCount,"files":req.files.count,"direct":approval?.matches(request,req)==true]
            self.quotes.append(row)
            print("QA quote",row);fflush(stdout)
            return false
        },recover:{_ in false})
    }
    static func run() -> Never {
        let app=NSApplication.shared
        let background=CommandLine.arguments.contains("--background-check")
        app.setActivationPolicy(background ? .prohibited : .regular)
        let c=UnifiedCheck()
        if c.documents || CommandLine.arguments.contains("--blank"){c.sample=false}
        if c.documents {app.mainMenu=StudioApplication.shared.menu()}
        DispatchQueue.main.async {
            do{
                try FileManager.default.createDirectory(at:c.folder,withIntermediateDirectories:true)
                print("QA "+c.folder.path);fflush(stdout)
                let s=AppStore(loadInitial:false)
                if let arg=CommandLine.arguments.last,arg.hasSuffix(".filmscene"){
                    let copy=c.folder.appendingPathComponent("Working.filmscene")
                    let source=URL(fileURLWithPath:arg)
                    try FileManager.default.copyItem(at:source,to:copy)
                    try FileManager.default.setAttributes([.posixPermissions:0o600],ofItemAtPath:copy.path)
                    try s.loadUnifiedProject(copy);c.sample=false
                }
                let host=try UnifiedWindow(s,sample:c.sample,check:c)
                host.window.collectionBehavior = [.moveToActiveSpace,.fullScreenAuxiliary]
                host.show()
                if !background {
                    app.activate(ignoringOtherApps:true)
                    host.window.orderFrontRegardless()
                }
            }catch{c.fail(error.localizedDescription)}
        }
        app.run();exit(1)
    }
    /// Use the actual application delegate and its blank startup document. Only
    /// inspect the status indicator and open the settings window, never submit.
    func verifyLaunch(_ host:UnifiedWindow) async {
        do {
            let menu=NSApp.mainMenu?.item(withTitle:"文件")?.submenu
            guard menu?.item(withTitle:"打开工程…") != nil, host.window.titleVisibility == .hidden,
                  host.window.styleMask.contains(.fullSizeContentView),
                  let zoom=host.window.standardWindowButton(.zoomButton) else {fail("未找到 Studio 窗口或文件菜单")}
            let edge=zoom.convert(zoom.bounds,to:nil).maxX
            let js="""
            (()=>{
                const q=s=>document.querySelector(s)
                if(!q('#splash')?.hidden || !q('#top [data-a="pr:atlasSettings"]'))return null
                return [q('#top .crumb').getBoundingClientRect().left,q('#top').offsetHeight,
                        document.querySelectorAll('#studioStart [data-start]').length,document.querySelectorAll('[data-tile]').length]
            })()
            """
            var metrics:[Double]?
            for _ in 0..<300 {
                metrics=try? await host.web.evaluateJavaScript(js) as? [Double]
                if metrics != nil {break}
                try await Task.sleep(for:.milliseconds(100))
            }
            guard let metrics, metrics.count==4, metrics[0]>edge, metrics[1...].elementsEqual([46,4,0]) else {fail("标题栏或启动工程不正确 "+String(describing:metrics)+" "+String(describing:edge))}
            try FileManager.default.createDirectory(at:folder,withIntermediateDirectories:true)
            let image=try await host.web.takeSnapshot(configuration:nil)
            if let data=image.tiffRepresentation,let png=NSBitmapImageRep(data:data)?.representation(using:.png,properties:[:]){
                try png.write(to:folder.appendingPathComponent("studio.png"))
            }
            _=try await host.web.evaluateJavaScript("document.querySelector('#top .local').click()")
            try await Task.sleep(for:.milliseconds(600))
            let studio=StudioApplication.shared
            guard let panel=studio.settingsWindow,panel.isVisible,panel.title=="设置",studio.preferences.pane == .atlas,
                  let menu=NSApp.mainMenu?.items.first?.submenu,
                  menu.items.filter({$0.keyEquivalent==","}).count==1,
                  menu.items.first(where:{$0.keyEquivalent==","})?.title=="设置…" else {fail("设置入口异常")}
            studio.settings()
            guard studio.settingsWindow === panel,studio.preferences.pane == .general else{fail("重复的设置窗口")}
            // Exercise the switch and persistence with isolated preferences.
            let temporary=UserDefaults(suiteName:"Studio-Preferences-"+UUID().uuidString)!
            let state=StudioPreferences(defaults:temporary)
            state.options.videoCountdown=false
            state.options.curveDetail=1.5
            guard StudioPreferences(defaults:temporary).options==state.options else {fail("偏好未持久化")}
            for (idx,pane) in StudioPreferences.Pane.allCases.enumerated(){
                studio.showSettings(pane)
                try await Task.sleep(for:.milliseconds(320))
                guard studio.settingsWindow === panel,let view=panel.contentView,view.bounds.width>500 else {fail("设置尺寸异常")}
                view.layoutSubtreeIfNeeded()
                if let bitmap=view.bitmapImageRepForCachingDisplay(in:view.bounds){
                    view.cacheDisplay(in:view.bounds,to:bitmap)
                    if let png=bitmap.representation(using:.png,properties:[:]){
                        try png.write(to:folder.appendingPathComponent("settings-\(idx).png"))
                    }
                }
            }
            print("QA "+folder.path)
            print("Studio ready",metrics,"controls end",edge,"settings OK");exit(0)
        } catch {fail(error.localizedDescription)}
    }
    func fail(_ s:String)->Never {print("QA failure "+s);fflush(stdout);exit(1)}
    func prepare(_ host:UnifiedWindow){
        rendererID=ObjectIdentifier(host.web)
        if testingResume {
            let probe="""
            const loading=document.querySelector('#studioOpening')
            const app=document.querySelector('#app')
            window.qaLaunchCovered=window.studioLaunching===true &&
              getComputedStyle(loading).display!=='none' && getComputedStyle(app).visibility==='hidden'
            const observer=new MutationObserver(()=>{
              if(!window.studioLaunching)return observer.disconnect()
              if(document.querySelector('#studioStart:not([hidden])')||getComputedStyle(app).visibility!=='hidden')
                window.qaLaunchCovered=false
            })
            observer.observe(app,{attributes:true,subtree:true,childList:true})
            """
            host.web.configuration.userContentController.addUserScript(.init(source:probe,injectionTime:.atDocumentEnd,forMainFrameOnly:true))
        }
        if documents {
            let timer="""
            window.qaBackupOnly=\(CommandLine.arguments.contains("--backup-only") ? "true" : "false")
            const schedule=window.setInterval.bind(window)
            window.setInterval=(callback,delay,...args)=>{
              if(delay===600000)window.qaBackupTick=()=>callback(...args)
              return schedule(callback,delay,...args)
            }
            """
            host.web.configuration.userContentController.addUserScript(.init(source:timer,injectionTime:.atDocumentStart,forMainFrameOnly:true))
        }
        let js="""
        const qaSend=(op,body)=>window.webkit.messageHandlers.workspace.postMessage({op,...body})
        window.filmQAShot=async name=>{
           await qaSend("shot",{name})
           await qaSend("log",{text:"after snapshot "+name+" "+document.visibilityState})
        }
        document.addEventListener("mousedown",e=>qaSend("log",{text:"mousedown "+e.clientX+","+e.clientY+" "+e.target.tagName}),true)
        document.addEventListener("visibilitychange",()=>qaSend("log",{text:document.visibilityState}))
        document.addEventListener("click",e=>{
           const action=e.target.closest("[data-a]")?.dataset.a
           if(action)qaSend("log",{text:action})
        },true)
        window.filmQAEnd=result=>qaSend("end",{result:JSON.parse(JSON.stringify(result))})
        window.addEventListener("error",e=>qaSend('log',{text:String(e.message)}))
        window.addEventListener("unhandledrejection",e=>qaSend('log',{text:String(e.reason)}))
        new MutationObserver(()=>{let t=document.querySelector('#splash')?.textContent;if(t?.startsWith('载入失败'))qaSend('log',{text:t})}).observe(document,{subtree:true,childList:true})
        """
        host.web.configuration.userContentController.addUserScript(.init(source:js,injectionTime:.atDocumentStart,forMainFrameOnly:true))
    }
    func start(_ host:UnifiedWindow){
        if CommandLine.arguments.contains("--verify-mcp") {
            guard let descriptor=ProcessInfo.processInfo.environment["FILM_SCENE_SERVICE_FILE"],
                  descriptor.hasPrefix("/"),
                  !URL(fileURLWithPath:descriptor).resolvingSymlinksInPath().path.hasPrefix(
                    FileManager.default.homeDirectoryForCurrentUser.appendingPathComponent("Library/Application Support/Film Scene/MCP/").path + "/")
            else { fail("请为 Studio MCP 验收指定独立的 FILM_SCENE_SERVICE_FILE。") }
            MCPService.shared.startStudio()
            return
        }
        do{
            let url=Bundle.main.url(forResource:"interaction",withExtension:"js",subdirectory:"Unified")!
            let script=try String(contentsOf:url,encoding:.utf8)
            let check="""
            (async()=>{
               try{
                await new Promise(r=>setTimeout(r,900))
                const state=()=>({title:document.title,tiles:document.querySelectorAll('[data-tile]').length,dialog:document.querySelector('dialog[open]')?.textContent,layer:document.querySelector('#modes [aria-pressed=true]')?.innerText})
                const before=state()
                await filmQAShot("import")
                document.querySelector('dialog[open] [data-a=close]')?.click()
                const saved=await filmWorkspace.save()
                await filmQAEnd({ok:saved,before,notice:document.querySelector('#toast')?.textContent})
               }catch(err){await filmQAEnd({ok:false,error:String(err)})}
            })()
            """
            let provenance=CommandLine.arguments.contains("--projects")
            var selected=provenance ? try String(contentsOf:Bundle.main.url(forResource:"projects",withExtension:"js",subdirectory:"Unified")!,encoding:.utf8) : (sample ? script : check)
            initialFrame=host.window.frame
            for option in ["quotes","placement","documents","atmosphere","editflow","viewport"] where CommandLine.arguments.contains("--"+option) {
                selected=try String(contentsOf:Bundle.main.url(forResource:option,withExtension:"js",subdirectory:"Unified")!,encoding:.utf8)
            }
            host.web.evaluateJavaScript("void "+selected){_,error in if let error{self.fail(error.localizedDescription)}}
        }catch{fail(error.localizedDescription)}
    }
    func handle(_ args:[String:Any],_ host:UnifiedWindow,_ reply:@escaping(Any?,String?)->Void)->Bool{
        switch args["op"] as? String {
        case "documentTest" where documents:
            let action=args["action"] as? String ?? ""
            switch action {
            case "auto":
                StudioApplication.shared.preferences.options.autoSave=args["enabled"] as? Bool == true
                reply(true,nil)
            case "state":
                let count=NSApp.windows.filter{$0.contentView is WKWebView}.count
                let backups=(try? FileManager.default.contentsOfDirectory(at:folder.appendingPathComponent("Backups"),includingPropertiesForKeys:nil)) ?? []
                let backup=backups.contains { url in
                    url.pathExtension == "filmscene" && ((try? ProjectStorage(open:url).containsAsset(UnifiedWindow.key)) ?? false)
                }
                reply(["count":count,"backup":backup,"bound":host.archive != nil,"same":rendererID==ObjectIdentifier(host.web) && initialFrame==host.window.frame,
                       "ready":host.canInteract,"quotes":quotes],nil)
            case "menu":
                if let key=args["choice"] as? String {
                    choices=[key=="cancel" ? .alertSecondButtonReturn : key=="save" ? .alertFirstButtonReturn : .alertThirdButtonReturn]
                } else {choices=[]}
                let title=args["title"] as? String ?? ""
                let allowed=["打开竹林茶楼示例","新建工程","新建场景…","导入照片或空间参考…"]
                guard allowed.contains(title),let item=NSApp.mainMenu?.items.compactMap({$0.submenu?.item(withTitle:title)}).first,
                      let selector=item.action else{reply(false,nil);return true}
                reply(NSApp.sendAction(selector,to:item.target,from:item),nil)
            case "backupState":
                let menu=NSApp.mainMenu?.items.compactMap(\.submenu).first(where:{$0.title=="文件"})
                let entries=menu?.items.map(\.title) ?? []
                let folderAction=menu?.item(withTitle:"打开备份文件夹")?.representedObject as? String ?? ""
                reply(["menu":entries,"folder":folderAction,"name":host.archive?.location.lastPathComponent ?? "",
                       "id":host.archive?.document.id.uuidString ?? ""],nil)
            case "recover":
                do {
                    let files=try FileManager.default.contentsOfDirectory(at:folder.appendingPathComponent("Backups"),includingPropertiesForKeys:nil,options:.skipsHiddenFiles)
                    guard let file=files.first(where:{$0.pathExtension=="filmscene"}) else{fail("No saved backup")}
                    StudioApplication.shared.open(url:file)
                    reply(true,nil)
                } catch {fail(error.localizedDescription)}
            case "cancelSave":cancelNext=true;reply(true,nil)
            case "reopen":
                do {
                    let files=try FileManager.default.contentsOfDirectory(at:folder,includingPropertiesForKeys:nil)
                    guard let first=files.first(where:{$0.pathExtension=="filmscene"}) else{fail("No saved document")}
                    choices=[.alertThirdButtonReturn]
                    StudioApplication.shared.open(url:first)
                    reply(true,nil)
                }catch{fail(error.localizedDescription)}
            case "fixture":
                do {
                    let url=folder.appendingPathComponent("test.png")
                    let image=NSImage(size:NSSize(width:640,height:360))
                    image.lockFocus();NSColor.orange.setFill();NSRect(origin:.zero,size:image.size).fill();image.unlockFocus()
                    let data=NSBitmapImageRep(data:image.tiffRepresentation!)!.representation(using:.png,properties:[:])!
                    try data.write(to:url);pickedFiles=[url];reply(true,nil)
                } catch{fail(error.localizedDescription)}
            case "replaceSample":
                choices=[.alertThirdButtonReturn];StudioApplication.shared.demo();reply(true,nil)
            case "activate":
                NSApp.activate(ignoringOtherApps:true);host.bringForward();host.window.orderFrontRegardless();reply(true,nil)
            case "viewportPinch" where CommandLine.arguments.contains("--viewport"):
                guard let x=args["x"] as? CGFloat,let y=args["y"] as? CGFloat,
                      let delta=args["delta"] as? CGFloat else {reply(false,nil);return true}
                let point=host.web.convert(NSPoint(x:x,y:host.web.isFlipped ? y : host.web.bounds.height-y),to:nil)
                for phase in [NSEvent.Phase.began,.changed,.ended] {
                    let event=StudioPinchEvent()
                    event.point=point
                    event.pinchPhase=phase
                    event.delta=phase == .changed ? delta : 0
                    host.window.sendEvent(event)
                }
                reply(true,nil)
            case "viewportMouse" where CommandLine.arguments.contains("--viewport"):
                // Send genuine AppKit events only to this disposable WKWebView.
                // Exercise the platform's contextmenu timing and pointer capture.
                let types:[String:NSEvent.EventType] = [
                    "leftDown":.leftMouseDown, "leftDrag":.leftMouseDragged, "leftUp":.leftMouseUp,
                    "rightDown":.rightMouseDown, "rightDrag":.rightMouseDragged, "rightUp":.rightMouseUp]
                guard let x=args["x"] as? CGFloat,let y=args["y"] as? CGFloat,
                      let type=types[args["type"] as? String ?? ""] else{reply(false,nil);return true}
                let point=host.web.convert(NSPoint(x:x,y:y),to:nil)
                guard let event=NSEvent.mouseEvent(with:type,location:point,modifierFlags:[],
                    timestamp:ProcessInfo.processInfo.systemUptime,windowNumber:host.window.windowNumber,
                    context:nil,eventNumber:1,clickCount:1,pressure:1) else{reply(false,nil);return true}
                host.window.sendEvent(event)
                reply(true,nil)
            case "click":
                guard let x=args["x"] as? CGFloat,let y=args["y"] as? CGFloat else {reply(false,nil);return true}
                let w=host.window
                NSApp.activate(ignoringOtherApps:true)
                host.bringForward()
                w.orderFrontRegardless()
                let p=NSPoint(x:x,y:host.web.bounds.height-y)
                print("Testing WebKit button",p,"window",w.windowNumber,"active",NSApp.isActive,"key",w.isKeyWindow);fflush(stdout)
                for type in [NSEvent.EventType.leftMouseDown,.leftMouseUp] {
                    if let e=NSEvent.mouseEvent(with:type,location:p,modifierFlags:[],timestamp:ProcessInfo.processInfo.systemUptime,
                      windowNumber:w.windowNumber,context:nil,eventNumber:1,clickCount:1,pressure:1){
                        NSApp.postEvent(e,atStart:false)
                    }
                }
                reply(true,nil)
            default:reply(false,nil)
            }
        case "quotes":reply(quotes,nil)
        case "cancelNext":cancelNext=true;reply(true,nil)
        case "log":print("JS",args["text"] ?? "");fflush(stdout);reply(true,nil)
        case "shot":
            let name=args["name"] as? String ?? "frame"
            guard name.range(of:"^[A-Za-z0-9_-]+$",options:.regularExpression) != nil else {reply(nil,"invalid");return true}
            host.web.takeSnapshot(with:nil){image,error in
                guard let data=image?.tiffRepresentation,let png=NSBitmapImageRep(data:data)?.representation(using:.png,properties:[:])
                else{self.fail(error?.localizedDescription ?? "snapshot")}
                do{try png.write(to:self.folder.appendingPathComponent(name+".png"));print("shot",name);fflush(stdout);reply(true,nil)}
                catch{self.fail(error.localizedDescription)}
            }
        case "end":
            let result=args["result"] as? [String:Any] ?? [:]
            guard JSONSerialization.isValidJSONObject(result) else{fail("无法编码验收读数")}
            do{
                try JSONSerialization.data(withJSONObject:result,options:[.prettyPrinted,.sortedKeys]).write(to:folder.appendingPathComponent("report.json"))
            }catch{fail(error.localizedDescription)}
            reply(true,nil)
            if result["ok"] as? Bool != true{fail(String(describing:result["failure"] ?? result["notice"] ?? result))}
            print("QA passed");fflush(stdout);exit(0)
        default:return false
        }
        return true
    }
}
