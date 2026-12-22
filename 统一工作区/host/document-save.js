// View-only clicks and playback ticks do not edit the document. A real save
// still includes the full view so that explicitly saved files recall it.
export function projectSignature(p,asset){
 // Receipt acknowledgements are internal bookkeeping, not an edit.
 const {current,scenes,atlasReleases,...project}=p
 // Library names live outside the project. Include editable labels without
 // traversing media, decoded frames or textures during the idle check.
 if(asset&&Array.isArray(project.files))project.files=project.files.map(id=>{
   const entry=asset(id)
   return entry?[id,entry.name,entry.explicitName]:id
 })
 return JSON.stringify({...project,scenes:Object.values(scenes).map(scene=>{
   const {cameraUI,pip,layer,hideStart,selection,selectionSet,modelSelection,preview,last,focus,
     pid,movie,paths,...rest}=scene
   return {...rest,paths:paths?.map(({t,view,outside,pip,...track})=>track)}
 })})
}

// Every write is serialized with Atlas checkpoints. Recheck the live document
// after packing so edits made while writing cannot be marked as saved.
export function automaticSaving(api,{dirty,write,busy,drain}){
 let timer,ready=false,failed=false,pointer=false
 const enabled=()=>ready&&api.U.autoSave===true
 function cancel(){clearTimeout(timer)}
 function schedule(){
   cancel()
   if(enabled())timer=setTimeout(saveWhenIdle,1000)
 }
 async function saveWhenIdle(){
   if(!enabled()||busy()||pointer||api.play||api.drag||api.tween){
     if(enabled())schedule()
     return
   }
   if(!dirty())return
   try{
     const ok=await write()
     if(!ok)throw Error('请检查保存位置')
     failed=false
     if(dirty())schedule()
   }catch(e){
     if(!failed)api.toastMsg('自动保存失败，当前更改仍在窗口中 · '+e.message)
     failed=true
   }
 }
 function start(){
   if(ready)return
   ready=true
   for(const event of ['click','input','change','keyup','wheel','drop','paste','focusout']){
     document.addEventListener(event,schedule,true)
   }
   document.addEventListener('pointerdown',()=>{pointer=true},true)
   const released=()=>{pointer=false;schedule()}
   for(const event of ['pointerup','pointercancel','blur'])window.addEventListener(event,released,true)
   // Asynchronous imports and editor commands may finish after the input event.
   // Never poll the large binary asset payloads.
   setInterval(()=>{if(enabled()&&!busy()&&!failed&&!pointer&&!api.play&&!api.tween&&!api.drag&&dirty())schedule()},10000)
 }
 async function flush(){
   cancel()
   document.activeElement?.blur()
   api.changes.finish()
   cancel()
   await drain()
   if(busy())return 'busy'
   if(!dirty())return 'clean'
   if(!enabled())return 'manual'
   try{
     if(!await write())return 'failed'
     await drain()
     if(busy())return 'busy'
     return dirty()?'changed':'saved'
   }catch(e){
     api.toastMsg('保存失败 · '+e.message)
     return 'failed'
   }
 }
 return {start,schedule,cancel,flush,reset(){cancel();failed=false}}
}
