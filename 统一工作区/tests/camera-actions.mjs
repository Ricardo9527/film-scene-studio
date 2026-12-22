// Exercise the workspace shortcut router, studio, render plan, and history together.
// No GPU, effective generation or file IO. Pixel tests run separately in a real browser.
import assert from 'node:assert/strict'
import {createRequire} from 'node:module'
import {readFileSync} from 'node:fs'
import vm from 'node:vm'
import {bundle} from './model-run.mjs'
import {createHistory} from '../work/history.js'
const require=createRequire(import.meta.url)
const {JSDOM}=require(process.env.JSDOM||'jsdom')
const {window}=new JSDOM('<div id="view" tabindex="0"></div><aside id="leftBody"></aside><div id="strip"></div><input id="name"><dialog><div class="dlgFoot"></div></dialog><div id="pop" hidden></div>')
const document=window.document, $=key=>document.querySelector(key)
window.Element.prototype.scrollIntoView=()=>{}
Object.assign(globalThis,{window,document,Image:window.Image})
const {createStudio}=await bundle("export {default as createStudio} from './studio.js'")
const copy=structuredClone,no=()=>{},fake=()=>false
const base={x:15.7191,y:7.4876,z:-11,yaw:55,pitch:5,roll:-6,lens:31.725412,depth:20,K:{width:960,height:720,fx:921,fy:892,cx:410,cy:325}}
function scene(id){
 const cams=Array.from({length:5},(_,i)=>{
   const n=String(i+1).padStart(2,'0'),a=id+'-'+n
   return {id:n,name:i===2?'高位屋脊':i===4?'茶楼全貌':n,pose:{...copy(base),z:10+i},identity:a,enabled:true,asset:a,src:a,history:[a],placements:{[a]:{scale:1}},scale:1.5,projection:i===2?'iso':'normal',isoHeight:i+5,warp:.4}
 })
 return {id,name:id,cams,next:6,selectionSet:[],selection:{type:'free'},refs:true,photoPose:copy(base),last:null,movie:false,pid:'motion',paths:[{id:'motion',t:72,end:144,fps:24,name:'门前缓推',view:'outside',outside:{...base,lens:28},keys:{x:[0,72,144]}}]}
}
const scenes={day:scene('day'),night:scene('night')},project={id:'tea',scenes},changes=createHistory(()=>project)
let added=0,keyed=0,route='',modal=null,viewerCount=0
const app=readFileSync(new URL('../work/app.js',import.meta.url),'utf8')
const scripts=['keyboard','recall','leaveMotion','work','record','resetTransient','history'].map(n=>{
 const ix=app.indexOf('function '+n+'(')
 assert(ix>-1,n)
 return app.slice(ix,app.indexOf('\n}',ix)+2)
}).join('\n')
const U={left:'cam',right:'props',layer:'cloud',fold:false}
const host={S:scenes.day,scenes,U,copy,loading:false,dlg:$('dialog'),pop:$('#pop'),play:false,selectedKey:null,tween:null,drag:null,spaceHeld:false,wheelEnd:null,
  rig:{stop:no},scrubber:{cancel:no},stop:()=>host.play=false,clearTimeout,no,changes,
  stage:{},nowCam:()=>base,path:()=>host.S.paths[0],cam:id=>host.S.cams.find(c=>c.id===id),target:()=>host.S.movie?host.S.paths[0].outside:host.S.photoPose,
  viewerKit:{finish:no,followCamera:no},pipeline:{closeRegion:no},motion:{keyboard:()=>{route='motion';return false},record:()=>keyed++},
  model:{keyboard:()=>{route='model';return false}},media:{},files:{},player:{},addCam:()=>added++,sideState:no,redraw:no,render:no,dockHTML:no,finishMove:no,transition:no,closeSheet:no,showModes:no,lensBar:no,allowed:c=>c.enabled,refreshScene:no,toastMsg:no}
const api={get S(){return host.S},project,U,$,all:k=>[...document.querySelectorAll(k)],stage:{cameraHandles:no},physical:()=>({...base,lens:85,x:18}),asset:id=>id&&{id,url:'data:',pose:{...base},placementScale:1},allowed:c=>c?.enabled,active:()=>[],staged:()=>host.S.cams.filter(c=>!c.asset&&c.enabled),
 btn:(code,label)=>'<button data-a="'+code+'">'+label+'</button>',icon:()=>'',ib:()=>'',h:x=>x,pad:n=>String(n).padStart(2,'0'),short:x=>x,cam:host.cam,eye:()=>host.S.selection.type==='cam'?host.cam(host.S.selection.id):null,thumbs:new Map(),
 remember:label=>changes.remember(label,host.S),changes,toastMsg:no,stop:host.stop,render:no,dockHTML:no,redraw:no,rightHTML:no,refreshScene:no,finishMove:no,confirm:(t,m,fn)=>fn(),viewer:{show:()=>viewerCount++},
 leaveMotion:()=>host.leaveMotion(),recall:id=>host.recall(id),popup:(name,b,html)=>modal={name,html},option:key=>key}
const studio=host.studio=createStudio(api)
vm.runInNewContext(scripts,host)
const routeTest=(key,meta=true,target=$('#view'))=>{
 const e=new window.KeyboardEvent('keydown',{code:'Key'+key,bubbles:true,cancelable:true,metaKey:meta,ctrlKey:!meta})
 target.dispatchEvent(e);return e.defaultPrevented
}
document.addEventListener('keydown',host.keyboard)
const fire=(id,e={})=>studio.action('st:'+id,null,e)
fire('select:03');fire('select:05',{metaKey:true})
const origin=copy(host.S)
assert(routeTest('C'));assert.deepEqual(host.S,origin)
host.S=scenes.night
assert(!routeTest('V',true,$('#name')));assert.equal(host.S.cams.length,5)
assert(routeTest('V'))
assert.equal(host.S.cams.length,7)
let addedCams=host.S.cams.slice(5)
assert.deepEqual(addedCams.map(c=>c.id),['06','07'])
assert.deepEqual(addedCams.map(c=>c.name),['高位屋脊','茶楼全貌'])
for(const [index,c] of addedCams.entries()){
 const from=origin.cams[index?4:2]
 assert.deepEqual(c.pose,from.pose);assert.deepEqual(c.projection,from.projection)
 assert.equal(c.isoHeight,from.isoHeight);assert.equal(c.warp,from.warp)
 assert(!c.asset&&!c.src&&!c.placements);assert.equal(c.history.length,0);assert.notEqual(c.identity,from.identity)
}
assert.deepEqual(scenes.day,origin);assert.equal(api.staged().length,2)
assert(routeTest('Z'));assert.equal(host.S.cams.length,5);assert.equal(api.staged().length,0)
assert(studio.context({target:$('#leftBody'),clientX:8,clientY:9}))
assert.equal(modal.name,'pasteCams');fire('paste');assert.equal(api.staged().length,2)
const menuOf=(tag,id)=>{
 const el=document.createElement('button')
 el.dataset[tag]=id
 studio.context({target:el,clientX:8,clientY:12})
 return modal.html
}
assert.equal(menuOf('tile','06'),'st:rename:06st:copy:06<hr>st:remove:06')
assert.equal(menuOf('tile','05'),'job:reshoot:05job:reuse:05lib:copy:night-05:05')
assert.equal(menuOf('cam','05'),'st:rename:05st:copy:05st:focus:05st:lock:05<hr>st:remove:05')
assert(routeTest('Z'))
assert(routeTest('V',false));assert.equal(api.staged().length,2)
assert(routeTest('D'));assert.equal(api.staged().length,4);assert(routeTest('Z'));assert(routeTest('Z'))
assert.equal(host.S.cams.length,5);assert.deepEqual(scenes.day,origin)
console.log('PASS ⌘C/⌘V、Ctrl+V、右键与 ⌘D，来源保持，03/05 按场景顺序成为两个独立待拍，一批一次撤销')
host.work(true,'motion')
const path=copy(host.path())
assert.equal(host.S.movie,true)
assert(!studio.cameraShortcut({metaKey:true,code:'KeyV',target:$('#view')}))
host.play=true
fire('select:02')
assert.equal(host.play,false);assert.equal(host.S.movie,false);assert.equal(host.S.last,'02')
assert.equal(host.S.selection.type,'cam');assert.equal(host.S.selection.id,'02')
assert.deepEqual(host.S.photoPose,host.cam('02').pose)
host.record();assert.equal(added,1);assert.equal(keyed,0)
host.work(true,'motion')
assert.equal(host.S.selection.type,'path');assert.equal(host.path().t,72);assert.deepEqual(host.target(),path.outside);assert.deepEqual(host.path(),path)
host.record();assert.equal(keyed,1)
fire('pin:03');assert.equal(host.S.movie,false);assert.deepEqual(host.path(),path)
fire('tile:03',{detail:2});assert.equal(viewerCount,1)
console.log('PASS 72 帧选择机位 / 点击路径往返、拍摄与记录键隔离、已拍缩略图双击')
fire('select:05');const c=host.cam('05'),before=copy(c)
fire('rewrite:05');assert.equal(c.pose.x,18);assert.equal(c.pose.lens,before.pose.lens);assert.equal(c.pose.depth,before.pose.depth)
assert.deepEqual(c.pose.K,before.pose.K);assert.equal(c.scale,before.scale)
studio.input({value:'85',dataset:{input:'st:pose:lens'}},{type:'change'});assert.equal(c.pose.lens,before.pose.lens)
assert(routeTest('Z'));assert.deepEqual(host.cam('05').pose,before.pose)
fire('select:03');assert(routeTest('D'))
const pending=api.eye();assert.equal(pending.id,'06')
studio.input({value:'85',dataset:{input:'st:pose:lens'}},{type:'change'})
assert.equal(pending.pose.lens,85)
project.id='other';assert(!studio.cameraShortcut({ctrlKey:true,code:'KeyV',target:$('#view')}))
console.log('PASS 已拍仅写外参，待拍可改镜头，隔离输入区、工程与关键帧剪贴板')
