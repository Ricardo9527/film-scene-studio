import type { Camera } from '../native/contracts';
import { extension, type Mode, type TakeView } from '../native/videoModel';
import { Vector3, Quaternion } from 'three';
import {
  BufferSource,
  BufferTarget,
  CanvasSource,
  EncodedPacketSink,
  EncodedVideoPacketSource,
  Input,
  MP4,
  Mp4OutputFormat,
  Output,
  QUALITY_HIGH,
  canEncodeVideo,
} from 'mediabunny';

type Call = (action: string, data?: any) => Promise<any>;
function drawPath(ctx: CanvasRenderingContext2D, cameras: Camera[], index: number, inset: boolean) {
  const { width, height } = ctx.canvas,
    side = Math.min(width, height);
  const x = inset ? side * 0.04 : 0,
    w = inset ? side * 0.34 : width,
    h = inset ? side * 0.34 : height,
    y = inset ? height - x - h : 0;
  const project = ([x, y, z]: number[]) => [x - z * 0.55, -y + z * 0.45 + x * 0.24];
  const points = cameras.map((c) => project(c.extrinsics.position));
  const xs = points.map((p) => p[0]),
    ys = points.map((p) => p[1]),
    left = Math.min(...xs),
    top = Math.min(...ys),
    dx = Math.max(...xs) - left,
    dy = Math.max(...ys) - top;
  const scale = Math.min(w / Math.max(0.001, dx), h / Math.max(0.001, dy)) * 0.72;
  const path = points.map(([a, b]) => [
    x + w / 2 + (a - left - dx / 2) * scale,
    y + h / 2 + (b - top - dy / 2) * scale,
  ]);
  const dir = project(
    new Vector3(0, 0, -1)
      .applyQuaternion(new Quaternion().fromArray(cameras[index].extrinsics.quaternion))
      .toArray(),
  );
  ctx.save();
  ctx.fillStyle = inset ? 'rgba(20,20,21,0.88)' : '#141415';
  ctx.fillRect(x, y, w, h);
  ctx.strokeStyle = '#a3a3a3';
  ctx.lineWidth = 3;
  ctx.beginPath();
  for (const [a, b] of path) ctx.lineTo(a, b);
  ctx.stroke();
  ctx.translate(path[index][0], path[index][1]);
  ctx.rotate(Math.atan2(dir[1], dir[0]));
  const r = Math.min(w, h) * 0.055;
  ctx.fillStyle = 'white';
  ctx.beginPath();
  ctx.moveTo(r, 0);
  ctx.lineTo(-r * 0.6, r * 0.65);
  ctx.lineTo(-r * 0.6, -r * 0.65);
  ctx.fill();
  ctx.restore();
}
function result() {
  return new Output({ format: new Mp4OutputFormat(), target: new BufferTarget() });
}
// MiniH264 writes integer times. Retimestamp its packets without decoding or resampling.
export async function retime(bytes: Uint8Array, fps: number, count: number) {
  const input = new Input({ formats: [MP4], source: new BufferSource(bytes) });
  const out = result();
  try {
    const track = await input.getPrimaryVideoTrack();
    if (!track) throw Error('编码结果缺少视频。');
    const decoderConfig = await track.getDecoderConfig();
    if (!decoderConfig) throw Error('无法读取视频编码参数。');
    const source = new EncodedVideoPacketSource('avc');
    out.addVideoTrack(source);
    await out.start();
    let i = 0;
    for await (const packet of new EncodedPacketSink(track).packets()) {
      await source.add(
        packet.clone({ timestamp: i / fps, duration: 1 / fps }),
        i ? undefined : { decoderConfig },
      );
      i++;
    }
    if (i !== count) throw Error('编码结果帧数不符。');
    await out.finalize();
    return new Uint8Array(out.target.buffer!);
  } finally {
    input.dispose();
  }
}
export async function exportVideo(
  call: Call,
  take: TakeView,
  mode: Mode,
  index: number,
  update: (s: string) => void,
) {
  const { id, fps } = take;
  const cameras: Camera[] = await call('cameras', { id }),
    { width, height } = cameras[0].intrinsics;
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d', { alpha: false })!;
  const draw = async (i: number) => {
    if (mode !== 'diagram' && mode !== 'path') {
      const image = new Image();
      image.src = await call('frame', { id, index: i });
      await image.decode();
      ctx.drawImage(image, 0, 0, width, height);
    }
    if (['diagram', 'path', 'composition', 'still'].includes(mode))
      drawPath(ctx, cameras, i, mode === 'composition' || mode === 'still');
  };
  async function native() {
    const out = result();
    const source = new CanvasSource(canvas, { codec: 'avc', quality: QUALITY_HIGH });
    out.addVideoTrack(source);
    try {
      await out.start();
      for (let i = 0; i < cameras.length; i++) {
        update('编码 ' + (i + 1) + ' / ' + cameras.length);
        await draw(i);
        await source.add(i / fps, 1 / fps);
      }
      await out.finalize();
      return new Uint8Array(out.target.buffer!);
    } catch (e) {
      await out.cancel().catch(() => {});
      throw e;
    }
  }
  async function software() {
    const token = await call('beginEncode', { id });
    try {
      for (let i = 0; i < cameras.length; i++) {
        update('软件编码 ' + (i + 1) + ' / ' + cameras.length);
        await draw(i);
        const bytes = new Uint8Array(ctx.getImageData(0, 0, width, height).data.buffer);
        await call('encodeFrame', { token, id, index: i, bytes });
      }
      const bytes = await call('endEncode', { id, token });
      return await retime(bytes, fps, cameras.length);
    } catch (e) {
      await call('abortEncode', { id, token }).catch(() => {});
      throw e;
    }
  }
  let bytes: Uint8Array;
  if (extension(mode) === 'png') {
    await draw(index);
    const blob = await new Promise<Blob>((resolve, reject) =>
      canvas.toBlob((b) => (b ? resolve(b) : reject(Error('无法写入 PNG。'))), 'image/png'),
    );
    bytes = new Uint8Array(await blob.arrayBuffer());
  } else {
    const supported = await canEncodeVideo('avc', {
      width,
      height,
      quality: QUALITY_HIGH,
      frameRate: fps,
    }).catch(() => false);
    bytes = supported ? await native().catch(() => software()) : await software();
  }
  update('保存中');
  return call('export', { id, mode, bytes, fps });
}
