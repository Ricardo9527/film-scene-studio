// Reuse Chisel's capsule, triangle octree, sliding and stair handling. The
// Viewfinder rig owns velocity, jump integration and the observer pivot.
import {Mesh,Vector3} from '@film/vendor/three.module.js'
import {openingBarriers,createWalkCollider,separateCapsule,settleGround,walkRadius} from './modelNative.js'

const colliders=new WeakMap(),walkScenes=new WeakMap()
export function registerWalkScene(root,nodes){walkScenes.set(root,nodes)}
export function walkCollider(root){
 let entry=colliders.get(root)
 if(entry)return entry
 root.updateMatrixWorld(true)
 const meshes=[],nodes=walkScenes.get(root)||[]
 const walls=new Map(nodes.filter(n=>n.kind==='wall').map(n=>[n.id,n]))
 const barriers=new Map()
 root.traverseVisible(o=>{
   if(!o.isMesh||o.userData.helper||o.userData.collider===false)return
   meshes.push(o)
   const wall=walls.get(o.userData.source||o.userData.id)
   if(!wall)return
   // Match the original wall's separate invisible opening barriers. They
   // follow each copy but never enter the render, ID, depth or GLB scene.
   if(!barriers.has(wall))barriers.set(wall,openingBarriers(wall,nodes))
   for(const g of barriers.get(wall)){
     const obstacle=new Mesh(g,o.material)
     obstacle.matrixAutoUpdate=false;obstacle.matrix.copy(o.matrixWorld)
     meshes.push(obstacle)
   }
 })
 // Keep holes real, even in small objects and detailed Boolean results.
 const collider=createWalkCollider(()=>false,()=>true,0,{propBoxes:false,boxColliderTriangles:Infinity})
 collider.setContents(meshes)
 colliders.set(root,collider)
 return collider
}
export function resolveWalkCollision(rig,root,start,eye=1.7){
 const pos=rig.camera.position,goal=pos.clone(),delta=goal.clone().sub(start)
 if(!delta.lengthSq())return
 const world=walkCollider(root)
 const state={moveVelocity:delta.clone().setY(0).normalize().multiplyScalar(rig.velocity?.length?.()||1),
  lastWalkPosition:start.clone(),orbitTarget:new Vector3(),isJumping:rig.jumpTime!=null,jumpVelocity:0}
 // Subdivide long input deltas by body radius, so even a thin wall blocks
 // the camera after a large frame interval.
 const steps=Math.ceil(delta.length()/(walkRadius*.5))
 pos.copy(start)
 delta.divideScalar(steps)
 for(let i=0;i<steps;i++){
   pos.add(delta)
   separateCapsule(pos,state,eye,world)
   if(rig.jumpTime==null)settleGround(pos,state,eye,0,world)
 }
 rig.orbitPivot.add(pos.clone().sub(goal))
 rig.camera.updateMatrixWorld()
}
