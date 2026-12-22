import SwiftUI

struct CreditHistory: View {
    @ObservedObject var ledger: CreditLedger
    @Environment(\.calendar) private var calendar
    @State private var filter = UsageFilter()
    @State private var byProject = false
    @State private var dates = false
    @State private var pricing = false
    @State private var now = Date()

    var body: some View {
        let report = UsageReport(ledger.entries,filter:filter,byProject:byProject,now:now,calendar:calendar)
        GeometryReader { geo in
            ScrollView {
                VStack(alignment:.leading,spacing:18) {
                    HStack(alignment:.firstTextBaseline) {
                        Text("历史消耗").font(.system(size:18,weight:.semibold))
                        Spacer()
                        Button("计价说明") { pricing.toggle() }
                            .buttonStyle(.plain).foregroundStyle(StudioTheme.text1)
                            .popover(isPresented:$pricing,arrowEdge:.bottom) { UsagePrices() }
                        Divider().frame(height:12)
                        Link("在 Atlas 查看官方账单 ↗",destination:URL(string:"https://atlas.worldlabs.ai/settings/usage/developer")!)
                            .foregroundStyle(StudioTheme.text2).font(.callout)
                    }
                    filters(report,compact:geo.size.width < 720)
                    if let warning = ledger.warning { Text(warning).foregroundStyle(StudioTheme.warning) }
                    UsageChart(report:report,calendar:calendar) { filter.select(day:$0) }
                    breakdown(report).padding(.top,12)
                    records(report).padding(.top,12)
                }.padding(geo.size.width < 720 ? 20 : 30)
                    .frame(maxWidth:.infinity,alignment:.topLeading)
            }.frame(maxWidth:.infinity,maxHeight:.infinity,alignment:.topLeading)
        }.frame(minWidth:560,minHeight:425)
            .background(StudioTheme.pane.ignoresSafeArea())
            .preferredColorScheme(.dark)
            .onChange(of:filter.tasks) { _,_ in filter.day = nil }
            .onChange(of:filter.projects) { _,_ in filter.day = nil }
            .onReceive(NotificationCenter.default.publisher(for:.NSCalendarDayChanged)) { _ in now = Date() }
            .onReceive(NotificationCenter.default.publisher(for:NSApplication.didBecomeActiveNotification)) { _ in now = Date() }
    }

    private func filters(_ report:UsageReport,compact:Bool) -> some View {
        let projects = report.projects.keys.sorted { report.projects[$0]! < report.projects[$1]! }
        return HStack(spacing:10) {
            UsageChoice(all:"全部任务",noun:"任务",values:UsageTask.localCategories,selection:$filter.tasks,swatch:{ $0.color }) { $0.info.name }
            UsageChoice(all:"全部项目",noun:"项目",values:projects,selection:$filter.projects) { report.projects[$0] ?? "" }
            Spacer(minLength:0)
            Button {
                dates.toggle()
            } label: {
                let range = report.range
                let custom = range.lowerBound.usageLabel(calendar,year:true) + " – " + range.upperBound.usageLabel(calendar,year:true)
                UsagePill(label:filter.preset?.rawValue ?? custom).fixedSize()
            }.popover(isPresented:$dates,arrowEdge:.bottom) {
                UsageCalendar(filter:$filter,calendar:calendar,now:now,compact:compact)
            }
        }.buttonStyle(.plain)
    }

    private func breakdown(_ report:UsageReport) -> some View {
        VStack(alignment:.leading,spacing:14) {
            HStack {
                Text("分类明细").font(.system(size:13,weight:.semibold))
                if let selected = report.selected {
                    Text(selected.usageLabel(calendar)).foregroundStyle(StudioTheme.text2)
                    Button("显示整个时段") { filter.day = nil }.buttonStyle(.link)
                }
                Spacer()
                Picker("分类",selection:$byProject) {
                    Text("按任务").tag(false)
                    Text("按项目").tag(true)
                }.labelsHidden().pickerStyle(.segmented).frame(width:148)
            }
            VStack(spacing:0) {
                summaryLine(byProject ? "项目" : "任务","成功笔数","积分").foregroundStyle(StudioTheme.text2).background(StudioTheme.pane2)
                ForEach(report.breakdown) { item in
                    Divider()
                    summaryLine(item.name,item.count.formatted(),item.credits.formatted(),task:item.task)
                }
                if report.breakdown.isEmpty {
                    Text("暂无成功任务").foregroundStyle(StudioTheme.text2).frame(maxWidth:.infinity,minHeight:44)
                }
                Divider()
                summaryLine("合计",report.successful.count.formatted(),CreditEntry.total(report.successful).formatted())
                    .fontWeight(.medium).background(StudioTheme.pane2)
            }.usagePanel()
        }
    }

    private func summaryLine(_ title:String,_ count:String,_ amount:String,task:UsageTask? = nil) -> some View {
        HStack(spacing:8) {
            if let task { task.swatch }
            Text(title).lineLimit(1).truncationMode(.middle).help(title)
            Spacer()
            Text(count).font(.system(.body,design:.monospaced)).frame(width:100,alignment:.trailing)
            Text(amount).font(.system(.body,design:.monospaced)).frame(width:120,alignment:.trailing)
        }.padding(.horizontal,16).frame(height:39)
    }

    private func records(_ report:UsageReport) -> some View {
        let groups = Dictionary(grouping:report.details,by:\.group).sorted { $0.value[0].date > $1.value[0].date }
        let uncertain = report.details.filter { $0.state == .uncertain || $0.state == .failed }.count
        return LazyVStack(alignment:.leading,spacing:12) {
            HStack {
                Text("逐笔记录").font(.system(size:13,weight:.semibold))
                Spacer()
                Text("共 \(report.details.count) 笔 · 扣费待确认 \(uncertain) 笔").foregroundStyle(StudioTheme.text2)
            }
            if groups.isEmpty {
                Text(report.emptyMessage ?? "当天没有任务").foregroundStyle(StudioTheme.text2).frame(maxWidth:.infinity,minHeight:62).usagePanel()
            }
            ForEach(groups,id:\.key) { item in
                let first = item.value[0]
                VStack(alignment:.leading,spacing:9) {
                    HStack {
                        Text((report.projects[first.projectID] ?? first.project) + "  /  " + first.session).lineLimit(1).truncationMode(.middle)
                        Spacer()
                        if item.value.count > 1 {
                            Text("同次操作 · \(item.value.count) 笔 · 成功合计 \(CreditPrice.digits(CreditEntry.total(item.value)))")
                        }
                    }.font(.callout).foregroundStyle(StudioTheme.text2)
                    ForEach(item.value) { row in CreditDetail(row:row) }
                }.padding(14).usagePanel()
            }
        }
    }
}

private struct UsagePill: View {
    let label:String
    var body:some View {
        HStack(spacing:8) {
            Text(label).lineLimit(1).truncationMode(.middle).allowsTightening(true)
            Image(systemName:"chevron.down").font(.caption)
        }.padding(.horizontal,10).frame(height:28).background(StudioTheme.pane2,in:RoundedRectangle(cornerRadius:6,style:.continuous)).overlay { RoundedRectangle(cornerRadius:6,style:.continuous).strokeBorder(StudioTheme.border,lineWidth:0.5) }.contentShape(Rectangle())
    }
}

private struct UsageChoice<Value:Hashable>: View {
    let all:String, noun:String
    let values:[Value]
    @Binding var selection:Set<Value>
    var swatch:((Value) -> Color)? = nil
    let title:(Value) -> String
    @State private var open = false
    var body:some View {
        Button { open.toggle() } label: {
            UsagePill(label:selection.isEmpty ? all : selection.count == 1 ? title(selection.first!) : "\(noun) · \(selection.count)")
        }.popover(isPresented:$open,arrowEdge:.bottom) {
            VStack(alignment:.leading,spacing:4) {
                option(all,selection.isEmpty) { selection.removeAll() }
                Divider()
                ScrollView {
                    VStack(spacing:2) {
                        ForEach(values,id:\.self) { item in
                            option(title(item),selection.contains(item),color:swatch?(item)) {
                                if !selection.insert(item).inserted { selection.remove(item) }
                            }
                        }
                        if values.isEmpty { Text("暂无项目").foregroundStyle(StudioTheme.text2).padding(8) }
                    }
                }.frame(height:min(300,CGFloat(max(1,values.count))*34))
            }.padding(9).frame(width:246).buttonStyle(.plain).preferredColorScheme(.dark)
        }
    }
    private func option(_ name:String,_ active:Bool,color:Color? = nil,_ action:@escaping ()->Void) -> some View {
        Button(action:action) {
            HStack {
                if let color { RoundedRectangle(cornerRadius:3).fill(color).frame(width:10,height:10) }
                Text(name).lineLimit(1).truncationMode(.middle)
                Spacer()
                if active { Image(systemName:"checkmark") }
            }.padding(.horizontal,10).frame(height:32).background(active ? StudioTheme.active : .clear,in:RoundedRectangle(cornerRadius:5,style:.continuous)).contentShape(Rectangle())
        }.accessibilityAddTraits(active ? .isSelected : []).help(name)
    }
}

private struct CreditDetail: View {
    let row: CreditEntry
    private var title:String {
        if row.state == .queued { return "新视角生成 · 等待机位" }
        let price = row.price
        let name = price.task.info.name
        let detail = price.title == name || price.kind == .splat ? "" : " · " + price.title.replacingOccurrences(of:"Render · ",with:"")
        return name + detail + (price.format.map { " · " + $0.rawValue } ?? "")
    }
    var body: some View {
        DisclosureGroup {
            VStack(alignment:.leading,spacing:4) {
                if row.state != .queued {
                    Text(row.price.task.info.name + " · " + row.price.task.info.identifier)
                    Text(row.price.rateLabel + " · " + row.price.basis + " · " + String(row.price.quantity) + " " + row.price.task.info.unit)
                }
                Text("本地编号  " + row.id.uuidString)
                if let op = row.operation { Text("Atlas 任务  " + op) }
                if let previous = row.retryOf { Text("重试来源  " + previous.uuidString) }
                Text("操作组  " + row.group.uuidString)
            }.font(.caption).foregroundStyle(StudioTheme.text2).textSelection(.enabled)
                .frame(maxWidth:.infinity,alignment:.leading).padding(.vertical,6)
        } label: {
            HStack {
                Text(row.date,format:Date.VerbatimFormatStyle(format:"\(year: .defaultDigits)/\(month: .twoDigits)/\(day: .twoDigits) \(hour: .twoDigits(clock: .twentyFourHour, hourCycle: .zeroBased)):\(minute: .twoDigits):\(second: .twoDigits)",timeZone:.current,calendar:.current))
                    .monospacedDigit().frame(width:152,alignment:.leading)
                row.price.task.swatch
                Text((row.retryOf == nil ? "" : "重试 · ") + title).fixedSize(horizontal:false,vertical:true)
                Spacer()
                Text(row.state.rawValue).foregroundStyle(row.state == .success ? StudioTheme.text1 : StudioTheme.text2)
                Text(row.amount).font(.system(.callout,design:.monospaced)).frame(width:96,alignment:.trailing)
            }.padding(.vertical,5)
        }
    }
}

struct UsagePrices:View {
    var body:some View {
        VStack(alignment:.leading,spacing:12) {
            HStack {
                Text("计价说明（积分）").font(.system(size: 14, weight: .semibold))
                Spacer()
                Text("Atlas · 2026-12-07").font(.caption).foregroundStyle(StudioTheme.text2)
            }
            ScrollView {
                VStack(spacing:0) {
                    ForEach(UsageTask.allCases) { task in
                        let info = task.info
                        HStack(spacing:9) {
                            task.swatch
                            Text(info.name).frame(width:100,alignment:.leading)
                            Text(info.explanation).frame(maxWidth:.infinity,alignment:.leading)
                            Text(info.availability.rawValue).foregroundStyle(StudioTheme.text2).font(.caption)
                        }.frame(minHeight:34).help(info.identifier)
                        Divider()
                    }
                }
            }.frame(maxHeight:425)
            Text("每批从首帧重新计价。提示词增强只计独立请求。另存已有 PLY 或 SPZ 免费。")
                .foregroundStyle(StudioTheme.text2).fixedSize(horizontal:false,vertical:true)
            Text("Frameboy 仅供核对 Studio 账单。播放不足 5 秒或因服务器停止而结束时免费。")
                .foregroundStyle(StudioTheme.text2).fixedSize(horizontal:false,vertical:true)
        }.font(.callout).padding(18).frame(width:526).background(StudioTheme.popover).preferredColorScheme(.dark)
    }
}
