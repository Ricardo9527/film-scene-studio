// The active settings live on the scene, where the inspector and Atlas read them.
// Store only inactive drafts. Scene cameras, their placements, and history are shared.
const initial='iteration-1'
const current=s=>s.iterationID||initial
const rows=s=>s.iterations||[{id:initial,number:1}]
const fields=['prompt','original','enhanced','useEnhanced','enhance','styleID','seed','locked','geo','geoManual','fidelity','mask','format','withDepth']
const settings=s=>Object.fromEntries(fields.filter(k=>Object.hasOwn(s,k)).map(k=>[k,s[k]]))
const check=(v,msg)=>{if(!v)throw Error(msg);return v}
const kinds={views:'photo',flythrough:'video',splat:'splat',all:'all'}
const filterOf=s=>s.resultFilter||'all'
const newest=s=>s.iterationsNewestFirst!==false
const ordered=s=>newest(s)?rows(s).slice().reverse():rows(s)
export function requireCurrentIteration(s,id){
 check(id===current(s),'渲染版本已变化，请重新读取当前版本')
}
export function jobSettings(scene,job){
 if(!scene)return
 const id=current(job.source||{})
 return id===current(scene)?scene:rows(scene).find(r=>r.id===id)?.settings
}
function assetsByVersion(api){
 const s=api.S,byID=new Map(rows(s).map(r=>[r.id,[]]))
 const placed=new Set(s.cams.flatMap(c=>[c.asset,...c.history||[]]).filter(Boolean))
 for(const a of api.assets()){
   const linked=placed.has(a.id)
   if(!linked&&a.scene!==s.id&&a.id!==s.splat&&!s.takes?.includes(a.id))continue
   if(a.kind==='photo'&&!linked&&!(a.camID||a.batch))continue
   byID.get(a.iterationID||initial)?.push(a)
 }
 return byID
}
// A display number can be reused after undo. Legacy photos without an
// identity remain accessible through their explicit asset/history links.
const belongsTo=(a,c)=>(a.identity&&c.identity===a.identity)||c.asset===a.id||c.history?.includes(a.id)
const forCamera=(assets,c)=>assets.filter(a=>a.kind==='photo'&&belongsTo(a,c))
 .sort((a,b)=>Number(b.id===c.asset)-Number(a.id===c.asset)||b.time-a.time)[0]
export function versionResult(api,c,id){
 if(id&&(c.asset===id||c.history?.includes(id)))return check(api.asset(id),'此照片版本不存在')
 const list=check(assetsByVersion(api).get(id||current(api.S)),'找不到渲染版本')
 return check(forCamera(list,c),'该机位在此版本中没有结果')
}
export function resultGallery(api){
 const s=api.S
 return {resultIDs:assetsByVersion(api).get(current(s)).map(a=>a.id),kind:kinds[filterOf(s)],order:newest(s)?'desc':'asc'}
}
export function versionState(api){
 const s=api.S,iterationID=current(s),byID=assetsByVersion(api),list=byID.get(iterationID)
 const filter=filterOf(s),newestFirst=newest(s)
 const iterations=ordered(s).map(({id,number})=>({id,number,selected:id===iterationID,count:byID.get(id).length}))
 const cameras={}
 for(const c of s.cams){
   const a=forCamera(list,c)
   if(a)cameras[c.id]={assetID:a.id,depth:!!a.depthURL,thumbnailSource:s.depthThumbnails?.includes(a.id)?'depth':'result'}
 }
 const versions=list.filter(a=>a.kind==='splat'&&a.spz).map(a=>({id:a.id,at:a.time,name:a.name,selected:a.id===s.splat}))
 const items=list.filter(a=>filter==='all'||a.kind===kinds[filter]).sort((a,b)=>(newestFirst?-1:1)*(a.time-b.time))
   .map(a=>({assetID:a.id,kind:a.kind,name:a.name,cameraID:a.kind==='photo'?s.cams.find(c=>belongsTo(a,c))?.id:a.camID,time:a.time}))
 const output={filter,newestFirst,items,cameras,ran:Object.keys(cameras).length>0,thumbnail:list.some(a=>a.id===s.cover),splat:{versions}}
 const render={iterationId:iterationID,prompt:s.prompt,enhanced:s.enhanced,useEnhanced:s.useEnhanced,seed:s.seed,style:s.styleID,adherence:s.fidelity}
 return {iterationID,iterations,render,results:output}
}
function select(api,op){
 const s=api.S,create=op.action!=='selectIteration'
 const source=check(rows(s).find(r=>r.id===(op.action==='newIteration'?current(s):op.id)),'找不到渲染版本')
 if(!create&&source.id===current(s))return
 api.pipeline.commitText()
 api.remember(create?'新建渲染版本':'切换渲染版本')
 const list=s.iterations??=rows(s)
 list.find(r=>r.id===current(s)).settings=settings(s)
 let target=source
 if(create){
   target={id:'iteration-'+crypto.randomUUID(),number:list.length+1,settings:{...source.settings}}
   if(op.action==='newIteration')Object.assign(target.settings,{prompt:'',original:'',enhanced:'',useEnhanced:false})
   list.push(target)
 }
 for(const k of fields)delete s[k]
 Object.assign(s,target.settings)
 delete target.settings
 s.iterationID=target.id
 api.pipeline.selectPrompt(!!s.enhanced&&s.useEnhanced!==false)
}
function picture(api,{key,value}){
 const s=api.S
 let update
 if(key==='prompt'){
   check(typeof value==='string'&&(value.length<=800||s.prompt?.length>800),'普通提示词最多 800 字')
   if(value!==s.prompt)api.pipeline.protectPrompt?.()
   update={prompt:value,...(value!==s.prompt?{enhanced:'',useEnhanced:false}:{})}
 }else if(key==='seed'){
   check((Number.isSafeInteger(value)||typeof value==='string')&&/^\d{1,19}$/.test(value)&&BigInt(value)<=9223372036854775807n,'无效种子')
   update={seed:value}
 }else if(key==='adherence'){
   check(Number.isFinite(value)&&value>=0&&value<=100,'白模贴合度应在 0 至 100 之间')
   update={fidelity:value}
 }else throw Error('Studio 当前渲染器不支持此设置')
 api.pipeline.commitText()
 api.remember('调整渲染设置')
 Object.assign(s,update)
 if(key==='prompt')api.pipeline.selectPrompt(false)
}
async function options(api,{key,value,cameraID}){
 const s=api.S
 const toggle=()=>check(typeof value==='boolean','请选择开或关')
 const remember=()=>api.remember('修改渲染结果选项')
 const result=()=>versionResult(api,check(s.cams.find(c=>c.id===cameraID||c.identity===cameraID||c.chiselCamera?.node.id===cameraID),'无效机位'),current(s))
 switch(key){
 case 'newestFirst':toggle();remember();s.iterationsNewestFirst=value;break
 case 'filter':check(typeof value==='string'&&Object.hasOwn(kinds,value),'无效的结果筛选');remember();s.resultFilter=value;break
 case 'thumbnail':{
   toggle()
   const first=s.cams.map(c=>forCamera(assetsByVersion(api).get(current(s)),c)).find(a=>a?.url)
   if(value)check(first,'此版本没有可用图片')
   remember();s.cover=value?first.id:null;break
 }
 case 'splatVersion':{
   const versions=assetsByVersion(api).get(current(s)).filter(a=>a.kind==='splat'&&a.spz&&(a.id===value||a.time===value))
   check(versions.length===1&&api.viewbar.available('splat'),'请指定当前版本可用的唯一 Splat')
   const before=structuredClone(s),id=versions[0].id
   await api.viewbar.activate('splat',id)
   check(api.S===s&&s.splat===id&&api.stage.splats.current===id,'无法载入高斯数据')
   api.changes.record('切换 Splat 版本',{...s,splat:before.splat,layer:before.layer},s)
   break
 }
 case 'depthToggle':{
   check(value===true,'深度检查需要传入 true')
   const a=result()
   check(a.depthURL,'该照片没有可供检查的深度图')
   if(api.viewer.depthAsset===a.id)api.viewer.finish()
   else api.viewer.show(a,{layer:'depth'})
   break
 }
 case 'thumbnailSource':{
   check(['depth','result'].includes(value),'缩略图来源应为 depth 或 result')
   const a=result()
   check(value==='result'||a.depthURL,'该照片没有深度图')
   const ids=new Set(s.depthThumbnails)
   if(value==='depth')ids.add(a.id);else ids.delete(a.id)
   remember();s.depthThumbnails=[...ids]
   break
 }
 default:throw Error('未知的结果选项')
 }
}
export async function versionControl(api,op){
 if(['newIteration','forkIteration','selectIteration'].includes(op.action))select(api,op)
 else{
   requireCurrentIteration(api.S,op.iterationID)
   if(op.action==='picture')picture(api,op)
   else if(op.action==='resultOptions')await options(api,op)
   else throw Error('未知的版本操作')
 }
 api.render()
 return {applied:true,...versionState(api)}
}
