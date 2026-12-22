// Setter adapter for the field descriptors from Film Scene's ChiselOriginal.
// The caller owns the transaction and supplies a fresh, editable list for each
// preview/commit. The source field callbacks perform unit conversions, derive
// conditional parameters and preserve the per-node values in mixed selections.
import * as N from './modelNative.js'
import {alignedEdits} from './nativeFields.js'
import {indexOf,locked} from './modelGeometry.js'

const clamp01=value=>Math.min(1,Math.max(0,value))
const derive=(value,n)=>typeof value==='function'?value(n):value
function setProperty(n,k,v){
 if(v===undefined)delete n[k]
 else n[k]=v
}
function applyPoint(point,change){
 const next={...point,...change}
 if('radius' in change)next.radius=N.clampPointRadius(change.radius)
 if('tension' in change)next.tension=N.clampPointTension(change.tension)
 return next
}

// Keep grounded point elevation, square corners and aligned wall bearings
// through the same native post-processing as the original transform tool.
export function applyPointTransforms(ns,before,entries){
 if(!entries.size)return
 for(const [id,xf] of alignedEdits(entries,before)){
  const old=indexOf(before,id),next=indexOf(ns,id)
  if(!next||old?.kind!=='curvePoint')continue
  if(locked(before,old))throw Error('对齐点已锁定，请先解锁')
  if(![...xf.position,...xf.rotation,...xf.scale].every(Number.isFinite)||xf.scale.some(v=>Math.abs(v)<1e-6))throw Error('控制点变换无效')
  Object.assign(next,xf)
 }
}

export function constructionActions(ns,context={}){
 const index=new Map(ns.map((n,i)=>[n.id,i]))
 const get=id=>ns[index.get(id)]
 function update(ids,kinds,fn){
  const wanted=Array.isArray(ids)?ids:[ids]
  for(const id of wanted){
   const i=index.get(id),node=ns[i]
   if(!node||!kinds.includes(node.kind))continue
   // Leave callback captures intact when both change and commit run.
   const next=fn(node)
   if(next?.id!==id||next.kind!==node.kind)throw Error('属性节点已经变化')
   ns[i]=next
  }
 }
 const wall=(ids,fn)=>update(ids,['wall'],fn)
 const curve=(ids,fn)=>update(ids,['curve'],fn)
 function apply(k,value,n){
  const next={...n}
  setProperty(next,k,derive(value,n))
  return next
 }
 function patch(ids,kind,key,value){
  update(ids,[kind],n=>apply(key,value,n))
 }
 const bind=(kind,key)=>(ids,value)=>patch(ids,kind,key,value)
 function setWallParams(id,params){
  const n=get(id)
  wall(n?.kind==='instance'?n.sourceId:id,wall=>({...wall,...params}))
 }
 function setWallParamsBatch(entries,transforms=[]){
  for(const {id,params} of entries)setWallParams(id,params)
  if(transforms.length){
   if(context.setTransforms)context.setTransforms(transforms)
   else for(const {id,transform} of transforms){
    const n=get(id)
    if(n&&transform)ns[index.get(id)]={...n,...transform}
   }
  }
 }
 function setCurveClosed(ids,closed){
  update(ids,['curve','wall'],n=>{
   if(n.closed===closed)return n
   const next={...n,closed}
   if(closed&&n.kind==='curve'&&n.tube)next.tube=N.closeTube(n.tube)
   return next
  })
 }
 function setCurvePointShape(ids,change){
  const linked=change.radius!==undefined||change.chamfer!==undefined
  update(linked?N.cornerPeers(ids,ns):ids,['curvePoint'],p=>{
   if(locked(ns,p))throw Error('关联拐角已锁定，请先解锁')
   return applyPoint(p,change)
  })
 }
 function setCurveLoft(ids,value){
  curve(ids,n=>{
   const next=apply('loft',value,n)
   if(next.loft)delete next.revolve
   return next
  })
 }
 function setCurveRoad(ids,value){
  // Unlike the other updater functions, road callbacks consume the road itself.
  curve(ids,n=>apply('road',derive(value,n.road),n))
 }
 function setRoomSlab(ids,slab,value){
  if(slab!=='floor'&&slab!=='ceiling')throw Error('无效的楼板类型')
  patch(ids,'wall',slab,value)
 }
 function setRoomTrim(ids,junction,value){
  const key=junction==='floor'?'floorTrim':'ceilingTrim'
  wall(ids,n=>{
   const trim=derive(value,n)
   return apply(key,trim&&trim.kind!=='none'?trim:undefined,n)
  })
 }
 function setWindows(ids,value){
  update(ids,['window'],n=>derive(value,n))
 }
 const setCurveTube=bind('curve','tube')
 const setCurveRevolve=bind('curve','revolve')
 const setRoomCap=bind('wall','cap')
 const setWallParapet=bind('wall','parapet')
 const setWallHeightStops=bind('wall','heightStops')
 const setBlendRadius=(ids,value)=>patch(ids,'group','blendRadius',clamp01(value))
 const setWallFacing=(ids,value)=>wall(ids,n=>({...n,...value}))
 function setTerrainStamps(id,stamps){
  const node=get(id)
  if(node?.shape==='terrain'&&!node.geo)setProperty(node,'stamps',stamps?.length?stamps:undefined)
 }
 function setTerrainFeatures(id,terrainFeatures){
  const node=get(id)
  if(node?.shape==='terrain'&&!node.geo)setProperty(node,'terrainFeatures',terrainFeatures?.features?.length?terrainFeatures:undefined)
 }
 return {
  setWallParamsBatch,previewWallParams:setWallParams,
  setWallGrounded:bind('wall','grounded'),setWallAligned:bind('wall','aligned'),
  setWallHeightMode:bind('wall','heightMode'),setWallFacing,
  setWallHeightStops,previewWallHeightStops:setWallHeightStops,
  setWallParapet,previewWallParapet:setWallParapet,
  setRoomSlab,previewRoomSlab:setRoomSlab,
  setRoomCap,previewRoomCap:setRoomCap,
  setRoomTrim,previewRoomTrim:setRoomTrim,
  setWindow:setWindows,previewWindow:setWindows,setWindows,previewWindows:setWindows,
  setCurveClosed,setCurveGrounded:bind('curve','grounded'),setCurveRoad,setCurveLoft,
  setCurveRevolve,previewCurveRevolve:setCurveRevolve,
  setCurveTube,previewCurveTube:setCurveTube,setCurveTubes:setCurveTube,previewCurveTubes:setCurveTube,
  setCurvePointShape,previewCurvePointShape:setCurvePointShape,
  setTerrainFeatures,setTerrainStamps,previewTerrainStamps:setTerrainStamps,
  setBlendRadius,previewBlendRadius:setBlendRadius,
  // The host owns transient tools, selection and the radius editor. These
  // preferences must not become persistent, undoable edits on a model node.
  nodeSampling:context.nodeSampling??null,
  sampleNodeForTubeSection:context.sampleNodeForTubeSection,
  sampleNodeForTubeSectionEnd:context.sampleNodeForTubeSectionEnd,
  startAddPoint:context.startAddPoint,selectPathPoints:context.selectPathPoints,
  tubeWidthEditor:context.tubeWidthEditor??'stops',setTubeWidthEditor:context.setTubeWidthEditor
 }
}

export function sampleTubeSection(ns,sampling,targetID){
 const {nodeIds,purpose}=sampling||{}
 if(!['tubeSection','tubeSectionEnd'].includes(purpose)||!nodeIds?.length)return false
 const target=ns.find(n=>n.id===targetID)
 if(nodeIds.includes(targetID)||!N.tubeProfile2D(target,ns))throw Error('请选择另一条围成面积的闭合曲线')
 const seen=new Set(),pending=[target]
 while(pending.length){
  const n=pending.pop()
  if(!n||seen.has(n.id))continue
  if(nodeIds.includes(n.id))throw Error('截面不能循环引用')
  seen.add(n.id)
  for(const id of [n.tube?.section,n.tube?.sectionEnd,...(n.loft?.through||[])])if(id)pending.push(indexOf(ns,id))
 }
 const key=purpose==='tubeSection'?'section':'sectionEnd'
 constructionActions(ns).setCurveTubes(nodeIds,n=>n.tube?{...n.tube,[key]:targetID}:undefined)
 return true
}
