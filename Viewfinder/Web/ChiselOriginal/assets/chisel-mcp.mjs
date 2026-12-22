import {lensSpecs} from './lens-schema.mjs';
import {applyLens,describeLens} from './lens-actions.mjs';
import {shapeSpecs} from './native-shape-schema.mjs';
import {applyShape,describeShape} from './native-shape-actions.mjs';
import {constructionSpecs} from './construction-schema.mjs';
import {applyConstruction,describeConstruction} from './construction-actions.mjs';
import {modelingSpecs} from './modeling-schema.mjs';
import {applyModeling,describeModeling} from './modeling-actions.mjs';
import {E as store} from './chisel-store-VdnWkLku.js';
import {Rt as makeShape, rt as worldTransform, nt as worldMatrix, J as fromWorld} from './scene-node-Dbbxq1Ut.js';
import {_ as makeCamera, v as makeAim} from './scene-camera-iHP7Wznx.js';
import {v as makePoint, E as curvePoints} from './scene-curve-deGnkerw.js';
import {nr as makePath, Zn as pathCurve, pr as targetPath, cr as tracksOf, Wr as frameCount, Ur as fpsOf,
  Cr as shotAt, Dr as shotQuaternion, pi as normalizeTracks, hi as resizeTracks, ii as changeFPS,
  ui as setTrackMode, di as setTrackPreset} from './semantic-class-C55zVBzP.js';
import {u as easeOf, c as presetOf, s as modeOf, d as tangentOf} from './point-timing-BHuYN8A_.js';
import {checkChiselEdits, checkChiselPreview, chiselActions, extendedSpecs} from './chisel-mcp-schema.mjs';
import {blockoutSpecs} from './blockout-schema.mjs';
import {requireModelGroup,requireGroupedModel,isModelNode,validateGroupName} from './agent-groups.mjs';
import {applyBlockout,reparentKeepingWorld} from './blockout-actions.mjs';
import {buildProceduralNode, nodeRecipe} from './procedural-node.mjs';
import {engineVersion} from './forma-archive.mjs';
import {referencesOf,resolveReference} from './agent-references.mjs';

const toRadians = degrees => degrees * Math.PI / 180;
const toDegrees = radians => radians * 180 / Math.PI;
const defaultFrames = 1681;
const keyLimits = {
  'path.progress': [0, 1], 'lookAt.progress': [0, 1], 'camera.fov': [5, 160],
  'camera.roll': [-180, 180], 'camera.smoothing': [0, 2],
};
const progressParams = new Set(['path.progress', 'lookAt.progress']);
const pathPointRoles = new Set(['flythroughPath', 'lookAtPath']);

function refusal(message) { throw new Error(message); }
const maxFrames = state => Math.min(defaultFrames, state.videoMaxFrames ?? defaultFrames);
const distance = (first, second) => Math.hypot(...first.map((value, axis) => value - second[axis]));
const getNode = (nodes, id) => nodes.find(node => node.id === id);

function editable(nodes, node) {
  if (!node) refusal('未找到 Chisel 节点。');
  for (let ancestor = node; ancestor; ancestor = getNode(nodes, ancestor.parentId)) {
    if (ancestor.locked) refusal('节点已锁定。');
  }
  return node;
}
function requirePath(nodes, id) {
  const node = getNode(nodes, id);
  if (node?.role !== 'flythroughPath') refusal('未找到 Chisel 相机路径。');
  return node;
}
function requireDistinct(eye, target) {
  if (distance(eye, target) < 0.000001) refusal('相机位置与注视点必须不同。');
}
function worldPosition(node, nodes) {
  return worldTransform(node, nodes).position;
}
function setBoxSize(node, size) {
  if (!size) return node;
  if (node.shape !== 'box') refusal('实体尺寸 size 适用于长方体。其他形状可修改 scale。');
  const [width, height, depth] = size;
  return {...node, params: {...node.params, width, height, depth}};
}
function applyNodeTransform(node, op, nodes) {
  return {
    ...node,
    ...op.name === undefined ? {} : {name: op.name.trim()},
    ...op.position === undefined ? {} : {position: fromWorld(op.position, node.parentId, nodes)},
    ...op.rotation === undefined ? {} : {rotation: op.rotation.map(toRadians)},
    ...op.scale === undefined ? {} : {scale: op.scale},
    ...op.hidden === undefined ? {} : {hidden: op.hidden},
  };
}
function trackChannel(param, keys) {
  return {param, mode: 'custom', keys};
}
function withChannel(tracks, param, keys) {
  const previous = tracks.channels.find(channel => channel.param === param);
  const channel = {...previous, ...trackChannel(param, keys), enabled: true};
  return {...tracks, channels: [...tracks.channels.filter(item => item.param !== param), ...(keys.length ? [channel] : [])]};
}
function putKey(tracks, op, removing = false) {
  const {frame, param, value, ease, tangent, autoTangent} = op;
  if (frame >= frameCount(tracks)) refusal('关键帧超出当前相机路径。');
  const keys = tracks.channels.find(channel => channel.param === param)?.keys ?? [];
  const before = keys.find(key => key.frame === frame);
  const endpoint = progressParams.has(param) && (frame === 0 || frame === frameCount(tracks) - 1);
  if (removing) {
    if (!before || endpoint) refusal('该关键帧不存在或由路径端点控制。');
    return withChannel(tracks, param, keys.filter(key => key !== before));
  }
  if (value === undefined && (!before || ease === undefined && tangent === undefined && !autoTangent)) {
    refusal('创建关键帧需要 value。编辑已有关键帧时请指定值、缓动或切线。');
  }
  const range = keyLimits[param];
  if (range && value !== undefined && (value < range[0] || value > range[1])) refusal('关键帧的值超出该轨道范围。');
  if (endpoint && value !== undefined && value !== Number(frame > 0)) refusal('路径端点进度由曲线控制。');
  const key = {...before, frame, value: value ?? before.value};
  if (ease !== undefined) {
    key.ease = ease;
    delete key.autoEase;
    delete key.tangent;
  }
  if (tangent !== undefined) {
    key.tangent = tangent;
    delete key.autoEase;
  } else if (autoTangent) {
    delete key.tangent;
  }
  return normalizeTracks(withChannel(tracks, param,
    [...keys.filter(item => item.frame !== frame), key].sort((a, b) => a.frame - b.frame)));
}
function editTrack(tracks, op) {
  if (!tracks.channels.some(channel => channel.param === op.param && channel.keys.length)) {
    if (!progressParams.has(op.param)) refusal('请先在该轨道上建立关键帧。');
    tracks = withChannel(tracks, op.param, [{frame: 0, value: 0}, {frame: frameCount(tracks) - 1, value: 1}]);
  }
  return op.preset ? setTrackPreset(tracks, op.param, op.preset) : setTrackMode(tracks, op.param, op.mode);
}
function retimePath(tracks, op, maximum) {
  const fps = op.fps ?? fpsOf(tracks);
  const newCount = op.frames ?? Math.round(frameCount(tracks) * fps / fpsOf(tracks));
  if (newCount < 2 || newCount > maximum) refusal('帧数超出当前 Chisel 时间线范围。');
  const retimed = op.frames === undefined && op.fps !== undefined ? changeFPS(tracks, fps, maximum)
    : op.frames === undefined ? tracks : {...resizeTracks(tracks, op.frames), fps};
  return normalizeTracks(retimed);
}
function waypointsTrack(param, waypoints, valueFor, ease) {
  const keys = waypoints.flatMap((point, index) => {
    const value = valueFor(point, index);
    return value === undefined ? [] : [{frame: point.frame, value, ease: point.ease ?? ease}];
  });
  return keys.length ? [trackChannel(param, keys)] : [];
}
function pathWithWaypoints(state, nodes, op) {
  const {frames, waypoints} = op;
  if (frames > maxFrames(state)) refusal('帧数超出当前 Chisel 时间线范围。');
  if (waypoints[0].frame !== 0 || waypoints.at(-1).frame !== frames - 1) {
    refusal('路径点必须覆盖第 0 帧和最后一帧。');
  }
  for (const [index, point] of waypoints.entries()) {
    const before = waypoints[index - 1];
    if (before && (before.frame >= point.frame || distance(before.position, point.position) < 0.000001)) {
      refusal('路径点时间必须递增，且相邻位置必须不同。');
    }
    requireDistinct(point.position, point.target ?? op.target);
  }
  const ease = op.ease ?? 'smooth';
  const base = {channels: [], fps: op.fps ?? 24, frames,
    rest: {fov: op.fov ?? 60, roll: op.roll ?? 0, lookAt: op.target, smoothing: 0}};
  const initial = makePath(base, nodes);
  const path = {...initial, name: op.name?.trim() ?? initial.name};
  const points = waypoints.map((point, index) => makePoint(path, point.position, index + 1));
  const knots = pathCurve([...nodes, path, ...points], path.id)?.knots;
  if (!knots || knots.length !== points.length) refusal('无法用这些位置建立相机路径。');
  const startValue = (value, defaults) => (point, index) => point[value] ?? (index === 0 ? defaults : undefined);
  const tracks = {...base, channels: [
    ...waypointsTrack('path.progress', waypoints, (_, index) => knots[index], ease),
    ...(waypoints.some(point => point.target) ? ['x','y','z'].flatMap((axis, index) =>
      waypointsTrack('lookAt.' + axis, waypoints, point => (point.target ?? op.target)[index], ease)) : []),
    ...(waypoints.some(point => point.fov !== undefined) ?
      waypointsTrack('camera.fov', waypoints, startValue('fov', base.rest.fov), ease) : []),
    ...(waypoints.some(point => point.roll !== undefined) ?
      waypointsTrack('camera.roll', waypoints, startValue('roll', base.rest.roll), ease) : []),
  ]};
  return [{...path, flythroughTracks: normalizeTracks(tracks)}, ...points];
}
function movePoint(nodes, path, op, replace) {
  const point = editable(nodes, getNode(nodes, op.pointID));
  const linked = targetPath(nodes, path.id);
  const pointCurve = [path, linked].find(curve => curve && pathPointRoles.has(curve.role) &&
    curvePoints(curve.id, nodes).some(item => item.id === point.id));
  if (point.kind !== 'curvePoint' || !pointCurve) refusal('此控制点不属于该相机路径。');
  const local = fromWorld(op.position, point.parentId, nodes);
  const updated = {...point, position: local};
  const nextNodes = nodes.map(node => node === point ? updated : node);
  const original = pathCurve(nodes, path.id);
  const next = pathCurve(nextNodes, path.id);
  const oldKnots = (pointCurve === path ? original : original?.target)?.knots;
  const newKnots = (pointCurve === path ? next : next?.target)?.knots;
  if (!oldKnots || !newKnots || oldKnots.length !== newKnots.length ||
      newKnots.some((knot, index) => !Number.isFinite(knot) || (index > 0 && knot <= newKnots[index - 1]))) {
    refusal('移动后路径包含重合点。');
  }
  const param = pointCurve === path ? 'path.progress' : 'lookAt.progress';
  const tracks = tracksOf(nodes, path.id);
  const channel = tracks.channels.find(channel => channel.param === param);
  replace(updated);
  if (!channel) return;
  const keys = channel.keys.map(key => {
    const index = oldKnots.findIndex(knot => Math.abs(knot - key.value) < 0.000001);
    return index < 0 ? key : {...key, value: newKnots[index]};
  });
  replace({...path, flythroughTracks: {...tracks, channels: tracks.channels.map(item => item === channel ? {...item, keys} : item)}});
}

export async function stageEdits(state, operations, signal, native, evaluateModel) {
  const originals = new Map(state.nodes.map(node => [node.id, node]));
  const staged = new Map(originals);
  const refs = new Map();
  const arrays = new Set();
  const identifiers = {};
  const outcomes = [];
  const replace = node => staged.set(node.id, node);
  const remove = id => {
    if (!staged.delete(id)) refusal('未找到要移出的对象。');
  };
  const insertBefore = (node, beforeID) => {
    if (staged.has(node.id) || !staged.has(beforeID)) refusal('控制点插入位置失效。');
    const order = [...staged];
    staged.clear();
    for (const [key, value] of order) {
      if (key===beforeID) replace(node);
      replace(value);
    }
  };
  const resolveID = value => value?.startsWith('@') ? refs.get(value.slice(1)) : value;
  for (const op of operations) {
    const nodes = [...staged.values()];
    const id = resolveID(op.id);
    let newID;
    const context={nodes,replace,resolveID,state,remove,insertBefore,native};
    if (Object.hasOwn(lensSpecs,op.action)) {
      newID=applyLens(op,context);
    } else if (Object.hasOwn(shapeSpecs,op.action)) {
      newID=applyShape(op,context);
    } else if (Object.hasOwn(constructionSpecs,op.action)) {
      newID=applyConstruction(op,context);
    } else if (Object.hasOwn(modelingSpecs,op.action)) {
      newID=applyModeling(op,context);
      if (['setRepetition','scatterOnCurve','createScatterCurve'].includes(op.action)) arrays.add(id);
    } else if (Object.hasOwn(blockoutSpecs,op.action)) {
      newID = applyBlockout(op, {nodes,replace,resolveID});
    } else if (op.action === 'createProcedural' || op.action === 'updateProcedural') {
      const previous = op.action === 'updateProcedural' ? editable(nodes, staged.get(id)) : null;
      // Validate the destination before starting the Forma worker.
      const parent = previous ? null : requireModelGroup(staged,resolveID(op.parentID));
      const {node} = await buildProceduralNode(op,previous,nodes,signal,evaluateModel);
      if (previous) replace(node);
      else {
        replace(reparentKeepingWorld(applyNodeTransform(node,op,nodes),parent,nodes,staged));
        newID = node.id;
      }
    } else if (op.action === 'setReference' || op.action === 'clearReference') {
      const current = editable(nodes,staged.get(id));
      const updated = {...current};
      if (op.action === 'setReference') updated.fsReference = resolveReference(state,op);
      else delete updated.fsReference;
      replace(updated);
    } else if (op.action === 'setLocked') {
      const node = staged.get(id);
      if (!node) refusal('未找到 Chisel 节点。');
      if (node.parentId) editable(nodes, staged.get(node.parentId));
      replace({...node,locked:op.locked});
    } else if (op.action === 'removeObject') {
      const node = editable(nodes, staged.get(id));
      if ((node.kind && node.kind !== 'shape') || nodes.some(n => n.parentId === id || n.sourceId === id)) {
        refusal('仅可删除无附属节点和实例引用的独立几何物体。');
      }
      return {steps:[{type:'removeNode',node,descendants:[],index:nodes.indexOf(node)}],
        nodes:nodes.filter(n=>n!==node),outcomes:[{action:op.action,id}],identifiers};
    } else if (op.action === 'addPrimitive') {
      const parent = requireModelGroup(staged,resolveID(op.parentID));
      const geometry = makeShape(op.shape, undefined, op.position);
      const shape = setBoxSize(applyNodeTransform(geometry, op, nodes), op.size);
      replace(reparentKeepingWorld(shape,parent,nodes,staged));
      newID = shape.id;
    } else if (op.action === 'updateNode') {
      const node = editable(nodes, staged.get(id));
      if (node.kind === 'camera' || node.kind === 'lookAtTarget' || node.kind === 'curvePoint' || pathPointRoles.has(node.role)) {
        refusal('请使用对应的相机或路径操作。');
      }
      if (op.name && node.kind==='group') validateGroupName(op.name);
      replace(setBoxSize(applyNodeTransform(node, op, nodes), op.size));
    } else if (op.action === 'addCamera' || op.action === 'updateCamera') {
      const node = op.action === 'addCamera' ? makeCamera() : editable(nodes, staged.get(id));
      if (node.kind !== 'camera') refusal('该节点不是相机。');
      let camera = applyNodeTransform(node, op, nodes);
      camera = {...camera,
        ...op.fov === undefined ? {} : {fov: op.fov},
        ...op.roll === undefined ? {} : {roll: op.roll},
      };
      const linked = staged.get(node.lookAtId);
      if (op.target) {
        requireDistinct(op.position ?? worldPosition(camera, nodes), op.target);
        const aim = linked ? editable(nodes, linked) : makeAim(camera);
        if (aim.kind !== 'lookAtTarget') refusal('相机注视目标不可编辑。');
        if (linked && nodes.some(item => item !== node && item.lookAtId === linked.id)) {
          refusal('此注视点由多个相机共享。');
        }
        replace({...aim, position: fromWorld(op.target, aim.parentId, nodes)});
        camera = {...camera, aiming: true, lookAtId: aim.id};
      } else if (op.position && linked && node.aiming !== false) {
        requireDistinct(op.position, worldPosition(linked, nodes));
      }
      replace(camera);
      if (op.action === 'addCamera') newID = camera.id;
    } else if (op.action === 'addPath') {
      const additions = pathWithWaypoints(state, nodes, op);
      additions.forEach(replace);
      newID = additions[0].id;
    } else {
      const path = editable(nodes, requirePath(nodes, id));
      const tracks = tracksOf(nodes, path.id);
      const targetCurve = targetPath(nodes, path.id);
      if (op.action === 'movePathPoint') {
        movePoint(nodes, path, op, replace);
      } else if (op.action === 'updatePath') {
        if (op.target && targetCurve) refusal('此路径使用注视曲线，请移动对应的注视控制点。');
        let next = retimePath(tracks, op, maxFrames(state));
        if (op.target) {
          next = {...next, rest: {...next.rest, lookAt: op.target},
            channels: next.channels.filter(item => !/^lookAt\.[xyz]$/.test(item.param))};
        }
        replace({...path, name: op.name?.trim() ?? path.name, flythroughTracks: next});
      } else {
        if (/^lookAt\.[xyz]$/.test(op.param) && targetCurve) refusal('此路径使用注视曲线，请编辑 lookAt.progress。');
        if (op.param === 'lookAt.progress' && !targetCurve) refusal('此路径没有注视曲线。');
        const next = op.action === 'setPathTrack' ? editTrack(tracks, op) :
          putKey(tracks, op, op.action === 'removePathKey');
        replace({...path, flythroughTracks: next});
      }
    }
    if (op.ref !== undefined) {
      if (!newID || refs.has(op.ref) || !/^[a-zA-Z][a-zA-Z0-9_-]{0,63}$/.test(op.ref)) refusal('批内 ref 必须为唯一的短名称。');
      refs.set(op.ref, newID);
      Object.defineProperty(identifiers, op.ref, {value: newID, enumerable: true});
    }
    outcomes.push({action: op.action, id: newID ?? id, ...(op.ids ? {ids:op.ids.map(resolveID)} : {})});
  }
  // A later reparent or ungroup must not strand a model at the root.
  // A lock applied after placement is legal.
  for (const [id,node] of staged) {
    const repeated = arrays.has(id) && (node.repeat?.path || node.repeat?.mirror?.length || node.repeat?.radialAxis);
    const previous = originals.get(id);
    if (repeated || (isModelNode(node) && (!previous || previous.parentId !== node.parentId))) {
      requireGroupedModel(staged,node,false);
    }
  }
  // Remove in reverse order. An inverse batch then restores original positions,
  // including interleaved control points, before the next user gesture.
  const steps = [];
  for (let index=state.nodes.length-1; index>=0; index--) {
    const node=state.nodes[index];
    if (!staged.has(node.id)) steps.push({type:'removeNode',node,descendants:[],index});
  }
  let index=0, pending=[];
  const flushAdded = () => {
    if (pending.length) steps.push({type:'addNodes',nodes:pending,index:index-pending.length});
    pending=[];
  };
  for (const [id, node] of staged) {
    const original=originals.get(id);
    if (!original) pending.push(node);
    else {
      flushAdded();
      if (original!==node) steps.push({type:'replaceNode', before:original, after:node});
    }
    ++index;
  }
  flushAdded();
  return {steps, nodes:[...staged.values()], outcomes, identifiers};
}

function vector(value) { return Array.isArray(value) ? [...value] : null; }
async function describeNode(node, nodes, references) {
  const box = node.shape === 'box' ? node.params : null;
  const aim = node.aiming !== false ? getNode(nodes, node.lookAtId) : null;
  const visibility = {};
  for (let current = node; current; current = getNode(nodes, current.parentId)) {
    if (current.hidden) visibility.hiddenBy ??= current.id;
    if (current.locked) visibility.lockedBy ??= current.id;
  }
  let procedural;
  try { procedural = await nodeRecipe(node); }
  catch (error) { visibility.recipeError = error.message; }
  return {
    id: node.id, name: node.name, kind: node.kind ?? 'mesh', shape: node.shape ?? null, role: node.role ?? null,
    worldMatrix:worldMatrix(node,nodes).toArray(),
    parentID: node.parentId ?? null, position: worldPosition(node, nodes), localPosition: vector(node.position),
    localRotation: node.rotation?.map(toDegrees) ?? null, localScale: vector(node.scale),
    hidden: !!node.hidden, locked: !!node.locked, size: box ? [box.width, box.height, box.depth] : null,
    effectiveHidden:!!visibility.hiddenBy, effectiveLocked:!!visibility.lockedBy, ...visibility,
    ...(procedural ? {procedural,unitScale:node.unitScale ?? 1} : {}),
    ...(node.fsReference ? {reference:{...node.fsReference, current:references.some(r =>
      r.iterationID===node.fsReference.iterationID && r.cameraID===node.fsReference.cameraID &&
      r.imageID===node.fsReference.imageID)}} : {}),
    ...describeLens(node,nodes), ...describeShape(node,nodes), ...describeConstruction(node,nodes), ...describeModeling(node,nodes),
    ...(node.kind==='wall' ? {height:node.height, thickness:node.thickness, closed:!!node.closed} : {}),
    ...(node.kind==='window' ? {door:!!node.door,width:node.width,height:node.height,station:node.station,sill:node.sill} : {}),
    ...(node.kind === 'camera' ? {fov: node.fov, roll: node.roll ?? 0, target: aim ? worldPosition(aim, nodes) : null} : {}),
  };
}
function describePath(path, nodes) {
  const tracks = tracksOf(nodes, path.id);
  const target = targetPath(nodes, path.id);
  const points = curve => curvePoints(curve.id, nodes).map(point => ({
    id: point.id, position: worldPosition(point.local ?? point, nodes), corner: point.corner,
  }));
  return {
    id: path.id, name: path.name, fps: fpsOf(tracks), frames: frameCount(tracks),
    // duration covers every sample. The playhead stops at the start of the final frame.
    duration: frameCount(tracks) / fpsOf(tracks), endTime: (frameCount(tracks) - 1) / fpsOf(tracks),
    closed: !!path.closed, locked: !!path.locked,
    points: points(path), targetPoints: target ? points(target) : [],
    target: vector(tracks.rest?.lookAt), fov: tracks.rest?.fov ?? 60, roll: tracks.rest?.roll ?? 0,
    smoothing: tracks.rest?.smoothing ?? 0,
    channels: tracks.channels.map(channel => {
      const loop = channel.param === 'lookAt.progress' ? !!target?.closed : channel.param === 'path.progress' && !!path.closed;
      const mode = modeOf(channel);
      return {
        param: channel.param, enabled: channel.enabled !== false, mode,
        // The direction channel is authored in the UI. The scalar edit schema
        // intentionally cannot create keys without a pose or target.
        ...(channel.param === 'camera.direction' ? {editAction:'setPathDirectionKey'} : {}),
        preset: mode === 'preset' ? presetOf(channel) : channel.preset ?? null,
        keys: channel.keys.map((key, index) => ({frame: key.frame, value: key.value, ease: easeOf(key),
          ...(key.motion ? {motion: structuredClone(key.motion)} : {}),
          tangent: key.tangent ?? null, resolvedTangent: tangentOf(channel.keys, index, loop)})),
      };
    }),
  };
}
// Native playback advances through requestAnimationFrame. If the display clock pauses,
// elapsed time can still be resolved at the next MCP read or pause, with no background draw loop.
function playbackFrame(state, playback) {
  if (!playback || !state.flythroughPlaying) return state.flythroughFrame;
  const frames = Math.floor((performance.now() - playback.lastTick) * playback.fps / 1000);
  const frame = state.flythroughFrame + frames;
  return state.flythroughRepeat ? frame % playback.frames : Math.min(frame, playback.frames - 1);
}

function previewStatus(state, playback) {
  const path = state.nodes.find(item => item.id === state.flythroughPathId && item.role === 'flythroughPath');
  const tracks = path ? tracksOf(state.nodes, path.id) : null;
  const frame = playbackFrame(state, playback);
  const preview = frame === state.flythroughFrame ? state.flythroughPreview : null;
  const shot = tracks ? shotAt(tracks, frame, preview, pathCurve(state.nodes, path.id)) : null;
  return {
    mode: state.flythroughOpen ? 'video' : state.pictureMode ? 'picture' : 'layout',
    pathID: path?.id ?? null, frame, playing: !!state.flythroughPlaying,
    fps: tracks ? fpsOf(tracks) : null, frames: tracks ? frameCount(tracks) : null,
    camera: shot ? {position: shot.position, target: shot.lookAt, aim: shot.aim ?? shot.lookAt,
      orientation: shotQuaternion(shot), fov: shot.fov, roll: shot.roll, progress: shot.progress,
      lookAtProgress: shot.lookAtProgress, smoothing: shot.smoothing} : null,
  };
}
function sameRevision(revision, editableScene) {
  const state = window.filmSceneChisel?.status();
  if (!state || state.revision !== revision || (editableScene && state.dirty)) {
    refusal('STALE_REVISION 请在 Chisel 保存后重新读取工程。');
  }
  return state;
}
function workspaceAvailable(hooks, state) {
  const workspace = hooks.workspace?.();
  if (!workspace?.ready || state.flythroughCapture || state.flythroughDraw || state.flythroughWalk ||
      state.nodeAdd || state.pathAdd || state.windowAdd || state.placing) {
    refusal('请先完成当前 Chisel 编辑或放置，再重试。');
  }
  return workspace;
}
function awaitPaint(drawViewport) {
  return new Promise((resolve, reject) => {
    let next;
    function finish(error) {
      clearTimeout(fallback);
      cancelAnimationFrame(first);
      cancelAnimationFrame(next);
      if (error) reject(error); else resolve();
    }
    const first = requestAnimationFrame(() => { next = requestAnimationFrame(() => finish()); });
    const fallback = setTimeout(() => {
      try {
        if (drawViewport?.()) finish();
        else finish(new Error('Chisel 视口等待绘制超时。'));
      } catch (error) { finish(error); }
    }, 250);
  });
}

export function registerChiselMCP(hooks) {
  let playback = null;
  let pending = null;
  let evaluation = null;
  store.subscribe((state, previous) => {
    if (state.nodes !== previous.nodes) {
      pending = null;
      evaluation?.abort(new Error('STALE_REVISION 生成期间布景已改变，请重新读取工程。'));
    }
    if (!playback) return;
    if (!state.flythroughPlaying || !state.flythroughOpen || state.flythroughPathId !== playback.pathID ||
        state.flythroughRepeat !== previous.flythroughRepeat ||
        getNode(state.nodes, playback.pathID)?.flythroughTracks !== playback.tracks) {
      playback = null;
    } else if (state.flythroughFrame !== previous.flythroughFrame) {
      playback.lastTick = performance.now();
    }
  });
  let originalBusy = false, requests = 0;
  async function original(payload, revision) {
    if (originalBusy || requests || evaluation || pending) refusal('Chisel 正在执行其他操作，请稍后重试。');
    sameRevision(revision, true);
    const state = store.getState();
    const host = workspaceAvailable(hooks, state).original;
    if (!host?.mounted) refusal('Chisel 原版工具尚未就绪。');
    if (state.flythroughPlaying || state.flythroughPreview || state.flythroughKeyGhost) {
      refusal('请先结束预览或关键帧编辑。');
    }
    function currentStatus() {
      const status = window.filmSceneChisel?.status();
      if (!host.mounted || hooks.workspace?.().original !== host ||
          store.getState().currentProject?.id !== host.id || !status?.revision) {
        refusal('STALE_REVISION Chisel 场景已变化，请重新读取工程。');
      }
      return status;
    }
    originalBusy = true;
    try {
      const result = await host.call(payload, state.currentProject);
      // A script can fail after committing some edits. Save those edits too.
      const writing = ['run_script','set_plan','propose_memory'].includes(payload?.name);
      if (writing && currentStatus().dirty && !(await window.filmSceneChisel.flush())) {
        refusal('Chisel 场景尚未保存，请检查当前工程。');
      }
      const status = currentStatus();
      if (writing) host.check();
      if (status.dirty || (!writing && status.revision !== revision)) {
        refusal('STALE_REVISION Chisel 布景已变化，请重新读取工程。');
      }
      return {revision: status.revision, changed: status.revision !== revision, original: result};
    } finally {
      originalBusy = false;
    }
  }
  window.filmSceneChiselMCP = Object.freeze({
    original,
    async request(action, payload, revision) {
      if (action === 'original') return original(payload, revision);
      if (originalBusy) refusal('Chisel 原版工具正在运行，请稍后重试。');
      requests++;
      try { return await request(action, payload, revision); }
      finally { requests--; }
    },
  });
  async function request(action, payload, revision) {
      const status = sameRevision(revision, action !== 'read' && action !== 'controls');
      const state = store.getState();
      if (action==='paint') {
        await awaitPaint(hooks.drawViewport);
        hooks.drawViewport?.();
        sameRevision(revision,true);
        return {painted:true};
      }
      if (action === 'controls' || action === 'control') {
        const api=await import('./editor-controls.mjs');
        sameRevision(revision,action==='control');
        const current=store.getState();
        if (action==='controls') return api.describeControls(payload,current,hooks);
        return api.runControl(payload,current,hooks,store);
      }
      if (action === 'read') {
        const nodes = state.nodes;
        const references=referencesOf(state);
        const descriptions = await Promise.all(nodes.map(node => describeNode(node,nodes,references)));
        if (store.getState().nodes !== nodes) refusal('STALE_REVISION 读取时布景已变化。');
        sameRevision(revision,false);
        return {
          dirty: status.dirty, maxFrames: maxFrames(state), selection: [...state.selectedIds], preview: previewStatus(state, playback),
          capabilities:{chiselActions,forma:engineVersion, cameraLayers:true},
          nodes: descriptions, references,
          paths: nodes.filter(node => node.role === 'flythroughPath').map(node => describePath(node, nodes)),
        };
      }
      if (action === 'previewStatus') {
        const current = previewStatus(state, playback);
        // An obscured WebView may suspend rAF. When Swift requests a still, draw the
        // current camera into the *resized* canvas, without changing the playhead.
        if (payload?.paint && !current.playing && current.camera && current.mode === 'video') {
          hooks.drawViewport?.((camera, canvas) => {
            const w = canvas.clientWidth, h = canvas.clientHeight;
            if (!w || !h || Math.abs(camera.aspect * h - w) > 1) return;
            if (!camera.position.toArray().every((n, i) => Math.abs(n - current.camera.position[i]) < 1e-4)) return;
            current.paintedSize = [w, h];
          });
        }
        const viewport = document.querySelector('[data-film-scene-viewport]');
        current.viewportSize = viewport ? [viewport.clientWidth, viewport.clientHeight] : [innerWidth, innerHeight];
        return current;
      }
      const workspace = workspaceAvailable(hooks, state);
      if (action === 'layers') {
        const {captureCameraLayers}=await import('./camera-layers.mjs');
        const layers=await captureCameraLayers({state,...payload});
        sameRevision(revision,true);
        if (store.getState().nodes !== state.nodes) refusal('STALE_REVISION 采集时布景已变化。');
        return layers;
      }
      if (action === 'commit') {
        const batch=pending;
        pending=null;
        if (!batch || batch.ticket!==payload || batch.revision!==revision || batch.before!==state.nodes) {
          refusal('STALE_REVISION 候选布景已失效，请重新读取工程。');
        }
        if (state.flythroughPlaying || state.flythroughPreview || state.flythroughKeyGhost) refusal('请先结束预览或关键帧编辑。');
        await workspace.commitAgent(batch.nodes,batch.steps,hooks.edits.mcpCommit);
        return batch.result;
      }
      if (action === 'importGLB') {
        const {ticket, name, position = [0, 0, 0]} = payload;
        const commit = hooks.edits?.mcpCommit;
        if (typeof ticket !== 'string' || !/^[A-F0-9-]{72}$/u.test(ticket) ||
            typeof name !== 'string' || !name.toLowerCase().endsWith('.glb') ||
            typeof commit !== 'function' || typeof workspace.importModel !== 'function') refusal('本机 GLB 导入尚未就绪。');
        const parent = requireModelGroup(state.nodes,payload.parentID);
        const check = () => {
          sameRevision(revision, true);
          const current = store.getState();
          workspaceAvailable(hooks, current);
          if (current.nodes !== state.nodes) refusal('STALE_REVISION 导入期间布景已改变。');
          if (current.flythroughPlaying || current.flythroughPreview || current.flythroughKeyGhost) {
            refusal('请先结束当前预览或关键帧编辑。');
          }
        };
        check();
        const response = await fetch('/_film_scene/import-model', {
          headers: {'X-Film-Scene-Model': ticket}, cache: 'no-store',
        });
        if (!response.ok) refusal('读取本机 GLB 临时文件失败。');
        const file = new File([await response.blob()], name, {type: 'model/gltf-binary'});
        return workspace.importModel(file, position, check, commit,
          node => reparentKeepingWorld(node,parent,state.nodes));
      }
      if (action === 'edit') {
        checkChiselEdits(payload);
        if (payload.some(op => op.action === 'undo' || op.action === 'redo')) refusal('请单独提交撤销或重做。');
        if (!hooks.edits?.mcpCommit) refusal('Chisel MCP 尚未就绪。');
        if (state.flythroughPlaying || state.flythroughPreview || state.flythroughKeyGhost) refusal('请先结束当前预览或关键帧编辑。');
        pending=null;
        const controller=new AbortController();
        evaluation=controller;
        try {
          const {steps, nodes, outcomes, identifiers} = await stageEdits(state, payload, controller.signal, workspace.modelingSteps);
          controller.signal.throwIfAborted();
          sameRevision(revision,true);
          const result={changed:steps.length > 0, operations:outcomes, refs:identifiers};
          if (steps.length && payload.some(op => Object.hasOwn(extendedSpecs,op.action) ||
              ['addPrimitive','createProcedural','updateProcedural','setLocked','removeObject','setReference','clearReference'].includes(op.action))) {
            if (!workspace.commitAgent) refusal('请更新 Chisel 工作区后使用布景操作。');
            pending={ticket:crypto.randomUUID(),revision,before:state.nodes,nodes,steps,result};
            return {pendingCommit:pending.ticket};
          }
          if (steps.length) hooks.edits.mcpCommit(steps);
          return result;
        } finally {
          if (evaluation===controller) evaluation=null;
        }
      }
      if (action !== 'preview') refusal('未知 Chisel 操作。');
      checkChiselPreview(payload);
      const path = requirePath(state.nodes, payload.pathID);
      const curve = pathCurve(state.nodes, path.id);
      if (!curve || curve.knots.length < 2) refusal('请先设置至少两个相机路径点。');
      const tracks = tracksOf(state.nodes, path.id);
      if (payload.frame !== undefined && payload.frame >= frameCount(tracks)) refusal('预览帧超出当前相机路径。');
      if (payload.action === 'pause' && (!state.flythroughOpen || path.id !== state.flythroughPathId)) {
        refusal('当前未打开这条相机路径的预览。');
      }
      const pausedFrame = payload.action === 'pause' ? playbackFrame(state, playback) : null;
      state.setFlythroughPlaying(false);
      state.setWorkflowMode('video');
      if (path.id !== state.flythroughPathId || !state.flythroughOpen) workspace.paths.open(path.id, 'pointOfView');
      state.setFlythroughAuthoring('pointOfView');
      state.setSourceChoice('mesh');

      const current = store.getState();
      const frames = frameCount(tracks);
      const frame = pausedFrame ?? payload.frame ?? current.flythroughFrame;
      if (payload.action === 'play') {
        const start = frame >= frames || (!current.flythroughRepeat && frame === frames - 1) ? 0 : frame;
        current.setFlythroughFrame(start);
        current.setFlythroughPlaying(true);
        playback = {pathID: path.id, tracks: path.flythroughTracks, frames, fps: fpsOf(tracks), lastTick: performance.now()};
      } else {
        current.setFlythroughFrame(frame);
        await awaitPaint(() => hooks.drawViewport?.());
      }
      sameRevision(revision, true);
      const result = previewStatus(store.getState(), playback);
      if (result.pathID !== path.id || result.mode !== 'video' ||
          (payload.action === 'seek' && (result.frame !== payload.frame || result.playing))) {
        refusal('Chisel 预览已变化，请重新定位帧。');
      }
      return result;
  }
}
