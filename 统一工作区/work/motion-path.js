// All poses use RUB coordinates. The editing state remains structured-cloneable.
import {Vector3, Quaternion} from '@film/vendor/three.module.js'
import {spline, sequence, importFBX, pathMapping} from '@film/video-path.js'
import {intrinsicsFor,withLens,blendProfile} from './cameraLens.js'
import {lensMM, sameProfile, location, qOf, vec, angles, forward, rad, deg, clamp, pathFrom, put, delta} from './core.js'

export const names = {master:'拍摄相机',pos:'机位移动',aim:'转向',lens:'焦距',roll:'横滚',smooth:'转向平滑',lookAt:'注视路径',progress:'运动曲线'}
export const tracks = {pos:['x','y','z'],aim:['yaw','pitch'],lens:['lens'],roll:['roll'],smooth:['smooth'],lookAt:['lookAt'],progress:['progress']}
export const eases = {smooth:'贝塞尔',linear:'线性',hold:'保持',easeIn:'缓入',easeOut:'缓出',easeInOut:'缓入缓出',spring:'弹簧'}
export const groupsOf = p => ['pos','aim','lens','roll','smooth',...((p.targets||[]).length>1?['lookAt']:[])]
export const fieldsOf = (p,id) => id==='master'?groupsOf(p).flatMap(x=>tracks[x]):tracks[id]||[]
export const coords = v => Array.isArray(v)?v:[v.x,v.y,v.z]
export const asPoint = ([x,y,z]) => ({x,y,z})
export const same = (x,y,k) => Math.abs(['yaw','roll'].includes(k)?delta(x,y):x-y)<1e-5
const cache = new WeakMap()
// Until the user edits the speed graph, its knots follow the spatial keys.
// Once edited it is an independent time-to-progress map, never overwritten by
// a preset switch, scene change, clone, undo, or a later pose adjustment.
function syncProgress(p){
  if(!p?.keys?.progress||p.keys.progress.some(key=>key.authored))return
  const linear=procedural(p)
  const source=linear?[]:p.keys.x.filter(k=>!k.hidden)
  const base=source[0]
  const arr=[{t:0,v:0,ease:base?.t===0&&source.length>1?base.ease||'smooth':'linear'}]
  for(const key of source){
    if(key.t<=0||key.t>=p.end)continue
    arr.push({t:key.t,v:key.t/p.end,ease:key.ease||'smooth'})
  }
  arr.push({t:p.end,v:1,ease:'linear'})
  p.keys.progress=arr
  p.moCurve=1
}
export function authorProgress(p){for(const key of p.keys.progress)key.authored=true}
export function touch(p){cache.delete(p);syncProgress(p);p.moRevision=(p.moRevision||0)+1}
export function readyPath(p){
  if(!p)return p
  if(p.mo===2){
    if(!p.moCurve){
     if((p.keys.progress||[]).some(k=>k.tangent!=null||k.t>0&&k.t<p.end||k.ease!=='linear'))authorProgress(p)
     p.moCurve=1;syncProgress(p)
    }
    return p
  }
  p.mo=2
  p.t??=0;p.kind??='manual';p.view??='shot';p.takes??=[];p.selected??=null;p.targets??=[]
  p.mute??={};p.hidden??=false;p.closed??=false;p.locked??=false
  p.base.smooth??=0;p.base.lookAt??=0
  for(const k of Object.values(tracks).flat())p.keys[k]??=[]
  p.transform??={x:0,y:0,z:0,yaw:0,pitch:0,roll:0,sx:1,sy:1,sz:1}
  p.pace??='custom';p.preset??='easeInOut'
  if(!p.keys.progress.length)p.keys.progress=[{t:0,v:0,ease:'linear'},{t:p.end,v:1,ease:'linear'}]
  syncProgress(p)
  if(p.draft){p.draft.smooth??=p.base.smooth;p.draft.lookAt??=p.base.lookAt}
  return p
}
export function makePath(id,name,pose,seconds=6,fps=24,kind='manual'){
  const out=readyPath(pathFrom(id,name,{...pose,smooth:pose.smooth||0,lookAt:pose.lookAt||0},seconds,fps))
  out.kind=kind;out.end=Math.max(1,out.end);out.keys.progress.at(-1).t=out.end
  return out
}
export const isBaked = p=>['fbx','json'].includes(p.kind)
export const procedural = p=>isBaked(p)||p.kind==='orbit'
export function timesFor(p,id='master'){
  return [...new Set(fieldsOf(p,id).flatMap(k=>p.keys[k].map(x=>x.t)))].sort((a,b)=>a-b)
}
export function hasKey(p,id,t){return fieldsOf(p,id).some(k=>p.keys[k].some(x=>x.t===t))}
export function fixed(p,id,t){
  return p.locked||((id==='pos'||id==='progress')&&(t===0||t===p.end))||(id==='master'&&hasKey(p,'pos',t)&&(t===0||t===p.end))
}
export function easeWeight(name,u){
  if(u<=0||u>=1)return clamp(u,0,1)
  if(name==='hold')return 0
  if(name==='easeIn')return u*u
  if(name==='easeOut')return 1-(1-u)**2
  if(name==='smooth'||name==='easeInOut')return u*u*(3-2*u)
  if(name==='spring')return 1-Math.exp(-6*u)*Math.cos(u*10.5)
  return u
}
function indexAt(a,t){
  let l=0,r=a.length
  while(l<r){const m=(l+r)>>1;if(a[m].t>t)r=m;else l=m+1}
  return l-1
}
export function scalar(a,t,initial,cyclic=false){
  const i=indexAt(a,t),l=a[i],r=a[i+1]
  if(!l)return a.length?a[0].v:initial
  if(!r||l.t===t)return l.v
  const u=clamp((t-l.t)/(r.t-l.t),0,1),dist=cyclic?delta(l.v,r.v):r.v-l.v
  if(l.ease==='smooth'&&(l.tangent!=null||r.tangent!=null)){
    const dt=r.t-l.t
    return l.v+dist*(3-2*u)*u*u+dt*((l.tangent||0)*u*(u-1)**2+(r.tangent||0)*u*u*(u-1))
  }
  return l.v+dist*easeWeight(l.ease,u)
}
export function paceAt(p,t){
  const f=t/Math.max(1,p.end)
  return clamp(p.pace==='preset'?easeWeight(p.preset,f):scalar(p.keys.progress,t,f),0,1)
}
export function spatialTimes(p){return timesFor(p,'pos').filter(t=>!p.keys.x.find(x=>x.t===t)?.hidden)}
function projection(q,x,y,z){return {position:[x,y,z],quaternion:q.toArray()}}
function intrinsic(p){
  const k=p.sourceLens
  const width=k?.width||1280,height=k?.height||720
  const sensor=Math.min(24,36*height/width)
  return {width,height,sensor}
}
// The whole-path gizmo and the sampler must agree on the authored origin.
// Orbit's root is the starting camera. Its pivot is three metres in front.
export function motionOrigin(p){
  const center=vec(location(p.base))
  return p.kind==='orbit'?center.addScaledVector(forward(p.base),3):center
}
function mapOf(p){
  const r=p.transform||{},scale=[r.sx||1,r.sy||1,r.sz||1]
  if(!r.x&&!r.y&&!r.z&&!r.roll&&!r.yaw&&!r.pitch&&scale.every(v=>v===1))return {world:v=>v,local:v=>v}
  const center=motionOrigin(p)
  const root={position:center.toArray(),quaternion:[0,0,0,1]}
  return pathMapping({root,parent:{position:center.add(new Vector3(r.x,r.y,r.z)).toArray(),quaternion:qOf(r).toArray(),scale}})
}
function angular(q){return angles(new Quaternion(...q).normalize())}
// Reuse the original trajectory and any decoded animation while its parent
// changes. No source FBX or per-frame JSON data is rebuilt during a drag.
export function transformPreview(source,transform){
  const draft={...source,transform,draft:null,moRevision:(source.moRevision||0)+1}
  cache.set(draft,{...prepare(source),map:mapOf(draft)})
  return draft
}
export function worldKeyPose(p,pose){
  const tr=prepare(p).map.world(projection(qOf(pose),pose.x,pose.y,pose.z))
  return {...pose,...asPoint(tr.position),...angular(tr.quaternion)}
}
function prepare(p){
  const parsed=cache.get(p)
  if(parsed)return parsed
  const map=mapOf(p),keys=p.keys,b=p.base
  const pos=spatialTimes(p),aim=timesFor(p,'aim')
  const v=(k,t)=>scalar(keys[k],t,b[k],k==='yaw')
  const points=pos.map(t=>projection(new Quaternion(),v('x',t),v('y',t),v('z',t)))
  const headings=aim.map(t=>projection(qOf({yaw:v('yaw',t),pitch:v('pitch',t),roll:0}),0,0,0))
  const loop=p.closed&&pos.length>=3
  const c={map,pos,aim,loop,points,headings}
  if(!procedural(p)){
   c.centre=points.length?spline(points,loop):null
   c.heading=headings.length?spline(headings,loop&&aim.length>=3):null
  }
  if(p.kind==='orbit'){
   const count=p.end+1
   const root={position:location(b),quaternion:qOf(b).toArray()}
   const seq=sequence({root,radius:p.radius||3,tilt:p.tilt||0,count,fov:deg(2*Math.atan(10.125/b.lens)),closed:true},1280,720)
   c.raw=u=>seq.camera(u).extrinsics
  }else if(p.kind==='fbx'&&p.source){
   const seq=sequence({source:p.source,count:p.end+1,fov:p.sourceFov,recorded:true,keys:[]},1280,720)
   c.raw=u=>seq.camera(u).extrinsics
  }else if(p.kind==='json'&&p.recording?.length){
    c.raw=u=>p.recording[Math.min(p.recording.length-1,Math.max(0,Math.round(u*p.end)))].extrinsics
  }
  if(p.targets?.length)c.target=spline(p.targets.map(x=>({position:coords(x),quaternion:[0,0,0,1]})),false)
  cache.set(p,c)
  return c
}
function normTime(ts,t,end,loop,keys,linear=false){
  if(ts.length<2)return 0
  if(loop){
    const last=ts.at(-1)
    // A closed trajectory needs a full closing segment, not one frame at the seam.
    const wrap=Math.max(end,last+Math.max(1,(last-ts[0])/(ts.length-1)))
    t=t/end*wrap;end=wrap
  }
  let l=0,r=ts.length
  while(l<r){const m=(l+r)>>1;if(ts[m]>t)r=m;else l=m+1}
  const i=l-1
  if(i<0)return 0
  if(i===ts.length-1&&!loop)return 1
  const start=ts[i], span=(ts[i+1]??end)-start
  const x=span>0?(t-start)/span:0
  return clamp((i+(linear?x:easeWeight(keys[indexAt(keys,start)]?.ease||'linear',x)))/(loop?ts.length:ts.length-1),0,1)
}
function baseAt(p,t,c){
  const b=p.base,k=p.keys
  const g=p.mute.pos?t/p.end:paceAt(p,t)
  const prog=(p.kind==='orbit'||p.kind==='fbx'||c.loop)?g*p.end/(p.end+1):g
  const raw=c.raw?.(prog)
  const sample=p.kind==='json'?p.recording[clamp(Math.round(t),0,p.recording.length-1)]:null
  if(raw)return withLens({...b,...asPoint(raw.position),...angular(raw.quaternion),lens:sample?.lens||b.lens},sample?.intrinsics||b.K)
  const ptime=normTime(c.pos,g*p.end,p.end+1,c.loop,k.x,true)
  const anytime=normTime(c.aim,t,p.end+1,c.loop&&c.aim.length>=3,k.yaw)
  const position=c.centre?.(ptime)?.position||location(b)
  const aa=c.heading?.(anytime)?.quaternion
  return {...b,...asPoint(position),...(aa?angular(aa):{}),roll:b.roll}
}
function lookTo(p,point,composition='center',format){
  const v=vec(coords(point)).sub(vec(location(p)))
  if(v.lengthSq()<1e-12)return p
  v.normalize()
  // Solve world-up yaw and pitch for the actual sensor ray. This also
  // keeps the subject at a screen third after roll or an aspect change.
  const {width:w,height:h}=format
  const k=intrinsicsFor(p,w,h)
  const x=w*(composition==='left'?1/3:composition==='right'?2/3:.5)
  const ray=new Vector3((x-k.cx)/k.fx,(k.cy-h/2)/k.fy,-1).normalize()
  ray.applyAxisAngle(new Vector3(0,0,1),rad(p.roll||0))
  const pitch=Math.asin(clamp(v.y/Math.hypot(ray.y,ray.z),-1,1))-Math.atan2(ray.y,-ray.z)
  const z=ray.y*Math.sin(pitch)+ray.z*Math.cos(pitch)
  const yaw=Math.atan2(-v.x,-v.z)-Math.atan2(-ray.x,-z)
  p.yaw=deg(Math.atan2(Math.sin(yaw),Math.cos(yaw)))
  p.pitch=deg(pitch)
  return p
}
export function lockAt(p,t=p.t){
  const a=p.keys.yaw,i=indexAt(a,t)
  const entry=a[i]
  return entry?.aim||null
}
// Interpolate an animated point in world space, then solve the actual
// camera-to-subject angle. Unlocked keys continue free yaw and pitch.
export function withAim(p,t,pose,objectPoint=null,instant=false,format=intrinsic(p)){
 const c=prepare(p),a=p.keys.yaw
 if(!a.length||p.mute.aim)return pose
 const i=indexAt(a,t),left=a[i],right=a[i+1]
 const l=left?.aim,r=right?.aim
 if(!l&&!r||instant&&!l)return pose
 const point=motion=>{
   if(!motion)return null
   const v=motion.mode==='legacy'?c.target?.(pose.lookAt||0)?.position:
      motion.mode==='object'?objectPoint?.(motion.id)||motion.point:motion.point
   return v?coords(v):null
 }
 const from=point(l),to=point(r)
 if(!from&&!to)return pose
 const start=left?.t||0,span=(right?.t??start)-start
 const u=span?clamp((t-start)/span,0,1):0
 const blend=clamp(easeWeight(left?.ease||'smooth',u),0,1)
 const turnLength=clamp((pose.smooth||0)*p.fps,0,span)
 const weight=turnLength>0?easeWeight('smooth',clamp((t-start-(span-turnLength))/turnLength,0,1)):blend
 if(from&&to){
   const point=vec(from).lerp(vec(to),weight)
   const q1=lookTo({...pose},point,l.composition,format),q2=lookTo({...pose},point,r.composition,format)
   return {...pose,...angles(qOf(q1).slerp(qOf(q2),weight))}
 }
 const begin=from?lookTo({...pose},from,l.composition,format):pose
 const end=to?lookTo({...pose},to,r.composition,format):pose
 return {...pose,...angles(qOf(begin).slerp(qOf(end),instant?0:weight))}
}
function keyProfile(keys,t,source){
 if(!keys.length)return source
 const index=Math.max(0,indexAt(keys,t)),a=keys[index],b=keys[index+1]
 const profile=k=>Object.hasOwn(k,'K')?k.K:source
 if(!b||t<=a.t)return profile(a)
 if(!Object.hasOwn(a,'K')&&!Object.hasOwn(b,'K'))return source
 const u=clamp(easeWeight(a.ease,(t-a.t)/(b.t-a.t)),0,1)
 return blendProfile(profile(a),profile(b),u)
}
export function getPose(path,t=path.t,objectPoint=null,format=intrinsic(path)){
  const p=readyPath(path),c=prepare(p),b=p.base,k=p.keys
  t=clamp(t,0,p.end)
  const raw=baseAt(p,t,c),result={...raw}
  if(c.raw){
    for(const f of ['x','y','z','yaw','pitch'])result[f]+=scalar(k[f],t,0)
  }
  const filmLens=scalar(k.lens,t,raw.lens)
  // Source lenses, including valid anamorphic or long lenses, remain untouched.
  result.lens=Number.isFinite(filmLens)&&filmLens>0?filmLens:lensMM(b.lens)
  result.roll=scalar(k.roll,t,raw.roll,true)
  result.smooth=scalar(k.smooth,t,b.smooth);result.lookAt=scalar(k.lookAt,t,b.lookAt)
  for(const id of groupsOf(p))if(p.mute[id])for(const f of tracks[id])result[f]=b[f]
  const tr=c.map.world(projection(qOf(result),result.x,result.y,result.z))
  Object.assign(result,asPoint(tr.position),angular(tr.quaternion))
  if(p.walk?.bob&&!p.mute.pos){
    let w=p.walk
    if(typeof matchMedia==='undefined'||!matchMedia('(prefers-reduced-motion:reduce)').matches){
      const t0=w.intervals.find(([a,b])=>a<t&&t<b)
      if(t0)result.y+=.028*Math.sin(2*Math.PI*1.85*(t-t0[0])/p.fps)*Math.min(1,(t-t0[0])/3,(t0[1]-t)/3)
    }
  }
  const lens=p.mute.lens?p.base.K:keyProfile(k.lens,t,raw.K)
  const pose=withLens(result,lens?intrinsicsFor(result,format.width,format.height,lens):null)
  return withAim(p,t,pose,objectPoint,false,format)
}
export function localPose(p,pose,t=p.t){
 const c=prepare(p),tr=c.map.local(projection(qOf(pose),pose.x,pose.y,pose.z))
 const w={...pose,...asPoint(tr.position),...angular(tr.quaternion)}
 if(c.raw){
  const q=baseAt(p,t,c)
  for(const f of ['x','y','z','yaw','pitch'])w[f]=f==='yaw'?delta(q.yaw,w.yaw):w[f]-q[f]
 }
 return w
}
export function writePose(p,pose,ids,t=p.t){
 const q=localPose(p,pose,t)
 const values={...q,smooth:q.smooth??0,lookAt:q.lookAt??0}
 for(const g of ids){
   put(p,values,tracks[g],t)
   if(g==='lens'&&p.kind!=='json'){
     const key=p.keys.lens.find(a=>a.t===t)
     // Explicitly record a return to a centred lens too. Otherwise the
     // previous off-axis profile would leak into later keyframes.
     key.K=pose.K?{...pose.K}:null
   }
   if(g==='aim'){
     let found=p.keys.yaw.find(k=>k.t===t)
     if(found?.aim)delete found.aim
   }
 }
 touch(p)
}
export function changedGroups(p,pose,base=getPose(p)){
 return groupsOf(p).filter(id=>!p.mute[id]&&(id==='lens'&&!sameProfile(pose,base)||tracks[id].some(k=>Number.isFinite(pose[k])&&!same(pose[k],base[k],k))))
}
export function resizePath(p,end,fps){
 if(!Number.isFinite(end)||end<1||!Number.isFinite(fps)||fps<=0)return false
 const r=end/p.end
 for(const arr of Object.values(p.keys)){
   if(new Set(arr.map(k=>Math.round(k.t*r))).size!==arr.length)return false
 }
 for(const arr of Object.values(p.keys))arr.forEach(k=>{k.t=Math.round(k.t*r);if(k.tangent!=null)k.tangent/=r})
 if(p.walk)p.walk.intervals=p.walk.intervals.map(([a,b])=>[a*r,b*r])
 p.t=clamp(Math.round(p.t*r),0,end);p.fps=fps;p.end=end
 touch(p);return true
}
export function deleteAt(p,id,t){
 if(fixed(p,id,t))return
 for(const k of tracks[id])p.keys[k]=p.keys[k].filter(a=>a.t!==t)
 touch(p)
}
export function resetOffsets(p){
 for(const k of ['x','y','z','yaw','pitch','roll','lens'])p.keys[k]=[]
 if(p.kind==='orbit')p.keys.lens=[{t:0,v:p.base.lens,ease:'linear'}]
 touch(p)
}
export function poseToCamera(p,width=1280,height=720){
 return {intrinsics:intrinsicsFor(p,width,height),extrinsics:{position:location(p),quaternion:qOf(p).toArray(),coordinateSystem:'rub'}}
}
export function exportPath(p,scene='场景',sample=getPose,format=intrinsic(p)){
 const {width,height}=format
 const cameras=Array.from({length:p.end+1},(_,i)=>{
   const pose=sample===getPose?sample(p,i,null,format):sample(p,i,format),camera=poseToCamera(pose,width,height)
   const source=p.kind==='json'?p.recording?.[i]:null
   if(source?.intrinsics?.width===width&&source.intrinsics.height===height){
     const k=source.intrinsics
     camera.intrinsics={...k,fx:(k.fx||k.fy)*pose.lens/source.lens,fy:k.fy*pose.lens/source.lens}
   }
   return camera
 })
 return JSON.stringify({kind:'worldlabs.camera-path',version:1,name:p.name,scene:{frames:[],file:scene},fps:p.fps,cameras},null,2)
}
function decodeCamera(f,index){
 const k=f?.intrinsics||{},e=f?.extrinsics||{},finite=(a,l)=>Array.isArray(a)&&a.length===l&&a.every(Number.isFinite)
 if(![k.width,k.height,k.fy].every(x=>Number.isFinite(x)&&x>0)||e.coordinateSystem!=='rub'||!finite(e.position,3)||!finite(e.quaternion,4)||new Quaternion(...e.quaternion).lengthSq()<1e-10)throw Error('第 '+(index+1)+' 帧标定无效，请使用 RUB 相机。')
 const lens=Math.min(24,36*k.height/k.width)*k.fy/k.height
 const full={...k,fx:k.fx??k.fy,cx:k.cx??k.width/2,cy:k.cy??k.height/2}
 if(!(full.fx>0)||![full.fx,full.cx,full.cy].every(Number.isFinite))throw Error('第 '+(index+1)+' 帧镜头内参无效')
 return {lens,intrinsics:full,extrinsics:{...e,quaternion:new Quaternion(...e.quaternion).normalize().toArray()}}
}
export async function readPath(file,id,base){
 const name=file.name.replace(/\.(json|fbx)$/i,'')
 if(/\.fbx$/i.test(file.name)){
  const arr=new Uint8Array(await file.arrayBuffer());let s=''
  for(let i=0;i<arr.byteLength;i+=0x8000)s+=String.fromCharCode(...arr.subarray(i,i+0x8000))
  const clip=JSON.parse(await importFBX(btoa(s)))
  const pose=withLens({...base,lens:10.125/Math.tan(rad(clip.fov)/2)},null)
  const p=makePath(id,name,pose,clip.duration,clip.fps,'fbx')
  p.source=clip.source;p.duration=clip.duration;p.sourceFov=clip.fov;p.end=clip.count-1;p.keys.progress.at(-1).t=p.end
  resetOffsets(p);p.base={...getPose(p,0)};touch(p)
  return p
 }
 return readCameraPath(JSON.parse(await file.text()),name,id,base)
}
export function readCameraPath(doc,name,id,base){
 const list=doc.cameras||doc.poses
 if((doc.kind&&doc.kind!=='worldlabs.camera-path')||(doc.version!=null&&doc.version!==1)||!Array.isArray(list)||list.length<2||!Number.isFinite(doc.fps)||doc.fps<=0||doc.fps>60)throw Error('请选择包含至少两帧的 World Labs 相机路径 JSON。')
 const recording=list.map(decodeCamera),zero=recording[0],q=zero.extrinsics
 const pose=withLens({...base,...asPoint(q.position),...angular(q.quaternion),lens:zero.lens},zero.intrinsics)
 const p=makePath(id,name,pose,(recording.length-1)/doc.fps,doc.fps,'json')
 p.sourceLens={...zero.intrinsics};p.recording=recording;p.end=recording.length-1
 resetOffsets(p);return p
}
