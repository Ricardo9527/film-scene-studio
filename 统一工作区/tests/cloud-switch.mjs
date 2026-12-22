// Synthetic, in-memory v2 archives. Exercise the host-transformed project
// switch, including its actual catch, with no WebKit, disk projects or API.
import assert from 'node:assert/strict'
import {resolve} from 'node:path'
import {web,depsRoot,workspace} from '../work/paths.mjs'
import {hostPlugin} from '../host/seams.mjs'

let transform
hostPlugin.setup({onLoad(_,callback){transform=callback}})
const {contents}=await transform({path:resolve(workspace,'work/app.js')})
const start=contents.indexOf('function selectProject('),end=contents.indexOf('function computeRefs()',start)
assert.ok(start>0&&end>start,'project switch source moved')
const {build}=await import(resolve(depsRoot,'node_modules/esbuild/lib/main.js'))
const result=await build({stdin:{resolveDir:resolve(workspace,'work'),contents:`
 export {default as projects} from './projects.js'
 export {connect,rememberView} from '../host/bridge.js'
 export {makeStore,encodeZ,base64} from './resources.js'
 export {Stage} from './space.js'
 export {Scene} from '@film/vendor/three.module.js'`},
 bundle:true,format:'cjs',write:false,plugins:[hostPlugin],alias:{'@film':web,'three':resolve(web,'vendor/three.module.js')},
 loader:{'.cube':'text','.wasm':'binary'},logLevel:'silent'})
const mod={exports:{}}
new Function('module','exports',result.outputFiles[0].text)(mod,mod.exports)
const {projects,connect,rememberView,makeStore,encodeZ,base64,Stage,Scene}=mod.exports
const noop=()=>{},notices=[],app={after:noop}
let archive
globalThis.document={documentElement:{classList:{toggle:noop}},getElementById:()=>app,createElement:()=>({setAttribute:noop,remove:noop})}
globalThis.Image=class {async decode(){}} // RGB succeeds. Bad confidence fails in the real Base64 decoder.
globalThis.window={filmStudio:true,webkit:{messageHandlers:{workspace:{postMessage:async({op})=>{
 if(op==='load')return {kind:'archive',count:1,size:archive.length}
 if(op==='read')return base64(archive)
 if(op==='release')return true
 throw Error(op)
}}}}}
const store=makeStore([],[]),stage=Object.assign(Object.create(Stage.prototype),{cloud:new Scene(),refresh:noop})
const api=stage.api={stage,U:{},projects:new Map(),thumbs:new Map(),toastMsg:x=>notices.push(x),startFlow:noop,
  asset:store.get,changes:{finish:noop,clear:noop},toast:{},stop:noop,rig:{stop:noop},viewer:{finish:noop},
  pipeline:{resume:noop},hidePop:noop,closeDialog:noop}
api.files=projects(api)
const png='iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII='
async function make(id,confidence){
 const pose={x:0,y:0,z:0,pitch:0,yaw:0,roll:0,lens:35,depth:3},K={width:1,height:1,fx:1,fy:1,cx:.5,cy:.5}
 const camera={id:'01',asset:'a',identity:'shot',pose,enabled:true}
 const scene={id:'s',name:id,cams:[camera],paths:[],photoPose:pose,layer:'cloud'}
 const project={id,name:id,files:['a'],current:'s',scenes:{s:scene}}
 const url='data:image/png;base64,'+png,exr=base64(encodeZ(Float32Array.of(id==='A'?3:5),1,1))
 return api.files.pack({product:'Film Scene · 交互原型',version:2,project,modelData:[],
   photos:[{id:'a',kind:'photo',pose,K,width:1,height:1,url,depthURL:url,exr,confidence}]},{asBytes:true})
}
archive=await make('A',png)
const A=await connect(api,store)
api.projects.set('A',A)
const active=()=>api.S.cams.map(store.frameFor)
api.selectProject=new Function('api','initial','active','rememberView','handleError',`
 let project=initial,scenes=initial.scenes,S=scenes.s,referenceHash,selectedKey,loading
 Object.defineProperties(api,{project:{get:()=>project},scenes:{get:()=>scenes},S:{get:()=>S}})
 const {stage,U,rig,changes,files,stop,hidePop,closeDialog,viewer:viewerKit}=api
 const noop=()=>{},resetTransient=noop,copy=structuredClone,enterSceneView=noop,navApply=noop,
   $=()=>({}),transition=noop,target=noop,render=noop,loadSceneSplat=noop,redraw=noop,initState=noop
 ${contents.slice(start,end)}
 return selectProject
`)(api,A,active,rememberView,error=>notices.push(error.message))
await stage.light(active())
function state(result){
 return {result,id:api.project.id,ready:stage.ready,count:stage.cloud.children.length,depth:active()[0]?.d[0]}
}
assert.deepEqual(state(true),{result:true,id:'A',ready:true,count:1,depth:3})
archive=await make('B','!!!!')
const failed=state(await window.filmWorkspace.replace('B-bad'))
assert.ok(notices.some(msg=>msg.includes('无法打开工程')))
assert.deepEqual(failed,{result:false,id:'A',ready:true,count:1,depth:3})
assert.equal(api.project,A)
assert.equal(active()[0].pts.parent,stage.cloud)
archive=await make('B',png)
const retried=state(await window.filmWorkspace.replace('B-good'))

assert.deepEqual(retried,{result:true,id:'B',ready:true,count:1,depth:5})
