'use strict'
const {test}=require('node:test')
const assert=require('node:assert/strict')
const os=require('node:os')
const path=require('node:path')
const fs=require('node:fs/promises')
const {randomBytes}=require('node:crypto')
const {createTransfers,filtersFor,safeName,BLOCK}=require('../src/transfers.cjs')
const {preferences,defaults}=require('../src/preferences.cjs')
const {createDocuments}=require('../src/documents.cjs')
const {createAdapter,startService}=require('../src/mcp.cjs')
const {spawn}=require('node:child_process')
const {createInterface}=require('node:readline')
const {once}=require('node:events')
const {validateSite}=require('../src/cloud.cjs')

async function temporary(t) {
  const root=await fs.mkdtemp(path.join(os.tmpdir(),'studio-unit-'))
  t.after(()=>fs.rm(root,{recursive:true,force:true,maxRetries:5}))
  return root
}
test('ordered, chunked transfer rejects incomplete and foreign uploads, supports independent replies',async t=>{
  const dir=await temporary(t)
  const x=createTransfers(dir)
  t.after(()=>x.close())
  const bytes=randomBytes(BLOCK*2+21)
  const info=x.load({kind:'archive',bytes})
  assert.equal(info.count,3)
  const token=await x.begin({name:'..\\private/path',project:'abc',size:bytes.length})
  for (const i of [0,1]) await x.part({token,bytes:x.read(i)})
  await assert.rejects(x.consume(token,'abc',()=>false),/不完整/)
  await assert.rejects(x.part({token,bytes:'abc'}),/长度/)
  await x.part({token,bytes:x.read(2)})
  assert.throws(()=>x.read(3),/位置/)
  await assert.rejects(x.consume(token,'other',()=>false),/已关闭/)
  await x.consume(token,'abc',async item=>{
    assert.deepEqual(await fs.readFile(item.file),bytes)
    assert.equal(item.name,'未命名工程')
  })
  assert.deepEqual(await fs.readdir(dir),[])
  const a=x.reply(bytes),b=x.reply(bytes.subarray(0,11))
  x.discardAtlas(a.stream)
  assert.throws(()=>x.readAtlas(a.stream,0))
  assert.deepEqual(Buffer.from(x.readAtlas(b.stream,0),'base64'),bytes.subarray(0,11))
  x.close()
})
test('imports never grant a filesystem path and reject mid-read replacements',async t=>{
  const dir=await temporary(t), file=path.join(dir,'选择 图片.png')
  const x=createTransfers(dir)
  const old=Buffer.alloc(BLOCK+1,1)
  await fs.writeFile(file,old)
  const [p]=await x.picked([file])
  assert.deepEqual(Object.keys(p).sort(),['count','name','size','token','type'])
  assert.equal(p.type,'image/png')
  assert.equal(await x.pickedPart(p.token,0),old.toString('base64',0,BLOCK))
  await fs.writeFile(file,'replaced')
  await assert.rejects(x.pickedPart(p.token,1),/变化/)
  assert.equal(safeName('CON.mov'),'_CON.mov')
  assert.ok(filtersFor('.glb,.fbx,image/png')[0].extensions.includes('glb'))
  await x.close()
})
test('Windows options mirror Studio, credentials stay out of snapshots and site revisions remain stable',async t=>{
  const root=await temporary(t)
  const safeStorage={
    isAsyncEncryptionAvailable:async()=>true,
    encryptStringAsync:async s=>Buffer.from(s),
    decryptStringAsync:async b=>({result:b.toString()})
  }
  const init={directory:root,documents:root,home:root,safeStorage,validateSite,env:{WLT_API_KEY:'second'}}
  const p=await preferences(init)
  assert.deepEqual(p.options,defaults)
  assert.equal(await p.atlasKey(),'second')
  await p.saveAtlas('my-secret')
  await Promise.all([p.change({retina:false}),p.change({curveDetail:1.75}),p.change({autoSave:false})])
  await assert.rejects(p.change({retina:1}))
  await assert.rejects(p.change({unit:'fake'}))
  await p.change({unit:'imperial'})
  const site={id:'new',name:'test',model:'model',wire:'inline',endpoint:'https://example.org/generate',pollEndpoint:'',uploadEndpoint:''}
  await p.saveSite(site,'my-site-key')
  const first=await p.seedreamSite()
  await p.saveSite(site,'')
  assert.equal(first.revision,(await p.seedreamSite()).revision)
  await assert.rejects(p.saveSite({...site,endpoint:'https://example.net/gen'},''),/密钥/)
  const view=await p.settings()
  assert.doesNotMatch(JSON.stringify(view),/my-secret|my-site-key/)
  assert.equal(view.options.retina,false)
  assert.equal(view.options.curveDetail,1.75)
  assert.equal(view.options.unit,'imperial')
  const q=await preferences(init)
  assert.equal(await q.atlasKey(),'my-secret')
  await q.change(null)
  assert.deepEqual(q.options,defaults)
  assert.equal((await q.seedreamSite()).key,'my-site-key')
  const offline=await preferences({...init,offline:true})
  assert.equal(await offline.atlasKey(),'')
  assert.equal(await offline.seedreamSite(),null)
})
test('changing a project is transactional even when the stored archive decodes but the scene fails',async()=>{
  let choice=1
  const released=[],seen=[]
  const storage={open:async file=>({path:file,kind:'archive',revision:'rev',id:'fresh'}),release:async revision=>released.push(revision)}
  const documents=createDocuments({prefs:{remember:async()=>{}},storage,transfers:{release(){}},dialogs:{message:async()=>choice},
    page:async(name)=>{seen.push(name);return ({flush:'manual',pending:['A'],replace:false,save:false})[name]},
    notify:()=>{},resources:'.'})
  const first=documents.active
  assert.equal(await documents.switchTo({path:'B.filmscene'}),false)
  assert.equal(first,documents.active)
  assert.deepEqual(released,[])
  choice=2
  assert.equal(await documents.switchTo({path:'B.filmscene'}),false)
  assert.deepEqual(released,['rev'])
  assert.equal(first,documents.active)
  await assert.rejects(documents.switchTo({path:'C.filmscene',id:'someone else'}),/更改/)
  assert.equal(first,documents.active)
  assert.equal(seen.filter(x=>x==='replace').length,1)
})
function session() {
  let scene='r1'
  const active={token:'local-window',id:'a',path:'one.filmscene',revision:'file-1'}
  const host={ready:()=>true,documents:{active},invoke:async(name,args)=>{
    if (args.revision && args.revision!==scene) throw Error('STALE_REVISION')
    if (name==='move_film_scene_camera') scene='r2'
    return {sceneRevision:scene,sessionID:'s',active:{name:'镜头1'}}
  }}
  return {host,prefs:{notes:[]},storage:{validate:async()=>true},instance:'test',version:'0.3.13'}
}
test('Studio revision combines window, file and scene, and rejects a stale command',async()=>{
  const state=session(), handle=createAdapter(state)
  const read=()=>handle({name:'get_film_scene_project',args:{}})
  const edit=revision=>handle({name:'move_film_scene_camera',args:{revision}})
  const a=await read()
  assert.equal(a.revision,(await read()).revision)
  const b=await edit(a.revision)
  assert.notEqual(b.revision,a.revision)
  await assert.rejects(edit(a.revision),/STALE_REVISION/)
  state.host.documents.active.token='another'
  await assert.rejects(edit(b.revision),/STALE_REVISION/)
  assert.notEqual((await read()).revision,b.revision)
})
test('stdio adapter discovers the loopback Studio service, then cleans up its private descriptor',async t=>{
  const directory=await temporary(t)
  const server=await startService({...session(),directory})
  t.after(()=>server.close().catch(()=>{}))
  const file=path.join(process.env.FS_RESOURCES||path.resolve(__dirname,'../..'),'MCP/server.mjs')
  const child=spawn(process.execPath,[file],{stdio:['pipe','pipe','pipe'],windowsHide:true,
    env:{...process.env,FILM_SCENE_SERVICE_FILE:server.descriptor}})
  const closed=once(child,'close')
  const output=createInterface({input:child.stdout})[Symbol.asyncIterator]()
  let errors=''
  child.stderr.on('data',d=>errors+=d.toString())
  try {
    for(const [i,name] of ['get_film_scene_service_status','get_film_scene_project'].entries()) {
      child.stdin.write(JSON.stringify({jsonrpc:'2.0',id:i+1,method:'tools/call',params:{name,arguments:{}}})+'\n')
      const response=await output.next()
      assert.ok(response.value,errors)
      const r=JSON.parse(response.value)
      assert.ok(r.result&&!r.error,JSON.stringify(r.error))
      assert.match(response.value,i===0?/film-scene-v1/:/镜头1/)
    }
  } finally { child.stdin.end();await closed }
  await server.close()
  await assert.rejects(fs.stat(server.descriptor),{code:'ENOENT'})
})
