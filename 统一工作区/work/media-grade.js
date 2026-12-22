import { PerspectiveCamera } from '@film/vendor/three.module.js'
import { qOf } from './core.js'
import { c as names, w as parseCube, T as initialLook, U as flares, C as inputColor, O as neutral, sceneLutTable } from '@film/ChiselOriginal/assets/palette-presets-BE6KnwYX.js'
import { t as renderFrame, r as preload, n as encodeDepth } from '@film/ChiselOriginal/assets/frame-effects-D4ex_hdD.js'
import filmic from '@film/ChiselOriginal/luts/filmic.cube'
import teal from '@film/ChiselOriginal/luts/teal-orange.cube'
import bw from '@film/ChiselOriginal/luts/bw.cube'
import warm from '@film/ChiselOriginal/luts/warm.cube'
export const presetLabels=['电影感','青橙色调','黑白','暖色','人像粉彩','褪色哑光','复古锈色','鲜艳经典','都市冷调','黄金时刻','幻灯片鲜艳','留银冲洗','冷峻忧郁','高对比度','柯达胶片','棕褐色']
export const presets=names.map((id,i)=>[id,presetLabels[i]])
const builtins={filmic,'teal-orange':teal,bw,warm}
export {flares,parseCube,initialLook}
export function newProfile(name='原片'){
 return {name,...structuredClone(initialLook),visibility:{color:true,effects:true}}
}
const tables=new Map()
export function lutTable(id,cube){
 if(tables.has(id))return tables.get(id)
 const raw=cube??builtins[id]
 const t=raw?parseCube(raw):names.includes(id)?sceneLutTable(id):null
 if(t)tables.set(id,t)
 return t
}
export function canvas(w,h){
 const c=document.createElement('canvas');c.width=w;c.height=h;return c
}
export function dimensions(src){
 return [src.naturalWidth||src.videoWidth||src.width,src.naturalHeight||src.videoHeight||src.height]
}
export function copyPixels(src,w,h){
 const [W,H]=dimensions(src)
 const out=canvas(w||W,h||H)
 out.getContext('2d').drawImage(src,0,0,out.width,out.height)
 return out
}
export const channels=['master','r','g','b']
export function sampleCurve(pts,t){
 t=Math.max(0,Math.min(1,t))
 let i=1;while(i<pts.length-1&&pts[i].x<t)i++
 const a=pts[i-1],b=pts[i]
 return a.y+(b.y-a.y)*(t-a.x)/Math.max(1e-8,b.x-a.x)
}
const clip=v=>Math.max(0,Math.min(1,v))
export function sampleLut(lut,r,g,b,out,at=0){
 const {domain:{min,max},size,rgb}=lut
 const X=clip((r-min[0])/(max[0]-min[0]))*(size-1)
 const Y=clip((g-min[1])/(max[1]-min[1]))*(size-1)
 const Z=clip((b-min[2])/(max[2]-min[2]))*(size-1)
 const x=Math.min(size-2,Math.floor(X)),y=Math.min(size-2,Math.floor(Y)),z=Math.min(size-2,Math.floor(Z))
 const i=3*(x+size*(y+size*z)),a=X-x,c=Y-y,d=Z-z,p=3*size,q=p*size
 for(let n=0;n<3;n++){
   const k=i+n,s=(1-a)*rgb[k]+a*rgb[k+3],t=(1-a)*rgb[k+p]+a*rgb[k+p+3]
   const u=(1-a)*rgb[k+q]+a*rgb[k+q+3],v=(1-a)*rgb[k+p+q]+a*rgb[k+p+q+3]
   out[at+n]=(1-d)*((1-c)*s+c*t)+d*((1-c)*u+c*v)
 }
 return out
}
export function gradeLUT(data,table,alpha=1,space='rec709'){
 const result=new Float32Array(3)
 for(let i=0;i<data.length;i+=4){
   const r=data[i]/255,g=data[i+1]/255,b=data[i+2]/255
   if(space==='rec709')sampleLut(table,r,g,b,result)
   else {const c=inputColor([r,g,b],space);sampleLut(table,...c,result)}
   data[i]=255*(r+(result[0]-r)*alpha)
   data[i+1]=255*(g+(result[1]-g)*alpha)
   data[i+2]=255*(b+(result[2]-b)*alpha)
 }
 return data
}
export function previewLUT(input,table,space='rec709'){
 const out=copyPixels(input),c=out.getContext('2d'),d=c.getImageData(0,0,out.width,out.height)
 gradeLUT(d.data,table,1,space);c.putImageData(d,0,0)
 return out
}
export function convertProfile(profile,cubes){
 const look=structuredClone(profile)
 if(!look.visibility.color){
   look.grade=structuredClone(initialLook.grade)
   look.effects.colorLut.enabled=false
   look.toneMap.enabled=false
 }
 if(!look.visibility.effects)for(const [k,v] of Object.entries(look.effects))if(k!=='colorLut')v.enabled=false
 const lut=look.effects.colorLut
 const local=cubes.get(lut.preset)||((Object.hasOwn(builtins,lut.preset))?{cube:builtins[lut.preset],inputSpace:'rec709'}:null)
 if(local){
   // The native four disk LUTs are inlined as custom entries so the desktop path is never fetched.
   const url='imported:fs-local-'+lut.preset
   Object.assign(lut,{customUrl:url,preset:'custom',importedLuts:[{url,cube:local.cube,inputSpace:local.inputSpace}]})
 }else if(!names.includes(lut.preset))lut.enabled=false
 return look
}
function lutRef(lut){
 return lut.enabled?lut.customUrl||lut.preset:''
}
function assetsKey(effects){
 const lens=effects.lensFlare
 return lutRef(effects.colorLut)+'/'+(lens.enabled&&lens.dirtMaskEnabled?lens.dirtMaskTexture:'')
}
export function hasEffect(profile,cubes){
 return !!profile&&!neutral(convertProfile(profile,cubes))
}
const cache=new WeakMap()
function toDepth(frame,pose){
 if(!frame?.d||!frame.K||!pose)return null
 const {width,height,fy}=frame.K
 if(!(fy>0&&frame.d.length===width*height))return null
 const near=.035,far=220
 let data=cache.get(frame.d)
 if(!data){data=encodeDepth(frame.d,width,height,near,far);cache.set(frame.d,data)}
 const c=new PerspectiveCamera((360/Math.PI)*Math.atan(height/(2*fy)),width/height,near,far)
 c.position.set(pose.x,pose.y,pose.z);c.quaternion.copy(qOf(pose));c.updateMatrixWorld()
 return {data,width,height,camera:c}
}
function fallback(src,profile,cubes){
 const out=copyPixels(src),c=out.getContext('2d'),im=c.getImageData(0,0,out.width,out.height),d=im.data
 const e=profile.effects,g=profile.grade
 if(profile.visibility.color){
  if(g.enabled||g.curveEnabled||g.globalEnabled){
   const light=g.enabled?2**g.exposure:1,contrast=g.enabled?g.contrast:1
   const tint=g.enabled?[1+g.temperature*.25,1-g.tint*.2,1-g.temperature*.25]:[1,1,1]
   for(let i=0;i<d.length;i+=4){
    const gray=(.2126*d[i]+.7152*d[i+1]+.0722*d[i+2])/255
    for(let k=0;k<3;k++){
     let v=d[i+k]/255
     if(g.globalEnabled)v=gray+(v-gray)*(1+g.globalSaturation)+g.globalLightness*.45
     v=clip((v*tint[k]*light-.5)*contrast+.5)
     if(g.curveEnabled)v=sampleCurve(g.curves[channels[k+1]],sampleCurve(g.curves.master,v))
     d[i+k]=v*255
    }
   }
  }
  if(e.colorLut.enabled){
    const lut=e.colorLut,custom=cubes.get(lut.preset),table=lutTable(lut.preset,custom?.cube)
    if(table)gradeLUT(d,table,lut.intensity,custom?.inputSpace)
  }
 }
 c.putImageData(im,0,0)
 return out
}
export function engine(api,cubes){
 let pendingKey=null,loadedKey=null,canvasUnavailable=false,reported=false,readyPromise=null
 function isNative(){
   if(canvasUnavailable||typeof OffscreenCanvas==='undefined')return false
   return true
 }
 function ready(look,nudge){
   const k=assetsKey(look.effects)
   if(k==='/')return true
   if(k===loadedKey&&!pendingKey)return true
   if(k===pendingKey)return false
   pendingKey=k
   readyPromise=preload(look.effects).then(()=>{
    if(pendingKey!==k)return
    loadedKey=k;pendingKey=null
    if(nudge)api.refreshLook()
   },()=>{pendingKey=null;canvasUnavailable=true;api.refreshLook()})
   return false
 }
 return {
   async load(profile){
     const l=convertProfile(profile,cubes)
     if(isNative()&&!ready(l,false))await readyPromise
   },
   paint(src,profile,frame,time,focus){
     if(!profile||!hasEffect(profile,cubes))return copyPixels(src)
     if(isNative())try{
       const l=convertProfile(profile,cubes),[width,height]=dimensions(src)
       const depth=l.effects.depthFog.enabled||l.effects.depthOfField.enabled?toDepth(frame,frame?.pose):null
       if(l.effects.depthOfField.autofocusCursor&&focus>0)l.effects.depthOfField.focusDistance=focus
       const loaded=ready(l,true)
       if(!loaded&&l.effects.colorLut.enabled)l.effects.colorLut.enabled=false
       const out=copyPixels(renderFrame(src,{color:{grade:l.grade,toneMap:l.toneMap},depth,effects:l.effects,width,height,time:time||0}))
       if(!loaded&&profile.visibility.color&&profile.effects.colorLut.enabled){
         const lut=profile.effects.colorLut,item=cubes.get(lut.preset),table=lutTable(lut.preset,item?.cube)
         if(table){
          const c=out.getContext('2d'),d=c.getImageData(0,0,width,height)
          gradeLUT(d.data,table,lut.intensity,item?.inputSpace);c.putImageData(d,0,0)
         }
       }
       return out
     }catch(err){
       canvasUnavailable=true
       console.warn('Film Scene Look 使用基本调色',err.message)
     }
     if(!reported){reported=true;api.toastMsg('当前浏览器仅支持基本调色、曲线与 LUT，请使用支持 WebGL 2 的浏览器预览完整效果。')}
     return fallback(src,profile,cubes)
   }
 }
}
