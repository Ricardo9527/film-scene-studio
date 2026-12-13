const { DatabaseSync } = require('node:sqlite');
const { deflateSync, crc32 } = require('node:zlib');
const { randomUUID } = require('node:crypto');
const id = () => randomUUID().toUpperCase();
function number(n) {
  const b = Buffer.alloc(4);
  b.writeUInt32BE(n);
  return b;
}
function chunk(tag, bytes) {
  const data = Buffer.concat([Buffer.from(tag), bytes]);
  return Buffer.concat([number(bytes.length), data, number(crc32(data))]);
}
function picture(w, h, shift) {
  const pixels = Buffer.alloc(h * (w * 3 + 1));
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      const i = y * (w * 3 + 1) + 1 + x * 3;
      pixels[i] = shift ? 225 : 30;
      pixels[i + 1] = Math.round((255 * y) / h);
      pixels[i + 2] = shift ? 40 : 225;
    }
  return Buffer.concat([
    Buffer.from('89504e470d0a1a0a', 'hex'),
    chunk('IHDR', Buffer.concat([number(w), number(h), Buffer.from([8, 2, 0, 0, 0])])),
    chunk('IDAT', deflateSync(pixels)),
    chunk('IEND', Buffer.alloc(0)),
  ]);
}
function fixture(filename, issue) {
  const db = new DatabaseSync(filename),
    session = id(),
    chisel = id(),
    prefix = 'sessions/' + session + '/';
  db.exec(
    'PRAGMA application_id=0x4653434e;PRAGMA user_version=1;CREATE TABLE manifest(key TEXT PRIMARY KEY,json BLOB NOT NULL);CREATE TABLE assets(path TEXT,part INTEGER,bytes BLOB, PRIMARY KEY(path,part))',
  );
  const row = (k, v) => db.prepare('INSERT INTO manifest VALUES(?,?)').run(k, Buffer.from(JSON.stringify(v)));
  const asset = (k, v, n = 0) => db.prepare('INSERT INTO assets VALUES(?,?,?)').run(k, n, v);
  const date = '2026-01-01T00:00:00Z',
    base = { createdAt: date, updatedAt: date };
  row('project', {
    ...base,
    name: '离线测试',
    id: id(),
    schemaVersion: 1,
    sessions: [session, chisel],
    extra: 'header',
  });
  row(chisel, { ...base, name: '布景', id: chisel, tool: 'chisel', unknown: { preserve: true } });
  row(session, {
    ...base,
    name: '双机位',
    id: session,
    tool: 'viewfinder',
    workFormat: '16:9',
    future: { unknown: 17 },
    viewfinderMedia: { referenceFrames: '局部/frames.json', previousSplats: ['scan.spz'] },
    viewfinderStart: {
      kind: 'text',
      photos: [],
      textImages: {
        versions: [
          {
            id: id(),
            request: { prompt: 'test', format: '16:9', count: 1 },
            terminal: true,
            candidates: [{ original: 'history.png' }],
          },
        ],
      },
    },
  });
  asset('sessions/' + chisel + '/chisel/original.scene', Buffer.from('unrelated scene'));
  asset(prefix + 'scan.spz', Buffer.from('opaque splat'));
  asset(prefix + 'video/clip.mp4', Buffer.from('opaque video'));
  asset(prefix + 'history.png', picture(32, 18, 1));
  const width = 320,
    height = 180;
  const frames = [0, 1].map((i) => {
    const image = '画面 ' + i + '.png',
      depth = i + '.f32',
      dir = prefix + '局部/';
    if (issue !== 'missing' || i) asset(dir + image, picture(width, height, i));
    if (i) asset(dir + '画面 1-confidence.png', picture(width, height, 1));
    const raw = Buffer.from(new Float32Array(width * height).fill(4 + i).buffer);
    asset(dir + depth, raw.subarray(0, 4000));
    asset(dir + depth, raw.subarray(4000), issue === 'gap' ? 2 : 1);
    return {
      label: '镜头 ' + (i + 1),
      source: i ? 'generated' : 'input',
      image: issue === 'escape' ? '../other' : image,
      depth,
      bounds: [0, 0, -4, 6],
      focusDistance: 4 + i,
      camera: {
        intrinsics: { width, height, fx: 240, fy: 240, cx: 160, cy: 90 },
        extrinsics: {
          position: [i * 1.5, 0, 0],
          quaternion: [0, 0, 0, 1],
          coordinateSystem: issue === 'axes' ? 'rdf' : 'rub',
        },
      },
    };
  });
  asset(prefix + '局部/frames.json', Buffer.from(JSON.stringify(frames)));
  if (issue === 'version') db.exec('PRAGMA user_version=2');
  if (issue === 'session') db.prepare('DELETE FROM manifest WHERE key=?').run(session);
  db.close();
  return { session, chisel, prefix, frames };
}
module.exports = { fixture, id, picture };
