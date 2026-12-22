// Exercise the real render pipeline against an in-memory native adapter.
// No host, network, account settings, or local project files are accessed.
import {teaRoot,depsRoot} from '../work/paths.mjs'
import {test} from 'node:test'
import {readFileSync} from 'node:fs'
import assert from 'node:assert/strict'
import {bundle} from './model-run.mjs'
import {createHistory} from '../work/history.js'
const {createProjects,createPipeline,createPlayer,versionControl,base64,encodeZ,decodeZ,calibration,SpzWriter,returnedCamera,onlineIssue,attachStudio,serializeAtlas}=await bundle(`
 export {default as createProjects} from './projects.js'
 export {default as createPipeline} from './pipeline.js'
 export {default as createPlayer} from './player.js'
 export * from './atlas-render.js'
 export {versionControl} from './mcpVersions.js'
 export * from './resources.js'
 export {attachStudio,serializeAtlas} from '../host/bridge.js'
 export {SpzWriter} from '@film/vendor/spark/spark.module.js'
`)
const depth=new Float32Array(1280*720).fill(3.5)
const exr=base64(encodeZ(depth,1280,720))
const rgb='iVBORw0KGgo='
const writer=new SpzWriter({numSplats:1,shDegree:0,flagAntiAlias:true})
writer.setCenter(0,0,0,0);writer.setScale(0,.01,.01,.01);writer.setQuat(0,0,0,0,1);writer.setRgb(0,1,0,0);writer.setAlpha(0,.85)
const spz=base64(await writer.finalize())
const noop=()=>{},pose=x=>({x,y:1.8,z:5,depth:5,lens:40,yaw:0,pitch:0,roll:0})
const canvas=()=>({width:1280,height:720,depth,getContext:()=>({createImageData:(w,h)=>({data:new Uint8ClampedArray(w*h*4)}),putImageData:noop,drawImage:noop}),
 toDataURL:()=>'data:image/png;base64,'+rgb})
globalThis.document={createElement:canvas}
globalThis.Image=class{naturalWidth=1280;naturalHeight=720;async decode(){assert.match(this.src,/^data:image/)}}
function fixture(){
 const messages=[],notice=[],saves=[],store=new Map(),path={name:'推进',id:'p',end:2,t:0,fps:24}
 const S={id:'s',name:'当前场景',seed:'42',prompt:'雨后',format:0,geo:false,fidelity:100,mask:false,withDepth:true,paths:[path],cams:[]}
 const project={id:'project',name:'本地工程',scenes:{s:S},files:[],hidden:[]}
 const btn=(a,b)=>a+b
 const api={S,project,scenes:project.scenes,projects:new Map([[project.id,project]]),U:{layer:'cloud'},
   $:()=>null,all:()=>[],icon:()=>'',btn,ok:btn,tick:btn,row:btn,h:String,gap:'',toastMsg:m=>notice.push(m),
   showDialog:(kind,t,body,buttons)=>{api.dialogKind=kind;api.title=t;api.body=body;api.buttons=buttons},
   closeDialog:()=>{api.pipeline.dialogClosing(api.dialogKind);api.dialogKind=''},
   cam:id=>S.cams.find(c=>c.id===id),asset:id=>store.get(id),
   addAsset:a=>{a.id??='a'+store.size;store.set(a.id,a);project.files.push(a.id);return a},
   saveVersion:(id,a)=>{const c=api.cam(id);api.addAsset(a);c.history.push(a.id);c.asset=a.id;return a},
   studio:{selected:c=>!!c.selected,addPose:(p,s=S)=>{
     const id=String(s.cams.length+1),c={enabled:true,id,identity:'cam'+id,asset:null,pose:p,history:[]}
     s.cams.push(c);return c
   }},
   active:()=>S.cams.filter(c=>c.enabled&&store.get(c.asset)?.exr).map(c=>({asset:c.asset,no:c.id,worldID:c.identity,_scale:c.scale,
     pose:c.pose,K:calibration(c.pose).intrinsics})),
   staged:()=>S.cams.filter(c=>!c.asset&&c.enabled),stage:{gl:true},model:{hasMesh:()=>true},physical:()=>pose(5),
   path:()=>path,motion:{sample:(_,t)=>pose(t+3),hasMotion:()=>true},changes:{finish:noop,record:noop},media:{hasLook:()=>false},
   render:noop,rightHTML:noop,redraw:noop,refreshScene:noop,
   capture:(_,opt)=>{assert.equal(opt.layer,'geo','online RGBD and playback may not locally render');return canvas()},
   persistAtlas:async p=>{saves.push(structuredClone(p));return true},
   atlas:async (m,scope)=>{
     assert.equal(scope.project,project);assert.equal(scope.scene,S)
     messages.push(m)
     if(m.action==='submit'){
       assert.match(m.requestId,/^[a-f0-9-]{36}$/)
       assert.ok(Object.keys(m.files).every(k=>k.startsWith('asset_')))
       return {id:'operation',done:false}
     }
     assert.equal(m.operation,'operation')
     if(m.action==='wait'){
       const {task,body}=messages.findLast(m=>m.action==='submit')
       const response=task==='atlasComposePrompt'?{enhancedPrompt:'沿江的微光'}:
         task==='posedImages2Splats'?{draftSplat:{assetId:'spz'},refinedSplats:{'2':{assetId:'spz'},'1':{assetId:'spz'}}}:
         {frames:(body.targetCameras||body.targetFrames.map(f=>f.camera)).map((camera,i)=>({camera,imageAsset:{assetId:'rgb'+i},
          depth:body.returnDepth?{depthAsset:{assetId:'z'+i},confidenceAsset:{assetId:'confidence'}}:undefined}))}
       return {done:true,id:m.operation,response}
     }
     if(m.action==='output')return {bytes:m.asset==='spz'?spz:m.asset.startsWith('z')?exr:rgb,mime:'image/png'}
     if(m.action==='release')return {}
     throw Error(m.action)
   }
 }
 for(const x of [0,1,2]){
   const c=api.studio.addPose(pose(x))
   api.saveVersion(c.id,{kind:'photo',width:1280,height:720,ext:'png',url:canvas().toDataURL(),pose:c.pose,exr})
 }
 api.pipeline=createPipeline(api);api.player=createPlayer(api)
 const shoot=async (type='photo',id)=>{
    api.pipeline.prepare(type,id);assert.equal(api.dialogKind,'prepare',notice.join(' '))
    await api.pipeline.action('job:begin')
 }
 return {api,S,project,messages,notice,store,saves,path,shoot}
}
test('删除来源场景前、备份后和切换时复核生成、导入和续传任务',async t=>{
 globalThis.window={filmStudio:true}
 t.after(()=>delete globalThis.window)
 for(const phase of ['running','input','confirmation','backup','switch','clear']){
   const {api,S,project,store,notice}=fixture()
   const other={id:'other',name:'other',cams:[],paths:[]}
   project.current=S.id;project.scenes.other=other
   let confirmations=0,backups=0
   const addInput=()=>project.inputTasks=[{scene:S.id,operation:'input',error:'等待继续'}]
   if(phase==='input')addInput()
   api.confirm=async(title,detail,yes)=>{confirmations++;if(phase==='confirmation')addInput();return yes()}
   api.backupToDisk=async()=>{backups++;if(phase==='backup')addInput();return true}
   api.switchScene=async id=>{project.current=id;api.S=other;if(phase==='switch')addInput()}
   api.files=createProjects(api)
   const native=api.atlas,gate=Promise.withResolvers(),started=Promise.withResolvers()
   let shot
   if(phase==='running'){
     api.atlas=async(m,scope)=>{
       if(m.action==='wait'){started.resolve();await gate.promise}
       return native(m,scope)
     }
     shot=api.pipeline.action('job:reshoot:1')
     await started.promise
   }
   if(phase==='clear')project.atlasJobs=[{scene:'other'},{scene:S.id,terminal:true}]
   await api.files.action('pr:delete')
   assert.equal(!!project.scenes[S.id],phase!=='clear',phase)
   assert.equal(confirmations,['running','input'].includes(phase)?0:1,phase)
   assert.equal(backups,['backup','switch','clear'].includes(phase)?1:0,phase)
   if(phase!=='clear')assert.match(notice.at(-1),/未完成的任务/,phase)
   if(shot){
     gate.resolve();await shot
     assert.equal(store.size,4);assert.equal(project.atlasHistory.length,1)
     assert.equal(project.atlasJobs.length,0)
   }
 }
})
test('结果已落盘但释放回执失败，重开只清理原件一次，保留未完成的任务',async t=>{
 globalThis.window={filmStudio:true}
 t.after(()=>delete globalThis.window)
 const {api,project,saves,messages}=fixture()
 const native=api.atlas
 api.atlas=async(m,s)=>{
   if(m.action==='release')throw Error('断开')
   return native(m,s)
 }
 await api.pipeline.action('job:reshoot:1')
 const saved=saves.at(-1)
 assert.equal(saved.atlasHistory.length,1)
 assert.equal(saved.atlasJobs.length,0)
 assert.deepEqual(saved.atlasReleases,[{operation:'operation',scene:'s'}])
 Object.assign(project,saved)
 api.S=project.scenes.s;api.scenes=project.scenes
 project.atlasReleases.push({operation:'not-ready',scene:'s'})
 project.atlasJobs.push({scene:'s',operation:'not-ready'})
 const before=messages.length
 api.atlas=async(m,{project:p,scene})=>{assert.equal(p,project);assert.equal(scene,api.S);messages.push(m);return {}}
 api.pipeline=createPipeline(api)
 await api.pipeline.reconnect();await api.pipeline.reconnect()
 assert.deepEqual(messages.slice(before),[{action:'release',operation:'operation'}])
 assert.deepEqual(project.atlasReleases,[{operation:'not-ready',scene:'s'}])
 assert.equal(project.atlasHistory.length,1)
})
test('当前构图拍摄创建新机位，深度与增强提示词按请求冻结',async()=>{
 const {api,S,project,messages,notice,saves,shoot}=fixture()
 S.enhanced='复用';S.useEnhanced=true
 await shoot()
 assert.equal(S.cams.length,4,notice.join(' '))
 const {body}=messages[0]
 assert.equal(body.prompt,'复用');assert.equal(body.enhancePrompt,false);assert.equal(body.returnDepth,true)
 assert.equal(body.modelParameters.seed,42);assert.equal(S.seed,'43')
 assert.equal(api.asset(S.cams.at(-1).asset).d[0],3.5)
 assert.equal(saves[0].atlasJobs[0].operation,'operation');assert.equal(saves.at(-1).atlasJobs.length,0)
 assert.equal(project.atlasHistory.length,1);assert.equal(messages.at(-1).action,'release')
})
test('批量只拍启用待拍，重拍明确排除所有目标，旧图保留',async()=>{
 const {api,S,messages,shoot,notice}=fixture()
 for(const x of [5,6,7])api.studio.addPose(pose(x))
 S.cams.at(-1).enabled=false
 await shoot()
 assert.equal(messages[0].body.targetCameras.length,2,notice.join(' '))
 assert.equal(S.cams[5].asset,null)
 S.cams[0].selected=S.cams[2].selected=true
 await shoot('photo','1')
 const {body}=messages.findLast(m=>m.action==='submit')
 assert.deepEqual(body.contextFrames.map(f=>f.camera.extrinsics.position[0]),[1,5,6])
 assert.deepEqual(body.targetCameras.map(f=>f.extrinsics.position[0]),[0,2])
 assert.equal(S.cams[0].history.length,2);assert.equal(S.cams[2].history.length,2)
})
test('断线重开接续原操作，锁定后迟到结果只入库，保存失败重试不重复写入',async()=>{
 const {api,S,project,messages,shoot,store}=fixture(),native=api.atlas
 api.atlas=(m,s)=>m.asset==='z0'?Promise.reject(Error('中断')):native(m,s)
 await shoot('photo','1')
 assert.equal(store.size,3);assert.equal(project.atlasJobs.length,1)
 const [j]=project.atlasJobs=structuredClone(project.atlasJobs)
 assert.match(j.error,/中断/);assert.equal(j.operation,'operation')
 api.pipeline=createPipeline(api);api.pipeline.resume();api.pipeline.resume()
 api.atlas=native;S.cams[0].locked=true
 api.persistAtlas=async()=>false
 await api.pipeline.action('job:retry:'+j.id)
 assert.equal(store.size,4);assert.equal(S.cams[0].history.length,1);assert.ok(j.applied)
 assert.equal(messages.some(m=>m.action==='release'),false)
 api.persistAtlas=async()=>true;await api.pipeline.action('job:retry:'+j.id)
 assert.equal(messages.filter(m=>m.action==='submit').length,1);assert.equal(store.size,4)
 assert.equal(messages.at(-1).action,'release')
})
test('照片坏深度续传只重取对应 EXR，已验证 RGB、置信图和其余照片全部复用',async()=>{
 const {api,S,project,messages,shoot}=fixture(),native=api.atlas,invalidations=[]
 S.cams[0].selected=S.cams[1].selected=true
 const invalid=['di8xAQ==',base64(encodeZ(new Float32Array(1280*720),1280,720))]
 api.atlas=async(m,s)=>{
   if(m.action==='invalidateOutput'){invalidations.push(m);return {}}
   const result=await native(m,s)
   if(m.action==='output'&&m.asset==='z0'&&invalid.length)return {bytes:invalid.shift(),checkpoint:'bad-'+invalid.length}
   return result
 }
 await shoot('photo','1')
 const [j]=project.atlasJobs
 assert.ok(j.error)
 const counts=()=>messages.filter(m=>m.action==='output').map(m=>m.asset)
 const first=counts()
 assert.deepEqual(first.sort(),['confidence','confidence','rgb0','rgb1','z0','z1'])
 await api.pipeline.action('job:retry:'+j.id)
 assert.match(j.error,/没有有效深度/)
 await api.pipeline.action('job:retry:'+j.id)
 assert.equal(project.atlasJobs.length,0)
 assert.deepEqual(counts().slice(first.length),['z0','z0'])
 assert.deepEqual(invalidations.map(({operation,asset,checkpoint})=>[operation,asset,checkpoint]),
   [['operation','z0','bad-1'],['operation','z0','bad-0']])
 assert.equal(messages.filter(m=>m.action==='submit').length,1)
 assert.equal(messages.filter(m=>m.action==='release').length,1)
 assert.deepEqual(S.cams.slice(0,2).map(c=>c.history.length),[2,2])
})
test('图像解码失败不复用坏帧，继续只补 RGB，未改变其他输出',async t=>{
 const {api,project,messages,shoot}=fixture(),Image=globalThis.Image
 t.after(()=>globalThis.Image=Image)
 let fail=true
 globalThis.Image=class extends Image {
   async decode(){if(fail){fail=false;throw Error('PNG 读取失败')}return super.decode()}
 }
 await shoot()
 const [j]=project.atlasJobs
 assert.match(j.error,/PNG 读取失败/)
 globalThis.Image=Image
 await api.pipeline.action('job:retry:'+j.id)
 assert.equal(project.atlasJobs.length,0)
 assert.deepEqual(messages.filter(m=>m.action==='output').map(m=>m.asset),['rgb0','z0','confidence','rgb0'])
 assert.equal(messages.filter(m=>m.action==='submit').length,1)
})
test('白模发送线性 EXR、遮罩、风格图，单位置只收 RGB',async()=>{
 const {api,S,messages,shoot,notice}=fixture()
 Object.assign(S,{geo:true,mask:true,styleID:S.cams[0].asset})
 await shoot()
 const {task,body,files}=messages[0]
 assert.equal(task,'atlasChisel',notice.join(' '));assert.equal(body.returnDepth,false)
 assert.equal(body.voxelSize,0);assert.ok(body.styleReferenceImageAsset)
 const d=body.targetFrames[0].depth
 assert.deepEqual([...Buffer.from(files[d.maskAsset.assetId].bytes,'base64').subarray(24,26)],[8,0]);assert.equal(files[d.depthAsset.assetId].bytes,exr)
 assert.ok(!body.contextFrames[0].depth);assert.equal(S.cams.length,4)
 assert.equal(api.asset(S.cams[3].asset).exr,undefined)
})
test('视频按路径逐帧接收 RGBD，抽取真实深度，打开回放不再采集本地画面',async()=>{
 const {api,S,path,messages,shoot,notice}=fixture()
 S.movie=true
 await shoot('video')
 const a=api.asset(path.selected)
 assert.ok(a,notice.join(' '));assert.deepEqual(a.poses.map(p=>p.x),[3,4,5])
 assert.equal(a.atlasFrames[1].rgb,rgb);assert.equal(api.player.frame(a,1,'depth').depth[0],3.5)
 assert.equal(messages.filter(m=>m.action==='output').length,9)
 assert.equal(api.player.takeImage(),null);await new Promise(r=>setImmediate(r))
 assert.ok(api.player.takeImage());assert.equal(api.player.sample(path,2).x,5)
})
test('场景增强与 Splat 草稿精修，多档 SPZ 全部回写',async()=>{
 const {api,S,store,shoot,notice,messages}=fixture()
 await shoot('compose')
 assert.equal(S.enhanced,'沿江的微光',notice.join(' '))
 await shoot('splat')
 assert.equal(api.asset(S.splat)?.count,1,notice.join(' '))
 Object.assign(api,{dlg:{open:false},viewbar:{available:()=>true}})
 // Rehydrate the persisted region without opening WebGL handles in the fixture.
 S.reconstruction={mode:'refine',usePrompt:true}
 api.pipeline.action('job:splat')
 await shoot('splat')
 const req=messages.findLast(m=>m.action==='submit')
 assert.equal(req.body.refine,true);assert.equal(req.body.prompt,S.enhanced)
 assert.equal([...store.values()].filter(a=>a.kind==='splat').length,3,notice.join(' '))
})
test('取消不递增种子，服务拒绝不改机位，不回退本地预演',async()=>{
 const {api,S,project,shoot,saves}=fixture()
 api.atlas=async()=>{throw Error('已取消本次生成。')}
 await shoot();assert.equal(project.atlasJobs.length,0);assert.equal(S.seed,'42')
 assert.equal(saves.at(-1).atlasJobs.length,0)
 api.atlas=async()=>{throw Error('工程未保存，已取消本次生成')}
 await shoot();assert.equal(saves.length,1)
 api.atlas=async()=>{throw Error('请求被拒绝')}
 await shoot();assert.match(project.atlasJobs[0].error,/请求被拒绝/);assert.equal(S.cams.length,3)
})
test('超预算、跨分辨率和机位不匹配均拒绝',()=>{
 const j={type:'video',layer:'geo',source:{format:0},number:33,refs:[],seed:'1',prompt:'test'}
 assert.match(onlineIssue(j),/128/)
 assert.throws(()=>returnedCamera(calibration(pose(1)),calibration(pose(2)),false),/目标不符/)
 assert.throws(()=>returnedCamera(calibration(pose(1),960,720),calibration(pose(1)),true),/分辨率/)
})
async function archiveFactory(){
 const {hostPlugin}=await import('../host/seams.mjs')
 const {resolve,dirname}=await import('node:path')
 const {fileURLToPath}=await import('node:url')
 const work=resolve(dirname(fileURLToPath(import.meta.url)),'../work')
 const {build}=await import(resolve(depsRoot,'node_modules/esbuild/lib/main.js'))
 const source=await build({stdin:{contents:"export {default as projects} from './projects.js'",resolveDir:work},
  alias:{'@film':resolve(work,'../../Viewfinder/Web')},write:false,format:'esm',bundle:true,platform:'node',plugins:[hostPlugin]})
 const {projects}=await import('data:text/javascript;base64,'+Buffer.from(source.outputFiles[0].contents).toString('base64'))
 return {projects,work,resolve}
}
test('原生工程封装真实逐帧文件，重开 RGBD 与置信度字节一致',async()=>{
 const {projects,work,resolve}=await archiveFactory()
 const {api,S,path,shoot}=fixture();S.movie=true
 await shoot('video')
 const a=api.asset(path.selected),files=projects(api)
 const snap={product:'Film Scene · 交互原型',version:2,photos:[a]}
 const m=await files.decode(await files.pack(snap))
 assert.deepEqual(m.photos[0].atlasFrames,JSON.parse(JSON.stringify(a.atlasFrames)))
 assert.equal(api.player.frame(m.photos[0],2,'depth').depth[42],3.5)
 const sourceDir=resolve(teaRoot,'inputs')
 const sample=[1,2,3].map(index=>{
   const prefix=resolve(sourceDir,'0'+index)
   const read=ext=>readFileSync(prefix+ext).toString('base64')
   return {rgb:read('.jpg'),exr:read('.exr'),ext:'jpg',K:calibration(pose(index)).intrinsics}
 })
 a.atlasFrames=Array.from({length:120},(_,i)=>sample[i%3])
 a.poses=Array.from({length:120},(_,i)=>pose(i))
 const file=await files.pack(snap),reopened=(await files.decode(file)).photos[0]
 assert.equal(reopened.atlasFrames.length,120)
 for(const [i,frame] of reopened.atlasFrames.entries()){
   assert.ok(frame.rgb===sample[i%3].rgb&&frame.exr===sample[i%3].exr)
 }
 for(const i of [0,59,119])assert.ok(api.player.frame(reopened,i,'depth').depth.some(v=>v>0))
 console.log('120 RGBD 帧工程归档',file.size,'bytes')
})
test('缺省视频机位使用已冻结路径，RGB 单通道不请求深度',async()=>{
 const {api,S,path,messages,shoot,notice}=fixture(),native=api.atlas
 S.movie=true;S.withDepth=false
 api.atlas=async(m,s)=>{
   const result=await native(m,s)
   for(const frame of result.response?.frames||[])delete frame.camera
   return result
 }
 await shoot('video')
 const a=api.asset(path.selected)
 assert.equal(a?.poses[2].x,5,notice.join(' '))
 assert.equal(api.player.frame(a,0,'depth'),null)
 assert.equal(messages.filter(m=>m.action==='output').length,3)
})
test('浏览器不挂载 Atlas，独立宿主缺配置或保存未完成时拒绝提交',async()=>{
 const events=[]
 let configured=false
 globalThis.window={webkit:{messageHandlers:{workspace:{postMessage:async message=>{
   events.push(message.op)
   if(message.op==='status')return {configured}
   if(message.op==='settings')return {}
   throw Error('意外操作 '+message.op)
 }}}}}
 const api={project:{},S:{},persistAtlas:async()=>false}
 attachStudio(api);assert.equal(api.atlas,undefined)
 window.filmStudio=true;attachStudio(api)
 await assert.rejects(api.atlas({action:'submit'}),/配置 Atlas/)
 configured=true
 await assert.rejects(api.atlas({action:'submit'}),/工程未保存/)
 assert.deepEqual(events,['status','settings','status'])
 delete globalThis.window
})
test('终态错误先落盘再释放，不尝试重新提交',async()=>{
 const {api,project,messages,saves,shoot}=fixture(),native=api.atlas
 api.atlas=(m,s)=>m.action==='wait'?{id:'operation',done:true,error:{message:'服务失败'}}:native(m,s)
 await shoot()
 const j=project.atlasJobs[0]
 assert.ok(j.terminal);assert.equal(saves.at(-1).atlasJobs[0].error,'服务失败')
 assert.equal(messages.at(-1).action,'release')
 await api.pipeline.action('job:retry:'+j.id)
 assert.equal(messages.filter(m=>m.action==='submit').length,1)
})
test('种子超过安全整数仍可按原始十进制发送',async()=>{
 const {S,shoot,messages}=fixture()
 S.seed='9223372036854775807'
 await shoot()
 assert.match(serializeAtlas(messages[0]),/"seed":9223372036854775807/)
 assert.equal(S.seed,'0')
})
test('大整数只处理种子字段，提示词与其余 JSON 不变，拒绝超界、负数和非十进制',async()=>{
 const prompt='图案 "seed":"9223372036854775807"\n🌙 {"modelParameters":{"seed":"1234"}}'
 const input={action:'submit',task:'atlasGenerate',body:{prompt,modelParameters:{numSteps:23,seed:'9007199254740992'}},files:{asset_0:{bytes:'AQID'}},sceneName:prompt}
 const encoded=serializeAtlas(input)
 assert.match(encoded,/"seed":9007199254740992,/)
 assert.deepEqual(JSON.parse(encoded),{...input,body:{...input.body,modelParameters:{numSteps:23,seed:9007199254740992}}})
 for(const value of ['9223372036854775808','-2','5.5','1e5','0,"seed":2','1\n','']){
   assert.throws(()=>serializeAtlas({body:{modelParameters:{seed:value}}}),/种子/)
 }
 assert.equal(serializeAtlas({action:'output',asset:'asset_0'}),'{"action":"output","asset":"asset_0"}')
 const {S,shoot,messages}=fixture()
 S.seed='9007199254740991';await shoot()
 assert.equal(S.seed,'9007199254740992')
 await shoot()
 assert.match(serializeAtlas(messages.findLast(m=>m.action==='submit')),/"seed":9007199254740992/)
})

test('取消已提交的任务只发一次取消请求，保留迟到的成功结果',async()=>{
 const {cancelAtlas,canCancelAtlas,runAtlas}=await import('../work/atlas-operation.js')
 let resolve
 const wait=new Promise(done=>{resolve=done}),state={operation:'op',title:'拍摄'},scope={scene:{}}
 const messages=[]
 const call=async m=>{
   messages.push(m)
   if(m.action==='wait')return wait
   if(m.action==='cancel')return {status:'requested'}
   throw Error(m.action)
 }
 const api={atlas:call,confirm:(_,__,action)=>action(),toastMsg:()=>{}}
 const pending=runAtlas(call,state,()=>{throw Error('resubmit')})
 assert(canCancelAtlas(state))
 await cancelAtlas(api,state,scope)
 await cancelAtlas(api,state,scope)
 resolve({id:'op',done:true,response:{promptUsed:'原任务'}})
 assert.equal((await pending).response.promptUsed,'原任务')
 assert(!canCancelAtlas(state))
 assert.deepEqual(messages,[{action:'wait',operation:'op'},{action:'cancel',operation:'op'}])
})
test('Studio 六机位 5 秒倒计时、取消、立即提交、状态和单次授权隔离',async t=>{
 const {api,S,project,messages,notice,saves}=fixture()
 globalThis.window={filmStudio:true}
 t.after(()=>delete globalThis.window)
 for(let i=0;i<6;i++){
   const camera=api.studio.addPose(pose(5+i))
   if(i%2===0)delete camera.asset
 }
 const pending=S.cams.slice(-6)
 const approvals=[]
 api.approveAction=(...args)=>{approvals.push(args);return 'private-'+approvals.length}
 const native=api.atlas
 let unlock
 const blocked=new Promise(resolve=>{unlock=resolve})
 api.atlas=async(m,scope)=>{
    if(m.action==='submit'){assert.equal(scope.approval,'private-2');await blocked}
    return native(m,scope)
 }
 const pipe=api.pipeline
 pipe.action('job:shoot')
 assert.ok(pending.every(c=>pipe.phase(c)==='5 秒'))
 pipe.action('job:stopCountdown')
 assert.ok(pending.every(c=>!pipe.phase(c)))
 assert.equal(messages.length,0)
 pipe.action('job:shoot')
 pipe.action('job:shoot')
 assert.deepEqual(approvals,[['atlasGenerate',6,100],['atlasGenerate',6,100]])
 const submitted=pipe.action('job:sendNow')
 await pipe.action('job:sendNow')
 assert.equal(project.atlasJobs.length,1)
 assert.ok(pending.every(c=>pipe.phase(c)==='提交中'))
 unlock()
 await submitted
 assert.equal(messages.filter(m=>m.action==='submit').length,1,notice.join(','))
 assert.ok(pending.every(c=>c.asset&&c.history.length===1&&pipe.phase(c)==='已完成'),notice.join(','))
 assert.ok(!JSON.stringify(saves).includes('private-'))
})
test('Studio 视频倒计时自动提交，重试接续原任务且不传旧授权',async t=>{
 globalThis.window={filmStudio:true}
 t.after(()=>delete globalThis.window)
 const {api,project,S,messages}=fixture(),native=api.atlas
 S.movie=true
 let request,runningFooter
 const clicked=performance.now()
 api.approveAction=(method,n,credits)=>{assert.deepEqual([method,n,credits],['atlasGenerate',3,70]);return 'ephemeral'}
 api.atlas=async(m,s)=>{
   if(m.action==='submit'){request=performance.now();runningFooter=api.pipeline.footer()}
   if(m.action==='wait')throw Error('暂时断线')
   return native(m,s)
 }
 api.pipeline.action('job:shoot')
 assert.match(api.pipeline.footer(),/moNew新建路径.*job:sendNow.*job:stopCountdown/)
 assert.equal(messages.length,0)
 while(!project.atlasJobs?.[0]?.error&&performance.now()-clicked<7500)await new Promise(r=>setTimeout(r,50))
 assert.ok(request-clicked>=4900&&request-clicked<6300)
 assert.match(runningFooter,/moNew新建路径.*job:jobs查看后台任务/)
 assert.match(api.pipeline.footer(),/moNew新建路径.*任务中断.*job:shoot渲染视频/)
 assert.equal(project.atlasJobs[0].operation,'operation')
 api.atlas=(m,s)=>{assert.equal(s.approval,undefined);return native(m,s)}
 await api.pipeline.action('job:retry:'+project.atlasJobs[0].id)
 assert.equal(messages.filter(m=>m.action==='submit').length,1)
 assert.equal(project.atlasJobs.length,0)
})
test('Studio 实际一张的待拍和重拍直接提交，每次仅申请一次对应授权',async t=>{
 globalThis.window={filmStudio:true}
 t.after(()=>delete globalThis.window)
 for(const mode of ['single','again']){
   const {api,project,messages}=fixture()
   if(mode==='single')api.studio.addPose(pose(4))
   const approvals=[]
   api.approveAction=(task,count,price)=>{approvals.push({task,count,price});return 'one'}
   const action=mode==='single'?'job:shoot':'job:reshoot:1'
   const done=api.pipeline.action(action)
   assert.ok(project.atlasJobs[0].startedAt>0)
   api.pipeline.action(action)
   assert.equal(approvals.length,1)
   assert.deepEqual(approvals[0],{task:'atlasGenerate',count:1,price:50})
   await done
   assert.equal(messages.filter(m=>m.action==='submit').length,1)
   assert.ok(project.atlasHistory[0].elapsedMs>=0)
 }
})
test('Studio 照片、视频和 Splat 倒计时选项独立，草稿与精修校验输入数及积分',async t=>{
 globalThis.window={filmStudio:true}
 t.after(()=>delete globalThis.window)
 for(const [key,mode] of [['batchCountdown','photo'],['videoCountdown','video'],['splatCountdown','draft'],['splatCountdown','refine']]){
   const {api,S,project,messages}=fixture(),approvals=[]
   api.approveAction=(...values)=>{approvals.push(values);return 'ticket'}
   api.U.batchCountdown=api.U.videoCountdown=api.U.splatCountdown=false
   api.U[key]=true
   if(mode==='photo')for(const x of [5,7])api.studio.addPose(pose(x))
   if(mode==='video')S.movie=true
   if(mode==='refine')S.reconstruction={mode:'refine'}
   const action=key==='splatCountdown'?'job:goSplat':'job:shoot'
   if(key==='splatCountdown')api.viewbar={available:()=>false}
   if(mode==='refine')api.pipeline.action('job:splat')
   api.pipeline.action(action)
   assert.equal(messages.length,0)
   assert.equal(project.atlasJobs,undefined)
   if(mode==='video'){
     S.withDepth=false
     assert.match(api.pipeline.footer(),/含深度/)
     assert.doesNotMatch(api.pipeline.footer(),/job:showDepth/)
     S.withDepth=true
   }
   api.pipeline.action('job:stopCountdown')
   assert.equal(messages.length,0)
   api.U[key]=false
   const sent=api.pipeline.action(action)
   assert.equal(project.atlasJobs.length,1)
   assert.ok(project.atlasJobs[0].startedAt)
   await sent
   const req=messages.find(m=>m.action==='submit')
   assert.equal(messages.filter(m=>m.action==='submit').length,1)
   if(key==='splatCountdown'){
     assert.deepEqual(approvals.at(-1),['posedImages2Splats',3,mode==='draft'?500:5000])
     assert.equal(req.body.refine,mode==='refine')
   }
   assert.ok(project.atlasHistory[0].elapsedMs>=0)
 }
})
test('已用时间按照提交起点跨分钟与小时显示',async()=>{
 const {formatElapsed}=await bundle("export {formatElapsed} from './atlas-operation.js'")
 assert.deepEqual([-1,0,1000,59999,60000,3599999,3600000,3661000].map(formatElapsed),['00:00','00:00','00:01','00:59','01:00','59:59','01:00:00','01:01:01'])
})

test('换景和局部同步使用同一后台计时，失败、完成及跨场景保持独立',async t=>{
 globalThis.window={filmStudio:true}
 t.after(()=>delete globalThis.window)
 const {api,project,S}=fixture(),clock=api.jobClock
 const a=clock.begin('换景同步','01、02'),b=clock.begin('局部同步','03')
 t.after(()=>{clock.end(a);clock.end(b)})
 a.startedAt-=61000
 b.startedAt-=3000
 assert.match(clock.badge(a),/01:01/)
 assert.match(clock.badge(b),/00:03/)
 assert.equal(clock.current().length,2)
 api.pipeline.jobs()
 assert.ok(api.body.includes(a.id)&&api.body.includes(b.id))
 clock.end(a,'失败')
 const elapsed=a.elapsedMs
 assert.equal(clock.current().length,1)
 assert.equal(project.atlasHistory[0].elapsedMs,elapsed)
 assert.equal(project.atlasHistory[0].state,'失败')
 clock.end(a)
 assert.equal(project.atlasHistory.length,1)
 assert.match(clock.badge(a),/用时/)
 api.S={id:'other'}
 assert.equal(clock.current().length,0)
 api.S=S
 clock.end(b)
 assert.equal(clock.direct().length,0)
 assert.equal(project.atlasHistory.length,2)
 assert.equal(a.elapsedMs,elapsed)
})

function depthFixture(t){
 const f=fixture(),{api}=f
 globalThis.window={filmStudio:true}
 t.after(()=>{api.jobClock.detach(api.project);delete globalThis.window})
 api.icon=()=>'';api.confirm=(_,__,yes)=>yes()
 api.frameFor=c=>({asset:c.asset,no:c.id,pose:c.pose,_scale:c.scale,d:depth,K:api.asset(c.asset).K||calibration(c.pose).intrinsics})
 f.done=new Promise(resolve=>{api.media.depthChanged=j=>{if(j.candidate||j.error||!api.project.atlasJobs.includes(j))resolve(j)}})
 return f
}
test('重新生成深度只提交原标定的一个目标，按顺序带入旧深度和参考，不更换原片，重开后确认',async t=>{
 const {api,project,S,store,messages,done}=depthFixture(t)
 const approvals=[],c=S.cams[0],a=api.asset(c.asset)
 api.approveAction=(...args)=>approvals.push(args)
 Object.assign(S,{format:2,geo:true,styleID:'style',enhanced:'当前增强稿',enhance:true,locked:true})
 Object.assign(c,{locked:true,scale:2})
 a.K={...calibration(c.pose).intrinsics,cx:603.25,fy:1111};a.confidence=rgb
 S.cams[2].enabled=false
 const original=structuredClone(S)
 assert.equal(api.pipeline.depthCost(),50)
 assert.equal(api.pipeline.depthIssue('1',['3']),'')
 const job=api.pipeline.startDepth('1',['1','3','3'])
 assert.ok(job.startedAt);assert.equal(api.pipeline.depthJob('1'),job)
 assert.equal(api.pipeline.startDepth('1',['2']),null)
 assert.equal(await done,job);assert.equal(job.error,'')
 assert.deepEqual(approvals,[['atlasGenerate',1,50]])
 const {body,task,files}=messages[0]
 assert.equal(task,'atlasGenerate')
 assert.equal(body.prompt,'当前增强稿');assert.equal(body.enhancePrompt,false);assert.equal(body.returnDepth,true)
 const [target,ref]=body.contextFrames
 assert.equal(body.contextFrames.length,2);assert.equal(ref.camera.extrinsics.position[0],2)
 assert.deepEqual(body.targetCameras,[target.camera]);assert.deepEqual(target.camera.intrinsics,a.K)
 assert.equal(files[target.imageAsset.assetId].bytes,rgb)
 assert.deepEqual(Object.keys(target.depth),['depthAsset'])
 assert.equal(decodeZ(files[target.depth.depthAsset.assetId].bytes,a.K)[0],7)
 assert.deepEqual(messages.filter(m=>m.action==='output').map(m=>m.asset),['z0','confidence'])
 assert.equal(messages.at(-1).action,'release')
 assert.equal(decodeZ(job.candidate.exr,a.K)[0],1.75)
 assert.equal(job.candidate.confidence,rgb);assert.match(job.candidate.depthURL,/^data:image\/png/)
 assert.equal(job.candidate.url,undefined)
 assert.deepEqual(S,original);assert.equal(store.size,3);assert.ok(job.elapsedMs>=0)
 const {projects}=await archiveFactory(),archive=projects(api)
 const saved=await archive.pack({product:'Film Scene · 交互原型',version:2,project,photos:[]})
 const reopened=(await archive.decode(saved)).project
 project.atlasJobs=reopened.atlasJobs
 const [pending]=project.atlasJobs
 assert.deepEqual(pending.candidate,job.candidate)
 api.pipeline=createPipeline(api);api.pipeline.resume();api.pipeline.jobs()
 assert.match(api.body,/对比深度/);assert.doesNotMatch(api.body,/继续原任务/)
 api.media.reviewDepth=j=>assert.equal(j,pending)
 await api.pipeline.action('job:depthReview:'+job.id)
 await api.pipeline.action('job:retry:'+job.id)
 assert.equal(messages.filter(m=>m.action==='submit').length,1)
 assert.equal(api.pipeline.finishDepth(job,true),false)
 assert.equal(api.pipeline.finishDepth(pending,true),true)
 assert.equal(project.atlasJobs.length,0);assert.equal(project.atlasHistory[0].state,'已应用')
})
test('深度拒绝同中心、无效深度和混合尺寸，提交前换工程不发请求',async t=>{
 const {api,S,messages,done}=depthFixture(t)
 S.cams[1].pose={...S.cams[0].pose,yaw:65}
 assert.match(api.pipeline.depthIssue('1',['2']),/位置不同/)
 assert.equal(api.pipeline.startDepth('1',[]),null)
 const a=api.asset(S.cams[2].asset)
 a.K={...calibration(S.cams[2].pose).intrinsics,width:720,height:1280}
 assert.match(api.pipeline.depthIssue('1',['3']),/有效深度/)
 a.K=calibration(S.cams[2].pose).intrinsics
 const j=api.pipeline.startDepth('1',['3'])
 api.project={...api.project}
 assert.equal(await done,j);assert.match(j.error,/已关闭/)
 assert.equal(messages.length,0)
})
test('深度断线保留原任务，跨场景下载后可以从后台放弃失效候选',async t=>{
 const {api,S,project,messages,done,store}=depthFixture(t),native=api.atlas
 api.atlas=(m,s)=>m.asset==='z0'?Promise.reject(Error('断线')):native(m,s)
 const j=api.pipeline.startDepth('1',['2'])
 assert.equal(await done,j);assert.match(j.error,/断线/);assert.equal(j.operation,'operation')
 const [saved]=project.atlasJobs=structuredClone(project.atlasJobs)
 api.pipeline=createPipeline(api);api.pipeline.resume()
 api.atlas=native;api.S=project.scenes.other={id:'other',cams:[]}
 S.cams[0].asset=null
 await api.pipeline.action('job:retry:'+j.id)
 assert.ok(saved.candidate);assert.equal(store.size,3);assert.equal(S.cams[0].asset,null)
 assert.equal(api.pipeline.depthJob('1'),undefined)
 assert.equal(api.pipeline.finishDepth(saved,true),false)
 assert.equal(messages.filter(m=>m.action==='submit').length,1)
 delete project.scenes.s
 await api.pipeline.action('job:depthDiscard:'+j.id)
 assert.equal(project.atlasJobs.length,0);assert.equal(project.atlasHistory[0].state,'已放弃')
})
test('深度任务拒绝错误相机，取消后保留原片及历史',async t=>{
 const {api,S,done,project,messages,store}=depthFixture(t),native=api.atlas
 const original=structuredClone(S)
 api.atlas=async(m,s)=>{
   const reply=await native(m,s)
   if(reply.response)reply.response.frames[0].camera=calibration(pose(7))
   return reply
 }
 const j=api.pipeline.startDepth('1',['2'])
 assert.equal(await done,j);assert.match(j.error,/目标不符/)
 assert.equal(messages.some(m=>m.action==='output'),false)
 api.atlas=(m,s)=>m.action==='wait'?{id:m.operation,done:true,error:{message:'已取消 Atlas 任务。'}}:native(m,s)
 await api.pipeline.action('job:retry:'+j.id)
 assert.equal(j.terminal,true);assert.equal(api.pipeline.depthJob('1'),undefined)
 await api.pipeline.action('job:dismiss:'+j.id)
 assert.equal(project.atlasJobs.length,0);assert.deepEqual(S,original);assert.equal(store.size,3)
})

test('Atlas 边界按首个目标比较，报价、审批和提交统一用大于 1e-6 的平移',async t=>{
 globalThis.window={filmStudio:true}
 t.after(()=>delete globalThis.window)
 for(const geo of [true,false])for(const dx of [1e-6,1.01e-6,5e-5]){
   const {api,S,messages,project}=fixture(),approvals=[]
   S.geo=geo;api.U.batchCountdown=false
   api.approveAction=(...args)=>approvals.push(args)
   if(geo){
     // Distant context cameras must not enable Chisel depth.
     api.studio.addPose(pose(0));api.studio.addPose(pose(dx))
   }else{
     api.physical=()=>pose(0)
     api.capture=()=>canvas()
     for(const c of S.cams)c.pose=pose(dx)
   }
   const depth=dx>1e-6,n=geo?2:1,total=geo?(depth?60:48):(depth?50:40)
   const quote=api.pipeline.summary()
   assert.equal(quote.returnDepth,depth);assert.equal(quote.estimate,total)
   await api.pipeline.action('job:shoot')
   assert.deepEqual(approvals,[[geo?'atlasChisel':'atlasGenerate',n,total]])
   assert.equal(messages[0].body.returnDepth,depth)
   assert.equal(project.atlasHistory[0].estimate,total)
 }
})
test('本地预演保留 1e-4 边界、多张 Generate 以及白模逐对判断，实际费用为零',()=>{
 for(const [geo,xs,ref,summaryDepth,previewDepth] of [
   [false,[0],1e-4,false,false],[false,[0],1.01e-4,true,true],
   [false,[0,0],0,true,true],[true,[0,1e-4],5,false,false],
   [true,[0,1.01e-4],5,true,true],[true,[0,-8e-5,8e-5],5,false,true]
 ]){
   const {api,S,messages}=fixture()
   delete api.atlas;S.geo=geo
   for(const c of S.cams)c.pose=pose(ref)
   for(const x of xs)api.studio.addPose(pose(x))
   assert.equal(api.pipeline.summary().returnDepth,summaryDepth)
   api.pipeline.prepare('photo')
   assert.equal(api.dialogKind,'prepare')
   assert.ok(api.body.includes(' · '+(previewDepth?'RGBD':'RGB')+'</span>'))
   assert.match(api.body,/本次实际费用<b>0 积分/)
   assert.deepEqual(messages,[])
 }
})
test('视频深度取自开关，同中心仍校验平移，关闭深度后仅报 RGB 费用',()=>{
 for(const geo of [true,false]){
   const {api,S,messages,notice}=fixture()
   S.geo=geo;S.movie=true
   for(const c of S.cams)c.pose=pose(0)
   api.motion.sample=(_,t)=>({...pose(0),yaw:t*10,lens:35+t})
   api.pipeline.prepare('video')
   assert.match(notice.at(-1),/平移/)
   assert.equal(api.dialogKind,undefined)
   S.withDepth=false
   api.pipeline.prepare('video')
   assert.equal(api.dialogKind,'prepare')
   assert.match(api.body,/仅彩色/)
   assert.match(api.body,/56 积分/)
   assert.deepEqual(messages,[])
 }
})
test('本地增强预演保留当前原文与可编辑示例，未调用 Atlas',()=>{
 const {api,S,messages}=fixture()
 delete api.atlas
 api.pipeline.action('job:compose')
 assert.equal(api.dialogKind,'compose')
 assert.match(api.body,/<textarea id="draftText"[^>]*>雨后 /)
 assert.equal(S.prompt,'雨后')
 assert.deepEqual(messages,[])
})
test('Studio 拍摄报价跟随提交的目标和参考，纯旋转、变焦不算平移',async t=>{
 globalThis.window={filmStudio:true}
 t.after(()=>delete globalThis.window)
 for(const [geo,xs,depthExpected,total] of [
   [true,[],false,40],[true,[1],false,40],[true,[1,1],false,48],
   [true,[1,1.002],true,60],[false,[1,1],true,60],[false,[1],true,50],
   [false,[1,1],false,48],[false,[],false,40]
 ]){
   const {api,S,messages,project}=fixture(),approvals=[]
   api.icon=()=>'';S.geo=geo;api.U.batchCountdown=false
   api.approveAction=(...args)=>approvals.push(args)
   if(!geo&&!depthExpected)for(const c of S.cams)c.pose=pose(xs[0]??5)
   for(const [i,x] of xs.entries())api.studio.addPose({...pose(x),yaw:i*55,lens:35+i*5})
   const footer=api.pipeline.footer(),n=xs.length||1
   assert.ok(footer.includes((geo?'Chisel':'Generate')+' · '+n+' 张 · '+(depthExpected?'RGBD':'RGB')))
   assert.ok(footer.includes(total+' 积分'))
   assert.equal(footer.includes('本次不生成空间深度'),!depthExpected)
   await api.pipeline.action('job:shoot')
   if(geo&&n===1){
     assert.equal(api.dialogKind,'confirmRGB')
     assert.equal(approvals.length,0)
     await api.pipeline.action('job:confirmRGB')
   }
   const [{task,body}]=messages
   assert.equal(task,geo?'atlasChisel':'atlasGenerate')
   assert.deepEqual(approvals,[[task,n,total]])
   assert.equal(body.returnDepth,depthExpected)
   assert.equal((body.targetFrames||body.targetCameras).length,n)
   assert.equal(project.atlasHistory[0].estimate,total)
 }
})
test('重拍整组选中照片，剔除目标旧参考，保留 RGBD 历史',async t=>{
 const {api,S,messages}=depthFixture(t)
 api.U.batchCountdown=false
 for(const c of S.cams.slice(0,2)){c.selected=true;c.pose={...pose(2),yaw:20*Number(c.id)}}
 api.studio.addPose(pose(15))
 for(const geo of [false,true]){
   S.geo=geo
   const q=api.pipeline.reshootQuote('1')
   assert.equal(q.label,(geo?'Chisel':'Generate')+' · 2 张 · RGB · 48 积分')
   assert.match(q.warning,/新版本将失去空间深度/)
 }
 S.geo=false
 await api.pipeline.action('job:reshoot:1')
 const {body}=messages[0]
 assert.equal(body.contextFrames.length,1)
 assert.equal(body.targetCameras.length,2)
 assert.equal(body.returnDepth,false)
 for(const c of S.cams.slice(0,2)){
   assert.equal(c.history.length,2)
   assert.equal(api.asset(c.history[0]).exr,exr)
   assert.equal(api.asset(c.asset).exr,undefined)
 }
 assert.equal(S.cams.at(-1).asset,null)
})
test('无深度照片仅发送本张 RGB，按 2 积分估深并保留标定和原版本',async t=>{
 const {api,project,S,messages,done}=depthFixture(t)
 const c=S.cams[0],old=api.asset(c.asset),native=api.atlas,approvals=[]
 delete old.exr
 old.K={...calibration(c.pose).intrinsics,cx:612}
 const prior=structuredClone(c)
 api.approveAction=(...args)=>approvals.push(args)
 api.atlas=(m,s)=>m.action==='wait'?{id:m.operation,done:true,response:{frames:[{
   camera:calibration(pose(999)),depth:{depthAsset:{assetId:'z0'},confidenceAsset:{assetId:'confidence'}}}]}}:native(m,s)
 assert.equal(api.pipeline.depthCost(c.id),2)
 assert.equal(api.pipeline.depthIssue(c.id), '')
 const job=api.pipeline.startDepth(c.id)
 assert.equal(await done,job)
 assert.equal(job.error,'')
 assert.deepEqual(approvals,[['images2PosedRGBD',1,2]])
 const {body,files,task}=messages[0]
 assert.equal(task,'images2PosedRGBD')
 assert.deepEqual(body,{frames:[{imageAsset:{assetId:'asset_0'}}],targetResolution:[1280,720],canonicalizeToFirstFrame:false})
 assert.deepEqual(files,{asset_0:{bytes:rgb}})
 const next=api.asset(c.asset)
 assert.deepEqual(c.history,[old.id,next.id]);assert.notEqual(next.id,old.id)
 assert.deepEqual(c.pose,prior.pose);assert.deepEqual(next.K,old.K)
 assert.equal(next.url,old.url);assert.equal(old.exr,undefined)
 assert.equal(next.exr,exr);assert.equal(next.confidence,rgb)
 assert.equal(project.atlasHistory[0].estimate,2)
 assert.equal(api.pipeline.depthCost(c.id),50)
 assert.equal(project.atlasJobs.length,0)
})

test('Studio 单张 Chisel 当前、待拍、重拍须先确认，取消和重复点击不产生额外任务',async t=>{
 globalThis.window={filmStudio:true}
 t.after(()=>delete globalThis.window)
 for(const mode of ['current','staged','reshoot','reshootRGB']){
   const {api,S,project,messages,saves}=fixture(),pipe=api.pipeline,approvals=[]
   S.geo=true
   if(mode==='staged')api.studio.addPose(pose(4))
   if(mode==='reshootRGB')delete api.asset(S.cams[0].asset).exr
   api.approveAction=(...args)=>approvals.push(args)
   const action=mode.startsWith('reshoot')?'job:reshoot:1':'job:shoot'
   for(const cancel of [true,false]){
     pipe.action(action);pipe.action(action)
     assert.equal(api.dialogKind,'confirmRGB')
     assert.equal(api.title,mode==='reshoot'?'新版本将失去空间深度':'本次拍摄不生成空间深度')
     assert.equal(api.body,'Chisel · 1 张 · RGB · 40 积分')
     assert.match(api.buttons,/取消.*仍然拍摄/)
     assert.equal(approvals.length+saves.length+messages.length,0)
     assert.deepEqual(pipe.pendingShots(),[])
     assert.ok(S.cams.every(c=>!pipe.phase(c)))
     assert.equal(project.atlasJobs?.length||0,0)
     if(cancel){api.closeDialog();pipe.action('job:confirmRGB');continue}
     const complete=pipe.action('job:confirmRGB')
     pipe.action('job:confirmRGB')
     assert.equal(pipe.pendingShots().length,mode==='current'?1:0)
     assert.equal(project.atlasJobs.length,1)
     await complete
   }
   assert.deepEqual(approvals,[['atlasChisel',1,40]])
   assert.equal(messages.filter(m=>m.action==='submit').length,1)
   assert.equal(messages[0].body.returnDepth,false)
   assert.equal(project.atlasHistory.length,1)
 }
})
test('Studio 单张 Chisel 确认后拒绝已变化的对象、机位、数量、参考和渲染设置',t=>{
 globalThis.window={filmStudio:true}
 t.after(()=>delete globalThis.window)
 for(const change of ['scene','project','pose','asset','identity','lock','selection','reference','layer','prompt','model','staged','current']){
   const {api,S,messages,project,saves}=fixture(),pipe=api.pipeline
   S.geo=true
   api.approveAction=()=>assert.fail('target changed')
   if(change==='staged')api.studio.addPose(pose(4))
   pipe.action(['current','staged'].includes(change)?'job:shoot':'job:reshoot:1')
   assert.equal(api.dialogKind,'confirmRGB')
   const [c,b]=S.cams
   switch(change){
    case 'scene':api.S={...S};break
    case 'project':api.project={...project};break
    case 'pose':c.pose.x++;break
    case 'asset':c.asset=b.asset;break
    case 'identity':c.identity='other';break
    case 'lock':c.locked=true;break
    case 'selection':c.selected=b.selected=true;break
    case 'reference':b.enabled=false;break
    case 'layer':S.geo=false;break
    case 'prompt':S.prompt='changed';break
    case 'model':S.models=[{id:'added'}];break
    case 'staged':api.studio.addPose(pose(7));break
    case 'current':api.physical=()=>pose(10);break
   }
   pipe.action('job:confirmRGB')
   assert.equal(api.dialogKind,'')
   assert.equal(messages.length+saves.length,0)
   assert.equal(project.atlasJobs?.length||0,0)
   assert.equal(pipe.pendingShots().length,0)
 }
})

test('重开跨场景视频仅接回已提交的操作，切场景与重复回调不会重复回填',async()=>{
 const {api,S,path,project,messages,shoot,store}=fixture(),native=api.atlas
 S.movie=true
 api.atlas=(m,s)=>m.action==='wait'?Promise.reject(Error('网络中断')):native(m,s)
 await shoot('video')
 const [j]=project.atlasJobs=structuredClone(project.atlasJobs)
 delete j.startedAt
 project.atlasJobs.push(...[
   {operation:undefined},{terminal:true},{candidate:{}},{state:'待选择',error:''},
   {scene:'gone'},{project:'gone'},{operation:j.operation},{operation:'bad/id'}
 ].map((override,i)=>({...j,id:'job-ignore-'+i,operation:'ignore'+i,...override})))
 const count=store.size
 api.pipeline=createPipeline(api)
 api.S=project.scenes.other={id:'other',cams:[],paths:[]}
 api.atlas=native
 await Promise.all([api.pipeline.reconnect(),api.pipeline.reconnect()])
 api.pipeline.resume()
 assert.equal(api.S.id,'other')
 assert.equal(api.S.takes,undefined)
 assert.equal(path.takes.length,1)
 assert.equal(store.size,count+1)
 assert.equal(project.atlasHistory.length,1)
 assert.equal(project.atlasJobs.length,8)
 assert.equal(messages.filter(m=>m.action==='submit').length,1)
 assert.equal(messages.filter(m=>m.action==='wait').length,1)
 assert.equal(messages.filter(m=>m.action==='release').length,1)
})
test('重开遇到原回执校验失败，仍可手动继续，移除后立即保存',async()=>{
 const {api,project,shoot,messages,saves}=fixture(),native=api.atlas
 let waits=0
 api.atlas=(m,s)=>{
   if(m.action==='wait'){waits++;throw Error('原回执校验失败')}
   return native(m,s)
 }
 await shoot('photo','1')
 const [j]=project.atlasJobs
 api.pipeline=createPipeline(api)
 await api.pipeline.reconnect()
 assert.match(j.error,/原回执/)
 await api.pipeline.reconnect()
 assert.equal(waits,2)
 await api.pipeline.action('job:retry:'+j.id)
 assert.equal(waits,3)
 api.confirm=(title,detail,yes)=>yes()
 await api.pipeline.action('job:dismiss:'+j.id)
 assert.deepEqual(saves.at(-1).atlasJobs,[])
 api.pipeline=createPipeline(api)
 await api.pipeline.reconnect()
 assert.equal(waits,3)
 assert.equal(messages.filter(m=>m.action==='submit').length,1)
})
test('自动接续回填后保存失败，重开仅保存，不再取回或应用同一帧',async()=>{
 const {api,S,project,shoot,messages}=fixture(),native=api.atlas
 api.atlas=(m,s)=>m.action==='wait'?Promise.reject(Error('中断')):native(m,s)
 await shoot('photo','1')
 api.atlas=native
 api.persistAtlas=async()=>false
 api.pipeline=createPipeline(api)
 await api.pipeline.reconnect()
 assert.equal(S.cams[0].history.length,2)
 assert.equal(project.atlasJobs[0].applied,true)
 assert.equal(messages.some(m=>m.action==='release'),false)
 api.pipeline=createPipeline(api)
 api.persistAtlas=async()=>true
 await api.pipeline.reconnect()
 assert.equal(project.atlasJobs.length,0)
 assert.equal(project.atlasHistory.length,1)
 assert.equal(S.cams[0].history.length,2)
 assert.equal(messages.filter(m=>m.action==='wait').length,1)
 assert.equal(messages.filter(m=>m.action==='release').length,1)
})

function captionFixture(){
 const env=fixture(),{api,S}=env,native=api.atlas
 Object.assign(S,{enhance:true,enhanced:'',prompt:'',original:'',useEnhanced:false})
 api.remember=noop
 api.pipeline=createPipeline(api)
 api.assets=()=>[...env.store.values()]
 api.atlas=async(m,scope)=>{
   const reply=await native(m,scope)
   if(m.action==='wait'){
     reply.response.promptUsed=env.description
     reply.response.enhancedPrompt=env.explicit
     await env.onWait?.()
   }
   return reply
 }
 env.description='\n  清晨，窗边的 <木桌> & “窗帘”\n'.padEnd(3182,'光')+'\n  '
 return env
}
test('空原文拍摄同批两张，保留 3185 字符增强原文，一次回填，后续不再请求增强',async()=>{
 const env=captionFixture(),{api,S,shoot,description,messages,saves}=env
 api.studio.addPose(pose(4));api.studio.addPose(pose(5))
 const edits=[]
 api.changes.record=(label,prior,after)=>edits.push([prior.enhanced,after.enhanced])
 await shoot()
 assert.equal(messages[0].body.prompt,'');assert.equal(messages[0].body.enhancePrompt,true)
 assert.equal(description.length,3185)
 assert.equal(S.prompt,'');assert.equal(S.original,'');assert.equal(S.useEnhanced,true)
 assert.equal(S.enhanced,description)
 assert.deepEqual(edits,[['',description]])
 for(const c of S.cams.slice(-2)){
   const a=api.asset(c.asset)
   assert.equal(a.prompt,'');assert.equal(a.enhanced,description);assert.equal(a.promptUsed,description)
 }
 assert.equal(saves.at(-1).scenes.s.enhanced,description)
 env.description='已复用时返回的另一个文本'
 await shoot('photo','1')
 const requests=messages.filter(m=>m.action==='submit')
 assert.deepEqual(requests.map(m=>m.task),['atlasGenerate','atlasGenerate'])
 assert.equal(requests[1].body.prompt,description)
 assert.equal(requests[1].body.enhancePrompt,false)
 assert.equal(S.enhanced,description)
})
test('增强关闭、空结果、原样回显、已有稿关闭复用、用户编辑或调整设置时不自动覆盖',async()=>{
 for(const mode of ['disabled','blank','echo','off','edit','toggle','editBack','manual','failed']){
   const env=captionFixture(),{api,S,shoot}=env
   S.prompt='原文'
   if(mode==='disabled')S.enhance=false
   if(mode==='blank')env.description=' \n\t'
   if(mode==='echo')env.description='原文'
   if(mode==='off')S.enhanced='原有描述'
   env.onWait=()=>{
     if(mode==='edit')S.prompt='用户新原文'
     if(mode==='manual')S.enhanced='用户写入'
     if(mode==='toggle')api.pipeline.action('job:option:enhance')
     if(mode==='editBack'){
       for(const value of ['中间稿','原文'])api.pipeline.input({dataset:{input:'job:text',promptTab:'original'},value},{type:'input'})
       api.pipeline.commitText()
     }
     if(mode==='failed')throw Error('网络错误')
   }
   await shoot('photo','1')
   if(mode!=='failed')assert.equal(env.project.atlasJobs.length,0,mode)
   assert.equal(S.enhanced,mode==='off'?'原有描述':mode==='manual'?'用户写入':'',mode)
   assert.equal(S.useEnhanced,false,mode)
   assert.equal(S.prompt,mode==='edit'?'用户新原文':'原文',mode)
   assert.equal(S.enhance,!['disabled','toggle'].includes(mode),mode)
 }
})
test('恢复示例词可独立撤销，保留刚编辑的增强稿、原文、种子和复用设置',()=>{
 const {api,project,S,messages}=captionFixture()
 Object.assign(S,{original:'示例词',prompt:'原文',enhanced:'旧稿',useEnhanced:true,locked:true,next:S.cams.length+1})
 api.changes=createHistory(()=>project)
 api.remember=label=>api.changes.remember(label,S)
 api.pipeline=createPipeline(api)
 api.pipeline.input({dataset:{input:'job:text',promptTab:'enhanced'},value:'  手改稿  '},{type:'input'})
 const edited=structuredClone(S)
 api.pipeline.action('job:restorePrompt')
 assert.equal(S.prompt,S.original)
 assert.equal(S.enhanced,'')
 const undo=api.changes.step(true,S)
 assert.deepEqual(undo.data,edited)
 assert.equal(api.changes.step(true,undo.data).data.enhanced,'旧稿')
 assert.deepEqual(messages,[])
})
test('拍摄等待期间恢复示例词，即使和提交原文相同也保留手动选择',async()=>{
 const env=captionFixture(),{api,S,shoot}=env
 S.prompt=S.original='示例词'
 env.onWait=()=>{
   S.prompt='临时修改'
   api.pipeline.action('job:restorePrompt')
 }
 await shoot('photo','1')
 assert.equal(S.prompt,S.original)
 assert.equal(S.enhanced,'')
 assert.equal(api.asset(S.cams[0].asset).enhanced,env.description)
})
test('并发逆序返回，先完成的增强描述生效，各照片保留各自的实际稿',async()=>{
 const env=captionFixture(),{api,S,shoot}=env
 let started,release
 const waiting=new Promise(resolve=>{started=resolve})
 env.description='慢任务'
 env.onWait=()=>new Promise(resolve=>{release=resolve;started()})
 const slow=shoot('photo','1')
 await waiting
 env.description='先完成的任务';env.onWait=null
 await shoot('photo','2')
 release();await slow
 assert.equal(S.enhanced,'先完成的任务')
 assert.equal(api.asset(S.cams[0].asset).enhanced,'慢任务')
 assert.equal(api.asset(S.cams[1].asset).enhanced,'先完成的任务')
})
test('切换渲染版本后只回填发起任务的旧版本，切回可以直接复用',async()=>{
 const env=captionFixture(),{api,S,shoot,description}=env
 env.onWait=()=>versionControl(api,{action:'newIteration'})
 await shoot('photo','1')
 assert.notEqual(S.iterationID,'iteration-1')
 assert.equal(S.enhanced,'')
 assert.equal(S.useEnhanced,false)
 assert.equal(S.iterations[0].settings.enhanced,description)
 await versionControl(api,{action:'selectIteration',id:'iteration-1'})
 assert.equal(S.enhanced,description)
 assert.equal(S.useEnhanced,true)
})
test('跨场景恢复下载，增强描述写回原场景，当前场景保持自己的原文与增强稿',async()=>{
 const env=captionFixture(),{api,S,project,shoot,messages,description}=env
 S.prompt='首帧构图'
 env.onWait=()=>{throw Error('中断')}
 await shoot('photo','1')
 assert.equal(S.enhanced,'')
 const other=api.S=project.scenes.other={id:'other',cams:[],prompt:'另一场景',enhanced:'保留稿',useEnhanced:false}
 env.onWait=null
 api.pipeline=createPipeline(api)
 await api.pipeline.reconnect()
 assert.equal(S.enhanced,description)
 assert.equal(S.prompt,'首帧构图')
 assert.equal(api.S,other)
 assert.equal(other.enhanced,'保留稿')
 assert.equal(other.useEnhanced,false)
 assert.equal(messages.filter(m=>m.action==='submit').length,1)
})

test('显式 enhancedPrompt 补齐增强稿，照片仍保留原始 promptUsed',async()=>{
 const env=captionFixture(),{api,S,shoot}=env
 env.explicit='  补充描述\n';env.description=''
 await shoot('photo','1')
 const photo=api.asset(S.cams[0].asset)
 assert.equal(S.enhanced,env.explicit)
 assert.equal(photo.enhanced,env.explicit)
 assert.equal(photo.promptUsed,'')
})
