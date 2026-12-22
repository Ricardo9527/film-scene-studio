// The visible paths and their hit regions are drawn by the existing Viewfinder
// tool. Temporary Three groups never become part of a render or scene archive.
import {Group,Vector3,Box3} from '@film/vendor/three.module.js'
import {ProjectedFrameGizmo} from './frustum-native.js'
import {basis} from '@film/frame-transform.js'
import {angles,qOf,location,put,delta} from './core.js'
import {getPose,localPose,lockAt,motionOrigin,procedural,readyPath,spatialTimes,
  touch,tracks,transformPreview,worldKeyPose} from './motion-path.js'

const pointFields=['x','y','z','yaw','pitch','roll']
const vec=v=>new Vector3(...location(v))
const key=(p,k,t)=>p.keys[k]?.find(row=>row.t===t)
const strongLock=(p,t)=>pointFields.some(k=>key(p,k,t)?.locked===true)||
  p.sceneLockedKeys?.some(x=>x===t||x===key(p,'x',t)?.id)
const frozen=p=>p.locked||p.sceneParentLocked
const axisLock=(p,t)=>!!(p.mute.aim||p.mute.roll||lockAt(p,t))
const close=(a,b)=>Math.abs(a-b)<1e-10
const sameTimes=(a,b)=>a?.length===b.length&&b.every((t,i)=>t===a[i])
const sameView=(a,b)=>a&&a.scene===b.scene&&a.source===b.source&&a.whole===b.whole&&
  sameTimes(a.times,b.times)&&a.revision===b.revision&&a.anchor===b.anchor

// t is an authored position-key frame, never a row number or a rounded
// playback time. An eased, held or closed trajectory can visit it at a
// different time, or skip it entirely. Preserve its exact spatial control.
export function motionPointPose(p,t,sample=getPose,timeOf){
  const at=timeOf?.(p,t)??t
  const pose=sample(p,at)
  if(procedural(p)||!key(p,'x',t))return pose
  const local=localPose(p,pose,t)
  for(const k of tracks.pos)local[k]=key(p,k,t)?.v??local[k]
  // Independent rotation tracks stay timed independently. Explicit keys
  // are the source of truth at this handle; otherwise use the sampled pose.
  if(!axisLock(p,t)){
    for(const k of ['yaw','pitch','roll'])local[k]=key(p,k,t)?.v??local[k]
  }
  return worldKeyPose(p,local)
}

function canEdit(p,whole,times){
 if(!p||p.hidden||frozen(p))return false
 if(whole)return !p.sceneLockedKeys?.length&&!Object.values(p.keys).some(rows=>rows.some(row=>row.locked))
 return !procedural(p)&&!p.mute.pos&&times.length>0&&times.every(t=>{
  const k=key(p,'x',t)
  return k&&!k.hidden&&!strongLock(p,t)
 })
}

function centerFor(p,sample,timeOf,anchor){
 if(anchor==='origin'||p.kind==='orbit')return null
 const box=new Box3()
 if(procedural(p)){
   for(let i=0;i<=p.end;i++)box.expandByPoint(vec(sample(p,i)))
 }else{
   for(const t of spatialTimes(p))box.expandByPoint(vec(motionPointPose(p,t,sample,timeOf)))
 }
 if(box.isEmpty())return null
 const center=box.getCenter(new Vector3())
 if(anchor==='bottom')center.y=box.min.y
 return center
}
function localCenter(group,point){
 return point.clone().sub(group.position).applyQuaternion(group.quaternion.clone().invert()).divide(group.scale)
}
function handleRecords(state,sample,timeOf){
 const {source:p,whole,anchor,times}=state
 if(whole){
  const group=new Group(),r=p.transform
  group.position.copy(motionOrigin(p)).add(vec(r))
  group.quaternion.copy(qOf(r))
  group.scale.set(r.sx,r.sy,r.sz)
  const center=centerFor(p,sample,timeOf,anchor)
  return [{index:0,group,center:center?localCenter(group,center):new Vector3()}]
 }
 const items=times.map((t,index)=>{
   const pose=motionPointPose(p,t,sample,timeOf)
   const group=new Group()
   group.position.fromArray(location(pose))
   group.quaternion.copy(qOf(pose))
   return {index,t,pose,group,center:new Vector3()}
 })
 if(anchor==='bottom'){
   const box=new Box3().setFromPoints(items.map(a=>a.group.position))
   const pivot=box.getCenter(new Vector3());pivot.y=box.min.y
   for(const {group,center} of items)center.copy(localCenter(group,pivot))
 }
 return items
}
export function motionHandleItems(p,{whole=false,times=[],anchor='origin',sample=getPose,timeOf}={}){
 if(!p)return []
 const visible=Array.from(new Set(times)).filter(Number.isFinite)
 if(!canEdit(readyPath(p),whole,visible))return []
 return handleRecords({source:p,whole,times:visible,anchor},sample,timeOf)
}

function parentPreview(p,item){
 const g=item.group
 const off=g.position.clone().sub(motionOrigin(p))
 const out={...p.transform,x:off.x,y:off.y,z:off.z,sx:g.scale.x,sy:g.scale.y,sz:g.scale.z}
 // Translating or scaling must not rewrite a previously authored rotation
 // through a different Euler representation, especially at a pole.
 if(1-Math.abs(g.quaternion.dot(qOf(p.transform)))>1e-14){
   const a=angles(g.quaternion)
   for(const k of ['yaw','pitch','roll'])out[k]=p.transform[k]+delta(p.transform[k],a[k])
 }
 if(!Object.values(out).every(Number.isFinite)||!(out.sx>0&&out.sy>0&&out.sz>0))return null
 if(Object.keys(out).every(k=>close(out[k],p.transform[k])))return null
 return transformPreview(p,out)
}
function pointPreview(p,items){
 // Only copy arrays in the edited channels. Advanced lens profiles, progress,
 // key labels, interpolation and the time cursor survive the transaction.
 const draft={...p,keys:{...p.keys},draft:null}
 let changed=false
 function write(values,fields,t){
   for(const k of fields)if(draft.keys[k]===p.keys[k])draft.keys[k]=p.keys[k].map(row=>({...row}))
   put(draft,values,fields,t);changed=true
 }
 for(const {group:g,t,pose} of items){
   const move=g.position.distanceToSquared(vec(pose))>1e-22
   const rotate=1-Math.abs(g.quaternion.dot(qOf(pose)))>1e-14
   if(!move&&!rotate)continue
   if(rotate&&axisLock(p,t))return null
   const world={...pose,x:g.position.x,y:g.position.y,z:g.position.z,...angles(g.quaternion)}
   const local=localPose(p,world,t)
   if(!pointFields.every(k=>Number.isFinite(local[k])))return null
   if(move)write(local,tracks.pos,t)
   if(rotate){
     const before=localPose(p,pose,t)
     for(const k of ['yaw','roll']){
       const initial=key(p,k,t)?.v??before[k]
       local[k]=initial+delta(initial,local[k])
     }
     if(!close(delta(before.yaw,local.yaw),0)||!close(before.pitch,local.pitch))write(local,tracks.aim,t)
     if(!close(delta(before.roll,local.roll),0))write(local,tracks.roll,t)
   }
 }
 if(!changed)return null
 touch(draft)
 return draft
}
// Apply to the result of checkout, which may already be a new version.
// Never copy the original id, submission, take list, name, or saved view.
export function applyHandleDraft(target,draft){
 if(!target||!draft||frozen(target))return false
 target.transform={...draft.transform}
 if(target.keys!==draft.keys)target.keys=structuredClone(draft.keys)
 target.draft=null
 touch(target)
 return true
}

// A spatial marker is another hit target for its own free-translation handle.
// Keep the pointer's offset from the camera (e.g. pressing on a frustum edge)
// rather than jumping the point to the ray at its centre.
class PathGizmo extends ProjectedFrameGizmo{
 beginDrag(handle,ray,e){
  const drag=super.beginDrag(handle,ray,e)
  const grid=this.grid
  if(!drag||!['axis','plane','free'].includes(handle.mode)||!grid)return drag
  const {frame}=drag
  const local=grid.alignment==='local'
  // For the usual relative grid the native manipulator already snaps in
  // the frame's axes and interpolates the last few pixels of each step.
  if(!grid.absolute&&grid.alignment!=='parent'&&local===!!frame.objectSpace)return drag
  const origin=!grid.absolute?frame.pivot:grid.parent?.position||new Vector3()
  const orient=local?frame.orientation:grid.parent?.quaternion
  const inverse=orient?.clone().invert()
  const move=drag.update.bind(drag),options=this.options
  drag.update=(ray,shift,now=performance.now())=>{
   if(!options.moveSnap)return move(ray,shift,now)
   const previous=drag.offset.clone(),target=drag.targetOffset.clone(),ease=drag.ease
   drag.ease=null
   // Let the original ray and plane solver perform all 3D constraints.
   // Only the quantization frame differs when the grid has its own origin.
   options.moveSnap=false
   try{move(ray,shift,now)}finally{options.moveSnap=true}
   const v=drag.targetOffset,step=options.moveStep
   const originDelta=frame.pivot.clone().sub(origin)
   if(inverse){originDelta.applyQuaternion(inverse);v.applyQuaternion(inverse)}
   for(const k of ['x','y','z']){
    if(Math.abs(v[k])>1e-12)v[k]=Math.round((v[k]+originDelta[k])/step)*step-originDelta[k]
   }
   if(orient)v.applyQuaternion(orient)
   if(handle.mode==='axis')v.projectOnVector(frame.directions[handle.i])
   if(handle.mode==='plane')v.projectOnPlane(frame.directions[handle.i])
   drag.ease=v.distanceToSquared(target)<1e-20?ease:{start:now,delta:previous.sub(v)}
   if(drag.ease)drag.advance(now)
   else drag.applyEndpoint()
  }
  return drag
 }
 beginPoint(e){
  if(this.layer.hidden||!this.items?.length||!this.paths.length||this.drag)return false
  const start=this.point(e),handle={mode:'free',i:0,name:'free0'}
  const drag=this.beginDrag(handle,this.rayAt(start).ray,e)
  if(!drag)return false
  this.drag=Object.assign(drag,{id:e.pointerId,start})
  this.canvas.style.cursor='grabbing'
  this.render()
  return true
 }
 shift(held){
  if(!this.drag?.point)return
  if(['free','plane','axis'].includes(this.drag.handle.mode)){
   const enabled=this.gridSnap!==!!held
   if(this.options.moveSnap!==enabled)this.drag.ease=null
   this.options.moveSnap=enabled
  }
  super.shift(held)
 }
}

export class MotionHandles{
 constructor(api,callbacks={}){
  this.api=api
  this.callbacks=callbacks
  this.references={assets:[]}
  this.cleanup=[]
  const stage=api.stage
  if(!stage?.canvas||typeof document==='undefined')return
  const gizmo=this.gizmo=new PathGizmo(stage.canvas,stage.viewCamera,this.references,
   ()=>this.feedback(),()=>{this.pending=this.buildDraft()},()=>this.schedule())
  gizmo.layer.id='motionGizmo'
  gizmo.layer.style.cssText='position:absolute;inset:0;width:100%;height:100%;transform:none;pointer-events:none;z-index:3'
  gizmo.layer.hidden=true
  gizmo.projectWorld=p=>stage.project(p)
  gizmo.rayAt=p=>stage.pick(p.x,p.y)
  this.bind()
 }
 get dragging(){return !!this.gizmo?.drag}
 display(p){return p&&this.draft&&this.valid()&&p===this.state.source?this.draft:p}
 valid(){
  const state=this.state
  return !!state&&!this.api.spaceHeld&&state.scene===this.api.S&&this.api.S.movie!==false&&
    (!this.api.path||this.api.path()===state.source)&&
    state.source.moRevision===state.revision&&canEdit(state.source,state.whole,state.times)
 }
 changed(){
  if(this.callbacks.changed)this.callbacks.changed()
  else this.api.redraw?.()
 }
 buildDraft(){
  if(!this.valid())return null
  const {source,whole}=this.state
  return whole?parentPreview(source,this.references.assets[0]):pointPreview(source,this.references.assets)
 }
 feedback(){
  if(this.finishing)return
  if(this.dragging)this.draft=this.buildDraft()
  this.gizmo.render()
  this.changed()
 }
 schedule(){
  if(this.raf||typeof requestAnimationFrame!=='function')return
  this.raf=requestAnimationFrame(now=>{
   this.raf=0
   const g=this.gizmo
   if(!g?.drag&&!g?.settling)return
   if(!this.valid()){this.cancel();return}
   g.advance(now)
   if(!g.drag&&!g.settling&&this.state)this.rebase()
   this.feedback()
  })
 }
 rebase(){
  this.references.assets=handleRecords(this.state,this.callbacks.sample||getPose,this.callbacks.timeOf)
  this.gizmo.ids=this.references.assets.map(a=>a.index)
 }
 update(p,options={}){
  const g=this.gizmo
  if(!g||this.finishing)return
  const {S:scene,U,stage}=this.api
  const times=Array.from(new Set(options.times||[])).filter(Number.isFinite)
  const whole=!!options.whole
  const active=!this.api.play&&!!p&&options.enabled!==false&&scene?.movie!==false&&stage.viewCamera&&
    stage.canvas.clientWidth>0&&stage.canvas.clientHeight>0&&typeof stage.project==='function'&&typeof stage.pick==='function'&&
    !this.api.viewer?.opened&&!this.api.pipeline?.editingRegion&&!this.api.model?.controls?.armed&&canEdit(readyPath(p),whole,times)
  if(!active){this.clear();return}
  const t=U?.modelTools||{}
  const next={source:p,scene,revision:p.moRevision,whole,times,anchor:t.anchor||'origin'}
  if(!sameView(this.state,next)){
   if(g.drag)this.finish(false)
   if(g.settling&&(this.state?.source!==p||this.state?.whole!==whole||!sameTimes(this.state?.times,times)||this.state.anchor!==next.anchor)){
    g.settling=null;this.unschedule()
   }
   this.state=next
   g.hover=null
   if(!g.settling)this.rebase()
  }
  g.camera=stage.viewCamera
  if(!g.drag){
   g.parentMode=whole;g.gridSnap=!!t.snap
   g.grid={absolute:t.gridRef==='absolute',alignment:t.alignment||'world',
    parent:t.alignment==='parent'&&!whole?{position:motionOrigin(p).add(vec(p.transform)),quaternion:qOf(p.transform)}:null}
   g.tool=!whole&&times.some(frame=>axisLock(p,frame))?'move':null
   g.options={frustums:true,gizmoScale:U?.gizmoScale||1,objectSpace:t.space==='local',
     centerPivot:next.anchor!=='origin',moveSnap:!!t.snap,
     moveStep:this.api.model?.controls?.step?.()||t.step||.5,rotationSnap:!!t.rotationSnap}
  }
  // Parallel rays share one view vector. Looking back from an off-centre
  // pivot to camera.position would tip the translation plane on a blueprint.
  if(g.camera.isOrthographicCamera){
   const cam=g.camera
   const {pivot}=basis(this.references.assets,g.options,cam.position)
   g.camera={isOrthographicCamera:true,matrixWorldInverse:cam.matrixWorldInverse,
    projectionMatrix:cam.projectionMatrix,near:cam.near,far:cam.far,
    position:pivot.sub(cam.getWorldDirection(new Vector3()))}
  }
  g.setVisible(true);g.render()
 }
 clear(){
  const g=this.gizmo
  if(!g)return
  if(g.drag)this.finish(false)
  if(g.settling){g.settling=null;this.unschedule()}
  this.state=null;this.draft=null;this.pending=null;this.lastClick=null
  g.hover=null;g.setVisible(false);g.ids=[];g.items=[];this.references.assets=[]
 }
 unschedule(){
  if(this.raf){cancelAnimationFrame(this.raf);this.raf=0}
 }
 cancel(){
  const wasActive=this.dragging||!!this.gizmo?.settling
  this.clear()
  if(wasActive)this.changed()
 }
 finish(save,e){
  const g=this.gizmo,d=g?.drag
  if(!d||this.finishing)return
  const state=this.state
  const ok=!!save&&this.valid()
  const tap=ok&&d.handle.mode==='free'&&!d.point
  this.finishing=true
  this.pending=null
  try{g.finish(ok)}finally{this.finishing=false;this.draft=null}
  const result=this.pending;this.pending=null
  if(!g.settling)this.unschedule()
  if(result){
   this.lastClick=null
   const what={rotate:'旋转',scale:'缩放'}[d.handle.mode]||'移动'
   const which=state.whole?'整条运镜路径':state.times.length>1?'所选路径点':'路径点'
   this.callbacks.commit?.(state.source,result,what+which)
   if(g.settling&&this.state===state&&this.api.path?.()===state.source)state.revision=state.source.moRevision
  }else if(tap&&e){
   const t=state.whole?null:state.times.at(-1),old=this.lastClick,now=performance.now()
   const twice=old&&old.path===state.source&&old.t===t&&now-old.at<400&&Math.hypot(e.clientX-old.x,e.clientY-old.y)<=4
   this.lastClick=twice?null:{at:now,path:state.source,t,x:e.clientX,y:e.clientY}
   this.callbacks.click?.(t,e,twice?2:1)
  }else this.lastClick=null
  if(save)this.changed()
 }
 capture(e){
  const {api}=this
  e.preventDefault();e.stopImmediatePropagation?.()
  api.stop?.();api.rig?.stop?.();api.stage.hoverCamera?.(null)
  api.$?.('#stage')?.focus?.({preventScroll:true})
  api.stage.canvas.setPointerCapture?.(e.pointerId)
 }
 beginPoint(p,t,e,{times=[t]}={}){
  const g=this.gizmo
  if(!g||g.drag||!p||!e||this.api.play||this.api.spaceHeld||e.button!==0||e.altKey||!times.includes(t)||this.api.dlg?.open||this.api.viewer?.opened)return false
  this.update(p,{whole:false,times:[...times.filter(v=>v!==t),t]})
  if(!this.valid())return false
  if(g.settling){g.completePreview();this.rebase();g.render()}
  if(!g.beginPoint(e))return false
  this.capture(e)
  return true
 }
 bind(){
  const {api,gizmo:g}=this,stage=api.stage
  const on=(host,name,fn)=>{
   if(!host?.addEventListener)return
   host.addEventListener(name,fn,{capture:true,passive:false})
   this.cleanup.push(()=>host.removeEventListener(name,fn,true))
  }
  const take=e=>{e.preventDefault();e.stopImmediatePropagation()}
  const eligible=e=>!api.play&&!g.layer.hidden&&!e.defaultPrevented&&this.valid()&&
   !api.dlg?.open&&!api.menu&&!api.drag&&!api.viewer?.opened&&!api.pipeline?.editingRegion&&!api.model?.controls?.armed&&
   e.target.closest?.('#view')&&!e.target.closest('button:not([data-mo-point]),input,select,textarea,[role="slider"]')
  on(window,'pointerdown',e=>{
    if(e.button!==0||g.drag||api.spaceHeld||!eligible(e))return
    if(g.settling){g.completePreview();this.rebase();g.render()}
    if(e.altKey&&g.hit(g.point(e))?.mode!=='scale')return
    if(!g.begin(e))return
    this.capture(e)
  })
  on(window,'pointermove',e=>{
    if(g.drag?.id===e.pointerId){
     take(e)
     if(!this.valid()){this.cancel();return}
     g.move(e);return
    }
    if(!g.drag&&!g.layer.hidden){
     if(eligible(e)&&!e.buttons)g.highlight(e)
     else if(g.hover)g.highlight(null)
    }
  })
  on(stage.view,'pointerleave',()=>{if(!g.drag&&g.hover)g.highlight(null)})
  for(const type of ['pointerup','pointercancel','lostpointercapture'])on(window,type,e=>{
   if(g.drag?.id!==e.pointerId)return
   take(e)
   const save=type==='pointerup'&&this.valid()
   if(save)g.move(e)
   this.finish(save,e)
   if(!save)this.changed()
  })
  const interrupt=()=>{if(g.drag||g.settling)this.cancel()}
  on(window,'blur',interrupt)
  on(document,'visibilitychange',()=>{if(document.hidden)interrupt()})
  for(const type of ['keydown','keyup'])on(window,type,e=>{
   if(!g.drag)return
   take(e)
   if(e.code==='Escape'||e.code==='Space'){this.cancel();return}
   if(g.drag.handle.mode==='scale'&&/^(Alt|Meta|Control)/.test(e.code)){
    g.drag.handle.singleAxis=e.altKey||e.metaKey||e.ctrlKey
    g.shift(e.shiftKey)
   }else if(e.code==='ShiftLeft'||e.code==='ShiftRight')g.shift(e.shiftKey)
  })
  on(stage.view,'wheel',e=>{if(g.drag)take(e)})
 }
 dispose(){
  this.clear();this.unschedule()
  this.cleanup.forEach(remove=>remove())
  this.cleanup=[]
  this.gizmo?.layer.remove()
  this.gizmo=null
 }
}
