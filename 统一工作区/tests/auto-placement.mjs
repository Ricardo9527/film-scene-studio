// Local worker contract and product invariants. No pictures, credits, or network.
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {bundle} from './model-run.mjs'
const kit=await bundle(`
 export {snapshotForPlan} from './planCapture.js'
 export {solve} from './cameraPlanWorker.js'
 export {ModelCache} from './modelGeometry.js'
 export * as T from '@film/vendor/three.module.js'
 export {setLength,lengthValue} from './cameraReadout.js'
 export {qOf,forward,location} from './core.js'
`)
const {T,snapshotForPlan,solve,ModelCache,setLength,lengthValue,forward,location}=kit
const example=JSON.parse(readFileSync(new URL('./model-example.json',import.meta.url)))
const group=new ModelCache().get(structuredClone(example)).root
const cams=example.cameras.map((v,i)=>({...v,id:String(i+1),identity:'seed'+i,locked:!i,enabled:true}))
const project={cams,group,nodes:example.models,refs:[],ground:true,count:6,format:0}
function test(input,phases=[]){
 const packet=snapshotForPlan(input)
 const out=solve(structuredClone(packet),x=>phases.push(x))
 assert.ok(out.poses.length<=input.count)
 for(const p of out.poses){
   for(const v of Object.values(p))assert.ok(Number.isFinite(v))
   assert.ok(p.lens>0&&p.depth>0)
   if(input.ground)assert.ok(p.y>=.59999)
 }
 assert.equal(new Set(out.poses.map(p=>JSON.stringify(location(p)))).size,out.poses.length)
 return out
}
const baseline=structuredClone(cams),before=[]
group.traverseVisible(o=>{if(o.isMesh)before.push([o,o.geometry.index,o.geometry.boundsTree,o.raycast])})
const phases=[]
const a=test(project,phases)
assert.deepEqual(phases,['surface','candidate','rank'])
assert.equal(a.poses.length,6)
assert.deepEqual(a.stats.findings,[])
assert.ok(a.stats.before>0&&a.stats.after>a.stats.before)
assert.ok(a.poses.some(p=>p.pitch<=-20&&p.y>=2.2))
assert.deepEqual(cams,baseline)
for(const [o,index,tree,rc] of before){
 assert.equal(o.geometry.index,index)
 assert.equal(o.geometry.boundsTree,tree)
 assert.equal(o.raycast,rc)
}
assert.deepEqual(test(project).poses,a.poses)
const again=test({...project,cams:[...cams,...a.poses.map((pose,i)=>({pose,enabled:true,id:'plan'+i}))]})
for(const p of again.poses)assert.ok(!a.poses.some(q=>JSON.stringify(location(p))===JSON.stringify(location(q))))
assert.ok(again.stats.before>=a.stats.after)
console.log('PASS 光廊已有 6 台、锁定项、重复布置、有效俯拍和原网格不变',a.stats)
const empty={cams:[],refs:[],count:5,format:0,ground:true}
assert.deepEqual(test(empty).poses,[])
for(const n of [0,-1,.5,NaN,Infinity])assert.throws(()=>test({...empty,count:n}),/正整数/)
const K={width:128,height:72,cx:64,cy:36,fx:104,fy:104}
const testCam={x:0,y:1.7,z:5,yaw:0,pitch:0,roll:0,depth:5,lens:29.25}
const pixels=new Float32Array(K.width*K.height).fill(5)
const view={no:'a',K,d:pixels,pose:testCam}
const cloud={...empty,refs:[view],cams:[{pose:testCam,asset:'img',id:'a',enabled:true,locked:true}]}
assert.deepEqual(test({...cloud,refs:[{...view,d:new Float32Array(pixels.length)}]}).poses,[])
assert.deepEqual(test({...cloud,refs:[{...view,K:{...K,fx:0}}]}).poses,[])
for(const format of [0,1,2,3]){
 const record=test({...cloud,format})
 assert.ok(record.poses.length>0)
 assert.ok(record.stats.after>0)
 assert.ok(record.detail.every(v=>v[1]>=40))
 const dot=record.poses[0]
 assert.ok(dot.z>0&&dot.z<5)
 assert.ok(record.detail.every(v=>v[4]>0))
 console.log('PASS 单图起步',format,record.poses.length)
}
assert.equal(pixels.byteLength,128*72*4)
const block=new T.Mesh(new T.BoxGeometry(8,5,.2),new T.MeshBasicMaterial())
block.position.set(0,1.8,-.1)
const hidden=block.clone();hidden.visible=false
const testGroup=new T.Group();testGroup.add(block,hidden)
const same=test({...cloud,group:testGroup})
assert.equal(same.stats.matched,same.stats.points)
assert.equal(same.stats.cloud,0)
const behind=test({...cloud,group:testGroup,refs:[{...view,d:pixels.map(()=>6)}]})
assert.ok(behind.stats.behind>0)
const nearer=test({...cloud,group:testGroup,refs:[{...view,d:pixels.map(()=>4)}]})
assert.ok(nearer.stats.cloud>0)
assert.equal(snapshotForPlan({...cloud,group:testGroup}).meshes.length,1)
const instanced=new T.InstancedMesh(block.geometry,block.material,2)
instanced.setMatrixAt(0,new T.Matrix4().makeTranslation(0,1.7,-.1))
instanced.setMatrixAt(1,new T.Matrix4().makeTranslation(10,1.7,-.1))
const packet=snapshotForPlan({...empty,group:instanced})
assert.equal(packet.meshes.length,2)
assert.equal(packet.geometry.length,1)
assert.notDeepEqual(packet.meshes[0].matrix,packet.meshes[1].matrix)
console.log('PASS 白模同面合并、后方剔除、前方保留、隐藏物体与实例矩阵')
const centre=p=>new T.Vector3(...location(p)).addScaledVector(forward(p),p.depth)
const pose={...testCam,pitch:-15,yaw:79,roll:-22}
const closer=setLength(pose,'distance',2,'metric')
assert.ok(centre(pose).distanceTo(centre(closer))<1e-9)
assert.equal(closer.depth,2)
assert.equal(setLength(pose,'height',10,'imperial').y,3.048)
assert.equal(lengthValue(setLength(pose,'distance',19,'imperial'),'distance','imperial'),19)
assert.ok(setLength(pose,'distance',0,'metric').depth>0)
console.log('PASS 机高、沿光轴推拉与英尺换算')
