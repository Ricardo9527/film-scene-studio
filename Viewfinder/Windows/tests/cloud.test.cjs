const test = require('node:test'),
  assert = require('node:assert/strict');
const fs = require('node:fs'),
  path = require('node:path'),
  os = require('node:os');
const {
  Cloud,
  createProject,
  createMultiProject,
  createTextProject,
  Atlas,
} = require('../dist/native/cloud.js');
const { Archive } = require('../dist/native/archive.js');
const { encodeDepth, decodeDepth } = require('../dist/native/depth.js');
const { service, route, camera, rgb, key } = require('./mock.cjs');
const settings = { seed: 42, prompt: '摄影棚', locked: false, enhance: false };
async function setup(t, create) {
  const mock = await service(),
    restore = route(mock.url),
    folder = fs.mkdtempSync(path.join(os.tmpdir(), 'fs-p3-'));
  const file = path.join(folder, 'sample.filmscene');
  const id = create
    ? create(file)
    : createProject(file, rgb, {
        name: '新会话',
        format: '16:9',
        position: [0.5, 0.5],
        crop: 'data:image/png;base64,' + rgb.toString('base64'),
        caption: false,
      });
  const state = { ...mock, id, file };
  function reopen() {
    state.a?.close();
    state.a = new Archive(file, true);
    state.c = new Cloud(
      state.a,
      () => key,
      () => {},
    );
  }
  reopen();
  t.after(() => {
    restore();
    mock.stop();
    state.a.close();
    fs.rmSync(folder, { recursive: true, force: true });
  });
  state.wait = async () => {
    await t.waitFor(() => assert.equal(state.c.busy, false), { timeout: 10000, interval: 5 });
    return state.c.progress(id);
  };
  state.resume = async () => {
    state.c.resume(id);
    return state.wait();
  };
  state.reopen = reopen;
  return state;
}
test('linear Y depth converts top-down and preserves invalid samples as holes', () => {
  const k = { width: 3, height: 2, fx: 2, fy: 2, cx: 1.5, cy: 1 };
  const raw = Buffer.from(new Float32Array([1, 2, 3, 4, 5, NaN]).buffer);
  const decoded = decodeDepth(encodeDepth(raw, k), k);
  assert.deepEqual([...new Float32Array(decoded.raw.buffer)], [1, 2, 3, 4, 5, 0]);
  assert.equal(decoded.focusDistance, 5);
  assert.throws(() => decodeDepth(encodeDepth(raw, k), { ...k, width: 4 }));
});
test('interrupted submission restores identical body and key only on explicit resume', async (t) => {
  const s = await setup(t);
  s.flags.uncertain = true;
  assert.ok((await s.resume()).error);
  s.reopen();
  await s.c.cancel(s.id);
  assert.equal(s.calls.filter((c) => c.url.startsWith('/tasks:')).length, 1);
  assert.match(s.c.progress(s.id).phase, /未确认/);
  assert.equal((await s.resume()).finished, true);
  const [a, b] = s.calls.filter((c) => c.url.startsWith('/tasks:'));
  assert.equal(a.header, b.header);
  assert.deepEqual(a.body, b.body);
  assert.equal(s.a.session(s.id).frames.length, 1);
});
for (const code of [401, 402, 403, 429])
  test('rejected ' + code + ' can be withdrawn without a paid retry', async (t) => {
    const s = await setup(t);
    s.flags.reject = code;
    const p = await s.resume();
    assert.ok(p.error.includes(String(code)));
    s.reopen();
    await s.c.cancel(s.id);
    assert.equal(s.c.progress(s.id).cancelled, true);
    assert.equal(s.calls.filter((c) => c.url.startsWith('/tasks:')).length, 1);
    assert.ok(!fs.readFileSync(s.file).includes(key));
  });
test('restart continues wait, then download only, then two calibrated render targets', async (t) => {
  const s = await setup(t);
  s.flags.pause = true;
  assert.ok((await s.resume()).operation);
  s.reopen();
  s.flags.download = true;
  assert.ok((await s.resume()).error);
  const pollCount = s.calls.filter((c) => c.url.endsWith(':wait')).length;
  s.reopen();
  assert.ok((await s.resume()).finished);
  assert.equal(s.calls.filter((c) => c.url.endsWith(':wait')).length, pollCount);
  assert.equal(s.calls.filter((c) => c.url.startsWith('/tasks:')).length, 1);
  assert.throws(() => s.c.render(s.id, camera, [], settings), /平移/);
  for (const x of [1, 2]) {
    const target = structuredClone(camera);
    target.extrinsics.position[0] = x;
    s.c.render(s.id, target, [], settings);
    const p = await s.wait();
    assert.ok(!p.error, p.error);
    assert.equal(s.a.session(s.id).frames.at(-1).camera.extrinsics.position[0], x);
  }
  const renders = s.calls.filter((c) => c.url === '/tasks:atlasGenerate');
  assert.deepEqual(
    renders.map((c) => c.body.contextFrames.length),
    [1, 2],
  );
  assert.equal(renders[0].body.returnDepth, true);
  assert.ok(!s.calls.some((c) => c.url.startsWith('/blob/') && c.authenticated));
  assert.ok(!fs.readFileSync(s.file).includes(key));
});
test('cloud cancellation polls final status and never adds an output', async (t) => {
  const s = await setup(t);
  s.flags.pause = true;
  await s.resume();
  s.reopen();
  await s.c.cancel(s.id);
  assert.ok((await s.wait()).cancelled);
  assert.equal(s.a.session(s.id).frames.length, 0);
  assert.equal(s.calls.filter((c) => c.url.endsWith(':cancel')).length, 1);
});
test('large uploads always create distinct empty assets and signed PUTs carry no key', async (t) => {
  const s = await setup(t),
    api = new Atlas(key),
    bytes = Buffer.alloc(10 * 1024 * 1024);
  const a = await api.upload(bytes, 'exr'),
    b = await api.upload(bytes, 'exr');
  assert.notEqual(a.assetId, b.assetId);
  assert.ok(s.calls.filter((c) => c.url === '/assets').every((c) => !c.header));
  assert.ok(s.calls.filter((c) => c.url === '/blob/big').every((c) => !c.authenticated));
});

test('wrong returned pose cannot replace the submitted composition or add a frame', async (t) => {
  const s = await setup(t);
  await s.resume();
  const target = structuredClone(camera);
  target.extrinsics.position[0] = 2;
  s.flags.mismatch = true;
  s.c.render(s.id, target, [], settings);
  const failed = await s.wait();
  assert.match(failed.error, /机位/);
  assert.equal(s.a.session(s.id).frames.length, 1);
  s.flags.mismatch = false;
  s.reopen();
  await s.resume();
  assert.equal(s.a.session(s.id).frames.length, 2);
  assert.equal(s.calls.filter((c) => c.url === '/tasks:atlasGenerate').length, 1);
});
test('an interrupted upload can be withdrawn before any task request', async (t) => {
  const s = await setup(t);
  s.c.resume(s.id);
  await s.c.cancel(s.id);
  await s.wait();
  assert.equal(s.c.progress(s.id).cancelled, true);
  assert.equal(s.calls.filter((c) => c.url.startsWith('/tasks:')).length, 0);
});

const photoCrop = (x = 0.5) => ({
  position: [x, 0.5],
  crop: 'data:image/png;base64,' + rgb.toString('base64'),
});
test('2–64 input boundary and ordinal crops', (t) => {
  const folder = fs.mkdtempSync(path.join(os.tmpdir(), 'fs-multi-'));
  t.after(() => fs.rmSync(folder, { recursive: true, force: true }));
  for (const count of [1, 2, 64, 65]) {
    const file = path.join(folder, count + '.filmscene');
    const create = () =>
      createMultiProject(
        file,
        '多图',
        '16:9',
        Array(count).fill(rgb),
        Array.from({ length: count }, (_, i) => photoCrop(i / count)),
      );
    if (count === 1 || count === 65) {
      assert.throws(create);
      assert.ok(!fs.existsSync(file));
      continue;
    }
    const id = create(),
      a = new Archive(file);
    try {
      const inputs = a.rows.get(id).viewfinderTask.inputs;
      assert.equal(inputs.length, count);
      assert.equal(inputs.at(-1).position[0], (count - 1) / count);
    } finally {
      a.close();
    }
  }
});
test('joint pose validates the entire group and caption uses at most 16 original asset IDs', async (t) => {
  const n = 17;
  const s = await setup(t, (file) =>
    createMultiProject(file, '多图', '16:9', Array(n).fill(rgb), Array(n).fill(photoCrop())),
  );
  s.flags.badIndex = 2;
  assert.ok((await s.resume()).error);
  assert.equal(s.a.session(s.id).frames.length, 0);
  assert.equal(
    s.a.db.prepare("SELECT count(*) AS n FROM assets WHERE path LIKE '%/references/%'").get().n,
    0,
  );
  s.flags.badIndex = undefined;
  s.reopen();
  const done = await s.resume();
  assert.equal(done.finished, true, done.error);
  const poses = s.calls.filter((c) => c.url === '/tasks:images2PosedRGBD');
  assert.equal(poses.length, 1);
  assert.equal(poses[0].body.frames.length, n);
  assert.equal(poses[0].body.canonicalizeToFirstFrame, false);
  assert.deepEqual(poses[0].body.targetResolution, [1280, 720]);
  const caption = s.calls.find((c) => c.url === '/tasks:atlasComposePrompt');
  assert.deepEqual(caption.body.frames, poses[0].body.frames.slice(0, 16));
  assert.deepEqual(
    s.a.session(s.id).frames.map((f) => f.camera.extrinsics.position[0]),
    Array.from({ length: n }, (_, i) => i),
  );
});
test('text rounds keep original images and accept an older selection into the pose pipeline', async (t) => {
  const req = { prompt: '湖面', count: 2, format: '16:9' };
  const s = await setup(t, (file) => createTextProject(file, '文字', req));
  s.flags.pause = true;
  assert.ok((await s.resume()).error);
  s.reopen();
  assert.ok((await s.resume()).finished);
  assert.throws(() => s.c.text(s.id, { ...req, count: 3 }));
  s.c.text(s.id, { ...req, count: 4, prompt: '远山' });
  assert.ok((await s.wait()).finished);
  const history = s.a.session(s.id).textImages;
  assert.deepEqual(
    history.versions.map((v) => v.candidates.length),
    [2, 4],
  );
  const selection = { version: history.versions[0].id, index: 1 };
  s.c.selectText(s.id, selection);
  s.reopen();
  assert.deepEqual(s.a.session(s.id).textImages.selected, selection);
  s.c.selectText(s.id, selection, { ...photoCrop(), name: '舷窗', caption: true, format: '16:9' });
  await s.wait();
  const result = s.a.session(s.id);
  assert.equal(result.frames.length, 1);
  assert.equal(result.frames[0].original, history.versions[0].candidates[1].original);
  assert.deepEqual(result.textImages.accepted, selection);
  assert.equal(s.calls.filter((c) => c.url === '/tasks:atlasTextToImage').length, 2);
});

test('legacy single render resumes with an exact Int64 request and wraps only after success', async (t) => {
  const s = await setup(t);
  await s.resume();
  const target = structuredClone(camera);
  target.extrinsics.position[0] = 1;
  const max = '9223372036854775807';
  s.flags.uncertain = true;
  s.c.render(s.id, target, [], { ...settings, seed: max });
  assert.ok((await s.wait()).error);
  s.reopen();
  assert.equal(s.a.session(s.id).settings.seed, max);
  assert.ok((await s.resume()).finished);
  s.reopen();
  assert.equal(s.a.session(s.id).settings.seed, 0);
  const calls = s.calls.filter((c) => c.url === '/tasks:atlasGenerate');
  assert.equal(calls.length, 2);
  assert.equal(calls[0].wire, calls[1].wire);
  assert.ok(calls[0].wire.includes('"seed":' + max));
});
