// Derived from Viewfinder/Web/splat-region-gizmo.js using tests/region-native.mjs.
import {Object3D, Plane, Quaternion, Vector2, Vector3} from '@film/vendor/three.module.js';
import {ProjectedFrameGizmo as FrameGizmo} from './frustum-native.js';
import {beginSplatRegionResize, cornerSigns, minHalfExtent, regionJSON} from '@film/splat-region.js';
import {handles} from '@film/studio-theme.js';

const faces = [0,1,2].flatMap(axis => [-1,1].map(sign => ({axis,signs:[0,0,0].map((_,i) => i === axis ? sign : 0)})));
const edges = cornerSigns.flatMap((_,i) => [1,2,4].filter(bit => !(i&bit)).map(bit => [i,i|bit]));
const finite = (array,n) => Array.isArray(array) && array.length === n && array.every(Number.isFinite);

function decode(region) {
  const frame = region?.frame, halfExtents = region?.halfExtents;
  if ((frame?.coordinateSystem ?? 'rub') !== 'rub' || !finite(frame?.position,3) || !finite(frame.quaternion,4) ||
      !finite(halfExtents,3) || halfExtents.some(h => h < minHalfExtent)) return null;
  const rotation = new Quaternion().fromArray(frame.quaternion);
  if (!(rotation.lengthSq() > 1e-16 && Number.isFinite(rotation.lengthSq()))) return null;
  return regionJSON(new Vector3().fromArray(frame.position),rotation.normalize(),new Vector3().fromArray(halfExtents));
}

function sameRegion(a,b) {
  if (!a || !b) return !a && !b;
  const equal = (left,right) => left.every((value,i) => Math.abs(value-right[i]) < 1e-12);
  const {quaternion:aq,position:ap} = a.frame, {quaternion:bq,position:bp} = b.frame;
  return equal(ap,bp) && equal(a.halfExtents,b.halfExtents) && (equal(aq,bq) || equal(aq,bq.map(v => -v)));
}

function centerFreeDrag(group, frame, handle, ray, size, camera, alt) {
  const from = group.position.clone(), offset = new Vector3();
  const horizontal = new Plane().setFromNormalAndCoplanarPoint(new Vector3(0,1,0),from);
  const screen = new Plane().setFromNormalAndCoplanarPoint(camera.getWorldDirection(new Vector3()),from);
  const find = (ray,alt) => {
    const hit = new Vector3();
    if (alt) return ray.intersectPlane(screen,hit);
    if (Math.abs(horizontal.distanceToPoint(ray.origin)) > 1e-5 && Math.abs(ray.direction.y) > 1e-5 &&
        ray.intersectPlane(horizontal,hit)) return hit;
    // With the eye in the same horizontal plane, preserve lateral movement.
    return ray.intersectPlane(screen,hit)?.setY(from.y);
  };
  let start = find(ray,alt);
  if (!start) return null;
  return {frame,handle,size,offset,alt,
    restore() { group.position.copy(from); },
    changes() { return offset.lengthSq() > 1e-22 ? [true] : []; },
    update(ray) {
      const hit = find(ray,this.alt);
      if (!hit) return;
      if (alt !== this.alt) { start = hit.clone().sub(offset); alt = this.alt; }
      offset.copy(hit).sub(start);
      group.position.copy(from).add(offset);
    },
  };
}

export class SplatRegionGizmo extends FrameGizmo {
  constructor(canvas,camera,draw,schedule,notify) {
    const group = new Object3D();
    super(canvas,camera,{assets:[{group}]},draw,() => this.commitRegion(),schedule);
    Object.assign(this,{group,notify,available:false,editing:false,facePaths:[]});
    this.ids = [0];
    this.options = {objectSpace:true};
    this.parentMode = true;
    this.layer.dataset.splatRegion = '';
    this.layer.style.zIndex = '2';
    this.setVisible(false);
  }
  get dragging() { return this.resizeDrag ?? this.drag; }
  get editingVisible() { return this.editing && this.available && !!this.region; }
  value() { return regionJSON(this.group.position,this.group.quaternion,this.group.scale); }
  commitRegion() {
    this.region = this.value();
    this.notify({splatRegionCommit:this.region});
  }
  setRegion(region, editing) {
    const next = decode(region);
    const enabled = !!next && !!editing;
    const changed = !sameRegion(this.region,next);
    if ((changed || this.editing !== enabled) && this.dragging) this.finish(false);
    this.editing = enabled;
    if (changed) {
      this.completePreview();
      this.region = next;
      if (next) {
        this.group.position.fromArray(next.frame.position);
        this.group.quaternion.fromArray(next.frame.quaternion);
        this.group.scale.fromArray(next.halfExtents);
      }
    }
    if (!this.editing) this.clearHover();
    this.setVisible(this.available && !!this.region);
  }
  setAvailable(available) {
    if (available === this.available) return;
    this.available = available;
    if (!available) this.clearHover();
    this.setVisible(available && !!this.region);
  }
  clearHover() {
    if (this.hover || this.faceHover) this.canvas.style.cursor = '';
    this.hover = this.faceHover = null;
  }
  hitBounds(point) {
    // Match Atlas's perimeter-first pick order. Keep the grey centre usable
    // when a head-on face projects onto the same spot.
    const center = this.paths.find(({handle}) => handle.mode === 'free')?.path[0];
    if (center && center.distanceTo(point) <= 6) return null;
    const candidates = this.facePaths.filter(item => item.point.distanceTo(point) <= item.radius);
    return candidates.sort((a,b) => a.depth-b.depth)[0];
  }
  highlight(event) {
    if (!this.editingVisible) return false;
    const face = event && this.hitBounds(this.point(event));
    const handle = face ? null : event && this.hit(this.point(event));
    if (this.faceHover !== face?.name || this.hover !== handle?.name) {
      this.faceHover = face?.name;
      this.hover = handle?.name;
      this.canvas.style.cursor = face || handle ? 'grab' : '';
      this.render();
    }
    return Boolean(face || handle);
  }
  beginDrag(handle,ray,event) {
    if (handle.mode === 'free') return centerFreeDrag(this.group,this.frame,handle,ray,this.size,this.camera,event.altKey);
    const drag = super.beginDrag(handle,ray);
    if (drag && handle.mode === 'scale') {
      const update = drag.update.bind(drag);
      drag.update = (ray,shift) => {
        update(ray,shift);
        this.group.scale.max(new Vector3().setScalar(minHalfExtent));
      };
    }
    return drag;
  }
  begin(event) {
    if (!this.editingVisible) return false;
    this.completePreview();
    const point = this.point(event), face = this.hitBounds(point);
    if (face) {
      const drag = beginSplatRegionResize(this.group,face.signs,face.corner,this.rayAt(point).ray,this.camera);
      if (!drag) return false;
      this.resizeDrag = Object.assign(drag,{id:event.pointerId,start:point,name:face.name});
      this.canvas.style.cursor = 'grabbing';
      this.draw();
    } else if (!super.begin(event)) return false;
    this.notify({splatRegionDragging:true});
    return true;
  }
  move(event) {
    const drag = this.dragging;
    if (drag.id !== event.pointerId) return;
    drag.alt = event.altKey;
    if (!this.resizeDrag) return super.move(event);
    const p = this.point(event);
    if (!drag.point && p.distanceTo(drag.start) < 2) return;
    drag.point = p;
    this.updateModifiers(event);
  }
  updateModifiers(event) {
    const drag = this.dragging;
    if (!drag?.point) return;
    drag.alt = event.altKey;
    if (this.resizeDrag) {
      drag.update(this.rayAt(drag.point).ray,drag.alt);
      this.draw();
    } else {
      if (drag.handle.mode === 'scale') drag.handle.singleAxis = drag.alt || event.metaKey || event.ctrlKey;
      this.shift(event.shiftKey);
    }
  }
  finish(save) {
    const active = this.dragging;
    if (this.resizeDrag) {
      this.resizeDrag = null;
      if (save && active.changed()) this.commitRegion();
      else active.restore();
      if (this.canvas.hasPointerCapture(active.id)) this.canvas.releasePointerCapture(active.id);
      this.clearHover();
      this.canvas.style.cursor = '';
      this.draw();
    } else super.finish(save);
    if (active) this.notify({splatRegionDragging:false});
  }
  render() {
    if (this.layer.hidden) { this.facePaths = []; return; }
    this.ids = this.editingVisible ? [0] : [];
    super.render();
    this.facePaths = [];
    const {canvas,camera,ctx,group} = this;
    const w = canvas.clientWidth, h = canvas.clientHeight;
    if (!w || !h) return;
    camera.updateWorldMatrix(true,false);
    const toView = local => local.applyQuaternion(group.quaternion).add(group.position).applyMatrix4(camera.matrixWorldInverse);
    const project = p => {
      const screen = this.projectWorld(p.clone().applyMatrix4(camera.matrixWorld));
      return new Vector2(screen.x,screen.y);
    };
    const localAt = signs => new Vector3().fromArray(signs).multiply(group.scale);
    const points = cornerSigns.map(signs => toView(localAt(signs)));
    const near = -camera.near, far = -camera.far;
    const inDepth = z => z >= far && z <= near;
    ctx.save();
    ctx.shadowColor = handles.shadow;
    ctx.shadowBlur = 2;
    ctx.lineWidth = this.editingVisible ? 1.6 : 1.2;
    ctx.strokeStyle = this.editingVisible ? handles.region : handles.regionDim;
    ctx.beginPath();
    for (const [i,j] of edges) {
      const a = points[i], b = points[j];
      if ((a.z > near && b.z > near) || (a.z < far && b.z < far)) continue;
      const ends = [a,b].map(p => inDepth(p.z) ? p : a.clone().lerp(b,((p.z > near ? near : far)-a.z)/(b.z-a.z)));
      const [start,end] = ends.map(project);
      ctx.moveTo(start.x,start.y); ctx.lineTo(end.x,end.y);
    }
    ctx.stroke();
    if (this.editingVisible) {
      const pointsToGrab = [
        ...faces.map(({axis,signs},i) => ({axis,signs,name:'face'+i,location:toView(localAt(signs))})),
        ...points.map((location,i) => ({location,signs:cornerSigns[i],name:'corner'+i,corner:true})),
      ];
      for (const handle of pointsToGrab.sort((a,b) => a.location.z-b.location.z)) {
        const {location,corner,name,axis} = handle;
        if (!inDepth(location.z)) continue;
        const point = project(location);
        if (!Number.isFinite(point.x+point.y)) continue;
        const hot = (this.resizeDrag?.name ?? this.faceHover) === name;
        const size = corner ? 4.5 : 7;
        this.facePaths.push({...handle,point,depth:-location.z,radius:size+4});
        ctx.fillStyle = hot ? handles.hot : corner ? handles.regionDim : handles.region;
        ctx.beginPath();
        if (corner) {
          ctx.roundRect(point.x-size,point.y-size,size*2,size*2,1.5);
        } else {
          const anchor = localAt(handle.signs);
          const span = size * (camera.isOrthographicCamera ? 1 : -location.z) * 2/(h*camera.projectionMatrix.elements[5]);
          for (const [x,y] of [[-1,-1],[1,-1],[1,1],[-1,1]]) {
            const local = anchor.clone();
            local.setComponent((axis+1)%3,x*span);
            local.setComponent((axis+2)%3,y*span);
            const p = project(toView(local));
            ctx.lineTo(p.x,p.y);
          }
        }
        ctx.closePath(); ctx.fill();
        if (corner && !hot) {
          ctx.strokeStyle = handles.regionFace;
          ctx.lineWidth = 1;
          ctx.beginPath();
          ctx.moveTo(point.x-size+1.5,point.y+size-1.5);
          ctx.lineTo(point.x-size+1.5,point.y-size+1.5);
          ctx.lineTo(point.x+size-1.5,point.y-size+1.5);
          ctx.stroke();
        }
      }
    }
    ctx.restore();
  }
}
