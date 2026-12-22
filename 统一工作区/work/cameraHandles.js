import * as T from '@film/vendor/three.module.js'
import {centroid,basis} from '@film/frame-transform.js'
import {ProjectedFrameGizmo} from './frustum-native.js'
import {angles,location,qOf} from './core.js'

const cameraList=value=>Array.isArray(value)?value:value?[value]:[]
const valid=(api,c)=>!!c&&api.cam(c.id)===c&&!c.locked&&api.allowed(c)
const scales=new WeakMap()
function localCentre(api,c){
 const f=api.frameFor(c)
 if(!f?.d)return null
 const data=f._samples||f.d
 let v=scales.get(data)
 if(v===undefined){
   v=centroid(data,f.K)
   if(v&&!f._samples&&c.scale)v.divideScalar(c.scale)
   scales.set(data,v)
 }
 return v
}
function updatePose(item,api,centre,preview=false){
 const {camera:c,group:g}=item
 const pose=preview&&api.stage.scalePreview?.get(c)||c.pose
 g.position.fromArray(location(pose))
 g.quaternion.copy(qOf(pose))
 g.scale.setScalar(pose.previewScale??c.scale??1)
 item.center=centre?localCentre(api,c):null
 return item
}
export function canScaleReferences(api,cameras){
 const cs=cameraList(cameras)
 return !!cs.length&&cs.every(c=>valid(api,c)&&c.asset&&api.frameFor(c)?.d?.length)
}
function writeTransforms(api,items,label){
 if(!items.length||items.some(({camera,position,scale})=>!valid(api,camera)||!position.every(Number.isFinite)||
    scale!=null&&(!(scale>0)||!Number.isFinite(scale)||!Number.isFinite(camera.pose.depth*scale/(camera.scale||1)))))return false
 api.remember(label)
 for(const {camera:c,position:[x,y,z],quaternion,scale} of items){
   Object.assign(c.pose,{x,y,z})
   if(quaternion)Object.assign(c.pose,angles(new T.Quaternion().fromArray(quaternion).normalize()))
   if(scale!=null){
     c.pose.depth*=scale/(c.scale||1)
     c.scale=scale
   }
   if(!c.asset)api.thumbs.delete(c.identity)
 }
 api.changes.finish()
 api.refreshScene()
 return true
}
export function scaledTransforms(api,cameras,targetScale){
 const cs=cameraList(cameras)
 if(!canScaleReferences(api,cs)||!Number.isFinite(targetScale)||!(targetScale>0))return false
 const factor=targetScale/(cs.at(-1).scale||1)
 if(Math.abs(factor-1)<1e-12)return []
 const centerPivot=api.U.modelTools?.anchor==='center'
 const items=cs.map(camera=>updatePose({camera,group:new T.Group()},api,centerPivot))
 const {pivot}=basis(items,{centerPivot},api.rig.camera.position)
 return items.map(({camera:c,group})=>({
   camera:c,position:group.position.sub(pivot).multiplyScalar(factor).add(pivot).toArray(),scale:group.scale.x*factor
 }))
}
export function scaleReferences(api,cameras,targetScale){
 const items=scaledTransforms(api,cameras,targetScale)
 return !!items&&(items.length===0||writeTransforms(api,items,'等比缩放空间参考'))
}
// Native group handles can also perform single-axis scaling. References are
// calibrated RGBD captures, so only a common positive multiplier is valid.
const uniformEvent=e=>({clientX:e.clientX,clientY:e.clientY,pointerId:e.pointerId,shiftKey:e.shiftKey})

// A handle edits an isolated copy of each transform until pointerup. This
// prevents previews from leaking into a queued capture, export or undo step.
export class CameraHandles{
 constructor(stage,api){
   this.stage=stage;this.api=api
   this.references={assets:[]}
   const g=this.gizmo=new ProjectedFrameGizmo(stage.canvas,stage.viewCamera,this.references,
     ()=>{this.feedback();stage.refresh()},changes=>this.commit(changes),()=>stage.refresh())
   g.layer.id='camGizmo'
   g.layer.style.cssText='position:absolute;inset:0;width:100%;height:100%;transform:none;pointer-events:none;z-index:3'
   g.layer.hidden=true
   g.projectWorld=p=>stage.project(p)
   g.rayAt=p=>stage.pick(p.x,p.y)
   this.bind()
 }
 get dragging(){return !!this.gizmo.drag}
 shownPose(camera){
   const g=this.gizmo
   if(!g.drag&&!g.settling)return camera.pose
   const found=this.references.assets.find(a=>a.camera===camera)
   if(!found)return camera.pose
   const {position:p,quaternion:q}=found.group
   return {...camera.pose,x:p.x,y:p.y,z:p.z,...angles(q),previewScale:found.group.scale.x}
 }
 feedback(){
   const {api,references}=this
   if(!references.assets.length||api.S!==this.owner)return
   const camera=references.assets.at(-1).camera
   if(api.eye()!==camera)return
   const pose=this.shownPose(camera)
   const scale=api.$('[data-input="st:pose:scale"]')
   if(scale&&scale!==document.activeElement)scale.value=api.short(pose.previewScale??camera.scale??1,4)
   if(references.assets.length!==1)return
   for(const field of ['x','y','z','yaw','pitch','roll']){
     const el=api.$('[data-input="st:pose:'+field+'"]')
     if(el&&el!==document.activeElement)el.value=api.short(pose[field],4)
   }
 }
 commit(changes){
   const {api}=this
   if(api.S!==this.owner||!changes.length)return
   const records=this.references.assets
   if(!records.every(a=>valid(api,a.camera)))return
   const isScale=changes.some(({index})=>Math.abs(records[index].group.scale.x-(records[index].camera.scale||1))>1e-12)
   if(isScale&&!canScaleReferences(api,records.map(a=>a.camera)))return
   const items=changes.map(({index,position,quaternion})=>{
     const {camera,group}=records[index]
     return {camera,position,quaternion:isScale?null:quaternion,scale:isScale?group.scale.x:null}
   })
   writeTransforms(api,items,isScale?'等比缩放空间参考':items.length===1?'校正机位':'校正所选机位')
 }
 step(now=performance.now()){
   this.gizmo.advance(now)
 }
 update(cameras){
   const {api,stage,gizmo:g,references}=this
   const cs=cameraList(cameras)
   const active=api.stage.gpu&&api.U.showCams&&!api.pipeline?.editingRegion&&!api.S.movie&&!api.viewer?.opened&&
     cs.length>0&&cs.every(c=>valid(api,c))
   if(!active){
     if(g.drag||g.settling)g.finish(false)
     g.setVisible(false);g.ids=[];references.assets=[];this.owner=null
     return
   }
   if(this.owner!==api.S||references.assets.length!==cs.length||references.assets.some((a,i)=>a.camera!==cs[i])){
     if(g.drag||g.settling)g.finish(false)
     this.owner=api.S;g.hover=null
     references.assets=cs.map((camera,index)=>({index,camera,group:new T.Group()}))
     g.ids=cs.map((_,i)=>i)
   }
   const t=api.U.modelTools
   g.camera=stage.viewCamera
   if(!g.drag)g.parentMode=canScaleReferences(api,cs)
   if(!g.drag)g.options={frustums:true,gizmoScale:api.U.gizmoScale||1,objectSpace:t?.space==='local',
     centerPivot:t?.anchor==='center',moveSnap:!!t?.snap,moveStep:api.model.controls?.step?.()||t?.step||.5}
   if(!g.drag&&!g.settling)for(const a of references.assets)updatePose(a,api,g.options.centerPivot,true)
   g.setVisible(true);g.render(stage)
 }
 bind(){
   const {api,stage,gizmo:g}=this
   const eligible=e=>!g.layer.hidden&&!api.dlg.open&&!api.menu&&!api.play&&!api.drag&&!api.spaceHeld&&!api.viewer?.opened&&
     !api.model.controls?.armed&&e.target.closest?.('#view')&&!e.target.closest('button,input,select,textarea,[role="slider"]')
   const take=e=>{e.preventDefault();e.stopImmediatePropagation()}
   document.addEventListener('pointerdown',e=>{
     if(!eligible(e)||e.button!==0||e.altKey||e.defaultPrevented||g.drag)return
     g.completePreview()
     if(!g.begin(uniformEvent(e)))return
     take(e);api.stop();api.rig.stop();stage.hoverCamera(null)
     api.$('#stage').focus({preventScroll:true})
     stage.canvas.setPointerCapture?.(e.pointerId)
   },true)
   document.addEventListener('pointermove',e=>{
     if(g.drag?.id===e.pointerId){take(e);g.move(uniformEvent(e));return}
     if(!g.drag&&!g.layer.hidden){
       if(eligible(e)&&!e.buttons)g.highlight(e)
       else if(g.hover)g.highlight(null)
     }
   },true)
   stage.view.addEventListener('pointerleave',()=>{if(!g.drag&&g.hover)g.highlight(null)})
   for(const type of ['pointerup','pointercancel','lostpointercapture'])document.addEventListener(type,e=>{
     if(g.drag?.id!==e.pointerId)return
     take(e)
     if(type==='pointerup')g.move(uniformEvent(e))
     g.finish(type==='pointerup')
   },true)
   window.addEventListener('blur',()=>{if(g.drag)g.finish(false)})
   for(const type of ['keydown','keyup'])document.addEventListener(type,e=>{
     if(!g.drag)return
     take(e)
     if(e.code==='Escape')g.finish(false)
     else if(e.code==='ShiftLeft'||e.code==='ShiftRight')g.shift(e.shiftKey)
   },true)
   stage.view.addEventListener('wheel',e=>{if(g.drag)take(e)},{capture:true,passive:false})
 }
}
