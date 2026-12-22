// Check the surface, not only the saved parameter values. All cases use the
// geometry, CSG and walking code linked into the offline prototype.
import assert from 'node:assert/strict'
import {bundle,checksum} from './model-run.mjs'
const G=await bundle("export * from './modelGeometry.js';export * from './modelCollision.js';export * as N from './modelNative.js';export * as T from '@film/vendor/three.module.js'")
const {N,T}=G
const point=(...p)=>new T.Vector3(...p)
const near=(value,expected,tol=1e-5)=>assert.ok(Math.abs(value-expected)<tol,value+' vs '+expected)
const box=(id,x=0,params={},extras={})=>{
 const [n]=G.construct('box',[x,0,0]);n.id=id
 Object.assign(n.params,params);return Object.assign(n,extras)
}
const shape=n=>G.solid(n,[n])
const scene=(models,opts={})=>new G.ModelCache().get({models,...opts})
const visible=o=>{const items=[];o.traverseVisible(m=>{if(m.isMesh)items.push(m)});return items}
function volume(g){
 const p=g.attributes.position,idx=g.index
 const v=i=>point().fromBufferAttribute(p,idx?.getX(i)??i)
 let v6=0
 for(let j=0;j<(idx?.count??p.count);j+=3)v6+=v(j).dot(v(j+1).cross(v(j+2)))
 return Math.abs(v6/6)
}
function rays(root){
 return new T.Raycaster(point(0,0,6),point(0,0,-1)).intersectObject(root,true).filter(h=>h.object.visible).map(r=>r.distance)
}
function placement(o){
 const v=point();o.getWorldPosition(v);return v.toArray().map(x=>+x.toFixed(5))
}
function walk(root,x=0){
 const rig={camera:new T.PerspectiveCamera(),orbitPivot:point(0,1.7,-2)}
 rig.camera.position.set(x,1.7,-1)
 G.resolveWalkCollision(rig,root,point(x,1.7,2),1.7)
 near(rig.orbitPivot.z,rig.camera.position.z-1)
 return rig.camera.position.z
}
try{
 for(const key of ['box','capsule','cylinder','dome','spheroid','torus']){
   const [n]=G.construct(key,[0,0,0])
   const limit=N.clampShape(key,n.params,'thickness',Infinity)
   const base=shape(n),half=shape({...n,params:{...n.params,thickness:limit/2}})
   assert.ok(half.attributes.shellSide.array.some(s=>s>.5),key+' has no inner wall')
   assert.ok(volume(half)>0&&volume(half)<volume(base))
   assert.deepEqual(half.boundingBox,base.boundingBox)
   const full=shape({...n,params:{...n.params,thickness:limit}})
   near(volume(full),volume(base))
   for(const csg of ['cut','intersect']){
     const saved={...n,csg,params:{...n.params,thickness:limit/2}}
     near(volume(shape(saved)),volume(base))
     assert.equal(saved.params.thickness,limit/2)
   }
 }
 console.log('PASS 六种基本体内腔、外形、厚度上限与切割/相交实心')
 const body=box('body',0,{width:2.7,height:2.4,depth:3,thickness:.2,filletX:.16,filletY:.16,filletZ:.16})
 const inside=scene([{...body,seeInside:true}]).root
 near(rays(scene([body]).root)[0],4.5)
 near(rays(inside)[0],7.3)
 assert.equal(visible(inside)[0].material.side,T.BackSide)
 assert.equal(visible(scene([body]).root)[0].material.side,T.DoubleSide)
 const make=(v={})=>box('cube',0,{filletX:.15,filletY:.15,filletZ:.15,seed:3,...v})
 const base=checksum(shape(make()))
 for(const [k,v] of Object.entries({squash:.3,taper:.3,bulge:-.33,lean:12.5,sag:.21,wobble:.12,chisel:.24,filletX:.24,filletY:.2,filletZ:.33,shading:1,chamfer:1})){
  assert.notEqual(checksum(shape(make({[k]:v}))),base,k)
 }
 const bulges=[0,1,2,3,4].map(bulgeCurve=>checksum(shape(make({bulge:.32,bulgeHeight:.65,bulgeCurve}))))
 assert.equal(new Set(bulges).size,5)
 assert.notEqual(checksum(shape(make({bulge:.32,bulgeHeight:.18}))),bulges[0])
 const chip=seed=>checksum(shape(make({chisel:.33,seed})))
 assert.equal(chip(42),chip(42));assert.notEqual(chip(42),chip(43))
 const grouped=[box('group-test')]
 G.changeShape(grouped,grouped[0],{action:'setShapeParameters',parameters:{majorAxisFillet:.2,minorAxisFillet:.1}})
 assert.deepEqual(['filletX','filletY','filletZ'].map(k=>grouped[0].params[k]),[.2,.1,.2])
 assert.notEqual(checksum(shape(grouped[0])),checksum(shape(box('plain'))))
 console.log('PASS 查看内部前后中心深度 4.500 → 7.300 m，倒角、着色、轴分组、形变、五种鼓出曲线与种子')
 for(const parent of [undefined,'scope']){
   const group=parent?[{...G.canon('group','scope'),id:parent}]:[]
   for(const role of [undefined,'union']){
     const a=box('first',0,{},{parentId:parent,csg:role})
     const b=box('second',.25,{thickness:.2},{parentId:parent,csg:'cut'})
     const nodes=[...group,a,b]
     const cut=scene(nodes),result=visible(cut.root)
     assert.equal(result.length,1);near(result[0].geometry.boundingBox.max.x,-.25,.0003)
     assert.equal(cut.objects.get('second').children[0].userData.collider,false)
     assert.equal(G.cloudBounds(cut.objects.get('second')).isEmpty(),false)
     const overlap=visible(scene([...group,a,{...b,csg:'intersect'}]).root)
     assert.equal(overlap.length,1);near(overlap[0].geometry.boundingBox.min.x,-.25,.0003)
     const hidden=visible(scene([...group,a,{...b,hidden:true}]).root)
     near(volume(hidden[0].geometry),1)
     const solo=visible(scene(nodes,{modelSolo:['second']}).root)
     assert.equal(solo.length,1);assert.equal(solo[0].userData.id,'second')
   }
 }
 const noBase=box('cut',0,{},{csg:'cut'})
 assert.ok(G.csgNoBase([noBase]).has(noBase.id))
 assert.equal(visible(scene([noBase]).root).length,0)
 const ordered=visible(scene([noBase,box('later')]).root)
 assert.equal(ordered.length,1);near(volume(ordered[0].geometry),1)
 console.log('PASS 根级与组内单体布尔、空基底、列表次序、显隐及独显')
 const radial=box('radial',1,{},{repeat:{radialAxis:'y',radialCount:3,radialSweep:180,radialClip:false}})
 assert.deepEqual(visible(scene([radial]).root).map(placement),[[1,0,0],[.5,0,-.86603],[-.5,0,-.86603]])
 const pivot=box('pivot',2),source=box('seed',4,{},{repeat:{mirror:['x'],origin:'node',originNodeId:pivot.id,originOffset:[.5,0,0]}})
 const cams=scene([pivot,source])
 assert.deepEqual(visible(cams.objects.get(source.id)).map(placement),[[4,0,0],[1,0,0]])
 const clones=G.duplicates([pivot,source],[pivot.id,source.id])
 assert.equal(clones.copies[1].repeat.originNodeId,clones.copies[0].id)
 const parent={...G.canon('group','parent',[2,0,0]),id:'parent',rotation:[0,Math.PI/2,0]}
 const child=box('child',1,{},{parentId:parent.id,repeat:{mirror:['x'],origin:'world'}})
 assert.deepEqual(visible(scene([parent,child]).root).map(placement),[[2,0,-1],[-2,0,-1]])
 const local={...child,repeat:{mirror:['x']}}
 assert.deepEqual(visible(scene([parent,local]).root).map(placement),[[2,0,-1],[2,0,1]])
 const clip=box('clip',0,{},{repeat:{mirror:['x'],mirrorClip:true}})
 const s=scene([clip])
 const parts=visible(s.root);assert.equal(parts.length,2)
 near(parts[0].geometry.boundingBox.min.x,0,.0002);near(volume(parts[0].geometry),.5,.0002)
 const fan=box('fan',0,{},{repeat:{radialAxis:'y',radialCount:4,radialClip:true}})
 const fanParts=visible(scene([fan]).root)
 assert.equal(fanParts.length,4);near(volume(fanParts[0].geometry),.25,.0004)
 const ref=box('guide',0),fixed=box('seed',0,{}, {repeat:{mirror:['x'],mirrorClip:true,origin:'node',originNodeId:'guide'}})
 const state={models:[ref,fixed]},cache=new G.ModelCache()
 near(visible(cache.get(state).objects.get('seed'))[0].geometry.boundingBox.min.x,0,.0002)
 state.models=[{...ref,position:[.2,0,0]},fixed]
 near(visible(cache.get(state).objects.get('seed'))[0].geometry.boundingBox.min.x,.2,.0002)
 console.log('PASS 镜像与径向的父级、世界、自定义原点、偏移、引用复制、裁剪和动态缓存')
 const wall=box('walk',0,{height:2,width:3},{position:[0,1,0]})
 near(walk(scene([wall]).root),.83,.001)
 near(walk(scene([{...wall,useCollider:false}]).root),-1)
 near(walk(scene([{...wall,hidden:true}]).root),-1)
 const opening=box('opening',0,{height:3,depth:2,width:1.2},{position:[0,1.5,0],csg:'cut'})
 const hole=scene([wall,opening])
 near(walk(hole.root),-1);near(walk(hole.root,1.05),.83,.001)
 const lower=box('knee',0,{height:.8,width:2},{position:[0,.4,0]})
 assert.ok(walk(scene([lower]).root)>.7)
 console.log('PASS 奔跑胶囊体，碰撞开 0.83 m、关 -1 m，穿门洞、挡边墙和低矮障碍物')
 const openingWall=G.construct('wall',[0,0,0],null,[[-2.5,0,0],[2.5,0,0]]),door=G.makeOpening(openingWall,openingWall[0],true)
 Object.assign(door,{width:1.5,height:2.4})
 const permitted=scene(openingWall).root
 near(walk(permitted),-1)
 const blocked=structuredClone(openingWall);blocked.at(-1).walkThrough=false
 const closed=scene(blocked).root
 near(walk(closed),.48,.001)
 assert.deepEqual(visible(closed).map(m=>checksum(m.geometry)),visible(permitted).map(m=>checksum(m.geometry)))
 assert.deepEqual(rays(closed),rays(permitted))
 console.log('PASS 门洞默认通行，禁行时 Z = 0.48 m，隐形阻挡不进入画面和几何')

 for(const k of ['roof','room']){
  const nodes=G.construct(k,[0,0,0]),n=nodes[0],before=G.solid(n,nodes)
  n.cap.tiles={kind:'barrel',width:.22,exposure:.3,thickness:.03,length:.42}
  const after=G.solid(n,nodes)
  assert.ok(after.attributes.position.count>before.attributes.position.count)
 }
 console.log('PASS 屋顶与房间筒瓦几何')
}catch(e){console.error(e.message,e.stack?.split('\n').slice(0,10).map(v=>v.slice(-155)));process.exitCode=1}
