// Direction keys live beside the original scalar channels. Their numeric value
// drives the same easing and tangent editor. The pose stays attached to the key
// through retiming, duplication, clipboard operations and the archive.
import {s as T} from './three.module--siJ5jIJ.js';
import {o as valueAt, p as easedValue} from './point-timing-BHuYN8A_.js';

export const directionParam = 'camera.direction';
const vec = a => new T.Vector3().fromArray(a);
const valid = a => Array.isArray(a) && a.length === 3 && a.every(Number.isFinite);
const third = {center: 0, left: -1/3, right: 1/3};
const normalize = (v, fallback = [0,0,-1]) => v.lengthSq() > 1e-16 ? v.normalize().toArray() : fallback;

export function readMotion(input) {
  if (!input || !['free','point','object','legacy'].includes(input.mode) || !valid(input.direction)) return null;
  const motion = {mode: input.mode, direction: normalize(vec(input.direction))};
  if (motion.mode === 'free') {
    if (Number.isFinite(input.distance) && input.distance > 0) motion.distance = input.distance;
    return motion;
  }
  if (motion.mode !== 'legacy') {
    if (!valid(input.point)) return null;
    motion.point = input.point;
  }
  motion.aspect = Number.isFinite(input.aspect) && input.aspect > 0 ? input.aspect : 16/9;
  motion.composition = Object.hasOwn(third, input.composition) ? input.composition : 'center';
  if (motion.mode === 'object') {
    if (typeof input.id !== 'string' || !valid(input.local)) return null;
    motion.id = input.id;
    motion.local = input.local;
    motion.name = typeof input.name === 'string' ? input.name : '';
  }
  return motion;
}

export function directionOf(shot) {
  return normalize(vec(shot.aim ?? shot.lookAt).sub(vec(shot.position)));
}

export function forwardOf(rotation) {
  return new T.Vector3(0,0,-1).applyQuaternion(new T.Quaternion().copy(rotation).normalize()).toArray();
}

export function objectMatrix(transform) {
  return new T.Matrix4().compose(vec(transform.position),
    new T.Quaternion().setFromEuler(new T.Euler(...transform.rotation)), vec(transform.scale));
}

export function pointOf(motion, path) {
  if (motion?.mode !== 'object') return motion?.point;
  const transform = path?.motionTarget?.(motion.id);
  // Retain a world-space fallback if the referenced object has been removed.
  return transform ? vec(motion.local).applyMatrix4(objectMatrix(transform)).toArray() : motion.point;
}

// The gate's horizontal axis rotates with roll. Solve the composition offset
// about the rolled optical up vector, as in Film Space's lookAtQuaternionNDC.
function composed(shot, point, offset, fallback) {
  const v = vec(point).sub(vec(shot.position));
  if (v.lengthSq() < 1e-16) return fallback;
  const target = v.normalize();
  if (!offset) return target.toArray();
  const angle = Math.atan(offset * Math.tan(shot.fov*Math.PI/360));
  const forward = target.clone(), up = new T.Vector3(), angles = new T.Euler(0,0,0,'YXZ');
  for (let pass = 0; pass < 12; ++pass) {
    angles.set(Math.asin(T.MathUtils.clamp(forward.y, -1, 1)), Math.atan2(-forward.x, -forward.z), shot.roll*Math.PI/180, 'YXZ');
    up.set(0,1,0).applyEuler(angles);
    forward.copy(target).applyAxisAngle(up, angle);
  }
  return forward.toArray();
}
const offsetOf = motion => (third[motion.composition] ?? 0) * motion.aspect || 0;
const locked = motion => motion?.mode === 'object' || motion?.mode === 'point';

export function resolvedDirection(shot, motion, path) {
  if (!motion) return directionOf(shot);
  if (motion.mode === 'legacy') return composed(shot, shot.lookAt, offsetOf(motion), motion.direction);
  if (!locked(motion)) return motion.direction;
  return composed(shot, pointOf(motion, path), offsetOf(motion), motion.direction);
}

function turn(a, b, weight) {
  const start = vec(a), end = vec(b);
  const arc = new T.Quaternion().setFromUnitVectors(start, end);
  return start.applyQuaternion(new T.Quaternion().slerp(arc, weight)).normalize().toArray();
}

export function withDirection(shot, direction, depth) {
  const eye = vec(shot.position);
  const distance = depth || eye.distanceTo(vec(shot.lookAt)) || 1;
  return {...shot, lookAt: eye.addScaledVector(vec(direction), distance).toArray()};
}

export function channelOf(tracks, param) {
  return tracks?.channels.find(channel => channel.param === param);
}

export function putKey(tracks, param, frame, value, motion) {
  const channel = channelOf(tracks, param);
  const keys = channel?.keys ?? [];
  const old = keys.find(key => key.frame === frame);
  const key = {...old, frame, value, ...(motion ? {motion} : {})};
  const next = {...channel, param, mode: 'custom',
    keys: [...keys.filter(item => item.frame !== frame), key].sort((a,b) => a.frame - b.frame)};
  return {...tracks, channels: channel ? tracks.channels.map(item => item === channel ? next : item) : [...tracks.channels, next]};
}

export function putDirection(tracks, frame, motion) {
  const channel = channelOf(tracks, directionParam);
  const value = channel?.keys.find(key => key.frame === frame)?.value ?? frame / Math.max(1,(tracks.frames ?? 48)-1);
  return putKey(tracks, directionParam, frame, value, motion);
}

// The original capture bar appends points, then redistributes their frame numbers.
// Carry the previous poses along by capture order, including for stationary turns.
export function capturedMotion(tracks, pose) {
  const frames = channelOf(tracks, 'path.progress').keys;
  const index = frames.length - 1;
  if (index < 0) return tracks;
  const direction = normalize(vec(pose.lookAt).sub(vec(pose.eye)));
  for (const [param, value] of [[directionParam, index ? 1 : 0], ['camera.fov',pose.fov], ['camera.roll',pose.roll]]) {
    const previous = channelOf(tracks, param);
    const keys = frames.map(({frame}, i) => i === index ?
      {frame, value, ...(param === directionParam ? {motion: {mode:'free',direction}} : {})} :
      {...previous?.keys[i], frame, ...(param === directionParam ? {value: i / index} : {})});
    const next = {param, mode:'custom', keys};
    tracks = {...tracks, channels: [...tracks.channels.filter(item => item !== previous), next]};
  }
  return tracks;
}

export function sampleDirection(tracks, frame, path, base) {
  const channel = channelOf(tracks, directionParam);
  if (!channel?.keys.length || channel.enabled === false) return base;
  const keys = channel.keys;
  const preset = channel.mode === 'preset';
  const first = keys[0], last = keys.at(-1);
  const index = preset ? -1 : keys.findIndex(k => k.frame > frame);
  const left = frame <= first.frame ? first : frame >= last.frame ? last : preset ? first : keys[index - 1];
  const right = frame <= first.frame || frame >= last.frame ? left : preset ? last : keys[index];
  const a = left.motion, b = right.motion;
  if (!a || !b) return base;
  if (frame < first.frame) {
    // Blend from the pre-existing view without inventing extra keys in the archive.
    const x = frame / first.frame;
    const direction = turn(directionOf(base), resolvedDirection(base, a, path), x*x*(3-2*x));
    return withDirection(base, direction);
  }
  if (a.mode === 'legacy' && b.mode === 'legacy' && !offsetOf(a) && !offsetOf(b)) return {...base, motion: a};
  let motion = a;
  let point = locked(a) ? pointOf(a,path) : a.mode === 'legacy' ? base.lookAt : null;
  let direction = resolvedDirection(base, a, path);
  if (left !== right && frame > left.frame) {
    const span = right.value - left.value;
    const t = Math.abs(span) > 1e-9 ? (valueAt(channel, frame)-left.value)/span :
      easedValue([{...left,value:0},{...right,value:1}],frame);
    if (point && (locked(b) || b.mode === 'legacy')) {
      point = vec(point).lerp(vec(b.mode === 'legacy' ? base.lookAt : pointOf(b,path)), t).toArray();
      direction = composed(base, point, T.MathUtils.lerp(offsetOf(a),offsetOf(b), t), a.direction);
    } else {
      point = null;
      direction = turn(direction, resolvedDirection(base, b, path), t);
      if (a.mode === 'free') motion = {...a,direction};
    }
  }
  const framed = withDirection(base,direction,motion.distance);
  if (point) return {...base, motion, lookAt:point, aim:framed.lookAt};
  return {...framed, motion, exactDirection:a.mode === 'free'};
}
