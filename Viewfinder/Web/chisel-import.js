import {
  BufferAttribute, BufferGeometry, Matrix3, Matrix4, Vector3
} from './vendor/three.module.js';
import {GLTFLoader} from './vendor/loaders/GLTFLoader.js';
import {mergeGeometries} from './vendor/utils/BufferGeometryUtils.js';

const GLB = 0x46546C67, JSONChunk = 0x4E4F534A, BINChunk = 0x004E4942;

function modelingGLB(bytes) {
  const data = new DataView(bytes);
  const read = i => data.getUint32(i,true);
  if (data.byteLength < 28 || read(0) !== GLB || read(4) !== 2 ||
      read(8) !== data.byteLength || read(16) !== JSONChunk) throw new Error('GLB 文件头无效');
  const bin = 20+read(12);
  if (bin+8 > data.byteLength || read(bin+4) !== BINChunk || bin+8+read(bin) > data.byteLength) {
    throw new Error('GLB 缺少内嵌网格');
  }
  const json = JSON.parse(new TextDecoder().decode(new Uint8Array(bytes,20,bin-20)));
  if (json.asset?.version !== '2.0' || json.buffers?.length !== 1 || json.buffers[0].uri !== undefined) {
    throw new Error('请选择带内嵌网格的 glTF 2.0 GLB');
  }
  // Chisel renders a white model. Leave materials, animation and textures in
  // the unchanged project asset, so parsing never resolves an external URI.
  for (const key of ['materials','textures','images','samplers','animations','cameras','extensions']) delete json[key];
  const geometryExtensions = new Set(['KHR_mesh_quantization','EXT_mesh_gpu_instancing']);
  for (const key of ['extensionsUsed','extensionsRequired']) {
    json[key] = (json[key] ?? []).filter(extension => geometryExtensions.has(extension));
  }
  const defaultScene = json.scenes?.[json.scene ?? 0];
  if (!defaultScene) throw new Error('GLB 缺少默认场景');
  json.scenes = [defaultScene];
  json.scene = 0;
  for (const node of json.nodes ?? []) {
    delete node.camera;
    if (node.extensions) {
      const instance = node.extensions.EXT_mesh_gpu_instancing;
      node.extensions = instance ? {EXT_mesh_gpu_instancing:instance} : undefined;
    }
  }
  for (const mesh of json.meshes ?? []) {
    for (const primitive of mesh.primitives) {
      if (primitive.extensions?.KHR_draco_mesh_compression) throw new Error('请关闭 Draco 压缩后重新导出 GLB');
      delete primitive.material;
      delete primitive.extensions;
    }
  }
  for (const view of json.bufferViews ?? []) delete view.extensions;

  const jsonBytes = new TextEncoder().encode(JSON.stringify(json));
  const jsonLength = Math.ceil(jsonBytes.length/4)*4;
  const binLength = 8+read(bin);
  const packed = new Uint8Array(20+jsonLength+binLength);
  const header = new DataView(packed.buffer);
  [GLB,2,packed.byteLength,jsonLength,JSONChunk].forEach((word,i) => header.setUint32(i*4,word,true));
  packed.fill(0x20,20,20+jsonLength);
  packed.set(jsonBytes,20);
  packed.set(new Uint8Array(bytes,bin,binLength),20+jsonLength);
  return packed.buffer;
}

function posedGeometry(mesh,matrix) {
  const source = mesh.geometry;
  const input = source.getAttribute('position');
  if (!input?.count) return null;
  const inputNormals = source.getAttribute('normal');
  const inputIndex = source.index;
  const indices = new (input.count > 65535 ? Uint32Array : Uint16Array)(inputIndex?.count ?? input.count);
  const vertex = new Vector3(), normal = new Vector3();
  const normalMatrix = new Matrix3().getNormalMatrix(matrix);
  const positions = new Float32Array(3*input.count);
  const useNormals = inputNormals && !mesh.isSkinnedMesh && !(mesh.morphTargetInfluences?.some(n => n !== 0));
  const normals = useNormals ? new Float32Array(positions.length) : null;
  for (let i = 0;i < input.count;i++) {
    mesh.getVertexPosition(i,vertex).applyMatrix4(matrix).toArray(positions,i*3);
    if (normals) normal.fromBufferAttribute(inputNormals,i).applyNormalMatrix(normalMatrix).toArray(normals,i*3);
  }
  const mirrored = matrix.determinant() < 0;
  if (indices.length % 3) throw new Error('GLB 三角网格索引数量无效');
  for (let i = 0;i < indices.length;i++) {
    const from = mirrored && i%3 ? i+(i%3===1 ? 1 : -1) : i;
    const index = inputIndex ? inputIndex.getX(from) : from;
    if (index >= input.count) throw new Error('GLB 顶点索引越界');
    indices[i] = index;
  }
  if (!positions.every(Number.isFinite)) throw new Error('GLB 包含无效的顶点坐标');
  const geometry = new BufferGeometry();
  geometry.setAttribute('position',new BufferAttribute(positions,3));
  geometry.setIndex(new BufferAttribute(indices,1));
  if (normals) geometry.setAttribute('normal',new BufferAttribute(normals,3));
  else geometry.computeVertexNormals();
  return geometry;
}

export async function importChiselGeometry(bytes) {
  const {scene} = await new GLTFLoader().parseAsync(modelingGLB(bytes),'');
  const parts = [], sourceGeometries = new Set(), materials = new Set(), skeletons = new Set();
  scene.updateMatrixWorld(true);
  scene.traverse(mesh => {
    if (mesh.geometry) sourceGeometries.add(mesh.geometry);
    if (mesh.material) {
      for (const material of [mesh.material].flat()) materials.add(material);
    }
    if (mesh.skeleton) skeletons.add(mesh.skeleton);
  });
  const instanceMatrix = new Matrix4();
  const world = new Matrix4();
  try {
    for (const skeleton of skeletons) skeleton.update();
    scene.traverse(mesh => {
      if (!mesh.isMesh) return;
      const count = mesh.isInstancedMesh ? mesh.count : 1;
      for (let i = 0;i < count;i++) {
        world.copy(mesh.matrixWorld);
        if (mesh.isInstancedMesh) {
          mesh.getMatrixAt(i,instanceMatrix);
          world.multiply(instanceMatrix);
        }
        const part = posedGeometry(mesh,world);
        if (part) parts.push(part);
      }
    });
    if (!parts.length) throw new Error('GLB 的默认场景没有可导入的三角网格');
    const geometry = parts.length === 1 ? parts.pop() : mergeGeometries(parts);
    geometry.computeBoundingBox();
    const center = geometry.boundingBox.getCenter(new Vector3());
    geometry.translate(-center.x,-geometry.boundingBox.min.y,-center.z);
    return geometry;
  } finally {
    for (const part of parts) part.dispose();
    for (const geometry of sourceGeometries) geometry.dispose();
    for (const material of materials) material.dispose();
    for (const skeleton of skeletons) skeleton.dispose();
  }
}

export async function fetchChiselGeometry(assetPath) {
  if (!/^[\da-f]{8}-[\da-f]{4}-[\da-f]{4}-[\da-f]{4}-[\da-f]{12}\.glb$/i.test(assetPath)) {
    throw new Error('GLB 素材标识无效');
  }
  const response = await fetch(new URL('./chisel-assets/'+assetPath,import.meta.url));
  if (!response.ok && response.status !== 0) throw new Error('项目中缺少 GLB 模型');
  return importChiselGeometry(await response.arrayBuffer());
}
