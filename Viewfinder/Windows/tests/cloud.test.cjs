'use strict'
const test=require('node:test')
const assert=require('node:assert/strict')
const {randomUUID}=require('node:crypto')
const os=require('node:os')
const fs=require('node:fs/promises')
const path=require('node:path')
const {PNG}=require('pngjs')
const {createCloud,validateSite,testAtlas}=require('../src/cloud.cjs')
const {request,parse}=require('../src/cloud-protocol.cjs')
const {linearDepth,verifyDepth}=require('../src/cloud-media.cjs')
const {describe}=require('../src/cloud-outputs.cjs')

const json=value=>Response.json(value)
const png=PNG.sync.write({width:2,height:1,data:Buffer.from([0,0,0,255,255,255,255,255])},{colorType:0})
const bytes=png.toString('base64')
const data=value=>Buffer.from(JSON.stringify(value))
const camera=(x=0)=>({intrinsics:{width:1280,height:720,fx:640,fy:640,cx:640,cy:360},extrinsics:{position:[x,0,0],quaternion:[0,0,0,1],coordinateSystem:'rub'}})
const ref={assetId:'asset_0'}
const files={asset_0:{bytes}}
const pose={task:'images2PosedRGBD',files,body:{targetResolution:[1280,720],canonicalizeToFirstFrame:false,frames:[{imageAsset:ref}]}}
const image={task:'atlasTextToImage',files:{},body:{numSamples:1,prompt:'山水',aspectRatio:'16:9'}}
const scope={projectID:'project-a',projectName:'工程',sceneID:'scene-b',sceneName:'场景'}
const click={op:'approve',project:'window',...scope,task:pose.task,count:1,credits:2}
const submit=(m,approval)=>({action:'submit',...m,approval,requestId:randomUUID()})
const size=buf=>PNG.sync.read(buf)
const site={wire:'uploads',name:'私有站点',model:'my-model',revision:'v1',endpoint:'https://example.invalid/go',
  uploadEndpoint:'https://example.invalid/upload',pollEndpoint:'https://example.invalid/check',key:'mock-secret'}
const seedClick={op:'approveSeedream',phase:'B',revision:'v1',resolution:'2K',fresh:1,cameras:['1']}
const packet={phase:'B',revision:'v1',prompt:'冬季',resolution:'2K',jobs:[{camera:'1',refs:['a','b','c'],width:1280,height:720}],inputs:{a:bytes,b:bytes,c:bytes}}
async function setup(t,options={}) {
  const directory=await fs.mkdtemp(path.join(os.tmpdir(),'studio-cloud-test-'))
  const workspace=path.join(directory,'工程.filmscene')
  await fs.writeFile(workspace,'mock')
  const ctx={workspace,document:'window',project:'window',current:()=>true,activation:true}
  let cloud
  const restart=()=>{
    cloud?.reset()
    cloud=createCloud({directory,atlasKey:()=>site.key,seedreamSite:()=>site,confirm:()=>false,
      imageSize:size,fetch:()=>{throw Error('unexpected call')},...options})
  }
  restart()
  t.after(async()=>{cloud.reset();await fs.rm(directory,{recursive:true,force:true})})
  return {directory,restart,ctx,history:()=>cloud.history(),call:(args,overrides={})=>cloud.handle(args,{...ctx,...overrides}),
    atlas:(m,overrides={})=>cloud.handle({op:'atlas'},{...ctx,bytes:data({...scope,...m}),...overrides}),
    seed:(body,overrides={})=>cloud.handle({op:'seedreamGenerate'},{...ctx,bytes:data(body),...overrides})}
}

test('six native schemas, prices, view budget, int64 serialization',()=>{
  const check=m=>request(parse(data(submit(m))))
  const rgbd={camera:camera(),imageAsset:ref,depth:{depthAsset:{assetId:'asset_1'}}}
  const depthFiles={...files,asset_1:{bytes:Buffer.from([118,47,49,1]).toString('base64')}}
  const render={task:'atlasGenerate',files:depthFiles,body:{contextFrames:[rgbd],targetCameras:[camera(1),camera(2)],returnDepth:true}}
  const splat={task:'posedImages2Splats',files:depthFiles,body:{posedFrames:[rgbd,rgbd],refine:true}}
  const chisel={task:'atlasChisel',files:{},body:{prompt:'庭院',targetFrames:[{camera:camera()}],modelParameters:{seed:1}}}
  const caption={task:'atlasComposePrompt',files,body:{frames:[{imageAsset:ref}]}}
  assert.deepEqual([pose,image,caption,render,splat,chisel].map(x=>check(x).price.total),[2,40,20,60,5000,40])
  const str=data(submit(chisel)).toString().replace('"seed":1','"seed":9223372036854775807')
  assert.match(request(parse(Buffer.from(str))).body(new Map()),/"seed":9223372036854775807/)
  assert.throws(()=>parse(Buffer.from(str.replace('5807','5808'))))
  assert.throws(()=>check({...render,body:{...render.body,targetCameras:[camera()]}}),/平移/)
  assert.throws(()=>check({...render,body:{...render.body,contextFrames:Array(128).fill(rgbd)}}),/预算/)
  assert.throws(()=>check({...chisel,body:{...chisel.body,targetFrames:Array(129).fill({camera:camera()})}}),/128/)
  assert.throws(()=>check({...chisel,body:{...chisel.body,targetFrames:[{...rgbd,maskAsset:ref}]},files:depthFiles}),/灰度/)
  assert.throws(()=>check({...pose,files:depthFiles}),/额外/)
  assert.throws(()=>check({...pose,body:{...pose.body,url:'bogus'}}))
})

test('one trusted click matches exact cost, scope and request only',async t=>{
  const calls=[],prompts=[]
  const h=await setup(t,{confirm:r=>{prompts.push(r);return false},fetch:(url,init)=>{
    calls.push(url)
    if (url.endsWith('/assets')) return json({id:'asset_remote'})
    assert.equal(JSON.parse(init.body).frames[0].imageAsset.assetId,'asset_remote')
    return json({id:'op1',done:false})
  }})
  assert.equal(await h.call(click,{activation:false}),null)
  assert.equal(await h.call({...click,project:'other'}),null)
  for (const patch of [{credits:1},{count:2},{sceneID:'another'},{task:'atlasGenerate'}]) {
    await assert.rejects(h.atlas(submit(pose,await h.call({...click,...patch}))),/已取消/)
  }
  assert.equal(calls.length,0)
  assert.equal(prompts.length,4)
  const ticket=await h.call(click)
  const body=submit(pose,ticket)
  assert.equal((await h.atlas(body)).id,'op1')
  await assert.rejects(h.atlas(body),/处理中|处理/)
  await assert.rejects(h.atlas({...submit(pose,ticket),sceneID:'s'}),/已取消/)
  assert.equal(calls.length,2)
  assert.equal((await h.history())[0].state,'submitted')
  assert.equal(JSON.stringify(await h.history()).includes('asset_remote'),false)
})

test('asset validation is shared, concurrent paid submissions remain independent',async t=>{
  let uploads=0,posts=0,lookups=0
  const h=await setup(t,{confirm:()=>true,fetch:async (url,init)=>{
    if (url.endsWith('/assets')) {
      uploads++
      await new Promise(resolve=>setTimeout(resolve,25))
      return json({id:'remote_'+uploads})
    }
    if (url.includes('assets:batchGet')) {
      lookups++
      return json({assets:[{id:'remote_1',state:lookups===1?'READY':'DELETED'}]})
    }
    assert.match(init.body,/remote_/)
    return json({id:'op_'+(++posts),done:false})
  }})
  const a=submit(pose),b={...submit(pose),sceneID:'b'}
  const [ra,rb]=await Promise.all([h.atlas(a),h.atlas(b)])
  assert.equal(uploads,1)
  assert.equal(posts,2)
  assert.deepEqual(ra.assetCache,rb.assetCache)
  h.restart()
  const msg={...submit(pose),sceneID:'c',assetCache:ra.assetCache}
  assert.deepEqual((await h.atlas(msg)).assetCache,{})
  assert.equal(uploads,1)
  const repaired=await h.atlas({...msg,requestId:randomUUID(),sceneID:'d'})
  assert.equal(lookups,2)
  assert.equal(uploads,2)
  assert.match(Object.values(repaired.assetCache)[0],/^remote_2\./)
})

test('ambiguous submission requires recovery consent, original id and original body',async t=>{
  const sent=[]
  let allow=false
  const h=await setup(t,{confirm:r=>r.title.includes('恢复')?allow:true,fetch:async (url,init)=>{
    sent.push([init.headers['Idempotency-Key'],init.body])
    if (sent.length===1) throw Error(site.key)
    return json({id:'recovered',done:false})
  }})
  const first=submit(image)
  await assert.rejects(h.atlas(first),/网络请求中断/)
  assert.equal((await h.history())[0].state,'uncertain')
  h.restart()
  await assert.rejects(h.atlas(submit(image)),/取消恢复/)
  assert.equal(sent.length,1)
  allow=true
  assert.equal((await h.atlas(submit(image))).id,'recovered')
  assert.deepEqual(sent[0],sent[1])
  assert.equal(sent[1][0],first.requestId.toUpperCase())
  h.restart()
  assert.equal((await h.atlas(submit(image))).id,'recovered')
  assert.equal(sent.length,2)
  assert.equal((await h.history()).length,1)
  const file=path.join(h.directory,'Atlas-v1','receipts',sent[1][0]+'.json')
  const record=JSON.parse(await fs.readFile(file))
  record.row.operation='tampered'
  await fs.writeFile(file,data(record))
  await assert.rejects(h.atlas({action:'wait',operation:'tampered'}),/损坏/)
})

test('wait, download, signed checkpoint, restart, invalidation, durable release',async t=>{
  let paid=0,downloads=0,apiKey=site.key
  const operation='operation'
  const h=await setup(t,{atlasKey:()=>apiKey,confirm:()=>true,fetch:(url,init)=>{
    if (url.startsWith('https://cdn.invalid/')) {
      assert.equal(init.headers,undefined)
      downloads++
      if (url.endsWith('expired')) return new Response(null,{status:403})
      return new Response(png)
    }
    assert.equal(init.headers['WLT-Api-Key'],site.key)
    if (url.endsWith('tasks:atlasTextToImage')) {paid++;return json({id:operation,done:false})}
    if (url.endsWith('createReadUrl')) return json({readUrl:'https://cdn.invalid/fresh'})
    assert.deepEqual(JSON.parse(init.body),{timeoutSecs:30})
    return json({id:operation,done:true,response:{frames:[{imageAsset:{assetId:'img',url:'https://cdn.invalid/expired'}}]}})
  }})
  const call=(action,props)=>h.atlas({operation,action,...props})
  const output=async()=>JSON.parse(await call('output',{asset:'img'}))
  await h.atlas(submit(image))
  await assert.rejects(call('release'),/尚未结束/)
  await assert.rejects(call('wait',{sceneID:'different'}),/原工程/)
  apiKey='another'
  await assert.rejects(call('wait'),/当前 Key/)
  apiKey=site.key
  const op=await call('wait')
  assert.equal(JSON.stringify(op).includes('cdn.invalid'),false)
  await assert.rejects(call('output',{asset:'different'}),/只能下载/)
  await call('prepareOutputs',{assets:['img']})
  const result=await output()
  assert.equal(result.bytes,bytes)
  assert.equal(downloads,2)
  h.restart()
  await call('wait')
  assert.deepEqual(await output(),result)
  await call('invalidateOutput',{asset:'img',checkpoint:'0'.repeat(64)})
  await output()
  assert.equal(downloads,2)
  await call('invalidateOutput',{asset:'img',checkpoint:result.checkpoint})
  await output()
  assert.equal(downloads,4)
  await assert.rejects(h.atlas({...submit(image),savedOperations:[operation]}),/上次结果已保存/)
  await call('release')
  await call('release')
  assert.equal(paid,1)
  assert.equal((await h.history())[0].state,'success')
})

test('cancel waits for final status and strips service diagnostics',async t=>{
  let cancels=0
  const h=await setup(t,{confirm:()=>true,fetch:(url,init)=>{
    if (url.endsWith(':cancel')) {cancels++;assert.equal(JSON.parse(init.body).reason,'Cancelled in Film Scene');return json({})}
    return json(url.endsWith(':wait')?{id:'op',done:true,error:{code:1,message:site.key}}:{id:'op',done:false})
  }})
  await h.atlas(submit(image))
  const op=action=>h.atlas({action,operation:'op'})
  await Promise.all([op('cancel'),op('cancel')])
  assert.equal(cancels,1)
  assert.equal((await h.history())[0].state,'submitted')
  assert.deepEqual((await op('wait')).error,{code:1,message:'已取消 Atlas 任务。'})
  assert.equal((await h.history())[0].state,'failed')
})

test('log depth maps zero to missing, maximum to near and returns linear EXR',async()=>{
  const lens={width:2,height:1}
  const exr=linearDepth(png,{lens,low:2,high:10})
  assert.equal(exr.readFloatLE(exr.length-8),0)
  assert.equal(exr.readFloatLE(exr.length-4),2)
  await verifyDepth(exr,lens)
  await assert.rejects(verifyDepth(exr,{width:5,height:1}),/不匹配/)
  const {result,types}=describe({id:'op',done:true,response:{frames:[{camera:camera(),imageAsset:{assetId:'img'},depth:{logDepthAsset:{assetId:'z',url:'https://cdn.invalid/private'},zMin:1,zMax:9}}]}},{operation:'op',price:{task:'pose',quantity:1}})
  assert.deepEqual(result.response.frames[0].depth,{depthAsset:{assetId:'z'}})
  assert.equal(types.get('z').type,'log')
})


test('connection test is read-only and rejects redirects without leaking credentials',async()=>{
  const message=await testAtlas(site.key,(url,init)=>{
    assert.equal(url,'https://api.atlas.worldlabs.ai/api/v2/assets?pageSize=1')
    assert.equal(init.redirect,'error')
    assert.equal(init.method,undefined)
    return json({})
  })
  assert.match(message,/连接成功/)
  await assert.rejects(testAtlas(site.key,()=>new Response(site.key,{status:402})),/余额不足/)
  await assert.rejects(testAtlas(site.key,()=>{throw Error(site.key)}),/无法连接/)
})

test('Seedream ordered uploads, exact site and one-shot authorization, CDN receives no credentials',async t=>{
  let uploads=0,posts=0,downloads=0
  const h=await setup(t,{fetch:async (url,init)=>{
    assert.equal(init.redirect,'error')
    if (url==='https://cdn.invalid/picture') {
      downloads++
      assert.equal(init.headers,undefined)
      return new Response(png)
    }
    assert.equal(init.headers.Authorization,'Bearer '+site.key)
    if (url===site.uploadEndpoint) {
      assert.equal(init.body.get('file').name,'reference.png')
      return json({data:{url:'https://cdn.invalid/'+(++uploads)}})
    }
    assert.equal(url,site.endpoint)
    posts++
    const body=JSON.parse(init.body)
    assert.deepEqual(body.image_urls,['https://cdn.invalid/1','https://cdn.invalid/2','https://cdn.invalid/3'])
    assert.equal(body.size,'16:9')
    assert.equal(body.resolution,'2k')
    return json({data:[{url:'https://cdn.invalid/picture'}]})
  }})
  assert(!Object.hasOwn(await h.call({op:'seedreamInfo'}),'key'))
  await assert.rejects(h.call(seedClick,{activation:false}),/点击/)
  const invalid={...packet,approval:await h.call(seedClick),revision:'old'}
  await assert.rejects(h.seed(invalid),/选项/)
  assert.equal(uploads,0)
  const body={...packet,approval:await h.call(seedClick)}
  const result=JSON.parse(await h.seed(body))
  assert.deepEqual(result,[{camera:'1',retryable:false,mime:'image/png',bytes}])
  await assert.rejects(h.seed(body),/重新点击/)
  assert.deepEqual([uploads,posts,downloads],[3,1,1])
  assert.throws(()=>validateSite({...site,pollEndpoint:'https://evil.invalid/query'}),/同源/)
  assert.throws(()=>validateSite({...site,endpoint:'http://example.invalid'}),/HTTPS/)
  assert.throws(()=>validateSite({...site,endpoint:'https://example.invalid/go?key=oops'}),/查询参数/)
})

test('Seedream continuation sends only a GET, inline generation uses data URIs and returns partial failure',async t=>{
  const urls=[]
  const h=await setup(t,{seedreamSite:()=>({...site,wire:'inline'}),fetch:(url,init)=>{
    urls.push(url)
    if (url.endsWith('/job_1')) {
      assert.equal(init.method,'GET')
      return json({result:{data:[{b64_json:bytes}]}})
    }
    assert.equal(init.method,'POST')
    const body=JSON.parse(init.body)
    assert.equal(body.image[0],'data:image/png;base64,'+bytes)
    assert.equal(body.size,'2728x1536')
    return json({status:'failed',error:{message:site.key}})
  }})
  const approval=await h.call({...seedClick,cameras:['1','2']})
  const result=JSON.parse(await h.seed({...packet,approval,jobs:[{...packet.jobs[0],resume:'job_1'},{...packet.jobs[0],camera:'2'}]}))
  assert.equal(result[0].bytes,bytes)
  assert(result[1].retryable)
  assert(!JSON.stringify(result).includes(site.key))
  assert.deepEqual(urls,[site.pollEndpoint+'/job_1',site.endpoint])
})

test('edit return is scoped to a live ticket and fixed literal filenames',async t=>{
  let draft
  const h=await setup(t,{openDraft:url=>{draft=url;return true}})
  const call=m=>h.call({op:'editHandoff'},{bytes:data(m)})
  const opened=await call({action:'open',project:'p',scene:'s',identity:'i',meta:{sourceAsset:'photo',sourceSize:[2,1],maskSize:[2,1]},
    rgb:bytes,mask:bytes,preview:bytes})
  const {taskID,folder}=opened
  t.after(()=>fs.rm(folder,{recursive:true,force:true}))
  assert.equal(new URL(draft).protocol,'codex:')
  assert.equal(opened.opened,true)
  const poll=()=>call({taskID,action:'poll'})
  assert.equal((await poll()).ready,false)
  const write=info=>fs.writeFile(path.join(folder,'result.json'),data({taskID,...info}))
  await write({rgb:'../outside.png'})
  await assert.rejects(poll(),/文件名/)
  await write({rgb:'edited.png',prompt:' 改为暖光 '})
  const target=path.join(folder,'edited.png')
  await fs.link(path.join(folder,'original.png'),target)
  await assert.rejects(poll(),/不安全/)
  await fs.unlink(target)
  await fs.writeFile(target,png)
  const returned=JSON.parse(await poll())
  assert.equal(returned.ready,true)
  assert.equal(returned.rgb,bytes)
  assert.equal(returned.prompt,'改为暖光')
  await call({taskID,action:'dismiss'})
  await assert.rejects(poll(),/关闭/)
})

test('native rejection does not retry a paid task, and a 429 read backs off',async t=>{
  let paid=0,waits=0
  const h=await setup(t,{confirm:()=>true,fetch:(url)=>{
    if (url.endsWith(':wait')) {
      if (!waits++) return new Response(null,{status:429,headers:{'retry-after':'0.015'}})
      return json({id:'op',done:true,response:{frames:[{imageAsset:{base64:bytes}}]}})
    }
    if (!paid++) return new Response(null,{status:402})
    return json({id:'op',done:false})
  }})
  await assert.rejects(h.atlas(submit(image)),/余额不足/)
  assert.equal(paid,1)
  assert.equal((await h.history())[0].state,'rejected')
  await h.atlas(submit(image))
  const op=await h.atlas({action:'wait',operation:'op'})
  assert.equal(waits,2)
  const {imageAsset:{assetId}}=op.response.frames[0]
  assert(!JSON.stringify(op).includes(bytes))
  assert.equal(JSON.parse(await h.atlas({action:'output',asset:assetId,operation:'op'})).bytes,bytes)
  assert.equal(paid,2)
})


test('throttle survives restart, and simultaneous output callers share one CDN download',async t=>{
  let waits=0,downloads=0
  const h=await setup(t,{confirm:()=>true,fetch:async url=>{
    if (url.endsWith(':wait')) {
      if (!waits++) return new Response(null,{status:429,headers:{'Retry-After':'30'}})
      return json({id:'op',done:true,response:{frames:[{imageAsset:{assetId:'photo',url:'https://cdn.invalid/a'}}]}})
    }
    if (url.endsWith('/a')) {
      downloads++
      await new Promise(resolve=>setTimeout(resolve,25))
      return new Response(png)
    }
    return json({id:'op',done:false})
  }})
  const call=action=>h.atlas({action,operation:'op',asset:'photo'})
  await h.atlas(submit(image))
  const deadline=path.join(h.directory,'Atlas-v1','retry-after.json')
  const waiting=assert.rejects(call('wait'))
  for (let i=0;i<100 && !await fs.stat(deadline).catch(()=>false);i++) await new Promise(resolve=>setTimeout(resolve,5))
  h.restart()
  await waiting
  assert((await call('downloadStatus')).retryAfter>0)
  await fs.writeFile(deadline,'0')
  h.restart()
  await call('wait')
  const [a,b]=await Promise.all([call('output'),call('output')])
  assert.deepEqual(a,b)
  assert.equal(downloads,1)
  assert.equal(waits,2)
})

test('simultaneous identical submissions share no paid authorization, expired document aborts before charging',async t=>{
  let posts=0,valid=true
  const h=await setup(t,{confirm:()=>true,fetch:async url=>{
    if (url.endsWith('/assets')) {
      valid=false
      return json({id:'asset_uploaded'})
    }
    posts++
    return json({id:'op',done:false})
  }})
  const results=await Promise.allSettled([h.atlas(submit(image)),h.atlas(submit(image))])
  assert.equal(posts,1)
  assert.equal(results.filter(r=>r.status==='fulfilled').length,1)
  await assert.rejects(h.atlas(submit(pose),{current:()=>valid}),/取消/)
  assert.equal(posts,1)
  assert((await h.history()).some(e=>e.state==='unsent'))
})


test('large attachment uses signed upload URL and metadata batches use the protocol limit',async t=>{
  const {createTransport}=require('../src/cloud-transport.cjs')
  const h=await setup(t)
  const calls=[]
  const client=createTransport(async (url,init)=>{
    calls.push(url)
    if (url==='https://storage.invalid/put') {
      assert.deepEqual(init.headers,{'Content-Type':'image/x-exr'})
      assert.equal(init.body.length,10*1024*1024)
      assert.equal(init.method,'PUT')
      return new Response(null)
    }
    assert.equal(init.headers['WLT-Api-Key'],site.key)
    const path=new URL(url).pathname
    if (path.endsWith('assets:batchGet')) {
      const ids=new URL(url).searchParams.getAll('ids')
      assert(ids.length<=100)
      return json({assets:ids.map(id=>({id,state:'READY'}))})
    }
    if (path.endsWith('/assets')) {
      assert.deepEqual(JSON.parse(init.body),{asset:{displayName:'viewfinder.exr'}})
      assert.match(init.headers['Idempotency-Key'],/^vf-/)
      return json({id:'large'})
    }
    if (path.endsWith('large:createUploadUrl')) {
      assert.deepEqual(JSON.parse(init.body),{contentType:'image/x-exr',contentLength:10485760})
      return json({method:'PUT',headers:{'Content-Type':'image/x-exr'},uploadUrl:'https://storage.invalid/put'})
    }
    assert(path.endsWith('large:completeUpload'))
    return json({id:'large'})
  },path.join(h.directory,'retry.json'))(site.key,new AbortController().signal)
  assert.equal(await client.upload({ext:'exr',data:Buffer.alloc(10*1024*1024)}),'large')
  assert.equal(calls.length,4)
  assert.equal((await client.existing(Array.from({length:203},(_,i)=>String(i)))).size,203)
  assert.equal(calls.length,7)
})


test('an expired Atlas ticket falls back to a new native confirmation before any upload',async t=>{
  const confirms=[],calls=[]
  const h=await setup(t,{confirm:r=>{confirms.push(r);return false},fetch:url=>{calls.push(url);throw Error()}})
  const approval=await h.call(click)
  const future=performance.now()+120001
  t.mock.method(performance,'now',()=>future)
  await assert.rejects(h.atlas(submit(pose,approval)),/取消/)
  assert.equal(confirms.length,1)
  assert.match(confirms[0].button,/2 积分/)
  assert.deepEqual(calls,[])
})
