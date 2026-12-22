// Local Studio bridge. Only the native host authenticates the connection.
// Keep the app's scene, undo stack and photo resources authoritative.
import {versionState,versionControl,versionResult,requireCurrentIteration} from './mcpVersions.js'
import {scopeControl,scopeState} from './mcpScope.js'
import {lookControl,lookState,snapshotState} from './mcpLook.js'
import {Quaternion} from '@film/vendor/three.module.js'
import {copy,angles,vec,rad,deg,outputOf} from './core.js'
import {base64,toBytes,id} from './resources.js'
import {looking} from './space.js'
import {geometryPreset} from './white.js'
import {mcpModel,modelCatalog,reviewGeometry} from './mcpModel.js'
import {mcpPhoto,blockoutState} from './mcpPhoto.js'

const own=(o,k)=>Object.prototype.hasOwnProperty.call(o,k)
const requireValue=(x,msg)=>{if(!x)throw Error(msg);return x}
const layers=['plan','geo','cloud','splat']
const pickCam=(s,key)=>requireValue(s.cams.find(c=>c.identity===key||c.id===key||c.chiselCamera?.node.id===key),'找不到机位')
const jobs=api=>api.pipeline.taskList()
function workspace(api){
 const {S:s,U,project}=api
 const cameras=s.cams.map((c,index)=>{
   const a=api.asset(c.asset)
   return {index,frameNumber:index+1,cameraID:c.id,identity:c.identity,name:c.name||a?.name,enabled:c.enabled,
     active:!!api.allowed(c),locked:c.locked,pose:c.pose,scale:c.scale??1,assetID:c.asset,versions:c.history,
     photo:a&&{width:a.width,height:a.height,depth:!!a.exr,confidence:!!a.confidence,intrinsics:a.K,
       depthSource:a.depthSource,sourcePose:a.pose}}
 })
 return {workspace:'studio',ready:!!api.stage.ready,project:project.name,
    sessions:Object.values(api.scenes).map(v=>({sessionID:v.id,name:v.name,tool:'studio'})),
    active:{...versionState(api),name:s.name,sessionID:s.id,workspace:'studio',layer:U.layer,blockout:blockoutState(api),
      selectedCameraID:api.eye()?.id,observer:api.nowCam(),cameras,format:outputOf(s),modelCount:s.models?.length||0,
      paths:s.paths.map(({id,name,fps,end,t,view})=>({id,name,fps,end,t,view})),playing:api.play,
      history:{canUndo:api.changes.can(true,s),canRedo:api.changes.can(false,s)},
      settings:{prompt:s.prompt,seed:s.seed,enhance:s.enhance,locked:s.locked},
      jobs:jobs(api),estimatedCredits:{render:api.pipeline.summary().estimate,caption:20,positionPhoto:2,reuseDepth:0}}}
}
function move(api,a){
 const s=api.S
 if(a.action==='recall')api.recall(requireValue(s.cams[a.index],'无效的零基机位序号').id)
 else if(a.action==='showAll')api.files.overview()
 else {
   const old=api.nowCam(),[x,y,z]=a.position||[old.x,old.y,old.z]
   requireValue(!a.fov||!a.lensMM,'焦距与视野只能指定一个')
   const lens=a.lensMM||(a.fov?outputOf(s).sensor/(2*Math.tan(rad(a.fov)/2)):old.lens)
   const pose=a.target?looking(vec([x,y,z]),vec(a.target),lens):{...old,x,y,z,lens}
   requireValue(!a.target||pose.depth>0,'目标点不能与机位重合')
   pose.roll=a.roll==null?old.roll:deg(a.roll)
   api.applyFree(pose)
 }
 return {transitioning:!!api.tween}
}
function validatePose(s,p){
 const c=requireValue(s.cams[p.frameNumber-1],'机位已变化')
 requireValue(!c.locked,'机位已锁定 '+c.id)
 requireValue(p.position?.length===3&&p.quaternion?.length===4&&[...p.position,...p.quaternion].every(Number.isFinite)&&Math.hypot(...p.quaternion)>0,'机位参数不完整')
 const [x,y,z]=p.position
 return {c,pose:{...c.pose,x,y,z,...angles(new Quaternion(...p.quaternion).normalize())}}
}
function editFrames(api,a){
 const {S:s}=api,k=a.action
 if(['undo','redo'].includes(k)){
   requireValue(api.changes.can(k==='undo',s),'无可用历史')
   api.history(k==='undo')
 }else{
   const cs=a.indices?.map(i=>s.cams[i])
   requireValue(cs?.length&&cs.every(Boolean),'请指定有效的零基机位序号')
   if(k==='delete')requireValue(a.confirmDelete&&!cs.some(c=>c.locked),'删除前须确认并解锁')
   if(k==='pose')requireValue(cs.length===1,'一次只调整一个机位')
   const update=k==='pose'&&validatePose(s,{...a,frameNumber:a.indices[0]+1})
   api.remember('编辑机位')
   if(k==='delete'){
     s.cams=s.cams.filter(v=>!cs.includes(v))
     for(const key of ['last','preview','solo'])if(!api.cam(s[key]))s[key]=null
     s.selectionSet=[];s.selection={type:'free'}
   }else if(update)update.c.pose=update.pose
   else for(const c of cs)c.enabled=k==='show'
   api.refreshScene()
 }
 return {applied:true}
}
function settings(api,a){
 const s=api.S
 if(a.prompt!==undefined&&s.enhanced&&!a.clearCaption)throw Error('修改提示词前请确认 clearCaption')
 if(a.clearCaption||['prompt','enhance'].some(k=>own(a,k)&&s[k]!==a[k]))api.pipeline?.protectPrompt?.()
 api.remember('调整渲染设置')
 for(const key of ['prompt','seed','enhance','locked'])if(own(a,key))s[key]=a[key]
 if(a.clearCaption){s.enhanced='';s.useEnhanced=false}
 api.render()
 return {applied:true}
}
async function playback(api,a){
 const p=requireValue(api.S.paths.find(v=>String(v.id)===String(a.pathID)||v.chiselNodes?.some(n=>n.id===a.pathID)),'找不到运镜')
 requireValue(a.frame==null||a.frame<=p.end,'帧超出范围')
 if(!api.S.movie||api.S.pid!==p.id)api.work(true,p.id)
 if(a.action==='pause')api.stop()
 else if(a.action==='seek'){p.view='shot';api.seek(a.frame)}
 else if(!api.play)api.togglePlay()
 const out={frame:p.t,pathID:p.id,playing:api.play}
 if(a.capture)Object.assign(out,await mcpPhoto(api,'capture_film_scene_view',{}))
 return out
}
function controls(api){
 const {S:s,U}=api
 return {layer:U.layer,layers:layers.map(id=>({id,available:!!api.viewbar.available(id)})),
  selection:s.modelSelection||[],projection:U.projection,pip:U.pip,geometry:U.geometry,cloud:U.cloud,
  blueprint:U.blueprint,splat:U.splat,mode:s.movie?'video':'layout',
  timeline:{pathID:s.pid,playing:api.play,loop:U.loop},observer:api.nowCam(),...versionState(api),...scopeState(api),look:lookState(api),snapshot:snapshotState(api)}
}
async function control(api,op,ready){
 const {S:s,U}=api
 if(['styleImage','clearStyleImage','prepareImageRender'].includes(op.action))requireCurrentIteration(s,op.iterationID)
 switch(op.action){
 case 'source':{
   const layer=({blueprint:'plan',mesh:'geo'})[op.value]||op.value
   requireValue(api.viewbar.available(layer),'当前场景无此视图')
   await api.viewbar.activate(layer);break
 }
 case 'scope':case 'pathPoint':case 'select':case 'selectAll':
   await scopeControl(api,op);break
 case 'newIteration':case 'selectIteration':case 'forkIteration':case 'picture':case 'resultOptions':
   return versionControl(api,op)
 case 'snapshot':case 'snapshotLayer':case 'look':
   await lookControl(api,op);break
 case 'frameSelection':api.model.focus();break
 case 'resetView':api.files.overview();break
 case 'mode':if(op.value==='video'){requireValue(s.paths.length,'没有运镜');api.work(true,s.pid||s.paths[0].id)}else api.leaveMotion();break
 case 'property':case 'customField':api.model.inspect.properties.mcpEdit(op);break
 case 'projection':api.viewbar.setProjection(({none:'normal',fisheye:'fish',isometric:'iso'})[op.value]||op.value);break
 case 'axisView':api.viewbar.axis(Number(op.value.slice(-1)),op.opposite);break
 case 'geometryPreset':U.geometry=geometryPreset(op.value.startsWith('solid')?'solid':'xray',op.value==='solidLight'||op.value==='xray'?'light':'dark');break
 case 'resetGeometry':U.geometry=geometryPreset();break
 case 'viewport': case 'viewSetting':{
   const k=op.key
   requireValue(['showCams','third','frame','horizon','center','pip','map','collision','hoverOutline','hoverFill','previews','overlay','orbitOutline','black','corner'].includes(k),'请使用当前视图的开关键')
   const value=op.value??op.on??!U[k];requireValue(typeof value==='boolean','开关必须为布尔值')
   U[k]=value;break
 }
 case 'togglePip':U.pip=!U.pip;break
 case 'recallCamera':api.recall(pickCam(s,op.id).id);break
 case 'previewCamera':s.preview=pickCam(s,op.id).id;U.pip=true;break
 case 'leaveCamera':s.preview=null;s.selection={type:'free'};s.selectionSet=[];break
 case 'moveView':return move(api,op)
 case 'captureCamera':api.remember('记录机位');api.studio.addPose(api.nowCam());break
 case 'updateCameraFromView':{
   const c=pickCam(s,op.cameraID);requireValue(!c.locked&&!c.asset,'只更新未锁定的待拍机位')
   api.remember('更新机位');c.pose=copy(api.nowCam());break
 }
 case 'cameraPlacement':{
   requireValue(op.value==='auto','当前工作区支持自动布置')
   requireValue(!api.dialogKind,'请先关闭当前弹窗')
   const n=s.cams.length
   api.studio.action('st:auto')
   if(op.count){api.$('#howMany').value=String(op.count);await api.studio.action('st:plan')}
   return {opened:api.dialogKind,added:s.cams.slice(n).map(c=>c.id)}
 }
 case 'openPath':api.work(true,requireValue(s.paths.find(p=>String(p.id)===op.id||p.chiselNodes?.some(n=>n.id===op.id)),'找不到运镜').id);break
 case 'timeline':{
   const p=requireValue(s.paths.find(v=>String(v.id)===op.pathID||v.chiselNodes?.some(n=>n.id===op.pathID)),'无效运镜')
   if(s.pid!==p.id||!s.movie)api.work(true,p.id)
   const action=({selectAll:'selectAll:master',copyKeys:'copyKeys',pasteKeys:'paste',reverseKeys:'reverse',frameCamera:'frameCamera',recordAll:'record:master',keyFromView:'keyFromView'})[op.key]
   if(action)api.motion.action('mo:'+action)
   else if(op.key==='loop')U.loop=!!op.value
   else if(['frame','step'].includes(op.key)&&Number.isInteger(op.value))return playback(api,{pathID:p.id,action:'seek',frame:op.key==='frame'?op.value:p.t+op.value})
   else throw Error('请通过运镜编辑操作调整轨道')
   break
 }
 case 'addEmptyGroup':return mcpModel(api,'edit_film_scene_chisel',{blockoutReady:ready,operations:[{action:'createGroup',name:op.name,parentID:op.parentID}]})
 case 'inspectResult':case 'restoreCameraPose':case 'exportView':{
   const c=pickCam(s,op.cameraID)
   const a=op.action==='restoreCameraPose'?requireValue(api.asset(c.asset),'没有照片'):versionResult(api,c,op.iterationID)
   if(op.action==='inspectResult')api.showAsset(a)
   else if(op.action==='exportView')api.files.exportBox([a])
   else {
     requireValue(!c.locked&&a.pose,'目标已锁定或没有位姿')
     api.remember('恢复照片机位');c.pose=copy(a.pose);c.scale=a.placementScale??1;api.refreshScene()
   }
   break
 }
 case 'styleImage':await api.pipeline.setStyle(new File([toBytes(op.path.data)],op.path.name,{type:op.path.type}));break
 case 'clearStyleImage':api.pipeline.action('job:styleRemove');break
 case 'importLUT':await api.media.importLut(new File([op.path.data],op.path.name),true);break
 case 'export':if(op.kind==='glb')api.model.action('md:export');else api.files.exportBox();return {dialog:api.dialogKind}
 case 'cancelPreparation':if(api.dialogKind==='prepare')api.closeDialog();break
 case 'prepareImageRender':{
   const quote=api.pipeline.summary()
   requireValue(!quote.busy,quote.text)
   return {submitted:false,estimatedCredits:quote.estimate,requiresConfirmation:true}
 }

 case 'closeResult':api.viewer.finish();break
 default:throw Error('当前 Studio 未提供等价控件 '+op.action)
 }
 api.render()
 return controls(api)
}

const photograph=new Set(['prepare_film_scene_blockout','blockout_visual_review','capture_film_scene_camera_layers',
 'capture_film_scene_chisel','capture_film_scene_view','capture','check_view','get_film_scene_alignment_sources'])
const reads=new Set(['get_film_scene_project','get_film_scene_chisel','get_film_scene_chisel_controls','get_scene',
 'check_edits','chisel_guide','read_design_note','get_film_scene_edit_source','capture_film_scene_chisel',
 'capture_film_scene_view','capture','check_view','read_attachment','download','export_chat'])
const fileOf=a=>{
 const type=({png:'image/png',jpg:'image/jpeg',jpeg:'image/jpeg',webp:'image/webp',zip:'application/zip'})[a.fileName.split('.').pop().toLowerCase()]
 return new File([toBytes(a.data)],a.fileName,{type})
}
function count(o,key){o[key]=(o[key]||0)+1}
function reviewCounters(){
 return {calls:0,failed:0,callsByTool:{},failuresByTool:{},nativeActions:0,partialScriptErrors:0,serviceMs:0}
}
export function installStudioMCP(api){
 let previous,token,scope,counters,alignment
 const drafts=new Map()
 const revision=()=>{
   const {S:s,project,U}=api
   // Avoid hashing or returning binary photo contents. Assets have immutable
   // IDs. A changed crop or history selection is a different binding.
   const state=JSON.stringify([project.id,Object.keys(project.scenes),s,U.layer,U.projection,U.pip,snapshotState(api),scopeState(api),
     s.cams.map(c=>{const a=api.asset(c.asset);return [a?.url,a?.K,a?.pose,a?.exr?.length]}),
     jobs(api).map(j=>[j.id,j.state,j.terminal,j.applied])])
   if(state!==previous){previous=state;token=crypto.randomUUID()}
   return token
 }
 async function route(name,a){
   const {S:s}=api
   if(photograph.has(name))return mcpPhoto(api,name,a,reviewGeometry,revision)
   const blockout=blockoutState(api)
   const ready=!!blockout?.ready&&(blockout.mode!=='photo'||blockout.visualReview?.regions>0)
   switch(name){
   case 'get_film_scene_project':return workspace(api)
   case 'create_film_scene_chisel':
     requireValue(a.name.trim(),'场景名称不能为空')
     await api.files.addScene(a.name.trim());return {applied:true,...workspace(api)}
   case 'open_film_scene_session':
     if(a.sessionID==='home')api.files.home()
     else{requireValue(own(api.scenes,a.sessionID),'找不到场景');await api.switchScene(a.sessionID)}
     return workspace(api)
   case 'get_film_scene_chisel_controls':{
     const out=controls(api)
     if(a.section==='look')Object.assign(out,out.look)
     if(a.section==='modeling')Object.assign(out,modelCatalog())
     if(a.section==='properties')out.properties={sections:api.model.inspect.properties.mcpSections()}
     if(['scene','video','picture'].includes(a.section))out.active=workspace(api).active
     return out
   }
   case 'control_film_scene_chisel':return control(api,a.operation,ready)
   case 'preview_film_scene_chisel':return playback(api,a)
   case 'move_film_scene_camera':return move(api,a)
   case 'edit_film_scene_frames':return editFrames(api,a)
   case 'stage_film_scene_alignment':
     requireValue(a.poses?.length,'缺少配准结果')
     for(const p of a.poses)validatePose(s,p)
     alignment={revision:a.revision,previewID:crypto.randomUUID(),poses:a.poses}
     return {previewID:alignment.previewID}
   case 'apply_film_scene_alignment':{
     requireValue(a.confirmApply===true&&alignment?.previewID===a.previewID&&alignment?.revision===a.revision,'请先预览并明确确认同一配准结果')
     const updates=alignment.poses.map(p=>validatePose(s,p))
     api.remember('采用机位配准')
     for(const u of updates)u.c.pose=u.pose
     alignment=null;api.refreshScene();return {applied:true,count:updates.length}
   }
   case 'set_film_scene_settings':return settings(api,a)
   case 'get_film_scene_edit_source':{
     const ticket=api.media.mcpTicket()
     const bound=a.taskID?(drafts.get(a.taskID)||(ticket?.id===a.taskID?ticket:null)):null
     if(a.taskID)requireValue(bound,'当前窗口中无此改图任务')
     const matches=a.frameName?s.cams.filter(c=>(c.name||api.asset(c.asset)?.name)===a.frameName):[]
     if(a.frameName)requireValue(matches.length===1,'名称不唯一或找不到照片')
     const c=requireValue(bound?api.cam(bound.camID):a.frameNumber?s.cams[a.frameNumber-1]:matches[0]||api.eye()||api.cam(s.last),'请指定照片')
     const asset=api.asset(c.asset)
     requireValue(asset?.url&&(!bound||(bound.identity===c.identity&&bound.asset===c.asset)),'照片版本已变化')
     const taskID=a.taskID||id('edit')
     const blob=await (await fetch(asset.url)).blob()
     const data=base64(new Uint8Array(await blob.arrayBuffer()))
     requireValue(api.S===s&&api.asset(c.asset)===asset,'照片已变化')
     drafts.set(taskID,{scene:s.id,project:api.project.id,identity:c.identity,camID:c.id,asset:c.asset,ticket:ticket?.id===taskID})
     return {taskID,data,mimeType:blob.type||'image/jpeg',width:asset.width,height:asset.height,frameNumber:s.cams.indexOf(c)+1,frameName:c.name,cameraID:c.id}
   }
   case 'return_film_scene_edit':{
     const t=drafts.get(a.taskID),c=api.cam(t?.camID)
     requireValue(a.confirmed===true&&t&&t.project===api.project.id&&t.scene===s.id&&c?.identity===t.identity&&c.asset===t.asset,'需先核对同一改图任务、场景和照片版本')
     await api.media.mcpDraft(c.id,fileOf(a),a.rects||[],t.ticket?a.taskID:null)
     drafts.delete(a.taskID)
     return {draft:true,cameraID:c.id,applied:false}
   }
   case 'import_film_scene_zip': case 'add_film_scene_photo':{
     if(name==='add_film_scene_photo')requireValue(a.confirmPaid===true,'请确认定位费用')
     const before=s.cams.length
     await api.files.ingest([fileOf(a)],{original:true})
     return {added:s.cams.length-before,dialog:api.dialogKind,submitted:false}
   }
   case 'generate_film_scene_caption':case 'render_film_scene_view':{
     requireValue(a.confirmPaid===true&&api.atlas,'未获授权或当前应用未连接 Atlas')
     const caption=name==='generate_film_scene_caption'
     requireValue(caption||(!s.movie&&!api.staged().length),'请先退出时间线并取消待拍批次选择')
     if(!caption){
       const quote=api.pipeline.summary()
       requireValue(!quote.busy,quote.text)
     }
     api.pipeline.prepare(caption?'compose':'photo')
     return {requested:true,dialog:api.dialogKind,checkQueue:true}
   }
   case 'control_film_scene_job':{
     if(a.action==='discardCaption')return settings(api,{clearCaption:true})
     const target=jobs(api).filter(t=>a.targetID?t.id===a.targetID:t.type===(a.action==='resumeCaption'?'compose':'photo')&&t.error&&!t.terminal)
     requireValue(target.length===1,'请指定当前场景中的唯一任务')
     const j=target[0]
     if(a.action.startsWith('resume'))requireValue(a.confirmPaid===true&&j.error&&!j.terminal,'请先确认恢复任务及可能费用')
     await api.pipeline.action('job:'+({removeTarget:'dismiss',cancel:'cancel'}[a.action]||'retry')+':'+j.id)
     return {jobs:jobs(api),dialog:api.dialogKind}
   }
   default:{
     const result=await mcpModel(api,name,{...a,blockoutReady:ready})
     if(name==='get_film_scene_chisel')return {...result,blockout,paths:result.paths||s.paths,selection:result.selection||s.modelSelection||[]}
     return result
   }
   }
 }
 globalThis.filmSceneMCP=async(name,args={})=>{
   const key=JSON.stringify([api.project.id,api.S.id])
   if(scope!==key){scope=key;counters=reviewCounters();alignment=null;drafts.clear()}
   const stat=counters,start=performance.now(),before=revision()
   const counted=!['get_film_scene_project','stage_film_scene_alignment'].includes(name)
   if(counted){stat.calls++;count(stat.callsByTool,name)}
   let failed=false
   try{
     if((!reads.has(name)||args.revision!==undefined)&&args.revision!==before)throw Error('STALE_REVISION 重新读取当前工程')
     if(!reads.has(name)&&api.drag)throw Error('请等当前拖动完成')
     const out=await route(name,args)
     requireValue(out&&typeof out==='object','Studio 未返回有效结果')
     failed=!!out.original?.isError||!!out.error
     if(name==='run_script'&&failed&&out.changed)stat.partialScriptErrors++
     if(name==='edit_film_scene_chisel'&&!failed)stat.nativeActions+=args.operations.length
     if(name==='get_film_scene_chisel'&&args.review)out.review={...out.review,...stat,serviceMs:stat.serviceMs+performance.now()-start}
     return {...out,sessionID:api.S.id,sceneRevision:revision(),projectID:api.project.id}
   }catch(e){failed=true;throw e}
   finally{
     if(counted){stat.serviceMs+=performance.now()-start;if(failed){stat.failed++;count(stat.failuresByTool,name)}}
     if(before!==revision())api.scheduleDocumentSave?.()
   }
 }
}
