import {zlibSync,unzlibSync} from '@film/vendor/libs/fflate.module.js'
import {base64,toBytes} from './resources.js'
import {copy} from './core.js'

export function reviewSnapshot(scene){
 const {maReviews,...state}=scene
 return copy(state)
}
const allEntries=s=>s?.maReviews||[]
const projectID=p=>p.id??'project'
const key=a=>a?.builtIn?'base/'+(a.baseID||a.id):a?.maResourceKey||a?.id
function mark(a){
 if(a&&!a.builtIn&&!a.maResourceKey)a.maResourceKey='local/'+crypto.randomUUID()
 return key(a)
}
export const coded=a=>a&&base64(zlibSync(a))
export function decodeMask(encoded,n){
 if(!encoded)return new Uint8Array(n)
 const a=unzlibSync(toBytes(encoded))
 if(a.length!==n)throw Error('选区尺寸与原始机位不符')
 return a
}
function sceneIDs(s){
 const ids=new Set([s.splat,s.cover,s.styleID,...s.takes||[]])
 for(const c of s.cams){ids.add(c.asset);ids.add(c.take);for(const a of c.history||[])ids.add(a);for(const a of Object.keys(c.placements||{}))ids.add(a)}
 for(const p of s.paths||[]){ids.add(p.selected);for(const a of p.takes||[])ids.add(a)}
 return ids
}
export function ensureReview(api,session,s=api.S){
 const snapshot=reviewSnapshot(session.snapshot)
 const pending=s.maReviews??=[]
 const members=sceneIDs(snapshot),rows=session.candidates.map(({item:i,candidate:a})=>{
   members.add(a.id);members.add(i.asset.id);if(i.editedID)members.add(i.editedID)
   for(const version of i.versions||[])members.add(version.asset)
   return {id:i.id,asset:i.asset.id,candidate:a.id,pick:i.pick,edited:i.editedID,useAtlas:!!i.useAtlas,
     ...(i.versions?.length?{versions:copy(i.versions)}:{}),
    ...(session.mode==='world'?{}:{mask:coded(i.mask),depth:!i.depthMask?null:coded(i.depthMask)})}
 })
 const refs={}
 for(const id of members)if(id!=null&&api.asset(id))refs[id]=mark(api.asset(id))
 const r={reviewID:session.recordID||crypto.randomUUID(),time:Date.now(),main:session.main,active:session.id,mode:session.mode,kind:session.kind,
  label:session.label,prompt:session.prompt,light:session.light,seed:session.seed,locked:session.locked,ref:session.ref,
  dest:session.dest,destName:session.destName,snapshot,refs,rows}
 if(Number.isFinite(session.timed?.elapsedMs)){
   const {id,title,elapsedMs}=session.timed
   r.timed={id,title,elapsedMs}
 }
 const index=pending.findIndex(v=>v.reviewID===r.reviewID)
 if(index<0)pending.push(r);else pending.splice(index,1,r)
 session.recordID=r.reviewID
 return r
}
export function clearReview(api,session){
 if(!session?.recordID||!api.S?.maReviews)return
 api.S.maReviews=api.S.maReviews.filter(r=>r.reviewID!==session.recordID)
}
export function reviewReferences(a,s){
 return !!a&&allEntries(s).some(r=>Object.values(r.refs||{}).includes(key(a)))
}
export function pendingReviews(api){
 const rows=[]
 for(const p of api.projects?.values()||[api.project]){
  for(const s of Object.values(p.scenes||api.scenes))for(const r of allEntries(s)){
    const rest=r.rows.filter(x=>x.pick==='pending').length
    rows.push({elapsedMs:r.timed?.elapsedMs,id:projectID(p)+'_'+s.id+'_'+r.reviewID,reviewID:r.reviewID,project:p.id,projectName:p.name,scene:s.id,sceneName:s.name,time:r.time,
     camID:r.main,title:r.label,subject:r.rows.length+' 张 · '+rest+' 张待选择',state:'待选择'})
  }
 }
 return rows.sort((a,b)=>b.time-a.time)
}
export function resolveReview(api,record){
 const entries=new Map(api.assets().map(a=>[key(a),a.id])),map=id=>id!=null?entries.get(record.refs?.[id])||id:id
 const scene=copy(record.snapshot)
 const mapper=array=>Array.isArray(array)?array.map(map):array
 scene.id=api.S.id
 scene.splat=map(scene.splat);scene.styleID=map(scene.styleID);scene.cover=map(scene.cover);scene.takes=mapper(scene.takes)
 if(scene.maLook?.specific)scene.maLook.specific=Object.fromEntries(Object.entries(scene.maLook.specific).map(([k,v])=>[map(k),v]))
 for(const c of scene.cams){
   c.asset=map(c.asset);c.src=map(c.src);c.take=map(c.take);c.history=mapper(c.history)||[]
   if(c.placements)c.placements=Object.fromEntries(Object.entries(c.placements).map(([k,v])=>[map(k),v]))
 }
 for(const p of scene.paths){p.selected=map(p.selected);p.takes=mapper(p.takes)}
 const records=record.rows.map(r=>{
   const origin=api.asset(map(r.asset)),candidate=api.asset(map(r.candidate))
   if(!origin?.url||!candidate?.url||!scene.cams.some(c=>c.id===r.id))throw Error('本批次缺少机位 '+r.id+' 的原片或候选，保留待选记录')
   const versions=r.versions?.map(v=>({...v,asset:map(v.asset),redo:{...v.redo}}))
   if(versions?.some(v=>!api.asset(v.asset)?.url))throw Error('机位 '+r.id+' 的历史候选缺失')
   return {...r,origin,candidate,versions,edited:api.asset(map(r.edited))}
 })
 return {records,scene}
}
