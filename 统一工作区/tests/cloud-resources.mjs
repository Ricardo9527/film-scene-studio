import {test} from 'node:test'
import assert from 'node:assert/strict'
import {resolveObjectURL} from 'node:buffer'
import {bundle} from './model-run.mjs'

const {Stage,Scene,makeStore,connect}=await bundle(`
 export {Stage} from './space.js'
 export {Scene} from '@film/vendor/three.module.js'
 export {makeStore} from './resources.js'
 export {connect} from '../host/bridge.js'`)
const noop=()=>{}
const project=id=>({id,name:id,files:[],current:'s',scenes:{s:{id:'s',cams:[],paths:[],photoPose:{}}}})

// Use the real store, Stage and project switch. Only the image decoder, DOM
// and native file transport are stand-ins. Both documents share a scene id.
async function fixture(t,decode=noop){
 const store=makeStore([],[]),urls=[],A=project('A')
 const stage=Object.assign(Object.create(Stage.prototype),{cloud:new Scene(),refresh:noop})
 const api=stage.api={stage,U:{},S:A.scenes.s,project:A,projects:new Map([[A.id,A]]),asset:store.get,
   thumbs:new Map(),startFlow:noop,changes:{finish:noop,clear:noop},toast:{},toastMsg:noop,
   stop:noop,rig:{stop:noop},viewer:{finish:noop},pipeline:{},hidePop:noop,closeDialog:noop,
   files:{decode:async()=>({project:project('B'),photos:[]}),markOpened:noop},
   selectProject(p){api.project=p;api.S=p.scenes.s}}
 const app={after:noop}
 globalThis.document={documentElement:{classList:{toggle:noop}},getElementById:()=>app,
   createElement:()=>({setAttribute:noop,remove:noop})}
 let first=true
 globalThis.window={filmStudio:true,webkit:{messageHandlers:{workspace:{postMessage:async({op})=>{
   if(op==='load'&&first){first=false;return {kind:'sample'}}
   if(op==='load')return {kind:'archive',count:1}
   if(op==='read')return 'AQID'
   if(op==='release')return true
   throw Error(op)
 }}}}}
 globalThis.Image=class{
   async decode(){
     if(this.src.startsWith('blob:'))urls.push(this.src)
     await decode(this.src)
   }
 }
 t.after(()=>{
   for(const url of urls)URL.revokeObjectURL(url)
   delete globalThis.Image;delete globalThis.window;delete globalThis.document
 })
 await connect(api,store)
 const pose={x:0,y:0,z:0,pitch:0,yaw:0,roll:0,lens:35,depth:3}
 const K={width:8,height:6,fx:6,fy:6,cx:4,cy:3}
 const cam={id:'01',identity:'shot',asset:'a',pose,scale:1}
 const add=()=>store.add({id:'a',pose,K,exr:'depth',url:'data:image/png;base64,AQID',confidence:'AQID',
   frame:{K,d:new Float32Array(48).fill(3),ref:{samples:null}}})
 add();A.files.push(cam.asset)
 const frame=(camera=cam)=>store.frameFor(camera)
 return {api,stage,frame,cam,urls,add,replace:()=>window.filmWorkspace.replace('next')}
}

test('同工程隐藏再显示保留正在加载和已经加载的点云，换工程完整释放',async t=>{
 const wait=Promise.withResolvers()
 const {stage,frame,urls,replace}=await fixture(t,()=>wait.promise)
 const loading=stage.light([frame()])
 await stage.light([])
 wait.resolve()
 await loading
 const pts=frame().pts
 assert.equal(pts.parent,stage.cloud)
 assert.equal(urls.length,1)
 const disposed=[]
 const watch=(name,obj)=>obj.addEventListener('dispose',()=>disposed.push(name))
 watch('geometry',pts.geometry);watch('material',pts.material)
 for(const key of ['photo','mask','zmap'])watch(key,pts.material.uniforms[key].value)
 await stage.light([frame()])
 await stage.light([])
 await stage.light([frame()])
 assert.equal(frame().pts,pts)
 assert.equal(stage.cloud.children.length,1)
 assert.deepEqual(disposed,[])
 assert.equal(await replace(),true)
 assert.equal(stage.cloud.children.length,0)
 assert.deepEqual(disposed.sort(),['geometry','mask','material','photo','zmap'])
 assert.equal(resolveObjectURL(urls[0]),undefined)
})

test('同一机位加载时移动和缩放只解码一次，另一机位保留独立变换',async t=>{
 const wait=Promise.withResolvers()
 const {stage,frame,cam,urls}=await fixture(t,()=>wait.promise)
 const first=frame(),loading=stage.warm(first)
 cam.pose.x=1;cam.scale=2
 const moved=frame(),other=frame({...cam,id:'02',identity:'another'})
 const jobs=[loading,stage.warm(moved),stage.warm(other)]
 wait.resolve()
 await Promise.all(jobs)
 assert.equal(first.pts,moved.pts)
 assert.notEqual(first.pts,other.pts)
 assert.equal(stage.cloud.children.length,2)
 assert.equal(urls.length,2)
 assert.equal(moved.d[0],6)
 assert.equal(first.d[0],3)
})

test('旧工程的迟到解码不会把点云挂进同名场景的新工程',async t=>{
 const wait=Promise.withResolvers()
 const {stage,frame,urls,replace,api}=await fixture(t,()=>wait.promise)
 const loading=stage.warm(frame())
 assert.equal(await replace(),true)
 assert.equal(api.project.id,'B')
 wait.resolve()
 await loading
 assert.equal(stage.cloud.children.length,0)
 assert.equal(resolveObjectURL(urls[0]),undefined)
})

test('替换回滚后，未完成的新工程解码不污染恢复的旧工程',async t=>{
 const wait=Promise.withResolvers()
 const {stage,frame,replace,api,add}=await fixture(t,()=>api.project.id==='B'?wait.promise:undefined)
 await stage.warm(frame())
 const select=api.selectProject
 let pending
 api.selectProject=async p=>{
   select(p)
   if(p.id==='B'){
     add()
     pending=stage.warm(frame())
     throw Error('模拟工程切换失败')
   }
   await stage.warm(frame())
 }
 assert.equal(await replace(),false)
 assert.ok(pending)
 assert.equal(api.project.id,'A')
 wait.resolve()
 await pending
 assert.equal(stage.cloud.children.length,1)
 assert.equal(stage.cloud.children[0],frame().pts)
})

test('置信度解码失败会释放临时地址，保留原图并允许原机位重试',async t=>{
 let fail=true
 const {stage,frame,urls}=await fixture(t,src=>{
   if(fail&&src.startsWith('blob:'))throw Error('坏置信度图')
 })
 await assert.rejects(stage.warm(frame()),/坏置信度图/)
 assert.equal(resolveObjectURL(urls[0]),undefined)
 assert.equal(stage.cloud.children.length,0)
 fail=false
 await stage.warm(frame())
 assert.equal(urls.length,2)
 assert.equal(resolveObjectURL(urls[1]),undefined)
 assert.equal(stage.cloud.children.length,1)
})

test('旧工程缺少机位身份，同一素材的不同编号分别加载',async t=>{
 const {stage,frame,cam}=await fixture(t)
 const refs=['01','02'].map(id=>frame({...cam,id,identity:undefined}))
 await stage.light(refs)
 assert.notEqual(refs[0].pts,refs[1].pts)
 assert.equal(stage.cloud.children.length,2)
})

test('复用已解码的同源照片，换图时重新加载',async t=>{
 const {stage,frame,api}=await fixture(t)
 const a=api.asset('a')
 a._img={src:a.url}
 const f=frame()
 await stage.warm(f)
 assert.equal(f.pts.material.uniforms.photo.value.image,a._img)
 a.url='data:image/png;base64,BAUG'
 const next=frame()
 await stage.warm(next)
 assert.notEqual(next.pts,f.pts)
 assert.equal(next.pts.material.uniforms.photo.value.image.src,a.url)
})
