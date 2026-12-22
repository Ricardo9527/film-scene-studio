// Exercise real Studio snapshots, library actions and the save queue. Only
// the native end of the message channel is simulated.
import {test} from 'node:test'
import assert from 'node:assert/strict'
import {resolve} from 'node:path'
import {web,depsRoot,workspace} from '../work/paths.mjs'
import {hostPlugin} from '../host/seams.mjs'

const {build}=await import(resolve(depsRoot,'node_modules/esbuild/lib/main.js'))
const bundle=await build({stdin:{resolveDir:resolve(workspace,'work'),contents:`
 export {default as projects} from './projects.js'
 export {default as library} from './library.js'
 export {connect,attachStudio} from '../host/bridge.js'
 export {persistAtlasResult} from './atlas-operation.js'
 export {unzipSync} from '@film/vendor/libs/fflate.module.js'`},
 bundle:true,format:'cjs',write:false,plugins:[hostPlugin],alias:{'@film':web,'three':resolve(web,'vendor/three.module.js')},
 loader:{'.cube':'text','.wasm':'binary'},logLevel:'silent'})
const mod={exports:{}}
new Function('module','exports',bundle.outputFiles[0].text)(mod,mod.exports)
const {projects,library,connect,attachStudio,persistAtlasResult,unzipSync}=mod.exports
const noop=()=>{}

async function host(t){
 const scene={id:'s',name:'场景',cams:[],paths:[],photoPose:{},splat:'cloud'}
 const project={id:'p',name:'测试',scenes:{s:scene},current:'s',files:['cloud'],favorites:[],hidden:[],options:{}}
 const assets=new Map([['cloud',{id:'cloud',kind:'splat',scene:'s',name:'原名',spz:'AQID',ext:'spz'}]])
 const state={writes:[],packets:[],label:'新名'},chunks=new Map()
 let token=0
 const api={project,S:scene,U:{},thumbs:new Map(),projects:new Map([[project.id,project]]),scenes:project.scenes,
   startFlow:noop,toastMsg:noop,asset:id=>assets.get(id),assets:()=>Array.from(assets.values()),model:{},
   changes:{finish:noop},stop:noop,$:key=>key==='#assetName'?{value:state.label}:null,h:String,
   btn:noop,ib:noop,icon:noop,range:noop,sel:noop,showDialog:noop,closeDialog:noop}
 globalThis.document={documentElement:{classList:{toggle:noop}},getElementById:()=>({})}
 globalThis.window={filmStudio:true,webkit:{messageHandlers:{workspace:{postMessage:async m=>{
   if(m.op==='load')return {kind:'sample'}
   if(m.op==='status')return {configured:true}
   if(m.op==='begin'){const id=String(++token);chunks.set(id,[]);return id}
   if(m.op==='part'){chunks.get(m.token).push(Buffer.from(m.bytes,'base64'));return true}
   if(m.op==='discard'){chunks.delete(m.token);return true}
   if(m.stored){state.writes.push({stored:true});return true}
   const data=Buffer.concat(chunks.get(m.token))
   if(m.op==='atlas'){
     const packet=JSON.parse(data)
     state.packets.push(packet)
     return packet.action==='submit'?{id:'A',done:false}:{}
   }
   assert.ok(['save','backup','checkpoint','copy'].includes(m.op))
   const snap=JSON.parse(new TextDecoder().decode(unzipSync(data)['manifest.json']))
   if(state.fail)throw Error('模拟写入失败')
   state.writes.push({op:m.op,snap})
   return true
 }}}}}
 t.after(()=>{delete globalThis.window;delete globalThis.document;assert.equal(chunks.size,0)})
 attachStudio(api)
 api.files=projects(api)
 api.library=library(api)
 await connect(api,{})
 return {api,project,scene,assets,state,ws:window.filmWorkspace}
}

function holdPack(api){
 const entered=Promise.withResolvers(),resume=Promise.withResolvers(),pack=api.files.pack
 api.files.pack=async snap=>{
   api.files.pack=pack
   entered.resolve()
   await resume.promise
   return pack(snap)
 }
 return {entered:entered.promise,resume:resume.resolve}
}

test('提交前的保存不得释放打包期间刚收到的另一份结果，失败后重试只清理一次',async t=>{
 const {api,project,scene,assets,state}=await host(t)
 project.atlasReleases=[{operation:'old',scene:'s'}]
 project.atlasJobs=[{operation:'B',scene:'s',type:'photo'}]
 const first=holdPack(api)
 const submitting=api.atlas({action:'submit',task:'atlasChisel',body:{prompt:'test'}})
 await first.entered
 assets.set('new',{id:'new',kind:'photo',scene:'s',ext:'png',url:'data:image/png;base64,AQID'})
 project.files.push('new')
 project.atlasJobs=[]
 project.atlasHistory=[{operation:'B',scene:'s'}]
 const second=holdPack(api)
 const saving=persistAtlasResult(api,project,scene,'B')
 first.resume()
 await second.entered
 const submitted=await submitting
 state.fail=true
 second.resume()
 assert.deepEqual(await saving,{saved:false,released:false})
 assert.equal(submitted.id,'A')
 assert.deepEqual(state.packets.map(p=>[p.action,p.operation]),[['release','old'],['submit',undefined]])
 assert.deepEqual(state.packets[1].savedOperations,['B'])
 assert.deepEqual(state.writes[0].snap.project.files,['cloud'])
 assert.deepEqual(project.atlasReleases,[{operation:'B',scene:'s'}])
 state.fail=false
 assert.deepEqual(await persistAtlasResult(api,project,scene,'B'),{saved:true,released:true})
 assert.deepEqual(state.writes[1].snap.project.atlasReleases,[{operation:'B',scene:'s'}])
 assert.deepEqual(state.writes[1].snap.photos.map(a=>a.id),['cloud','new'])
 assert.equal(project.atlasReleases,undefined)
 assert.deepEqual(state.packets.filter(p=>p.action==='release').map(p=>p.operation),['old','B'])
})

test('Splat 改名会撤销旧关闭许可，备份保留新名，另存副本不清除修改',async t=>{
 const {api,project,state,ws}=await host(t)
 assert.equal(await ws.save(),true)
 assert.equal(await ws.flush('before'),'clean')
 api.library.action('lib:renamed:cloud')
 assert.deepEqual(ws.pending(),[project.name])
 assert.equal(ws.confirmClose('before'),false)
 assert.equal(await ws.flush('after'),'manual')
 assert.equal(await api.files.backupNow(true),true)
 const saved=state.writes.at(-1)
 assert.equal(saved.op,'backup')
 assert.equal(saved.snap.photos[0].name,'新名')
 assert.equal(saved.snap.photos[0].explicitName,true)
 assert.equal(await ws.save(true),true)
 assert.deepEqual(ws.pending(),[project.name])
 assert.equal(await ws.save(),true)
 assert.deepEqual(ws.pending(),[])
 assert.equal(await api.files.backupNow(true),false)
})

test('写盘期间的同名显式命名保留为未保存修改，脏检查不读媒体',async t=>{
 const {api,project,state,assets,ws}=await host(t)
 const pending=holdPack(api),saving=ws.save()
 await pending.entered
 state.label='原名'
 api.library.action('lib:renamed:cloud')
 pending.resume()
 assert.equal(await saving,true)
 assert.equal(state.writes[0].snap.photos[0].explicitName,undefined)
 Object.defineProperty(assets.get('cloud'),'spz',{get(){throw Error('不应读取大文件')}})
 assert.deepEqual(ws.pending(),[project.name])
 assert.equal(await ws.flush('close'),'manual')
})
