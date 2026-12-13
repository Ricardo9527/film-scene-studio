import {Box3, Matrix4, Vector3, Quaternion, MathUtils} from './vendor/three.module.js';

// These shares affect only the overview, not rendering, storage or the editing pivot.
const subjectShare = .70, gateShare = .85;
const cache = new WeakMap();
export function cloudBounds(asset) {
  const {data, k, material} = asset;
  const u = material.uniforms;
  const threshold = u.hasConfidence.value ? u.threshold.value : 0;
  const confidence = u.hasConfidence.value ? u.confidence.value : null;
  const previous = cache.get(asset);
  if (previous?.threshold === threshold && previous.data===data && previous.confidence===confidence) return previous.boxes;
  let red;
  if (threshold > 0) {
    const image = u.confidence.value.image;
    const canvas = document.createElement('canvas');
    canvas.width = k.width; canvas.height = k.height;
    const ctx = canvas.getContext('2d');
    ctx.drawImage(image,0,0,k.width,k.height);
    red = ctx.getImageData(0,0,k.width,k.height).data;
  }
  // Positive float bits sort by depth. Use 16 bins per octave so no sort or
  // per-pixel allocations are needed in this pass. Refine only the cutoff bin.
  const bits = new Uint32Array(data.buffer,data.byteOffset,data.length);
  const bins = new Uint32Array(4096);
  const floor = threshold * 255;
  let count = 0;
  for (let i=0;i<data.length;i++) {
    if (!(data[i] > 0 && Number.isFinite(data[i])) || (red && red[i*4] < floor)) continue;
    bins[bits[i] >>> 19]++;
    count++;
  }
  const boxes = [];
  if (count) {
    let rank = Math.ceil(subjectShare * count) - 1, bin = 0;
    while (rank >= bins[bin]) rank -= bins[bin++];
    const candidates = new Float32Array(bins[bin]);
    let used = 0, min = Infinity, max = -Infinity;
    for (let i=0;i<data.length;i++) {
      const d = data[i];
      if (bits[i] >>> 19 !== bin || !(d > 0 && Number.isFinite(d)) || (red && red[i*4] < floor)) continue;
      candidates[used++] = d;
      min = Math.min(min,d); max = Math.max(max,d);
    }
    // Equal depths belong to the same surface; keep all ties.
    const far = min === max ? min : candidates.sort()[rank];
    // Local tile bounds follow the frame when it is rotated or translated.
    // Every valid sample contributes. Cache only the most recent filter.
    const tiles = new Map(), p = new Vector3();
    const stride = Math.ceil(k.width/32);
    for (let y=0,i=0;y<k.height;y++) {
      for (let x=0;x<k.width;x++,i++) {
        const d = data[i];
        if (!(d > 0 && d <= far && Number.isFinite(d)) || (red && red[i*4] < floor)) continue;
        const key = (y>>5)*stride + (x>>5);
        let box = tiles.get(key);
        if (!box) { box = new Box3(); tiles.set(key,box); boxes.push(box); }
        box.expandByPoint(p.set((x+.5-k.cx)*d/k.fx,(k.cy-y-.5)*d/k.fy,-d));
      }
    }
  }
  cache.set(asset,{threshold,data,confidence,boxes});
  return boxes;
}

// Keep the estimate in camera-aligned coordinates, independent of eye position.
export function visibleBounds(camera, {references,splat,scene}) {
  const bounds = new Box3(), parts = [];
  function add(box) { parts.push(box); bounds.union(box); }
  const axes = new Matrix4().makeRotationFromQuaternion(camera.quaternion.clone().invert());
  const transform = new Matrix4();
  function include(box, object) {
    if (box.isEmpty()) return;
    object.updateWorldMatrix(true,false);
    add(box.clone().applyMatrix4(transform.multiplyMatrices(axes,object.matrixWorld)));
  }
  if (references) {
    for (const a of references.assets) {
      if (!a.group.visible) continue;
      if (a.plane.visible) {
        // Picker geometry spans the camera origin and all four frustum corners.
        if (!a.picker.geometry.boundingBox) a.picker.geometry.computeBoundingBox();
        include(a.picker.geometry.boundingBox,a.picker);
      }
      if (a.points.visible) {
        const boxes = cloudBounds(a);
        if (boxes.length) {
          a.group.updateWorldMatrix(true,false);
          transform.multiplyMatrices(axes,a.group.matrixWorld);
          const origin = new Vector3().setFromMatrixPosition(transform);
          add(new Box3(origin,origin));
          for (const box of boxes) add(box.clone().applyMatrix4(transform));
        }
      }
    }
  } else if (splat) {
    if (splat.mesh.visible) include(splat.bounds,splat.mesh);
  } else if (scene) {
    scene.traverseVisible(obj => {
      if (!obj.isMesh || obj.userData.ground) return;
      const source = obj.isInstancedMesh ? obj : obj.geometry;
      if (!source.boundingBox) source.computeBoundingBox();
      include(source.boundingBox,obj);
    });
  }
  return {bounds,parts};
}

export function overviewPose(rig, {bounds,parts}, fov) {
  if (bounds.isEmpty()) return null;
  const {camera, referenceLens:k} = rig;
  const center = bounds.getCenter(new Vector3());
  const half = bounds.getSize(new Vector3()).multiplyScalar(.5);
  // Use the logical image gate, before the projection is scaled to the canvas.
  const sy = 1 / Math.tan(MathUtils.degToRad(fov/2));
  const sx = sy / camera.aspect * (k ? k.fx/k.fy : 1);
  const ox = k ? 1 - 2*k.cx/k.width : 0, oy = k ? 2*k.cy/k.height - 1 : 0;
  // Fit the projected parts, rather than empty corners of a single large box.
  // Each part contributes two side-plane constraints per axis. Their intersection
  // gives the nearest eye position with this orientation and the requested padding.
  function span(axis, scale, offset) {
    const left = offset + gateShare, right = offset - gateShare;
    let lower = -Infinity, upper = Infinity;
    for (const {min,max} of parts) {
      lower = Math.max(lower, scale*(max[axis]-center[axis]) +
        left*((left >= 0 ? max.z : min.z)-center.z));
      upper = Math.min(upper, scale*(min[axis]-center[axis]) +
        right*((right >= 0 ? min.z : max.z)-center.z));
    }
    return [(lower-upper)/(2*gateShare), (lower+upper)/(2*scale)];
  }
  const [dx,mx] = span('x',sx,ox), [dy,my] = span('y',sy,oy);
  const distance = Math.max(half.z+2*camera.near,dx,dy);
  if (!Number.isFinite(distance)) return null;
  const orientation = camera.quaternion.clone();
  const eye = center.clone().add(new Vector3(mx-ox*distance/sx,my-oy*distance/sy,distance));
  const target = eye.clone(); target.z = center.z;
  return {position:eye.applyQuaternion(orientation),target:target.applyQuaternion(orientation),
    pivot:center.applyQuaternion(orientation),orientation,fov,far:2*(distance+half.z)};
}

// Invert the x component of Atlas's scroll cubic-bezier(.65,0,.35,1).
export function scrollEase(x) {
  if (x<=0 || x>=1) return MathUtils.clamp(x,0,1);
  let lo=0, hi=1;
  for (let i=0;i<24;i++) {
    const t=(lo+hi)/2, u=1-t;
    if (3*u*u*t*.65 + 3*u*t*t*.35 + t*t*t < x) lo=t;
    else hi=t;
  }
  const t=(lo+hi)/2;
  return t*t*(3-2*t);
}

export const duration = 350;

function transition(start, duration, update) {
  return Object.assign(now => update(scrollEase((now-start)/duration)), {deadline:start+duration});
}

export function startOverview(rig, pose, start) {
  if (!pose) return null;
  const {camera,orbitPivot} = rig;
  const depth = pose.position.distanceTo(pose.target);
  const from = {position:camera.position.clone(),depth:rig.viewDepth,pivot:orbitPivot.clone(),
    orientation:camera.quaternion.clone(),fov:camera.fov};
  // A jump must not snap to ground before the first animation frame.
  rig.jumpTime = null;
  rig.stop();
  camera.far = Math.max(camera.far,pose.far,from.position.distanceTo(pose.pivot)+pose.far);
  return transition(start,duration,t => {
    camera.position.lerpVectors(from.position,pose.position,t);
    rig.viewDepth = MathUtils.lerp(from.depth,depth,t);
    orbitPivot.lerpVectors(from.pivot,pose.pivot,t);
    camera.quaternion.slerpQuaternions(from.orientation,pose.orientation,t);
    rig.setFov(MathUtils.lerp(from.fov,pose.fov,t));
    camera.updateMatrixWorld();
    return t < 1;
  });
}

// Interpolate the optical centre and pixel aspect independently of focal length.
// These four normalized values also restore an interrupted move after reopening.
export function lensProfile(k,aspect) {
  return k ? [k.width/k.height,k.fx/k.fy,k.cx/k.width,k.cy/k.height] : [aspect,1,.5,.5];
}

export function setProfile(rig,[aspect,ratio,x,y]) {
  rig.camera.aspect = aspect;
  rig.referenceLens = {width:aspect,height:1,fx:ratio,fy:1,cx:x*aspect,cy:y};
}

export function startRecall(rig,frame,start,moveDuration = 200) {
  const {camera,orbitPivot} = rig;
  const {intrinsics:k,extrinsics:pose} = frame.camera;
  const position = camera.position.clone(), orientation = camera.quaternion.clone();
  const distance = rig.viewDepth, pivot = orbitPivot.clone();
  const to = new Vector3().fromArray(pose.position);
  const rotation = new Quaternion().fromArray(pose.quaternion).normalize();
  if (orientation.dot(rotation) < 0) rotation.set(-rotation.x,-rotation.y,-rotation.z,-rotation.w);
  const fov = camera.fov, finalFov = MathUtils.radToDeg(2 * Math.atan(k.height / (2*k.fy)));
  const fromLens = lensProfile(rig.referenceLens,camera.aspect), toLens = lensProfile(k);
  const q = new Quaternion();
  rig.jumpTime = null;
  rig.stop();
  return transition(start,moveDuration,t => {
    if (t === 1) {
      rig.recallFrame(frame);
      return false;
    }
    if (t === 0) return true;
    camera.position.lerpVectors(position,to,t);
    q.set(MathUtils.lerp(orientation.x,rotation.x,t),MathUtils.lerp(orientation.y,rotation.y,t),
      MathUtils.lerp(orientation.z,rotation.z,t),MathUtils.lerp(orientation.w,rotation.w,t));
    rig.align(q,MathUtils.lerp(distance,frame.focusDistance,t));
    orbitPivot.lerpVectors(pivot,rig.target,t);
    setProfile(rig,fromLens.map((v,i) => MathUtils.lerp(v,toLens[i],t)));
    rig.setFov(MathUtils.lerp(fov,finalFov,t));
    return true;
  });
}
