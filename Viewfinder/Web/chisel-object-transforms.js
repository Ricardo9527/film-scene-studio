import {Euler,MathUtils,Matrix4,Vector3} from './vendor/three.module.js';

const xyz = vector => ({x:vector.x,y:vector.y,z:vector.z});
const radians = n => MathUtils.degToRad(n%360);
const degrees = n => {
  const angle = MathUtils.radToDeg(n);
  return Math.abs(angle) < 1e-12 ? 0 : angle;
};

export function applyChiselTransform(group,block) {
  const {position,rotation,scale = {x:1,y:1,z:1},shear} = block;
  group.position.set(position.x,position.y,position.z);
  group.rotation.set(radians(rotation.x),radians(rotation.y),radians(rotation.z),'XYZ');
  group.scale.set(scale.x,scale.y,scale.z);
  group.matrixAutoUpdate = !shear || (!shear.x && !shear.y && !shear.z);
  group.updateMatrix();
  if (!group.matrixAutoUpdate) {
    const h = new Matrix4().set(1,shear.x,shear.y,0, 0,1,shear.z,0, 0,0,1,0, 0,0,0,1);
    group.matrix.multiply(h);
  }
  group.visible = !block.hidden;
}

export function decomposeChiselTransform(matrix) {
  const a = new Vector3().setFromMatrixColumn(matrix,0);
  const b = new Vector3().setFromMatrixColumn(matrix,1);
  const c = new Vector3().setFromMatrixColumn(matrix,2);
  const x = a.clone().normalize();
  const z = new Vector3().crossVectors(x,b).normalize();
  const y = new Vector3().crossVectors(z,x);
  const scale = {x:a.length(),y:y.dot(b),z:z.dot(c)};
  if (!Object.values(scale).every(n => Number.isFinite(n) && n > 0)) {
    throw new Error('变换超出三维视口的数值范围');
  }
  const shear = {x:x.dot(b)/scale.x,y:x.dot(c)/scale.x,z:y.dot(c)/scale.y};
  for (const key of ['x','y','z']) if (Math.abs(shear[key]) < 1e-12) shear[key] = 0;
  const transverse = Math.hypot(z.y,z.z);
  const euler = new Euler(
    transverse > 1e-12 ? Math.atan2(-z.y,z.z) : Math.atan2(y.z,y.y),
    Math.atan2(z.x,transverse),
    transverse > 1e-12 ? Math.atan2(-y.x,x.x) : 0
  );
  return {
    position:xyz(new Vector3().setFromMatrixPosition(matrix)),
    rotation:{x:degrees(euler.x),y:degrees(euler.y),z:degrees(euler.z)},
    scale,shear
  };
}

export function syncChiselHierarchy(world,records) {
  // Detach changed relationships first. This allows changing both ends of
  // a hierarchy in the same batch without temporarily creating a cycle.
  for (const record of records.values()) {
    const parent = records.get(record.block.parentID)?.group ?? world;
    if (record.group.parent !== parent) record.group.removeFromParent();
  }
  for (const record of records.values()) {
    const parent = records.get(record.block.parentID)?.group ?? world;
    if (record.group.parent !== parent) parent.add(record.group);
  }
  world.updateMatrixWorld(true);
}

export function effectivelyVisible(group) {
  for (let current = group;current;current = current.parent) if (!current.visible) return false;
  return true;
}
