import {test} from 'node:test'
import {testStudioEntry} from './studio-entry.mjs'
import {resolve} from 'node:path'
import {hostPlugin} from '../host/seams.mjs'
import assert from 'node:assert/strict'

// No host, API key or HTTP requests. Reuse local RGBD bytes as operation outputs.
export function testAtlasInput({integrated,frames,decodeZ,window,$,image,build,work,web}){
 function fixture(){
   const env=integrated(),{api,dlg}=env,calls=[],writes=[]
   dlg.open=false
   api.persistAtlas=async p=>{writes.push([p.id,p.files.length]);return true}
   api.atlas=async(message,scope)=>{
     calls.push({message,scope})
     const {action,operation,asset}=message
     if(action==='submit')return {id:'op1',done:false}
     if(action==='wait'){
       const request=calls.findLast(r=>r.message.action==='submit').message
       if(request.task==='atlasComposePrompt')return {id:operation,done:true,response:{enhancedPrompt:'石阶尽头有一座木亭。'}}
       const n=request.body.numSamples??request.body.frames?.length??1
       const rows=Array.from({length:n},(_,i)=>({
         imageAsset:{assetId:'rgb'+i},camera:request.body.targetCameras?.[0]||frames[i].c,
         depth:{depthAsset:{assetId:'depth'+i}}
       }))
       return {id:operation,done:true,response:{frames:rows}}
     }
     if(action==='output')return {bytes:asset.startsWith('rgb')?frames[+asset.at(-1)].day:frames[+asset.at(-1)].exr}
     if(action==='release')return {}
     throw Error(action)
   }
   return {...env,calls,writes}
 }
 function damagedCache(api,...assets){
   const native=api.atlas,invalidations=[],bad=new Set(assets)
   const z=Buffer.from(frames[0].exr,'base64')
   // Preserve a valid EXR container but change the single channel from Y to Z.
   const y=z.indexOf(Buffer.from('Y\0'))
   assert.ok(y>0&&y<100)
   z[y]='Z'.charCodeAt(0)
   api.atlas=async(m,s)=>{
     if(m.action==='invalidateOutput'){
       invalidations.push(m)
       if(m.operation==='op1'&&m.checkpoint==='checkpoint-'+m.asset)bad.delete(m.asset)
       return {}
     }
     const reply=await native(m,s)
     if(m.action==='output'){
       reply.checkpoint='checkpoint-'+m.asset
       if(bad.has(m.asset))reply.bytes=m.asset.startsWith('depth')?z.toString('base64'):'iVBORw0KGgo='
     }
     return reply
   }
   return ()=>assert.deepEqual(invalidations.map(m=>m.asset).sort(),assets.slice().sort())
 }
 test('Atlas 定位只淘汰坏 RGB 与单 Z 通道深度，恢复后整批放置，不再付费',async()=>{
   const {api,calls}=fixture(),n=api.S.cams.length
   const check=damagedCache(api,'rgb0','depth1')
   api.files.place([api.asset('day-04'),api.asset('day-02')])
   await api.files.action('pr:estimate')
   check()
   assert.equal(api.S.cams.length,n)
   const [job]=api.project.inputTasks
   assert.ok(job.error&&job.operation==='op1')
   assert.ok(!calls.some(c=>c.message.action==='release'))
   await api.files.action('pr:inputResume:'+job.id)
   check()
   assert.equal(api.S.cams.length,n+2)
   assert.equal(calls.filter(c=>c.message.action==='submit').length,1)
   assert.equal(calls.at(-1).message.action,'release')
 })
 test('Atlas 文字候选损坏的 PNG 只淘汰本项，原任务继续',async()=>{
   const {api,calls}=fixture(),check=damagedCache(api,'rgb1')
   await api.startAtlasText({prompt:'雨',aspect:'16:9',count:2})
   check()
   const [job]=api.project.inputTasks
   assert.ok(job.error&&!job.photos)
   await api.files.action('pr:inputResume:'+job.id)
   check()
   assert.equal(job.photos.length,2)
   assert.equal(calls.filter(c=>c.message.action==='submit').length,1)
 })
 test('Atlas 文字候选入库，选一张裁切，按工作网格定位后加入机位',async()=>{
   const {api,calls,notices,m}=fixture()
   api.pipeline.action('job:textStart')
   $('#concept').value='水面倒影'
   $('[data-input="job:count"]').value='2'
   await api.pipeline.action('job:saveText')
   assert.equal(api.dialogKind,'concepts',notices.join(','))
   assert.deepEqual(calls[0].message.body,{prompt:'水面倒影',aspectRatio:'16:9',numSamples:2})
   const j=api.project.inputTasks[0]
   assert.equal(j.photos.length,2)
   assert.equal(api.asset(j.photos[0]).pose,undefined)
   await api.files.action('pr:inputPick:'+j.id+':1')
   assert.equal(api.dialogKind,'ma-crop')
   await m.action('ma:crop:done')
   assert.equal(api.dialogKind,'place')
   const previous=api.S.cams.length
   await api.files.action('pr:estimate')
   const {message:req}=calls.find(c=>c.message.task==='images2PosedRGBD')
   assert.deepEqual(req.body.targetResolution,[1280,720])
   assert.equal(req.body.frames.length,1)
   assert.equal(Object.keys(req.files).length,1)
   assert.equal(api.S.cams.length,previous+1,notices.join(','))
   const added=api.S.cams.at(-1)
   assert.deepEqual(added.history,[added.asset]);assert.equal(api.frameFor(added).d.length,1280*720)
   assert.equal(api.project.inputTasks.length,0)
 })
 test('Atlas 联合定位只用本批，单帧下载中断后恢复原任务并整批放置',async()=>{
   const {api,calls,notices}=fixture(),native=api.atlas
   const start=api.project.files.length,n=api.S.cams.length
   api.atlas=(m,s)=>{if(m.asset==='depth1')throw Error('中断');return native(m,s)}
   api.files.place([api.asset('day-04'),api.asset('day-02')])
   await api.files.action('pr:estimate')
   assert.equal(api.S.cams.length,n);assert.equal(api.project.files.length,start)
   assert.equal(calls[0].message.files.asset_0.bytes,frames[3].day)
   assert.equal(calls[0].message.files.asset_1.bytes,frames[1].day)
   const job=api.project.inputTasks[0]
   assert.match(job.error,/中断/);assert.equal(job.operation,'op1')
   assert.ok(!calls.some(c=>c.message.action==='release'))
   api.atlas=native
   await api.files.action('pr:inputResume:'+job.id)
   assert.equal(calls.filter(c=>c.message.action==='submit').length,1)
   assert.equal(api.S.cams.length,n+2,notices.join(','))
   assert.equal(api.S.cams.at(-2).batch,api.S.cams.at(-1).batch)
   assert.equal(calls.at(-1).message.action,'release')
   api.changes.finish()
   assert.equal(api.changes.step(true,api.S).data.cams.length,n)
 })
 test('Atlas 定位中断后，原生项目归档解包并重建任务，继续原操作且不重复提交',async()=>{
   const bundle=await build({entryPoints:[resolve(work,'projects.js')],bundle:true,format:'cjs',write:false,
     plugins:[hostPlugin],alias:{'@film':web,'three':resolve(web,'vendor/three.module.js')},
     loader:{'.cube':'text','.wasm':'binary'},logLevel:'silent'})
   const module={exports:{}}
   new Function('module','exports',bundle.outputFiles[0].text)(module,module.exports)
   const hostFiles=module.exports.default
   const {api,calls}=fixture(),native=api.atlas
   api.files=hostFiles(api)
   // Keep only a single visible source to exercise the native built-in → portable asset seam.
   api.S.cams=[api.S.cams[0]];api.S.last='01';api.project.files=['day-01']
   api.project.scenes={day:api.S}
   let checkpoint
   api.persistAtlas=async p=>{checkpoint=await api.files.pack(api.files.snapshot(p));return true}
   api.atlas=(m,s)=>{if(m.action==='wait')throw Error('中断');return native(m,s)}
   api.files.place([api.asset('day-01')])
   await api.files.action('pr:estimate')
   const {api:restored,store,notices}=fixture()
   restored.files=hostFiles(restored)
   const {project,photos}=await restored.files.decode(checkpoint)
   restored.projects=new Map([[project.id,project]])
   restored.selectProject(project)
   for(const asset of photos)store.add(asset)
   restored.atlas=native
   assert.equal(restored.inputTaskCount(),1)
   restored.pipeline.jobs()
   await restored.files.action($('[data-a^="pr:inputResume:"]').dataset.a)
   assert.equal(restored.inputTaskCount(),0,notices.join(','))
   assert.equal(restored.S.cams.length,2)
   assert.equal(calls.filter(c=>c.message.action==='submit').length,1)
   assert.equal(calls.at(-1).message.action,'release')
   assert.equal(calls.at(-1).scope.project,project)
 })
 test('重开自动接续原场景定位，不切场景或打开界面，不自动处理选片和未提交任务',async()=>{
   const {api,calls}=fixture(),native=api.atlas
   const origin=api.S,n=origin.cams.length,view=origin.last
   api.atlas=(m,s)=>{if(m.action==='wait')throw Error('中断');return native(m,s)}
   api.files.place([api.asset('day-04'),api.asset('day-02')])
   await api.files.action('pr:estimate')
   api.closeDialog()
   const jobs=api.project.inputTasks=structuredClone(api.project.inputTasks)
   jobs.push({...jobs[0],id:'input-choice',operation:'other',photos:['day-01']},
     {...jobs[0],id:'input-unknown',operation:null})
   api.switchScene('night')
   const before=structuredClone(api.S)
   api.atlas=native
   await Promise.all([api.pipeline.reconnect(),api.pipeline.reconnect()])
   assert.equal(api.dialogKind,'')
   assert.deepEqual(api.S,before)
   assert.equal(origin.cams.length,n+2)
   assert.equal(origin.last,view)
   assert.equal(api.project.inputTasks.length,2)
   assert.equal(calls.filter(c=>c.message.action==='submit').length,1)
   assert.equal(calls.filter(c=>c.message.action==='wait').length,1)
   assert.equal(calls.at(-1).message.action,'release')
 })
 test('重开自动下载文字候选后保留待选，不自动裁切、定位或发起后续请求',async()=>{
   const {api,calls}=fixture(),native=api.atlas
   api.atlas=(m,s)=>{if(m.action==='wait')throw Error('中断');return native(m,s)}
   await api.startAtlasText({prompt:'雨',aspect:'16:9',count:2})
   api.atlas=native
   await api.pipeline.reconnect()
   assert.equal(api.dialogKind,'')
   assert.equal(api.project.inputTasks[0].photos.length,2)
   assert.equal(calls.filter(c=>c.message.action==='submit').length,1)
   assert.equal(calls.at(-1).message.action,'release')
 })
 test('文字生图保存成功后回执释放中断，重开保留候选且只重试清理',async()=>{
   const {api,calls}=fixture(),native=api.atlas
   let saved
   api.persistAtlas=async p=>{saved=structuredClone(p.atlasReleases);return true}
   api.atlas=(m,s)=>{if(m.action==='release')throw Error('bridge lost');return native(m,s)}
   await api.startAtlasText({prompt:'雨',aspect:'16:9',count:2})
   const count=calls.length
   assert.deepEqual(saved,[{scene:api.S.id,operation:'op1'}])
   api.atlas=native
   await api.pipeline.reconnect()
   assert.deepEqual(calls.slice(count).map(c=>c.message.action),['release'])
   assert.equal(api.project.atlasReleases,undefined)
   assert.equal(api.project.inputTasks[0].photos.length,2)
   assert.equal(api.project.atlasHistory.length,1)
 })
 test('重开已入库但保存中断的候选只继续保存，保留选片，不重复下载',async()=>{
   const {api,calls}=fixture()
   api.persistAtlas=async()=>false
   await api.startAtlasText({prompt:'雨',aspect:'16:9',count:2})
   api.closeDialog()
   const [job]=api.project.inputTasks
   assert.equal(job.applied,true)
   const count=calls.length
   api.persistAtlas=async()=>true
   await api.pipeline.reconnect()
   assert.equal(job.applied,undefined)
   assert.equal(api.dialogKind,'')
   assert.equal(job.photos.length,2)
   assert.equal(api.project.atlasHistory.length,1)
   assert.deepEqual(calls.slice(count).map(c=>c.message.action),['release'])
 })
 test('Atlas 缺少标定时整批留待恢复，重复操作不再创建付费任务',async()=>{
   const {api,calls}=fixture(),native=api.atlas,n=api.S.cams.length
   api.atlas=async(m,s)=>{
     const reply=await native(m,s)
     if(m.action==='wait')delete reply.response.frames[1].camera
     return reply
   }
   const batch=[api.asset('day-04'),api.asset('day-02')]
   api.files.place(batch);await api.files.action('pr:estimate')
   assert.equal(api.S.cams.length,n)
   assert.equal(api.project.inputTasks.length,1)
   assert.match(api.project.inputTasks[0].error,/相机标定/)
   api.atlas=native
   api.files.place(batch);await api.files.action('pr:estimate')
   assert.equal(api.S.cams.length,n+2)
   assert.equal(calls.filter(c=>c.message.action==='submit').length,1)
 })
 test('Atlas 提交后切工程，保留原工程选片，保存失败不释放回执',async()=>{
   const {api,calls}=fixture(),native=api.atlas,first=api.project
   api.persistAtlas=async()=>false
   const p={id:'B',files:[],current:'other',scenes:{other:{id:'other',cams:[]}}}
   api.projects.set(p.id,p)
   api.atlas=(m,s)=>{if(m.action==='wait')api.selectProject(p);return native(m,s)}
   await api.startAtlasText({prompt:'雨',aspect:'4:3',count:1})
   assert.equal(api.project,p);assert.equal(p.files.length,0)
   assert.equal(api.asset(first.inputTasks[0].photos[0]).scene,'day')
   assert.ok(calls.every(c=>c.scope.project===first&&c.scope.scene===first.scenes.day))
   assert.equal(calls.some(c=>c.message.action==='release'),false)
   const j=first.inputTasks[0]
   assert.ok(j.applied)
   api.persistAtlas=async p=>p===first
   await api.files.action('pr:inputResume:'+j.id)
   assert.equal(calls.at(-1).message.action,'release')
   assert.equal(calls.filter(c=>c.message.action==='submit').length,1)
   assert.equal(first.atlasHistory.length,1)
   assert.equal(first.atlasHistory[0].estimate,40)
 })
 test('Atlas 取消原生确认后清理任务，不请求下载或更改原机位',async()=>{
   const {api}=fixture(),n=api.project.files.length
   api.atlas=async m=>{assert.equal(m.action,'submit');throw Error('已取消本次生成。')}
   await api.startAtlasText({prompt:'云',aspect:'16:9',count:1})
   assert.equal(api.project.inputTasks.length,0)
   assert.equal(api.project.files.length,n)
   assert.equal(api.project.atlasHistory,undefined)
 })
 for(const retry of [false,true])test(retry?'Atlas 局部替换的坏深度与图片按原任务恢复，完成后继续选片':'Atlas 局部替换校验机位，深度只补选区，确认采用前不覆盖原片',async()=>{
   const {api,m,action,calls,notices,dlg}=fixture()
   const main=api.cam('05'),original=main.asset
   main.scale=2;api.cam('02').scale=.5
   const before=api.frameFor(main).d.slice()
   m.init();m.edit(main.id)
   for(const act of ['kind:shape','full','regionShrink','allRefs'])await action(act)
   const input=$('#ma-photoFile'),file=new File([Buffer.from(frames[0].day,'base64')],'changed.jpg',{type:'image/jpeg'})
   Object.defineProperty(input,'files',{value:[file]});input.dispatchEvent(new window.Event('change',{bubbles:true}))
   for(let n=0;n<100&&!dlg.querySelector('[data-a="ma:ed:discardFile"]');n++)await new Promise(resolve=>setTimeout(resolve,10))
   await action('confirm');await action('atlas')
   assert.equal(calls.length,0)
   assert.match(notices.at(-1),/辅助机位/)
   await action('back')
   const prompt=$('[data-input="ma:ed:prompt"]')
   prompt.value='保留木亭';m.input(prompt,{type:'input'})
   await action('compose')
   const compose=calls[0].message
   assert.equal(compose.task,'atlasComposePrompt')
   assert.deepEqual(compose.body,{frames:[{imageAsset:{assetId:'asset_0'}}],prompt:'保留木亭'})
   assert.equal(Object.keys(compose.files).length,1);assert.ok(compose.files.asset_0.bytes.startsWith('iVBOR'))
   assert.equal($('[data-input="ma:ed:prompt"]').value,'石阶尽头有一座木亭。')
   assert.equal(api.project.atlasHistory[0].estimate,20)
   assert.equal(api.S.cams[4].asset,original)
   assert.equal(api.project.inputTasks.length,0)
   calls.length=0
   const select=$('[data-input="ma:ed:reference"]');select.value='02';m.input(select,{type:'change'})
   const check=retry&&damagedCache(api,'depth0','rgb0')
   await action('refSet');await action('confirm');await action('atlas')
   if(retry){
     check()
     const [job]=api.project.inputTasks
     assert.ok(job.error&&job.operation==='op1')
     assert.equal(main.asset,original)
     assert.equal(m.pendingReviews().length,0)
     await api.files.action('pr:inputResume:'+job.id)
     check()
     await m.resumeReview(m.pendingReviews()[0])
   }
   assert.equal(calls.filter(c=>c.message.action==='submit').length,1)
   assert.equal(calls[0]?.message.task,'atlasGenerate',notices.join(','))
   const {body,files}=calls[0].message
   assert.equal(body.prompt,'石阶尽头有一座木亭。')
   assert.deepEqual(body.targetCameras,[body.contextFrames[1].camera])
   const k=body.targetCameras[0].intrinsics
   const [a,c]=body.contextFrames.map(f=>decodeZ(files[f.depth.depthAsset.assetId].bytes,k))
   assert.deepEqual(a,api.frameFor(api.cam('02')).d)
   assert.equal(c[1280*360+640],0);assert.equal(c[0],before[0])
   assert.equal(main.asset,original)
   assert.equal(m.pendingReviews().length,1,notices.join(','))
   const candidate=api.asset(main.history.at(-1))
   assert.equal(candidate.operation,'op1')
   const after=await image(candidate),prior=await image(api.asset(original))
   assert.deepEqual(after.pixels.slice(0,4),prior.pixels.slice(0,4))
   await action('finish')
   assert.equal(main.asset,candidate.id,notices.join(','))
   assert.equal(main.scale,2)
   const z=api.frameFor(main).d
   assert.equal(z[0],before[0]);assert.equal(z[1280*360+640],frames[0].d[1280*360+640])
   assert.equal(m.pendingReviews().length,0)
 })
 testStudioEntry({fixture,frames,window,$,build,work,web})
}
