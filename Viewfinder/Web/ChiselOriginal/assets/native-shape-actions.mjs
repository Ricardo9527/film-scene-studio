import {requireModelGroup} from './agent-groups.mjs';
import {reparentKeepingWorld} from './blockout-actions.mjs';
import {Rt as createShape, Wt as shapeDefaults, c as csgRole} from './scene-node-Dbbxq1Ut.js';
import {et as shapeRegistry, Pt as clampShape, Rt as untiedAxis, en as maxThickness} from './scene-curve-deGnkerw.js';
import {Ht as adjustTreeMode, Rt as treeSections, Vt as treeRowVisible,
  dt as treePresets, mt as terrainPresets} from './curve-file-YIqJdDMZ.js';
import {ks as createTree, Os as treeDefaults} from './semantic-class-C55zVBzP.js';
import {f as validateLandform, s as normalizeLandforms} from './terrain-features-SWjtyh4D.js';
import {C as normalizeStamps} from './parametric-geometry-DPS6BQu5.js';

// The profiles are expressed as a ratio of radius, as in the existing Chisel preset menu.
// Tests compare them with that menu so changes to its data cannot go unnoticed.
export const domePresets = [
  ['Hemisphere',{}], ['Saucer',{rise:.45}], ['Drum',{drum:.27,fullness:2.4}],
  ['Pointed',{apex:.8,bulge:.03,drum:.17,rise:1.35}],
  ['Onion',{apex:.55,bulge:.35,bulgeHeight:.3,drum:.18,rise:1.6}],
  ['Quinto acuto',{apex:1.2,drum:.1,rise:1.15,sides:8}], ['Cloister',{rise:.63,sides:8}],
  ['Pyramid',{apex:1,fullness:1,sides:4}], ['Cone',{apex:1,fullness:1,rise:1.6}],
  ['Egg',{apex:2,bulge:.18,bulgeHeight:.45,fullness:3,rise:1.6}],
];
const axes=['filletX','filletY','filletZ'];
const treeRows=treeSections.flatMap(({id,rows})=>rows.flatMap(row=>row.param?[{...row,section:id}]:[]));
const integerSliders=new Set(['seed','sides','facets']);

function shapeOf(node) {
  return node?.kind==='tree' ? 'tree' : node?.kind==='shape' ? node.shape : undefined;
}

function resolveShape(node, nodes) {
  const byID = new Map(nodes.map(item=>[item.id,item]));
  return node?.kind==='instance' ? byID.get(node.sourceId) : node;
}

function assertUnlocked(node, nodes) {
  const byID=new Map(nodes.map(n=>[n.id,n]));
  const seen=new Set();
  for (let ancestor=node; ancestor; ancestor=byID.get(ancestor.parentId)) {
    if (seen.has(ancestor.id)) throw Error('场景层级存在循环。');
    if (ancestor.locked) throw Error('节点或父级已锁定。');
    seen.add(ancestor.id);
  }
}

function scalarBounds(shape, parameters, field) {
  // Drum is optional in the native dome profiles. Zero keeps the dome on its base.
  let min=field==='drum' ? 0 : clampShape(shape,parameters,field,-Infinity);
  const max=clampShape(shape,parameters,field,Infinity);
  if (min>max) min=max;
  return {minimum:min,maximum:Number.isFinite(max)?max:undefined};
}

function geometryFields(node, parameters) {
  const shape=node.shape;
  const registry=shapeRegistry(shape);
  if (!registry) return [];
  const fields=[];
  for (const row of registry.rows) {
    const factor=row.factor??1;
    const visible = (row.only===undefined || row.only===parameters.generation) &&
      (row.needs===undefined || Boolean(parameters[row.needs])) &&
      (!node.geo || row.param==='resolution') &&
      (row.param!=='thickness' || (csgRole(node)!=='cut' && csgRole(node)!=='intersect' && maxThickness({shape,params:parameters})>0));
    for (const [index, key] of (row.params ?? [row.param]).entries()) {
      const common={key,label:[row.label,row.axes?.[index]].filter(Boolean).join(' '),
        value:parameters[key]??registry.defaults[key],default:registry.defaults[key],visible};
      if (row.kind==='choice') fields.push({...common,options:row.options});
      else if (row.kind==='count') fields.push({...common,minimum:1,displayMaximum:Math.max(2,4*(registry.defaults[key]||1)),
        ...(registry.defaults[key]===0?{alsoAllowed:[0]}:{}),integer:true,step:1});
      else if (row.kind==='slider') fields.push({...common,displayFactor:factor,unit:row.unit,
        minimum:row.offAtZero?0:row.min/factor,maximum:row.max/factor,step:row.step===undefined?undefined:row.step/factor,
        ...(row.offAtZero?{nonzeroMinimum:row.min/factor}:{}),
        ...(integerSliders.has(key)||((shape==='blob'||shape==='terrain')&&key==='resolution')?{integer:true}:{})});
      else fields.push({...common,unit:'m',...scalarBounds(shape,parameters,key)});
    }
    if (row.toggle) {
      const {param,off,on}=row.toggle;
      fields.push({key:param,label:row.label,visible,value:parameters[param]??registry.defaults[param],
        default:registry.defaults[param],options:[{label:off.label,value:0},{label:on.label,value:1}],boolean:true});
    }
  }
  if (shape==='box') {
    const minor=untiedAxis(parameters,axes)??'filletY';
    const major=axes.filter(key=>key!==minor);
    for (const [key,label,writes] of [['majorAxisFillet','Major axis fillet',major],['minorAxisFillet','Minor axis fillet',[minor]]]) {
      fields.push({key,label,writes,visible:true,value:parameters[writes[0]],default:0,unit:'m',
        minimum:0,maximum:Math.min(...writes.map(field=>scalarBounds(shape,parameters,field).maximum))});
    }
  }
  return fields;
}

function plantFields(parameters) {
  return treeRows.map(row=>({
    key:row.param, label:row.label, section:row.section, visible:treeRowVisible(row,parameters),
    value:parameters[row.param]??treeDefaults[row.param],default:treeDefaults[row.param],
    ...(row.options?{options:row.options}:{minimum:row.min,maximum:row.maxFor?.(parameters)??row.max,step:row.step}),
  }));
}

function shapePresets(shape) {
  if (shape==='tree') return treePresets.map(entry=>entry.label);
  if (shape==='terrain') return terrainPresets.map(entry=>entry.label);
  if (shape==='dome') return domePresets.map(([name])=>name);
  return [];
}

export function applyDomePreset(parameters, name) {
  const preset=domePresets.find(([label])=>label===name);
  if (!preset) throw Error('未知穹顶预设。');
  const {apex,bulge,bulgeHeight,drum,fullness,rise,sides}=shapeDefaults.dome;
  const profile={apex,bulge,bulgeHeight,drum:drum/shapeDefaults.dome.radius,
    fullness,rise:rise/shapeDefaults.dome.radius,sides,...preset[1]};
  return {...parameters,...profile,drum:profile.drum*parameters.radius,rise:profile.rise*parameters.radius};
}

function validateValue(value, field) {
  const options=field.options;
  if (options) {
    const normalized=field.boolean&&typeof value==='boolean'?Number(value):value;
    const selected=options.find(option=>option.value===normalized||option.label===normalized);
    if (!selected) throw Error('无效选项：'+field.key);
    return selected.value;
  }
  if (field.alsoAllowed?.includes(value)) return value;
  if (!Number.isFinite(value) || (field.integer&&!Number.isSafeInteger(value)) ||
      value<field.minimum-1e-12 || value>field.maximum+1e-12 ||
      (value>0 && field.nonzeroMinimum!==undefined && value<field.nonzeroMinimum)) {
    throw Error('参数超出范围：'+field.key);
  }
  return value;
}

function editGeometry(node, changes) {
  const parameters={...shapeDefaults[node.shape],...node.params};
  const initialFields=geometryFields(node,parameters);
  const touched=new Map();
  for (const [key,value] of Object.entries(changes)) {
    const field=initialFields.find(field=>field.key===key);
    if (!field) throw Error('未找到形状参数：'+key);
    if (node.geo && key!=='resolution') throw Error('地理数据地形仅可调整分辨率。');
    if (key==='thickness'&&(csgRole(node)==='cut'||csgRole(node)==='intersect')) throw Error('切割或相交形状不支持厚度。');
    for (const name of field.writes??[key]) {
      if (touched.has(name)) throw Error('同一字段请只赋值一次：'+name);
      touched.set(name,value);
    }
  }
  // Include all new dimensional values before asking the native geometry kernel for
  // bounds. A new radius and wall thickness are validated as one edit.
  for (const [key,value] of touched) {
    const original=initialFields.find(field=>field.key===key);
    parameters[key]=original.options ? validateValue(value,original) : value;
  }
  const final=geometryFields(node,parameters);
  for (const [key] of touched) {
    const field=final.find(field=>field.key===key);
    parameters[key]=validateValue(parameters[key],field);
  }
  return parameters;
}

function editPlant(parameters, changes) {
  const next={...treeDefaults,...parameters};
  const all=new Set(treeRows.map(row=>row.param));
  for (const name of Object.keys(changes)) if (!all.has(name)) throw Error('未找到树木参数：'+name);
  // The application changes saved foliage values when canopy/branch modes change.
  // Apply those transitions before explicit overrides in the same batch.
  const choices=['canopy','blobStyle','growthMode','branchMode','foliageMode'];
  const keys=Object.keys(changes).sort((a,b)=>{
    const priority=key=>choices.includes(key)?choices.indexOf(key):choices.length;
    return priority(a)-priority(b);
  });
  for (const key of keys) {
    const fields=plantFields(next).filter(row=>row.key===key);
    const field=fields.find(row=>row.visible)??fields[0];
    if (field.options) Object.assign(next,adjustTreeMode(next,key,validateValue(changes[key],field)));
    else next[key]=changes[key];
  }
  const final=plantFields(next);
  for (const key of keys) {
    const fields=final.filter(row=>row.key===key);
    const field=fields.find(row=>row.visible)??fields[0];
    if (!field.options) next[key]=validateValue(next[key],field);
  }
  return next;
}

function withPreset(node,preset) {
  if (node.geo) throw Error('地理数据地形应保留原始地形数据。');
  const shape=shapeOf(node);
  if (shape==='dome') return {...node,params:applyDomePreset(node.params,preset)};
  const entry=(shape==='tree'?treePresets:shape==='terrain'?terrainPresets:[]).find(p=>p.label===preset);
  if (!entry) throw Error('此形状没有指定的预设。');
  return {...node,params:{...entry.params}};
}

export function describeShape(node,nodes) {
  const actual=resolveShape(node,nodes);
  const shape=shapeOf(actual);
  if (!shape || (shape!=='tree'&&!shapeRegistry(shape))) return {};
  const parameters={...(shape==='tree'?treeDefaults:shapeDefaults[shape]),...actual.params};
  return {
    parameters,
    ...(shape==='terrain'?{terrainFeatures:actual.terrainFeatures?.features??[],terrainStamps:actual.stamps??[],
      terrainSource:actual.geo?'geographic':'procedural'}:{}),
    shapeParameters:shape==='tree'?plantFields(parameters):geometryFields(actual,parameters),
    shapePresets:actual.geo?[]:shapePresets(shape),
    ...(actual!==node?{shapeSourceID:actual.id}:{}),
    ...(actual.broken?{shapeParametersReadOnly:true}:{}),
  };
}

export function shapeDraft(op) {
  const shape=op.shape;
  if (shape!=='tree'&&!shapeRegistry(shape)) throw Error('未知形状。');
  if (op.position.some(n=>!Number.isFinite(n))) throw Error('无效形状位置。');
  const treePreset=shape==='tree'&&op.preset ? treePresets.find(p=>p.label===op.preset) : undefined;
  if (shape==='tree'&&op.preset&&!treePreset) throw Error('未知树木预设。');
  let node=shape==='tree'?createTree(undefined,op.position,treePreset):createShape(shape,undefined,op.position);
  if (op.preset&&!treePreset) node=withPreset(node,op.preset);
  if (op.parameters && Object.keys(op.parameters).length) {
    node={...node,params:shape==='tree'?editPlant(node.params,op.parameters):editGeometry(node,op.parameters)};
  }
  return {...node,name:op.name?.trim()??node.name};
}

export function applyShape(op,{nodes,replace,resolveID}) {
  const find=id=>nodes.find(node=>node.id===resolveID(id));
  if (op.action==='addShape') {
    const parent=requireModelGroup(nodes,resolveID(op.parentID));
    const node=shapeDraft(op);
    replace(reparentKeepingWorld(node,parent,nodes));
    return node.id;
  }

  const selected=find(op.id);
  const node=resolveShape(selected,nodes);
  const shape=shapeOf(node);
  if (!shape) throw Error('未找到原生形状。');
  assertUnlocked(selected,nodes);
  if (node!==selected) assertUnlocked(node,nodes);
  if (node.broken) throw Error('该树木已拆分为部件。请逐件编辑或新建完整树木。');

  if (op.action==='setTerrainFeatures') {
    if (shape!=='terrain'||node.geo) throw Error('仅可修改本地程序化地形的地貌。');
    const {features}=op;
    // Match the archive decoder’s capacity. Reject oversized inputs before any
    // normalization so a reconnect never drops a landform from a saved edit.
    if (features.length>8) throw Error('地貌数量超出原版存档范围。');
    const ids=new Set();
    for (const feature of features) {
      const error=validateLandform(feature);
      if (error) throw Error(error);
      if (feature.id!==undefined && ids.has(feature.id)) throw Error('地貌 ID 重复。');
      ids.add(feature.id);
    }
    const terrainFeatures=normalizeLandforms({...node.terrainFeatures,features});
    replace({...node,terrainFeatures});
  } else if (op.action==='setTerrainStamps') {
    if (shape!=='terrain'||node.geo) throw Error('仅可修改本地程序化地形的印章。');
    if (op.stamps.length>32) throw Error('印章数量超出原版存档范围。');
    for(const stamp of op.stamps) {
      if ((stamp.falloff??0)<0 || (stamp.kind==='carve' ?
          !(stamp.width>0&&stamp.depth>0&&stamp.path.length>=2&&stamp.path.length<=64) :
          !(stamp.radius>0)) || (stamp.kind==='terrace' &&
          (!Number.isSafeInteger(stamp.steps)||stamp.steps<1||(stamp.rounding??0)<0||(stamp.rounding??0)>1))) {
        throw Error('地形印章尺寸无效。');
      }
    }
    const stamps=normalizeStamps(op.stamps);
    if ((stamps?.length??0)!==op.stamps.length) throw Error('无法解析地形印章。');
    replace({...node,stamps});
  } else if (op.action==='setShapePreset') {
    replace(withPreset(node,op.preset));
  } else if (op.action==='resetShapeParameters') {
    if (node.geo) throw Error('地理数据地形应保留原始地形数据。');
    const defaults=shape==='tree'?treeDefaults:shapeDefaults[shape];
    replace({...node,params:{...defaults}});
  } else if (op.action==='setShapeParameters') {
    if (!Object.keys(op.parameters).length) throw Error('请提供要修改的形状参数。');
    const params=shape==='tree'?editPlant(node.params,op.parameters):editGeometry(node,op.parameters);
    const before=Object.keys(node.params);
    if (before.length!==Object.keys(params).length || before.some(key=>params[key]!==node.params[key])) {
      replace({...node,params});
    }
  } else {
    throw Error('未知形状操作。');
  }
}
