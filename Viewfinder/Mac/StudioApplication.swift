import AppKit
import SwiftUI
import UniformTypeIdentifiers

/// All document routes share one window and one live renderer. Settings and
/// the account ledger are auxiliary windows, never document owners.
@MainActor
final class StudioApplication: NSObject, NSApplicationDelegate, NSMenuDelegate, NSMenuItemValidation {
    static let shared = StudioApplication()
    private let ledger = CreditLedger(folder: URL.applicationSupportDirectory
        .appendingPathComponent("Film Scene Studio/Credits-v1", isDirectory:true))
    private(set) var settingsWindow: NSWindow?
    lazy var settingsStore=AppStore(loadInitial:false,ledger:ledger)
    private let qa=StudioResume.isVerification(CommandLine.arguments)
    private let launchCheck = UnifiedCheck.resumeFixture()
    private var resumeDefaults:UserDefaults { launchCheck?.defaults ?? .standard }
    lazy var preferences:StudioPreferences = {
        let settings=StudioPreferences(defaults:qa ? UserDefaults(suiteName:"Studio-QA-"+UUID().uuidString)! : .standard)
        settings.onChange={options in UnifiedWindow.first?.applyPreferences(options)}
        return settings
    }()
    private var historyWindow: NSWindow?
    private var recentMenu: NSMenu?
    private enum Opening {
        case resume
        case explicit(URL?,sample:Bool)
    }
    private var queued: Opening?

    static func run() -> Never {
        let app = NSApplication.shared
        app.setActivationPolicy(shared.launchCheck == nil ? .regular : .prohibited)
        app.delegate = shared
        app.mainMenu = shared.menu()
        app.run()
        exit(0)
    }

    func applicationDidFinishLaunching(_ notification: Notification) {
        if UnifiedWindow.first == nil { startWindow(.resume) }
        if !qa { MCPService.shared.startStudio() }
        if let test=launchCheck {
            Task { await test.check.verifyResume() }
        } else { NSApp.activate(ignoringOtherApps:true) }
        if CommandLine.arguments.contains("--verify-studio"), let host=UnifiedWindow.first,host.archive == nil {
            Task { await UnifiedCheck().verifyLaunch(host) }
        }
    }
    func applicationWillTerminate(_ notification: Notification) {
        if !qa { MCPService.shared.stop() }
    }
    func applicationShouldHandleReopen(_ sender:NSApplication,hasVisibleWindows flag:Bool) -> Bool {
        if let host=UnifiedWindow.first { host.bringForward() } else { startWindow(.resume) }
        return true
    }
    func application(_ application:NSApplication,open urls:[URL]) {
        if let url=urls.first(where:{$0.isFileURL}) { open(url:url) }
    }
    func applicationShouldTerminate(_ sender:NSApplication) -> NSApplication.TerminateReply {
        if let host = UnifiedWindow.first {
            host.bringForward()
            host.requestClose(then:{ NSApp.terminate(nil) })
            return .terminateCancel
        }
        return .terminateNow
    }

    // Begin with an unbound renderer. Even an archive with a valid manifest
    // can fail to decode in WebKit. replaceDocument commits only on success.
    private func startWindow(_ opening:Opening) {
        queued=opening
        do {
            let host=try UnifiedWindow(AppStore(loadInitial:false,ledger:ledger),sample:false,check:launchCheck?.check,launching:true)
            host.show()
        } catch {
            queued=nil
            NSAlert(error:error).runModal()
        }
    }
    var awaitingLaunch:Bool {queued != nil}
    func documentSwitchEnded(_ host:UnifiedWindow, permitted:Bool) {
        guard host === UnifiedWindow.first else{return}
        // A cancelled save prompt/close must not trigger a second request.
        guard permitted else {queued=nil;host.finishLaunch();return}
        workspaceReady()
    }
    func workspaceReady() {
        guard let host=UnifiedWindow.first,host.canInteract else{return}
        defer { if queued == nil { host.finishLaunch() } }
        guard let opening=queued else{return}
        queued=nil
        switch opening {
        case .explicit(let url,let sample):
            if url != nil || sample || host.archive != nil || host.isSample { open(url:url,sample:sample) }
        case .resume:
            guard let target=StudioResume.candidate(verification:qa && launchCheck == nil,
                saved:resumeDefaults.object(forKey:StudioResume.key),
                recent:qa ? [] : NSDocumentController.shared.recentDocumentURLs,
                directory:launchCheck?.folder ?? host.store.projectDirectory) else{return}
            do {
                let store=AppStore(loadInitial:false,ledger:host.store.credits)
                try target.load(into:store)
                host.replaceDocument(with:store,sample:false)
            } catch {
                let notice="未能恢复「"+target.url.lastPathComponent+"」 · "+error.localizedDescription
                host.finishLaunch(notice:notice)
            }
        }
    }
    func open(url:URL? = nil,sample:Bool = false) {
        let request=Opening.explicit(url,sample:sample)
        guard let host=UnifiedWindow.first else { startWindow(request);return }
        guard !host.closing else{return}
        if !CommandLine.arguments.contains("--background-check") {host.bringForward()}
        // Keep only the last explicit intent. Recheck duplicate URLs and
        // unsaved changes against the document that actually became active.
        guard host.initialized, !host.switching else {queued=request;return}
        queued=nil
        if let url,host.archive?.location == url.standardizedFileURL.resolvingSymlinksInPath() {return}
        if sample && host.isSample && host.archive == nil {return}
        do {
            let store=AppStore(loadInitial:false,ledger:host.store.credits)
            if let url { try store.loadUnifiedProject(url) }
            host.replaceDocument(with:store,sample:sample)
        } catch {
            NSAlert(error:error).runModal()
        }
    }
    func noteDocument(_ db:ProjectStorage) {
        guard !qa || launchCheck != nil else{return}
        let record=StudioResume.record(db.location,projectID:db.document.id,hasWorkspace:db.hasWorkspace)
        resumeDefaults.set(record,forKey:StudioResume.key)
        if !qa { NSDocumentController.shared.noteNewRecentDocumentURL(db.location) }
    }
    @objc func newDocument() { open() }
    @objc func demo() { open(sample:true) }
    // Open, first save, autosave and Save As share the configured project
    // location. Existing writable documents keep their original binding.
    func projectFolder() throws -> URL {
        let folder=launchCheck?.folder ?? settingsStore.projectDirectory
        try FileManager.default.createDirectory(at:folder,withIntermediateDirectories:true)
        return folder
    }
    func projectOpenPanel() throws -> NSOpenPanel {
        let panel = NSOpenPanel()
        panel.directoryURL = try projectFolder()
        panel.title = "打开 Film Scene 工程"
        panel.allowedContentTypes = [UTType(filenameExtension:"filmscene") ?? .data]
        return panel
    }
    @objc func openDocument() {
        do {
            let panel=try projectOpenPanel()
            if panel.runModal() == .OK, let url = panel.url { open(url:url) }
        } catch { NSAlert(error:error).runModal() }
    }
    @objc private func openRecent(_ item:NSMenuItem) {
        if let url=item.representedObject as? URL { open(url:url) }
    }
    @objc private func clearRecent() {
        guard !qa else{return}
        UserDefaults.standard.set([String:String](),forKey:StudioResume.key)
        NSDocumentController.shared.clearRecentDocuments(nil)
    }
    @objc private func revealDocument() {
        if let file=UnifiedWindow.first?.archive?.location {NSWorkspace.shared.activateFileViewerSelecting([file])}
    }
    @objc private func forward(_ item:NSMenuItem) {
        guard let code=item.representedObject as? String else{return}
        UnifiedWindow.first?.command(code)
    }
    func menuNeedsUpdate(_ menu:NSMenu) {
        guard menu === recentMenu else{return}
        menu.removeAllItems()
        let urls=qa ? [] : NSDocumentController.shared.recentDocumentURLs.filter{$0.pathExtension.lowercased()=="filmscene"}
        for url in urls {
            let name=url.deletingPathExtension().lastPathComponent
            let duplicate=urls.contains{$0 != url && $0.lastPathComponent==url.lastPathComponent}
            let label=duplicate ? name+" — "+url.deletingLastPathComponent().lastPathComponent : name
            let entry=menu.addItem(withTitle:label,action:#selector(openRecent(_:)),keyEquivalent:"")
            entry.representedObject=url
            entry.toolTip=url.path
            entry.target=self
        }
        if urls.isEmpty {
            menu.addItem(withTitle:"暂无最近工程",action:nil,keyEquivalent:"").isEnabled=false
        } else {
            menu.addItem(.separator())
            menu.addItem(withTitle:"清除菜单",action:#selector(clearRecent),keyEquivalent:"").target=self
        }
    }
    func validateMenuItem(_ item:NSMenuItem) -> Bool {
        if item.action == #selector(revealDocument) {return UnifiedWindow.first?.archive != nil}
        if item.action == #selector(forward(_:)) {
            guard let host=UnifiedWindow.focused else{return false}
            return host.canInteract
        }
        return true
    }

    @objc func settings() { showSettings(.general) }
    func showSettings(_ section:StudioPreferences.Pane) {
        preferences.pane=section
        if settingsWindow == nil {
            let view=StudioSettingsView(prefs:preferences,store:settingsStore)
            let panel=NSWindow(contentViewController:NSHostingController(rootView:view))
            panel.isReleasedWhenClosed=false
            panel.title="设置"
            panel.styleMask.remove(.resizable)
            panel.center()
            settingsWindow=panel
        }
        settingsWindow?.makeKeyAndOrderFront(nil)
    }
    @objc func history() {
        if historyWindow == nil {
            let view = CreditHistory(ledger:ledger).preferredColorScheme(.dark).tint(StudioTheme.text1)
            let panel = NSWindow(contentViewController:NSHostingController(rootView:view))
            panel.isReleasedWhenClosed=false
            panel.title="Atlas 消耗记录"
            panel.setContentSize(NSSize(width:960,height:720))
            panel.center()
            historyWindow=panel
        }
        historyWindow?.makeKeyAndOrderFront(nil)
    }

    func menu() -> NSMenu {
        let root=NSMenu()
        func submenu(_ name:String) -> NSMenu {
            let menu=NSMenu(title:name)
            root.addItem(withTitle:name,action:nil,keyEquivalent:"").submenu=menu
            return menu
        }
        func item(_ menu:NSMenu,_ name:String,_ action:Selector,_ key:String="",target:AnyObject?=nil) {
            let it=menu.addItem(withTitle:name,action:action,keyEquivalent:key)
            it.target=target
        }
        func command(_ menu:NSMenu,_ name:String,_ code:String,_ key:String="") {
            let it=menu.addItem(withTitle:name,action:#selector(forward(_:)),keyEquivalent:key)
            it.target=self;it.representedObject=code
        }
        let app=submenu("Film Scene Studio")
        item(app,"关于 Film Scene Studio",#selector(NSApplication.orderFrontStandardAboutPanel(_:)))
        app.addItem(.separator())
        item(app,"设置…",#selector(settings),",",target:self)
        item(app,"Atlas 消耗记录",#selector(history),target:self)
        app.addItem(.separator())
        item(app,"隐藏 Film Scene Studio",#selector(NSApplication.hide(_:)),"h")
        item(app,"退出 Film Scene Studio",#selector(NSApplication.terminate(_:)),"q")
        let file=submenu("文件")
        item(file,"新建工程",#selector(newDocument),"n",target:self)
        item(file,"打开工程…",#selector(openDocument),"o",target:self)
        let recent=NSMenu(title:"打开最近工程")
        recent.delegate=self;recentMenu=recent
        file.addItem(withTitle:recent.title,action:nil,keyEquivalent:"").submenu=recent
        file.addItem(.separator())
        item(file,"在访达中显示工程",#selector(revealDocument),target:self)
        command(file,"打开备份文件夹","pr:backupFolder")
        file.addItem(.separator())
        command(file,"导入照片或空间参考…","pr:import","i")
        command(file,"文字生图…","job:textStart")
        command(file,"导入模型或图纸…","md:import")
        command(file,"导入相机路径…","pr:path")
        command(file,"导出…","pr:export")
        command(file,"导出布景与机位…","md:exportChisel")
        file.addItem(.separator())
        item(file,"关闭",#selector(NSWindow.performClose(_:)),"w")
        let edit=submenu("编辑")
        command(edit,"撤销","undo","z")
        command(edit,"重做","redo","Z")
        edit.addItem(.separator())
        for (label,key,action) in [("剪切","x","cut:"),("复制","c","copy:"),("粘贴","v","paste:"),("全选","a","selectAll:")] {
            item(edit,label,NSSelectorFromString(action),key)
        }
        edit.addItem(.separator())
        command(edit,"全选场景物体","md:selectAll")
        command(edit,"回放场景编辑…","pr:replay")
        let scene=submenu("场景")
        command(scene,"切换场景","pr:home")
        command(scene,"新建场景…","pr:new")
        command(scene,"复制场景…","pr:clone")
        command(scene,"重命名场景…","pr:rename")
        command(scene,"删除场景…","pr:delete")
        scene.addItem(.separator())
        command(scene,"新建运镜…","moNew")
        command(scene,"自动布置机位…","st:auto")
        let view=submenu("视图")
        command(view,"聚焦所选对象","focus")
        command(view,"显示全部","overview","0")
        command(view,"重置视角","resetView")
        command(view,"切换取景框","vw:framing")
        view.addItem(.separator())
        command(view,"显示或隐藏左栏","toggleLeft")
        command(view,"显示或隐藏右栏","toggleRight")
        command(view,"显示或隐藏底栏","collapse")
        command(view,"切换专注视图","full")
        let windows=submenu("窗口")
        item(windows,"最小化",#selector(NSWindow.performMiniaturize(_:)),"m")
        item(windows,"缩放",#selector(NSWindow.performZoom(_:)))
        windows.addItem(.separator())
        command(windows,"工程素材库…","lib:browse")
        command(windows,"后台任务…","job:jobs")
        command(windows,"工程生成记录…","job:usage")
        NSApp.windowsMenu=windows
        let help=submenu("帮助")
        command(help,"搜索命令…","pr:commands","k")
        command(help,"帮助与快捷键…","pr:help")
        help.addItem(.separator())
        item(help,"打开竹林茶楼示例",#selector(demo),target:self)
        command(help,"在空场景载入光廊示例","pr:example")
        NSApp.helpMenu=help
        return root
    }
}
