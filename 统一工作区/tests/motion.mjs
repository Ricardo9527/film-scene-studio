import {web,depsRoot} from '../work/paths.mjs'
import assert from 'node:assert/strict'
import {readFileSync as read} from 'node:fs'
import {resolve,dirname} from 'node:path'
import {fileURLToPath} from 'node:url'
import {createRequire} from 'node:module'
const require=createRequire(import.meta.url)
const here=dirname(fileURLToPath(import.meta.url)),work=resolve(here,'../work')
const deps=process.argv[2]||resolve(depsRoot,'node_modules')
const {build}=require(resolve(deps,'esbuild'))
const {JSDOM}=require(process.env.JSDOM||'jsdom')
const {window}=new JSDOM('<!doctype html><body><div id="leftBody"></div><section id="moActions"></section><section id="dockBody"></section><div id="rightBody"></div><div id="view"></div><dialog id="dlg"></dialog><div id="pop" hidden></div></body>',{pretendToBeVisual:true})
const {document}=window
Object.assign(globalThis,{window,document,matchMedia:()=>({matches:false}),innerWidth:1440,innerHeight:900})
window.Element.prototype.scrollIntoView=()=>{}
const code=await build({stdin:{contents:"export * from './motion-path.js';export * from './motion-keys.js';export {default as create} from './motion.js';export {scene} from './core.js';export {Vector3} from '@film/vendor/three.module.js'",resolveDir:work},alias:{'@film':web},write:false,bundle:true,platform:'node',format:'esm',minify:false})
let lib
try{lib=await import('data:text/javascript;base64,'+Buffer.from(code.outputFiles[0].contents).toString('base64'))}catch(e){console.error(e.message,e.stack?.split('\n').map(l=>l.slice(0,90)).join('\n'));process.exit(1)}
try{
const {makePath,getPose,writePose,moveKeys,changedGroups,ref,touch,duplicate,shiftKeys,readPath,exportPath,resetOffsets,paceAt,resizePath,copyKeys,pasteKeys,Vector3}=lib
const base={x:0,y:1.7,z:5,pitch:0,yaw:180,roll:0,depth:5,lens:35}
const p=makePath(1,'竹林推进',base,4,24)
assert.equal(p.end,96)
assert.equal(getPose(p,0).lens,35)
writePose(p,{...base,x:2},['pos'],48);writePose(p,{...base,x:4,lens:45},['pos','lens'],96)
assert.equal(getPose(p,48).x,2)
assert.equal(getPose(p,96).x,4)
assert.equal(getPose(p,96).lens,45)
assert.deepEqual(changedGroups(p,{...getPose(p,0),pitch:10}),['aim'])
let mark=new Set([ref('pos',48)])
let shifted=shiftKeys(p,mark,8)
assert.equal(getPose(p,56).x,2)
assert.equal(shiftKeys(p,new Set([ref('pos',0)]),2),null)
shiftKeys(p,shifted.next,-8)
const vals=copyKeys(p,mark)
const v=duplicate(p,12,'副本');v.t=24
assert.equal(pasteKeys(v,vals).size,1)
assert.equal(v.keys.x.length,4)
assert.equal(p.keys.x.length,3)
const q=duplicate(p,2,'环绕')
q.kind='orbit';q.radius=3;q.closed=true;resetOffsets(q)
assert.ok(Math.abs(getPose(q,0).z-5)<1e-6)
assert.ok(getPose(q,96).x!==getPose(q,0).x)
const before=getPose(q,6)
q.transform.x=3;touch(q)
assert.ok(Math.abs(getPose(q,6).x-before.x-3)<1e-6)
const j=JSON.parse(exportPath(p))
assert.equal(j.kind,'worldlabs.camera-path')
assert.equal(j.cameras.length,97)
const imp=await readPath({name:'旅程.json',text:async()=>JSON.stringify(j)},3,base)
assert.equal(getPose(imp,48).x,2)
assert.equal(getPose(imp,96).lens,45)
const fb=read(resolve(web,'../Tests/fixtures/camera-ascii.fbx'))
const fbx=await readPath({name:'fixture.fbx',arrayBuffer:async()=>Uint8Array.from(fb).buffer},4,base)
assert.ok(Number.isFinite(getPose(fbx,2).x))
assert.ok(Number.isFinite(fbx.duration)&&fbx.duration>0)
assert.equal(resizePath(fbx,120,121/fbx.duration),true)
assert.ok(Number.isFinite(getPose(fbx,120).x))
assert.ok(Math.abs((fbx.end+1)/fbx.fps-fbx.duration)<1e-8)
const archived=structuredClone(j)
archived.cameras[20].intrinsics.fx=archived.cameras[20].intrinsics.fy=315*720/20.25
const tele=await readPath({name:'旧长焦.json',text:async()=>JSON.stringify(archived)},44,base)
assert.ok(Math.abs(getPose(tele,20).lens-315)<.00001)
assert.ok(Math.abs(JSON.parse(exportPath(tele)).cameras[20].intrinsics.fy-315*720/20.25)<.001)
const turn=makePath(1,'锁向',base)
turn.keys.yaw[0].aim={mode:'point',point:[3,1.7,5]}
assert.ok(Math.abs(getPose(turn).yaw+90)<.001)
const curve=duplicate(p,11,'调速')
curve.pace='preset';curve.preset='easeIn';touch(curve)
assert.ok( Math.abs(paceAt(curve,48)-.25)<.001)
curve.closed=true;touch(curve)
assert.notEqual(getPose(curve,curve.end).x,getPose(curve,0).x)
console.log('OK core: native spline, grouped keys, fixed endpoints, paste, orbit, transforms, JSON, FBX, FPS, aim and curve')
const $=s=>document.querySelector(s),all=s=>Array.from(document.querySelectorAll(s)),h=v=>String(v??'').replaceAll('&','&amp;').replaceAll('"','&quot;').replaceAll('<','&lt;').replaceAll('>','&gt;')
const icon=n=>n?'<svg data-name="'+n+'"></svg>':''
const btn=(code,html,tip='',cls='',attrs='')=>'<button data-a="'+h(code)+'" class="'+cls+'" '+attrs+'>'+html+'</button>'
const ib=(a,i,t,c,s,attrs)=>btn(a,icon(i),t,c,attrs)
const input=(k,v,t,a='')=>'<input data-input="'+k+'" value="'+v+'" '+a+'>'
const formInput=(id,t,v,a)=>'<input id="'+id+'" value="'+h(v)+'" '+a+'>'
const sel=(k,label,choices,v)=>'<select data-input="'+k+'">'+choices.map(([id,t])=>'<option value="'+id+'" '+(v==id?'selected':'')+'>'+t+'</option>').join('')+'</select>'
const frames=Array.from({length:5},(_,i)=>({no:'0'+(i+1),pose:{...base,z:5+i}}))
const s=lib.scene('night',frames);s.name='夜景';s.movie=true;s.paths=[makePath(1,'竹林推进',base)];s.seq=2
const notes=[],saved=[],paths=()=>s.paths.find(p=>p.id===s.pid),spare={...s,name:'日景',id:'day',paths:[],seq:1}
const U={left:'paths',right:'props',layer:'cloud',runSpeed:3,eye:1.7}
let mo
const api={S:s,U,scenes:{night:s,day:spare},$,all,h,icon,ib,btn,input,formInput,sel,row:(l,r)=>l+r,option:btn,tick:(a,label)=>btn(a,label),short:String,chevron:'⌄',gap:'',sep:'',play:false,dlg:$('#dlg'),pop:$('#pop'),
 stop:()=>api.play=false,remember:label=>saved.push({label,data:structuredClone(s)}),toastMsg:x=>notes.push(x),path:paths,physical:()=>s.movie?(paths().draft||mo.sample(paths())):s.photoPose,active:()=>[],nowCam:()=>({...base}),closeSheet(){},takeBar(){return ''},
 redraw:()=>mo.update(),render(){this.leftHTML();this.rightHTML();this.dockHTML();mo.update()},
 leftHTML:()=>$('#leftBody').innerHTML=mo.left(),
 rightHTML:()=>$('#rightBody').innerHTML=mo.inspector(),
 dockHTML(){ $('#moActions').innerHTML=mo.bar();$('#dockBody').innerHTML=mo.body() },
 hidePop:()=>$('#pop').hidden=true,popup(n,b,html){$('#pop').innerHTML=html;$('#pop').hidden=false},showDialog(k,t,body,foot){$('#dlg').innerHTML=body+foot;$('#dlg').open=true},closeDialog(){$('#dlg').open=false},
 seek(t,mark){paths().t=t;paths().draft=null;s.selection={type:mark?'key':'path',id:s.pid}},
 work(movie,id){s.movie=movie;if(id!=null)s.pid=id;this.render()}, toScreen(p){return{x:p.x*10+120,y:p.z*10+80,ok:true}},
 planPoint(x,y){return new Vector3(x*.1,0,y*.1)},changeMode(){paths().view=paths().view==='outside'?'shot':'outside';this.render()},transition(){},confirm(t,d,cb){cb()}}
mo=lib.create(api);mo.init();mo.ready(s);api.render()
const act=(s,b=document.body,e={})=>mo.action('mo:'+s,b,e)
assert.equal(all('.mo-lane').length,6)
assert.ok($('#rightBody').textContent.includes('方向锁定'))
assert.ok($('#moActions').textContent.includes('自动打帧'))
mo.seek(72);paths().draft={...mo.sample(paths()),lens:43};mo.record('diff')
assert.equal(paths().keys.lens.length,2);assert.equal(paths().keys.x.length,1)
mo.record('diff');assert.equal(paths().keys.lens.length,1)
paths().draft={...mo.sample(paths()),lens:50};mo.record('all');assert.equal(paths().keys.x.length,2)
mo.record('all');assert.equal(paths().keys.x.length,2)
mo.seek(100);act('lens:135');mo.record('diff')
assert.equal(paths().keys.lens.find(k=>k.t===100).v,135)
assert.equal(mo.sample(paths(),100).lens,135)
mo.seek(0);mo.seek(100);assert.equal(api.physical().lens,135)
assert.equal(JSON.parse(mo.exportPath(paths())).cameras[100].intrinsics.fy,4800)
console.log('OK 135 mm at frame 100 = fy 4800 px, imported 315 mm unchanged')
const prev=paths();prev.submitted=true;prev.takes=['take-01'];prev.selected=null
mo.seek(108);paths().draft={...mo.sample(paths()),x:3};mo.record('diff')
assert.equal(s.paths.length,2);assert.deepEqual(prev.takes,['take-01']);assert.equal(paths().takes.length,0)
assert.equal(prev.keys.x.length,2);assert.equal(paths().keys.x.length,3)
mo.seek(42);paths().draft={...mo.sample(paths()),roll:9};act('auto');mo.auto()
assert.equal(s.paths.length,2);assert.ok(paths().keys.roll.some(k=>k.t===42))
act('graph');assert.ok($('.mo-plot'))
const nInitial=paths().keys.progress.length
assert.ok(paths().keys.progress.some(k=>k.t===108))
act('insert:progress:60');assert.equal(paths().keys.progress.length,nInitial+1)
const beforePreset=structuredClone(paths().keys.progress)
act('pace:preset');act('pace:custom');assert.deepEqual(paths().keys.progress,beforePreset)
act('graph');act('closed');assert.ok(paths().closed)
act('new:orbit')
assert.equal(+$('#moSec').value,4)
assert.equal(+$('#moCount').value,120)
assert.equal(+$('[data-input="mo:fps"]').value,30)
act('create');assert.equal(paths().kind,'orbit')
assert.equal(paths().end,119)
assert.equal(JSON.parse(mo.exportPath(paths())).cameras.length,120)
assert.notDeepEqual(mo.sample(paths(),119),mo.sample(paths(),0))
act('new:walk');act('create')
function pt(x,y){mo.pointer({target:$('#view'),button:0,clientX:x,clientY:y,preventDefault(){}})}
pt(30,40);pt(40,20);act('finishDraw');assert.equal(paths().kind,'walk')
act('new:draw');act('create');pt(30,40);pt(40,20);pt(45,22);pt(50,24);act('finishDraw')
assert.equal(paths().kind,'draw');assert.equal(paths().keys.x.length,3)
act('toScene:'+paths().id);act('copyTo:'+paths().id)
assert.equal(spare.paths.length,1);assert.equal(spare.paths[0].name,paths().name)
console.log('OK UI: inspector, six lanes, K/second K, repeat Shift+K, copy-on-first-edit, auto, curve, closed, orbit, walk, plan, cross-scene')
mo.resetTransient();assert.ok(!mo.busy&&!mo.selection.length)
const path2=makePath(39,'测试路径',base,6,24)
s.paths.push(path2);s.pid=39;s.movie=true
writePose(path2,{...base,x:1,pitch:5,lens:39},['pos','aim','lens'],24)
writePose(path2,{...base,x:2,z:4,pitch:11,lens:43},['pos','aim','lens'],72)
writePose(path2,{...base,x:4,pitch:18,lens:52},['pos','aim','lens'],144)
api.render()
const parent=$('#mo-scale')
const stubRect=(el,x,y,w,h)=>el.getBoundingClientRect=()=>({left:x,top:y,right:x+w,bottom:y+h,width:w,height:h})
const rects=()=>{
 stubRect($('#mo-scale'),0,0,1440,180)
 stubRect($('#view'),0,0,800,600)
 for(const m of all('[data-mo-mark]')){
  const [id,t]=m.dataset.moMark.split('@')
  stubRect(m,10*t-6,21+['master','pos','aim','lens','roll','smooth'].indexOf(id)*23,12,14)
 }
}
const pointer=(elem,type,x,y,flags={})=>{
 const e=new window.MouseEvent('pointer'+type,{bubbles:true,cancelable:true,button:0,clientX:x,clientY:y,...flags})
 Object.defineProperty(e,'pointerId',{value:1});elem.dispatchEvent(e)
}
const move=(elem,x1,y1,x2,y2,cancel=false)=>{
 pointer(elem,'down',x1,y1)
 pointer(document,'move',x2,y2)
 pointer(document,cancel?'cancel':'up',x2,y2)
}
const marker=(g,t)=>document.querySelector('[data-mo-mark="'+g+'@'+t+'"]')
rects();move(marker('pos',24),240,50,300,50)
assert.equal(path2.keys.x[1].t,30);assert.equal(path2.keys.yaw[1].t,24)
rects();move(marker('pos',30),300,50,360,50,true);assert.equal(path2.keys.x[1].t,30)
rects();move(marker('master',72),720,30,780,30)
assert.equal(path2.keys.x[2].t,78);assert.equal(path2.keys.yaw[2].t,78);assert.equal(path2.keys.lens[2].t,78)
rects();move($('.mo-lane[data-mo-track="pos"]'),200,44,808,100)
assert.ok(mo.selection.length>=4)
act('reverse');assert.ok(mo.selection.length>=4)
act('selectAll:aim');act('copyKeys');assert.ok(mo.selection.length>1)
act('graph');rects()
const graph=$('.mo-plot');stubRect(graph,0,0,1440,100)
const insertionY=94-84*paceAt(path2,72)
pointer(graph,'down',720,insertionY);assert.ok(path2.keys.progress.some(k=>k.t===72))
rects();stubRect($('.mo-plot'),0,0,1440,100)
move(marker('progress',72),720,insertionY,720,insertionY-20)
assert.ok(path2.keys.progress.find(k=>k.t===72).v>.5)
act('graph')
const keypress=(code,props={})=>mo.keyboard({code,target:$('#mo-view'),preventDefault(){},...props})
keypress('Comma',{ctrlKey:true});assert.equal(path2.t,0)
keypress('Period',{ctrlKey:true});assert.equal(path2.t,144)
keypress('Period');assert.equal(path2.t,0)
keypress('Equal');assert.equal($('.mo-slot').style.width,'150%')
keypress('Digit0');assert.equal($('.mo-slot').style.width,'100%')
act('focus:lens');assert.equal(U.right,'props')
const previous=path2.keys.lens.length
assert.equal(previous,4)
assert.ok($('[data-mo-shot="lens"]'))
act('handles')
assert.equal($('[data-mo-transform="yaw"]'),null)
assert.ok(mo.visualState.transforming)
assert.equal(path2.view,'outside')
act('transform:'+path2.id)
$('#moX-yaw').value='22.5';act('setTransform:'+path2.id)
assert.equal(path2.transform.yaw,22.5)
act('handles')
assert.ok(!mo.visualState.transforming)
api.hit=(x,y)=>new Vector3(10,1,5)
act('pick:point');pt(10,15);assert.ok(path2.keys.yaw[0].aim)
act('compose:left');assert.equal(path2.keys.yaw[0].aim.composition,'left')
act('pick:free');assert.equal(path2.keys.yaw[0].aim,null)
const animated=makePath(98,'锁定跟随',base,4,24)
writePose(animated,{...base,yaw:45},['aim'],96)
animated.keys.yaw[0].aim={mode:'point',point:[2,1.7,5]}
animated.keys.yaw[1].aim={mode:'point',point:[0,1.7,3]}
assert.ok(Math.abs(getPose(animated,0).yaw+90)<1e-4)
assert.ok(Math.abs(getPose(animated,48).yaw+45)<1e-4)
assert.ok(Math.abs(getPose(animated,96).yaw)<1e-4)
const track=makePath(99,'闭合性',base,4,24)
writePose(track,{...base,x:3},['pos'],48)
writePose(track,{...base,z:0},['pos'],96)
track.closed=true;touch(track)
assert.ok(Math.hypot(getPose(track,96).x,getPose(track,96).z-base.z)<.3,'closing arc must approach the first frame')
assert.notDeepEqual(getPose(track,96),getPose(track,0))
const imported=await readPath({name:'n.json',text:async()=>JSON.stringify(j)},8,base)
assert.equal(JSON.parse(exportPath(imported)).cameras.length,97)
await assert.rejects(readPath({name:'broken.json',text:async()=>JSON.stringify({kind:'worldlabs.camera-path',version:1,fps:24,cameras:[{},{}]})},9,base),/RUB/)
const route=paths()
const t=route.t
api.play=true
const countBefore=route.keys.lens.length
mo.record('all');assert.equal(route.keys.lens.length,countBefore)
api.play=false
act('new:walk');act('create');pt(40,15);assert.equal(mo.drawing,true)
mo.resetTransient();assert.equal(mo.drawing,false);assert.equal(mo.busy,false)
console.log('OK constraints: lock interpolation, closure seam, JSON rejection, playback, reset')
const prior=s.paths.length
act('new:capture');act('create')
assert.equal(mo.drawing,true);assert.equal(s.movie,false)
s.photoPose={...s.photoPose,x:s.photoPose.x+4,lens:85}
act('capture');act('finishDraw')
assert.equal(s.paths.length,prior+1)
assert.equal(s.movie,true)
assert.equal(paths().kind,'capture')
assert.equal(mo.sample(paths(),paths().end).lens,85)
const savedPose=structuredClone(api.physical())
act('new:capture');act('create');s.photoPose.y=22;act('cancelDraw')
assert.deepEqual(api.physical(),savedPose)
const first=makePath(217,'首帧',base)
assert.equal(mo.hasMotion(first),false)
writePose(first,{...base,smooth:.3},['smooth'],44)
assert.equal(mo.hasMotion(first),false)
writePose(first,{...base,lens:35},['lens'],72)
assert.equal(mo.hasMotion(first),true)
first.hidden=true;assert.equal(mo.canEditPath(first),false)
s.paths.push(first);first.hidden=false;s.pid=first.id;api.render()
act('graph');assert.ok($('.mo-emptycurve'))
act('ends:pos');assert.ok($('.mo-plot'))
mo.seek(66)
paths().draft={...mo.sample(paths()),x:4}
mo.record('diff')
assert.ok(paths().keys.progress.some(k=>k.t===66))
const node=paths().keys.progress.find(k=>k.t===66)
const old=mo.sample(paths(),66)
assert.ok(Math.abs(old.x-4)<1e-6)
mo.input({dataset:{input:'mo:progress',at:'66'},value:'10'}, {type:'change'})
assert.ok(Math.abs(mo.sample(paths(),66).x-old.x)>.1)
const altered=copyOf(paths().keys.progress)
function copyOf(v){return structuredClone(v)}
act('pace:preset');act('pace:custom')
assert.deepEqual(paths().keys.progress,altered)
assert.deepEqual(JSON.parse(mo.exportPath(paths())).cameras[66].extrinsics.position,[mo.sample(paths(),66).x,mo.sample(paths(),66).y,mo.sample(paths(),66).z])
const m=makePath(302,'多个空间点',base)
writePose(m,{...base,x:2},['pos'],60);writePose(m,{...base,x:4},['pos'],144)
m.view='outside';s.paths.push(m);s.pid=m.id;api.render()
act('point:0');act('point:60',document.body,{shiftKey:true})
assert.deepEqual(mo.selection.map(x=>x.t),[0,60])
// The 3D gesture itself is covered by motion-handles.mjs. Exercise the UI
// selection and all 3 authored knots here, including the real final frame.
assert.equal($('[data-mo-grip]'),null)
assert.equal(mo.visualState.pointSel,60)
mo.selectHit({kind:'key',pathId:m.id,t:144,frame:144},{shiftKey:true})
assert.deepEqual(mo.selection.map(x=>x.t),[0,60,144])
assert.equal(mo.visualState.pointSel,144)
assert.equal(m.t,144)
assert.equal(mo.pickedPoint(m,144).x,4)
mo.selectHit({kind:'path',pathId:m.id})
assert.ok(mo.visualState.transforming)
assert.equal(mo.selection.length,0)
assert.ok(m.keys.x.every((k,i)=>Math.abs(k.v-[0,2,4][i])<1e-8))
const ring=makePath(303,'圆心',base,6,24,'orbit')
ring.radius=3;ring.tilt=0;resetOffsets(ring)
s.paths.push(ring);s.pid=303;api.render()
const centerInput=$('[data-input="mo:center:x"]')
assert.ok(centerInput)
const initial=mo.sample(ring,0)
centerInput.value=Number(centerInput.value)+2
mo.input(centerInput,{type:'change'})
assert.ok(Math.abs(mo.sample(ring,0).x-initial.x-2)<1e-6)
assert.equal(ring.radius,3)
assert.equal(ring.tilt,0)
console.log('OK multi-point manipulation, independent orbit centre and shared translation')
console.log('OK linked curve and custom preservation, frame eligibility, manual pose capture and cancellation')
console.log('OK input: pointer key drag/cancel, master, box select, reverse, curve insertion and drag, jump, zoom, inspector, transform, aim')
console.log({edits:saved.length,paths:s.paths.length,originalKeys:prev.keys.x.length,drawn:paths().keys.x.length,sourceFBXFrames:fbx.end+1})
}catch(e){console.error(e.message,e.stack?.split('\n').slice(0,6).map(l=>l.startsWith('    at')?l.replace(/data:.{70,}?(?=:\d+:\d+\)?$)/,'bundle'):l.slice(0,130)).join('\n'));process.exit(1)}
