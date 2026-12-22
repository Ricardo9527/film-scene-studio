// Curve interchange uses the same cubic Bézier paths and CAD units as Chisel.
import * as T from '@film/vendor/three.module.js'
import {SVGLoader} from '@film/vendor/loaders/SVGLoader.js'
import * as N from './modelNative.js'
import {canon,chain,editingVisible} from './modelGeometry.js'

export function drawingCurves(scene,selection){
 const ns=scene.models||[]
 return ns.filter(n=>n.kind==='curve'&&editingVisible(ns,n,scene.modelSolo)&&
  (!selection||selection.includes(n.id)||chain(ns,n).some(p=>selection.includes(p.id))))
}
const controlPoints=s=>[s.p0,s.p1,s.p2,s.p3]
function bounds(paths){
 const box=new T.Box3()
 for(const path of paths)for(const s of path.segments)for(const p of controlPoints(s)){
   if(![p.x,p.y,p.z].every(Number.isFinite))throw Error('图纸包含无效坐标')
   box.expandByPoint(p)
 }
 return box
}
export function exportCurves(scene,kind,selection){
 const paths=drawingCurves(scene,selection).map(n=>N.curvePath(n,scene.models)).filter(p=>p?.segments.length)
 if(!paths.length)throw Error('请选择有两个以上控制点的可见曲线')
 bounds(paths)
 if(kind==='dxf')return {text:N.writeDXF(paths),type:'application/dxf',count:paths.length}
 if(kind!=='svg')throw Error('请选择 SVG 或 DXF')
 const usable=paths.filter(p=>{
  const size=bounds([p]).getSize(new T.Vector3())
  return Math.max(size.x,size.z)>1e-6
 })
 if(usable.length!==paths.length)throw Error('曲线投影为单点，请改用三维 DXF')
 const {svg,flattened}=N.writeSVG(paths)
 return {text:svg.replace('<svg ','<svg data-film-scene="xz-m" '),type:'image/svg+xml',count:paths.length,flattened}
}
function readSVG(text){
 const xml=new DOMParser().parseFromString(text,'image/svg+xml')
 if(xml.documentElement.localName!=='svg'||xml.querySelector('parsererror'))throw Error('SVG 文档无效')
 const paths=[]
 for(const shape of new SVGLoader().parse(text).paths){
  if(shape.userData?.node?.closest?.('defs, mask, clipPath, symbol, pattern, marker'))continue
  for(const p of shape.subPaths){
   const path=N.convertDrawingPath(p.curves.flatMap(N.convertDrawingSegment),p.autoClose)
   if(path)paths.push(path)
  }
 }
 return {paths,unitScale:1,metric:xml.documentElement.getAttribute('data-film-scene')==='xz-m'}
}
export function drawings(kind,text,anchor,name){
 const raw=kind==='svg'?readSVG(text):{...N.parseDXF(text),metric:/\$INSUNITS\s+70\s+[1-9]\d*\s/.test(text)}
 const {paths}=raw
 if(!paths.length)throw Error('请使用有轮廓的 SVG 或含折线、直线、三次样条的 DXF')
 const box=bounds(paths),size=box.getSize(new T.Vector3())
 const extent=Math.max(size.x,size.y,size.z)
 if(!extent)throw Error('图纸只有重合点')
 // World drawings stay in place. Keep fitting unitless artwork to the insertion area.
 const unitScale=raw.metric?raw.unitScale:6/extent
 const {sources,curves}=N.drawingNodes({name,paths},{as:'tubes',unitScale,tubeRadius:.025,unflattenStrokes:false})
 if(!curves)throw Error('图纸没有可编辑的轮廓')
 if(sources[0].kind!=='group'){
  const parent=canon('group',name)
  for(const c of sources)if(!c.parentId)c.parentId=parent.id
  sources.unshift(parent)
 }
 sources[0].name=name
 if(!raw.metric)sources[0].position=box.getCenter(new T.Vector3()).multiplyScalar(-unitScale).add(new T.Vector3(...anchor)).toArray()
 return sources
}
