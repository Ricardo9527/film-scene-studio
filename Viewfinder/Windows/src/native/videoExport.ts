import { stringifySeeds } from './seed';
import { ZipFile } from 'yazl';
import { createWriteStream } from 'node:fs';
import { writeFile, mkdtemp, rm, link, constants, copyFile } from 'node:fs/promises';
import { dirname, join, extname } from 'node:path';
import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import type { H264MP4Encoder } from 'h264-mp4-encoder';
import type { Archive } from './archive';
import { checkImage, encodeDepth } from './depth';
import { find, output, stem, prefix, uuid, type Context } from './videoCloud';
import { extension, modes, type VideoTake, type Mode } from './videoModel';
const electron = () => require('electron') as typeof import('electron');

export function readFrame(ctx: Context, t: VideoTake, i: number) {
  const camera = (t.resultCameras ?? t.cameras)[i];
  if (!t.done || !Number.isInteger(i) || !camera) throw Error('请选择已完成的视频帧。');
  const bytes = ctx.archive.data(prefix(ctx) + output(t, i));
  const ext = checkImage(bytes, camera.intrinsics.width, camera.intrinsics.height);
  return { bytes, ext, camera };
}

async function pack(ctx: Context, t: VideoTake, movie: Buffer, file: string) {
  const z = new ZipFile();
  const asset = (p: string) => ctx.archive.data(prefix(ctx) + p);
  const add = (path: string, read: () => Buffer) => {
    z.addReadStreamLazy(path, { compress: false }, (cb) => {
      try {
        cb(null, Readable.from([read()]));
      } catch (e) {
        cb(e, Readable.from([]));
      }
    });
  };
  z.addBuffer(movie, 'video.mp4', { compress: false });
  const inputs = t.references.map((f, i) => {
    const name = 'inputs/' + stem(i),
      k = f.camera.intrinsics;
    const image = name + '.' + checkImage(asset(f.image), k.width, k.height),
      depth = name + '-depth.exr';
    add(image, () => asset(f.image));
    add(depth, () => (f.linear ? asset(f.linear) : encodeDepth(asset(f.depth), k)));
    return { camera: f.camera, imageAsset: { url: image }, depth: { depthAsset: { url: depth } } };
  });
  const frames = (t.resultCameras ?? t.cameras).map((camera, i) => {
    const name = 'outputs/' + stem(i),
      image = name + '.png',
      depth = name + '-depth.exr';
    add(image, () => {
      const { ext, bytes } = readFrame(ctx, t, i);
      if (ext === 'png') return bytes;
      const decoded = electron().nativeImage.createFromBuffer(bytes);
      if (decoded.isEmpty()) throw Error('第 ' + (i + 1) + ' 帧无法转换为 PNG。');
      return decoded.toPNG();
    });
    if (t.returnDepth) add(depth, () => asset(output(t, i, true)));
    return {
      camera,
      imageAsset: { url: image },
      depth: t.returnDepth ? { depthAsset: { url: depth } } : undefined,
    };
  });
  z.addBuffer(
    Buffer.from(
      stringifySeeds({
        version: 1,
        fps: t.fps,
        inputs,
        frames,
        requestId: t.operation,
        promptUsed: t.promptUsed,
        videoAsset: { url: 'video.mp4' },
        settings: { seed: t.seed, prompt: t.prompt, enhancePrompt: t.enhance, returnDepth: !!t.returnDepth },
      }),
    ),
    'scene.json',
  );
  const stream = z.outputStream as Readable;
  z.on('error', (e) => stream.destroy(e));
  const finished = pipeline(stream, createWriteStream(file, { flags: 'wx' }));
  z.end();
  await finished;
}

// Keep destination paths in the main process. Never overwrite an existing file.
export async function exportVideo(
  ctx: Context,
  data: { mode: Mode; id: string; bytes: Uint8Array; fps: number },
) {
  const { mode, id } = data;
  if (!Object.hasOwn(modes, mode)) throw Error('未知视频导出模式。');
  const { path, take: t } = find(ctx, id);
  if (!t.done || t.fps !== data.fps || !(data.bytes instanceof Uint8Array))
    throw Error('视频版本发生变化，请重新导出。');
  const ext = extension(mode),
    buf = Buffer.from(data.bytes.buffer, data.bytes.byteOffset, data.bytes.byteLength);
  const k = (t.resultCameras ?? t.cameras)[0].intrinsics;
  if (ext === 'png' ? checkImage(buf, k.width, k.height) !== 'png' : buf.toString('ascii', 4, 8) !== 'ftyp')
    throw Error('视频编码不完整。');
  const { filePath } = await electron().dialog.showSaveDialog({
    title: modes[mode],
    defaultPath: (path.name.replace(/[\\/:*?"<>|\x00-\x1f]/g, '-').trim() || '视频') + '.' + ext,
    filters: [{ name: modes[mode], extensions: [ext] }],
  });
  if (!filePath) return null;
  const target = extname(filePath).toLowerCase() === '.' + ext ? filePath : filePath + '.' + ext;
  const dir = await mkdtemp(join(dirname(target), '.vf-video-')),
    tmp = join(dir, 'output.' + ext);
  try {
    if (mode === 'assets') await pack(ctx, t, buf, tmp);
    else await writeFile(tmp, buf, { flag: 'wx' });
    try {
      await link(tmp, target);
    } catch (error: any) {
      if (!['ENOTSUP', 'EOPNOTSUPP', 'EPERM', 'ENOSYS', 'EINVAL', 'EXDEV'].includes(error.code)) throw error;
      await copyFile(tmp, target, constants.COPYFILE_EXCL);
    }
    return target;
  } catch (e: any) {
    if (e.code === 'EEXIST') throw Error('请选择新文件名，已有文件已保留。');
    throw e;
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}

type Software = { encoder: H264MP4Encoder; id: string; index: number; session: string };
const fallback = new WeakMap<Archive, Map<string, Software>>();
export async function software(ctx: Context, action: string, data: any) {
  const { take: t } = find(ctx, data.id),
    k = (t.resultCameras ?? t.cameras)[0].intrinsics;
  if (!t.done) throw Error('请选择完整成片。');
  const map = fallback.get(ctx.archive) ?? new Map<string, Software>();
  fallback.set(ctx.archive, map);
  if (action === 'beginEncode') {
    const token = uuid();
    const encoder = await (
      require('h264-mp4-encoder') as typeof import('h264-mp4-encoder')
    ).createH264MP4Encoder();
    encoder.outputFilename = token + '.mp4';
    encoder.width = k.width;
    encoder.height = k.height;
    // The WASM muxer truncates fractional rates. The renderer rewrites packet timestamps after encoding.
    encoder.frameRate = 30;
    encoder.quantizationParameter = 18;
    encoder.initialize();
    map.set(token, { encoder, id: t.id, index: 0, session: ctx.id });
    return token;
  }
  const job = map.get(data.token);
  if (!job || job.id !== t.id || job.session !== ctx.id) throw Error('编码会话已结束。');
  const { encoder: e } = job;
  if (action === 'encodeFrame') {
    if (
      data.index !== job.index ||
      data.index >= t.cameras.length ||
      !(data.bytes instanceof Uint8Array) ||
      data.bytes.length !== k.width * k.height * 4
    )
      throw Error('视频帧数据或顺序错误。');
    e.addFrameRgba(data.bytes);
    job.index++;
    return;
  }
  try {
    if (action === 'endEncode') {
      if (job.index !== t.cameras.length) throw Error('视频帧数不足。');
      e.finalize();
      return e.FS.readFile(e.outputFilename);
    }
  } finally {
    map.delete(data.token);
    try {
      e.FS.unlink(e.outputFilename);
    } catch {
      /* File not created on interrupted startup. */
    }
    e.delete();
  }
}
