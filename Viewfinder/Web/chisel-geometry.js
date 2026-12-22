import {BufferAttribute, BufferGeometry} from './vendor/three.module.js';
import {loadForma} from './vendor/forma/edge.mjs';
import {parametricGeometry} from './chisel-parametric.js';
import {fetchChiselGeometry} from './chisel-import.js';

// Forma's box export is a single indexed, Y-up mesh with interleaving disabled.
// This reader only accepts that contract. No files or texture URLs are resolved.
function formaGeometry(bytes) {
  const data = new DataView(bytes.buffer,bytes.byteOffset,bytes.byteLength);
  const valid = (condition,subject) => {
    if (!condition) throw new Error('Forma 白模数据有误（' + subject + '）');
  };
  const u32 = offset => data.getUint32(offset,true);
  valid(data.byteLength >= 28 && u32(0) === 0x46546c67 && u32(4) === 2 && u32(8) === data.byteLength,'GLB');
  const binHeader = 20 + u32(12);
  valid(u32(16) === 0x4e4f534a && binHeader + 8 <= data.byteLength,'JSON');
  const document = JSON.parse(new TextDecoder().decode(bytes.subarray(20,binHeader)));
  const binStart = binHeader + 8;
  const binLength = u32(binHeader);
  valid(u32(binHeader + 4) === 0x004e4942 && binStart + binLength === data.byteLength,'BIN');

  const {asset,nodes,meshes,buffers,bufferViews,accessors} = document;
  const scene = document.scenes?.[document.scene];
  const node = nodes?.[scene?.nodes?.[0]];
  const primitives = meshes?.[node?.mesh]?.primitives;
  valid(asset?.extras?.forma_yup === true && scene?.nodes?.length === 1 && !node?.children?.length &&
        !node?.matrix && !node?.translation && !node?.rotation && !node?.scale &&
        buffers?.length === 1 && !buffers[0].uri && primitives?.length === 1 &&
        primitives[0].mode === 4,'Y-up 三角网格');

  function read(index,type,width,components) {
    const a = accessors?.[index];
    const view = bufferViews?.[a?.bufferView];
    valid(a && view && a.type === type && components.includes(a.componentType) && a.count > 0 &&
          !a.sparse && !a.normalized && view.buffer === 0 && !view.byteStride,type);
    const step = a.componentType === 5123 ? 2 : 4;
    const offset = a.byteOffset ?? 0;
    const base = view.byteOffset ?? 0;
    const length = a.count * width * step;
    valid(Number.isSafeInteger(length) && Number.isSafeInteger(offset) && Number.isSafeInteger(base) &&
          offset >= 0 && base >= 0 && offset + length <= view.byteLength &&
          base + offset + length <= binLength,type);
    const values = a.componentType === 5126 ? new Float32Array(a.count * width)
      : a.componentType === 5123 ? new Uint16Array(a.count) : new Uint32Array(a.count);
    const readValue = a.componentType === 5126 ? data.getFloat32
      : a.componentType === 5123 ? data.getUint16 : data.getUint32;
    for (let i = 0; i < values.length; i++) values[i] = readValue.call(data,binStart + base + offset + i*step,true);
    return values;
  }
  const primitive = primitives[0];
  const positions = read(primitive.attributes?.POSITION,'VEC3',3,[5126]);
  const normals = read(primitive.attributes?.NORMAL,'VEC3',3,[5126]);
  const indices = read(primitive.indices,'SCALAR',1,[5123,5125]);
  valid(indices.length === 36 && normals.length === positions.length &&
        positions.every(Number.isFinite) && normals.every(Number.isFinite) &&
        indices.every(i => i < positions.length / 3),'顶点、法线与索引');

  const geometry = new BufferGeometry();
  geometry.setAttribute('position',new BufferAttribute(positions,3));
  geometry.setAttribute('normal',new BufferAttribute(normals,3));
  geometry.setIndex(new BufferAttribute(indices,1));
  geometry.computeBoundingBox();
  return geometry;
}

export async function loadChiselGeometry(source = new URL('./vendor/forma/forma.wasm',import.meta.url)) {
  // WKURLSchemeHandler's URLResponse carries the module body but has no HTTP
  // status. Pass those bytes to Forma instead of its HTTP streaming loader.
  if (source instanceof URL && source.protocol === 'atlas-local:') {
    const response = await fetch(source);
    if (!response.ok && response.status !== 0) throw new Error('Forma WASM 加载失败（' + response.status + '）');
    source = await response.arrayBuffer();
  }
  const engine = await loadForma(source);
  function box(size) {
    const dimensions = [size.x,size.y,size.z];
    if (!dimensions.every(n => Number.isFinite(n) && n > 0)) throw new Error('白模尺寸必须为正数');
    if (!dimensions.every(n => Number.isFinite(Math.fround(n)) && Math.fround(n/2) > 0)) {
      throw new Error('白模尺寸超出视口精度范围');
    }
    const largest = Math.max(...dimensions);
    const smallest = Math.min(...dimensions);
    // When the ratio exceeds the mesher's tolerance, use a numerically stable
    // Forma box and scale its exported vertices to the requested dimensions.
    const stable = smallest < 1e-4 || largest > 1e6 || smallest/largest < 1e-4
      ? dimensions.map(n => Math.max(1e-4,n/largest)) : dimensions;
    const [x,y,z] = stable;
    const session = engine.createSession();
    try {
      // Forma-Pipe is Z-up. Its GLB writer maps (x, y, z) to (x, z, -y).
      const observation = session.eval('block = box(' + x + ', ' + z + ', ' + y + ', z0=0)',{unit:'m'});
      if (!observation.ok || !observation.parts?.block?.watertight) {
        throw new Error('Forma 无法构建白模：' + (observation.error || observation.text || '网格无效'));
      }
      const geometry = formaGeometry(session.exportBytes('glb',{part:'block'}));
      if (stable !== dimensions) geometry.scale(size.x/x,size.y/y,size.z/z);
      return geometry;
    } finally {
      session.free();
    }
  }
  return blockOrSize => {
    const {kind = 'box',size = blockOrSize,assetPath} = blockOrSize;
    if (kind === 'group') return null;
    if (kind === 'imported') return fetchChiselGeometry(assetPath).then(geometry => geometry.scale(size.x,size.y,size.z));
    if (kind === 'box') return box(size);
    const geometry = parametricGeometry(blockOrSize);
    geometry.computeBoundingBox();
    return geometry;
  };
}

export function geometryKey(block) {
  const {kind = 'box',size,parameters,points,assetPath,camera} = block;
  const settings = Object.entries(parameters ?? {}).sort(([a],[b]) => a.localeCompare(b));
  return JSON.stringify([kind,size?.x,size?.y,size?.z,
    points?.map(({x,y,z}) => [x,y,z]),settings,assetPath,camera?.fov]);
}
