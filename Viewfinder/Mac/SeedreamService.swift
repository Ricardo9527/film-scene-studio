import Foundation
import ImageIO


struct SeedreamError: LocalizedError {
    let errorDescription: String?
    init(_ text:String){errorDescription=text}
}
struct SeedreamSite: Codable, Identifiable, Equatable, Sendable {
    enum Wire: String, Codable, CaseIterable, Sendable {
        case inline, uploads
        var title:String {self == .inline ? "直接传图 · image" : "先上传 · image_urls"}
    }
    var id=UUID()
    var name=""
    var endpoint=""
    var model="doubao-seedream-5-5"
    var wire=Wire.uploads
    var uploadEndpoint=""
    var pollEndpoint=""
    var revision=UUID()
    static func secure(_ value:String)throws->URL {
        guard let parsed=URLComponents(string:value),parsed.scheme?.lowercased()=="https",
              let host=parsed.host,!host.isEmpty,parsed.user==nil,parsed.password==nil,
              parsed.fragment==nil,let url=parsed.url else{throw SeedreamError("请输入完整 HTTPS 地址，勿在地址中填写密钥。")}
        return url
    }
    func url(_ value:String)throws->URL{
        let dest=try Self.secure(value),base=try Self.secure(endpoint)
        guard dest.host?.lowercased()==base.host?.lowercased(),(dest.port ?? 443)==(base.port ?? 443),
              dest.query==nil,base.query==nil else{throw SeedreamError("上传和查询必须与生成地址同源，地址中不能包含查询参数。")}
        return dest
    }
    func validate()throws {
        guard !name.trimmingCharacters(in:.whitespacesAndNewlines).isEmpty,
              !model.trimmingCharacters(in:.whitespacesAndNewlines).isEmpty else{throw SeedreamError("请填写站点名称和模型 ID。")}
        _=try url(endpoint)
        if wire == .uploads {_=try url(uploadEndpoint)}
        if !pollEndpoint.isEmpty{_=try url(pollEndpoint)}
    }
    var publicInfo:[String:String]{["name":name,"model":model,"revision":revision.uuidString,"endpoint":endpoint,"wire":wire.rawValue]}
}
struct SeedreamRequest:Codable, Sendable {
    let phase,revision,prompt,resolution:String
    let inputs:[String:String]
    let jobs:[Job]
    var approval:String?=nil
    struct Job:Codable, Sendable {
        let camera:String
        let refs:[String]
        let width,height:Int
        let resume:String?
    }
    func validate()throws{
        guard ["A","B","local"].contains(phase),["1K","2K","3K","4K"].contains(resolution),
              !prompt.trimmingCharacters(in:.whitespacesAndNewlines).isEmpty,!jobs.isEmpty else{throw SeedreamError("缺少生成说明或待生成机位。")}
        var labels=Set<String>()
        for j in jobs {
            guard !j.camera.isEmpty,j.camera.allSatisfy({$0.isNumber}),(phase=="A" || labels.insert(j.camera).inserted),
                  (phase=="local" ? j.refs.count>=3 : j.refs.count==(phase=="A" ? 2:3)),j.refs.allSatisfy({inputs[$0] != nil}),
                  j.width>0,j.height>0,j.width<=Int(Int32.max),j.height<=Int(Int32.max) else{throw SeedreamError("机位编号、画幅或参考图有误。")}
            if phase=="local" {
                let refs=j.refs.dropLast(2)
                guard jobs.count==1, Set(j.refs).count==j.refs.count,
                      j.refs.suffix(2).elementsEqual(["depth"+j.camera,"rgb"+j.camera]),
                      refs.allSatisfy({key in
                          let id=key.dropFirst(3)
                          return key.hasPrefix("ref") && !id.isEmpty && id.allSatisfy({$0.isNumber}) && id != j.camera
                      }) else { throw SeedreamError("局部重做的参考机位或目标图不正确。") }
            }
            if phase=="A" && j.camera != jobs[0].camera{throw SeedreamError("主图候选必须属于同一机位。")}
        }
        guard Set(inputs.keys)==Set(jobs.flatMap{$0.refs}) else{throw SeedreamError("检测到额外素材，已停止上传。")}
    }
}
final class SeedreamNoRedirect:NSObject,URLSessionTaskDelegate {
    func urlSession(_ session:URLSession,task:URLSessionTask,willPerformHTTPRedirection response:HTTPURLResponse,
                    newRequest request:URLRequest, completionHandler:@escaping (URLRequest?)->Void){ completionHandler(nil) }
}
struct SeedreamService:Sendable {
    typealias Transport = @Sendable (URLRequest) async throws -> Data
    let site:SeedreamSite
    let key:String
    let send:Transport
    var progress: @MainActor @Sendable (String) async -> Void = {_ in}
    static let session:URLSession = {
        let c=URLSessionConfiguration.ephemeral
        c.httpShouldSetCookies=false;c.urlCache=nil;c.urlCredentialStorage=nil
        return URLSession(configuration:c,delegate:SeedreamNoRedirect(),delegateQueue:nil)
    }()
    static func network(_ r:URLRequest)async throws->Data{
        let (bytes,reply)=try await session.data(for:r)
        guard let h=reply as? HTTPURLResponse,(200..<300).contains(h.statusCode) else{
            throw SeedreamError("服务返回 HTTP \((reply as? HTTPURLResponse)?.statusCode ?? 0)。请先核对站点任务记录。")
        }
        return bytes
    }
    struct Result:Codable,Sendable {
        let camera:String
        var bytes:String?
        var mime:String?
        var task:String?
        var error:String?
        var retryable=false
    }
    private func request(_ url:URL,body:Data?=nil,type:String="application/json")async throws->[String:Any]{
        var req=URLRequest(url:url)
        req.setValue("Bearer "+key,forHTTPHeaderField:"Authorization")
        if let body{req.httpMethod="POST";req.httpBody=body;req.setValue(type,forHTTPHeaderField:"Content-Type")}
        let data=try await send(req)
        guard let json=try JSONSerialization.jsonObject(with:data) as? [String:Any] else{throw SeedreamError("响应格式不正确。")}
        return json
    }
    private func photo(_ data:Data)throws->String{
        guard let source=CGImageSourceCreateWithData(data as CFData,nil),let tag=CGImageSourceGetType(source),
              CGImageSourceGetCount(source)==1,let mime=["public.jpeg":"image/jpeg","public.png":"image/png","org.webmproject.webp":"image/webp"][tag as String] else{throw SeedreamError("图片格式无效。")}
        return mime
    }
    private func reference(_ raw:String)async throws->String{
        guard let bytes=Data(base64Encoded:raw) else{throw SeedreamError("无法读取参考图。")}
        let type=try photo(bytes)
        if site.wire == .inline{return "data:"+type+";base64,"+raw}
        let boundary="fs-"+UUID().uuidString
        let ext=type=="image/jpeg" ? "jpg" : String(type.dropFirst(6))
        var form=Data("--\(boundary)\r\nContent-Disposition: form-data; name=\"file\"; filename=\"reference.\(ext)\"\r\nContent-Type: \(type)\r\n\r\n".utf8)
        form.append(bytes);form.append(Data("\r\n--\(boundary)--\r\n".utf8))
        let reply=try await request(site.url(site.uploadEndpoint),body:form,type:"multipart/form-data; boundary="+boundary)
        guard let url=(reply["data"] as? [String:Any])?["url"] as? String ?? reply["url"] as? String else{throw SeedreamError("上传未返回图片地址。")}
        return try SeedreamSite.secure(url).absoluteString
    }
    func run(_ batch:SeedreamRequest)async throws->[Result]{
        try site.validate();try batch.validate()
        guard batch.revision==site.revision.uuidString,!key.isEmpty else{throw SeedreamError("站点配置已变更，请重新确认。")}
        if batch.phase=="local", let host=URL(string:site.endpoint)?.host?.lowercased(),
           (host=="toapis.com" || host.hasSuffix(".toapis.com")),batch.jobs[0].refs.count>10 {
            throw SeedreamError("此站点最多接收 10 张图片。请保留至多 8 张参考，另需目标深度和原片。")
        }
        var images=[String:String]()
        let needed=Set(batch.jobs.filter{$0.resume==nil}.flatMap{$0.refs})
        for id in needed {
            guard let s=batch.inputs[id],let d=Data(base64Encoded:s) else{throw SeedreamError("参考图不完整。")}
            _=try photo(d)
        }
        if !needed.isEmpty && site.wire == .uploads {await progress("正在上传参考图片到"+site.name+"…")}
        try await withThrowingTaskGroup(of:(String,String).self){ group in
            for id in needed {group.addTask{(id,try await reference(batch.inputs[id]!))}}
            for try await (id,url) in group{images[id]=url}
        }
        await progress(needed.isEmpty ? "正在查询原任务…":"正在向"+site.name+"提交生成请求…")
        let refs=images
        return await withTaskGroup(of:(Int,Result).self){group in
            for (i,j) in batch.jobs.enumerated(){group.addTask{(i,await render(j,batch:batch,images:refs))}}
            var ordered=[(Int,Result)]()
            for await pair in group{
                ordered.append(pair)
                if ordered.count<batch.jobs.count{await progress("已处理 \(ordered.count) / \(batch.jobs.count) 张，等待其余结果…")}
            }
            return ordered.sorted{$0.0<$1.0}.map{$0.1}
        }
    }
    private func render(_ j:SeedreamRequest.Job,batch:SeedreamRequest,images:[String:String])async->Result{
        var result=Result(camera:j.camera,task:j.resume)
        do{
            let base=try site.url(site.endpoint)
            let poll=try site.url(site.pollEndpoint.isEmpty ? site.endpoint:site.pollEndpoint)
            var reply=[String:Any]()
            if j.resume==nil{
                func gcd(_ a:Int,_ b:Int)->Int{b==0 ? a : gcd(b,a%b)}
                let d=gcd(j.width,j.height)
                var body:[String:Any]=["model":site.model,"prompt":batch.prompt]
                let ordered=j.refs.compactMap{images[$0]}
                if site.wire == .uploads {
                    body["image_urls"]=ordered;body["size"]="\(j.width/d):\(j.height/d)"
                    body["n"]=1;body["resolution"]=batch.resolution.lowercased();body["quality"]="high";body["output_format"]="png"
                }else{
                    body["image"]=ordered
                    let scale=sqrt(pow(Double(batch.resolution.dropLast())!*1024,2)/Double(j.width*j.height))
                    let w=Int((Double(j.width)*scale/8).rounded())*8,h=Int((Double(j.height)*scale/8).rounded())*8
                    body["size"]="\(w)x\(h)";body["response_format"]="url"
                }
                reply=try await request(base,body:JSONSerialization.data(withJSONObject:body))
                result.task=(reply["task_id"] ?? reply["id"]) as? String
            }
            while true{
                try Task.checkCancellation()
                let status=(reply["status"] as? String ?? "").lowercased()
                if ["error","failed","cancelled","canceled","rejected"].contains(status) || reply["error"] is [String:Any] {
                    result.task=nil;result.retryable=true;throw SeedreamError("服务报告失败，重新生成可能计费。")
                }
                let obj=reply["result"] as? [String:Any] ?? reply
                if let row=(obj["data"] as? [[String:Any]])?.first{
                    await progress("正在下载机位 "+j.camera+" 的结果…")
                    let data:Data
                    if let raw=row["b64_json"] as? String,let b=Data(base64Encoded:raw){data=b}
                    else if let link=(row["url"] ?? row["image_url"]) as? String{
                        // Download without Authorization, even from a signed CDN.
                        data=try await send(URLRequest(url:SeedreamSite.secure(link)))
                    }else{throw SeedreamError("结果中没有可读取的图片。")}
                    result.mime=try photo(data)
                    result.bytes=data.base64EncodedString()
                    return result
                }
                guard let task=result.task,task.range(of:"^[A-Za-z0-9_-]+$",options:.regularExpression) != nil,
                      !["completed","succeeded","success"].contains(status) else{throw SeedreamError("缺少结果。请先核对服务商后台。")}
                if !reply.isEmpty{
                    await progress(site.name+" 已接单，等待生成结果…")
                    try await Task.sleep(for:.seconds(2))
                }
                reply=try await request(poll.appendingPathComponent(task))
            }
        }catch{
            result.error=(error as? SeedreamError)?.errorDescription ?? "连接中断，请先核对站点任务，避免重复扣费。"
        }
        return result
    }
}
