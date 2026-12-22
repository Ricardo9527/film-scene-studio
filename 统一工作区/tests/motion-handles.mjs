// Exercise the actual native hit paths, pointer dispatch, snap endpoints and
// the offline motion module's checkout/fork. Only the GPU canvas is replaced.
import {createRequire} from 'node:module'
import assert from 'node:assert/strict'
import {bundle} from './model-run.mjs'
const require=createRequire(import.meta.url)
const {JSDOM}=require(process.env.JSDOM||'jsdom')
const {window}=new JSDOM('<!doctype html><body><div id="stage" tabindex="0"><div id="view"><canvas id="world"></canvas></div></div><aside id="leftBody"></aside><aside id="rightBody"></aside><div id="dockBody"></div><div id="moActions"></div><dialog id="dlg"></dialog><div id="pop" hidden></div></body>',{pretendToBeVisual:true})
const {document}=window,queue=new Map()
let raf=0
Object.assign(globalThis,{window,document,matchMedia:()=>({matches:false}),innerWidth:1400,innerHeight:1024,
 requestAnimationFrame:fn=>{queue.set(++raf,fn);return raf},cancelAnimationFrame:id=>queue.delete(id)})
const runFrames=()=>{
 const callbacks=Array.from(queue.values());queue.clear()
 for(const fn of callbacks)fn(performance.now()+250)
}
window.Element.prototype.scrollIntoView=()=>{}
const $=key=>document.querySelector(key),all=key=>[...document.querySelectorAll(key)]
const M=await bundle("export * from './motionHandles.js';export * from './motion-path.js';export {default as createMotion} from './motion.js';export {qOf,angles,location} from './core.js';export * as T from '@film/vendor/three.module.js';export {handles as theme} from '@film/studio-theme.js';export {createHistory} from './history.js'")
const {MotionHandles,motionHandleItems,motionPointPose,applyHandleDraft,makePath,writePose,getPose,touch,resetOffsets,exportPath,location,qOf,T}=M
const {Vector2,Vector3,Quaternion,Raycaster}=T
const w=1024,h=768,box={left:44,top:37,width:w,height:h,right:44+w,bottom:37+h}
const canvas=$('#world'),view=$('#view'),colors=new Set()
let captured=null
Object.defineProperties(canvas,{clientWidth:{value:w},clientHeight:{value:h}})
canvas.width=w*2;canvas.height=h*2
canvas.getBoundingClientRect=view.getBoundingClientRect=()=>box
canvas.setPointerCapture=id=>{captured=id}
canvas.hasPointerCapture=id=>captured===id
canvas.releasePointerCapture=id=>{if(captured===id)captured=null}
window.HTMLCanvasElement.prototype.getContext=()=>new Proxy({},{
 get:(o,k)=>o[k]??(()=>{}),
 set:(o,k,v)=>{if(k==='strokeStyle'||k==='fillStyle')colors.add(v);o[k]=v;return true}
})
const camera=new T.PerspectiveCamera(43,w/h,.01,250)
camera.position.set(7,6,13);camera.lookAt(0,1.3,0);camera.updateMatrixWorld()
const overhead=new T.OrthographicCamera(-8,8,6,-6,.01,100)
overhead.position.set(0,30,0);overhead.up.set(0,0,-1);overhead.lookAt(0,0,0);overhead.updateMatrixWorld()
const stage={canvas,view,viewCamera:camera,gpu:true,
 project(v){const p=new Vector3(v.x,v.y,v.z).project(this.viewCamera);return {x:w*(1+p.x)/2,y:h*(1-p.y)/2,ok:p.z>=-1&&p.z<=1}},
 pick(x,y){const ray=new Raycaster();ray.setFromCamera(new Vector2(x*2/w-1,1-y*2/h),this.viewCamera);return ray}
}
const base={x:-2,y:1.3,z:0,pitch:0,yaw:0,roll:0,lens:35,depth:8}
const pose=v=>new Vector3(...location(v))
const attitude=(p,q,eps=1e-6)=>assert.ok(qOf(p).angleTo(q)<eps,'camera rotation differs')
const near=(a,b,eps=1e-7)=>assert.ok(Math.abs(a-b)<eps,String(a)+' vs '+b)
const samePoint=(a,b,eps=1e-6)=>assert.ok(a.distanceTo(b)<eps,a.toArray()+' vs '+b.toArray())
const fixture=()=>{
 const p=makePath(1,'门前缓推',base,6,24)
 writePose(p,{...base,x:0,y:1.45,z:.2,yaw:12,pitch:-3,roll:4,lens:43},['pos','aim','roll','lens'],72)
 writePose(p,{...base,x:2,y:1.5,z:.4,yaw:24,pitch:3,roll:5,lens:55},['pos','aim','roll','lens'],144)
 p.t=144;p.view='outside';p.outside={...base,x:7,y:6,z:13}
 p.keys.x[2].name='第三点';p.keys.x[2].custom='keep';p.keys.lens[2].K={width:1280,height:720,fx:1900,fy:1910,cx:608,cy:404}
 touch(p);return p
}
const fmt={width:720,height:1280}
const at=(p,t)=>getPose(p,t,null,fmt)
const exported=(p,t)=>JSON.parse(exportPath(p,'实测',getPose,fmt)).cameras[t]
const stateFor=p=>({id:'night',name:'夜景',movie:true,paths:[p],pid:p.id,seq:2,format:0,selection:{type:'path',id:p.id},cams:[]})
const U={showCams:true,gizmoScale:1,layer:'geo',left:'paths',right:'props',modelTools:{space:'world',anchor:'origin',snap:false,step:.25}}
let p=fixture(),changes=0,edits=[],stops=0,clicks=[],options,controller
const api={S:stateFor(p),U,stage,$,all,path:()=>p,rig:{stop(){}},stop(){api.play=false;stops++},play:false,
 model:{controls:{step:()=>U.modelTools.step}},redraw(){changes++}}
const callbacks={sample:at,changed(){changes++;controller.update(p,options)},commit(source,draft,label){
 assert.equal(source,p)
 edits.push({label,snapshot:structuredClone(source),draft:structuredClone(draft)})
 assert.equal(applyHandleDraft(source,draft),true)
},click(t,event,count){clicks.push([t,count])}}
const select=(times=[],whole=false)=>{
 options={enabled:true,whole,times}
 controller.update(p,options)
}
const replace=path=>{p=path;api.S=stateFor(path);select()}
const keyValue=(k,t)=>p.keys[k].find(row=>row.t===t)?.v
const gizmo=()=>controller.gizmo
const handle=name=>{
 const row=gizmo().paths.find(v=>v.handle.name===name)
 assert.ok(row,'missing '+name+' '+gizmo().paths.map(v=>v.handle.name))
 const pt=row.path.length===2?row.path[0].clone().lerp(row.path[1],.62):row.path[Math.floor(row.path.length/2)]
 assert.equal(gizmo().hit(pt)?.name,name,'wrong hit '+name)
 return pt
}
let serial=1
function pointer(type,pt,attrs={}){
 const event=new window.MouseEvent(type,{bubbles:true,cancelable:true,button:0,buttons:type==='pointerup'?0:1,clientX:box.left+pt.x,clientY:box.top+pt.y,...attrs})
 Object.defineProperty(event,'pointerId',{value:serial})
 canvas.dispatchEvent(event)
 return event
}
function begin(name,attrs={}){
 serial++
 const start=handle(name)
 const event=pointer('pointerdown',start,attrs)
 assert.ok(controller.dragging,name+' drag did not start')
 assert.ok(event.defaultPrevented)
 assert.equal(captured,serial)
 return start
}
const keydown=code=>window.dispatchEvent(new window.KeyboardEvent('keydown',{code,bubbles:true,cancelable:true}))
function end(pt,attrs={}){
 pointer('pointerup',pt,attrs)
 assert.ok(!controller.dragging);assert.equal(captured,null);runFrames()
}
const moved=(p,dx,dy)=>p.clone().add(new Vector2(dx,dy))
try{
 controller=new MotionHandles(api,callbacks)
 controller.update(null)
 assert.equal(gizmo().layer.hidden,true)
 select([144])
 assert.equal(gizmo().items[0].t,144)
 assert.ok(!gizmo().paths.some(a=>a.handle.mode==='scale'))
 assert.ok(M.theme.axes.every(c=>colors.has(c)))
 const center=handle('free0'),wanted=stage.project(at(p,144))
 near(center.x,wanted.x);near(center.y,wanted.y)
 const baseSize=gizmo().size
 U.gizmoScale=2.5;select([144]);near(gizmo().size,baseSize*2.5);U.gizmoScale=1;select([144])
 api.play=true
 pointer('pointerdown',new Vector2(4,5));assert.equal(api.play,true)
 pointer('pointerdown',center);pointer('pointermove',moved(center,25,10));pointer('pointerup',center)
 assert(!controller.dragging);assert.equal(api.play,true);assert.equal(stops,0);assert.equal(edits.length,0)
 api.play=false
 const down=begin('free0');assert.equal(stops,1)
 end(down);assert.equal(edits.length,0);assert.deepEqual(clicks.at(-1),[144,1])
 end(begin('free0'));assert.deepEqual(clicks.at(-1),[144,2])
 const baseline=structuredClone(p)
 const end3=moved(begin('axis0'),53,0)
 pointer('pointermove',end3)
 const last=controller.display(p)
 assert.notEqual(last,p);assert.deepEqual(p,baseline)
 assert.notEqual(at(last,144).x,2)
 near(at(last,144).y,1.5);near(at(last,144).z,.4)
 const finalJSON=exported(last,144)
 end(end3)
 assert.equal(edits.length,1)
 assert.deepEqual(exported(p,144),finalJSON)
 assert.deepEqual(p.keys.x.map(k=>k.t),[0,72,144])
 assert.equal(p.keys.x.at(-1).custom,'keep')
 assert.equal(p.keys.x.at(-1).name,'第三点')
 assert.equal(keyValue('x',72),0)
 assert.deepEqual(p.keys.lens,baseline.keys.lens)
 assert.deepEqual(p.outside,baseline.outside)
 assert.equal(p.t,144)
 console.log('PASS 末帧 144 是第 3 空间点，原版颜色、全局比例、中心点单双击、命中才暂停，预览与相机导出一致')
 let before=structuredClone(p)
 const startRotate=begin('rotate1')
 const d=gizmo().drag,around=d.frame.directions[1].clone()
 const rotationEnd=moved(startRotate,25,-10)
 pointer('pointermove',rotationEnd)
 assert.ok(Math.abs(d.angle)>.001)
 const expected=qOf(at(p,144)).premultiply(new Quaternion().setFromAxisAngle(around,d.angle))
 const newPose=at(controller.display(p),144)
 attitude(newPose,expected)
 end(rotationEnd)
 attitude(at(p,144),expected)
 samePoint(pose(at(p,144)),pose(newPose))
 assert.deepEqual(p.keys.x,before.keys.x)
 assert.deepEqual(p.keys.lens,before.keys.lens)
 near(keyValue('yaw',72),12)
 select([72,144])
 const oldTimes=[at(p,72),at(p,144)]
 const planeEnd=moved(begin('plane1'),44,26)
 pointer('pointermove',planeEnd)
 const preview=controller.display(p)
 const offsets=[72,144].map((t,i)=>pose(at(preview,t)).sub(pose(oldTimes[i])))
 near(offsets[0].y,0);samePoint(offsets[0],offsets[1])
 assert.ok(Math.abs(offsets[0].x)>.001&&Math.abs(offsets[0].z)>.001)
 end(planeEnd);assert.equal(edits.length,3)
 near(at(p,0).x,-2)
 U.modelTools.anchor='center';select([72,144])
 const middle=pose(at(p,72)).add(pose(at(p,144))).multiplyScalar(.5)
 samePoint(gizmo().frame.pivot,middle)
 const rotEnd=moved(begin('rotate0'),-22,14)
 pointer('pointermove',rotEnd);end(rotEnd)
 samePoint(pose(at(p,72)).add(pose(at(p,144))).multiplyScalar(.5),middle)
 console.log('PASS 手动点转向和多选平面移动、绕共同中心旋转，镜头和未选点不变')
 U.modelTools.anchor='origin';U.modelTools.space='local'
 select([72])
 attitude(at(p,72),gizmo().frame.orientation)
 near(Math.abs(gizmo().frame.directions[0].dot(new Vector3(1,0,0).applyQuaternion(qOf(at(p,72))))),1)
 U.modelTools.space='world';U.modelTools.snap=true
 select([72])
 const previous=at(p,72)
 const snapEnd=moved(begin('axis0'),62,0)
 pointer('pointermove',snapEnd)
 const target=gizmo().drag.targetOffset.x
 assert.ok(Math.abs(target)>.1);near(target/.25,Math.round(target/.25))
 runFrames();near(at(controller.display(p),72).x,previous.x+target)
 end(snapEnd)
 near(at(p,72).x,previous.x+target)
 const startTurn=begin('rotate1')
 const snapped=moved(startTurn,-60,35)
 pointer('pointermove',snapped,{shiftKey:true});assert.equal(gizmo().drag.snap,true)
 const theta=gizmo().drag.targetAngle
 runFrames()
 near(gizmo().drag.angle,theta)
 const snappedPose=at(controller.display(p),72)
 end(snapped,{shiftKey:true})
 attitude(at(p,72),qOf(snappedPose))
 U.modelTools.snap=false
 console.log('PASS 物体坐标系、网格吸附、Shift 旋转角度吸附与终值')
 for(const type of ['Esc','blur','pointercancel','lostpointercapture','locked','scene']){
  select([72])
  const state=structuredClone(p),history=edits.length
  const point=moved(begin('free0'),40,29)
  pointer('pointermove',point)
  assert.notEqual(controller.display(p),p)
  if(type==='Esc')keydown('Escape')
  else if(type==='blur')window.dispatchEvent(new window.Event('blur'))
  else if(type==='locked'){p.locked=true;controller.update(p,options);p.locked=false}
  else if(type==='scene'){api.S=stateFor(p);controller.update(p,options)}
  else pointer(type,point)
  assert.ok(!controller.dragging,type)
  assert.equal(controller.display(p),p)
  assert.deepEqual(p,state);assert.equal(edits.length,history)
 }
 p.keys.x.at(-1).locked=true
 select([144]);assert.ok(gizmo().layer.hidden)
 select([],true);assert.ok(gizmo().layer.hidden)
 delete p.keys.x.at(-1).locked
 p.keys.x[1].hidden=true;select([72]);assert.ok(gizmo().layer.hidden)
 delete p.keys.x[1].hidden
 p.keys.yaw[1].aim={mode:'point',point:[1,2,-5]};touch(p)
 select([72]);assert.ok(gizmo().paths.every(x=>x.handle.mode!=='rotate'))
 const trans=moved(begin('axis1'),0,21);pointer('pointermove',trans);end(trans)
 assert.equal(p.keys.yaw[1].aim.mode,'point')
 console.log('PASS Esc、失焦、指针取消、捕获丢失、锁定、同编号场景切换均不提交，注视约束保留')
 replace(fixture());select([],true)
 const whole=structuredClone(p)
 const movedPath=moved(begin('axis1'),0,-46)
 pointer('pointermove',movedPath)
 const a=controller.display(p),seq=JSON.parse(exportPath(a))
 end(movedPath)
 assert.deepEqual(p.keys,whole.keys)
 assert.deepEqual(JSON.parse(exportPath(p)),seq)
 for(const t of [0,72,144])near(at(p,t).y,at(whole,t).y+p.transform.y)
 const beforeScale=pose(at(p,144)).distanceTo(pose(at(p,0)))
 const scale=moved(begin('scale0'),30,0)
 pointer('pointermove',scale);end(scale)
 const {sx,sy,sz}=p.transform
 assert.ok(Math.abs(sx-1)>.1);near(sx,sy);near(sx,sz)
 near(pose(at(p,144)).distanceTo(pose(at(p,0))),beforeScale*sx)
 for(const modifier of ['altKey','metaKey']){
  const k={[modifier]:true},prev={...p.transform},pt=moved(begin('scale0',k),25,0)
  pointer('pointermove',pt,k);end(pt,k)
  assert.notEqual(p.transform.sx,prev.sx)
  near(p.transform.sy,prev.sy);near(p.transform.sz,prev.sz)
 }
 const turnWhole=moved(begin('rotate1'),24,14)
 pointer('pointermove',turnWhole);end(turnWhole)
 assert.ok(Math.abs(p.transform.yaw)>1)
 select([144]);const shift=moved(begin('axis0'),35,7)
 pointer('pointermove',shift)
 const lastKey=at(controller.display(p),144)
 end(shift)
 samePoint(pose(at(p,144)),pose(lastKey))
 assert.equal(p.keys.x.length,3)
 console.log('PASS 整轨移动、默认等比、Option 与 Cmd 单轴、整体旋转后再换算局部键')
 const orbit=makePath(2,'环绕',base,6,24,'orbit');orbit.radius=4;orbit.closed=true;resetOffsets(orbit)
 replace(orbit);select([],true)
 samePoint(gizmo().frame.pivot,new Vector3(-2,1.3,-3))
 const orbitEnd=moved(begin('plane1'),20,17)
 pointer('pointermove',orbitEnd)
 const previewOrbit=JSON.parse(exportPath(controller.display(p)))
 end(orbitEnd)
 assert.deepEqual(previewOrbit,JSON.parse(exportPath(p)))
 assert.equal(previewOrbit.cameras.length,145)
 assert.ok(pose(at(p,0)).distanceTo(pose(at(p,144)))>.1)
 const pivot=gizmo().items[0].group.position.clone()
 p.radius=6;touch(p);select([],true)
 samePoint(gizmo().frame.pivot,pivot)
 for(let t=0;t<=144;t++)near(pose(at(p,t)).distanceTo(pivot),6)
 stage.viewCamera=overhead;stage.gpu=false
 select([],true)
 const oldPoint=pose(at(p,12)),planEnd=moved(begin('free0'),40,25)
 pointer('pointermove',planEnd);end(planEnd)
 const diff=pose(at(p,12)).sub(oldPoint)
 near(diff.x,40/64);near(diff.z,25/64);near(diff.y,0)
 stage.viewCamera=camera;stage.gpu=true
 console.log('PASS 环绕圆心始终有效，145 帧不重帧，修改半径保持整圈变换，正交平面自由拖动')
 // Changing the progress function cannot turn a key into the next
 // frame or silently turn it into the interpolated position being viewed.
 replace(fixture())
 p.pace='preset';p.preset='easeIn';touch(p)
 assert.notEqual(at(p,72).x,keyValue('x',72))
 samePoint(pose(motionPointPose(p,72)),new Vector3(0,1.45,.2))
 select([72]);const keyEnd=moved(begin('axis2'),-16,12)
 pointer('pointermove',keyEnd)
 const previewKey=motionPointPose(controller.display(p),72)
 end(keyEnd)
 samePoint(pose(motionPointPose(p,72)),pose(previewKey))
 near(at(p,144).z,.4)
 const baked=await M.readPath({name:'source.json',text:async()=>exportPath(fixture())},7,base)
 const samples=structuredClone(baked.recording)
 replace(baked);select([144]);assert.ok(gizmo().layer.hidden)
 select([],true);const shifted=moved(begin('axis1'),0,-20)
 pointer('pointermove',shifted)
 const seqDraft=JSON.parse(exportPath(controller.display(baked)))
 end(shifted)
 assert.deepEqual(baked.recording,samples)
 assert.deepEqual(JSON.parse(exportPath(baked)),seqDraft)
 console.log('PASS 曲线调速后的空间键命中及导入轨迹整轨变换，原始采样未改')
 replace(fixture())
 p.transform.x=.113;p.transform.y=.18;touch(p)
 U.modelTools.snap=true;U.modelTools.gridRef='absolute';U.modelTools.alignment='world'
 select([144])
 const pick=handle('axis0'),priorStops=stops
 api.play=true
 // Even before the next paint a hot handle must not grab a navigation drag.
 pointer('pointerdown',pick)
 assert.equal(controller.dragging,false);assert.equal(stops,priorStops)
 select([144]);assert(gizmo().layer.hidden);assert.equal(gizmo().hover,null)
 pointer('pointerdown',{x:509,y:445});pointer('pointermove',{x:546,y:457});pointer('pointerup',{x:546,y:457})
 assert.equal(stops,priorStops);assert.equal(controller.dragging,false)
 api.play=false;select([144]);assert(!gizmo().layer.hidden)
 console.log('PASS 播放时原手柄热区和蓝轴下方左拖不拦截，暂停后重启编辑')
 api.spaceHeld=true
 pointer('pointerdown',pick)
 assert.equal(controller.dragging,false)
 assert.equal(stops,priorStops)
 api.spaceHeld=false
 const absolute=moved(begin('axis0'),68,3)
 pointer('pointermove',absolute);end(absolute)
 const actual=at(p,144)
 near(actual.x/.25,Math.round(actual.x/.25));near(actual.y,1.5+.18)
 const baselineAbs=structuredClone(p)
 const rawEnd=moved(begin('axis0'),54,0)
 pointer('pointermove',rawEnd,{shiftKey:true})
 const free=at(controller.display(p),144).x
 assert.ok(Math.abs(free/.25-Math.round(free/.25))>.001)
 keydown('Space')
 assert.ok(!controller.dragging)
 assert.deepEqual(p,baselineAbs)
 U.modelTools.alignment='parent';U.modelTools.gridRef='relative'
 p.transform.yaw=32
 touch(p);select([144])
 const parentDelta=moved(begin('free0'),57,28)
 const beforeSnap=pose(at(p,144))
 pointer('pointermove',parentDelta);end(parentDelta)
 const delta=pose(at(p,144)).sub(beforeSnap).applyQuaternion(qOf(p.transform).invert())
 for(const k of ['x','y','z'])near(delta[k]/.25,Math.round(delta[k]/.25))
 Object.assign(U.modelTools,{snap:false,gridRef:'relative',alignment:'world',anchor:'bottom'})
 select([0,72,144])
 near(gizmo().frame.pivot.y,Math.min(...[0,72,144].map(t=>at(p,t).y)))
 assert.equal(motionHandleItems(p,{times:[144]})[0].t,144)
 assert.equal(motionHandleItems(p,{times:[2]}).length,0)
 p.keys.x[1].locked=true
 assert.equal(motionHandleItems(p,{whole:true}).length,0)
 delete p.keys.x[1].locked
 U.modelTools.anchor='origin'
 console.log('PASS 空格平移优先、拖动中空格取消、绝对网格、Shift 临时取消吸附、父级坐标网格和底部中心')
 controller.dispose()

 // Drive the actual motion.js checkout route including first-edit versioning.
 const source=fixture()
 source.submitted=true;source.takes=['video-01'];source.selected='video-01'
 const state=stateFor(source),project={id:'fixture',scenes:{night:state}},history=M.createHistory(()=>project)
 const logs=[],forks=[],transactions=[]
 let motion
 const current=()=>state.paths.find(q=>q.id===state.pid)
 const ui={
   ...api,S:state,U,scenes:project.scenes,changes:history,path:current,dlg:$('#dlg'),h:String,short:String,gap:'',sep:'',icon:()=>'',btn:()=>'',ib:()=>'',chevron:'',toastMsg:m=>logs.push(m),
   stop:()=>ui.play=false,remember:label=>{transactions.push(label);history.remember(label,state)},
   onMotionEdit:(old,next)=>forks.push([old.id,next.id]),
   physical:()=>motion.sample(motion.display(current())),outside:()=>current().view==='outside',
   render:()=>motion.update(),redraw:()=>motion.update(),rightHTML(){},leftHTML(){},dockHTML(){},
   toScreen:v=>stage.project(v),seek(t){current().t=t;current().draft=null},transition(){}
 }
 motion=M.createMotion(ui);ui.motion=motion;motion.init();motion.ready();motion.update()
 const hit=()=>({kind:'key',pathId:current().id,t:144,index:2,frame:144,point:location(at(current(),144))})
 let picked=0
 const grab=e=>{if(!e.defaultPrevented&&motion.beginPoint(hit(),e))picked++}
 document.addEventListener('pointerdown',grab)
 const grabThird=()=>{
  serial++
  const center=stage.project(motion.pickedPoint(current(),144))
  const start=new Vector2(center.x+11,center.y+2)
  pointer('pointerdown',start)
  assert.ok(motion.busy)
  return start
 }
 const from=grabThird()
 assert.equal(picked,1)
 assert.ok(motion.selection.some(k=>k.t===144&&k.group==='pos'))
 pointer('pointermove',moved(from,38,-7))
 assert.ok(motion.visualState.preview)
 assert.equal(state.paths.length,1)
 keydown('Escape')
 assert.equal(motion.visualState.preview,null)
 assert.equal(state.paths.length,1);assert.equal(transactions.length,0)
 const third=grabThird(),later=moved(third,39,-9)
 pointer('pointermove',later)
 assert.equal(current(),source)
 const check=JSON.parse(motion.exportPath(motion.display(source)))
 pointer('pointerup',later)
 assert.equal(transactions.length,1);assert.equal(state.paths.length,2)
 const newPath=current()
 assert.notEqual(newPath.id,source.id)
 assert.deepEqual(newPath.takes,[]);assert.deepEqual(source.takes,['video-01'])
 assert.equal(source.selected,'video-01');assert.equal(source.keys.x.at(-1).v,2)
 assert.equal(newPath.keys.x.length,3);assert.equal(newPath.keys.x.at(-1).t,144)
 assert.deepEqual(JSON.parse(motion.exportPath(newPath)).cameras,check.cameras)
 assert.equal(newPath.t,144)
 const second=grabThird(),final=moved(second,-30,10)
 pointer('pointermove',final);pointer('pointerup',final)
 assert.equal(state.paths.length,2);assert.equal(forks.length,1)
 assert.equal(transactions.length,2)
 const undone=history.step(true,state)
 assert.deepEqual(JSON.parse(motion.exportPath(undone.data.paths[1])).cameras,check.cameras)
 const firstUndo=history.step(true,undone.data)
 assert.equal(firstUndo.data.paths.length,1)
 assert.deepEqual(firstUndo.data.paths[0].takes,['video-01'])
 document.removeEventListener('pointerdown',grab)
 motion.resetTransient()
 console.log('PASS 从未选中的第三点直接拖动，真实 checkout、取消不分叉、提交仅分叉一次、导出和两步撤销')
}catch(error){console.error(error.message,error.stack?.split('\n').slice(0,8).map(l=>l.slice(-138)));process.exitCode=1}
