// The cached GLB and its recipe travel together in Chisel's normal model archive.
const metadataKey = 'filmSceneForma';
export const engineVersion = '0.4.6';
const jsonChunk = 0x4e4f534a;
const binaryChunk = 0x004e4942;
const magic = 0x46546c67;
const utf8 = new TextDecoder('utf-8', {fatal: true});

export function recipe(input) {
  const {source, parameters = {}} = input ?? {};
  if (typeof source !== 'string' || !source.trim()) throw new Error('请提供 Forma-Pipe 建模源。');
  if (!parameters || ![Object.prototype, null].includes(Object.getPrototypeOf(parameters))) {
    throw new Error('Forma 参数需要具名的有限数值。');
  }
  const entries = Object.entries(parameters).sort(([a], [b]) => a < b ? -1 : a > b ? 1 : 0);
  for (const [key, value] of entries) {
    if (!/^[a-zA-Z_][a-zA-Z_0-9]*$/.test(key) || !Number.isFinite(value)) {
      throw new Error('无效的 Forma 参数：' + key);
    }
  }
  return {source, parameters: Object.fromEntries(entries)};
}

function jsonLength(header, size) {
  if (header.byteLength < 20) return null;
  const v = new DataView(header.buffer, header.byteOffset, header.byteLength);
  if (v.getUint32(0, true) !== magic) return null;
  const n = v.getUint32(12, true);
  if (v.getUint32(4, true) !== 2 || v.getUint32(8, true) !== size ||
      v.getUint32(16, true) !== jsonChunk || n % 4 !== 0 || n > size - 20) {
    throw new Error('GLB 文件头或 JSON 区段无效。');
  }
  return n;
}

export function parseExport(bytes) {
  const length = jsonLength(bytes, bytes.byteLength);
  if (length === null) throw new Error('Forma 导出缺少 GLB 头。');
  const doc = JSON.parse(utf8.decode(bytes.subarray(20, 20 + length)));
  const tail = bytes.subarray(20 + length);
  if (tail.byteLength < 8) throw new Error('Forma 导出缺少网格。');
  const view = new DataView(tail.buffer, tail.byteOffset, tail.byteLength);
  if (view.getUint32(4,true) !== binaryChunk || view.getUint32(0,true) !== tail.byteLength - 8 ||
      doc.asset?.extras?.forma_yup !== true || doc.buffers?.length !== 1 || doc.buffers[0].uri) {
    throw new Error('Forma 网格的坐标系或内嵌数据无效。');
  }
  return {doc, tail};
}

export function packRecipe(doc, tail, metadata) {
  doc.asset.extras[metadataKey] = metadata;
  return packGLB(doc, tail);
}

export function packGLB(doc, tail) {
  const encoded = new TextEncoder().encode(JSON.stringify(doc));
  const length = Math.ceil(encoded.length / 4) * 4;
  const bytes = new Uint8Array(20 + length + tail.length);
  const v = new DataView(bytes.buffer);
  [magic, 2, bytes.byteLength, length, jsonChunk].forEach((number, i) => v.setUint32(i * 4, number, true));
  bytes.set(encoded, 20);
  bytes.fill(32, 20 + encoded.length, 20 + length);
  bytes.set(tail, 20 + length);
  return bytes;
}

export async function glbJSON(file) {
  if (!(file instanceof Blob)) return null;
  const length = jsonLength(new Uint8Array(await file.slice(0, 20).arrayBuffer()), file.size);
  if (length === null) return null;
  return JSON.parse(utf8.decode(await file.slice(20, 20 + length).arrayBuffer()));
}

export async function readForma(file, doc = undefined) {
  doc ??= await glbJSON(file);
  if (!doc) return null;
  const m = doc.asset?.extras?.[metadataKey];
  if (m?.schemaVersion !== 1) return null;
  const validVector = v => Array.isArray(v) && v.length === 3 && v.every(Number.isFinite);
  if (!validVector(m.bounds?.min) || !validVector(m.bounds?.max) ||
      m.bounds.min.some((x,i) => x > m.bounds.max[i]) ||
      m.unit !== 'm' || typeof m.engineVersion !== 'string' ||
      !Array.isArray(m.parts) || !m.parts.length || !m.parts.every(p => typeof p === 'string' && p.length) ||
      new Set(m.parts).size !== m.parts.length) throw new Error('Forma 建模记录损坏。');
  recipe(m);
  return m;
}
