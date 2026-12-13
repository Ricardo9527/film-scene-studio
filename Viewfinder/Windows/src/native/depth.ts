import { EXRLoader } from 'three/examples/jsm/loaders/EXRLoader.js';
import { FloatType, RedFormat } from 'three';
import { imageSize } from 'image-size';
import { gunzipSync } from 'node:zlib';
import type { Camera } from './contracts';
type Lens = Camera['intrinsics'];

export function checkImage(bytes: Buffer, width: number, height: number) {
  const info = imageSize(bytes);
  if (info.width !== width || info.height !== height || !['png', 'jpg', 'webp'].includes(info.type ?? ''))
    throw Error('图片编码或尺寸与机位不一致');
  return info.type!;
}
export function decodeDepth(bytes: Buffer, k: Lens) {
  const parsed = new EXRLoader()
    .setDataType(FloatType)
    .setOutputFormat(RedFormat)
    .parse(Uint8Array.from(bytes).buffer);
  const { width, height, data } = parsed;
  if (
    width !== k.width ||
    height !== k.height ||
    !(data instanceof Float32Array) ||
    data.length !== width * height
  )
    throw Error('EXR 深度尺寸与相机不一致');
  const grid = new Float32Array(width * height);
  let far = 0,
    sum = 0,
    count = 0;
  // EXRLoader outputs a bottom-up texture. Film Scene stores optical-axis Z from the top row down.
  for (let y = 0; y < height; y++)
    for (let x = 0; x < width; x++) {
      const z = data[(height - 1 - y) * width + x];
      if (z > 0 && Number.isFinite(z)) {
        grid[y * width + x] = z;
        far = Math.max(far, z);
        sum += z;
        count++;
      }
    }
  if (!count) throw Error('深度图缺少有效采样');
  const dx = Math.max(Math.abs(k.cx), Math.abs(width - k.cx)) / k.fx,
    dy = Math.max(Math.abs(k.cy), Math.abs(height - k.cy)) / k.fy;
  return {
    raw: Buffer.from(grid.buffer),
    focusDistance: grid[Math.floor(height / 2) * width + Math.floor(width / 2)] || sum / count,
    bounds: [0, 0, 0, far * Math.hypot(1, dx, dy)],
  };
}
// A single Y channel is required by Mac ImageIO. Three's RGBA exporter always writes four channels.
export function encodeDepth(input: Buffer, k: Lens, allowEmpty = false) {
  const { width, height } = k;
  const raw =
    input[0] === 31 && input[1] === 139 && input.length !== width * height * 4 ? gunzipSync(input) : input;
  if (raw.length !== width * height * 4) throw Error('参考深度与照片尺寸不符');
  const int = (n: number) => {
    const b = Buffer.alloc(4);
    b.writeInt32LE(n);
    return b;
  };
  const text = (s: string) => Buffer.from(s + '\0');
  const attr = (name: string, type: string, data: Buffer) =>
    Buffer.concat([text(name), text(type), int(data.length), data]);
  const box = Buffer.concat([int(0), int(0), int(width - 1), int(height - 1)]);
  const one = int(0x3f800000);
  const header = Buffer.concat([
    int(20000630),
    int(2),
    attr('channels', 'chlist', Buffer.concat([text('Y'), int(2), int(0), int(1), int(1), Buffer.alloc(1)])),
    attr('compression', 'compression', Buffer.alloc(1)),
    attr('dataWindow', 'box2i', box),
    attr('displayWindow', 'box2i', box),
    attr('lineOrder', 'lineOrder', Buffer.alloc(1)),
    attr('pixelAspectRatio', 'float', one),
    attr('screenWindowCenter', 'v2f', Buffer.alloc(8)),
    attr('screenWindowWidth', 'float', one),
    Buffer.alloc(1),
  ]);
  const stride = width * 4,
    output = Buffer.alloc(header.length + height * (16 + stride));
  header.copy(output);
  let positive = false;
  for (let y = 0; y < height; y++) {
    const offset = header.length + 8 * height + y * (stride + 8);
    output.writeBigUInt64LE(BigInt(offset), header.length + y * 8);
    output.writeInt32LE(y, offset);
    output.writeInt32LE(stride, offset + 4);
    for (let x = 0; x < width; x++) {
      const z = raw.readFloatLE(y * stride + 4 * x);
      if (z > 0 && Number.isFinite(z)) {
        output.writeFloatLE(z, offset + 8 + 4 * x);
        positive = true;
      }
    }
  }
  if (!positive && !allowEmpty) throw Error('参考帧没有有效深度');
  return output;
}
