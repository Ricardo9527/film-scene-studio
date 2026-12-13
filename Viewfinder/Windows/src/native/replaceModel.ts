import { type Seed } from './seed';
import { createHash } from 'node:crypto';
import { gunzipSync } from 'node:zlib';
import { decode, convertIndexedToRgb } from 'fast-png';
import { type Archive, safeKey } from './archive';
import { type Frame, type Camera } from './contracts';
import { decodeDepth, encodeDepth } from './depth';
import { validateCamera } from './cloud';
import { now, uuid } from './renderRules';

export type Context = { archive: Archive; id: string; key: () => string; notify: (progress: any) => void };
export type Rect = { x: number; y: number; width: number; height: number };
export type Version = 'original' | 'edited' | 'generated';
export type Photo = Frame & { sceneID?: string; replacementIdentity?: string; operationID?: string };
export type Target = {
  camera: Camera;
  prompt: string;
  revision: string;
  id: string;
  seed: Seed;
  enhance: boolean;
};
export type Job = {
  id: string;
  targets: Target[];
  removed: string[];
  started: string;
  terminal: boolean;
  enhanced: boolean;
  body?: string;
  operation?: string;
  failure?: string;
  dispatched?: boolean;
  targetID?: string;
  editedImage?: string;
  direction?: string;
};
export type RecordB = {
  job: Job;
  original: Photo;
  reference: Photo;
  targetID: string;
  referenceID: string;
  editedImage: string;
  maskedDepth: string;
  rect?: number[][];
  rects?: number[][][];
  operationGroupID?: string;
  seedLocked?: boolean;
  enteredPrompt?: string;
  depthFamily?: string;
  editedFingerprint?: string;
  editedAdoptionOrder?: number;
  isCurrent?: boolean;
  active?: Version;
  generated?: Photo;
  dispatched?: boolean;
};
export const newJob = (targets: Target[] = []): Job => ({
  id: uuid(),
  targets,
  removed: [],
  started: now(),
  terminal: false,
  enhanced: false,
});
export const row = (ctx: Context): any => ctx.archive.rows.get(ctx.id);
export const records = (ctx: Context): RecordB[] => row(ctx).replacements ?? [];
export const prompts = (ctx: Context): Record<string, Job> => row(ctx).replacementPromptJobs ?? {};
export const read = (ctx: Context, path: string) =>
  ctx.archive.data('sessions/' + ctx.id + '/' + safeKey(path));
import { photoID, identify } from './sceneTree';
export { photoID };
export const pending = (r: RecordB) => !r.generated && !r.job.terminal;
export const discardable = (r: RecordB) =>
  pending(r) && !r.job.operation && !r.dispatched && (r.dispatched === false || !r.job.body);
export const group = (r: RecordB) => r.operationGroupID ?? r.job.id;
export const cameraKey = (f: Photo) =>
  [f.image, f.depth, JSON.stringify(validateCamera(f.camera))].join('\n');
export function identified(frames: Photo[]) {
  identify(frames);
  return frames;
}
export function suitable(a: Photo, b: Photo) {
  try {
    const k = validateCamera(a.camera).intrinsics,
      m = validateCamera(b.camera).intrinsics;
    return (
      k.width === m.width &&
      k.height === m.height &&
      a.camera.extrinsics.position.some((v, i) => Math.abs(v - b.camera.extrinsics.position[i]) > 1e-6)
    );
  } catch {
    return false;
  }
}
export function family(list: RecordB[], f: Photo) {
  const match = list.find((r) => r.original.depth === f.depth || r.generated?.depth === f.depth);
  return match?.depthFamily ?? match?.original.depth ?? f.depth;
}
export function checkAnchor(r: RecordB, live: Photo, list: RecordB[]) {
  const k = live.camera.intrinsics,
    m = r.original.camera.intrinsics;
  if (
    (['width', 'height', 'fx', 'fy', 'cx', 'cy'] as const).some((p) => k[p] !== m[p]) ||
    family(list, live) !== (r.depthFamily ?? r.original.depth)
  )
    throw Error('原机位的深度尺度或镜头标定已更改，请在当前标定下重新生成。');
}
export function rects(input: unknown): Rect[] {
  if (!Array.isArray(input)) throw Error('请选择修改区域。');
  return input.flatMap((r: any) => {
    const { x, y, width, height } = Array.isArray(r)
      ? { x: r[0]?.[0], y: r[0]?.[1], width: r[1]?.[0], height: r[1]?.[1] }
      : (r ?? {});
    if (![x, y, width, height].every(Number.isFinite)) throw Error('矩形坐标无效。');
    const left = Math.max(0, Math.min(x, x + width)),
      right = Math.min(1, Math.max(x, x + width));
    const top = Math.max(0, Math.min(y, y + height)),
      bottom = Math.min(1, Math.max(y, y + height));
    return right > left && bottom > top
      ? [{ x: left, y: top, width: right - left, height: bottom - top }]
      : [];
  });
}
export function maskDepth(ctx: Context, b: Photo, boxes: Rect[]) {
  if (!boxes.length) throw Error('请先在画面内框选修改区域。');
  const k = b.camera.intrinsics;
  let raw = b.linear ? decodeDepth(read(ctx, b.linear), k).raw : read(ctx, b.depth);
  if (!b.linear && raw.length !== k.width * k.height * 4 && raw[0] === 31 && raw[1] === 139)
    raw = gunzipSync(raw);
  if (raw.length !== k.width * k.height * 4) throw Error('原机位深度采样数与照片不一致。');
  for (const { x, y, width, height } of boxes) {
    const left = Math.floor(x * k.width),
      right = Math.min(k.width, Math.ceil((x + width) * k.width));
    for (let j = Math.floor(y * k.height); j < Math.min(k.height, Math.ceil((y + height) * k.height)); j++)
      raw.fill(0, (j * k.width + left) * 4, (j * k.width + right) * 4);
  }
  return encodeDepth(raw, k, true);
}
// Match Mac RGBA8 premultiplied pixel keys across container encodings.
export function fingerprint(bytes: Buffer, k: Camera['intrinsics']) {
  const hash = createHash('sha256').update(k.width + 'x' + k.height + '\n');
  const native = (require('electron') as typeof import('electron')).nativeImage;
  if (native) {
    const image = native.createFromBuffer(bytes);
    if (!image.isEmpty()) {
      const pixels = image.toBitmap();
      if (pixels.length !== k.width * k.height * 4) throw Error('解码尺寸与原图不一致。');
      for (let i = 0; i < pixels.length; i += 4) {
        const blue = pixels[i];
        pixels[i] = pixels[i + 2];
        pixels[i + 2] = blue;
      }
      return hash.update(pixels).digest('hex');
    }
  }
  if (bytes[0] !== 137) return hash.update(bytes).digest('hex');
  const im = decode(bytes),
    pixels = Buffer.alloc(k.width * k.height * 4);
  const data = im.palette ? convertIndexedToRgb(im) : im.data,
    channels = data.length / (k.width * k.height),
    scale = data instanceof Uint16Array ? 257 : 1;
  for (let i = 0, j = 0; i < pixels.length; i += 4, j += channels) {
    const alpha = channels % 2 === 0 ? Math.round(data[j + channels - 1] / scale) : 255;
    for (let c = 0; c < 3; c++)
      pixels[i + c] = Math.round((data[j + (channels > 2 ? c : 0)] * alpha) / scale / 255);
    pixels[i + 3] = alpha;
  }
  return hash.update(pixels).digest('hex');
}
export function catalog(ctx: Context, list: RecordB[], live: Photo) {
  const paths = new Set<string>(),
    byPixel = new Map<string, number>();
  const items: { version: Version; label: string; id: string; ids: string[]; frame: Photo }[] = [];
  const usable = list.filter((r) => r.generated);
  const pathsOf = (f: Photo) => {
    for (const path of [f.image, f.depth, f.confidence]) if (path) paths.add(safeKey(path));
  };
  if (usable.length) {
    const first = list[0];
    items.push({
      version: 'original',
      label: '原图 B',
      id: first.job.id,
      ids: [first.job.id],
      frame: first.original,
    });
    pathsOf(first.original);
    let n = 0;
    for (const r of usable) {
      const id = r.job.id;
      let key = r.editedFingerprint;
      if (!key)
        try {
          key = fingerprint(read(ctx, r.editedImage), r.original.camera.intrinsics);
        } catch {
          key = r.editedImage;
        }
      const prior = byPixel.get(key);
      if (prior === undefined) {
        byPixel.set(key, items.length);
        items.push({
          version: 'edited',
          label: '外部改图 C · ' + byPixel.size,
          id,
          ids: [id],
          frame: { ...r.generated!, image: r.editedImage },
        });
      } else items[prior].ids.push(id);
      paths.add(safeKey(r.editedImage));
      pathsOf(r.generated!);
      items.push({ version: 'generated', label: '生成结果 B2 · ' + ++n, id, ids: [id], frame: r.generated! });
    }
  }
  const byID = new Map(usable.map((r) => [r.job.id, r]));
  let current = -1,
    currentID = '';
  for (const [i, item] of items.entries()) {
    if (item.version === 'edited') {
      const rank = (r: RecordB) =>
        r.editedAdoptionOrder != null
          ? [2, r.editedAdoptionOrder]
          : r.active === 'edited'
            ? [1, Number(!!r.isCurrent)]
            : [0, 0];
      let best = byID.get(item.id)!;
      for (const id of item.ids) {
        const r = byID.get(id)!,
          a = rank(best),
          b = rank(r);
        if (b[0] > a[0] || (b[0] === a[0] && b[1] >= a[1])) best = r;
        if (r.editedImage === live.image && r.generated!.depth === live.depth) {
          current = i;
          currentID = id;
        }
      }
      item.id = best.job.id;
      item.frame = { ...best.generated!, image: best.editedImage };
    } else if (item.frame.image === live.image && item.frame.depth === live.depth) {
      current = i;
      currentID = item.id;
    }
  }
  const history = list.map((r) => ({
    id: r.job.id,
    group: group(r),
    seed: r.job.targets[0]?.seed,
    locked: r.seedLocked ?? false,
    prompt: r.enteredPrompt ?? r.job.targets[0]?.prompt ?? '',
    referenceID: r.referenceID,
    editedImage: r.editedImage,
    generated: r.generated,
    rects: rects(r.rects ?? (r.rect ? [r.rect] : [])),
    pending: pending(r),
    discardable: discardable(r),
    error: r.job.failure,
    operation: r.job.operation,
  }));
  for (const r of list) paths.add(safeKey(r.editedImage));
  return { items, history, paths: [...paths], current, currentID };
}
