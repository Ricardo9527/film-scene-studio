// The reference dialog drives the same real Studio.action and undo service
// as the filmstrip. jsdom tests controls and state. Layout is checked in the page.
import {createRequire} from 'node:module'
import assert from 'node:assert/strict'
import {bundle} from './model-run.mjs'
const require=createRequire(import.meta.url)
const {JSDOM}=require(process.env.JSDOM||'jsdom')
const {pipeline,studio,createHistory}=await bundle("export {default as studio} from './studio.js';export {default as pipeline} from './pipeline.js';export {createHistory} from './history.js'")
const {window}=new JSDOM('<body><aside></aside><footer></footer><dialog id="dlg"></dialog></body>',{pretendToBeVisual:true})
const {document}=window
Object.assign(globalThis,{document,window})
const $=s=>document.querySelector(s),all=s=>Array.from(document.querySelectorAll(s)),dlg=$('#dlg')
const id=i=>String(i).padStart(2,'0')
const S={id:'scene',selectionSet:['01','03'],selection:{type:'cam',id:'03'},cams:[],refs:true,closed:[]}
const project={id:'project',scenes:{scene:S}},history=createHistory(()=>project)
const assets=new Map()
for(let i=1;i<=5;i++){
 const pose={x:i,y:2,z:3,yaw:0,pitch:0,roll:0,lens:35}
 S.cams.push({id:id(i),asset:'photo'+i,src:'photo'+i,enabled:true,locked:i===3,name:i===5?'<b>反打</b>'+('高位飞檐'.repeat(32)):'机位'+i,pose})
 assets.set('photo'+i,{id:'photo'+i,url:'data:image/png;base64,AA==',exr:true,pose})
}
const asset=k=>assets.get(k)
const cam=k=>S.cams.find(c=>c.id===k)
const h=v=>String(v).replaceAll('&','&amp;').replaceAll('"','&quot;').replaceAll('<','&lt;').replaceAll('>','&gt;')
const btn=(k,label,tip='',cl='',attrs='')=>'<button data-a="'+h(k)+'" class="'+cl+'" '+attrs+'>'+label+'</button>'
const allowed=c=>!S.modelSolo?.length&&!!c.enabled&&(!c.src||S.refs)&&(!S.solo||S.solo===c.id)&&!S.closed.includes(c.batch)
const active=()=>S.cams.filter(c=>allowed(c)&&asset(c.asset)?.exr&&asset(c.asset)?.pose).map(c=>({no:c.id}))
const view=[]
const api={$ ,all,btn,ib:btn,icon:t=>'<i class="'+t+'"></i>',gap:'',h,S,U:{layer:'cloud'},thumbs:new Map(),dlg,asset,cam,allowed,active,
 remember:label=>history.remember(label,S),
 showDialog(kind,title,body,foot,cls){
   api.dialogKind=kind;dlg.className=cls;dlg.open=true
   dlg.innerHTML='<h2 id="dlgTitle">'+h(title)+'</h2>'+btn('close','关闭')+'<div class="dlgBody">'+body+'</div><div class="dlgFoot">'+foot+'</div>'
 },
 refreshScene(){
  view.push(active().map(v=>v.no))
  $('aside').innerHTML=api.studio.left()
  $('footer').innerHTML=api.studio.strip()
 }
}
api.studio=studio(api)
api.pipeline=pipeline(api)
const list={open:()=>api.pipeline.action('job:refs'),toggle:id=>api.pipeline.action('job:toggleRef:'+id)}
dlg.addEventListener('click',e=>{
 const b=e.target.closest('[data-a]');if(!b||b.disabled)return
 if(b.dataset.a==='close'){api.dialogKind='';dlg.open=false;dlg.replaceChildren();return}
 if(b.dataset.a==='pr:import'){api.imported=true;return}
 const [route,act,k]=b.dataset.a.split(':')
 assert.equal(route,'job');assert.equal(act,'toggleRef');api.pipeline.action(b.dataset.a,b)
})
const row=n=>$('[data-ref="'+id(n)+'"]')
const checked=n=>row(n).getAttribute('aria-checked')==='true'
const effective=n=>row(n).dataset.effective==='true'
const title=()=>$('#dlgTitle').textContent
list.open()
assert.equal(title(),'空间参考 · 已启用 5 / 5')
assert.equal($('.dlgFoot [data-a="close"]'),null)
assert.ok($('.dlgFoot [data-a="pr:import"]'))
assert.equal(all('.referenceList [role="switch"]').length,5)
assert.equal(row(5).querySelector('.trim').textContent,cam('05').name)
assert.equal(row(5).querySelector('b'),null)
const initial=row(1),thumb=initial.querySelector('img'),scroller=$('.dlgBody')
initial.focus();scroller.scrollTop=60;thumb.click()
assert.equal(row(1),initial);assert.equal(row(1).querySelector('img'),thumb)
assert.equal(document.activeElement,initial)
assert.equal(scroller.scrollTop,60)
assert.equal(title(),'空间参考 · 已启用 4 / 5')
assert.equal(checked(1),false);assert.equal(effective(1),false)
assert.equal(initial.querySelector('small').textContent,'已停用')
assert.deepEqual(view.at(-1),['02','03','04','05'])
assert.equal($('[data-tile="01"]').classList.contains('muted'),true)
assert.equal($('[data-cam="01"]').classList.contains('muted'),true)
assert.deepEqual(S.selectionSet,['01','03']);assert.ok(cam('03').enabled)
dlg.querySelector('[data-a="close"]').click()
list.open()
assert.equal(title(),'空间参考 · 已启用 4 / 5')
assert.equal(document.activeElement,row(1));assert.equal($('.dlgBody').scrollTop,60)
assert.equal(row(1).querySelector('small').hidden,false)
row(1).querySelector('.trim').click();assert.ok(checked(1)&&effective(1))
assert.equal(title(),'空间参考 · 已启用 5 / 5')
assert.ok(row(1).querySelector('small').hidden)
assert.equal($('[data-tile="01"]').classList.contains('muted'),false)
assert.equal($('[data-cam="01"]').classList.contains('muted'),false)
assert.equal(view.length,2)
const edit=back=>{Object.assign(S,history.step(back,S).data);list.open()}
edit(true);assert.ok(!checked(1));edit(false);assert.ok(checked(1))
assert.equal(row(3).disabled,false)
assert.ok(row(3).querySelector('.lock'))
row(3).querySelector('.switch').click()
assert.equal(cam('03').locked,true);assert.ok(!checked(3)&&!effective(3))
console.log('PASS 整行含图、名称、开关、启停、左栏和底栏同步、焦点、重开、滚动、长名、锁定、撤销与重做')
S.refs=false;list.open()
assert.equal(title(),'空间参考 · 已启用 0 / 5')
assert.ok(checked(1)&&!effective(1)&&row(1).disabled)
assert.match(row(1).textContent,/已勾选 · 参考组已隐藏/)
assert.match(row(3).textContent,/已停用 · 参考组已隐藏/)
list.toggle('01');assert.ok(cam('01').enabled)
S.refs=true;S.solo='01';list.open()
assert.equal(title(),'空间参考 · 已启用 1 / 5')
assert.ok(checked(2)&&!effective(2)&&row(2).disabled)
assert.match(row(2).textContent,/仅显示机位 01/)
S.solo=null;S.modelSolo=['model'];list.open()
assert.ok(checked(1)&&!effective(1)&&row(1).disabled)
assert.match(row(1).textContent,/正在独显白模/)
S.modelSolo=[];cam('04').batch='closed-set';S.closed=['closed-set'];list.open()
assert.equal(title(),'空间参考 · 已启用 3 / 5')
assert.ok(checked(4)&&!effective(4)&&row(4).disabled)
assert.match(row(4).textContent,/所属批次已隐藏/)
list.toggle('04');assert.ok(cam('04').enabled)
const file=asset(cam('02').asset)
file.exr=null;S.cams.push({id:'06',asset:null,enabled:true})
list.open()
assert.equal(title(),'空间参考 · 已启用 2 / 5')
assert.equal(row(6),null)
assert.ok(!checked(2)&&!effective(2)&&row(2).disabled)
assert.match(row(2).textContent,/缺少深度/)
file.exr=true;file.pose=null;list.open();assert.match(row(2).textContent,/缺少相机标定/)
S.cams=[];list.open();assert.equal(title(),'空间参考 · 已启用 0 / 0')
assert.equal(all('.referenceRow').length,0)
dlg.querySelector('[data-a="pr:import"]').click();assert.ok(api.imported)
console.log('PASS 组隐藏、独显、批次隐藏、无深度、无标定、待拍、空列表和导入')
