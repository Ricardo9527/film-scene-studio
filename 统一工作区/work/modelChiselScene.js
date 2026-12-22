// Model coordinates are already Chisel-local. Cameras and recorded paths live
// in separate Studio collections, so retain authored nodes alongside their
// corresponding Studio records and re-sample only an edited path.
import {Euler,Quaternion,Vector3} from '@film/vendor/three.module.js'
import * as N from './modelNative.js'
import * as G from './modelGeometry.js'
import {angles,location,outputOf,qOf} from './core.js'
import {readCameraPath} from './motion-path.js'
import {parseMesh} from './modelIO.js'
import {nodeRecipe} from 'studio-chisel/procedural-node.mjs'

const equal=(a,b)=>JSON.stringify(a)===JSON.stringify(b)
const cameraID=c=>c.chiselCamera?.node.id??c.id
const pathRole=n=>n.role==='flythroughPath'||n.role==='lookAtPath'
export function nodesOf(s){
 const nodes=structuredClone(s.models||[]),sensor=outputOf(s).sensor
 for(const c of s.cams){
  if(!c.pose)continue
  const old=c.chiselCamera
  const node=old&&equal(c.pose,old.pose)?structuredClone(old.node):{
   ...N.makeCamera(),id:cameraID(c),position:location(c.pose),aiming:false,
   rotation:new Euler().setFromQuaternion(qOf(c.pose)).toArray().slice(0,3),
   fov:360/Math.PI*Math.atan(sensor/(2*c.pose.lens))
  }
  Object.assign(node,{name:c.name||c.id,hidden:!c.enabled,locked:!!c.locked})
  nodes.push(node)
  if(old?.target&&node.lookAtId&&!G.indexOf(nodes,node.lookAtId))nodes.push(structuredClone(old.target))
 }
 for(const p of s.paths)if(p.chiselNodes){
  const nodesOfPath=structuredClone(p.chiselNodes),root=nodesOfPath.find(n=>n.role==='flythroughPath')
  root.name=p.name
  nodes.push(...nodesOfPath)
 }
 return nodes
}
export function modelsOf(nodes){
 const excluded=new Set(nodes.filter(n=>pathRole(n)||['camera','lookAtTarget'].includes(n.kind)).map(n=>n.id))
 return nodes.filter(n=>!excluded.has(n.id)&&!excluded.has(n.parentId))
}
export async function meshFiles(nodes){
 return Promise.all(nodes.map(async n=>{
  if(!n.file)return n
  const {file,url,...rest}=n
  const g=await parseMesh(file.name.toLowerCase().split('.').at(-1),await file.arrayBuffer(),true)
  const recipe=await nodeRecipe({file,format:n.format})
  return {...rest,kind:'import',asset:G.registerMesh(g),fileName:file.name,...recipe?{fsRecipe:recipe}:{}}
 }))
}
function cameraPose(n,nodes,sensor){
 const {pose}=N.resolveCamera(n,nodes,.01),[x,y,z]=pose.position
 const target=G.indexOf(nodes,n.lookAtId)
 const q=new Quaternion().setFromEuler(new Euler(...pose.rotation))
 const depth=target?new Vector3().setFromMatrixPosition(G.world(nodes,target)).distanceTo(new Vector3(x,y,z)):6
 return {x,y,z,...angles(q),lens:sensor/(2*Math.tan(n.fov*Math.PI/360)),depth:Math.max(depth,.1)}
}
export async function studioEdits(api,before,nodes){
 const {S:s}=api, draft={cams:s.cams.slice(),paths:s.paths.slice(),seq:s.seq||1,next:s.next||1}
 const models=await meshFiles(modelsOf(nodes))
 const changed=n=>!equal(n,G.indexOf(before,n.id))
 for(const c of s.cams)if(!G.indexOf(nodes,cameraID(c)))throw Error('删除机位请使用 Studio 机位管理。')
 for(const n of nodes.filter(n=>n.kind==='camera')){
  const target=G.indexOf(nodes,n.lookAtId)
  if(!changed(n)&&(!target||!changed(target))&&!G.chain(nodes,n).some(changed))continue
  const pose=cameraPose(n,nodes,outputOf(s).sensor)
  let idx=draft.cams.findIndex(c=>cameraID(c)===n.id)
  if(idx<0){
   api.studio.addPose(pose,draft,n.name)
   idx=draft.cams.length-1
  }
  draft.cams[idx]={...draft.cams[idx],pose,name:n.name,enabled:!n.hidden,locked:!!n.locked,chiselCamera:{node:n,target,pose}}
 }
 for(const n of nodes.filter(n=>n.role==='flythroughPath')){
  const graph=nodes.filter(v=>v.id===n.id||v.parentId===n.id||v.id===n.lookAtPathId||v.parentId===n.lookAtPathId&&!!n.lookAtPathId)
  const idx=draft.paths.findIndex(p=>p.chiselNodes?.some(v=>v.id===n.id)),old=draft.paths[idx]
  if(old&&equal(graph,old.chiselNodes))continue
  const p=sampleChiselPath(nodes,n,graph,old?.id??draft.seq++)
  if(old)draft.paths[idx]=p
  else draft.paths.push(p)
 }
 if(!s.pid&&draft.paths.length)draft.pid=draft.paths[0].id
 return {models,draft}
}
export function sampleChiselPath(nodes,n,graph,id){
  const tracks=N.tracks(nodes,n.id),curve=N.pathOf(nodes,n.id),fps=N.frameRate(tracks)
  const cameras=Array.from({length:N.frameCount(tracks)},(_,i)=>{
   const shot=N.samplePath(tracks,i,null,curve),fy=360/Math.tan(shot.fov*Math.PI/360)
   return {intrinsics:{width:1280,height:720,fx:fy,fy,cx:640,cy:360},extrinsics:{coordinateSystem:'rub',position:shot.position,quaternion:N.orientation(shot)}}
  })
  const p=readCameraPath({cameras,fps},n.name,id,{depth:6})
  p.chiselNodes=graph
  return p
}
