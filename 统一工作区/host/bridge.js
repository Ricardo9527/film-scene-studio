import {retryAtlasReleases} from '../work/atlas-operation.js'
import {projectSignature,automaticSaving} from './document-save.js'
import {configureStudio} from './preferences.js'
import {installStart} from './start.js'
import {base64,toBytes,imageOf,refFor,makeStore} from '../work/resources.js'
import {copy,prepare} from '../work/core.js'
import {meshBatch} from '../work/modelGeometry.js'
import {importNative} from '../work/unifiedInput.js'
// The same workspace runs inside WKWebView and the isolated Electron renderer.
const call=(op,body={})=>window.filmWindows
 ?window.filmWindows.workspace({op,...body})
 :window.webkit.messageHandlers.workspace.postMessage({op,...body})
// Bind file tokens to live objects, never to an ID read from an archive.
const bindings=new WeakMap(),baselines=new WeakMap(),views=new WeakMap()
let writing=0,submitting=0,queue=Promise.resolve()
function serialize(write){
 writing++
 const result=queue.then(write).finally(()=>{writing--})
 queue=result.catch(()=>false)
 return result
}
// A project switch records display-only defaults on the outgoing scene.
const previewSignature=p=>JSON.stringify({...p,scenes:Object.values(p.scenes).map(({cameraUI,pip,layer,hideStart,...scene})=>scene)})
if(typeof crypto.randomUUID!=='function'){
 crypto.randomUUID=()=>{
  const bytes=crypto.getRandomValues(new Uint8Array(16))
  bytes[6]=(bytes[6]&15)|64;bytes[8]=(bytes[8]&63)|128
  return [...bytes].map((v,i)=>([4,6,8,10].includes(i)?'-':'')+v.toString(16).padStart(2,'0')).join('')
 }
}
export function rememberView(api){views.set(api.project,storedUI(api))}
const storedUI=({U})=>Object.fromEntries(['left','right','layer','pip','plan','projection','warp','isoHeight','fold'].map(k=>[k,copy(U[k])]))
const blockSize=768*1024
// Read in order and keep each caller's release boundary: project bytes before
// parsing, JSON after parsing, and picked files after the whole batch settles.
async function readBlocks({count,size},op,token,check){
 const parts=[]
 if(!Number.isSafeInteger(count)||count<0)throw Error('分片数量无效')
 // Older hosts only return a count. New replies can also detect a short tail.
 if(size!==undefined&&(!Number.isSafeInteger(size)||size<0||Math.ceil(size/blockSize)!==count))
   throw Error('文件大小与分片数量不符')
 for(let i=0;i<count;i++){
   check?.()
   const encoded=await call(op,token===undefined?{i}:{token,i})
   check?.()
   if(typeof encoded!=='string'||!encoded)throw Error('未收到第 '+(i+1)+' 个分片')
   const bytes=toBytes(encoded)
   if(!bytes.length||size!==undefined&&bytes.length!==Math.min(blockSize,size-i*blockSize))
     throw Error(op==='pickedPart'?'读取时文件发生变化，请重新选择':'第 '+(i+1)+' 个分片长度不符')
   parts.push(bytes)
 }
 return parts
}
async function readReply(result,check){
 const token=result?.stream
 if(!token)throw Error('缺少原生传输令牌')
 let value
 try{
   const parts=await readBlocks(result,'readAtlas',token,check)
   value=JSON.parse(await new Blob(parts).text())
 }finally{await call('discardAtlas',{token})}
 check()
 return value
}
async function receive(){
 const data=await call('load')
 if(data.kind==='sample')return null
 let parts
 try{parts=await readBlocks(data,'read')}
 finally{await call('release')}
 if(data.kind==='example'||data.kind==='native'){
   const json=JSON.parse(await new Blob(parts).text())
   return data.kind==='example'?{example:json}:{source:json}
 }
 // WebKit can reject a whole-archive Blob.arrayBuffer() after all chunks arrived.
 const snapshot=parts.length===1?parts[0]:new Uint8Array(parts.reduce((size,part)=>size+part.byteLength,0))
 if(parts.length>1){
   let offset=0
   for(const part of parts){snapshot.set(part,offset);offset+=part.byteLength}
 }
 return {snapshot,filename:data.filename,restoredID:data.restoredID}
}
async function send(op,payload,name,project=''){
 const raw=payload instanceof Uint8Array,size=raw?payload.byteLength:payload.size
 const token=await call('begin',{name,project,size})
 let result
 try{
   // The worker transfers the ZIP buffer. Reuse its views directly, keeping
   // sliced Blob reads for exports and the other native transports.
   for(let i=0;i<size;i+=blockSize){
     const part=raw?payload.subarray(i,i+blockSize):new Uint8Array(await payload.slice(i,i+blockSize).arrayBuffer())
     await call('part',{token,bytes:base64(part)})
   }
   result=await call(op,{token})
 }finally{
   try{await call('discard',{token})}
   catch(error){
     // The caller cannot consume a stream if upload cleanup fails first.
     if(result?.stream)await call('discardAtlas',{token:result.stream})
     throw error
   }
 }
 return result
}
export async function download(blob,name){
 try{const output=await send('export',blob,name);if(output)window.filmNotify('已导出　'+output)}
 catch(e){window.filmNotify('导出失败 · '+e.message)}
}
// WebKit versions without JSON.rawJSON still need to submit Int64 seeds.
// Only this validated property is emitted as a decimal literal. All other
// fields, including arbitrary prompt text, use the usual JSON encoder.
export function serializeAtlas(request){
 const body=request.body,params=body?.modelParameters,seed=params?.seed
 if(typeof seed!=='string')return JSON.stringify(request)
 if(!/^\d{1,19}$/.test(seed)||BigInt(seed)>9223372036854775807n)throw Error('无效的 Atlas 种子。')
 function encode(object,field,value){
   const {[field]:omit,...others}=object
   const tail=JSON.stringify(others).slice(1)
   return '{'+JSON.stringify(field)+':'+value+(tail==='}'?'':',')+tail
 }
 const model=encode(params,'seed',BigInt(seed).toString())
 return encode(request,'body',encode(body,'modelParameters',model))
}
// Keep native-signed asset references in the project manifest, separate from
// the task body, approvals and operation receipts. Only native code can decide
// whether a reference matches a particular file and Atlas credential.
function assetIndex(value){
 if(!value||typeof value!=='object'||Array.isArray(value))return {}
 return Object.fromEntries(Object.entries(value).filter(([key,token])=>
   key&&typeof token==='string'&&token&&!Object.hasOwn(Object.prototype,key)))
}
function mergeAtlasAssets(project,sent,delta){
 if(!delta)return
 const index=project.atlasAssetCache||{}
 let next
 for(const [key,token] of Object.entries(assetIndex(delta))){
   // An older submission can finish after another one has repaired this ID.
   if(index[key]===token||index[key]!==sent?.[key])continue
   next??={...index}
   next[key]=token
 }
 if(next)project.atlasAssetCache=next
}
// Runs before any V5 modules are constructed. Browser previews and the older
// trial never acquire an Atlas function. Native code checks the variant too.
export function attachStudio(api){
 if(!window.filmStudio)return
 api.projectSignature=p=>projectSignature(p,api.asset)
 api.editTransfer=async payload=>{
    const project=api.project,scene=api.S,token=bindings.get(project)
    const result=await send('editHandoff',new Blob([JSON.stringify(payload)]),'修改照片',token)
    if(!result?.stream)return result
    return readReply(result,()=>{
      if(project!==api.project||scene!==api.S||bindings.get(project)!==token)throw Error('场景已切换，请回到来源场景。')
    })
 }
 api.seedream={
    authorize:(phase,cameras,revision,resolution,fresh=cameras.length)=>call('approveSeedream',{phase,cameras,revision,resolution,fresh}),
    profile:(edit=false)=>call(edit?'seedreamSettings':'seedreamInfo'),
    async generate(packet,project,scene){
       if(submitting||project!==api.project||scene!==api.S)throw Error('工程已切换或正在提交。')
       submitting++
       try{
         if(!await api.persistAtlas(project))throw Error('请先保存工程，未发起生成。')
         if(project!==api.project||scene!==api.S)throw Error('场景已切换。')
         const token=bindings.get(project)
         const result=await send('seedreamGenerate',new Blob([JSON.stringify(packet)]),'Seedream',token)
         return await readReply(result,()=>{
           if(project!==api.project||scene!==api.S||bindings.get(project)!==token)throw Error('场景已切换。')
         })
       }finally{submitting--}
    }
 }

 api.native=op=>call(op).catch(e=>api.toastMsg(e.message))
 api.pickFiles=async(accept,multiple=false)=>{
   const title=accept.includes('spz')?'导入照片或空间参考':accept.includes('glb')?'导入模型或图纸':accept.includes('json')?'导入相机路径':multiple?'多图重建':'从单图开始'
   const current=api.importTarget?.()||(()=>true)
   const picked=await call('pickFiles',{accept,multiple,title})
   if(!picked.length)return []
   let files
   try{
     files=await Promise.allSettled(picked.map(async({name,token,type,size,count})=>{
       const bytes=await readBlocks({size,count},'pickedPart',token,()=>{
         if(!current())throw Error('工程或场景已切换，已取消导入。')
       })
       const file=new File(bytes,name,{type})
       if(file.size!==size)throw Error('读取时文件发生变化，请重新选择')
       return file
     }))
   }finally{await Promise.all(picked.map(({token})=>call('pickedDone',{token})))}
   if(!current()){api.toastMsg('工程或场景已切换，已取消导入。');return []}
   const failure=files.find(r=>r.status==='rejected')
   if(failure)throw failure.reason
   return files.map(r=>r.value)
 }
 // A live button click authorizes one exact native quote. Tokens never enter a project.
 let trustedRender=false,pose=null
 function ticket(task,count,credits){
   return call('approve',{task,count,credits,project:bindings.get(api.project),sceneID:api.S.id,projectID:api.project.id}).catch(()=>null)
 }
 document.addEventListener?.('click',e=>{
   const button=e.target.closest?.('button:enabled')
   trustedRender=!!(e.isTrusted&&button?.hasAttribute('data-render-action'))
   if(trustedRender)setTimeout(()=>{trustedRender=false},0)
   const count=Number(button?.dataset.poseCount)
   if(e.isTrusted&&count>0&&button?.dataset.a==='ma:crop:done'){
     pose={project:api.project,scene:api.S,count,approval:ticket('images2PosedRGBD',count,2*count)}
   }
 },true)
 api.takePoseApproval=count=>{
   const p=pose;pose=null
   if(p?.project===api.project&&p.scene===api.S&&p.count===count)return p.approval
 }
 api.approveAction=(task,count,credits)=>{
   if(!trustedRender)return
   trustedRender=false
   return ticket(task,count,credits)
 }
 // Collect exactly the assets requested by this operation in the current
 // turn. Native downloads all of them concurrently and keeps them on disk.
 // Only pull one large base64 stream at a time per operation through WebKit.
 const batches=new WeakMap()
 api.atlas=(message,scope={})=>{
   if((message.action==='wait'||message.action==='get')&&scope.onRetry){
     const stop=watchLimit(message.operation,scope)
     return requestAtlas(message,scope).finally(stop)
   }
   if(message.action!=='output')return requestAtlas(message,scope)
   const {project=api.project,scene=api.S}=scope,{operation,asset}=message
   let pending=batches.get(project)
   if(!pending)batches.set(project,pending=new Map())
   const key=JSON.stringify([scene.id,operation])
   let batch=pending.get(key)
   if(!batch){
     pending.set(key,batch=new Map())
     queueMicrotask(()=>{
       pending.delete(key)
       void readOutputs(batch,operation,{...scope,project,scene})
     })
   }
   if(!batch.has(asset)){
     const entry={}
     entry.result=new Promise((resolve,reject)=>Object.assign(entry,{resolve,reject}))
     batch.set(asset,entry)
   }
   return batch.get(asset).result
 }
 function watchLimit(operation,scope){
   let timer,closed=false,retry=0
   function report(seconds){
     if(seconds===retry)return
     retry=seconds
     scope.onRetry?.(seconds)
   }
   async function poll(){
     try{
       const status=await requestAtlas({action:'downloadStatus',operation},scope)
       if(!closed)report(Math.ceil(status?.retryAfter||0))
     }catch{} // Status is advisory. Only the output request can fail a job.
     if(!closed)timer=setTimeout(poll,retry>0?1000:5000)
   }
   if(scope.onRetry)timer=setTimeout(poll,1000)
   return ()=>{closed=true;clearTimeout(timer);report(0)}
 }
 async function readOutputs(batch,operation,scope){
   const stop=watchLimit(operation,scope)
   try{
     if(batch.size>1)await requestAtlas({action:'prepareOutputs',operation,assets:[...batch.keys()]},scope)
     for(const [asset,entry] of batch){
       if(api.project!==scope.project)throw Error('原工程已关闭，重开后可继续原任务')
       try{entry.resolve(await requestAtlas({action:'output',operation,asset},scope))}
       catch(error){entry.reject(error)}
       batch.delete(asset)
     }
   }catch(error){
     for(const entry of batch.values())entry.reject(error)
   }finally{stop()}
 }
 async function requestAtlas(message,{project=api.project,scene=api.S,approval}={}){
   if(message.action==='status')return call('status')
   const submit=message.action==='submit'
   if(submit)submitting++
   try{
     if(submit){
       if(!(await call('status')).configured){
         await api.native('settings')
         throw Error('请先配置 Atlas API Key')
       }
       // A concurrent result can arrive while this snapshot is being packed.
       // Its own checkpoint must succeed before its receipt can be released.
       const tickets=project.atlasReleases?.slice()
       if(!await api.persistAtlas(project))throw Error('工程未保存，已取消本次生成')
       if(tickets?.length)await retryAtlasReleases(api,project,tickets)
       if(project.scenes[scene.id]!==scene)throw Error('场景已切换，请重新提交')
     }
     const token=bindings.get(project)
     if(!token)throw Error('当前工程尚未保存')
     const request={...message,projectID:project.id,sceneID:scene.id,projectName:project.name,sceneName:scene.name}
     // This list can only veto replay. Include newly arrived results too.
     if(submit&&project.atlasReleases?.length){
       const saved=project.atlasReleases.filter(t=>t?.scene===scene.id&&typeof t.operation==='string').map(t=>t.operation)
       if(saved.length)request.savedOperations=saved
     }
     if(submit&&approval)request.approval=await approval
     const sent=project.atlasAssetCache
     if(submit&&sent)request.assetCache=sent
     let reply=await send('atlas',new Blob([serializeAtlas(request)]),'Atlas',token)
     // Atlas may finish in another scene of this document. The original
     // project and native file token must still match before merging assets.
     const check=()=>{
       if(project!==api.project||bindings.get(project)!==token)throw Error('原工程已关闭，重开后可继续原任务')
     }
     if(reply?.stream)reply=await readReply(reply,check)
     check()
     if(reply?.assetCache){
       mergeAtlasAssets(project,sent,reply.assetCache)
       delete reply.assetCache
     }
     return reply
   }finally{if(submit)submitting--}
 }
}
function chrome(api){
 const top=document.querySelector('#top')
 let last='',frame
 function measure(){
   frame=null
   const g=top.querySelector(':scope > .gap')?.getBoundingClientRect()
   const disabled=document.querySelector('dialog[open]')||!g
   const info={title:document.title,left:disabled?0:g.left,right:disabled?0:g.right,height:top.offsetHeight}
   const tag=JSON.stringify(info)
   if(tag!==last){last=tag;call('chrome',info)}
 }
 function schedule(){frame??=setTimeout(measure,0)}
 const watch=new MutationObserver(schedule)
 watch.observe(top,{childList:true,subtree:true,characterData:true})
 watch.observe(document.body,{attributes:true,subtree:true,attributeFilter:['open']})
 new ResizeObserver(schedule).observe(top)
 if(api.atlas){
   const refresh=async()=>{
      const state=await api.native('status')
      if(api.configured!==state?.configured){api.configured=!!state?.configured;api.showTop()}
   }
   window.addEventListener('focus',refresh)
   refresh()
 }
}
// Only the host can request a new identity. Archive metadata cannot opt
// into this path. Keep finished local choices, never resume source jobs.
function restoreProjectCopy(project,restoredID){
 if(!restoredID||project.id===restoredID)return
 project.id=restoredID
 delete project.atlasReleases
 if(project.atlasJobs)project.atlasJobs=project.atlasJobs.filter(j=>j.type==='depth'&&j.candidate).map(j=>{
   const {operation,applied,terminal,error,...local}=j
   return {...local,project:project.id,projectName:project.name,state:'待确认深度'}
 })
 if(project.inputTasks)project.inputTasks=project.inputTasks.filter(j=>!j.placed&&j.photos?.length).map(j=>{
   const {operation,applied,terminal,error,...local}=j
   return local
 })
 for(const draft of Object.values(project.atmosphere||{})){
   delete draft.promptRequest
   for(const issue of Object.values(draft.errors||{}))delete issue.task
 }
}
async function loadDocument(loaded,api,store,register){
 let p=api.project,previews=[]
 if(loaded?.example){
   const frames=loaded.example.data.map(prepare)
   const demo=makeStore(frames,loaded.example.splats)
   const scenes={night:api.makeScene('night','夜景',false,frames),day:api.makeScene('day','日景',false,frames)}
   Object.values(scenes).forEach(demo.init)
   for(const asset of demo.all())store.add(asset)
   p={id:'tea',name:'竹林茶楼',scenes,current:'night',favorites:[],hidden:[],files:demo.all().map(a=>a.id),options:{}}
   api.U.left='cam';api.U.right='render';api.U.layer='cloud'
 }else if(loaded?.snapshot){
   const m=await api.files.decode(loaded.snapshot)
   p=m.project
   if(!p?.scenes?.[p.current])throw Error('工作区缺少当前场景')
   if(p.atlasAssetCache)p.atlasAssetCache=assetIndex(p.atlasAssetCache)
   if(!Array.isArray(p.atlasReleases))delete p.atlasReleases
   else p.atlasReleases=p.atlasReleases.filter(t=>typeof t?.operation==='string'&&typeof t.scene==='string')
   for(const a of m.photos){
     if(a.kind==='photo'&&a.url){await imageOf(a);refFor(a)}
     store.add(a)
   }
   for(const v of m.modelData||[])await api.model.restore(v,register)
   previews=m.pendingPreviews||[]
   if(loaded.filename&&api.atlas)p.name=loaded.filename
   if(window.filmStudio)restoreProjectCopy(p,loaded.restoredID)
   for(const k of Object.keys(storedUI(api)))if(m.workspaceView?.[k]!==undefined)api.U[k]=m.workspaceView[k]
 }else if(loaded){
   p=await importNative(loaded.source,Object.assign(Object.create(api),{store}),register)
   const s=p.scenes[p.current]
   api.U.layer=s.layer||'geo'
   api.U.left=s.cams.length?'cam':'objects';api.U.right=s.cams.length?'render':'props'
   if(s.movie){api.U.left='paths';api.U.right='props'}
 }

 if(!p?.id||!p.scenes?.[p.current]||!Object.values(p.scenes).every(s=>Array.isArray(s.cams)&&Array.isArray(s.paths)&&s.photoPose))throw Error('工程场景数据不完整')
 for(const t of previews)api.thumbs.set(t.identity,t.preview)
 return {project:p}
}
function releaseAssets(list,api,committed=true){
 for(const a of list){
   if(committed&&a.kind==='splat'&&api.stage.splats.current!==a.id)api.stage.splats.release(a.id)
   for(const value of Object.values(a))if(typeof value==='string'&&value.startsWith('blob:'))URL.revokeObjectURL(value)
 }
}
export async function connect(api,store){
 installStart(api)
 const loaded=await receive()
 const {project:p}=await loadDocument(loaded,api,store)
 if(window.filmStudio){
   api.U.lHide=api.U.rHide=true
   configureStudio(api,window.studioPreferences||{},true)
 }
 bindings.set(p,'window')


 window.filmNotify=api.toastMsg
 const signature=window.filmStudio?(api.projectSignature||projectSignature):previewSignature
 const versions=()=>[...api.projects.values()].map(p=>({p,binding:bindings.get(p),sign:signature(p)}))
 const dirty=(list=versions())=>list.filter(({p,sign})=>baselines.get(p)!==sign).map(({p})=>p)
 async function saveOne(project,asCopy,quiet=false,automatic=false){
    const snap=api.files.snapshot(project)
    snap.workspaceView=project===api.project?storedUI(api):views.get(project)||{}
    const signatureAtStart=signature(project)
    const archive=await api.files.pack(snap,{asBytes:true})
    if(!bindings.has(project))bindings.set(project,crypto.randomUUID())
    const suggestion=project.name==='未命名工程'&&quiet?project.scenes[project.current]?.name||project.name:project.name
    const result=await send(asCopy?'copy':automatic?'autosave':quiet?'checkpoint':'save',archive,suggestion,bindings.get(project))
    if(!result)return false
    if(!asCopy){
       baselines.set(project,signatureAtStart)
       if(api.atlas&&signature(project)===signatureAtStart&&typeof result==='string'&&result.endsWith('.filmscene')){
          project.name=result.replace(/\.filmscene$/i,'')
          baselines.set(project,signature(project))
          api.showTop()
       }
    }
    if(!quiet)api.toastMsg((asCopy?'已另存副本　':'已保存　')+result)
    return true
 }
 if(api.atlas)api.persistAtlas=(project=api.project)=>serialize(async()=>{
   try{
     if(api.projects.get(project.id)!==project)throw Error('来源工程已关闭')
     return await saveOne(project,false,true)
   }catch(e){api.toastMsg('保存 Atlas 任务失败 · '+e.message);return false}
 })
 let changing=false,importGeneration=0
 api.importTarget=()=>{
   const project=api.project,scene=api.S,binding=bindings.get(project),generation=importGeneration
   return ()=>!changing&&generation===importGeneration&&project===api.project&&scene===api.S&&bindings.get(project)===binding
 }
 const autosave=automaticSaving(api,{
   dirty:()=>dirty().length>0,
   busy:()=>!!(changing||writing||submitting),
   drain:()=>queue,
   write:()=>serialize(async()=>{
     if(api.U.autoSave!==true||changing||submitting)return false
     return !dirty().length||await saveOne(api.project,false,true,true)
   })
 })
 api.scheduleDocumentSave=autosave.schedule
 if(window.filmStudio)api.backupToDisk=(project,sign)=>serialize(async()=>{
   const token=bindings.get(project)
   if(!token||api.project!==project||changing||api.U.autoBackup===false)return false
   // A queued autosave may have finished since the timer fired. Only reuse
   // its archive when it represents the exact revision being backed up.
   if(signature(project)!==sign)return false
   if(baselines.get(project)===sign){
     const stored=await call('backup',{project:token,name:project.name,stored:true})
     if(stored!=null)return !!stored
     if(api.project!==project||signature(project)!==sign)return false
   }
   const snap=api.files.snapshot(project)
   snap.workspaceView=storedUI(api)
   const archive=await api.files.pack(snap,{asBytes:true})
   if(api.project!==project||bindings.get(project)!==token)return false
   return !!await send('backup',archive,snap.project.name,token)
 })

 const warnings=p=>{
   if(p.importWarnings?.length)api.showDialog('notice','导入提示',p.importWarnings.map(x=>'<p>'+api.h(x)+'</p>').join(''),api.btn('close','知道了','','primary'))
 }
 // Native commits the new file binding only after replace() returns.
 // A scene switch alone must never restart an interrupted operation.
 function reconnect(token){
   if(bindings.get(api.project)===token&&!changing)api.pipeline.reconnect().catch(api.handleError)
 }
 // A save or a discard prompt covers only the versions it inspected. Native
 // backup recovery and decoding the incoming file can both yield to edits.
 let leaving,launchError=''
 const changedMessage='工程有新的修改，已保留当前工程，请重新操作。'
 function unchanged(check){
   return check.project===api.project&&check.list?.length===api.projects.size&&
     check.list.every(({p,binding,sign})=>api.projects.get(p.id)===p&&bindings.get(p)===binding&&signature(p)===sign)
 }
 function beginLeaving(permit,direct=false){
   if(changing)return false
   document.activeElement?.blur();api.changes.finish()
   // Standalone callers can replace directly without a native save prompt.
   const check=leaving??(direct&&permit===undefined?{project:api.project,list:versions()}:null)
   if(writing||submitting||!check||check.permit!==permit||!unchanged(check)){
     api.toastMsg(writing||submitting?'正在保存工程或提交任务，请稍后再试':changedMessage)
     autosave.schedule()
     return false
   }
   autosave.cancel();changing=true;importGeneration++;document.getElementById('app').inert=true
   return check
 }
 window.filmWorkspace={
   reconnect,
   finishLaunch(notice=''){
     window.studioLaunching=false
     document.documentElement.classList.remove('studio-launching')
     api.startFlow?.('refresh',notice||launchError)
     launchError=''
     return document.title
   },
   preferences(values){
     window.studioPreferences=values
     configureStudio(api,values)
     autosave.schedule()
   },
   async flush(permit){
     if(changing)return 'busy'
     const check=leaving={permit,project:api.project}
     const state=window.filmStudio?await autosave.flush():'manual'
     if(state==='manual')check.awaitingPrompt=true
     if(state==='clean'||state==='saved'){
       const list=versions()
       if(check!==leaving||check.project!==api.project||dirty(list).length){
         autosave.schedule()
         return 'changed'
       }
       check.list=list
     }
     return state
   },
   confirmClose:permit=>!!beginLeaving(permit),
   async command(code){
     const active=document.activeElement
     if((code==='undo'||code==='redo')&&active?.matches('input,textarea,[contenteditable=true]'))return document.execCommand(code)
     if(api.dlg.open&&code!=='pr:help')return api.toastMsg('请先完成当前操作')
     if(changing)return
     api.hidePop()
     const anchor=document.querySelector('button[data-a="'+CSS.escape(code)+'"]')
     try{await api.doAction(code,anchor||document.querySelector('.sceneName'))}catch(e){api.handleError(e)}
     finally{autosave.schedule()}
   },
   async replace(token,permit){
     const check=beginLeaving(permit,true)
     if(!check)return false
     const before=api.project,previous=store.all(),thumbs=new Map(api.thumbs),oldUI=storedUI(api)
     const pendingStore=makeStore([],[]),staging=Object.create(api)
     Object.defineProperties(staging,{U:{value:{...api.U}},thumbs:{value:new Map()}})
     const el=document.getElementById('app')
     api.stop();api.rig.stop();api.hidePop()
     const label=document.createElement('div')
     label.className='loadingProject';label.textContent='正在打开工程…'
     label.setAttribute('role','status');el.after(label)
     const meshes=meshBatch()
     let installed=false
     try{
       const loaded=await receive()
       const {project:next}=await loadDocument(loaded,staging,pendingStore,meshes.register)
       if(submitting)throw Error('正在提交任务，请稍后切换')
       if(writing||submitting||api.project!==before)throw Error('原工程正在保存，请稍后再试')
       api.viewer.finish();api.closeDialog();api.changes.finish();api.toast.hidden=true
       if(!unchanged(check))throw Error(changedMessage)
       api.pipeline.deactivate?.(before)
       function replaceData(target,items,previews,ui){
          api.projects.clear();api.projects.set(target.id,target)
          for(const old of store.all())store.remove(old.id)
          api.stage.resetCloud?.()
          store.clearWorld()
          for(const a of items)store.add(a)
          api.thumbs.clear()
          for(const [id,img] of previews)api.thumbs.set(id,img)
          const {fold,...view}=ui
          Object.assign(api.U,view)
       }
       bindings.set(next,token)
       meshes.activate()
       try{
         replaceData(next,pendingStore.all(),staging.thumbs,storedUI(staging))
         // A failed point-cloud load must roll back before changing the file binding.
         await api.selectProject(next,false,true)
         baselines.set(next,signature(next));api.files.markOpened(next);autosave.reset()
       }catch(e){
         meshes.discard()
         bindings.delete(next)
         replaceData(before,previous,thumbs,oldUI)
         await api.selectProject(before,false)
         throw e
       }
       installed=true
       leaving=undefined
       api.changes.clear()
       bindings.delete(before)
       meshes.commit()
       releaseAssets(previous,api)
       launchError='';warnings(next);api.startFlow?.('refresh')
       return true
     }catch(e){
       // Never tell the native owner to keep the old file binding after
       // the new project has committed, even if resource cleanup failed.
       if(installed){api.toastMsg('工程已打开，清理旧资源时出错 · '+e.message);return true}
       meshes.discard()
       releaseAssets(pendingStore.all(),api,false)
       if(window.studioLaunching)launchError='无法打开工程 · '+e.message
       else api.toastMsg('无法打开工程 · '+e.message)
       return false
     }finally{label.remove();changing=false;el.inert=false;if(!installed)autosave.schedule()}
   },
   focus:token=>{
     const found=[...api.projects.values()].find(p=>bindings.get(p)===token)
     if(found&&api.project!==found)api.selectProject(found,false)
   },
   pending:(finish=false,permit)=>{
     if(finish){document.activeElement?.blur();api.changes.finish()}
     if(writing||submitting||changing)return null
     const list=versions()
     // Only the first manual prompt can authorize discarding this snapshot.
     // Status polling must never refresh an existing permission.
     if(finish&&leaving?.awaitingPrompt){
       if(leaving.permit!==permit||leaving.project!==api.project)return null
       leaving.awaitingPrompt=false
       leaving.list=list
     }
     return dirty(list).map(p=>p.name)
   },
   save:async(asCopy=false,all=false)=>{
    const check=all&&!asCopy?leaving:null
    if(check)check.list=null
    if(writing)await queue
    return serialize(async()=>{
    try{
     api.stop();api.changes.finish()
     const list=all?dirty():[api.project]
     for(const project of list)if(!await saveOne(project,asCopy))return false
     if(!all)return true
     const listAfter=versions()
     if(dirty(listAfter).length)return false
     if(check&&check===leaving)check.list=listAfter
     return true
    }catch(e){api.toastMsg('保存失败 · '+e.message);return false}
    })
   },
   ready:()=>{api.pipeline.resume();baselines.set(p,signature(p));api.files.markOpened(p);chrome(api);api.startFlow?.('refresh');if(window.filmStudio)autosave.start();call('ready').then(()=>reconnect('window'))
    warnings(p)
   }
 }
 return p
}
