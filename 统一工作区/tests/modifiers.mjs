// Exercise the native Chisel property callbacks through the offline inspector's rows.
import assert from 'node:assert/strict'
import {createRequire} from 'node:module'
import {readFileSync} from 'node:fs'
import {bundle} from './model-run.mjs'
const require=createRequire(import.meta.url)
const {JSDOM}=require(process.env.JSDOM||'jsdom')
const {window}=new JSDOM('<body><aside id="props"></aside></body>')
const host=window.document.querySelector('aside')
const {G,N,M,A}=await bundle("export * as G from './modelGeometry.js';export * as N from './modelNative.js';export * as M from './modelModifiers.js';export * as A from './modelArchive.js'")
const clone=structuredClone
const logs=[],undo=[],redo=[]
const esc=s=>String(s??'').replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('"','&quot;')
const icon=n=>'<svg class="'+n+'"></svg>'
const btn=(k,label,tip='',cls='',attr='')=>'<button data-a="'+k+'" '+(tip?'aria-label="'+tip+'" ':'')+' class="'+cls+'" '+attr+'>'+label+'</button>'
const app={btn,icon,ib:(k,i,tip,cls,n,att)=>btn(k,icon(i),tip,cls,att),h:esc,short:(v,n)=>String(+v.toFixed(n)),
 input:(k,v,l,att)=>'<input data-input="'+k+'" aria-label="'+l+'" value="'+v+'" '+att+'>',
 toastMsg:s=>logs.push(s),rightHTML(){host.innerHTML=m.html(current())}}
const fixture=JSON.parse(readFileSync(new URL('./model-example.json',import.meta.url))).models
const s={models:fixture},list=()=>s.models,node=id=>list().find(n=>n.id===id)
let ids=['example-part-0'],preview=null
const current=()=>node(ids.at(-1))
const select=(...next)=>{ids=next;app.rightHTML()}
const air=(fn,base=list())=>{const ns=clone(base);if(fn(ns)===false)return base;return ns}
function run(label,fn){
 const old=list(),next=air(fn)
 if(next!==old){undo.push(old);redo.length=0;s.models=next}
 app.rightHTML()
}
const ops={chosen:()=>ids,current,guard:ns=>{if(ns.some(n=>G.locked(list(),n)))throw Error('锁定');return ns},node,list,S:()=>s,run}
const ui={fold:(label,body,on,key)=>'<details data-section="'+key+'" '+(on?'open':'')+'><summary>'+label+'</summary>'+body+'</details>',
 help:t=>'title="'+esc(t)+'"',
 preview(el,label,edit){preview??=list();s.models=air(edit,preview)},
 cancel(){if(preview)s.models=preview;preview=null},
 commit(el,label,edit){this.cancel();run(label,edit)}}
const m=M.createModifiers(app,ops,ui)
const q=sel=>host.querySelector(sel)
const action=key=>q('[data-a="md:mod:'+key+'"]')
const field=(key,type='range')=>q('input[type='+type+'][data-input="md:mod:'+key+'"]')
const on=(key,attr='aria-pressed')=>action(key)?.getAttribute(attr)==='true'
const enabled=key=>on(key,'aria-checked')
function click(key){
 const target=action(key)
 assert.ok(target,'missing control '+key)
 assert.ok(!target.disabled,'disabled control '+key)
 assert.equal(m.action(...key.split(':'),target),true)
}
function set(key,v,live=false,type='range'){
 const el=field(key,type)
 assert.ok(el,'missing '+key)
 el.value=v
 const [code,arg]=key.split(':')
 assert.ok(m.input(code,arg,el,live))
}
const step=(from=undo,to=redo)=>{assert.ok(from.length);to.push(list());s.models=from.pop();app.rightHTML()}
const clear=()=>{undo.length=0;redo.length=0;preview=null}
const fmt=n=>JSON.parse(JSON.stringify(n))
const xyz=(n,ns)=>N.repeatElements(n,ns).map(x=>G.v3(n.position).applyMatrix4(x.element).toArray().map(v=>+v.toFixed(5)))
try {
 app.rightHTML()
 assert.equal(current().name,'基台')
 assert.ok(on('csg:none'))
 assert.ok(enabled('useCollider'))
 assert.ok(!enabled('seeInside'))
 assert.ok(action('mirrorClip').disabled&&action('radialClip').disabled)
 assert.ok(!field('radialCount')&&!action('repeatOrigin:parent'))
 assert.match(action('mirror:x').closest('[title]').title,/四个副本/)
 assert.match(action('seeInside').closest('[title]').title,/内部/)
 click('csg:cut')
 assert.equal(current().csg,'cut')
 assert.ok(on('csg:cut'))
 assert.ok(action('useCollider').disabled)
 assert.ok(!enabled('useCollider'))
 assert.match(host.textContent,/暂时没有可作用的对象/)
 assert.match(action('useCollider').closest('[title]').title,/去除几何体/)
 step();assert.ok(on('csg:none'));step(redo,undo);assert.ok(on('csg:cut'))
 click('csg:intersect');assert.equal(current().csg,'intersect')
 click('csg:union');assert.equal(current().csg,'union')
 click('csg:none');assert.equal(current().csg,undefined)
 assert.ok(!action('useCollider').disabled&&enabled('useCollider'))
 const count=undo.length
 click('csg:none');assert.equal(undo.length,count)
 click('useCollider');assert.equal(current().useCollider,false)
 step();assert.ok(enabled('useCollider'))
 click('seeInside')
 assert.equal(current().params.thickness,.01);assert.ok(current().seeInside)
 step();assert.equal(current().params.thickness,0);assert.ok(!current().seeInside)
 step(redo,undo);click('seeInside')
 assert.equal(current().params.thickness,.01);assert.equal(current().seeInside,false)
 console.log('PASS 基台单选布尔角色、未命中提示、碰撞开关、查看内部自动厚度与撤销')

 clear();click('mirror:toggle')
 assert.deepEqual(current().repeat,{mirror:['x']})
 assert.ok(enabled('mirror:toggle')&&on('mirror:x')&&!on('mirror:y'))
 assert.ok(!action('mirrorClip').disabled&&on('repeatOrigin:parent'))
 click('mirror:z');assert.deepEqual(current().repeat.mirror,['x','z'])
 click('mirrorClip');assert.equal(current().repeat.mirrorClip,true)
 assert.equal(N.repeatElements(current(),list()).length,4)
 assert.match(host.textContent,/4 个副本/)
 for(let i=0;i<3;i++)step()
 assert.equal(current().repeat,undefined)
 click('radialAxis:toggle')
 assert.deepEqual(current().repeat,{radialAxis:'y',radialCount:6,radialSweep:360})
 assert.equal(field('radialCount').min,'2');assert.equal(field('radialCount').max,'36')
 assert.equal(field('radialSweep').step,'15');assert.equal(field('radialSweep').min,'15')
 assert.equal(field('radialSweep').max,'360')
 step();assert.ok(!field('radialCount')&&!field('radialSweep')&&!action('repeatOrigin:world'))
 step(redo,undo)
 const before=undo.length
 set('radialCount',8,true);set('radialCount',11,true)
 assert.equal(undo.length,before);assert.equal(current().repeat.radialCount,11)
 assert.equal(field('radialCount','number').value,'11')
 set('radialCount',11)
 assert.equal(undo.length,before+1)
 step();assert.equal(current().repeat.radialCount,6)
 set('radialCount',40,false,'number');assert.equal(current().repeat.radialCount,36)
 set('radialCount',4);set('radialSweep',218,false,'number')
 assert.equal(current().repeat.radialSweep,225)
 set('radialSweep',180,true)
 assert.equal(current().repeat.radialSweep,180)
 ui.cancel();app.rightHTML();assert.equal(current().repeat.radialSweep,225)
 const clip0=on('radialClip');click('radialClip');assert.equal(current().repeat.radialClip,!clip0)
 click('radialAxis:z');assert.deepEqual(current().repeat.radialAxis,'z')
 assert.ok(!on('radialAxis:y')&&on('radialAxis:z'))
 click('radialAxis:z');assert.equal(current().repeat,undefined)
 console.log('PASS 镜像与径向、组合裁剪、动态字段、数值与滑块同步、连续拖动单步撤销')

 const [base]=G.construct('box',[3,0,0]),pivot=G.canon('group','参考原点',[1,0,0])
 base.name='原点测试'
 s.models=[base,pivot];clear();select(base.id)
 click('mirror:x')
 assert.deepEqual(xyz(current(),list()),[[3,0,0],[-3,0,0]])
 click('repeatOrigin:world')
 assert.equal(current().repeat.origin,'world')
 const worldNodes=await A.readChisel(await A.writeChisel({models:list()}),'世界原点')
 assert.equal(worldNodes.find(n=>n.name===base.name).repeat.origin,'world')
 click('repeatOrigin:node');click('sampleOrigin')
 assert.ok(m.sampling());assert.ok(m.sample(pivot.id));assert.ok(!m.sampling())
 assert.deepEqual(ids,[base.id])
 assert.equal(current().repeat.originNodeId,pivot.id)
 assert.deepEqual(xyz(current(),list()),[[3,0,0],[-1,0,0]])
 assert.match(host.textContent,/参考原点/)
 click('repeatOffset');assert.deepEqual(current().repeat.originOffset,[0,0,0])
 set('repeatOffsetValue:0',.5,false,'number')
 assert.deepEqual(current().repeat.originOffset,[.5,0,0])
 assert.deepEqual(xyz(current(),list()),[[3,0,0],[0,0,0]])
 click('sampleOrigin');assert.ok(m.cancel());assert.ok(!m.sampling())
 click('sampleOrigin');select(pivot.id);assert.ok(!m.sampling());assert.equal(m.sample(base.id),false)
 select(base.id)
 click('useCollider');click('seeInside');click('mirrorClip')
 const stored=await A.writeChisel({models:list()})
 const round=await A.readChisel(stored,'原点测试回读')
 const back=round.find(n=>n.name===base.name),target=round.find(n=>n.name===pivot.name)
 assert.ok(back&&target);assert.notEqual(target.id,pivot.id)
 assert.equal(back.repeat.originNodeId,target.id)
 assert.equal(back.repeat.origin,'node');assert.deepEqual(back.repeat.originOffset,[.5,0,0])
 assert.equal(back.repeat.mirrorClip,true);assert.equal(back.useCollider,false);assert.equal(back.seeInside,true)
 assert.equal(back.params.thickness,.01)
 assert.deepEqual(xyz(back,round),xyz(current(),list()))
 assert.deepEqual(fmt(current()).repeat,JSON.parse(JSON.stringify(s)).models[0].repeat)
 click('clearOrigin');assert.ok(on('repeatOrigin:parent'));assert.ok(!action('sampleOrigin'))
 assert.equal(current().repeat.originNodeId,undefined)
 click('repeatOffset');assert.equal(current().repeat.originOffset,undefined)
 console.log('PASS 父级、世界、自定义原点与偏移实算，采样取消与切换，.chisel 回读 ID 隔离')

 const [one]=G.construct('box',[0,0,0]),[two]=G.construct('box',[.25,0,0])
 one.name='原形';two.name='切割形'
 one.csg='union';two.csg='cut'
 s.models=[one,two];clear();select(one.id,two.id)
 assert.ok(['none','cut','union','intersect'].every(k=>!on('csg:'+k)))
 assert.ok(!host.textContent.includes('暂时没有可作用的对象'))
 click('csg:none');assert.ok(list().every(n=>!n.csg));step()
 assert.equal(node(one.id).csg,'union');assert.equal(node(two.id).csg,'cut')
 const roles=await A.readChisel(await A.writeChisel({models:list()}),'布尔测试')
 assert.equal(roles.find(n=>n.name===one.name).csg,'union')
 assert.equal(roles.find(n=>n.name===two.name).csg,'cut')
 click('mirror:toggle');assert.ok(list().every(n=>n.repeat.mirror[0]==='x'))
 click('radialAxis:z');set('radialCount',8)
 assert.ok(list().every(n=>n.repeat.radialAxis==='z'&&n.repeat.radialCount===8))
 step();assert.ok(list().every(n=>n.repeat.radialCount===6))
 const old=clone(one)
 old.sym={mirror:[0,2],axis:1,count:8,degrees:210,mirrorClip:true,radialClip:false,origin:[1,0,2]}
 old.collider=false;delete old.csg
 s.models=[old];select(old.id)
 assert.ok(on('mirror:x')&&on('mirror:z')&&on('radialAxis:y')&&!enabled('useCollider'))
 const legacy=await A.readChisel(await A.writeChisel({models:list()}),'原型兼容')
 assert.equal(legacy[1].useCollider,false)
 assert.deepEqual(legacy[1].repeat,M.repeatOf(old))
 click('mirror:y');click('useCollider')
 assert.deepEqual(current().repeat.mirror,['x','y','z']);assert.equal(current().sym,undefined)
 assert.equal(current().useCollider,true);assert.equal(current().collider,undefined)
 console.log('PASS 多选混合布尔、同次提交、原生布尔读写和旧 sym/collider 转换')
 for(const [k,csg,rep,clip,view,col] of [['box',1,1,1,1,1],['terrain',0,1,0,0,1],['tree',0,0,0,0,0],
  ['wall',1,1,1,0,0],['curve',1,1,1,0,0],['room',1,1,1,0,0],['roof',1,1,1,0,0],['group',0,1,1,0,0],
  ['splatCamera',0,0,0,0,0]]){
  s.models=G.construct(k,[0,0,0],0);select(s.models[0].id)
  assert.deepEqual(['csg:none','mirror:toggle','mirrorClip','seeInside','useCollider'].map(key=>Number(!!action(key))),[csg,rep,clip,view,col],k)
 }
 console.log('PASS 9 类节点的布尔、重复、裁剪、内部与碰撞字段显隐')
}catch(e){console.error(e.message,e.stack?.split('\n').slice(0,8).map(l=>l.slice(-120)));process.exitCode=1}
finally{window.close()}
