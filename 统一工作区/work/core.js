import {bytes} from './base64.js'
import {lensProfile} from '@film/show-all.js'
import {Vector3,Quaternion,Euler,Matrix4,MathUtils} from '@film/vendor/three.module.js'
import {viewAngles} from '@film/camera.js'
import {sampleDepth,referenceView,coverageScene,evaluateCoverage} from '@film/coverage.js'
import {unzlibSync} from '@film/vendor/libs/fflate.module.js'

export const clamp=MathUtils.clamp, rad=MathUtils.degToRad, deg=MathUtils.radToDeg
export const pad=n=>(''+n).padStart(2,'0'), copy=x=>structuredClone(x), vec=p=>new Vector3(...p)
export const qOf=p=>new Quaternion().setFromEuler(new Euler(rad(p.pitch),rad(p.yaw),rad(p.roll),'YXZ'))
export const angles=q=>{const a=viewAngles(q);return {yaw:deg(a.y),pitch:deg(a.x),roll:deg(a.z)}}
export const delta=(a,b)=>((b-a+540)%360+360)%360-180
export const fields=['x','y','z','yaw','pitch','roll','lens']
export const groups={pos:['x','y','z'],aim:['yaw','pitch'],lens:['lens'],roll:['roll']}
export const location=p=>[p.x,p.y,p.z]
export const forward=p=>new Vector3(0,0,-1).applyQuaternion(qOf(p))
export const matrix=p=>new Matrix4().compose(vec(location(p)),qOf(p),new Vector3(1,1,1))
export const same=(a,b,k)=>Math.abs(['yaw','roll'].includes(k)?delta(a[k],b[k]):a[k]-b[k])<1e-5
export const differs=(a,b)=>fields.filter(k=>!same(a,b,k))
export function sameProfile(a,b){
 if(a?.K===b?.K)return true
 const x=lensProfile(a?.K,1),y=lensProfile(b?.K,1)
 // The output aspect is a scene setting. Compare only normalized principal
 // point and pixel aspect here, separately from the physical focal length.
 return [1,2,3].every(i=>Math.abs(x[i]-y[i])<1e-9)
}
export const samePose=(a,b)=>!!a&&!!b&&!differs(a,b).length&&sameProfile(a,b)
export const ease=t=>t*t*(3-2*t)
export function mix(a,b,t){
 if(t<=0)return {...a};if(t>=1)return {...b}
 const p={...a,...angles(qOf(a).slerp(qOf(b),t))}
 for(const k of ['x','y','z','depth','lens'])p[k]=MathUtils.lerp(a[k],b[k],t)
 return p
}
export {bytes}
export function toURL(s,mime){return URL.createObjectURL(new Blob([bytes(s)],{type:mime}))}
export function prepare(f){
 const {intrinsics:k,extrinsics:e}=f.c
 const buf=unzlibSync(bytes(f.raw)), h=new Uint16Array(buf.buffer,buf.byteOffset,buf.length/2)
 const d=new Float32Array(h.length)
 for(let i=0;i<h.length;i++){const z=MathUtils.fromHalfFloat?MathUtils.fromHalfFloat(h[i]):half(h[i]);if(z>0&&Number.isFinite(z))d[i]=z}
 const {position:[x,y,z],quaternion}=e
 const pose={x,y,z,...angles(new Quaternion(...quaternion).normalize()),lens:Math.min(24,36*k.height/k.width)*k.fy/k.height,depth:d[k.width*(k.height>>1)+(k.width>>1)]||24}
 if(!sameProfile({K:k},{}))pose.K={...k}
 const ref=referenceView(f.no,matrix(pose),k,sampleDepth(d,k))
 const src={day:toURL(f.day,'image/jpeg'),night:toURL(f.night,'image/png'),depth:toURL(f.vis,'image/png')}
 f.raw=null;f.vis=null
 return {...f,pose,d,ref,src,K:k}
}
const hf=Float32Array.from({length:65536},(_,v)=>{
 const e=(v>>10)&31,m=v&1023
 return (v&32768?-1:1)*(e===31?NaN:e===0?m*2**-24:(1+m/1024)*2**(e-15))
})
function half(v){return hf[v]}
export function coverageFor(refs,fmt={width:1280,height:720}) {
 const scene=coverageScene(refs.map(f=>f.ref))
 const measure=p=>{
   const {width,height}=fmt, lens=p.K||fmt
   const fy=p.lens*height/Math.min(24,36*height/width)
   const intrinsics=fmt.fx?fmt:{width,height,fx:fy*(lens.fx&&lens.fy?lens.fx/lens.fy:1),fy,cx:width*(lens.cx==null?.5:lens.cx/lens.width),cy:height*(lens.cy==null?.5:lens.cy/lens.height)}
   const camera={position:vec(location(p)),rotation:qOf(p),intrinsics}
   return {scene,camera,result:evaluateCoverage(scene,camera)}
 }
 return Object.assign(p=>measure(p).result.overlap,{measure,scene})
}
export function pathFrom(id,name,pose,seconds=6,fps=24){
 const keys=Object.fromEntries(fields.map(k=>[k,[{t:0,v:pose[k],ease:'smooth'}]]))
 return {id,name,fps,end:Math.round(seconds*fps),t:0,base:{...pose},keys,view:'shot',draft:null,outside:null}
}
export function put(path,pose,ks,t=path.t) {
 for(const k of ks){
  const arr=path.keys[k], existing=arr.find(key=>key.t===t)
  if(existing)existing.v=pose[k]
  else {arr.push({t,v:pose[k],ease:'smooth'});arr.sort((a,b)=>a.t-b.t)}
 }
}
export function value(path,k,t){
 const arr=path.keys[k]
 if(!arr.length)return path.base[k]
 const idx=arr.findIndex(x=>x.t>=t)
 if(idx<0)return arr.at(-1).v
 const b=arr[idx]
 if(!idx||t===b.t)return b.v
 const a=arr[idx-1]
 let u=(t-a.t)/(b.t-a.t)
 if(a.ease==='smooth')u=ease(u)
 if(a.ease==='hold')u=0
 return a.v+u*(['yaw','roll'].includes(k)?delta(a.v,b.v):b.v-a.v)
}
export function sample(path,t=path.t){
 const p={...path.base}
 for(const k of fields)p[k]=value(path,k,t)
 return p
}
export function retime(path,end,fps) {
 const ratio=end/path.end
 for(const key of fields){
   const a=path.keys[key], times=a.map(k=>Math.round(k.t*ratio))
   if(new Set(times).size!==a.length)return false
 }
 for(const key of fields)for(const k of path.keys[key])k.t=Math.round(k.t*ratio)
 path.t=Math.round(path.t*ratio);path.end=end;path.fps=fps
 return true
}
export function stamp(t,fps){return pad(Math.floor(t/(fps*60)))+':'+pad(Math.floor(t/fps)%60)+':'+pad(t%fps)}
export function timeKeys(p,ks=fields){return [...new Set(ks.flatMap(k=>p.keys[k].map(x=>x.t)))].sort((a,b)=>a-b)}
export function scene(id,frames) {
 const names=['楼侧与山道','正门与竹林','高位屋脊','高位飞檐','茶楼全貌']
 const cams=frames.map((f,i)=>({id:f.no,src:f.no,name:names[i],pose:{...f.pose},enabled:true,locked:false}))
 const pose=cams[4].pose, path=pathFrom(1,'门前缓推',pose)
 const slide=(t,dist,yaw,pitch,lens)=>{
  let v=vec(location(pose)).addScaledVector(forward(pose),dist)
  put(path,{...pose,x:v.x,y:v.y,z:v.z,yaw:pose.yaw+yaw,pitch:pose.pitch+pitch,lens},t===path.end?fields:['x','y','z','pitch','yaw'],t)
 }
 slide(72,1.35,-1.2,-1.05,pose.lens)
 slide(144,2.8,-2.8,-2.6,39)
 path.keys.roll.length=1
 const prompt=id==='night'?'山谷入夜，竹影落在青瓦上。檐下红灯笼照亮木廊，石阶尽头透出一室暖光。':'山间晨雾未散，日光穿过竹林，落在茶楼的青瓦、木廊和门前石阶上。'
 return {id,cams,paths:[path],next:6,seq:2,pid:1,last:'05',original:prompt,prompt,
  seed:42,locked:false,enhance:true,withDepth:true,geo:false,fidelity:100,mask:false,
  refs:true,ground:true,saved:[],movie:false,photoPose:{...pose},selection:{type:'cam',id:'05'},focus:null}
}
// Move the tracks which actually have a key here. Keep intervening keys ordered.
export function moveKeys(path,group,from,requested){
 const names=groups[group]
 const times=timeKeys(path,names)
 const index=times.indexOf(from)
 if(index<0)return from
 const next=clamp(Math.round(requested),index===0?0:times[index-1]+1,index===times.length-1?path.end:times[index+1]-1)
 for(const k of names){
   const entry=path.keys[k].find(v=>v.t===from)
   if(entry)entry.t=next
 }
 return next
}
// Both 16:9 editors keep their historical usable range. Only clamp direct input.
export const lensMM=v=>clamp(Number(v),10.125/Math.tan(Math.PI/3),200)
export const grids=[[1280,720],[960,720],[528,704],[720,1280]]
export const labels=['16:9','4:3','3:4','9:16']
export function outputOf(s){
 const grid=grids[s?.format]||grids[0],aspect=grid[0]/grid[1]
 return {width:grid[0],height:grid[1],aspect,sensor:Math.min(24,36/aspect),label:labels[s?.format]||labels[0]}
}
export function nearestFormat(w,h){
 return grids.map(([x,y],i)=>[i,Math.abs(Math.log(w/h)-Math.log(x/y))]).sort((a,b)=>a[1]-b[1])[0][0]
}
