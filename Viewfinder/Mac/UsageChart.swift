import SwiftUI

extension UsageTask {
    var color:Color {
        StudioTheme.chart(info.tint)
    }
    var swatch:some View { RoundedRectangle(cornerRadius:3).fill(color).frame(width:10,height:10) }
}

extension UsageReport.Series {
    var color:Color { other ? StudioTheme.chartOther : tasks[0].color }
}

extension View {
    func usagePanel() -> some View {
        background(StudioTheme.pane2.opacity(0.5),in:RoundedRectangle(cornerRadius:8,style:.continuous))
            .clipShape(RoundedRectangle(cornerRadius:8,style:.continuous))
            .overlay { RoundedRectangle(cornerRadius:8,style:.continuous).strokeBorder(StudioTheme.border,lineWidth:0.5) }
    }
}

struct UsageChart: View {
    let report:UsageReport
    let calendar:Calendar
    let select:(Date) -> Void
    @State private var hover:Date?
    private var step:Int {
        let peak = report.days.map(\.total).max() ?? 0
        guard peak > 0 else { return 1 }
        let target = Double(peak) / 3
        let base = pow(10.0,floor(log10(target)))
        return max(1,Int(ceil(target / base) * base))
    }

    var body:some View {
        let unit = step
        VStack(alignment:.leading,spacing:18) {
            HStack(alignment:.top) {
                VStack(alignment:.leading,spacing:5) {
                    Text("消耗积分").foregroundStyle(StudioTheme.text2)
                    HStack(alignment:.firstTextBaseline,spacing:7) {
                        Text(report.total,format:.number).font(.system(size:30,weight:.regular,design:.monospaced))
                    }
                }
                Spacer()
                VStack(alignment:.trailing,spacing:6) {
                    Text("每日用量 · 按任务").foregroundStyle(StudioTheme.text2)
                    if let day = report.days.first(where:{ $0.id == hover }) {
                        Text("\(day.id.usageLabel(calendar)) · \(CreditPrice.digits(day.total))").monospacedDigit()
                    }
                }
            }
            GeometryReader { geo in
                let axis = max(34,CGFloat(String(unit * 3).count * 8 + 14))
                let width = geo.size.width - axis, height = geo.size.height - 24
                ZStack(alignment:.topLeading) {
                    ForEach(0..<4,id:\.self) { i in
                        HStack(spacing:8) {
                            Text(i == 0 || report.total > 0 ? String(i * unit) : "")
                                .frame(width:axis - 8,alignment:.trailing).monospacedDigit()
                            Rectangle().fill(StudioTheme.divider).frame(height:1)
                        }.frame(height:16).offset(y:height * CGFloat(3-i)/3 - 8)
                    }
                    ScrollView(.horizontal,showsIndicators:false) {
                        let stride = max(width/CGFloat(report.days.count),5)
                        let labelGap = max(1,Int(ceil(76/stride)))
                        LazyHStack(alignment:.top,spacing:0) {
                            ForEach(Array(report.days.enumerated()),id:\.element.id) { index,day in
                                bar(day,width:stride,height:height,unit:unit)
                                    .overlay(alignment:.bottomLeading) {
                                        if index % labelGap == 0 && (index == 0 || CGFloat(report.days.count-index)*stride >= 38) {
                                            Text(day.id.usageLabel(calendar)).fixedSize().allowsHitTesting(false)
                                        }
                                    }
                            }
                        }
                    }.frame(width:width,height:geo.size.height).offset(x:axis)
                    if let message = report.emptyMessage {
                        Text(message).font(.callout).padding(.horizontal,12).padding(.vertical,7)
                            .background(StudioTheme.pane,in:RoundedRectangle(cornerRadius:5,style:.continuous)).frame(width:width,height:height).offset(x:axis)
                    }
                }
            }.frame(height:218).font(.caption).foregroundStyle(StudioTheme.text2)
            if !report.series.isEmpty {
                LazyVGrid(columns:[GridItem(.adaptive(minimum:106),spacing:8,alignment:.leading)],alignment:.leading,spacing:8) {
                    ForEach(report.series) { item in
                        HStack(spacing:6) {
                            RoundedRectangle(cornerRadius:3).fill(item.color).frame(width:10,height:10)
                            Text(item.name).lineLimit(1)
                        }.help(item.tasks.map { $0.info.name }.joined(separator:"、"))
                    }
                }.font(.callout).foregroundStyle(StudioTheme.text2)
            }
        }.padding(22).usagePanel()
    }

    private func bar(_ day:UsageReport.Day,width:CGFloat,height:CGFloat,unit:Int) -> some View {
        let selected = report.selected == day.id
        let description = day.credits.sorted { $0.key.rawValue < $1.key.rawValue }.map { "\($0.key.info.name) \(CreditPrice.digits($0.value))" }.joined(separator:"，")
        return Button { select(day.id) } label: {
            VStack(spacing:0) {
                Spacer(minLength:0)
                ForEach(report.series.reversed()) { item in
                    let credits = item.value(day)
                    if credits > 0 {
                        Rectangle().fill(item.color).frame(height:height * CGFloat(credits) / CGFloat(3 * unit))
                    }
                }
            }.frame(width:min(54,width * 0.75),height:height)
                .clipShape(UnevenRoundedRectangle(topLeadingRadius:3,topTrailingRadius:3))
                .frame(width:width,height:height,alignment:.bottom)
                .background(selected ? StudioTheme.active : hover == day.id ? StudioTheme.hover : .clear)
                .contentShape(Rectangle())
        }.buttonStyle(.plain).onHover { inside in
            if inside { hover = day.id } else if hover == day.id { hover = nil }
        }.help(day.id.usageLabel(calendar,year:true) + " · \(CreditPrice.digits(day.total))\n" + description)
            .accessibilityLabel(day.id.usageLabel(calendar,year:true) + "，\(CreditPrice.digits(day.total))，" + description)
            .accessibilityAddTraits(selected ? .isSelected : [])
            .frame(height:height + 24,alignment:.top)
    }
}
