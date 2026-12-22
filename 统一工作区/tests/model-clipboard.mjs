import {test} from 'node:test'
import assert from 'node:assert/strict'
import {bundle} from './model-run.mjs'
import {createHistory} from '../work/history.js'

const {model,T,canon,construct,meshFor,registerMesh,attachMask,meshBatch,assetData,readMeshBatches}=await bundle(`
 export {default as model} from './model.js'
 export * as T from '@film/vendor/three.module.js'
 export * from './modelGeometry.js'
 export {readMeshBatches} from './projectMeshes.js'`)
globalThis.CSS={escape:x=>x}
const noop=()=>{}
const scene=(models=[],id='s')=>({id,models,cams:[],paths:[],selection:{type:'free'}})
const imported=(asset,name='A mesh')=>({...canon('import',name,[3,0,2]),asset})
function fixture(t){
 const messages=[]
 const api={U:{left:'objects',layer:'geo'},$:()=>null,hidePop:noop,render:noop,
   leftHTML:noop,rightHTML:noop,redraw:noop,toastMsg:m=>messages.push(m),
   remember:label=>history.remember(label,api.S)}
 const history=createHistory(()=>api.project)
 const m=api.model=model(api)
 const key=(code,altKey=false)=>assert.equal(m.keyboard({code,metaKey:true,altKey,target:{closest:()=>null,matches:()=>false}}),true)
 const select=s=>{api.S=s;api.scenes[s.id]=s}
 function switchTo(s,modelData=[]){
   const project={id:'same-project-id',scenes:{[s.id]:s},current:s.id}
   const batch=meshBatch()
   for(const items of readMeshBatches({project,modelData}))m.restore(items,batch.register)
   batch.activate();batch.commit();history.clear()
   api.project=project;api.scenes=project.scenes;select(s)
 }
 switchTo(scene())
 t.after(()=>meshBatch().commit())
 const undo=(back=true)=>select(history.step(back,api.S).data)
 const reopen=()=>{
   const bundle=JSON.parse(JSON.stringify({s:api.S,modelData:[m.serialize()]}))
   switchTo(bundle.s,bundle.modelData)
 }
 return {api,m,messages,key,switchTo,select,undo,reopen}
}
function source(){
 const g=new T.BoxGeometry(20,2,3)
 attachMask(g,{width:2,height:1,alpha:new Uint8Array([255,30]),uv:g.attributes.uv.array,
   cutout:new Uint8Array(g.attributes.position.count).fill(1),threshold:.6,
   wrapS:T.ClampToEdgeWrapping,wrapT:T.RepeatWrapping})
 return imported(registerMesh(g))
}
for(const collision of [false,true])for(const cut of [false,true]){
 test((cut?'剪切':'复制')+'后切换工程，目标'+(collision?'有同 ID 不同网格':'无原网格')+'，重复粘贴、撤销与重开',t=>{
   const {api,m,messages,key,switchTo,undo,reopen}=fixture(t)
   const n=source(),g=meshFor(n.asset),initial=assetData(n.asset)
   let disposals=0
   g.addEventListener('dispose',()=>disposals++)
   api.S.models=[n];m.select([n.id])
   key(cut?'KeyX':'KeyC')
   if(cut){assert.equal(api.S.models.length,0);undo();assert.equal(api.S.models[0].asset,n.asset);undo(false)}
   const other={...n,name:'B mesh'}
   const data=assetData(registerMesh(new T.BoxGeometry(4,3,2)))
   switchTo(scene(collision?[other]:[]),collision?[[{...data,id:n.asset}]]:[])
   assert.equal(disposals,1)
   key('KeyV',true)
   assert.equal(api.S.models.length,+collision)
   assert.match(messages.at(-1),/链接实例/)
   key('KeyV')
   const pasted=api.S.models.at(-1)
   assert.equal(pasted?.name,n.name,messages.at(-1))
   assert.notEqual(pasted.id,n.id)
   assert.notEqual(pasted.asset,n.asset)
   assert.deepEqual(pasted.position,n.position)
   assert.deepEqual(assetData(pasted.asset),{...initial,id:pasted.asset})
   const mesh=meshFor(pasted.asset)
   assert.equal(m.find(pasted.id).children[0].geometry,mesh)
   assert.equal(mesh.boundingBox.max.x,10)
   if(collision)assert.equal(meshFor(n.asset).boundingBox.max.x,2)
   undo();assert.equal(api.S.models.length,+collision)
   undo(false);assert.equal(api.S.models.at(-1).asset,pasted.asset)
   key('KeyV');assert.equal(api.S.models.at(-1).asset,pasted.asset)
   assert.equal(meshFor(pasted.asset),mesh)
   reopen()
   assert.deepEqual(assetData(pasted.asset),{...initial,id:pasted.asset})
   m.action('md:paste')
   assert.equal(api.S.models.at(-1).asset,pasted.asset)
   assert.equal(m.serialize().length,1+Number(collision))
 })
}
test('同工程跨场景共享，跨工程保留组内实例、普通物体和多处引用，外部实例不可串用',t=>{
 const {api,m,key,select,switchTo,messages}=fixture(t)
 const group=canon('group','group',[0,1,2]),n=source(),g=meshFor(n.asset)
 const instance={...canon('instance','link'),sourceId:n.id}
 const [shape]=construct('box',[0,0,0])
 api.S.models=[group,...[n,imported(n.asset),instance,shape].map(v=>({...v,parentId:group.id}))]
 m.select([group.id]);key('KeyC');key('KeyV',true)
 assert.equal(api.S.models.at(-1).sourceId,group.id,messages.at(-1))
 select(scene([],'second'));key('KeyV')
 const a=api.S.models.find(v=>v.kind==='import')
 assert.equal(a.asset,n.asset)
 assert.equal(m.find(a.id).children[0].geometry,g)
 switchTo(scene());key('KeyV')
 const [root,first,second,linked,cube]=api.S.models
 assert.equal(first.parentId,root.id)
 assert.equal(first.asset,second.asset)
 assert.equal(linked.sourceId,first.id)
 assert.equal(cube.shape,'box')
 assert.equal(m.serialize().length,1)
 m.select([linked.id]);key('KeyC')
 switchTo(scene([{...shape,id:first.id}]))
 key('KeyV')
 assert.equal(api.S.models.length,1)
 assert.match(messages.at(-1),/链接实例/)
 m.select([first.id]);key('KeyC');switchTo(scene());key('KeyV')
 assert.equal(api.S.models[0].shape,'box')
})
test('粘贴被取消时释放临时网格，不产生撤销记录，再试可成功',t=>{
 const {api,m,key,switchTo}=fixture(t)
 const n=source()
 api.S.models=[n];m.select([n.id]);key('KeyC')
 switchTo(scene())
 const dispose=t.mock.method(T.BufferGeometry.prototype,'dispose')
 const remember=t.mock.method(api,'remember')
 api.S.movie=true;api.motion={busy:true}
 key('KeyV')
 assert.equal(dispose.mock.callCount(),1)
 assert.equal(remember.mock.callCount(),0)
 assert.equal(api.S.models.length,0)
 api.S.movie=false
 key('KeyV')
 assert.equal(remember.mock.callCount(),1)
 assert.equal(meshFor(api.S.models[0].asset).boundingBox.max.x,10)
 assert.notEqual(meshFor(api.S.models[0].asset),dispose.mock.calls[0].this)
})
test('重映射后的 ID 再遇其他工程同几何不同遮罩时，保留两种遮罩',t=>{
 const {api,m,key,switchTo}=fixture(t)
 const n=source()
 api.S.models=[n];m.select([n.id]);key('KeyC')
 switchTo(scene());key('KeyV')
 const original=api.S.models[0],data=assetData(original.asset)
 const changed=structuredClone(data)
 changed.mask.threshold=.2
 switchTo(scene([original]),[[changed]])
 key('KeyV')
 const pasted=api.S.models[1]
 assert.notEqual(pasted.asset,original.asset)
 assert.equal(assetData(original.asset).mask.threshold,.2)
 assert.equal(assetData(pasted.asset).mask.threshold,.6)
 key('KeyV')
 assert.equal(api.S.models[2].asset,pasted.asset)
 assert.equal(m.serialize().length,2)
 switchTo(scene([original]),[[data]])
 key('KeyV')
 assert.equal(api.S.models[1].asset,original.asset)
})
