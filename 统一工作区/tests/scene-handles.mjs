// Actual projected paths, rays, framing and pointer state machines. Only the
// DOM and 2D drawing surface are supplied by this isolated test harness.
import {teaRoot} from '../work/paths.mjs'
import {createRequire} from 'node:module'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {bundle} from './model-run.mjs'
const require=createRequire(import.meta.url)
const {JSDOM}=require(process.env.JSDOM||'jsdom')
const {window}=new JSDOM('<body><section id="stage" tabindex="0"><div id="view"><canvas id="world" width="1920" height="1080"></canvas></div></section><dialog id="dlg"></dialog></body>',{pretendToBeVisual:true})
const {document}=window
const frames=new Map()
let id=0
globalThis.requestAnimationFrame=fn=>{frames.set(++id,fn);return id}
globalThis.cancelAnimationFrame=n=>frames.delete(n)
function finishFrames(){
 let steps=0
 while(frames.size&&steps++<32){
  const batch=Array.from(frames.values());frames.clear()
  for(const cb of batch)cb(performance.now()+400)
 }
 assert.equal(frames.size,0)
}
Object.assign(globalThis,{window,document,AbortController:window.AbortController})
const $=s=>document.querySelector(s),all=s=>[...document.querySelectorAll(s)],canvas=$('#world')
const ctx=new Proxy({},{get:(t,k)=>t[k]??(()=>{})})
window.HTMLCanvasElement.prototype.getContext=()=>ctx
const capture=new Map()
window.HTMLElement.prototype.setPointerCapture=function(id){capture.set(id,this)}
window.HTMLElement.prototype.releasePointerCapture=function(id){capture.delete(id)}
window.HTMLElement.prototype.hasPointerCapture=function(id){return capture.get(id)===this}
window.HTMLElement.prototype.scrollIntoView=()=>{}
Object.defineProperties(canvas,{clientWidth:{value:960},clientHeight:{value:540}})
const box=()=>({left:217,top:134,width:960,height:540,right:1177,bottom:674})
canvas.getBoundingClientRect=box;$('#view').getBoundingClientRect=box
const {T,unzipSync,ModelHandles,ProjectedFrameGizmo,ViewfinderCamera,core,createPipeline,createHistory}=await bundle(`
 export {unzipSync} from '@film/vendor/libs/fflate.module.js'
 export * as T from '@film/vendor/three.module.js'
 export {ViewfinderCamera} from '@film/camera.js'
 export {ModelHandles} from './modelHandles.js'
 export {ProjectedFrameGizmo} from './frustum-native.js'
 export * as core from './core.js'
 export {default as createPipeline} from './pipeline.js'
 export {createHistory} from './history.js'
`)
const near=(a,b,tolerance=1e-6)=>assert.ok(Math.abs(a-b)<tolerance,a+' vs '+b)
const vec=(...v)=>new T.Vector3(...v)
const rig=new ViewfinderCamera()
rig.camera.aspect=16/9;rig.setViewport(960,540,true)
rig.restorePose({position:[4,3.5,10],target:[0,0,0]});rig.setLens(35)
const U={layer:'splat',gizmoScale:1,projection:'normal',isoHeight:12}
const stage={canvas,gpu:true,w:960,h:540,gh:540,viewCamera:rig.camera,pick(x,y){
 const rc=new T.Raycaster()
 rc.setFromCamera(new T.Vector2(x/480-1,1-y/270),this.viewCamera)
 return rc
}}
const toScreen=p=>{
 const q=p.clone().project(stage.viewCamera)
 return {x:(q.x+1)*480,y:(1-q.y)*270,ok:q.z>=-1&&q.z<=1}
}
function pointer(type,el,p,mods={}){
 const event=new window.MouseEvent(type,{clientX:p.x+217,clientY:p.y+134,bubbles:true,cancelable:true,
   buttons:type==='pointerup'?0:1,button:0,...mods})
 Object.defineProperty(event,'pointerId',{value:19})
 el.dispatchEvent(event)
 return event
}
function key(code,mods={}){
 const e=new window.KeyboardEvent('keydown',{code,bubbles:true,cancelable:true,...mods})
 document.body.dispatchEvent(e)
}
const pathPoints=g=>g.paths.map(({handle,path})=>[handle.name,...path.map(p=>p.toArray())])
try{
 const handles=new ModelHandles({stage,rig,U,toScreen,redraw(){}})
 const camera={group:new T.Group(),index:0}
 const ref=new ProjectedFrameGizmo(canvas,rig.camera,{assets:[camera]},()=>{},()=>{},()=>{})
 ref.projectWorld=toScreen
 ref.rayAt=p=>stage.pick(p.x,p.y)
 ref.ids=[0];ref.parentMode=true
 const draw=(config={})=>{
  const current={frame:{pivot:camera.group.position,orientation:camera.group.quaternion},entries:[{n:{kind:'shape'}}]}
  const options={mode:'move',gizmo:'standard',surface:'off',space:'world',...config}
  handles.render(current,options)
  ref.options={objectSpace:options.space==='local',centerPivot:false,frustums:true,gizmoScale:U.gizmoScale}
  ref.render()
  return handles.gizmo
 }
 camera.group.position.set(.6,.3,.2);camera.group.rotation.set(.2,.48,.25)
 for(const scale of [.45,1,2])for(const space of ['local','world']){
   U.gizmoScale=scale
   const g=draw({space})
   assert.deepEqual(pathPoints(g),pathPoints(ref))
   assert.equal(g.size,ref.size)
   for(const {path} of g.paths)for(const p of path)assert.equal(g.hit(p)?.name,ref.hit(p)?.name)
 }
 U.gizmoScale=1
 for(const mode of ['rotate','scale']){
  const g=draw({mode}),types=new Set(g.paths.map(v=>v.handle.mode))
  assert.deepEqual(types,new Set([mode,'free']))
 }
 const simple=draw({gizmo:'simple'})
 assert.deepEqual(simple.paths.map(v=>v.handle.name),['free0'])
 assert.deepEqual(draw({surface:'ground',gizmo:'auto'}).paths.map(v=>v.handle.name),['free0'])
 handles.hide();ref.setVisible(false);assert.equal(handles.gizmo.paths.length,0)
 console.log('PASS 白模与机位实际绘制和命中路径相同，局部/全局、三档尺寸、简洁和专用模式')
 const initial={id:'s',name:'茶楼',cams:[],paths:[],prompt:'竹林',format:0,seed:42,geo:false}
 const project={id:'project',name:'原型测试',scenes:{s:initial}},changes=createHistory(()=>project)
 const k={width:1280,height:720,fx:940,fy:940,cx:640,cy:360}
 const pose={x:4,y:3.5,z:10,...core.angles(rig.camera.quaternion),depth:11,lens:35}
 const refs=['01','02'].map((no,i)=>({pose:{...pose,x:4+i*.25},K:k,no,asset:'asset'+no,
  d:Float32Array.from({length:k.width*k.height},(_,j)=>8+j%73/18)}))
 const btn=(a,v,t='',cls='',attrs='')=>'<button data-a="'+a+'" class="'+cls+'" '+attrs+'>'+v+'</button>'
 const notes=[],downloads=[]
 const samples=new Map(refs.map(r=>{
   const file=teaRoot+'/inputs/'+r.no+'.jpg'
   r.c={intrinsics:k,extrinsics:{coordinateSystem:'rub',position:core.location(r.pose),quaternion:core.qOf(r.pose).toArray()}}
   return [r.asset,{id:r.asset,name:r.no,ext:'jpg',width:k.width,height:k.height,url:'data:image/jpeg;base64,'+readFileSync(file).toString('base64')}]
 }))
 const api={$,all,S:initial,scenes:project.scenes,saveAs:blob=>downloads.push(blob),stage,rig,U,project,changes,toScreen,dlg:$('#dlg'),btn,ib:btn,icon:()=>'',gap:'',h:String,
  active:()=>refs,staged:()=>[],path:()=>null,physical:()=>pose,model:{},media:{},
  asset:id=>samples.get(id),viewbar:{available:()=>true},short:(v,d)=>String(+v.toFixed(d)),toastMsg:msg=>notes.push(msg),
  row:(a,b)=>a+b,tick:(a,b,on)=>btn(a,b,'','','aria-checked="'+on+'"'),ok:(a,b)=>btn(a,b),
  remember:label=>changes.remember(label,api.S),history:back=>{
    const h=changes.step(back,api.S)
    if(h)api.S=project.scenes.s=h.data
  },redraw(){},showModes(){},showDialog(kind,title,body,foot,cls){
    api.dialogKind=kind;api.dlg.className=cls;api.dlg.open=true
    api.dlg.innerHTML='<div class="dlgHead">'+title+'</div><div class="dlgBody">'+body+'</div><div class="dlgFoot">'+foot+'</div>'
  },closeDialog(){api.pipeline.dialogClosing(api.dialogKind);api.dialogKind='';api.dlg.open=false;api.dlg.replaceChildren()}}
 const pipeline=api.pipeline=createPipeline(api)
 pipeline.init()
 const go=a=>pipeline.action('job:'+a)
 const live=()=>api.S.reconstruction
 const surface=()=>$('.regionSurface')
 const get=()=>pipeline.regionHandles
 const field=(name,index)=>$('[data-input="job:region:'+name+':'+index+'"]')
 const snap=()=>structuredClone(live()?.region)
 const oldView=rig.pose()
 go('splat');assert.equal(pipeline.editingRegion,false);assert.equal(live(),undefined)
 go('region');pipeline.update()
 assert.equal(pipeline.editingRegion,true);assert.equal(api.U.layer,'cloud')
 assert.equal(surface().style.width,'960px');assert.ok($('.regionInspector'))
 const g=get()
 assert.ok(g instanceof ProjectedFrameGizmo);assert.equal(g.facePaths.length,14)
 assert.ok(g.paths.length>=7)
 const pick=(mode,axis)=>{
   const row=g.paths.find(row=>row.handle.mode===mode&&(axis==null||row.handle.i===axis))
   const point=row?.path.find(p=>!g.hitBounds(p)&&g.hit(p)?.name===row.handle.name)
   assert.ok(point,'no visible '+mode+' '+axis)
   return point.clone()
 }
 const begin=(p,mods)=>{pointer('pointerdown',surface(),p,mods);assert.ok(g.dragging,'region did not begin')}
 const move=(p,mods)=>{pointer('pointermove',surface(),p,mods);pipeline.update()}
 const end=(p,mods,kind='pointerup')=>{pointer(kind,surface(),p,mods);finishFrames();pipeline.update();assert.equal(g.dragging,null)}
 const first=snap(),base=pick('axis',0),moved=base.clone().add(new T.Vector2(30,4))
 begin(base);move(moved)
 assert.deepEqual(live().region,first)
 assert.notEqual(pipeline.regionPreview.frame.position[0],first.frame.position[0])
 near(+field('p',0).value,pipeline.regionPreview.frame.position[0],1e-4)
 key('Escape');pipeline.update();assert.deepEqual(snap(),first);assert.equal(g.dragging,null)
 near(+field('p',0).value,first.frame.position[0],1e-4)
 begin(base);move(moved);end(moved)
 const afterMove=snap();assert.notEqual(afterMove.frame.position[0],first.frame.position[0])
 key('KeyZ',{metaKey:true});assert.deepEqual(snap(),first)
 key('KeyZ',{ctrlKey:true,shiftKey:true});assert.deepEqual(snap(),afterMove)
 console.log('PASS 重点区域原生手柄、数字反馈、Esc、拖动、撤销重做和原始观察位姿隔离')
 const stop=kind=>{
   const p=pick('free'),p2=p.clone().add(new T.Vector2(31,20)),before=snap()
   begin(p);move(p2);assert.notDeepEqual(pipeline.regionPreview.frame,before.frame)
   if(kind==='blur')window.dispatchEvent(new window.Event('blur'))
   else end(p2,{},kind)
   assert.deepEqual(snap(),before)
   assert.equal(g.dragging,null)
 }
 stop('pointercancel');stop('lostpointercapture');stop('blur')
 function resize(corner,alt){
   const start=snap()
   const handle=g.facePaths.find(v=>!!v.corner===corner&&g.hitBounds(v.point)?.name===v.name&&
     Math.hypot(v.point.x-480,v.point.y-270)>40)
   assert.ok(handle,'missing resize bounds')
   const a=handle.point.clone(),b=a.clone().add(new T.Vector2(46,19))
   begin(a,{altKey:alt});move(b,{altKey:alt});end(b,{altKey:alt})
   assert.notDeepEqual(snap().halfExtents,start.halfExtents)
   if(alt)assert.deepEqual(snap().frame.position,start.frame.position)
   else assert.notDeepEqual(snap().frame.position,start.frame.position)
 }
 resize(false,false);resize(true,true)
 const plane=pick('plane',1),pp=plane.clone().add(new T.Vector2(22,13))
 const prePlane=snap(),localY=vec(0,1,0).applyQuaternion(g.group.quaternion)
 begin(plane);move(pp);end(pp)
 const newOffset=vec(...snap().frame.position).sub(vec(...prePlane.frame.position))
 assert.ok(newOffset.length()>.01);near(newOffset.dot(localY),0)
 const rotation=pick('rotate',1),rotationEnd=rotation.clone().add(new T.Vector2(-35,26)),preRotate=snap()
 begin(rotation);move(rotationEnd);end(rotationEnd)
 assert.notDeepEqual(snap().frame.quaternion,preRotate.frame.quaternion)
 const before=snap(),p=pick('scale',0),dest=p.clone().add(new T.Vector2(24,4))
 begin(p,{altKey:true});move(dest,{altKey:true});end(dest,{altKey:true})
 assert.notEqual(snap().halfExtents[0],before.halfExtents[0])
 assert.deepEqual(snap().halfExtents.slice(1),before.halfExtents.slice(1))
 const input=(k,i,v,type='change',args={})=>{
  const el=field(k,i);el.value=v;pipeline.input(el,{type,...args});pipeline.update()
 }
 const width=snap().halfExtents[0]
 input('s',0,'4.725','input');near(snap().halfExtents[0],width)
 near(pipeline.regionPreview.halfExtents[0],4.725/2)
 input('s',0,'4.725');near(snap().halfExtents[0],4.725/2)
 input('s',0,'0.02');near(snap().halfExtents[0],.05)
 input('s',0,'3.1');input('q',1,'45');near(snap().angles.yaw,45)
 near(g.group.scale.x,1.55)
 const hold=snap();input('p',0,'41.9','input');input('p',0,'8','input',{scrubCancelled:true})
 assert.deepEqual(snap(),hold);near(pipeline.regionPreview.frame.position[0],hold.frame.position[0])
 console.log('PASS 六面八角、对称与单轴调整、全尺寸和半径、角度、指针取消、失焦、横拖回退')
 go('fit:scene')
 const full=snap()
 go('fit:view');assert.notDeepEqual(snap().halfExtents,full.halfExtents)
 const keep=snap()
 const observer=rig.pose(),focal=rig.focal
 const space=new T.Vector2(16,26)
 pointer('pointerdown',surface(),space,{button:2})
 pointer('pointermove',surface(),space.clone().add(new T.Vector2(72,37)),{button:2})
 pointer('pointerup',surface(),space.clone().add(new T.Vector2(72,37)),{button:2})
 assert.notDeepEqual(rig.pose().position,observer.position)
 surface().dispatchEvent(new window.WheelEvent('wheel',{deltaY:32,bubbles:true,cancelable:true}))
 assert.notEqual(rig.focal,focal)
 assert.deepEqual(snap(),keep)
 go('editRegion');assert.equal(pipeline.editingRegion,false);assert.equal(U.layer,'splat')
 assert.deepEqual(live().region,keep);assert.equal(live().showRegion,true)
 observer.position.forEach((v,i)=>near(rig.pose().position[i],v))
 near(rig.focal,focal)
 assert.equal(pipeline.regionPreview,null)
 go('editRegion');assert.ok(pipeline.editingRegion)
 go('removeRegion');assert.equal(live().region,null);assert.equal(live().showRegion,false)
 key('KeyZ',{ctrlKey:true});assert.deepEqual(snap(),keep)
 go('goSplat');assert.equal(api.dialogKind,'prepare');assert.equal(U.layer,'splat')
 assert.equal(pipeline.editingRegion,false)
 api.closeDialog();go('splat')
 assert.ok(pipeline.editingRegion)
 go('quality:refine')
 const fixed=snap()
 go('goSplat');assert.equal(api.dialogKind,'prepare')
 api.S.reconstruction.region.frame.position[0]+=99
 await go('begin')
 assert.equal(downloads.length,1)
 const extracted=unzipSync(new Uint8Array(await downloads[0].arrayBuffer()))
 const settings=JSON.parse(new TextDecoder().decode(extracted['重建设置.json']))
 assert.equal(settings.submitted,false);assert.equal(settings.refine,true)
 assert.deepEqual(settings.region,{frame:fixed.frame,halfExtents:fixed.halfExtents})
 assert.equal(api.dlg.open,false)
 assert.equal(U.layer,'splat');assert.equal(pipeline.regionPreview,null)
 oldView.position.forEach((v,i)=>near(rig.pose().position[i],v))
 assert.equal(notes.length,0,notes.join(','))
 console.log('PASS 视图与整场适配、完成后范围继续生效、移除及恢复、提交前回收手柄、重开和退出')
}catch(error){console.error(error.message,error.stack?.split('\n').slice(0,9).map(v=>v.slice(-154)));process.exitCode=1}
