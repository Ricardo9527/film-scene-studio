// Drive the production DOM handlers and camera controller with a deterministic
// frame clock. Stage.draw records both cameras instead of talking to a GPU.
import {createRequire} from 'node:module'
import {readFileSync} from 'node:fs'
import vm from 'node:vm'
import assert from 'node:assert/strict'
import {bundle} from './model-run.mjs'
const {JSDOM}=createRequire(import.meta.url)(process.env.JSDOM||'jsdom')
const {window}=new JSDOM('<div id="stage" tabindex="0"><div id="view"></div></div><div id="pip"><span id="pipLabel"></span></div><button data-a="play"></button><div id="pop" hidden></div><div id="mapWrap" hidden></div><dialog></dialog>',{pretendToBeVisual:true})
const document=window.document,$=q=>document.querySelector(q),view=$('#view'),no=()=>{}
view.setPointerCapture=no
document.elementFromPoint=(x,y)=>x>=0&&x<960&&y>=0&&y<540?view:document.body
Object.assign(globalThis,{window,document})
const C=await bundle("export * from './core.js';export {getPose,readyPath} from './motion-path.js';export {read,set,overview,looking} from './space.js';export {ViewfinderCamera,navigationKeys} from '@film/camera.js';export {normalizedWheelDelta} from '@film/film-space-navigation.js';export * as T from '@film/vendor/three.module.js'")
const src=readFileSync(new URL('../work/app.js',import.meta.url),'utf8')
const code=(a,b)=>{let i=src.indexOf(a),j=src.indexOf(b,i+1);assert(i>=0&&j>i,a);return src.slice(i,j)}
const S=C.scene('night',Array.from({length:5},(_,i)=>({no:'0'+(i+1),pose:{x:15,y:7,z:-22,yaw:95,pitch:-5,roll:0,lens:32,depth:5}})))
const p=C.readyPath(S.paths[0]),U={nav:'fly',projection:'normal',layer:'cloud',loop:true}
Object.assign(p,{view:'outside',submitted:true,selected:'saved',takes:['saved']});S.movie=true
const rig=new C.ViewfinderCamera(()=>5)
rig.navigate({mode:'fly',flySpeed:5.5})
rig.setViewport(960,540,true)
let time=1000,paint,edits=0,checkout=0,scheduled
const stage={w:960,h:540,gh:532,ready:true,draw:v=>paint=v,frameAt:()=>null,hit:()=>rig.orbitPivot.clone()}
const env={...C,window,document,studioWindow:true,touchPointer:false,scrubber:{active:false},$,S,U,stage,rig,view,allowed:()=>false,selectedKey:null,
  api:{outside:()=>p.view==='outside',U},motion:{sample:(q,t)=>C.getPose(q,t),auto:()=>edits++},
  player:{takeImage:()=>true,takeover:()=>checkout++},model:{controls:{canSelectSurface:()=>false}},pipeline:{},files:{},viewerKit:{},media:{},studio:{},
  loading:false,hideTip:no,pop:$('#pop'),dlg:$('dialog'),rightHTML:no,viewbar:{update:no},icon:()=>'',computeRefs:()=>[],cov:null,updateCoverage:no,
  clearTimeout:no,setTimeout:no,requestAnimationFrame:fn=>{scheduled=fn;return 1},performance:{now:()=>time}}
vm.createContext(env)
vm.runInContext([code('const path=()=>S.paths','const allowed='),code('let play=false','\n'),code('function nowCam()','function hideTip()'),code('function draw(){','function pins('),code('function seek(t,mark','function doAction('),code('const viewSurface=','\n'),code('const localXY=',"$('#dockBody').addEventListener"),code('function keyboard(e)','window.addEventListener(\'blur\'')].join('\n'),env)
const run=expr=>vm.runInContext(expr,env)
Object.assign(env.api,{finishMove:env.finishMove,updatePose:env.updatePose})
env.viewbar.lens=vm.runInContext('('+readFileSync(new URL('../work/viewbar.js',import.meta.url),'utf8').split(' function lens(')[1].split(' function turn(')[0].replace(/^/,'function lens(')+')',env)
const tick=ms=>{time+=ms;assert(scheduled);const cb=scheduled;scheduled=null;cb(time)}
const emit=(type,x,y,button,altKey=false)=>view.dispatchEvent(Object.assign(new window.MouseEvent(type,{button,altKey,clientX:x,clientY:y,bubbles:true,cancelable:true}),{pointerId:1}))
function drag(button,alt=false){emit('pointerdown',225,160,button,alt);emit('pointermove',258,192,button,alt);tick(84);emit('pointerup',258,192,button,alt)}
const key=(type,code)=>view.dispatchEvent(new window.KeyboardEvent(type,{code,bubbles:true,cancelable:true}))
const wheel=ctrlKey=>view.dispatchEvent(new window.WheelEvent('wheel',{deltaY:80,ctrlKey,cancelable:true,bubbles:true}))
const fingerprint=()=>JSON.stringify([p.keys,p.submitted,p.takes,p.selected,p.draft,p.takeover,S.paths.length])
const baseline=fingerprint()
try{
 p.outside=env.editView(p);C.set(rig,p.outside)
 env.togglePlay();tick(50)
 const rows=[]
 function check(name,fn){
  const before=C.read(rig),t=p.t
  fn();tick(60)
  assert.equal(run('play'),true,name)
  assert.notEqual(t,p.t,name)
  assert(!C.samePose(before,C.read(rig)),name)
  assert(C.samePose(p.outside,paint.pose),name)
  assert(C.samePose(C.getPose(p,p.t),paint.pip),name)
  assert.equal($('#pipLabel').textContent,C.stamp(p.t,p.fps))
  assert.equal(fingerprint(),baseline);assert.equal(edits+checkout,0)
  rows.push([name,t,p.t,$('#pipLabel').textContent])
 }
 const origin=rig.orbitPivot.clone()
 stage.hit=()=>origin.clone().addScalar(100)
 check('左拖环绕',()=>drag(0))
 assert(origin.distanceTo(rig.orbitPivot)<1e-8)
 stage.hit=()=>rig.orbitPivot.clone()
 check('右拖平移',()=>drag(2));check('中键转头',()=>drag(1));check('Option 转头',()=>drag(0,true))
 check('滚轮变焦',()=>wheel(false));check('Ctrl 滚轮推拉',()=>wheel(true))
 const pinch=(delta,phase='changed',x=150)=>window.filmStudioMagnify(delta,x,180,phase)
 const original=C.read(rig)
 pinch(0,'began',-5);pinch(.2);pinch(0,'ended')
 pinch(0,'began');pinch(.1,'changed',-5);pinch(.2);pinch(0,'ended')
 pinch(0,'began');pinch(0,'cancelled');pinch(.2)
 pinch(NaN,'none');pinch(-1,'none')
 env.dlg.open=true;pinch(.2,'none');env.dlg.open=false
 env.model.controls.dragging=true;pinch(.2,'none');env.model.controls.dragging=false
 assert.deepEqual(C.read(rig),original)
 U.layer='plan';U.plan={height:12};pinch(.2,'none');assert.equal(U.plan.height,10)
 U.layer='cloud';U.projection='iso';U.isoHeight=15;pinch(.25,'none');assert.equal(U.isoHeight,12)
 U.projection='normal';assert.deepEqual(C.read(rig),original)
 check('捏合推近，观察运镜继续播放',()=>{pinch(0,'began');pinch(.25);pinch(0,'ended')})
 assert(Math.abs(rig.viewDepth-original.depth/1.25)<1e-6)
 assert.equal(rig.focal,original.lens)
 check('捏合拉远',()=>pinch(-.2,'none'))
 assert(C.samePose(original,C.read(rig)))
 for(const code of ['KeyW','KeyA','KeyS','KeyD'])check(code,()=>{key('keydown',code);tick(125);key('keyup',code)})
 check('观察镜头 85 mm',()=>env.adjust('lens',85));assert(Math.abs(rig.focal-85)<1e-6)
 tick(6200);assert.equal(p.t,Math.floor((time-1000)*24/1000)%145)
 U.loop=false;tick(6400);assert.equal(p.t,144);assert.equal(run('play'),false)
 env.togglePlay();tick(90);assert.equal(p.t,2)
 env.seek(72);assert(!run('play'));assert.equal(p.t,72)
 p.view='shot';env.togglePlay();tick(85);assert.equal(p.t,74);assert(C.samePose(C.read(rig),C.getPose(p,p.t)))
 drag(0);assert(!run('play'));assert.equal(checkout,1)
 console.table(rows)
 console.log('PASS 原事件链路、时间线与小窗同步，未触发接管和写入。末帧、回环、定位暂停和跟随接管通过')
}finally{window.close()}
