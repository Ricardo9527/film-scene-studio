import { Quaternion, Vector3 } from 'three';
import { formats, type Camera, type Frame } from './contracts';
import { validateCamera, imageType } from './cloud';
import { type Archive, safeKey } from './archive';
import { randomUUID } from 'node:crypto';
import { isAbsolute, basename } from 'node:path';
import { readFile } from 'node:fs/promises';
import { quote } from './usageReport';
import { checkImage } from './depth';

export const uuid = () => randomUUID().toUpperCase();
export const now = () => new Date().toISOString().replace(/\.\d{3}Z$/, 'Z');
export const price = (count: number) => quote('render', Math.max(1, count), 'RGBD').total;
export function matches(a: Camera, b: Camera) {
  const x = a.intrinsics,
    y = b.intrinsics,
    m = a.extrinsics,
    n = b.extrinsics;
  return (
    x.width === y.width &&
    x.height === y.height &&
    Math.abs(Math.abs(m.quaternion.reduce((sum, k, i) => sum + k * n.quaternion[i], 0)) - 1) < 1e-6 &&
    m.position.every((v, i) => Math.abs(v - n.position[i]) < 1e-5) &&
    (['fx', 'fy', 'cx', 'cy'] as const).every((k) => Math.abs(x[k] - y[k]) < 1e-3)
  );
}
// Mirrors Generation.swift RenderBudget, including the longest gap between keyframes.
export function renderBudget(context: number, targets: number, format: string) {
  const projected = context <= 16 && targets <= 32 && format !== '9:16',
    keys = Math.min(16, targets),
    gap = keys > 1 ? Math.floor((targets - 2) / (keys - 1)) : 0;
  return {
    widest: context + (projected ? targets : 0) + keys - 1 + gap,
    limit: projected ? 79 : 127,
    separateDepth: !projected || context > 11,
  };
}
export function validateBatch(
  archive: Archive,
  id: string,
  frames: Frame[],
  cameras: Camera[],
  depth = true,
) {
  const k = frames[0]?.camera.intrinsics,
    lens = cameras[0]?.intrinsics;
  if (!k) throw Error('请先添加或显示至少一张参考照片。');
  const format = Object.keys(formats).find(
    (r) => formats[r][0] === lens?.width && formats[r][1] === lens?.height,
  );
  if (
    !format ||
    cameras.some((c) => c.intrinsics.width !== lens.width || c.intrinsics.height !== lens.height)
  )
    throw Error('请为所有目标机位选择同一档 Atlas 输出分辨率。');
  const { widest, limit, separateDepth } = renderBudget(frames.length, cameras.length, format);
  if (widest > limit)
    throw Error(
      '本次渲染使用 ' +
        frames.length +
        ' 张参考、' +
        cameras.length +
        ' 个目标，需要 ' +
        widest +
        ' 个视图，超出预算 ' +
        limit +
        '。请减少本次参考或目标。',
    );
  for (const f of frames) {
    const c = validateCamera(f.camera).intrinsics;
    if (c.width !== k.width || c.height !== k.height) throw Error('请停用分辨率不一致的参考帧。');
    if (!archive.has('sessions/' + id + '/' + safeKey(f.linear ?? f.depth)))
      throw Error('参考帧缺少深度，请停用或重新导入。');
  }
  cameras.forEach(validateCamera);
  if (!depth) return;
  if (separateDepth) {
    if (k.width * lens.height !== k.height * lens.width) throw Error('单独重建深度需要相同画幅。');
    for (const { intrinsics: c } of cameras)
      if (Math.abs(c.cx - c.width / 2) > c.width / 20 || Math.abs(c.cy - c.height / 2) > c.height / 20)
        throw Error('此批次重建深度要求主点偏移在 5% 以内。');
  }
  const p = cameras[0].extrinsics.position;
  if (
    ![...cameras, ...frames.map((f) => f.camera)].some(
      (c) => Math.hypot(...c.extrinsics.position.map((v, i) => v - p[i])) > 1e-6,
    )
  )
    throw Error('请先平移机位。仅转动或变焦无法恢复深度。');
}
export type Anchor = { x: number; z: number; yaw: number };
export function compose(camera: Camera, anchor: Anchor): Camera {
  const turn = new Quaternion().setFromAxisAngle(new Vector3(0, 1, 0), anchor.yaw),
    e = camera.extrinsics;
  return validateCamera({
    ...camera,
    extrinsics: {
      coordinateSystem: 'rub',
      position: new Vector3()
        .fromArray(e.position)
        .applyQuaternion(turn)
        .add(new Vector3(anchor.x, 0, anchor.z))
        .toArray(),
      quaternion: turn.multiply(new Quaternion().fromArray(e.quaternion)).normalize().toArray(),
    },
  });
}
export type Photo = {
  id: string;
  label: string;
  crop: string;
  original: string;
  position: number[];
  assetID?: string;
};
export function checkIntake(frames: Frame[], format: string) {
  const pixels = formats[format];
  if (
    !Array.isArray(pixels) ||
    frames.some(({ camera: { intrinsics: c } }) => c.width !== pixels[0] || c.height !== pixels[1])
  )
    throw Error('追加照片须与当前参考帧的画幅和分辨率一致。');
  return pixels;
}
// Only the trusted local MCP handler may supply an absolute path. Renderer calls carry pixels.
export async function fromPath(data: any, format: string) {
  if (!isAbsolute(data.path)) throw Error('请指定照片绝对路径。');
  const position = [data.cropX ?? 0.5, data.cropY ?? 0.5];
  if (!validPosition(position)) throw Error('裁切位置须在 0 到 1 之间。');
  const original = await readFile(data.path),
    [w, h] = formats[format];
  const im = (require('electron') as typeof import('electron')).nativeImage.createFromBuffer(original);
  if (im.isEmpty()) throw Error('无法读取照片。');
  const { width: iw, height: ih } = im.getSize(),
    width = Math.round(Math.min(iw, (ih * w) / h)),
    height = Math.round(Math.min(ih, (iw * h) / w));
  const crop = im
    .crop({
      x: Math.round((iw - width) * position[0]),
      y: Math.round((ih - height) * position[1]),
      width,
      height,
    })
    .resize({ width: w, height: h, quality: 'best' })
    .toPNG();
  return [{ original, crop, position, label: basename(data.path) }];
}
function validPosition(p: any): p is number[] {
  return Array.isArray(p) && p.length === 2 && p.every((v) => Number.isFinite(v) && v >= 0 && v <= 1);
}
export function prepareIntake(photos: any[], anchor: Anchor, format: string) {
  if (!Array.isArray(photos) || photos.length < 1 || photos.length > 64)
    throw Error('请一次选择 1–64 张照片。');
  if (!anchor || ![anchor.x, anchor.z, anchor.yaw].every(Number.isFinite)) throw Error('请等待视口就绪。');
  const assets = new Map<string, Buffer>(),
    requestID = uuid(),
    prefix = 'imports/' + requestID + '/';
  const inputs: Photo[] = photos.map((p, i) => {
    const original = Buffer.from(p.original),
      crop = Buffer.from(p.crop);
    if (!validPosition(p.position) || checkImage(crop, ...formats[format]) !== 'png')
      throw Error('请检查照片裁切。');
    const file = prefix + (i + 1) + '.' + imageType(original),
      cut = prefix + 'crop-' + (i + 1) + '.png';
    assets.set(file, original);
    assets.set(cut, crop);
    return {
      id: uuid(),
      original: file,
      crop: cut,
      label: String(p.label || '参考照片 ' + (i + 1)),
      position: p.position,
    };
  });
  return { assets, requestID, inputs };
}
