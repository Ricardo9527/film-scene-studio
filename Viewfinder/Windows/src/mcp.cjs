'use strict'
// Keep the same per-launch, loopback-only protocol as Mac Studio. File
// authority and the live scene revision are independent, just as in StudioMCP.swift.
const {randomUUID,randomBytes,timingSafeEqual}=require('node:crypto')
const fs=require('node:fs/promises')
const net=require('node:net')
const path=require('node:path')
const {atomicWrite}=require('./preferences.cjs')

const reads=new Set(['get_film_scene_project','get_film_scene_chisel','get_film_scene_chisel_controls',
  'capture_film_scene_view','capture_film_scene_chisel','get_film_scene_edit_source',
  'get_scene','check_view','check_edits','capture','read_design_note','chisel_guide',
  'download','read_attachment','export_chat'])
function createAdapter({host,prefs,storage,instance,version}) {
  let issued, checked, busy=false
  const stale=()=>Error('STALE_REVISION 工程或场景已更改，请重新读取 get_film_scene_project。')
  const ready=()=>host.ready()&&!busy
  return async function handle({name,args}) {
    if (!args || typeof name!=='string'||typeof args!=='object'||Array.isArray(args)) throw Error('无效的 Studio MCP 请求')
    if (name==='get_film_scene_service_status') return {
      running:true,service:'film-scene-v1',variant:'studio',instance,version,
      chiselProtocol:6,expectedAdapter:'1.12.0',ready:ready()
    }
    if (!ready()) throw Error('NOT_READY 请等待当前操作完成')
    busy=true
    try {
      const before=host.documents.active
      const binding=before.token, file=before.path
      if (!reads.has(name)||args.revision!==undefined) {
        if (!issued || issued.token!==binding || issued.path!==file || args.revision!==issued.id) throw stale()
        if (before.revision) {
          try { await storage.validate(before.revision) } catch { throw stale() }
        }
        if (before!==host.documents.active) throw stale()
        args={...args,revision:issued.scene}
      }
      const review=name==='blockout_visual_review'?args.action:null
      if (review==='accept' && (!checked||checked.id!==issued.id||checked.reviewID!==args.reviewID)) throw stale()
      if (review==='check'||review==='plan') checked=undefined
      if (name==='propose_memory'||name==='get_film_scene_chisel') args={...args,studioMemory:prefs.notes}
      const body=await host.invoke(name,args)
      if (!body||body.error) throw Error(body?.error||'Studio 未返回有效数据')
      const after=host.documents.active
      if (after.token!==binding||(file&&after.path!==file)) throw stale()
      if (typeof body.sceneRevision!=='string'||!body.sceneRevision) throw stale()
      if (!issued||issued.token!==binding||issued.path!==after.path||
        issued.scene!==body.sceneRevision||issued.sessionID!==body.sessionID) {
        issued={id:randomUUID(),token:binding,path:after.path,scene:body.sceneRevision,sessionID:body.sessionID}
      }
      const note=body.acceptedStudioRule
      delete body.acceptedStudioRule
      if (name==='propose_memory'&&args.scope==='global'&&note?.id&&note.at&&note.quote===args.quote&&note.note===args.note)
        await prefs.noteRule({id:note.id,at:note.at,note:note.note,quote:note.quote})
      if (review==='check'&&body.reviewID&&body.gate?.version===1) checked={id:issued.id,reviewID:body.reviewID}
      if (review==='accept') checked=undefined
      return {...body,instance,revision:issued.id,projectPath:after.path||null,path:body.path??after.path??null,
        projectID:after.path?after.id:(body.projectID||binding)}
    } finally { busy=false }
  }
}
async function startService({directory,...options}) {
  const instance=randomUUID(), token=randomBytes(32).toString('hex')
  const expected=Buffer.from(token+'\n')
  const handle=createAdapter({...options,instance})
  const descriptor=path.join(directory,'MCP','studio-service.json')
  const clients=new Set()
  await fs.mkdir(path.dirname(descriptor),{recursive:true,mode:0o700})
  const server=net.createServer(socket=>{
    clients.add(socket)
    socket.on('close',()=>clients.delete(socket))
    socket.on('error',()=>socket.destroy())
    socket.write(instance+'\n')
    let received=0, done=false
    const pieces=[]
    socket.on('data',chunk=>{
      if (done) return
      if (received<expected.length) {
        const size=Math.min(chunk.length,expected.length-received)
        if (!timingSafeEqual(chunk.subarray(0,size),expected.subarray(received,received+size))) return socket.destroy()
        received+=size
        chunk=chunk.subarray(size)
      }
      if (!chunk.length) return
      const end=chunk.indexOf(10)
      pieces.push(end<0?chunk:chunk.subarray(0,end))
      if (end<0) return
      done=true
      Promise.resolve().then(()=>handle(JSON.parse(Buffer.concat(pieces).toString('utf8'))))
        .then(data=>socket.end(JSON.stringify(data)))
        .catch(error=>socket.end(JSON.stringify({error:error.message})))
    })
  })
  try {
    await new Promise((ok,fail)=>server.once('error',fail).listen(0,'127.0.0.1',ok))
    await atomicWrite(descriptor,JSON.stringify({service:'film-scene-v1',variant:'studio',instance,token,pid:process.pid,port:server.address().port}))
  } catch(e) {server.close();throw e}
  return {descriptor,async close(){
    for (const client of clients) client.destroy()
    await new Promise(resolve=>server.close(resolve))
    try {
      if (JSON.parse(await fs.readFile(descriptor,'utf8')).instance===instance) await fs.unlink(descriptor)
    } catch(e) { if(e.code!=='ENOENT') throw e }
  }}
}
module.exports={startService,createAdapter}
