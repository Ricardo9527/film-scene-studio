import {SplatRegionGizmo} from './region-native.js'
import {normalizedWheelDelta} from '@film/film-space-navigation.js'
import {clamp,lensMM} from './core.js'

// During region editing the WebGL canvas is below a modal dialog. Its
// projected overlay stays there as well, so neither is resized or copied.
// A transparent input surface inside the dialog tracks the same rectangle.
export class RegionHandles {
 constructor(api,{commit,feedback}){
   this.api=api;this.commit=commit;this.feedback=feedback
   this.active=false;this.gizmo=null;this.saved=null;this.raf=0
 }
 get preview(){
   if(!this.active)return null
   const g=this.gizmo
   return g?.editingVisible&&(g.dragging||g.settling)?g.value():this.value
 }
 create(){
   const {api}=this,{stage}=api
   if(!stage.canvas)return
   const g=this.gizmo=new SplatRegionGizmo(stage.canvas,stage.viewCamera,()=>{
     if(this.active){this.feedback(g.value());api.redraw()}
   },()=>this.schedule(),e=>{
     if(this.active&&e.splatRegionCommit)this.commit(e.splatRegionCommit)
   })
   g.projectWorld=p=>api.toScreen(p)
   g.rayAt=p=>stage.pick(p.x,p.y)
   g.layer.id='regionGizmo'
   g.layer.style.cssText='position:absolute;inset:0;width:100%;height:100%;transform:none;pointer-events:none;z-index:6'
 }
 schedule(){
   if(this.raf||!this.active)return
   this.raf=requestAnimationFrame(now=>{
     this.raf=0
     if(!this.active)return
     this.gizmo.advance(now)
     this.feedback(this.gizmo.value())
     this.api.redraw()
   })
 }
 set(value){
   this.value=value
   if(!this.active)return
   this.gizmo?.setRegion(value,true)
   this.api.redraw()
 }
 mount(value){
   const {api}=this,{dlg,rig,U}=api
   if(!this.gizmo)this.create()
   if(!this.saved){
     this.saved={layer:U.layer,isoHeight:U.isoHeight,pose:rig.pose?.(),focal:rig.focal,project:api.project?.id,scene:api.S.id}
     U.layer='cloud';api.showModes?.()
   }
   this.stopDrag(false)
   this.active=true
   this.session?.abort()
   this.session=new AbortController()
   const options={signal:this.session.signal}
   const inspector=document.createElement('div');inspector.className='regionInspector'
   const prior=dlg.querySelector('.regionInspector')
   const content=prior||dlg
   if(prior)prior.remove()
   const surface=this.surface=document.createElement('div')
   surface.className='regionSurface';surface.tabIndex=-1
   surface.setAttribute('aria-label','重点区域手柄，拖动轴、面或角调整范围')
   const focused=document.activeElement
   inspector.append(...content.children)
   dlg.replaceChildren(surface,inspector)
   if(focused&&inspector.contains(focused))focused.focus({preventScroll:true})
   dlg.addEventListener('click',e=>{if(e.target===dlg)api.closeDialog()},options)
   const g=this.gizmo
   if(!g){this.value=value;return}
   g.setAvailable(true)
   this.set(value)
   const take=e=>{e.preventDefault();e.stopImmediatePropagation()}
   document.addEventListener('pointerdown',e=>{
     if(g.dragging||this.nav)take(e)
   },{...options,capture:true})
   surface.addEventListener('pointerdown',e=>{
     if(g.dragging||this.nav||!this.active)return
     take(e);surface.focus({preventScroll:true})
     rig.stop?.()
     // Match the workspace's orbit, look and pan gestures off the gizmo.
     if(e.button!==0||!g.begin(e)){
       this.nav={id:e.pointerId,x:e.clientX,y:e.clientY,mode:e.button===2?'pan':e.button===1||e.altKey?'look':'orbit',pose:rig.pose?.()}
       if(this.nav.mode==='orbit')rig.setOrbitPivot?.(g.group.position)
     }
     surface.setPointerCapture?.(e.pointerId)
     surface.style.cursor='grabbing'
   },options)
   surface.addEventListener('pointermove',e=>{
     if(g.dragging){take(e);g.move(e);return}
     const n=this.nav
     if(n){
       if(n.id!==e.pointerId)return
       take(e)
       const f=e.shiftKey?.2:1,dx=(e.clientX-n.x)*f,dy=(e.clientY-n.y)*f
       n.x=e.clientX;n.y=e.clientY
       if(n.mode==='pan')rig.pan?.(dx,dy,api.stage.gh)
       else if(n.mode==='look')rig.look?.(dx,dy)
       else rig.orbit?.(dx,dy)
       api.redraw();return
     }
     if(!e.buttons)surface.style.cursor=g.highlight(e)?'grab':'default'
   },options)
   surface.addEventListener('pointerleave',()=>{if(!g.dragging)g.highlight(null)},options)
   for(const type of ['pointerup','pointercancel','lostpointercapture'])surface.addEventListener(type,e=>{
     if((g.dragging||this.nav)?.id!==e.pointerId)return
     take(e)
     if(type==='pointerup'&&g.dragging)g.move(e)
     this.stopDrag(type==='pointerup')
   },options)
   surface.addEventListener('wheel',e=>{
     take(e)
     if(g.dragging||this.nav)return
     const d=normalizedWheelDelta(e.deltaY,e.deltaMode,api.stage.h)
     if(U.projection==='iso')U.isoHeight=clamp(U.isoHeight*Math.exp(d*.0015),.1,5000)
     else if(e.ctrlKey)rig.wheel?.(d,true)
     else rig.setLens?.(lensMM(rig.focal*Math.exp(-d*.0015)))
     api.redraw()
   },{...options,passive:false})
   surface.addEventListener('contextmenu',take,options)
   window.addEventListener('blur',()=>this.stopDrag(false),options)
   for(const type of ['keydown','keyup'])document.addEventListener(type,e=>{
     if(!this.active||!g.dragging&&!this.nav)return
     take(e)
     if(e.code==='Escape')this.stopDrag(false)
     else if(g.dragging&&/^(Shift|Control|Alt|Meta)/.test(e.code))g.updateModifiers(e)
   },{...options,capture:true})
   this.render()
 }
 stopDrag(save){
   const g=this.gizmo,drag=g?.dragging||this.nav
   if(!drag)return
   const n=this.nav;this.nav=null
   if(n&&!save&&n.pose)this.api.rig.restorePose(n.pose)
   if(g?.dragging)g.finish(save)
   if(this.surface?.hasPointerCapture?.(drag.id))this.surface.releasePointerCapture(drag.id)
   if(this.surface)this.surface.style.cursor=''
   this.api.redraw()
 }
 render(){
   const {gizmo:g,api}=this
   if(!this.active||!g)return
   if(!this.surface?.isConnected||api.dialogKind!=='splat'||!api.dlg.open)return this.leave()
   const box=api.stage.canvas.getBoundingClientRect()
   Object.assign(this.surface.style,{left:box.left+'px',top:box.top+'px',width:box.width+'px',height:box.height+'px'})
   g.camera=api.stage.viewCamera||api.rig.camera
   g.options.gizmoScale=api.U.gizmoScale||1
   g.render()
 }
 leave(){
   if(!this.active)return
   this.active=false
   if(this.raf)cancelAnimationFrame(this.raf)
   this.raf=0
   this.session?.abort();this.session=null
   this.stopDrag(false)
   const {api,gizmo:g,saved}=this
   g?.completePreview();g?.setAvailable(false);g?.setRegion(null,false)
   this.surface=null;this.saved=null;this.value=null
   if(saved&&api.S.id===saved.scene&&api.project?.id===saved.project){
     api.U.layer=saved.layer;api.U.isoHeight=saved.isoHeight
     if(saved.pose)api.rig.restorePose(saved.pose)
     if(saved.focal)api.rig.setLens(saved.focal)
     api.showModes?.()
   }
   api.redraw()
 }
}
