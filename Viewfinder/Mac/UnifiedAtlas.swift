import AppKit
import CryptoKit

/// A single physical activation, scoped to the current document and one
/// precisely priced action. Never encoded in an archive or reused on retry.
struct StudioApproval {
    let task:String,project:String,scene:String
    let count:Int,credits:Int
    private let created=ProcessInfo.processInfo.systemUptime
    var expired:Bool {ProcessInfo.processInfo.systemUptime-created>120}
    init?(_ args:[String:Any],document:String){
        guard args["project"] as? String == document,
              let project=args["projectID"] as? String,let scene=args["sceneID"] as? String,
              let task=args["task"] as? String,["atlasChisel","atlasGenerate","images2PosedRGBD","posedImages2Splats"].contains(task),
              let count=args["count"] as? Int,count>0,let credits=args["credits"] as? Int,credits>0
        else{return nil}
        self.task=task;self.project=project;self.scene=scene;self.count=count;self.credits=credits
    }
    func matches(_ message:[String:Any],_ req:ChiselAtlasRequest)->Bool {
        !expired && message["projectID"] as? String == project && message["sceneID"] as? String == scene
          && message["action"] as? String == "submit" && task==req.kind.rawValue
          && count==req.frameCount && credits==req.price.total
    }
}

/// The workspace owns document state. Atlas receipts stay in the native ledger, bound
/// to the original on-disk workspace, project and scene even after renaming a scene.
@MainActor final class UnifiedAtlas {
    typealias Object = [String:Any]
    private let ledger: CreditLedger
    private let service: ChiselAtlasService
    private let configured: () throws -> Bool

    convenience init(store: AppStore) {
        self.init(ledger:store.credits,service:ChiselAtlasService(
            pendingDirectory:URL.applicationSupportDirectory.appendingPathComponent("Film Scene Studio/Atlas-v1")),configured:{
            try AtlasKeyStore.local.resolve() != nil
        })
    }

    init(ledger:CreditLedger,service:ChiselAtlasService,configured:@escaping () throws -> Bool) {
        self.ledger = ledger
        self.service = service
        self.configured = configured
    }

    func stopDownloads() { service.stopDownloads() }

    private static func identity(_ value:Any?, domain:String) throws -> UUID {
        guard let text = value as? String, !text.trimmingCharacters(in:.whitespacesAndNewlines).isEmpty else {
            throw ProjectFileError("缺少当前工程或场景标识。")
        }
        if let uuid = UUID(uuidString:text) { return uuid }
        var bytes = Array(SHA256.hash(data:Data("Film Scene Unified/\(domain)/\(text)".utf8)).prefix(16))
        bytes[6] = 0x80 | (bytes[6] & 0x0f)
        bytes[8] = 0x80 | (bytes[8] & 0x3f)
        return bytes.withUnsafeBytes { UUID(uuid:$0.loadUnaligned(as:uuid_t.self)) }
    }

    func handle(_ message:Object, workspace:URL, window:NSWindow, approval:StudioApproval? = nil) async throws -> Object {
        try await handle(message,workspace:workspace,current:{ (window.isVisible || window.isMiniaturized) && !Task.isCancelled },
            confirm:{ request in
                if approval?.matches(message,request)==true {return true}
                return await ChiselAtlasService.confirm(request,window:window)
            },
            recover:{ await ChiselAtlasService.confirmRecovery($0,window:window) })
    }

    func handle(_ message:Object, workspace:URL, current:() -> Bool,
                confirm:(ChiselAtlasRequest) async -> Bool,
                recover:(ChiselAtlasPending) async -> Bool) async throws -> Object {
        do {
            if message["action"] as? String == "status" { return ["configured":try configured()] }
            guard workspace.isFileURL else { throw ProjectFileError("请先保存当前工程。") }
            let project = ProjectDocument(id:try Self.identity(message["projectID"],domain:"project"),
                                          name:message["projectName"] as? String ?? "统一工作区")
            let session = SessionRecord(id:try Self.identity(message["sceneID"],domain:"scene"),
                                        name:message["sceneName"] as? String ?? "场景",
                                        tool:.viewfinder,createdAt:Date(),updatedAt:Date())
            if message["action"] as? String == "submit", try !configured() {
                throw ProjectFileError("请在设置中保存 Atlas API Key，然后继续。")
            }
            var result = try await service.handle(message,project:project,session:session,workspace:workspace,
                ledger:ledger,unified:true,current:current,confirm:confirm,recover:recover)
            // Server diagnostics can contain private input or signed URLs.
            if let error = result["error"] as? Object {
                let code = error["code"] as? Int ?? -1
                let labels=[1:"已取消 Atlas 任务。",3:"Atlas 拒绝了输入（INVALID_INPUT）。请核对图片、遮罩和相机参数。",8:"Atlas 额度或容量不足。",14:"Atlas 服务暂时不可用。"]
                result["error"] = ["code":code,"message":labels[code] ?? "Atlas 任务失败（\(code)）。"]
            }
            return result
        } catch let error as ProjectFileError { throw error }
          catch let error as AtlasPoseClient.Rejected { throw error }
          catch let error as AtlasPoseClient.TerminalError { throw error }
          catch is CancellationError { throw ProjectFileError("已取消本次操作。") }
          catch let error as URLError {
            throw ProjectFileError("Atlas 网络请求中断（\(error.errorCode)）。请继续原任务。")
        } catch is DecodingError {
            throw ProjectFileError("Atlas 数据格式无效。请检查机位和输入，已提交的任务请继续读取。")
        } catch { throw ProjectFileError("无法读取 Atlas 配置、任务记录或素材，请检查本机文件。") }
    }
}
