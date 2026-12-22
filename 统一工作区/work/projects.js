import {keyLabel} from './keyLabels.js'
import {packWorkspace as pack,urlProps} from './workspacePack.js'
import {calibrated} from './media-projection.js'
import {createAtlasInput} from './atlas-input.js'
import {Vector3,Box3,Quaternion,Euler,Matrix4} from '@film/vendor/three.module.js'
import {zipSync,unzipSync} from '@film/vendor/libs/fflate.module.js'
import {nearestFormat} from "./core.js"
import {id,base64,toBytes,readURL,imageOf,fromBytes,refFor,loadBundle,bundle} from './resources.js'
import {angles,copy,location,forward,matrix,vec,clamp,qOf,rad} from './core.js'
import {looking} from './space.js'
import {meshSources,readMeshBatches} from './projectMeshes.js'
const encoder=new TextEncoder()
const time=t=>new Date(t).toLocaleString('zh-CN',{hour12:false})

const validName=s=>s?.trim().replace(/[\\/:*?"<>|\u0000-\u001f]/g,'_')
const downloadFormats=[['rgb','照片成片'],['raw','原片'],['depth','灰度深度 PNG'],['exr','米制深度 EXR'],['id','ID 图'],['voxel','体素'],['video','视频 MP4'],['motion','运镜 JSON'],['archive','空间参考包'],['splat','高斯 SPZ'],['ply','高斯 PLY'],['model','白模场景 GLB']]
export default function create(api){
 const {$,all,h,icon,ib,btn,option,tick,row,sel,range,formInput,gap,sep,pad,toastMsg,confirm,popup,showDialog,closeDialog,refreshScene,asset,assets,addAsset,saveAs,ok,render}=api
 let replay=null,importBatch=[],exportList=null,outScope='scene',search=[],backups=new Map(),lastSaved=new WeakMap(),lastPlacement=null
 const studio=globalThis.window?.filmStudio===true&&!!api.atlas
 const online=createAtlasInput(api,place,placeCommit,cropForEstimate)
 const disabled=(test,tip)=>test?'':' disabled title="'+h(tip||'当前不可用')+'"'
 const siblings=()=>Object.values(api.scenes)
 const selected=()=>api.S.cams.filter(c=>api.studio.selected(c))
 const preview=s=>asset(s.cover)?.url||asset(s.cams.find(c=>c.id===s.last)?.asset)?.url||asset(s.cams.find(c=>c.asset)?.asset)?.url
 const pButton=(action,t,ico,k='')=>option('pr:'+action,t,ico,k)
 function top(){
  const {U,S,project}=api
  const mark='<svg viewBox="0 0 26 23" width="22" height="21" fill="currentColor" aria-hidden="true"><path d="M1 1h24l-3.5 5H1zm0 8h18.6L16 14H1zm0 8h13l-3.6 5H1z"/></svg>'
  const projectTitle=studio
    ?'<span class="project trim" title="'+h(project.name)+'">'+h(project.name)+'</span>'
    :ib('pr:home','chevron-left','返回场景选择')+btn('pr:menu:project','<span class="trim">'+h(project.name)+'</span>','工程菜单','project')
  $('#top').innerHTML=(studio?'':btn('pr:menu:main',mark+'<strong>Film Scene</strong>'+api.chevron,'Film Scene 菜单','brand')+sep)+
   ib('toggleLeft','panel-left',U.lHide?'展开左栏|⇧ `':'收起左栏|⇧ `',U.lHide?'dim':'',17)+
   '<div class="crumb">'+projectTitle+'<i>/</i>'+
   btn('pr:menu:scene',(studio?'':icon(S.light==='night'?'moon':'sun',14))+'<span class="trim">'+h(S.name)+'</span>'+api.chevron,studio?'切换与管理场景 · '+S.name:'切换场景','sceneName')+'</div>'+
   gap+'<span class="local" data-tip="本地交互原型 · 生成采用本地预演">'+icon('cloud-off',13)+'本地原型</span>'+sep+
   ib('pr:commands','search','搜索命令|⌘ K','topSearch',16)+btn('lib:browse',icon('images')+'<span>素材库</span>','工程素材库','topword')+
   btn('job:jobs',icon('list-checks',17)+'<span id="jobCount"></span>','后台任务','ib jobsBtn')+btn('pr:export',icon('arrow-up-from-line',15)+'<span>导出</span>','全局导出','topword')+sep+
   ib('toggleRight','panel-right',U.rHide?'展开右栏|`':'收起右栏|`',U.rHide?'dim':'',17)
  document.title=project.name+' · '+S.name+' · Film Scene'
 }
 const projectMenu=()=>pButton('projectNew','新建工程…','folder-plus','⌘N')+pButton('projectOpen','打开原型工程…','folder-open','⌘O')+
  pButton('save','保存原型副本…','save','⌘S')+pButton('backup','备份与恢复…','history')+'<hr>'+
  pButton('import','导入照片与空间参考…','image-plus','⌘I')+option('md:import','导入模型…','box')+option('pr:path','导入相机路径…','spline')+
  option('md:exportChisel','导出布景 .chisel…','box')+pButton('export','导出…','arrow-up-from-line')+'<hr><span class="popTitle">最近工程</span>'+
  [...api.projects.values()].reverse().map(p=>pButton('project:'+p.id,p.name,p===api.project?'check':'folder')).join('')
 const mainMenu=()=>pButton('home','场景首页','layers')+pButton('commands','搜索命令…','search','⌘K')+
   '<hr>'+pButton('file','文件与工程…','folder-open')+pButton('edit','编辑…','pencil')+pButton('views','视图…','eye')+pButton('replay','回放场景编辑','history')+
   '<hr>'+option('job:jobs','后台任务','list-checks')+option('job:usage','消耗记录','history')+
   pButton('prefs','偏好设置…','settings-2','⌘,')+pButton('help','帮助与快捷键','keyboard','?')
 const coverShot=s=>s.cams.find(c=>c.id===s.last)?.asset
 const sceneMenu=()=>{
  const rows=siblings().map(s=>btn('pr:switch:'+s.id,(preview(s)?'<img alt="" src="'+h(preview(s))+'">':icon('box'))+'<span class="trim">'+h(s.name)+'</span>'+gap+(s.id===api.S.id?icon('check',14):''),studio?s.name:'','sceneRow',(studio?'title="'+h(s.name)+'" ':'')+(s===api.S?'aria-current="true"':''))).join('')
  const actions=pButton('new','新建场景…','plus')+pButton('clone','复制场景…','copy')+pButton('rename','重命名当前场景…','pencil')+
    (api.S.cams.some(c=>c.asset)?pButton('world','整场换景…','moon'):'')
  if(!studio)return rows+'<hr>'+actions+pButton('home','管理场景…','layout-grid')
  const choice=(act,label,ico,enabled,reason)=>pButton(act,label,ico).replace('<button ','<button '+disabled(enabled,reason))
  return '<div class="sceneList">'+rows+'</div><hr>'+actions+
    choice('cover','设当前照片为封面','image',coverShot(api.S),'请先选择已拍照片')+
    '<hr>'+choice('delete','删除当前场景…','trash-2',siblings().length>1,'请保留至少一个场景')
 }
 function empty(){
   const {S}=api
   const box=$('#emptyStart')
   if(!box)return
   box.hidden=!!(S.cams.length||api.model.hasMesh?.(S)||S.splat||S.paths.length||S.hideStart)
   if(!box.hidden)box.innerHTML='<div><b>从哪里开始？</b>'+gap+ib('pr:hideStart','x','隐藏起步提示','',14)+'</div><div>'+
      btn('pr:import',icon('image-plus',15)+'导入照片','','sub')+btn('job:textStart',icon('type',15)+'文字生图','','sub')+btn('md:add',icon('box',15)+'手动搭建','','sub')+'</div>'+
      btn('pr:example',icon('boxes',14)+'试用光廊白模示例','','full')
 }
 function home(){
  if(studio)return extraMenu('scene',$('#top .sceneName'))
  api.viewer.finish?.();const list=siblings()
  showDialog('home',api.project.name,'<div class="homeHero">'+btn('pr:menu:project',icon('folder-open',15)+'工程'+api.chevron,'工程菜单','sub')+
    gap+btn('pr:new',icon('plus')+'新建场景','','sub')+'</div><div class="homeList">'+list.map(s=>{
     const url=preview(s)
     return '<article class="homeCard '+(s===api.S?'here':'')+'" data-scene="'+s.id+'">'+btn('pr:switch:'+s.id,
       (url?'<img src="'+h(url)+'" alt="">':'<div class="emptyPhoto">'+icon('box',28)+'</div>')+
       '<div><b class="trim">'+h(s.name)+'</b><small>'+s.cams.length+' 个机位　'+s.paths.length+' 条运镜</small></div>','','homeFace')+
       ib('pr:sceneMore:'+s.id,'ellipsis','场景操作','sceneMore')+'</article>'
    }).join('')+'</div>','<small>项目内的照片可以复用。场景副本独立编辑。</small>'+gap+btn('close','返回工作区','','sub'),'homeDlg')
 }
 function more(s,b){
  const item=(act,name,ico)=>pButton(act+':'+s.id,name,ico)
  popup('home-more'+s.id,b,item('switch','打开','arrow-right')+item('rename','重命名…','pencil')+item('clone','复制场景…','copy')+item('cover','设当前照片为封面','image')+
    '<hr>'+item('delete','删除场景…','trash-2').replace('<button ','<button '+disabled(siblings().length>1,'请保留至少一个场景')))
 }
 function askName(k,s=api.S){
  const title={rename:'重命名场景',new:'新建场景',clone:'复制场景',projectNew:'新建工程'}[k]
  const n=k==='rename'?s.name:k==='new'?'场景 '+pad(siblings().length+1):k==='clone'?s.name+' 副本':'新工程'
  showDialog('name',title,formInput('projectValue',k==='projectNew'?'工程名称':'场景名称',n,'maxlength="80" autofocus')+
   (k==='projectNew'?'<p class="note">进入场景 01。原型使用独立的本地文件，不会改写 .filmscene。</p>':''),ok('pr:named:'+k+':'+s.id,k==='rename'?'保存':'创建'))
 }
 function named(k,s){
   const value=validName($('#projectValue').value)
   if(!value)return toastMsg('请输入名称')
   if(k==='projectNew'){
     if([...api.projects.values()].some(p=>p.name===value))return toastMsg('当前已有同名工程')
     const sc=api.makeScene('day','场景 01',true)
     const p={name:value,id:id('pr'),scenes:{[sc.id]:sc},current:sc.id,files:[],hidden:[],favorites:[],options:{}}
     api.projects.set(p.id,p);closeDialog();api.selectProject(p,false);return
   }
   closeDialog()
   if(k==='rename'){
    api.rememberScene('重命名场景',s);s.name=value;api.changes.finish();render();return
   }
   return addScene(value,k==='clone'?s:null)
 }
 function addScene(value,source){
   const sc=source?api.cloneScene(value,source):api.makeScene('day',value,true)
   api.scenes[sc.id]=sc;api.U.left='objects';return api.switchScene(sc.id)
 }
 function importPicker(){
   if(studio)return choose('.png,.jpg,.jpeg,.webp,.zip,.spz',ingest,true)
   showDialog('import','导入素材','<div id="dropHere" class="dropHere">'+icon('image-plus',33)+'<b>拖入照片、空间参考 ZIP 或 SPZ</b><small>支持 JPEG、PNG、WebP，或直接粘贴</small>'+
     btn('pr:choose','选择文件…','','sub')+'</div><div class="importRow">'+btn('pr:path','相机路径 FBX / JSON','','sub')+btn('md:import','导入模型…','','sub')+'</div>'+
     '<p class="note">普通图片先入库。放入场景需要相机标定和可用深度。可以导入已标定的空间参考包。</p>',btn('close','取消'))
 }
 function choose(accept,cb,multiple=false){
   const project=api.project,scene=api.S
   const current=api.importTarget?.()||(()=>project===api.project&&scene===api.S)
   const selected=files=>files.length&&(current()?cb(files):toastMsg('工程或场景已切换，已取消导入。'))
   if(api.pickFiles)return api.pickFiles(accept,multiple).then(selected).catch(api.handleError)
   const el=document.createElement('input');el.type='file';el.accept=accept;el.multiple=multiple
   el.onchange=()=>{if(el.files.length)Promise.resolve(selected(Array.from(el.files))).catch(api.handleError)}
   el.click()
 }
 // Only exact photographic bytes or an Atlas positioning result for that
 // exact input may supply calibration. Never reuse a different crop.
 const signatures=new WeakMap()
 async function signature(a,bytes){
   if(signatures.get(a)?.url===a.url)return signatures.get(a).value
   const data=bytes||await readURL(a.url)
   const value=globalThis.crypto?.subtle?base64(new Uint8Array(await crypto.subtle.digest('SHA-256',data))):base64(data)
   signatures.set(a,{url:a.url,value})
   return value
 }
 function positioned(a){
   if(!a?.exr||!a.pose||!a.url||!(a.pose.lens>0)||!(a.K||a.frame?.K||a.pose.K))return false
   try{return calibrated(refFor(a))}catch{return false}
 }
 function sourceResult(a,pool){
   if(positioned(a))return a
   return pool.find(b=>b.parentAsset===a.id&&b.source==='Atlas · 照片定位'&&b.width===a.width&&b.height===a.height&&positioned(b))||a
 }
 async function existingPhoto(a,f,pool){
   const candidates=pool.filter(b=>b.kind==='photo'&&b.url&&b.width===a.width&&b.height===a.height&&(!b.fileSize||b.fileSize===f.size))
   if(!candidates.length)return
   const sig=await signature(a,new Uint8Array(await f.arrayBuffer()))
   let prior
   for(const b of candidates){
     try{if(await signature(b)!==sig)continue}catch{continue}
     const result=sourceResult(b,pool)
     if(positioned(result))return result
     prior??=b
   }
   return prior
 }
 async function ingest(files,{original=false}={}){
   const project=api.project,scene=api.S,loaded=[],pool=studio?assets():[]
   const current=api.importTarget?.()||(()=>project===api.project&&scene===api.S)
   const cancelled=()=>toastMsg('工程或场景已切换，已取消导入。')
   const temporary=new Set()
   function track(url){temporary.add(url);return url}
   try{
     for(const f of files){
      if(!current())return cancelled()
      const ext=f.name.toLowerCase().split('.').pop()
      if(ext==='fsdemo'&&!studio)return restoreFile(f)
      if(ext==='zip'){loaded.push(...await loadBundle(f,track));continue}
      if(ext==='spz'){
       const u=new Uint8Array(await f.arrayBuffer())
       const a={kind:'splat',scene:scene.id,sceneName:scene.name,name:f.name.replace(/\.spz$/i,''),ext,spz:base64(u),fileSize:u.byteLength,source:'本地导入',time:Date.now()}
       if(!current())return cancelled()
       const key=id('import')
       try{await api.stage.splats.use({...a,id:key})}finally{api.stage.splats.release(key)}
       loaded.push(a);continue
      }
      if(['fbx','json'].includes(ext))return api.motion.importPath(f)
      if(!['jpg','jpeg','png','webp'].includes(ext))throw Error('请导入照片、空间参考 ZIP 或 SPZ')
      const a={url:track(URL.createObjectURL(f)),name:f.name.replace(/\.[^.]+$/,''),kind:'photo',ext:ext==='jpeg'?'jpg':ext,source:'本地导入',fileSize:f.size}
      const img=await imageOf(a);a.width=img.naturalWidth;a.height=img.naturalHeight
      if(studio){
        if(!current())return cancelled()
        const known=await existingPhoto(a,f,pool)
        loaded.push(known||a)
        continue
      }
      // Exact byte identity only. Never assume a same-size photograph has reusable calibration.
      const bytes=new Uint8Array(await f.arrayBuffer()),sig=base64(bytes)
      for(let i=1;i<=5;i++)for(const l of ['day','night']){
        const fr=api.byId(pad(i))
        if(sig===fr[l])Object.assign(a,{exr:fr.exr,pose:copy(fr.pose),K:fr.K,confidence:fr.confidence,depthURL:fr.src.depth,depthSource:'原片相同 · 复用标定'})
      }
      loaded.push(a)
     }
     if(!current())return cancelled()
     for(const a of loaded)if(!pool.includes(a)){
       a.scene=scene.id;a.sceneName=scene.name;addAsset(a,project)
       temporary.delete(a.url)
     }
   }finally{for(const url of temporary)URL.revokeObjectURL(url)}
   if(!loaded.length)return
   const pictures=loaded.filter(a=>a.kind==='photo')
   if(!pictures.length){closeDialog();api.showModes();return api.library.showSplat(loaded.at(-1))}
   if(original&&pictures.every(a=>a.pose&&a.exr))return placeCommit(true,pictures,api.nowCam())
   return place(pictures)
 }
 const hasScenePhoto=(scene=api.S)=>scene.cams.some(c=>c.asset&&asset(c.asset)?.url)
 function place(list){
  if(!list?.length||list.some(a=>a?.kind!=='photo'||!a.url))return toastMsg('请先选择照片')
  if(studio){
    const pool=assets()
    list=list.map(a=>sourceResult(a,pool))
  }
  importBatch=list.slice();lastPlacement=copy(api.nowCam())
  const hasDepth=list.every(a=>studio?positioned(a):a.pose&&a.exr),n=list.length
  if(studio){
    const first=!hasScenePhoto()
    if(first&&hasDepth){api.startFlow?.('input');return placeCommit(true)}
    if(!hasDepth){
      if(first)api.startFlow?.('input')
      return cropForEstimate(list,lastPlacement,{extras:!first})
    }
  }
  const picks=(action,title,sub,ic,disabled=false)=>btn('pr:'+action,icon(ic,18)+'<span><b>'+title+'</b><small>'+sub+'</small></span>'+gap+icon('chevron-right',15),'','importChoice',disabled?'disabled':'')
  showDialog('place','添加 '+n+' 张照片','<div class="importImages">'+list.map(a=>'<img src="'+h(a.url)+'" alt="'+h(a.name)+'">').join('')+'</div>'+
   picks('placeHere',n>1?'整组放到当前取景':'放到当前取景',hasDepth?'沿用标定，保留已有机位':'需要可用深度和标定','move-3d',!hasDepth)+
   picks('placeOriginal','按原始标定放置',hasDepth?'在原空间加入本批照片':'导入空间参考 ZIP 后可用','focus',!hasDepth)+
   (studio?
     picks('crop','调整构图并重新估深','逐张调整构图，保留原片 · '+n*2+' 积分','scan'):
     picks('crop','裁切并准备估深','逐张校正构图与工作画幅，保留原片','scan')+
     picks('estimate',n>1?'联合重建本批照片':'单图估深定位',api.atlas?'仅定位本批，按当前取景放置 · '+n*2+' 积分 · 需要时先裁切':'导出本批输入，供 Atlas 处理','layers'))+
   (n===1?picks('style','用作风格参考','不作为空间约束','image'):'')+
   '<p class="note">照片已存入工程素材库。关闭此窗口后，仍可在库里继续。</p>',btn('close','仅入库','','sub'))
 }
 function placeCommit(original,list=importBatch,anchor=lastPlacement,background=null){
   const s=background||api.S
   if(!list.every(a=>a.pose&&a.exr))return toastMsg('缺少标定，照片保留在素材库')
   const first=list[0].pose,base=new Vector3(first.x,first.y,first.z),to=vec(location(anchor))
   const q=new Quaternion().setFromAxisAngle(new Vector3(0,1,0),rad(anchor.yaw-first.yaw))
   const batch=list.length>1?id('batch'):null
   const firstBatch=studio&&!hasScenePhoto(s)
   api.remember('放置本批照片',s)
   if(!s.cams.length&&!s.paths.length)s.format=nearestFormat(list[0].width,list[0].height)
   if(firstBatch&&!s.enhanced)s.initialPhotos=list.slice(0,16).map(a=>a.id)
   const added=list.map(a=>{
    const pose=copy(a.pose)
    if(!original){
      const v=vec(location(pose)).sub(base).applyQuaternion(q).add(to)
      Object.assign(pose,{x:v.x,y:v.y,z:v.z},angles(q.clone().multiply(qOf(pose))))
    }
    const c=api.studio.addPose(pose,s,a.name)
    Object.assign(c,{scale:a.placementScale||1,src:a.originalNo||a.id,asset:a.id,batch,history:[a.id]})
    return c
   })
   if(background){
     if(api.S===s)api.refreshScene()
     return
   }
   closeDialog();api.U.layer='cloud';api.U.left='cam'
   api.startFlow?.('done')
   api.refreshScene();api.recall(added[0].id);toastMsg('已放置 '+added.length+' 个机位')
 }
 async function cropForEstimate(list,anchor,options){
   if(studio&&list.length>64){
     api.startFlow?.('refresh')
     return toastMsg('一次最多定位 64 张照片，请在素材库分批选择')
   }
   try{return await api.media.crop(list,async(result,approval)=>{
     if(!result.length)return
     for(const a of result)if(!a.id)addAsset(a)
     if(studio)return online.estimate(result,anchor,approval)
     importBatch=result
     if(!api.S.cams.length)api.S.format=nearestFormat(result[0].width,result[0].height)
     place(result)
   },options)}finally{if(studio)api.startFlow?.('refresh')}
 }
 async function estimate(){
  if(api.atlas)return online.estimate(importBatch,lastPlacement)
  const files={}
  for(const [i,a] of importBatch.entries())files[pad(i+1)+'.'+a.ext]=await readURL(a.url)
  files['批次.json']=encoder.encode(JSON.stringify({type:'images2PosedRGBD',images:Object.keys(files),crops:importBatch.map(a=>a.crop||null),anchor:lastPlacement,submitted:false},null,2))
  saveAs(new Blob([zipSync(files,{level:0})]),'定位输入_'+api.S.name,'zip')
  api.pipeline.log(api.S.id,{title:'照片定位输入',subject:importBatch.length+' 张',state:'已导出'})
  closeDialog();toastMsg('仅导出本批输入。处理后可导回标定 ZIP。')
 }
 function exportBox(list=null,keep=false){
  if(!Array.isArray(list))list=null
  exportList=list;if(!keep)outScope=list?'picked':selected().length>1?'sel':'current'
  const p=api.project,opts=p.options.export??={rgb:true}
  const available=[...new Set((list||assets()).map(a=>a.kind))]
  const options=[['current','当前机位'],['sel','已选机位 · '+selected().length],['scene','当前场景全部机位'],['all','所有场景']]
  if(list)options.unshift(['picked','所选素材 · '+list.length])
  const possible=outScope==='all'?siblings():[api.S]
  const enabled=k=>k==='model'?possible.some(s=>api.model.hasMesh?.(s)):k==='motion'?possible.some(s=>s.paths.length):
   k==='splat'||k==='ply'?assets().some(a=>a.spz):k==='archive'?possible.some(s=>api.active(s).length):k==='video'?available.includes('video'):
   k==='id'||k==='voxel'?assets().some(a=>a[k+'URL']):['depth','exr'].includes(k)?assets().some(a=>a.depthURL||a.exr):available.includes('photo')
  const boxes=downloadFormats.map(([k,t])=>'<label class="checkRow"><input type="checkbox" data-input="pr:export:'+k+'" '+(opts[k]&&enabled(k)?'checked':'')+(enabled(k)?'':' disabled')+'>'+t+'</label>').join('')
  showDialog('export','全局导出',row('素材范围',sel('pr:scope','素材范围',options,outScope))+'<hr><div class="exportGrid">'+boxes+'</div><hr><p class="note">成片采用 Look，空间参考包使用原始 RGB 与米制深度。高斯、白模与运镜按场景导出。所有文件放在同一目录。</p>'+
  (studio?row('输出格式','<b>ZIP 压缩包</b>'):row('输出位置',btn('pr:dir',icon('folder',14)+h(folders.get(p.id)?.name||'浏览器下载 · ZIP'),'选择输出目录','sub',window.showDirectoryPicker?'':'disabled'))+
  (folders.has(p.id)?btn('pr:zipDefault','改为下载 ZIP','','sub'):'')+'<p class="note">输出不会改写同名文件。浏览器未授予目录权限时下载 ZIP。</p>'),ok('pr:runExport','导出'))
 }
 const folders=new Map()
 async function quickSave(blob,title,ext){
   if(!folders.has(api.project.id))return saveAs(blob,title,ext)
   try{await outputFiles({[validName(title)+'.'+ext]:new Uint8Array(await blob.arrayBuffer())})}
   catch(e){toastMsg('目录无法写入 · '+e.message)}
 }
 async function outputFiles(output){
   const names=Object.keys(output)
   if(!names.length)return toastMsg('当前范围中没有所选类型的可导出素材')
   const dir=folders.get(api.project.id)
   if(!dir){saveAs(new Blob([zipSync(output,{level:0})],{type:'application/zip'}),api.project.name+'_素材','zip');return}
   let i=0
   for(let name of names){
    let n=name,j=1
    for(;;){
     try{await dir.getFileHandle(n);n=name.replace(/(\.[^.]*)$/,'_'+(++j)+'$1')}
     catch(err){if(err.name==='NotFoundError')break;throw err}
    }
    const file=await dir.getFileHandle(n,{create:true}),writer=await file.createWritable()
    await writer.write(output[name]);await writer.close();i++
   }
   toastMsg('已写入 '+i+' 个文件 · '+dir.name)
 }
 async function runExport(){
  const {S}=api,scope=outScope
  const opts=Object.fromEntries(all('[data-input^="pr:export:"]').map(el=>[el.dataset.input.split(':').at(-1),el.checked]))
  const scenes=scope==='all'?siblings():[S]
  const cameraRows=(scene,cameras)=>cameras.flatMap(c=>c?.asset&&asset(c.asset)?[api.library.placement(asset(c.asset),c,scene)]:[])
  const list=scope==='picked'?exportList:scope==='current'?cameraRows(S,[api.cam(S.last)||api.eye()]):scope==='sel'?cameraRows(S,selected()):scenes.flatMap(s=>cameraRows(s,s.cams))
  if(scope!=='picked'&&opts.video)list.push(...assets().filter(a=>a.kind==='video'&&scenes.some(s=>s.id===a.scene)))
  if(!Object.values(opts).some(Boolean))return toastMsg('请选择要导出的素材类型')
  const obj={}
  const add=(name,ext,data)=>{
   let key=validName(name)+'.'+ext,i=1
   while(obj[key])key=validName(name)+'_'+(++i)+'.'+ext
   obj[key]=data
  }
  const button=$('[data-a="pr:runExport"]');button.disabled=true;button.textContent='正在导出…'
  try{
   for(const a of list){
    if(a.kind==='photo'){
     for(const k of ['rgb','raw','depth','id','voxel','exr']){
      if(!opts[k]||k==='exr'&&!a.exr||!['rgb','raw','exr'].includes(k)&&!a[k+'URL'])continue
      const f=await api.library.output(scope==='picked'?{...a,lookScene:a.scene}:a,k);add(f.name,f.ext,new Uint8Array(await f.blob.arrayBuffer()))
     }
    }else if(a.kind==='video'&&opts.video){
     const film=await api.player.exportBlob(a,'mp4');add(api.library.name(a),'mp4',new Uint8Array(await film.arrayBuffer()))
    }
   }
   for(const s of scenes){
    const title=api.project.name+'_'+s.name
    if(opts.motion)for(const p of s.paths)add(title+'_'+p.name,'json',encoder.encode(api.motion.exportPath(p,s.name)))
    if(opts.archive&&api.active(s).length)add(title+'_空间参考','zip',zipSync(await bundle(api.active(s),asset,s.prompt),{level:0}))
    if(opts.model&&api.model.hasMesh(s))add(title+'_白模','glb',new Uint8Array(await api.model.exportModel(s)))
   }
   if(opts.splat||opts.ply)for(const a of assets().filter(a=>a.kind==='splat'&&(scope==='picked'?list.includes(a):scenes.some(s=>s.id===a.scene)))){
     if(opts.splat)add(api.library.name(a),a.ext||'spz',toBytes(a.spz))
     if(opts.ply)add(api.library.name(a),'ply',new Uint8Array(await (await api.stage.splats.ply(a)).arrayBuffer()))
   }
   if(!Object.keys(obj).length)return toastMsg('没有匹配的文件，请核对范围或类型')
   closeDialog();await outputFiles(obj)
  }finally{button.disabled=false;button.textContent='导出'}
 }
 function overview(){
   if(api.U.layer!=='plan'){
     const next=api.stage.overviewPose()
     if(next)return api.applyFree(next,350)
     return api.doAction('resetView')
   }
   const b=new Box3(),s=api.S
   if(api.model.hasMesh?.(s))b.expandByObject(api.model.group(s))
   for(const c of s.cams)if(api.allowed(c)){
    const origin=vec(location(c.pose));b.expandByPoint(origin)
    if(c.asset)b.expandByPoint(origin.addScaledVector(forward(c.pose),c.pose.depth))
   }
   for(const path of s.paths)if(!path.hidden){
    for(let i=0;i<=path.end;i++)b.expandByPoint(vec(location(api.motion.sample(path,i))))
   }
   if(b.isEmpty())return api.doAction('resetView')
   const pivot=b.getCenter(new Vector3()),r=Math.max(2,b.getSize(new Vector3()).length()*.5)
   if(api.U.layer==='plan'){
     Object.assign(api.U.plan,{x:pivot.x,z:pivot.z,height:r*2.4});api.redraw();return
   }
   api.applyFree(looking(pivot.clone().add(new Vector3(1,.75,1).normalize().multiplyScalar(3.5*r)),pivot,32))
 }
 const hotkeys=[
  ['切换左栏 / 右栏','⇧ `  /  `'],['搜索命令','⌘ K'],['回到机位','单击左栏机位或底部缩略图'],['选中机位手柄','单击视口机位'],['跨场景复制 / 粘贴机位','⌘ C / ⌘ V'],['原地创建机位副本','⌘ D'],['横拖数字 / 精细 / 快速','左右拖动 / ⌥ / ⇧'],['原位检查照片','双击已拍缩略图'],['上一机位 / 下一机位',',  /  .'],['切换启用','H'],['重命名','F2'],['环绕 / 平移','左拖 / 右拖'],['原地转头','⌥ 左拖 / 中键拖动'],['变焦 / 推拉','滚轮 / Ctrl 滚轮或捏合'],['自由 / 步行','⇧ F  /  ⇧ R'],['移动 / 升降 / 微调','WASD / QE / ⇧'],['摇镜 / 横滚 / 调平','方向键 / [ ] / \\'],['聚焦 / 显示全部 / 重置','F / ⌘ 0 / R'],
  ['小键盘前 / 右 / 顶','1 / 3 / 7，⌘ 反面'],['四向环绕 / 对面 / 等轴','4 6 8 2 / 9 / 5'],
  ['取景 / 运镜视角切换','C'],['框外压黑','V'],['暂存机位 / 记录修改','K'],['整机打帧','⇧ K'],['播放 / 暂停','空格'],['接管当前帧','D'],['上一帧 / 下一帧',',  /  .'],['跳关键帧 / 首尾帧','⇧ / Ctrl 加逗号句号'],['时间线缩放与适应','=  −  0'],['复制 / 粘贴 / 全选','⌘ C / V / A'],['撤销 / 重做','⌘ Z / ⇧ ⌘ Z']
 ]
 function help(){
   const keys=studio?[['新建 / 打开工程','⌘ N / ⌘ O'],['手动保存','⌘ S'],['导入照片与空间参考','⌘ I'],...hotkeys]:hotkeys
   if(globalThis.filmWindowsUI)keys.splice(2,0,['另存工程副本','⇧⌘S'],['设置','⌘,'],['回到机位','⌥F'])
   showDialog('help','帮助与快捷键','<p>单击左栏机位回到取景，选择运镜恢复时间线。双击底部已拍缩略图查看照片。选中视口中的机位可以直接调整位置和方向，有深度时还可等比缩放。</p><div class="shortcuts">'+keys.map(([a,k])=>row(a,'<kbd>'+h(keyLabel(k))+'</kbd>')).join('')+'</div><p class="note">本地原型使用真实照片、深度、相机、白模与已有高斯结果。不会连接 Atlas，也不读写正式工程。付费生成只预演，预览结果会明确标注。另存为 .fsdemo 可保留本次编辑。</p>','','helpDialog')
 }
 function stopReplay(){if(!replay)return;clearInterval(replay.timer);replay=null;api.redraw()}
 function paintReplay(){
   if(!replay||api.dialogKind!=='replay')return
   const item=replay.rows[replay.index],s=item.state
   const canvas=$('#replayImage'),ctx=canvas.getContext('2d')
   const mesh=api.model.hasMesh(s),layer=mesh?'geo':'cloud'
   const frame=api.capture(replay.view,{scene:s,layer,pass:'rgb',width:960,height:540})
   if(frame)ctx.drawImage(frame,0,0)
   else ctx.clearRect(0,0,canvas.width,canvas.height)
   $('#replayLabel').textContent=(replay.index+1)+' / '+replay.rows.length+'　'+item.label
   $('[data-range="pr:replay"]').value=replay.index
 }
 function playReplay(){
   if(!replay)return
   if(replay.timer){clearInterval(replay.timer);replay.timer=null}
   else{
     if(replay.index===replay.rows.length-1)replay.index=0
     paintReplay()
     replay.timer=setInterval(()=>{
       replay.index++;paintReplay();if(replay.index===replay.rows.length-1)playReplay()
     },1000)
   }
   const b=$('[data-a="pr:pauseReplay"]')
   if(b)b.textContent=replay.timer?'暂停':'播放'
 }
 async function replayScene(){
   const rows=api.changes.snapshots(api.S)
   if(rows.length<2)return toastMsg('先编辑物体、机位或路径，再回看这次会话的修改')
   const view=api.nowCam()
   await Promise.all([...new Set(rows.flatMap(x=>api.active(x.state)))].map(f=>api.stage.warm(f)))
   replay={rows,index:0,view}
   showDialog('replay','场景编辑回放 · '+api.S.name,'<canvas id="replayImage" width="960" height="540"></canvas><div class="row"><span id="replayLabel"></span>'+api.range('pr:replay',0,0,rows.length-1,1,'回放位置')+'</div><p class="note">固定当前观察视角，按编辑顺序回看本次打开后的场景状态。不会写入工程。</p>',btn('pr:pauseReplay','播放')+btn('close','完成','','primary'),'homeDlg')
   paintReplay()
 }
 function prefs(){
   if(studio)return api.native('preferences')
   showDialog('prefs',studio?'工作区偏好设置':'偏好设置',row('距离单位',sel('pr:unit','距离单位',[['metric','公制'],['imperial','英制']],api.U.unit||'metric'))+
    tick('pr:reduce','减弱动态效果',api.U.reduce===true)+
    '<hr>'+tick('pr:pref:hoverFill','悬停填充',api.U.hoverFill)+row('填充强度',range('pr:fill',api.U.fillAmount,0,2,.05,'填充强度')+'<output>'+Math.round(api.U.fillAmount*100)+'%</output>')+
    tick('pr:pref:hoverOutline','悬停轮廓',api.U.hoverOutline)+tick('pr:pref:through','穿透物体显示轮廓',api.U.through)+tick('pr:pref:previews','显示操作提示',api.U.previews)+'<hr>'+ tick('pr:backupAuto','本机自动备份',api.project.options.autosave!==false)+
    row('备份与恢复',btn('pr:backup','管理备份…','','sub'))+'<hr><p class="note">原型仅使用浏览器本地存储。目录、密钥与正式应用互相独立。自动备份只在页面打开且工程有变化时执行，建议另存原型文件。</p>',
    btn('pr:defaults','恢复视图设置')+gap+btn('close','完成','','primary'))
 }
 function commands(){
   const {S}=api
   const projectCommands=studio?[
    ['pr:home','切换与管理场景'],['pr:projectNew','新建工程'],['pr:projectOpen','打开工程'],['pr:backupFolder','打开备份文件夹'],
    ['pr:teaExample','打开竹林茶楼示例'],['pr:example','载入光廊白模示例'],['pr:atlasHistory','历史消耗'],
    ['job:textStart','文字生图'],['pr:import','导入照片、空间参考 ZIP 或高斯 SPZ'],['md:exportChisel','导出布景 .chisel']
   ]:[['pr:home','场景首页'],['pr:save','保存原型副本'],['pr:import','导入照片和空间参考 ZIP']]
   search=[...projectCommands,['pr:new','新建场景'],['pr:clone','复制场景'],['pr:rename','重命名场景'],['pr:replay','回放场景编辑'],['pr:export','导出照片、运镜、白模或高斯'],['pr:path','导入相机路径 FBX / JSON'],
    ['md:add','添加场景物体'],['md:import','导入三维模型'],['md:snap','操纵器与吸附'],['moNew','新建运镜'],['work:photo','切换机位栏'],['work:movie','切换时间线'],
    ...(S.movie&&api.path()&&!api.motion.busy?[['mo:jumpKey:master:-1','上一个关键帧'],['mo:jumpKey:master:1','下一个关键帧']]:[]),
    ['focus','聚焦所选对象'],['overview','显示全部'],['resetView','重置视图'],['full','视口全屏'],['vw:framing','开关取景'],['vw:autoLens','自动焦距'],['vw:menu:guides','取景选项'],['vw:menu:view','显示设置'],['vw:menu:nav','导航设置'],
    ['vw:layer:plan','切换蓝图'],['vw:layer:geo','切换几何体'],['vw:layer:cloud','切换点云'],['vw:layer:splat','切换 Splat'],['st:auto','自动布置机位'],['add','从当前构图添加机位'],['lib:browse','素材库'],['job:jobs','任务中心'],['job:splat','重建 Splat'],['pr:help','快捷键与操作说明'],['pr:prefs',studio?'设置':'偏好设置'],['undo','撤销'],['redo','重做'],
    ...S.cams.map(c=>['recall:'+c.id,'回到机位 '+c.id+' '+c.name]),...S.paths.map(p=>['pr:openPath:'+p.id,'选择运镜 '+p.name])]
   showDialog('cmd','搜索命令',formInput('cmdBox','', '', 'data-input="pr:filter" placeholder="输入命令或名称" autofocus')+'<div id="commands"></div>','','cmdBox')
   commandRows('')
 }
 function commandRows(v){
  $('#commands').innerHTML=search.map(([cmd,l],i)=>l.toLowerCase().includes(v.toLowerCase())?btn('pr:run:'+i,h(l)+gap+icon('chevron-right',13),'','full',disabled(!cmd.startsWith('vw:layer:')||api.viewbar.available(cmd.split(':')[2]))):'').join('')
 }
 function snapshot(){
   const p=api.project
   // Optional local previews keep pending shots recognizable across a round
   // trip. They remain distinct from rendered photos and spatial references.
   const pendingPreviews=siblings().flatMap(s=>s.cams.flatMap(c=>{
     const preview=!c.asset&&api.thumbs?.get(c.identity)
     return preview?[{identity:c.identity,preview}]:[]
   }))
   const photos=assets().map(a=>{
    if(a.builtIn)return {id:a.id,scene:a.scene,identity:a.identity,builtIn:true,baseID:a.baseID||a.id,name:a.name}
    const {frame,_img,d,images,textures,pts,...metadata}=a
    return metadata
   })
   const seen=new Set(),modelData=[]
   for(const {scene,historyOnly} of meshSources(p,photos)){
     const items=api.model.serialize?.(scene,{seen,historyOnly})
     if(items?.length)modelData.push(items)
   }
   return {pendingPreviews,product:'Film Scene · 交互原型',version:2,time:Date.now(),project:copy(p),modelData,photos}
 }
 async function save(){
  if(studio)return window.filmWorkspace.save()
  const snap=snapshot()
  const blob=await pack(snap);saveAs(blob,snap.project.name,'fsdemo')
 }
 async function restoreFile(f){
   let z
   try{z=unzipSync(f instanceof Uint8Array?f:new Uint8Array(await f.arrayBuffer()))}catch{throw Error('请选择由本原型保存的 .fsdemo 副本')}
   if(!z['manifest.json'])throw Error('缺少工程清单')
   const m=JSON.parse(new TextDecoder().decode(z['manifest.json']))
   if(m.product!=='Film Scene · 交互原型'||m.version!==2||!Array.isArray(m.photos))throw Error('不支持的原型版本')
   m.modelData=readMeshBatches(m)
   for(const a of m.photos)if(!a.builtIn){
    for(const [i,frame] of (a.atlasFrames||[]).entries())for(const key of ['rgb','exr','confidence','mask']){
      if(!frame[key]&&key!=='rgb'&&!(key==='exr'&&a.returnDepth))continue
      const n='media/'+a.id+'/frames/'+i+'/'+key
      if(frame[key]!=='internal/'+n||!z[n])throw Error('成片缺少第 '+(i+1)+' 帧的 '+key)
      frame[key]=base64(z[n])
    }
    for(const k of urlProps)if(a[k]){
     const key='media/'+a.id+'/'+k
     if(a[k]!=='internal/'+key||!z[key])throw Error('缺少本地素材')
     a[k]=fromBytes(z[key],k==='movieURL'?'video/mp4':k==='url'&&a.ext==='jpg'?'image/jpeg':'image/png')
    }
   }
   await restore(m)
 }
 async function restore(m){
  const p=copy(m.project)
  if(!p||!p.scenes||!p.scenes[p.current])throw Error('缺少有效的场景清单')
  const sceneMap=new Map(),assetMap=new Map(),camMap=new Map()
  p.id=id('pr');p.name=p.name+' 副本'
  delete p.atmosphere // Imported copies must not resume the original provider tasks.
  delete p.atlasJobs
  delete p.atlasReleases
  delete p.inputTasks // Native operation IDs belong to the original project.
  for(const k of Object.keys(p.scenes))sceneMap.set(k,id('scene'))
  for(const a of m.photos)assetMap.set(a.id,id('asset'))
  for(const s of Object.values(p.scenes))for(const c of s.cams||[])if(c.identity)camMap.set(c.identity,id('cam'))
  const sid=k=>sceneMap.get(k)||k,aid=k=>assetMap.get(k)||k,cid=k=>camMap.get(k)||k
  const mapIDs=l=>Array.isArray(l)?l.map(aid):l
  const rewriteScene=s=>{
    s.id=sid(s.id);s.splat=aid(s.splat);s.cover=aid(s.cover);s.styleID=aid(s.styleID)
    if(s.depthThumbnails)s.depthThumbnails=mapIDs(s.depthThumbnails)
    for(const row of s.iterations||[])if(row.settings?.styleID)row.settings.styleID=aid(row.settings.styleID)
    if(!Array.isArray(s.cams)||!Array.isArray(s.paths)||s.cams.some(c=>!/^\d+$/.test(c.id)||!c.pose))throw Error('无效机位')
    if(s.maLook?.specific)s.maLook.specific=Object.fromEntries(Object.entries(s.maLook.specific).map(([k,v])=>[aid(k),v]))
    for(const c of s.cams){
      if(c.placements)c.placements=Object.fromEntries(Object.entries(c.placements).map(([id,value])=>[aid(id),value]))
      c.asset=aid(c.asset);c.identity=cid(c.identity);c.history=mapIDs(c.history)||[];c.src=aid(c.src);c.take=aid(c.take)
    }
    for(const p of s.paths){p.takes=mapIDs(p.takes);p.selected=aid(p.selected)}
    s.takes=mapIDs(s.takes)
    return s
  }
  const fresh={...p,scenes:Object.fromEntries(Object.entries(p.scenes).map(([k,s])=>[sid(k),rewriteScene(s)])),current:sid(p.current),files:mapIDs(p.files),hidden:mapIDs(p.hidden),favorites:mapIDs(p.favorites)}
  const incoming=m.photos.map(raw=>{
    const a=raw.builtIn?{...asset(raw.baseID||raw.id),...raw}:copy(raw)
    if(!a.kind)throw Error('缺少初始素材')
    a.id=aid(a.id);a.scene=sid(a.scene);a.identity=cid(a.identity);a.take=aid(a.take);a.cropSourceID=aid(a.cropSourceID);a.parentAsset=aid(a.parentAsset);a.styleID=aid(a.styleID)
    if(a.inputs)a.inputs=mapIDs(a.inputs)
    if(a.snapshot)a.snapshot=rewriteScene(a.snapshot)
    return a
  })
  for(const a of incoming)if(a.kind==='photo'&&!a.builtIn){await imageOf(a);refFor(a)}
  for(const a of incoming)addAsset(a,fresh)
  for(const x of m.modelData||[])await api.model.restore?.(x)
  if(Array.isArray(m.pendingPreviews))for(const t of m.pendingPreviews){
   const target=camMap.get(t?.identity)
   if(target&&typeof t.preview==='string'&&/^data:image\/jpeg;base64,[A-Za-z0-9+/]+={0,2}$/.test(t.preview))
     api.thumbs?.set(target,t.preview)
  }
  api.projects.set(fresh.id,fresh);closeDialog();api.selectProject(fresh,true)
 }
 let backupTimer
 const pendingBackup=new WeakMap()
 function markOpened(p){
   lastSaved.set(p,api.projectSignature?.(p)??JSON.stringify(p))
   if(studio){
     clearInterval(backupTimer)
     backupTimer=setInterval(()=>api.project===p&&backupNow(true),600000)
   }
 }
 function backupNow(automatic=false){
   const p=api.project
   if(studio&&api.U.autoBackup===false)return false
   const sign=api.projectSignature?.(p)??JSON.stringify(p)
   if(automatic&&lastSaved.get(p)===sign)return false
   if(studio){
     const pending=pendingBackup.get(p)
     if(pending?.sign===sign)return pending.write
     const write=api.backupToDisk(p,sign).then(saved=>{
       if(saved&&api.project===p)lastSaved.set(p,sign)
       return !!saved
     }).catch(e=>{toastMsg('自动备份失败 · '+e.message);return false}).finally(()=>{
       if(pendingBackup.get(p)?.write===write)pendingBackup.delete(p)
     })
     pendingBackup.set(p,{sign,write})
     return write
   }
   const data=snapshot();lastSaved.set(p,sign)
   const set=backups.get(p.id)||[]
   set.unshift(data);const days=new Set(),keep=new Set(set.slice(0,6))
   for(const s of set){
     const day=new Date(s.time).toDateString()
     if(!days.has(day)&&days.size<7){keep.add(s);days.add(day)}
   }
   backups.set(p.id,set.filter(k=>keep.has(k)))
   if(!automatic)backupDialog()
 }
 function backupDialog(){
  const records=backups.get(api.project.id)||[]
  showDialog('backup','备份与恢复',btn('pr:backupNow',icon('plus')+'备份当前状态','','sub')+
   '<p class="note">页面打开期间每 10 分钟保存有变化的状态。保留最近 6 份和最近 7 个修改日的每日备份。关闭页面前请下载需要保留的副本。</p>'+
   (records.map((r,i)=>row(time(r.time),ib('pr:backupFile:'+i,'download','下载备份')+btn('pr:restore:'+i,'恢复为副本','','sub')+ib('pr:delBackup:'+i,'trash-2','删除备份'))).join('')||'<p class="empty">尚无备份</p>'),btn('close','完成','','primary'))
 }
 function extraMenu(v,b){
   const m={
    main:mainMenu,project:projectMenu,scene:sceneMenu,
    edit:()=>option('undo','撤销','undo-2','⌘Z')+option('redo','重做','redo-2','⇧⌘Z')+'<hr>'+option('md:selectAll','全选场景物体','layers')+option('st:visAll','切换所选机位显隐','eye','H')+option('st:removeAll','移除所选机位…','trash-2'),
    views:()=>option('focus','聚焦所选','focus','F')+option('overview','显示全部','expand','⌘0')+option('resetView','重置视图','rotate-ccw','R')+'<hr>'+option('full',api.U.restore?'退出视口全屏':'视口全屏','maximize')+option('toggleLeft','开关左栏','panel-left')+option('toggleRight','开关右栏','panel-right')
   }
   const scenes=studio&&v==='scene'
   popup('pr-'+v,scenes?$('#top .sceneName'):b,m[v](),scenes?'projectPop studioScenes':'projectPop')
   if(scenes)$('#pop [aria-current="true"]')?.scrollIntoView({block:'nearest'})
 }
 function action(code,b,e){
   const [,a,k,l]=code.split(':'),s=api.scenes[k]||api.S
   if(studio){
    const native={backupFolder:'backupFolder',prefs:'preferences',projectNew:'newProject',projectOpen:'openProject',save:'saveProject',teaExample:'example',atlasSettings:'settings',atlasHistory:'history'}
    if(Object.hasOwn(native,a))return api.native(native[a])
    if(a==='new'){
      let i=siblings().length+1
      const names=new Set(siblings().map(s=>s.name))
      while(names.has('场景 '+pad(i)))i++
      return addScene('场景 '+pad(i))
    }
    if(['backup','backupNow','backupAuto','restore','backupFile','delBackup','saveCopy'].includes(a))return
    if(a==='file'||a==='menu'&&k!=='scene'||a==='demoFile'||a==='project')return
   }
   switch(a){
    case 'menu':return extraMenu(k,b)
    case 'file':case 'edit':case 'views':return extraMenu(a==='file'?'project':a,$(studio?'#top .topSearch':'.brand'))
    case 'project':closeDialog();return api.selectProject(api.projects.get(k))
    case 'home':return home()
    case 'hideStart':s.hideStart=true;empty();return
    case 'example':return api.model.loadExample?.()
    case 'projectNew':case 'new':case 'rename':case 'clone':return askName(a,s)
    case 'named':return named(k,api.scenes[l]||api.S)
    case 'switch':closeDialog();return api.switchScene(k)
    case 'sceneMore':return more(s,b)
    case 'world':{const c=api.eye()?.asset?api.eye():api.S.cams.find(c=>c.asset);if(c)return api.media.edit(c.id,'world');return toastMsg('需要已拍照片')}
    case 'cover':
     if(!studio){s.cover=coverShot(s);return home()}
     if(!coverShot(s))return toastMsg('请先选择已拍照片')
     api.rememberScene('设置场景封面',s);s.cover=coverShot(s);api.changes.finish()
     return toastMsg('已设为场景封面')
    case 'delete':{
     if(siblings().length<2)return toastMsg('请保留至少一个场景')
     const project=api.project
     function canDelete(){
       if(project!==api.project||siblings().length<2||project.scenes[s.id]!==s)return false
       const pending=j=>j.scene===s.id&&!j.terminal
       if(project.atlasJobs?.some(pending)||project.inputTasks?.some(pending)||api.pipeline?.hasSceneTask?.(s)){
         toastMsg('「'+s.name+'」还有未完成的任务，请先在后台任务中处理。')
         return false
       }
       return true
     }
     if(!canDelete())return
     const backup=!studio||api.U.autoBackup!==false
     return confirm('删除「'+s.name+'」？','照片留在本工程素材库。'+(backup?'删除前保留一份本地备份。':''),async()=>{
      if(!canDelete())return
      if(!studio)backupNow(true)
      else if(backup&&(!await backupNow()||!canDelete()))return
      if(api.S.id===s.id)await api.switchScene(siblings().find(c=>c!==s).id)
      if(!canDelete()||project.current===s.id||api.S===s)return
      delete project.scenes[s.id]
      if(!studio)home()
     })
    }
    case 'overview':return overview()
    case 'save':return save()
    case 'projectOpen':return choose('.fsdemo',files=>restoreFile(files[0]))
    case 'import':return importPicker()
    case 'choose':return choose('.png,.jpg,.jpeg,.webp,.zip,.spz',ingest,true)
    case 'path':return choose('.fbx,.json',files=>{closeDialog();return api.motion.importPath(files[0])})
    case 'openPath':return api.work(true,api.S.paths.find(p=>String(p.id)===k)?.id)
    case 'style':api.remember('选择风格');api.S.styleID=importBatch[0].id;closeDialog();api.U.right='render';api.rightHTML();return
    case 'placeHere':return placeCommit(false)
    case 'placeOriginal':return placeCommit(true)
    case 'crop':return cropForEstimate(importBatch,lastPlacement)
    case 'estimate':return studio?cropForEstimate(importBatch,lastPlacement):estimate()
    case 'inputReopen':case 'inputPick':case 'inputContinue':case 'inputCancel':case 'inputResume':case 'inputDismiss':return online.action(a,k,l)
    case 'export':return exportBox()
    case 'exportSel':exportBox();$('[data-input="pr:scope"]').value=outScope='sel';return
    case 'dir':return window.showDirectoryPicker({id:'fs-output',mode:'readwrite'}).then(dir=>{folders.set(api.project.id,dir);exportBox(exportList,true)})
    case 'zipDefault':folders.delete(api.project.id);return exportBox(exportList,true)
    case 'runExport':return runExport()
    case 'backup':return backupDialog()
    case 'backupNow':return backupNow()
    case 'restore':return restore(backups.get(api.project.id)[+k])
    case 'backupFile':return pack(backups.get(api.project.id)[+k]).then(blob=>saveAs(blob,api.project.name+'_备份','fsdemo'))
    case 'delBackup':return confirm('删除此备份？','操作只影响原型内的这一份备份。',()=>{backups.get(api.project.id).splice(+k,1);backupDialog()})
    case 'replay':return replayScene()
    case 'pauseReplay':return playReplay()
    case 'pref':api.U[k]=!api.U[k];api.saveView();prefs();return api.redraw()
    case 'prefs':return prefs()
    case 'defaults':return confirm('恢复默认视图？','工程和媒体保持不变。',()=>{api.resetViewPrefs();render()})
    case 'backupAuto':api.project.options.autosave=api.project.options.autosave===false;return prefs()
    case 'reduce':api.U.reduce=!api.U.reduce;api.saveView();return prefs()
    case 'help':return help()
    case 'commands':return commands()
    case 'run':closeDialog();return api.doAction(search[+k][0],$(studio?'#top .topSearch':'.brand'),e)
   }
 }
 function input(el,e){
  const [,a,k]=(el.dataset.input||el.dataset.range).split(':')
  if(a==='replay'&&replay){if(replay.timer)playReplay();replay.index=+el.value;return paintReplay()}
  if(a==='fill'){api.U.fillAmount=+el.value;el.nextElementSibling.textContent=Math.round(100*api.U.fillAmount)+'%';api.saveView();return api.redraw()}
  // A blur change between pointerdown and click would replace the chosen row.
  if(a==='filter'&&e.type!=='change')commandRows(el.value)
  if(a==='unit'){api.U.unit=el.value;api.saveView();api.redraw()}
  if(a==='scope'&&outScope!==el.value){outScope=el.value;exportBox(exportList,true)}
  if(a==='export')api.project.options.export[k]=el.checked
 }
 function keyboard(e){
   if(api.dialogKind==='cmd'&&['ArrowDown','ArrowUp','Enter'].includes(e.code)){
    const rows=all('#commands button:enabled'),idx=rows.indexOf(document.activeElement)
    e.preventDefault()
    if(e.code==='Enter')rows[Math.max(0,idx)]?.click()
    else rows[(idx+(e.code==='ArrowDown'?1:-1)+rows.length)%rows.length]?.focus()
    return true
   }
   if(e.target.matches('input,textarea,select,[contenteditable]')||api.dlg.open)return false
   if(studio&&(e.ctrlKey||e.metaKey)&&['KeyN','KeyO','KeyS','KeyI'].includes(e.code)){
    e.preventDefault()
    if(e.code==='KeyS'&&e.shiftKey)return true
    if(!e.repeat)action('pr:'+({KeyN:'projectNew',KeyO:'projectOpen',KeyS:'save',KeyI:'import'})[e.code])
    return true
   }
   if((e.ctrlKey||e.metaKey)&&['KeyN','KeyO'].includes(e.code)){e.preventDefault();e.code==='KeyN'?askName('projectNew'):choose('.fsdemo',x=>restoreFile(x[0]));return true}
   return false
 }
 function context(e){
   const card=e.target.closest('[data-scene]');if(!card)return false
   more(api.scenes[card.dataset.scene],{x:e.clientX,y:e.clientY});return true
 }
 function init(){
   if(!studio)$('#stage').insertAdjacentHTML('beforeend','<div id="emptyStart" hidden></div>')
   if(!studio)setInterval(()=>{if(api.project.options.autosave!==false)backupNow(true)},600000)
   const accepts=e=>!e.defaultPrevented&&!e.target.closest('[data-ma-drop],.ma-edit,.ma-look,input,textarea,[contenteditable]')&&(!api.dlg.open||['import','library','home'].includes(api.dialogKind))
   document.addEventListener('dragover',e=>{if(accepts(e)&&e.dataTransfer.types.some(t=>['Files','application/x-film-photo'].includes(t)))e.preventDefault()})
   document.addEventListener('drop',e=>{
    if(!accepts(e))return
    const k=e.dataTransfer.getData('application/x-film-photo')
    if(k&&asset(k)){e.preventDefault();return Promise.resolve(place([asset(k)])).catch(api.handleError)}
    if(!e.dataTransfer.files.length)return
    e.preventDefault();ingest([...e.dataTransfer.files]).catch(e=>toastMsg(e.message))
   })
   document.addEventListener('paste',e=>{
     if(!accepts(e)||!e.clipboardData?.files?.length)return
     e.preventDefault();ingest([...e.clipboardData.files]).catch(e=>toastMsg(e.message))
   })
 }
 return {markOpened,init,dialogClosing:kind=>{if(kind==='replay')stopReplay();if(kind==='poseProgress')online.closeProgress()},action,keyboard,top,quickSave,empty,input,place,overview,commands,save,home,prefs,help,importPicker,exportBox,choose,ingest,context,backupNow,addScene}
}
