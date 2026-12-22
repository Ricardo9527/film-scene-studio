// Wait for every decoder (including checkpoint invalidations) before the
// caller releases temporary URLs or offers to resume the same operation.
export async function readBatch(requests){
 const settled=await Promise.allSettled(requests)
 const failure=settled.find(row=>row.status==='rejected')
 if(failure)throw failure.reason
 return settled.map(row=>row.value)
}

// The operation remains authoritative after a cancellation request. Keep the
// original wait loop alive so a late success can still be stored.
const waiting=new WeakSet(),cancelling=new WeakSet()
export const canCancelAtlas=state=>waiting.has(state)&&!cancelling.has(state)
export function cancelAtlas(api,state,scope){
 if(!scope.scene||!canCancelAtlas(state))return
 return api.confirm('取消「'+state.title+'」？','已完成的任务仍会取回结果。实际费用以 Atlas 结算为准。',async()=>{
   if(!canCancelAtlas(state))return api.toastMsg('任务状态已更新，请查看后台任务')
   cancelling.add(state)
   try{
     const reply=await api.atlas({action:'cancel',operation:state.operation},scope)
     api.toastMsg(reply.status==='finished'?'任务已经结束':'已请求取消，等待 Atlas 确认')
   }catch(e){
     cancelling.delete(state)
     api.toastMsg('取消请求失败 · '+e.message)
   }
 })
}
// The operation, once known, is the only resume token. Retrying a download
// must never create another paid request. Release only after durable storage.
export async function runAtlas(call,state,build,progress=()=>{}){
 const fresh=!state.operation
 if(fresh){
   const request=await build()
   const submitted=await call({...request,action:'submit',requestId:crypto.randomUUID()})
   if(!submitted?.id)throw Error('Atlas 未返回任务编号，请从原任务恢复')
   state.operation=submitted.id
 }
 const operation=state.operation
 let op
 waiting.add(state)
 try{
  if(fresh)await progress(state)
  do{
   op=await call({action:'wait',operation})
   if(!op||op.id!==operation||typeof op.done!=='boolean')throw Error('Atlas 任务回执无效，请从原任务继续')
   if(op.metadata?.progress!=null)state.progress=Math.max(0,Math.min(1,op.metadata.progress))
   if(op.metadata?.state)state.operationState=op.metadata.state
   await progress(state)
  }while(!op.done)
 }finally{waiting.delete(state);cancelling.delete(state)}
 if(op.error){
   state.terminal=true
   throw Error(op.error.message||'Atlas 任务未成功')
 }
 if(!op.response)throw Error('Atlas 缺少生成结果')
 const output=async (ref,validate)=>{
   if(!ref?.assetId)throw Error('Atlas 返回的素材缺少编号')
   const result=await call({action:'output',operation,asset:ref.assetId})
   try{
     if(!result?.bytes)throw Error('Atlas 返回了空素材')
     return validate?await validate(result):result
   }catch(error){
     // The native decoder and WebKit may disagree. Only discard the exact
     // checkpoint we read, never another output of the same operation.
     if(result?.checkpoint){
       try{await call({action:'invalidateOutput',operation,asset:ref.assetId,checkpoint:result.checkpoint})}
       catch{/* Keep the original decode error. No new generation is needed. */}
     }
     throw error
   }
 }
 return {response:op.response,output,release:()=>call({action:'release',operation})}
}

// The result and its cleanup ticket must be in the same saved snapshot.
// A crash between save and release can then only repeat a local, idempotent
// release, never a submission. Acknowledgements ride the next normal save.
const releasing=new WeakMap()
async function releaseSaved(api,project,ticket,release){
 if(!project.atlasReleases?.includes(ticket))return true
 if(releasing.has(ticket))return releasing.get(ticket)
 const run=(async()=>{
   const {operation,scene:id}=ticket
   const scene=project.scenes[id]||{id,name:''}
   try{
     if(release)await release()
     else await api.atlas({action:'release',operation},{project,scene})
   }catch{return false}
   project.atlasReleases=project.atlasReleases.filter(t=>t!==ticket)
   if(!project.atlasReleases.length)delete project.atlasReleases
   return true
 })()
 releasing.set(ticket,run)
 try{return await run}finally{releasing.delete(ticket)}
}
export async function persistAtlasResult(api,project,scene,operation,release){
 let ticket
 if(operation){
   const list=project.atlasReleases??=[]
   ticket=list.find(t=>t.operation===operation&&t.scene===scene.id)
   if(!ticket)list.push(ticket={operation,scene:scene.id})
 }
 const saved=!!await api.persistAtlas?.(project)
 const released=saved&&(!ticket||await releaseSaved(api,project,ticket,release))
 return {saved,released}
}
export async function retryAtlasReleases(api,project,tickets=project.atlasReleases){
 if(!Array.isArray(tickets))return
 const jobs=[...(project.atlasJobs||[]),...(project.inputTasks||[])]
 await Promise.all(tickets.map(ticket=>{
   if(typeof ticket?.scene!=='string'||!ticket.scene||typeof ticket.operation!=='string'||!/^[\w-]+$/.test(ticket.operation))return
   if(jobs.some(j=>j.operation===ticket.operation&&j.scene===ticket.scene&&(j.applied||!j.terminal&&!j.candidate&&!j.photos&&!j.placed)))return
   return releaseSaved(api,project,ticket)
 }))
}

// Wall time survives a suspended window and a saved operation reopened later.
// Only the submission timestamp and final duration enter project data.
export function formatElapsed(ms){
 const seconds=Math.max(0,Math.floor(ms/1000))
 const pair=n=>String(n).padStart(2,'0')
 return (seconds>=3600?pair(Math.floor(seconds/3600))+':':'')+pair(Math.floor(seconds/60)%60)+':'+pair(seconds%60)
}
export function createJobClock(api){
 const live=new Map()
 let timer
 const elapsed=(job,now=Date.now())=>job.elapsedMs??Math.max(0,now-job.startedAt)
 function update(){
   clearTimeout(timer)
   if(!live.size)return
   const now=Date.now()
   let next=1000
   const times=new Map()
   for(const {job,project} of live.values()){
     if(project!==api.project)continue
     const ms=elapsed(job,now)
     times.set(job.id,formatElapsed(ms))
     next=Math.min(next,1000-ms%1000)
   }
   for(const node of api.all('[data-job-time]')){
     const text=times.get(node.dataset.jobTime)
     if(text&&node.textContent!==text)node.textContent=text
   }
   if(times.size)timer=setTimeout(update,next)
 }
 function start(job,project){
   if(!api.atlas||globalThis.window?.filmStudio!==true||job.applied)return
   if(!job.operation||!Number.isFinite(job.startedAt))job.startedAt=Date.now()
   delete job.elapsedMs
   live.set(job.id,{job,project})
   update()
 }
 function finish(job){
   if(live.get(job.id)?.job!==job)return
   job.elapsedMs=elapsed(job)
   update()
   for(const node of api.all('[data-job-time]')){
     if(node.dataset.jobTime===job.id&&node.previousElementSibling?.classList?.contains('clockPhase'))node.previousElementSibling.textContent='用时'
   }
   live.delete(job.id)
   if(!live.size)clearTimeout(timer)
 }
 function detach(project){
   for(const [id,entry] of live)if(entry.project===project)live.delete(id)
   update()
 }
 function html(job){
   if(!Number.isFinite(job?.startedAt)&&!Number.isFinite(job?.elapsedMs))return ''
   return '<time data-job-time="'+api.h(job.id)+'" title="已用时间">'+formatElapsed(elapsed(job))+'</time>'
 }
 const current=()=>[...live.values()].filter(({project,job})=>project===api.project&&job.scene===api.S.id).map(e=>e.job)
 // Direct image jobs use the same clock and history as queued Atlas jobs.
 // Never serialize an active callback, project reference or provider secret.
 const direct=()=>[...live.values()].filter(e=>e.direct&&e.project===api.project).map(e=>e.job)
 function notify(){
   api.pipeline?.refreshFooter?.()
   api.pipeline?.update?.()
   if(api.dialogKind==='jobs')api.pipeline.jobs()
 }
 function begin(title,subject,estimate){
   const p=api.project,s=api.S
   const job={id:crypto.randomUUID(),project:p.id,projectName:p.name,scene:s.id,sceneName:s.name,
     time:Date.now(),title,subject,estimate,state:'处理中'}
   start(job,p)
   const entry=live.get(job.id)
   if(entry){entry.direct=true;notify()}
   return job
 }
 function end(job,state='已完成'){
   const entry=live.get(job?.id)
   if(!entry?.direct)return
   finish(job);job.state=state
   const p=entry.project
   ;(p.atlasHistory??=[]).unshift({...job})
   notify()
 }
 function badge(job){
   const time=html(job)
   if(!time)return ''
   const done=Number.isFinite(job.elapsedMs)
   return '<span class="jobDuration">'+api.h(job.title||'生成')+' · <span class="clockPhase">'+(done?'用时':'已用')+'</span>'+time+'</span>'
 }
 return {start,finish,detach,html,current,begin,end,direct,badge}
}
