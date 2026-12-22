import {teaRoot} from '../work/paths.mjs'
import {bundle as makeBundle} from './model-run.mjs'
import assert from 'node:assert/strict'
import {createRequire} from 'node:module'
import {execFileSync} from 'node:child_process'
import {fileURLToPath} from 'node:url'
import {readFileSync} from 'node:fs'
const req=createRequire(import.meta.url)
const {JSDOM}=req(process.env.JSDOM||'jsdom')
const nativeScript=fileURLToPath(new URL('./frustum-native.mjs',import.meta.url))
execFileSync(process.execPath,[nativeScript,'--check'],{stdio:'inherit'})
const modules=await makeBundle([
 "export * from './frustums.js';export * from './cameraLens.js';export * from './cameraHandles.js';export * as motion from './motion-path.js';",
 "export * from '@film/reference-scene.js';export * from '@film/camera.js';export * from '@film/show-all.js';",
 "export * from './resources.js';export * from './core.js';export * from './space.js';",
 "export {viewOptions} from './white.js';export {default as viewbar} from './viewbar.js';",
 "export * as T from '@film/vendor/three.module.js';export {unzipSync} from '@film/vendor/libs/fflate.module.js';"
].join(''))
const {T,CameraMarkers,CameraHandles,ViewfinderCamera,loadReferenceScene,calibration,poseFrom,outputOf,
 lensOf,markerLens,tweenPose,withLens,qOf,location,Stage,set,read,viewOptions,viewbar,makeStore}=modules
const {Vector2,Vector3,Raycaster,Quaternion}=T
const err=(a,b,epsilon=1e-6)=>assert.ok(Math.abs(a-b)<epsilon,'expected '+b+', got '+a)
const close=(a,b,tolerance=1e-6)=>{
 assert.equal(a.length,b.length)
 for(let i=0;i<a.length;i++)err(a[i],b[i],tolerance)
}
const sameTransform=(a,b)=>close(a.matrixWorld.elements,b.matrixWorld.elements)
const pose=(x=0,y=0,z=0,lens=32)=>({x,y,z,lens,depth:10,roll:0,yaw:0,pitch:0})
const camera=(id,p,asset=null)=>({id,identity:'id-'+id,name:'机位 '+id,pose:p,asset,enabled:true,locked:false})
const raster=(w,h)=>new T.DataTexture(new Uint8Array(w*h*4),w,h)
const samples=k=>Float32Array.from({length:k.width*k.height},(_,i)=>i===1?1:i===7?7:12)
const pointFrame=(c,asset)=>({
 asset:c.asset,no:c.id,K:asset.K,d:asset.d,pose:c.pose,src:{rgb:asset.url},
 pts:{material:{uniforms:{photo:{value:asset.texture},hasConfidence:{value:false},mask:{value:null}}}}
})
const k={width:16,height:9,fx:17.6,fy:15.3,cx:7.25,cy:4.875}
const alt={width:16,height:9,fx:12,fy:16,cx:9,cy:5}
const original={...pose(1,-2,-4),yaw:18,roll:29,pitch:-11}
const nativeCamera={intrinsics:k,extrinsics:calibration(original).extrinsics}
const a=camera('01',poseFrom(nativeCamera),'a')
const data=samples(k),media=new Map([
 ['a',{id:'a',url:'blob:original',K:k,d:data,texture:raster(k.width,k.height)}],
 ['b',{id:'b',url:'blob:new',K:alt,d:samples(alt),texture:raster(16,9)}],
 ['c',{id:'c',url:'blob:other',K:k,d:data,texture:raster(k.width,k.height)}]
])
const scene={id:'one',cams:[a],selection:{type:'cam',id:'01'},selectionSet:['01'],last:'01',format:0,movie:false}
const U={...viewOptions(),left:'cam',layer:'cloud',lHide:false,modelTools:{space:'world',anchor:'origin',snap:false}}
const rig=new ViewfinderCamera()
const api={S:scene,U,rig,model:{hasMesh:()=>false,controls:{step:()=>.25}},asset:id=>media.get(id),cam:id=>scene.cams.find(c=>c.id===id),
  studio:{selected:c=>scene.selectionSet.includes(c.id)},redraw(){},frameFor:c=>c.asset?pointFrame(c,media.get(c.asset)):null,
  allowed:c=>!!c?.enabled&&!c.hidden&&(!scene.solo||scene.solo===c.id),outside:()=>false,
  active:()=>scene.cams.filter(c=>api.allowed(c)&&media.get(c.asset)?.d).map(api.frameFor),
  eye:()=>api.cam(scene.selection.id),nowCam:()=>read(rig),viewer:{opened:false}}
const m=new CameraMarkers(api)
const oldLoader=T.TextureLoader.prototype.loadAsync,oldFetch=globalThis.fetch
let native
try{
 T.TextureLoader.prototype.loadAsync=async()=>media.get('a').texture
 globalThis.fetch=async u=>{assert.equal(u,'memory:/depth.f32');return new Response(data)}
 native=await loadReferenceScene('memory:',[{camera:nativeCamera,image:'photo',depth:'depth.f32',focusDistance:12,bounds:[0,0,-6,10]}])
}finally{T.TextureLoader.prototype.loadAsync=oldLoader;globalThis.fetch=oldFetch}
try{
 const west=new T.PerspectiveCamera(43,16/9,.035,300)
 const center=new Vector3(...location(a.pose))
 const update=(eye=west)=>m.prepare(eye,api.active())
 let e
 const nativeAsset=native.assets[0]
 const worldCorners=(p)=>[[-1,1],[1,1],[1,-1],[-1,-1]].map(([x,y])=>{
   const {width,height}=p.geometry.parameters
   return new Vector3(x*width/2,y*height/2,0).applyMatrix4(p.matrixWorld)
 })
 let max=0
 for(const scale of [.25,1,2.5,4]){
   U.camSize=scale
   native.configure({frustums:true,frustumSize:scale,confidence:10,cull:true,cap:false,points:true,pointSize:1},new Set())
   for(const offset of [[-2,.2,3],[2,.5,3],[.3,2,3],[.3,-2,3],[.3,.2,1],[.3,.2,10]]){
     west.position.copy(center).add(new Vector3(...offset));west.lookAt(center);west.updateMatrixWorld()
     native.prepareView(west,800);native.scene.updateMatrixWorld(true)
     update();e=m.entries.get(a.identity)
     for(const part of ['group','plane','outline','picker']){
       sameTransform(e[part],nativeAsset[part])
       if(part!=='group')close(e[part].geometry.attributes.position.array,nativeAsset[part].geometry.attributes.position.array)
     }
     assert.equal(e.plane.material.map,media.get('a').texture)
     assert.equal(e.plane.visible,true)
     assert.equal(e.outline.visible,true)
     const world=worldCorners(e.plane)
     for(let i=0;i<4;i++){
       const filtered=new Vector3().fromBufferAttribute(e.picker.geometry.attributes.position,i+1).applyMatrix4(e.picker.matrixWorld)
       max=Math.max(max,filtered.distanceTo(world[i]))
       const projected=world[i].clone().project(west)
       close(projected.toArray(),filtered.project(west).toArray())
     }
     const target=e.plane.getWorldPosition(new Vector3())
     const ray=new Raycaster(west.position,target.sub(west.position).normalize())
     assert.equal(native.frameAt(ray),0)
     assert.equal(m.frameAt(ray,west),a.id)
     const shell=new Vector3().lerpVectors(world[1],world[2],.5).lerp(center,.5)
     const lateral=new Raycaster(west.position,shell.sub(west.position).normalize())
     assert.equal(native.frameAt(lateral),0)
     assert.equal(m.frameAt(lateral,west),a.id)
   }
 }
 assert(max<1e-6)
 console.log('PASS 原版 6 视角 × 4 档大小，偏心及非方像素 · 四角最大世界偏差',max)
 for(const scale of [.25,1,4]){
   U.camSize=scale
   set(rig,a.pose);rig.setViewport(1520,880,true);rig.setGatePercent(79)
   update(rig.camera)
   native.prepareView(rig.camera,600)
   assert(!e.outline.visible&&!e.plane.material.depthTest)
   assert.equal(m.pickers.length,0)
   assert.equal(e.plane.renderOrder,2)
   const corners=worldCorners(e.plane)
   const expected=[[-1,1],[1,1],[1,-1],[-1,-1]]
   for(const [n,v] of corners.entries()){
     const screen=v.project(rig.camera)
     close([screen.x,screen.y],[expected[n][0]*rig.gate.width/1520,expected[n][1]*rig.gate.height/880])
   }
   const ray=new Raycaster()
   ray.setFromCamera(new Vector2(0,0),rig.camera)
   const hit=m.depthAt(ray)
   const depth=-hit.clone().applyMatrix4(rig.camera.matrixWorldInverse).z
   err(depth,data[4*16+8])
   const nativeHit=native.pick(null,rig.camera,ray,new Vector2())
   close(hit.toArray(),nativeHit.toArray())
 }
 const cmp=calibration(a.pose,k.width,k.height)
 for(const key of ['fx','fy','cx','cy'])err(cmp.intrinsics[key],k[key])
 const p={from:pose(),to:a.pose}
 const half=tweenPose(p,.5,outputOf(scene))
 err(half.K.cx,7.625/16*1280,1e-5)
 err(half.K.cy,4.6875/9*720,1e-5)
 assert.deepEqual(tweenPose(p,0,outputOf(scene)),p.from)
 assert.deepEqual(tweenPose(p,1,outputOf(scene)),p.to)
 const originalPose=structuredClone(a.pose),originalData=data.slice()
 U.showCams=false;update();assert(!e.group.visible)
 assert.equal(m.frameAt(new Raycaster(),west),null)
 assert.deepEqual(a.pose,originalPose);assert.deepEqual(data,originalData)
 assert.equal(api.active().length,1)
 const overview=m.overview({splats:{}})
 assert.ok(overview&&Number.isFinite(overview.x))
 assert.ok(!e.group.visible)
 console.log('PASS 标记开关不改空间参考，关闭时仍可显示全部；0.25× / 1× / 4× 回位对齐与真实深度拾取')
 U.showCams=true;update()
 const mp=modules.motion
 const route=mp.makePath(1,'偏心镜头',a.pose)
 const testCentre={...a.pose};delete testCentre.K
 assert(!modules.samePose(a.pose,testCentre))
 assert.deepEqual(mp.changedGroups(route,testCentre,mp.getPose(route,0)),['lens'])
 mp.writePose(route,testCentre,['lens'],route.end)
 const manualMid=mp.getPose(route,route.end/2)
 err(manualMid.K.cx/manualMid.K.width,(k.cx/k.width+.5)/2)
 assert(!mp.getPose(route,route.end).K)
 const recorded=await mp.readPath({name:'偏心相机.json',text:async()=>JSON.stringify({cameras:[nativeCamera,{...nativeCamera,intrinsics:alt}],fps:24})},2,original)
 for(const [i,src] of [k,alt].entries()){
   const shot=mp.getPose(recorded,i)
   assert.deepEqual(shot.K,src)
 }
 const compare=(actual,expected)=>{
   for(const field of ['width','height','fx','fy','cx','cy'])err(actual[field],expected[field])
 }
 let count=0
 for(let format=0;format<4;format++){
   const grid=outputOf({format}),{width:w,height:h}=grid
   const camRig=new ViewfinderCamera()
   camRig.camera.aspect=w/h
   camRig.setViewport(1412,712,true);camRig.setGatePercent(72)
   const inline=JSON.parse(mp.exportPath(route,'测试',mp.getPose,grid)).cameras
   for(const [t,{intrinsics:K}] of inline.entries()){
     const p=mp.getPose(route,t,null,grid)
     set(camRig,p)
     compare(K,calibration(p,w,h).intrinsics)
     compare(K,camRig.renderCamera(w,h).intrinsics)
     compare(K,modules.coverageFor([],grid).measure(p).camera.intrinsics)
     count++
   }
   const exported=JSON.parse(mp.exportPath(recorded,'录入',mp.getPose,grid)).cameras
   for(const [t,{intrinsics:K}] of exported.entries()){
     const p=mp.getPose(recorded,t,null,grid)
     const old=[k,alt][t]
     close([K.width,K.height],[w,h])
     close([K.cx/w,K.cy/h,K.fx/K.fy],[old.cx/old.width,old.cy/old.height,old.fx/old.fy])
     compare(K,calibration(p,w,h).intrinsics)
   }
   const locked=mp.makePath(4,'对准主体',{...pose(),roll:21,K:k})
   const target=[1.45,.24,-4.7]
   for(const [composition,u] of [['left',1/3],['center',.5],['right',2/3]]){
     locked.keys.yaw[0].aim={mode:'point',point:target,composition}
     const lockedPose=mp.getPose(locked,0,null,grid)
     const local=new Vector3(...target).applyQuaternion(qOf(lockedPose).invert())
     const K=calibration(lockedPose,w,h).intrinsics
     close([(K.cx-K.fx*local.x/local.z)/w,(K.cy+K.fy*local.y/local.z)/h],[u,.5])
   }
 }
 assert.equal(count,580)
 console.log('PASS 4 档画幅 × 145 帧，偏心变焦逐帧比对真实相机投影、覆盖、JSON 及生成内参，包含旋转锁向与重新导入')
 const old=e
 a.asset='b';a.pose=poseFrom({...nativeCamera,intrinsics:alt})
 update();e=m.entries.get(a.identity)
 assert.notEqual(e,old);assert.equal(old.group.parent,null)
 assert.equal(e.plane.material.map,media.get('b').texture)
 assert.deepEqual(e.k,alt)
 const same=camera('02',structuredClone(a.pose),'c')
 scene.cams.push(same);scene.last=same.id
 set(rig,same.pose);update(rig.camera)
 assert.equal(m.nearPlates.length,1);assert.equal(m.nearPlates[0].placement,same)
 assert.equal(m.nearPlates[0].plane.material.map,media.get('c').texture)
 same.enabled=false;update(rig.camera)
 assert.equal(m.nearPlates.length,0);assert(!m.entries.has(same.identity))
 const pending=camera('03',structuredClone(a.pose))
 scene.cams.push(pending);scene.last=pending.id;update(rig.camera)
 assert.equal(m.nearPlates.length,0)
 const pendingEntry=m.entries.get(pending.identity)
 assert.equal(pendingEntry.body.visible,false)
 update()
 assert(pendingEntry.body.visible&&!pendingEntry.plane.visible)
 assert(pendingEntry.body.geometry.attributes.position.count>0)
 assert(!pendingEntry.plane.material.map)
 scene.format=3;update()
 close([m.entries.get(pending.identity).k.width,m.entries.get(pending.identity).k.height],[720,1280])
 scene.solo=a.id;update();assert.equal(m.entries.size,1)
 scene.movie=true;update();assert.equal(m.pickers.length,0);assert.equal(m.enabled,false)
 api.outside=()=>true;U.left='motion';update();assert.equal(m.enabled,false)
 U.left='cam';update();assert(m.enabled)
 api.play=true;update();assert(!m.enabled)
 api.play=false;scene.movie=false;scene.format=0;scene.solo=null;scene.last='01';scene.cams=[a]
 a.pose=originalPose;a.asset='a'
 update()
 const eyeObj=m.entries.get(a.identity)
 Object.assign(a.pose,{x:3.25,pitch:10,roll:-20});update()
 close(eyeObj.group.position.toArray(),location(a.pose))
 err(eyeObj.group.quaternion.angleTo(qOf(a.pose)),0)
 const clippedCamera=new T.PerspectiveCamera(50,16/9,100,200)
 clippedCamera.position.copy(west.position)
 const target=eyeObj.plane.getWorldPosition(new Vector3())
 clippedCamera.lookAt(target);clippedCamera.updateMatrixWorld()
 const clipped=new Raycaster(clippedCamera.position,target.clone().sub(clippedCamera.position).normalize())
 assert.equal(m.frameAt(clipped,clippedCamera),null)
 console.log('PASS 历史替换、重合机位、停用、待拍、Solo、回位近裁剪、校正和时间线过滤')
 const gl={calls:[],setViewport(){},setClearColor(){},clear(){},render(s){this.calls.push(s)}}
 const base={gl,api,markers:m,drawCloud(){},splats:{},solid:{},ground:{},groundScene:{}}
 Stage.prototype.renderScene.call(base,west,api.active(),1280,720,false,'cloud',scene,'rgb',true)
 assert.ok(gl.calls.includes(m.scene));gl.calls=[]
 for(const pass of ['rgb','depth'])Stage.prototype.renderScene.call(base,west,api.active(),1280,720,false,'cloud',scene,pass,false)
 assert(!gl.calls.includes(m.scene))
 const deferred=[]
 api.image=asset=>new Promise(resolve=>deferred.push(resolve))
 media.set('rgb',{id:'rgb',K:k,url:'blob:rgb'})
 media.set('rgb2',{id:'rgb2',K:k,url:'blob:rgb2'})
 a.asset='rgb';update()
 a.asset='rgb2';update()
 deferred[0]({name:'old'});await Promise.resolve()
 assert(!m.entries.get(a.identity).plane.material.map)
 deferred[1]({name:'new'});await Promise.resolve();update()
 assert.equal(m.entries.get(a.identity).plane.material.map.image.name,'new')
 a.asset='a';update()
 console.log('PASS 小窗、离屏 RGBD 不含标记，纯 RGB 过期异步载入不覆盖当前版本')
 const store=makeStore([],[])
 const exr=modules.encodeZ(data,k.width,k.height)
 const texture=media.get('a').texture
 const url='data:image/png;base64,AAAA'
 store.add({id:'a',K:k,pose:a.pose,url,width:k.width,height:k.height,exr,frame:{K:k,d:data,pose:a.pose,ref:{samples:null}}})
 const restored=store.frameFor(a)
 assert.deepEqual(restored.K,k)
 const live=structuredClone(a.pose)
 Object.assign(a.pose,{x:8,pitch:7})
 const corrected=store.frameFor(a)
 assert.notEqual(corrected.worldID,restored.worldID)
 assert.equal(corrected.d,restored.d)
 close(corrected.c.extrinsics.position,location(a.pose))
 const zipped=await modules.bundle([corrected],store.get,'')
 const json=JSON.parse(new TextDecoder().decode(zipped['scene.json']))
 assert.deepEqual(json.frames[0].camera.intrinsics,k)
 close(json.frames[0].camera.extrinsics.position,location(a.pose))
 close(json.frames[0].camera.extrinsics.quaternion,qOf(a.pose).toArray())
 a.pose=live
 console.log('PASS 校正后空间参考包回读，内参和局部深度不变，外参同步')
} catch(e){ console.error(e.message,e.stack?.split('\n').slice(1,5).map(x=>x.slice(-140)));process.exitCode=1 }
finally {m.dispose();native?.dispose()}

// Use real native pointer transforms with a recording canvas. The camera
// model, transaction history and binary depth bundle are the production code.
const {window}=new JSDOM('<!doctype html><body><section id="stage" tabindex="0"><div id="view"><canvas id="world" width="1200" height="720"></canvas></div></section><input data-input="st:pose:scale"><dialog id="dlg"></dialog><div id="pop"></div></body>',{pretendToBeVisual:true})
Object.assign(globalThis,{window,document:window.document})
const $=sel=>document.querySelector(sel)
window.HTMLCanvasElement.prototype.getContext=()=>new Proxy({},{get:(obj,k)=>obj[k]||(()=>{})})
const canvas=$('#world')
let sizeReads=0
Object.defineProperties(canvas,{
 clientWidth:{get(){sizeReads++;return 1200}},
 clientHeight:{get(){sizeReads++;return 720}}
})
canvas.hasPointerCapture=()=>false
const appStage=Object.create(Stage.prototype)
Object.assign(appStage,{api,canvas,w:1200,h:720,view:$('#view'),rig,refresh:()=>{},gpu:true,hoverCamera:()=>{},ray:new Raycaster(),gate:document.createElement('div'),gw:1280,gh:720})
const {createHistory}=await import('../work/history.js')
const proj={id:'p',scenes:{one:scene}},hist=createHistory(()=>proj)
const undo=()=>{
 const result=hist.step(true,scene)
 assert(result?.data)
 for(const key of Object.keys(scene))delete scene[key]
 Object.assign(scene,result.data)
 appStage.handles.update(null)
}
let edits=0
const store=makeStore([],[])
const sourcePose=pose(-1),originalScaleAsset={id:'origin',name:'测试图',url:'data:image/png;base64,AAAA',K:k,width:k.width,height:k.height,pose:sourcePose,exr:modules.encodeZ(data,k.width,k.height),frame:{K:k,d:data,pose:sourcePose,ref:{samples:null}}}
store.add(originalScaleAsset)
store.add({...originalScaleAsset,id:'next',name:'第二版',placementScale:1.25})
store.add({id:'no-depth',kind:'photo',K:k,url:'blob:unchecked',pose:pose(4)})
scene.cams=[camera('11',pose(-1),'origin'),camera('12',pose(1),'origin'),camera('13',pose(0)),camera('14',pose(4),'no-depth')]
scene.selection={type:'cam',id:'12'};scene.selectionSet=['11','12']
Object.assign(api,{$,stage:appStage,cam:id=>scene.cams.find(c=>c.id===id),asset:store.get,dlg:$('#dlg'),frameFor:store.frameFor,
   short:(v,n)=>String(+v.toFixed(n)),thumbs:new Map(),stop(){},changes:hist,refreshScene(){},
   remember:label=>{hist.remember(label,scene);edits++}})
rig.setViewport(1200,720,true)
set(rig,modules.looking(new Vector3(5,4,9),new Vector3(1,0,0)))
const fixedCamera=read(rig)
const handles=appStage.handles=new CameraHandles(appStage,api)
const two=()=>scene.cams.slice(0,2)
const member=(i=1)=>two()[i],g=handles.gizmo
const sources=()=>two().map(store.frameFor)
function pointer(type,v,ext={}){
 const ev=new window.MouseEvent(type,{bubbles:true,cancelable:true,clientX:v.x,clientY:v.y,button:0,buttons:type==='pointerup'?0:1,...ext})
 Object.defineProperty(ev,'pointerId',{value:9})
 canvas.dispatchEvent(ev);return ev
}
function startDrag(name,ext={}){
 const path=g.paths.find(v=>v.handle.name===name)?.path
 assert(path,'missing handle '+name)
 const mid=path.length===2?path[0].clone().lerp(path[1],.5):path[Math.floor(path.length/2)]
 pointer('pointerdown',mid,ext)
 assert.equal(g.drag?.handle.name,name)
 return mid
}
try{
 const initial=structuredClone(scene.cams)
 assert.equal(appStage.canScaleReferences(two()),true)
 assert.equal(appStage.canScaleReferences([scene.cams[2]]),false)
 assert.equal(appStage.canScaleReferences([scene.cams[3]]),false)
 assert.equal(appStage.canScaleReferences([member(),scene.cams[2]]),false)
 sizeReads=0
 appStage.cameraHandles(scene.cams[2])
 assert.equal(sizeReads,0,'camera overlay should use the viewport dimensions measured for this frame')
 const hotPaths=structuredClone(g.paths)
 g.render()
 assert.deepEqual(structuredClone(g.paths),hotPaths)
 assert.equal(sizeReads,2,'native hover draws still read live dimensions')
 assert(!g.paths.some(p=>p.handle.mode==='scale'))
 appStage.cameraHandles(scene.cams[3])
 assert(!g.paths.some(p=>p.handle.mode==='scale'))
 appStage.cameraHandles(two())
 assert.equal(g.paths.filter(p=>p.handle.mode==='scale').length,3)
 assert.equal(g.paths.filter(p=>p.handle.mode==='rotate').length,3)
 const startPosition=appStage.project(member().pose)
 const moved=startDrag('axis0')
 pointer('pointermove',moved.clone().add(new Vector2(40,0)))
 assert.notEqual(handles.shownPose(member()).x,initial[1].pose.x)
 assert.deepEqual(scene.cams,initial)
 document.dispatchEvent(new window.KeyboardEvent('keydown',{code:'Escape',bubbles:true,cancelable:true}))
 assert(!g.drag);assert.deepEqual(scene.cams,initial);assert.equal(edits,0)
 appStage.cameraHandles(two())
 const moved2=startDrag('axis0')
 const dragTo=moved2.clone().add(new Vector2(32,0))
 pointer('pointermove',dragTo);pointer('pointerup',dragTo)
 assert.equal(edits,1)
 assert.notEqual(member().pose.x,initial[1].pose.x)
 err(member().pose.x-member(0).pose.x,2)
 err(member().pose.y,0);err(member().pose.z,0)
 assert.deepEqual(read(rig),fixedCamera)
 undo();assert.deepEqual(scene.cams,initial)
 appStage.cameraHandles(two())
 const rotating=startDrag('rotate1')
 const newRotation=rotating.clone().add(new Vector2(140,80))
 pointer('pointermove',newRotation,{shiftKey:true})
 assert(g.drag.snap)
 const snap=g.drag.targetAngle*180/Math.PI
 err(snap/(g.drag.outer?15:45),Math.round(snap/(g.drag.outer?15:45)))
 pointer('pointerup',newRotation,{shiftKey:true})
 assert.equal(edits,2)
 err(Math.abs(member().pose.yaw),Math.abs(snap))
 undo();assert.deepEqual(scene.cams,initial)
 appStage.cameraHandles(two())
 const scaleBtn=startDrag('scale0',{ctrlKey:true})
 const p0=new Vector2(startPosition.x,startPosition.y)
 const big=scaleBtn.clone().sub(p0).multiplyScalar(1.55).add(p0)
 pointer('pointermove',big,{ctrlKey:true})
 for(const item of handles.references.assets){
   const v=item.group.scale
   assert(v.x>1.2);err(v.x,v.y);err(v.y,v.z)
 }
 assert.deepEqual(scene.cams,initial)
 pointer('pointerup',big,{ctrlKey:true})
 assert.equal(edits,3)
 const factor=member().scale
 assert(factor>1.2);err(member(0).scale,factor)
 close(location(member().pose),[1,0,0])
 close(location(member(0).pose),[1-2*factor,0,0])
 err(member().pose.depth,factor*10)
 err(member().pose.lens,32)
 const result=sources()
 for(const f of result){err(f.d[8],data[8]*factor,1e-5);assert.deepEqual(f.K,k)}
 const zip=await modules.bundle(result,store.get,'')
 const actual=modules.decodeZ(zip['Camera-11-depth.exr'],k)
 close(actual,result[0].d)
 assert.deepEqual(originalScaleAsset.frame.d,samples(k))
 assert.deepEqual(originalScaleAsset.pose,withLens(sourcePose,k))
 assert.deepEqual(read(rig),fixedCamera)
 undo();assert.deepEqual(scene.cams,initial)
 console.log('PASS 原版手柄实拖：Esc、移动、Shift 旋转、双机位等比缩放、一次撤销；导出 EXR 为真实缩放深度')
 U.modelTools.anchor='center'
 const centroidAt=(f)=>{
   const d=f.d
   let x=0,y=0,z=0,n=0
   for(let i=0;i<d.length;i++)if(d[i]>0){
     x+=(i%k.width+.5-k.cx)/k.fx*d[i];y+=(k.cy-Math.floor(i/k.width)-.5)/k.fy*d[i];z-=d[i];n++
   }
   return new Vector3(x/n,y/n,z/n).applyQuaternion(qOf(f.pose)).add(new Vector3(...location(f.pose)))
 }
 const mean=()=>sources().reduce((sum,f)=>sum.add(centroidAt(f)),new Vector3()).multiplyScalar(.5)
 const oldCentre=mean()
 assert(appStage.scaleReferences(two(),2))
 close(mean().toArray(),oldCentre.toArray())
 err(member().pose.x-member(0).pose.x,4)
 assert.equal(member().scale,2)
 assert(appStage.scaleReferences(two(),3))
 close(mean().toArray(),oldCentre.toArray(),1e-5)
 assert.equal(member(0).scale,3)
 err(member(0).pose.depth,30)
 appStage.cameraHandles(two());close(g.frame.pivot.toArray(),oldCentre.toArray(),1e-5)
 const activeCam=member()
 const firstPose=structuredClone(activeCam.pose)
 const second=store.get('next')
 modules.adoptPlacement(activeCam,second)
 assert.equal(activeCam.scale,1.25)
 assert.deepEqual(activeCam.placements.origin,{pose:firstPose,scale:3})
 activeCam.pose.x=19
 modules.adoptPlacement(activeCam,store.get('origin'))
 assert.equal(activeCam.scale,3)
 close(location(activeCam.pose),location(firstPose))
 modules.adoptPlacement(activeCam,second)
 err(activeCam.pose.x,19)
 assert.equal(member(0).placements,undefined)
 assert.equal(originalScaleAsset.pose.x,-1)
 activeCam.locked=true;appStage.cameraHandles(two())
 assert.equal(g.layer.hidden,true);assert.equal(appStage.scaleReferences(two(),4),false)
 activeCam.locked=false;activeCam.enabled=false
 assert.equal(appStage.scaleReferences(two(),4),false)
 const currentPreview=appStage.scalePreview
 activeCam.enabled=true
 appStage.previewScale(two(),2.5)
 assert.equal(appStage.preview(activeCam).previewScale,2.5)
 assert.equal(activeCam.scale,1.25)
 appStage.previewScale(null)
 assert.equal(appStage.preview(activeCam).previewScale,undefined)
 console.log('PASS 深度质心轴心、数值缩放、历史版本独立、锁定和停用守卫；待拍及纯 RGB 不创建深度')

 const real=JSON.parse(readFileSync(teaRoot+'/cameras.json'))[4]
 const c05=camera('05',poseFrom(real),'origin')
 scene.cams.push(c05);scene.selection={type:'cam',id:'05'}
 U.modelTools.anchor='origin'
 const w05=new Vector3(...location(c05.pose))
 set(rig,modules.looking(w05.clone().add(new Vector3(3,4,7)),w05,32))
 document.body.insertAdjacentHTML('beforeend','<input data-input="st:pose:x" value="15.7191"/><input data-input="st:pose:y" value="7.4876"/>')
 appStage.cameraHandles(c05)
 const yAxis=startDrag('axis1')
 pointer('pointermove',yAxis.clone().add(new Vector2(0,54)))
 assert.notEqual($('[data-input="st:pose:y"]').value,'7.4876')
 document.dispatchEvent(new window.KeyboardEvent('keydown',{code:'Escape',bubbles:true,cancelable:true}))
 assert.equal($('[data-input="st:pose:x"]').value,'15.7191')
 assert.equal($('[data-input="st:pose:y"]').value,'7.4876')
 assert.deepEqual(location(c05.pose),real.extrinsics.position)
 console.log('PASS 竹林茶楼 05 拖动 Y 后 Esc，原值 15.7191 / 7.4876 及完整外参均恢复')
 const calls=[]
 const glTarget={target:null,getRenderTarget(){return this.target},setRenderTarget(v){this.target=v},
   setViewport(){},readRenderTargetPixels(rt,x,y,w,h,arr){
     calls.push([rt,rt.texture.colorSpace])
     new Float32Array(arr.buffer).fill(4.25)
   }}
 window.HTMLCanvasElement.prototype.getContext=()=>({createImageData(w,h){return{data:new Uint8ClampedArray(w*h*4)}},putImageData(){}})
 globalThis.ImageData=class{constructor(data,w,h){this.data=data;this.width=w;this.height=h}}
 const shot={gl:glTarget,api,canvas,offRig:new ViewfinderCamera(),renderScene(){}}
 const capture=pass=>Stage.prototype.capture.call(shot,basePose,{pass,width:16,height:9,layer:'cloud',refs:[]})
 const basePose=member().pose
 capture('rgb');assert.equal(capture('depth').depth[12],4.25);capture('rgb')
 assert.equal(calls[0][0],calls[2][0]);assert.notEqual(calls[0][0],calls[1][0])
 assert.equal(calls[0][1],T.SRGBColorSpace);assert.equal(calls[1][1],T.NoColorSpace)
 assert.equal(glTarget.getRenderTarget(),null)
 console.log('PASS RGB → Depth → RGB 分离附件，线性深度字节回读为 4.25 m，恢复上一个渲染目标')
} catch(e){ console.error(e.message,e.stack?.split('\n').slice(1,5).map(x=>x.slice(-130)));process.exitCode=1 }
finally{window.close()}
