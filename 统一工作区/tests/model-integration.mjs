import vm from 'node:vm'
import {createHistory} from '../work/history.js'
import {readFileSync} from 'node:fs'
import {createRequire} from 'node:module'
import assert from 'node:assert/strict'
import {bundle,checksum} from './model-run.mjs'
const req=createRequire(import.meta.url)
const {JSDOM}=req(process.env.JSDOM||'jsdom')
const {window}=new JSDOM('<!doctype html><body><div id="leftBody"></div><div id="rightBody"></div><div id="stage" tabindex="0"><div id="view"><canvas id="world" width="960" height="540"></canvas></div></div><dialog id="dlg"></dialog><div id="pop"></div></body>',{pretendToBeVisual:true,url:'http://127.0.0.1/'})
Object.assign(globalThis,{window,document:window.document,CSS:{escape:x=>x},self:window,DOMParser:window.DOMParser,requestAnimationFrame:window.requestAnimationFrame.bind(window),cancelAnimationFrame:window.cancelAnimationFrame.bind(window),matchMedia:()=>({matches:false}),innerWidth:1440,innerHeight:900})
window.Element.prototype.scrollIntoView=()=>{}
const $=x=>document.querySelector(x),all=x=>[...document.querySelectorAll(x)]
const lib=await bundle("export * from './modelGeometry.js';export {transformGroup} from './modelInspector.js';export * from './modelIO.js';export {default as create} from './model.js';export * as T from '@film/vendor/three.module.js';export {angles} from './core.js'")
try{
const {create,T,readModelFile,modelGLB}=lib
const state=id=>({id,name:id,ground:true,refs:true,selection:{type:'free'},cams:[],movie:false,closed:[],paths:[]})
const old=[],logs=[],failures=[]
let c=new T.PerspectiveCamera(42,16/9,.1,500)
c.position.set(7,5,11);c.lookAt(0,1,0);c.updateMatrixWorld()
const v=(x,y,z)=>new T.Vector3(x,y,z)
const drawContext=new Proxy({},{get:(t,k)=>t[k]??(()=>{})})
const canvas=$('#world')
Object.defineProperties(canvas,{clientWidth:{value:960},clientHeight:{value:540}})
window.HTMLCanvasElement.prototype.getContext=()=>drawContext
const stage={gpu:true,w:960,h:540,canvas,viewCamera:c,pick(x,y){let r=new T.Raycaster();r.setFromCamera(new T.Vector2(x/this.w*2-1,1-y/this.h*2),c);return r}}
const pose={...lib.angles(c.quaternion),x:7,y:5,z:11,depth:c.position.distanceTo(v(0,1,0)),lens:32}
const esc=x=>String(x??'').replaceAll('&','&amp;').replaceAll('"','&quot;').replaceAll('<','&lt;')
const icon=n=>n?'<svg data-icon="'+n+'"></svg>':'',btn=(a,text,tip='',cls='',attr='')=>'<button data-a="'+a+'" class="'+cls+'" '+attr+'>'+text+'</button>'
const app={S:state('1'),U:{left:'objects',right:'props',layer:'geo',gizmoScale:1,grid:.2,geometry:{grid:.2},plan:{height:30,x:0,z:0}},stage,rig:{camera:c},scenes:{2:state('2')},$,
  h:esc,all,icon,gap:'',chevron:'',short:(v,n=1)=>String(+v.toFixed(n)),pad:n=>String(n).padStart(2,'0'),
  btn,ib:(a,i,tip,cls,n,attr)=>btn(a,icon(i),tip,cls,attr),row:(a,b)=>'<div>'+a+b+'</div>',tick:(a,l,c)=>btn(a,l),input:(k,n,l,attr)=>'<input data-input="'+k+'" value="'+n+'" '+(attr||'')+'>',formInput:(id,l,v,attr)=>'<label>'+l+'<input id="'+id+'" value="'+v+'" '+attr+'></label>',range:(k,v,min,max,step)=>'<input type="range" data-range="'+k+'" min="'+min+'" max="'+max+'" step="'+step+'" value="'+v+'">',
  sel:(k,l,ar,v)=>'<select data-input="'+k+'">'+ar.map(([id,txt])=>'<option value="'+id+'" '+(v==id?'selected':'')+'>'+txt+'</option>').join('')+'</select>',ok:(k,l)=>btn(k,l),
  showDialog:(k,t,h,foot)=>{app.dialogKind=k;app.dlg.open=true;app.dlg.innerHTML=h+foot},dlg:$('#dlg'),closeDialog:()=>{app.dialogKind=null;app.dlg.open=false;app.dlg.innerHTML=''},
  popup:(k,b,h)=>{app.menu=k;$('#pop').innerHTML=h},hidePop:()=>{app.menu=null;$('#pop').innerHTML=''},confirm:(t,m,cb)=>cb(),toastMsg:x=>logs.push(x),
  active:()=>[],allowed:c=>c.enabled,nowCam:()=>pose,physical:()=>pose,finishMove(){},stop(){},closeSheet(){},applyFree:p=>{},toScreen:p=>{const a=v(p.x,p.y,p.z).project(c);return {x:(a.x+1)*480,y:(1-a.y)*270,ok:a.z>-1&&a.z<1}},
  hit:()=>v(0,0,0),pickObject(x,y){const r=stage.pick(x,y).intersectObject(model.group(),true)[0];return r&&{id:r.object.userData.id,point:r.point}},
  leftHTML(){if(app.U.left==='objects')$('#leftBody').innerHTML=model.left()},rightHTML(){if(['model','object'].includes(app.S.selection.type))$('#rightBody').innerHTML=model.inspector();else $('#rightBody').innerHTML=''},
  render(){app.leftHTML();app.rightHTML();app.redraw()},redraw(){model.group();model.update()},refreshScene(){app.render()},
  remember(label){old.push([label,structuredClone(app.S)])},rememberScene(label,s){old.push([label,structuredClone(s)])},saveAs(blob,title,ext){assert.ok(blob.size>80)},
 }
app.scenes[1]=app.S
const model=create(app);app.model=model;model.init();app.render()
const go=(a,props={})=>model.action('md:'+a,$('[data-a="md:'+a+'"]'),props)
const set=(a,v)=>{const el=$('[data-input="md:'+a+'"]');assert.ok(el,a+' input');el.value=v;model.input(el,{type:'change'})}
const node=id=>app.S.models.find(n=>n.id===id)
const first=()=>node(app.S.selection.id)
const mesh=id=>model.find(id).children[0]?.geometry
assert.equal($('#leftBody .mdRows button')?.dataset.a,'md:root:ground')
go('add');assert.ok($('#pop').textContent.includes('长方体'))
let leftMovie=0
app.leaveMotion=()=>{app.S.movie=false;leftMovie++}
app.S.movie=true
go('make:box');assert.ok(model.controls.armed);go('cancel')
assert(app.S.movie);assert.equal(leftMovie,0)
app.U.lHide=app.U.rHide=true
const expectCollapsed=()=>assert.deepEqual([app.U.lHide,app.U.rHide],[true,true])
go('make:box');assert.ok(model.controls.armed)
go('finish');assert.equal(first().shape,'box')
expectCollapsed()
assert.equal(app.S.movie,false);assert.equal(leftMovie,1)
console.log('PASS 取消放置保留运镜，落位退出时间线，选择白模')
assert.equal(app.S.geo,true)
assert.ok(model.controls.gizmo.paths.length>=4)
assert.ok(model.controls.gizmo.paths.some(p=>p.handle.mode==='rotate'))
assert.ok(model.controls.gizmo.paths.some(p=>p.handle.mode==='scale'))
let id=first().id
assert.equal(model.find(id).userData.id,id)
const hash=checksum(mesh(id))
set('param:width',3.1)
assert.equal(first().params.width,3.1)
assert.notEqual(hash,checksum(mesh(id)))
expectCollapsed()
model.select([]);model.select([id],true);expectCollapsed()
go('props')
assert.deepEqual([app.U.lHide,app.U.rHide],[true,false])
go('search')
assert.equal(app.U.lHide,false)
console.log('PASS 添加、重选、编辑保持侧栏收起，属性和搜索可主动展开')
console.log('PASS 添加、场景、属性、变换手柄')
function pointer(type,el,x,y,mods={}){
 const event=new window.MouseEvent(type,{bubbles:true,cancelable:true,clientX:x,clientY:y,button:0,buttons:type==='pointerup'?0:1,...mods})
 Object.defineProperty(event,'pointerId',{value:17})
 el.dispatchEvent(event);return event
}
function dragHandle(spec,dx,dy,cancel=false,mods={}){
 const gizmo=model.controls.gizmo,name=spec.replace(':','')
 const path=gizmo.paths.find(v=>v.handle.name===name)?.path
 assert.ok(path?.length,'missing '+spec)
 const start=path.slice().sort((a,b)=>Math.abs(path.indexOf(a)-path.length/2)-Math.abs(path.indexOf(b)-path.length/2))
  .find(p=>gizmo.hit(p)?.name===name)
 assert.ok(start,'unpickable '+spec)
 pointer('pointerdown',canvas,start.x,start.y,mods)
 assert.ok(model.controls.dragging,'gesture not started')
 pointer('pointermove',$('#stage'),start.x+dx,start.y+dy,mods)
 pointer(cancel?'pointercancel':'pointerup',$('#stage'),start.x+dx,start.y+dy,mods)
 app.redraw()
}
const origin=structuredClone(node(id).position),undoAt=old.length
for(const why of ['Escape','blur','lostpointercapture']){
 const at=model.controls.gizmo.paths.find(item=>item.handle.mode==='free').path[0]
 pointer('pointerdown',canvas,at.x,at.y)
 pointer('pointermove',$('#stage'),at.x+34,at.y-16)
 assert.ok(model.controls.dragging)
 assert.notDeepEqual(model.find(id).position.toArray(),origin)
 assert.deepEqual(node(id).position,origin,'live preview leaked into source')
 if(why==='blur')window.dispatchEvent(new window.Event('blur'))
 else if(why==='Escape')document.body.dispatchEvent(new window.KeyboardEvent('keydown',{bubbles:true,code:'Escape'}))
 else pointer(why,$('#stage'),at.x+34,at.y-16)
 assert.equal(model.controls.dragging,null)
 assert.deepEqual(node(id).position,origin)
 assert.deepEqual(model.find(id).position.toArray(),origin)
 assert.equal(old.length,undoAt)
}
console.log('PASS 白模手柄预览不写源数据，Esc、窗口失焦、失去捕获均还原且不入历史')
dragHandle('axis:0',38,0,true);assert.deepEqual(node(id).position,origin)
assert.equal(old.length,undoAt)
dragHandle('axis:0',38,0);assert.notDeepEqual(node(id).position,origin)
assert.equal(old.length,undoAt+1)
assert.equal(node(id).position[1],origin[1])
const startX=node(id).position[0]
app.U.modelTools.gridMode='fixed';app.U.modelTools.step=.25;app.U.modelTools.snap=true
dragHandle('axis:0',48,0)
assert.ok(Math.abs((node(id).position[0]-startX)*4-Math.round((node(id).position[0]-startX)*4))<1e-7)
app.U.modelTools.snap=false
go('mode:rotate');dragHandle('rotate:1',-26,34);assert.ok(Math.abs(node(id).rotation[1])>.001)
go('mode:scale');dragHandle('scale:0',21,0,false,{altKey:true});assert.ok(Math.abs(node(id).scale[0]-1)>.01)
assert.equal(node(id).scale[1],1)
go('mode:move');dragHandle('free:0',23,-11)
assert.notDeepEqual(node(id).position,origin)
assert.equal(model.group(),model.group())
go('collider')
assert.equal(model.find(id).children[0].userData.collider,false)
go('collider')
go('eye:'+id);assert.equal(model.find(id).visible,false);go('eye:'+id)
assert.equal(model.find(id).visible,true)
go('resetTransform')
console.log('PASS 拖动取消、单次提交、网格增量、旋转、单轴缩放、自由移动、碰撞开关和缓存')

go('duplicate');const id2=first().id
assert.notEqual(id,id2);assert.equal(first().params.width,3.1)
model.select([id,id2])
go('join');const group=first().id
assert.equal(first().kind,'group')
assert.equal(node(id).parentId,group)
{
 const oldLeft=app.U.left,undo=old.length
 app.U.left='cam'
 const click=(id,mods={})=>model.controls.surfaceClick(id?{id}:null,mods)
 click(null);assert.equal(app.S.selection.type,'free')
 click(id);assert.equal(first().id,group)
 click(null,{shiftKey:true});assert.equal(first().id,group)
 go('scope:enter')
 click(id2);assert.equal(first().id,id2)
 click(id,{ctrlKey:true});assert.deepEqual(app.S.modelSelection,[id2,id])
 click(id2,{metaKey:true});assert.deepEqual(app.S.modelSelection,[id])
 go('scope:exit');assert.equal(first().id,group)
 assert.equal(model.controls.dragging,null)
 assert.equal(old.length,undo)
 app.U.left=oldLeft;app.render()
}
const before=model.find(id).getWorldPosition(v(0,0,0))
set('xf:position:0',first().position[0]+3)
assert.ok(Math.abs(model.find(id).getWorldPosition(v(0,0,0)).x-before.x-3)<1e-5)
go('lock:'+group)
assert.throws(()=>model.moveNode(id2,'','after'),/锁定/)
go('lock:'+group)
go('ungroup')
assert.ok(!node(group));assert.equal(node(id).parentId,undefined)
model.select([id]);go('instance');const inst=first().id
assert.equal(first().sourceId,id)
model.select([id]);set('param:width',2)
assert.equal(checksum(mesh(id)),checksum(mesh(inst)))
model.select([inst]);go('detach')
assert.equal(node(inst).shape,'box');assert.equal(node(inst).sourceId,undefined)
console.log('PASS 复制、编组、父级变换、锁定、解组、实例、断开')
{
 const source=app.S,toolsBefore=structuredClone(app.U.modelTools)
 app.S=state('transform-group')
 const one=model.create('box',null,v(0,1.5,0)),two=model.create('box',null,v(2,3,0))
 model.select([one,two]);go('join')
 const parent=first().id
 model.select([parent,one]);app.render()
 const initial=structuredClone(node(one)),before=model.find(one).getWorldPosition(v()),undo=old.length
 dragHandle('axis:0',34,6)
 assert.deepEqual(node(one),initial)
 assert.ok(model.find(one).getWorldPosition(v()).distanceTo(before)>.01)
 assert.equal(old.length,undo+1)
 model.select([parent])
 app.U.modelTools.anchor='bottom';app.U.modelTools.surface='ground';app.U.modelTools.gizmo='auto';app.redraw()
 assert.equal(model.controls.gizmo.paths.length,1)
 const bounds=lib.cloudBounds(model.find(parent))
 assert.equal(model.controls.gizmo.frame.pivot.y,bounds.min.y)
 dragHandle('free:0',5,42)
 assert.ok(Math.abs(lib.cloudBounds(model.find(parent)).min.y)<.0001)
 app.U.modelTools.gizmo='standard';app.U.modelTools.surface='off';app.U.modelTools.anchor='center'
 app.redraw()
 assert.ok(model.controls.gizmo.frame.pivot.distanceTo(lib.cloudBounds(model.find(parent)).getCenter(v()))<1e-6)
 const center=model.controls.gizmo.frame.pivot.clone()
 dragHandle('scale:0',22,-4)
 assert.ok(model.controls.gizmo.frame.pivot.distanceTo(center)<1e-6)
 assert.ok(node(parent).scale.every(s=>Math.abs(s-node(parent).scale[0])<1e-6))
 go('lock:'+one)
 assert.equal(model.controls.gizmo.layer.hidden,true)
 app.U.modelTools=toolsBefore;app.S=source;app.render()
 console.log('PASS 父子连选仅变换一次、锁定子项阻止父级、底部贴地、中心等比缩放')
}

model.select([id,id2]);go('boolean')
go('apply:boolean');const bool=first().id
assert.ok(first().boolean,'CSG '+logs.at(-1))
assert.ok(mesh(bool).attributes.position.count>0)
go('ungroup');model.select([id]);go('mod:mirror:toggle');assert.deepEqual(first().repeat.mirror,['x'])
assert.equal(model.find(id).children.length,2)
go('mod:mirror:toggle');assert.equal(first().repeat,undefined);go('scatter');go('apply:scatter');assert.equal(model.find(id).children.length,6)
go('clearRepeat:scatter')
go('storeKit');go('storeOK');const kit=app.S.modelKit[0]
go('loadKit:1:'+kit.id);assert.notEqual(first().id,id);assert.equal(first().shape,'box')
go('copyScene');go('copyOK');assert.equal(app.scenes[2].models.length,1)
console.log('PASS 布尔、对称、散布、跨场景构件复用')
app.project={id:'tea',name:'茶楼',scenes:app.scenes}
const foreign=state('1');foreign.modelKit=[{...structuredClone(kit),name:'跨工程构件'}]
const foreignProject={id:'other',name:'外部样片',scenes:{1:foreign}}
app.projects=new Map([[app.project.id,app.project],['other',foreignProject]])
go('kit')
assert.ok($('#dlg').textContent.includes('外部样片'))
const foreignIndex=all('.mdKitRow').find(v=>v.textContent.includes('跨工程构件')).dataset.mdKit
const sourceBefore=JSON.stringify(foreign)
go('useKit:'+foreignIndex)
assert.equal(first().name,'跨工程构件')
const newId=first().id;assert.notEqual(newId,kit.top[0]);set('param:width',2.6)
assert.equal(JSON.stringify(foreign),sourceBefore)
go('kit');foreign.modelKit[0].name='来源已修改';const n=app.S.models.length
go('useKit:'+foreignIndex);assert.equal(app.S.models.length,n);assert.match(logs.at(-1),/来源已变化/);app.closeDialog()
console.log('PASS 跨工程同场景 ID 与同构件 ID 隔离、独立副本和过期目录')
function newGroup(name){
 go('newGroup');$('#mdName').value=name;go('groupOK');return first().id
}
const a1=newGroup('主屋'),a2=newGroup('楼上')
model.moveNode(a2,a1,'child')
assert.equal(node(a2).parentId,a1)
model.select([a1]);set('xf:rotation:1',45);set('xf:position:1',1)
model.select([newId])
const p0=model.find(newId).getWorldPosition(new T.Vector3())
model.moveNode(newId,a2,'child');const p1=model.find(newId).getWorldPosition(new T.Vector3())
assert.ok(p0.distanceTo(p1)<1e-6)
assert.equal(model.moveNode(a1,newId,'child'),false)
model.select([id]);model.moveNode(id,newId,'indent:1')
assert.equal(node(id).parentId,a1)
model.moveNode(id,'','after');assert.equal(node(id).parentId,undefined)
model.select([newId]);model.moveNode(newId,id,'before')
assert.equal(app.S.models.findIndex(v=>v.id===newId)+1,app.S.models.findIndex(v=>v.id===id))
assert.ok(p0.distanceTo(model.find(newId).getWorldPosition(new T.Vector3()))<1e-6)
go('solo');assert.equal(model.find(id).visible,false);go('soloEnd');assert.equal(model.find(id).visible,true)
model.select([a1]);go('foldAll');assert.equal($('[data-md-row="'+a2+'"]'),null)
go('unfoldAll');assert.ok($('[data-md-row="'+a2+'"]'))
let search=$('#mdFilter');search.value='楼上';model.input(search,{type:'input'});assert.ok($('[data-md-row="'+a1+'"]'))
assert.equal($('[data-md-row="'+id+'"]'),null);go('clear')
console.log('PASS 组内/同级/根级拖放、缩进层级、禁循环、父级旋转后保持世界位姿、独显及搜索')

for(const kind of ['wall','curve','room','roof']){
 model.create(kind,null,v(0,0,0),kind==='wall'?[[-2.5,0,0],[2.5,0,0]]:undefined)
 const n=first()
 if(kind==='wall'){
  go('make:door');assert.equal(model.controls.armed.door,true);go('finish');assert.equal(first().kind,'window')
  set('build:profile','roundedArch');assert.equal(first().type,'roundedArch')
  model.select([n.id]);go('editPoints');go('point:after')
  assert.equal(lib.points(app.S.models,node(n.id)).length,3)
 }
 if(kind==='roof'){set('roof:preset','Temple, hipped');assert.equal($('[data-input="md:roof:preset"]').value,'Temple, hipped');assert.ok(first().cap.eaveLift>0)}
 if(kind==='room'){go('toggleField:room-cap/room-cap');assert.equal(first().cap,undefined)}
 if(kind==='curve'){go('curveWidth');go('graph:add');go('graph:add');go('graph:drop:1');set('profile:1:y',.42);go('graph:apply');assert.equal(first().tube.width.length,4);assert.equal(first().tube.radius,.5);assert.ok(first().tube.width.some(it=>Math.abs(it.y*first().tube.radius-.42)<1e-6));go('curveWidth');set('profile:1:y',.62);go('graph:apply');assert.equal(first().tube.radius,.62)}
}
console.log('PASS 墙、门、房间、屋顶、控制点、曲线编辑')
const bin=model.exportModel()
assert.equal(new DataView(bin.buffer).getUint32(0,true),0x46546c67)
const imported=await readModelFile(new File([bin],'room.glb'),[0,0,0])
assert.ok(lib.meshFor(imported[0].asset)?.attributes.position.count>0)
const importOBJ=await readModelFile(new File(['v 0 0 0\nv 1 0 0\nv 0 0 1\nf 1 2 3'],'src.obj'),[0,0,0])
assert.equal(lib.meshFor(importOBJ[0].asset).index.count,3)
const importDXF=await readModelFile(new File(['0\nLINE\n10\n0\n20\n0\n11\n1\n21\n2\n0\nEOF'],'src.dxf'),[0,0,0])
assert.equal(importDXF[1].kind,'curve')
const importSVG=await readModelFile(new File(['<svg xmlns="http://www.w3.org/2000/svg"><polyline points="10,0 11,2 12,0" /></svg>'],'src.svg'),[0,0,0])
assert.equal(importSVG[1].kind,'curve')
console.log('PASS GLB 回读、OBJ、SVG、DXF')
model.run('导入自包含网格',ns=>{ns.push(...importOBJ);return importOBJ[0].id})
const restored=model.serialize();assert.equal(restored.length,1)
const oldGeometry=lib.meshFor(importOBJ[0].asset)
model.restore(restored)
assert.equal(lib.meshFor(importOBJ[0].asset),oldGeometry)
const bad=structuredClone(restored);bad[0].position[0]+=1
assert.throws(()=>model.restore(bad),/标识不符/)
assert.equal(lib.meshFor(importOBJ[0].asset),oldGeometry)
assert.throws(()=>model.run('重复标识',ns=>{ns.push(structuredClone(ns[0]))}),/身份无效或重复/)
console.log('PASS 本地资产复用、冲突拒绝、原网格保护')

const cams=[{id:'01',asset:'f1',name:'正面',pose:{...pose,x:-2}},{id:'02',asset:'f2',name:'背面',pose:{...pose,x:2}}]
app.S.cams=structuredClone(cams)
go('root:refs');go('groupPose');$('#mdScale').value=2;$('#mdPosep0').value=1;const count=old.length
go('applyPose');assert.equal(old.length,count+1)
assert.equal(app.S.cams[0].pose.x,-3);assert.equal(app.S.cams[1].pose.x,5)
assert.equal(app.S.cams[0].scale,2);assert.equal(app.S.cams[1].pose.depth,pose.depth*2)
assert.deepEqual(old.at(-1)[1].cams,cams)
console.log('PASS 参考组整体变换与单次历史')

const v4=state('v4')
app.S=v4;app.scenes.v4=v4;app.U.layer='geo';app.U.modelTools.snap=false
app.render()
assert.equal(all('#mdTree [data-a="md:add"]').length,0)
assert.equal(all('#mdTree [data-a="md:kit"]').length,1)
const mapButton=document.createElement('button');mapButton.dataset.a='toggleMap'
assert.equal(model.keyboard({target:mapButton,code:'KeyG'}),false)
const stagePress=(x,y,props={})=>model.pointer({target:$('#view'),button:0,pointerId:17,clientX:x,clientY:y,preventDefault(){},...props})
go('make:box')
stagePress(370,284);pointer('pointermove',$('#view'),534,353);pointer('pointerup',$('#view'),534,353)
assert.equal(model.controls.armed.build.phase,'height')
pointer('pointermove',$('#view'),534,274)
stagePress(534,274)
assert.equal(model.controls.armed,null)
assert.ok(first().params.width>0&&first().params.height>0&&first().params.depth>0)
go('make:room');stagePress(358,315);pointer('pointerup',$('#view'),358,315)
assert.equal(model.controls.armed.build.phase,'extent')
pointer('pointermove',$('#view'),582,405);stagePress(582,405);assert.equal(model.controls.armed.build.phase,'height')
pointer('pointermove',$('#view'),582,342);stagePress(582,342);assert.equal(model.controls.armed.build.phase,'roof')
pointer('pointermove',$('#view'),582,308);stagePress(582,308)
assert.equal(first().kind,'wall');assert.ok(first().closed&&first().height>3&&first().cap.pitch>0)
go('make:box');stagePress(440,282);pointer('pointermove',$('#view'),500,335);pointer('pointercancel',$('#view'),500,335)
assert.equal(model.controls.armed.build,null);go('cancel');assert.equal(model.controls.armed,null)
const newest=model.create('curve',null,v(0,0,0),[[-2,0,-2],[0,0,-1],[2,0,-2]])
const initialPoints=lib.points(app.S.models,node(newest)).length
go('addPoint');assert.equal(model.controls.armed.append,newest)
stagePress(582,390)
assert.equal(first().kind,'curvePoint')
assert.equal(first().parentId,newest)
assert.equal(lib.points(app.S.models,node(newest)).length,initialPoints+1)
model.select([newest]);go('addPoint');go('cancel')
assert.equal(lib.points(app.S.models,node(newest)).length,initialPoints+1)
go('allPoints');assert.equal(app.S.modelSelection.length,initialPoints+1)
console.log('PASS 属性面板添加点、指针布点、取消和全选')
console.log('PASS 拖出底面、拉高、房间起脊、取消，单一添加入口与地图按键隔离')
let loaded=state('v5')
app.S=loaded;app.scenes.v5=loaded;app.U.layer='cloud';app.U.cloud={edges:.65};app.active=()=>[{}]
const beforePose=structuredClone(pose)
app.render();model.create('box',null,v(0,0,0))
assert.equal(app.U.layer,'cloud');assert.deepEqual(pose,beforePose)
assert.equal(model.loadExample(),false)
loaded=state('v6');app.S=loaded;app.scenes.v6=loaded;app.U.layer='plan';app.U.plan={x:0,z:0,height:20}
app.studio={addPose(p,s,name){const c={id:String(s.cams.length+1).padStart(2,'0'),name,pose:{...p},enabled:true,identity:crypto.randomUUID()};s.cams.push(c);return c}}
app.transition=()=>{}
app.render()
const previous=old.length;assert.equal(model.loadExample(),true)
assert.equal(old.length,previous+1)
assert.equal(loaded.cams.length,6);assert.equal(loaded.models.filter(n=>n.kind==='group').length,5);assert.equal(loaded.models.filter(n=>n.kind==='shape').length,27)
assert.equal(app.U.layer,'geo');assert.equal(loaded.last,'02')
assert.equal(new Set(loaded.models.map(n=>n.id)).size,32)
let countReal=0;model.group().traverseVisible(o=>{if(o.isMesh)countReal++});assert.equal(countReal,27)
assert.equal(model.loadExample(),false)
console.log('PASS 空场景光廊示例 27 个实体 / 5 个组 / 6 台相机，拒绝覆盖与点云相机不动')

const camOriginal=c
const map=new T.OrthographicCamera(-9,9,5,-5,.01,2000);map.position.set(0,500,0);map.up.set(0,0,-1);map.lookAt(0,0,0);map.updateMatrixWorld()
for(const layer of ['plan','cloud']){
  const id0='verify-'+layer
  const scene=state(id0);app.scenes[id0]=scene;app.S=scene;app.U.layer=layer;app.U.modelTools.mode='move'
  c=layer==='plan'?map:camOriginal;stage.viewCamera=c
  app.render();go('make:box');stagePress(480,270);pointer('pointerup',$('#view'),480,270)
  id=first().id
  assert.equal(first().shape,'box')
  assert.equal(app.U.layer,layer)
  let before=structuredClone(first().position)
  dragHandle('free:0',29,22);assert.notDeepEqual(first().position,before)
  if(layer==='plan')assert.ok(Math.abs(node(id).position[1]-.5)<.00001)
  before=structuredClone(first().position)
  dragHandle('axis:0',27,12,true);assert.deepEqual(first().position,before)
  assert.deepEqual(app.nowCam(),beforePose)
  console.log('PASS 视图放置与指针拖动',layer)
}
c=camOriginal;stage.viewCamera=c
go('catalog:tree');assert.equal(all('#pop .mdChoice').length,46)
go('catalog:terrain');assert.equal(all('#pop .mdChoice').length,13)
go('make:tree:10');go('finish')
assert.equal(first().name,'黄山松')
set('param:height',7);assert.equal(first().params.height,7)
console.log('PASS 植被与地形目录及树木参数更新')


const more=state('ops');app.scenes.ops=more;app.S=more;app.U.layer='geo';app.render()
go('make:splatCamera');go('finish');assert.equal(first().kind,'splatCamera')
assert.equal(model.hasMesh(),false)
const b1=model.create('box',null,v(0,0,0)),b2=model.create('box',null,v(2,0,0))
model.select([b1]);go('linkSame');assert.equal(node(b2).sourceId,b1)
model.select([b2]);go('detach');assert.equal(node(b2).shape,'box')
model.select([b1]);go('mod:mirror:toggle');go('mod:mirrorClip');assert.equal(first().repeat.mirrorClip,true)
assert.ok(Math.abs(model.find(b1).children[0].geometry.boundingBox.min.x+0.0001)<1e-6, '原生镜像裁剪保留接缝搭接')
assert.equal(model.find(b1).children.length,2)
const curve1=model.create('curve',null,v(0,0,0),[[2,0,1],[3,1,1],[4,0,1]])
const cp=lib.points(app.S.models,node(curve1))[0]
const place0=model.find(cp.id).getWorldPosition(v(0,0,0))
go('recenter')
assert.ok(model.find(cp.id).getWorldPosition(v(0,0,0)).distanceTo(place0)<1e-6)
model.select([cp.id]);go('branch');assert.equal(model.controls.armed.branchId,cp.id)
model.controls.armed.points.push(v(1,1,1));go('finish');assert.equal(first().parentId,cp.id)
const curve2=model.create('curve',null,v(0,0,-4),[[1,0,0],[3,2,1],[5,0,0]])
model.select([curve1,curve2]);go('loft')
assert.deepEqual(node(curve1).loft.through,[curve2])
go('stopLoft');assert.ok(!node(curve1).loft)
const wallID=model.create('wall',null,v(0,0,0),[[-2.5,0,0],[2.5,0,0]])
let wallHit=lib.wallPosition(app.S.models,node(wallID),v(1,1.3,0))
assert.ok(Math.abs(wallHit.along-3.5)<.0001)
go('make:window')
model.controls.armed.wallPoint=wallHit;go('finish')
assert.ok(Math.abs(first().station-3.5)<.0001)
const roomID=model.create('room',null,v(0,0,0))
set('build:floorThickness',.32);assert.equal(node(roomID).floor.thickness,.32)
go('toggleField:room-ceiling/room-ceiling');assert.ok(!node(roomID).ceiling)
console.log('PASS 全景球、同形链接、镜像裁剪、轮廓原点、分支、放样、墙面坐标开窗、楼板厚度')
const hostSource=readFileSync(new URL('../work/app.js',import.meta.url),'utf8')
assert.match(hostSource,/if\(mod&&key==='KeyZ'\)return act\(\(\)=>history\(!e.shiftKey\)\)/)
const hist=createHistory(()=>app.project)
app.remember=label=>hist.remember(label,app.S)
const freshScene=state('demoScatter');app.S=freshScene;app.scenes.demoScatter=freshScene;app.render()
id=model.create('box',null,v(0,0,0))
go('treeMenu');assert.ok($('[data-a="md:drawing"]').disabled);app.hidePop()
go('scatter')
assert.equal($('#mdSurfaceForm').hidden,true)
set('form:curve','newArea');assert.equal($('[data-input="md:form:area"]').value,'inside')
set('form:surface','floor');assert.equal($('#mdSurfaceForm').hidden,false)
$('#mdFcount').value=12;$('#mdFslopeMin').value=10;$('#mdFslopeMax').value=5
const prior=freshScene.models
go('apply:scatter');assert.equal(freshScene.models,prior);assert.equal(app.dlg.open,true)
$('#mdFslopeMin').value=0
go('slopeAdd');assert.equal(all('.mdSlopeRow').length,4)
go('slopeRemove',{target:$('.mdSlopeRow [data-a="md:slopeRemove"]')})
assert.equal(all('.mdSlopeRow').length,3)
go('apply:scatter');assert.equal(app.dlg.open,false)
assert.equal(model.find(id).children.length,12)
assert.equal(app.S.models.filter(o=>o.kind==='curve').length,1)
go('scatter');$('#mdFstrength').value=100;go('apply:scatter')
assert.equal(model.find(id).children.length,0)
go('scatter');$('#mdFstrength').value=0;go('apply:scatter')
assert.equal(model.find(id).children.length,12)
go('clearRepeat:scatter')
assert.equal(model.find(id).children.length,1)
const activeLine=model.create('curve',null,v(0,0,0),[[0,0,0],[2,1,1],[3,0,0]])
model.select([activeLine])
const save=app.saveAs,downloads=[]
app.saveAs=(blob,title,ext)=>downloads.push({blob,title,ext})
for(const ext of ['svg','dxf']){
 go('treeMenu');assert.ok(!$('[data-a="md:drawing"]').disabled)
 go('drawing');assert.equal($('[data-input="md:form:scope"]').value,'chosen')
 set('form:ext',ext);go('saveDrawing')
 const file=downloads.at(-1);assert.equal(file.ext,ext)
 assert.equal(app.dlg.open,false)
 const back=await readModelFile(new File([file.blob],file.title+'.'+file.ext),[0,0,0])
 assert.equal(back.filter(o=>o.kind==='curve').length,1)
 assert.equal(back.filter(o=>o.kind==='curvePoint').length,3)
}
app.saveAs=save
console.log('PASS 菜单→选中曲线→下载 SVG/DXF 文件回读、贴面区域、坡度点、无效输入保留、过滤和清除')
const evScene=state('events');app.S=evScene;app.scenes.events=evScene
app.render();id=model.create('box',null,v(0,0,0));hist.finish()
const ctl=(back,meta)=>document.getElementById('stage').dispatchEvent(new window.KeyboardEvent('keydown',{code:'KeyZ',key:'z',bubbles:true,cancelable:true,ctrlKey:!meta,metaKey:!!meta,shiftKey:!back}))
// Run the current host's actual keyboard, transient-reset and history functions.
// Only browser shell plumbing (application focus, WebGL paint and modal status) is substituted here.
const fns=['keyboard','resetTransient','history'].map(name=>{
 const start=hostSource.indexOf('function '+name+'(')
 const end=hostSource.indexOf('\n}',start)+2
 if(start<0||end<=start)throw Error('missing host '+name)
 return hostSource.slice(start,end)
})
const host={scrubber:{cancel(){}},changes:hist,S:app.S,U:app.U,scenes:app.scenes,pop:{hidden:true},media:{},files:{},viewerKit:{},player:{},motion:{},studio:{},model,dlg:app.dlg,loading:false,rig:{stop(){}},stop(){},target:()=>pose,transition(){},clearTimeout,wheelEnd:null,toastMsg:m=>logs.push(m),refreshScene:()=>{app.S=host.S;app.render()}}
vm.runInNewContext(fns.join('\n'),host)
document.addEventListener('keydown',host.keyboard)
const oldPos=structuredClone(node(id).position)
dragHandle('axis:0',54,12)
const newPos=structuredClone(node(id).position);assert.notDeepEqual(oldPos,newPos)
ctl(true,false);assert.deepEqual(node(id).position,oldPos)
ctl(false,true);assert.deepEqual(node(id).position,newPos)
dragHandle('free:0',-23,13,true)
assert.deepEqual(node(id).position,newPos)
ctl(true,true);assert.deepEqual(node(id).position,oldPos)
console.log('PASS app.js 现行快捷键分派、历史回退和 history.js 事务，DOM Ctrl + Z、Cmd + Shift + Z、Cmd + Z')
go('scatter');set('form:curve','newArea');set('form:surface','floor');go('apply:scatter')
assert.equal(model.find(id).children.length,6);hist.finish()
ctl(true,false)
assert.equal(model.find(id).children.length,1)
assert.equal(app.S.models.length,1)
ctl(false,true)
assert.equal(model.find(id).children.length,6)
console.log('PASS 新建贴面区域及散布同次撤销和重做')
app.U.lHide=app.U.rHide=true
const objFile=name=>new File(['v 0 0 0\nv 1 0 0\nv 0 0 1\nf 1 2 3'],name)
const picks=[]
let chosenFiles=[objFile('first.obj'),objFile('second.obj')]
app.pickFiles=async(accept,multiple)=>{picks.push([accept,multiple]);return chosenFiles}
const beforeCount=app.S.models.length
await go('import')
assert.equal(app.S.models.length,beforeCount+2)
assert.equal(first().fileName,'second.obj')
const beforeReplace=first().id
chosenFiles=[]
await go('replaceFile')
assert.equal(first().fileName,'second.obj')
chosenFiles=[objFile('replacement.obj')]
await go('replaceFile')
assert.equal(first().id,beforeReplace)
assert.equal(first().fileName,'replacement.obj')
assert.deepEqual(picks.map(([accept,multiple])=>[accept.includes('.chisel'),multiple]),[[true,true],[false,false],[false,false]])
expectCollapsed()
console.log('PASS 原生文件选择、多模型导入、取消与原位替换')
if(logs.length)console.log('feedback',logs)
}catch(e){console.error(String(e.message).slice(0,380));console.error(e.stack?.split('\n').map(r=>r.length>235?r.slice(-84):r).slice(0,8));process.exitCode=1}
