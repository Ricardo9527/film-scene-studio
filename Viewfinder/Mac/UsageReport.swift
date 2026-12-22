import Foundation

enum UsagePreset: String, CaseIterable, Identifiable {
    case today = "今天", yesterday = "昨天", week = "近 7 天", month = "近 30 天"
    case quarter = "近 90 天", thisMonth = "本月至今", lastMonth = "上月"
    var id: Self { self }

    func range(now:Date, calendar:Calendar) -> ClosedRange<Date> {
        let today = calendar.startOfDay(for:now)
        func offset(_ n:Int) -> Date { calendar.date(byAdding:.day,value:n,to:today)! }
        let first = calendar.dateInterval(of:.month,for:today)!.start
        switch self {
        case .today: return today...today
        case .yesterday: return offset(-1)...offset(-1)
        case .week: return offset(-6)...today
        case .month: return offset(-29)...today
        case .quarter: return offset(-89)...today
        case .thisMonth: return first...today
        case .lastMonth:
            let end = calendar.date(byAdding:.day,value:-1,to:first)!
            return calendar.dateInterval(of:.month,for:end)!.start...end
        }
    }
}

struct UsageFilter {
    var tasks = Set<UsageTask>()
    var projects = Set<UUID>()
    var preset: UsagePreset? = .month
    var custom: ClosedRange<Date>?
    var day: Date?

    func range(now:Date, calendar:Calendar) -> ClosedRange<Date> {
        if let custom, preset == nil { return custom }
        return (preset ?? .month).range(now:now,calendar:calendar)
    }
    mutating func select(_ value:UsagePreset) {
        preset = value
        custom = nil
        day = nil
    }
    mutating func select(day value:Date) { day = day == value ? nil : value }
    mutating func selectDate(_ value:Date, anchor:inout Date?, now:Date, calendar:Calendar) {
        let date = calendar.startOfDay(for:value)
        guard date <= calendar.startOfDay(for:now) else { return }
        guard let start = anchor else { anchor = date; return }
        custom = min(start,date)...max(start,date)
        preset = nil
        anchor = nil
        day = nil
    }
}

struct UsageReport {
    // As on Atlas, the seven largest series stay separate. Only the chart folds the tail.
    struct Series: Identifiable {
        let tasks:[UsageTask]
        let other:Bool
        var id:String { other ? "other" : tasks[0].rawValue }
        var name:String { other ? "其他" : tasks[0].info.name }
        func value(_ day:Day) -> Int { tasks.reduce(0) { $0 + day.credits[$1,default:0] } }
    }
    let series:[Series]
    static let chartSlots = 7
    struct Day: Identifiable {
        let id:Date
        var credits = [UsageTask:Int]()
        var total:Int { credits.values.reduce(0,+) }
    }
    struct Subtotal: Identifiable {
        let id:String
        let task:UsageTask?
        let name:String
        let count, credits:Int
    }
    let range: ClosedRange<Date>
    let days: [Day]
    let projects: [UUID:String]
    let total:Int
    let rows: [CreditEntry]
    let details: [CreditEntry]
    let successful: [CreditEntry]
    let breakdown: [Subtotal]
    let selected: Date?
    let emptyMessage: String?

    init(_ all:[CreditEntry], filter:UsageFilter, byProject:Bool, now:Date, calendar:Calendar) {
        let interval = filter.range(now:now,calendar:calendar)
        range = interval
        let names = Dictionary(grouping:all,by:\.projectID).mapValues { $0.max { $0.date < $1.date }!.project }
        let duplicates = Dictionary(grouping:names.keys,by:{ names[$0]! })
        var labels = names
        for (id,name) in names where duplicates[name]!.count > 1 {
            labels[id] = name + " · " + id.uuidString.prefix(6)
        }
        projects = labels
        let matching = CreditEntry.filtered(all,project:nil,from:interval.lowerBound,through:interval.upperBound,calendar:calendar).filter {
            (filter.tasks.isEmpty || filter.tasks.contains(UsageTask($0))) &&
            (filter.projects.isEmpty || filter.projects.contains($0.projectID))
        }
        rows = matching
        total = CreditEntry.total(matching)
        emptyMessage = all.isEmpty ? "暂无本机消耗记录" : matching.isEmpty ? "没有符合筛选条件的记录" :
            total == 0 ? "所选时段暂无成功任务" : nil
        // Advance by local calendar days, including days with no requests and DST changes.
        var daily = [Date:Day]()
        for row in matching where row.state == .success {
            let key = calendar.startOfDay(for:row.date)
            daily[key,default:Day(id:key)].credits[UsageTask(row),default:0] += row.price.total
        }
        var date = interval.lowerBound, series = [Day]()
        while date <= interval.upperBound {
            series.append(daily[date] ?? Day(id:date))
            date = calendar.date(byAdding:.day,value:1,to:date)!
        }
        days = series
        var sums = [UsageTask:Int]()
        for day in daily.values {
            for (task,value) in day.credits where value > 0 { sums[task,default:0] += value }
        }
        let ranked = sums.keys.sorted { a,b in
            sums[a] == sums[b] ? a.rawValue < b.rawValue : sums[a]! > sums[b]!
        }
        var legend = ranked.prefix(Self.chartSlots).map { Series(tasks:[$0],other:false) }
        let tail = Array(ranked.dropFirst(Self.chartSlots))
        if !tail.isEmpty { legend.append(Series(tasks:tail,other:true)) }
        self.series = legend
        let focus = filter.day.flatMap { interval.contains($0) ? $0 : nil }
        selected = focus
        let detail = focus.map { day in matching.filter { calendar.isDate($0.date,inSameDayAs:day) } } ?? matching
        details = detail
        let paid = detail.filter { $0.state == .success }
        successful = paid
        if byProject {
            breakdown = Dictionary(grouping:paid,by:\.projectID).map { id,group in
                Subtotal(id:id.uuidString,task:nil,name:labels[id]!,count:group.count,credits:CreditEntry.total(group))
            }.sorted { $0.credits == $1.credits ? $0.name < $1.name : $0.credits > $1.credits }
        } else {
            breakdown = UsageTask.allCases.compactMap { task in
                let group = paid.filter { UsageTask($0) == task }
                return group.isEmpty ? nil : Subtotal(id:task.rawValue,task:task,name:task.info.name,count:group.count,credits:CreditEntry.total(group))
            }.sorted { $0.credits > $1.credits }
        }
    }
}
