import {grids,labels,copy} from './core.js'
import {base64,readURL,fromBytes,poseFrom,refFor,id,decodeZ} from './resources.js'
import {runAtlas,readBatch,cancelAtlas,canCancelAtlas,persistAtlasResult} from './atlas-operation.js'

export function gridForInput(list){
 return grids.find(([w,h])=>list.length&&list.every(a=>a.width===w&&a.height===h))
}

export async function inputRequest(job,asset){
 if(job.task==='atlasComposePrompt'){
   const edited=asset(job.edited)
   if(edited?.ext!=='png'||!edited.url)throw Error('缺少本批改图')
   const body={frames:[{imageAsset:{assetId:'asset_0'}}]}
   if(job.prompt?.trim())body.prompt=job.prompt
   return {task:job.task,body,files:{asset_0:{bytes:base64(await readURL(edited.url))}}}
 }
 if(job.task==='atlasTextToImage'){
   if(!job.prompt?.trim()||!labels.includes(job.aspect)||![1,2,4].includes(job.count))throw Error('请检查提示词、画幅与张数')
   return {task:job.task,body:{prompt:job.prompt,aspectRatio:job.aspect,numSamples:job.count},files:{}}
 }
 if(job.task!=='images2PosedRGBD'||!job.inputs?.length||job.inputs.length>64)throw Error('一次定位需要 1 至 64 张照片')
 const list=job.inputs.map(asset),files={}
 if(list.some(a=>!a?.url))throw Error('缺少本批原片，请重新选择')
 const targetResolution=gridForInput(list)
 if(!targetResolution||list.some(a=>!['jpg','png'].includes(a.ext)))throw Error('请先将本批照片裁切为同一工作画幅')
 const frames=await Promise.all(list.map(async(a,i)=>{
   const assetId='asset_'+i
   files[assetId]={bytes:base64(await readURL(a.url))}
   return {imageAsset:{assetId}}
 }))
 return {task:job.task,files,body:{frames,targetResolution,canonicalizeToFirstFrame:false}}
}

// A retained photo owns its URL. Auxiliary maps and compositing inputs need
// only the decoded image, so their temporary URLs can be released immediately.
export async function atlasImage(api,{bytes,mime},K,photo){
 const url=fromBytes(bytes,mime||'image/png')
 try{
   if(photo)photo.url=url
   const image=await api.image(photo||{url})
   const {naturalWidth:w,naturalHeight:h}=image
   if(!(w>0&&h>0))throw Error('Atlas 照片尺寸无效')
   if(K&&(K.width!==w||K.height!==h))throw Error('照片与标定不匹配')
   return image
 }finally{if(!photo)URL.revokeObjectURL(url)}
}

export async function atlasPhoto(api,output,frame,calibrated=false){
 const a={id:id('photo'),kind:'photo'}
 if(calibrated){
   const camera=copy(frame.camera)
   if(!camera?.extrinsics||!camera.intrinsics)throw Error('缺少 Atlas 相机标定')
   camera.extrinsics.coordinateSystem=(camera.extrinsics.coordinateSystem??'rub').toLowerCase()
   a.pose=poseFrom(camera);a.K=camera.intrinsics
   if(!gridForInput([a.K])||![a.K.fx,a.K.fy].every(Number.isFinite)||
      Math.abs(Math.hypot(...camera.extrinsics.quaternion)-1)>1e-5)throw Error('照片与标定不匹配')
 }
 const picture=async({bytes})=>{
   a.ext=bytes.startsWith('/9j/')?'jpg':bytes.startsWith('iVBOR')?'png':bytes.startsWith('UklGR')?'webp':null
   if(!a.ext)throw Error('Atlas 返回的照片格式无法识别')
   return atlasImage(api,{bytes,mime:a.ext==='jpg'?'image/jpeg':'image/'+a.ext},a.K,a)
 }
 const auxiliary=async file=>{await atlasImage(api,file,a.K);return file.bytes}
 try{
   const [image,z,conf,mask]=await readBatch([
     output(frame.imageAsset,picture),
     calibrated&&output(frame.depth?.depthAsset,({bytes})=>({bytes,d:decodeZ(bytes,a.K)})),
     calibrated&&frame.depth?.confidenceAsset&&output(frame.depth.confidenceAsset,auxiliary),
     calibrated&&frame.maskAsset&&output(frame.maskAsset,auxiliary)])
   a.width=image.naturalWidth;a.height=image.naturalHeight
   if(calibrated){
     a.exr=z.bytes;a.d=z.d;a.confidence=conf;a.mask=mask
     a.depthSource='Atlas · 线性 EXR'
     a.pose.depth=refFor(a).pose.depth
     delete a.d
   }
   return a
 }catch(e){if(a.url)URL.revokeObjectURL(a.url);throw e}
}

export function createAtlasInput(api,place,placeCommit,cropForEstimate){
 const studio=globalThis.window?.filmStudio===true&&!!api.atlas
 let candidate=null
 const {btn,h,gap,toastMsg,asset}=api
 const running=new Set(),receiving=new WeakMap()
 api.inputInProgress=scene=>(api.project.inputTasks||[]).some(j=>j.scene===scene.id&&running.has(j)&&['images2PosedRGBD','atlasTextToImage'].includes(j.task))
 let preview=null
 const ownsPreview=scope=>preview===scope&&api.project===scope.project&&api.S.id===scope.job.scene&&api.dialogKind==='poseProgress'
 function status(scope,text){
   if(!ownsPreview(scope))return
   const label=api.$('#poseStatus')
   if(label)label.textContent=text
   const meter=api.$('#dlg.poseProgress progress')
   if(meter&&scope.job.progress>0)meter.value=scope.job.progress
 }
 function showProgress(scope,failure=''){
   const {job,project}=scope
   if(!studio||job.task!=='images2PosedRGBD'||api.project!==project||api.S.id!==job.scene)return
   if(failure&&!ownsPreview(scope))return
   preview=scope
   const images=job.inputs.map(asset).filter(a=>a?.url)
   const image=images[0]
   const strip=images.length>1?'<div class="poseStrip">'+images.map(a=>'<img alt="'+h(a.name)+'" src="'+h(a.url)+'">').join('')+'</div>':''
   const action=job.operation&&!job.terminal?btn('pr:inputResume:'+job.id,'继续原任务','','primary'):btn('pr:inputReopen','返回裁切','','sub')
   const detail=failure?'照片仍保留在本工程素材库。':'可以转到后台处理，在顶栏的后台任务中查看进展。'
   const body=(image?'<img id="poseImage" src="'+h(image.url)+'" alt="'+h(image.name)+'">':'')+strip+
     '<div class="renderTime"><div id="poseStatus" role="status">'+h(failure||(job.operation?'正在继续原任务…':'正在准备照片…'))+'</div>'+(api.jobClock?.html(job)||'')+'</div>'+
     (failure?'':'<progress aria-label="照片处理进度"></progress>')+'<p class="note">'+detail+'</p>'
   api.showDialog('poseProgress','照片定位 · '+job.count+' 张',body,failure?btn('close','返回')+gap+action:gap+btn('close','后台处理','','sub'),'poseProgress')
 }

 const entries=()=>[...api.projects.values()].flatMap(project=>(project.inputTasks||[]).map(job=>({job,project,scene:project.scenes[job.scene]})))
 const locate=key=>entries().find(({job})=>job.id===key)
 const update=()=>{
   api.pipeline.update()
   api.startFlow?.('refresh')
   if(api.dialogKind==='jobs')api.pipeline.jobs()
 }
 const remove=({job,project})=>{
   project.inputTasks=project.inputTasks.filter(j=>j!==job)
   update()
 }
 api.inputTaskCount=()=>api.atlas?entries().length:0
 api.inputTaskRows=()=>!api.atlas?'':entries().map(({job,project,scene})=>{
   const busy=running.has(job),act=(action,title)=>btn('pr:input'+action+':'+job.id,title,'','sub')
   const ready=!!job.photos
   return '<article class="jobRow"><b>'+h(job.title)+'　'+h(job.count)+' 张</b><small>'+h(project.name+' / '+(scene?.name||'已移除的场景'))+'</small><small>'+
     h(busy?(receiving.get(job)||(job.operation?'Atlas 处理中':'正在提交')):job.error||(ready?'已入库':'等待继续'))+'</small>'+(api.jobClock?.html(job)||'')+
     (busy?(canCancelAtlas(job)?act('Cancel','取消在线任务'):''):(scene&&!job.terminal?act('Resume',job.applied?'继续保存':ready?'查看照片':job.operation?'继续原任务':'重新确认提交'):'')+act('Dismiss','移除记录'))+'</article>'
 }).join('')
 function inspect(scope){
   const {job,project,scene}=scope
   if(api.project!==project||api.S!==scene)return
   const photos=job.photos.map(asset).filter(a=>a?.url)
   if(!photos.length)return toastMsg('本批照片已从素材库移除')
   if(job.task==='images2PosedRGBD'){
      remove(scope);return place(photos)
   }
   const rounds=(project.inputTasks||[]).filter(j=>j.scene===scene.id&&j.task==='atlasTextToImage'&&j.aspect===job.aspect&&j.photos)
   if(studio){
     const selected=candidate?.job===job&&asset(job.photos[candidate.index])?.url?candidate.index:job.photos.findIndex(k=>asset(k)?.url)
     candidate={job,index:selected}
     const versions=rounds.length>1?'<div class="studioRounds">'+rounds.map((v,i)=>btn('pr:inputResume:'+v.id,'第 '+(i+1)+' 轮','','sub',v===job?'aria-current="true"':'')).join('')+'</div>':''
     const gallery=job.photos.map((k,i)=>{
       const a=asset(k)
       return a?.url?btn('pr:inputPick:'+job.id+':'+i,'<img src="'+h(a.url)+'" alt="'+h(a.name)+'">','候选图 '+(i+1),'studioCandidate','aria-pressed="'+(selected===i)+'"'):''
     }).join('')
     return api.showDialog('concepts','选择起始图 · '+job.aspect,versions+
       (api.jobClock?.badge?.(job)||'')+'<p class="note">'+h(job.prompt)+'</p><div class="studioCandidates">'+gallery+'</div><p class="note">候选图已保存到素材库。调整构图后，点「开始处理」进行估深定位，每张 2 积分。</p>',
       btn('close','稍后选择')+gap+btn('job:textStart','再次生成','','sub')+btn('pr:inputContinue:'+job.id,'继续','','primary'),'studioConcepts')
   }
   api.showDialog('concepts','选一张起始图 · '+job.aspect,rounds.reverse().map(j=>
     '<p class="note">'+h(j.prompt)+'</p><div class="styleGrid" style="grid-template-columns:repeat('+(j.photos.length===1?1:2)+',1fr)">'+j.photos.map((k,i)=>{
       const a=asset(k)
       return a?.url?btn('pr:inputPick:'+j.id+':'+i,'<img style="object-fit:contain" alt="'+h(a.name)+'" src="'+h(a.url)+'">','选择后裁切','stylePic','style="aspect-ratio:'+Number(a.width)+'/'+Number(a.height)+';max-height:45vh"'):''
     }).join('')+'</div>').join('')+'<p class="note">候选已存入素材库。选择后可裁切，估深定位单独确认。</p>',
     btn('job:textStart','再生成一轮')+gap+btn('close','稍后选择','','sub'))
 }
 async function persistResult(scope){
   const {job,project,scene}=scope
   if(job.placed||job.task==='atlasGenerate'||job.task==='atlasComposePrompt')remove(scope)
   delete job.applied
   let result
   try{result=await persistAtlasResult(api,project,scene,job.operation)}finally{
     if(!result?.saved){
        job.applied=true
        if(!project.inputTasks.includes(job))project.inputTasks.push(job)
        job.error='结果已回填，请继续保存工程'
        toastMsg(job.error)
     }
   }
   if(result.saved&&!result.released)toastMsg('结果已保存，将在重开工程时重试清理本地回执。')
 }
 function logResult({job,project,scene}){
   const estimate={atlasTextToImage:40,images2PosedRGBD:2,atlasGenerate:50,atlasComposePrompt:20}[job.task]*job.count
   api.jobClock?.finish(job)
   const entry={id:job.id,time:Date.now(),elapsedMs:job.elapsedMs,project:project.id,projectName:project.name,scene:job.scene,
     sceneName:scene.name,title:job.title,subject:job.main?'机位 '+job.main:job.count+' 张',operation:job.operation,
     state:'已完成',estimate,text:job.text}
   ;(project.atlasHistory??=[]).unshift(entry)
   if(api.project===project&&api.S!==scene)api.resultReady?.(project)
 }
 api.reconnectInputs=claim=>Promise.all(entries().filter(({job,project})=>project===api.project&&
   ['images2PosedRGBD','atlasTextToImage','atlasGenerate','atlasComposePrompt'].includes(job.task)&&
   claim(job)).map(scope=>execute(scope,undefined,undefined,true)))
 async function execute(scope,approval,onStarted,background=false){
   const {project,job}=scope
   if(running.has(job)||job.photos&&!job.applied||job.terminal)return
   const scene=project.scenes[job.scene]
   if(!scene)return toastMsg('来源场景已移除')
   const source=k=>project.files.includes(k)?asset(k):null
   let downloading=false
   function onRetry(seconds){
     const label=seconds>0?'Atlas 限流 · '+seconds+' 秒后自动重试':downloading?'正在下载结果…':'Atlas 处理中'
     if(receiving.get(job)===label)return
     receiving.set(job,label);status(scope,label)
     if(api.dialogKind==='jobs')api.pipeline.jobs()
   }
   const call=message=>{
     if(message.action==='submit')status(scope,'正在保存工程并提交照片…')
     if(message.action==='wait')status(scope,'正在定位机位并估算深度…'+(job.progress>0?' '+Math.round(job.progress*100)+'%':''))
     if(message.action==='output'&&!downloading){downloading=true;onRetry(0)}
     return api.atlas(message,{project,scene,onRetry,approval:message.action==='submit'?approval:undefined})
   }
   running.add(job);delete job.error
   api.jobClock?.start(job,project)
   onStarted?.(job)
   api.pipeline.refreshFooter?.()
   if(!background&&!job.applied)showProgress(scope)
   update()
   let savedOperation=job.operation
   try{
     if(job.applied)return await persistResult(scope)
     const edit=job.task==='atlasGenerate'
     const result=await runAtlas(call,job,()=>edit?api.replacementRequest(job,source):inputRequest(job,source),async()=>{
       update()
       if(job.operation!==savedOperation){
          savedOperation=job.operation
          if(!await api.persistAtlas?.(project))toastMsg('任务号尚未存入工程，请在退出前保存')
       }
     })
     const live=()=>api.projects.get(project.id)===project&&project.inputTasks?.includes(job)&&project.scenes[job.scene]
     if(!live())throw Error('来源工程、场景或任务已移除。')
     if(job.task==='atlasComposePrompt'){
        const text=result.response.enhancedPrompt
        if(!text?.trim())throw Error('Atlas 未返回改图提示词，请继续原任务')
        job.text=text
        logResult(scope)
        if(job.purpose==='atmosphere')api.receiveAtmospherePrompt(scope)
        else api.receiveReplacementPrompt(scope)
        return await persistResult(scope)
     }
     const rows=result.response.frames
     if(!Array.isArray(rows)||rows.length!==job.count)throw Error('返回照片数量与本批不符，请继续原任务')
     if(edit){
        await api.receiveReplacement(scope,result)
        logResult(scope)
        return await persistResult(scope)
     }
     const posed=job.task==='images2PosedRGBD'
     const settled=await Promise.allSettled(rows.map(row=>atlasPhoto(api,result.output,row,posed)))
     const photos=settled.map(r=>r.value)
     const failure=settled.find(r=>r.status==='rejected')
     if(!live()||failure||posed&&photos.some(a=>a.width!==job.size[0]||a.height!==job.size[1])){
        for(const a of photos)if(a?.url)URL.revokeObjectURL(a.url)
        if(!live())throw Error('来源工程、场景或任务已移除。')
        throw failure?.reason||Error('返回照片与目标网格不符，请继续原任务')
     }
     const dest=project.scenes[job.scene]
     for(const [i,a] of photos.entries()){
        Object.assign(a,{name:posed?(source(job.inputs[i])?.name||'照片 '+(i+1))+' · 已定位':'起始图 '+(i+1),
          scene:job.scene,sceneName:dest?.name||scene.name,source:posed?'Atlas · 照片定位':'Atlas · 文字生图',
          prompt:job.prompt||'',enhanced:result.response.promptsUsed?.[i]||result.response.promptUsed||'',
          parentAsset:job.inputs?.[i],operation:job.operation,batch:job.id})
        api.addAsset(a,project)
     }
     job.photos=photos.map(a=>a.id)
     const here=!background&&api.project===project&&api.S===dest&&(!api.dlg.open||ownsPreview(scope))
     if(posed&&(here||background&&job.anchor&&api.project===project)){
        placeCommit(false,photos,job.anchor,background?dest:null)
        job.placed=true
        if(preview===scope)preview=null
     }else if(here){api.jobClock?.finish(job);inspect({...scope,scene:dest})}
     else toastMsg(project.name+' / '+scene.name+' · '+job.title+'完成，已存入素材库')
     logResult(scope)
     await persistResult(scope)
   }catch(e){
     api.jobClock?.finish(job)
     if(!job.operation&&/已取消本次生成/.test(e.message||e)){
        remove(scope)
        // A declined native sheet follows a successful pre-submit checkpoint.
        // If the file picker itself was cancelled, do not open it again.
        if(/^已取消本次生成/.test(e.message||e))await api.persistAtlas?.(project)
        if(ownsPreview(scope))return showProgress(scope,'已取消本次生成')
        return toastMsg('已取消本次生成')
     }
     if(api.projects.get(project.id)!==project||!project.inputTasks?.includes(job))return
     job.error=e.message||String(e)
     if(job.terminal)await persistAtlasResult(api,project,scene,job.operation)
     if(ownsPreview(scope))showProgress(scope,job.error)
     else toastMsg(job.title+' · '+job.error+(job.operation&&!job.terminal&&!job.applied?' · 可在后台任务继续':''))

   }finally{api.jobClock?.finish(job);receiving.delete(job);running.delete(job);api.pipeline.refreshFooter?.();update()}
 }
 function start(fields,approval,onStarted){
    const project=api.project,scene=api.S
    if(fields.task==='images2PosedRGBD'||fields.task==='atlasTextToImage'){
       const prior=project.inputTasks?.find(j=>j.scene===scene.id&&j.task===fields.task&&!j.terminal&&!j.photos&&
         (j.task==='images2PosedRGBD'?JSON.stringify(j.inputs)===JSON.stringify(fields.inputs):
          j.prompt===fields.prompt&&j.aspect===fields.aspect&&j.count===fields.count))
       if(prior){
         if(running.has(prior))return toastMsg('这批输入正在处理，请查看后台任务')
         return execute({project,scene,job:prior})
       }
    }
    const job={id:id('input'),scene:scene.id,...fields}
    ;(project.inputTasks??=[]).push(job)
    return execute({project,scene,job},approval,onStarted)
 }
 api.startReplacementPrompt=(fields,onStarted)=>{
   const project=api.project,scene=api.S
   const job=project.inputTasks?.find(j=>j.task==='atlasComposePrompt'&&j.scene===scene.id&&j.purpose===fields.purpose&&j.edited===fields.edited&&j.prompt===fields.prompt&&!j.terminal&&!j.applied)
   if(job){job.request=fields.request;return execute({project,scene,job},undefined,onStarted)}
   return start({...fields,task:'atlasComposePrompt',title:fields.purpose==='atmosphere'?'氛围提示词':'改图提示词',count:1},undefined,onStarted)
 }
 api.startAtlasReplacement=(fields,onStarted)=>start({...fields,task:'atlasGenerate',title:'局部修改',count:1},undefined,onStarted)
 api.startAtlasText=({prompt,aspect,count})=>start({task:'atlasTextToImage',title:'文字生图',prompt,aspect,count})
 return {
   closeProgress(){preview=null},
   estimate(list,anchor,approval){
     if(list.length>64)return toastMsg('一次最多定位 64 张照片，请在素材库分批选择')
     if(!gridForInput(list)||list.some(a=>!['png','jpg'].includes(a.ext)))return api.files.action('pr:crop')
     api.closeDialog()
     return start({task:'images2PosedRGBD',title:'照片定位',inputs:list.map(a=>a.id),count:list.length,size:gridForInput(list),anchor:copy(anchor)},approval)
   },
   async action(action,key,index){
     if(action==='inputReopen'&&preview&&ownsPreview(preview)){
       const {job}=preview
       const list=job.inputs.map(asset)
       if(list.some(a=>!a?.url))return toastMsg('照片已从素材库移除')
       return cropForEstimate(list,job.anchor)
     }
     const scope=locate(key)
     if(!scope)return
     if(action==='inputCancel')return cancelAtlas(api,scope.job,scope)
     if(running.has(scope.job))return
     const {job,project}=scope
     if(action==='inputDismiss')return api.confirm('移除这条任务记录？','已保存的照片保留在素材库。移除记录不会取消在线任务。',()=>{remove(scope);return api.persistAtlas?.(project)})
     if(studio&&action==='inputContinue'){
       if(api.project!==project||api.S.id!==job.scene||candidate?.job!==job)return
       const a=asset(job.photos[candidate.index])
       if(!a?.url)return toastMsg('请先选择候选图')
       await cropForEstimate([a],copy(api.nowCam()),{back:()=>inspect(scope),aspect:job.aspect})
       return
     }
     if(action==='inputPick'){
       if(api.project!==project||api.S.id!==job.scene)return
       const a=asset(job.photos[index])
       if(!a?.url)return toastMsg('候选已移除')
       if(studio){
         candidate={job,index:+index}
         for(const b of api.all('.studioCandidate'))b.setAttribute('aria-pressed',String(b.dataset.a.endsWith(':'+index)))
         return
       }
       await api.media.crop([a])
       if(!job.applied&&api.project===project&&api.dialogKind==='ma-crop')remove(scope)
       return
     }
     if(!job.photos||job.applied){api.closeDialog();return execute(scope)}
     api.closeDialog()
     if(api.project!==project)await api.selectProject(project,false)
     if(api.S.id!==job.scene)await api.switchScene(job.scene)
     inspect({...scope,scene:project.scenes[job.scene]})
   }
 }
}
