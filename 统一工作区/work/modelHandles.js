import {Group,Vector2,Vector3} from '@film/vendor/three.module.js'
import {handles} from '@film/studio-theme.js'
import {ProjectedFrameGizmo} from './frustum-native.js'

// The outliner can use the exact origin, a common bounding-box centre, or
// the bottom of that box. Give the native projected gizmo this world pivot
// while beginTransform continues to own the selected objects themselves.
export class ModelHandles {
 constructor(api){
   this.api=api
   const {stage}=api
   const group=this.pivot=new Group()
   const g=this.gizmo=new ProjectedFrameGizmo(stage.canvas,stage.viewCamera,{assets:[{group,index:0}]},
     api.redraw,()=>{},api.redraw)
   g.layer.id='modelGizmo'
   g.layer.style.cssText='position:absolute;inset:0;width:100%;height:100%;transform:none;pointer-events:none;z-index:3'
   g.ids=[0]
   g.projectWorld=p=>api.toScreen(p)
   g.rayAt=p=>stage.pick(p.x,p.y)
   g.setVisible(false)
 }
 hide(){this.gizmo.setVisible(false)}
 hit(e){
   const g=this.gizmo
   if(!g.layer.hidden)return g.hit(g.point(e))
 }
 hover(e){
   const g=this.gizmo,hit=e&&this.hit(e)
   if(g.hover===hit?.name)return
   g.hover=hit?.name
   g.canvas.style.cursor=hit?'grab':''
   this.api.redraw()
 }
 render(model,config,drag){
   const {gizmo:g,api,pivot}=this
   const camera=api.stage.viewCamera||api.rig.camera
   if(!model||!g.canvas.clientWidth||!g.canvas.clientHeight||g.canvas.hidden)return this.hide()
   const {frame,entries}=model
   pivot.position.copy(frame.pivot)
   pivot.quaternion.copy(frame.orientation)
   // All parallel-projection rays see the same direction, regardless of
   // where a model sits on a blueprint. Only basis() consumes position.
   g.camera=camera.isOrthographicCamera?{
    position:frame.pivot.clone().sub(camera.getWorldDirection(new Vector3())),isOrthographicCamera:true,
    near:camera.near,far:camera.far,matrixWorldInverse:camera.matrixWorldInverse,projectionMatrix:camera.projectionMatrix
   }:camera
   const locationOnly=entries.some(o=>o.n.kind==='curvePoint'||o.n.kind==='splatCamera')
   const simple=config.gizmo==='simple'||(config.gizmo==='auto'&&config.surface!=='off'&&config.mode==='move')
   g.parentMode=!locationOnly
   g.tool=simple?'surface':locationOnly?'move':config.mode==='move'?undefined:config.mode
   g.options={objectSpace:config.space==='local',frustums:true,gizmoScale:api.U.gizmoScale||1}
   g.setVisible(true)
   // The host owns pointer capture and its commit/rollback transaction.
   // Supply the same native transform only for this draw.
   g.drag=drag||null
   try{g.render()}finally{g.drag=null}
   if(!drag&&g.frame){
    model.frame=g.frame
    if(g.size>0)model.size=g.size
   }
   if(g.paths.some(({handle})=>handle.mode==='free')||drag&&drag.handle.mode!=='free')return
   // Explicit rotation, scale, and surface modes keep the common free pivot.
   const projected=api.toScreen(pivot.position.clone().add(drag?.offset||new Vector3()))
   if(!projected.ok||!Number.isFinite(projected.x+projected.y))return
   const p=new Vector2(projected.x,projected.y),handle={name:'free0',mode:'free',i:0}
   g.paths.unshift({handle,path:[p,p]})
   const ctx=g.ctx,hot=g.hover===handle.name,held=!!drag
   ctx.beginPath();ctx.arc(p.x,p.y,5*(held?.76:hot?1.18:1),0,Math.PI*2)
   ctx.fillStyle=hot||held?handles.hot:handles.free;ctx.fill()
 }
}
