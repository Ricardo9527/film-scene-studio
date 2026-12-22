import {web,depsRoot} from '../work/paths.mjs'
import {mappedCore,mappedMain} from '../work/three-shared.mjs'
// Interface regression. Uses the real player, motion and EXR writer with a
// deterministic capture provider, leaving actual WebGL testing to the app.
import assert from 'node:assert/strict'
import {resolve,dirname} from 'node:path'
import {fileURLToPath} from 'node:url'
import {readFileSync} from 'node:fs'
import {createRequire} from 'node:module'
const require=createRequire(import.meta.url),here=dirname(fileURLToPath(import.meta.url))
const deps=process.argv[2]||resolve(depsRoot,'node_modules')
const {build}=require(resolve(deps,'esbuild'))
const {JSDOM}=require(process.env.JSDOM||'jsdom')
const {window}=new JSDOM('<body><div id="gate"></div><div id="view"></div><aside id="clip"></aside><dialog id="dlg"></dialog><div id="pop" hidden></div></body>',{pretendToBeVisual:true})
const {document}=window
Object.assign(globalThis,{window,document,innerWidth:1280,innerHeight:720,matchMedia:()=>({matches:false})})
const $=id=>document.querySelector(id)
window.HTMLCanvasElement.prototype.getContext=function(){return {drawImage(){},createImageData:(w,h)=>({data:new Uint8ClampedArray(w*h*4)}),putImageData(){}}}
window.HTMLCanvasElement.prototype.toDataURL=()=> 'data:image/png;base64,AQID'
const work=resolve(here,'../work')
const bundle=await build({stdin:{contents:"export {default as createPlayer} from './player.js'; export {default as createMotion} from './motion.js'; export * from './motion-path.js'",resolveDir:work},write:false,nodePaths:[deps],bundle:true,platform:'browser',format:'esm',alias:{'@film':web},plugins:[{name:'hme',setup(b){
 b.onLoad({filter:/three\.(core|module)-[a-zA-Z0-9_-]+\.js$/},a=>({contents:a.path.includes('three.core-')?mappedCore:mappedMain,loader:'js'}))
 b.onLoad({filter:/h264-mp4-encoder\.web\.js$/},a=>({contents:readFileSync(a.path,'utf8')+'\nexport default HME;',loader:'js'}))
}}]})
try {
  const {createPlayer,createMotion,makePath,writePose}=await import('data:text/javascript;base64,'+Buffer.from(bundle.outputFiles[0].contents).toString('base64'))
  const pose={x:0,y:1.7,z:5,lens:35,roll:0,yaw:0,pitch:0,depth:3}
  const original=makePath(1,'竹林推进',pose,6,24)
  writePose(original,{...pose,x:1,z:2,lens:43},['pos','lens'],72)
  writePose(original,{...pose,x:2,z:1,lens:68},['pos','lens'],144)
  const S={id:'night',name:'夜景',movie:true,paths:[original],pid:1,seq:2,cams:[],selection:{type:'path',id:1}}
  const U={left:'paths',right:'props',layer:'cloud'}
  const project={id:'tea',scenes:{night:S},hidden:[]}
  let head=72,assets=new Map(),notes=[],saved=[],current=null
  const button=(a,name)=>'<button data-a="'+a+'">'+name+'</button>'
  const input=(id,v)=>'<input data-input="'+id+'" value="'+v+'">'
  const api={S,U,project,projects:new Map([[project.id,project]]),scenes:project.scenes,
    $,all:s=>Array.from(document.querySelectorAll(s)),dlg:$('#dlg'),pop:$('#pop'),h:String,short:(n,d)=>String(Number(n.toFixed(d))),gap:' ',sep:' ',icon:()=>'',ib:button,btn:button,tick:button,row:(x,y)=>x+y,input,range:(k,v)=>'<input type="range" data-range="'+k+'" value="'+v+'">',sel:()=>'<select></select>',option:button,
    media:{hasLook:()=>false,lookPanel:()=>''},stage:{warm:async()=>{}},active:()=>[],
    showDialog:(kind,t,body,foot)=>{api.dialogKind=kind;api.dlg.innerHTML=body+foot;api.dlg.open=true},
    closeDialog:()=>{api.player.dialogClosing(api.dialogKind);api.dialogKind='';api.dlg.open=false},hidePop(){},
    changes:{finish(){}},remember:l=>saved.push(l),asset:id=>assets.get(id),assets:()=>[...assets.values()],addAsset:a=>assets.set(a.id,a),toastMsg:x=>notes.push(x),redraw(){},render(){},refreshScene(){},rightHTML(){},leftHTML(){},outside:()=>api.path().view==='outside',
    path:()=>S.paths.find(p=>p.id===S.pid),physical:()=>api.path().draft||api.player.sample(api.path(),api.path().t)||api.motion.sample(api.path()),transition:v=>{current=v},stop(){},seek:t=>{const p=api.path();p.t=t;p.draft=null},work:(v,pid)=>{S.movie=v;S.pid=pid},onMotionEdit:()=>api.player.onEdit(),
    capture:(v,{pass})=>{if(pass==='depth')return {depth:new Float32Array(1280*720).fill(4)};const el=document.createElement('canvas');el.width=1280;el.height=720;return el},
    studio:{addPose:(p,s,name)=>{const c={id:'06',name,pose:{...p},enabled:true};s.cams.push(c);return c}},
    saveVersion:(id,data)=>Object.assign(S.cams.find(c=>c.id===id),{result:data}),
  }
  api.motion=createMotion(api);api.player=createPlayer(api)
  api.motion.ready(S);api.player.init()
  const job={project:'tea',scene:'night',pathID:1,route:structuredClone(original),source:structuredClone(S),
   poses:Array.from({length:145},(_,t)=>api.motion.sample(original,t)),returnDepth:true,seed:10,layer:'cloud'}
  original.submitted=true;original.t=head
  const a=await api.player.create(job)
  assert.equal(original.selected,a.id)
  assert.equal(original.takes.length,1)
  assert.equal(api.player.sample(original,72).lens,43)
  // Outside the camera, D navigates. Only the follow view takes over the selected clip.
  api.outside=()=>api.path()?.view==='outside'
  original.view='outside'
  const snapshot=structuredClone(original),event={target:document.body,code:'KeyD',preventDefault(){throw Error('D stolen from the observer')}}
  assert.equal(api.player.keyboard(event),false)
  assert.deepEqual(original,snapshot)
  original.view='shot'
  await api.player.open(a)
  assert.ok($('#moviePose').textContent.includes('72'))
  const r=$('[data-input="mv:rate"]');r.value='30';api.player.input(r,{type:'change'})
  assert.equal(a.playRate,30);assert.equal(a.poses.length,145);assert.equal(original.fps,24)
  api.player.action('mv:add')
  assert.equal(S.cams.length,1)
  const c=S.cams[0]
  assert.equal(c.take,a.id);assert.equal(c.takeFrame,72);assert.equal(c.pose.lens,43)
  assert.equal(c.result.d.length,1280*720);assert.ok(c.result.exr.length>100)
  c.enabled=false
  api.player.action('mv:add');assert.equal(S.cams.length,1)
  api.player.action('mv:attach');assert.ok(original.takeover)
  assert.equal(original.t,72);assert.equal(current.lens,43)
  assert.equal(S.paths.length,1)
  api.motion.action('mo:lens:85',document.body);assert.equal(S.paths.length,1)
  api.motion.record('diff');assert.equal(S.paths.length,2)
  assert.equal(api.motion.sample(original,72).lens,43)
  assert.equal(api.motion.sample(api.path(),72).lens,85)
  assert.deepEqual(original.takes,[a.id]);assert.equal(api.path().takes.length,0)
  api.motion.action('mo:lens:100',document.body);api.motion.record('diff');assert.equal(S.paths.length,2)
  S.pid=1;const b=await api.player.create({...job,returnDepth:false,seed:11});assert.equal(S.paths.length,2)
  assert.deepEqual(original.takes,[a.id,b.id])
  await api.player.open(b);assert.equal($('[data-a="mv:add"]').disabled,true)
  api.player.action('mv:add');assert.equal(S.cams.length,1)
  api.closeDialog()
  api.motion.action('mo:lens:105',document.body)
  assert.equal(original.takeover,true);assert.equal(api.physical().lens,105)
  const key=code=>api.player.keyboard({target:$('.mvStage'),code,preventDefault(){}})
  const retryVisible=()=>!$('[data-a="mv:reload"]').closest('[hidden]')
  const capture=api.capture
  api.capture=()=>null
  await api.player.open(a)
  assert.ok(retryVisible()&&$('#movieFrame').hidden&&$('[data-a="mv:add"]').disabled)
  api.capture=capture
  await api.player.action('mv:reload')
  assert.equal(retryVisible(),false)
  assert.equal($('[data-a="mv:look"]').textContent,'调色')
  api.closeDialog()
  let damaged=true
  globalThis.Image=class {async decode(){if(damaged&&this.src.endsWith('bad'))throw Error('坏帧')}}
  const partial={...a,id:'partial',pathID:99,lastFrame:0,poses:a.poses.slice(0,3),atlasFrames:[{rgb:'ok'},{rgb:'bad'},null]}
  await api.player.open(partial)
  assert.equal(retryVisible(),false)
  assert.equal(key('ArrowRight'),true)
  assert.ok(retryVisible()&&$('#movieFrame').hidden&&$('[data-a="mv:add"]').disabled)
  assert.match($('#moviePose').textContent,/第 1 帧/)
  await api.player.action('mv:reload')
  assert.ok(retryVisible())
  damaged=false
  await api.player.action('mv:reload')
  assert.equal(retryVisible(),false)
  assert.equal($('[data-a="mv:add"]').disabled,false)
  key('ArrowRight')
  assert.ok(retryVisible()&&$('#movieFrame').hidden)
  key('ArrowLeft')
  assert.equal(retryVisible(),false)
  assert.equal($('#movieFrame').hidden,false)
  api.closeDialog()
  console.log('OK player recovery: local capture, partial Atlas sequence, failed and successful retries, arrow keys, missing frame')
  console.log('OK player bridge: 145 sampled poses, frame 72, 43 mm, 30 fps playback, EXR extraction, disabled-frame dedupe, D/first-edit fork, independent versions, RGB-only exclusion')
} catch(e) {console.error(e.stack.split('\n').slice(0,6).map(s=>s.slice(0,160)).join('\n'));process.exitCode=1}
