// Keep calibration attached to the photographic pose. A centred, square-pixel
// camera needs no extra state. All helpers operate in the RUB frame convention.
import {lensProfile,scrollEase} from '@film/show-all.js'
import {mix} from './core.js'
export const sensorHeight=(w,h)=>Math.min(24,36*h/w)
export const focalOf=k=>sensorHeight(k.width,k.height)*k.fy/k.height
const valid=k=>k&&['fx','fy','width','height'].every(p=>Number.isFinite(k[p])&&k[p]>0)&&Number.isFinite(k.cx)&&Number.isFinite(k.cy)
export const lensOf=k=>valid(k)&&(k.fx!==k.fy||k.cx!==k.width/2||k.cy!==k.height/2)?k:null
export function withLens(p,k){
 const off=lensOf(k)
 if(off)return {...p,K:{...off}}
 if(!p.K)return p
 const {K,...base}=p
 return base
}
export function intrinsicsFor(p,width,height,source=p?.K){
 if(valid(source)&&source.width===width&&source.height===height&&p.lens===focalOf(source))return {...source}
 const fy=p.lens*height/sensorHeight(width,height)
 const k=lensOf(source)
 if(!k)return {width,height,fx:fy,fy,cx:width/2,cy:height/2}
 return {width,height,fx:fy*(k.fx/k.fy),fy,cx:k.cx/k.width*width,cy:k.cy/k.height*height}
}
export function markerLens(camera,asset,format){
 // Original-image pixels can differ from working RGBD dimensions. K is in
 // the working raster, never the dimensions of the thumbnail or final JPG.
 if(camera.asset&&valid(asset?.K))return asset.K
 if(camera.asset&&valid(asset?.frame?.K))return asset.frame.K
 return intrinsicsFor(camera.pose,format.width,format.height)
}
export function blendProfile(from,to,t){
 if(t===0||from===to)return from
 if(t===1)return to
 const a=lensProfile(from,1),b=lensProfile(to,1)
 const lerp=i=>a[i]+(b[i]-a[i])*t
 // Lens profile is dimensionless. Conversion to an output grid happens in
 // intrinsicsFor once the destination aspect and focal length are known.
 return lensOf({width:1,height:1,fx:lerp(1),fy:1,cx:lerp(2),cy:lerp(3)})
}
export function tweenPose({from,to},progress,format){
 // Match Viewfinder's 200 ms recall and optical-centre interpolation.
 const t=scrollEase(progress)
 if(t===0||t===1)return {...(t===0?from:to)}
 const p=mix(from,to,t)
 const lerp=(a,b)=>a+(b-a)*t
 const {width:w,height:h}=format
 const half=sensorHeight(w,h)/2
 const angle=k=>Math.atan2(half,k.lens)
 p.lens=half/Math.tan(lerp(angle(from),angle(to)))
 if(!from.K&&!to.K)return p
 return withLens(p,intrinsicsFor(p,w,h,blendProfile(from.K,to.K,t)??null))
}
