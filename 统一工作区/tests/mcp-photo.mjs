// Run with FS_DEPS and PLAYWRIGHT_MODULE as in the other workspace tests.
// STUDIO_FIXTURE can point to a read-only four-camera living-room snapshot.
import assert from 'node:assert/strict'
import {resolve,dirname} from 'node:path'
import {fileURLToPath} from 'node:url'
import {createRequire} from 'node:module'
import {modelPlugin} from '../work/modelRuntime.mjs'
import {mappedCore,mappedMain} from '../work/three-shared.mjs'
import {reviewBlockout,onSceneRead} from '../../Viewfinder/MCP/blockout-review.mjs'
import {alignmentSources} from '../../Viewfinder/MCP/alignment-preview.mjs'
const require=createRequire(import.meta.url),work=resolve(dirname(fileURLToPath(import.meta.url)),'../work')
const web=resolve(work,'../../Viewfinder/Web')
const engine=require(resolve(process.env.FS_DEPS||resolve(work,'..'),'node_modules/esbuild'))
const playwright=require(process.env.PLAYWRIGHT_MODULE||'playwright')
const source=await engine.build({stdin:{resolveDir:work,contents:`
 import {Stage} from './space.js'
 import {viewOptions} from './white.js'
 import {reviewGeometry,mcpModel} from './mcpModel.js'
 import createModel from './model.js'
 import {mcpPhoto,blockoutState} from './mcpPhoto.js'
 import {makeStore,fromBytes,encodeZ,base64} from './resources.js'
 import {unzipSync} from '@film/vendor/libs/fflate.module.js'
 import {bytes} from './core.js'
 import * as T from '@film/vendor/three.module.js'
 globalThis.boot=async zip=>{
   const db=makeStore([],[]),stage=new Stage([],()=>{})
   const pose={x:0,y:0,z:5,yaw:0,pitch:0,roll:0,lens:36,depth:5}
   const cams=['01','02','03','04'].map(id=>({id,name:id,enabled:id!=='02',asset:'a'+id,identity:'c'+id,scale:1,pose:{...pose}}))
   let S={id:'scene',last:'04',cams,paths:[],models:[],selection:{type:'free'}}
   if(zip){
     const data=unzipSync(bytes(zip)),m=JSON.parse(new TextDecoder().decode(data['manifest.json']))
     S=m.project.scenes[m.project.current]
     for(const a of m.photos){
       if(a.url)a.url=fromBytes(data[a.url.slice(9)],'image/'+a.ext)
       if(a.depthURL)a.depthURL=fromBytes(data[a.depthURL.slice(9)],'image/png')
       db.add(a)
     }
   }else{
     const K={width:160,height:90,cx:81,cy:46,fx:152,fy:160}
     const canvas=document.createElement('canvas')
     canvas.width=160;canvas.height=90
     const d=new Float32Array(160*90)
     for(let y=12;y<80;y++)d.fill(4,160*y+50,160*y+110)
     d[0]=0
     for(const c of cams)db.add({id:c.asset,url:canvas.toDataURL(),pose:{...pose},K,exr:base64(encodeZ(d,160,90))})
   }
   const c=S.cams.find(c=>c.id==='04')
   const root=new T.Group(),box=new T.Mesh(new T.BoxGeometry(2,2,2))
   box.userData.id='box'
   const f=db.frameFor(c)
   box.quaternion.fromArray(f.c.extrinsics.quaternion)
   box.position.set(0,0,-5).applyQuaternion(box.quaternion).add(new T.Vector3(...f.c.extrinsics.position))
   root.add(box)
   S.models=[{id:'room',name:'Room',kind:'group'},{id:'box',kind:'shape',name:'Box',parentId:'room'}]
   S.ground=false
   const api={stage,S,project:{id:'project'},U:{...viewOptions(),layer:'geo'},model:{group:()=>root,hasMesh:()=>true},
     nowCam:()=>({...pose}),physical:()=>c.pose,asset:db.get,frameFor:db.frameFor,eye:()=>c,cam:id=>S.cams.find(c=>c.id===id),
     capture:(...a)=>stage.capture(...a)}
   stage.api=api
   stage.ready=true
   api.cov=()=>0
   api.draw=()=>{
     stage.gl.setRenderTarget(null)
     stage.renderScene(stage.viewCamera,[],stage.canvas.width,stage.canvas.height,false,'geo',S,'rgb',false)
   }
   if(!zip){
     S.models=[]
     api.project.scenes={scene:S}
     api.remember=()=>{}
     api.refreshScene=()=>{}
     api.model=createModel(api)
     const edit=(...operations)=>mcpModel(api,'edit_film_scene_chisel',{operations,blockoutReady:true})
     const built=await edit({action:'createGroup',name:'Room',ref:'room'},
       {action:'addPrimitive',shape:'box',parentID:'@room',position:[0,0,0],size:[2,2,2],name:'Box',ref:'box'})
     globalThis.editBox=z=>edit({action:'updateNode',id:built.refs.box,position:[0,0,z]})
     api.confirm=(_,__,fn)=>{globalThis.approve=fn}
   }
   globalThis.request=(name,args)=>mcpPhoto(api,name,args,reviewGeometry)
   globalThis.api=api
   globalThis.state=()=>blockoutState(api)
   return {gpu:!!stage.gl,width:f.K.width,height:f.K.height,flags:S.cams.map(c=>c.enabled),id:c.asset}
 }`},write:false,bundle:true,format:'iife',loader:{'.wasm':'binary','.cube':'text'},plugins:[modelPlugin,{name:'shared-three',setup(b){
 b.onLoad({filter:/three\.(core|module)-[a-zA-Z0-9_-]+\.js$/},a=>({contents:a.path.includes('three.core-')?mappedCore:mappedMain,loader:'js'}))
 }}],alias:{'@film':web,'@trial':web,'three':resolve(web,'vendor/three.module.js')},logLevel:'silent'})
const browser=await playwright[process.env.BROWSER||'chromium'].launch({headless:true,args:process.env.BROWSER==='webkit'?[]:['--enable-unsafe-swiftshader']})
try{
 const page=await browser.newPage()
 await page.route(/^https?:/,r=>r.abort())
 const errors=[]
 page.on('pageerror',e=>errors.push(e.message))
 page.on('console',m=>{if(m.type()==='error')errors.push(m.text().slice(0,1200))})
 await page.route('https://studio.test/',r=>r.fulfill({contentType:'text/html',body:'<div id="view"><canvas id="world"></canvas><canvas id="plan"></canvas></div>'}))
 await page.goto('https://studio.test/')
 await page.addScriptTag({content:source.outputFiles[0].text})
 let fixture
 if(process.env.STUDIO_FIXTURE){
   const {DatabaseSync}=await import('node:sqlite')
   const db=new DatabaseSync(process.env.STUDIO_FIXTURE,{readOnly:true})
   fixture=Buffer.concat(db.prepare("select bytes from assets where path='unified/workspace-v1.zip' order by part").all().map(r=>r.bytes)).toString('base64')
   db.close()
 }
 const boot=await page.evaluate(zip=>boot(zip),fixture)
 assert.ok(boot.gpu)
 assert.deepEqual(boot.flags,[true,false,true,true])
 const desktop=(name,args)=>page.evaluate(([name,args])=>request(name,args),[name,args])
 const prepare=opts=>desktop('prepare_film_scene_blockout',{mode:'photo',samples:[[boot.width/2,boot.height/2]],...opts})
 const plan=await prepare({})
 assert.equal(plan.ready,true)
 assert.equal(plan.estimatedCredits,0)
 assert.deepEqual(plan.references.map(r=>r.cameraID),['01','03'])
 assert.equal(plan.cameraID,'04')
 assert.equal(plan.depthStats.totalPixels,boot.width*boot.height)
 if(!fixture)assert.equal(plan.samples[0].z,4)
 console.log('primary',plan.cameraID,plan.samples[0].z,'auxiliary',plan.references.map(r=>[r.cameraID,r.samples[0].z]))
 const cached=await prepare({assetID:boot.id})
 assert.equal(cached.referenceID,plan.referenceID)
 await prepare({cameraID:'01'})
 assert.equal((await prepare({referenceID:plan.referenceID})).cameraID,'04')
 await assert.rejects(prepare({cameraID:'02',assetID:boot.id}))
 await assert.rejects(prepare({confirmPaid:true}))
 const sources=await desktop('get_film_scene_alignment_sources',{frameNumbers:[4,1]})
 assert.deepEqual(sources.frames.map(f=>f.cameraID),['04','01'])
 const reply=await alignmentSources({revision:'1',frameNumbers:[4,1]},desktop,new AbortController().signal)
 assert.equal(reply.content.filter(c=>c.type==='image').length,2)
 const probe=await desktop('capture_film_scene_camera_layers',{cameraID:'04'})
 const resized=await desktop('capture_film_scene_camera_layers',{cameraID:'04',iterationID:boot.id,width:192,height:144})
 assert.equal(resized.geometry.intrinsics.width,192)
 assert.equal(resized.geometry.intrinsics.height,144)
 assert.equal(Buffer.from(resized.referenceData,'base64').readUInt32BE(20),144)
 const z=Buffer.from(probe.depthF32,'base64').readFloatLE((boot.width/2+boot.width*boot.height/2)*4)
 assert.ok(Math.abs(z-4)<.1,'model Z '+z)
 const review=(action,opts={})=>reviewBlockout({revision:'1',action,...opts},desktop,undefined,true)
 await review('source')
 await assert.rejects(review('plan',{regions:[{label:'far',group:'Room',box:[0,0,5000,5000]}]}))
 await review('plan',{regions:[{label:'mass',group:'Room',box:[boot.width/2-4,boot.height/2-4,8,8]}]})
 const region={label:'mass',group:'Room',box:[boot.width/2-4,boot.height/2-4,8,8],relations:[]}
 const attempt=reviewID=>review('accept',{reviewID,note:'Compared mass.',matched:['mass']})
 const incomplete=(await review('check')).structuredContent
 assert.equal(incomplete.gate.complete,false)
 await assert.rejects(attempt(incomplete.reviewID),/INCOMPLETE_CHECK/)
 await review('source')
 await review('plan',{regions:[region]})
 const scene={projectID:'project',sessionID:await page.evaluate(()=>api.S.id),revision:'1',blockout:await page.evaluate(()=>state()),
   nodes:[{id:'room',kind:'group',name:'Room'},{id:'box',name:'Box',kind:'shape',parentID:'room'}]}
 const automatic=await onSceneRead(scene,{},desktop,undefined,true)
 assert.equal(automatic?.length,1,scene.layoutReview?.error)
 const report=scene.layoutReview
 assert.equal(report.regions[0].groupPixels,64)
 await assert.rejects(review('accept',{reviewID:report.reviewID,note:'Missing explanations.'}))
 if(!fixture){
   assert.ok(report.gate.passed,JSON.stringify(report.gate.issues))
   assert.deepEqual(report.gate.views.map(v=>v.cameraID),['04','01','03'])
   await assert.rejects(desktop('blockout_visual_review',{action:'accept',revision:'2',reviewID:report.reviewID,note:'{}'}),/STALE_REVISION/)
   await assert.rejects(attempt('fake'),/STALE_REVISION/)
   await assert.rejects(review('accept',{reviewID:report.reviewID,note:'ok',matched:['mass'],gate:{passed:true}}))
   await attempt(report.reviewID)
   assert.equal((await page.evaluate(()=>state())).visualReview.stage,'accepted')
   await page.evaluate(()=>editBox(1))
   assert.equal((await page.evaluate(()=>state())).visualReview.stage,'coarse')
   const visual=(await review('check')).structuredContent
   assert.ok(visual.gate.issues.some(v=>v.code==='visual'))
   const decision={reviewID:visual.reviewID,note:'checked',exceptions:[{label:'mass',reason:'fixture'}]}
   await assert.rejects(review('accept',decision),/UNRESOLVED_CHECK/)
   await assert.rejects(desktop('blockout_visual_review',{action:'accept',revision:'1',...decision,note:JSON.stringify({...decision,gate:{passed:true}})}),/UNRESOLVED_CHECK/)
   const explicit={...decision,userChoice:{issueIDs:visual.gate.issues.map(v=>v.issueID),reason:'保留试件偏移'}}
   await assert.rejects(review('accept',explicit),/USER_CONFIRMATION_REQUIRED/)
   await page.evaluate(()=>approve())
   await review('accept',explicit)
   await page.evaluate(()=>editBox(0))
   await page.evaluate(()=>{api.S.cams[0].pose.x=3})
   const side=(await review('check')).structuredContent
   assert.ok(side.gate.issues.some(v=>v.cameraID==='01'))
   assert.ok(!side.gate.issues.some(v=>v.cameraID==='04'))
   await assert.rejects(attempt(side.reviewID),/UNRESOLVED_CHECK/)
   await page.evaluate(()=>{api.S.cams[0].pose.x=0})
   const good=(await review('check')).structuredContent
   await assert.rejects(attempt(side.reviewID),/STALE_REVISION/)
   await attempt(good.reviewID)
 }
 for(const opts of [{view:'sheet',orthographic:true},{view:'reference'},{view:'front',xray:true},{section:{axis:'x',fraction:.5}}]){
   const result=await desktop('capture',opts)
   assert.ok(result.png.startsWith('iVBORw0KGgo'))
 }
 assert.equal((await desktop('check_view',{})).inFrame.of,1)
 for(const name of ['capture_film_scene_chisel','capture_film_scene_view']){
   const live=await desktop(name,{})
   assert.equal(Buffer.from(live.png,'base64').readUInt32BE(16),live.width)
 }
 assert.deepEqual(await page.evaluate(()=>api.nowCam()),plan.observer)
 await page.evaluate(()=>{api.eye().scale=2})
 assert.equal((await page.evaluate(()=>state())).ready,false)
 await assert.rejects(prepare({referenceID:plan.referenceID}))
 const scaled=await prepare({asset:'raw'})
 assert.equal(scaled.samples[0].z,plan.samples[0].z*2)
 assert.equal(Buffer.from(scaled.assetData,'base64').length,boot.width*boot.height*4)
 assert.deepEqual(await page.evaluate(()=>api.S.cams.map(c=>c.enabled)),boot.flags)
 await page.evaluate(()=>{delete api.asset(api.eye().asset).exr})
 const quote=await prepare({})
 assert.equal(quote.submitted,false)
 assert.equal(quote.estimatedCredits,2)
 assert.equal(quote.ready,false)
 await assert.rejects(desktop('prepare_film_scene_blockout',{mode:'text'}))
 assert.equal((await desktop('prepare_film_scene_blockout',{mode:'text',confirmModeChange:true})).ready,true)
 assert.deepEqual(errors,[])
 console.log('PASS calibrated source/plan/check/accept, ID and Z, alignment, scaled EXR, stale versions, capture')
}finally{await browser.close()}
