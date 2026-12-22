import Foundation
import Combine

// Rate card: https://atlas.worldlabs.ai/settings/credits/developer (billing-sections-BdCW01T4,
// task-pricing-DZ0V6Cdm), https://docs.atlas.worldlabs.ai/billing and posed-images-to-splats.
// IDs are stable across localization. A category's color never depends on rank or active filters.
enum UsageTask:String, Codable, CaseIterable, Identifiable {
    case pose, image, render, chisel, draft, refined, mesh, caption, edit, upscale, chiselCaption, frameboy
    var id:Self { self }
    enum Output:String, Codable { case rgb = "RGB", rgbd = "RGBD" }
    enum Rule {
        case flat(Int)
        case images(rgb:Int,rgbd:Int)
        case frames(rgb:Int,rgbd:Int,moreRGB:Int,moreRGBD:Int)

        func rates(_ format:Output?) -> (first:Int,extra:Int)? {
            switch self {
            case .flat(let cost): return format == nil ? (cost,cost) : nil
            case let .images(rgb,rgbd):
                guard let format else { return nil }
                let cost = format == .rgbd ? rgbd : rgb
                return (cost,cost)
            case let .frames(rgb,rgbd,moreRGB,moreRGBD):
                guard let format else { return nil }
                return format == .rgbd ? (rgbd,moreRGBD) : (rgb,moreRGB)
            }
        }
    }
    enum Availability:String { case active = "可用", rgb = "仅 RGB", depth = "仅 RGBD", planned = "暂不可用", reference = "仅作参考" }
    struct Definition {
        let name, identifier, unit:String
        let tint:Int
        let rule:Rule
        let availability:Availability
        init(_ name:String,_ identifier:String,_ unit:String,_ tint:Int,_ rule:Rule,_ availability:Availability = .planned) {
            self.name = name
            self.identifier = identifier
            self.unit = unit
            self.tint = tint
            self.rule = rule
            self.availability = availability
        }
        var explanation:String {
            switch rule {
            case .flat(let n): return "\(CreditPrice.digits(n)) / \(unit)"
            case let .images(a,b): return "每\(unit) · RGB \(a)，RGBD \(b)"
            case let .frames(a,b,c,d): return "首帧 / 同批追加 · RGB \(a) / \(c)，RGBD \(b) / \(d)"
            }
        }
    }
    var info:Definition {
        let views = Rule.frames(rgb:40,rgbd:50,moreRGB:8,moreRGBD:10)
        switch self {
        case .pose: return .init("照片估深","images2PosedRGBD","张输入图",0xE9A60A,.flat(2),.active)
        case .image: return .init("图片生成","atlasTextToImage","张输出图",0xE0857A,.images(rgb:40,rgbd:50),.rgb)
        case .render: return .init("新视角生成","atlasGenerate","输出帧",0xE16029,views,.active)
        case .chisel: return .init("Chisel 生成","atlasChisel","输出帧",0x8FA3B8,views,.active)
        case .draft: return .init("高斯草稿","posedImages2Splats · refine=false","次请求",0x3987E5,.flat(500),.active)
        case .refined: return .init("高斯精修","posedImages2Splats · refine=true","次请求",0x66D3F5,.flat(5000),.active)
        case .mesh: return .init("云端网格生成","splats2Mesh","个世界",0xDCC88D,.flat(500))
        case .caption: return .init("提示词增强","atlasComposePrompt / atlasEnhancePrompt","次请求",0x14AB7D,.flat(20),.active)
        case .edit: return .init("图片编辑","imageEdit","次请求",0xF06A66,.flat(125))
        case .upscale: return .init("图片放大","imageUpscale / marble5 image.upscale","张图片",0xAED768,.flat(10))
        case .chiselCaption: return .init("Chisel 描述","chiselCaption / chiselCaptionUpdate","次请求",0xC9A27E,.flat(20))
        case .frameboy: return .init("Frameboy","Atlas Studio · Frameboy","次计费会话",0xABB6CC,.flat(500),.reference)
        }
    }
    static var localCategories:[Self] { allCases.filter { $0.info.availability != .reference } }
    init(_ entry:CreditEntry) { self = entry.price.task }
}

struct CreditPrice: Codable, Equatable {
    static let version = "Developer · 2026-12-07"
    // Keep the original discriminator and numeric snapshot. Old files are classified on read only.
    enum Kind:String, Codable { case pose, automatic, caption, render, splat, catalog }
    let kind:Kind
    let task:UsageTask
    let output:UsageTask.Output?
    let rate, title:String
    let quantity, first, extra:Int
    private enum CodingKeys:String,CodingKey { case kind,task,output,rate,title,quantity,first,extra }
    init(from decoder:Decoder) throws {
        let c = try decoder.container(keyedBy:CodingKeys.self)
        kind = try c.decode(Kind.self,forKey:.kind)
        output = try c.decodeIfPresent(UsageTask.Output.self,forKey:.output)
        rate = try c.decode(String.self,forKey:.rate)
        title = try c.decode(String.self,forKey:.title)
        quantity = try c.decode(Int.self,forKey:.quantity)
        first = try c.decode(Int.self,forKey:.first)
        extra = try c.decode(Int.self,forKey:.extra)
        if let saved = try c.decodeIfPresent(UsageTask.self,forKey:.task) { task = saved }
        else {
            switch kind {
            case .pose: task = .pose
            case .automatic,.caption: task = .caption
            case .render: task = .render
            // These are frozen legacy discriminators, not a lookup against today's price.
            case .splat: task = title.contains("精修") || first == 5000 ? .refined : .draft
            case .catalog: throw DecodingError.keyNotFound(CodingKeys.task,.init(codingPath:c.codingPath,debugDescription:"缺少任务类别"))
            }
        }
    }
    var format:UsageTask.Output? { output ?? (kind == .render ? .rgbd : nil) }
    var total: Int { first + (quantity - 1) * extra }
    // The original rate snapshot stays untouched, including provenance on older imports.
    var rateLabel:String {
        rate.components(separatedBy:" · ").filter { $0 != "本地估算" }.joined(separator:" · ")
    }
    var basis: String {
        if quantity == 1 { return Self.digits(first) }
        if first == extra { return "\(quantity) × \(first)" }
        return "\(first) + \(quantity - 1) × \(extra)"
    }
    private init(_ task:UsageTask, kind:Kind, title:String?, count:Int, output:UsageTask.Output?, rates:(Int,Int)) {
        self.kind = kind
        self.task = task
        self.output = output
        rate = Self.version
        self.title = title ?? task.info.name
        first = rates.0
        quantity = count
        extra = rates.1
    }
    // One ledger row describes a single submission. No free local action has a billing category.
    static func quote(_ task:UsageTask,count:Int = 1,output:UsageTask.Output? = nil) -> Self? {
        guard count > 0, task.info.availability != .reference,
              let rates = task.info.rule.rates(output) else { return nil }
        return Self(task,kind:.catalog,title:nil,count:count,output:output,rates:rates)
    }
    static func pose(_ append:Bool, count:Int = 1) -> Self {
        Self(.pose,kind:.pose,title:append ? "追加照片估深" : "首图估深",count:count,output:nil,rates:UsageTask.pose.info.rule.rates(nil)!)
    }
    static func multiPose(_ count: Int) -> Self {
        Self(.pose, kind: .pose, title: "多图联合重建", count: count, output: nil,
             rates: UsageTask.pose.info.rule.rates(nil)!)
    }

    static func caption(_ auto:Bool) -> Self {
        Self(.caption,kind:auto ? .automatic : .caption,title:auto ? "自动场景描述" : "场景描述",count:1,output:nil,rates:UsageTask.caption.info.rule.rates(nil)!)
    }
    static let replacementPrompt = Self(.caption,kind:.caption,title:"改图提示词",count:1,output:nil,
                                        rates:UsageTask.caption.info.rule.rates(nil)!)
    static func video(_ count:Int,returnDepth:Bool) -> Self {
        let output: UsageTask.Output = returnDepth ? .rgbd : .rgb
        return Self(.render,kind:.catalog,title:"视频渲染 · \(count) 帧",count:count,output:output,rates:UsageTask.render.info.rule.rates(output)!)
    }
    static func render(_ count:Int) -> Self {
        Self(.render,kind:.render,title:"Render · \(count) 个机位" + (count > 1 ? "同批" : ""),count:count,output:.rgbd,rates:UsageTask.render.info.rule.rates(.rgbd)!)
    }
    static func splat(_ mode:SplatMode) -> Self {
        let task:UsageTask = mode == .draft ? .draft : .refined
        return Self(task,kind:.splat,title:nil,count:1,output:nil,rates:task.info.rule.rates(nil)!)
    }
    static func digits(_ amount:Int) -> String {
        amount.formatted(.number.locale(Locale(identifier:"en_US")))
    }
    func action(_ label:String) -> String { "\(label) · \(Self.digits(total))" }
    static func photoTotal(auto:Bool) -> Int { pose(!auto).total + (auto ? caption(true).total : 0) }
    static func photoLabel(auto:Bool) -> String {
        let depth = pose(!auto).total, description = caption(true).total
        return auto ? "估深 \(depth) + 自动场景描述 \(description)" : "估深 \(depth)"
    }
    static let renderNote = "单发 \(render(1).first)\n同批追加 \(render(1).extra)"
}

extension SessionRecord {
    var needsAutoCaption: Bool { jobs.caption == nil && !jobs.initialCaption && viewfinderMedia?.caption == nil }
}

extension GenerationState {
    var batchPrice: CreditPrice? {
        let count = batch.map { $0.terminal || $0.body == nil ? $0.active.count : $0.targets.count } ?? waiting.count
        return count > 0 ? .render(count) : nil
    }
    func captionButtonTitle(hasSaved:Bool) -> String {
        let action: String
        if let caption, !caption.terminal {
            if caption.operation != nil { return "继续原任务" }
            action = "继续"
        } else {
            action = hasSaved ? "重新生成" : "生成"
        }
        return CreditPrice.caption(false).action(action)
    }
    var renderButtonTitle:String {
        quote.action("渲染")
    }
    var renderPriceLabel: String {
        if waiting.isEmpty { return "\(CreditPrice.render(1).total)" }
        return CreditPrice.renderNote
    }
}

struct CreditEntry: Codable, Identifiable {
    enum State: String, Codable {
        case queued = "排队 · 待合批", preparing = "准备中", submitted = "等待结果"
        case failed = "失败 · 扣费待确认", success = "成功", uncertain = "扣费待确认", unsent = "未提交", rejected = "失败 · 不计费"
    }
    let id, group, projectID, sessionID: UUID
    let project, session: String
    let retryOf: UUID?
    var date: Date
    var price: CreditPrice
    var state: State
    struct ChiselOrigin: Codable, Equatable {
        let scope, family, fingerprint, seal: String
    }
    var operation: String?
    var chiselOrigin: ChiselOrigin? = nil
    var chiselOperationSeal: String? = nil
    var targets: [UUID] = []
    var amount: String {
        switch state {
        case .queued: return "批次未定"
        case .unsent, .rejected: return "0"
        case .success, .preparing, .submitted, .uncertain, .failed: return CreditPrice.digits(price.total)
        }
    }

    static func filtered(_ rows:[Self], project:UUID?, from:Date?, through:Date?, calendar:Calendar = .current) -> [Self] {
        let start = from.map { calendar.startOfDay(for:$0) }
        let end = through.flatMap { calendar.date(byAdding:.day,value:1,to:calendar.startOfDay(for:$0)) }
        return rows.filter { row in
            (project == nil || row.projectID == project) && (start.map { row.date >= $0 } ?? true)
                && (end.map { row.date < $0 } ?? true)
        }.sorted { $0.date > $1.date }
    }
    static func total(_ rows:[Self]) -> Int {
        rows.reduce(0) { $0 + ($1.state == .success ? $1.price.total : 0) }
    }
}

// One atomic file per idempotency key. No project paths, request bodies, credentials or server errors.
@MainActor final class CreditLedger: ObservableObject {
    static var local: URL {
        URL.applicationSupportDirectory.appendingPathComponent("Film Scene/Credits-v1", isDirectory:true)
    }
    private let folder: URL?
    @Published private(set) var records = [UUID:CreditEntry]()
    @Published private(set) var warning: String?
    init(folder:URL?) {
        self.folder = folder
        guard let folder else { return }
        do {
            try FileManager.default.createDirectory(at:folder,withIntermediateDirectories:true)
            for file in try FileManager.default.contentsOfDirectory(at:folder,includingPropertiesForKeys:nil)
                where file.pathExtension == "json" {
                do {
                    var row = try JSONDecoder().decode(CreditEntry.self,from:Data(contentsOf:file))
                    if row.state == .submitted { row.state = .uncertain }
                    if row.state == .preparing { row.state = .unsent }
                    records[row.id] = row
                } catch { warning = "部分历史记录无法读取，合计可能不完整。" }
            }
        } catch { warning = "无法读取本机历史消耗。" }
    }
    @discardableResult private func put(_ row:CreditEntry) -> Bool {
        records[row.id] = row
        guard let folder else { return true }
        do {
            try JSONEncoder().encode(row).write(to:folder.appendingPathComponent(row.id.uuidString + ".json"),options:.atomic)
            return true
        } catch {
            warning = "历史消耗保存失败，本次记录可能在退出后丢失。"
            return false
        }
    }

    func chiselReceiptMatchesDisk(_ row: CreditEntry) -> Bool {
        guard let folder else { return true }
        let file = folder.appendingPathComponent(row.id.uuidString + ".json")
        guard let data = try? Data(contentsOf:file), let saved = try? JSONDecoder().decode(CreditEntry.self,from:data) else {
            return false
        }
        return saved.id == row.id && saved.projectID == row.projectID && saved.sessionID == row.sessionID &&
            saved.price == row.price && saved.chiselOrigin == row.chiselOrigin &&
            saved.operation == row.operation && saved.chiselOperationSeal == row.chiselOperationSeal
    }

    func freezeChisel(_ id: UUID, origin: CreditEntry.ChiselOrigin) throws {
        guard var row = records[id], row.state == .preparing else { throw ProjectFileError("这条 Chisel 任务记录已更新，请先核对历史消耗。") }
        let prepared = row
        row.chiselOrigin = origin
        row.state = .submitted
        guard put(row) else {
            records[id] = prepared
            throw ProjectFileError("无法保存 Atlas 恢复记录，本次任务尚未提交。")
        }
    }
    func prepare(_ id:UUID, _ price:CreditPrice, _ doc:ProjectDocument, _ s:SessionRecord,
                 group:UUID? = nil, retry:UUID? = nil, queued:Bool = false, targets:[UUID] = [], now:Date = Date()) {
        guard records[id] == nil else { return }
        let previous = retry.flatMap { records[$0] }
        put(CreditEntry(id:id,group:previous?.group ?? group ?? id,projectID:doc.id,sessionID:s.id,
                        project:doc.name,session:s.name,retryOf:retry,date:now,price:price,
                        state:queued ? .queued : .preparing,targets:targets))
    }
    // Freeze the quote when the POST can first reach Atlas. Later polls only update status.
    func submit(_ id:UUID, price:CreditPrice, now:Date = Date()) {
        guard var row = records[id], row.state != .success else { return }
        if row.state == .preparing || row.state == .unsent {
            row.price = price
            row.date = now
        }
        row.state = .submitted
        put(row)
    }
    func accepted(_ id:UUID, _ operation:String?, chiselSeal:String? = nil) {
        guard var row = records[id], row.state != .success, let operation else { return }
        row.operation = operation
        row.chiselOperationSeal = chiselSeal
        row.state = .submitted
        put(row)
    }
    func success(_ id:UUID) {
        guard var row = records[id], row.state != .success else { return }
        row.state = .success
        put(row)
    }
    func interrupted(_ id:UUID, _ error:Error? = nil) {
        guard var row = records[id] else { return }
        switch row.state {
        case .queued, .preparing: row.state = .unsent
        case .submitted, .uncertain:
            if error is AtlasPoseClient.TerminalError {
                row.state = row.operation == nil || [.draft,.refined].contains(row.price.task) ? .rejected : .failed
            } else { row.state = error is AtlasPoseClient.Rejected ? .rejected : .uncertain }
        default: return
        }
        put(row)
    }
    var entries: [CreditEntry] {
        // A queued camera is replaced by its actual batch, never priced as a separate request.
        let batched = Set(records.values.flatMap(\.targets))
        return records.values.filter { !batched.contains($0.id) }
    }
}
