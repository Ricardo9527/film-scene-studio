import {s as THREE} from './three.module--siJ5jIJ.js';
import {recipe, parseExport, packRecipe, engineVersion} from './forma-archive.mjs';

function sourceWithParameters(model) {
  // Standalone scene documents operate in metres. Ignore quoted text and Pipe comments when
  // checking unit declarations. A second unit setting inside a recipe would change its scale.
  const tokens = model.source.match(/"(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*'|\/\/[^\n]*|\#[^\n]*|[A-Za-z_][A-Za-z_0-9]*|[^\s]/g) ?? [];
  const code = tokens.filter(t => !t.startsWith('//') && !t.startsWith('#'));
  for (let i = 0; i < code.length; ++i) {
    if (code[i] === 'units' && code[i+1] === '(' && (!['"m"', "'m'"].includes(code[i+2]) || code[i+3] !== ')')) {
      throw new Error('Film Scene 的 Forma 建模单位为米，请使用 units("m")。');
    }
  }
  return [...Object.entries(model.parameters).map(([key,value]) => key + ' = ' + value), model.source].join('\n');
}

function geometryInfo(doc, tail) {
  const scene = doc.scenes?.[doc.scene ?? 0];
  const bin = new DataView(tail.buffer, tail.byteOffset + 8, tail.byteLength - 8);
  const bounds = new THREE.Box3(), point = new THREE.Vector3(), parts = new Set(), visited = new Set();
  function walk(index, parent, prefix) {
    const node = doc.nodes?.[index];
    if (!node || visited.has(index) || !node.name) throw new Error('Forma 部件层级或名称无效。');
    visited.add(index);
    const key = prefix + node.name.replaceAll('~','~0').replaceAll('/','~1');
    const local = node.matrix ? new THREE.Matrix4().fromArray(node.matrix) : new THREE.Matrix4().compose(
      new THREE.Vector3(...(node.translation ?? [0,0,0])),
      new THREE.Quaternion(...(node.rotation ?? [0,0,0,1])),
      new THREE.Vector3(...(node.scale ?? [1,1,1])));
    const world = new THREE.Matrix4().multiplyMatrices(parent, local);
    if (node.mesh !== undefined) {
      if (parts.has(key)) throw new Error('Forma 部件键重复：' + key);
      parts.add(key);
      const primitives = doc.meshes[node.mesh].primitives;
      if (!primitives?.length) throw new Error('Forma 部件没有几何：' + key);
      for (const prim of primitives) {
        const a = doc.accessors[prim.attributes.POSITION], b = doc.bufferViews[a.bufferView];
        if ((prim.mode ?? 4) !== 4 || a.componentType !== 5126 || a.type !== 'VEC3' || a.count < 3) {
          throw new Error('Forma 部件缺少三角网格：' + key);
        }
        const stride = b.byteStride ?? 12;
        let offset = (b.byteOffset ?? 0) + (a.byteOffset ?? 0);
        for (let i = 0; i < a.count; ++i, offset += stride) {
          point.set(bin.getFloat32(offset,true),bin.getFloat32(offset+4,true),bin.getFloat32(offset+8,true)).applyMatrix4(world);
          bounds.expandByPoint(point);
        }
      }
    }
    for (const child of node.children ?? []) walk(child, world, key+'/');
  }
  for (const root of scene?.nodes ?? []) walk(root, new THREE.Matrix4(), '');
  const min = bounds.min.toArray(), max = bounds.max.toArray();
  if (bounds.isEmpty() || ![...min,...max].every(Number.isFinite)) throw new Error('Forma 模型为空或坐标无效。');
  return {parts: [...parts].sort(), bounds: {min, max}};
}

// The worker owns the engine. Evaluate in a fresh session so removed parts never survive a rebuild.
export function buildForma(engine, input) {
  const model = recipe(input);
  const session = engine.createSession();
  try {
    const observation = session.eval(sourceWithParameters(model), {unit:'m', strict:true});
    if (!observation.ok) throw new Error(observation.text || 'Forma 建模失败。');
    const {doc, tail} = parseExport(session.exportSceneBytes('glb'));
    const metadata = {schemaVersion:1, engineVersion, unit:'m', ...model, ...geometryInfo(doc, tail)};
    return {bytes:packRecipe(doc,tail,metadata), metadata};
  } finally { session.free(); }
}
