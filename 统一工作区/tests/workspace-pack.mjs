// Exercise the same embedded IIFE and Studio archive API in a real JS worker.
// No browser, disk project, Atlas account or native save endpoint is used.
import {test} from 'node:test'
import assert from 'node:assert/strict'
import {resolveObjectURL} from 'node:buffer'
import {Worker as Thread} from 'node:worker_threads'
import {resolve} from 'node:path'
import {web,workspace,depsRoot} from '../work/paths.mjs'
import {hostPlugin} from '../host/seams.mjs'

const {build}=await import(resolve(depsRoot,'node_modules/esbuild/lib/main.js'))
const work=resolve(workspace,'work')
const options={bundle:true,write:false,alias:{'@film':web,three:resolve(web,'vendor/three.module.js')},logLevel:'silent'}
const worker=await build({...options,format:'iife',target:'safari16',minify:true,entryPoints:[resolve(work,'workspacePackWorker.js')]})
const app=await build({...options,format:'cjs',plugins:[hostPlugin],loader:{'.wasm':'binary','.cube':'text'},
 define:{__FS_ARCHIVER__:JSON.stringify(worker.outputFiles[0].text)},
 stdin:{resolveDir:work,contents:`
  export {default as files} from './projects.js'
  export {zipSync,unzipSync} from '@film/vendor/libs/fflate.module.js'`}})
const mod={exports:{}}
new Function('module','exports',app.outputFiles[0].text)(mod,mod.exports)
const {files,zipSync,unzipSync}=mod.exports
const api=files({})
const encode=v=>Buffer.from(v).toString('base64')
const url=v=>URL.createObjectURL(new Blob([v]))
const image=v=>'data:image/png;base64,'+encode(v)
const text=v=>new TextDecoder().decode(v)
const manifest=z=>JSON.parse(text(z['manifest.json']))
const unpack=async data=>unzipSync(data instanceof Blob?new Uint8Array(await data.arrayBuffer()):data)
const base=id=>({product:'Film Scene · 交互原型',version:2,time:123,
 project:{id,name:'测试 '+id,current:'s',scenes:{s:{id:'s',cams:[],paths:[]}}},pendingPreviews:[],modelData:[],photos:[]})

function useWorker(t,Type){
 const before=globalThis.Worker
 globalThis.Worker=Type
 t.after(()=>{if(before===undefined)delete globalThis.Worker;else globalThis.Worker=before})
}
function threads(t){
 const log={urls:[],sent:[],results:0,terminated:0,errors:[],transfers:0}
 useWorker(t,class{
   constructor(src){
     log.urls.push(src)
     this.thread=new Thread(`
       const {workerData,parentPort}=require('node:worker_threads')
       globalThis.self={postMessage:(data,transfer)=>parentPort.postMessage(data,transfer)}
       workerData.text().then(source=>{
         ;(0,eval)(source)
         parentPort.on('message',data=>self.onmessage({data}))
       })`,{eval:true,workerData:resolveObjectURL(src)})
     this.thread.on('message',data=>{
       if(data.archive instanceof Uint8Array)log.results++
       if(data.failure)log.errors.push(data.failure)
       this.onmessage({data})
     })
     this.thread.on('error',e=>{log.errors.push(e.message);this.onerror({preventDefault(){}})})
   }
   postMessage(packet,transfer){
     log.sent.push(packet)
     this.thread.postMessage(packet,transfer)
     if(transfer&&transfer[0].byteLength===0)log.transfers++
   }
   terminate(){log.terminated++;this.thread.terminate()}
 })
 return log
}

test('真实线程 · 旧版 v2 读回再保存，图像、视频帧、蒙版、预览和历史网格一致',async t=>{
 const log=threads(t)
 const old=base('A'),entries={}
 const photo={id:'照片',exr:encode('still EXR'),confidence:encode('depth confidence'),ext:'jpg',
   snapshot:{models:[{kind:'import',asset:'old-mesh'}]}}
 const take={id:'take',returnDepth:true,atlasFrames:[{K:{width:1280},rgb:'',exr:'',confidence:'',mask:''},{rgb:'',exr:''}]}
 const store=(record,key,path)=>{entries[path]=new TextEncoder().encode('素材 '+path);record[key]='internal/'+path}
 for(const key of ['lineURL','url','depthURL','inputDepthURL','idURL','voxelURL','posterURL'])store(photo,key,'media/照片/'+key)
 store(take,'movieURL','media/take/movieURL')
 take.atlasFrames.forEach((frame,i)=>{for(const key of Object.keys(frame))if(key!=='K')store(frame,key,'media/take/frames/'+i+'/'+key)})
 old.photos=[photo,take,{id:'cloud',spz:encode('SPZ')},{id:'sample',builtIn:true}]
 old.pendingPreviews=[{identity:'cam-A',preview:image('preview')}]
 old.workspaceView={plan:{x:123}}
 old.modelData=[[{id:'old-mesh',position:[1,2,3],normal:[0,0,1],index:null,mask:{alpha:'AA==',uv:[0,0]}}]]
 const legacy=zipSync({...entries,'manifest.json':new TextEncoder().encode(JSON.stringify(old))},{level:0})
 const snap=await api.decode(legacy)
 const pending=api.pack(snap)
 for(const a of snap.photos)for(const value of Object.values(a))if(typeof value==='string'&&value.startsWith('blob:'))URL.revokeObjectURL(value)
 const result=await pending
 assert.ok(result instanceof Blob)
 assert.equal(result.type,'application/zip')
 const z=await unpack(result)
 assert.deepEqual(manifest(z),old)
 for(const [path,bytes] of Object.entries(entries))assert.deepEqual(z[path],bytes)
 assert.equal(log.results,1)
 assert.equal(log.transfers,8)
 assert.equal(log.terminated,1)
 assert.deepEqual(log.errors,[])
 assert.equal(resolveObjectURL(log.urls[0]),undefined)
})

test('两份工程并发保存 · 编辑、切换、回收原图不改变已提交的照片与成片',async t=>{
 const log=threads(t)
 const original=url('original')
 const assets=new Map([['a',{id:'a',url:original,pose:{x:1},atlasFrames:[{rgb:encode('frame'),mask:new Uint8Array([1,2])}]}]])
 const state={project:base('A').project,asset:k=>assets.get(k),model:{},thumbs:new Map()}
 state.project.files=['a']
 const service=files(state),snap=service.snapshot()
 const save=service.pack(snap,{asBytes:true})
 state.project.name='之后'
 const a=assets.get('a')
 a.pose.x=9;a.atlasFrames[0].rgb='';a.atlasFrames[0].mask[1]=9
 URL.revokeObjectURL(original)
 state.project=base('B').project
 const b=base('B')
 b.photos=[{id:'b',url:image('B'),posterURL:new Blob(['poster'])}]
 const [first,second]=await Promise.all([save,service.pack(b)])
 assert.ok(first instanceof Uint8Array)
 const A=await unpack(first),B=await unpack(second)
 assert.equal(manifest(A).project.name,'测试 A')
 assert.equal(manifest(A).photos[0].pose.x,1)
 assert.equal(text(A['media/a/url']),'original')
 assert.equal(text(A['media/a/frames/0/rgb']),'frame')
 assert.deepEqual([...A['media/a/frames/0/mask']],[1,2])
 assert.equal(text(B['media/b/url']),'B')
 assert.equal(text(B['media/b/posterURL']),'poster')
 assert.equal(B['media/a/url'],undefined)
 assert.equal(log.results,2)
 assert.equal(log.terminated,2)
 assert.equal(snap.photos[0].url,original)
})

test('大字段按素材交给后台，头消息不包含整批 Base64；大视频按页内字节传输',async t=>{
 const log=threads(t),snap=base('large')
 const large=encode(Buffer.alloc(1024*1024,71)),video=Buffer.alloc(2*768*1024+5,38)
 snap.photos=Array.from({length:5},(_,i)=>({id:String(i),exr:large,confidence:large}))
 snap.photos.push({id:'movie',movieURL:new Blob([video]),atlasFrames:[{rgb:large},{rgb:large}]})
 const z=await unpack(await api.pack(snap,{asBytes:true}))
 assert.equal(log.results,1)
 assert.deepEqual(log.sent[0].manifest.photos,[])
 assert.equal(log.sent.filter(x=>x.photo).length,snap.photos.length)
 assert.ok(!log.sent.some(p=>p.content instanceof Blob))
 assert.equal(log.transfers,1)
 assert.equal(manifest(z).photos[4].exr,large)
 assert.equal(Buffer.compare(z['media/movie/movieURL'],video),0)
 assert.equal(encode(z['media/movie/frames/1/rgb']),large)
})

for(const fault of ['unsupported','blocked','messageerror','crash','post']){
 test('降级保持快照与媒体，释放 Worker 和临时 URL · '+fault,async t=>{
   let src,terminated=0
   useWorker(t,fault==='unsupported'?undefined:class{
     constructor(url){src=url;if(fault==='blocked')throw Error('blocked')}
     postMessage(packet,transfer){
       if(transfer)structuredClone(packet,{transfer})
       if(packet.finish&&fault==='post')throw Error('post')
       queueMicrotask(()=>{
         if(!packet.finish)this.onmessage({data:{next:true}})
         else if(fault==='messageerror')this.onmessageerror()
         else this.onerror({preventDefault(){}})
       })
     }
     terminate(){terminated++}
   })
   const source=url('preserved'),snap=base('A')
   snap.photos=[{id:'a',url:source,pose:{x:3}}]
   const writing=api.pack(snap,{asBytes:true})
   URL.revokeObjectURL(source);snap.photos[0].pose.x=4
   const data=await writing,z=await unpack(data)
   assert.ok(data instanceof Uint8Array)
   assert.equal(text(z['media/a/url']),'preserved')
   assert.equal(manifest(z).photos[0].pose.x,3)
   if(src)assert.equal(resolveObjectURL(src),undefined)
   assert.equal(terminated,['unsupported','blocked'].includes(fault)?0:1)
 })
}

test('失效素材或损坏的 Base64 必须拒绝保存',async t=>{
 const log=threads(t)
 const expired=url('gone')
 URL.revokeObjectURL(expired)
 await assert.rejects(api.pack({...base('A'),photos:[{id:'a',url:expired}]}))
 await assert.rejects(api.pack({...base('B'),photos:[{id:'b',url:'data:image/png;base64,%'}]}))
 assert.equal(log.terminated,1)
 assert.equal(log.results,0)
 assert.equal(resolveObjectURL(log.urls[0]),undefined)
})
