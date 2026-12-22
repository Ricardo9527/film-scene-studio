import {copy,samePose} from './core.js'
import {decodeZ,refFor} from './resources.js'
import {scaleOf} from './media-depth.js'

// Reference selection is local to this request. The strip owns visibility.
export default function createDepthRegeneration(api){
 const {btn,h,icon,asset,cam,showDialog,closeDialog,toastMsg,dlg}=api
 let draft,watching
 const verb=id=>asset(cam(id)?.asset)?.exr?'重新生成':'生成'
 const cost=id=>api.pipeline.depthCost(id)+' 积分'
 function label(id){
   const j=api.pipeline.depthJob(id)
   return !j?verb(id)+'深度 · '+cost(id):j.candidate?'对比新深度':j.error?'查看深度任务':'正在生成深度'
 }
 function open(id){
   const c=cam(id),a=asset(c?.asset)
   if(!a?.url)return toastMsg('请先选择照片。')
   api.viewer.finish()
   const j=api.pipeline.depthJob(id)
   if(j)return j.candidate?reviewDepth(j):j.error?api.pipeline.jobs():progress(j)
   if(!a.exr){
     const job=api.pipeline.startDepth(id)
     if(job)progress(job)
     return
   }
   const refs=api.S.cams.filter(r=>r!==c&&api.allowed(r)&&asset(r.asset)?.exr)
   draft={id,identity:c.identity,asset:c.asset,scene:api.S,refs:refs.map(r=>r.id)}
   const cards=refs.map(r=>btn('ma:depth:ref:'+r.id,
     '<img src="'+h(asset(r.asset).url)+'" alt="" draggable="false"><span>'+h(r.id)+'</span><i>'+icon('check',12)+'</i>',
     '','depthRef','aria-label="参考机位 '+h(r.id)+'" aria-pressed="true"')).join('')
   showDialog('depthSetup',verb(id)+'深度 · 机位 '+id,
     '<img class="depthHero" src="'+h(a.url)+'" alt="机位 '+h(id)+'">'+
     '<div class="depthHeading"><b>参考机位</b><small id="depthCount"></small>'+api.gap+
       (refs.length?btn('ma:depth:all','取消全选'):'')+'</div>'+
     (cards?'<div class="depthRefs">'+cards+'</div>':'')+
     '<p id="depthNote" role="status"></p>',
     btn('close','取消')+btn('ma:depth:start',verb(id)+' · '+cost(id),'','primary','data-render-action'),'depthPanel')
   validate()
 }
 const selected=()=>Array.from(dlg.querySelectorAll('.depthRef[aria-pressed="true"]'),b=>b.dataset.a.split(':')[3])
 function validate(){
   const ids=selected(),count=draft.refs.length
   const toggle=dlg.querySelector('[data-a="ma:depth:all"]')
   if(toggle)toggle.textContent=ids.length===count?'取消全选':'全选'
   dlg.querySelector('#depthCount').textContent=ids.length+' / '+count
   const issue=!count?'请先启用至少一个其他机位的空间参考，并确保它有深度。':api.pipeline.depthIssue(draft.id,ids)
   const note=dlg.querySelector('#depthNote')
   note.textContent=issue||''
   note.hidden=!issue
   note.classList.toggle('issue',!!issue)
   dlg.querySelector('[data-a="ma:depth:start"]').disabled=!!issue
   return !issue
 }
 function progress(j){
   watching=j
   showDialog('depthWait',j.title+' · 机位 '+j.items[0].id,
     '<img class="depthHero" alt="" src="'+h(asset(j.items[0].previous).url)+'">'+
     '<div class="depthHeading"><b role="status">'+h(j.state)+'</b>'+api.gap+api.jobClock.html(j)+'</div>',
     btn('close','转入后台','','sub'),'depthPanel')
 }
 function depthChanged(j){
   const entry=api.$('#rightBody [data-a="ma:depth:open:'+CSS.escape(j.items[0].id)+'"] span')
   if(entry)entry.textContent=label(j.items[0].id)
   if(watching!==j||api.dialogKind!=='depthWait')return
   if(j.error||!api.project.atlasJobs?.includes(j)){
     closeDialog()
     if(j.error)api.pipeline.jobs()
   }else if(j.candidate){
     closeDialog()
     reviewDepth(j).catch(api.handleError)
   }else dlg.querySelector('[role="status"]').textContent=j.state
 }
 // Check again at apply time. A background task may have outlived its source.
 function current(j){
   const i=j.items[0],c=cam(i.id)
   return api.project.id===j.project&&api.S.id===j.scene&&api.pipeline.depthJob(i.id)===j&&
     c&&c.identity===i.identity&&c.asset===i.previous&&samePose(c.pose,i.pose)&&scaleOf(c)===i.scale
 }
 async function reviewDepth(j){
   if(!j?.candidate||j.project!==api.project.id||!api.scenes[j.scene])return toastMsg('来源场景已移除。')
   if(api.S.id!==j.scene)await api.switchScene(j.scene)
   if(!current(j)){
     if(j.project===api.project.id&&api.S.id===j.scene)api.pipeline.jobs()
     return toastMsg('来源照片或机位已改变。请先恢复原版本和位姿，或放弃候选。')
   }
   const i=j.items[0],a=asset(i.previous),K=j.refs[0].K
   const old={...a,K,pose:copy(i.pose),placementScale:i.scale,d:refFor(a).d}
   const {exr,confidence,depthURL,depthSource}=j.candidate
   const next={...old,exr,confidence,depthURL,depthSource,d:decodeZ(exr,K)}
   delete next.frame
   return api.viewer.compareDepth(old,next,{
     cameraID:i.id,
     elapsedMs:j.elapsedMs,
     onDiscard:()=>{const removed=api.pipeline.finishDepth(j,false);if(removed)api.rightHTML();return removed},
     onApply:()=>{
       if(!current(j))throw Error('来源已改变，未应用新深度。')
       const c=cam(i.id),pose=c.pose,enabled=c.enabled,scale=c.scale
       // Never share cached geometry, library identity or version keys.
       const {id,frame,_img,images,textures,pts,maResourceKey,originalNo,baseID,scene,sceneName,identity,camID,...version}=next
       api.remember('重新生成深度')
       api.saveVersion(i.id,{...version,parentAsset:a.id,source:'重新生成深度',depthOperation:j.operation})
       c.pose=pose;c.enabled=enabled
       if(scale==null)delete c.scale
       else c.scale=scale
       api.changes.finish()
       api.pipeline.finishDepth(j,true)
       api.refreshScene()
       return true
     }
   })
 }
 function action(code,b){
   const [,,op,id]=code.split(':')
   if(op==='open')return open(id)
   if(!draft||api.dialogKind!=='depthSetup')return
   if(op==='ref')b.setAttribute('aria-pressed',String(b.getAttribute('aria-pressed')!=='true'))
   if(op==='all'){
     const next=selected().length!==draft.refs.length
     for(const card of dlg.querySelectorAll('.depthRef'))card.setAttribute('aria-pressed',String(next))
   }
   if(!validate()||op!=='start')return
   const c=cam(draft.id)
   if(!c||api.S!==draft.scene||c.identity!==draft.identity||c.asset!==draft.asset)
     return toastMsg('照片已改变，请重新选择。')
   const j=api.pipeline.startDepth(c.id,selected())
   if(j){draft=null;progress(j)}
 }
 function closing(kind){
   if(kind==='depthSetup')draft=null
   if(kind==='depthWait')watching=null
 }
 return {label,action,closing,depthChanged,reviewDepth}
}
