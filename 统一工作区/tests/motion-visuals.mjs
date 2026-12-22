// Offline browser-coordinate and 3D scene tests. The native counterpart is
// the pre-Studio Viewfinder implementation kept in the test fixtures.
import {readFileSync} from 'node:fs'
import {execFileSync} from 'node:child_process'
import assert from 'node:assert/strict'
import {fileURLToPath} from 'node:url'
import {dirname,resolve} from 'node:path'
import {createRequire} from 'node:module'
import {bundle} from './model-run.mjs'
const here=dirname(fileURLToPath(import.meta.url))
execFileSync(process.execPath,[resolve(here,'path-native.mjs'),'--check'],{stdio:'inherit'})
const original=name=>readFileSync(resolve(here,'fixtures/legacy',name+'.js'),'utf8')
const historic=original('video-path').replaceAll("from './","from '@film/").replaceAll("import('./","import('@film/")
const wire=original('video-helpers')
assert.ok(wire.includes('const items=path.recorded?[]:seq.keys.map'))
const old=await bundle(historic)
const {T,V,N,M,C,L,Stage,intoRegion}=await bundle([
 "export * as T from '@film/vendor/three.module.js';export * as V from './motionVisuals.js';",
 "export * as C from './core.js';export * as L from './cameraLens.js';export * as M from './motion-path.js';",
 "export * as N from './motionNative.js';export {Stage} from './space.js';export {intoRegion} from './frustums.js';"
].join(''))
const {JSDOM}=createRequire(import.meta.url)(process.env.JSDOM||'jsdom')
const {window}=new JSDOM('<body><div id="view"><canvas></canvas></div><div id="pip" hidden><canvas></canvas></div></body>')
Object.assign(globalThis,{window,document:window.document})
const $=q=>document.querySelector(q)
const close=(a,b,eps=1e-6)=>assert.ok(Math.abs(a-b)<=eps,a+' ≠ '+b)
const vector=(a,b,eps=1e-6)=>a.forEach((v,i)=>close(v,b[i],eps))
const pos=p=>C.vec(C.location(p))
const base={x:0,y:1.65,z:3,lens:31.7,depth:3,yaw:0,pitch:0,roll:0}
const S={id:'v4test',paths:[],format:0,movie:true}
const U={layer:'geo',camSize:1,showCams:true,through:true,projection:'normal'}
const state={pointSel:null,drawing:false,picking:false,preview:null}
const camera=new T.PerspectiveCamera(45,1280/768,.04,500)
const stage=Object.create(Stage.prototype)
let chosen=null,external=true,requests=0
const api={U,S,stage,path:()=>chosen,redraw:()=>requests++,outside:()=>external,asset:()=>null,
 motion:{visualState:state,selection:[],sample:(p,t)=>M.getPose(p,t,null,C.outputOf(S)),timeOf:(p,t)=>t},
 physical:()=>api.motion.sample(state.preview||chosen,chosen.t),viewer:{opened:false},model:{hasMesh:()=>false,controls:{}},dlg:{open:false}}
Object.assign(stage,{api,ready:true,gpu:true,view:$('#view'),canvas:$('canvas'),pip:$('#pip canvas'),
 rig:{camera},w:1280,h:768,gh:768,gw:1280,ray:new T.Raycaster(),meshHit:()=>null,refresh:()=>requests++})
const v=stage.motionVisuals=new V.MotionVisuals(stage,api)
let time=1000
const prepare=()=>{stage.viewCamera.updateMatrixWorld();return v.prepare(stage.viewCamera,1280,768,time+=160)}
function activate(p,others=[]){chosen=p;S.paths=[p,...others];prepare();return v.row}
function aim(eye=[4,6,10],center=[0,1.65,0]){
 camera.position.fromArray(eye);camera.lookAt(...center);camera.updateProjectionMatrix();camera.updateMatrixWorld()
}
function sampleAt(point){const p=stage.project(point);return stage.motionAt(p.x,p.y)}
function orbit(basePose,tilt=0){
 const p=M.makePath(1,'环绕',basePose,119/30,30,'orbit')
 p.radius=3;p.tilt=tilt;p.closed=true;M.resetOffsets(p)
 return p
}
function manual(id=2){
 const p=M.makePath(id,'推进',{...base,x:-3},2,24)
 M.writePose(p,{...base,z:3},['pos'],24)
 M.writePose(p,{...base,x:3},['pos'],48)
 p.targets=[[-2,1.65,-.5],[0,1.65,-2],[2,1.65,-1]]
 p.keys.lookAt=[{t:0,v:0,ease:'linear'},{t:48,v:1,ease:'linear'}]
 p.keys.yaw[0].aim={mode:'legacy'}
 M.touch(p)
 return p
}
try{
 aim()
 for(const tilt of [0,25,-35]){
   const p=orbit(base,tilt)
   const native=old.sequence({root:{position:C.location(base),quaternion:C.qOf(base).toArray()},keys:[],radius:3,tilt,
     count:120,closed:true,fov:2*Math.atan2(10.125,base.lens)*180/Math.PI},1280,720)
   const row=activate(p)
   assert.equal(row.bank.pick.count,120);assert.equal(row.frames.length,120)
   assert.equal(row.keys.length,0);assert.equal(row.trail.normal.geometry.attributes.position.count,120)
   assert.notDeepEqual(row.frames[0].point.toArray(),row.frames[119].point.toArray())
   for(const [i,f] of row.frames.entries()){
     vector(f.point.toArray(),native.keys[i].position)
     close(C.qOf(f.pose).angleTo(new T.Quaternion(...native.keys[i].quaternion)),0)
     const toward=f.point.clone().sub(new T.Vector3(0,1.65,0))
     close(toward.length(),3)
     close(C.forward(f.pose).dot(toward.normalize()),-Math.cos(tilt*Math.PI/180))
     const segments=f.lines;assert.equal(segments.length,48)
     const gateCenter=[0,1,2,3].map(j=>new T.Vector3().fromArray(segments,j*12+3)).reduce((a,b)=>a.add(b)).multiplyScalar(.25)
     close(gateCenter.distanceTo(f.point),.4)
     vector(gateCenter.sub(f.point).normalize().toArray(),C.forward(f.pose).toArray())
   }
 }
 console.log('PASS 旧 Viewfinder 对照 · 120 帧 × 30 fps，半径 3，倾角 0 / 25 / −35，逐帧位置、朝向和短视锥一致；不重首帧')
 const orb=activate(orbit(base))
 assert.equal(v.badges.size,0)
 const hits=new Set()
 for(const f of orb.frames){
   const hit=sampleAt(f.point)
   if(hit?.kind==='orbit')hits.add(hit.frame)
 }
 assert.equal(hits.size,120)
 assert.equal(orb.trail.normal.visible,false)
 assert.equal(orb.bank.normal.normal.material.color.getHex(),0x676eae)
 const idx=Array.from(hits)[7]
 stage.hoverMotion({kind:'orbit',pathId:chosen.id,index:idx,frame:idx,t:idx})
 prepare()
 assert.equal(v.badges.size,1);assert.equal(v.labels.firstChild.textContent,String(idx+1))
 assert(v.row.bank.accent.normal.visible);stage.hoverMotion(null);prepare();assert(!v.badges.size)
 console.log('PASS 环绕真实拾取与悬停编号，默认仅在命中时显示标签，实测可命中',hits.size,'个不同帧')
 const p=manual(),other=manual(3)
 other.transform.x=6;other.transform.z=-6;M.touch(other)
 const row=activate(p,[other])
 assert.equal(v.rows.size,2);assert.equal(v.row.keys.length,3);assert.equal(v.row.frames.length,49)
 assert.equal(row.targetKeys.length,3);assert.equal(row.targetFrames.length,49)
 assert.equal(row.targetDots.normal.geometry.attributes.position.count,49)
 close(row.marks[0].core.normal.material.size,3.75)
 close(row.marks.at(-1).core.normal.material.size,4.8)
 close(row.trail.normal.material.size,2.7)
 v.prepare(camera,2560,1536,time+=160)
 close(row.marks[0].core.normal.material.size,7.5)
 close(row.marks.at(-1).core.normal.material.size,9.6)
 close(row.trail.normal.material.size,5.4)
 prepare()
 assert.equal(v.actor.body.pick.length,2)
 assert.deepEqual(v.actor.body.pick.map(q=>q.geometry.attributes.position.count),[222,373])
 assert.equal(v.actor.body.hidden.depthFunc,T.GreaterDepth)
 assert.equal(v.actor.body.shell.uniforms.uPixelExpand.value,2)
 const cols=row.trail.normal.geometry.attributes.color
 assert(cols.getX(0)<cols.getX(48))
 assert.equal(v.row.route.width,3);assert.equal(v.rows.get(3).route.width,1.7)
 assert(v.actor.guide.normal.visible);assert(v.actor.guide.normal.material.dashed)
 const points=v.row.marks.map(m=>m.item)
 for(const point of points){
   const hit=sampleAt(point.point)
   assert.equal(hit?.kind,point.kind,'wrong pick at '+point.kind+point.index+' '+JSON.stringify(hit))
   assert.equal(hit.index,point.index);assert.equal(hit.pathId,p.id)
 }
 const projected=stage.project(row.keys[1].point)
 stage.view.dispatchEvent(new window.MouseEvent('pointermove',{clientX:projected.x,clientY:projected.y}))
 assert.equal(v.hover?.t,24)
 api.motion.selection=[{group:'pos',t:24}];prepare();prepare()
 assert.equal(row.marks[1].core.normal.material.size,7.2)
 assert.equal(row.bank.accent.normal.visible,true)
 stage.view.dispatchEvent(new window.MouseEvent('pointerleave'));assert.equal(v.hover,null)
 stage.hoverMotion({kind:'key',pathId:p.id,index:NaN,t:0});prepare()
 assert.equal(v.hover.index,0);stage.hoverMotion(null)
 const inside=sampleAt(v.rows.get(3).keys[0].point)
 assert.equal(inside.pathId,other.id)
 other.hidden=true;prepare();assert.equal(v.rows.size,1)
 p.keys.x[1].hidden=true;M.touch(p);prepare();assert.equal(v.row.keys.length,2)
 p.keys.x[1].hidden=false;M.touch(p);prepare();assert.equal(v.row.keys.length,3)
 console.log('PASS 手动与注视各 49 个圆点，双网格 GLB、颜色方向、遮挡层、活动/非活动、选中粗线、树悬停和实际路径点命中')
 const actorCam=v.actor.body.pick[0]
 actorCam.geometry.computeBoundingBox()
 const bodyCenter=actorCam.geometry.boundingBox.getCenter(new T.Vector3()).applyMatrix4(actorCam.matrixWorld)
 const bodyHit=sampleAt(bodyCenter)
 assert.equal(bodyHit?.kind,'camera','camera mesh hit '+JSON.stringify(bodyHit))
 for(const fmt of [0,1,2,3])for(const size of [.25,1,4]){
   S.format=fmt;U.camSize=size
   const f=C.outputOf(S)
   const source={...base,K:{width:16,height:9,fx:18,fy:14,cx:6.25,cy:5.3125},roll:26,yaw:-42,pitch:6}
   const a=V.gateMatrix(source,f),direct=V.physicalGate(source,f,size)
   const {wires,hull}=await nativeGate(size)
   const generated=wires.flatMap(w=>w.clone().applyMatrix4(a).toArray())
   vector(direct,generated)
   const inv=C.matrix(source).invert(),K=L.intrinsicsFor(source,f.width,f.height)
   for(let corner=0;corner<4;corner++){
     const point=new T.Vector3().fromArray(direct,corner*12+3).applyMatrix4(inv)
     close(-point.z,.4*size)
     close(K.cx-point.x/point.z*K.fx,[0,f.width,f.width,0][corner])
     close(K.cy+point.y/point.z*K.fy,[0,0,f.height,f.height][corner])
   }
   hull.dispose()
 }
 S.format=0;U.camSize=1
 console.log('PASS 横竖四画幅 × 3 档尺寸，偏心光心、非方像素、横滚、模型命中和视锥拾取矩阵一致')
 const draft=M.transformPreview(p,{...p.transform,y:2})
 state.preview=draft;prepare();close(v.row.keys[0].point.y,p.base.y+2)
 state.preview=null;prepare();close(v.row.keys[0].point.y,p.base.y)
 assert(!p.transform.y)
 U.layer='plan'
 const plan=stage.orthoCamera=new T.OrthographicCamera(-6,6,3.6,-3.6,.1,100)
 plan.position.set(0,18,0);plan.up.set(0,0,-1);plan.lookAt(0,0,0)
 external=false;prepare()
 assert(v.visible)
 assert.equal(sampleAt(v.row.keys[1].point)?.t,24)
 const pip=$('#pip')
 pip.hidden=false;pip.getBoundingClientRect=()=>({left:0,right:1280,top:0,bottom:768})
 assert.equal(sampleAt(v.row.keys[1].point),null)
 pip.hidden=true;stage.meshHit=()=>({distance:1})
 assert(sampleAt(v.row.keys[1].point)?.occluded)
 U.through=false;prepare();assert.equal(sampleAt(v.row.keys[1].point),null)
 U.through=true;stage.meshHit=()=>null
 plan.near=20;plan.updateProjectionMatrix();prepare();assert.equal(sampleAt(v.row.keys[1].point),null);assert.equal(v.badges.size,0)
 plan.near=.01;plan.updateProjectionMatrix()
 stage.orthoCamera=null;U.layer='geo';prepare();assert(!v.visible);assert(v.labels.hidden)
 external=true;U.showCams=false;prepare()
 assert(!v.actor.group.visible);assert(!v.row.bank.normal.normal.visible);assert(v.row.route.normal.visible)
 state.drawing=true;prepare();assert(!v.visible)
 state.drawing=false;state.picking=true;prepare();assert.equal(sampleAt(row.keys[0].point),null)
 state.picking=false;S.movie=false;prepare();assert(!v.visible)
 console.log('PASS 临时变换、蓝图、近裁剪、遮挡与穿透、小窗阻挡、视角及绘制状态隔离')
 const gl={setViewport(){},setClearColor(){},clear(){},render(){}}
 let overlays=0
 const renderer={gl,api,drawCloud(){},splats:{},markers:{render(){}},motionVisuals:{render(){overlays++}}}
 S.movie=true;U.showCams=true
 for(const ui of [false,true])for(const pass of ['rgb','depth'])Stage.prototype.renderScene.call(renderer,camera,[],1280,720,true,'cloud',S,pass,ui)
 assert.equal(overlays,1)
 const region={frame:{position:[3,2,1],quaternion:[0,0,0,1]},halfExtents:[2,1,.5]}
 const worldToRegion=intoRegion(region)
 vector(new T.Vector3(5,1,.5).applyMatrix4(worldToRegion).toArray(),[1,-1,-1])
 assert.equal(intoRegion(null),null)
 console.log('PASS 运镜只进入主视口 RGB，离屏预览、导出及深度均不绘制。重点区域坐标换算正确')
} catch(e) {console.error(e.message,e.stack.split('\n').slice(1,6).map(x=>x.slice(-136)));process.exitCode=1}
finally{v.dispose();window.close()}
async function nativeGate(size){
 const shape=await import('../../Viewfinder/Web/video-helpers.js')
 return shape.frustum({width:2,height:2,fx:1,fy:1,cx:1,cy:1},size)
}
