import * as T from './vendor/three.module.js';
import {LineSegments2} from './vendor/lines/LineSegments2.js';
import {LineSegmentsGeometry} from './vendor/lines/LineSegmentsGeometry.js';
import {LineMaterial} from './vendor/lines/LineMaterial.js';
import {FrameGizmo} from './frame-gizmo.js';
import {sequence,spline,pathOrigin} from './video-path.js';
import {studio,handles} from './studio-theme.js';

// Neutral graphite ink; colour is reserved for selection and generation states.
const ink = new T.Color(studio.path);
export function frustum(k,scale=1) {
  const d=.4*scale;
  const corners=[[0,0],[k.width,0],[k.width,k.height],[0,k.height]].map(([x,y])=>
    new T.Vector3((x-k.cx)*d/k.fx,(k.cy-y)*d/k.fy,-d));
  const wires=corners.flatMap((p,i)=>[new T.Vector3(),p,p,corners[(i+1)%4]]);
  const hull=new T.BufferGeometry().setFromPoints([new T.Vector3(),...corners]);
  hull.setIndex([0,1,2,0,2,3,0,3,4,0,4,1,1,2,3,1,3,4]);
  return {wires,hull};
}

export function trajectory(path,seq,selected) {
  let points;
  if(path.sceneSingle) return {positions:[],colors:[]};
  if(path.recorded) points=seq.frames().map(c=>c.extrinsics.position);
  else if(seq.proceduralOrbit) {
    points=Array.from({length:128},(_,i)=>seq.camera(i/128).extrinsics.position);
    points.push(points[0]);
  } else {
    if(!seq.keys.length)return {positions:[],colors:[]};
    const closed=!!(path.radius || path.closed);
    const sample=spline(seq.keys,closed);
    const intervals=closed && seq.keys.length>=3 ? 128 : 127;
    points=Array.from({length:128},(_,i)=>sample(i/intervals).position);
    if(closed)points.push(points[0]);
  }
  let total=0;
  const distances=points.map((p,i)=>{
    if(i)total+=Math.hypot(...p.map((v,j)=>v-points[i-1][j]));
    return total;
  });
  const positions=[],colors=[];
  for(let i=1;i<points.length;i++)for(const j of [i-1,i]) {
    const u=total?distances[j]/total:0;
    const intensity=selected ? .25+.75*u:(1+Math.cos(2*Math.PI*u))/2;
    positions.push(...points[j]);
    colors.push(ink.r*intensity,ink.g*intensity,ink.b*intensity);
  }
  return {positions,colors};
}

function lines(scene,points,width,colors) {
  if(!points.length)return;
  const geometry=new LineSegmentsGeometry().setPositions(points);
  if(colors)geometry.setColors(colors);
  const material=new LineMaterial({color:colors?studio.hover:ink,vertexColors:!!colors,linewidth:width,
    depthTest:!!colors,depthWrite:false,toneMapped:false});
  const mesh=new LineSegments2(geometry,material);
  mesh.renderOrder=colors?1:2;
  scene.add(mesh);
}
function clear(scene) {
  for(const child of scene.children){child.geometry.dispose();child.material.dispose();}
  scene.clear();
}

function currentTransform(group) {
  return {position:group.position.toArray(),quaternion:group.quaternion.toArray(),scale:group.scale.toArray()};
}
export class VideoHelpers {
  constructor(canvas,camera,draw,schedule,send) {
    Object.assign(this,{canvas,camera,draw,send});
    this.scene=new T.Scene();
    this.wire=new T.Scene();
    this.badgeByItem=new Map();
    this.itemsByID=new Map();
    this.pathsByID=new Map();
    this.paths=[];
    this.options={frustums:true,frustumSize:1};
    this.labels=document.createElement('div');
    this.labels.style.cssText='position:absolute;inset:0;pointer-events:none;overflow:hidden;z-index:1';
    canvas.after(this.labels);
    this.gizmo=new FrameGizmo(canvas,camera,{assets:[],highlight:()=>{}},()=>{
      if(this.active && !this.branch && !this.gizmo.drag?.linked && !this.gizmo.settling?.linked)this.refreshDrag();
      draw();
    },changes=>{
      const row=this.active;
      if(!row)return;
      if(this.gizmo.parentMode) {
        this.send({path:row.path.id,action:'parent',transform:currentTransform(row.parent.group)});
        return;
      }
      const poses=row.items.map(({group,index})=>{
        const edit=changes.find(c=>c.index===index);
        return edit ? row.seq.mapping.local({...edit,coordinateSystem:'rub'}) : row.seq.baseKeys[index];
      });
      this.send({path:row.path.id,action:'edit',poses,keys:row.items.map(item=>item.id).filter(Boolean)});
    },schedule);
    this.gizmo.setVisible(false);
  }
  get active(){return this.paths.find(row=>row.path.id===this.selected);}
  set(paths,selected,width,height) {
    const previous=this.active, ids=this.gizmo.ids;
    this.gizmo.finish(false);
    this.gizmo.completePreview();
    this.branch=false;
    for(const {pick} of this.paths)if(pick){pick.geometry.dispose();pick.material.dispose();pick.dispose();}
    this.width=width;this.height=height;
    this.selected=selected;
    this.nativeHover=null;
    this.hover=null;
    this.paths=paths.filter(p=>!p.hidden).map(path=>{
      const seq=sequence(path,width,height);
      const visible=path.keys.filter(k=>!k.hidden);
      const items=path.recorded || path.radius!=null?[]:seq.keys.map((key,index)=>{
        const group=new T.Object3D();
        group.position.fromArray(key.position);group.quaternion.fromArray(key.quaternion);
        return {index,id:visible[index]?.id,group,center:new T.Vector3()};
      });
      const transform=path.parent??pathOrigin(path);
      const group=new T.Object3D();
      group.position.fromArray(transform.position);
      group.quaternion.fromArray(transform.quaternion);
      group.scale.fromArray(transform.scale);
      return {path,seq,items,parent:{index:0,group,center:new T.Vector3()}};
    });
    const row=this.active;
    const same=row && previous && row.path.id===previous.path.id;
    const parent=!!row && (!same || this.gizmo.parentMode);
    this.gizmo.hover=null;
    this.gizmo.parentMode=parent;
    this.gizmo.references.assets=parent?[row.parent]:(row?.items??[]);
    const visibleKeys=p=>p.keys.filter(k=>!k.hidden);
    this.gizmo.ids=parent?[0]:same?ids.filter(i=>row.items[i] &&
      visibleKeys(previous.path)[i]?.id===visibleKeys(row.path)[i]?.id):[];
    this.updateLocks();
    this.rebuild();
    return row?.seq??null;
  }
  updateLocks() {
    const row=this.active;
    const locked=row?.path.sceneLockedKeys ?? [];
    this.gizmo.protectedIDs=new Set(this.gizmo.parentMode ?
      (row?.path.sceneParentLocked ? [0] : []) : (row?.items.filter(item=>locked.includes(item.id)).map(item=>item.index) ?? []));
  }
  clearHighlightSelection() {
    if(!this.branch && !this.gizmo.ids.length)return;
    this.select(null);
  }
  selectBranch(items,locked) {
    this.gizmo.finish(false);
    this.branch=true;
    this.gizmo.hover=null;
    this.gizmo.parentMode=items.length>0 && items.every(a=>/^(group|path):/.test(a.sceneID));
    this.gizmo.references.assets=items;
    this.gizmo.ids=items.map(a=>a.index);
    this.gizmo.protectedIDs=new Set(locked?this.gizmo.ids:[]);
    this.decorate();
  }
  selectByID(path,keys) {
    this.branch=false;
    const row=this.paths.find(item=>item.path.id===path && !item.path.hidden);
    if(!row){this.select(null);return;}
    this.selected=path;
    if(keys.includes(path) && !row.path.sceneSingle) { this.selectParent();return; }
    this.gizmo.parentMode=false;
    this.gizmo.references.assets=row.items;
    this.gizmo.ids=keys.map(id=>row.items.find(item=>item.id===id)?.index).filter(i=>i!=null);
    this.updateLocks();
    this.decorate();
  }
  highlightByID(id) {
    const hover=this.itemsByID.get(id) ?? this.pathsByID.get(id) ?? null;
    if(hover===this.nativeHover)return;
    this.nativeHover=hover;
    this.decorate();
  }
  configure(options) {
    const changed=options.frustums!==this.options.frustums || options.frustumSize!==this.options.frustumSize;
    this.gizmo.options=this.options=options;
    if(changed){this.hover=null;this.rebuild();}
  }
  refreshDrag() {
    const row=this.active;
    if(!row)return;
    if(this.gizmo.parentMode){
      const path={...row.path,parent:currentTransform(row.parent.group)};
      const changed=sequence(path,this.width,this.height,row.seq.sourceAt);
      Object.assign(row.seq,changed);
      for(const {group,index} of row.items){
        const pose=row.seq.keys[index];
        group.position.fromArray(pose.position);
        group.quaternion.fromArray(pose.quaternion);
      }
      this.rebuild();
      return;
    }
    const poses=row.items.map(({group})=>({position:group.position.toArray(),quaternion:group.quaternion.toArray()}));
    row.seq.keys=poses;
    this.rebuild();
  }
  rebuild() {
    clear(this.scene);
    clear(this.wire);
    this.bold=null;
    this.itemsByID.clear();
    this.pathsByID.clear();
    const plain=[];
    for(const row of this.paths) {
      row.pick?.geometry.dispose();row.pick?.material.dispose();row.pick?.dispose();row.pick=null;
      const {positions,colors}=trajectory(row.path,row.seq,row===this.active);
      lines(this.scene,positions,3,colors);
      row.line=positions.length?this.scene.children.at(-1):null;
      this.pathsByID.set(row.path.id,row);
      if(!this.options.frustums || !row.items.length)continue;
      const {hull,wires}=frustum(row.seq.camera(0).intrinsics,this.options.frustumSize);
      row.pick=new T.InstancedMesh(hull,new T.MeshBasicMaterial({side:T.DoubleSide,visible:false}),row.items.length);
      row.items.forEach(({group,index})=>{
        group.updateMatrix();
        row.pick.setMatrixAt(index,group.matrix);
        const item=row.items[index];
        item.lines=wires.flatMap(v=>v.clone().applyMatrix4(group.matrix).toArray());
        plain.push(...item.lines);
        if(item.id)this.itemsByID.set(item.id,item);
      });
      row.pick.computeBoundingSphere();
    }
    lines(this.wire,plain,1);
    this.decorate();
  }
  decorate() {
    if(this.bold) {
      this.wire.remove(this.bold);
      this.bold.geometry.dispose();
      this.bold.material.dispose();
      this.bold=null;
    }
    const bold=[], labels=new Map(), active=this.active;
    for(const row of this.paths) {
      if(row.line)row.line.material.linewidth=(row===this.hover || row===this.nativeHover)?4:3;
      if(!row.pick)continue;
      for(const item of row.items){
        const on=this.hover===item || this.nativeHover===item ||
          (!this.branch && !this.gizmo.parentMode && active===row && this.gizmo.ids.includes(item.index));
        if(on)bold.push(...item.lines);
        if(row.path.radius?on:row===active) {
          const label=this.badgeByItem.get(item)?.label ?? document.createElement('span');
          if(!this.badgeByItem.has(item)) {
            label.textContent=String(item.index+1);
            label.style.cssText='position:absolute;background:'+handles.label+';color:'+handles.hot+';border-radius:20px;padding:2px 6px;font:12px -apple-system,sans-serif;font-variant-numeric:tabular-nums;transform:translate(-50%,-50%)';
            this.labels.append(label);
          }
          labels.set(item,{label,point:new T.Vector3(0,.18,0).applyMatrix4(item.group.matrix)});
        }
      }
    }
    for(const [item,{label}] of this.badgeByItem)if(!labels.has(item))label.remove();
    this.badgeByItem=labels;
    this.badges=[...labels.values()];
    if(bold.length) {
      lines(this.wire,bold,2);
      this.bold=this.wire.children.at(-1);
    }
  }
  hit(e) {
    if(!this.visible)return;
    const ray=this.gizmo.rayAt(this.gizmo.point(e));
    let nearest;
    for(const row of this.paths)if(row.pick){
      const hit=ray.intersectObject(row.pick,false)[0];
      if(hit && (!nearest || hit.distance<nearest.distance))nearest={row,item:row.items[hit.instanceId],distance:hit.distance};
    }
    if(nearest)return nearest;
    ray.camera=this.camera;
    ray.params.Line2={threshold:7};
    for(const row of this.paths)if(row.line){
      const hit=ray.intersectObject(row.line,false)[0];
      if(hit && (!nearest || hit.distance<nearest.distance))nearest={row,distance:hit.distance};
    }
    return nearest;
  }
  highlight(e) {
    if(!this.visible)return;
    if(this.hover)this.canvas.style.cursor="";
    this.gizmo.highlight(e);
    const hit=e && !this.gizmo.hover?this.hit(e):null;
    const item=hit?.item??hit?.row??null;
    if(this.hover!==item) {
      const id=hit?.row.path.id ?? this.active?.path.id;
      this.send({path:id??'00000000-0000-0000-0000-000000000000',action:'hover',index:hit?0:-1,keys:hit?.item?.id?[hit.item.id]:[]});
      this.hover=item;
      this.decorate();
      this.gizmo.schedule();
    }
    if(!this.gizmo.hover && item)this.canvas.style.cursor='pointer';
    return !!(item||this.gizmo.hover);
  }
  selectParent() {
    this.branch=false;
    if(!this.active)return;
    this.gizmo.parentMode=true;
    this.gizmo.references.assets=[this.active.parent];
    this.gizmo.select(0);
    this.updateLocks();
    this.hover=null;
    this.decorate();
  }
  select(hit,e=null) {
    if(this.branch)this.gizmo.ids=[];
    this.branch=false;
    if(!hit){
      this.gizmo.parentMode=false;
      this.gizmo.references.assets=this.active?.items??[];
      this.gizmo.select(-1);this.updateLocks();this.decorate();return;
    }
    if(this.active!==hit.row){
      this.selected=hit.row.path.id;
      this.gizmo.references.assets=hit.row.items;
      this.gizmo.ids=[];
      this.rebuild();
      this.send({action:'select',path:this.selected});
    }
    if(!hit.item){
      this.selectParent();
      if(e)this.send({action:'treeSelection',path:this.selected,keys:[]});
      return;
    }
    if(this.gizmo.parentMode)this.gizmo.ids=[];
    this.gizmo.parentMode=false;
    this.gizmo.references.assets=hit.row.items;
    this.gizmo.select(hit.item.index,e??{});
    this.updateLocks();
    if(e && hit.item.id)this.send({action:'treeSelection',path:this.selected,keys:this.gizmo.ids.map(i=>hit.row.items[i].id).filter(Boolean)});
    this.decorate();
  }
  render(renderer,enabled,showGizmo=true) {
    this.visible=enabled && (!!this.paths.length || this.branch);
    this.labels.hidden=!this.visible;
    this.gizmo.setVisible(showGizmo && this.visible && (this.gizmo.parentMode || this.options.frustums));
    if(!this.visible)return;
    const clear=renderer.autoClear;
    renderer.autoClear=false;
    try {
      renderer.render(this.scene,this.camera);
      renderer.render(this.wire,this.camera);
    } finally {renderer.autoClear=clear;}
    const w=this.canvas.clientWidth,h=this.canvas.clientHeight;
    for(const {point,label} of this.badges) {
      const p=point.clone().project(this.camera);
      label.hidden=!(p.z>=-1 && p.z<=1 && Math.abs(p.x)<=1 && Math.abs(p.y)<=1);
      if(!label.hidden){label.style.left=(1+p.x)*w/2+'px';label.style.top=(1-p.y)*h/2+'px';}
    }
    this.gizmo.render();
  }
}
