// SPZ reference layout and RUB -> RDF conventions from Viewfinder/ThirdParty/spz
// (Niantic Labs, MIT). Keep all SH bands and anisotropic scales in binary 3DGS PLY.
import { gunzipSync, gzipSync, zstdDecompressSync } from 'node:zlib';

const invalid = () => Error('SPZ 数据损坏或版本不受支持');
function unpack(source: Buffer) {
  const legacy = source[0] === 31 && source[1] === 139;
  const raw = legacy ? gunzipSync(source) : source;
  if (raw.length < 16 || raw.readUInt32LE(0) !== 0x5053474e) throw invalid();
  const version = raw.readUInt32LE(4),
    n = raw.readUInt32LE(8),
    degree = raw[12],
    bits = raw[13];
  if (
    !n ||
    degree > 4 ||
    bits > 30 ||
    (legacy ? version < 1 || version > 3 : version !== 4 || raw.length < 32)
  )
    throw invalid();
  const dim = degree * (degree + 2);
  const sizes = [version === 1 ? 6 : 9, 1, 3, 3, version < 3 ? 3 : 4, dim * 3]
    .filter(Boolean)
    .map((k) => k * n);
  const streams: Buffer[] = [];
  if (legacy) {
    let offset = 16;
    for (const size of sizes) {
      streams.push(raw.subarray(offset, offset + size));
      offset += size;
    }
    // Optional vendor extensions can follow the Gaussian data.
    if (offset > raw.length) throw invalid();
    if (version === 1)
      for (let i = 0; i < n * 6; i += 2)
        if ((streams[0].readUInt16LE(i) & 0x7c00) === 0x7c00) throw invalid();
  } else {
    const toc = raw.readUInt32LE(16);
    let offset = toc + sizes.length * 16;
    if (raw[15] !== sizes.length || toc < 32 || offset > raw.length) throw invalid();
    for (const [i, size] of sizes.entries()) {
      const p = toc + i * 16,
        next = offset + Number(raw.readBigUInt64LE(p));
      if (raw.readBigUInt64LE(p + 8) !== BigInt(size) || next > raw.length) throw invalid();
      const decoded = zstdDecompressSync(raw.subarray(offset, next), { maxOutputLength: size });
      if (decoded.length !== size) throw invalid();
      streams.push(decoded);
      offset = next;
    }
    if (offset !== raw.length) throw invalid();
  }
  return { n, dim, bits, version, streams };
}

export function validateSpz(bytes: Buffer): void {
  try {
    unpack(bytes);
  } catch {
    throw invalid();
  }
}

export function viewportSpz(bytes: Buffer): Buffer {
  // Spark reads gzip v1–3. v4 uses the same attribute payloads as v3, in Zstd streams.
  if (bytes[0] === 31 && bytes[1] === 139) return bytes;
  const { streams } = unpack(bytes);
  const header = Buffer.from(bytes.subarray(0, 16));
  header.writeUInt32LE(3, 4);
  header[14] &= 1;
  header[15] = 0;
  return gzipSync(Buffer.concat([header, ...streams]), { level: 1 });
}

const signs = [-1, -1, 1, -1, 1, 1, -1, 1, -1, 1, -1, -1, 1, -1, 1, -1, 1, -1, 1, 1, -1, 1, -1, -1];
function half(u: number) {
  const exp = (u >> 10) & 31;
  return (u & 32768 ? -1 : 1) * ((u & 1023) + (exp ? 1024 : 0)) * 2 ** ((exp || 1) - 25);
}

export function toPly(bytes: Buffer): Buffer {
  const {
    n,
    dim,
    bits,
    version,
    streams: [position, opacity, color, scale, rotation, sh],
  } = unpack(bytes);
  const names = [
    'x',
    'y',
    'z',
    'nx',
    'ny',
    'nz',
    'f_dc_0',
    'f_dc_1',
    'f_dc_2',
    ...Array.from({ length: dim * 3 }, (_, i) => 'f_rest_' + i),
    'opacity',
    'scale_0',
    'scale_1',
    'scale_2',
    'rot_0',
    'rot_1',
    'rot_2',
    'rot_3',
  ];
  const header = Buffer.from(
    [
      'ply',
      'format binary_little_endian 1.0',
      'element vertex ' + n,
      ...names.map((k) => 'property float ' + k),
      'end_header',
      '',
    ].join('\n'),
  );
  const result = Buffer.alloc(header.length + n * names.length * 4);
  header.copy(result);
  let offset = header.length;
  const f = Math.fround;
  const put = (v: number) => {
    result.writeFloatLE(v, offset);
    offset += 4;
  };
  const q = new Float32Array(4),
    unit = 2 ** -bits;
  for (let i = 0; i < n; i++) {
    const base = i * 3;
    for (let a = 0; a < 3; a++) {
      const p = base + a;
      const value = version === 1 ? half(position.readUInt16LE(p * 2)) : position.readIntLE(p * 3, 3) * unit;
      put(a === 0 ? value : -value);
    }
    offset += 12;
    for (let c = 0; c < 3; c++) put(f(f(color[base + c] / 255) - 0.5) / f(0.15));
    for (let c = 0; c < 3; c++)
      for (let j = 0; j < dim; j++) put((signs[j] * (sh[(i * dim + j) * 3 + c] - 128)) / 128);
    const alpha = f(opacity[i] / 255);
    put(Math.log(f(alpha / f(1 - alpha))));
    for (let a = 0; a < 3; a++) put(scale[base + a] / 16 - 10);
    let sum = 0;
    if (version < 3) {
      for (let a = 0; a < 3; a++) {
        q[a] = f(rotation[base + a] * f(1 / 127.5)) - 1;
        sum = f(sum + f(q[a] * q[a]));
      }
      q[3] = Math.sqrt(Math.max(0, 1 - sum));
    } else {
      let packed = rotation.readUInt32LE(i * 4);
      const largest = packed >>> 30;
      for (let a = 3; a >= 0; a--)
        if (a !== largest) {
          q[a] = ((packed & 512 ? -1 : 1) * f(f(Math.SQRT1_2) * (packed & 511))) / 511;
          sum = f(sum + f(q[a] * q[a]));
          packed >>>= 10;
        }
      if (sum > 1) throw invalid();
      q[largest] = Math.sqrt(1 - sum);
    }
    put(q[3]);
    put(q[0]);
    put(-q[1]);
    put(-q[2]);
  }
  if (offset !== result.length) throw invalid();
  return result;
}
