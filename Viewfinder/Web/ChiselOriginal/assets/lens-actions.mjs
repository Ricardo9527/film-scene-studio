import {s as T} from './three.module--siJ5jIJ.js';
import {J as toLocal, rt as worldTransform, nt as worldMatrix} from './scene-node-Dbbxq1Ut.js';
import {v as makeTarget, r as aimedCamera, w as chooseProjection, s as cameraProjection,
  f as dollyZoom, m as nearClip, x as isometric, b as isometricPosition, g as frameHeight} from './scene-camera-iHP7Wznx.js';
import {cr as tracksOf, Zn as pathCurve, Wr as frameCount, Cr as shotAt} from './semantic-class-C55zVBzP.js';
import {channelOf, readMotion, putDirection, directionParam} from './camera-direction.mjs';

function editable(node,nodes) {
  const visited = new Set();
  for (let element=node; element; element=nodes.find(e=>e.id===element.parentId)) {
    if (element.locked) throw Error('此机位或路径已锁定。');
    if (visited.has(element.id)) throw Error('场景关系存在循环。');
    visited.add(element.id);
  }
}

function duplicate(camera,op,nodes,replace) {
  const next = {...structuredClone(camera),id:crypto.randomUUID(),name:op.name?.trim() ?? camera.name+' 副本'};
  const from = worldTransform(camera,nodes).position;
  const position = op.position ?? from;
  next.position = toLocal(position,camera.parentId,nodes);
  if (!next.position.every(Number.isFinite)) throw Error('无法在当前父级下放置机位。');
  const target = nodes.find(n=>n.id===camera.lookAtId);
  if (target?.kind==='lookAtTarget') {
    const world = worldTransform(target,nodes).position.map((x,i)=>x+position[i]-from[i]);
    const aim = {...structuredClone(target),id:crypto.randomUUID(),locked:false,
      position:toLocal(world,target.parentId,nodes)};
    next.lookAtId = aim.id;
    replace(aim);
  } else {
    delete next.lookAtId;
    if (camera.aiming !== false && target) throw Error('不能独立复制由外部节点驱动的机位。');
  }
  replace(next);
  return next.id;
}

function setLens(camera,op,nodes) {
  const next = {...camera};
  if (op.dollyZoom !== undefined) {
    if (isometric(camera,nodes)) throw Error('等轴测机位没有标准投影的 Dolly 参数。');
    next.dollyZoom = dollyZoom(op.dollyZoom);
  }
  if (op.nearClip !== undefined) next.nearClip = nearClip(op.nearClip);
  if (op.projection !== undefined || op.strength !== undefined) {
    const old = cameraProjection(camera);
    const lens = chooseProjection(old,op.projection ?? old.kind);
    if (lens.kind==='none' && op.strength!==undefined) throw Error('直线投影没有变形强度。');
    next.lensWarp = op.strength===undefined ? lens : {...lens,strength:op.strength};
  }
  if (op.warpCaptures !== undefined) next.warpCaptures = op.warpCaptures;
  return next;
}

function setIsometric(camera,op,nodes,replace) {
  const target = nodes.find(node=>node.id===camera.lookAtId && node.kind==='lookAtTarget');
  const previous = camera.isometric;
  if (!op.enabled) {
    if (!previous) return;
    const {isometric:_,...next} = camera;
    const point = target ? toLocal(worldTransform(target,nodes).position,camera.parentId,nodes) : null;
    const position = point ? isometricPosition(point,previous.azimuth,previous.frameHeight,previous.fovBefore,previous.pitch) : camera.position;
    replace({...next,fov:previous.fovBefore,position});
    return;
  }
  let aim = target;
  if (!aim) {
    const draft = makeTarget(camera);
    const direction = draft.position.map((x,i)=>x-camera.position[i]);
    const distance = Math.max(1,direction[1]<-.05 ? Math.min(-camera.position[1]/direction[1],500) : 10);
    aim = {...draft,position:camera.position.map((x,i)=>x+direction[i]*distance)};
    replace(aim);
  }
  const point = target ? toLocal(worldTransform(target,nodes).position,camera.parentId,nodes) : aim.position;
  const delta = camera.position.map((x,i)=>x-point[i]);
  const settings = {...(previous ?? {
    azimuth:(Math.atan2(delta[0],delta[2])+Math.PI*2)%(Math.PI*2),
    frameHeight:frameHeight(2*Math.hypot(...delta)*Math.tan(camera.fov*Math.PI/360)),
    fovBefore:camera.fov,
  })};
  if (op.azimuth !== undefined) settings.azimuth=(op.azimuth%360)*Math.PI/180;
  if (op.pitch !== undefined) settings.pitch=op.pitch*Math.PI/180;
  if (op.frameHeight !== undefined) {
    if (op.frameHeight!==frameHeight(op.frameHeight)) throw Error('等轴测画幅超出原生尺寸范围。');
    settings.frameHeight=op.frameHeight;
  }
  const position=isometricPosition(point,settings.azimuth,settings.frameHeight,5,settings.pitch);
  replace({...camera,aiming:true,fov:5,lookAtId:aim.id,position,roll:undefined,isometric:settings});
}

function setAiming(camera,op,nodes,replace) {
  if (camera.isometric && !op.aiming) throw Error('先退出等轴测模式，再解除注视。');
  const target = nodes.find(n=>n.id===camera.lookAtId && n.kind==='lookAtTarget');
  if (op.aiming) {
    const aim = target ?? makeTarget(camera);
    if (!target) replace(aim);
    replace({...camera,aiming:true,lookAtId:aim.id});
  } else {
    const resolved = aimedCamera(camera,nodes);
    replace({...camera,aiming:false,rotation:resolved.rotation});
  }
}

function updateDirection(path,op,nodes,resolveID,tracks) {
  if (op.frame<0 || op.frame>=frameCount(tracks)) throw Error('方向关键帧超出当前路径。');
  const curve = pathCurve(nodes,path.id);
  const shot = curve && shotAt(tracks,op.frame,null,curve);
  if (!shot) throw Error('没有可采样的相机路径。');
  const heading = op.direction ?? (shot.aim ?? shot.lookAt).map((x,i)=>x-shot.position[i]);
  if (Math.hypot(...heading)<1e-7) throw Error('方向向量长度必须大于零。');
  const motion = {mode:op.mode,direction:heading,composition:op.composition,aspect:op.aspect};
  if (op.mode==='point') {
    if (!op.point || Math.hypot(...op.point.map((x,i)=>x-shot.position[i]))<1e-7) {
      throw Error('请提供与相机所在位置不同的锁定点。');
    }
    motion.point=op.point;
  }
  if (op.mode==='object') {
    const target = nodes.find(n=>n.id===resolveID(op.objectID));
    if (!target || target.kind==='camera' || target.kind==='lookAtTarget' || target.kind==='curvePoint' || target.role) {
      throw Error('请选择路径之外的场景对象。');
    }
    const matrix = worldMatrix(target,nodes);
    if (Math.abs(matrix.determinant())<1e-10) throw Error('无法为此对象换算局部锁定点。');
    const point = op.point ?? worldTransform(target,nodes).position;
    if (Math.hypot(...point.map((x,i)=>x-shot.position[i]))<1e-7) throw Error('锁定点不能与相机位置相同。');
    motion.id=target.id;
    motion.name=target.name;
    motion.point=point;
    motion.local=new T.Vector3(...point).applyMatrix4(matrix.clone().invert()).toArray();
  }
  const valid = readMotion(motion);
  if (!valid) throw Error('方向关键帧的参数无效。');
  const next = putDirection(tracks,op.frame,valid);
  return {...next,channels:next.channels.map(c=>c.param===directionParam ? {...c,enabled:true} : c)};
}

export function applyLens(op,{nodes,replace,resolveID}) {
  const node = nodes.find(n=>n.id===resolveID(op.id));
  if (!node) throw Error('未找到机位或路径。');
  editable(node,nodes);
  if (op.action==='duplicateCamera' || op.action==='setCameraLens' || op.action==='setCameraAiming' || op.action==='setCameraIsometric') {
    if (node.kind!=='camera') throw Error('请选择原生 Chisel 机位。');
    if (op.action==='duplicateCamera') return duplicate(node,op,nodes,replace);
    if (op.action==='setCameraAiming') setAiming(node,op,nodes,replace);
    else if (op.action==='setCameraIsometric') setIsometric(node,op,nodes,replace);
    else replace(setLens(node,op,nodes));
    return;
  }
  if (node.role !== 'flythroughPath') throw Error('请选择原生 Chisel 相机路径。');
  const tracks=tracksOf(nodes,node.id);
  let next;
  if (op.action==='setPathChannelEnabled') {
    const channel = channelOf(tracks,op.param);
    if (!channel) throw Error('请先给此轨道打关键帧。');
    const channels=tracks.channels.map(c=>c===channel ? {...c,enabled:op.enabled} : c);
    next={...tracks,channels};
  } else if (op.action==='setPathDirectionKey') {
    next=updateDirection(node,op,nodes,resolveID,tracks);
  } else if (op.action==='removePathDirectionKey') {
    const direction=channelOf(tracks,directionParam);
    if (!direction?.keys.some(k=>k.frame===op.frame)) throw Error('此帧没有方向关键帧。');
    const rest=direction.keys.filter(k=>k.frame!==op.frame);
    next={...tracks,channels:tracks.channels.flatMap(c=>c!==direction ? [c] : rest.length ? [{...c,keys:rest}] : [])};
  } else {
    throw Error('未知的镜头操作。');
  }
  replace({...node,flythroughTracks:next});
}

export function describeLens(node,nodes) {
  if (node.kind!=='camera') return {};
  return {lens:{dollyZoom:node.dollyZoom ?? 0,nearClip:node.nearClip ?? 0,
    warp:cameraProjection(node),warpCaptures:!!node.warpCaptures,aiming:node.aiming!==false,
    targetID:node.lookAtId ?? null,isometric:isometric(node,nodes) ? node.isometric : null}};
}
