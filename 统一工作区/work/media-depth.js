import {encodeZ,toBytes} from './resources.js'

// A file lives in its source camera's depth units. Only the scene placement
// (and each of its saved versions) contributes an additional scale.
export const scaleOf=p=>Number.isFinite(p?.scale)&&p.scale>0?p.scale:1
export function placedCamera(a,c){
 const prior=c.asset===a.id?c:c.placements?.[a.id]
 const pose=prior?.pose||a.pose||c.pose
 return {id:c.id,asset:a.id,identity:c.identity,pose:structuredClone(pose),
    scale:a.exr?scaleOf(prior||{scale:a.placementScale}):1}
}
export function sceneDepthBytes(asset,frame,camera){
 if(!asset?.exr)throw Error('没有米制深度')
 const scale=scaleOf(camera)
 // At the original scale preserve the exact compressed and calibrated file.
 if(scale===1)return toBytes(asset.exr)
 const k=frame?.K
 if(!k||frame?.d?.length!==k.width*k.height||frame.asset!==asset.id||frame._scale!==scale)
   throw Error('当前机位的深度与校正比例不匹配，请重新载入照片。')
 return encodeZ(frame.d,k.width,k.height)
}
export function rawSamples(asset,frame,camera){
 const raw=asset?.frame?.d||asset?.d||frame?._samples
 if(raw)return raw
 const scale=scaleOf(camera)
 return scale===1?frame?.d:frame?.d?.map(z=>z/scale)
}
