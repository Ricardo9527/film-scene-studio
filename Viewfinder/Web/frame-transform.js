import {Vector3, Quaternion, Plane} from './vendor/three.module.js';

export const axes = ['X','Y','Z'];
export const planes = ['YZ','XZ','XY'];
export const radius = .62;
const snapDuration = 150; // Atlas handle ease-out, in milliseconds.

// Same RUB pixel centres as the point shader. Display filters don't move the pivot.
export function centroid(data, k) {
  let x = 0, y = 0, z = 0, count = 0;
  for (let i = 0; i < data.length; i++) {
    const depth = data[i];
    if (!(depth > 0 && Number.isFinite(depth))) continue;
    x += (i % k.width + .5 - k.cx) * depth / k.fx;
    y += (k.cy - Math.floor(i / k.width) - .5) * depth / k.fy;
    z -= depth;
    count++;
  }
  return count ? new Vector3(x,y,z).divideScalar(count) : null;
}

export function selection(ids, id, event) {
  if (id < 0) return [];
  if (event.shiftKey && ids.length) {
    const anchor = ids.at(-1), range = [];
    for (let i = Math.min(anchor,id); i <= Math.max(anchor,id); i++) if (i !== id) range.push(i);
    return [...range,id];
  }
  if (event.metaKey || event.ctrlKey) return ids.includes(id) ? ids.filter(i => i !== id) : [...ids,id];
  return [id];
}

export function basis(items, {objectSpace, centerPivot}, eye) {
  const active = items.at(-1).group;
  const pivot = new Vector3();
  let n = 0;
  if (centerPivot) for (const {group,center} of items) {
    if (!center) continue;
    pivot.add(center.clone().multiply(group.scale ?? new Vector3(1,1,1)).applyQuaternion(group.quaternion).add(group.position));
    n++;
  }
  if (n) pivot.divideScalar(n);
  else pivot.copy(active.position);
  const view = eye.clone().sub(pivot).normalize();
  const directions = axes.map((_,i) => {
    const v = new Vector3().setComponent(i,1);
    if (objectSpace) v.applyQuaternion(active.quaternion);
    return v.dot(view) < 0 ? v.negate() : v;
  });
  return {pivot, view, directions, orientation:active.quaternion.clone(), objectSpace};
}

export function snapAngle(angle, distance, axis, frame) {
  const step = Math.PI / (distance >= radius * 1.5 ? 12 : 4);
  const q = frame.orientation, dot = q.x*axis.x + q.y*axis.y + q.z*axis.z;
  const twist = frame.objectSpace || dot*dot + q.w*q.w < 1e-12 ? 0 : 2*Math.atan2(dot,q.w);
  return Math.round((angle + twist) / step) * step - twist;
}

// Every preview is relative to pointerdown, including after a change of snap zone.
export function beginTransform(items, frame, handle, ray, size, options = {}) {
  const {pivot, view, directions} = frame;
  const axis = directions[handle.i];
  const normal = handle.mode === 'free' ? view : ['axis','scale'].includes(handle.mode) ? view.clone().addScaledVector(axis,-view.dot(axis)).normalize() : axis;
  const plane = new Plane().setFromNormalAndCoplanarPoint(normal,pivot);
  const start = ray.intersectPlane(plane,new Vector3());
  if (!start) return null;
  const snapshot = items.map(({group}) => ({group,p:group.position.clone(),q:group.quaternion.clone(),s:group.scale?.clone()}));
  const initial = start.clone().sub(pivot).normalize();
  let raw = 0, angle = 0;
  return {
    handle, frame, size, offset:new Vector3(), targetOffset:new Vector3(),
    restore() {
      for (const {group,p,q,s} of snapshot) { group.position.copy(p); group.quaternion.copy(q); if(s)group.scale.copy(s); }
    },
    factor:1, angle:0, targetAngle:0, ease:null,
    applyOffset(value) {
      this.offset.copy(value);
      for (const {group,p} of snapshot) group.position.copy(p).add(this.offset);
    },
    displayedValue() {
      return handle.mode === 'rotate' ? this.angle : this.offset.clone();
    },
    applyDisplayed(value) {
      if (handle.mode === 'rotate') this.applyRotation(value);
      else this.applyOffset(value);
    },
    applyEndpoint() {
      this.applyDisplayed(handle.mode === 'rotate' ? this.targetAngle : this.targetOffset);
    },
    applyRotation(value) {
      this.angle = value;
      const rotation = new Quaternion().setFromAxisAngle(axis,value);
      this.marker = initial.clone().applyQuaternion(rotation);
      for (const {group,p,q} of snapshot) {
        group.position.copy(p).sub(pivot).applyQuaternion(rotation).add(pivot);
        group.quaternion.copy(q).premultiply(rotation).normalize();
      }
    },
    advance(now) {
      if (!this.ease) return;
      const t = Math.max(0,(now-this.ease.start)/snapDuration);
      if (t >= 1) {
        this.ease = null;
        this.applyEndpoint();
      } else if (handle.mode === 'rotate') {
        this.applyRotation(this.targetAngle + this.ease.delta * (1-t)**2);
      } else {
        this.applyOffset(this.targetOffset.clone().addScaledVector(this.ease.delta,(1-t)**2));
      }
    },
    update(ray, snap, now = performance.now()) {
      const hit = ray.intersectPlane(plane,new Vector3());
      if (!hit || Math.abs(ray.direction.dot(normal)) < 1e-5) return;
      if (handle.mode === 'scale') {
        const sine=Math.sqrt(Math.max(0,1-axis.dot(view)**2));
        const distance=hit.clone().sub(start).dot(axis);
        this.factor=Math.max(.01,1+distance/(size*.65)*Math.min(1,sine/.15));
        for(const {group,p,q,s} of snapshot) {
          // Preserve the chosen pivot even for an authored, off-centre folder.
          const relative=p.clone().sub(pivot).applyQuaternion(q.clone().invert());
          if(handle.singleAxis)relative.setComponent(handle.i,relative.getComponent(handle.i)*this.factor);
          else relative.multiplyScalar(this.factor);
          group.position.copy(relative.applyQuaternion(q)).add(pivot);
          group.scale.copy(s);
          if(handle.singleAxis)group.scale.setComponent(handle.i,s.getComponent(handle.i)*this.factor);
          else group.scale.multiplyScalar(this.factor);
        }
      } else if (handle.mode === 'rotate') {
        snap ||= options.rotationSnap;
        const vector = hit.sub(pivot), length = vector.length();
        if (length < 1e-8) return;
        vector.normalize();
        const next = Math.atan2(initial.clone().cross(vector).dot(axis),initial.dot(vector));
        angle += Math.atan2(Math.sin(next-raw),Math.cos(next-raw));
        raw = next;
        const nextAngle = snap ? snapAngle(angle,length/size,axis,frame) : angle;
        // Retarget from the last rendered pose. Pointer events within the same
        // notch must not restart the animation. On Shift release the residual
        // fades out while further free movement follows the pointer directly.
        if ((snap && nextAngle !== this.targetAngle) || (!snap && this.snap)) {
          const delta = this.angle - nextAngle;
          this.ease = Math.abs(delta) > 1e-12 ? {start:now,delta} : null;
        }
        this.snap = snap;
        this.outer = length >= radius * 1.5 * size;
        this.targetAngle = nextAngle;
        if (this.ease) this.advance(now);
        else this.applyRotation(nextAngle);
      } else {
        const next = hit.sub(start);
        if (handle.mode === 'axis') next.projectOnVector(axis);
        else if (handle.mode === 'plane') next.projectOnPlane(axis);
        const step = options.moveSnap ? options.moveStep : 0;
        if (step > 0) {
          const snapped = new Vector3();
          for (const direction of directions) {
            snapped.addScaledVector(direction,Math.round(next.dot(direction)/step)*step);
          }
          if (snapped.distanceToSquared(this.targetOffset) > 1e-20) {
            this.ease = {start:now,delta:this.offset.clone().sub(snapped)};
          }
          this.targetOffset.copy(snapped);
        } else {
          this.targetOffset.copy(next);
        }
        if (this.ease) this.advance(now);
        else this.applyOffset(this.targetOffset);
      }
    },
    changes() {
      return snapshot.flatMap(({group,p,q,s},i) => {
        if ((!s || s.distanceToSquared(group.scale)<1e-22) && p.distanceToSquared(group.position) < 1e-22 && 1-Math.abs(q.dot(group.quaternion)) < 1e-14) return [];
        return [{index:items[i].index, position:group.position.toArray(), quaternion:group.quaternion.toArray()}];
      });
    },
  };
}
