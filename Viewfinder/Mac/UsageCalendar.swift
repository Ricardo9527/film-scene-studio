import SwiftUI

extension Date {
    func usageLabel(_ calendar:Calendar, year:Bool = false) -> String {
        let c = calendar.dateComponents([.year,.month,.day],from:self)
        return (year ? "\(c.year!)/" : "") + "\(c.month!)/\(c.day!)"
    }
}

struct UsageCalendar: View {
    @Binding var filter: UsageFilter
    let calendar:Calendar
    let now:Date
    let compact:Bool
    @Environment(\.dismiss) private var dismiss
    @State private var anchor:Date?
    @State private var page:Date?
    private var range:ClosedRange<Date> { filter.range(now:now,calendar:calendar) }
    private var today:Date { calendar.startOfDay(for:now) }
    private var last:Date { page ?? calendar.dateInterval(of:.month,for:range.upperBound)!.start }
    private func shift(_ n:Int) -> Date { calendar.date(byAdding:.month,value:n,to:last)! }

    var body:some View {
        HStack(spacing:0) {
            VStack(alignment:.leading,spacing:3) {
                ForEach(UsagePreset.allCases) { item in
                    Button { filter.select(item); dismiss() } label: {
                        Text(item.rawValue).padding(.horizontal,12).frame(width:106,height:31,alignment:.leading)
                            .background(filter.preset == item && anchor == nil ? StudioTheme.active : Color.clear,in:RoundedRectangle(cornerRadius:5,style:.continuous))
                            .contentShape(Rectangle())
                    }
                }
                Spacer(minLength:0)
            }.padding(9)
            Divider()
            VStack(spacing:10) {
                HStack(alignment:.top,spacing:18) {
                    if !compact { month(shift(-1)) }
                    month(last)
                }.overlay(alignment:.top) {
                    HStack {
                        Button { page = shift(-1) } label: { Image(systemName:"chevron.left").frame(width:28,height:28) }.accessibilityLabel("上个月")
                        Spacer()
                        Button { page = shift(1) } label: { Image(systemName:"chevron.right").frame(width:28,height:28) }
                            .disabled(shift(1) > today).accessibilityLabel("下个月")
                    }
                }.padding(.horizontal,12).padding(.top,10)
                Divider()
                VStack(alignment:.leading,spacing:4) {
                    if let anchor {
                        Text("已选 " + anchor.usageLabel(calendar,year:true) + " · 请选择结束日期")
                    } else {
                        let count = (calendar.dateComponents([.day],from:range.lowerBound,to:range.upperBound).day ?? 0) + 1
                        Text("\(range.lowerBound.usageLabel(calendar,year:true)) – \(range.upperBound.usageLabel(calendar,year:true)) · \(count) 天")
                    }
                    Text(verbatim:calendar.timeZone.identifier)
                        .foregroundStyle(StudioTheme.text2).font(.caption).lineLimit(2)
                }.frame(maxWidth:.infinity,alignment:.leading).padding(.horizontal,14).padding(.bottom,12)
            }.frame(width:compact ? 262 : 518)
        }.fixedSize().buttonStyle(.plain).background(StudioTheme.popover)
            .preferredColorScheme(.dark)
    }

    private func month(_ first:Date) -> some View {
        let offset = calendar.component(.weekday,from:first) - 1
        let count = calendar.range(of:.day,in:.month,for:first)!.count
        return VStack(spacing:4) {
            Text("\(String(calendar.component(.year,from:first))) 年 \(calendar.component(.month,from:first)) 月")
                .fontWeight(.medium).frame(height:28)
            HStack(spacing:0) {
                ForEach(["日","一","二","三","四","五","六"],id:\.self) { Text($0).frame(width:34,height:24) }
            }.foregroundStyle(StudioTheme.text2).font(.caption)
            ForEach(0..<6,id:\.self) { week in
                HStack(spacing:0) {
                    ForEach(0..<7,id:\.self) { index in
                        let n = week * 7 + index - offset
                        if n >= 0 && n < count { cell(calendar.date(byAdding:.day,value:n,to:first)!) }
                        else { Color.clear.frame(width:34,height:30) }
                    }
                }
            }
        }
    }

    private func cell(_ date:Date) -> some View {
        let endpoint = anchor.map { date == $0 } ?? (date == range.lowerBound || date == range.upperBound)
        let inside = anchor == nil && range.contains(date)
        let parts = calendar.dateComponents([.weekday,.day],from:date)
        let left:CGFloat = date == range.lowerBound || parts.weekday == 1 || parts.day == 1 ? 15 : 0
        let right:CGFloat = date == range.upperBound || parts.weekday == 7 ||
            parts.day == calendar.range(of:.day,in:.month,for:date)?.count ? 15 : 0
        return Button {
            filter.selectDate(date,anchor:&anchor,now:now,calendar:calendar)
            if anchor == nil { dismiss() }
        } label: {
            Text("\(calendar.component(.day,from:date))").font(.system(size:12,design:.monospaced))
                .foregroundStyle(endpoint ? StudioTheme.goText : StudioTheme.text1).frame(width:34,height:30)
                .background { if endpoint { Circle().fill(StudioTheme.select) } }
                .background {
                    if inside {
                        UnevenRoundedRectangle(topLeadingRadius:left,bottomLeadingRadius:left,bottomTrailingRadius:right,topTrailingRadius:right)
                            .fill(StudioTheme.active)
                    }
                }.contentShape(Rectangle())
        }.disabled(date > today).accessibilityLabel(date.usageLabel(calendar,year:true))
            .accessibilityAddTraits(inside || endpoint ? .isSelected : [])
    }
}
