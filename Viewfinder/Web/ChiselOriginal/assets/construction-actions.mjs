import {requireModelGroup} from './agent-groups.mjs';
import {reparentKeepingWorld} from './blockout-actions.mjs';
import {rt as worldTransform} from './scene-node-Dbbxq1Ut.js';
import {y as makeCurve, v as makePoint, E as nativePoints, N as closeTube} from './scene-curve-deGnkerw.js';
import {
  no as makeRoom, ur as wallProfile, or as openingExtents, er as openingHeight, Co as setCap, wo as setSlab,
  To as setTrim, oo as parapetDefaults, $a as wallHeight, Qa as wallThickness,
  ba as defaultRoof, xa as defaultSlabThickness, Mr as roofPresets,
  Pr as roofFromPreset, bo as roofSpan, Oa as parapetStyles, ds as openingProfiles,
  gs as openingProfile, Wo as archDefaults, Po as rectDefaults, rs as latticeStyles,
  ls as latticeStyle, Ko as latticeDefaults, si as vaultStyles, ci as vaultPitch, ni as valleyFall, Ma as maxEdgeSize,
  Jr as maxGableCap, Ws as normalizeStation, Us as stationFields, Ns as roadWidths, Vo as insetDepth,
} from './scene-camera-iHP7Wznx.js';

const epsilon = 1e-7;
const pointKeys = ['position','corner','tension','radius','chamfer'];
const wallKeys = ['closed','grounded','aligned','seeInside','height','heightMode','thickness','topWidth',
  'align','taperSide','bulge','bulgeHeight','bulgeCurve','heightStops'];
const openingKeys = ['station','width','height','sill','head','absolute','door','hole','walkThrough','depth'];
const roofKeys = ['form','pitch','ridgeAngle','thickness','hip','hipEnd','gableCap','gableCapOverhang',
  'overhangEave','overhangRake','ridgeSag','eaveLift','eaveLiftReach','eaveLiftBend','profileBend','kneeAt',
  'gridCell','valleyAt','valleyFall','vaultPoint','edgeSize','edgeInside'];
const parapetKeys = ['style','detail','loopholes','steps','height','thickness','overhang','gap','merlonHeight','merlonWidth'];
const enabledFields = (value, previous) => {
  if (!value) return previous;
  const {enabled,...fields} = value;
  return enabled === false ? undefined : {...previous,...fields};
};
const fields = (obj,keys) => Object.fromEntries(keys.filter(k=>obj[k]!==undefined).map(k=>[k,obj[k]]));
const plainCurve = node => node.kind === 'curve' && !node.role && !node.lookAtOf;
const outline = (node,nodes) => nativePoints(node.id,nodes);
const openings = (wall,nodes) => nodes.filter(node => node.kind === 'window' && node.parentId === wall.id);
const index = (nodes,id) => nodes.find(node=>node.id===id);

function assertEditable(node,nodes) {
  const seen = new Set();
  for (let item=node; item; item=index(nodes,item.parentId)) {
    if (item.locked) throw Error('节点或父级已锁定。');
    if (seen.has(item.id)) throw Error('场景节点的父级关系存在循环。');
    seen.add(item.id);
  }
}

function requireNode(nodes,id,type) {
  const node = index(nodes,id);
  if (!node || (type && node.kind !== type)) throw Error('未找到对应类型的 Chisel 节点。');
  return node;
}

function requireWall(nodes,id,allowRoof=false) {
  const wall = requireNode(nodes,id,'wall');
  if (!allowRoof && wall.capOnly) throw Error('此操作要求墙体或房间。');
  return wall;
}

function requireCurve(nodes,id) {
  const curve = requireNode(nodes,id,'curve');
  if (!plainCurve(curve)) throw Error('相机路径必须使用专用路径操作。');
  return curve;
}

function validateOutline(points,{closed,plan}) {
  if (points.length < (closed ? 3 : 2)) throw Error('曲线至少需要两个控制点，闭合轮廓至少需要三个。');
  if (plan && points.some(point => Math.abs(point[1]) > epsilon)) throw Error('建筑轮廓点必须位于物体的局部 XZ 平面。');
  const end = closed ? points.length : points.length - 1;
  for (let i=0; i<end; i++) {
    if (Math.hypot(...points[i].map((x,k)=>x-points[(i+1)%points.length][k])) < epsilon)
      throw Error('轮廓相邻点重合。闭合轮廓无需重复起点。');
  }
  if (closed && plan) {
    const twiceArea = points.reduce((total,p,i)=>{
      const q = points[(i+1)%points.length];
      return total + p[0]*q[2] - p[2]*q[0];
    },0);
    if (Math.abs(twiceArea) < epsilon) throw Error('闭合建筑轮廓没有有效面积。');
  }
}

function validateOpening(node,wall,nodes) {
  const profile = wallProfile(wall,nodes);
  if (!profile || node.station - node.width/2 < -epsilon || node.station + node.width/2 > profile.length + epsilon)
    throw Error('开口超出墙体的有效长度。');
  const {bottom,top} = openingExtents(node,wall,nodes);
  if (bottom < -epsilon || top > openingHeight(node,wall,nodes) + epsilon || top <= bottom ||
      (node.head !== undefined && top-bottom <= .010001))
    throw Error('开口超出墙体有效高度。');
}

function validateFullOutline(node,nodes) {
  validateOutline(outline(node,nodes).map(item=>item.position),{closed:node.closed,plan:node.kind==='wall'});
  if (node.kind==='wall' && !node.capOnly) {
    for (const window of openings(node,nodes)) validateOpening(window,node,nodes);
  }
}

function withProfile(old,definitions,edits) {
  if (!edits) return old;
  const available = new Map(definitions.map(item=>[item.key,item]));
  const next = {...old}, seen = new Set();
  for (const {key,numberValue,choiceValue} of edits) {
    const item = available.get(key);
    if (!item || seen.has(key)) throw Error('轮廓参数未知或重复。');
    seen.add(key);
    if (item.choices) {
      if (numberValue !== undefined || !item.choices.some(option=>option.value===choiceValue)) throw Error('轮廓参数选项无效。');
      next[key] = choiceValue;
    } else {
      if (!Number.isFinite(numberValue) || choiceValue !== undefined || numberValue<item.min || numberValue>item.max) {
        throw Error('轮廓数值超出当前类型允许的范围。');
      }
      next[key] = numberValue;
    }
  }
  return next;
}

function updateOpening(node,op) {
  const next = {...node,...fields(op,openingKeys)};
  if (op.sill !== undefined && op.absolute === undefined) next.absolute = true;
  if (op.door === true && (op.sill ?? 0) !== 0) throw Error('门的下沿必须在墙体基线。');
  if (op.door === true) next.sill = 0;
  const profileKey = op.profile ?? next.type;
  const profile = openingProfile(profileKey);
  if (profile.key !== profileKey) throw Error('未知的原生门窗轮廓。');
  next.type = profileKey;
  if (profile.arches && (op.profile || op.archFields || op.archMulti)) {
    const arch = archDefaults(profileKey,node.type===profileKey ? node.arch : undefined);
    arch.params = withProfile(arch.params,profile.params,op.archFields);
    if (op.archMulti) arch.multi = enabledFields(op.archMulti,arch.multi ?? {count:3,column:'rounded'});
    next.arch = arch;
  } else if (op.archFields || op.archMulti) {
    throw Error('此开口轮廓没有拱顶参数。');
  } else if (op.profile) {
    delete next.arch;
  }
  if (op.rect) {
    next.rect = {...rectDefaults,...node.rect,...op.rect};
    const max = next.rect.sizeMode==='percent' ? 1 : 2;
    if (next.rect.size>max) throw Error('倒角尺寸超过当前单位范围。');
  }
  if (op.frame) {
    next.frame = enabledFields(op.frame,node.frame ?? {width:.05,depth:.08});
    if (next.frame?.side==='both') delete next.frame.side;
  }
  if (op.repeat) {
    next.array = enabledFields(op.repeat,node.array ?? {mode:'count',count:8});
    if (next.array) {
      if (next.array.range && next.array.range[0]>=next.array.range[1]) throw Error('门窗排列范围必须递增。');
      if (next.array.mode==='spacing') {
        next.array.spacing ??= 1;
        delete next.array.count;
      } else {
        next.array.count ??= 8;
        delete next.array.spacing;
      }
    }
  }
  if (op.lattice) {
    const selected = latticeStyle(op.lattice.style ?? node.lattice?.style ?? latticeStyles[0].key);
    if (!selected) throw Error('未知的原生格栅预设。');
    const prior = node.lattice?.style===selected.key ? node.lattice : latticeDefaults(selected);
    const {fields:edits,clearing,...patch} = op.lattice;
    next.lattice = enabledFields(patch,prior);
    if (next.lattice) {
      next.lattice.params = withProfile(prior.params,selected.params,edits);
      if (clearing) next.lattice.clearing = enabledFields(clearing,prior.clearing ?? {shape:'circle',width:.45,height:.45});
    }
  }
  return next;
}

function sortedStops(entries,key) {
  const sorted = [...entries].sort((a,b)=>a[key]-b[key]);
  if (sorted.some((p,i)=>i>0 && p[key]-sorted[i-1][key]<epsilon)) throw Error('曲线站点必须各不相同。');
  return sorted;
}

function updateRoof(wall,op,nodes) {
  if (!wall.closed) throw Error('屋顶需要闭合的墙体或房间轮廓。');
  if (op.enabled === false) {
    if (wall.capOnly) throw Error('独立屋顶必须保留屋面。');
    return setCap(wall,undefined);
  }
  const previous = wall.cap ?? defaultRoof;
  const preset = op.preset && roofPresets.find(row=>row.label===op.preset);
  if (op.preset && !preset) throw Error('未知的原生屋顶预设。');
  const cap = {...(preset ? roofFromPreset(preset,previous,roofSpan(wall,nodes)) : previous),...fields(op,roofKeys)};
  if (op.wing) cap.hipEnd = {hipped:1,gabled:0,half:.5,oversail:-.4}[op.wing];
  if (op.profile==='knee') cap.profile='knee';
  if (op.profile==='curve' || op.profile==='knee') delete cap.slopeCurve;
  if (op.slopeCurve) cap.slopeCurve = sortedStops(op.slopeCurve.map(([x,y])=>({x,y})),'x');
  if (op.profile==='custom' && !cap.slopeCurve) cap.slopeCurve = [{x:0,y:0},{x:1,y:1}];
  if (op.gridCell===0) delete cap.gridCell;
  if (op.edgeSize!==undefined && op.edgeSize>maxEdgeSize) throw Error('屋面边缘尺寸超出原生范围。');
  if (op.gableCap!==undefined && op.gableCap>maxGableCap) throw Error('山墙帽宽超出原生范围。');
  if (op.valleyFall!==undefined && valleyFall(op.valleyFall)!==op.valleyFall) throw Error('屋面谷坡超出原生范围。');
  if (op.vaultArch==='plain') delete cap.vaultArch;
  else if (op.vaultArch) {
    if (!vaultStyles.includes(op.vaultArch)) throw Error('未知的原生拱顶样式。');
    cap.vaultArch=op.vaultArch;
    delete cap.vaultPoint;
    if (op.pitch===undefined) cap.pitch=vaultPitch(op.vaultArch);
  }
  if (op.edge==='auto') { delete cap.edge; delete cap.edgeSize; }
  else if (op.edge) cap.edge=op.edge;
  if (op.tiles) {
    cap.tiles = enabledFields(op.tiles,cap.tiles ?? {kind:'barrel'});
    if (cap.tiles && ['vault','groin'].includes(cap.form)) throw Error('原生拱顶没有屋瓦设置。');
    if (op.tiles.trim && cap.tiles) {
      for (const key of ['apex','ridgeEnd','verge']) if (!Object.hasOwn(op.tiles,key)) delete cap.tiles[key];
    }
  }
  return setCap(wall,cap);
}

function curveLinks(curve) {
  return [curve.tube?.section,curve.tube?.sectionEnd,...(curve.loft?.through ?? [])].filter(Boolean);
}

function validateCurveLinks(curve,nodes) {
  const walk = (current,branch) => {
    if (branch.has(current.id)) throw Error('扫掠或放样不能形成循环引用。');
    const next = new Set([...branch,current.id]);
    for (const id of new Set(curveLinks(current))) walk(requireCurve(nodes,id),next);
  };
  walk(curve,new Set());
}

function updateCurve(curve,op,nodes,resolveID) {
  const next = {...curve,...fields(op,['closed','grounded'])};
  if (op.tube) {
    const {clearSection,clearSectionEnd,section,sectionEnd,width,...patch} = op.tube;
    const tube = enabledFields(patch,next.tube ?? {radius:.5});
    if (tube) {
      if (clearSection) delete tube.section;
      else if (section) tube.section = requireCurve(nodes,resolveID(section)).id;
      if (clearSectionEnd) delete tube.sectionEnd;
      else if (sectionEnd) tube.sectionEnd = requireCurve(nodes,resolveID(sectionEnd)).id;
      if (width) tube.width = sortedStops(width.map(([x,y])=>({x,y})),'x');
      if (op.tube.stations) {
        tube.stations = sortedStops(op.tube.stations.map(station=>{
          const section=station.section;
          const required=stationFields[section.kind];
          if (required.some(key=>section[key]===undefined)) throw Error('扫掠截面缺少尺寸参数。');
          return {t:station.t,section:normalizeStation({kind:section.kind,...fields(section,required)})};
        }),'t');
      }
      for (const key of ['twist','aspect']) if (op.tube[key]) tube[key] = sortedStops(tube[key],'t');
      for (const key of ['capStart','capEnd']) if (tube[key]==='open') delete tube[key];
      if (tube.crease && tube.crease.ridge<=tube.crease.keel) throw Error('脊线必须高于龙骨。');
    }
    next.tube = next.closed && tube ? closeTube(tube) : tube;
  }
  if (op.revolve) next.revolve = enabledFields(op.revolve,next.revolve ?? {});
  if (op.road) next.road = enabledFields(op.road,next.road ?? {
    kind:op.road.kind ?? 'path',width:roadWidths[op.road.kind ?? 'path'],
  });
  if (op.loft) {
    const loft = enabledFields(op.loft,next.loft);
    if (loft) {
      if (!loft.through?.length) throw Error('至少选择一个放样截面。');
      loft.through = loft.through.map(value=>{
        const to = requireCurve(nodes,resolveID(value));
        if (to.closed !== next.closed) throw Error('放样截面必须同为开放或闭合曲线。');
        return to.id;
      });
      if (new Set(loft.through).size !== loft.through.length) throw Error('放样截面不能重复。');
    }
    next.loft = loft;
    if (loft) delete next.revolve;
  }
  validateCurveLinks(next,nodes);
  return next;
}

function createConstruction(op,nodes,replace,resolveID) {
  const parent = requireModelGroup(nodes,resolveID(op.parentID));
  const position = op.position ?? worldTransform(parent,nodes).position;
  const room = op.action==='addRoom';
  validateOutline(op.points,{closed:room || op.closed,plan:room});
  const created = room ? makeRoom(undefined,position,{plan:op.points,height:op.height}) : makeCurve(undefined,position,op.points);
  const previous = room ? created.wall : created.curve;
  const name = op.name?.trim() ?? previous.name;
  let root = {...previous,name};
  if (room) {
    root.grounded = false;
    if (op.thickness !== undefined) root.thickness = wallThickness(op.thickness);
    if (op.floor === false) root = setSlab(root,'floor',undefined);
    if (op.ceiling === false) root = setSlab(root,'ceiling',undefined);
    if (op.roof === false) root = setCap(root,undefined);
  } else {
    root = updateCurve(root,op,nodes,resolveID);
  }
  replace(reparentKeepingWorld(root,parent,nodes));
  for (const point of created.points) {
    replace({...point,name:name+point.name.slice(previous.name.length)});
  }
  return root.id;
}

function checkPointHost(node,nodes) {
  if ((node.kind!=='wall' && !plainCurve(node))) throw Error('此控制点请用相机运镜专用操作修改。');
  assertEditable(node,nodes);
}

function applyPoint(op,context) {
  const {nodes,replace,resolveID,insertBefore,remove} = context;
  if (op.action==='addCurvePoint') {
    const curve = requireNode(nodes,resolveID(op.curveID));
    checkPointHost(curve,nodes);
    const existing = outline(curve,nodes);
    const after = op.afterID ? existing.findIndex(node=>node.id===resolveID(op.afterID)) : existing.length-1;
    if (op.afterID && after===-1) throw Error('插入位置必须是该轮廓的控制点。');
    const point = {...makePoint(curve,op.position,existing.length+1,curve.kind==='wall' ? 'both' : 'smooth'),
      ...fields(op,pointKeys)};
    // The native spline follows the archive order, which also determines
    // which edge hosts each absolute door/window station.
    const before = existing[after+1];
    let staged = [...nodes];
    if (before) staged.splice(nodes.findIndex(n=>n.id===before.id),0,point);
    else staged.push(point);
    validateFullOutline(curve,staged);
    if (before) {
      if (!insertBefore) throw Error('工作区不支持保序插点。');
      insertBefore(point,before.id);
    } else replace(point);
    return point.id;
  }
  const point = requireNode(nodes,resolveID(op.id),'curvePoint');
  const curve = requireNode(nodes,point.parentId);
  checkPointHost(curve,nodes);
  assertEditable(point,nodes);
  if (op.action==='removeCurvePoint') {
    if (nodes.some(node=>node.parentId===point.id)) throw Error('请先处理附在此控制点的分支。');
    validateFullOutline(curve,nodes.filter(node=>node.id!==point.id));
    if (!remove) throw Error('工作区不支持移除控制点。');
    remove(point.id);
    return;
  }
  const next = {...point,...fields(op,pointKeys)};
  validateFullOutline(curve,nodes.map(n=>n.id===point.id ? next : n));
  replace(next);
}

export function applyConstruction(op,context) {
  const {nodes,replace,resolveID} = context;
  if (op.action==='addRoom' || op.action==='addCurve') return createConstruction(op,nodes,replace,resolveID);
  if (['addCurvePoint','setCurvePoint','removeCurvePoint'].includes(op.action)) return applyPoint(op,context);
  const id = resolveID(op.id);
  const node = requireNode(nodes,id);
  assertEditable(node,nodes);
  if (op.action==='setOpeningParameters') {
    if (node.kind!=='window') throw Error('请选择墙体开口。');
    const wall = requireWall(nodes,node.parentId);
    const next = updateOpening(node,op);
    if (op.depth!==undefined && insetDepth(op.depth,wall)!==op.depth) throw Error('凹槽深度超出墙厚范围。');
    validateOpening(next,wall,nodes);
    replace(next);
    return;
  }
  if (op.action==='setCurveParameters') {
    requireCurve(nodes,id);
    const next = updateCurve(node,op,nodes,resolveID);
    validateFullOutline(next,nodes);
    if (op.closed !== undefined && op.closed !== node.closed &&
        nodes.some(other=>other.loft?.through.includes(id) && other.closed!==next.closed)) {
      throw Error('先解除或更新依赖这个截面的放样。');
    }
    replace(next);
    return;
  }
  requireWall(nodes,id,true);
  if (op.action==='setWallParameters') {
    if (node.capOnly) throw Error('独立屋顶请用 setRoofParameters。');
    const next = {...node,...fields(op,wallKeys)};
    if (op.height !== undefined || op.heightMode !== undefined) {
      if (wallHeight(next.height,next.heightMode)!==next.height) throw Error('墙体高度不符合当前高度模式。');
    }
    if (op.thickness !== undefined && wallThickness(next.thickness)!==next.thickness) throw Error('墙厚超出原生范围。');
    if (!next.closed && (next.floor || next.ceiling || next.cap)) throw Error('先关闭楼板、顶板和屋顶。');
    if (op.heightStops) next.heightStops = sortedStops(op.heightStops,'t');
    validateFullOutline(next,nodes);
    replace(next);
  } else if (op.action==='setRoofParameters') {
    replace(updateRoof(node,op,nodes));
  } else if (op.action==='setSlab') {
    if (!node.closed || node.capOnly && op.slab==='floor') throw Error('该轮廓不支持此楼板。');
    replace(setSlab(node,op.slab,op.enabled===false ? undefined :
      {thickness:op.thickness ?? node[op.slab]?.thickness ?? defaultSlabThickness}));
  } else if (op.action==='setWallTrim') {
    if (!node.closed || node.capOnly) throw Error('踢脚线和顶角线需要闭合房间。');
    const prior = node[op.slab==='floor' ? 'floorTrim' : 'ceilingTrim'];
    replace(setTrim(node,op.slab,{kind:'molding',height:.1,projection:.02,...prior,
      ...fields(op,['kind','height','projection','rounded'])}));
  } else if (op.action==='setWallParapet') {
    if (node.capOnly) throw Error('独立屋顶没有墙顶护栏。');
    if (op.style && !parapetStyles.includes(op.style)) throw Error('未知的护墙类型。');
    const style = op.style ?? node.parapet?.style ?? 'square';
    replace({...node,parapet:op.enabled===false ? undefined :
      {...parapetDefaults(node.parapet,style),...fields(op,parapetKeys)}});
  } else {
    throw Error('未知建筑操作。');
  }
}

export function describeConstruction(node,nodes) {
  let construction;
  if (node.kind==='wall') {
    const type = node.capOnly ? 'roof' : node.closed ? 'room' : 'wall';
    construction = {type,parameters:{...fields(node,wallKeys),...fields(node,['cap','parapet','floor','ceiling','floorTrim','ceilingTrim'])},
      pointIDs:outline(node,nodes).map(p=>p.id),openingIDs:openings(node,nodes).map(p=>p.id)};
  } else if (plainCurve(node)) {
    construction = {type:'curve',parameters:fields(node,['closed','grounded','road','tube','revolve','loft']),
      pointIDs:outline(node,nodes).map(p=>p.id)};
  } else if (node.kind==='window') {
    construction = {type:node.door ? 'door' : 'window',parameters:{type:node.type,...fields(node,openingKeys),
      ...fields(node,['arch','rect','lattice','frame','array'])},hostID:node.parentId};
  } else if (node.kind==='curvePoint') {
    const host = index(nodes,node.parentId);
    if (host && (host.kind==='wall' || plainCurve(host))) {
      construction = {type:'controlPoint',parameters:fields(node,pointKeys),hostID:node.parentId};
    }
  }
  return construction ? {construction} : {};
}

const describeCatalogFields = list => list.map(def=>({key:def.key,label:def.label,fields:def.params.map(
  ({key,label,min,max,initial,choices,unit})=>({key,label,min,max,initial,choices,unit}),
)}));
export const constructionCatalog = {
  roofPresets:roofPresets.map(preset=>preset.label),
  openingProfiles:describeCatalogFields(openingProfiles),
  latticeStyles:describeCatalogFields(latticeStyles),
  parapetStyles,
};
