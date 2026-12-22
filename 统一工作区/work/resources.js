import {focalOf,intrinsicsFor,withLens} from './cameraLens.js'
import {Vector3,Quaternion,DataUtils,FloatType} from '@film/vendor/three.module.js'
import {t as EXRLoader} from '@film/ChiselOriginal/assets/EXRLoader-BiEJwOfG.js'
import {sampleDepth,referenceView} from '@film/coverage.js'
import {zipSync,unzipSync} from '@film/vendor/libs/fflate.module.js'
import {angles,bytes,qOf,matrix,location,pad,copy} from './core.js'

export const id=prefix=>prefix+'-'+crypto.randomUUID()
export function base64(bytes){
 if(typeof bytes.toBase64==='function')return bytes.toBase64()
 const pieces=[]
 for(let i=0;i<bytes.length;i+=0x6000)pieces.push(btoa(String.fromCharCode(...bytes.subarray(i,i+0x6000))))
 return pieces.join('')
}
export const toBytes=s=>typeof s==='string'?bytes(s.replace(/^data:[^,]*,/,'')):s
export const fromBytes=(v,type)=>URL.createObjectURL(new Blob([toBytes(v)],{type}))
export function poseFrom(c){
 const {intrinsics:k,extrinsics:e}=c
 if(!e||e.coordinateSystem!=='rub'||!(k?.fx>0&&k.fy>0&&k.width>0&&k.height>0)||e.quaternion?.length!==4||e.position?.length!==3||![...e.position,...e.quaternion,k.cx,k.cy].every(Number.isFinite))throw Error('相机标定不完整或非 RUB 坐标')
 const [x,y,z]=e.position
 return withLens({x,y,z,...angles(new Quaternion(...e.quaternion).normalize()),lens:focalOf(k),depth:15},k)
}
export function calibration(p,w=1280,h=720){
 return {intrinsics:intrinsicsFor(p,w,h),extrinsics:{position:location(p),quaternion:qOf(p).toArray(),coordinateSystem:'rub'}}
}
export async function imageOf(a){
 if(!a?.url)throw Error('照片未载入')
 if(a._img?.src===a.url)return a._img
 const img=new Image();img.src=a.url;await img.decode();a._img=img;return img
}
export async function readURL(url){
 if(!url||!/^blob:|^data:/.test(url))throw Error('仅接受本地载入的媒体')
 if(url.startsWith('data:'))return bytes(url.split(',')[1])
 const b=await fetch(url);if(!b.ok)throw Error('本地媒体已失效')
 return new Uint8Array(await b.arrayBuffer())
}
export function decodeZ(input,k){
 const data=toBytes(input), arr=new EXRLoader().setDataType(FloatType).parse(data.buffer.slice(data.byteOffset,data.byteOffset+data.byteLength))
 let {width:w,height:h}=arr
 if(k.width!==w||k.height!==h)throw Error('深度与相机尺寸不一致')
 const d=new Float32Array(w*h),ch=arr.data.length/(w*h)
 for(let y=0;y<h;y++)for(let x=0;x<w;x++){
  const v=arr.data[((h-1-y)*w+x)*ch]
  d[y*w+x]=Number.isFinite(v)&&v>0?v:0
 }
 if(!d.some(v=>v>0))throw Error('没有有效深度')
 return d
}
// Uncompressed OpenEXR scanlines, a single linear float Y channel in metres.
export function encodeZ(d,w,h){
 const te=new TextEncoder(), s=t=>te.encode(t+'\0')
 function ints(...ns){return new Uint8Array(new Int32Array(ns).buffer)}
 const float=n=>new Uint8Array(new Float32Array([n]).buffer)
 let parts=[ints(20000630,2)]
 function attr(key,type,v){parts.push(s(key),s(type),ints(v.length),v)}
 attr('channels','chlist',new Uint8Array([...s('Y'),...ints(2,0,1,1),0]))
 attr('compression','compression',new Uint8Array([0]))
 for(const key of ['dataWindow','displayWindow'])attr(key,'box2i',ints(0,0,w-1,h-1))
 attr('lineOrder','lineOrder',new Uint8Array([0]))
 attr('pixelAspectRatio','float',float(1));attr('screenWindowCenter','v2f',ints(0,0));attr('screenWindowWidth','float',float(1))
 parts.push(new Uint8Array([0]))
 const size=parts.reduce((n,v)=>n+v.length,0),start=size+8*h,step=8+w*4
 const out=new Uint8Array(start+h*step),dv=new DataView(out.buffer)
 let a=0;for(const part of parts){out.set(part,a);a+=part.length}
 for(let y=0;y<h;y++){
  let k=start+y*step
  dv.setBigUint64(size+8*y,BigInt(k),true);dv.setInt32(k,y,true);dv.setInt32(k+4,w*4,true)
  out.set(new Uint8Array(d.buffer,d.byteOffset+y*w*4,w*4),k+8)
 }
 return out
}
export function depthRange(...maps){
 let lo=Infinity,hi=0
 for(const d of maps)for(const z of d)if(z>0){lo=Math.min(lo,z);hi=Math.max(hi,z)}
 return [lo,hi]
}
export function paintGrayDepth(canvas,d,w,h,[lo,hi]=depthRange(d)){
 canvas.width=w;canvas.height=h
 const ctx=canvas.getContext('2d'),img=ctx.createImageData(w,h)
 const a=Math.log(lo),b=Math.max(Math.log(hi)-a,.00001)
 for(let j=0;j<d.length;j++){
   const g=d[j]>0?Math.round(1+254*(1-(Math.log(d[j])-a)/b)):0
   img.data[j*4]=img.data[j*4+1]=img.data[j*4+2]=g;img.data[j*4+3]=255
 }
 ctx.putImageData(img,0,0)
}
export function grayDepth(d,w,h){
 const canvas=document.createElement('canvas')
 paintGrayDepth(canvas,d,w,h)
 return canvas.toDataURL('image/png')
}
export function resizedCamera(K,width,height){
 const x=width/K.width,y=height/K.height
 return {width,height,fx:K.fx*x,fy:K.fy*y,cx:K.cx*x,cy:K.cy*y}
}
export function refFor(a){
 if(!a||!a.pose||!a.exr||!a.url)return null
 if(a.frame)return a.frame
 const k=a.K||calibration(a.pose,a.width,a.height).intrinsics
 let d=a.d||decodeZ(a.exr,k)
 const pose={...a.pose,depth:d[Math.floor(k.height/2)*k.width+Math.floor(k.width/2)]||a.pose.depth}
 if(!a.depthURL)a.depthURL=grayDepth(d,k.width,k.height)
 a.frame={K:k,pose,d,no:a.id,src:{rgb:a.url},confidence:a.confidence,ref:referenceView(a.id,matrix(pose),k,sampleDepth(d,k))}
 return a.frame
}
// A placement belongs to this scene's camera, not the source asset. Two
// scenes may share the same pixels and keep different pose/scale histories.
const validScale=x=>Number.isFinite(x)&&x>0?x:1
export function rememberPlacement(c){
 if(!c?.asset||!c.pose)return
 c.placements??={}
 c.placements[c.asset]={pose:copy(c.pose),scale:validScale(c.scale)}
}
export function adoptPlacement(c,a){
 if(!c||!a?.id)return
 rememberPlacement(c)
 const previous=c.placements?.[a.id]
 const pose=previous?.pose||a.pose||c.pose
 c.asset=a.id;c.src=a.originalNo||a.id
 if(pose)c.pose=withLens(copy(pose),a.K||pose.K)
 c.scale=a.exr?validScale(previous?.scale??a.placementScale):1
}
export function makeStore(frames,splats){
 const assets=new Map(),world=new Map()
 const get=k=>assets.get(k)
 function add(a){if(a.pose&&a.K)a.pose=withLens(a.pose,a.K);if(!a.id)a.id=id(a.kind||'photo');a.time??=Date.now();a.kind??='photo';assets.set(a.id,a);return a}
 function init(s){
  for(const c of s.cams){
   const f=frames.find(a=>a.no===c.id),night=s.light==='night',name=s.light+'-'+c.id
   add({id:name,scene:s.id,sceneName:s.name,camID:c.id,identity:s.id+'/'+c.id,name:c.name,kind:'photo',builtIn:true,light:s.light,originalNo:c.id,source:night?'Seedream 5.5 · 夜景样例':'Viewfinder · 日景参考',prompt:s.original,enhanced:'',seed:null,pose:{...c.pose},time:Date.parse(night?'2026-12-14T23:49:00+08:00':'2026-12-14T23:22:45+08:00')+(+c.id),
      url:f.src[s.light],width:night?2560:1280,height:night?1440:720,ext:night?'png':'jpg',frame:f,K:f.K,depthURL:f.src.depth,exr:f.exr,depthSource:night?'沿用日景 · 原始参考':'原始参考',confidence:f.confidence})
   c.pose=withLens(c.pose,f.K);c.asset=name;c.identity=s.id+'/'+c.id;c.history=[name]
  }
  if(s.light==='day'){
    for(const x of splats){
      const ids=x.id.split('').map(n=>'0'+n)
      add({kind:'splat',builtIn:true,id:'spz-'+x.id,scene:s.id,sceneName:s.name,name:'日景草稿 · '+ids.join(' / '),inputs:ids.map(no=>'day-'+no),spz:x.bytes,ext:'spz',time:Date.parse('2026-12-16T17:22:00+08:00')+Number(x.id),quality:'草稿',url:frames[3].src.day,source:'已归档 Atlas 草稿 · 回看 04'})
    }
    s.splat='spz-1235'
  }
 }
 function frameFor(c){
   const a=get(c?.asset)
   if(!a?.exr||!a.pose||!a.url)return null
   const f=refFor(a)
   if(!f)return null
   const pose=c.pose,tag=JSON.stringify([a.id,c.id,c.identity,pose,c.scale||1,f.K])
   const slot=JSON.stringify([a.id,c.identity,c.id])
   const previous=world.get(slot)
   const k=f.K
   const compatible=previous&&previous._samples===f.d&&previous.src.rgb===a.url&&previous.confidence===a.confidence&&previous.K===k
   if(compatible&&previous.worldID===tag)return previous
   const m=matrix(pose),scale=c.scale||1
   const d=scale===1?f.d:compatible&&previous._scale===scale?previous.d:f.d.map(v=>v*scale)
   const out={...f,_samples:f.d,_scale:scale,pose:withLens({...pose},k),c:{intrinsics:k,extrinsics:calibration(pose).extrinsics},src:{rgb:a.url},asset:a.id,no:c.id,worldID:tag,ref:referenceView(c.id,m,k,scale===1?f.ref.samples:sampleDepth(d,k)),d,confidence:a.confidence,pts:null,textures:{},images:{}}
   // Placement can change before decoding finishes. Share a load only
   // within the same camera slot and unchanged RGB, depth and mask.
   out._cloud=compatible?previous._cloud:{}
   if(a._img?.src===a.url)out.images.rgb=a._img
   if(compatible&&previous.pts){
      out.pts=previous.pts;out.images=previous.images
   }
   world.set(slot,out);return out
 }
 function save(s,c,partial,{adopt=true}={}){
   const a=add({scene:s.id,sceneName:s.name,camID:c?.id||null,identity:c?.identity,pose:c?.pose?copy(c.pose):null,kind:'photo',name:c?.name||'照片',ext:'png',source:'本地预览',prompt:s.prompt,enhanced:s.enhanced||'',seed:s.seed,...partial,id:id('photo'),time:Date.now(),builtIn:false})
   if(c){
    c.history=[...new Set([...(c.history||[]),a.id])]
    if(adopt){adoptPlacement(c,a);c.enabled=true}
   }
   if(a.exr)refFor(a)
   return a
 }
 return {add,init,get,frameFor,save,all:()=>[...assets.values()],remove:k=>assets.delete(k),clearWorld:()=>world.clear()}
}
export async function loadBundle(file,track=url=>url){
 const files=unzipSync(new Uint8Array(await file.arrayBuffer()))
 const manifest=files['scene.json'];if(!manifest)throw Error('空间参考包缺少 scene.json')
 const json=JSON.parse(new TextDecoder().decode(manifest)),result=[]
 for(const [index,r] of json.frames.entries()){
  const c=r.camera,k=c.intrinsics,pose=poseFrom(c)
  const exr=files[r.depth?.depthAsset?.url],img=files[r.imageAsset?.url]
  if(!exr||!img)throw Error('第 '+(index+1)+' 张缺少原图或 EXR')
  const d=decodeZ(exr,k),ext=img[0]===255?'jpg':img[0]===137?'png':'webp',type=ext==='jpg'?'image/jpeg':'image/'+ext
  const a={name:r.label||'参考 '+pad(index+1),kind:'photo',ext,url:track(fromBytes(img,type)),pose,width:k.width,height:k.height,K:k,exr:base64(exr),d,depthURL:grayDepth(d,k.width,k.height),source:'空间参考 ZIP',spatialSource:r.source||'imported',depthSource:'包内 EXR',prompt:json.prompt||''}
  const ic=files[r.depth?.confidenceAsset?.url]
  if(ic)a.confidence=base64(ic)
  const el=await imageOf(a);if(el.naturalWidth!==k.width||el.naturalHeight!==k.height)throw Error('原片和深度尺寸不一致')
  result.push(a)
 }
 if(!result.length)throw Error('没有可用的空间参考')
 return result
}
export async function bundle(active,asset,prompt){
 const entries=[],files={}
 for(const f of active){
  const a=asset(f.asset),prefix='Camera-'+f.no,ext=a.ext||'png',equal=a.width===f.K.width&&a.height===f.K.height
  const rgb=prefix+'.'+(equal?ext:'png'),z=prefix+'-depth.exr',conf=prefix+'-confidence.png'
  if(equal)files[rgb]=await readURL(a.url)
  else{
   const c=document.createElement('canvas');c.width=f.K.width;c.height=f.K.height
   c.getContext('2d').drawImage(await imageOf(a),0,0,c.width,c.height)
   files[rgb]=bytes(c.toDataURL().split(',')[1])
  }
  files[z]=f.d!==a.frame?.d?encodeZ(f.d,f.K.width,f.K.height):toBytes(a.exr)
  const depth={depthAsset:{url:z}}
  if(a.confidence){depth.confidenceAsset={url:conf};files[conf]=toBytes(a.confidence)}
  entries.push({label:a.name,source:a.spatialSource||(a.source==='本地导入'?'imported':'generated'),imageAsset:{url:rgb},depth,camera:f.c})
 }
 files['scene.json']=new TextEncoder().encode(JSON.stringify({version:1,frames:entries,prompt},null,2))
 files['cameras.json']=new TextEncoder().encode(JSON.stringify(entries,null,2))
 return files
}
