import * as T from './vendor/three.module.js';
import {basis} from './frame-transform.js';
import {sequence} from './video-path.js';

function pose(group) {
  return {position:group.position.toArray(),quaternion:group.quaternion.toArray(),scale:group.scale.toArray()};
}
function matrix(group) {
  return new T.Matrix4().compose(group.position,group.quaternion,group.scale);
}
// Match SceneEdit's positive TRS projection, including an axis-scaled parent
// whose descendants face a different direction.
function apply(group,m,camera) {
  const x=new T.Vector3(),y=new T.Vector3(),z=new T.Vector3();
  m.extractBasis(x,y,z);
  group.position.setFromMatrixPosition(m);
  if(!camera)group.scale.set(x.length(),y.length(),z.length());
  x.normalize();y.addScaledVector(x,-x.dot(y)).normalize();z.crossVectors(x,y);
  group.quaternion.setFromRotationMatrix(m.makeBasis(x,y,z)).normalize();
}

// The tree owns membership. The viewport owns live Three.js objects, including
// the path's actual sampled cameras. Hidden descendants are persisted by Swift.
export class SceneHandles {
  constructor(references,helpers,send) {
    Object.assign(this,{references,helpers,send});
    this.set([]);
  }
  set(nodes) {
    this.nodes=new Map(nodes.map(n=>[n.id,n]));
    this.children=new Map();
    for(const n of nodes)if(n.parent) {
      if(!this.children.has(n.parent))this.children.set(n.parent,[]);
      this.children.get(n.parent).push(n.id);
    }
  }
  roots(ids) {
    const selected=new Set(ids);
    return [...selected].filter(id=>{
      if(!this.nodes.has(id))return false;
      for(let p=this.nodes.get(id)?.parent;p;p=this.nodes.get(p)?.parent)if(selected.has(p))return false;
      return true;
    });
  }
  subtree(id) {
    const all=[id];
    for(let i=0;i<all.length;i++)all.push(...this.children.get(all[i])??[]);
    return all;
  }
  assets() {
    const assets=new Map();
    for(const node of this.nodes.values())if(node.photo!=null) {
      const asset=this.references?.assets[node.photo];
      if(asset)assets.set(node.id,asset);
    }
    for(const row of this.helpers.paths) {
      if(!row.path.sceneSingle)assets.set('path:'+row.path.id,row.parent);
      for(const item of row.items)if(item.id)assets.set('camera:'+item.id,item);
    }
    return assets;
  }
  groupAsset(id,assets) {
    const node=this.nodes.get(id);
    const group=new T.Object3D(),center=new T.Vector3();
    let count=0;
    for(const child of this.subtree(id)) {
      const member=assets.get(child);
      if(!member || this.nodes.get(child)?.visible===false || !member.group.visible)continue;
      const p=member.center?.clone()??new T.Vector3();
      center.add(p.applyMatrix4(matrix(member.group)));count++;
    }
    if(count)center.divideScalar(count);
    else {
      // An unedited empty folder keeps its visible handle while looking around.
      const shown=this.helpers.branch && this.helpers.gizmo.references.assets.find(a=>a.sceneID===id && a.empty);
      if(shown)center.copy(shown.group.position);
      else center.copy(this.helpers.camera.getWorldDirection(new T.Vector3())).multiplyScalar(3).add(this.helpers.camera.position);
    }
    if(node.group) {
      group.position.fromArray(node.group.position);group.quaternion.fromArray(node.group.quaternion);group.scale.fromArray(node.group.scale);
      if(!count)center.copy(group.position);
    } else group.position.copy(center);
    return {group,center:center.applyMatrix4(matrix(group).invert()),empty:!count};
  }
  groupPivot(id,centerPivot) {
    if(!id.startsWith('group:') || !this.nodes.has(id))return null;
    const item=this.groupAsset(id,this.assets());
    const {pivot}=basis([item],{centerPivot},this.helpers.camera.position);
    return {transform:pose(item.group),pivot:pivot.toArray()};
  }
  refreshGroups() {
    if(!this.helpers.branch || this.helpers.gizmo.drag)return;
    const ids=this.helpers.gizmo.references.assets.map(item=>item.sceneID);
    if(ids.some(id=>id.startsWith('group:')))this.select(ids);
  }
  select(ids) {
    const assets=this.assets(),roots=this.roots(ids),items=[];
    for(const id of roots) {
      const node=this.nodes.get(id);
      if(node.visible===false)continue;
      const asset=id.startsWith('group:')?this.groupAsset(id,assets):assets.get(id);
      if(asset)items.push({...asset,index:items.length,sceneID:id});
    }
    this.helpers.selectBranch(items,roots.some(id=>this.nodes.get(id).protected));
  }
  start(items) {
    const assets=this.assets(),byGroup=new Map([...assets].map(([id,a])=>[a.group,id]));
    const ids=items.map(item=>item.sceneID??byGroup.get(item.group));
    if(ids.some(id=>!id))return null;
    // Preserve the standalone frame and native video editing protocols.
    if(!this.helpers.branch && !ids.some(id=>this.children.get(id)?.some(child=>
      !id.startsWith('path:') || !child.startsWith('camera:') || this.children.has(child) ||
      this.helpers.paths.some(r=>r.path.sceneSingle && 'camera:'+r.path.id===child))))return null;
    const roots=this.roots(ids),rows=new Set(),paths=new Set(),owners=new Map();
    for(const row of this.helpers.paths) {
      owners.set(row.parent,row);
      for(const item of row.items)owners.set(item,row);
    }
    const snapshots=roots.map(id=>{
      const group=items[ids.indexOf(id)].group;
      const inverse=matrix(group).invert(),origin=group.position.toArray();
      const followers=[];
      for(const member of this.subtree(id)) {
        const a=assets.get(member);
        if(!a)continue;
        const row=owners.get(a);
        if(row)rows.add(row);
        if(row?.parent===a)paths.add(row);
        // The native path mapping already drives its direct cameras.
        if(member===id || (row && paths.has(row) && row.parent!==a))continue;
        followers.push({group:a.group,initial:matrix(a.group),camera:member.startsWith('camera:')});
      }
      return {id,group,inverse,followers,origin};
    });
    const update=()=>{
      for(const {group,inverse,followers} of snapshots) {
        const delta=matrix(group).multiply(inverse);
        for(const child of followers)apply(child.group,delta.clone().multiply(child.initial),child.camera);
      }
      for(const row of rows) {
        if(paths.has(row)) {
          const path={...row.path,parent:pose(row.parent.group)};
          Object.assign(row.seq,sequence(path,this.helpers.width,this.helpers.height,row.seq.sourceAt));
          for(const {index,group} of row.items) {
            const p=row.seq.keys[index];
            group.position.fromArray(p.position);group.quaternion.fromArray(p.quaternion);
          }
        } else row.seq.keys=row.items.map(({group})=>pose(group));
      }
      if(rows.size)this.helpers.rebuild();
    };
    return {update,commit:()=>this.send(snapshots.map(({id,group,origin})=>({
      id,transform:id.startsWith('photo:')?{...pose(group),scale:[1,1,1]}:pose(group),origin:id.startsWith('group:')?origin:undefined
    })))};
  }
}
