import {lensSpecs} from './lens-schema.mjs';
import {shapeSpecs} from './native-shape-schema.mjs';
import {constructionSpecs} from './construction-schema.mjs';
import {modelingSpecs} from './modeling-schema.mjs';
import {blockoutSpecs} from './blockout-schema.mjs';

const object = (properties, required = []) => ({type: 'object', properties, required, additionalProperties: false});
const array = (items, minItems, maxItems) => ({type: 'array', items, minItems, maxItems});
const number = (minimum, maximum) => ({type: 'number', minimum, maximum});
const integer = (minimum, maximum) => ({type: 'integer', minimum, maximum});
const oneOf = (...values) => ({type: typeof values[0] === 'number' ? 'integer' : 'string', enum: values});
const string = {type: 'string', minLength: 1, maxLength: 160};
const bool = {type: 'boolean'};
const position = array(number(-100000, 100000), 3, 3);
const rotation = array(number(-360, 360), 3, 3);
const size = array(number(0.01, 100000), 3, 3);
const scale = array(number(0.0001, 10000), 3, 3);
const fov = number(5, 160);
const roll = number(-180, 180);
const frame = integer(0, 1680);
const frames = integer(2, 1681);
const fps = oneOf(8, 12, 24, 30, 60);
const ease = oneOf('smooth', 'linear', 'hold', 'easeIn', 'easeOut', 'easeInOut', 'spring');
const preset = oneOf('easeInOut', 'easeIn', 'easeOut', 'linear', 'hold', 'spring');
const tangent = number(-100000, 100000);
const param = oneOf('path.progress', 'lookAt.progress', 'lookAt.x', 'lookAt.y', 'lookAt.z',
  'camera.fov', 'camera.roll', 'camera.smoothing');
const waypoint = object({frame, position, target: position, fov, roll, ease}, ['frame', 'position']);
const transform = {name: string, position, rotation, scale, hidden: bool};
const camera = {name: string, position, target: position, fov, roll};
const source = {type:'string', minLength:1, description:'Local Forma-Pipe in metres, Z-up. Named parts are exported together. No external file references.'};
const parameters = {type:'object', properties:{}, required:[], additionalProperties:{type:'number'},
  description:'Named finite scalars. Declared before the source. Updating only parameters patches the existing values.'};
export const extendedSpecs = {...lensSpecs,...shapeSpecs,...constructionSpecs,...modelingSpecs,...blockoutSpecs};
const specs = {
  ...extendedSpecs,
  createProcedural: object({ref:string, parentID:string, ...transform, source, parameters}, ['source','position','parentID']),
  updateProcedural: object({id:string, source, parameters, convertPrimitive:bool,
    allowPartRemoval:bool}, ['id']),
  setLocked: object({id:string, locked:bool}, ['id','locked']),
  setReference: object({id:string, cameraID:string, iterationID:string, semanticType:string, note:string}, ['id','cameraID','iterationID']),
  clearReference: object({id:string}, ['id']),
  removeObject: object({id:string, confirmDelete:oneOf(true)}, ['id','confirmDelete']),
  undo: object({}, []),
  redo: object({}, []),
  addPrimitive: object({ref: string, parentID:string, shape: oneOf('box', 'capsule', 'cylinder', 'dome', 'spheroid', 'torus'),
    ...transform, size}, ['shape', 'position','parentID']),
  updateNode: object({id: string, ...transform, size}, ['id']),
  addCamera: object({ref: string, ...camera}, ['position', 'target']),
  updateCamera: object({id: string, ...camera}, ['id']),
  addPath: object({ref: string, name: string, fps, frames, target: position, fov, roll, ease,
    waypoints: array(waypoint, 2, 1681)}, ['frames', 'target', 'waypoints']),
  updatePath: object({id: string, name: string, fps, frames, target: position}, ['id']),
  movePathPoint: object({id: string, pointID: string, position}, ['id', 'pointID', 'position']),
  setPathTrack: object({id: string, param, mode: oneOf('preset', 'custom'), preset}, ['id', 'param']),
  setPathKey: object({id: string, param, frame, value: number(-100000, 100000), ease, tangent, autoTangent: bool},
    ['id', 'param', 'frame']),
  removePathKey: object({id: string, param, frame}, ['id', 'param', 'frame']),
};
export const chiselEdits = array({oneOf: Object.entries(specs).map(([action, spec]) =>
  object({action: oneOf(action), ...spec.properties}, ['action', ...spec.required]))}, 1, 64);
export const chiselActions = Object.keys(specs);
export const chiselPreview = object({action: oneOf('seek', 'play', 'pause'), pathID: string, frame, capture: bool},
  ['action', 'pathID']);

export function checkChiselValue(schema, value, key) {
  const invalid = () => { throw new Error('Invalid ' + key); };
  if (schema.anyOf) {
    for (const candidate of schema.anyOf) {
      try { checkChiselValue(candidate,value,key); return; } catch { /* next allowed type */ }
    }
    invalid();
  } else if (schema.type === 'object') {
    if (!value || typeof value !== 'object' || Array.isArray(value)) invalid();
    for (const name of schema.required) {
      if (!Object.hasOwn(value, name)) throw new Error('Missing ' + key + '.' + name);
    }
    for (const [name, item] of Object.entries(value)) {
      if (schema === parameters) {
        if (!/^[A-Za-z_][A-Za-z0-9_]*$/.test(name) || !Number.isFinite(item)) invalid();
        continue;
      }
      if (!Object.hasOwn(schema.properties, name)) {
        if (schema.additionalProperties && typeof schema.additionalProperties==='object' &&
            /^[A-Za-z_][A-Za-z_0-9]*$/.test(name) && !['__proto__','constructor','prototype'].includes(name)) {
          checkChiselValue(schema.additionalProperties,item,key+'.'+name);
          continue;
        }
        throw new Error('Unknown argument ' + key + '.' + name);
      }
      checkChiselValue(schema.properties[name], item, key + '.' + name);
    }
  } else if (schema.type === 'array') {
    if (!Array.isArray(value) || value.length < schema.minItems || value.length > schema.maxItems) invalid();
    for (const [index, item] of value.entries()) checkChiselValue(schema.items, item, key + '[' + index + ']');
  } else if (schema.oneOf) {
    const spec = schema.oneOf.find(item => item.properties.action.enum.includes(value?.action));
    if (!spec) throw new Error('Unknown Chisel operation ' + String(value?.action ?? ''));
    checkChiselValue(spec, value, key);
  } else if (schema.enum) {
    if (!schema.enum.includes(value)) invalid();
  } else if (schema.type === 'number' || schema.type === 'integer') {
    if (!Number.isFinite(value) || value < schema.minimum || value > schema.maximum ||
      (schema.type === 'integer' && !Number.isSafeInteger(value))) invalid();
  } else if (typeof value !== schema.type ||
    (schema.type === 'string' && (value.length < schema.minLength || value.length > schema.maxLength || !value.trim()))) {
    invalid();
  }
}

export function checkChiselEdits(operations) {
  checkChiselValue(chiselEdits, operations, 'operations');
  for (const op of operations) {
    if (op.action === 'updateProcedural' && !op.source && !Object.keys(op.parameters ?? {}).length) {
      throw new Error('请提供要更新的 Forma 参数或建模源。');
    }
    if (op.action === 'removeObject' && operations.length !== 1) {
      throw new Error('请单独提交删除操作。');
    }
    if (op.action === 'setPathTrack' && (!op.mode && !op.preset || op.mode === 'custom' && op.preset)) {
      throw new Error('请指定轨道模式，或为预设模式指定曲线。');
    }
    if (op.action === 'setPathKey' && op.tangent !== undefined && op.autoTangent) {
      throw new Error('tangent 与 autoTangent 只能设置其中一个。');
    }
  }
  if (operations.length > 1 && operations.some(item => item.action === 'undo' || item.action === 'redo')) {
    throw new Error('请单独提交撤销或重做。');
  }
}

export function checkChiselPreview(args) {
  checkChiselValue(chiselPreview, args, 'preview');
  if (args.action === 'seek' && args.frame === undefined) throw new Error('seek 需要 frame。');
  if (args.action === 'pause' && args.frame !== undefined) throw new Error('pause 使用当前帧。');
  if (args.action !== 'seek' && args.capture) throw new Error('请在 seek 时截图。');
}
