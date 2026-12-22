import AppKit
import SwiftUI

// The project folder and API credentials remain native. Only these typed
// rendering and workflow options cross into the live editor.
struct StudioOptions: Codable, Equatable {
    var autoSave = true
    var autoBackup = true
    var unit = "metric"
    var reduce = false
    var previews = true
    var hoverFill = true
    var fillAmount = 0.12
    var hoverOutline = true
    var through = true
    var orbitOutline = "auto"
    var invertMouse = false
    var invertTouch = false
    var retina = true
    var curveDetail = 1.0
    var pipRenderScale = 1.0
    var alphaCutouts = true
    var batchCountdown = true
    var videoCountdown = true
    var splatCountdown = true

    var dictionary: [String:Any] {
        guard let raw=try? JSONEncoder().encode(self),
              let object=try? JSONSerialization.jsonObject(with:raw) as? [String:Any] else {return [:]}
        return object
    }
}

@MainActor
final class StudioPreferences: ObservableObject {
    enum Pane: String, CaseIterable {
        case general="通用", viewport="视口与操作", performance="性能", generation="生成", atlas="Atlas API", seedream="Seedream 5.5"
        var icon:String {
            switch self {
            case .general: return "gearshape"
            case .viewport: return "viewfinder"
            case .performance: return "speedometer"
            case .generation: return "camera"
            case .atlas: return "key.horizontal"
            case .seedream:return "photo.on.rectangle.angled"
            }
        }
    }
    private static let key="studio.options.v1"
    private let defaults:UserDefaults
    @Published var pane:Pane = .general
    @Published var options:StudioOptions {
        didSet {
            guard oldValue != options else {return}
            defaults.set(options.dictionary,forKey:Self.key)
            onChange?(options)
        }
    }
    var onChange:((StudioOptions)->Void)?
    init(defaults:UserDefaults = .standard) {
        self.defaults=defaults
        let base=StudioOptions()
        let merged=base.dictionary.merging(defaults.dictionary(forKey:Self.key) ?? [:]){_,stored in stored}
        if let data=try? JSONSerialization.data(withJSONObject:merged),
           let decoded=try? JSONDecoder().decode(StudioOptions.self,from:data) {
            options=decoded
        } else {options=base}
    }
}

struct StudioSettingsView: View {
    @ObservedObject var prefs:StudioPreferences
    @ObservedObject var store:AppStore
    @State private var issue:String?
    @State private var confirmReset=false

    var body:some View {
        HStack(spacing:0) {
            VStack(alignment:.leading,spacing:3) {
                ForEach(StudioPreferences.Pane.allCases,id:\.self){pane in
                    Button {
                        prefs.pane=pane
                    } label: {
                        HStack(spacing:9) {
                            Image(systemName:pane.icon).font(.system(size:14)).frame(width:19)
                            Text(pane.rawValue).lineLimit(1).minimumScaleFactor(0.82)
                            Spacer(minLength:2)
                        }.padding(.horizontal,10).frame(height:34)
                        .foregroundStyle(prefs.pane==pane ? StudioTheme.text1 : StudioTheme.text2)
                        .background(prefs.pane==pane ? StudioTheme.active : .clear,in:RoundedRectangle(cornerRadius:7))
                        .contentShape(Rectangle())
                    }.buttonStyle(.plain).accessibilityAddTraits(prefs.pane==pane ? .isSelected:[])
                    .accessibilityIdentifier("studio.preferences."+pane.rawValue)
                }
                Spacer()
                Button("恢复默认设置…"){confirmReset=true}
                    .buttonStyle(.plain).foregroundStyle(StudioTheme.text2).font(.system(size:12)).padding(10)
                    .confirmationDialog("恢复工作区的默认设置？",isPresented:$confirmReset){
                        Button("恢复默认设置"){prefs.options=StudioOptions()}
                        Button("取消",role:.cancel){}
                    } message:{Text("保留工程、默认保存位置、站点和密钥。")}
            }.padding(.horizontal,10).padding(.vertical,16)
             .frame(width:155).background(StudioTheme.footer)
            Divider()
            VStack(alignment:.leading,spacing:0) {
                Text(prefs.pane.rawValue).font(.system(size:18,weight:.semibold))
                    .padding(.horizontal,22).padding(.top,20)
                ScrollView {
                    if prefs.pane == .atlas {
                        AtlasAPISettingsTab(store:store)
                    } else {
                        VStack(alignment:.leading,spacing:18) {
                            switch prefs.pane {
                            case .general:general
                            case .viewport:viewport
                            case .performance:performance
                            case .generation:generation
                            case .atlas:EmptyView()
                            case .seedream:SeedreamProfilePane()
                            }
                        }.padding(.horizontal,22).padding(.vertical,16)
                    }
                }.id(prefs.pane)
            }.frame(width:518,alignment:.topLeading)
        }.font(.system(size:13)).frame(width:674,height:478)
        .foregroundStyle(StudioTheme.text1).background(StudioTheme.pane)
        .preferredColorScheme(.dark)
    }

    private func section<Content:View>(_ title:String,@ViewBuilder rows:()->Content)->some View {
        VStack(alignment:.leading,spacing:7) {
            Text(title).font(.system(size:12,weight:.semibold)).foregroundStyle(StudioTheme.text2)
            VStack(spacing:0){rows()}
                .frame(maxWidth:.infinity)
                .background(StudioTheme.pane2,in:RoundedRectangle(cornerRadius:9))
                .overlay(RoundedRectangle(cornerRadius:9).stroke(StudioTheme.divider,lineWidth:0.5))
        }
    }
    private func line<Control:View>(_ label:String,_ hint:String?=nil,@ViewBuilder control:()->Control)->some View {
        HStack(spacing:12) {
            VStack(alignment:.leading,spacing:3) {
                Text(label)
                if let hint {Text(hint).font(.system(size:11.5)).foregroundStyle(StudioTheme.text2).fixedSize(horizontal:false,vertical:true)}
            }
            Spacer(minLength:4)
            control()
        }.frame(minHeight:24).padding(.horizontal,13).padding(.vertical,7)
    }
    private func toggle(_ label:String,_ binding:Binding<Bool>,_ hint:String?=nil)->some View {
        line(label,hint) {
            Toggle(label,isOn:binding).labelsHidden().toggleStyle(.switch)
                .controlSize(.small).tint(StudioTheme.switchOn).accessibilityLabel(label)
        }
    }
    private var divider:some View {Divider().padding(.horizontal,13)}
    private func changeFolder(_ url:URL?){
        do{try store.setProjectDirectory(url);issue=nil}
        catch{issue=error.localizedDescription}
    }
    private var general:some View {
        Group {
            section("默认工程位置"){
                DirectoryRow(directory:store.projectDirectory,title:"选择默认工程位置"){changeFolder($0)}
                HStack {
                    Button("在访达中显示"){
                        do {
                            try FileManager.default.createDirectory(at:store.projectDirectory,withIntermediateDirectories:true)
                            if !NSWorkspace.shared.open(store.projectDirectory){issue="无法打开工程目录。"}
                        } catch {issue=error.localizedDescription}
                    }
                    Spacer()
                    Button("恢复默认位置"){changeFolder(nil)}.disabled(store.projectDirectory==store.defaultProjectDirectory)
                }.controlSize(.small).padding(10)
            }
            if let issue {Text(issue).font(.caption).foregroundStyle(StudioTheme.warning)}
            section("工程"){
                toggle("自动保存",$prefs.options.autoSave,"编辑后自动写入工程。关闭后可按 ⌘S 保存。")
                divider
                toggle("自动备份",$prefs.options.autoBackup,"每 10 分钟备份有变化的工程，保留最近 6 份和近 7 天的每日备份。双击备份可恢复为副本。")
            }
            section("界面"){
                line("距离单位"){
                    Picker("距离单位",selection:$prefs.options.unit){
                        Text("公制").tag("metric");Text("英制").tag("imperial")
                    }.labelsHidden().pickerStyle(.segmented).frame(width:150)
                }
                divider
                toggle("减弱动态效果",$prefs.options.reduce)
                divider
                toggle("显示操作提示",$prefs.options.previews)
            }
        }
    }
    private var viewport:some View {
        Group {
            section("选择与轮廓"){
                toggle("悬停填充",$prefs.options.hoverFill)
                divider
                line("填充强度"){
                    Slider(value:$prefs.options.fillAmount,in:0...2,step:0.01)
                        .accessibilityLabel("填充强度").frame(width:166)
                    Text("\(Int((prefs.options.fillAmount*100).rounded()))%").monospacedDigit().frame(width:46,alignment:.trailing)
                }.disabled(!prefs.options.hoverFill)
                divider
                toggle("悬停轮廓",$prefs.options.hoverOutline)
                divider
                toggle("穿透物体显示轮廓",$prefs.options.through)
                divider
                line("旋转视角时显示轮廓"){
                    Picker("旋转视角时显示轮廓",selection:$prefs.options.orbitOutline){
                        Text("自动").tag("auto");Text("开启").tag("on");Text("关闭").tag("off")
                    }.labelsHidden().pickerStyle(.segmented).frame(width:177)
                }
                divider
                toggle("纹理镂空",$prefs.options.alphaCutouts,"新导入的 GLB 使用首张内嵌透明贴图。")
            }
            section("视角方向"){
                toggle("反转鼠标视角",$prefs.options.invertMouse)
                divider
                toggle("反转触控板和触摸视角",$prefs.options.invertTouch)
            }
        }
    }
    private var performance:some View {
        Group {
            section("视口绘制"){
                toggle("高密度显示",$prefs.options.retina,"使用显示器的原生像素倍率绘制视口。")
                divider
                line("曲线细节","调整圆角、拱门和穹顶等曲面的平滑度。"){
                    Picker("曲线细节",selection:$prefs.options.curveDetail){
                        ForEach(2...8,id:\.self){n in Text("\(n*25)%").tag(Double(n)/4)}
                    }.labelsHidden().frame(width:114)
                }
                divider
                line("相机小窗分辨率","仅调整预览小窗的清晰度。"){
                    Picker("相机小窗分辨率",selection:$prefs.options.pipRenderScale){
                        Text("50%").tag(0.5);Text("75%").tag(0.75);Text("100%").tag(1.0)
                    }.labelsHidden().pickerStyle(.segmented).frame(width:177)
                }
            }
        }
    }
    private var generation:some View {
        Group {
            section("提交前倒计时"){
                toggle("批量拍摄",$prefs.options.batchCountdown)
                divider
                toggle("视频渲染",$prefs.options.videoCountdown)
                divider
                toggle("高斯重建",$prefs.options.splatCountdown)
            }
            Text("开启后有 5 秒可以取消，或选择立即提交。单张拍摄始终立即提交。")
                .font(.system(size:12)).foregroundStyle(StudioTheme.text2).fixedSize(horizontal:false,vertical:true)
        }
    }
}
