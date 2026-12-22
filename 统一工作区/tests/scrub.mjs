import {web,depsRoot} from '../work/paths.mjs'
import {createRequire} from 'node:module'
import {dirname,resolve} from 'node:path'
import {fileURLToPath} from 'node:url'
import {strict as assert} from 'node:assert'
const require=createRequire(import.meta.url)
const here=dirname(fileURLToPath(import.meta.url)),work=resolve(here,'../work')
const deps=process.argv[2]||resolve(depsRoot,'node_modules')
const {build}=require(resolve(deps,'esbuild'))
const {JSDOM}=require(process.env.JSDOM||'jsdom')
const {window}=new JSDOM('<!doctype html><body><div id="leftBody"></div><div id="lens"></div><section id="moActions"></section><section id="dockBody"></section><div id="rightBody"></div><div id="view"></div><dialog id="dlg"></dialog><div id="pop" hidden></div><div id="extra"></div></body>',{pretendToBeVisual:true,url:'http://127.0.0.1/'})
const {document}=window
const errors=[]
window.addEventListener('error',e=>{errors.push(e.error);console.error(e.message,e.error?.stack?.split('\n').slice(0,3))})
Object.assign(globalThis,{window,document,self:window,Event:window.Event,MutationObserver:window.MutationObserver,
 AbortController:window.AbortController,innerWidth:1200,innerHeight:850,requestAnimationFrame:window.requestAnimationFrame.bind(window),
 cancelAnimationFrame:window.cancelAnimationFrame.bind(window),matchMedia:()=>({matches:false})})
window.Element.prototype.scrollIntoView=()=>{}
const bundle=await build({
 stdin:{contents:[
  "export * from './numberScrub.js';export {default as viewbar} from './viewbar.js';export {default as studio} from './studio.js';",
  "export * from '@film/camera.js';export * from './space.js';export * from './white.js';export * from './core.js';",
  "export {default as motion} from './motion.js';export {makePath} from './motion-path.js';export {default as pipeline} from './pipeline.js';",
  "export {default as media} from './media.js';export {createHistory} from './history.js';",
  "export {default as projects} from './projects.js';export {default as player} from './player.js'"
 ].join(''),resolveDir:work},write:false,bundle:true,format:'cjs',target:'node22',alias:{'@film':web,'three':resolve(web,'vendor/three.module.js')},loader:{'.cube':'text','.wasm':'binary'},logLevel:'silent'})
const exportsObj={exports:{}}
new Function('module','exports',bundle.outputFiles[0].text)(exportsObj,exportsObj.exports)
const m=exportsObj.exports
const $=s=>document.querySelector(s),all=s=>[...document.querySelectorAll(s)]
const h=x=>String(x??'').replaceAll('&','&amp;').replaceAll('"','&quot;').replaceAll('<','&lt;')
const icon=n=>n?'<svg data-name="'+n+'"></svg>':''
const btn=(code,html,tip='',cls='',attrs='')=>'<button data-a="'+h(code)+'" class="'+cls+'" '+attrs+'>'+html+'</button>'
const ib=(a,i,t,c,s,attrs)=>btn(a,icon(i),t,c,attrs)
const input=(k,v,t,a='')=>'<input data-input="'+k+'" value="'+v+'" aria-label="'+t+'" '+a+'>'
const range=(name,v,min,max,step,label)=>'<input type="range" data-range="'+name+'" aria-label="'+label+'" value="'+v+'" min="'+min+'" max="'+max+'" step="'+step+'">'
const formInput=(id,t,v,a='')=>'<label class="textRow">'+t+'<input id="'+id+'" value="'+h(v)+'" '+a+'></label>'
const sel=(k,label,choices,v)=>'<select data-input="'+k+'">'+choices.map(([id,t])=>'<option value="'+id+'" '+(v==id?'selected':'')+'>'+t+'</option>').join('')+'</select>'
const base={x:0,y:1.7,z:4,yaw:0,pitch:0,roll:0,depth:5,lens:35}
const frames=Array.from({length:5},(_,i)=>({no:'0'+(i+1),pose:{...base,z:5+i}}))
const s=m.scene('night',frames);s.name='夜景';s.movie=false;s.paths=[m.makePath(1,'推进',base)];s.seq=2
const U={left:'cam',right:'props',layer:'cloud',runSpeed:3,eye:1.7,grid:.15,nav:'fly',modelTools:{space:'world',anchor:'origin'},...m.viewOptions()}
const project={id:'test',scenes:{night:s},options:{}}
const history=m.createHistory(()=>project)
const rig=new m.ViewfinderCamera();m.set(rig,s.photoPose)
const feedback=[],path=()=>s.paths[0]
const asset={id:'test',kind:'photo',scene:'night',url:'data:image/png;base64,AA==',pose:base,name:'测试图'}
const api={S:s,U,rig,menu:'',thumbs:new Map(),scenes:project.scenes,project,$,all,h,icon,ib,btn,input,range,formInput,sel,row:(l,r)=>'<div class="row"><span>'+l+'</span>'+r+'</div>',
 option:btn,tick:(a,l)=>btn(a,l),short:(v,d=1)=>String(+v.toFixed(d)),pad:v=>String(v).padStart(2,'0'),chevron:'⌄',gap:'',sep:'',play:false,dlg:$('#dlg'),pop:$('#pop'),
 stage:{gpu:true,gw:800,gh:450,w:1000,h:620},model:{hasMesh:()=>false,controls:{step:()=>.25}},cam:id=>s.cams.find(c=>c.id===id),eye:()=>s.cams[0],
 stop(){},remember:l=>history.remember(l,s),rememberScene:(l,v)=>history.remember(l,v),toastMsg:x=>feedback.push(x),path,
 sample:(p,t)=>api.motion.sample(p,t),physical:()=>s.movie?(path().draft||api.motion.sample(path())):s.photoPose,
 active:()=>[],staged:()=>[],nowCam:()=>m.read(rig),closeSheet(){},takeBar(){return ''},asset:k=>k==='calibrated'?{exr:'mock',pose:s.cams[1].pose,url:'blob:calibrated'}:k===asset.id?asset:null,assets:()=>[asset],image:async()=>new Promise(()=>{}),
 outside:()=>s.movie&&path().view==='outside',redraw(){},render(){},navApply(){},saveView(){},leftHTML(){},rightHTML(){},dockHTML(){},refreshScene(){},refreshLook(){},finishMove(){},
 hidePop:()=>{$('#pop').hidden=true;api.menu=''},popup(n,b,html){$('#pop').innerHTML=html;$('#pop').hidden=false;api.menu=n},
 showDialog(k,t,body){$('#dlg').innerHTML=body;$('#dlg').open=true;api.dialogKind=k},
 closeDialog(){$('#dlg').open=false;api.dialogKind=''},seek(t){path().t=t;path().draft=null},
 toScreen:p=>({x:100,y:120,ok:true}),transition:p=>m.set(rig,p),changes:history,doAction(){},updatePose(){},
 adjust(k,v){s.photoPose[k]=v;m.set(rig,s.photoPose)},moveEnd(){},putText(q,t){if($(q))$(q).textContent=t}}
const chan={vw:api.viewbar=m.viewbar(api),mo:api.motion=m.motion(api),st:api.studio=m.studio(api),
 job:api.pipeline=m.pipeline(api),pr:api.files=m.projects(api),ma:api.media=m.media(api),mv:api.player=m.player(api)}
api.motion.ready(s)
const counts={}
for(const event of ['input','change'])document.addEventListener(event,e=>{
 const el=e.target,code=el.dataset.input||el.dataset.range
 if(!code)return
 const c=counts[code]??={input:0,change:0}
 c[event]++
 if(chan[code.split(':')[0]])chan[code.split(':')[0]].input(el,e)
 else if(event==='change'&&(code==='lens'||code==='roll'))api.adjust(code,+el.value)
})
const kit=m.installScrub(api)
assert.equal(kit,m.installScrub(api))
api.motion.init()
api.media.init()
const pointer=(el,type,x,mods={})=>{
 const e=new window.MouseEvent(type,{clientX:x,clientY:20,button:0,detail:1,bubbles:true,cancelable:true,buttons:type==='pointerup'?0:1,...mods})
 Object.defineProperty(e,'pointerId',{value:6})
 el.dispatchEvent(e)
 return e
}
const press=(code,el=document)=>el.dispatchEvent(new window.KeyboardEvent('keydown',{code,key:code,bubbles:true,cancelable:true}))
const down=(el,mods)=>pointer(el,'pointerdown',50,mods)
const move=(el,n,mods)=>pointer(el,'pointermove',50+n,mods)
const up=(el,n,mods)=>pointer(el,'pointerup',50+n,mods)
const drag=(el,n,mods)=>{down(el,mods);move(el,n*.6,mods);move(el,n,mods);up(el,n,mods)}
const tap=el=>{down(el);up(el,0)}
const esc=()=>press('Escape')
const type=(out,v)=>{
 tap(out)
 const edit=$('.nsExact');assert(edit,'missing number editor')
 edit.value=String(v);press('Enter',edit);assert.equal($('.nsExact'),null)
}
const change=code=>counts[code]?.change||0
const show=html=>{$('#extra').innerHTML=html}
const one=k=>$('[data-input="'+k+'"]')
const track=k=>$('[data-range="'+k+'"]')
try{
 show(formInput('howMany','新增数量',6,'type="number" step="1" min="1" data-input="test:count"')+
     '<input id="disabled" type="number" value="1" disabled><input id="locked" type="number" value="2" readonly>'+
     '<div class="mpNumber"><input id="nativeNumber" type="number" value="3"></div>')
 const count=$('#howMany')
 count.autofocus=true;count.focus();count.select()
 assert.equal(document.activeElement,count)
 drag(count,16)
 assert.equal(count.value,'10');assert.equal(change('test:count'),1)
 drag(count,-16);assert.equal(count.value,'6')
 tap(count)
 assert.equal(document.activeElement,count)
 assert(!down(count).defaultPrevented)
 move(count,20);up(count,20)
 assert.equal(count.value,'6')
 count.value='8';count.dispatchEvent(new Event('input',{bubbles:true}));press('Escape',count)
 assert.equal(count.value,'6');assert.equal(change('test:count'),2)
 counts['test:count']={input:0,change:0}
 console.log('PASS 自动聚焦、自动全选后首次横拖 16 px，6 → 10；主动点入保留文本选择，Esc 回到最近提交')
 drag(count,20);assert.equal(count.value,'11');assert.equal(change('test:count'),1)
 drag(count,20,{shiftKey:true});assert.equal(count.value,'61')
 drag(count,40,{altKey:true});assert.equal(count.value,'62')
 down(count);move(count,70);esc();assert.equal(count.value,'62');assert.equal(change('test:count'),3)
 down(count);move(count,50);window.dispatchEvent(new window.Event('blur'));assert.equal(count.value,'62');assert(!kit.active)
 pointer(count,'pointerdown',0);pointer(count,'pointermove',5);pointer(count,'pointercancel',5);assert.equal(count.value,'62')
 drag(count,-2000);assert.equal(count.value,'1')
 for(const id of ['disabled','locked','nativeNumber']){
  const el=$('#'+id),old=el.value
  assert(!down(el).defaultPrevented);move(el,90);up(el,90);assert.equal(el.value,old)
 }
 tap(count);assert.equal(document.activeElement,count)
 count.value='53';count.dispatchEvent(new Event('input',{bubbles:true}));press('Escape',count)
 assert.equal(count.value,'1');assert.equal(change('test:count'),4)
 console.log('PASS 整数、上下界、速度切换、点击输入、Esc、失焦、取消、禁用和原生属性排除')
 api.viewbar.bar()
 const lens=one('lens')
 down(lens);move(lens,30)
 assert.equal(+lens.value,38);assert.equal(rig.focal,38);assert.equal(api.physical().lens,38)
 move(lens,40,{shiftKey:true});assert.equal(+lens.value,48)
 esc();assert.equal(rig.focal,35);assert.equal(api.physical().lens,35);assert.equal(change('lens'),0)
 drag(lens,45);assert.equal(rig.focal,39.5);assert.equal(change('lens'),1)
 drag(one('roll').previousElementSibling,15);assert.equal(s.photoPose.roll,1.5)
 show(input('st:pose:x',0,'位置 X','type="number" step="any"'))
 const x=one('st:pose:x')
 down(x);move(x,20);assert.equal(api.eye().pose.x,.2);esc();assert.equal(api.eye().pose.x,0)
 drag(x,20);assert.equal(api.eye().pose.x,.2);assert.equal(change('st:pose:x'),1)
 console.log('PASS 主镜头、横滚、机位位置实时预览与恢复，松手一次确认')
 s.cams[1].asset='calibrated';api.viewbar.action('vw:menu:cloud',document.body)
 type(track('vw:cloud.confidence').nextElementSibling,'47%')
 assert.equal(U.cloud.confidence,.47)
 const conf=track('vw:cloud.confidence')
 down(conf);conf.value=.9;conf.dispatchEvent(new Event('input',{bubbles:true}))
 assert.equal(U.cloud.confidence,.9);esc();assert.equal(U.cloud.confidence,.47)
 conf.value=.8;conf.dispatchEvent(new Event('input',{bubbles:true}))
 assert.equal(U.cloud.confidence,.47)
 up(conf,50)
 tap(conf.nextElementSibling);const exact=$('.nsExact')
 exact.value='51';press('Escape',exact);assert.equal(U.cloud.confidence,.47)
 conf.disabled=true;await Promise.resolve()
 assert.equal(conf.nextElementSibling.tabIndex,-1)
 assert.equal(down(conf.nextElementSibling).defaultPrevented,false)
 conf.disabled=false
 drag(track('vw:cloud.points').nextElementSibling,180)
 assert(U.cloud.points>=3.75);api.hidePop()
 api.viewbar.action('vw:menu:guides',document.body)
 U.percent=null
 const pct=track('vw:percent')
 down(pct.nextElementSibling);move(pct.nextElementSibling,20);assert(U.percent>80)
 esc();assert.equal(U.percent,null);assert.equal(pct.nextElementSibling.textContent,'自动')
 type(pct.nextElementSibling,'36')
 assert.equal(U.percent,36);api.hidePop()
 show(input('job:seed','9223372036854775770','种子','inputmode="numeric"')+
   range('job:fidelity',15,0,15,1,'白模贴合度')+'<output>100%</output>'+
   range('pr:fill',.2,0,2,.05,'填充强度')+'<output>20%</output>')
 const seed=one('job:seed');drag(seed,12);assert.equal(s.seed,'9223372036854775773')
 drag(seed,200);assert.equal(s.seed,'9223372036854775807')
 type(track('job:fidelity').nextElementSibling,'65%')
 assert.equal(track('job:fidelity').value,'10');assert.equal(s.fidelity,10/15*100)
 type(track('pr:fill').nextElementSibling,'145%')
 assert.equal(U.fillAmount,1.45)
 console.log('PASS 十九位种子、0–15 档百分比、取景框自动值、视口滑杆配对与单位换算')
 s.movie=true
 $('#rightBody').innerHTML=api.motion.inspector()
 $('#moActions').innerHTML=api.motion.bar()
 const shot=one('mo:shot:lens')
 down(shot);move(shot,30);assert.equal(rig.focal,38);esc()
 assert.equal(rig.focal,39.5);assert(!path().draft)
 drag(shot.previousElementSibling,70)
 assert.equal(api.physical().lens,42);assert.equal(change('mo:shot:lens'),1)
 const time=$('.mo-time')
 down(time);move(time,10);assert.equal(path().t,5);esc();assert.equal(path().t,0)
 drag(time,42);assert.equal(path().t,21)
 const afterSeek=path().t
 const priorLength=path().end
 const priorFps=path().fps
 drag($('.mo-length'),20)
 assert.equal(path().end,priorLength+10)
 drag($('.mo-timing button[data-a="mo:fps"]'),12)
 assert.notEqual(path().fps,priorFps)
 assert(path().t>=0&&path().t<=path().end)
 api.motion.action('mo:timing')
 const sec=one('mo:sec')
 drag(sec,25);assert.equal(+one('mo:count').value,Math.round(+sec.value*path().fps)+1)
 api.closeDialog()
 console.log('PASS 运镜的镜头、播放头、时长与帧数联动')
 s.movie=false
 api.dlg.open=true;api.dlg.innerHTML=api.media.lookPanel(asset)
 const exposure=()=>one('ma:grade:exposure')
 const original=structuredClone(s.maLook)
 const preExposure=track('ma:grade:exposure')
 down(preExposure);preExposure.value=2;preExposure.dispatchEvent(new Event('input',{bubbles:true}))
 assert(api.media.hasLook(asset));window.dispatchEvent(new window.Event('blur'))
 assert.deepEqual(s.maLook,original);up(preExposure,10)
 down(exposure());move(exposure(),36)
 assert(Number(track('ma:grade:exposure').value)>0)
 assert(api.media.hasLook(asset))
 esc()
 assert.deepEqual(s.maLook,original);assert.equal(change('ma:grade:exposure'),0)
 drag(exposure(),72)
 assert.equal(+exposure().value,3)
 assert.equal(+track('ma:grade:exposure').value,3)
 assert.equal(change('ma:grade:exposure'),1)
 const undo=history.step(true,s)
 assert.deepEqual(undo.data.maLook,original)
 console.log('PASS 实际调色面板预览、撤销和配对数值框，不拆分手势历史')
 assert.equal(errors.length,0)
 // Test the two entry points with equal physical travel, including the old
 // HTML increments that used to amplify a short drag by the whole range.
 show('<input type="number" id="moRadius" value="3" step="0.1"><input type="number" id="moTilt" value="0" step="1">'+
      '<input data-input="mo:radius" value="3"><input data-input="mo:tilt" value="0">')
 for(const [id,other,goal] of [['moRadius','mo:radius',3.18],['moTilt','mo:tilt',1.8]]){
   const a=$('#'+id),b=one(other)
   for(const el of [a,b]){down(el);move(el,18);assert.equal(+el.value,goal);esc()}
   for(const el of [a,b]){down(el);move(el,18,{altKey:true});assert.ok(Math.abs(+el.value-(id==='moRadius'?3.018:.18))<1e-7);esc()}
 }
 console.log('PASS 新建环绕、属性栏等距调节半径与倾角，含 Option 细调和取消')
}finally{kit.dispose();window.close()}
