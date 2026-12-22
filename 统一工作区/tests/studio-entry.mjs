// Studio uses the shipped host transforms and the same in-memory Atlas
// adapter, real RGBD frames and Canvas2D fixture as the media suite.
import {test} from 'node:test'
import assert from 'node:assert/strict'
import {resolve} from 'node:path'
import {hostPlugin} from '../host/seams.mjs'
import {versionState,versionResult,resultGallery} from '../work/mcpVersions.js'

export function testStudioEntry({fixture,frames,window,$,build,work,web}){
 let modules
 async function studio(t){
  if(!modules){
   const result=await build({stdin:{contents:"export {default as projects} from './projects.js';export {default as cameras} from './studio.js';export {connect,attachStudio} from '../host/bridge.js';export {projectSignature} from '../host/document-save.js'",resolveDir:work},
     bundle:true,format:'cjs',write:false,plugins:[hostPlugin],alias:{'@film':web,'three':resolve(web,'vendor/three.module.js')},
     loader:{'.cube':'text','.wasm':'binary'},logLevel:'silent'})
   const mod={exports:{}}
   new Function('module','exports',result.outputFiles[0].text)(mod,mod.exports)
   modules=mod.exports
  }
  window.filmStudio=true
  t.after(()=>{delete window.filmStudio;$('#top')?.remove()})
  window.document.body.insertAdjacentHTML('beforeend','<header id="top"></header>')
  const env=fixture(),{api}=env,native=[]
  api.native=command=>native.push(command)
  api.files=modules.projects(api)
  api.thumbs=new Map()
  for(const scene of Object.values(api.scenes))scene.selectionSet=[]
  return {...env,native,cameras:modules.cameras(api)}
 }
 function file(i,modified=false){
  const jpeg=Buffer.from(frames[i].day,'base64')
  return new File(modified?[jpeg,'distinct']: [jpeg],'入口测试.jpg',{type:'image/jpeg'})
 }
 function empty(api){
   api.S.cams=[];api.S.last=null;api.S.paths=[]
 }
 test('时间线右侧单独提供新建路径，保留机位栏入口，绘制中禁用',async t=>{
   const {api,cameras,calls}=await studio(t),{S,pipeline}=api
   const panel=window.document.createElement('div')
   const footer=()=>{panel.innerHTML=pipeline.footer();return panel.querySelector('[data-a="moNew"]')}
   assert.equal(footer(),null)
   assert.match(cameras.stripBar(),/moNew.*新建运镜/)
   S.movie=true
   S.paths=[{name:'推进',id:'p',end:119,t:42,fps:24}]
   const before=structuredClone(S.paths)
   const button=footer()
   assert.equal(button,panel.querySelector('#action > :first-child'))
   assert.equal(button.textContent,'plus新建路径')
   assert.ok(button.matches('.sub.wide:enabled:not([data-render-action])'))
   assert.match(button.nextElementSibling.textContent,/推进.*120 帧.*积分/)
   assert.ok(panel.querySelector('.primary[data-a="job:shoot"][data-render-action]'))
   api.motion.drawing=true
   assert.ok(footer().disabled)
   api.motion.drawing=false
   assert.ok(!footer().disabled)
   assert.deepEqual(S.paths,before)
   assert.equal(calls.length,0)
 })
 test('Studio 工程、场景、偏好和搜索只有桌面入口，原生菜单和快捷键共用命令',async t=>{
  const {api,native,cameras}=await studio(t)
  const files=api.files
  files.top()
  assert.ok($('#top .crumb span.project')&&$('#top .sceneName')&&$('#top .local'))
  assert.equal($('#top .brand,#top [data-a="pr:home"],#top [data-a="pr:menu:project"]'),null)
  for(const a of ['projectNew','projectOpen','save','saveCopy','backupFolder','teaExample','atlasSettings','atlasHistory'])files.action('pr:'+a)
  for(const code of ['KeyN','KeyO','KeyS'])files.keyboard({code,metaKey:true,target:$('#stage'),preventDefault(){}})
  files.keyboard({code:'KeyS',metaKey:true,shiftKey:true,target:$('#stage'),preventDefault(){}})
  assert.deepEqual(native,['newProject','openProject','saveProject','backupFolder','example','settings','history','newProject','openProject','saveProject'])
  for(const a of ['help','prefs','commands','export','backup']){
    files.action('pr:'+a)
    assert.doesNotMatch($('#dlg').textContent,/浏览器|原型|fsdemo|场景首页|保存工程|另存|备份与恢复|⇧ ⌘ S/)
    if(a==='commands')assert.match($('#commands').textContent,/打开备份文件夹/)
    if(a==='backup')assert.equal(api.dialogKind,'')
    api.closeDialog()
  }
  files.home()
  assert.equal(api.dialogKind,'')
  assert.ok($('#pop .sceneList [data-a="pr:switch:night"]'))
  for(const a of ['new','clone','rename','cover','delete'])assert.ok($('#pop [data-a="pr:'+a+'"]'))
  files.action('pr:cover')
  assert.equal(api.S.cover,api.cam(api.S.last).asset)
  let snap
  api.backupToDisk=async p=>{snap=structuredClone(p);return true}
  files.action('pr:delete')
  await api.confirmNext()
  assert.equal(api.project.current,'night')
  assert.equal(api.scenes.day,undefined)
  files.home()
  assert.ok($('#pop [data-a="pr:delete"]').disabled)
  assert.equal(snap.current,'day')
  assert.ok(snap.scenes.day)
  assert.equal(files.action('pr:backupFile:0'),undefined)
  assert.equal(api.project.current,'night')
  assert.equal(api.projects.size,1)
  assert.doesNotMatch(cameras.strip(),/job:textStart/)
  empty(api)
  assert.match(cameras.strip(),/job:textStart/)
  api.pipeline.action('job:textStart')
  const count=$('[data-input="job:count"]');count.value=4
  api.pipeline.input(count,{type:'change'})
  assert.equal($('#conceptCost').textContent,'160 积分')
  api.closeDialog()
 })
 test('Studio 备份按工程计时，失败可重试，保存后复用归档，未保存时发送新快照',async t=>{
   const {api,store,notices}=await studio(t),events=[]
   let result='版本.filmscene',tick
   t.mock.method(globalThis,'setInterval',(cb,ms)=>{assert.equal(ms,600000);tick=cb;return 1})
   t.mock.method(globalThis,'clearInterval',()=>{})
   window.webkit={messageHandlers:{workspace:{postMessage:async args=>{
     events.push(args)
     if(args.op==='load')return {kind:'sample'}
     if(args.op==='begin')return 'upload'
     if(args.op==='backup'){
       if(result instanceof Error)throw result
       return args.stored?result:'新版本.filmscene'
     }
     return true
   }}}}
   t.after(()=>{delete window.webkit;delete window.filmWorkspace;delete window.filmNotify})
   api.startFlow=()=>{}
   api.projectSignature=modules.projectSignature
   api.project.files=[]
   const p=await modules.connect(api,store)
   api.files.markOpened(p)
   p.scenes.day.selectionSet=['01']
   assert.equal(await tick(),false)
   p.name+=' 修改'
   api.U.autoBackup=false
   assert.equal(await tick(),false)
   assert.deepEqual(events.map(m=>m.op),['load'])
   api.U.autoBackup=true
   api.U.autoSave=false
   assert.equal(await window.filmWorkspace.save(),true)
   events.length=0
   result=Error('模拟写入失败')
   assert.equal(await tick(),false)
   assert.match(notices.at(-1),/模拟写入失败/)
   result='版本.filmscene'
   const writing=tick()
   assert.equal(tick(),writing)
   assert.equal(await writing,true)
   assert.equal(await tick(),false)
   assert.deepEqual(events.map(m=>m.op),['backup','backup'])
   assert.deepEqual(events[1],{op:'backup',project:'window',name:p.name,stored:true})
   result=null
   p.name+=' 一'
   await window.filmWorkspace.save()
   events.length=0
   assert.equal(await tick(),true)
   assert.equal(events[0].stored,true)
   assert.equal(events[1].op,'begin')
   assert.equal(events.at(-2).token,'upload')
   events.length=0
   p.name+=' 二'
   const pack=api.files.pack
   api.files.pack=async snap=>{p.name+=' 三';return pack(snap)}
   assert.equal(await tick(),true)
   assert.equal(events[0].op,'begin')
   assert.match(events[0].name,/二$/)
   api.files.pack=pack
   assert.equal(await tick(),true)
   assert.equal(await tick(),false)
   const oldTick=tick
   p.name+=' 四'
   const oldWrite=tick()
   api.project=structuredClone(p)
   api.files.markOpened(api.project)
   assert.notEqual(oldTick,tick)
   assert.equal(await oldWrite,false)
   assert.equal(await oldTick(),false)
   assert.equal(await tick(),false)
   assert.equal(events.filter(m=>m.op==='backup').length,2)
 })
 test('Studio 上传与流式回片 ID 随工程保存，重开可用，交错回执不会撤销补传',async t=>{
   const {api,store}=await studio(t)
   api.project.files=[]
   api.startFlow=()=>{}
   api.model.restore=()=>{}
   let saved,sequence=0,release,reply,started
   const ready=new Promise(resolve=>{started=resolve})
   const writes=new Map(),requests=[]
   window.webkit={messageHandlers:{workspace:{postMessage:async m=>{
     switch(m.op){
       case 'load':return saved?{kind:'archive',count:1}:{kind:'sample'}
       case 'read':return saved.toString('base64')
       case 'release':return true
       case 'status':return {configured:true}
       case 'begin':writes.set(++sequence,[]);return sequence
       case 'part':writes.get(m.token).push(Buffer.from(m.bytes,'base64'));return true
       case 'checkpoint':saved=Buffer.concat(writes.get(m.token));return true
       case 'discard':return writes.delete(m.token)
       case 'atlas':{
         const req=JSON.parse(Buffer.concat(writes.get(m.token)).toString())
         requests.push(req)
         if(req.action==='output'){
           reply=Buffer.from(JSON.stringify({bytes:'ABCD',assetCache:{rgb:'asset_rgb.signed'}}))
           return {stream:'out',count:1}
         }
         if(req.action==='wait')return {id:'op'}
         if(req.requestId==='slow')return new Promise(done=>{release=done;started()})
         return {id:req.requestId,assetCache:{depth:req.requestId==='new'?'asset_new.signed':'asset_z.signed'}}
       }
       case 'readAtlas':return reply.toString('base64')
       case 'discardAtlas':reply=null;return true
       default:throw Error(m.op)
     }
   }}}}
   t.after(()=>{delete window.webkit;delete window.filmWorkspace;delete window.filmNotify})
   modules.attachStudio(api)
   const p=await modules.connect(api,store)
   const submit=requestId=>api.atlas({action:'submit',requestId,body:{}})
   assert.deepEqual(await submit('first'),{id:'first'})
   assert.equal(requests[0].assetCache,undefined)
   assert.deepEqual(await api.atlas({action:'output',operation:'op',asset:'rgb'}),{bytes:'ABCD'})
   assert.equal(reply,null)
   assert.equal(await api.persistAtlas(p),true)
   const reopened=await modules.connect(api,store)
   assert.notEqual(reopened,p)
   assert.deepEqual(reopened.atlasAssetCache,{depth:'asset_z.signed',rgb:'asset_rgb.signed'})
   api.projects.set(p.id,reopened)
   api.selectProject(reopened)
   const slow=submit('slow')
   await Promise.race([ready,slow])
   await submit('new')
   assert.deepEqual(requests.at(-1).assetCache,p.atlasAssetCache)
   assert.deepEqual(requests.at(-1).body,{})
   release({id:'slow',assetCache:{depth:'asset_z.signed',conf:'asset_c.signed'}})
   await slow
   await api.atlas({action:'wait',operation:'op'})
   assert.equal(requests.at(-1).assetCache,undefined)
   assert.equal(await api.persistAtlas(reopened),true)
   const again=await modules.connect(api,store)
   assert.deepEqual(again.atlasAssetCache,{depth:'asset_new.signed',rgb:'asset_rgb.signed',conf:'asset_c.signed'})
   assert.equal(writes.size,0)
 })
 test('Studio 120 帧的 480 个素材一次预取，WebKit 同任务逐个拉流，重复 ID 复用',async t=>{
   const {api,store}=await studio(t)
   const files=new Map(),streams=new Map(),prepares=[]
   let seq=0,maxStreams=0,reads=0
   api.startFlow=()=>{}
   window.webkit={messageHandlers:{workspace:{postMessage:async m=>{
     switch(m.op){
       case 'load':return {kind:'sample'}
       case 'begin':files.set(++seq,[]);return seq
       case 'part':files.get(m.token).push(Buffer.from(m.bytes,'base64'));return true
       case 'discard':return files.delete(m.token)
       case 'atlas':{
         const req=JSON.parse(Buffer.concat(files.get(m.token)))
         if(req.action==='prepareOutputs'){prepares.push(req.assets);return {done:true}}
         assert.equal(req.action,'output')
         streams.set(m.token,Buffer.from(JSON.stringify({bytes:req.asset})).toString('base64'))
         maxStreams=Math.max(maxStreams,streams.size)
         return {stream:m.token,count:1}
       }
       case 'readAtlas':reads++;return streams.get(m.token)
       case 'discardAtlas':return streams.delete(m.token)
       default:throw Error(m.op)
     }
   }}}}
   t.after(()=>{delete window.webkit;delete window.filmWorkspace;delete window.filmNotify})
   modules.attachStudio(api)
   await modules.connect(api,store)
   const assets=Array.from({length:120},(_,i)=>['rgb','exr','confidence','mask'].map(k=>k+i)).flat()
   const requests=assets.concat(assets[0])
   const received=await Promise.all(requests.map(asset=>api.atlas({action:'output',operation:'movie',asset})))
   assert.deepEqual(prepares,[assets])
   assert.deepEqual(received.map(r=>r.bytes),requests)
   assert.equal(reads,480);assert.equal(maxStreams,1)
   assert.equal(streams.size+files.size,0)
 })
 test('Studio 分块保存和重开工程无需整包读取 Blob，原型 File 仍可解包',async t=>{
   const {api,store}=await studio(t),parts=[]
   api.project.files=[]
   api.startFlow=()=>{}
   api.model.restore=()=>{}
   let releases=0
   window.webkit={messageHandlers:{workspace:{postMessage:async m=>{
     switch(m.op){
       case 'load':return parts.length?{kind:'archive',count:parts.length}:{kind:'sample'}
       case 'read':return parts[m.i]
       case 'release':releases++;return true
       case 'begin':return 'save'
       case 'part':parts.push(m.bytes);return true
       case 'save':case 'discard':return true
       default:throw Error(m.op)
     }
   }}}}
   t.after(()=>{delete window.webkit;delete window.filmWorkspace;delete window.filmNotify})
   const p=await modules.connect(api,store)
   p.atlasHistory=[{prompt:'分块'.repeat(150000)}]
   const read=Blob.prototype.arrayBuffer
   const mock=t.mock.method(Blob.prototype,'arrayBuffer',function(){
     if(this.size>768*1024)throw new DOMException('整包读取失败','NotReadableError')
     return read.call(this)
   })
   assert.equal(await window.filmWorkspace.save(),true)
   assert.ok(parts.length>1)
   assert.deepEqual((await modules.connect(api,store)).atlasHistory,p.atlasHistory)
   assert.equal(releases,1)
   mock.mock.restore()
   const file=new File(parts.map(s=>Buffer.from(s,'base64')),'副本.fsdemo')
   assert.deepEqual((await api.files.decode(file)).project.atlasHistory,p.atlasHistory)
 })
 test('Studio 恢复后重开副本保留本地选择与历史，不再接续原工程的在线任务',async t=>{
   const {api,store}=await studio(t)
   api.project.files=[]
   const snap=api.files.snapshot(),p=snap.project
   p.atlasHistory=[{id:'done',operation:'old',state:'已完成'}]
   p.atlasReleases=[{operation:'old',scene:'day'}]
   p.atlasJobs=[{type:'video',operation:'running'},{type:'depth',operation:'finished',project:p.id,candidate:{exr:'data'}}]
   p.inputTasks=[{task:'atlasComposePrompt',operation:'pending'},{task:'atlasTextToImage',photos:['image'],applied:true,operation:'finished'}]
   p.atmosphere={day:{choice:'photo',promptRequest:'pending',errors:{'B:01':{task:'retry',text:'未完成'}}}}
   p.scenes.day.maReviews=[{reviewID:'local'}]
   const restoredID='12345678-1234-4321-bcde-0123456789ab'
   let data=await api.files.pack(snap),marker=restoredID
   window.webkit={messageHandlers:{workspace:{postMessage:async args=>{
     if(args.op==='load')return {kind:'archive',filename:'测试副本',restoredID:marker,count:1}
     if(args.op==='read')return Buffer.from(await data.arrayBuffer()).toString('base64')
     assert.equal(args.op,'release')
   }}}}
   t.after(()=>{delete window.webkit;delete window.filmWorkspace;delete window.filmNotify})
   api.startFlow=()=>{}
   api.model.restore=()=>{}
   const restored=await modules.connect(api,store)
   assert.equal(restored.id,restoredID)
   assert.equal(restored.name,'测试副本')
   assert.deepEqual(restored.atlasHistory,p.atlasHistory)
   assert.equal(restored.atlasReleases,undefined)
   assert.deepEqual(restored.scenes.day.maReviews,p.scenes.day.maReviews)
   assert.deepEqual(restored.inputTasks,[{task:'atlasTextToImage',photos:['image']}])
   assert.deepEqual(restored.atlasJobs,[{type:'depth',project:restoredID,candidate:{exr:'data'},projectName:'测试副本',state:'待确认深度'}])
   assert.deepEqual(restored.atmosphere.day,{choice:'photo',errors:{'B:01':{text:'未完成'}}})
   restored.atlasJobs.push({type:'video',project:restoredID,operation:'new'})
   marker=undefined
   data=await api.files.pack(api.files.snapshot(restored))
   assert.deepEqual(await modules.connect(api,store),restored)
 })
 test('Studio 空场景含待拍、白模和图库照片，系统选图直达裁切，取消不挂任务，不重复引入原片',async t=>{
  const {api,calls,notices}=await studio(t)
  empty(api)
  api.model.hasMesh=()=>true
  const pending=api.studio.addPose(api.nowCam(),api.S,'待拍')
  const before=api.project.files.length
  api.pickFiles=async(accept,multiple)=>{assert.match(accept,/\.jpg.*\.zip.*\.spz/);assert.ok(multiple);return []}
  await api.files.action('pr:import')
  assert.equal(api.dialogKind,'')
  assert.equal(api.project.files.length,before)
  api.pickFiles=async()=>[file(1,true)]
  const submit=api.atlas
  let declined=0
  api.atlas=async m=>{assert.equal(m.action,'submit');assert.equal(m.task,'images2PosedRGBD');declined++;throw Error('已取消本次生成')}
  await api.files.action('pr:import')
  assert.equal(api.dialogKind,'ma-crop')
  assert.equal($('[data-pose-count="1"]').textContent,'开始处理 · 2 积分')
  await api.media.action('ma:crop:done')
  assert.equal(declined,1,notices.join(','))
  assert.equal(api.dialogKind,'poseProgress')
  assert.match($('#poseStatus').textContent,/取消/)
  assert.ok($('#poseImage').src)
  await api.files.action('pr:inputReopen')
  assert.equal(api.dialogKind,'ma-crop')
  api.closeDialog()
  assert.equal(api.project.inputTasks.length,0)
  assert.deepEqual(api.S.cams,[pending])
  const raw=api.asset(api.project.files.at(-1))
  assert.equal(raw.pose,undefined)
  api.atlas=submit
  await api.files.ingest([file(1,true)])
  await api.media.action('ma:crop:done')
  assert.equal(api.project.files.length,before+2)
  assert.equal(api.S.cams.length,2)
  assert.equal(api.S.cams[0],pending)
  const placed=api.S.cams[1].asset
  empty(api)
  await api.files.place([raw])
  assert.equal(api.S.cams[0].asset,placed)
  assert.equal(calls.filter(c=>c.message.action==='submit').length,1)
 })
 test('Studio 同源多图沿用原标定，跨场景复用不改变来源，未标定批次只上传所选图',async t=>{
   const {api,calls}=await studio(t)
   empty(api)
   const files=api.project.files.length
   await api.files.ingest([file(2),file(0)])
   assert.equal(calls.length,0)
   assert.equal(api.project.files.length,files)
   assert.deepEqual(api.S.cams.map(c=>c.asset),['day-03','day-01'])
   assert.deepEqual(api.S.cams[0].pose,api.asset('day-03').pose)
   assert.equal(api.S.cams[0].batch,api.S.cams[1].batch)
   api.switchScene('night');empty(api)
   await api.files.ingest([file(0)])
   assert.equal(api.asset('day-01').scene,'day')
   empty(api)
   await api.files.ingest([file(0,true),file(3,true)])
   assert.equal(api.dialogKind,'ma-crop')
   assert.equal(calls.length,0)
   await api.media.action('ma:crop:next')
   await api.media.action('ma:crop:done')
   const req=calls[0].message
   assert.equal(req.body.frames.length,2)
   assert.equal(Object.keys(req.files).length,2)
   const parent=api.asset(api.asset(api.S.cams[1].asset).parentAsset)
   assert.equal(parent.fileSize,file(3,true).size)
   assert.equal(api.S.cams.length,2)
   assert.equal(api.S.cams[0].batch,api.S.cams[1].batch)
 })
 test('Studio 无照片时非标准网格直进裁切，取消不请求，继续只估深一次',async t=>{
   const {api,calls,m}=await studio(t)
   empty(api)
   const src=api.addAsset({kind:'photo',name:'新图',width:2560,height:1440,ext:'png',url:api.asset('night-02').url})
   await api.files.place([src])
   assert.equal(api.dialogKind,'ma-crop')
   assert.equal($('[data-a="ma:crop:back"]').textContent,'返回')
   await m.action('ma:crop:back')
   assert.equal(calls.length,0)
   assert.equal(api.dialogKind,'')
   await api.files.place([src]);await m.action('ma:crop:done')
   assert.equal(api.dialogKind,'')
   assert.equal(api.S.cams.length,1)
   assert.equal(calls.filter(c=>c.message.action==='submit').length,1)
   assert.equal(api.asset(api.asset(api.S.cams[0].asset).parentAsset).cropSourceID,src.id)
 })
 test('Studio 已有图时只显示可用操作，关窗不提交，有标定可选原位及当前取景',async t=>{
   const {api,calls}=await studio(t)
   await api.files.ingest([file(1,true)])
   assert.equal(api.dialogKind,'ma-crop')
   assert.equal($('#dlg .importChoice:disabled,#dlg [data-a="pr:placeHere"],#dlg [data-a="pr:placeOriginal"]'),null)
   assert.ok($('#dlg [data-a="ma:crop:more"]')&&$('#dlg [data-pose-count="1"]'))
   await api.media.action('ma:crop:more')
   assert.ok($('#pop [data-a="pr:style"]'))
   assert.match($('#pop').textContent,/仅入库/)
   api.closeDialog()
   await api.files.place([api.asset('day-01')])
   assert.ok($('#dlg [data-a="pr:placeOriginal"]')&&$('#dlg [data-a="pr:placeHere"]'))
   assert.equal(calls.length,0)
 })
 test('Studio 首批场景描述只取本批前 16 张，单独确认并按原任务号恢复',async t=>{
   const {api,calls,notices}=await studio(t)
   empty(api)
   api.S.geo=true
   await api.files.place(Array.from({length:17},(_,i)=>api.asset('day-0'+(i%5+1))))
   assert.equal(api.S.initialPhotos.length,16)
   assert.equal(calls.length,0)
   assert.match(api.pipeline.settings(),/生成场景描述 · 16 张 · 20 积分/)
   api.pipeline.action('job:firstCaption')
   assert.equal(api.dialogKind,'prepare',notices.join(','))
   assert.match($('#dlg').textContent,/16 张参考图/)
   assert.equal(calls.length,0)
   const native=api.atlas
   api.atlas=(m,scope)=>{if(m.action==='wait')throw Error('连接中断');return native(m,scope)}
   await api.pipeline.action('job:begin')
   assert.equal(calls[0].message.body.frames.length,16)
   assert.equal(calls[0].message.task,'atlasComposePrompt')
   const job=api.project.atlasJobs[0]
   assert.equal(job.operation,'op1')
   api.pipeline.deactivate(api.project)
   assert.equal(api.project.atlasJobs[0],job)
   assert.equal($('#jobCount').hidden,true)
   api.atlas=native
   api.pipeline.resume()
   assert.equal($('#jobCount').hidden,false)
   await api.pipeline.action('job:retry:'+job.id)
   assert.equal(api.S.enhanced,'石阶尽头有一座木亭。',notices.join(','))
   assert.equal(calls.filter(c=>c.message.action==='submit').length,1)
   assert.equal(api.project.atlasJobs.length,0)
 })
 test('Studio 选文字候选图再继续，裁切能退回原选择，下一步独立确认定位',async t=>{
   const {api,calls,m,notices}=await studio(t)
   const flow=[]
   api.startFlow=k=>flow.push(k)
   empty(api)
   api.pipeline.action('job:textStart')
   $('#concept').value='水面倒影'
   $('[data-input="job:count"]').value='2'
   await api.pipeline.action('job:saveText')
   const job=api.project.inputTasks[0]
   assert.equal(api.dialogKind,'concepts')
   await api.files.action('pr:inputPick:'+job.id+':1')
   assert.equal(api.dialogKind,'concepts')
   await api.files.action('pr:inputContinue:'+job.id)
   assert.equal(api.dialogKind,'ma-crop')
   await m.action('ma:crop:back')
   assert.equal(api.dialogKind,'concepts')
   assert.equal($('.studioCandidate[aria-pressed="true"]').dataset.a,'pr:inputPick:'+job.id+':1')
   await api.files.action('pr:inputContinue:'+job.id)
   await m.action('ma:crop:done')
   assert.equal(api.S.cams.length,1,notices.join(','))
   const crop=api.asset(api.asset(api.S.cams[0].asset).parentAsset)
   assert.equal(crop.cropSourceID||crop.id,job.photos[1])
   assert.deepEqual(calls.filter(c=>c.message.action==='submit').map(c=>c.message.task),['atlasTextToImage','images2PosedRGBD'])
   assert.ok(flow.includes('input')&&flow.includes('done'))
 })
 test('Studio 估深失败保留图片与原任务，重试不复用点击凭据',async t=>{
    const {api,calls}=await studio(t),native=api.atlas
    empty(api)
    const events=[]
    api.takePoseApproval=n=>{events.push('confirm:'+n);return 'pose-approval'}
    api.atlas=async(m,scope)=>{
      assert.equal(scope.approval,m.action==='submit'?'pose-approval':undefined)
      events.push(m.action)
      if(m.action==='wait')throw Error('模拟估深中断')
      return native(m,scope)
    }
    await api.files.ingest([file(2,true)])
    await api.media.action('ma:crop:done')
    assert.equal(api.dialogKind,'poseProgress')
    assert.deepEqual(events,['confirm:1','submit','wait'])
    assert.match($('#poseStatus').textContent,/中断/)
    assert.match($('#dlg.poseProgress [data-job-time]').textContent,/^00:0[0-9]$/)
    const started=api.project.inputTasks[0].startedAt
    assert.ok(started>0)
    assert.ok($('#poseImage').src)
    assert.doesNotMatch(JSON.stringify(api.project.inputTasks),/pose-approval/)
    const resume=$('#dlg [data-a^="pr:inputResume:"]').dataset.a
    api.atlas=async(m,scope)=>{
      assert.equal(scope.approval,undefined)
      if(m.action==='wait'){
        assert.equal(api.project.inputTasks[0].startedAt,started)
        assert.ok($('#dlg.poseProgress [data-job-time]'))
      }
      assert.equal(api.dialogKind==='poseProgress'||m.action==='release',true)
      return native(m,scope)
    }
    await api.files.action(resume)
    assert.equal(calls.filter(c=>c.message.action==='submit').length,1)
    assert.equal(api.S.cams.length,1)
    assert.equal(api.project.inputTasks.length,0)
    assert.ok(api.project.atlasHistory[0].elapsedMs>=0)
 })
 // Keep each simulated submit pending until the test chooses its reply order.
 async function simultaneous(t){
   const env=await studio(t),{api,cameras}=env,pipe=api.pipeline,native=api.atlas
   const tickets=[],requests=new Map()
   window.document.body.insertAdjacentHTML('beforeend','<div id="dockBody"></div><div id="rightBottom"></div>')
   t.after(()=>{api.jobClock.detach(api.project);$('#dockBody').remove();$('#rightBottom').remove()})
   api.studio=cameras
   api.capture=()=>({toDataURL:()=> 'data:image/jpeg;base64,'+frames[0].day})
   api.dockHTML=()=>{$('#dockBody').innerHTML=cameras.strip()}
   api.refreshScene=()=>{api.dockHTML();pipe.refreshFooter()}
   api.approveAction=(method,n,credits)=>{
     const ticket={method,n,credits,...Promise.withResolvers()}
     tickets.push(ticket)
     return 'op'+tickets.length
   }
   api.atlas=async(m,scope)=>{
     if(m.action==='submit'){
       requests.set(scope.approval,m)
       await tickets[Number(scope.approval.slice(2))-1].promise
       return {id:scope.approval}
     }
     if(m.action==='wait'){
       const {body}=requests.get(m.operation)
       return {id:m.operation,done:true,response:{frames:body.targetCameras.map(camera=>({
         camera,imageAsset:{assetId:'rgb0'},depth:{depthAsset:{assetId:'depth0'}}
       }))}}
     }
     return native(m,scope)
   }
   const shoot=(id)=>pipe.action(id?'job:reshoot:'+id:'job:shoot')
   api.S.seed='42'
   api.refreshScene()
   return {...env,pipe,shoot,tickets,requests,S:api.S}
 }
 for(const [start,end,stale] of [[0,5e-6,false],[-5e-6,0,false],[0,-5e-6,true],[5e-6,1e-6,true]]){
  test('Studio 微移 '+start+' → '+end+'，'+(stale?'刷新前点击先更新报价':'刷新后直接拍摄')+'，授权与深度一致',async t=>{
   const {api,S,pipe,shoot,tickets,requests,notices}=await simultaneous(t)
   S.cams.forEach((c,i)=>c.enabled=i===0)
   S.cams[0].pose.x=0
   S.photoPose={...S.cams[0].pose,x:start}
   api.refreshScene();pipe.update()
   const offer=()=>$('#rightBottom [data-photo-quote]').textContent
   assert.match(offer(),Math.abs(start)>1e-6?/RGBD50 积分/:/RGB40 积分/)
   S.photoPose.x=end
   if(stale){
     await shoot()
     assert.equal(tickets.length,0);assert.equal(requests.size,0)
     assert.equal(pipe.pendingShots().length,0);assert.equal(S.seed,'42')
     assert.match(notices.at(-1),/报价已更新.*再次点击/)
   }else pipe.update()
   const depth=Math.abs(end)>1e-6
   assert.match(offer(),depth?/RGBD50 积分/:/RGB40 积分/)
   // The static viewport reads its pose once per tick. Rebuilding the quote
   // would also rescan the active references and read the target pose again.
   pipe.update()
   const physical=api.physical
   let reads=0
   api.physical=()=>{reads++;return physical()}
   for(let i=0;i<10;i++)pipe.update()
   assert.equal(reads,10)
   api.physical=physical
   const pending=shoot()
   assert.equal(tickets.length,1)
   assert.equal(tickets[0].credits,depth?50:40)
   tickets[0].resolve();await pending
   assert.equal(requests.get('op1').body.returnDepth,depth)
  })
 }
 test('Studio 并发待拍只报价新增的 08，08 先回、07 后回，计时和视角互不影响',async t=>{
   const {api,S,pipe,cameras,shoot,tickets,requests,notices}=await simultaneous(t)
   S.next=7
   const add=x=>{
     S.photoPose.x=x
     const c=cameras.addPose(api.physical())
     S.last=c.id
     api.refreshScene()
     return c
   }
   const a=add(7),first=shoot()
   const button=()=>$('#rightBottom [data-a="job:shoot"]')
   assert.ok(button().disabled)
   shoot()
   const b=add(8)
   assert.equal(button().disabled,false)
   assert.match(button().textContent,/拍摄 1 张待拍/)
   assert.match($('#rightBottom').textContent,/Generate · 1 张 · RGBD50 积分/)
   assert.ok($('#rightBottom [data-a="job:jobs"]'))
   assert.deepEqual(pipe.availableShots(),[b])
   const second=shoot()
   assert.deepEqual(tickets.map(v=>[v.n,v.credits]),[[1,50],[1,50]])
   const [j,k]=api.project.atlasJobs
   assert.deepEqual([j.items[0].id,k.items[0].id],['07','08'])
   assert.deepEqual([j.seed,k.seed,S.seed],['42','43','42'])
   const timer=id=>$('#strip [data-tile="'+id+'"] time')?.dataset.jobTime
   assert.deepEqual([timer('07'),timer('08')],[j.id,k.id])
   S.photoPose.x=9;S.preview='01'
   pipe.update()
   assert.ok(!button().disabled)
   tickets[1].resolve();await second
   api.dockHTML()
   assert.equal(api.asset(b.asset)?.operation,'op2',notices.join(','))
   assert.equal(a.asset,null)
   assert.equal(timer('07'),j.id)
   assert.equal(timer('08'),undefined)
   assert.equal(S.seed,'44')
   tickets[0].resolve();await first
   assert.equal(api.asset(a.asset)?.operation,'op1')
   assert.equal(api.asset(b.asset)?.pose.x,8)
   assert.equal(S.seed,'44')
   assert.equal(S.photoPose.x,9)
   assert.equal(S.preview,'01')
   assert.equal(api.project.atlasJobs.length,0)
   assert.deepEqual(['op1','op2'].map(id=>requests.get(id).body.targetCameras.length),[1,1])
   assert.deepEqual(['op1','op2'].map(id=>requests.get(id).body.modelParameters.seed),[42,43])
 })
 test('Studio 并发自由取景按构图区分，倒序回填跳过已有号与手动新增机位',async t=>{
   const {S,api,shoot,tickets,pipe,cameras}=await simultaneous(t)
   S.next=5;S.locked=true
   const first=shoot()
   S.prompt='修改提示词'
   shoot()
   S.photoPose.yaw+=20;pipe.update()
   assert.equal($('#rightBottom [data-a="job:shoot"]').disabled,false)
   const second=shoot()
   assert.deepEqual(pipe.pendingShots().map(row=>row.number),['06','07'])
   assert.deepEqual(api.project.atlasJobs.map(j=>j.seed),['42','42'])
   const manual=cameras.addPose(S.photoPose)
   assert.equal(manual.id,'08')
   S.photoPose.lens+=5
   const pose=structuredClone(S.photoPose)
   tickets[1].resolve();await second
   assert.deepEqual(pipe.pendingShots().map(row=>row.number),['06'])
   tickets[0].resolve();await first
   assert.deepEqual(S.cams.map(c=>c.id),['01','02','03','04','05','06','07','08'])
   assert.equal(api.asset(api.cam('06').asset).operation,'op1')
   assert.equal(api.asset(api.cam('07').asset).operation,'op2')
   assert.equal(manual.asset,null)
   assert.deepEqual(S.photoPose,pose)
   assert.equal(S.seed,'42')
 })
 test('Studio 同构图跨当前、待拍、重拍和恢复判重，改词不重复计费，不同构图仍可提交',async t=>{
   const {api,S,pipe,cameras,shoot,tickets,requests}=await simultaneous(t)
   const a=S.cams[0]
   const native=api.atlas
   api.atlas=async(m,scope)=>{
     if(m.action==='wait'&&m.operation==='op1')throw Error('模拟断线')
     return native(m,scope)
   }
   S.photoPose=structuredClone(a.pose)
   const first=shoot()
   S.prompt='改词'
   const identical=cameras.addPose({...a.pose,yaw:a.pose.yaw+360})
   api.refreshScene()
   const blocked=()=>{
     assert.equal(pipe.summary().busy,true)
     assert.equal(pipe.summary().estimate,0)
     assert.equal(pipe.reshootQuote(a.id).busy,true)
     assert.ok($('#rightBottom [data-a="job:shoot"]').disabled)
     assert.deepEqual(pipe.availableShots(),[])
     assert.equal(pipe.shotTimer(identical),'')
     shoot();shoot(a.id)
     assert.equal(tickets.length,1)
   }
   blocked()
   tickets[0].resolve();await first
   assert.equal(api.project.atlasJobs[0].operation,'op1')
   pipe.deactivate(api.project)
   api.project.atlasJobs=structuredClone(api.project.atlasJobs)
   pipe.resume()
   blocked()
   const other=cameras.addPose({...a.pose,lens:a.pose.lens+5})
   api.refreshScene()
   assert.deepEqual(pipe.availableShots(),[other])
   assert.ok(!$('#rightBottom [data-a="job:shoot"]').disabled)
   const second=shoot()
   assert.equal(tickets[1].n,1)
   assert.deepEqual(api.project.atlasJobs[1].items.map(i=>i.id),[other.id])
   const timer=$('#rightBottom .shotProgress [data-job-time]')
   assert.ok(timer&&$('#rightBottom .shotIssue'))
   assert.equal(timer.dataset.jobTime,api.project.atlasJobs[1].id)
   tickets[1].resolve();await second
   assert.equal(requests.size,2)
   assert.equal(identical.asset,null)
   assert.equal(api.asset(other.asset).operation,'op2')
 })
 test('Studio 合法批次保留同构图机位，后续重拍与自由取景按全部在途构图判重',async t=>{
   const {api,S,pipe,cameras,shoot,tickets}=await simultaneous(t)
   api.U.batchCountdown=false
   const [a,b]=S.cams
   S.photoPose=structuredClone(a.pose)
   cameras.addPose(a.pose);cameras.addPose(a.pose)
   // The old single-shot button cannot approve the newly staged pair.
   await shoot()
   assert.equal(tickets.length,0)
   assert.match($('#rightBottom').textContent,/拍摄 2 张待拍/)
   const first=shoot()
   assert.equal(tickets[0].n,2)
   assert.equal(pipe.summary().busy,true)
   shoot();shoot(a.id)
   assert.equal(tickets.length,1)
   S.selectionSet=[a.id,b.id];S.selection={type:'cam',id:b.id}
   assert.match(pipe.reshootQuote(b.id).label,/1 张/)
   const second=shoot(b.id)
   assert.deepEqual(api.project.atlasJobs[1].items.map(i=>i.id),[b.id])
   S.photoPose=structuredClone(b.pose)
   const extra=cameras.addPose(b.pose)
   assert.equal(pipe.summary().busy,true)
   assert.ok(!pipe.availableShots().includes(extra))
   shoot()
   assert.equal(tickets.length,2)
   tickets.forEach(v=>v.resolve());await Promise.all([first,second])
 })
 test('Studio 撤销后预留的拍摄编号被重做复用，入库结果不绑定同号机位',async t=>{
   const {api,pipe,cameras,shoot,tickets}=await simultaneous(t)
   const step=back=>{api.S=api.project.scenes[api.S.id]=api.changes.step(back,api.S).data}
   api.S.photoPose.x=10
   api.remember('添加待拍机位')
   const original=cameras.addPose(api.S.photoPose)
   step(true)
   api.S.photoPose.x=5
   const first=shoot()
   assert.equal(pipe.pendingShots()[0].number,original.id)
   step(false)
   const c=api.cam(original.id)
   tickets[0].resolve();await first
   assert.equal(c.identity,original.identity)
   assert.equal(c.asset,null)
   const photo=api.assets().find(v=>v.operation==='op1')
   assert.ok(photo&&photo.pose.x===5&&c.pose.x===10)
   assert.equal(photo.camID,null)
   assert.ok(resultGallery(api).resultIDs.includes(photo.id))
   for(const displayID of [null,c.id]){
     photo.camID=displayID
     const results=versionState(api).results
     assert.equal(results.cameras[c.id],undefined)
     assert.equal(results.items.find(a=>a.assetID===photo.id).cameraID,undefined)
     assert.throws(()=>versionResult(api,c),/没有结果/)
   }
   c.history.push(photo.id)
   assert.equal(versionResult(api,c).id,photo.id)
   assert.equal(versionResult(api,c,photo.id).id,photo.id)
   assert.equal(versionState(api).results.cameras[c.id].assetID,photo.id)
 })
 test('Studio 在拍期间恢复的同号机位不会被替换，原取景只入库',async t=>{
   const {S,api,shoot,tickets,pipe}=await simultaneous(t)
   const first=shoot()
   const [{number}]=pipe.pendingShots()
   const replacement={...structuredClone(S.cams[0]),id:number,identity:'restored'}
   S.cams.push(replacement)
   const prior=structuredClone(S.cams)
   tickets[0].resolve();await first
   assert.deepEqual(S.cams,prior)
   assert.equal(api.assets().filter(v=>v.operation==='op1').length,1)
 })
 test('Studio 并发重拍排除所选在拍项，保留手改，不把旧结果写到同号新机位',async t=>{
   const {S,api,shoot,tickets,pipe}=await simultaneous(t)
   const [a,b]=S.cams,old=b.asset
   const first=shoot(a.id)
   S.selection={type:'cam',id:b.id};S.selectionSet=[a.id,b.id]
   assert.equal(pipe.reshootQuote(a.id).busy,true)
   shoot(a.id)
   assert.match(pipe.reshootQuote(b.id).label,/1 张/)
   const second=shoot(b.id)
   assert.equal(tickets.length,2)
   const [j,k]=api.project.atlasJobs
   assert.deepEqual(k.items.map(i=>i.identity),[b.identity])
   S.cams=structuredClone(S.cams)
   api.refreshScene()
   assert.ok(pipe.shotTimer(api.cam(a.id)).includes(j.id))
   const replacement=api.cam(a.id),changed=api.cam(b.id)
   replacement.identity='replacement'
   changed.pose.x+=2
   S.seed='123'
   tickets[0].resolve();tickets[1].resolve()
   await Promise.all([first,second])
   assert.equal(S.seed,'123')
   assert.equal(replacement.asset,a.asset)
   assert.equal(changed.asset,old)
   assert.equal(changed.pose.x,b.pose.x+2)
   assert.deepEqual(api.assets().filter(v=>v.batch===j.id||v.batch===k.id).map(v=>v.identity).sort(),[a.identity,b.identity].sort())
 })
 test('Studio 当前取景直提，预览冻结，计时与后台一致，断线重开仍原位回填一次',async t=>{
   const {api,cameras,calls,notices}=await studio(t)
   const S=api.S,native=api.atlas
   window.document.body.insertAdjacentHTML('beforeend','<div id="dockBody"></div>')
   t.after(()=>$('#dockBody')?.remove())
   api.studio=cameras
   api.dockHTML=()=>{$('#dockBody').innerHTML=cameras.strip()}
   api.capture=()=>({toDataURL:()=> 'data:image/jpeg;base64,'+frames[1].day})
   const before=structuredClone(S)
   const click=()=>api.pipeline.action('job:shoot')
   const card=()=>$('#strip [data-pending-shot]')
   window.document.body.insertAdjacentHTML('beforeend','<div id="rightBottom"></div>')
   t.after(()=>$('#rightBottom')?.remove())
   let release
   const pause=new Promise(resolve=>{release=resolve})
   api.atlas=async(message,scope)=>{
     if(message.action==='wait'){await pause;throw Error('模拟断线')}
     return native(message,scope)
   }
   const submitted=click()
   assert.equal(card().querySelector('.num').textContent,'06')
   assert.equal(card().querySelector('[data-shot-status]').textContent,'提交中')
   assert.equal(card().querySelector('img').src,'data:image/jpeg;base64,'+frames[1].day)
   assert.equal(api.staged().length,0)
   assert.equal(api.active().length,5)
   assert.equal($('#rightBottom [data-a="job:sendNow"]'),null)
   assert.equal(api.project.atlasJobs.length,1)
   click()
   assert.equal(api.project.atlasJobs.length,1)
   const frozen=card().querySelector('img').src
   S.photoPose.x+=2
   const seventh=cameras.addPose(api.physical(),S)
   assert.equal(seventh.id,'07')
   api.dockHTML()
   assert.equal(card().nextElementSibling.dataset.tile,'07')
   for(let i=0;!api.project.atlasJobs[0].operation&&i<200;i++)await new Promise(r=>setTimeout(r,10))
   api.pipeline.jobs()
   const time=card().querySelector('[data-job-time]')
   const started=api.project.atlasJobs[0].startedAt
   const snapshot=JSON.stringify(api.project)
   await new Promise(r=>setTimeout(r,1100))
   assert.equal(card().querySelector('[data-job-time]'),time)
   assert.match(time.textContent,/^00:0[1-9]$/)
   assert.equal($('#rightBottom [data-job-time]').textContent,time.textContent)
   assert.equal($('#dlg .jobRow [data-job-time]').textContent,time.textContent)
   assert.equal(JSON.stringify(api.project),snapshot)
   api.closeDialog()
   release()
   await submitted
   assert.equal(card().querySelector('[data-shot-status]').textContent,'待继续')
   assert.equal(card().querySelector('img').src,frozen)
   api.pipeline.deactivate(api.project)
   api.switchScene('night')
   api.dockHTML()
   assert.equal(card(),null)
   api.project.atlasJobs=structuredClone(api.project.atlasJobs)
   api.pipeline.resume()
   assert.equal(card(),null)
   api.switchScene('day')
   api.dockHTML()
   assert.equal(card().querySelector('img').src,frozen)
   const job=api.project.atlasJobs[0]
   api.atlas=native
   await api.pipeline.action('job:retry:'+job.id)
   api.dockHTML()
   assert.equal(card(),null,notices.join(','))
   assert.equal(calls.filter(c=>c.message.action==='submit').length,1)
   assert.equal(job.startedAt,started)
   assert.ok(api.project.atlasHistory[0].elapsedMs>=1000)
   api.pipeline.action('job:usage')
   assert.match($('#dlg .jobRow [data-job-time]').textContent,/^00:0[1-9]$/)
   api.closeDialog()
   assert.equal(api.all('#strip [data-tile="06"]').length,1)
   assert.ok(api.cam('06').asset)
   assert.equal(api.cam('06').pose.x,before.photoPose.x)
   assert.deepEqual(S.selection,before.selection)
   assert.equal(S.photoPose.x,before.photoPose.x+2)
   assert.equal($('#strip [data-tile="06"]').nextElementSibling.dataset.tile,'07')
   assert.equal(api.staged().length,1)
   assert.equal(api.staged()[0],seventh)
 })
}
