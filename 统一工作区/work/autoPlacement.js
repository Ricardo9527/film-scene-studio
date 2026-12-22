import {outputOf} from './core.js'
import {snapshotForPlan} from './planCapture.js'
import {runPlanner} from './planTask.js'

const phases={
  surface:'正在分析可见表面…',candidate:'正在检查机位、遮挡和视角重叠…',
  rank:'正在挑选互相补足的视角…'
}
const yieldToPage=()=>new Promise(done=>setTimeout(done,0))

export function autoPlacement(api,addPose){
 const {$,formInput,showDialog,closeDialog,ok,toastMsg}=api
 let task=null
 function cancel(){
   task?.abort()
   task=null
 }
 function open(){
   cancel()
   const s=api.S,n=api.active().length,has=api.model.hasMesh(s)
   const src=[has?'白模':'',n?n+' 张空间参考':''].filter(Boolean).join('和 ')
   const info=src?'用'+(has?'':' ')+src+'补足视角，保留现有 '+s.cams.length+' 个机位。':'请先启用带深度和标定的空间参考，或添加白模。'
   showDialog('autoCam','自动布置机位',
     formInput('howMany','最多新增（个）',6,'type="number" min="1" step="1" autofocus aria-describedby="planInfo planStatus"')+
     '<p id="planInfo" class="note">'+info+'<br>只加入待拍列表，整批可撤销。</p>'+
     '<p id="planStatus" class="note" role="status" aria-live="polite" hidden></p>',
     ok('st:plan','布置机位'))
   $('[data-a="st:plan"]').disabled=!src
 }
 async function run(){
   if(task||api.dialogKind!=='autoCam')return
   const input=$('#howMany'),submit=$('[data-a="st:plan"]'),status=$('#planStatus')
   const current=api.S,count=Number(input.value)
   const valid=()=>api.dlg.open&&api.S===current&&api.dialogKind==='autoCam'&&status.isConnected
   function explain(text){
     if(!valid())return
     status.hidden=false;status.textContent=text
   }
   if(!Number.isSafeInteger(count)||count<1){
     input.setAttribute('aria-invalid','true')
     input.focus();input.select();explain('请输入大于 0 的整数。');return
   }
   input.removeAttribute('aria-invalid')
   const refs=api.active(),has=api.model.hasMesh(current)
   if(!refs.length&&!has)return explain('请先启用空间参考或添加白模。')
   const run=task=new AbortController()
   const alive=()=>valid()&&task===run&&!run.signal.aborted
   const update=phase=>{if(alive())explain(phases[phase])}
   const restore=()=>{
     if(!alive())return
     task=null;input.disabled=false;submit.disabled=false;submit.textContent='布置机位'
     input.focus();input.select()
   }
   input.disabled=true;submit.disabled=true;submit.textContent='布置中…'
   api.dlg.querySelector('.dlgFoot [data-a="close"]')?.focus()
   update('surface')
   try{
     const packet=snapshotForPlan({
       cams:current.cams,refs,group:has?api.model.group(current):null,
       nodes:current.models,ground:current.ground,format:current.format,count
     })
     const result=await runPlanner(packet,run.signal,update)
     if(!alive())return
     const {poses,stats}=result
     if(!poses.length){
       explain(stats.white||stats.cloud?'没找到能补足视角的可用机位。可换个角度先加一台，或调整空间参考。':'没有可用的表面。请检查白模是否可见，或启用带有效深度的照片。')
       return
     }
     // Capture on the existing renderer. Neither cameras nor history change
     // until all thumbnails are ready and the request still owns the dialog.
     const previews=[],fmt=outputOf(current)
     const options={asyncPixels:true,width:240,height:Math.round(240/fmt.aspect),layer:refs.length?'cloud':'geo',refs}
     for(const [i,pose] of poses.entries()){
       explain('正在预览机位 '+(i+1)+' / '+poses.length+'…')
       await yieldToPage()
       if(!alive())return
       const frame=await api.capture(pose,options)
       if(!alive())return
       previews.push(frame?.toDataURL('image/jpeg',.9))
     }
     if(!alive())return
     task=null
     api.leaveMotion()
     api.remember('自动布置 '+poses.length+' 个机位')
     const added=poses.map(pose=>addPose(pose))
     added.forEach((c,i)=>{if(previews[i])api.thumbs.set(c.identity,previews[i])})
     current.selectionSet=added.map(c=>c.id)
     current.selection={type:'cam',id:added[0].id}
     current.last=null;current.preview=null
     closeDialog()
     api.U.showCams=true;api.U.fold=false;api.U.left='cam';api.U.right='props'
     api.render()
     $('[data-tile="'+added[0].id+'"]')?.scrollIntoView({block:'nearest',inline:'start'})
     toastMsg('已新增 '+added.length+' 个待拍机位'+(added.length<count?'，其余视角重复或衔接不足':'，原机位已保留'))
   }catch(error){
     if(error?.name==='AbortError'||run.signal.aborted)return
     if(!alive()){api.handleError?.(error);return}
     console.error('自动布置机位',error)
     explain('当前场景未能完成布置，原机位已保留。请检查模型和参考后重试。')
   }finally{restore()}
 }
 return {open,run,cancel}
}
