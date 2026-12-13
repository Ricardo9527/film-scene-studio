import {Vector2, Vector3, Raycaster} from './vendor/three.module.js';
import {axes, planes, radius, basis, selection, beginTransform, snapAngle} from './frame-transform.js';
import {handles} from './studio-theme.js';

const colors = handles.axes;
const highlights = handles.axesHot;
const circle = Math.PI*2;
const labels = {axis:'平移',plane:'平面移动',rotate:'旋转',free:'平移',scale:'缩放'};

// A separate transparent layer keeps helpers out of depth picking and snapshots.
// Hit testing uses the very same projected paths, including camera-facing flips.
export class FrameGizmo {
  constructor(canvas, camera, references, draw, commit, schedule) {
    Object.assign(this,{canvas,camera,references,draw,commit,schedule});
    this.layer = document.createElement('canvas');
    this.layer.style.cssText = 'position:absolute;inset:0;pointer-events:none';
    this.layer.style.zIndex = '1';
    this.layer.setAttribute('aria-hidden','true');
    canvas.after(this.layer);
    this.ctx = this.layer.getContext('2d');
    this.options = {};
    this.ids = [];
    this.paths = [];
    this.protectedIDs = new Set();
    this.ray = new Raycaster();
  }
  setVisible(visible) {
    if (this.layer.hidden === !visible) return;
    this.layer.hidden = !visible;
    if (!visible) {
      this.paths = [];
      this.hover = null;
      this.canvas.style.cursor = '';
      this.finish(false);
    }
  }
  select(index,event = {}) {
    this.ids = selection(this.ids,index,event);
    this.hover = null;
    this.canvas.style.cursor = '';
    this.references.highlight(this.ids);
  }
  point(e) {
    const rect = this.canvas.getBoundingClientRect();
    return new Vector2(e.clientX-rect.left,e.clientY-rect.top);
  }
  rayAt(point) {
    this.ray.setFromCamera(new Vector2(2*point.x/this.canvas.clientWidth-1,1-2*point.y/this.canvas.clientHeight),this.camera);
    this.ray.near = this.camera.near / this.ray.ray.direction.dot(this.camera.getWorldDirection(new Vector3()));
    this.ray.far = this.camera.far / this.camera.near * this.ray.near;
    return this.ray;
  }
  hit(point) {
    let best = 9, found;
    for (const {handle,path} of this.paths) {
      for (let i=1;i<path.length;i++) {
        const a = path[i-1], b = path[i], ab = b.clone().sub(a);
        const t = Math.min(1,Math.max(0,point.clone().sub(a).dot(ab)/(ab.lengthSq()||1)));
        const d = point.distanceTo(ab.multiplyScalar(t).add(a));
        if (d < best) { best = d; found = handle; }
      }
    }
    return found;
  }
  highlight(e) {
    const hit = e && this.hit(this.point(e));
    if (hit?.name === this.hover) return;
    this.hover = hit?.name;
    this.canvas.style.cursor = hit ? 'grab' : '';
    this.render();
  }
  beginDrag(handle, ray) {
    return beginTransform(this.items,this.frame,handle,ray,this.size,this.options);
  }
  begin(e) {
    if (this.layer.hidden || this.ids.some(id=>this.protectedIDs?.has(id))) return false;
    const point = this.point(e), handle = this.hit(point);
    if (!handle) return false;
    if(handle.mode==='scale')handle.singleAxis=e.altKey || e.metaKey || e.ctrlKey;
    const drag = this.beginDrag(handle,this.rayAt(point).ray,e);
    if (!drag) return false;
    drag.linked=this.sceneHandles?.start(this.items,drag);
    this.drag = Object.assign(drag,{id:e.pointerId,start:point});
    this.canvas.style.cursor = 'grabbing';
    this.render();
    return true;
  }
  move(e) {
    if (this.drag.id !== e.pointerId) return;
    const point = this.point(e);
    if (!this.drag.point && point.distanceTo(this.drag.start) < 2) return;
    this.drag.point = point;
    if(this.drag.handle.mode==='scale')this.drag.handle.singleAxis=this.singleAxisScale || e.altKey || e.metaKey || e.ctrlKey;
    this.shift(e.shiftKey);
  }
  shift(held) {
    if (!this.drag?.point) return;
    this.drag.update(this.rayAt(this.drag.point).ray,held);
    this.drag.linked?.update();
    if (this.drag.ease) this.schedule();
    this.draw();
  }
  advance(now) {
    const d = this.drag ?? this.settling;
    if (!d?.ease) return;
    d.advance(now);
    d.linked?.update();
    if (d.ease) this.schedule();
    else this.settling = null;
  }
  completePreview() {
    if (!this.settling) return;
    this.settling.applyEndpoint();
    this.settling.linked?.update();
    this.settling = null;
    this.draw();
  }
  finish(save) {
    this.completePreview();
    const d = this.drag;
    if (!d) return;
    this.drag = this.hover = null;
    this.canvas.style.cursor = '';
    if (this.canvas.hasPointerCapture(d.id)) this.canvas.releasePointerCapture(d.id);
    // Commit the exact endpoint once at pointerup. Only the on-screen groups
    // continue easing, so saving, exporting and undo never capture a partial turn.
    const displayed = save && d.ease ? d.displayedValue() : undefined;
    if (save && d.ease) d.applyEndpoint();
    const changes = save ? d.changes() : [];
    if (changes.length) {
      if(d.linked)d.linked.commit();
      else this.commit(changes);
    }
    else d.restore();
    if (save && d.ease) {
      d.endpoint=changes;
      d.applyDisplayed(displayed);
      this.settling = d;
      this.schedule();
    }
    d.linked?.update();
    this.draw();
  }
  render() {
    if (this.layer.hidden) return;
    const {layer,canvas,camera,ctx,drag} = this;
    this.paths = [];
    const w = canvas.clientWidth, h = canvas.clientHeight;
    if (layer.width !== canvas.width || layer.height !== canvas.height) {
      layer.width = canvas.width; layer.height = canvas.height;
    }
    ctx.setTransform(layer.width/w,0,0,layer.height/h,0,0);
    ctx.clearRect(0,0,w,h);
    if (!this.ids.length || this.ids.some(id=>this.protectedIDs?.has(id)) || (!this.parentMode && this.options.frustums === false)) return;
    this.items = this.ids.map(i => this.references.assets[i]).filter(a => a.group.visible);
    if (!this.items.length) return;
    const frame = this.frame = drag?.frame ?? basis(this.items,this.options,camera.position);
    const pivot = frame.pivot.clone();
    if (drag) pivot.add(drag.offset);
    const depth = -pivot.clone().applyMatrix4(camera.matrixWorldInverse).z;
    if (depth <= camera.near || depth >= camera.far) return;
    const size = this.size = drag?.size ?? 240*(camera.isOrthographicCamera ? 1 : depth)/(h*camera.projectionMatrix.elements[5]);
    const project = v => {
      const p = pivot.clone().addScaledVector(v,size).project(camera);
      return new Vector2((1+p.x)*w/2,(1-p.y)*h/2);
    };
    const origin = project(new Vector3());
    if (!Number.isFinite(origin.x+origin.y)) return;
    const line = (path,color,width) => {
      ctx.beginPath();
      for (const p of path) ctx.lineTo(p.x,p.y);
      ctx.strokeStyle = color; ctx.lineWidth = width; ctx.stroke();
    };
    ctx.lineCap = ctx.lineJoin = 'round';
    ctx.shadowColor = handles.shadow; ctx.shadowBlur = 3;
    const stroke = (mode,i,path,pickPath = path) => {
      const name = mode + i, handle = {mode,i,name};
      this.paths.push({handle,path:pickPath});
      const active = (drag?.handle.name ?? this.hover) === name;
      const color = active ? highlights[i] : colors[i];
      line(path,color,active ? 5 : 3);
      return color;
    };
    const dot=(mode,i,point,color,r)=>{
      const name=mode+i;
      this.paths.unshift({handle:{mode,i,name},path:[point,point]});
      const hot=this.hover===name, held=drag?.handle.name===name;
      ctx.beginPath();ctx.arc(point.x,point.y,r*(held ? .76:hot?1.18:1),0,circle);
      ctx.fillStyle=hot||held?handles.hot:color;ctx.fill();
    };
    const {view,directions} = frame;
    const move = !this.tool || this.tool === 'move';
    const rotate = !this.tool || this.tool === 'rotate';
    const scale = this.tool === 'scale' || (!this.tool && (this.parentMode || this.singleAxisScale));
    for (let i=0;i<3;i++) {
      const axis = directions[i], u = directions[(i+1)%3], v = directions[(i+2)%3];
      const at = (x,y) => project(u.clone().multiplyScalar(x).addScaledVector(v,y));
      const arc = (a,r) => at(r*Math.cos(a),r*Math.sin(a));
      if (move && axis.dot(view) < .99 && (!drag || drag.handle.name === 'axis'+i)) {
        const end = project(axis), dir = end.clone().sub(origin).normalize();
        const side = new Vector2(-dir.y,dir.x);
        const start = origin.clone().lerp(end,drag ? .06 : scale ? .78 : .42);
        const base = end.clone().addScaledVector(dir,-Math.min(15,start.distanceTo(end)*.65));
        // Keep the entire arrow clickable, but stop the round shaft under its head.
        const color = stroke('axis',i,[start,base],[start,end]);
        ctx.beginPath(); ctx.moveTo(end.x,end.y);
        for (const s of [-6,6]) ctx.lineTo(base.x+s*side.x,base.y+s*side.y);
        ctx.fillStyle = color; ctx.fill();
      }
      if(scale && axis.dot(view)<.995 && (!drag || drag.handle.name==='scale'+i)) {
        const end = project(axis.clone().multiplyScalar(.65*(drag?.factor??1)));
        if (this.tool === 'scale') line([origin,end],colors[i],1.5);
        dot('scale',i,end,colors[i],this.tool === 'scale' ? 5.5 : 4.1);
      }
      if (axis.dot(view) < .09) continue;
      if (move && (!drag || drag.handle.name === 'plane'+i))
        stroke('plane',i,[at(.11,.26),at(.26,.26),at(.26,.11)]);
      if (!rotate || (drag && drag.handle.name !== 'rotate'+i)) continue;
      const span = drag ? circle : .8;
      stroke('rotate',i,Array.from({length:65},(_,j) => arc(Math.PI/4+span*(j/64-.5),radius)));
      if (drag?.marker) {
        if (drag.snap) for (const outer of [false,true]) {
          const r = outer ? 1.5*radius : radius, count = outer ? 24 : 8;
          const zero = snapAngle(0,r,axis,frame);
          const marker = drag.marker.clone().applyAxisAngle(axis,zero-drag.angle);
          for (let j=0;j<count;j++) {
            const a = marker.clone().applyAxisAngle(axis,circle*j/count);
            line([project(a.clone().multiplyScalar(r)),project(a.multiplyScalar(r+.065))],
              outer === drag.outer ? highlights[i] : colors[i]+'88',2);
          }
        }
        const m = project(drag.marker.clone().multiplyScalar(radius));
        line([origin,m],colors[i]+'bb',1.5); line([m,m],highlights[i],9);
      }
    }
    if (move) dot('free',0,origin,handles.free,5);
    const active = drag?.handle ?? this.paths.find(p => p.handle.name === this.hover)?.handle;
    if (active) {
      const name = active.mode==='free' ? '' : (active.mode === 'plane' ? planes : axes)[active.i];
      const value = !drag?.point ? '' : active.mode==='scale' ? ' ×'+drag.factor.toFixed(2) : active.mode === 'rotate'
        ? ' '+((drag.angle ?? 0)*180/Math.PI).toFixed(1)+'°'+(drag.snap ? (drag.outer ? ' · 15°':' · 45°'):'')
        : ' '+drag.offset.length().toFixed(3)+' m';
      ctx.fillStyle = 'white'; ctx.font = '600 12px -apple-system, sans-serif';
      ctx.fillText(name+' '+labels[active.mode]+value,origin.x+10,origin.y-10);
    }
  }
}
