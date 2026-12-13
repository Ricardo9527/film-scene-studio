const { picture } = require('./fixture.cjs');
const { encodeDepth } = require('../dist/native/depth.js');
const http = require('node:http');
const { once } = require('node:events');
const key = 'mock-secret-never-send-to-storage';
const camera = {
  intrinsics: { width: 1280, height: 720, fx: 940, fy: 940, cx: 640, cy: 360 },
  extrinsics: { position: [0, 1, 3], quaternion: [0, 0, 0, 1], coordinateSystem: 'rub' },
};
const rgb = picture(1280, 720, false),
  result = picture(1280, 720, true);
const depth = encodeDepth(Buffer.from(new Float32Array(1280 * 720).fill(4).buffer), camera.intrinsics);
function splatBytes() {
  const count = 4,
    raw = Buffer.alloc(16 + count * 20);
  raw.write('NGSP');
  raw.writeUInt32LE(3, 4);
  raw.writeUInt32LE(count, 8);
  raw[13] = 12;
  for (let i = 0; i < count; i++) {
    const base = 16 + i * 9;
    raw.writeIntLE(i % 2 ? 900 : -900, base, 3);
    raw.writeIntLE(i < 2 ? 3300 : 5000, base + 3, 3);
    raw.writeIntLE(0, base + 6, 3);
    raw[16 + 9 * count + i] = 255;
    raw.fill(160, 16 + count * 10 + i * 3, 16 + count * 10 + i * 3 + 3);
    raw.fill(130, 16 + count * 13 + i * 3, 16 + count * 13 + i * 3 + 3);
    raw[16 + count * 16 + i * 4 + 3] = 192;
  }
  return require('node:zlib').gzipSync(raw);
}
async function service() {
  const calls = [],
    ops = new Map(),
    tasks = new Map(),
    flags = {};
  let n = 0;
  const server = http.createServer(async (req, res) => {
    const data = [];
    for await (const chunk of req) data.push(chunk);
    const bytes = Buffer.concat(data),
      url = req.url;
    const send = (value, status = 200) => {
      res.writeHead(status);
      res.end(Buffer.isBuffer(value) ? value : JSON.stringify(value));
    };
    const body = bytes.length && req.method === 'POST' ? JSON.parse(bytes) : {};
    const event = {
      url,
      body,
      wire: url.startsWith('/tasks:') ? bytes.toString() : undefined,
      header: req.headers['idempotency-key'],
      authenticated: req.headers['wlt-api-key'] === key,
    };
    calls.push(event);
    if (url.startsWith('/blob/')) {
      if (req.headers['wlt-api-key']) return send({}, 403);
      if (flags.download && url === '/blob/depth') {
        flags.download = false;
        return send({}, 503);
      }
      if (url.endsWith('/draft')) return send(splatBytes());
      if (req.method === 'PUT') return send({});
      return send(url.endsWith('depth') ? depth : url.endsWith('rgb') ? rgb : result);
    }
    if (!event.authenticated) return send({}, 401);
    if (url === '/assets?pageSize=1') return send({ assets: [] });
    if (url === '/assets') return send({ id: 'a' + ++n });
    if (url.endsWith(':createReadUrl'))
      return send({ readUrl: 'https://test.invalid/blob/' + url.split('/')[2].split(':')[0] });
    if (url.endsWith(':createUploadUrl'))
      return send({
        uploadUrl: 'https://test.invalid/blob/big',
        method: 'PUT',
        headers: { 'x-upload': '1' },
      });
    if (url.endsWith(':completeUpload')) return send({ id: 'complete' });
    if (url.startsWith('/tasks:')) {
      if (flags.reject) return send({ message: key }, flags.reject);
      const id = tasks.get(event.header) ?? 'op' + ++n;
      tasks.set(event.header, id);
      ops.set(id, event);
      if (flags.uncertain) {
        flags.uncertain = false;
        req.socket.destroy();
        return;
      }
      return send({ id, done: false });
    }
    const id = url.split('/')[2]?.split(':')[0],
      job = ops.get(id);
    if (!job) return send({}, 404);
    if (url.endsWith(':cancel')) {
      job.cancelled = true;
      return send({});
    }
    if (url.endsWith(':wait')) {
      if (flags.pause) {
        flags.pause = false;
        return send({}, 503);
      }
      if (flags.delay) await new Promise((resolve) => setTimeout(resolve, flags.delay));
      if (job.cancelled) return send({ id, done: true, error: { code: 1 } });
      if (job.url.endsWith('posedImages2Splats'))
        return send({ id, done: true, response: { draftSplat: { assetId: 'draft' } } });
      if (job.url.endsWith('atlasComposePrompt'))
        return send({ id, done: true, response: { enhancedPrompt: '彩色摄影棚' } });
      if (job.url.endsWith('atlasTextToImage')) {
        const { numSamples, aspectRatio } = job.body;
        return send({
          id,
          done: true,
          response: {
            aspectRatio,
            frames: Array.from({ length: numSamples }, (_, i) => ({
              imageAsset: { assetId: 'candidate' + i },
            })),
            promptsUsed: Array.from({ length: numSamples }, (_, i) => '候选 ' + (i + 1)),
          },
        });
      }
      if (job.url.endsWith('images2PosedRGBD') && job.body.frames.length > 1) {
        return send({
          id,
          done: true,
          response: {
            frames: job.body.frames.map((_, i) => ({
              camera: {
                intrinsics: { ...camera.intrinsics, fx: flags.badIndex === i ? 0 : 940 },
                extrinsics: { ...camera.extrinsics, position: [i, 1, 3] },
              },
              imageAsset: { assetId: 'rgb' },
              depth: { depthAsset: { assetId: 'depth' }, confidenceAsset: { assetId: 'confidence' } },
            })),
          },
        });
      }
      const target = job.body.targetCameras?.[0];
      return send({
        id,
        done: true,
        response: {
          frames: [
            {
              camera: flags.mismatch ? camera : (target ?? camera),
              imageAsset: { assetId: target ? 'output' : 'rgb' },
              depth: { depthAsset: { assetId: 'depth' }, confidenceAsset: { assetId: 'confidence' } },
            },
          ],
          promptUsed: job.body.prompt,
        },
      });
    }
    send({}, 404);
  });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  return {
    url: 'http://127.0.0.1:' + server.address().port,
    calls,
    flags,
    stop: () => {
      server.closeAllConnections();
      server.close();
    },
  };
}
function route(base) {
  const real = globalThis.fetch;
  globalThis.fetch = (url, init) => {
    const u = new URL(String(url));
    if (!['api.atlas.worldlabs.ai', 'test.invalid'].includes(u.hostname)) throw Error('unexpected host');
    return real(base + u.pathname.replace(/^\/api\/v2/, '') + u.search, init);
  };
  return () => {
    globalThis.fetch = real;
  };
}
module.exports = { splatBytes, service, route, camera, rgb, key };
