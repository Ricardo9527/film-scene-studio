// ViewfinderStartPanel over the live Three.js stage. The existing photo,
// crop, generation and task flows own all files and Atlas submissions.
const starts=[
 ['multi','images','多图重建','选择同一地点、画面有重叠的两张或更多照片。'],
 ['single','image','从单图开始','选择一张照片，作为场景的起始画面。'],
 ['text','text','从文字开始','写下地点、光线和氛围，描述想创建的场景。'],
 ['model','box','直接开始建模','进入三维视图，添加几何体，搭建场景。']
]
const photoTypes='.png,.jpg,.jpeg,.webp'
export function installStart(api){
 if(!window.filmStudio||api.startFlow)return
 const {icon,$,dlg}=api
 const wrap=document.createElement('div')
 wrap.className='studioStartFrame'
 wrap.hidden=true
 wrap.innerHTML=`<section id="studioStart" hidden aria-labelledby="startTitle">
   <div><h2 id="startTitle">新建场景</h2><p>用照片重建场景，从文字生成起始图，或直接开始建模。</p></div>
   <div class="startProblem" hidden><span role="alert"></span><button type="button" data-a="pr:nativeOpen">打开其他工程…</button></div>
   <label>场景名称<input id="startName" aria-label="场景名称" maxlength="80" autocomplete="off" spellcheck="false"></label>
   <div class="startChoice">选择起点<button type="button" class="startResume" hidden></button><span data-tip="拖入或粘贴照片，确认裁切后再开始处理。">估深 2 分 / 张 ${icon('info',13)}</span></div>
   <div class="startCards">${starts.map(([key,img,title,hint])=>
     `<button type="button" data-start="${key}" aria-label="${title}">${icon(img,29)}<b>${title}</b><span>${hint}</span></button>`).join('')}</div>
 </section>`
 $('#desk').append(wrap)
 const panel=wrap.querySelector('#studioStart'),name=wrap.querySelector('input')
 const resume=wrap.querySelector('.startResume'),problem=wrap.querySelector('.startProblem')
 let owner=null,picking=null
 function restoreTask(s){
   const last=api.project.inputTasks?.findLast(job=>job.scene===s.id&&
     ['images2PosedRGBD','atlasTextToImage'].includes(job.task)&&!job.terminal&&!job.applied)
   resume.hidden=!last
   if(!last)return
   resume.dataset.a='pr:inputResume:'+last.id
   resume.textContent=last.photos?(last.task==='atlasTextToImage'?'查看候选图':'查看已定位照片'):('继续'+last.title)
 }
 function flow(action='refresh',notice=''){
   const s=api.S
   if(action==='done')s.hideStart=true
   const empty=!s.hideStart&&!s.cams.length&&!s.paths.length&&!s.models?.length&&!api.viewbar.selectedSplat()
   const show=!window.studioLaunching&&empty&&action!=='input'&&!api.inputInProgress?.(s)&&
     !['textStart','concepts','ma-crop','place','poseProgress'].includes(api.dialogKind)
   if(show){
     if(s!==owner||document.activeElement!==name)name.value=s.name
     restoreTask(s)
   }
   if(!show||s!==owner)problem.hidden=true
   if(show&&notice){
     problem.querySelector('span').textContent=notice
     problem.hidden=false
   }
   if(s!==owner)wrap.scrollTop=0
   owner=s
   if(wrap.hidden===!show)return
   panel.hidden=wrap.hidden=!show
   document.documentElement.classList.toggle('studio-starting',show)
   $('#middle').inert=show
   api.redraw()
 }
 api.startFlow=flow
 dlg.addEventListener('close',()=>flow())
 function confirmName(){
   if(api.S!==owner||wrap.hidden)return false
   const value=name.value.trim().replace(/[\\/:*?"<>|\u0000-\u001f]/g,'_')
   if(!value){api.toastMsg('请输入场景名称');name.focus();return false}
   name.value=value
   if(value===owner.name)return true
   api.rememberScene('重命名场景',owner)
   owner.name=value
   api.changes.finish()
   api.showTop()
   return true
 }
 name.addEventListener('change',confirmName)
 name.addEventListener('keydown',e=>{
   if(e.isComposing)return
   if(e.key==='Escape'){name.value=owner.name;name.blur()}
   if(e.key==='Enter'&&confirmName())name.blur()
 })
 async function choose(kind){
   if(picking===api.S||!confirmName())return
   if(kind==='model'){
     flow('done')
     $('#stage').focus({preventScroll:true})
     return
   }
   if(kind==='text')return api.doAction('job:textStart')
   const scene=api.S
   picking=scene
   try{
     const files=await api.pickFiles(photoTypes,kind==='multi')
     if(!files.length||api.S!==scene||wrap.hidden)return
     if(kind==='multi'&&files.length<2)return api.toastMsg('多图重建需要至少两张照片')
     await api.files.ingest(files)
   }finally{if(picking===scene)picking=null;flow()}
 }
 wrap.addEventListener('click',e=>{
   const b=e.target.closest('button[data-start]')
   if(b)choose(b.dataset.start).catch(api.handleError)
 })
 // The document handlers in projects.js deliberately ignore text fields.
 // Accept image files over the name too, leaving plain text paste untouched.
 name.addEventListener('dragover',e=>{if(e.dataTransfer.types.includes('Files'))e.preventDefault()})
 for(const kind of ['drop','paste'])name.addEventListener(kind,e=>{
   const files=Array.from((e.dataTransfer||e.clipboardData)?.files||[])
   if(!files.length)return
   e.preventDefault()
   if(picking!==api.S&&confirmName())api.files.ingest(files).catch(api.handleError).finally(()=>flow())
 })
}
