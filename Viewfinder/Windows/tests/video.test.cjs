const test = require('node:test'),
  assert = require('node:assert/strict');
const fs = require('node:fs'),
  path = require('node:path'),
  os = require('node:os');
const { fixture, picture } = require('./fixture.cjs');
const { buildSync } = require('esbuild');
const { unzipSync } = require('fflate');
const dialog = {};
function bundle(contents, external = []) {
  const code = buildSync({
    stdin: { contents, resolveDir: path.join(__dirname, '../src/native') },
    bundle: true,
    write: false,
    platform: 'node',
    format: 'cjs',
    external: ['electron', ...external],
  }).outputFiles[0].text;
  const m = { exports: {} };
  new Function('module', 'require', '__dirname', '__filename', code)(
    m,
    (id) => (id === 'electron' ? { dialog } : require(id)),
    __dirname,
    __filename,
  );
  return m.exports;
}
const { Archive, video, videoBusy, price, limit, encodeDepth, scene, references, sequence, importFBX } =
  bundle(`
 export * from './video';export * from './videoModel';export * from './archive';export {scene} from './scene';export {references} from './references';export {encodeDepth} from './depth';
 export {sequence,importFBX} from '../../../Web/video-path.js';
`);
const root = { position: [0, 0, 3], quaternion: [0, 0, 0, 1], coordinateSystem: 'rub' };
const next = { ...root, position: [1, 0, 3] };
const w = 528,
  h = 704;
function setup(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'vf-video-')),
    file = path.join(dir, 'test.filmscene'),
    { session: id } = fixture(file);
  const log = [],
    ctx = {
      archive: new Archive(file, true),
      id,
      key: () => 'local-mock-never-emit',
      notify: (p) => log.push(p),
    };
  ctx.archive.write(id, { workFormat: '3:4' });
  const go = (action, data) => video(ctx, action, data);
  const reopen = (writable = true) => {
    ctx.archive.close();
    ctx.archive = new Archive(file, writable);
  };
  const wait = async () => {
    await t.waitFor(() => assert.equal(videoBusy(ctx.archive), false), { interval: 5, timeout: 10000 });
    return (await go('state')).paths[0].takes.at(-1);
  };
  t.after(() => {
    ctx.archive.close();
    fs.rmSync(dir, { recursive: true, force: true });
  });
  return { dir, ctx, go, reopen, wait, log };
}
test('手动路径和环绕共用场景历史，录制与 FBX 保持采样和时长', async (t) => {
  const { go, ctx, reopen } = setup(t);
  assert.equal(price(120, true), 1240);
  assert.equal(price(120, false), 992);
  assert.equal(limit(64), 736);
  let s = await go('create', { root, fov: 45, first: true }),
    id = s.selection;
  assert.equal(s.paths[0].keys.length, 1);
  s = await go('edit', { id, param: 'key', value: next });
  assert.deepEqual(sequence(s.paths[0], w, h).frames().at(-1).extrinsics, next);
  await scene(ctx, 'undo');
  assert.equal((await go('state')).paths[0].keys.length, 1);
  await scene(ctx, 'redo');
  assert.equal((await go('state')).paths[0].keys.length, 2);
  s = await go('create', { root, fov: 55, orbit: true });
  const orbit = s.selection;
  s = await go('edit', { id: orbit, param: 'count', value: 119 });
  assert.equal(sequence(s.paths[1], w, h).frames().length, 119);
  const cameras = sequence(s.paths[0], w, h).frames().slice(0, 2);
  const recording = {
    kind: 'worldlabs.camera-path',
    version: 1,
    fps: 24,
    cameras,
    scene: { frames: [], file: '' },
  };
  s = await go('create', { recording, name: '录制' });
  assert.equal(s.paths[2].keys.length, 2);
  await assert.rejects(go('create', { recording: { ...recording, version: 2 } }), /World Labs/);
  const old = global.window;
  global.window = { innerWidth: 1280, innerHeight: 720 };
  let clip;
  try {
    clip = JSON.parse(
      await importFBX(
        fs.readFileSync(path.join(__dirname, '../../Tests/fixtures/camera-ascii.fbx')).toString('base64'),
      ),
    );
  } finally {
    if (old) global.window = old;
    else delete global.window;
  }
  s = await go('create', { clip, name: 'FBX' });
  s = await go('edit', { id: s.selection, param: 'fps', value: 24 });
  assert.equal(s.paths[3].count, 48);
  assert.equal(s.paths[3].duration, 2);
  reopen(false);
  assert.equal((await go('state')).selection, s.selection);
  await assert.rejects(go('edit', { id, param: 'fps', value: 55 }), /工作副本/);
});
function mock(t) {
  const before = global.fetch,
    flags = {},
    calls = [];
  const image = picture(w, h, 1),
    depth = encodeDepth(Buffer.from(new Float32Array(w * h).fill(2).buffer), { width: w, height: h });
  let request;
  global.fetch = async (url, opts) => {
    const route = url.split('/api/v2/').at(-1),
      data = JSON.parse(opts.body ?? '{}');
    calls.push({
      route,
      data,
      wire: route.startsWith('tasks:') ? opts.body : undefined,
      key: opts.headers?.['Idempotency-Key'],
    });
    if (route === 'assets') return Response.json({ id: 'input' + calls.length });
    if (route === 'tasks:atlasGenerate') {
      request = data;
      if (flags.noReceipt) {
        flags.noReceipt = false;
        throw Error('offline');
      }
      return Response.json({ id: 'op' });
    }
    if (route === 'operations/op:cancel') {
      flags.cancelled = true;
      return Response.json({});
    }
    if (route === 'operations/op:wait') {
      if (flags.pause) {
        flags.pause = false;
        throw Error('offline');
      }
      if (flags.cancelled) return Response.json({ id: 'op', done: true, error: { code: 1 } });
      const frames = request.targetCameras.map((c, i) => ({
        camera: { ...c, intrinsics: { ...c.intrinsics, cx: 250 } },
        imageAsset: { assetId: 'rgb' + i },
        depth: request.returnDepth ? { depthAsset: { assetId: 'depth' + i } } : undefined,
      }));
      return Response.json({ id: 'op', done: true, response: { frames, promptUsed: 'local' } });
    }
    if (route.endsWith(':createReadUrl'))
      return Response.json({ readUrl: 'https://example.invalid/' + route.split('/')[1].split(':')[0] });
    if (route.startsWith('https://example.invalid/')) {
      if (flags.disconnect && route.endsWith('/depth1')) {
        flags.disconnect = false;
        throw Error('offline');
      }
      return new Response(route.includes('depth') ? depth : image);
    }
    throw Error('unexpected ' + route);
  };
  t.after(() => {
    global.fetch = before;
  });
  return { flags, calls, image };
}
async function begin(go, depth, count = 3) {
  const s = await go('create', { root, orbit: true, fov: 50 }),
    id = s.selection;
  await go('edit', { id, param: 'count', value: count });
  const state = await go('options', { ...s.options, returnDepth: depth });
  const cameras = sequence(state.paths[0], w, h).frames();
  const data = { id, cameras, revision: state.revision, price: price(count, depth) };
  await assert.rejects(go('start', { ...data, price: 0 }), /价格/);
  await go('start', data);
  await assert.rejects(go('start', data), /变动/);
}
test('RGBD 回执丢失、下载掉线、重开、取帧去重、撤销、软件 H.264 和 ZIP', async (t) => {
  const { go, reopen, wait, ctx, dir } = setup(t),
    { flags, calls, image } = mock(t);
  flags.noReceipt = true;
  flags.disconnect = true;
  await begin(go, true);
  let take = await wait();
  assert.equal(take.done, false);
  assert.equal(take.operation, undefined);
  const id = take.id;
  reopen();
  await go('resume', { id });
  take = await wait();
  assert.equal(take.done, false);
  assert.equal(take.operation, 'op');
  reopen();
  await go('resume', { id });
  take = await wait();
  assert.equal(take.done, true);
  const posts = calls.filter((c) => c.route === 'tasks:atlasGenerate');
  assert.equal(posts.length, 2);
  assert.deepEqual(posts[0], posts[1]);
  assert.equal(posts[0].key, id);
  assert.equal(posts[0].data.returnDepth, true);
  assert.equal(posts[0].data.targetCameras.length, 3);
  assert.equal(calls.filter((c) => c.route.endsWith('/rgb0')).length, 1);
  assert.equal(calls.filter((c) => c.route.endsWith('/depth1')).length, 2);
  assert.equal((await go('state')).options.seed, 43);
  assert.equal((await go('cameras', { id }))[0].intrinsics.cx, 250);
  await go('reference', { id, index: 1 });
  await go('reference', { id, index: 1 });
  const frames = ctx.archive.session(ctx.id).frames;
  assert.equal(frames.length, 3);
  assert.deepEqual(frames[2].videoFrame, { takeID: id, index: 1 });
  assert.equal(frames[2].camera.intrinsics.cx, 250);
  await references(ctx, 'undo');
  assert.equal(ctx.archive.session(ctx.id).frames.length, 2);
  await references(ctx, 'redo');
  assert.equal(ctx.archive.session(ctx.id).frames.length, 3);
  await go('rate', { id, fps: 23.976 });
  reopen(false);
  const token = await go('beginEncode', { id });
  for (let i = 0; i < 3; i++)
    await go('encodeFrame', { token, id, index: i, bytes: new Uint8Array(w * h * 4).fill(50 + i * 25) });
  const raw = await go('endEncode', { id, token });
  const { retime } = bundle("export {retime} from '../ui/VideoExport.tsx'", ['mediabunny']);
  const movie = await retime(raw, 23.976, 3);
  const { Input, MP4, BufferSource } = require('mediabunny');
  const input = new Input({ formats: [MP4], source: new BufferSource(movie) });
  try {
    assert.ok(Math.abs((await input.computeDuration()) - 3 / 23.976) < 0.001);
    assert.equal(await (await input.getPrimaryVideoTrack()).getCodec(), 'avc');
  } finally {
    input.dispose();
  }
  for (const mode of ['png', 'diagram', 'still', 'movie', 'composition', 'path', 'assets']) {
    dialog.showSaveDialog = async () => ({ filePath: path.join(dir, mode) });
    const bytes = ['png', 'diagram', 'still'].includes(mode) ? image : movie;
    const target = await go('export', { id, mode, bytes, fps: 23.976 });
    await assert.rejects(go('export', { id, mode, bytes, fps: 23.976 }), /已保留/);
    if (mode !== 'assets') assert.deepEqual(fs.readFileSync(target), Buffer.from(bytes));
    else {
      const zip = unzipSync(fs.readFileSync(target)),
        manifest = JSON.parse(Buffer.from(zip['scene.json']).toString());
      assert.equal(manifest.frames.length, 3);
      assert.equal(manifest.inputs.length, 2);
      assert.equal(manifest.settings.returnDepth, true);
      assert.deepEqual(zip['video.mp4'], movie);
      for (const frame of [...manifest.inputs, ...manifest.frames]) {
        assert.ok(zip[frame.imageAsset.url]);
        assert.ok(zip[frame.depth.depthAsset.url]);
      }
    }
  }
});
test('RGB 原操作恢复和云端取消均不重提', async (t) => {
  const { go, reopen, wait } = setup(t),
    { flags, calls } = mock(t);
  flags.pause = true;
  await begin(go, false);
  let take = await wait();
  assert.equal(take.operation, 'op');
  reopen();
  await go('cancel', { id: take.id });
  take = await wait();
  assert.equal(take.terminal, true);
  assert.match(take.failure, /取消/);
  assert.equal(calls.filter((c) => c.route === 'tasks:atlasGenerate').length, 1);
  assert.equal(calls.find((c) => c.route === 'tasks:atlasGenerate').data.returnDepth, false);
});
test('RGB 120 帧整段复用已有采样，禁用无深度取帧', async (t) => {
  const { go, wait } = setup(t),
    { calls } = mock(t);
  await begin(go, false, 120);
  const take = await wait();
  assert.equal(take.done, true);
  assert.equal(take.count, 120);
  assert.equal(calls.filter((c) => c.route.startsWith('https://example.invalid/')).length, 120);
  await assert.rejects(go('reference', { id: take.id, index: 0 }), /没有深度/);
  assert.match(await go('frame', { id: take.id, index: 119 }), /^data:image\/png/);
});
test('整段提交前检查平移、单独估深的画幅和主点，失败不发送素材', async (t) => {
  const { go } = setup(t),
    { calls } = mock(t);
  const s = await go('create', { root, fov: 45, orbit: true }),
    id = s.selection;
  const request = (state, cameras) =>
    go('start', { id, cameras, revision: state.revision, price: price(cameras.length, true), hidden: [1] });
  const long = sequence(s.paths[0], w, h).frames();
  await assert.rejects(request(s, long), /画幅/);
  const offCenter = sequence(s.paths[0], 1280, 720).frames();
  offCenter[1].intrinsics.cx = 800;
  await assert.rejects(request(s, offCenter), /主点/);
  const short = await go('edit', { id, param: 'count', value: 2 });
  const fixed = sequence(short.paths[0], w, h).frames();
  for (const target of fixed) target.extrinsics.position = [0, 0, 0];
  await assert.rejects(request(short, fixed), /平移/);
  assert.deepEqual(calls, []);
});
test('Mac 旧版未设置 returnDepth 的请求延用原始正文，作为 RGB 恢复', async (t) => {
  const { go, ctx, reopen, wait } = setup(t),
    { calls } = mock(t);
  const s = await go('create', { root, orbit: true, fov: 50 });
  const cameras = sequence(s.paths[0], w, h).frames().slice(0, 2);
  const id = crypto.randomUUID().toUpperCase(),
    body = {
      targetCameras: cameras,
      contextFrames: [],
      returnDepth: false,
      enhancePrompt: false,
      modelParameters: { seed: 42 },
    };
  const take = {
    id,
    cameras,
    fps: 24,
    references: [],
    prompt: '',
    seed: 42,
    enhance: false,
    terminal: false,
    done: false,
    body: Buffer.from(JSON.stringify(body)).toString('base64'),
  };
  ctx.archive.write(ctx.id, { videoPaths: [{ ...s.paths[0], takes: [take] }] });
  reopen();
  await go('resume', { id });
  const finished = await wait();
  assert.equal(finished.done, true);
  assert.equal(finished.returnDepth, undefined);
  assert.deepEqual(calls[0], {
    route: 'tasks:atlasGenerate',
    data: body,
    key: id,
    wire: JSON.stringify(body),
  });
  assert.equal(calls.filter((c) => c.route.includes('depth')).length, 0);
});

test('video Int64: exact retry, ZIP metadata, lock and rollover', async (t) => {
  const { go, ctx, wait, reopen, dir } = setup(t),
    { calls, flags } = mock(t);
  const max = '9223372036854775807';
  await go('options', { seed: max, locked: false });
  flags.noReceipt = true;
  await begin(go, true);
  const first = await wait();
  reopen();
  assert.equal((await go('state')).options.seed, 0);
  await go('resume', { id: first.id });
  await wait();
  reopen();
  const posts = calls.filter((c) => c.route === 'tasks:atlasGenerate');
  assert.equal(posts.length, 2);
  assert.equal(posts[0].wire, posts[1].wire);
  assert.ok(posts[0].wire.includes('"seed":' + max));
  assert.equal(ctx.archive.rows.get(ctx.id).videoPaths[0].takes[0].seed, max);
  dialog.showSaveDialog = async () => ({ filePath: path.join(dir, 'video-seed.zip') });
  const id = first.id,
    token = await go('beginEncode', { id });
  for (let i = 0; i < 3; i++)
    await go('encodeFrame', { id, token, index: i, bytes: new Uint8Array(w * h * 4).fill(10 * i) });
  const bytes = await go('endEncode', { token, id });
  const output = await go('export', {
    id,
    mode: 'assets',
    bytes,
    fps: ctx.archive.rows.get(ctx.id).videoPaths[0].takes[0].fps,
  });
  assert.ok(
    Buffer.from(unzipSync(fs.readFileSync(output))['scene.json'])
      .toString()
      .includes('"seed":' + max),
  );
  await go('options', { seed: max, locked: true });
  await begin(go, false);
  await wait();
  reopen();
  assert.equal((await go('state')).options.seed, max);
  await assert.rejects(go('options', { seed: '9223372036854775808' }));
});
