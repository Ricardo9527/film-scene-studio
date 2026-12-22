import {requireModelGroup,requireGroupedModel,validateGroupName} from './agent-groups.mjs';
import {s as Three} from './three.module--siJ5jIJ.js';
import {J as fromWorld, nt as worldMatrix, q as reparentTransform, rt as worldTransform} from './scene-node-Dbbxq1Ut.js';
import {Fs as makeGroup} from './semantic-class-C55zVBzP.js';
import {Go as makeOpening, ro as makeWall, to as makeRoof, ur as wallProfile} from './scene-camera-iHP7Wznx.js';

const {Euler, Matrix4, Quaternion, Vector3} = Three;
const radians = degrees => degrees * Math.PI / 180;
const roleIsPath = node => node.role === 'flythroughPath' || node.role === 'lookAtPath';
const epsilon = 1e-6;
const direction = {left: [-1, 0, 0], right: [1, 0, 0], front: [0, 0, -1], behind: [0, 0, 1]};
const asVector = values => new Vector3(...values);

function ancestors(node, byID) {
  const chain = new Set();
  for (let entry = node; entry; entry = byID.get(entry.parentId)) {
    if (chain.has(entry)) throw new Error('场景层级存在循环。');
    chain.add(entry);
  }
  return chain;
}

function requireUnlocked(node, byID) {
  for (const ancestor of ancestors(node, byID)) {
    if (ancestor.locked) throw new Error('节点或其父级已锁定。');
  }
}

function descendantsOf(root, byParent) {
  const result = [root];
  const visited = new Set();
  for (const node of result) {
    if (visited.has(node.id)) throw new Error('场景层级存在循环。');
    visited.add(node.id);
    for (const child of byParent.get(node.id) ?? []) result.push(child);
  }
  return result;
}

function requireMovable(node, byID, byParent) {
  if (roleIsPath(node) || ['window', 'curvePoint', 'lookAtTarget', 'camera', 'bone'].includes(node.kind)) {
    throw new Error('请使用该节点专用的编辑操作。');
  }
  requireUnlocked(node, byID);
  if (descendantsOf(node, byParent).some(child => child.locked)) throw new Error('节点含已锁定的子项。');
}

function requireGroup(node, byID) {
  if (!node) return;
  if (node.kind !== 'group' || node.importSource !== undefined) throw new Error('目标父级必须是普通布景组。');
  requireUnlocked(node, byID);
}

function requireIndependentSelection(selection, byID) {
  const chosen = new Set(selection);
  if (chosen.size !== selection.length) throw new Error('操作中包含重复节点。');
  for (const node of selection) {
    for (const ancestor of ancestors(node, byID)) {
      if (ancestor !== node && chosen.has(ancestor)) throw new Error('请仅选择父级或其子项。');
    }
  }
}

function localPosition(position, parent, nodes) {
  if (parent) {
    const determinant = worldMatrix(parent, nodes).determinant();
    if (!Number.isFinite(determinant) || determinant === 0) throw new Error('父级变换不可逆。');
  }
  const local = fromWorld(position, parent?.id, nodes);
  if (!local.every(Number.isFinite)) throw new Error('无法换算对象位置。');
  return local;
}

function verifyDecomposition(expected, position, quaternion, scale) {
  const actual = new Matrix4().compose(asVector(position), quaternion, asVector(scale));
  if (actual.elements.some((value, index) => !Number.isFinite(value) ||
      Math.abs(value - expected.elements[index]) > epsilon * Math.max(1, Math.abs(expected.elements[index])))) {
    throw new Error('该操作会使变换产生剪切。请先调整父级缩放或旋转。');
  }
}

export function reparentKeepingWorld(node, parent, nodes, byID = new Map(nodes.map(n=>[n.id,n]))) {
  if (node.parentId === parent?.id) return node;
  if (parent && ancestors(parent, byID).has(node)) throw new Error('不能把节点移到自身或后代下面。');
  // Reject transforms that require a shear, because Chisel nodes store only local TRS.
  if (parent) localPosition([0, 0, 0], parent, nodes);
  const next = reparentTransform(node, parent?.id, nodes);
  const current = worldMatrix(node, nodes);
  const expected = parent ? worldMatrix(parent, nodes).invert().multiply(current) : current;
  verifyDecomposition(expected, next.position, new Quaternion().setFromEuler(new Euler(...next.rotation)), next.scale);
  return {...node, ...next, parentId: parent?.id};
}

function yawTowards(direction) {
  if (Math.hypot(direction.x, direction.z) < epsilon) throw new Error('缺少可用的水平朝向。');
  return new Quaternion().setFromAxisAngle(new Vector3(0, 1, 0), Math.atan2(-direction.x, -direction.z));
}

function atWorldPose(node, position, orientation, nodes, byID) {
  const parent = byID.get(node.parentId);
  const local = localPosition(position, parent, nodes);
  if (!orientation) return {...node, position: local};

  const {scale} = worldTransform(node, nodes);
  const desired = new Matrix4().compose(asVector(position), orientation, asVector(scale));
  const relative = parent ? worldMatrix(parent, nodes).invert().multiply(desired) : desired;
  const translation = new Vector3(), rotation = new Quaternion(), relativeScale = new Vector3();
  relative.decompose(translation, rotation, relativeScale);
  verifyDecomposition(relative, local, rotation, relativeScale.toArray());
  const angles = new Euler().setFromQuaternion(rotation);
  return {...node, position: local, rotation: angles.toArray().slice(0, 3), scale: relativeScale.toArray()};
}

function nameNode(node, name) {
  return name === undefined ? node : {...node, name: name.trim()};
}

function groupNodes(op, selection, parent, nodes, byID, byParent, replace) {
  requireIndependentSelection(selection, byID);
  for (const node of selection) requireMovable(node, byID, byParent);
  requireGroup(parent, byID);
  if (parent && selection.some(node => ancestors(parent, byID).has(node))) {
    throw new Error('不能在所选节点内部创建包含该节点的组。');
  }
  const pivot = new Vector3();
  for (const node of selection) pivot.add(asVector(worldTransform(node, nodes).position));
  const position = localPosition(pivot.divideScalar(selection.length).toArray(), parent, nodes);
  const group = {...makeGroup(validateGroupName(op.name), parent?.id), position};
  const nextNodes = [...nodes, group];
  const reparented = selection.map(node => reparentKeepingWorld(node, group, nextNodes, byID));
  replace(group);
  reparented.forEach(replace);
  return group.id;
}

function duplicateNode(op, root, parent, nodes, byID, byParent, replace) {
  requireMovable(root, byID, byParent);
  const subtree = descendantsOf(root, byParent);
  const supported = new Set([undefined, 'mesh', 'shape', 'wall', 'curve', 'curvePoint', 'window', 'group']);
  if (subtree.some(node => !supported.has(node.kind) || roleIsPath(node) || node.loft || node.importSource !== undefined || node.rigId !== undefined || node.sourceId !== undefined)) {
    throw new Error('该对象含路径、实例、重建关联或骨骼。请使用该对象的复制功能。');
  }
  const newIDs = new Map(subtree.map(node => [node.id, crypto.randomUUID()]));
  if (parent) requireModelGroup(byID,parent.id);
  else requireGroupedModel(byID,root);
  const target = parent ?? byID.get(root.parentId);
  const placed = reparentKeepingWorld(root,target,nodes,byID);
  const shift = op.position && localPosition(op.position,target,nodes);
  for (const node of subtree) {
    // Embedded model bytes are immutable. Copy only authored state and allocate a new node ID.
    const {file, ...authored} = node === root ? placed : node;
    const copy = {...structuredClone(authored), ...file === undefined ? {} : {file}, id: newIDs.get(node.id),
      parentId: newIDs.get(authored.parentId) ?? authored.parentId};
    if (node === root) {
      copy.name = op.name?.trim() ?? node.name + ' 副本';
      if (shift) copy.position = shift;
    }
    replace(copy);
  }
  return newIDs.get(root.id);
}

function placeRelative(op, node, target, nodes, byID, byParent, replace) {
  requireMovable(node, byID, byParent);
  if (ancestors(target, byID).has(node)) throw new Error('定位参照不能是该节点本身或其子项。');
  const targetTransform = worldTransform(target, nodes);
  const attitude = new Quaternion().setFromEuler(new Euler(...targetTransform.rotation));
  const offset = asVector(direction[op.relation]).multiplyScalar(op.distance).add(asVector(op.offset ?? [0, 0, 0]));
  if (op.reference === 'target') offset.applyQuaternion(attitude);
  const point = asVector(targetTransform.position).add(offset);
  const orientation = op.orient === 'target' ? yawTowards(offset.negate()) : op.orient === 'same_direction' ? attitude : null;
  replace(atWorldPose(node, point.toArray(), orientation, nodes, byID));
}

function arrange(op, selection, nodes, byID, byParent, replace) {
  requireIndependentSelection(selection, byID);
  for (const node of selection) requireMovable(node, byID, byParent);
  const radial = op.layout === 'circle' || op.layout === 'arc';
  if (radial ? !op.radius : !op.spacing) throw new Error(radial ? '圆形与弧形排列需要 radius。' : '直线与网格排列需要 spacing。');
  const yaw = radians(op.heading ?? 0);
  const span = radians(op.arcDegrees ?? 180);
  const center = asVector(op.center);
  const columns = Math.min(op.columns ?? Math.ceil(Math.sqrt(selection.length)), selection.length);
  const rows = Math.ceil(selection.length / columns);
  const axis = new Vector3(0, 1, 0);
  const fullCircle = op.layout === 'circle' || op.layout === 'arc' && op.arcDegrees === 360;
  const staged = selection.map((node, index) => {
    let offset;
    if (radial) {
      const angle = fullCircle ? 2 * Math.PI * index / selection.length : span * (index / (selection.length - 1) - 0.5);
      offset = new Vector3(-Math.sin(angle) * op.radius, 0, -Math.cos(angle) * op.radius);
    } else if (op.layout === 'line') {
      offset = new Vector3((index - (selection.length - 1) / 2) * op.spacing, 0, 0);
    } else {
      const row = Math.floor(index / columns);
      offset = new Vector3((index % columns - (columns - 1) / 2) * op.spacing, 0, (row - (rows - 1) / 2) * op.spacing);
    }
    offset.applyAxisAngle(axis, yaw);
    let orientation = null;
    if (op.facing && op.facing !== 'none' && offset.lengthSq() > epsilon * epsilon) {
      orientation = yawTowards(offset.clone().multiplyScalar(op.facing === 'center' ? -1 : 1));
    }
    return atWorldPose(node, center.clone().add(offset).toArray(), orientation, nodes, byID);
  });
  staged.forEach(replace);
}

function validatePlan(points, closed) {
  if (points.length < (closed ? 3 : 2) || points.some(point => Math.abs(point[1]) > epsilon)) {
    throw new Error('轮廓需位于物体的局部 XZ 平面。墙至少两点，闭合轮廓至少三点。');
  }
  const seen = new Set(points.map(([x, , z]) => JSON.stringify([x, z])));
  if (seen.size !== points.length) throw new Error('轮廓点不能重复，闭合轮廓请省略末尾重复起点。');
  if (closed) {
    const base = asVector(points[0]);
    const area = points.reduce((sum, point, index) => {
      const a = asVector(point).sub(base), b = asVector(points[(index + 1) % points.length]).sub(base);
      return sum + a.z * b.x - a.x * b.z;
    }, 0);
    if (Math.abs(area) < epsilon) throw new Error('闭合轮廓没有有效面积。');
  }
}

function addWallOrRoof(op, parent, nodes, byID, replace) {
  const roof = op.action === 'addRoof';
  const closed = roof || op.closed === true;
  requireModelGroup(byID,parent?.id);
  validatePlan(op.points, closed);
  const origin = op.position ?? worldTransform(parent,nodes).position;
  const plan = op.points.map(([x, , z]) => [x, 0, z]);
  const {wall, points} = roof ? makeRoof(undefined, origin, {plan}) : makeWall(undefined, origin, plan);
  const dimensions = roof
    ? {cap: {...wall.cap, pitch: op.pitch ?? wall.cap.pitch, overhangEave: op.overhang ?? wall.cap.overhangEave,
        thickness: op.thickness ?? wall.cap.thickness, ridgeAngle: op.ridgeAngle ?? wall.cap.ridgeAngle}}
    : {height: op.height ?? wall.height, thickness: op.thickness ?? wall.thickness};
  const result = nameNode({...wall, ...dimensions, closed, grounded: false}, op.name);
  replace(reparentKeepingWorld(result,parent,nodes,byID));
  points.forEach(node => replace({...node, name: result.name + node.name.slice(wall.name.length)}));
  return result.id;
}

function addOpening(op, wall, nodes, byID, replace) {
  if (wall.kind !== 'wall' || wall.capOnly) throw new Error('门窗必须附在墙体或房间上。');
  requireUnlocked(wall, byID);
  const width = op.width ?? (op.door ? 0.9 : 1);
  const height = op.height ?? (op.door ? 2.1 : 1.2);
  const sill = op.sill ?? (op.door ? 0 : 0.9);
  const profile = wallProfile(wall, nodes);
  if (!profile || op.station - width / 2 < -epsilon || op.station + width / 2 > profile.length + epsilon) {
    throw new Error('开口超出墙体长度。');
  }
  if (!Number.isFinite(wall.height) || sill + height > wall.height + epsilon) throw new Error('开口超出墙体高度。');
  const draft = makeOpening(wall, {along: op.station, height: 2});
  const node = {...draft, name: op.name?.trim() ?? (op.door ? 'Door' : 'Window'),
    width, height, sill, absolute: true, door: op.door === true};
  replace(node);
  return node.id;
}

export function applyBlockout(op, {nodes, replace, resolveID}) {
  const byID = new Map(), byParent = new Map();
  for (const node of nodes) {
    byID.set(node.id, node);
    if (!byParent.has(node.parentId)) byParent.set(node.parentId, []);
    byParent.get(node.parentId).push(node);
  }
  const requireNode = id => {
    const node = byID.get(resolveID(id));
    if (!node) throw new Error('未找到 Chisel 节点。');
    return node;
  };
  const parent = op.parentID ? requireNode(op.parentID) : undefined;
  switch (op.action) {
    case 'createGroup': {
      if (parent) requireModelGroup(byID,parent.id);
      const group = makeGroup(validateGroupName(op.name),parent?.id);
      if (op.position) group.position = localPosition(op.position,parent,nodes);
      replace(group);
      return group.id;
    }
    case 'groupNodes': {
      const selection = op.ids.map(requireNode);
      const sharedParent = selection.every(node => node.parentId === selection[0].parentId) && byID.get(selection[0].parentId);
      return groupNodes(op, selection, parent ?? (sharedParent || undefined), nodes, byID, byParent, replace);
    }
    case 'reparentNode': {
      const node = requireNode(op.id);
      requireMovable(node, byID, byParent);
      requireGroup(parent, byID);
      replace(reparentKeepingWorld(node, parent, nodes, byID));
      return;
    }
    case 'duplicateNode':
      return duplicateNode(op, requireNode(op.id), parent, nodes, byID, byParent, replace);
    case 'placeRelative':
      return placeRelative(op, requireNode(op.id), requireNode(op.targetID), nodes, byID, byParent, replace);
    case 'arrange':
      return arrange(op, op.ids.map(requireNode), nodes, byID, byParent, replace);
    case 'addWall':
    case 'addRoof':
      return addWallOrRoof(op, parent, nodes, byID, replace);
    case 'addOpening':
      return addOpening(op, requireNode(op.wallID), nodes, byID, replace);
    default:
      throw new Error('未知布景操作 ' + op.action);
  }
}
