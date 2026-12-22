// Use the actual Studio host transforms, file picker protocol and mesh store.
import {test} from 'node:test'
import assert from 'node:assert/strict'
import {resolve} from 'node:path'
import {web,depsRoot,workspace} from '../work/paths.mjs'
import {hostPlugin} from '../host/seams.mjs'

const {build}=await import(resolve(depsRoot,'node_modules/esbuild/lib/main.js'))
const {JSDOM}=await import(resolve(depsRoot,'node_modules/jsdom/lib/api.js'))
const result=await build({stdin:{resolveDir:resolve(workspace,'work'),contents:`
 export {default as projects} from './projects.js'
 export {default as model} from './model.js'
 export {attachStudio,connect} from '../host/bridge.js'
 export {makeStore} from './resources.js'
 export {registerMesh,meshFor,meshBatch,attachMask,maskFor,canon} from './modelGeometry.js'
 export {createHistory} from './history.js'
 export {BoxGeometry,SphereGeometry,ClampToEdgeWrapping} from '@film/vendor/three.module.js'`},
 bundle:true,format:'cjs',write:false,plugins:[hostPlugin],alias:{'@film':web,'three':resolve(web,'vendor/three.module.js')},
 loader:{'.cube':'text','.wasm':'binary'},logLevel:'silent'})
const mod={exports:{}}
new Function('module','exports',result.outputFiles[0].text)(mod,mod.exports)
const {projects,attachStudio,makeStore,connect,model,meshFor,registerMesh,BoxGeometry,meshBatch}=mod.exports
const noop=()=>{}
async function host(t,step=noop){
 const {window}=new JSDOM('<header id="top"></header><div id="app"></div>')
 Object.assign(globalThis,{window,document:window.document,MutationObserver:window.MutationObserver,ResizeObserver:class{observe(){}}})
 window.filmStudio=true
 t.mock.method(globalThis,'setInterval',noop)
 t.after(()=>{window.close();meshBatch().commit()})
 const store=makeStore([],[]),notices=[],events=[]
 let snapshot
 const api={asset:store.get,U:{autoSave:false,left:'cam',right:'props',layer:'geo',pip:false,plan:{},projection:'normal',warp:0,isoHeight:1,fold:false},
   projects:new Map(),thumbs:new Map(),toastMsg:msg=>notices.push(msg),nowCam:()=>({}),handleError(e){throw e},
   media:{crop:async()=>{}},stage:{cloud:{children:[]}},changes:{finish:noop,clear:noop},viewer:{finish:noop},
   stop:noop,rig:{stop:noop},showTop:noop,pipeline:{resume:noop,reconnect:async()=>{}},startFlow:noop,hidePop:noop,closeDialog:noop,toast:{},
   makeScene:(_,name)=>({name,id:'s',cams:[],paths:[],photoPose:{}}),
   selectProject(p){api.project=p;api.S=p.scenes.s;api.scenes=p.scenes},
   addAsset(a,p=api.project){const added=store.add(a);p.files.push(added.id);return added},
   assets:()=>api.project.files.map(i=>store.get(i))}
 async function replace(data){
   snapshot=data
   return window.filmWorkspace.replace('token-B')
 }
 globalThis.Image=class{naturalWidth=20;naturalHeight=20;async decode(){await step('decode',{replace,api})}}
 window.webkit={messageHandlers:{workspace:{postMessage:async({op})=>{
   events.push(op)
   if(['ready','status','chrome','release'].includes(op))return true
   if(op==='load')return {kind:snapshot?'archive':'native',count:1}
   if(op==='read'){
     if(api.project)await step(op,{replace,api})
     return snapshot||btoa(JSON.stringify({id:api.project?'B':'A',name:'QA'}))
   }
   await step(op,{replace,api})
   if(op==='begin')return 'save'
   if(op==='part'||op==='discard')return true
   if(op==='autosave'||op==='save')return 'QA.filmscene'
   if(op==='pickFiles')return [{name:'A-only.jpg',token:'QA',size:3,type:'image/jpeg',count:1}]
   if(op==='pickedPart')return 'QUJD'
   if(op==='pickedDone')return true
   throw Error(op)
 }}}}
 attachStudio(api);api.files=projects(api);api.model=model(api)
 const A=await connect(api,store)
 api.projects.set('A',A);api.selectProject(A)
 return {api,A,replace,events,notices}
}
for(const phase of ['pickFiles','pickedPart','pickedDone','decode','scene','control']){
 test('切换期间导入照片 · '+phase,async t=>{
   const revoked=[]
   const revoke=URL.revokeObjectURL
   t.mock.method(URL,'revokeObjectURL',url=>{revoked.push(url);revoke(url)})
   const {api,A,events,notices}=await host(t,async(op,{replace,api})=>{
     if(op===phase)assert.equal(await replace(),true)
     if(phase==='scene'&&op==='decode')api.S={...api.S}
   })
   await api.files.action('pr:import')
   assert.equal(events.filter(op=>op==='pickedDone').length,1)
   assert.equal(A.files.length,phase==='control'?1:0)
   assert.equal(api.projects.get('B')?.files.length??0,0)
   assert.equal(revoked.length,['scene','decode'].includes(phase)?1:0)
   if(phase!=='control')assert.match(notices.at(-1),/取消导入/)
   if(!['scene','control'].includes(phase)){
     assert.equal(api.project.id,'B')
     assert.deepEqual(window.filmWorkspace.pending(),[])
   }
 })
}
test('工程替换时同名网格互相隔离，解码或安装失败保留原件，成功只释放旧件',async t=>{
 const {api,A,replace}=await host(t)
 const original=new BoxGeometry(),key=registerMesh(original)
 api.S.models=[{id:'test',kind:'import',asset:key}]
 let disposed=0
 original.addEventListener('dispose',()=>disposed++)
 const snap=api.files.snapshot(A)
 snap.project.id='B'
 const data=snap.modelData[0][0]
 data.position=data.position.map(n=>n*2)
 const packed=async()=>Buffer.from(await (await api.files.pack(snap)).arrayBuffer()).toString('base64')
 snap.modelData.push([{id:'broken',position:[]}])
 assert.equal(await replace(await packed()),false)
 assert.equal(meshFor(key),original);assert.equal(disposed,0)
 snap.modelData.pop()
 const select=api.selectProject
 let discarded=0
 api.selectProject=p=>{
   select(p)
   if(p.id==='B'){
     meshFor(key).addEventListener('dispose',()=>discarded++)
     throw Error('安装失败')
   }
 }
 assert.equal(await replace(await packed()),false)
 assert.equal(api.project,A);assert.equal(disposed,0);assert.equal(discarded,1)
 assert.equal(meshFor(key),original)
 api.selectProject=select
 assert.equal(await replace(await packed()),true)
 assert.equal(api.project.id,'B');assert.equal(disposed,1)
 assert.notEqual(meshFor(key),original)
 assert.deepEqual(Array.from(meshFor(key).attributes.position.array),data.position)
 assert.equal(await replace(),true)
 assert.equal(meshFor(key),undefined);assert.equal(disposed,1)
})

const {createHistory,attachMask,maskFor,canon,SphereGeometry,ClampToEdgeWrapping}=mod.exports
const imported=asset=>({...canon('import','共享模型'),asset})
const packedSnapshot=async(api,snap)=>Buffer.from(await (await api.files.pack(snap)).arrayBuffer()).toString('base64')
function maskedMesh(){
 const g=new BoxGeometry()
 attachMask(g,{width:2,height:1,alpha:new Uint8Array([255,48]),uv:g.attributes.uv.array,
    cutout:new Uint8Array(g.attributes.position.count).fill(1),threshold:.4,wrapS:ClampToEdgeWrapping,wrapT:ClampToEdgeWrapping})
 return g
}
test('1、3、8 场景只序列化一份网格，变换、替换、撤销和后续场景独立导出',async t=>{
 const {api,A}=await host(t)
 const g=new SphereGeometry(10,128,64),id=registerMesh(g),array=g.attributes.position.array
 const values=array[Symbol.iterator]
 let serializations=0
 array[Symbol.iterator]=function(){serializations++;return values.call(this)}
 api.S.models=[imported(id)]
 let first
 for(const count of [1,3,8]){
   for(let i=Object.keys(A.scenes).length;i<count;i++){
     const name='other'+i
     A.scenes[name]={...structuredClone(api.S),id:name}
     A.scenes[name].models[0].position[0]=i
   }
   serializations=0
   const snap=api.files.snapshot(A),file=await api.files.pack(snap)
   assert.equal(snap.version,2)
   assert.equal(snap.modelData.flat().length,1)
   assert.equal(serializations,1)
   first??=file.size
   assert.ok(file.size-first<4096)
   console.log(count+' scenes, one payload, '+file.size+' bytes')
 }
 const second=A.scenes.other1
 assert.equal(api.model.find(second.models[0].id,second).children[0].geometry,g)
 assert.equal(api.model.find(api.S.models[0].id,api.S).children[0].geometry,g)
 assert.equal(api.model.serialize(second)[0].id,id)
 assert.equal(new DataView(api.model.exportModel(second).buffer).getUint32(0,true),0x46546c67)
 const single=api.files.snapshot({...A,scenes:{other1:second},current:'other1'})
 assert.equal(single.modelData[0][0].id,id)
 const history=createHistory(()=>A),otherID=registerMesh(new BoxGeometry())
 history.remember('替换模型网格',second)
 second.models[0].asset=otherID
 assert.equal(api.S.models[0].asset,id)
 assert.equal(api.files.snapshot(A).modelData.flat().length,2)
 A.scenes.other1=history.step(true,second).data
 assert.equal(A.scenes.other1.models[0].asset,id)
 assert.equal(A.scenes.other1.models[0].position[0],1)
 assert.equal(api.S.models[0].position[0],0)
 delete A.scenes.s;A.current='other1'
 const saved=api.files.snapshot(A)
 assert.equal(saved.modelData.flat().length,1)
 assert.equal(saved.modelData[0][0].id,id)
 assert.equal((await api.files.decode(await api.files.pack(saved))).project.current,'other1')
})
test('旧 v2 同 ID 逆序重复加载一次，蒙版保留，只有构件和快照引用仍可再存',async t=>{
 const {api,A,replace}=await host(t)
 const id=registerMesh(maskedMesh())
 const node=imported(id)
 api.S.modelKit=[{id:'kit',nodes:[node]}]
 const snap=api.files.snapshot(A)
 const [data]=snap.modelData[0]
 assert.equal(data.id,id)
 snap.modelData=[[],[data],[structuredClone(data)]]
 let decoded=0
 const restore=api.model.restore
 api.model.restore=(items,register)=>restore(items,(g,key)=>{decoded++;return register(g,key)})
 assert.equal(await replace(await packedSnapshot(api,snap)),true)
 assert.equal(decoded,1)
 assert.deepEqual([...maskFor(meshFor(id)).map.image.data],[255,48])
 assert.deepEqual(api.files.snapshot().modelData[0][0],data)
 api.S.modelKit=[]
 const snapshot={models:[node]}
 api.S.maReviews=[{snapshot}]
 api.project.atlasJobs=[{source:snapshot}]
 assert.equal(api.files.snapshot().modelData.flat().length,1)
 api.S.maReviews=[]
 assert.equal(api.files.snapshot().modelData.flat().length,1)
 api.project.atlasJobs=[]
 api.addAsset({id:'v',kind:'video',snapshot})
 assert.equal(api.files.snapshot().modelData.flat().length,1)
 api.project.files=[]
 assert.deepEqual(api.files.snapshot().modelData,[])
})
test('旧 v2 成片、任务和复查只剩历史网格引用时，打开再存再开保留原帧和快照',async t=>{
 const {api,A,replace,notices}=await host(t)
 const live=registerMesh(maskedMesh()),removed=registerMesh(new BoxGeometry())
 api.S.models=[imported(live)]
 // 0.3.8 only saved meshes from the current scene list and its kits.
 const legacy=api.files.snapshot(A)
 const snapshot={models:[imported(removed),imported(live)],modelKit:[{nodes:[imported('former-kit')]}]}
 const frames=[{rgb:'AQID',exr:'BAUG',confidence:'BwgJ'}]
 legacy.project.files.push('take')
 legacy.photos.push({id:'take',kind:'video',snapshot,atlasFrames:frames,returnDepth:true})
 legacy.project.atlasJobs=[{source:snapshot,snapshot}]
 legacy.project.scenes.s.maReviews=[{snapshot}]
 const reopen=async snap=>{
   const ok=await replace(await packedSnapshot(api,snap))
   assert.equal(ok,true,notices.at(-1))
   assert.deepEqual(api.asset('take').atlasFrames,frames)
   assert.deepEqual(api.asset('take').snapshot,snapshot)
   assert.deepEqual(api.project.atlasJobs,[{source:snapshot,snapshot}])
   assert.deepEqual(api.S.maReviews,[{snapshot}])
   assert.equal(meshFor(removed),undefined)
   assert.deepEqual([...maskFor(meshFor(live)).map.image.data],[255,48])
 }
 await reopen(legacy)
 const saved=api.files.snapshot()
 assert.deepEqual(saved.modelData.flat().map(m=>m.id),[live])
 await reopen(saved)
 api.S.models=[]
 const historical=api.files.snapshot()
 assert.deepEqual(historical.modelData.flat().map(m=>m.id),[live])
 await reopen(historical)
 // A historical reference never excuses a missing live mesh or kit member.
 api.S.modelKit=[{nodes:[imported(removed)]}]
 assert.throws(()=>api.files.snapshot(),/缺少导入网格/)
 historical.project.scenes.s.models=[imported(removed)]
 const before=api.project
 assert.equal(await replace(await packedSnapshot(api,historical)),false)
 assert.match(notices.at(-1),/缺少引用的网格/)
 assert.equal(api.project,before)
})
test('损坏的非活动场景、构件、重名冲突和蒙版拒绝替换，旧版无网格对象照常打开',async t=>{
 const {api,A,replace,notices}=await host(t)
 const g=maskedMesh(),id=registerMesh(g)
 api.S.models=[imported(id)]
 const snap=api.files.snapshot(A)
 snap.project.scenes.other={...structuredClone(api.S),id:'other'}
 async function rejects(change,message){
   const copy=structuredClone(snap),data=copy.modelData[0][0]
   change(copy,data)
   assert.equal(await replace(await packedSnapshot(api,copy)),false)
   assert.match(notices.at(-1),message)
   assert.equal(api.project,A);assert.equal(meshFor(id),g)
 }
 await rejects(m=>m.modelData=[],/缺少引用的网格/)
 await rejects(m=>m.project.scenes.other.models[0].asset='missing',/缺少引用的网格/)
 await rejects(m=>delete m.project.scenes.other.models[0].asset,/缺少网格标识/)
 await rejects(m=>m.project.scenes.other.modelKit=[{nodes:[imported('missing')]}],/缺少引用的网格/)
 await rejects((m,d)=>d.index=false,/索引/)
 await rejects((m,d)=>d.mask=false,/蒙版/)
 await rejects((m,d)=>d.index[0]=-1,/索引/)
 await rejects((m,d)=>d.mask.cutout=[],/蒙版/)
 for(const corrupt of [d=>d.normal[0]+=1,d=>d.position[0]+=1,d=>d.index.reverse(),
   d=>d.mask.uv[0]+=1,d=>d.mask.alpha='AQI=',d=>d.mask.threshold=.7,d=>d.mask.cutout[0]=0]){
   await rejects((m,d)=>{const duplicate=structuredClone(d);corrupt(duplicate);m.modelData.push([duplicate])},/标识相同/)
 }
 api.S.models=[imported('missing')]
 assert.throws(()=>api.files.snapshot(A),/缺少导入网格/)
 api.S.models=[canon('shape','方块'),canon('group','组')]
 const legacy=api.files.snapshot(A)
 legacy.modelData=[{}]
 assert.equal(await replace(await packedSnapshot(api,legacy)),true)
 assert.equal(meshFor(id),undefined)
})

async function leaveHost(t,autoSave,step){
 const state=await host(t,step),{api}=state,w=window.filmWorkspace
 api.U.autoSave=autoSave
 await w.ready()
 t.after(()=>{api.U.autoSave=false;api.scheduleDocumentSave()})
 return {...state,w}
}
for(const phase of ['before','between','after','close']){
 test('离开检查与照片导入 · '+phase,async t=>{
   const started=Promise.withResolvers(),release=Promise.withResolvers()
   const {w,api,A,events,notices}=await leaveHost(t,true,async op=>{
     if(op==='pickedPart'){started.resolve();await release.promise}
   })
   const job=api.files.action('pr:import')
   await started.promise
   if(phase==='before'){release.resolve();await job}
   assert.equal(await w.flush(),phase==='before'?'saved':'clean')
   if(phase==='between'){release.resolve();await job}
   assert.equal(w.pending().length,phase==='between'?1:0)
   if(phase==='close')assert.equal(w.confirmClose(),true)
   else assert.equal(await w.replace('token-B'),phase!=='between')
   if(phase==='after'||phase==='close'){release.resolve();await job;assert.match(notices.at(-1),/取消导入/)}
   assert.equal(events.filter(op=>op==='pickedDone').length,1)
   assert.equal(events.filter(op=>op==='autosave').length,phase==='before'?1:0)
   assert.equal(A.files.length,['before','between'].includes(phase)?1:0)
   if(phase==='between'){
     assert.match(notices.at(-1),/新的修改/)
     assert.equal(api.project,A)
     assert.ok(api.asset(A.files[0]))
     assert.equal(w.pending().length,1)
     assert.equal(await w.flush('retry'),'saved')
     assert.equal(await w.replace('token-B','retry'),true)
   }
   if(phase!=='close')assert.equal(api.project.id,'B')
 })
}
for(const mode of ['autosave','save','discard','discard-edited']){
 test('离开授权只覆盖被检查的版本 · '+mode,async t=>{
   const {w,api,A,events,notices}=await leaveHost(t,mode==='autosave')
   api.S.name='提示前'
   if(mode==='autosave')assert.equal(await w.flush('one'),'saved')
   else{
     assert.equal(await w.flush('one'),'manual')
     assert.deepEqual(w.pending(true,'one'),[A.name])
     if(mode==='save')assert.equal(await w.save(false,true),true)
   }
   if(mode!=='discard'){
     api.S.name='提示后'
     assert.deepEqual(w.pending(true,'one'),[A.name])
     assert.equal(w.confirmClose('one'),false)
     assert.equal(await w.replace('token-B','one'),false)
     assert.equal(api.project,A)
     assert.deepEqual(w.pending(),[A.name])
     assert.match(notices.at(-1),/新的修改/)
     assert.ok(!document.querySelector('#app').inert)
   }else{
     assert.equal(await w.replace('token-B','one'),true)
     assert.equal(api.project.id,'B')
     assert.ok(!events.includes('save')&&!events.includes('autosave'))
   }
 })
}
test('解码新工程时旧工程修改仍保留，拒绝过期授权，手动保存后可关闭',async t=>{
 const {w,api,A,events,notices}=await leaveHost(t,false,(op,{api})=>{
   if(op==='read')api.S.name='解码期间修改'
 })
 assert.equal(await w.flush('one'),'clean')
 assert.equal(await w.replace('token-B','one'),false)
 assert.equal(api.project,A)
 assert.equal(api.S.name,'解码期间修改')
 assert.equal(events.filter(op=>op==='release').length,2)
 assert.deepEqual(w.pending(),[A.name])
 assert.match(notices.at(-1),/新的修改/)
 assert.equal(document.querySelector('#app').inert,false)
 assert.equal(document.querySelector('.loadingProject'),null)
 assert.equal(await w.flush('two'),'manual')
 assert.deepEqual(w.pending(true,'two'),[A.name])
 assert.equal(await w.save(false,true),true)
 assert.deepEqual(w.pending(),[])
 assert.equal(w.confirmClose('one'),false)
 assert.equal(w.confirmClose('two'),true)
})
for(const auto of [false,true]){
 test('保存失败后不得以原检查切换或关闭 · '+(auto?'自动':'手动'),async t=>{
   const {w,api,A,events}=await leaveHost(t,auto,op=>{
     if(op==='save'||op==='autosave')throw Error('磁盘空间不足')
   })
   api.S.name='仍需保存'
   assert.equal(await w.flush('failed'),auto?'failed':'manual')
   assert.deepEqual(w.pending(true,'failed'),[A.name])
   if(!auto)assert.equal(await w.save(false,true),false)
   assert.equal(w.confirmClose('failed'),false)
   assert.equal(await w.replace('token-B','failed'),false)
   assert.equal(api.project,A)
   assert.deepEqual(w.pending(),[A.name])
   assert.equal(events.filter(op=>op==='discard').length,1)
 })
}
