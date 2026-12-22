import {keyLabel} from './keyLabels.js'
import {MotionHandles,motionPointPose,applyHandleDraft} from './motionHandles.js'
import {Vector3, Quaternion, Euler, Matrix4} from '@film/vendor/three.module.js'
import {outputOf,lensMM, copy, clamp, deg, rad, pad, stamp as shortTime, qOf, forward, angles, vec, location, coverageFor} from './core.js'
import {names,tracks,eases,groupsOf,fieldsOf,coords,asPoint,same,touch,authorProgress,readyPath,makePath,isBaked,procedural,timesFor,hasKey,fixed,paceAt,spatialTimes,lockAt,withAim,getPose,localPose,writePose,changedGroups,resizePath,deleteAt,resetOffsets,exportPath as serialize,readPath} from './motion-path.js'
import {ref,unref,expanded,everything,selectedAt,mapKeys,copyKeys,pasteKeys,eraseKeys,shiftKeys,duplicate} from './motion-keys.js'

const numeric=v=>Number.isFinite(Number(v))
const decimal=(n,d=2)=>Number.isFinite(+n)?String(+Number(n).toFixed(d)):'0'
const seconds=p=>p.duration||(p.kind==='orbit'?p.end+1:p.end)/p.fps
const clock=(frame,fps)=>{let total=frame/fps;return Math.floor(total/60)+':'+(total%60).toFixed(1).padStart(4,'0')}
const tc=(t,p)=>Math.floor(t/p.fps)+':'+pad(Math.round(t-Math.floor(t/p.fps)*p.fps))
const pathTypes={manual:'手动创建',capture:'逐点取景',draw:'在蓝图上绘制',walk:'步行',auto:'自动放置',orbit:'环绕',import:'导入 FBX / JSON',fbx:'FBX',json:'相机路径 JSON'}
const glyphs={manual:'video',capture:'camera',draw:'spline',walk:'footprints',auto:'wand-sparkles',orbit:'orbit',import:'file-up',fbx:'file-input',json:'file-input'}
const inlineIcons={pos:'move-3d',aim:'rotate-3d',lens:'aperture',roll:'rotate-cw',smooth:'spline',lookAt:'target',progress:'chart-spline'}
const shotNames={x:'X',y:'Y',z:'Z',yaw:'水平',pitch:'俯仰',lens:'焦距',roll:'角度',smooth:'过渡时间',lookAt:'进度'}
const shotUnits={x:'',y:'',z:'',yaw:'°',pitch:'°',lens:'mm',roll:'°',smooth:'s',lookAt:'%'}
const modes=[['manual','手动创建'],['capture','逐点取景'], ['draw','在蓝图上绘制'],['walk','步行'],['auto','自动放置路径'],['orbit','参数化环绕'],['import','导入 FBX / JSON']]
const noDom=typeof document==='undefined'
const nz=()=>new Set()
const spacing=(x,y)=>Math.hypot(x.x-y.x,x.y-y.y,x.z-y.z)
const sorted=(xs)=>[...new Set(xs)].sort((a,b)=>a-b)
const idOf=p=>String(p.id)
const activeView=()=>!noDom?document.activeElement:null
export function authoredPoints(p){
 const root=p?.chiselNodes?.find(n=>n.role==='flythroughPath')
 return root?p.chiselNodes.filter(n=>n.kind==='curvePoint'&&n.parentId===root.id):[]
}
export function hasMotion(path){
  if(!path)return false
  const p=readyPath(path)
  if(p.end<1)return false
  if(p.kind==='fbx')return !!p.source
  if(p.kind==='json')return p.recording?.length>1
  if(p.kind==='orbit')return Number.isFinite(p.radius)&&p.radius>0
  // A static endpoint on the speed chart does not count as an authored camera key.
  const ticks=new Set()
  for(const group of groupsOf(p)){
    if(p.mute[group]||group==='smooth')continue
    const frames=group==='pos'?spatialTimes(p):timesFor(p,group)
    for(const t of frames)ticks.add(t)
  }
  return ticks.size>=2
}
export const canEditPath=p=>!!p&&!p.hidden&&(hasMotion(p)||!!p.takes?.length)

export default function createMotion(api) {
 const {$,all,h,icon,btn,ib,tab,sel,tick,row,option,short,formInput,input:field,chevron,gap,sep,toastMsg:note,showDialog,closeDialog,hidePop,popup}=api
 const scene=()=>api.S,ui=()=>api.U,path=()=>readyPath(api.path())
 const sample=(p,t=p.t,format=outputOf(scene()))=>getPose(p,t,id=>api.objectPoint?.(id),format)
 const exportPath=(p,sceneName=scene().name)=>serialize(p,typeof sceneName==='string'?sceneName:scene().name,sample,outputOf(Object.values(api.scenes||{}).find(s=>s.paths.includes(p))||scene()))
 const drawAll=()=>api.render()
 const refresh=()=>api.redraw()
 const getId=id=>scene().paths.find(a=>idOf(a)===String(id))
 const stamp=(t,p)=>shortTime(t,Math.round(p.fps))
 const act=(name,label,tip='',cls='',extra='')=>btn('mo:'+name,label,tip,cls,extra)
 const tool=(name,ico,tip,on=false,cls='',disabled=false)=>ib('mo:'+name,ico,tip,cls+(on?' on':''),15,(disabled?'disabled ':'')+(on?'aria-pressed="true"':''))
 const opt=(name,label,ico='',key='',cls='',disabled=false)=>{
   const item=option('mo:'+name,label,ico,key,cls)
   return disabled?item.replace('<button ','<button disabled '):item
 }
 const promptButtons=(code,title)=>btn('close','取消')+act(code,title,'','primary')
 const coord=(e)=>({x:e.clientX,y:e.clientY})
 const chosenTimes=()=>sorted([...selected].map(unref).map(x=>x.t))

 let selected=nz(),focus='master',clipboard=[],pointSel=null,repeatKey=null,orbitPick=null
 let graph=false,open=true,transforming=false,zoom=1,scroll=0,choice='manual',unit='frames'
 let autoKey=false,drag=null,toolState=null,picking=null,wasPage='',lastDraw='',lastObj=null
 let displaySec=0,covTag='',covColors='',covSeq=null,timingBias='time'
 const measure=()=>$('#mo-scale')?.getBoundingClientRect()
 const hide=()=>{if(!noDom)hidePop()}
 const stage=()=>$('#view')
 let initialized=false,handles=null
 const display=p=>handles?.display(p)||p
 function selectedPoints(p){
   if(!p||pointSel==null)return []
   const visible=spatialTimes(p)
   const times=[...selected].map(unref).filter(m=>m.group==='pos'&&visible.includes(m.t)).map(m=>m.t)
   return times.includes(pointSel)?times.filter(t=>t!==pointSel).concat(pointSel):times
 }
 function visualState(){
   const p=api.path(),d=p&&display(p)
   if(api.play||orbitPick?.path!==p||orbitPick?.frame!==p?.t||p?.view!=='outside')orbitPick=null
   return {pointSel,orbitFrame:orbitPick?.frame,drawing:!!toolState,picking:!!picking,preview:d!==p?d:null,transforming}
 }
 function commitHandles(source,draft,label){
   if(source!==path()||source.locked||!scene().movie)return
   const q=checkout(label,source)
   if(!q)return
   applyHandleDraft(q,draft)
   finish(q)
   api.changes?.finish()
 }
 function selectWhole(){
   const p=path();if(!p)return
   selected=nz();focus='master';pointSel=null;transforming=true
   scene().selection={type:'path',id:p.id}
 }
 function selectAuthoredPoint(id){
   const p=sync()
   if(!p||!scene().movie||!authoredPoints(p).some(n=>n.id===id))throw Error('请选择当前路径的控制点。')
   selectWhole()
   transforming=false
   scene().selection.pointID=id
   ui().left='paths'
 }
 function selectHit(hit,e={}){
   if(!scene().movie||!hit||toolState||picking||drag)return
   const q=getId(hit.pathId);if(!q||q.hidden)return
   api.stop()
   // Picking a different path in space keeps the observer and its projection.
   if(q!==path()){
     if(api.outside?.()||ui().layer==='plan'){
       const was=api.nowCam()
       q.view='outside';q.outside=copy(was)
       selected=nz();pointSel=null;focus='master';repeatKey=null;scroll=0
       selectPath(q);ui().right='props';drawAll()
     }else api.work(true,q.id)
   }
   if(hit.kind==='key')return onPoint(hit.t,e.shiftKey||e.metaKey||e.ctrlKey)
   if(hit.kind==='target'&&Number.isInteger(hit.index))return action('mo:target:'+hit.index,null,e)
   if(hit.kind==='orbit'||hit.kind==='frame'||hit.kind==='camera'){
     if(Number.isFinite(hit.frame))seek(hit.frame)
     if(hit.kind==='orbit')orbitPick={path:q,frame:hit.frame}
   }
   selectWhole();ui().right='props';drawAll()
 }
 function beginPoint(hit,e){
   // During playback a drag on the projected dots is still observer navigation.
   // Unmoved clicks still select. Transform hit regions return when paused.
   if(!handles||hit.kind!=='key'||api.play||e.shiftKey||e.ctrlKey||e.metaKey||e.altKey||e.button!==0)return false
   const p=getId(hit.pathId)
   if(!p||p.hidden||p.locked||procedural(p)||p.mute.pos||!spatialTimes(p).includes(hit.t))return false
   if(p!==path()||!selected.has(ref('pos',hit.t))||pointSel==null)selectHit(hit,e)
   if(path()!==p)return false
   const times=selectedPoints(p)
   if(times.includes(hit.t))pointSel=hit.t
   return handles.beginPoint(p,hit.t,e,{times})
 }
 function updateHandles(p){
   if(!handles)return
   const plan=ui().layer==='plan'
   const enabled=!!(p&&scene().movie&&!['model','object','cam'].includes(scene().selection?.type)&&!p.hidden&&!p.locked&&(p.view==='outside'||plan)
     &&!drag&&!picking&&!toolState&&!api.pipeline?.editingRegion&&!api.viewer?.opened)
   handles.update(p,{whole:transforming,times:selectedPoints(p),enabled})
 }

 function ready(s=scene()){
   s.paths??=[];s.seq??=1
   for(const q of s.paths)readyPath(q)
   if(!s.paths.length){s.pid=null;s.movie=false}
   else if(!s.paths.some(q=>q.id===s.pid))s.pid=s.paths[0].id
   return s
 }
 function sync(){
   const s=ready(),p=path()
   if(wasPage!==s.id+'#'+p?.id||lastObj!==p){
     selected=nz();focus='master';pointSel=null;repeatKey=null;scroll=0;zoom=1
     wasPage=s.id+'#'+p?.id;lastObj=p;transforming=true
   }
   return p
 }
 function nextId(s=scene()){
   let n=Math.max(1,Number(s.seq)||1)
   while(s.paths.some(p=>String(p.id)===String(n)))n++
   s.seq=n+1;return n
 }
 function selectPath(p){
   scene().pid=p.id;scene().selection={type:'path',id:p.id}
   lastObj=p;wasPage=scene().id+'#'+p.id
 }
 function fork(p=path()){
   if(!p||!p.submitted)return p
   const q=duplicate(p,nextId(),p.name+' 副本',false)
   p.draft=null
   scene().paths.push(q);selectPath(q)
   api.onMotionEdit?.(p,q)
   note('已新建「'+q.name+'」，原任务与成片保留在原路径')
   return q
 }
 function checkout(label,p=path()){
   if(!p)return null
   if(p.locked){note('请先解锁运镜');return null}
   api.stop();api.remember(label)
   const q=fork(p)
   if(q===p&&(q.selected!=null&&!q.takeover)){q.takeover=true;api.onMotionEdit?.(q,q)}
   return q
 }
 function finish(p,{snap=true,keepDraft=false}={}){
   if(!p)return
   if(!keepDraft)p.draft=null
   touch(p)
   if(snap&&p.view!=='outside')api.transition(p.draft||sample(p),260)
   scene().selection={type:selected.size?'key':'path',id:p.id}
   drawAll()
 }
 function clearPending(){repeatKey=null}
 function seek(t,mark=null,keep=false){
  orbitPick=null
  const p=path();if(!p||!scene().movie)return
  t=clamp(Math.round(t),0,p.end)
  if(!keep)selected=mark?new Set(expanded(p,mark.group,t)):nz()
  clearPending()
  if(mark&&['master','pos'].includes(mark.group)&&spatialTimes(p).includes(mark.t)){
    pointSel=mark.t;transforming=false
  }else if(!keep||!mark){
    pointSel=null;transforming=true
  }
  if(mark)focus=mark.group
  api.seek(t,mark);reveal(t)
  updateSelection()
 }
 function reveal(t){
   if(noDom)return
   const view=$('#mo-view'),scale=$('#mo-scale')
   if(!view||!scale)return
   const xpos=scale.offsetLeft+t*scale.clientWidth/path().end
   if(xpos>view.scrollLeft+view.clientWidth-8)view.scrollLeft=xpos-view.clientWidth+20
   if(xpos<view.scrollLeft+8)view.scrollLeft=xpos-20
   scroll=view.scrollLeft
 }
 function pick(group,t,add=false,whole=false){
   const p=path();focus=group
   if(whole)selected=everything(p,group)
   else if(add){
     const keys=expanded(p,group,t),remove=keys.every(k=>selected.has(k))
     keys.forEach(k=>remove?selected.delete(k):selected.add(k))
   }else selected=new Set(expanded(p,group,t))
   if(add||whole){
    const points=spatialTimes(p).filter(at=>selected.has(ref('pos',at)))
    pointSel=points.includes(t)?t:points.at(-1)??null
    transforming=pointSel==null
    scene().selection={type:selected.size?'key':'path',id:p.id}
    if(ui().right==='props')api.rightHTML()
    updateSelection();refresh()
   }else seek(t,{group,t},true)
 }
 function updateSelection(){
   if(noDom||!path())return
   const p=path()
   for(const el of all('[data-mo-mark]')){
     const {group,t}=unref(el.dataset.moMark)
     el.classList.toggle('chosen',selectedAt(p,selected,group,t)||(group==='progress'&&selected.has(ref('pos',t))))
     el.setAttribute('aria-pressed',String(el.classList.contains('chosen')))
   }
   all('.mo-label').forEach(n=>n.classList.toggle('focused',n.dataset.moTrack===focus))
 }
 function setDraft(value){
   const p=path()
   p.draft=changedGroups(p,value,sample(p)).length?{...value}:null
   if(p.view!=='outside')api.transition(value,80)
   refresh()
 }
 function constrain(value){
   const p=path()
   if(!p||!scene().movie||p.view==='outside'||p.mute.aim||!lockAt(p))return value
   const result=withAim(p,p.t,{...sample(p),...value},id=>api.objectPoint?.(id),true,outputOf(scene()))
   const cam=api.rig?.camera
   if(cam){cam.quaternion.copy(qOf(result));cam.updateMatrixWorld()}
   return result
 }
 function detachTake(){
   const p=path()
   if(!p?.selected||p.takeover)return
   const displayed=api.player?.sample?.(p,p.t)
   if(!displayed)return
   p.draft=copy(displayed);p.takeover=true;api.onMotionEdit?.(p,p)
   if(ui().left==='paths')api.leftHTML()
 }
 function adjust(key,value,commit=true){
   if(api.play||!Number.isFinite(value))return
   const p=path()
   if(lockAt(p)&&['yaw','pitch'].includes(key))return
   detachTake()
   let v=key==='smooth'?clamp(value,0,2):key==='lookAt'?clamp(value/100,0,1):value
   if(key==='lens')v=lensMM(v)
   if(key==='pitch')v=clamp(v,-89.9,89.9)
   if(key==='yaw'||key==='roll')v=clamp(v,-180,180)
   const before=sample(p),pose=withAim(p,p.t,{...before,...api.physical(),[key]:v},id=>api.objectPoint?.(id),true,outputOf(scene()))
   p.draft=changedGroups(p,pose,before).length?pose:null
   if(p.view!=='outside')api.transition(pose,commit?110:1)
   refresh()
   if(commit&&autoKey&&!same(pose[key],before[key],key))record('diff',true)
 }
 function record(which='diff',automatic=false){
   if(!scene().movie){api.addCam();return}
   if(api.play||toolState||picking||!path())return
   const orig=path(),base=sample(orig)
   if(orig.locked)return note('请先解锁运镜')
   const pose={...base,...api.physical()},dirty=changedGroups(orig,pose,base)
   const master=['all','master','camera'].includes(which)
   const groups=which==='diff'?dirty:master?groupsOf(orig):[which]
   const t=orig.t,was=repeatKey
   if(!groups.length){
     if(!automatic&&was?.p===orig&&was.t===t&&was.rev===orig.moRevision&&was.added.size){
       const p=checkout('取消新增关键帧');if(!p)return
       eraseKeys(p,was.added);selected=nz();repeatKey=null;finish(p);note('已撤回本次新增的关键帧')
     }else if(!automatic)note('当前帧没有未记录的调整')
     return
   }
   if(!groups.every(id=>tracks[id]))return
   const filled=groups.every(id=>hasKey(orig,id,t)),changed=groups.some(id=>dirty.includes(id))
   const toggle=(which==='master'||(!master&&which!=='diff'))&&filled&&!changed
   if(toggle&&groups.every(id=>fixed(orig,id,t)))return note('已保留路径端点')
   if(which==='all'&&filled&&!changed){clearPending();return note('整机已记录')}
   const added=new Set(groups.filter(id=>!hasKey(orig,id,t)&&!fixed(orig,id,t)).map(id=>ref(id,t)))
   const p=checkout(automatic?'自动打帧':toggle?'取消关键帧':'记录关键帧');if(!p)return
   if(toggle){
     eraseKeys(p,new Set(groups.map(id=>ref(id,t))));selected=nz();clearPending()
   }else {
     const aim=lockAt(p)
     writePose(p,pose,groups)
     if(aim&&groups.includes('aim'))p.keys.yaw.find(k=>k.t===t).aim=copy(aim)
     if(!automatic){selected=new Set(groups.map(id=>ref(id,t)));focus=master?'master':groups[0]}
     p.draft=changedGroups(p,pose,sample(p)).length?pose:null
   }
   finish(p,{keepDraft:!toggle,snap:!automatic})
   repeatKey=!automatic&&which==='diff'&&!toggle?{p,t,added,rev:p.moRevision}:null
   if(!automatic)note(stamp(t,p)+'　'+(toggle?'取消':'已记录')+(master?'整机':groups.map(id=>names[id]).join('、')))
 }
 function auto(){
   const p=path()
   if(autoKey&&p&&scene().movie&&!api.play&&p.view!=='outside'&&p.draft&&changedGroups(p,p.draft,sample(p)).length)record('diff',true)
 }
 function moveSelection(dx,reverse=false){
   const src=path(),preview=copy(src),ret=shiftKeys(preview,selected,dx,reverse)
   if(!ret)return note(reverse?'请选中至少两个可移动的时间点':'已到达可移动范围')
   const p=checkout(reverse?'反转关键帧':'移动关键帧')
   if(!p)return
   p.keys=preview.keys;selected=ret.next;p.t=clamp(p.t+ret.dx,0,p.end)
   clearPending();finish(p)
 }
 function erase(set=selected,label='删除关键帧'){
   const a=path()
   if(![...set].map(unref).some(({group,t})=>hasKey(a,group,t)&&!fixed(a,group,t)))return note('没有可删除的普通关键帧')
   const p=checkout(label);if(!p)return
   eraseKeys(p,set);selected=nz();clearPending();finish(p)
 }
 function copySelection(){
   clipboard=copyKeys(path(),selected)
   note(clipboard.length?'已复制 '+chosenTimes().length+' 个时刻':'先选择关键帧')
 }
 function paste(){
   if(!clipboard.length)return note('尚未复制关键帧')
   const work=copy(path()),items=pasteKeys(work,clipboard)
   if(!items.size)return note('没有可粘贴到这里的键')
   const p=checkout('粘贴关键帧');if(!p)return
   p.keys=work.keys;selected=items;clearPending();finish(p)
 }
 function ensureEnds(group){
   const p=path(),stops=[0,p.end],ids=group==='master'?groupsOf(p):[group]
   const todo=stops.map(t=>({t,pose:sample(p,t),groups:ids.filter(id=>!hasKey(p,id,t))})).filter(entry=>entry.groups.length)
   if(!todo.length)return note('起止关键帧已存在')
   const q=checkout('添加起止关键帧');if(!q)return
   for(const {t,pose,groups} of todo)writePose(q,pose,groups,t)
   finish(q)
 }
 function insert(group,t){
   const p=path()
   if(hasKey(p,group,t)&&group!=='master')return seek(t,{group,t})
   const pose=sample(p,t),q=checkout('添加关键帧');if(!q)return
   if(group==='progress'){
     q.keys.progress.push({t,v:paceAt(q,t),ease:'smooth'});q.keys.progress.sort((x,y)=>x.t-y.t);q.pace='custom';authorProgress(q)
   }else writePose(q,pose,group==='master'?groupsOf(q):[group],t)
   q.t=t;selected=new Set(expanded(q,group,t));focus=group;finish(q)
 }
 function ease(choice){
   if(!Object.hasOwn(eases,choice))return
   if(!selected.size)return note('先选择要调整的关键帧')
   const temp=copy(path())
   if(!mapKeys(temp,selected,item=>{if(item.ease===choice)return false;item.ease=choice;return true}))return
   const p=checkout('修改缓动');if(!p)return
   p.keys=temp.keys;finish(p)
 }
 function rows(p=path()){return graph?['master','progress']:open?['master',...groupsOf(p)]:['master']}
 function updateBar(){
   const p=path()
   if(!p||!scene().movie)return
   for(const key of ['time','total','duration']){
     const el=$('[data-mo-value="'+key+'"]')
     if(!el)continue
     const value=key==='time'?clock(p.t,p.fps):key==='total'?clock(p.kind==='orbit'?p.end+1:p.end,p.fps):unit==='frames'?p.end+1:decimal(seconds(p),2)
     if(el.textContent!==String(value))el.textContent=value
   }
   const label=$('.mo-transport [data-a="play"]')
   if(label&&label.dataset.play!==String(api.play)){
     label.innerHTML=icon(api.play?'pause':'play',15)
     label.setAttribute('aria-label',api.play?'暂停':'播放');label.dataset.play=String(api.play)
   }
 }
 function bar(){
   const p=sync()
   if(!p)return '<div class="mo-bar">'+act('new','＋ 新建运镜')+'</div>'
   if(toolState){
    const s=toolState,walk=s.type==='walk'
    const status=s.type==='capture'?'逐点取景':walk?'步行路径':s.type==='target'?'绘制注视路径':'蓝图绘制'
    return '<div class="mo-bar mo-drawbar">'+icon(walk?'footprints':'spline',15)+'<b>'+status+'</b><span>'+s.points.length+' 个点</span>'+gap+
      act('undoDraw','撤回一点','','mo-extra',s.points.length?'':'disabled')+act('cancelDraw','取消')+
      act('finishDraw','完成','','primary',s.points.length>=2?'':'disabled')+'</div>'
   }
   const ext=p.view==='outside',hidden=p.hidden
   const opts=act('paths',icon('spline',14)+'<span>'+h(p.name)+'</span>'+chevron,'切换运镜','mo-path')
   const viewing='<div class="mo-pair">'+act('view:shot','视角','拍摄视角|C',ext?'':'mo-on')+act('view:outside','编辑路径','编辑路径|C',ext?'mo-on':'')+'</div>'+
       act('mode',(ext?'编辑路径':'视角')+chevron,'切换视角与编辑路径|C','mo-smallmode')
   return '<div class="mo-bar"><div class="mo-rail">'+
   '<div class="mo-transport">'+
   tool('step:-1','step-back','上一帧|,',false,'mo-step',hidden)+ib('play',api.play?'pause':'play',api.play?'暂停|空格':'播放|空格','play',15,hidden?'disabled':'')+
   tool('step:1','step-forward','下一帧|.',false,'mo-step',hidden)+ib('loop','repeat','循环播放',ui().loop?'on cycle':'cycle',15)+'</div>'+
   act('go','<span data-mo-value="time">'+clock(p.t,p.fps)+'</span><span class="mo-divider"> / </span><span data-mo-value="total">'+clock(p.kind==='orbit'?p.end+1:p.end,p.fps)+'</span>','定位播放头','mo-time')+
   opts+viewing+
   act('auto',icon(autoKey?'circle-dot':'circle',14)+'<span>自动打帧</span>','自动打帧','mo-auto '+(autoKey?'mo-armed':''),'aria-pressed="'+autoKey+'"')+
   gap+act('graph',icon('chart-spline',15)+'<span>运动曲线</span>','运动曲线','mo-graphbutton '+(graph?'mo-on':''),'aria-pressed="'+graph+'"')+
   '<div class="mo-zooms">'+tool('zoom:-1','zoom-out','缩小时间线|-',false,'',zoom<=1)+tool('zoom:1','zoom-in','放大时间线|=')+
   tool('zoom:0','arrow-left-right','适应宽度|0',false,'',zoom<=1)+'</div>'+
   '<div class="mo-timing">'+act('unit','时长'+chevron,'时长单位','mo-unit')+
   act('timing','<i>'+(unit==='frames'?'f':'s')+'</i><b data-mo-value="duration">'+(unit==='frames'?p.end+1:decimal(seconds(p)))+'</b>','时长与帧率','mo-length')+
   act('fps',decimal(p.fps,3)+' fps'+chevron,'帧率')+'</div>'+
   tool('options','ellipsis','时间线选项',false,'mo-more')+'</div></div>'
 }
 function routeSummary(p){
   const n=timesFor(p).length
   return isBaked(p)?(p.end+1)+' 帧':p.kind==='orbit'?'环绕':n+' 个键'
 }
 function left(){
   const p=sync()
   const top='<div class="sectionTitle">运镜路径 <small>'+scene().paths.length+'</small>'+gap+
     '<div class="mo-create">'+tool('new','plus','新建运镜')+tool('createMenu','chevron-down','创建或导入运镜')+'</div></div>'
   const lines=scene().paths.map(q=>{
    const active=p===q&&scene().movie
    let out='<div class="mo-listrow '+(active?'sel':'')+(q.hidden?' hiddenPath':'')+'" data-mo-path="'+h(q.id)+'">'+
      act('path:'+q.id,icon(glyphs[q.kind]||'spline',14)+'<span class="trim">'+h(q.name)+'</span>'+gap+
      (q.locked?icon('lock',11):q.submitted?icon('film',11):'')+'<small>'+routeSummary(q)+'　'+decimal(seconds(q),1)+' s</small>',q.name+' · '+routeSummary(q),'mo-name')+
      tool('pathMenu:'+q.id,'ellipsis','路径操作',false,'mo-rowMore')+'</div>'
    if(active&&q.chiselNodes)out+=authoredPoints(q).map((pt,i)=>
     '<div class="mo-pntrow '+(scene().selection?.pointID===pt.id?'sel':'')+'">'+
     act('authoredPoint:'+i,icon('circle',10)+'<span class="trim">控制点 '+(i+1)+'</span>','选择控制点 '+(i+1),'mo-name')+'</div>').join('')
    if(active&&(!procedural(q)||q.keys.x.length)){
     const times=timesFor(q,'pos')
     out+=times.map((t,i)=>{
       const pt=q.keys.x.find(k=>k.t===t)
       return '<div data-mo-pointrow="'+t+'" class="mo-pntrow '+(pointSel!=null&&selected.has(ref('pos',t))?'sel':'')+'">'+
        act('point:'+t,icon(pt?.hidden?'eye-off':'circle',10)+'<span class="trim">'+h(pt?.name||'点 '+(i+1))+'</span>'+gap+'<small>'+tc(Math.round(timeOf(q,t)),q)+'</small>','选择点 '+(i+1),'mo-name')+
        tool('pointMenu:'+t,'ellipsis','路径点操作',false,'mo-rowMore')+'</div>'
     }).join('')
    }
    if(active&&q.targets?.length){
      out+=q.targets.map((x,i)=>'<div class="mo-pntrow" data-mo-targetrow="'+i+'">'+act('target:'+i,icon('target',12)+'注视点 '+(i+1),'','mo-name')+tool('targetMenu:'+i,'ellipsis','注视点操作')+'</div>').join('')
    }
    return out
   }).join('')
   const t=api.takeBar?.()||''
   return '<div class="mo-left">'+top+(lines||'<p class="note">从当前构图开始，或导入已有路径。</p>')+
    (t?'<div class="mo-takes">'+t+'</div>':'')+'</div>'
 }
 function getDirty(p){return changedGroups(p,{...sample(p),...api.physical()},sample(p))}
 function markButton(p,id,dirty){
   const filled=hasKey(p,id,p.t),pending=id==='master'?dirty.length>0:dirty.includes(id)
   const pinned=fixed(p,id,p.t)&&filled&&!pending&&id!=='master'
   return act('record:'+id,icon('diamond',13),names[id]+'关键帧','mo-diamond '+(filled?'full ':'')+(pending?'pending':''),'data-mo-record="'+id+'" '+(api.play||pinned||p.locked?'disabled':''))
 }
 function ruler(p){
   const px=Math.max(160,($('#dockBody')?.clientWidth||760)-188)*zoom/p.end
   const steps=[1,2,3,4,6,8,10,12,15,20,24,25,30,48,60,90,120,240,300,480,600,1200,1800,2400]
   const fps=Math.max(1,Math.round(p.fps))
   const usable=steps.filter(n=>fps%n===0||n%fps===0)
   const period=[...new Set([...usable,fps,2*fps,5*fps,10*fps,20*fps])].sort((a,b)=>a-b).find(n=>px*n>=60)||Math.ceil(60/Math.max(.01,px*fps))*fps
   const ticks=[]
   const minor=Math.max(1,Math.round(period/(period%8===0?8:period%6===0?6:period%4===0?4:2)))
   for(let i=0;i<=p.end;i+=period){
    if(p.end-i<period*.6&&i!==p.end&&i)break
    ticks.push('<span style="left:'+100*i/p.end+'%" class="major"><em>'+tc(i,p)+'</em></span>')
   }
   if(p.end%period)ticks.push('<span style="left:100%" class="major"><em>'+tc(p.end,p)+'</em></span>')
   for(let i=minor;i<p.end;i+=minor)if(i%period)ticks.push('<span style="left:'+100*i/p.end+'%"></span>')
   return '<div class="mo-ruler" role="slider" tabindex="0" aria-label="时间线播放头" aria-valuemin="0" aria-valuemax="'+p.end+'" aria-valuenow="'+p.t+'">'+ticks.join('')+'</div>'
 }
 function coverageRibbon(p){
   const refs=api.active().filter(i=>i?.ref?.intrinsics),opts=refs.map(f=>f.worldID||f.no||f.id).join('/')
   if(!refs.length)return '<i class="mo-coverage empty" data-tip="当前没有可用的空间参考"></i>'
   const tag=scene().id+':'+scene().format+':'+p.id+':'+p.moRevision+':'+p.end+':'+opts
   if(covTag!==tag||covSeq!==p){
     covTag=tag;covSeq=p
     const cov=coverageFor(refs,outputOf(scene())),colors=[]
     const len=Math.min(p.end+1,Math.max(1,Math.ceil((($('#dockBody')?.clientWidth||760)-180)*zoom*(globalThis.devicePixelRatio||1))))
     let from=0,c
     for(let i=0;i<=len;i++){
       const x=i===len?null:cov(sample(p,Math.round(i*p.end/Math.max(1,len-1))))
       const color=i===len?null:x==null?'#56585c':x<.4?'#ef7569':x<.5?'#edbe55':'#81858c'
       if(color!==c){
         if(i)colors.push(c+' '+(from/len*100)+'% '+(i/len*100)+'%')
         from=i;c=color
       }
     }
     covColors='linear-gradient(90deg,'+colors.join(',')+')'
   }
   return '<i class="mo-coverage" style="background:'+covColors+'" data-tip="参考覆盖 · 红色低于 40%，黄色 40% 至不足 50%，灰色 50% 起"></i>'
 }
 function marker(p,id,t){
   const chosen=selectedAt(p,selected,id,t)
   const fixedEnd=fixed(p,id,t)
   return act('mark:'+id+':'+t,'<i></i>',names[id]+' · '+stamp(t,p),'mo-mark '+(chosen?'chosen ':'')+(fixedEnd?(t===0?'start':'end'):''),
     'data-mo-mark="'+ref(id,t)+'" aria-pressed="'+chosen+'" style="left:'+100*t/p.end+'%"')
 }
 function lane(p,id){
   const line=id==='master'?'<div class="mo-routeLine"></div>':''
   const spatial=id==='pos'&&!procedural(p)?spatialTimes(p).map((t,i)=>{
    if(!i||t===p.end&&!p.closed)return ''
    const at=timeOf(p,t)
    return act('point:'+t,'','路径点 '+(i+1)+' · '+decimal(at,2)+' 帧','mo-spatial','style="left:'+100*at/p.end+'%"')
   }).join(''):''
   return '<div class="mo-lane '+(p.mute[id]?'mo-mute ':'')+(id==='master'?'master':'')+'" data-mo-track="'+id+'">'+line+
     timesFor(p,id).map(t=>marker(p,id,t)).join('')+spatial+'</div>'
 }
 function graphHTML(p){
   const keys=p.keys.progress,custom=p.pace!=='preset'
   if(!procedural(p)&&spatialTimes(p).length<2)return '<div class="mo-emptycurve">移动摄影机并按 K，或为机位移动轨道添加起止键。</div>'
   const xy=(t,v)=>[t/p.end*1000,94-v*84]
   let commands='',handles='',marks=''
   const count=Math.max(120,Math.ceil(($('#dockBody')?.clientWidth||800)*zoom))
   for(let i=0;i<=count;i++){
     const t=i/count*p.end
     commands+=(i?' L':'M')+xy(t,paceAt(p,t)).map(n=>n.toFixed(3)).join(' ')
   }
   for(const [i,k] of keys.entries()){
     if(!custom&&i>0&&i<keys.length-1)continue
     const selectedHere=selected.has(ref('progress',k.t))||selected.has(ref('pos',k.t)),[x,y]=xy(k.t,k.v)
     if(selectedHere&&custom){
      for(const dir of [-1,1]){
       const neighbor=keys[i+dir]
       if(!neighbor||((dir>0?k:neighbor).ease!=='smooth'&&k.tangent==null))continue
       const dt=dir*Math.min(Math.abs(neighbor.t-k.t)/3,p.end*.08/zoom)
       const [a,b]=xy(k.t+dt,k.v+dt*(k.tangent||0))
       handles+='<path class="mo-tangent" d="M'+x+' '+y+' L'+a+' '+b+'"/>'
       marks+='<button data-mo-tangent="'+k.t+'" class="mo-handle" style="left:'+a/10+'%;top:'+b+'%" title="拖动切线" aria-label="贝塞尔切线"></button>'
      }
     }
     if(custom)marks+=act('mark:progress:'+k.t,'<i></i>','进度 '+decimal(k.v*100)+'% · '+stamp(k.t,p),'mo-mark '+(selectedHere?'chosen ':'')+(i===0?'start':i===keys.length-1?'end':''),'data-mo-mark="'+ref('progress',k.t)+'" style="left:'+x/10+'%;top:'+y+'%"')
   }
   return '<div class="mo-plot" data-mo-track="progress"><svg viewBox="0 0 1000 100" preserveAspectRatio="none"><path class="mo-gridline" d="M0 10H1000 M0 52H1000 M0 94H1000"/><path class="mo-bezier" d="'+commands+'"/>'+handles+'</svg>'+marks+'</div>'
 }
 function graphPanel(p){
   const key=p.keys.progress.find(a=>selected.has(ref('progress',a.t))||selected.has(ref('pos',a.t))),custom=p.pace!=='preset'
   if(!procedural(p)&&spatialTimes(p).length<2)return '<div class="mo-graphpanel"><small>需要至少两个位置键</small>'+act('ends:pos','添加起止关键帧','','sub')+'</div>'
   const selectOpt=(k,choices,value)=>sel('mo:'+k,k==='ease'?'分段缓动':'整段曲线',Object.entries(choices),value)
   return '<div class="mo-graphpanel"><div class="mo-pair">'+act('pace:preset','预设','整段曲线预设',custom?'':'mo-on')+act('pace:custom','自定义','自定义进度',custom?'mo-on':'')+'</div>'+
    (!custom?selectOpt('preset',Object.fromEntries(Object.entries(eases).filter(([k])=>k!=='smooth')),p.preset):
     key&&key.t!==p.end?selectOpt('ease',eases,key.ease):act('firstSegment',key?'选择上段起点':'选择起始帧','','sub'))+
    (custom&&key&&key.t!==0&&key.t!==p.end?row('进度 %',field('mo:progress',decimal(100*key.v,2),'路径进度','data-at="'+key.t+'"')):'<small>'+(custom?'点曲线加帧，拖动调速':'作用于整段运镜')+'</small>')+'</div>'
 }
 function body(){
   const p=sync()
   if(!p)return '<p class="empty">请先选择或创建运镜。</p>'
   if(toolState)return drawingPanel()
   const ids=rows(p),dirty=getDirty(p)
   const labels=ids.map(id=>{
     if(id==='progress')return graphPanel(p)
     return '<div class="mo-label '+(focus===id?'focused ':'')+(id==='master'?'master ':'')+(p.mute[id]?'mo-mute':'')+'" data-mo-track="'+id+'">'+
     (id==='master'?tool('expanded',open?'chevron-down':'chevron-right',open?'收起轨道':'展开轨道',false,'mo-expand',graph):'<i class="mo-spacer"></i>')+
     act('focus:'+id,names[id],'在属性中查看'+names[id],'mo-track-name')+gap+markButton(p,id,dirty)+'</div>'
   }).join('')
   const count=ids.length
   return '<div class="mo-grid '+(graph?'graph ':'')+(count===1?'collapsed':'')+'" style="--mo-rows:'+count+'">'+
    '<div class="mo-heads"><div class="mo-corner">'+tool('keyMenu','ellipsis','关键帧操作',false,'mo-touch-keys')+'<b id="draft"></b></div>'+labels+'</div>'+
    '<div id="mo-view"><div class="mo-slot" style="width:'+zoom*100+'%"><div id="mo-scale">'+
    ruler(p)+coverageRibbon(p)+ids.map(id=>id==='progress'?graphHTML(p):lane(p,id)).join('')+
    '<div class="mo-playline" style="left:'+100*p.t/p.end+'%"><i></i></div><span id="mo-hover" hidden></span></div></div></div></div>'
 }
 function inspector(){
   const p=sync()
   if(!p)return '<div class="ins"><p class="note">先创建一条相机路径。</p></div>'
   const v={...sample(p),...api.physical()},dirty=getDirty(p),lock=lockAt(p)
   const num=(key,value,label,suffix='',disabled=false)=>'<label class="mo-field"><span data-mo-scrub="'+key+'">'+label+'</span>'+
   field('mo:shot:'+key,decimal(value,3),label,'data-mo-shot="'+key+'" inputmode="decimal" '+(disabled||api.play||p.locked?'disabled':''))+
   (suffix?'<small>'+suffix+'</small>':'')+'</label>'
   const group=(id,title)=>'<div class="mo-shotgroup '+(focus===id?'focused':'')+'" data-mo-attr="'+id+'">'+
    '<div class="mo-caption">'+title+'<small class="mo-dirty" '+(dirty.includes(id)?'':'hidden')+'>待记录</small>'+gap+markButton(p,id,dirty)+'</div>'+
    '<div class="mo-values">'+tracks[id].map(k=>num(k,k==='lookAt'?v[k]*100:v[k],shotNames[k],shotUnits[k],id==='aim'&&!!lock)).join('')+'</div></div>'
   let aim='<div class="mo-shotgroup" data-mo-attr="lock"><div class="mo-caption">方向锁定</div>'
   if(picking)aim+=row(picking==='point'?'点选视口中的空间点':'点选视口中的物体',act('pick:off','取消','','sub'))
   else {
    aim+='<div class="mo-lock">'+icon(lock?'lock':'globe',14)+'<b>'+h(lock?.name||({point:'空间点',object:'场景物体',legacy:'原注视路径'})[lock?.mode]||'自由转向')+'</b>'+gap+
     (lock?act('pick:free','解除锁定','','sub'):'')+'</div>'+
     '<div class="mo-picks">'+act('pick:object','拾取物体','','sub')+act('pick:point','拾取空间点','','sub')+'</div>'
    if(lock&&lock.mode!=='legacy')aim+=row('构图','<div class="mo-pair">'+[['left','左'],['center','居中'],['right','右']].map(([k,v])=>act('compose:'+k,v,'',lock.composition===k?'mo-on':'')).join('')+'</div>')
    if(p.targets.length)aim+=act(lock?.mode==='legacy'?'target:0':'pick:legacy',lock?.mode==='legacy'?'选择注视点':'使用原注视路径','','sub')
   }
   aim+='</div>'
   let out='<section class="ins mo-inspector"><div class="mo-shothead">'+icon('video',16)+'<b>拍摄相机</b><small>第 <span id="mo-frame">'+p.t+'</span> 帧</small>'+gap+
       act('record:diff','记录修改 K','只记录有改动的轨道|K','mo-savekey','id="writeKey" '+(dirty.length&&!api.play?'':'disabled'))+'</div>'+
       group('pos','位置')+group('aim','转向')+group('roll','横滚')+group('lens','镜头')+'<hr>'+aim+
       (p.targets.length>1?group('lookAt','注视路径'):'')+group('smooth','转向平滑')
   if(selected.size){
     const ts=chosenTimes(),first=ts[0],single=ts.length===1
     const types=[...new Set(copyKeys(p,selected).map(x=>x.item.ease))]
     out+='<hr><div class="mo-shotgroup"><div class="mo-caption">'+icon('diamond',13)+(single?'关键帧 '+(timesFor(p).indexOf(first)+1):ts.length+' 个关键时刻')+gap+'<small>'+h(p.name)+'</small></div>'+
       row('时间（秒）',field('mo:keytime',decimal(first/p.fps,3),'选中关键帧时间',single?'':'disabled'))+
       row('缓动',sel('mo:ease','关键帧缓动',types.length===1?Object.entries(eases):[['','混合'],...Object.entries(eases)],types.length===1?types[0]:''))+
       (single?act('keyFromView','从当前视图更新整机','','sub wide'):'')+
       '<div class="mo-picks">'+act('frameCamera','框选相机','','sub')+(single?'':act('reverse','反转','','sub'))+'</div></div>'
   }
   out+='<hr><div class="mo-caption"><b>'+h(p.name)+'</b>'+gap+'<small>'+h(pathTypes[p.kind]||'运镜')+'</small>'+tool('pathMenu:'+p.id,'ellipsis','路径选项')+'</div>'+
     row('时长','<span>'+decimal(seconds(p),3)+' s · '+(p.end+1)+' 帧</span>')
   if(p.kind==='orbit'){
     const center=pathCenter(p)
     out+='<div class="mo-shotgroup"><div class="mo-caption">环绕圆心（米）</div><div class="mo-values">'+['x','y','z'].map(a=>'<label class="mo-field"><span>'+a.toUpperCase()+'</span>'+field('mo:center:'+a,decimal(center[a],3),'圆心 '+a.toUpperCase(),'inputmode="decimal"')+'</label>').join('')+'</div></div>'
     out+=row('半径（米）',field('mo:radius',decimal(p.radius),'环绕半径'))+row('倾角（°）',field('mo:tilt',decimal(p.tilt),'环绕倾角'))
   }else if(!isBaked(p))out+=tick('mo:closed','闭合路径',p.closed,'至少三个可见的空间点',spatialTimes(p).length<3&&!p.closed)
   if(p.kind==='walk')out+=tick('mo:bob','步行晃动',p.walk?.bob,'减弱动态效果时关闭',matchMedia('(prefers-reduced-motion:reduce)').matches)
   out+='<div class="mo-picks mo-shift-tools">'+act('transform:'+p.id,'整体变换…','','sub',p.locked?'disabled':'')+
     act('handles:'+p.id,icon('move-3d',13)+'路径手柄','整体移动、旋转或缩放路径','sub '+(transforming?'on':''),p.locked?'disabled':'')+'</div></section>'
   return out
 }
 function setAim(aim){
   const p=path(),q={...sample(p),...api.physical()}
   const n=checkout(aim?'锁定转向':'解除锁定');if(!n)return
   writePose(n,q,['aim']);const k=n.keys.yaw.find(a=>a.t===n.t)
   k.aim=aim
   focus='aim';picking=null;finish(n)
 }
 function pathMenu(anchor,id){
   const p=getId(id);if(!p)return
   const disabled=(v)=>p.locked?'':v
   popup('mo-path',anchor,opt('path:'+id,'打开','spline')+opt('rename:'+id,'重命名…','pencil')+
     opt('togglePath:'+id,p.hidden?'显示路径':'隐藏路径',p.hidden?'eye':'eye-off')+opt('lockPath:'+id,p.locked?'解锁':'锁定',p.locked?'lock-open':'lock')+
     '<hr>'+opt('copyPath:'+id,'复制运镜','copy')+opt('toScene:'+id,'复制到场景…','arrow-right')+
     disabled(opt('transform:'+id,'整体变换…','move-3d')+opt('handles:'+id,'路径手柄','axis-3d'))+
     opt('save:'+id,'导出相机路径 JSON','file-down')+
     disabled('<hr>'+opt('deletePath:'+id,'删除运镜…','trash-2','','danger')))
 }
 function pathList(b){
  const p=path()
  const items=scene().paths.map(q=>'<div class="mo-choice" data-mo-path="'+h(q.id)+'">'+
    opt('path:'+q.id,q.name,q===p?'check':'',routeSummary(q)+' · '+decimal(seconds(q),1)+' s')+
    tool('pathMenu:'+q.id,'ellipsis','路径操作 · '+q.name)+'</div>').join('')
  popup('mo-paths',b,'<b class="popTitle">已有运镜</b>'+items+'<hr>'+
    opt('createMenu','新建或导入','plus','›')+(p?opt('lenses','镜头…','aperture'):''))
 }
 function createList(){
   return '<b class="popTitle">新建运镜</b>'+modes.map(([id,label])=>opt('new:'+id,label,glyphs[id])).join('')
 }
 function showPointMenu(t,b){
   const p=path(),k=p.keys.x.find(a=>a.t===t)
   if(!k)return
   popup('mo-point',b,opt('point:'+t,'定位到点','focus')+opt('pointName:'+t,'重命名…','pencil')+
      opt('pointHidden:'+t,k.hidden?'显示':'隐藏',k.hidden?'eye':'eye-off')+
      '<hr>'+opt('before:'+t,'在前面添加点','plus')+opt('after:'+t,'在后面添加点','plus')+
      (t!==0&&t!==p.end?'<hr>'+opt('removePoint:'+t,'删除此点','trash-2','','danger'):''))
 }
 function pickedPoint(p,t){
   return motionPointPose(p,t,sample,timeOf)
 }
 function timeOf(p,point){
   if(!point)return 0
   if(!p.closed&&p.pace==='custom'&&p.keys.progress.some(k=>k.t===point&&Math.abs(k.v*p.end-point)<1e-7))return point
   if(p.closed&&!procedural(p)&&spatialTimes(p).length>=3){
     const times=spatialTimes(p),last=times.at(-1)
     const wrap=Math.max(p.end+1,last+Math.max(1,(last-times[0])/(times.length-1)))
     point=point*(p.end+1)/wrap
   }
   if(point===p.end)return point
   let l=0,r=p.end
   for(let i=0;i<24;i++){let m=(l+r)/2;if(paceAt(p,m)*p.end<point)l=m;else r=m}
   return (l+r)/2
 }
 function addPoint(t,where){
   const p=path(),list=timesFor(p,'pos'),i=list.indexOf(t),before=where==='before'
   const endpoint=before?t===0:t===p.end
   const a=before?list[i-1]??0:t,b=before?t:list[i+1]??p.end
   if(!endpoint&&b-a<2)return note('两个相邻点之间没有空帧，请先拉长时长')
   let at=Math.round((a+b)/2),pose=sample(p,timeOf(p,at))
   if(endpoint){
     const next=before?list[1]:list.at(-2),length=Math.max(1,Math.round(Math.abs(t-(next??t))/2))
     at=before?0:p.end
     pose=pickedPoint(p,t)
     const other=next==null?null:pickedPoint(p,next),v=vec(location(pose))
     v.addScaledVector(other?v.clone().sub(vec(location(other))).normalize():forward(pose),other?Math.max(.3,spacing(other,pose)/2):1)
     Object.assign(pose,asPoint(v))
     if(length>p.end||Math.abs(t-(next??(before?p.end:0)))<2)return note('没有空间插入，请增加时长')
   }
   const q=checkout('加入路径点');if(!q)return
   if(endpoint){
     const adjacent=before?list[1]??p.end:list.at(-2)??0
     for(const k of tracks.pos){const key=q.keys[k].find(x=>x.t===t);if(key)key.t=Math.round((t+adjacent)/2)}
     touch(q)
   }
   writePose(q,pose,['pos'],at);q.t=at;pointSel=at;finish(q)
 }
 function keyJumps(){
   return opt('jumpKey:master:-1','上一个关键帧','skip-back','⇧ ,')+opt('jumpKey:master:1','下一个关键帧','skip-forward','⇧ .')
 }
 function pasteOption(){
   return opt('paste','粘贴到播放头处','clipboard','⌘V','',!clipboard.length||path().locked)
 }
 function menuKey(b,id,t){
   const p=path()
   if(id&&!selectedAt(p,selected,id,t)){
     selected=new Set(expanded(p,id,t));focus=id;updateSelection()
     scene().selection={type:'key',id:p.id}
     if(ui().right==='props')api.rightHTML()
   }
   if(!selected.size)return popup('mo-key',b,keyJumps()+'<hr>'+pasteOption())
   popup('mo-key',b,keyJumps()+'<hr>'+opt('easeMenu','缓动','spline','›')+
     opt('copyKeys','复制关键帧','copy','⌘C')+pasteOption()+
     (chosenTimes().length>1?opt('reverse','反转关键帧','flip-horizontal-2'):'')+
     '<hr>'+opt('erase','删除关键帧','trash-2','⌫','danger'))
 }
 function menuTrack(id,t,b,lane=false){
   const p=path(),frames=timesFor(p,id)
   const keyed=frames.includes(p.t)
   popup('mo-track',b,'<b class="popTitle">'+names[id]+'</b>'+
     (lane?opt('insert:'+id+':'+t,'在此添加关键帧','diamond-plus',tc(t,p)):keyed?opt('removeHere:'+id,'删除播放头处的关键帧','trash-2'):opt('insert:'+id+':'+p.t,'在播放头处添加关键帧','diamond-plus'))+
     (!frames.length||frames[0]!==0||frames.at(-1)!==p.end?opt('ends:'+id,'添加起始和结束关键帧','diamond'):'')+
     (lane||id==='master'?keyJumps():frames.length?opt('jumpKey:'+id+':-1','上一个关键帧','skip-back')+opt('jumpKey:'+id+':1','下一个关键帧','skip-forward'):'')+
     (!lane&&frames.length?opt('goKeys:'+id,'共 '+frames.length+' 个关键帧','list','›'):'')+
     opt('selectAll:'+id,'选择所有关键帧','square-dashed')+(selected.size?opt('copyKeys','复制关键帧','copy','⌘C'):'')+pasteOption()+
     (id!=='master'&&id!=='progress'?'<hr>'+opt('mute:'+id,'启用',p.mute[id]?'':'check'):'')+
     (frames.length?'<hr>'+opt('clear:'+id,'清空「'+names[id]+'」轨道…','trash-2','','danger'):''))
 }
 function context(e){
   const el=e.target,b=coord(e)
   const item=el.closest('[data-mo-path]'),point=el.closest('[data-mo-pointrow]'),mark=el.closest('[data-mo-mark]'),track=el.closest('[data-mo-track]')
   if(scene().movie&&el.closest('#view')&&!picking&&!toolState){
     const r=stage().getBoundingClientRect()
     const hit=api.stage.motionAt?.(e.clientX-r.left,e.clientY-r.top)
     if(!hit)return false
     if(hit.kind==='key'){
       if(String(path().id)!==String(hit.pathId)||!selected.has(ref('pos',hit.t)))selectHit(hit)
       showPointMenu(hit.t,b)
     }else if(hit.kind==='target'&&String(path().id)===String(hit.pathId))action('mo:targetMenu:'+hit.index,b,e)
     else pathMenu(b,hit.pathId)
   }else if(item)pathMenu(b,item.dataset.moPath)
   else if(point)showPointMenu(+point.dataset.moPointrow,b)
   else if(!scene().movie||!el.closest('.mo-grid,.mo-rail'))return false
   else if(el.closest('.mo-rail,.mo-corner'))menuKey(b)
   else if(mark){const k=unref(mark.dataset.moMark);menuKey(b,k.group,k.t)}
   else if(track)menuTrack(track.dataset.moTrack,atX(e.clientX),b,!track.matches('.mo-label'))
   else if(el.closest('.mo-ruler')){
    const t=atX(e.clientX)
    popup('mo-ruler',b,keyJumps()+pasteOption()+'<hr>'+opt('zoom:0','适应视图','stretch-horizontal','0')+(t>0&&!isBaked(path())?opt('end:'+t,'在此设置终点','flag',tc(t,path())):''))
   }else return false
   e.preventDefault();return true
 }
 function timingForm(p=null){
  const orbit=p?p.kind==='orbit':choice==='orbit'
  const fps=p?.fps||(orbit?30:24),n=p?p.end+1:orbit?120:145,sec=p?seconds(p):orbit?4:6
  return '<div class="mo-timeform">'+formInput('moSec','时长（秒）',decimal(sec,4),'type="number" min="0.001" step="any" data-input="mo:sec" '+(isBaked(p||{})?'readonly':''))+
    formInput('moCount','帧数',n,'type="number" min="2" step="1" data-input="mo:count" '+(isBaked(p||{})?'readonly':''))+
    '<label>帧率'+sel('mo:fps','帧率',sorted([8,12,24,25,30,48,50,60,fps]).map(x=>[x,decimal(x,3)+' fps']),fps)+'</label></div>'
 }
 function validSeconds(fps){
  const sec=$('#moSec')
  return !sec||sec.readOnly||Number.isFinite(+sec.value)&&Math.round(+sec.value*fps)>=1
 }
 function timingChange(which){
   const fps=+$('[data-input="mo:fps"]').value
   const sec=$('#moSec'),count=$('#moCount')
   if(!sec||!count||!fps)return
   if(which==='count')timingBias='count'
   if(which==='sec')timingBias='time'
   const closed=api.dialogKind==='mo-new'||$('#moName')?(choice==='orbit'):path()?.kind==='orbit'
   const extra=closed||count.readOnly?0:1
   if(timingBias==='count')sec.value=decimal((+count.value-extra)/fps,5)
   else count.value=Math.max(2,Math.round(+sec.value*fps)+extra)
 }
 function retime(n,fps){
   const p=path()
   if(p.kind==='json')return note('逐帧 JSON 保留源采样和帧率')
   if(p.kind==='fbx'){n=Math.max(2,Math.round(p.duration*fps));fps=n/p.duration}
   if(!Number.isInteger(n)||n<2||!Number.isFinite(fps)||fps<=0)return note('请检查帧数与帧率')
   if(p.end===n-1&&p.fps===fps){closeDialog();return}
   const preview=copy(p)
   if(!resizePath(preview,n-1,fps))return note('相邻的关键帧将重合，请延长时长')
   const q=checkout('调整时间线');if(!q)return
   resizePath(q,n-1,fps);selected=nz();clearPending();closeDialog();finish(q)
 }
 const contentChoice=()=>{
   const additional=choice==='capture'?'<p class="note">先记录眼前构图。每次按 K 加入一个镜头，完成时按顺序分配关键帧。</p>':choice==='orbit'?'<div class="mo-timeform">'+formInput('moRadius','半径（米）','3','type="number" step="any"')+formInput('moTilt','倾角（°）','0','type="number" step="any"')+'</div>':
     choice==='auto'?'<p class="note">按已启用机位的空间距离依次连接，从当前构图开始。</p>':
     choice==='draw'?'<p class="note">选定起始摄影机和注视点，再从上方布置路径点。</p>':
     choice==='walk'?'<p class="note">在蓝图中放置停留点，分别调整停留时间和步行晃动。</p>':'<p class="note">沿用当前构图作为首帧，按 K 记录取景变化。</p>'
   return '<div class="mo-dlgform">'+formInput('moName','名称',choice==='manual'?'竹林推进'+(scene().paths.some(p=>p.name==='竹林推进')?' '+pad(scene().paths.length):''):pathTypes[choice]+' '+pad(scene().paths.length+1),'autofocus maxlength="50"')+
    row('创建方式',sel('mo:kind','创建方式',modes,choice))+
    (choice==='import'?'<label class="mo-file">导入运镜<input type="file" data-input="mo:import" id="moImport" accept=".fbx,.json"></label>':(choice==='walk'?'':timingForm())+additional)+'</div>'
 }
 function newPath(selectedMode='manual'){
    choice=typeof selectedMode==='string'&&pathTypes[selectedMode]?selectedMode:'manual'
    timingBias='time'
    showDialog('mo-new','新建运镜',contentChoice(),promptButtons('create',choice==='import'?'导入':choice==='walk'||choice==='draw'?'开始绘制':'创建运镜'),'mo-modal')
 }
 function addPath(p){
   api.remember('新建运镜');p.id=nextId();scene().paths.push(p);selected=nz()
   clearPending();pointSel=null;ui().left='paths';ui().fold=false;closeDialog();api.closeSheet()
   ui().layer=ui().layer==='plan'?'cloud':ui().layer
   api.work(true,p.id)
 }
 async function importPath(file){
   if(!file)return note('请选择 FBX 或 World Labs 路径 JSON')
   const refScene=scene()
   try{
     const p=await readPath(file,0,api.physical())
     if(refScene!==scene())return
     addPath(p);note('已保留 '+(p.end+1)+' 帧相机采样')
   }catch(err){note('无法读取运镜 · '+err.message)}
 }
 function create(){
   const name=$('#moName')?.value.trim(),pose={...api.physical()},fps=+$('[data-input="mo:fps"]')?.value||24
   if(choice==='import')return importPath($('#moImport')?.files[0])
   if(!name)return note('请输入运镜名称')
   const count=choice==='walk'?145:+$('#moCount').value
   if(!Number.isInteger(count)||count<2||!Number.isFinite(fps)||fps<=0||choice!=='walk'&&!validSeconds(fps))return note('请输入有效的帧数与帧率')
   const p=makePath(0,name,pose,(count-1)/fps,fps,choice)
   if(choice==='capture'){
     closeDialog()
     const s=scene()
     toolState={type:'capture',path:p,points:[copy(pose)],wasLayer:ui().layer,sid:s.id,
       original:{movie:s.movie,pid:s.pid,last:s.last,selection:copy(s.selection),photoPose:copy(s.photoPose),left:ui().left}}
     s.movie=false;s.photoPose=copy(pose);s.selection={type:'free'};s.last=null
     ui().left='cam';if(ui().layer==='plan')ui().layer=api.active().length?'cloud':'geo'
     api.transition(pose,280);api.closeSheet();drawAll();return
   }
   if(choice==='walk'||choice==='draw'){closeDialog();return startTool(choice,p)}
   if(choice==='orbit'){
     const r=+$('#moRadius').value,tilt=+$('#moTilt').value
     if(!Number.isFinite(r)||r<=0||!Number.isFinite(tilt)||Math.abs(tilt)>89)return note('半径需大于零，倾角需在 ±89° 内')
     p.radius=r;p.tilt=tilt;p.closed=true;resetOffsets(p)
   }
   if(choice==='auto'){
     let pool=scene().cams.filter(c=>c.enabled&&spacing(c.pose,pose)>.05).map(c=>c.pose)
     if(!pool.length){
       const dist=Math.max(.1,pose.depth||3)
       const center=vec(location(pose)).addScaledVector(forward(pose),dist)
       const right=new Vector3(1,0,0).applyQuaternion(qOf(pose))
       for(let j=1;j<=3;j++){
         const v=vec(location(pose)).addScaledVector(right,dist*.025*j).addScaledVector(forward(pose),dist*.035*j)
         const r=new Quaternion().setFromRotationMatrix(new Matrix4().lookAt(v,center,new Vector3(0,1,0)))
         pool.push({...pose,...asPoint(v.toArray()),...angles(r)})
       }
     }
     const list=[pose]
     while(pool.length){
       const a=list.at(-1)
       pool.sort((b,c)=>spacing(a,b)-spacing(a,c))
       list.push(pool.shift())
     }
     if(list.length>count)return note('总帧数不足，请增加时长')
     for(const [i,point] of list.entries())writePose(p,point,groupsOf(p),Math.round(i*p.end/(list.length-1)))
   }
   addPath(p)
 }
 function captureNext(){
    const t=toolState;if(t?.type!=='capture')return
    api.finishMove?.()
    const view=api.physical()
    if(!changedGroups(t.path,view,t.points.at(-1)).length)return note('请先移动或调整镜头')
    if(t.points.length>=t.path.end+1)return note('剩余帧数不足，请延长运镜')
    t.points.push(copy(view));drawAll()
 }
 function restoreCapture(s){
   const {movie,pid,last,selection,photoPose,left}=s.original
   Object.assign(scene(),{movie,pid,last,selection,photoPose})
   ui().left=left;ui().layer=s.wasLayer
 }
 function startTool(type,p=null){
   api.stop();toolState={type,path:p,points:[],aim:null,phase:type==='draw'?'origin':'points',wasLayer:ui().layer,sid:scene().id,
      eye:ui().eye||1.7,stops:[],pick:-1,bob:!matchMedia('(prefers-reduced-motion:reduce)').matches,speed:ui().runSpeed||3}
   ui().layer='plan';ui().fold=false;ui().left='paths';api.closeSheet();drawAll();refresh()
 }
 function distanceTotal(s){return s.points.reduce((t,v,i)=>i?t+spacing(s.points[i-1],v):t,0)}
 function drawingPanel(){
   const s=toolState
   if(!s)return ''
   if(s.type==='capture')return '<div class="mo-builder mo-capture"><div><b>逐点取景</b><p class="note">'+s.points.length+' 个构图，移动取景后按 K</p></div>'+gap+act('capture',icon('diamond-plus',14)+'添加关键帧 K','','sub')+act('undoDraw','退一步','','sub',s.points.length>1?'':'disabled')+act('cancelDraw','取消','','sub')+act('finishDraw','完成','','primary',s.points.length<2?'disabled':'')+'</div>'
   const walking=s.type==='walk',placing=s.phase==='points'
   let title=walking?'在蓝图上放置停留点':s.type==='target'?'点出注视点':s.phase==='origin'?'在地面上放置相机':s.phase==='aim'?'点选摄影机注视的位置':'在蓝图上添加路径点'
   let valid=s.points.length>=(s.type==='draw'?3:2)
   const metres=distanceTotal(s),seconds=metres/s.speed+s.stops.reduce((a,b)=>a+b,0)
   return '<div class="mo-builder"><div><b>'+title+'</b><p class="note">'+(placing?'已放置 '+s.points.length+' 点　·　'+decimal(metres)+' m'+(walking?'　·　'+decimal(seconds,1)+' s':''):'相机高度 '+decimal(s.eye)+' m')+'</p></div>'+
    row('眼高 m',field('mo:eye',decimal(s.eye),'相机高度'))+
    (walking?row('步速 m/s',field('mo:speed',decimal(s.speed),'步行速度'))+
    (s.pick>=0?row('停留 s',field('mo:hold',decimal(s.stops[s.pick]),'停留时间')):'')+
    tick('mo:walkBob','步行晃动',s.bob,'只用于播放与渲染',matchMedia('(prefers-reduced-motion:reduce)').matches):'')+
    gap+act('undoDraw',icon('undo-2',14)+'返回','','sub',s.points.length?'':'disabled')+
    (walking&&s.pick>=0?tool('removeStop','trash-2','移除所选停留点'):'')+
    act('cancelDraw','取消','','sub')+act('finishDraw','完成','','primary',valid?'':'disabled')+'</div>'
 }
 function exitTool(){
    const s=toolState;if(!s)return
    toolState=null;ui().layer=s.wasLayer
    if(s.type==='capture'){restoreCapture(s);api.transition(scene().movie&&path()?.view==='outside'?path().outside:api.physical(),300)}
    drawAll()
 }
 function doneTool(){
   const s=toolState
   if(s?.type==='capture'){
     if(s.points.length<2)return note('请至少记录两个构图')
     const p=s.path
     s.points.forEach((a,i)=>writePose(p,a,groupsOf(p),Math.round(i*p.end/(s.points.length-1))))
     restoreCapture(s);toolState=null;addPath(p);return
   }
   if(!s||s.points.length<(s.type==='draw'?3:2)||distanceTotal(s)<.01)return note('请放置足够且互不重合的点')
   const verts=s.points,walk=s.type==='walk'
   if(s.type==='target'){
    const p=checkout('绘制注视路径');if(!p)return
    p.targets=verts.map(coords)
    p.keys.lookAt=[{t:0,v:0,ease:'linear'},{t:p.end,v:1,ease:'linear'}]
    const first=sample(p,0)
    writePose(p,first,['aim'],0);p.keys.yaw.find(a=>a.t===0).aim={mode:'legacy'}
    toolState=null;ui().layer=s.wasLayer;finish(p);return
   }
   const p=s.path
   if(verts.length>p.end+1&&!walk)return note('路径点多于可用帧数，请减少点数')
   let next=0;const keys=[],intervals=[]
   for(let i=0;i<verts.length;i++){
     let v=verts[i],end=walk?next:Math.round(p.end*i/(verts.length-1))
     let dest=s.aim||verts[i+1]||(new Vector3().copy(v).addScaledVector(v.clone().sub(verts[i-1]),1))
     const q=new Quaternion().setFromRotationMatrix(new Matrix4().lookAt(v,dest,new Vector3(0,1,0)))
     const pose={...p.base,...asPoint(coords(v)),...angles(q),roll:0}
     keys.push({t:end,pose,hold:false})
     if(walk){
       let hold=Math.round(s.stops[i]*p.fps)
       if(hold>0){keys.at(-1).hold=true;end+=hold;keys.push({t:end,pose,hold:false})}
       if(i+1<verts.length){
        next=end+Math.max(1,Math.round(spacing(v,verts[i+1])*p.fps/s.speed));intervals.push([end,next])
       }
     }
   }
   if(walk){
    p.end=keys.at(-1).t;p.keys.progress.at(-1).t=p.end
    p.walk={bob:s.bob,intervals}
   }
   for(const {t,pose,hold} of keys){
     writePose(p,pose,['pos','aim'],t)
     if(hold)for(const f of ['x','y','z','yaw','pitch'])p.keys[f].find(a=>a.t===t).ease='hold'
   }
   p.base={...keys[0].pose};p.view='outside';p.outside=api.nowCam()
   if(s.aim)for(const a of p.keys.yaw)a.aim={mode:'point',point:s.aim.toArray(),composition:'center'}
   touch(p);toolState=null;ui().layer=s.wasLayer==='plan'?(api.model?.hasMesh?.(scene())?'geo':'cloud'):s.wasLayer
   addPath(p)
 }
 function undoDraw(remove=false){
   const s=toolState
   if(s.type==='capture'){if(s.points.length>1)s.points.pop();drawAll();return}
   if(s.type==='draw'&&s.points.length===1&&s.aim){s.aim=null;s.phase='aim'}
   else{
    const i=remove&&s.pick>=0?s.pick:s.points.length-1
    s.points.splice(i,1);s.stops.splice(i,1);s.pick=s.points.length-1
    if(!s.points.length&&s.type==='draw')s.phase='origin'
   }
   drawAll()
 }
 function pointOnPlan(x,y){
   const s=toolState,p=api.planPoint(x,y)
   if(!p||!s)return
   p.y=s.eye
   if(s.phase==='aim'){
    if(spacing(s.points[0],p)<.05)return note('请在相机以外选择注视位置')
    s.aim=p;s.phase='points'
   }else{
    if(s.points.length&&spacing(s.points.at(-1),p)<.05)return
    s.points.push(p);s.stops.push(0);s.pick=s.points.length-1
    if(s.phase==='origin')s.phase='aim'
   }
   drawAll()
 }
 function pointer(e){
   if(toolState?.type==='capture'||!toolState&&!picking)return false
   if(e.target.closest('button'))return true
   if(e.button!==0)return false
   const r=stage().getBoundingClientRect(),x=e.clientX-r.left,y=e.clientY-r.top
   if(toolState){
     if(ui().layer!=='plan'){ui().layer='plan';drawAll();return true}
     pointOnPlan(x,y)
   }else if(picking==='object'){
     const obj=api.pickObject(x,y)
     if(!obj?.id)note('请点选白模物体，或改用空间点')
     else setAim({mode:'object',id:obj.id,name:obj.name||'物体',point:coords(api.objectPoint?.(obj.id)||obj.point),composition:'center'})
   }else{
     const pt=api.hit(x,y)
     if(!pt||!coords(pt).every(Number.isFinite))return true
     setAim({mode:'point',point:coords(pt),composition:'center'})
   }
   e.preventDefault();return true
 }
 function coordinates(p){return api.toScreen(p)}
 function lineOf(points,cls=''){
   let d='',last=false
   for(const point of points){
    if(point?.ok&&Math.abs(point.x)<1e6&&Math.abs(point.y)<1e6){d+=(last?' L':' M')+point.x.toFixed(1)+','+point.y.toFixed(1);last=true}
    else last=false
   }
   return '<path class="'+cls+'" d="'+d+'"/>'
 }
 function pathCenter(p){
   const t=p.transform,c=vec(location(p.base))
   if(p.kind==='orbit')c.addScaledVector(forward(p.base),3)
   return c.add(new Vector3(t.x,t.y,t.z))
 }
 function overlay(){
   if(noDom||!stage())return
   let layer=$('#mo-overlay')
   if(!layer){stage().insertAdjacentHTML('beforeend','<div id="mo-overlay" aria-hidden="false"></div>');layer=$('#mo-overlay')}
   const p=path(),s=toolState
   let svg='',controls='',tools=''
   if(s?.type==='capture'){tools=drawingPanel()}
   else if(s){
    const points=s.points.map(coordinates)
    svg=lineOf(points,'drawing')
    if(s.aim)svg+=lineOf([points[0],coordinates(s.aim)],'aimray')
    controls=points.map((v,i)=>!v?.ok?'':act('stop:'+i,String(i+1),'停留点 '+(i+1),'mo-stop '+(s.pick===i?'sel':''),'style="left:'+v.x+'px;top:'+v.y+'px"')).join('')
    if(!scene().movie)tools=drawingPanel()
   }
   updateHandles(p)
   if(picking)tools='<div class="mo-prompt">'+icon('crosshair',15)+(picking==='point'?'点选空间点':'点选物体')+act('pick:off','取消','取消拾取|Esc','sub')+'</div>'
   let html=(svg?'<svg width="100%" height="100%">'+svg+'</svg>':'')+controls+tools
   if(html!==layer._markup){layer.innerHTML=html;layer._markup=html}
 }
 function transform(id){
   const p=getId(id);if(!p)return
   const block=(label,ks)=>'<div class="mo-xform"><strong>'+label+'</strong>'+ks.map(([k,l])=>formInput('moX-'+k,l,decimal(p.transform[k],4),'type="number" step="any"')).join('')+'</div>'
   showDialog('mo-transform','整体变换 · '+p.name,
     block('位置（米）',[['x','X'],['y','Y'],['z','Z']])+block('旋转（°）',[['yaw','水平'],['pitch','俯仰'],['roll','横滚']])+block('缩放',[['sx','X'],['sy','Y'],['sz','Z']])+
     '<p class="note">以起始位置或环绕圆心为基准，保留局部关键帧。</p>',
     act('resetTransform','复位')+gap+promptButtons('setTransform:'+id,'应用'),'mo-modal')
 }
 function menuOptions(b){
   const p=path()
   // Use the rendered controls so folded docks and hidden inspectors get the same fallbacks.
   const visible=el=>el?.getClientRects().length>0
   const fallback=(name,label,ico,key='',button=$('.mo-rail [data-a="mo:'+name+'"]'))=>{
     if(visible(button))return ''
     return opt(name,label,ico,key,'',button?.disabled)
   }
   const settings=fallback('paths','切换运镜…','spline')+fallback('go','定位到时间…','clock')+
     fallback('unit','时长单位','timer')+fallback('timing','时长与帧率…','timer')+fallback('fps','帧率','film')+
     fallback('graph','运动曲线',graph?'check':'chart-spline')+fallback('auto','自动打帧',autoKey?'check':'circle')+
     (visible($('.mo-smallmode'))?'':fallback('view:shot','拍摄视角',p.view==='outside'?'':'check','C')+
       fallback('view:outside','编辑路径',p.view==='outside'?'check':''))+
     fallback('step:-1','上一帧','step-back',',')+fallback('step:1','下一帧','step-forward','.')+
     fallback('loop','循环播放',ui().loop?'check':'repeat','',$('.mo-rail .cycle'))+
     fallback('zoom:-1','缩小时间线','zoom-out','−')+fallback('zoom:1','放大时间线','zoom-in','=')+
     fallback('zoom:0','适应宽度','stretch-horizontal','0')
   popup('mo-options',b,(settings?settings+'<hr>':'')+
     (visible($('#writeKey'))?'':opt('record:diff','记录修改','diamond','K','',api.play||p.locked||!getDirty(p).length))+
     opt('record:all','记录整机','diamond-plus','⇧ K')+opt('aimPath','绘制注视路径…','target'))
 }
 function showMode(next){
   const p=path()
   if(!p||next===p.view)return
   if(next==='outside'&&!canEditPath(p))return note('添加两个不同时刻的关键帧后可以编辑路径')
   api.changeMode()
 }
 function jump(group,dir){
   const p=path(),times=timesFor(p,group),t=dir===1?times.find(x=>x>p.t):times.filter(x=>x<p.t).at(-1)
   if(t!=null)seek(t)
 }
 function zoomAt(dir){
   const p=path(),v=$('#mo-view'),w=v?.clientWidth||0,at=p.t/p.end
   const next=dir?clamp(zoom*(dir>0?1.5:1/1.5),1,64):1
   scroll=dir?Math.max(0,(v?.scrollLeft||0)+(next-zoom)*w*at):0
   zoom=next;covTag='';api.dockHTML();refresh()
 }
 function transformKey(id,k,v){
   const p=getId(id)
   if(!p)return
   if(!Number.isFinite(v))return note('请输入有效数值')
   const value=k==='radius'?clamp(v,.1,1000):clamp(v,-89,89)
   if(p[k]===value)return
   const q=checkout(k==='radius'?'修改环绕半径':'修改环绕倾角',p);if(!q)return
   q[k]=value;finish(q)
 }
 function turn(group,t){
   seek(t,{group,t})
   if(group==='progress'&&graph){api.dockHTML();refresh()}
 }
 function onPoint(t,add=false){
   if(!scene().movie)return
   const p=path(),points=add&&pointSel!=null?new Set([...selected].filter(k=>k.startsWith('pos@'))):new Set()
   if(points.has(ref('pos',t)))points.delete(ref('pos',t))
   else points.add(ref('pos',t))
   seek(Math.round(timeOf(p,t)),{group:'pos',t})
   selected=points;pointSel=points.has(ref('pos',t))?t:chosenTimes().at(-1)??null;focus='pos';transforming=pointSel==null
   updateSelection()
   scene().selection={type:'point',id:p.id}
   if(p.view!=='outside'&&ui().layer!=='plan')showMode('outside')
   else {api.leftHTML();api.rightHTML();refresh()}
 }
 function intoView(p){
   const pose={...api.physical()}
   const v=vec(location(pose)),eye=v.clone().add(new Vector3(3,2,5).applyQuaternion(qOf(pose)))
   const q=new Quaternion().setFromRotationMatrix(new Matrix4().lookAt(eye,v,new Vector3(0,1,0)))
   api.applyFree({...pose,...asPoint(coords(eye)),...angles(q),depth:v.distanceTo(eye),lens:32})
 }
 function focusTrack(id){
   focus=id;ui().right='props';ui().rHide=false
   if(api.small?.matches)ui().lHide=true
   scene().selection={type:selected.size?'key':'path',id:path().id};drawAll()
   $('[data-mo-attr="'+id+'"]')?.scrollIntoView({block:'nearest'})
 }
 function action(code,b,e={}){
   const [,a,x,y]=code.split(':'),p=path()
   const at=Number(x),other=Number(y)
   const anchor=b?.isConnected&&!b.closest?.('#pop')?b:{x:e.clientX||innerWidth/2,y:e.clientY||innerHeight/2}
   if(!['paths','options','createMenu','pathMenu','keyMenu','pointMenu','unit','fps','mode','goKeys','targetMenu'].includes(a))hide()
   switch(a){
    case 'new':return newPath(x||'manual')
    case 'createMenu':return popup('mo-create',anchor,createList())
    case 'create':return create()
    case 'paths':return pathList(anchor)
    case 'path':{
     const q=getId(x);if(!q)return
     if(!scene().movie||p!==q){api.closeSheet();api.work(true,q.id)}
     else {api.stop();selectWhole();focusTrack('master')}
     return
    }
    case 'pathMenu':return pathMenu(anchor,x)
    case 'rename':return showDialog('mo-rename','重命名运镜',formInput('moName','名称',getId(x)?.name,'autofocus maxlength="50"'),promptButtons('saveName:'+x,'确定'))
    case 'saveName':{
      const n=$('#moName').value.trim(),q=getId(x)
      if(!n||!q)return note('请输入运镜名称')
      api.remember('重命名运镜');q.name=n;closeDialog();drawAll();return
    }
    case 'deletePath':{
      const q=getId(x);if(!q||q.locked)return note('请先解锁运镜')
      return api.confirm('删除运镜「'+q.name+'」？',keyLabel('已入库的成片仍保留。可以按 ⌘Z 撤销。'),()=>{
        api.stop();api.remember('删除运镜');scene().paths=scene().paths.filter(r=>r!==q)
        if(p===q){scene().pid=scene().paths[0]?.id??null;scene().movie=!!(scene().pid!=null&&scene().movie)
        scene().selection=scene().movie?{type:'path',id:scene().pid}:{type:'free'}
        api.transition(scene().movie?path().view==='outside'&&path().outside||sample(path()):scene().photoPose,370)}
        drawAll()
      })
    }
    case 'togglePath':case 'lockPath':{
      let q=getId(x);if(!q)return
      const field=a==='lockPath'?'locked':'hidden'
      api.remember(field==='hidden'?'路径显隐':'切换路径锁定');q[field]=!q[field]
      if(q===p)api.stop();drawAll();return
    }
    case 'copyPath':{
      const q=getId(x);if(!q)return
      addPath(duplicate(q,0,q.name+' 副本'));return
    }
    case 'toScene':{
      const opts=Object.values(api.scenes).filter(s=>s.id!==scene().id)
      if(!opts.length)return note('请先添加另一个场景')
      const q=getId(x)
      return showDialog('mo-other','复制「'+q.name+'」到场景',row('目标场景',sel('mo:dest','目标场景',opts.map((s,i)=>[i,s.name]),0))+
        '<p class="note">保留运镜和镜头，不带照片或成片。目标场景缺少原对象时，将使用已保存的空间点。</p>',promptButtons('copyTo:'+x,'复制'))
    }
    case 'copyTo':{
      const opts=Object.values(api.scenes).filter(s=>s.id!==scene().id),s=opts[+$('[data-input="mo:dest"]').value],q=getId(x)
      if(!q||!s)return
      api.remember('跨场景复制运镜');ready(s)
      const clone=duplicate(q,nextId(s),q.name)
      for(const k of clone.keys.yaw)if(k.aim?.mode==='object'){
         k.aim.mode='point';k.aim.point=coords(api.objectPoint?.(k.aim.id)||k.aim.point);delete k.aim.id;k.aim.name='原空间点'
      }
      s.paths.push(clone);s.pid??=clone.id;closeDialog();drawAll();return note('已复制到「'+s.name+'」')
    }
    case 'save':{
     const q=getId(x);if(q)api.saveAs(new Blob([exportPath(q)],{type:'application/json'}),[api.project?.name,scene().name,q.name].filter(Boolean).join('_'),'json')
     return
    }
    case 'handles':{
     const q=x?getId(x):p;if(!q||q.locked)return note('请先解锁运镜')
     if(q!==p||!scene().movie)api.work(true,q.id)
     api.stop()
     if(!transforming||pointSel!=null||q.view!=='outside'&&ui().layer!=='plan')selectWhole()
     else {transforming=false;pointSel=null}
     if(transforming&&q.view!=='outside'&&ui().layer!=='plan')api.changeMode()
     else drawAll()
     return
    }
    case 'transform':{
       const q=getId(x);if(!q)return
       if(q.locked)return note('请先解锁运镜')
       if(p!==q||!scene().movie)api.work(true,q.id)
       return transform(q.id)
    }
    case 'resetTransform':for(const k of Object.keys(p.transform))$('#moX-'+k).value=k.startsWith('s')?1:0;return
    case 'setTransform':{
      const newTr={}
      for(const k of Object.keys(p.transform)){
       const val=Number($('#moX-'+k).value)
       if(!Number.isFinite(val)||k.startsWith('s')&&val<=0)return note('缩放必须为正值')
       newTr[k]=val
      }
      if(Object.keys(newTr).every(k=>Math.abs(newTr[k]-p.transform[k])<1e-4))return closeDialog()
      const q=checkout('整体变换');if(!q)return
      q.transform=newTr;closeDialog();finish(q);return
    }
    case 'stop':if(toolState){toolState.pick=at;drawAll()}return
    case 'capture':return captureNext()
    case 'cancelDraw':return exitTool()
    case 'undoDraw':return undoDraw()
    case 'removeStop':return undoDraw(true)
    case 'finishDraw':return doneTool()
    case 'walkBob':if(toolState){toolState.bob=!toolState.bob;drawAll()}return
    case 'aimPath':return startTool('target')
    case 'authoredPoint':{
      const pt=authoredPoints(p)[at]
      if(pt){selectAuthoredPoint(pt.id);drawAll()}
      return
    }
    case 'point':return onPoint(at,e.shiftKey||e.metaKey||e.ctrlKey)
    case 'knot':{
      const q=getId(x);if(!q)return
      if(q!==p)api.work(true,q.id);onPoint(other,e.shiftKey||e.metaKey||e.ctrlKey);return
    }
    case 'pointMenu':return showPointMenu(at,anchor)
    case 'pointName':{
     const k=p.keys.x.find(a=>a.t===at)
     return showDialog('mo-point','路径点名称',formInput('moPoint','名称',k?.name||'点 '+(timesFor(p,'pos').indexOf(at)+1),'autofocus maxlength="48"'),promptButtons('storePoint:'+at,'确定'))
    }
    case 'storePoint':{
      const n=$('#moPoint').value.trim();if(!n)return note('请输入名称')
      api.remember('重命名路径点');p.keys.x.find(a=>a.t===at).name=n;closeDialog();drawAll();return
    }
    case 'pointHidden':{
      const q=checkout('路径点显隐');if(!q)return
      const f=q.keys.x.find(a=>a.t===at);if(f)f.hidden=!f.hidden
      if(spatialTimes(q).length<3)q.closed=false
      finish(q);return
    }
    case 'removePoint':return erase(new Set([ref('pos',at)]),'删除路径点')
    case 'before':case 'after':return addPoint(at,a)
    case 'target':{
     const v=p.targets[at];if(!v)return
     const pos=vec(coords(v)),eye=pos.clone().add(new Vector3(4,4,4))
     const q=new Quaternion().setFromRotationMatrix(new Matrix4().lookAt(eye,pos,new Vector3(0,1,0)))
     return api.applyFree({...api.physical(),...asPoint(coords(eye)),...angles(q),depth:eye.distanceTo(pos)})
    }
    case 'targetMenu':return popup('mo-target',anchor,opt('editTarget:'+at,'编辑注视点','pencil')+opt('appendTarget:'+at,'添加注视点','plus')+opt('deleteTarget:'+at,'删除注视点','trash-2','','danger'))
    case 'editTarget':case 'appendTarget':return showDialog('mo-target',a==='editTarget'?'编辑注视点':'添加注视点',p.targets[at].map((n,k)=>formInput('moTarget'+k,'XYZ'[k],decimal(n,4),'type="number" step="any"')).join(''),promptButtons('storeTarget:'+at+':'+(a==='editTarget'?'edit':'add'),'确定'))
    case 'storeTarget':case 'deleteTarget':{
      const q=checkout('编辑注视路径');if(!q)return
      if(a==='deleteTarget')q.targets.splice(at,1)
      else{q.targets.splice(y==='edit'?at:at+1,y==='edit'?1:0,[0,1,2].map(k=>+$('#moTarget'+k).value));closeDialog()}
      if(!q.targets.length)q.keys.yaw.forEach(k=>{if(k.aim?.mode==='legacy')delete k.aim})
      finish(q);return
    }
    case 'lenses':return popup('mo-lenses',anchor,[14,18,24,28,35,50,85,135].map(mm=>opt('lens:'+mm,mm+' mm',Math.round(api.physical().lens)===mm?'check':'')).join(''))
    case 'lens':adjust('lens',at);return
    case 'view':return showMode(x)
    case 'mode':return popup('mo-mode',anchor,opt('view:shot','视角',p.view!=='outside'?'check':'')+opt('view:outside','编辑路径',p.view==='outside'?'check':''))
    case 'options':return menuOptions(anchor)
    case 'keyMenu':return menuKey(anchor)
    case 'auto':autoKey=!autoKey;api.dockHTML();note(autoKey?'已开启自动打帧':'手动打帧 · 按 K 记录修改');refresh();return
    case 'graph':graph=!graph;focus=graph?'progress':'master'
      if(!graph&&[...selected].some(k=>k.startsWith('progress@'))){
        selected=new Set([...selected].flatMap(k=>{const m=unref(k);return m.group==='progress'?expanded(p,'pos',m.t):[k]}))
      }
      api.dockHTML();refresh();return
    case 'expanded':open=!open;api.dockHTML();refresh();return
    case 'go':return showDialog('mo-go','定位播放头',formInput('moTime','时间（秒）',decimal(p.t/p.fps,5),'autofocus type="number" min="0" step="any"')+'<p class="note">0 – '+decimal(p.end/p.fps,4)+' 秒</p>',promptButtons('seek','定位'))
    case 'seek':{
      const n=Number($('#moTime').value)
      if(!Number.isFinite(n)||n<0||Math.round(n*p.fps)>p.end)return note('超出运镜范围')
      closeDialog();seek(n*p.fps);return
    }
    case 'loop':api.doAction('loop',$('[data-a="loop"]'),e);return
    case 'step':return seek((p.t+at+p.end+1)%(p.end+1))
    case 'zoom':return zoomAt(at)
    case 'timing':timingBias='time';return showDialog('mo-time','时间线设置',timingForm(p)+'<p class="note">'+(isBaked(p)?p.kind==='fbx'?'调整帧率会保留导入时长。':'逐帧 JSON 沿用原帧数和帧率。':p.kind==='orbit'?'环绕按整圈计算时长，末帧接回起点，不重复首帧。':'时间与帧数联动。时长按首尾两个采样点的间隔计算。')+'</p>',p.kind==='json'?btn('close','完成','','primary'):promptButtons('retime','确定'),'mo-modal')
    case 'unit':return popup('mo-unit',anchor,opt('as:time','时间',unit==='time'?'check':'')+opt('as:frames','帧',unit==='frames'?'check':''))
    case 'as':unit=x;api.dockHTML();refresh();return
    case 'fps':return popup('mo-fps',anchor,sorted([8,12,24,25,30,48,50,60,p.fps]).map(n=>opt('rate:'+n,decimal(n,3)+' fps',p.fps===n?'check':'')).join(''))
    case 'rate':return retime(p.end+1,at)
    case 'end':return retime(at+1,p.fps)
    case 'retime':{
      const fps=+$('[data-input="mo:fps"]').value
      if(!validSeconds(fps))return note('时间线至少需要两个采样帧')
      return retime(+$('#moCount').value,fps)
    }
    case 'closed':case 'bob':{
     const q=checkout(a==='closed'?'切换路径闭合':'切换步行晃动');if(!q)return
     if(a==='closed')q.closed=!q.closed;else q.walk.bob=!q.walk.bob
     finish(q);return
    }
    case 'record':return record(x)
    case 'focus':return focusTrack(x)
    case 'mark':return pick(x,other,e.shiftKey||e.metaKey||e.ctrlKey,e.detail>1)
    case 'insert':return insert(x,other)
    case 'ends':return ensureEnds(x)
    case 'selectAll':selected=everything(p,x);focus=x;scene().selection={type:'key',id:p.id};updateSelection();if(ui().right==='props')api.rightHTML();return
    case 'copyKeys':return copySelection()
    case 'paste':return paste()
    case 'reverse':return moveSelection(0,true)
    case 'erase':return erase()
    case 'removeHere':return erase(new Set(expanded(p,x,p.t)))
    case 'clear':return api.confirm('清空「'+names[x]+'」轨道？','删除此轨道的可移关键帧，保留必需端点。',()=>erase(everything(p,x),'清空'+names[x]+'轨道'))
    case 'jumpKey':return jump(x,other)
    case 'goKeys':return popup('mo-goKeys',anchor,timesFor(p,x).map((t,i)=>opt('mark:'+x+':'+t,'第 '+(i+1)+' 个 · 第 '+t+' 帧',t===p.t?'check':'')).join(''))
    case 'mute':{
     const q=checkout('切换轨道');if(!q)return
     q.mute[x]=!q.mute[x];finish(q);return
    }
    case 'easeMenu':{
      const selectedEases=copyKeys(p,selected).map(k=>k.item.ease)
      return popup('mo-ease',anchor,Object.entries(eases).map(([k,label])=>opt('ease:'+k,label,selectedEases.every(x=>x===k)?'check':'')).join(''))
    }
    case 'ease':return ease(x)
    case 'pace':{
      if(p.pace===x)return
      const q=checkout('切换运动曲线');if(!q)return
      q.pace=x;selected=nz();finish(q);return
    }
    case 'firstSegment':{
      const keys=p.keys.progress,idx=selected.has(ref('progress',p.end))?keys.length-2:0
      return turn('progress',keys[idx].t)
    }
    case 'keyFromView':{
      const t=chosenTimes()[0];if(t==null)return
      const pose=copy(api.physical()),q=checkout('从当前构图更新整机');if(!q)return
      writePose(q,pose,groupsOf(q),t);q.t=t;finish(q);return
    }
    case 'frameCamera':return intoView(p)
    case 'pick':
     if(x==='free')return setAim(null)
     if(x==='legacy')return setAim({mode:'legacy',composition:'center'})
     picking=x==='off'?null:x
     if(picking)api.closeSheet()
     api.rightHTML();refresh();return
    case 'compose':return setAim({...lockAt(p),composition:x})
   }
 }
 function input(el,e){
   const [prefix,a,k]=(el.dataset.input||el.dataset.range||'').split(':')
   if(prefix!=='mo')return
   const raw=el.value,v=Number(raw),p=path()
   if(['sec','count','fps'].includes(a))return timingChange(a)
   if(e.type!=='change')return
   if(a==='kind'){
     const old=$('#moName')?.value
     const keep=old&&!(old.startsWith(pathTypes[choice]+' ')||choice==='manual'&&/^竹林推进( [0-9]+)?$/.test(old))
     choice=raw
     newPath(raw);if(keep)$('#moName').value=old;return
   }
   if(a==='shot'){
     if(raw.trim()&&Number.isFinite(v))adjust(k,v)
     el.value=decimal((api.physical()?.[k]||0)*(k==='lookAt'?100:1),3)
   }
   if(a==='keytime'&&numeric(raw))moveSelection(Math.round(v*p.fps)-chosenTimes()[0])
   if(a==='ease'){
     if(el.closest('.mo-graphpanel'))selected=new Set(chosenTimes().filter(t=>hasKey(p,'progress',t)).map(t=>ref('progress',t)))
     ease(raw)
   }
   if(a==='preset'&&Object.hasOwn(eases,raw)&&raw!==p.preset){
     const q=checkout('修改运动曲线');if(!q)return
     q.preset=raw;q.pace='preset';finish(q)
   }
   if(a==='progress'){
     const q=checkout('编辑路径进度');if(!q)return
     const key=q.keys.progress.find(q=>q.t===Number(el.dataset.at))
     if(key&&Number.isFinite(v)){key.v=clamp(v/100,0,1);authorProgress(q)}
     finish(q)
   }
   if(a==='center'&&['x','y','z'].includes(k)){
     const c=pathCenter(p)
     if(!raw.trim()||!numeric(raw)){el.value=decimal(c[k],3);return}
     if(Math.abs(c[k]-v)<.0005)return
     const q=checkout('调整环绕圆心');if(!q)return
     q.transform[k]+=v-c[k];finish(q);return
   }
   if(a==='radius'||a==='tilt')transformKey(p.id,a,v)
   if(toolState&&['eye','speed','hold'].includes(a)){
    if(!Number.isFinite(v))return
    if(a==='eye'){toolState.eye=clamp(v,.1,120);for(const pt of toolState.points)pt.y=toolState.eye}
    if(a==='speed')toolState.speed=clamp(v,.1,40)
    if(a==='hold'&&toolState.pick>=0)toolState.stops[toolState.pick]=clamp(v,0,30)
    drawAll()
   }
 }
 function atX(x){
  const r=measure();return r?clamp(Math.round((x-r.left)*path().end/r.width),0,path().end):path().t
 }
 function graphValue(y){
   const rect=$('.mo-plot')?.getBoundingClientRect()
   return rect?clamp((.94-(y-rect.top)/rect.height)/.84,0,1):0
 }
 function boxFilter(d,x,y){
   const a=Math.min(d.x,x),b=Math.max(d.x,x),c=Math.min(d.y,y),f=Math.max(d.y,y)
   const result=new Set(d.add?d.beforeSel:[])
   for(const el of all('[data-mo-mark]')){
     const r=el.getBoundingClientRect(),cx=r.left+r.width/2,cy=r.top+r.height/2
     if(cx<a-4||cx>b+4||cy<c-4||cy>f+4)continue
     const {group,t}=unref(el.dataset.moMark)
     for(const token of expanded(path(),group,t))result.add(token)
   }
   return result
 }
 function begin(e){
   const el=e.target
   if(e.button!==0||drag||!scene().movie||api.dlg?.open||!path())return
   const p=path(),ln=el.closest('.mo-grid'),handle=el.closest('[data-mo-tangent]'),key=el.closest('[data-mo-mark]'),scrub=el.closest('[data-mo-scrub]')
   if(!ln&&!scrub)return
   const shared={id:e.pointerId,x:e.clientX,y:e.clientY,elem:el,add:e.metaKey||e.ctrlKey||e.shiftKey,beforeSel:new Set(selected),moved:false,p}
   if(scrub&&!api.play&&!p.locked){
    const id=scrub.dataset.moScrub
    drag={...shared,type:'scrub',field:id,initial:api.physical()[id]||0,input:scrub.parentElement.querySelector('input'),pose:copy(api.physical())}
   }else if(key||handle){
     const group=handle?'progress':unref(key.dataset.moMark).group
     const t=handle?+handle.dataset.moTangent:unref(key.dataset.moMark).t
     drag={...shared,type:group==='progress'?'graph':'keys',group,t,tangent:!!handle,prevT:t,keys:copy(p.keys)}
   }else if(el.closest('.mo-ruler')){
     drag={...shared,type:'time'}
     el.closest('.mo-ruler').focus({preventScroll:true})
     seek(atX(e.clientX))
   }else if(el.closest('.mo-plot')){
     const t=atX(e.clientX),dist=Math.abs(graphValue(e.clientY)-paceAt(p,t))*$('.mo-plot').clientHeight*.84
     if(p.pace==='custom'&&t>0&&t<p.end&&dist<=7&&!hasKey(p,'progress',t))insert('progress',t)
     else seek(t)
     e.preventDefault();return
   }else if(el.closest('.mo-lane')&&!el.closest('button')){
    drag={...shared,type:'box'}
   }else return
   e.preventDefault()
   api.stop()
   const host=scrub||el.closest('#mo-view')
   host?.setPointerCapture?.(e.pointerId);drag.host=host
 }
 function move(e){
   if(!drag||drag.id!==e.pointerId)return
   const d=drag,p=path(),dx=e.clientX-d.x,dy=e.clientY-d.y
   if(p!==d.p)return cancelDrag()
   if(!d.moved&&Math.hypot(dx,dy)<3)return
   if(p.locked&&!['time','box'].includes(d.type))return
   d.moved=true
   if(d.type==='time')return seek(atX(e.clientX))
   if(d.type==='scrub'){
     const interval=d.field==='smooth'?.05:d.field==='lookAt'?.5:['x','y','z'].includes(d.field)?.01:.1
     const value=d.initial*(d.field==='lookAt'?100:1)+dx*(e.altKey?.1:e.shiftKey?10:1)*interval
     d.number=value;return adjust(d.field,value,false)
   }
   if(d.type==='box'){
     if(!d.box){
       d.box=document.createElement('div');d.box.className='mo-box';document.body.append(d.box)
     }
     Object.assign(d.box.style,{left:Math.min(d.x,e.clientX)+'px',top:Math.min(d.y,e.clientY)+'px',width:Math.abs(dx)+'px',height:Math.abs(dy)+'px'})
     selected=boxFilter(d,e.clientX,e.clientY);updateSelection();return
   }
   const diff=Math.round(dx/measure().width*p.end)
   let tmp={...p,keys:copy(d.keys)}
   if(d.type==='keys'){
      const base=selectedAt(p,d.beforeSel,d.group,d.t)?d.beforeSel:new Set(expanded(p,d.group,d.t))
      const result=shiftKeys(tmp,base,diff)
      d.plan=result?tmp.keys:null;d.delta=result?.dx||0;d.next=result?.next||base
      for(const mark of all('[data-mo-mark]')){
        const x=unref(mark.dataset.moMark)
        const move=expanded(p,x.group,x.t).some(g=>base.has(g))&&!fixed(p,x.group,x.t)
        mark.style.left=100*(x.t+(move?d.delta:0))/p.end+'%'
        mark.classList.toggle('chosen',move)
      }
      d.prevT=d.t+d.delta
   }else if(d.type==='graph'){
      const a=tmp.keys.progress,i=a.findIndex(x=>x.t===d.t),item=a[i]
      if(!item)return
      const rect=$('.mo-plot').getBoundingClientRect()
      if(d.tangent){
        const dist=(e.clientX-rect.left)*p.end/rect.width-d.t
        if(Math.abs(dist)>.0001)item.tangent=clamp((graphValue(e.clientY)-item.v)/dist,-1,1)
      }else if(!fixed(tmp,'progress',d.t)){
        const ratio=Math.abs(dy)/Math.max(.01,Math.abs(dx))
        if(!d.axis)d.axis=ratio<.58?'t':ratio>1.73?'v':'both'
        if(d.axis!=='v')item.t=clamp(d.t+diff,a[i-1].t+1,a[i+1].t-1)
        if(d.axis!=='t')item.v=clamp(item.v-dy/rect.height/.84,0,1)
      }else return
      authorProgress(tmp);d.plan=tmp.keys;d.prevT=item.t;d.next=new Set([ref('progress',item.t)])
      selected=d.next
      $('.mo-plot').outerHTML=graphHTML(tmp)
   }
   const label=$('#mo-hover')
   if(label){label.hidden=false;label.textContent=stamp(d.prevT,p);label.style.left=100*d.prevT/p.end+'%'}
 }
 function end(e){
   const d=drag
   if(!d||e.pointerId!==d.id)return
   drag=null;d.box?.remove()
   if(d.host?.hasPointerCapture?.(d.id))d.host.releasePointerCapture(d.id)
   if(d.p!==path())return
   const p=d.p
   if(e.type==='pointercancel'){
     selected=d.beforeSel
     if(d.type==='scrub')setDraft(d.pose)
     drawAll();return
   }
   if(d.type==='time')return
   if(d.type==='scrub'){
      if(!d.moved){d.input.focus();d.input.select()}
      else adjust(d.field,d.number,true)
      return
   }
   if(d.type==='box'){
     if(!d.moved)return seek(atX(e.clientX))
     scene().selection={type:selected.size?'key':'path',id:p.id}
     if(ui().right==='props')api.rightHTML();refresh();return
   }
   if(!d.moved){
     if(!d.tangent){
       const now=performance.now(),token=ref(d.group,d.t),repeat=lastDraw===token&&now-displaySec<375
       lastDraw=token;displaySec=now
       pick(d.group,d.t,d.add,repeat)
       if(d.group==='progress'){api.dockHTML();refresh()}
     }
     return
   }
   if(!d.plan||JSON.stringify(d.plan)===JSON.stringify(d.keys)){selected=d.beforeSel;drawAll();return}
   const q=checkout(d.type==='graph'?'编辑运动曲线':'移动关键帧')
   if(!q)return
   q.keys=d.plan;selected=d.next;q.t=clamp(d.prevT,0,q.end)
   focus=d.group;finish(q)
 }
 function cancelDrag(){if(drag)end({type:'pointercancel',pointerId:drag.id})}
 function keyShortcut(e){
   if(e.isComposing||e.keyCode===229||api.dlg?.open||!api.pop?.hidden||e.target?.matches?.('input,select,textarea,[contenteditable]'))return false
   const key=e.code,mod=e.metaKey||e.ctrlKey
   const accept=(fn,repeat=false)=>{e.preventDefault();if(!e.repeat||repeat)fn();return true}
   if(handles?.dragging){
    if(key==='Escape')return accept(()=>handles.cancel())
    return true
   }
   if(key==='Escape'){
    if(api.play)return accept(()=>api.stop())
    if(drag)return accept(cancelDrag)
    if(toolState)return accept(exitTool)
    if(transforming&&scene().movie&&(api.outside?.()||ui().layer==='plan'))return accept(()=>{transforming=false;drawAll()})
    if(picking)return accept(()=>{picking=null;api.rightHTML();refresh()})
   }
   if(toolState&&!mod&&key==='KeyK')return accept(()=>toolState.type==='capture'?captureNext():note('请先完成当前路径'))
   if(toolState?.type==='capture'&&!mod&&key==='Enter'&&!e.target.matches('button'))return accept(doneTool)
   if(!scene().movie||!path()||toolState||picking||drag)return false
   const p=path(),tl=e.target?.closest?.('#lower,.mo-inspector')
   if(e.ctrlKey&&!e.metaKey&&(!globalThis.filmWindowsUI||e.shiftKey)&&(key==='Comma'||key==='Period'))return accept(()=>seek(key==='Comma'?0:p.end))
   if(mod){
     if(key==='KeyA'&&(tl||selected.size))return accept(()=>action('mo:selectAll:master'))
     if(key==='KeyC'&&selected.size)return accept(copySelection)
     if(key==='KeyV'&&clipboard.length&&(tl||scene().selection?.type==='path'||selected.size))return accept(paste)
     return false
   }
   if(e.altKey){
     if(selected.size&&['ArrowRight','ArrowLeft'].includes(key))return accept(()=>moveSelection(key==='ArrowRight'?1:-1),true)
     return false
   }
   if(key==='Escape'&&selected.size)return accept(()=>{selected=nz();pointSel=null;scene().selection={type:'path',id:p.id};refresh();api.rightHTML();updateSelection()})
   if(key==='KeyC')return accept(()=>showMode(p.view==='outside'?'shot':'outside'))
   if(key==='KeyK')return accept(()=>api.record(e.shiftKey?'all':'diff'))
   if(key==='Space'&&!e.target.matches('button'))return accept(()=>api.togglePlay())
   if(key==='Comma'||key==='Period'){
     const dir=key==='Comma'?-1:1
     return accept(()=>e.shiftKey?jump('master',dir):seek((p.t+dir+p.end+1)%(p.end+1)),!e.shiftKey)
   }
   if(key==='Equal'||key==='Minus'||key==='Digit0'||tl&&key==='KeyF')return accept(()=>zoomAt(key==='Equal'?1:key==='Minus'?-1:0))
   if(['Delete','Backspace'].includes(key)&&selected.size)return accept(()=>erase())
   if(tl&&['Home','End'].includes(key))return accept(()=>seek(key==='Home'?0:p.end))
   return false
 }
 function update(){
   if(toolState&&scene().id!==toolState.sid)toolState=null
   if(toolState?.type==='capture'&&scene().movie){const temp=toolState;toolState=null;scene().photoPose=temp.original.photoPose;scene().last=temp.original.last}
   if(!scene().movie||!path()){picking=null;overlay();return}
   const p=sync()
   if(!drag||drag.type==='scrub'){
    const pose={...sample(p),...api.physical()},dirty=getDirty(p)
    const frame=$('#mo-frame');if(frame)frame.textContent=p.t
    for(const el of all('[data-mo-shot]')){
      if(el!==activeView()&&!el.hasAttribute('data-scrubbing')){
       const k=el.dataset.moShot;el.value=decimal(pose[k]*(k==='lookAt'?100:1),3)
      }
      el.disabled=api.play||p.locked||(['yaw','pitch'].includes(el.dataset.moShot)&&!!lockAt(p))
    }
    for(const el of all('[data-mo-record]')){
      const id=el.dataset.moRecord,fill=hasKey(p,id,p.t),pending=id==='master'?!!dirty.length:dirty.includes(id)
      el.classList.toggle('full',fill);el.classList.toggle('pending',pending)
      el.disabled=api.play||p.locked||fixed(p,id,p.t)&&fill&&!pending&&id!=='master'
    }
    for(const el of all('.mo-dirty'))el.hidden=!dirty.includes(el.closest('[data-mo-attr]').dataset.moAttr)
    if($('#writeKey')){$('#writeKey').disabled=!dirty.length||api.play||p.locked;$('#writeKey').classList.toggle('hot',dirty.length>0)}
    if($('#draft'))$('#draft').textContent=dirty.length?'待打帧':''
    if($('#mo-view')&&$('#mo-view').dataset.initialized!=='yes'){
      $('#mo-view').scrollLeft=scroll;$('#mo-view').dataset.initialized='yes'
    }
    if(api.play)reveal(p.t)
    updateSelection()
   }
   const line=$('.mo-playline');if(line)line.style.left=p.t/p.end*100+'%'
   $('.mo-ruler')?.setAttribute('aria-valuenow',p.t)
   updateBar();overlay()
 }
 function init(){
   if(initialized||noDom)return
   initialized=true
   if(api.stage?.canvas){
    handles=new MotionHandles(api,{sample,timeOf,changed:refresh,commit:commitHandles,click:(t,e={},count=1)=>{
      if(t==null)return
      if(count===2&&selectedPoints(path()).length===1){
        seek(Math.round(timeOf(path(),t)),{group:'pos',t})
        if(ui().layer==='plan')ui().layer=api.active().length?'cloud':api.model?.hasMesh?.(scene())?'geo':scene().splat?'splat':'cloud'
        if(api.outside?.())showMode('shot')
        else api.transition(sample(path()),200)
      }else if(e.shiftKey||e.metaKey||e.ctrlKey||!selected.has(ref('pos',t)))onPoint(t,e.shiftKey||e.metaKey||e.ctrlKey)
    }})
   }
   const hovered=el=>el?.closest?.('[data-mo-pointrow],[data-mo-path],[data-mo-mark],[data-mo-targetrow]')
   document.addEventListener('pointerover',e=>{
     const el=hovered(e.target),p=path()
     if(!el||el.contains(e.relatedTarget)||!p||!scene().movie)return
     const data=el.dataset,k=data.moMark&&unref(data.moMark)
     const t=data.moPointrow!=null?Number(data.moPointrow):k?.t
     const kind=data.moTargetrow!=null?'target':t==null?'path':spatialTimes(p).includes(t)?'key':'frame'
     api.stage?.hoverMotion?.({kind,pathId:data.moPath!=null?getId(data.moPath)?.id:p.id,t,frame:t==null?null:Math.round(timeOf(p,t)),index:Number(data.moTargetrow)})
   })
   document.addEventListener('pointerout',e=>{
     const el=hovered(e.target)
     if(el&&!el.contains(e.relatedTarget))api.stage?.hoverMotion?.(null)
   })
   document.addEventListener('pointerdown',begin,true)
   document.addEventListener('pointermove',move,true)
   document.addEventListener('pointerup',end,true)
   document.addEventListener('pointercancel',end,true)
   document.addEventListener('scroll',e=>{if(e.target.id==='mo-view')scroll=e.target.scrollLeft},true)
   document.addEventListener('click',e=>{
     if(e.detail&&e.target.closest?.('[data-mo-mark]')){
       e.preventDefault();e.stopImmediatePropagation()
     }
   },true)
   document.addEventListener('keydown',e=>{
     const el=e.target
     if(el.matches?.('[data-mo-shot]')&&e.key==='Escape'){
      const k=el.dataset.moShot
      el.value=decimal(api.physical()[k]*(k==='lookAt'?100:1),3)
      el.blur();e.preventDefault();e.stopImmediatePropagation()
     }
   },true)
   window.addEventListener('blur',cancelDrag)
 }
 function resetTransient(){
   orbitPick=null
   handles?.cancel()
   if(toolState?.type==='capture'&&toolState.sid===scene().id)restoreCapture(toolState)
   drag?.box?.remove()
   if(drag?.host?.hasPointerCapture?.(drag.id))drag.host.releasePointerCapture(drag.id)
   drag=null;toolState=null;picking=null;transforming=false;selected=nz();focus='master';pointSel=null
   repeatKey=null;clipboard=[];lastDraw='';lastObj=null;wasPage=''
   zoom=1;scroll=0;graph=false;open=true;lastDraw='';displaySec=0;covTag='';covSeq=null
   if(!noDom)$('#mo-overlay')?.remove()
 }
 return {init,resetTransient,display,selectAuthoredPoint,pickedPoint,timeOf,selectHit,beginPoint,get visualState(){return visualState()},constrain,hasMotion,canEditPath,bar,body,left,inspector,update,newPath,record,seek,auto,ready,sample,fork,overlay,exportPath,importPath,input,action,context,keyboard:keyShortcut,pointer,
    get selection(){return [...selected].map(unref)},get drawing(){return !!toolState},get busy(){return !!(drag||picking||toolState||handles?.dragging)}}
}
