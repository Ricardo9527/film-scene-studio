import {Box3, Euler, Matrix4, MathUtils, Plane, Quaternion, Vector3} from './vendor/three.module.js';

export const minHalfExtent = .05;
const maxViewSamples = 400000;
const minViewSamples = 32;
const contentFraction = .90;
const sceneBounds = new WeakMap();

export function regionJSON(position, quaternion, halfExtents) {
  return {frame:{position:position.toArray(),quaternion:quaternion.toArray(),coordinateSystem:'rub'},
    halfExtents:halfExtents.toArray()};
}

// The depth shader uses optical-axis depth and samples at each pixel centre.
function sampleWorld(i, d, k, matrix, out) {
  return out.set((i % k.width + .5 - k.cx) * d / k.fx,
    (k.cy - Math.floor(i / k.width) - .5) * d / k.fy,-d).applyMatrix4(matrix);
}

function visibleAsset(asset) {
  // The thumbnail/scene hierarchy enables a reference. Keep projection and
  // confidence display settings independent of which source depths enter fit.
  for (let node = asset.group; node; node = node.parent) if (!node.visible) return false;
  return true;
}

function fitToScene(assets) {
  const bounds = new Box3(), point = new Vector3();
  for (const asset of assets) {
    const {data,k,group} = asset;
    const world = (asset.points ?? group).matrixWorld;
    let cached = sceneBounds.get(asset);
    if (!cached || cached.data !== data || !cached.world.equals(world)) {
      const box = new Box3();
      for (let i=0; i<data.length; i++) {
        const d = data[i];
        if (d > 0 && Number.isFinite(d)) box.expandByPoint(sampleWorld(i,d,k,world,point));
      }
      cached = {data,world:world.clone(),box};
      sceneBounds.set(asset,cached);
    }
    bounds.union(cached.box);
  }
  if (bounds.isEmpty()) return null;
  return regionJSON(bounds.getCenter(new Vector3()),new Quaternion(),
    bounds.getSize(new Vector3()).multiplyScalar(.5).max(new Vector3().setScalar(minHalfExtent)));
}

function viewOrientation(camera) {
  const forward = camera.getWorldDirection(new Vector3()).setY(0);
  if (forward.lengthSq() < 1e-8) forward.set(0,1,0).applyQuaternion(camera.getWorldQuaternion(new Quaternion())).setY(0);
  const back = forward.normalize().negate(), up = new Vector3(0,1,0);
  return new Quaternion().setFromRotationMatrix(new Matrix4().makeBasis(up.clone().cross(back),up,back));
}

const percentile = (sorted, fraction) => sorted[Math.floor(fraction*(sorted.length-1))];
export const cornerSigns = Array.from({length:8},(_,i) => [i&1 ? 1 : -1,i&2 ? 1 : -1,i&4 ? 1 : -1]);

function fitCornerScale(position, orientation, halfExtents, camera) {
  const point = new Vector3();
  const inFrame = scale => cornerSigns.every(signs => {
    point.fromArray(signs).multiply(halfExtents).multiplyScalar(scale).applyQuaternion(orientation).add(position);
    const depth = -point.clone().applyMatrix4(camera.matrixWorldInverse).z;
    if (!(depth > camera.near && depth < camera.far)) return false;
    point.project(camera);
    return Math.abs(point.x) <= contentFraction && Math.abs(point.y) <= contentFraction;
  });
  if (inFrame(1) || !inFrame(0)) return 1;
  let lo = 0, hi = 1;
  for (let i=0; i<20; i++) {
    const next = (lo+hi)/2;
    if (inFrame(next)) lo = next;
    else hi = next;
  }
  return lo;
}

function fitToView(assets, camera) {
  camera.updateWorldMatrix(true,false);
  const orientation = viewOrientation(camera);
  const ordered = orientation.clone().invert();
  const count = assets.reduce((sum, {data}) => sum+data.length,0);
  const stride = Math.max(1,Math.ceil(count/maxViewSamples));
  const capacity = Math.ceil(count/stride);
  const depths = new Float32Array(capacity), coordinates = new Float32Array(3*capacity);
  const point = new Vector3(), eye = new Vector3();
  let samples = 0, offset = 0;
  for (const {data,k,group,points} of assets) {
    const world = (points ?? group).matrixWorld;
    for (let i=(stride-offset%stride)%stride; i<data.length; i+=stride) {
      const d = data[i];
      if (!(d > 0 && Number.isFinite(d))) continue;
      sampleWorld(i,d,k,world,point);
      eye.copy(point).applyMatrix4(camera.matrixWorldInverse);
      const depth = -eye.z;
      if (!(depth > camera.near && depth < camera.far)) continue;
      eye.applyMatrix4(camera.projectionMatrix);
      if (Math.abs(eye.x) > 1 || Math.abs(eye.y) > 1) continue;
      depths[samples] = depth;
      point.applyQuaternion(ordered).toArray(coordinates,3*samples);
      samples++;
    }
    offset += data.length;
  }
  if (samples < minViewSamples) return null;
  const depthLimit = Math.min(percentile(depths.slice(0,samples).sort(),.85),camera.far*.5);
  const selected = Array.from({length:3},() => new Float32Array(samples));
  let used = 0;
  for (let i=0; i<samples; i++) {
    if (depths[i] > depthLimit) continue;
    for (let axis=0; axis<3; axis++) selected[axis][used] = coordinates[3*i+axis];
    used++;
  }
  if (used < minViewSamples) return null;
  const position = new Vector3(), halfExtents = new Vector3();
  for (let axis=0; axis<3; axis++) {
    const ordered = selected[axis].subarray(0,used).sort();
    const lo = percentile(ordered,.02), hi = percentile(ordered,.98);
    position.setComponent(axis,(lo+hi)/2);
    halfExtents.setComponent(axis,Math.max((hi-lo)/2,minHalfExtent));
  }
  position.applyQuaternion(orientation);
  halfExtents.multiplyScalar(fitCornerScale(position,orientation,halfExtents,camera)).max(new Vector3().setScalar(minHalfExtent));
  const angles = new Euler().setFromQuaternion(orientation,'YXZ');
  const roundDegrees = value => MathUtils.degToRad(Math.round(MathUtils.radToDeg(value)));
  orientation.setFromEuler(new Euler(roundDegrees(angles.x),roundDegrees(angles.y),roundDegrees(angles.z),'YXZ'));
  position.set(...position.toArray().map(value => Math.round(value*10)/10));
  halfExtents.set(...halfExtents.toArray().map(value => Math.max(Math.round(value*20),1)/20));
  return regionJSON(position,orientation,halfExtents);
}

export function fitSplatRegion(referenceAssets, camera, mode) {
  if (!['view','scene'].includes(mode)) return null;
  const assets = referenceAssets.filter(visibleAsset);
  for (const {points,group} of assets) (points ?? group).updateWorldMatrix(true,false);
  return (mode === 'view' && fitToView(assets,camera)) || fitToScene(assets);
}

// A face moves along its local outward normal. A corner uses the same plane
// setup, then projects one pointer displacement onto its three local axes.
export function beginSplatRegionResize(group, signs, corner, ray, camera) {
  const startPosition = group.position.clone(), startHalfExtents = group.scale.clone();
  const axes = signs.flatMap((sign,index) => sign ? [{index,direction:new Vector3().setComponent(index,sign).applyQuaternion(group.quaternion)}] : []);
  const localPoint = new Vector3().fromArray(signs).multiply(startHalfExtents);
  const anchor = localPoint.clone().applyQuaternion(group.quaternion).add(startPosition);
  const axis = localPoint.normalize().applyQuaternion(group.quaternion);
  const normal = camera.getWorldPosition(new Vector3()).sub(anchor).normalize().projectOnPlane(axis);
  if (normal.lengthSq() < 1e-6) normal.set(0,1,0).projectOnPlane(axis);
  if (normal.lengthSq() < 1e-6) normal.set(1,0,0).projectOnPlane(axis);
  const plane = new Plane().setFromNormalAndCoplanarPoint(normal.normalize(),anchor);
  const start = ray.intersectPlane(plane,new Vector3());
  if (!start) return null;
  const startProjection = start.clone().sub(anchor).dot(axis);
  let active = axes.map(() => true);
  return {
    restore() { group.position.copy(startPosition); group.scale.copy(startHalfExtents); },
    changed() { return !group.position.equals(startPosition) || !group.scale.equals(startHalfExtents); },
    update(ray, symmetric) {
      const hit = ray.intersectPlane(plane,new Vector3());
      if (!hit || Math.abs(ray.direction.dot(normal)) < 1e-5) return;
      const delta = hit.sub(anchor).addScaledVector(axis,-startProjection);
      const distances = axes.map(({direction}) => delta.dot(direction));
      if (corner) {
        const max = Math.max(...distances.map(Math.abs));
        // Separate engage/release ratios keep a corner's secondary axes steady.
        active = active.map((held,i) => max <= 1e-6 || Math.abs(distances[i])/max >= (held ? .15 : .25));
      }
      this.restore();
      axes.forEach(({index,direction},i) => {
        if (!active[i]) return;
        const startHalf = startHalfExtents.getComponent(index);
        const half = Math.max(minHalfExtent,startHalf+distances[i]*(symmetric ? 1 : .5));
        group.scale.setComponent(index,half);
        if (!symmetric) group.position.addScaledVector(direction,half-startHalf);
      });
    },
  };
}
