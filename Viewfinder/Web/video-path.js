import * as T from './vendor/three.module.js';

const vec = a => new T.Vector3(...a);
const quat = a => new T.Quaternion(...a);
const radians = T.MathUtils.degToRad;
const sameSide = (q,r) => q.dot(r)<0 ? new T.Quaternion(...r.toArray().map(x=>-x)) : r;
function tangent(a,b,c) {
  const log = q => {
    const d = b.clone().conjugate().multiply(sameSide(b,q));
    const v = new T.Vector3(d.x,d.y,d.z), n = v.length();
    return n<1e-6 ? v : v.multiplyScalar(Math.acos(T.MathUtils.clamp(d.w,-1,1))/n);
  };
  const v = log(a).add(log(c)).multiplyScalar(-.25), n = v.length();
  if (n>=1e-6) v.multiplyScalar(Math.sin(n)/n);
  return b.clone().multiply(new T.Quaternion(v.x,v.y,v.z,n<1e-6 ? 1 : Math.cos(n)).normalize());
}
// The outer SQUAD blend uses the signed arc, even for negative dot products.
function blend(a,b,t) {
  const angle = Math.acos(T.MathUtils.clamp(a.dot(b),-1,1));
  const weight = x => angle<1e-6 ? x : Math.sin(angle*x)/Math.sin(angle);
  const r = b.toArray();
  return new T.Quaternion(...a.toArray().map((x,i)=>weight(1-t)*x+weight(t)*r[i])).normalize();
}
function position([a,b,c,d],u) {
  const x = Math.sqrt(a.distanceTo(b)), y = x+Math.sqrt(b.distanceTo(c)), z = y+Math.sqrt(c.distanceTo(d));
  const t = x+(y-x)*u;
  const mix = (p,q,l,h) => p.clone().lerp(q,h-l<1e-6 ? 0 : (t-l)/(h-l));
  const mid = mix(b,c,x,y);
  return mix(mix(mix(a,b,0,x),mid,0,y),mix(mid,mix(c,d,y,z),x,z),x,y);
}
export function spline(keys,loop) {
  const count = keys.length, closed = loop && count>=3;
  const index = i => closed ? (i+count)%count : T.MathUtils.clamp(i,0,count-1);
  const points = keys.map(k=>vec(k.position)), rotations = keys.map(k=>quat(k.quaternion));
  const spans = closed ? count : count-1;
  return progress => {
    if (count<2) return keys[0];
    const t = T.MathUtils.clamp(progress,0,1)*spans, i = Math.min(spans-1,Math.floor(t)), u=t-i;
    const ids = [-1,0,1,2].map(j=>index(i+j));
    const [a,b,c0,d] = ids.map(j=>rotations[j]), c = sameSide(b,c0);
    const q = b.clone().slerp(c,u);
    const result = count===2 ? q : blend(q,tangent(a,b,c).slerp(tangent(b,c,d),u),2*u*(1-u));
    return {position:position(ids.map(j=>points[j]),u).toArray(),quaternion:result.toArray()};
  };
}
function orbitSampler({root,radius,tilt}) {
  const q = quat(root.quaternion), yaw = new T.Euler().setFromQuaternion(q,'YXZ').y;
  const center = vec(root.position).add(new T.Vector3(0,0,-3).applyQuaternion(q));
  return progress => {
    const angle = yaw+2*Math.PI*progress;
    return {position:center.clone().add(new T.Vector3(radius*Math.sin(angle),0,radius*Math.cos(angle))).toArray(),
      quaternion:new T.Quaternion().setFromEuler(new T.Euler(-radians(tilt),angle,0,'YXZ')).toArray()};
  };
}
export function orbitKeys(path) {
  const sample = orbitSampler(path);
  return Array.from({length:path.count},(_,i)=>sample(i/path.count));
}
function calibratedOrbitKeys(path,keys) {
  if(!path.orbitCalibration || !keys.length)return keys;
  const center=vec(pathOrigin(path).position), old=path.orbitCalibration;
  if(path.radius===old.radius && path.tilt===old.tilt)return keys;
  const scale=path.radius/old.radius;
  const pitch=new T.Quaternion().setFromAxisAngle(new T.Vector3(1,0,0),radians(old.tilt-path.tilt));
  return keys.map(pose=>{
    const point=vec(pose.position).sub(center);
    point.x*=scale; point.z*=scale;
    return {...pose,position:point.add(center).toArray(),quaternion:quat(pose.quaternion).multiply(pitch).toArray()};
  });
}
function baked(source) {
  const {nodes,tracks,duration,unit} = JSON.parse(source);
  const chain = nodes.map((v,i)=>{
    const node = new T.Object3D();
    node.name='track'+i;
    node.position.fromArray(v.position); node.quaternion.fromArray(v.quaternion); node.scale.fromArray(v.scale);
    return node;
  });
  chain.slice(1).forEach((child,i)=>chain[i].add(child));
  const mixer=new T.AnimationMixer(chain[0]), camera=chain.at(-1);
  const action=mixer.clipAction(new T.AnimationClip('camera',duration,tracks.map(t=>{
    const Track=t.property==='quaternion'?T.QuaternionKeyframeTrack:T.VectorKeyframeTrack;
    return new Track('track'+t.node+'.'+t.property,t.times,t.values,t.interpolation);
  })));
  action.setLoop(T.LoopOnce,1); action.clampWhenFinished=true;
  const fix=new T.Quaternion().setFromAxisAngle(new T.Vector3(0,1,0),-Math.PI/2);
  return t=>{
    action.reset().play(); mixer.setTime(duration*t);
    return {position:camera.getWorldPosition(new T.Vector3()).multiplyScalar(unit).toArray(),
      quaternion:camera.getWorldQuaternion(new T.Quaternion()).multiply(fix).normalize().toArray()};
  };
}
// Match the published Viewfinder loader. Three.js uses tab depth to close nodes.
export function repairFbxIndentation(buffer) {
  const decoder = new TextDecoder('utf-8', {ignoreBOM:true});
  const signature = 'Kaydara FBX Binary';
  if (decoder.decode(new Uint8Array(buffer, 0, Math.min(buffer.byteLength, signature.length))) === signature) {
    return buffer;
  }
  const text = decoder.decode(buffer);
  const stack = [];
  const fixed = text.replace(/^(\t*)(\w+:.*\{|\})(?=[\t \r]*$)/gm, (line, tabs, node) => {
    if (node !== '}') {
      stack.push(tabs);
      return line;
    }
    const expected = stack.pop();
    return expected === undefined ? line : expected + '}';
  });
  return fixed === text ? buffer : new TextEncoder().encode(fixed).buffer;
}

export async function importFBX(base64) {
  const {FBXLoader}=await import('./vendor/loaders/FBXLoader.js');
  const manager = new T.LoadingManager();
  manager.setURLModifier(()=> 'data:,');
  const loader=new FBXLoader(manager); loader.trimAnimationClips=true;
  const bytes=Uint8Array.from(atob(base64),v=>v.charCodeAt(0));
  const group=loader.parse(repairFbxIndentation(bytes.buffer),'');
  const cameras=[]; group.traverse(c=>{if(c.isPerspectiveCamera)cameras.push(c);});
  if(cameras.length!==1 || group.animations.length!==1)throw Error('请选择只有一台透视相机和一段烘焙动画的 FBX。');
  const camera=cameras[0], clip=group.animations[0], duration=clip.duration, fov=camera.fov;
  const unit=Number(group.userData.unitScaleFactor??1)/100;
  const count=Math.max(2,Math.round(duration*30)),fps=count/duration;
  if(!(unit>0 && Number.isFinite(unit) && fov>=25 && fov<=90 && fps>0 && fps<=60 && count<=36000))throw Error('请检查 FBX 单位、动画时长和视场角（25–90°）。');
  const chain=[],tracks=[];
  for(let n=camera;n;n=n.parent)chain.unshift(n);
  for(const track of clip.tracks) {
    const {nodeName,propertyName:property}=T.PropertyBinding.parseTrackName(track.name);
    const node=chain.indexOf(T.PropertyBinding.findNode(group,nodeName));
    if(node>=0 && ['quaternion','position','scale'].includes(property))
      tracks.push({node,property,times:Array.from(track.times),values:Array.from(track.values),interpolation:track.getInterpolation()});
  }
  const nodes=chain.map(n=>({position:n.position.toArray(),quaternion:n.quaternion.toArray(),scale:n.scale.toArray()}));
  return JSON.stringify({source:JSON.stringify({duration,unit,nodes,tracks}),duration,count,fov,fps});
}
// The original root and key poses of 0.1.x archives stay in their creation space.
// A parent maps that space into the edited scene, including procedural and baked motion.
export function pathOrigin(path) {
  const pose=path.root;
  if(!pose)return {position:[0,0,0],quaternion:[0,0,0,1],scale:[1,1,1]};
  const center=vec(pose.position), q=quat(pose.quaternion);
  if(path.radius!=null)center.add(new T.Vector3(0,0,-3).applyQuaternion(q));
  const yaw=new T.Euler().setFromQuaternion(q,'YXZ').y;
  return {position:center.toArray(),quaternion:new T.Quaternion().setFromAxisAngle(new T.Vector3(0,1,0),yaw).toArray(),scale:[1,1,1]};
}
export function pathMapping(path) {
  const from=pathOrigin(path), to=path.parent;
  if(!to)return {world:p=>p,local:p=>p};
  const a=vec(from.position), b=vec(to.position), q=quat(to.quaternion).normalize();
  const inv=quat(from.quaternion).invert(), scale=vec(to.scale);
  const rotation=q.clone().multiply(inv);
  function map(p,reverse) {
    if(!p)return p;
    const v=vec(p.position),r=quat(p.quaternion);
    if(reverse) {
      v.sub(b).applyQuaternion(q.clone().invert()).divide(scale).applyQuaternion(quat(from.quaternion)).add(a);
      r.premultiply(rotation.clone().invert());
    } else {
      v.sub(a).applyQuaternion(inv).multiply(scale).applyQuaternion(q).add(b);
      r.premultiply(rotation);
    }
    return {...p,position:v.toArray(),quaternion:r.normalize().toArray()};
  }
  return {world:p=>map(p,false),local:p=>map(p,true)};
}

export function sequence(path,width,height,sourceSampler) {
  const {count,fov,source,recorded,radius,closed}=path;
  const mapping=pathMapping(path);
  const entries=path.keys??[];
  const procedural=radius!=null && !!path.root && !path.sceneSuppressOrbit && !entries.length;
  const orbit=procedural?orbitSampler(path):null;
  const stored=entries.filter(k=>!k.hidden).map(k=>k.pose);
  const baseKeys=orbit?Array.from({length:count},(_,i)=>orbit(i/count)):
    radius!=null?calibratedOrbitKeys(path,stored):stored;
  const keys=baseKeys.map(mapping.world);
  const loop=(radius!=null||closed)&&keys.length>=3;
  const intervals=source||loop||orbit?count:Math.max(1,count-1);
  const sourceAt=sourceSampler ?? (source?baked(source):null);
  const sample=source?t=>mapping.world(sourceAt(t)):orbit?t=>mapping.world(orbit(t)):
    recorded?t=>keys[Math.round(t*intervals)]:spline(keys,loop);
  const fy=height/(2*Math.tan(radians(fov)/2));
  const intrinsics={width,height,fx:fy,fy,cx:width/2,cy:height/2};
  const camera=t=>({intrinsics,extrinsics:{...sample(t),coordinateSystem:'rub'}});
  return {count,intervals,keys,baseKeys,mapping,sourceAt,camera,proceduralOrbit:!!orbit,baked:!!source,frames:()=>Array.from({length:count},(_,i)=>camera(i/intervals))};
}
