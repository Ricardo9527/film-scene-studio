import {requireModelGroup,requireGroupedModel} from './agent-groups.mjs';
import {J as fromWorld, V as readRepeat,
  vt as normalizeRepeat, tt as colliderEnabled, w as isGroup,
  a as canRepeat, i as hasCollider, j as canHostPlacement, G as canClip} from './scene-node-Dbbxq1Ut.js';
import {Ct as booleanTargets, wt as sceneActions} from './curve-file-YIqJdDMZ.js';
import {t as semanticClasses} from './semantic-class-C55zVBzP.js';
import {Z as hasSemanticLabel} from './scene-camera-iHP7Wznx.js';
import {F as applyNativeStyle} from './terrain-features-SWjtyh4D.js';
import {y as makeCurve} from './scene-curve-deGnkerw.js';
import {applyBlockout,reparentKeepingWorld} from './blockout-actions.mjs';

const epsilon=1e-6;
const actionTables=new WeakMap();

function ancestors(node,byID) {
  const chain=new Set();
  for (let item=node;item;item=byID.get(item.parentId)) {
    if (chain.has(item)) throw Error('场景层级存在循环。');
    chain.add(item);
  }
  return chain;
}

function editable(node,byID) {
  if ([...ancestors(node,byID)].some(n=>n.locked)) throw Error('对象或其父组已锁定。');
}

function checkRange(interval,min,max,label) {
  if (interval && (interval.min>interval.max || interval.min<min || interval.max>max)) {
    throw Error(label+'范围无效。');
  }
}

function nextPath(before,patch={}) {
  const mode=patch.mode ?? (patch.spacing!==undefined?'spacing':patch.count!==undefined?'count':before?.mode) ?? 'count';
  if ((mode==='count' && patch.spacing!==undefined) || (mode==='spacing' && patch.count!==undefined)) {
    throw Error('散布模式和对应的数量或间距需一致。');
  }
  const result={...before,...patch,mode};
  if (mode==='count') delete result.spacing;
  else delete result.count;
  if (result.range && result.range[0]>result.range[1]) throw Error('散布的起点比例不能大于终点。');
  for (const key of ['rotate','scale','offset']) {
    const spread=result[key];
    const min=key==='scale'?.001:-Infinity;
    if (spread?.perAxis && !['x','y','z'].some(axis=>spread[axis])) throw Error('逐轴变化需要至少一个轴的范围。');
    for (const field of ['bounds','x','y','z']) checkRange(spread?.[field],min,Infinity,key);
  }
  checkRange(result.ground?.height,-100000,100000,'高程');
  checkRange(result.ground?.slope,0,90,'坡度');
  for (const [key,min,max] of [['densityBySlope',0,1],['scaleBySlope',.001,10]]) {
    if (result.ground?.[key]?.some(p=>p.x>90 || p.y<min || p.y>max)) throw Error('坡度曲线值无效。');
  }
  return result;
}

function withRepeat(node,repeat) {
  const normalized=normalizeRepeat(repeat);
  if (normalized) return {...node,repeat:normalized};
  const {repeat:_previous,...rest}=node;
  return rest;
}

function checkPlacement(node,repeat,byID) {
  if (!repeat?.path) return;
  const parent=byID.get(node.parentId);
  if (!parent || !canHostPlacement(parent) || parent.role?.endsWith('Path')) throw Error('请将对象放到普通曲线或墙体下再散布。');
  if (repeat.path.circuit==='inside' && !parent.closed) throw Error('区域散布需要闭合的轮廓。');
}

function applyRepetition(op,node,context,byID) {
  const {replace,native}=context;
  if (!canRepeat(node)) throw Error('该对象不支持重复或散布。');
  if ((op.mirrorClip===true || op.radialClip===true) && !canClip(node)) throw Error('该对象不能裁剪对称副本。');
  if (op.clear) {
    replace(withRepeat(node,{}));
    return;
  }
  const before=readRepeat(node) ?? {};
  const updated={...before};
  for (const field of ['mirror','mirrorClip','radialAxis','radialCount','radialSweep','radialClip','origin','originOffset']) {
    if (Object.hasOwn(op,field)) updated[field]=op[field];
  }
  if (op.radialAxis==='none') delete updated.radialAxis;
  if (op.resetOriginOffset) delete updated.originOffset;
  if (op.originNodeId!==undefined) {
    const origin=context.resolveID(op.originNodeId);
    if (!byID.has(origin) || ancestors(byID.get(origin),byID).has(node)) throw Error('无效的重复原点。');
    updated.origin='node';
    updated.originNodeId=origin;
  }
  if (updated.origin==='node' && !byID.has(updated.originNodeId)) throw Error('请指定有效的 originNodeId。');
  if (op.path) updated.path=nextPath(before.path,op.path);
  if (op.clearPath) delete updated.path;
  checkPlacement(node,updated,byID);
  const after=withRepeat(node,updated);
  const path=after.repeat?.path;
  if (path || after.repeat?.mirror?.length || after.repeat?.radialAxis) requireGroupedModel(byID,node);
  const adjusted=path && (!before.path || !!before.path.skin!==!!path.skin || !!before.path.reach!==!!path.reach)
    ? native?.repeatTransform?.(node,path) : null;
  replace(adjusted?{...after,...adjusted}:after);
}

function controlsOf(node,nodes) {
  if (!actionTables.has(nodes)) actionTables.set(nodes,sceneActions(nodes));
  return actionTables.get(nodes).capabilitiesOf(node);
}

function cutaway(node,enabled,native) {
  if (typeof native?.cutaway!=='function') throw Error('缺少原生剖切联动。');
  const step=native.cutaway(node,enabled);
  return {...node,seeInside:step.seeInside,
    ...(step.thickness===undefined?{}:{params:{...node.params,thickness:step.thickness}})};
}

const smoothSolid=new Set(['capsule','dome','spheroid','torus']);
const stylableShapes=new Set(['box','cylinder','blob','terrain',...smoothSolid]);
function supportsStyle(node) {
  return node.kind==='shape' && stylableShapes.has(node.shape) && !node.volume && !node.geo;
}

function styleShape(node,{strength,edge,shading}) {
  if (!supportsStyle(node)) throw Error('请选择支持原生风格的基本形体。');
  if (strength===undefined && edge===undefined && shading===undefined) throw Error('请提供风格强度、边缘或着色。');
  if (node.shape==='terrain' && (edge!==undefined || shading!==undefined)) throw Error('地形仅支持风格强度。');
  if (smoothSolid.has(node.shape) && (edge!==undefined || shading!==undefined)) throw Error('此形体仅支持风格强度。');
  const params={...node.params};
  const {width=1,height=1,depth=1,radiusBottom=.5,radiusTop=.5}=params;
  let styleKind=node.shape;
  if (node.shape==='box') {
    const widthOrDepth=Math.max(width,depth);
    styleKind=height>=widthOrDepth*3?'post':Math.min(width,depth)<=Math.max(widthOrDepth,height)/4?'slab':'box';
  }
  const extent=node.shape==='box'?Math.min(width,height,depth)/2:Math.min(Math.max(radiusBottom,radiusTop),height/2);
  const previous=node.style?.shape;
  let edgeMode=edge;
  let shadingMode=shading;
  if (node.shape==='blob' && (edge==='fillet' || edge==='chamfer')) {
    edgeMode=previous?.edge?'fillet':undefined;
    shadingMode??=edge==='fillet'?'soft':'hard';
  }
  const held=shadingMode!==undefined?['shading']:[];
  if (shadingMode!==undefined) params.shading=Number(shadingMode==='hard');
  const exclude=node.shape==='blob' && ['width','height','depth'].some((key)=>{
    const current=params[key];
    const baseline=previous?.gave[key]===current?previous.base[key]:current;
    return baseline!==1;
  }) ? ['depth','width'] : [];
  const {moved,stamp}=applyNativeStyle(styleKind,strength,params,[],previous,extent,edgeMode,held,exclude);
  const styled={...node,params:{...params,...moved}};
  const style={...node.style};
  if (stamp) style.shape=stamp;
  else delete style.shape;
  if (Object.keys(style).length) styled.style=style;
  else delete styled.style;
  return styled;
}

function ordinaryMesh(node) {
  return node.kind===undefined && !!node.file && !/^forma-[0-9a-f]{64}\.glb$/u.test(node.file.name);
}

function setOptional(object,key,value,clear) {
  if (clear) delete object[key];
  else if (value!==undefined) object[key]=value;
}

export function describeModeling(node,nodes) {
  const available=controlsOf(node,nodes);
  return {
    modeling:{
      capabilities:available,
      ...(booleanTargets(node,[node],nodes)?.length ? {booleanRole:node.csg??'none'} : {}),
      ...(canRepeat(node) ? {repeat:readRepeat(node)??null} : {}),
      ...(node.sourceId ? {sourceID:node.sourceId} : {}),
      ...(hasCollider(node) ? {collider:colliderEnabled(node)} : {}),
      ...(available.includes('cutaway') ? {cutaway:node.seeInside===true} : {}),
      ...(ordinaryMesh(node)?{meshUnitScale:node.unitScale??1}:{}),
      ...(supportsStyle(node)?{objectStyle:{strength:node.style?.shape?.style??null,edge:node.style?.shape?.edge??'fillet'}}:{}),
      ...(hasSemanticLabel(node)?{label:{enabled:node.semanticLabelOff!==true,text:node.semanticLabel??null,class:node.semanticClass??null}}:{}),
    },
  };
}

export function applyModeling(op,context) {
  const {nodes,replace,remove,resolveID,native}=context;
  const byID=new Map(nodes.map(n=>[n.id,n]));
  const get=id=>{
    const value=byID.get(resolveID(id));
    if (!value) throw Error('未找到场景对象。');
    return value;
  };
  if (op.action==='createBooleanGroup') {
    const members=op.ids.map(get);
    if (members.some(n=>!['shape','group','curve','wall'].includes(n.kind))) throw Error('布尔组需要原生形状、曲线、墙体或普通组。');
    const changes=new Map();
    const id=applyBlockout({...op,action:'groupNodes'},{nodes,resolveID,replace:n=>changes.set(n.id,n)});
    const staged=[...nodes.map(n=>changes.get(n.id)??n),changes.get(id)];
    if (members.some(n=>!booleanTargets(changes.get(n.id),[changes.get(n.id)],staged))) throw Error('布尔组包含不支持布尔运算的物件。');
    for (const entry of changes.values()) replace(entry);
    return id;
  }
  const node=get(op.id);
  editable(node,byID);
  const destination=()=>op.parentID!==undefined
    ? requireModelGroup(byID,resolveID(op.parentID)) : requireGroupedModel(byID,node);
  const available=controlsOf(node,nodes);
  switch (op.action) {
    case 'setBooleanRole': {
      if (!(op.role==='none' && node.csg) && !booleanTargets(node,[node],nodes)) throw Error('该对象不支持布尔角色。');
      const after={...node};
      setOptional(after,'csg',op.role,op.role==='none');
      replace(after);
      break;
    }
    case 'setRepetition':
      applyRepetition(op,node,context,byID);
      break;
    case 'flipNode': {
      if (!available.includes('symmetry')) throw Error('该对象不支持翻转。');
      if (typeof native?.flip!=='function') throw Error('缺少原生翻转命令。');
      const [step]=native.flip(node.id,nodes,op.axis);
      if (!step || step.id!==node.id) throw Error('原生翻转操作无法应用。');
      replace({...node,...step.after});
      break;
    }
    case 'scatterOnCurve':
    case 'createScatterCurve': {
      if (!available.includes('scatterable') || !canRepeat(node)) throw Error('该对象不支持散布。');
      let curve,points=[];
      if (op.action==='createScatterCurve') {
        const unique=new Set(op.points.map(p=>JSON.stringify(p)));
        if (unique.size!==op.points.length || (op.inside && unique.size<3)) throw Error('散布曲线需要不同的控制点。');
        const parent=destination();
        if (ancestors(parent,byID).has(node)) throw Error('不能在自身或后代内创建散布曲线。');
        const origin=op.points[0];
        const local=op.points.map(p=>p.map((v,i)=>v-origin[i]));
        if (op.inside) {
          const area=local.reduce((sum,a,i)=>{
            const b=local[(i+1)%local.length];
            return sum+a[0]*b[2]-a[2]*b[0];
          },0);
          if (Math.abs(area)<epsilon) throw Error('封闭散布曲线在 XZ 平面中没有有效面积。');
        }
        const created=makeCurve(undefined,origin,local);
        curve={...created.curve,closed:!!op.inside,grounded:true,
          name:op.name?.trim()??(op.inside?'Scatter area':'Scatter path'),tube:undefined};
        curve=reparentKeepingWorld(curve,parent,nodes,byID);
        points=created.points;
      } else {
        curve=get(op.curveID);
        editable(curve,byID);
        requireGroupedModel(byID,curve);
        if (!canHostPlacement(curve) || curve.role?.endsWith('Path')) throw Error('请选择普通曲线或墙体。');
        if (ancestors(curve,byID).has(node)) throw Error('散布曲线不能是对象本身或其子节点。');
      }
      const placement=nextPath(readRepeat(node)?.path,{follow:'upright',...op.inside?{circuit:'inside'}:{},...op.path});
      checkPlacement({...node,parentId:curve.id},{path:placement},new Map([...byID,[curve.id,curve]]));
      const {scale}=reparentKeepingWorld(node,curve,[...nodes,curve],byID);
      const moved=withRepeat({...node,parentId:curve.id,scale,position:[0,0,0],rotation:[0,0,0]},
        {...readRepeat(node),path:placement});
      if (op.action==='createScatterCurve') {
        replace(curve);
        points.forEach(replace);
      }
      replace(moved);
      return op.action==='createScatterCurve'?curve.id:undefined;
    }
    case 'createInstance': {
      const source=node.kind==='instance'?get(node.sourceId):node;
      if (!controlsOf(source,nodes).includes('instantiable') || !native?.makeInstance) throw Error('该对象不能建立链接实例。');
      const parent=destination();
      if (ancestors(parent,byID).has(source)) throw Error('不能在来源组内递归创建实例。');
      const {position,rotation,scale}=reparentKeepingWorld(node,parent,nodes,byID);
      const local=op.position===undefined?position:fromWorld(op.position,parent.id,nodes);
      const created=native.makeInstance(source,{position:local,rotation,scale},parent.id);
      const names=new Set(nodes.map(n=>n.name));
      let name=op.name?.trim()??source.name+' 实例';
      for (let i=2;!op.name && names.has(name);i++) name=source.name+' 实例 '+i;
      replace({...created,name});
      return created.id;
    }
    case 'linkInstance': {
      const source=get(op.sourceID);
      if (!native?.link || node===source || source.kind==='instance' ||
          !available.includes('instantiable') || !controlsOf(source,nodes).includes('instantiable') ||
          ancestors(source,byID).has(node) || ancestors(node,byID).has(source)) throw Error('不能链接这两个物件。');
      if (nodes.some(n=>n.parentId===node.id || n.sourceId===node.id)) throw Error('请先处理要替换对象的子项或已有实例。');
      if (!op.replaceGeometry) throw Error('链接现有对象会以来源几何替换它。请提供 replaceGeometry 确认。');
      replace({...native.link(node,source),...(node.fsReference ? {fsReference:node.fsReference}:{})});
      break;
    }
    case 'detachInstance': {
      if (node.kind!=='instance' || !native?.detach) throw Error('请选择一个现有链接实例。');
      const steps=native.detach(node.id,nodes);
      if (!steps.length) throw Error('未能取得实例的来源几何。');
      for (const step of steps) {
        if (step.type==='replaceNode') replace({...step.after,...step.before.fsReference ? {fsReference:step.before.fsReference}:{}});
        else if (step.type==='replaceSubtree') {
          const retained=new Set(step.added.map(n=>n.id));
          for (const removed of step.removed) if (!retained.has(removed.id)) remove(removed.id);
          for (const added of step.added) replace({...added,...added.id===node.id && node.fsReference ? {fsReference:node.fsReference}:{}});
        } else throw Error('当前实例解除方式尚未开放。');
      }
      break;
    }
    case 'ungroupNodes': {
      if (!isGroup(node) || node.importSource || nodes.some(n=>n.sourceId===node.id || readRepeat(n)?.originNodeId===node.id)) {
        throw Error('普通组可以解散。请先解除对该组的实例或引用。');
      }
      const children=nodes.filter(n=>n.parentId===node.id);
      if (children.some(n=>n.locked || n.kind==='bone')) throw Error('组内存在锁定对象或骨骼。');
      for (const child of children) replace(reparentKeepingWorld(child,byID.get(node.parentId),nodes,byID));
      remove(node.id);
      break;
    }
    case 'setSemanticLabel': {
      if (!hasSemanticLabel(node)) throw Error('当前对象不支持语义标签。');
      if (op.semanticClass!==undefined && !semanticClasses.includes(op.semanticClass)) throw Error('无效的原生语义分类。');
      const after={...node};
      setOptional(after,'semanticLabel',op.label?.trim(),op.clearLabel);
      setOptional(after,'semanticClass',op.semanticClass,op.clearClass);
      if (op.enabled!==undefined) setOptional(after,'semanticLabelOff',true,op.enabled);
      replace(after);
      break;
    }
    case 'setMeshUnitScale': {
      if (!ordinaryMesh(node)) throw Error('导入比例仅适用于普通导入网格。Forma 参数保持米制，可调整该对象自己的缩放。');
      if (nodes.some(n=>n.sourceId===node.id)) throw Error('修改导入比例会连带影响链接实例，请先解除关联。');
      replace({...node,unitScale:op.unitScale});
      break;
    }
    case 'setObjectStyle':
      replace(styleShape(node,op));
      break;
    case 'setCollider':
      if (!hasCollider(node)) throw Error('当前对象不支持碰撞属性。链接实例可先解除关联。');
      replace({...node,useCollider:op.enabled});
      break;
    case 'setCutaway':
      if (!available.includes('cutaway') || node.kind==='instance') throw Error('当前对象不支持显示内部，请先解除实例。');
      replace(cutaway(node,op.enabled,native));
      break;
    default:
      throw Error('未知建模操作 '+op.action);
  }
}
