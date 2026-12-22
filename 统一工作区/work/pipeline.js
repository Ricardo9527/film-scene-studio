import {keyLabel} from './keyLabels.js'
import {jobSettings,versionControl,resultGallery} from './mcpVersions.js'
import {depthRequest,photoDepth,freezeAtlas,onlineIssue,renderAtlas,voxelFor} from './atlas-render.js'
import {cancelAtlas,canCancelAtlas,createJobClock,formatElapsed,persistAtlasResult,retryAtlasReleases} from './atlas-operation.js'
import {cameraTitle} from './cameraName.js'
import {createReferenceList} from './referenceList.js'
import {samePose} from './core.js'
import {Quaternion,Group} from '@film/vendor/three.module.js'
import {fitSplatRegion,minHalfExtent} from '@film/splat-region.js'
import {RegionHandles} from './regionHandles.js'
import {angles,copy,location,qOf} from './core.js'
import {outputOf,labels} from './core.js'
import {id,base64,encodeZ,grayDepth,calibration,imageOf} from './resources.js'
import {timesFor,procedural} from './motion-path.js'
import {localSpz} from './local-splat.js'
const clean=v=>String(v).trim()
const nfmt=n=>n.toLocaleString('zh-CN')
const level=v=>Math.round(v*15)/15
// The offline demo has its own legacy tolerance. Its Chisel footer compares
// against the first target, while the preview checks every pair.
const previewMoved=(a,b)=>Math.sqrt((a.x-b.x)**2+(a.y-b.y)**2+(a.z-b.z)**2)>1e-4
function previewDepth(geo,targets,refs,allPairs=false){
 if(!geo)return targets.length>1||refs.some(f=>previewMoved(f.pose,targets[0]))
 if(!allPairs)return targets.some(p=>previewMoved(p,targets[0]))
 for(let i=1;i<targets.length;i++)for(let k=0;k<i;k++)if(previewMoved(targets[i],targets[k]))return true
 return false
}
export default function create(api){
 const {$,all,icon,ib,btn,option,tick,row,sel,h,gap,sep,ok,showDialog,closeDialog,formInput,toastMsg,render,refreshScene,remember,redraw,asset,active,staged,eye}=api
 let parameterEdit=null
 const studio=()=>globalThis.window?.filmStudio===true&&!!api.atlas
 let countdown=null,lastQuotePose,confirmShot=null
 const phases=new WeakMap(),retries=new WeakMap(),reconnected=new WeakSet()
 const clock=api.jobClock??=createJobClock(api)
 function refreshFooter(offer){
   const holder=$('#rightBottom')
   if(studio()&&holder)holder.innerHTML=footer(offer)
 }
 // A scene undo restores new camera objects. Resolve unfinished shots by
 // identity so a replacement with the same display number never inherits one.
 const matches=(item,c)=>item.identity?item.identity===c.identity:!c.identity&&item.id===c.id
 function photoJobs(scene=api.S){
   return studio()?[...tasks.values()].filter(j=>j.type==='photo'&&!j.terminal&&!j.applied&&
     j.project===api.project.id&&target(j)===scene):[]
 }
 // Only a real assignment owns the camera's timer. An equivalent composition
 // also blocks a new request, even across free, staged and reshoot entry points.
 const ownsShot=(item,camera)=>!!item.id&&matches(item,camera)
 function shotBusy(camera,jobs=photoJobs()){
   return !!camera&&jobs.some(j=>j.items.some(i=>ownsShot(i,camera)||samePose(i.pose,camera.pose)))
 }
 function availableShots(cameras=staged(),jobs=photoJobs()){
   return jobs.length?cameras.filter(c=>!shotBusy(c,jobs)):cameras
 }
 // A second dispatch of the same click must not turn a staged batch into
 // a free shot when the shutter switches back to the live view.
 let stagedClick
 function cameraPhase(camera){
   const job=camera&&photoJobs().find(j=>j.items.some(i=>ownsShot(i,camera)))
   return job?{label:phases.get(job)?.label,jobID:job.id,asset:camera.asset}:phases.get(camera)
 }
 function shotTimer(camera){
   const entry=cameraPhase(camera)
   return entry&&entry.asset===camera.asset?clock.html(tasks.get(entry.jobID)):''
 }
 const initialPhotos=()=>api.S.initialPhotos?.filter(id=>api.S.cams.some(c=>c.asset===id)&&asset(id)?.url)||[]
 const history=[],tasks=new Map()
 // Read status is local UI state. It must not dirty an archive.
 const unread=new WeakSet()
 api.resultReady=project=>{
   if(studio()&&api.dialogKind!=='usage')unread.add(project)
 }
 // The chosen editor tab belongs to this scene, not to the last task
 // that finished. On reopen display the draft used for the next render.
 const promptTabs=new WeakMap()
 const selectPrompt=enhanced=>promptTabs.set(api.S,!!enhanced)
 let pending=null,timer,region=null,showRegion=false,editing=false,mode='draft',usePrompt=false,dirtyPrompt=null
 const quote=(num,d)=>Math.max(0,(d?50:40)+(num-1)*(d?10:8))
 const depthCost=camID=>camID&&!asset(api.cam(camID)?.asset)?.exr?2:quote(1,true)
 const header=(title,side='')=>'<div class="insTitle"><b>'+title+'</b>'+gap+side+'</div>'
 const group=(title,body)=>'<section class="ins">'+(title?header(title):'')+body+'</section>'
 const shortMsg=s=>'<p class="note">'+h(s)+'</p>'
 const field=(key,txt,on,disabled=false,t='')=>tick('job:option:'+key,txt,!!on,t,disabled)
 const assign=(n,s)=>{if(n&&n.textContent!==s)n.textContent=s}
 function settings(){
   const {S,U}=api,r=active(),a=asset(S.styleID),geom=api.model.hasMesh?.(S)
   const movie=S.movie,format=outputOf(S)
   const original=!S.enhanced||!(promptTabs.get(S)??(S.useEnhanced!==false))
   const txt=original?S.prompt:S.enhanced
   let output=header(icon(movie?'video':'image',15)+'　'+(movie?'视频':'图片')+'渲染',sel('job:format','输出画幅',labels.map((t,i)=>[i,t]),S.format||0))+
    row('输出尺寸','<b class="mono">'+format.width+' × '+format.height+'</b>')+
    row('空间参考',btn('job:refs',icon('layers',14)+r.length+' 张'+icon('chevron-right',13),'查看空间参考','valueBtn'))+
    (movie?field('withDepth','同时生成深度',S.withDepth)+api.player.mini?.():'')
   if(S.iterations||S.resultFilter||S.iterationsNewestFirst!=null){
     const list=(S.iterations||[{id:'iteration-1',number:1}]).slice()
     if(S.iterationsNewestFirst!==false)list.reverse()
     output+=row('渲染版本',sel('job:iteration','渲染版本',list.map(r=>[h(r.id),'版本 '+Number(r.number)]),S.iterationID||'iteration-1')+btn('job:gallery','结果','查看本版本素材','smallBtn'))
   }
   let prompt=header('场景提示词',ib('job:copyPrompt','copy','复制当前文本','',13)+(S.original?.trim()?ib('job:menu:prompt','ellipsis','提示词菜单','',15,'aria-haspopup="menu"'):''))
   if(S.enhanced)prompt+='<div class="segments">'+btn('job:text:original','原文','',original?'on':'')+btn('job:text:enhanced','增强描述','',!original?'on':'')+'</div>'
   prompt+='<textarea id="prompt" data-prompt-tab="'+(original?'original':'enhanced')+'" spellcheck="false" data-input="job:text" aria-label="场景提示词" placeholder="描述希望拍到的画面…">\n'+h(txt)+'</textarea>'+
    '<div class="jobPromptLine"><span id="promptSize">'+[...txt].length+' 字</span>'+gap+
    btn('job:compose',icon('wand-sparkles',13)+(S.enhanced?'重新增强':'独立增强'),api.atlas?'增强场景描述 · 20 积分':'增强预演','smallBtn')+'</div>'+
    (S.enhanced?field('useEnhanced','复用增强描述',S.useEnhanced!==false):field('enhance','生成时增强',S.enhance))
   const first=initialPhotos()
   if(api.atlas&&first.length&&!S.enhanced)prompt+=btn('job:firstCaption','生成场景描述 · '+first.length+' 张 · 20 积分','使用首次导入的前 '+first.length+' 张照片，提交前单独确认费用','sub wide')
   const style='<div class="styleRow"><span>风格参考</span>'+gap+(a?btn('vi:open:'+a.id,'<img alt="" src="'+h(a.url)+'">','查看风格图','stylePic')+ib('job:styleRemove','x','移除风格图','',14):'')+ib('job:style','image-plus','选择风格参考','',15)+'</div>'
   const seed=row('种子','<div class="seed">'+ib('job:random','dices','随机种子','',14)+api.input('job:seed',S.seed,'随机种子','inputmode="numeric"')+ib('job:option:locked',S.locked?'lock':'lock-open',S.locked?'种子已锁定':'按批递增，点击锁定',S.locked?'on':'',14)+'</div>')
   const follow=field('geo','遵循白模',S.geo,!geom,!geom?'需要先添加白模':'使用当前几何作为深度约束')+(S.geo?
     row('白模贴合度',api.range('job:fidelity',Math.round(level(S.fidelity/100)*15),0,15,1,'白模贴合度')+'<output>'+api.short(api.atlas?(1-voxelFor(S.fidelity)/.3)*100:S.fidelity,2)+'%</output>')+
     field('mask','白模深度遮罩',S.mask):'')
   return group('',output)+group('',prompt+style)+group('',seed+follow)
 }
 function summary(){
   const s=api.S
   if(s.movie){
     const p=api.path()
     return {text:h(p.name)+' · '+(p.end+1)+' 帧',estimate:quote(p.end+1,s.withDepth)}
   }
   const jobs=photoJobs(),pending=availableShots(staged(),jobs),targets=pending.length?pending.map(c=>c.pose):[api.physical()]
   if(!pending.length&&shotBusy({pose:targets[0]},jobs))return {busy:true,stagedCount:0,number:0,estimate:0,text:'此构图已有拍摄任务'}
   const refs=s.geo||(!api.atlas&&targets.length>1)?[]:active()
   const d=api.atlas?photoDepth(s.geo,targets,refs):previewDepth(s.geo,targets,refs)
   return {stagedCount:pending.length,text:pending.length?pending.length+' 个待拍机位':'当前构图',number:targets.length,
     method:s.geo?'atlasChisel':'atlasGenerate',returnDepth:d,estimate:quote(targets.length,d)}
 }
 const photoLabel=j=>[j.method==='atlasChisel'?'Chisel':'Generate',j.number+' 张',j.returnDepth?'RGBD':'RGB'].join(' · ')
 const photoQuote=j=>j.busy?'busy':[j.method,j.number,j.returnDepth,j.estimate,!!(j.stagedCount||j.items?.[0]?.id)].join(':')
 function photoWarning(j){
   if(j.returnDepth)return ''
   return j.items?.some(i=>i.previous&&asset(i.previous)?.exr)?'新版本将失去空间深度':'本次不生成空间深度'
 }
 function photoInfo(j){
   const warning=photoWarning(j)
   return '<span class="photoLabel">'+photoLabel(j)+'</span><small>'+nfmt(j.estimate)+' 积分</small>'+
     (warning?'<span class="photoWarning">'+warning+'</span>':'')
 }
 function reshootQuote(camID){
   if(shotBusy(api.cam(camID)))return {busy:true,label:'此机位或构图已有拍摄任务'}
   const j=snapshot('photo',camID)
   return {label:photoLabel(j)+' · '+nfmt(j.estimate)+' 积分',warning:photoWarning(j),confirm:needsRGBConfirmation(j)}
 }
 function renderLabel(type,value){
   if(type==='video')return value.end+1+' 帧 · '+nfmt(quote(value.end+1,api.S.withDepth))+' 积分'
   return reshootQuote(value).label
 }
 function phase(camera){
   const result=cameraPhase(camera)
   return result&&result.asset===camera.asset?result.label:''
 }
 // A new view has no scene camera until Atlas returns a usable result.
 // Store only its frozen thumbnail and a reserved number alongside the job.
 function pendingShots(scene=api.S){
   if(!studio())return []
   const queue=[...tasks.values()]
   if(countdown)queue.push(countdown.job)
   return queue.filter(j=>j.newShot&&!j.applied&&j.project===api.project.id&&target(j)===scene&&!scene.cams.some(c=>c.id===j.newShot.number))
     .map(j=>({...j.newShot,id:j.id,status:phases.get(j)?.label||'待继续',timer:clock.html(j),aspect:outputOf(j.source).aspect}))
 }
 function hasSceneTask(scene){
   return [countdown?.job,...tasks.values(),...running,...(clock.direct?.()||[])].some(j=>j&&!j.terminal&&target(j)===scene)
 }
 function nextShotNumber(scene){
   const occupied=new Set(scene.cams.map(c=>Number(c.id)))
   for(const j of tasks.values()){
     if(j.newShot&&!j.applied&&target(j)===scene)occupied.add(Number(j.newShot.number))
   }
   let next=Number(scene.next)||1
   while(occupied.has(next))next++
   return next
 }
 function reserveShot(j){
   if(j.type!=='photo'||j.items.length!==1||j.items[0].id)return
   const next=nextShotNumber(api.S)
   const width=320,height=Math.round(width/outputOf(j.source).aspect)
   let preview
   try{
     const frame=api.capture(j.items[0].pose,{width,height,layer:api.U.layer})
     preview=frame?.toDataURL('image/jpeg',.93)
   }catch(error){console.warn('无法采集取景预览',error.message)}
   j.newShot={number:String(next).padStart(2,'0'),preview}
   j.title='拍摄当前取景 · 机位 '+j.newShot.number
 }
 function paint(j,label){
   if(j.type==='depth'&&j.project===api.project.id&&j.scene===api.S.id)api.media.depthChanged?.(j)
   if(!studio())return
   const scene=target(j)
   if(!scene)return
   if(j.type==='photo')phases.set(j,{label})
   if(j.newShot&&!j.applied){
     if(scene===api.S&&!scene.movie){
       const card=()=>all('#strip [data-pending-shot]').find(el=>el.dataset.pendingShot===j.id)
       const node=card()
       if(!label||!node){
         api.dockHTML?.()
         if(label)card()?.scrollIntoView({block:'nearest',inline:'nearest'})
       }else assign(node.querySelector('[data-shot-status]'),label)
     }
   }
   const changed=new Set()
   if(j.type==='photo'){
     for(const item of j.items){
       if(!item.id)continue
       const camera=scene.cams.find(c=>matches(item,c))
       if(!camera)continue
       changed.add(camera)
       if(label)phases.set(camera,{label,asset:camera.asset,jobID:j.id})
       else if(phases.get(camera)?.jobID===j.id)phases.delete(camera)
     }
   }
   if(api.S!==scene&&!countdown&&!$('#rightBottom .shotCountdown'))return
   const holder=$('#rightBottom')
   if(holder){
     const now=holder.querySelector('[data-a="job:sendNow"]')
     const status=holder.querySelector('[data-render-status]')
     if(countdown&&now)assign(now,'立即提交 · '+countdown.seconds+' 秒')
     else if(!countdown&&status&&running.has(j)&&
       (status.dataset.renderStatus===j.id||j.type==='photo'&&clock.current().findLast(t=>t.type==='photo')?.id===status.dataset.renderStatus)){
       if(status.dataset.renderStatus===j.id)assign(status,progressLabel(j))
     }
     else holder.innerHTML=footer()
   }
   if(j.type==='photo'&&api.S===scene){
     for(const tag of all('#strip [data-shot-status]')){
       const c=api.cam(tag.dataset.shotStatus)
       if(c&&!changed.has(c))continue
       if(c){const text=phase(c)||(c.asset?'':'待拍');assign(tag,text);tag.hidden=!text}
       const timer=c?shotTimer(c):tag.closest('[data-pending-shot]')?.dataset.pendingShot===j.id?clock.html(j):null
       if(timer!=null){
         const old=tag.parentElement.querySelector('[data-job-time]')
         if(!timer)old?.remove()
         else if(!old||old.dataset.jobTime!==j.id){
           old?.remove();tag.insertAdjacentHTML('afterend',timer)
         }
       }
     }
   }
 }
 function endCountdown(send){
   if(!countdown)return
   const {job,approval,timer,deadline}=countdown
   countdown=null;clearInterval(timer);clearTimeout(deadline);api.hideTip?.()
   if(!send){paint(job,'');return toastMsg(job.type==='video'?'已取消视频渲染':job.type==='splat'?'已取消重建':'已取消拍摄')}
   return submitOnline(job,approval)
 }
 const needsRGBConfirmation=j=>j.type==='photo'&&j.method==='atlasChisel'&&j.number===1&&!j.returnDepth
 function confirmRGB(job,camID){
   const title=job.items[0].previous&&asset(job.items[0].previous)?.exr?'新版本将失去空间深度':'本次拍摄不生成空间深度'
   confirmShot={job,camID,project:api.project,scene:api.S}
   showDialog('confirmRGB',title,photoLabel(job)+' · '+nfmt(job.estimate)+' 积分',
     btn('close','取消','','','autofocus')+btn('job:confirmRGB','仍然拍摄','','primary','data-render-action'),'rgbConfirm')
 }
 // Compare only the request inputs. Timers, the current tab and the observer
 // may change while the modal is open. Never retarget a previous approval.
 function shotInputs(j){
   return JSON.stringify([j.project,j.scene,j.source.iterationID,j.method,j.number,j.returnDepth,j.estimate,
     j.items,j.refs,j.prompt,j.enhanced,j.enhance,j.style,j.seed,j.fidelity,j.mask,j.source.format,j.source.models])
 }
 function sendRGB(button){
   if(!confirmShot||api.dialogKind!=='confirmRGB')return
   if(api.dlg&&(!api.dlg.open||button!==api.dlg.querySelector('[data-a="job:confirmRGB"]')))return
   const {job,camID,project,scene}=confirmShot
   confirmShot=null
   closeDialog()
   const changed=()=>toastMsg('拍摄目标已变化，请重新拍摄。')
   if(!studio()||api.project!==project||api.S!==scene||target(job)!==scene||scene.movie||
      api.U.layer==='plan'||(camID&&!api.cam(camID)?.asset))return changed()
   if(camID&&shotBusy(api.cam(camID)))return changed()
   const current=snapshot('photo',camID)
   if(!needsRGBConfirmation(current)||shotInputs(current)!==shotInputs(job))return changed()
   const issue=validate(current)
   if(issue)return toastMsg(issue)
   return beginCountdown(job,camID,true)
 }
 function beginCountdown(job,camID,confirmed=false){
   if(countdown)return toastMsg('已在倒计时，可立即提交或取消')
   if(duplicate(job))return toastMsg('相同任务正在处理，请查看后台任务。')
   // A click can arrive before the next viewport tick. Compare the visible
   // offer to the frozen request before reserving a shot or asking for payment.
   if(job.type==='photo'&&!camID&&!confirmed){
     const live=$('[data-photo-quote]')
     if(live&&live.dataset.photoQuote!==photoQuote(job)){
       refreshFooter()
       return toastMsg('拍摄报价已更新，请核对输出和积分后再次点击拍摄。')
     }
   }
   const prior=job.type!=='photo'&&[...tasks.values()].find(t=>t.operation&&!t.terminal&&!t.applied&&t.error&&t.project===job.project&&t.scene===job.scene&&t.type===job.type&&
     t.subject===job.subject&&t.signature===job.signature&&t.prompt===job.prompt&&sameTargets(t,job))
   if(prior){jobs();return toastMsg('已有同批任务，请继续原任务。')}
   if(!confirmed&&needsRGBConfirmation(job))return confirmRGB(job,camID)
   reserveShot(job)
   const splat=job.type==='splat'
   const approval=api.approveAction?.(job.method,splat?job.refs.length:job.number,job.estimate)
   if(splat)closeDialog()
   const timed=splat?api.U.splatCountdown!==false:job.type==='video'?api.U.videoCountdown!==false:job.number>1&&api.U.batchCountdown!==false
   if(!timed)return submitOnline(job,approval)
   const until=performance.now()+5000
   const tick=()=>{
     if(countdown?.job!==job)return
     const seconds=Math.ceil((until-performance.now())/1000)
     if(seconds<=0)return endCountdown(true)
     countdown.seconds=seconds
     paint(job,seconds+' 秒')
   }
   countdown={job,approval,timer:setInterval(tick,1000),deadline:setTimeout(()=>{if(countdown?.job===job)endCountdown(true)},5000)}
   tick()
 }
 function progressLabel(job){
   return retries.get(job)||job.state+(job.state==='Atlas 生成中'&&job.progress>0?' · '+Math.round(job.progress*100)+'%':'')
 }
 const depthLabel=on=>on?'含深度':'仅彩色'
 function footer(offer){
   const {S,U}=api
   const newPath=S.movie?btn('moNew',icon('plus',15)+'新建路径','新建路径','sub wide timelineNew',api.motion?.drawing?'disabled':''):''
   const action='<div id="action">'+newPath
   if(studio()&&countdown){
     const {job:j,seconds}=countdown
     const title=(j.scene===api.S.id?'':h(j.sceneName)+' · ')+(j.type==='splat'?h(j.subject)+' · '+j.refs.length+' 张':j.number+(j.type==='video'?' 帧':' 张'))
     const details=j.type==='photo'?photoInfo(j):'<span class="trim">'+title+(j.type==='video'?' · '+depthLabel(j.returnDepth):'')+'</span><small>'+nfmt(j.estimate)+' 积分</small>'
     return action+'<div class="jobDetail">'+details+'</div><div class="shotCountdown">'+
       btn('job:sendNow','立即提交 · '+seconds+' 秒','立即提交','primary')+btn('job:stopCountdown','×','取消倒计时','sub')+'</div></div>'
   }
   const local=j=>j.project===api.project.id&&j.scene===S.id&&j.type===(S.movie?'video':'photo')
   const job=studio()&&[...running].find(j=>S.movie&&local(j)||j.project===api.project.id&&j.scene===S.id&&j.type==='splat')
   const extra=studio()?clock.current().filter(other=>other!==job):[]
   const others=()=>extra.length?'<div class="auxTimes">'+extra.map(other=>btn('job:jobs','<span class="trim">'+h(other.title)+'</span>'+clock.html(other),'查看后台任务')).join('')+'</div>':''
   if(job){
     const label=job.type==='splat'?h(job.subject):job.number+' 帧'
     const info='<span class="trim">'+label+' · '+nfmt(job.estimate)+' 积分'+(job.type==='video'?' · '+depthLabel(job.returnDepth):'')+'</span>'
     return action+'<div class="jobDetail">'+info+'<div class="renderTime"><small data-render-status="'+h(job.id)+'" role="status">'+h(progressLabel(job))+'</small>'+clock.html(job)+'</div>'+others()+'</div>'+btn('job:jobs','查看后台任务','','sub wide')+'</div>'
   }
   const sum=offer??summary(),n=sum.stagedCount
   const txt=S.movie?'渲染视频':n?'拍摄 '+n+' 张待拍':'拍摄当前取景'
   const count=S.movie?api.path().end+1+' 帧':(n||1)+' 张'
   const scope=S.movie?api.path().name:n?'全部启用的待拍机位':'新增机位'
   const failed=studio()&&[...tasks.values()].findLast(j=>local(j)&&j.error)
   const issue=failed&&(failed.applied?'结果待保存':failed.terminal?'任务失败':failed.operation?'任务中断':'提交未完成')
   const warning=failed?btn('job:jobs',issue+' · 查看',failed.error,'shotIssue'):''
   if(studio()&&!S.movie){
     const busy=!!sum.busy
     const current=extra.findLast(local)
     const status=current?btn('job:jobs','<span class="trim" data-render-status="'+h(current.id)+'">'+h(progressLabel(current))+'</span>'+
       clock.html(current)+(extra.length>1?'<span>+'+(extra.length-1)+'</span>':''),'查看后台任务','shotProgress'):others()
     const errorLink=failed?btn('job:jobs',icon('circle-alert',14)+'<span>'+issue+' · 查看</span>',issue+' · '+failed.error,'shotIssue'):''
     const activity=status||errorLink?'<div class="shotActivity">'+status+errorLink+'</div>':''
     const info=busy?'<span class="photoLabel">'+sum.text+'</span>':photoInfo(sum)
     return action+'<div class="jobDetail" data-photo-quote="'+photoQuote(sum)+'">'+info+activity+'</div>'+
       btn('job:shoot',icon('camera',15)+txt,busy?'此构图已有任务，移动或调整镜头后可继续拍摄':txt,'primary wide',
         U.layer==='plan'||busy?'disabled':needsRGBConfirmation({...sum,type:'photo'})?'':'data-render-action')+'</div>'
   }
   const subject='<span class="captureScope trim" data-tip="'+h(scope)+'">'+h(scope)+'</span>'
   const scopeLine=S.movie?(warning||subject)+'<div class="videoScope">'+count+
     btn('job:showDepth',depthLabel(S.withDepth)+icon('chevron-right',11),depthLabel(S.withDepth)+' · 定位到「同时生成深度」','videoDepth')+'</div>':
     '<span class="trim" data-tip="'+h(scope)+'"><span class="captureScope">'+h(scope)+' · </span>'+count+'</span>'
   return action+'<div class="jobDetail">'+scopeLine+
     '<small data-tip="'+(api.atlas?'Atlas 预估，实际费用以服务结算为准':'按本机旧费率预估，本地预演实际消耗 0')+'">约 '+nfmt(sum.estimate)+' 积分</small>'+others()+'</div>'+
     btn('job:shoot',icon(S.movie?'video':'camera',15)+txt,txt,'primary wide',(U.layer==='plan'?'disabled ':'')+(studio()?'data-render-action':''))+'</div>'
 }
 function settingsAux(){
   return api.U.right==='render'?btn('job:splat',icon('blend',16)+'重建 Splat…'+gap+icon('chevron-right',13),'','splatBtn'):''
 }
 const referenceList=createReferenceList(api),refs=referenceList.open
 function style(){
   const list=api.assets().filter(a=>a.kind==='photo').sort((a,b)=>b.time-a.time)
   showDialog('style','风格参考',btn('job:stylePick',icon('image-plus',18)+'选择图片，或拖入与粘贴','','dropHere')+'<h3>最近图片</h3><div class="styleGrid">'+list.map(a=>btn('job:styleUse:'+a.id,'<img alt="" src="'+h(a.url)+'" title="'+h(a.name)+'">',a.name,'stylePic')).join('')+'</div>',btn('close','取消'))
 }
 async function setStyle(f){
   if(!f||!/^image\/(jpeg|png|webp)/.test(f.type))throw Error('请选择 JPEG、PNG 或 WebP')
   const s=api.S,iteration=s.iterationID
   const a={name:f.name,kind:'photo',source:'风格参考',scene:api.S.id,url:URL.createObjectURL(f),ext:f.type==='image/jpeg'?'jpg':f.type.split('/')[1]}
   const i=await imageOf(a);a.width=i.width;a.height=i.height
   if(api.S!==s||s.iterationID!==iteration){URL.revokeObjectURL(a.url);throw Error('风格图目标版本已变更')}
   api.addAsset(a);useStyle(a.id)
 }
 function useStyle(id){
   remember('选择风格图');api.S.styleID=id;closeDialog();api.rightHTML()
 }
 // Even if the author later restores the same text or switches enhancement
 // back on, a request already in flight must not replace that choice.
 function protectPrompt(){
   const {S,project}=api
   for(const j of [...(project.atlasJobs||[]),countdown?.job,pending]){
     if(j?.type==='photo'&&j.enhance&&j.project===project.id&&j.scene===S.id&&jobSettings(S,j)===S)j.keepPrompt=true
   }
 }
 function reuse(a){
   if(!a)return
   protectPrompt();remember('复用提示词');const s=api.S
   s.prompt=a.prompt||'';s.enhanced=a.enhanced||'';s.useEnhanced=!!s.enhanced
   selectPrompt(s.enhanced);s.enhance=false
   api.U.right='render';api.U.rHide=false;render();toastMsg('已复用原文和已有描述，保留当前种子')
 }
 function compose(){
   if(api.atlas)return prepare('compose')
   const s=api.S
   const base=s.prompt.trim()||s.name
   const hint=s.light==='night'?'以檐下的暖光和微弱天光交代远近，保留竹林暗部层次。':'沿用自然天光的照射方向，保持木材、瓦片和竹叶的细节。'
   const draft=base+' '+(api.project.id==='tea'?hint:'维持当前机位的前后景关系和光线方向。')+' 视角和构图依照所选相机，空间关系与参考一致。'
   showDialog('compose','提示词增强预演',shortMsg('以下为本地示例，可编辑后复用。实际消耗 0 积分，未调用云端描述服务。')+'<textarea id="draftText" rows="6" autofocus>'+h(draft)+'</textarea>',ok('job:useText','采用描述'))
 }
 function textStart(){
   api.startFlow?.('input')
   const last=api.project.inputTasks?.findLast(j=>j.task==='atlasTextToImage'&&j.scene===api.S.id)
   const count=last?.count||1,aspect=last?.aspect||labels[api.S.format]||'16:9'
   showDialog('textStart',api.atlas?'从文字开始':'文字生图','<textarea id="concept" placeholder="描述地点、光线和氛围…" autofocus>'+h(api.S.prompt)+'</textarea>'+row('工作画幅',sel('job:aspect','画幅',labels.map(k=>[k,k]),aspect))+row('张数',sel('job:count','数量',[[1,'1 张'],[2,'2 张'],[4,'4 张']],count))+
   (api.atlas?'<hr>'+row('预计费用','<b id="conceptCost">'+nfmt(count*40)+' 积分</b>')+shortMsg('每张 40 积分。下一步在系统窗口确认费用后提交。'):shortMsg('离线模式保存概念图请求，允许将已有图片导回素材库。')),
   (api.atlas?btn('close','返回')+(last?.photos?btn('pr:inputResume:'+last.id,'查看候选图','','sub'):''):btn('pr:import','导回图片'))+gap+btn('job:saveText',api.atlas?'下一步':'导出请求','','primary'))
 }
 const nextSeed=value=>String((BigInt(value)+1n)%9223372036854775808n)
 // Reserve the next free seed synchronously. Only an accepted operation can
 // advance the inspector, even if a later request is acknowledged first.
 function requestSeed(type){
   let seed=String(api.S.seed)
   if(!studio()||api.S.locked||!['photo','video'].includes(type)||!/^\d{1,19}$/.test(seed))return seed
   const taken=new Set()
   for(const job of tasks.values()){
     if(job.project===api.project.id&&target(job)===api.S&&jobSettings(api.S,job)===api.S&&
       !job.applied&&!job.terminal&&['photo','video'].includes(job.type))taken.add(job.seed)
   }
   while(taken.has(seed))seed=nextSeed(seed)
   return seed
 }
 function advancesSeed(dest,j){
   if(!dest||dest.locked||!['photo','video'].includes(j.type)||j.source.locked)return false
   const start=BigInt(j.source.seed??j.seed)
   const offset=value=>BigInt.asUintN(63,BigInt(value)-start)
   return offset(dest.seed)<=offset(j.seed)
 }
 function snapshot(type,camID,firstCaption=false){
   const {S,project}=api,path=api.path(),video=type==='video',targetCam=camID&&api.cam(camID)
   const candidates=type==='compose'&&S.geo?S.cams.filter(c=>c.enabled):targetCam?(api.studio.selected(targetCam)?S.cams.filter(c=>c.asset&&api.studio.selected(c)):[targetCam]):staged()
   const targets=type==='photo'?availableShots(candidates):candidates
   const omitted=new Set(targetCam?targets.map(c=>c.id):[])
   const refs=firstCaption?initialPhotos().map(id=>api.frameFor(S.cams.find(c=>c.asset===id))).filter(Boolean):active().filter(f=>!omitted.has(f.no))
   const items=(targets.length?targets:[{id:null,pose:api.physical(),name:'当前取景'}]).map(c=>({id:c.id,name:cameraTitle(c),explicitName:!!c.explicitName,identity:c.identity,scale:c.scale||1,pose:copy(c.pose),previous:c.asset||null}))
   const number=video?path.end+1:items.length
   const j={id:id('job'),state:'待确认',type,scene:S.id,project:project.id,sceneName:S.name,projectName:project.name,time:Date.now(),
    title:type==='splat'?'重建 Splat':video?'渲染视频':camID?'重新拍摄 '+items.map(i=>i.id).join('、'):targets.length?'拍摄 '+number+' 张待拍':'拍摄当前取景',
    subject:type==='splat'?(mode==='refine'?'精修':'草稿'):video?path.name+' · '+number+' 帧':items.map(i=>i.id||i.name||'当前取景').join('、')+' · '+number+' 张',
    layer:S.geo&&!firstCaption?'geo':'cloud',prompt:S.prompt,enhanced:S.useEnhanced!==false&&S.enhanced||'',enhance:S.enhance&&!S.enhanced,style:S.styleID,
    fidelity:S.fidelity,mask:S.mask,seed:requestSeed(type),number,refs,items,method:type==='splat'?'posedImages2Splats':S.geo?'atlasChisel':'atlasGenerate',
    pathID:video?path.id:null,route:video?copy(path):null,poses:video?Array.from({length:number},(_,t)=>copy(api.motion.sample(path,t))):[],
    source:copy(S),region:type==='splat'&&showRegion&&region?{frame:copy(region.frame),halfExtents:[...region.halfExtents]}:null,quality:mode,usePrompt,
    signature:refs.map(f=>f.worldID).join('|')}
   if(api.atlas)freezeAtlas(j)
   else if(!video)j.returnDepth=previewDepth(S.geo,items.map(i=>i.pose),refs,true)
   if(video)j.returnDepth=S.withDepth
   if(type==='splat')j.estimate=mode==='refine'?5000:500
   else if(!api.atlas||type!=='compose')j.estimate=quote(number,j.returnDepth)
   if(firstCaption)j.title='生成场景描述'
   return j
 }
 function validate(j){
  if(j.online){
    const issue=onlineIssue(j)
    if(issue)return issue
    if(j.type==='compose')return j.layer==='geo'&&!api.model.hasMesh?.(j.source)?'没有可用白模。':null
    if(j.type==='splat'&&[...tasks.values()].some(t=>t.scene===j.scene&&t.project===j.project&&t.type==='splat'&&!t.terminal&&!t.applied))return '已有重建任务，请从后台任务查看或继续。'
  }
  if(j.type==='splat'){
    if(j.refs.length<2)return '重建至少需要两张启用的 RGBD 照片。'
    if(j.quality==='refine'&&j.refs.length>512)return '精修输入最多 512 张，请调整启用的参考。'
    if(j.usePrompt&&!clean(j.enhanced||j.prompt))return '请填写提示词，或关闭「使用当前提示词」。'
    const k=j.refs[0].K
    if(!['1280x720','720x1280','960x720','528x704'].includes(k.width+'x'+k.height))return '请使用已支持的网格尺寸 1280×720、720×1280、960×720 或 528×704。'
    if(j.refs.some(r=>r.K.width!==k.width||r.K.height!==k.height))return '已启用的参考照片网格尺寸不一致。'
  }else{
    if(j.layer==='cloud'&&!j.refs.length)return '没有其他有效 RGBD 参考。请先启用参考或添加白模。'
    if(j.layer==='geo'&&!api.model.hasMesh?.(j.source))return '没有可用白模。'
    if((!j.online||j.layer==='geo')&&!api.stage.gl)return '本地三维拍摄需要 WebGL 2。'
    if(j.type==='video'&&j.route?.hidden)return '当前路径已隐藏。请先在运镜列表中显示。'
    if(j.type==='video'&&!(api.motion.hasMotion?.(j.route)??(procedural(j.route)||timesFor(j.route,'master').length>=2)))return '请先在另一个时刻记录构图。'
    if(j.type==='photo'&&j.items.some(i=>i.id&&api.cam(i.id)?.locked))return '所选机位已锁定，请先解锁或调整选择。'
   }
 }
 function prepare(type=api.S.movie?'video':'photo',camID,firstCaption=false){
   if(confirmShot&&api.dialogKind==='confirmRGB')return
   if(type==='photo'&&camID&&shotBusy(api.cam(camID)))return toastMsg('此机位或构图已有拍摄任务，请查看后台任务。')
   if(api.atlas&&camID&&!api.cam(camID)?.asset)return toastMsg('找不到要重新拍摄的照片')
   const j=snapshot(type,camID,firstCaption)
   const reason=validate(j)
   if(reason)return toastMsg(reason)
   if(studio()&&['photo','video','splat'].includes(j.type))return beginCountdown(j,camID)
   pending=j
   const geo=j.layer==='geo',multi=j.type==='photo'&&geo&&!j.returnDepth
   if(j.online){
     const renderTask=j.type==='photo'||j.type==='video'
     const detail=multi?'目标机位位于同一位置，白模仅返回 RGB。可补一个有平移的机位获取深度。':
       j.type==='compose'?'原文会随图片提交，增强稿可单独编辑。':j.type==='splat'?(j.region?'使用当前重点区域。':'使用全部启用的参考。'):'将按确认时的机位、参考和渲染设置提交。'
     return showDialog('prepare',j.title+' · Atlas',
       row('场景','<b class="trim">'+h(j.sceneName)+'</b>')+row('范围','<span class="trim">'+h(j.subject)+'</span>')+
       (j.type==='compose'?'':row('参考照片','<b>'+j.refs.length+' 张</b>'))+
       row('任务','<span>'+({atlasChisel:'白模拍摄',atlasGenerate:'新视角生成',atlasComposePrompt:'场景描述增强',posedImages2Splats:'重建 Splat'})[j.method]+(renderTask?' · '+(j.returnDepth?'含深度':'仅彩色'):'')+'</span>')+
       '<hr>'+row('预计费用','<b>'+nfmt(j.estimate)+' 积分</b>')+shortMsg(detail+' 下一步在系统窗口确认费用后提交。'),
       (multi?btn('job:more','补机位'):'')+gap+ok('job:begin','下一步'))
   }
   const packageMode=j.type==='splat'&&j.quality==='refine'
   let tips=multi?'当前只有一个目标位置，Chisel 只返回 RGB。可先补一个不同位置的机位。':
    j.type==='splat'?packageMode?'精修需要 Atlas。将导出请求参数和原始输入，不会用本地结果代替。':'在本地按参考深度生成一份 SPZ 预览，每个有效像素一个高斯点。':'以当前场景渲染本地预演。不会生成新的画面内容或提交到 Atlas。'
   const cost=geo&&j.refs.length+4*j.number>128&&j.type!=='splat'?'<p class="feedback">这个组合超出现有 Chisel 请求预算，只可本地预演。</p>':''
   showDialog('prepare',j.title+' · '+(packageMode?'导出请求':'本地预演'),
     row('场景','<b class="trim">'+h(j.sceneName)+'</b>')+row('范围','<span class="trim">'+h(j.subject)+'</span>')+row('参考照片','<b>'+j.refs.length+' 张</b>')+
     row('计划使用','<span>'+j.method+(j.type!=='splat'?' · '+(j.returnDepth?'RGBD':'RGB'):'')+'</span>')+
     '<hr>'+row('按本机旧费率估算','<span>约 '+nfmt(j.estimate)+' 积分</span>')+row('本次实际费用','<b>0 积分</b>')+shortMsg(tips)+cost,
     (multi?btn('job:more','补机位'):'')+gap+ok('job:begin',packageMode?'导出输入':multi?'仅预演 RGB':'开始预演'))
 }
 function log(sid,data){
   const s=api.scenes[sid]
   const entry={id:id('event'),project:api.project.id,projectName:api.project.name,scene:sid,sceneName:s?.name||'',time:Date.now(),...data}
   history.unshift(entry);update();return entry
 }
 function start(){
   if(!pending||timer)return
   if(pending.online)return submit()
   if(pending.type==='splat'&&pending.quality==='refine')return exportRefine(pending)
   let left=5
   const foot=api.dlg.querySelector('.dlgFoot')
   foot.innerHTML=ok('job:confirm','确认预演（5）')
   timer=setInterval(()=>{
     if(!--left)return submit()
     assign(foot.querySelector('.primary'),'确认预演（'+left+'）')
   },1000)
 }
 async function exportRefine(j){
   const {bundle}=await import('./resources.js')
   const {zipSync}=await import('@film/vendor/libs/fflate.module.js')
   const payload=await bundle(j.refs,asset,j.usePrompt?(j.enhanced||j.prompt):'')
   payload['重建设置.json']=new TextEncoder().encode(JSON.stringify({method:j.method,refine:true,region:j.region,prompt:j.usePrompt?(j.enhanced||j.prompt):undefined,submitted:false},null,2))
   api.saveAs(new Blob([zipSync(payload,{level:0})]),'精修输入_'+j.sceneName,'zip')
   closeDialog();log(j.scene,{title:'精修输入',state:'已导出',subject:j.subject})
 }
 function dialogClosing(k){
   if(k==='confirmRGB')confirmShot=null
   if(k!=='prepare')return
   clearInterval(timer);timer=null;pending=null
 }
 function submit(){
   if(!pending)return
   const j=pending;closeDialog();closeRegion()
   const scene=api.projects.get(j.project)?.scenes[j.scene]
   if(!scene)return toastMsg('来源场景已移除')
   api.changes.finish()
   if(j.online)return submitOnline(j)
   const draftSettings=jobSettings(scene,j)
   if(draftSettings&&!draftSettings.locked&&j.type!=='splat')draftSettings.seed=String((BigInt(j.seed)+1n)%9223372036854775808n)
   if(j.type==='video'){
    let p=scene.paths.find(p=>p.id===j.pathID);if(p)p.submitted=true
   }
   j.state='排队中';j.progress=0;tasks.set(j.id,j);render();toastMsg('已加入本地预演 · '+j.subject)
   setTimeout(()=>execute(j),0)
 }
 function duplicate(j){
   if(studio()&&j.type==='photo'){
     const jobs=photoJobs(target(j))
     return j.items.some(i=>shotBusy(i,jobs)||
       (!i.id&&stagedClick&&jobs.includes(stagedClick.job)&&samePose(stagedClick.pose,i.pose)))
   }
   return [...tasks.values()].some(t=>t.online&&t.project===j.project&&t.scene===j.scene&&t.type===j.type&&running.has(t)&&
     (studio()||t.seed===j.seed)&&t.subject===j.subject&&t.signature===j.signature&&t.prompt===j.prompt&&sameTargets(t,j))
 }
 function submitOnline(j,approval){
   const p=api.projects.get(j.project)
   if(!p?.scenes[j.scene])return toastMsg('来源场景已移除')
   if(duplicate(j))return toastMsg('相同任务正在处理，请查看后台任务。')
   api.changes.finish()
   if(studio()&&j.type==='photo'&&j.items[0].id&&!j.items[0].previous){
     stagedClick={job:j,pose:copy(api.physical())}
     queueMicrotask(()=>{if(stagedClick?.job===j)stagedClick=null})
   }
   ;(p.atlasJobs??=[]).push(j);tasks.set(j.id,j)
   return executeOnline(j,approval)
 }
 function depthJob(camID){
   return api.project.atlasJobs?.find(j=>j.type==='depth'&&j.scene===api.S.id&&j.items[0].id===camID&&!j.terminal)
 }
 function depthIssue(camID,refCamIDs=[]){
   if(depthJob(camID))return '此机位已有深度任务，请从后台任务查看。'
   try{depthRequest(api,camID,refCamIDs);return ''}catch(e){return e.message}
 }
 function startDepth(camID,refCamIDs=[]){
   if(depthJob(camID)){toastMsg('此机位已有深度任务，请从后台任务查看。');return null}
   try{
     const j=depthRequest(api,camID,refCamIDs)
     j.id=id('job');j.estimate=depthCost(camID)
     submitOnline(j,api.approveAction?.(j.method,j.number,j.estimate))
     return j
   }catch(e){toastMsg(e.message);return null}
 }
 function finishDepth(j,applied){
   const p=api.project
   if(!j?.candidate||j.type!=='depth'||j.project!==p.id||(applied&&j.scene!==api.S.id)||!p.atlasJobs?.includes(j))return false
   const record=p.atlasHistory?.find(r=>r.id===j.id)
   if(record)record.state=applied?'已应用':'已放弃'
   forget(j,p);update()
   if(j.scene===api.S.id)api.media.depthChanged?.(j)
   void api.persistAtlas?.(p)
   return true
 }
 function sameTargets(a,b){
   if(a.source.iterationID!==b.source.iterationID)return false
   return JSON.stringify([a.poses,a.items.map(i=>i.pose),a.settings,a.fidelity,a.mask,a.style,a.enhanced,a.enhance,a.layer,a.source.format,a.returnDepth])===
     JSON.stringify([b.poses,b.items.map(i=>i.pose),b.settings,b.fidelity,b.mask,b.style,b.enhanced,b.enhance,b.layer,b.source.format,b.returnDepth])
 }
 function target(j){return api.projects.get(j.project)?.scenes[j.scene]}
 function register(j,a){return api.addAsset(a,api.projects.get(j.project))}
 const delay=()=>new Promise(r=>setTimeout(r,0))
 function metadata(j,enhanced=j.enhanced){
   return {kind:'photo',iterationID:j.source.iterationID,scene:j.scene,sceneName:j.sceneName,batch:j.id,source:j.online?'Atlas · '+j.method:'本地预演',operation:j.operation,prompt:j.prompt,promptUsed:j.promptUsed,enhanced,seed:j.seed,
     model:j.online?j.method:'本机 · '+(j.layer==='geo'?'白模':'RGBD'),styleID:j.style,settings:{...j.settings,geo:j.layer==='geo',fidelity:j.fidelity,mask:j.mask,returnDepth:j.returnDepth},inputs:j.refs.map(f=>f.asset)}
 }
 async function takePhoto(j){
   const list=[]
   for(let i=0;i<j.items.length;i++){
    if(!target(j))throw Error('来源场景已移除')
    const c=j.items[i],p=c.pose,geo=j.layer==='geo'
    const {width,height}=outputOf(j.source)
    const capture=pass=>api.capture(p,{pass,refs:j.refs,scene:j.source,layer:j.layer,width,height})
    const rgb=capture('rgb')
    if(!rgb)throw Error('取景画面还没有准备好')
    const z=capture('depth')
    if(!z?.depth?.some(v=>v>0))throw Error('画面中没有有效表面，请调整机位或参考')
    const shape=geo?capture('id'):null,lines=geo?capture('lines'):null
    const a={...metadata(j),placementScale:1,pose:copy(p),width:rgb.width,height:rgb.height,K:calibration(p,width,height).intrinsics,url:rgb.toDataURL('image/png'),ext:'png',
     name:c.name||'未命名',explicitName:!!c.explicitName,source:geo?'白模预演 · 本地采集':'点云预演 · 本地投影',idURL:shape?.toDataURL(),lineURL:lines?.toDataURL(),inputDepthURL:geo?z.toDataURL():null}
    if(j.returnDepth){
     a.d=z.depth;a.depthURL=grayDepth(a.d,z.width,z.height);a.exr=base64(encodeZ(a.d,z.width,z.height))
     a.depthSource=geo?'本机白模采集':'本机点云重投影'
    }
    list.push([c,a]);j.progress=(i+1)/j.items.length;update();await delay()
   }
   applyPhotos(j,list)
 }
 function generatedDescription(j,out){
   // Atlas also returns promptUsed for literal, unenhanced requests.
   if(j.type!=='photo'||j.enhance!==true||j.enhanced||j.source.enhanced)return
   return [out.promptUsed,out.enhancedPrompt].find(text=>
     typeof text==='string'&&text.trim()&&text.trim()!==j.prompt?.trim())
 }
 function fillEnhancedPrompt(j,dest,text){
   if(!text||j.keepPrompt)return
   const owner=jobSettings(dest,j)
   if(!owner||owner.enhanced||owner.prompt!==j.prompt||owner.enhance!==j.source.enhance||
      owner.useEnhanced!==j.source.useEnhanced)return
   // A new iteration starts with useEnhanced=false but has no draft yet.
   // Keep the complete response untrimmed for editing, copying and reuse.
   if(dirtyPrompt?.owner===owner)commitText()
   owner.enhanced=text;owner.useEnhanced=true
   if(owner===dest)promptTabs.set(dest,true)
 }
 function applyPhotos(j,list,description){
   api.changes.finish()
   const dest=target(j)
   if(!dest)throw Error('场景已移除，停止回填')
   const prior=copy(dest),current=jobSettings(dest,j)===dest
   for(let [request,a] of list){
     const reserved=j.newShot?.number
     const c=request.id?dest.cams.find(q=>matches(request,q)):
       current?api.studio.addPose(request.pose,dest,null,reserved):null
     if(c&&current&&(c.asset??null)===(request.previous??null)&&!c.locked&&(c.scale||1)===(request.scale||1)&&samePose(c.pose,request.pose)){
       const previous=copy(c.pose),enabled=c.enabled
       api.saveVersion(c.id,a,{scene:dest.id,projectID:j.project,adopt:true})
       c.enabled=enabled
       if(studio())phases.set(c,{label:'已完成',asset:c.asset})
       c.pose=previous;c.scale=1
       if(dest.last===c.id&&api.S===dest&&!dest.movie&&samePose(dest.photoPose,request.pose))dest.preview=c.id
     }else{
       // The reserved display number never identified a camera.
       register(j,{...a,camID:request.id||null,identity:request.identity})
       if(c&&studio())phases.set(c,{label:'已入库',asset:c.asset})
     }
   }
   fillEnhancedPrompt(j,dest,description)
   api.changes.record(j.title+'应用照片',prior,dest,j.project)
 }
 const running=new Set()
 function deactivate(project){
   if(confirmShot?.project===project)confirmShot=null
   clock.detach(project)
   // Detach presentation state only. The project's durable jobs retain
   // their operation IDs, including downloads that need to be resumed.
   for(const [id,j] of tasks)if(j.project===project.id)tasks.delete(id)
   for(let i=history.length-1;i>=0;i--)if(history[i].project===project.id)history.splice(i,1)
   if(countdown?.job.project===project.id)endCountdown(false)
   clearInterval(timer);timer=null
   closeRegion();region=null;showRegion=false;mode='draft';usePrompt=false
   parameterEdit=dirtyPrompt=pending=null
   update()
 }
 function resume(){
   if(!api.atlas)return
   for(const j of api.project.atlasJobs||[]){
     if(j.project!==api.project.id||tasks.has(j.id)||!j.online||!/^job-[a-z0-9-]+$/i.test(j.id))continue
     if(j.state!=='待选择'&&!j.candidate&&!j.error&&!running.has(j)){j.state='等待继续';j.error=j.operation?'可接续原任务和下载。':'请核对后恢复原请求。'}
     tasks.set(j.id,j)
     paint(j,j.terminal?'失败':j.applied?'待保存':running.has(j)?'处理中':'待继续')
   }
   update()
 }
 // Called once after the host has bound an opened archive. resume() also
 // runs on every scene change and only reattaches the existing task cards.
 async function reconnect(){
   const p=api.project
   if(!api.atlas||reconnected.has(p))return
   reconnected.add(p)
   resume()
   if(p.atlasReleases?.length){
     await retryAtlasReleases(api,p)
     if(api.project!==p)return
   }
   const seen=new Set()
   function claim(j){
     if(j.terminal||j.candidate||(!j.applied&&(j.photos||j.placed))||j.state==='待选择'||!Object.hasOwn(p.scenes,j.scene)||
        typeof j.operation!=='string'||!/^[a-zA-Z0-9_-]+$/.test(j.operation)||seen.has(j.operation))return false
     if(!j.applied&&p.atlasHistory?.some(r=>r.operation===j.operation))return false
     seen.add(j.operation)
     return true
   }
   const jobs=(p.atlasJobs||[]).filter(j=>tasks.get(j.id)===j&&
     ['photo','video','compose','splat','depth'].includes(j.type)&&claim(j))
   await Promise.all([...jobs.map(j=>executeOnline(j)),api.reconnectInputs?.(claim)])
 }
 function forget(j,p){
   tasks.delete(j.id)
   if(p)p.atlasJobs=(p.atlasJobs||[]).filter(x=>x.id!==j.id)
 }
 async function executeOnline(j,approval){
   if(running.has(j)||j.terminal||j.candidate||j.state==='待选择')return
   const p=api.projects.get(j.project),s=target(j)
   if(!s)return toastMsg('来源场景已移除')
   const scope={project:p,scene:s,approval,onRetry(seconds){
     if(api.projects.get(j.project)!==p)return
     if(seconds>0)retries.set(j,'Atlas 限流 · '+seconds+' 秒后自动重试')
     else retries.delete(j)
     paint(j,seconds>0?'限流重试':j.state.startsWith('下载')?'下载中':'处理中');update()
   }}
   const persist=()=>api.persistAtlas?.(p)
   running.add(j);clock.start(j,p)
   j.state=j.operation?'继续原任务':'准备提交';j.error='';j.progress=0;update()
   paint(j,j.applied?'待保存':j.operation?'处理中':'提交中')
   try{
    if(!j.applied){
     const out=await renderAtlas(api,j,scope,()=>{
       update()
       paint(j,j.state.startsWith('下载')?'下载中':'处理中')
     },async()=>{
       const dest=jobSettings(target(j),j)
       if(advancesSeed(dest,j)){
         dest.seed=nextSeed(j.seed)
         const input=api.S===dest&&$('[data-input="job:seed"]')
         if(input&&input!==document.activeElement)input.value=dest.seed
       }
       if(!await persist())toastMsg('任务号尚未存入工程，请在退出前保存。')
     })
     if(['photo','video'].includes(j.type)){
       j.state='正在回填'
       paint(j,'回填中')
     }
     const dest=target(j)
     if(!dest||api.projects.get(j.project)!==p||!p.atlasJobs?.includes(j))throw Error('来源场景被移除，请恢复场景后继续原任务。')
     if(out.firstDepth){
       const [i]=j.items,c=dest.cams.find(c=>c.identity===i.identity&&c.id===i.id)
       const source=asset(i.previous)
       if(!source)throw Error('原照片已移除。')
       const {id,frame,_img,images,textures,pts,maResourceKey,originalNo,baseID,scene,sceneName,identity,camID,...photo}=source
       const version={...photo,...out.firstDepth,pose:copy(i.pose),K:i.K,placementScale:i.scale,
         parentAsset:i.previous,source:j.title,depthOperation:j.operation}
       if(c&&c.asset===i.previous&&samePose(c.pose,i.pose)&&(c.scale||1)===i.scale){
         api.changes.finish()
         const prior=copy(dest),enabled=c.enabled
         api.saveVersion(i.id,version,{scene:dest.id})
         c.enabled=enabled
         api.changes.record(j.title,prior,dest,j.project)
       }else register(j,{...version,scene:j.scene,sceneName:j.sceneName,camID:i.id,identity:i.identity,builtIn:false,time:Date.now()})
     }else if(out.candidate){
       j.candidate=out.candidate
     }else if(out.text){
       j.text=out.text
       const owner=jobSettings(dest,j)
       if(owner&&owner.prompt===j.prompt&&owner.enhanced===j.source.enhanced){
         api.changes.finish()
         const prior=copy(dest)
         owner.enhanced=out.text;owner.useEnhanced=true
         if(owner===dest)promptTabs.set(dest,true)
         api.changes.record('增强场景描述',prior,dest,j.project)
       }
     }else if(out.splats){
       for(const result of out.splats){
         const quality=j.quality==='refine'?'精修':'草稿'
         const a=register(j,{...result,...metadata(j),kind:'splat',region:j.region,signature:j.signature,quality,ext:'spz',
           name:quality+' '+(result.label||new Date().toLocaleTimeString()),url:asset(j.refs[0].asset)?.url||''})
         if(jobSettings(dest,j)===dest&&!dest.splat)dest.splat=a.id
       }
     }else if(out.frames)await api.player.create(j,out)
     else{
       j.promptUsed=out.promptUsed
       const description=generatedDescription(j,out)
       applyPhotos(j,out.photos.map(([request,a])=>[request,{...metadata(j,description),...a}]),description)
     }
     if(!j.candidate)j.applied=true
     j.state=j.candidate?'待确认深度':'已完成';j.progress=1;clock.finish(j)
     const {id,title,subject,time,scene,project,projectName,sceneName,operation,state,estimate,text}=j
     ;(p.atlasHistory??=[]).unshift({id,title,subject,time,scene,project,projectName,sceneName,operation,state,estimate,text,elapsedMs:j.elapsedMs})
     api.resultReady(p)
     if(!j.candidate&&dest===api.S)refreshScene()
    }
    if(!j.candidate)forget(j,p)
    const {saved,released}=await persistAtlasResult(api,p,s,j.operation)
    if(!saved){
      if(j.candidate)return toastMsg('深度候选已返回，请保存工程后再退出。')
      throw Error('结果已回填，请继续保存工程。')
    }
    if(!released)return toastMsg('结果已保存，将在重开工程时重试清理本地回执。')
    if(j.candidate&&api.dialogKind==='depthWait')return
    toastMsg(j.projectName+' / '+j.sceneName+' · '+j.title+'完成'+(j.elapsedMs!=null?' · 用时 '+formatElapsed(j.elapsedMs):'')+(j.candidate?'，可在后台任务对比深度。':j.text?'，可在生成记录查看。':'，可在素材库查看。'))
   }catch(e){
     clock.finish(j)
     if(!j.operation&&/已取消本次生成/.test(e.message||e)){
       forget(j,p)
       if(j.type==='depth'&&api.project===p)api.media.depthChanged?.(j)
       // A declined native sheet follows a successful pre-submit save.
       // Cancelling that save dialog itself must not open a second dialog.
       if(/^已取消本次生成/.test(e.message||e))await persist()
       toastMsg('已取消本次生成');return
     }
     if(api.projects.get(j.project)!==p||(!j.applied&&!p.atlasJobs?.includes(j)))return
     tasks.set(j.id,j)
     if(!(p.atlasJobs??=[]).includes(j))p.atlasJobs.push(j)
     j.state=j.applied?'待保存':j.terminal?'任务失败':'等待继续'
     j.error=String(e.message||e);toastMsg(j.title+' · '+j.error+(j.terminal?'':' · 可在后台任务继续'))
     if(j.terminal)await persistAtlasResult(api,p,s,j.operation)
   }finally{
     clock.finish(j);running.delete(j)
     if(j.applied){
       if(j.type==='depth'&&api.project===p&&api.S===s)api.media.depthChanged?.(j)
       const holder=$('#rightBottom')
       if(studio()&&holder&&api.S===target(j))holder.innerHTML=footer()
     }else if(api.projects.get(j.project)===p)paint(j,j.error?j.terminal?'失败':'待继续':'')
     redraw();update();if(api.dialogKind==='jobs')jobs()
   }
 }
 async function execute(j){
   j.state='进行中';j.error='';j.progress=0;update()
   try{
    const s=target(j)
    if(!s)throw Error('来源场景已移除')
    await Promise.all(j.refs.map(f=>api.stage.warm(f)))
    if(j.type==='splat'){
     const result=await localSpz(j.refs,j.region,value=>{j.progress=value;update()})
     const a=register(j,{...result,...metadata(j),kind:'splat',source:'本地 SPZ · 逐像素投影',region:j.region,signature:j.signature,quality:'本地预览',ext:'spz',name:'本地草稿 '+new Date().toLocaleTimeString(),url:asset(j.refs[0].asset).url})
     if(jobSettings(s,j)===s&&!s.splat)s.splat=a.id
    }else if(j.type==='video')await api.player.create(j)
    else await takePhoto(j)
    j.state='已完成';j.progress=1
    history.unshift({...j,source:null,poses:null,refs:null,route:null,items:null})
    tasks.delete(j.id)
    if(s===api.S)refreshScene()
    toastMsg(j.projectName+' / '+j.sceneName+' · '+j.title+'预演完成，可在素材库查看')
   }catch(e){j.state='失败';j.error=String(e.message||e);toastMsg('本地预演未完成 · '+j.error)}
   finally{redraw();update();if(api.dialogKind==='jobs')jobs()}
 }
 function update(){
  if(editor.active)regionBox()
  if(studio()&&!api.S.movie){
    const live=$('[data-photo-quote]')
    if(live){
      const pose=api.physical(),previous=lastQuotePose?.pose
      // The depth boundary is finer than the composition tolerance in samePose.
      if(lastQuotePose?.node!==live||pose.x!==previous.x||pose.y!==previous.y||pose.z!==previous.z||!samePose(pose,previous)){
        const offer=summary(),changed=live.dataset.photoQuote!==photoQuote(offer)
        if(changed)refreshFooter(offer)
        lastQuotePose={node:changed?$('[data-photo-quote]'):live,pose:{...pose}}
      }
    }
  }
  const n=$('#jobCount'),count=tasks.size+(clock.direct?.().length||0)+(api.inputTaskCount?.()||0)+(api.media.pendingReviews?.().length||0)
  if(n){
    assign(n,count?String(count):'');n.hidden=!count
    const b=n.closest?.('button')
    if(b&&studio()){
      const fresh=unread.has(api.project)
      if(fresh!==b.hasAttribute('data-unread')){
        b.toggleAttribute('data-unread',fresh)
        const title=fresh?'后台任务 · 有新的生成结果':'后台任务'
        b.dataset.tip=title;b.setAttribute('aria-label',title)
      }
    }
  }
  all('[data-progress]').forEach(el=>{
    const j=tasks.get(el.dataset.progress)
    const cancel=el.closest?.('.jobRow')?.querySelector('[data-a^="job:cancel:"]')
    if(cancel)cancel.hidden=!canCancelAtlas(j)
    if(j)assign(el,retries.get(j)||j.state+(j.candidate||!Number.isFinite(j.progress)?'':' '+Math.round(j.progress*100)+'%'))
  })
 }
 function jobs(){
  const running=[...tasks.values(),...(clock.direct?.()||[])],events=api.media.pendingReviews?.()||history.filter(j=>j.state==='待选择')
  const cell=t=>'<article class="jobRow"><b>'+h(t.title)+'　'+h(t.subject)+'</b><small>'+h(t.projectName+' / '+t.sceneName)+'</small><div class="renderTime"><small data-progress="'+h(t.id)+'">'+h(t.state)+'</small>'+clock.html(t)+'</div>'+
    (t.type==='depth'&&t.candidate?btn('job:depthReview:'+t.id,'对比深度','','sub')+btn('job:depthDiscard:'+t.id,'放弃候选'):'')+
    (t.online?btn('job:cancel:'+t.id,'取消在线任务','','sub',canCancelAtlas(t)?'':'hidden'):'')+
    (t.error?'<p class="feedback">'+h(t.error)+'</p>'+(t.terminal?'':btn('job:retry:'+t.id,t.online?t.applied?'继续保存':t.operation?'继续原任务':'重新确认提交':'重试原预演','','sub'))+btn('job:dismiss:'+t.id,'移除记录'):'')+(t.state==='待选择'?btn('job:review:'+t.id,'继续选片','','sub'):'')+'</article>'
  const recent=unread.has(api.project)&&api.project.atlasHistory?.[0]
  const completed=recent?btn('job:usage',icon('check',14)+'<span class="trim">'+h(recent.title)+' · 已完成</span>'+gap+'查看记录','查看生成记录','full freshResult'):''
  showDialog('jobs','后台任务',completed+(api.inputTaskRows?.()||'')+running.concat(events).map(cell).join('')||'<div class="empty">没有进行中或待处理的任务</div>',btn('job:usage',api.atlas?'生成记录':'预演记录'));update()
 }
 function usage(){
  if(api.atlas){
    unread.delete(api.project);update()
    const rows=[...(api.project.atlasHistory||[]),...history.filter(t=>t.project===api.project.id)].sort((a,b)=>b.time-a.time)
    return showDialog('usage','生成记录',shortMsg('显示工程内的任务和用时。Atlas 积分及第三方费用以服务商结算为准。')+
      rows.map(t=>'<article class="jobRow"><b>'+h(t.title+' · '+t.subject)+'</b><small>'+h(t.sceneName+' · '+t.state)+' · '+new Date(t.time).toLocaleString()+(t.estimate?' · 预估 '+h(t.estimate)+' 积分':'')+'</small>'+clock.html(t)+(t.text?'<textarea readonly>'+h(t.text)+'</textarea>':'')+'</article>').join(''))
  }
  showDialog('usage','本地预演与消耗',row('实际消耗','<b>0 积分</b>')+shortMsg('本页只记录原型操作，不访问账户账单。估算采用项目本地费率，用于核对范围。')+
   history.map(t=>'<article class="jobRow"><b>'+h(t.title+' · '+t.subject)+'</b><small>'+h(t.projectName+' / '+t.sceneName+' · '+t.state)+'</small><small>'+new Date(t.time).toLocaleString()+(t.estimate?' · 预估 '+t.estimate+' 积分':'')+'</small></article>').join(''))
 }
 const editor=new RegionHandles(api,{
   commit:next=>{region=withAngles(next);persistRegion('调整重点区域');editor.value=region;feedback(region)},
   feedback
 })
 function withAngles(value){
   if(!value)return null
   return {...copy(value),angles:angles(new Quaternion(...value.frame.quaternion))}
 }
 function restoreRegion(){
   const config=api.S.reconstruction||{}
   region=withAngles(config.region)
   showRegion=!!(region&&config.showRegion)
   editing=showRegion
   mode=config.mode||'draft';usePrompt=!!config.usePrompt
 }
 function persistRegion(label){
   const s=api.S,config={...s.reconstruction,region:region&&copy(region),showRegion,mode,usePrompt}
   if(JSON.stringify(config)===JSON.stringify(s.reconstruction))return
   if(label)remember(label)
   s.reconstruction=config
   if(label)api.changes?.finish()
 }
 function fit(which){
   // Scale is already baked into f.d. A fresh rigid frame avoids applying it
   // twice, and keeps the live point meshes' display filters untouched.
   const refs=active().filter(f=>f?.d&&f?.pose&&f?.K).map(f=>{
      const group=new Group();group.position.fromArray(location(f.pose));group.quaternion.copy(qOf(f.pose))
      return {group,data:f.d,k:f.K}
   })
   const camera=api.U.layer==='plan'?api.rig.camera:api.stage.viewCamera||api.rig.camera
   const next=fitSplatRegion(refs,camera,which)
   if(!next)return toastMsg('没有足够有效的深度')
   region=withAngles(next);showRegion=editing=true
   persistRegion(which==='view'?'按视图设置重点区域':'按场景设置重点区域')
   return splat()
 }
 function regionBox(){editor.render()}
 function closeRegion(){
   if(parameterEdit?.region)parameterEdit=null
   editing=false;editor.leave()
 }
 function values(value){
   const a=value.angles||angles(new Quaternion(...value.frame.quaternion))
   return {p:value.frame.position,s:value.halfExtents.map(v=>v*2),q:[a.pitch,a.yaw,a.roll]}
 }
 function feedback(value,force=false){
   if(!value||!api.dlg?.open||api.dialogKind!=='splat')return
   const data=values(value)
   for(const el of api.dlg.querySelectorAll('[data-input^="job:region:"]')){
     const [,,key,i]=el.dataset.input.split(':')
     if(force||el!==document.activeElement)el.value=api.short(data[key][+i],4)
   }
 }
 function splat(){
  const refs=active(),s=api.S,ready=refs.length>=2
  if(!showRegion||!region||!ready)editing=false
  if(!editing)editor.leave()
  const tri=(txt,k,vals)=>'<div class="regionRow"><span>'+txt+'</span>'+vals.map((v,i)=>'<label>'+['X','Y','Z'][i]+'<input data-input="job:region:'+k+':'+i+'" aria-label="'+txt+['X','Y','Z'][i]+'" type="number" step="0.1" '+(k==='s'?'min="0.1" ':'')+'value="'+api.short(v,4)+'"></label>').join('')+'</div>'
  const data=region&&values(region)
  const regionBody=!region||!showRegion?'':(editing?
   '<div class="segments">'+btn('job:fit:view','按当前视图')+btn('job:fit:scene','按场景边界')+'</div>'+
   tri('中心','p',data.p)+tri('尺寸','s',data.s)+tri('旋转','q',data.q)+
   shortMsg(keyLabel('拖动面或角调整范围。按住 ⌥ 对称缩放，按住 ⇧ 吸附旋转。框外仍参与重建。')):
   '<div class="regionSummary"><span class="trim">'+data.s.map(v=>api.short(v,2)).join(' × ')+' m</span></div>')+
   '<div class="regionCommands">'+btn('job:editRegion',editing?'完成编辑':'编辑范围','','sub',ready?'':'disabled')+btn('job:removeRegion','移除区域','','sub')+'</div>'
  showDialog('splat','重建 Splat',row('有效参考','<b>'+refs.length+' 张</b>')+
   (refs.length>32&&mode==='draft'?shortMsg(api.atlas?'草稿最多 32 张，请调整启用的参考或选择精修。':'超过云端草稿 32 张的范围，本机 SPZ 仍可继续。'):'')+
   (!ready?'<p class="feedback">至少要有两张同网格 RGBD 照片。</p>':'')+
   '<div class="segments">'+btn('job:quality:draft','草稿','',mode==='draft'?'on':'')+btn('job:quality:refine','精修','',mode==='refine'?'on':'')+'</div>'+
   shortMsg(api.atlas?(mode==='draft'?'Atlas 草稿 · 500 积分':'Atlas 精修 · 5,000 积分'):mode==='draft'?'由原始 RGBD 在本机生成 SPZ，不经过云端优化。':'导出精修输入，原型不调用云端。')+
   tick('job:region','重点区域',showRegion,'',!ready)+regionBody+tick('job:usePrompt','使用当前提示词',usePrompt,'',!(s.prompt||s.enhanced))+
   (usePrompt?shortMsg(s.prompt||s.enhanced):'')+
   (api.viewbar.available('splat')?'<hr><p class="note">已有结果可在视口的 Splat 下拉菜单切换。</p>':''),
   btn('close','取消','','',studio()?'autofocus':'')+gap+btn('job:goSplat',studio()?(mode==='draft'?'生成草稿 · 500 积分':'生成精修 · 5,000 积分'):api.atlas?(mode==='draft'?'生成草稿':'生成精修'):mode==='draft'?'预演重建':'导出精修输入','','primary',(ready?'':'disabled ')+(studio()?'data-render-action':'')),editing?'splatRegion':'')
  if(editing)editor.mount(region)
 }
 function action(code,b,e){
   const [,a,k]=code.split(':'),{S}=api
   switch(a){
    case 'gallery':return api.library.open(resultGallery(api))
    case 'showDepth':{
      if(!S.movie)return
      api.U.right='render'
      if(api.U.rHide)api.doAction('toggleRight')
      else api.rightHTML()
      const toggle=$('#rightBody [data-a="job:option:withDepth"]')
      toggle?.focus({preventScroll:true})
      toggle?.scrollIntoView({block:'nearest'})
      return
    }
    case 'refs':return refs()
    case 'toggleRef':return referenceList.toggle(k)
    case 'splat':restoreRegion();return splat()
    case 'region':
      if(!showRegion&&!region)return fit('view')
      editing=showRegion=!showRegion;persistRegion('切换重点区域');return splat()
    case 'fit':return fit(k)
    case 'editRegion':editing=!editing;return splat()
    case 'removeRegion':region=null;showRegion=editing=false;persistRegion('移除重点区域');return splat()
    case 'quality':mode=k;persistRegion();return splat()
    case 'usePrompt':usePrompt=!usePrompt;persistRegion();return splat()
    case 'goSplat':{
      const result=prepare('splat')
      if(api.dialogKind==='prepare')closeRegion()
      return result
    }
    case 'sendNow':if(!(e?.detail>1))return endCountdown(true);return
    case 'stopCountdown':return endCountdown(false)
    case 'shoot':if(!(e?.detail>1))return prepare();return
    case 'confirmRGB':return sendRGB(b)
    case 'reshoot':return prepare('photo',k)
    case 'begin':return start()
    case 'confirm':if(!pending?.online)return submit();return
    case 'more':closeDialog();return api.studio.action('st:auto')
    case 'jobs':return jobs()
    case 'usage':return usage()
    case 'dismiss':{
      const j=tasks.get(k)
      if(!j||running.has(j))return
      if(j.candidate)return
      const dismiss=()=>{
        const p=api.projects.get(j.project)
        forget(j,p);paint(j,'');jobs()
        if(j.online&&p)return api.persistAtlas?.(p)
      }
      if(j.online&&j.operation&&!j.terminal&&!j.applied)return api.confirm('移除这条任务记录？','移除记录不会取消在线任务，之后可能无法在此接续。',dismiss)
      return dismiss()
    }
    case 'cancel':{
      const job=tasks.get(k)
      if(job)return cancelAtlas(api,job,{project:api.projects.get(job.project),scene:target(job)})
      break
    }
    case 'retry':{const j=tasks.get(k);closeDialog();if(j)return j.online?executeOnline(j):execute(j);break}
    case 'depthReview':{
      const j=tasks.get(k)
      if(j?.candidate&&api.project.atlasJobs?.includes(j)){closeDialog();return api.media.reviewDepth(j)}
      break
    }
    case 'depthDiscard':{
      const j=tasks.get(k)
      if(j?.candidate)return api.confirm('放弃「'+j.sceneName+' · '+j.subject+'」的深度候选？','原照片和原深度会保留。',()=>{
        if(finishDepth(j,false))jobs()
      })
      break
    }
    case 'review':{const entry=[...(api.media.pendingReviews?.()||[]),...history].find(x=>x.id===k||x.reviewID===k);closeDialog();if(entry&&api.media.resumeReview)return api.media.resumeReview(entry);return api.library.open()}
    case 'compose':return compose()
    case 'firstCaption':return prepare('compose',null,true)
    case 'text':selectPrompt(k==='enhanced');return api.rightHTML()
    case 'textStart':return textStart()
    case 'saveText':{
     const prompt=$('#concept').value.trim()
     if(!prompt)return toastMsg('先写下画面描述')
     if(prompt!==S.prompt){protectPrompt();remember('文字生图提示词');S.prompt=prompt;S.enhanced='';S.useEnhanced=false;selectPrompt(false)}
     const plan={type:'atlasTextToImage',prompt:S.prompt,count:+$('[data-input="job:count"]').value,aspect:$('[data-input="job:aspect"]').value,seed:S.seed,submitted:false}
     if(api.atlas){closeDialog();api.rightHTML();return api.startAtlasText({prompt:plan.prompt,count:plan.count,aspect:plan.aspect})}
     api.saveAs(new Blob([JSON.stringify(plan,null,2)]),'概念图_'+S.name,'json')
     closeDialog();log(S.id,{title:'文生图输入',subject:plan.count+' 张',state:'已导出'});api.rightHTML();return
    }
    case 'useText':remember('采用增强描述');S.enhanced=$('#draftText').value;S.useEnhanced=true;selectPrompt(true);closeDialog();return api.rightHTML()
    case 'copyPrompt':return navigator.clipboard.writeText($('#prompt').dataset.promptTab==='enhanced'?S.enhanced:S.prompt).then(()=>toastMsg('已复制文本'),()=>toastMsg('无法写入剪贴板'))
    case 'menu':
      if(k==='prompt')return api.popup('prompt',b,option('job:restorePrompt','恢复示例词','rotate-ccw'))
      return
    case 'restorePrompt':
      commitText()
      if(!S.original?.trim())return toastMsg('当前场景没有示例词，已保留提示词')
      if(S.prompt===S.original&&!S.enhanced)return
      protectPrompt();remember('恢复示例词')
      S.prompt=S.original;S.enhanced='';S.useEnhanced=false;selectPrompt(false)
      api.rightHTML();return toastMsg(keyLabel('已恢复示例词，可按 ⌘Z 撤销'))
    case 'style':return style()
    case 'stylePick':return api.files.choose('image/png,image/jpeg,image/webp',files=>setStyle(files[0]))
    case 'styleUse':return useStyle(k)
    case 'styleRemove':return useStyle(null)
    case 'reuse':return reuse(asset(api.cam(k).asset))
    case 'seed':return navigator.clipboard.writeText(String(asset(api.cam(k).asset).seed)).then(()=>toastMsg('已复制原种子'))
    case 'random':remember('随机种子');S.seed=String(crypto.getRandomValues(new Uint32Array(1))[0]);return api.rightHTML()
    case 'option':
      if(k==='enhance'||k==='useEnhanced')protectPrompt()
      remember('修改渲染设置');if(k==='geo')S.geoManual=true;S[k]=k==='useEnhanced'?S.useEnhanced===false:!S[k];return api.rightHTML()
   }
 }
 function input(el,e){
   const key=el.dataset.input||el.dataset.range,[,k,field,i]=key.split(':'),{S}=api
   if(k==='iteration'&&e.type==='change')return versionControl(api,{action:'selectIteration',id:el.value}).catch(api.handleError)
   if(k==='count'&&api.atlas){assign($('#conceptCost'),nfmt(40*Number(el.value))+' 积分');return}
   if(k==='format'&&e.type==='change'){remember('切换输出画幅');S.format=+el.value;api.render();return}
   if(k==='text'){
    if(!dirtyPrompt)dirtyPrompt={original:copy(S),owner:S}
    if(e.type==='change')return commitText()
    protectPrompt()
    if(el.dataset.promptTab==='enhanced')S.enhanced=el.value
    else{S.prompt=el.value;if(S.enhanced){S.enhanced='';S.useEnhanced=false}}
    assign($('#promptSize'),[...el.value].length+' 字')
   }
   if(k==='fidelity'&&(!parameterEdit||parameterEdit.el!==el))parameterEdit={el,original:copy(S),owner:S}
   if(k==='fidelity'){S.fidelity=Number(el.value)/15*100;el.nextElementSibling.textContent=api.short(api.atlas?(1-voxelFor(S.fidelity)/.3)*100:S.fidelity,2)+'%'}
   if(k==='seed'&&e.type==='change'){
    if(!/^\d{1,19}$/.test(el.value)||BigInt(el.value)>9223372036854775807n){toastMsg('种子应为 0 至 9223372036854775807 的整数');el.value=S.seed;return}
    remember('修改种子');S.seed=String(BigInt(el.value));el.value=S.seed
   }
   if(k==='region'&&(e.type==='input'||e.type==='change')){
    if(!region||!editing||api.dialogKind!=='splat')return
    if(!parameterEdit||parameterEdit.el!==el)parameterEdit={el,region:copy(region),owner:S}
    if(e.scrubCancelled||el.value.trim()===''||!Number.isFinite(Number(el.value))){
      if(e.type==='change'||e.scrubCancelled){
        region=parameterEdit.region;parameterEdit=null;editor.set(region);feedback(region,true)
      }
      return
    }
    const v=Number(el.value)
    if(field==='p')region.frame.position[+i]=v
    else if(field==='s')region.halfExtents[+i]=Math.max(minHalfExtent,v*.5)
    else{region.angles[['pitch','yaw','roll'][+i]]=v;region.frame.quaternion=qOf(region.angles).toArray()}
    editor.set(region)
    if(e.type==='change'){
      if(parameterEdit.owner===S)persistRegion('调整重点区域')
      parameterEdit=null;feedback(region,true)
    }
    return
   }
   if(e.scrubCancelled&&parameterEdit?.el===el)parameterEdit=null
   if(e.type==='change'&&parameterEdit?.el===el){
    if(parameterEdit.owner===S)api.changes.record('调整白模贴合度',parameterEdit.original,S)
    parameterEdit=null
   }
 }
 function commitText(){
  if(!dirtyPrompt)return
  const {original,owner}=dirtyPrompt;dirtyPrompt=null
  if(!owner)return
  const before={...owner,prompt:original.prompt,enhanced:original.enhanced,useEnhanced:original.useEnhanced}
  api.changes.record('修改提示词',before,owner)
 }
 function init(){
  document.addEventListener('keydown',e=>{
    if(api.dialogKind!=='splat'||!api.dlg.open||editor.gizmo?.dragging||editor.nav)return
    if((e.code==='Enter'||e.code==='NumpadEnter')&&e.target.matches('[data-input^="job:region:"]')){
      e.preventDefault();e.stopImmediatePropagation()
      e.target.blur()
    }else if(e.code==='Escape'&&parameterEdit?.region){
      e.preventDefault();e.stopImmediatePropagation()
      region=parameterEdit.region;parameterEdit=null;editor.set(region);feedback(region,true)
    }else if((e.metaKey||e.ctrlKey)&&e.code==='KeyZ'&&!e.target.matches('input,textarea,[contenteditable]')){
      e.preventDefault();e.stopImmediatePropagation()
      if(e.repeat)return
      editor.leave();api.history(!e.shiftKey);restoreRegion();splat()
    }
  },true)
  document.addEventListener('focusin',e=>{if(e.target.id==='prompt')dirtyPrompt={original:copy(api.S),owner:api.S}})
  document.addEventListener('focusout',e=>{if(e.target.id==='prompt')commitText()})
  for(let type of ['drop','paste','dragover'])document.addEventListener(type,e=>{
    if(api.dialogKind!=='style'&&!e.target.closest('.styleRow'))return
    const f=(e.clipboardData||e.dataTransfer)?.files?.[0]
    e.preventDefault()
    if(f&&type!=='dragover')setStyle(f).catch(err=>toastMsg(err.message))
  },true)
 }
 return {summary,hasSceneTask,availableShots,nextShotNumber,commitText,selectPrompt,protectPrompt,setStyle,taskList:()=>[...tasks.values()].filter(j=>j.project===api.project.id&&j.scene===api.S.id).map(({id,type,state,time,title,estimate,terminal,applied,progress,error,source})=>({id,iterationID:source?.iterationID||'iteration-1',type,state,time,title,estimate,terminal,applied,progress,error:typeof error==='string'?error:error?.message})),get editingRegion(){return editor.active},get regionPreview(){return editor.preview},get regionHandles(){return editor.gizmo},init,resume,reconnect,deactivate,settings,footer,refreshFooter,phase,shotTimer,renderLabel,reshootQuote,pendingShots,settingsAux,refs,action,input,prepare,startDepth,depthIssue,depthCost,depthJob,finishDepth,log,update,dialogClosing:k=>{dialogClosing(k);if(['splat','prepare'].includes(k))closeRegion()},closeRegion,reuse,jobs,regionBox}
}
