import SwiftUI
import Security

@MainActor
enum SeedreamSettings {
    private static let storage="FilmScene.seedream.sites.v1"
    private static let service="local.atlas.filmscene.studio.seedream"
    static var sites:[SeedreamSite] {
        guard let bytes=UserDefaults.standard.data(forKey:storage) else{return []}
        return (try? JSONDecoder().decode([SeedreamSite].self,from:bytes)) ?? []
    }
    private static func persist(_ list:[SeedreamSite])throws {
        UserDefaults.standard.set(try JSONEncoder().encode(list),forKey:storage)
    }
    private static func query(_ site:SeedreamSite)->[String:Any]{
        [kSecClass as String:kSecClassGenericPassword,kSecAttrService as String:service,
         kSecAttrAccount as String:site.id.uuidString]
    }
    private static func read(_ site:SeedreamSite)throws->String {
        var search=query(site),result:CFTypeRef?
        search[kSecReturnData as String]=true
        guard SecItemCopyMatching(search as CFDictionary,&result)==errSecSuccess,
              let data=result as? Data,let key=String(data:data,encoding:.utf8),!key.isEmpty else{
            throw SeedreamError("无法读取此站点密钥，请在 Seedream 设置中重新填写。")
        }
        return key
    }
    private static func write(_ key:String,to site:SeedreamSite)throws {
        let q=query(site),fields=[kSecValueData as String:Data(key.utf8)]
        var status=SecItemUpdate(q as CFDictionary,fields as CFDictionary)
        if status==errSecItemNotFound{
            status=SecItemAdd(q.merging(fields){_,new in new} as CFDictionary,nil)
        }
        guard status==errSecSuccess else{throw SeedreamError("无法将密钥存入系统钥匙串。")}
    }
    static var info:[String:String]{sites.first?.publicInfo ?? [:]}
    static func save(_ input:SeedreamSite,secret:String)throws->SeedreamSite {
        var site=input
        let clean:(String)->String={$0.trimmingCharacters(in:.whitespacesAndNewlines)}
        site.name=clean(site.name);site.model=clean(site.model);site.endpoint=clean(site.endpoint)
        site.uploadEndpoint=site.wire == .uploads ? clean(site.uploadEndpoint):""
        site.pollEndpoint=clean(site.pollEndpoint)
        try site.validate()
        let list=sites,prior=list.first{$0.id==site.id},key=clean(secret)
        guard !key.isEmpty || (prior?.endpoint==site.endpoint && prior?.uploadEndpoint==site.uploadEndpoint && prior?.pollEndpoint==site.pollEndpoint)
        else{throw SeedreamError("新增或更改服务地址时请填写密钥。")}
        guard !list.contains(where:{$0.id != site.id && $0.name==site.name}) else{throw SeedreamError("这个站点名称已使用。")}
        if !key.isEmpty {
            guard key.rangeOfCharacter(from:.newlines)==nil else{throw SeedreamError("密钥不能包含换行。")}
            try write(key,to:site)
        }
        if prior != site || !key.isEmpty{site.revision=UUID()}
        try persist([site]+list.filter{$0.id != site.id})
        return site
    }
    static func remove(_ site:SeedreamSite)throws {
        let code=SecItemDelete(query(site) as CFDictionary)
        guard code==errSecSuccess || code==errSecItemNotFound else{throw SeedreamError("无法删除此站点密钥。")}
        try persist(sites.filter{$0.id != site.id})
    }
    static func generate(_ batch:SeedreamRequest,progress:@escaping @MainActor @Sendable (String) async -> Void)async throws->Data{
        try batch.validate()
        guard let site=sites.first,site.revision.uuidString==batch.revision else{throw SeedreamError("站点发生变化，请重新选择并确认。")}
        try site.validate()
        let service=SeedreamService(site:site,key:try read(site),send:{try await SeedreamService.network($0)},progress:progress)
        return try JSONEncoder().encode(try await service.run(batch))
    }
}

struct SeedreamProfilePane:View {
    @State private var list=[SeedreamSite]()
    @State private var site=SeedreamSite()
    @State private var key=""
    @State private var feedback=""
    @State private var deleting=false
    private var saved:Bool {list.contains{$0.id==site.id}}
    private var testing:Bool {CommandLine.arguments.contains("--verify-studio") || CommandLine.arguments.contains("--verify-unified")}
    private func refresh(){
        list=testing ? [] : SeedreamSettings.sites
        site=list.first ?? SeedreamSite()
        key=""
    }
    private func field<Content:View>(_ title:String,@ViewBuilder _ make:()->Content)->some View{
        HStack(spacing:8){
            Text(title).frame(width:74,alignment:.leading).foregroundStyle(StudioTheme.text2)
            make().frame(maxWidth:.infinity)
        }
    }
    var body:some View {
        VStack(alignment:.leading,spacing:12){
            HStack{
                Text("整场换景").fontWeight(.medium)
                Spacer()
                if !list.isEmpty{
                    Menu(saved ? site.name:"新站点"){
                        ForEach(list){p in Button(p.name){site=p;key="";feedback=""}}
                    }.frame(maxWidth:175)
                    Button("添加站点"){site=SeedreamSite();key="";feedback=""}
                }
            }
            VStack(spacing:9){
                field("站点名称"){TextField("自定义名称",text:$site.name)}
                field("生成地址"){TextField("https://站点/v1/images/generations",text:$site.endpoint)}
                field("模型 ID"){TextField("站点提供的模型名称",text:$site.model)}
                field("接口格式"){
                    Picker("",selection:$site.wire){
                        ForEach(SeedreamSite.Wire.allCases,id:\.self){wire in Text(wire.title).tag(wire)}
                    }.labelsHidden()
                }
                if site.wire == .uploads {
                    field("上传地址"){TextField("https://站点/v1/uploads/images",text:$site.uploadEndpoint)}
                }
                field("查询地址"){TextField("可选，默认在生成地址后追加任务 ID",text:$site.pollEndpoint)}
                field("API Key"){SecureField(saved ? "地址未改时可留空沿用":"保存在本机钥匙串",text:$key)}
            }.padding(13).background(StudioTheme.pane2,in:RoundedRectangle(cornerRadius:9))
            Text("使用完整 HTTPS 地址和 Bearer 密钥。上传、查询需与生成地址同源。站点单独计费，保存设置不会生成图片。")
                .font(.system(size:12)).foregroundStyle(StudioTheme.text2).fixedSize(horizontal:false,vertical:true)
            HStack{
                if saved{Button("移除…",role:.destructive){deleting=true}}
                Spacer()
                Button("保存并使用"){
                    do{
                        _=try SeedreamSettings.save(site,secret:key)
                        refresh();feedback="已使用「"+site.name+"」"
                    }catch{feedback=error.localizedDescription}
                }.disabled(testing)
            }
            if !feedback.isEmpty{Text(feedback).font(.system(size:12)).textSelection(.enabled)}
        }.onAppear{refresh()}.onDisappear{key=""}
        .confirmationDialog("移除此站点及钥匙串中的密钥？",isPresented:$deleting){
            Button("移除",role:.destructive){
                do{try SeedreamSettings.remove(site);refresh();feedback="已移除站点"}
                catch{feedback=error.localizedDescription}
            }
        }
    }
}
