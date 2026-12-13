import { sceneInfo } from './scene';
import { readFile } from 'node:fs/promises';
import { crc32 } from 'node:zlib';
import { randomUUID } from 'node:crypto';
import { open, type ZipFile, type Entry } from 'yauzl';
import { decode } from 'fast-png';
import { Zip, ZipDeflate, ZipPassThrough } from 'fflate';
import { camera, safeKey, type Archive } from './archive';
import type { Frame, Camera, SessionView } from './contracts';
import { checkImage, encodeDepth, decodeDepth } from './depth';
import { validateSpz } from './splatsCodec';

type Lens = Camera['intrinsics'];
type Asset = { url: string };
type ZipFrame = {
  camera: Camera;
  imageAsset: Asset;
  source?: string;
  label?: string;
  hidden?: boolean;
  depth: { depthAsset?: Asset; confidenceAsset?: Asset; logDepthAsset?: Asset; zMin?: number; zMax?: number };
};
export type Payload = {
  frames: Frame[];
  hidden: number[];
  splats: string[];
  assets: Map<string, Buffer>;
  prompt?: string;
  caption?: { text: string; stale: boolean };
};
const uuid = () => randomUUID().toUpperCase();
function member(path: string) {
  if (/^[-]|[*?\[\]]/.test(path)) throw Error('ZIP 素材路径无效');
  return safeKey(path);
}

// Only read declared local members. Archive names are never used as filesystem paths.
async function indexZip(path: string) {
  const zip = await new Promise<ZipFile>((resolve, reject) =>
    open(
      path,
      { lazyEntries: true, autoClose: false, strictFileNames: true, validateEntrySizes: true },
      (error, z) => (error ? reject(error) : resolve(z!)),
    ),
  );
  const files = new Map<string, Entry>();
  try {
    await new Promise<void>((resolve, reject) => {
      zip.on('error', reject);
      zip.on('end', resolve);
      zip.on('entry', (entry: Entry) => {
        try {
          const key = member(entry.fileName.replace(/\/$/, ''));
          if (
            files.has(key) ||
            entry.isEncrypted() ||
            ((entry.externalFileAttributes >>> 16) & 0xf000) === 0xa000
          )
            throw Error('ZIP 含重复、加密或链接文件 · ' + key);
          files.set(key, entry);
          zip.readEntry();
        } catch (e) {
          reject(e);
        }
      });
      zip.readEntry();
    });
  } catch (error) {
    zip.close();
    throw error;
  }
  const get = async (key: string) => {
    const e = files.get(member(key));
    if (!e || e.fileName !== key) throw Error('ZIP 缺少素材 · ' + key);
    const stream = await new Promise<NodeJS.ReadableStream>((resolve, reject) =>
      zip.openReadStream(e, (error, s) => (error ? reject(error) : resolve(s!))),
    );
    const parts: Buffer[] = [];
    let checksum = 0,
      size = 0;
    for await (const chunk of stream) {
      const bytes = Buffer.from(chunk);
      size += bytes.length;
      checksum = crc32(bytes, checksum);
      parts.push(bytes);
    }
    if (checksum !== e.crc32 || size !== e.uncompressedSize) throw Error('ZIP 校验失败 · ' + key);
    return Buffer.concat(parts);
  };
  return {
    get,
    json: async (key: string) => (files.has(key) ? JSON.parse((await get(key)).toString('utf8')) : undefined),
    close: () => zip.close(),
  };
}

export function photo(bytes: Buffer, k: Lens, confidence = false) {
  const ext = checkImage(bytes, k.width, k.height);
  if (confidence && ext !== 'png') throw Error('置信图必须为 PNG');
  if (ext === 'png') decode(bytes, { checkCrc: true });
  if (ext === 'jpg' && bytes.lastIndexOf(Buffer.from([255, 217])) < 2) throw Error('JPEG 文件不完整');
  if (ext === 'webp' && bytes.readUInt32LE(4) + 8 > bytes.length) throw Error('WebP 文件不完整');
  return ext;
}

function logDepth(bytes: Buffer, k: Lens, low = NaN, high = NaN) {
  const { width, height, data, channels, depth } = decode(bytes, { checkCrc: true });
  if (
    width !== k.width ||
    height !== k.height ||
    channels !== 1 ||
    ![8, 16].includes(depth) ||
    bytes[25] !== 0 ||
    !(low > 0 && Number.isFinite(high) && high >= low)
  )
    throw Error('对数深度需要同尺寸的 8 / 16 位灰度 PNG 和有效深度范围');
  const white = depth === 16 ? 65535 : 255,
    grid = new Float32Array(width * height);
  for (let i = 0; i < grid.length; i++) grid[i] = low * Math.pow(high / low, 1 - data[i] / white);
  return encodeDepth(Buffer.from(grid.buffer), k);
}

export async function readReferences(path: string, expected?: Lens): Promise<Payload> {
  const assets = new Map<string, Buffer>();
  const result: Payload = { frames: [], hidden: [], splats: [], assets };
  function splat(bytes: Buffer) {
    validateSpz(bytes);
    const name = 'splats/' + uuid() + '.spz';
    assets.set(name, bytes);
    result.splats.push(name);
  }
  if (/\.spz$/i.test(path)) {
    splat(await readFile(path));
    return result;
  }
  if (!/\.zip$/i.test(path)) throw Error('请选择空间参考 ZIP 或 SPZ');
  const zip = await indexZip(path);
  try {
    const cameras = await zip.json('cameras.json'),
      scene = await zip.json('scene.json'),
      index = await zip.json('export.json');
    if (
      scene !== undefined &&
      !Array.isArray(scene) &&
      (scene?.version !== 1 || !Array.isArray(scene.frames))
    )
      throw Error('scene.json 版本或内容无效');
    const frames: ZipFrame[] = (Array.isArray(scene) ? scene : scene?.frames) ?? cameras ?? [];
    if (
      !Array.isArray(frames) ||
      (cameras !== undefined && (!Array.isArray(cameras) || cameras.length !== frames.length))
    )
      throw Error('scene.json 和 cameras.json 清单无效或帧数不一致');
    if (
      index !== undefined &&
      (index?.version !== 1 ||
        !Array.isArray(index.splats) ||
        (index.spatial !== undefined && index.spatial !== frames.length))
    )
      throw Error('export.json 与空间参考清单不一致');
    if (!frames.length && !index?.splats.length) throw Error('ZIP 根目录缺少空间参考或 SPZ 清单');
    if (typeof scene?.prompt === 'string') result.prompt = scene.prompt;
    const caption = scene?.cachedCaption;
    if (typeof caption?.text === 'string' && typeof caption?.stale === 'boolean')
      result.caption = { text: caption.text, stale: caption.stale };
    for (const [i, frame] of frames.entries()) {
      const local: ZipFrame = cameras?.[i] ?? frame;
      const c = camera(frame.camera),
        k = c.intrinsics;
      if (c.extrinsics.coordinateSystem !== 'rub' || !Number.isFinite(Math.hypot(...c.extrinsics.quaternion)))
        throw Error('空间参考需要 RUB 坐标');
      expected ??= k;
      if (k.width !== expected.width || k.height !== expected.height)
        throw Error('空间参考画幅必须统一为 ' + expected.width + ' × ' + expected.height);
      const prefix = 'references/' + uuid() + '/',
        rgb = await zip.get(local.imageAsset.url),
        image = prefix + 'rgb.' + photo(rgb, k);
      const depth = prefix + 'depth.f32',
        linear = prefix + 'linear.exr',
        d = local.depth;
      const exr = d.depthAsset
        ? await zip.get(d.depthAsset.url)
        : d.logDepthAsset
          ? logDepth(await zip.get(d.logDepthAsset.url), k, d.zMin, d.zMax)
          : undefined;
      if (!exr) throw Error('缺少深度 · 机位 ' + (i + 1));
      const { raw, bounds, focusDistance } = decodeDepth(exr, k);
      if (!Number.isFinite(bounds[3])) throw Error('无效深度范围');
      assets.set(image, rgb);
      assets.set(linear, exr);
      assets.set(depth, raw);
      const conf = d.confidenceAsset ?? frame.depth?.confidenceAsset;
      let confidence: string | undefined;
      if (conf) {
        const png = await zip.get(conf.url);
        photo(png, k, true);
        confidence = prefix + 'confidence.png';
        assets.set(confidence, png);
      }
      const source = frame.source ?? local.source;
      result.frames.push({
        label: typeof frame.label === 'string' ? frame.label : '机位 ' + (i + 1),
        image,
        depth,
        linear,
        confidence,
        camera: c,
        bounds,
        focusDistance,
        source: typeof source === 'string' ? source : undefined,
      });
      if (frame.hidden === true) result.hidden.push(i);
    }
    for (const asset of index?.splats ?? []) splat(await zip.get(asset.url));
    return result;
  } finally {
    zip.close();
  }
}

export type ExportOptions = {
  spatial?: boolean;
  splats?: boolean;
  includeHidden?: boolean;
  hidden?: number[];
};
export function exportReferences(
  archive: Archive,
  view: SessionView,
  opts: ExportOptions,
  emit: (chunk: Uint8Array) => void,
) {
  const row = archive.rows.get(view.id)!,
    media = (row.viewfinderMedia ?? {}) as any;
  const get = (key: string) => archive.data('sessions/' + view.id + '/' + safeKey(key));
  const info = sceneInfo(archive, view.id);
  const hidden = new Set(archive.writable ? info.hidden : (opts.hidden ?? info.hidden));
  const zip = new Zip((error, chunk) => {
    if (error) throw error;
    emit(chunk);
  });
  const frames: ZipFrame[] = [],
    splats: Asset[] = [],
    failures: string[] = [];
  const add = (name: string, data: Buffer) => {
    const entry = /\.exr$|\.json$/.test(name) ? new ZipDeflate(name) : new ZipPassThrough(name);
    zip.add(entry);
    entry.push(data, true);
  };
  let first: Lens | undefined;
  if (opts.spatial !== false)
    for (const i of info.order) {
      const f = view.frames[i];
      if (hidden.has(i) && !opts.includeHidden) continue;
      const stem = String(frames.length + 1).padStart(3, '0');
      const files = new Map<string, Buffer>();
      let item: ZipFrame;
      try {
        const k = f.camera.intrinsics;
        if (first && (k.width !== first.width || k.height !== first.height)) throw Error('画幅不一致');
        const rgb = get(f.image),
          image = stem + '.' + photo(rgb, k);
        const exr = f.linear ? get(f.linear) : encodeDepth(get(f.depth), k);
        decodeDepth(exr, k);
        const depth: ZipFrame['depth'] = { depthAsset: { url: stem + '-depth.exr' } };
        files.set(image, rgb);
        files.set(depth.depthAsset!.url, exr);
        if (f.confidence) {
          const png = get(f.confidence);
          photo(png, k, true);
          depth.confidenceAsset = { url: stem + '-confidence.png' };
          files.set(depth.confidenceAsset.url, png);
        }
        first = k;
        item = {
          imageAsset: { url: image },
          depth,
          camera: { intrinsics: k, extrinsics: { ...f.camera.extrinsics, coordinateSystem: 'rub' } },
          source: f.source,
          label: f.label,
          hidden: hidden.has(i) || undefined,
        };
      } catch (error) {
        failures.push(f.label + ' · ' + String(error));
        continue;
      }
      for (const [name, bytes] of files) add(name, bytes);
      frames.push(item);
    }
  if (opts.splats !== false)
    for (const path of new Set<string>([...(media.previousSplats ?? []), media.splat].filter(Boolean))) {
      let bytes: Buffer;
      try {
        bytes = get(path);
        validateSpz(bytes);
      } catch (error) {
        failures.push('SPZ · ' + String(error));
        continue;
      }
      const url = 'splats/' + String(splats.length + 1).padStart(2, '0') + '-scene.spz';
      add(url, bytes);
      splats.push({ url });
    }
  if (!frames.length && !splats.length) throw Error(failures.join('\n') || '没有可导出的空间参考或 SPZ');
  const json = (name: string, value: unknown) => add(name, Buffer.from(JSON.stringify(value)));
  json('cameras.json', frames);
  json('scene.json', {
    version: 1,
    frames,
    prompt: media.importedPrompt ?? (row.viewfinderStart as any)?.prompt ?? '',
    cachedCaption: media.caption ?? null,
  });
  json('export.json', { version: 1, spatial: frames.length, splats });
  zip.end();
  return { frames: frames.length, splats: splats.length, failures };
}
