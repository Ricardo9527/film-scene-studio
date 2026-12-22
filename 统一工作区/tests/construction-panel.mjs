// Click the integrated inspector and let the application's action parser,
// draft cache and scene history process every edit. No external workspace.
import {bundle,checksum} from './model-run.mjs'
import {createRequire} from 'node:module'
import {createHistory} from '../work/history.js'
import assert from 'node:assert/strict'
const require=createRequire(import.meta.url)
const {JSDOM}=require(process.env.JSDOM||'jsdom')
const {window}=new JSDOM('<!doctype html><body><div id="stage"></div><div id="rightBody"></div><dialog id="dlg"></dialog><div id="pop"></div>',{pretendToBeVisual:true})
const {document}=window
Object.assign(globalThis,{window,document,self:window,CSS:{escape:x=>x},Event:window.Event,DOMParser:window.DOMParser})
const {G,create,T}=await bundle("export * as T from '@film/vendor/three.module.js';export * as G from './modelGeometry.js';export {default as create} from './model.js'")
const host=document.querySelector('#rightBody')
const $=s=>document.querySelector(s),all=s=>[...document.querySelectorAll(s)]
const h=x=>String(x??'').replaceAll('&','&amp;').replaceAll('"','&quot;').replaceAll('<','&lt;')
const icon=k=>'<svg class="'+k+'"></svg>'
const btn=(k,txt,tip='',cls='',attr='')=>'<button type="button" data-a="'+k+'" class="'+cls+'" '+(tip?'aria-label="'+h(tip)+'" ':'')+attr+'>'+txt+'</button>'
const log=[]
const project={id:'fixture',scenes:{}}
const changes=createHistory(()=>project)
const app={U:{layer:'geo',left:'objects',right:'props'},$,all,btn,h,icon,changes,dlg:$('#dlg'),gap:'',chevron:'',
 ib:(k,i,t,c,s,extra)=>btn(k,icon(i),t,c,extra),short:(v,n=1)=>String(+v.toFixed(n)),
 tick:(k,l,c,t='',d=false)=>btn(k,l,t,'toggle','role="switch" aria-checked="'+c+'" '+(d?'disabled':'')),
 sel:(k,l,items,v)=>'<select data-input="'+k+'" aria-label="'+h(l)+'">'+items.map(([id,n])=>'<option value="'+h(id)+'" '+(id==v?'selected':'')+'>'+h(n)+'</option>').join('')+'</select>',
 range:(k,v,min,max,step,l)=>'<input type="range" data-range="'+k+'" aria-label="'+h(l)+'" value="'+v+'" min="'+min+'" max="'+max+'" step="'+step+'">',
 row:(a,b)=>'<div class="row"><span>'+a+'</span>'+b+'</div>',
 input:(k,v,l,attrs='')=>'<input class="number" aria-label="'+h(l)+'" data-input="'+k+'" value="'+h(v)+'" '+attrs+'>',
 render(){app.rightHTML();app.redraw()},rightHTML(){host.innerHTML=model.inspector()},redraw(){model.group()},leftHTML(){},
 remember(label){changes.remember(label,app.S)},toastMsg:m=>log.push(m),hidePop(){$('#pop').innerHTML=''},popup(k,b,html){$('#pop').innerHTML=html},active:()=>[],allowed:()=>true
}
const model=create(app)
model.inspect.init()
document.addEventListener('click',e=>{
 const el=e.target.closest('[data-a]')
 if(el)model.action(el.dataset.a,el,e)
})
for(const event of ['input','change'])document.addEventListener(event,e=>model.input(e.target,e))
const a=k=>$('[data-a="md:'+k+'"]')
const select=(...ids)=>model.select(ids)
const n=()=>G.indexOf(app.S.models,app.S.selection.id)
const mesh=(id=n().id)=>model.find(id).children.find(o=>o.isMesh)?.geometry
let seq=0
function setup(kind,others=[]){
 const ns=G.construct(kind,[0,0,0]),id=ns[0].id
 const state={id:'scene'+(++seq),models:[...ns,...others],modelSelection:[id],selection:{type:'model',id},cams:[],closed:[],paths:[],ground:true}
 app.S=project.scenes[state.id]=state;app.render()
}
function step(back=true){
 const tx=changes.step(back,app.S)
 assert.ok(tx,'expected history entry')
 app.S=project.scenes[app.S.id]=tx.data;app.render()
}
function click(k){
 const el=a(k);assert.ok(el,'missing button '+k);assert.ok(!el.matches(':disabled'),k)
 el.click()
}
const field=(k,t='number')=>$('[data-field="'+k+'"] '+(t==='select'?'select':'input[type='+t+']'))
const send=(el,value,phase)=>{
 assert.ok(el,'input missing for '+value)
 el.value=value
 if(phase!=='change')el.dispatchEvent(new window.Event('input',{bubbles:true}))
 if(phase!=='input')el.dispatchEvent(new window.Event('change',{bubbles:true}))
}
const pick=(k,v)=>send(field(k,'select'),v)
const go=(k,v)=>send(field(k),v)
const track=k=>$('input[type=range][data-input="md:mod:'+k+'"]')
try{
 const pivot=G.canon('group','参考中心',[3,0,0])
 setup('box',[pivot])
 assert.ok(field('shapeParams/size'));assert.ok(a('mod:csg:cut'))
 click('mod:csg:cut');assert.equal(n().csg,'cut')
 assert.match(host.textContent,/暂时没有可作用的对象/);assert.ok(a('mod:useCollider').disabled)
 step();assert.ok(!n().csg);step(false);assert.equal(n().csg,'cut')
 click('mod:csg:none');click('mod:seeInside');assert.equal(n().params.thickness,.01)
 assert.equal(field('shapeParams/thickness').valueAsNumber,.01)
 step();assert.equal(n().params.thickness,0)
 click('mod:mirror:toggle');click('mod:mirror:z');click('mod:mirrorClip')
 assert.deepEqual(n().repeat.mirror,['x','z']);assert.equal(n().repeat.mirrorClip,true)
 step();step();step();assert.equal(n().repeat,undefined)
 click('mod:radialAxis:toggle')
 assert.equal(model.find(n().id).children.length,6)
 send(track('radialCount'),8,'input')
 assert.equal(n().repeat.radialCount,6)
 assert.equal(model.find(n().id).children.length,8)
 send(track('radialCount'),11,'input');send(track('radialCount'),11,'change')
 assert.equal(n().repeat.radialCount,11);assert.equal(model.find(n().id).children.length,11)
 step();assert.equal(n().repeat.radialCount,6);step(false);assert.equal(n().repeat.radialCount,11)
 send(track('radialCount'),24,'input')
 document.dispatchEvent(new window.KeyboardEvent('keydown',{bubbles:true,code:'Escape'}))
 assert.equal(n().repeat.radialCount,11);assert.equal(model.find(n().id).children.length,11)
 click('mod:repeatOrigin:node');click('mod:sampleOrigin')
 assert.ok(model.inspect.properties.sampling())
 assert.ok(model.inspect.properties.sample(pivot.id))
 assert.equal(n().repeat.originNodeId,pivot.id)
 click('mod:repeatOffset')
 send($('[data-input="md:mod:repeatOffsetValue:0"]'),.75)
 assert.deepEqual(n().repeat.originOffset,[.75,0,0])
 console.log('PASS 面板布尔、内部、重复、连续预览、单次撤销、Esc 恢复、采样、偏移')
 setup('room')
 const roomID=n().id,original=checksum(mesh())
 go('wall/wallThickness',.5)
 assert.equal(n().thickness,.5);assert.notEqual(checksum(mesh()),original)
 step();assert.equal(n().thickness,.2);assert.equal(checksum(mesh()),original)
 go('room-cap-eaves/room-cap-overhang',1.2)
 assert.equal(n().cap.overhangEave,1.2)
 click('toggleField:room-floor/room-floor')
 assert.ok(!n().floor);assert.ok(!field('room-floor/room-floor-thickness'))
 step();assert.ok(n().floor);assert.ok(field('room-floor/room-floor-thickness'))
 pick('room-cap-tiles/room-cap-tiles','barrel')
 assert.equal(n().cap.tiles.kind,'barrel')
 const tiles=checksum(mesh())
 click('pickField:room-cap-tiles/room-cap-tiles-detail:1')
 assert.equal(n().cap.tiles.detail,'final');assert.notEqual(checksum(mesh()),tiles)
 const win=app.S.models.find(n=>n.kind==='window')
 select(win.id)
 const before=checksum(mesh(roomID))
 pick('window/windowType','roundedArch')
 assert.equal(n().type,'roundedArch');assert.ok(field('window/windowArch_sweep')&&a('pickField:window/windowArch_rise:0'))
 assert.notEqual(checksum(mesh(roomID)),before)
 click('toggleField:window/windowLattice')
 assert.equal(n().lattice.style,'grid')
 pick('window/windowLatticeStyle','diamond');assert.equal(n().lattice.style,'diamond')
 click('toggleField:windowRhythm/windowRepeat');go('windowRhythm/windowRepeatCount',4)
 assert.equal(n().array.count,4)
 const ids=app.S.models.filter(n=>n.kind==='curvePoint').map(n=>n.id)
 select(ids[0]);go('curvePoint/cornerRadius',.25)
 assert.ok(ids.every(id=>G.indexOf(app.S.models,id).radius===.25))
 click('alternate:curvePoint/cornerRadius:1')
 assert.ok(ids.every(id=>G.indexOf(app.S.models,id).chamfer))
 console.log('PASS 面板墙体、屋顶、地板、门窗、重复、控制点联动')
 // A deliberately oblique corner distinguishes the optional alignment
 // from the native rule that always preserves nearly-square single corners.
 for(const aligned of [true,false]){
  setup('room')
  const [room,a,b,c,d]=app.S.models
  a.position=[-3,0,-2];b.position=[3,0,-2];c.position=[3,0,2];d.position=[-1,0,2]
  if(!aligned)click('toggleField:wall/aligned')
  select(a.id)
  send($('[data-input="md:xf:position:0"]'),-2)
  const other=G.indexOf(app.S.models,d.id)
  assert.ok(Math.abs(other.position[0]-(aligned?-.2:-1))<1e-7)
  assert.ok(Math.abs(other.position[2]-(aligned?1.6:2))<1e-7)
  step();assert.deepEqual(G.indexOf(app.S.models,d.id).position,[-1,0,2])
 }
 setup('curve')
 const parent=n()
 click('toggleField:curve/curveGrounded')
 const pt=app.S.models[2];select(pt.id)
 const height=pt.position[1]
 send($('[data-input="md:xf:position:1"]'),height+2)
 assert.equal(n().position[1],height)
 setup('cylinder')
 assert.equal($('[data-field="shapeParams/sides"] .mpLimit').textContent,'圆角')
 assert.equal($('[data-field="shapeParams/sides"] .mpLimit').hidden,false)
 go('shapeParams/sides',8)
 assert.equal($('[data-field="shapeParams/sides"] .mpLimit').hidden,true)
 console.log('PASS 斜墙角对齐开关及撤销、贴地控制点高度、圆柱边数顶端文案')

 setup('curve')
 go('curve/tubeWall',.05);const empty=checksum(mesh());go('curve/tubeLeaves',6)
 assert.equal(n().tube.leaves,6)
 assert.notEqual(checksum(mesh()),empty)
 assert.ok(field('curve/tubeLeafSide'))
 send(all('[data-field="curve/tubeTwist"] input')[1],90)
 assert.equal(n().tube.twist.at(-1).degrees,90)
 assert.ok(!field('curve/tubeLeaves'))
 step();assert.ok(field('curve/tubeLeaves'));assert.equal(n().tube.leaves,6)
 setup('room')
 const room=n().id,door=app.S.models.find(q=>q.kind==='window').id
 select(door)
 const custom=k=>$('[data-input="md:custom:'+k+'"]')
 assert.equal(a('custom:inset').getAttribute('aria-checked'),'false')
 assert.ok(custom('depth').disabled)
 click('custom:inset')
 assert.ok(!custom('depth').disabled)
 assert.ok(a('toggleField:window/windowWalkThrough').matches(':disabled'))
 send(custom('depth'),.12,'input');send(custom('depth'),.15)
 assert.equal(n().depth,.15);assert.equal(n().hole,false)
 step();assert.notEqual(n().depth,.15);step()
 assert.ok(n().hole!==false);assert.equal(custom('depth').disabled,true)
 select(room)
 click('pickField:room-cap-slope/room-cap-slope-kind:1')
 const graph=()=>$('svg.mcGraph')
 function pointer(type,el,x,y,attrs={}){
  const event=new window.MouseEvent(type,{bubbles:true,cancelable:true,clientX:x,clientY:y,button:0,...attrs})
  Object.defineProperty(event,'pointerId',{value:27})
  el.dispatchEvent(event)
 }
 function addSample(roof){
  const w=256,y=roof?96:168,height=y-20
  const el=graph();assert.ok(el)
  el.getBoundingClientRect=()=>({left:0,top:0,width:w,height:y})
  const before=n().id,prop=()=>roof?n().cap.slopeCurve:n().tube.width
  const orig=prop()?.length
  pointer('pointerdown',el,128,10+height*.7)
  pointer('pointermove',el,128,10+height*.6)
  assert.equal(prop()?.length,orig,'drag only previews')
  pointer('pointerup',el,128,10+height*.6)
  assert.equal(n().id,before)
  assert.equal(prop().length,3)
  assert.ok(Math.abs(prop()[1].x-.5)<1e-8)
  assert.ok(Math.abs(prop()[1].y-.4)<1e-8)
  step();assert.equal(prop()?.length,orig)
  step(false);assert.equal(prop().length,3)
  graph().getBoundingClientRect=el.getBoundingClientRect
  pointer('dblclick',graph(),128,10+height*.6)
  assert.equal(prop().length,2)
  step();assert.equal(prop().length,3)
 }
 addSample(true)
 console.log('PASS 实际面板窗体内嵌与屋顶剖面曲线，拖动、双击删除、撤销')
 setup('curve')
 assert.equal(all('.mcStop').length,0)
 click('custom:addRadius')
 assert.equal(all('.mcStop').length,1)
 step();assert.equal(all('.mcStop').length,0)
 click('custom:addRadius')
 send(custom('position:0'),.2)
 send(custom('position:0'),.3,'input');send(custom('position:0'),.4,'input');send(custom('position:0'),.5)
 assert.equal(n().tube.width[0].x,.5)
 step();assert.equal(n().tube.width[0].x,.2)
 send(custom('radius:0'),.6,'input');send(custom('radius:0'),.8)
 assert.equal(n().tube.radius,.8)
 step();assert.equal(n().tube.radius,.5)
 click('custom:addRadius');click('custom:select:1')
 assert.deepEqual(all('.mcStop').map(r=>r.getAttribute('aria-selected')),['false','true'])
 model.context({target:$('.mcStop'),clientX:120,clientY:180,preventDefault(){}})
 click('custom:invert')
 assert.deepEqual(all('.mcStop').map(r=>r.getAttribute('aria-selected')),['true','false'])
 click('custom:drop:0')
 assert.equal(all('.mcStop').length,1)
 step();assert.equal(all('.mcStop').length,2)
 setup('curve')
 click('pickField:radiusControls/tubeWidthBy:1')
 assert.ok(graph())
 addSample(false)
 console.log('PASS 半径控制点与宽度曲线模式、拖动提交、反选、删除与撤销')
 function rectangle(x,name){
  const rows=G.construct('curve',[x,0,0],null,G.UNIT_PLAN)
  rows[0].closed=true;rows[0].name=name
  rows.slice(1).forEach(r=>r.corner='both')
  return rows
 }
 const rectA=rectangle(0,'曲线 A'),rectB=rectangle(2,'曲线 B')
 setup('box',[...rectA,...rectB]);select(rectA[0].id)
 assert.equal(custom('offset').valueAsNumber,.1)
 send(custom('offset'),.25)
 assert.equal(changes.can(true,app.S),false)
 click('custom:copyOffset')
 assert.equal(n().name,'曲线 A offset')
 assert.equal(n().closed,true)
 assert.equal(G.points(app.S.models,n())[0].position[0],-3.25)
 step()
 select(rectA[0].id,rectB[0].id)
 for(const op of ['union','subtract','intersect']){
  assert.ok(a('custom:combine:'+op))
  click('custom:combine:'+op)
  assert.equal(n().name,'曲线 A '+op)
  assert.ok(G.points(app.S.models,n()).length>=4)
  step()
 }
 const imported={...G.canon('import','独立导入模型'),fileName:'部件.obj',unitScale:1,asset:G.registerMesh(new T.BoxGeometry())}
 setup('curve',[imported]);select(imported.id)
 click('custom:scale:up');assert.equal(n().unitScale,10);assert.deepEqual(n().scale,[10,10,10]);step()
 assert.equal(n().unitScale,1);assert.deepEqual(n().scale,[1,1,1])
 console.log('PASS 原生闭合曲线偏移与布尔、导入模型缩放、一次撤销还原')
 setup('box')
 let leaves=0
 app.leaveMotion=()=>{if(app.S.movie){leaves++;app.S.movie=false}}
 app.motion={busy:false};app.S.movie=true;app.S.selection={type:'path',id:'move'}
 const box=app.S.models[0]
 model.action('md:select:'+box.id,null,{})
 assert.equal(leaves,1);assert.equal(app.S.movie,false)
 app.S.movie=true;model.action('md:root:refs',null,{})
 assert.equal(leaves,2);assert.equal(app.S.selection.id,'refs')
 app.S.movie=true;app.motion.busy=true;model.action('md:select:'+box.id,null,{})
 assert.equal(leaves,2);assert.equal(app.S.movie,true)
 console.log('PASS 运镜状态下选择物体或参考组返回静帧，显式拾取期间不误退出')
 assert.deepEqual(log.filter(x=>!x.includes('原点')),[])
 console.log('PASS 面板管壁与叶片、扭转切换、回撤与显示条件')
}catch(e){console.error('Inspector messages',log);console.error(e.message,e.stack?.split('\n').slice(0,10).map(l=>l.slice(-110)));process.exitCode=1}
finally{window.close()}
