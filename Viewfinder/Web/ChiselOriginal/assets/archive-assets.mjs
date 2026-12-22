// One instance per Chisel page. Blob URLs never outlive the workspace that loaded their archive.
const assets = new Map();
const objectURLs = new Map();
const assetID = /^asset_[0-9a-f]+$/u;
const packedReference = /^asset:\/\/.*\/(asset_[0-9a-f]+)(?:[?#].*)?$|^asset:\/\/(asset_[0-9a-f]+)(?:[?#].*)?$/u;
const outputPrefix = 'outputs/';
const outputIndex = 'outputs/index.json';
const outputTypes = new Set([
  'application/octet-stream', 'image/avif', 'image/gif', 'image/heic', 'image/heif', 'image/jpeg',
  'image/png', 'image/webp', 'image/x-exr', 'video/mp4', 'video/quicktime', 'video/webm'
]);

function archiveAssetID(reference) {
  if (typeof reference !== 'string') return undefined;
  if (assetID.test(reference)) return reference;
  const match = packedReference.exec(reference);
  return match?.[1] ?? match?.[2];
}

function findAsset(reference) {
  return objectURLs.get(reference) ?? assets.get(archiveAssetID(reference));
}

export function registerLocalBlob(id, blob) {
  if (!assetID.test(id) || !(blob instanceof Blob)) throw new TypeError('无效的 Chisel 本地素材。');
  const existing = assets.get(id);
  if (existing) return existing.url;
  const url = URL.createObjectURL(blob) + '#/' + id;
  const entry = {id, blob, url, reference: undefined, packed: undefined};
  assets.set(id, entry);
  objectURLs.set(url, entry);
  return url;
}

export function lookupLocalBlob(reference) {
  return findAsset(reference)?.blob;
}

export function localBlobURL(reference) {
  return findAsset(reference)?.url;
}

export function localAssetID(reference) {
  return findAsset(reference)?.id;
}

export function loadArchiveOutputs(files) {
  const indexBytes = files.get(outputIndex);
  const index = indexBytes ? JSON.parse(new TextDecoder().decode(indexBytes)) : {};
  for (const [name, bytes] of files) {
    if (!name.startsWith(outputPrefix)) continue;
    const id = name.slice(outputPrefix.length);
    if (!assetID.test(id)) continue;
    const type = outputTypes.has(index?.[id]) ? index[id] : 'application/octet-stream';
    registerLocalBlob(id, new Blob([bytes], {type}));
    assets.get(id).packed = bytes;
  }
}

function mapReferences(value, map, visitObject) {
  if (typeof value === 'string') return map(value);
  if (Array.isArray(value)) return value.map(item => mapReferences(item, map, visitObject));
  if (value && (Object.getPrototypeOf(value) === Object.prototype || Object.getPrototypeOf(value) === null)) {
    const fields = Object.fromEntries(Object.entries(value).map(([key, item]) => [key, mapReferences(item, map, visitObject)]));
    return visitObject ? visitObject(fields) : fields;
  }
  // Meshes and reference attachments include Files and binary views.
  return value;
}

export function restoreArchiveOutputs(scene) {
  if (!assets.size) return scene;
  return mapReferences(scene, reference => {
    if (!reference.startsWith('asset://')) return reference;
    const asset = findAsset(reference);
    if (!asset) return reference;
    asset.reference ??= reference;
    return asset.url;
  }, value => {
    // Chisel persists style references by asset ID, including the ones in iteration history.
    const style = value.styleRef;
    const url = localBlobURL(style?.assetId);
    if (url) value.styleRef = {...style, url};
    return value;
  });
}

export async function packArchiveOutputs(scene) {
  if (!assets.size) return {scene, files: []};

  // Keep the original archive entries, including outputs used by previous iterations or foreign fields.
  const packed = new Set([...assets.values()].filter(asset => asset.packed));
  const document = mapReferences(scene, reference => {
    const asset = findAsset(reference);
    if (!asset) return reference;
    packed.add(asset);
    if (reference !== asset.url) return reference;
    return asset.reference ?? 'asset://' + asset.id;
  });

  if (!packed.size) return {scene: document, files: []};
  const files = await Promise.all([...packed].map(async asset => ({
    name: outputPrefix + asset.id,
    data: asset.packed ?? new Uint8Array(await asset.blob.arrayBuffer())
  })));
  const index = Object.fromEntries([...packed].map(asset => [asset.id, asset.blob.type]));
  files.push({name: outputIndex, data: new TextEncoder().encode(JSON.stringify(index))});
  return {scene: document, files};
}
