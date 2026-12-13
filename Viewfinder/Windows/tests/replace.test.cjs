const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs'),
  path = require('node:path'),
  os = require('node:os');
const { fixture, picture } = require('./fixture.cjs');
const { buildSync } = require('esbuild');
const native = path.join(__dirname, '..', 'src', 'native');
const code = buildSync({
  stdin: {
    contents:
      "export * from './replace';export * from './replaceModel';export {references} from './references';export {Archive} from './archive';export {encodeDepth,decodeDepth} from './depth';export {usage} from './usage'",
    resolveDir: native,
  },
  platform: 'node',
  bundle: true,
  write: false,
  external: ['electron'],
  format: 'cjs',
}).outputFiles[0].text;
const bundle = { exports: {} },
  dialog = {};
new Function('module', 'require', code)(bundle, (id) => (id === 'electron' ? { dialog } : require(id)));
const { replace, replaceBusy, Archive, references, encodeDepth, decodeDepth, usage, maskDepth, rects } =
  bundle.exports;
const k = { width: 528, height: 704, cx: 264, cy: 352, fx: 520, fy: 520 };
const depth = (n) => Buffer.from(new Float32Array(k.width * k.height).fill(n).buffer);
const original = picture(k.width, k.height, false),
  edited = picture(k.width, k.height, true),
  generated = encodeDepth(depth(8), k);
const boxes = [
  { x: 0, y: 0, width: 0.25, height: 0.25 },
  { x: 0.125, y: 0.125, width: 0.375, height: 0.125 },
];
function setup(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'vf-replace-')),
    file = path.join(dir, 'test.filmscene');
  const { session: id, prefix } = fixture(file);
  const ctx = {
    archive: new Archive(file, true),
    id,
    key: () => 'local-synthetic-key',
    notify: (p) => (ctx.progress = p),
  };
  const frames = ctx.archive.session(id).frames.map((f, i) => ({
    ...f,
    image: i + '.png',
    depth: i + '.f32',
    camera: { ...f.camera, intrinsics: k },
    confidence: undefined,
    unknown: 123,
  }));
  const files = new Map([
    ['frames.json', Buffer.from(JSON.stringify(frames))],
    ['0.png', original],
    ['1.png', edited],
    ['0.f32', depth(4)],
    ['1.f32', depth(5)],
  ]);
  ctx.archive.write(
    id,
    {
      'viewfinderMedia.referenceFrames': 'frames.json',
      'viewfinderMedia.caption': { text: '已存描述', stale: false },
      'viewfinderMedia.importedPrompt': '场景原文',
    },
    files,
  );
  const before = globalThis.fetch,
    calls = [],
    ops = new Map(),
    flags = {};
  globalThis.fetch = async (url, init) => {
    const u = new URL(url);
    assert.ok(['api.atlas.worldlabs.ai', 'test.invalid'].includes(u.hostname));
    const p = u.pathname.replace('/api/v2/', ''),
      body = init.body ? JSON.parse(init.body) : undefined;
    const send = (data, status = 200) => new Response(JSON.stringify(data), { status });
    if (u.hostname === 'test.invalid') {
      assert.equal(init.headers?.['WLT-Api-Key'], undefined);
      if (flags.download && p === '/depth') return send({}, 503);
      return new Response(p === '/depth' ? generated : original);
    }
    const key = init.headers['Idempotency-Key'];
    calls.push({ p, body, key, wire: p.startsWith('tasks:') ? init.body : undefined });
    if (p === 'assets') {
      if (flags.pause)
        return new Promise((_, reject) =>
          init.signal.addEventListener('abort', () => reject(Error('abort'))),
        );
      return send({ id: 'a' + calls.length });
    }
    if (p.startsWith('tasks:')) {
      if (flags.reject) return send({}, flags.reject);
      if (flags.uncertain) throw Error('offline');
      ops.set(key, { p, body });
      return send({ id: key });
    }
    if (p.endsWith(':createReadUrl'))
      return send({ readUrl: 'https://test.invalid/' + p.split('/')[1].split(':')[0] });
    const operation = p.split('/')[1].split(':')[0],
      op = ops.get(operation);
    assert.ok(op);
    if (flags.offline) return send({}, 503);
    const response = op.p.endsWith('ComposePrompt')
      ? { enhancedPrompt: '绿色远山' }
      : {
          frames: [
            {
              camera: flags.mismatch ? frames[1].camera : op.body.targetCameras[0],
              imageAsset: { assetId: 'rgb' },
              depth: { depthAsset: { assetId: 'depth' }, confidenceAsset: { assetId: 'confidence' } },
            },
          ],
        };
    return send({ id: operation, done: true, response });
  };
  t.after(() => {
    globalThis.fetch = before;
    ctx.archive.close();
    fs.rmSync(dir, { recursive: true, force: true });
  });
  const reopen = (writable = true) => {
    ctx.archive.close();
    ctx.archive = new Archive(file, writable);
  };
  const submit = {
    index: 0,
    referenceID: 'photo:1.png',
    rects: boxes,
    seed: 18,
    locked: false,
    bytes: edited,
    confirmPaid: true,
  };
  const run = (action, data = {}) => replace(ctx, action, { index: 0, ...data });
  return {
    ctx,
    run,
    reopen,
    file,
    dir,
    frames,
    submit,
    prefix,
    flags,
    calls,
    job: () => ctx.archive.rows.get(id).replacements.at(-1),
    tasks: () => calls.filter((c) => c.p.startsWith('tasks:')),
    current: () => ctx.archive.session(id).frames[0],
  };
}
test('replacement masks normalized rectangle union in raw, gzip and linear EXR depth, without changing RGB', async (t) => {
  const s = setup(t),
    a = s.ctx.archive;
  a.write(
    s.ctx.id,
    {},
    new Map([
      ['compressed.gz', require('node:zlib').gzipSync(depth(4))],
      ['old.exr', encodeDepth(depth(4), k)],
    ]),
  );
  for (const f of [
    s.frames[0],
    { ...s.frames[0], depth: 'compressed.gz' },
    { ...s.frames[0], linear: 'old.exr' },
  ]) {
    const raw = decodeDepth(maskDepth(s.ctx, f, rects(boxes)), k).raw;
    const z = (x, y) => raw.readFloatLE((x + y * k.width) * 4);
    assert.deepEqual(
      [z(0, 0), z(200, 100), z(200, 30), z(264, 150), z(1, 176), z(10, 703)],
      [0, 0, 4, 4, 4, 4],
    );
  }
  assert.doesNotThrow(() =>
    maskDepth(
      s.ctx,
      s.frames[0],
      rects([
        [
          [1, 1],
          [-1, -1],
        ],
      ]),
    ),
  );
  assert.deepEqual(a.data(s.prefix + '0.png'), original);
  assert.deepEqual(a.data(s.prefix + '0.f32'), depth(4));
});
test('A + C at B: caption fallback, one frozen target, grouped depths, explicit adopt, stable ID, undo preserves newly generated results', async (t) => {
  const s = setup(t),
    { ctx, run, submit } = s;
  const one = await run('submit', submit),
    r = s.job(),
    body = s.tasks()[0].body;
  assert.equal(body.prompt, '已存描述');
  assert.equal(body.returnDepth, true);
  assert.equal(body.enhancePrompt, false);
  assert.deepEqual(body.targetCameras, [s.frames[0].camera]);
  assert.deepEqual(
    body.contextFrames.map((f) => f.camera),
    [s.frames[1].camera, s.frames[0].camera],
  );
  assert.deepEqual(
    Buffer.from(
      s.calls.find((_, i) => 'a' + (i + 1) === body.contextFrames[1].imageAsset.assetId).body.asset.base64,
      'base64',
    ),
    edited,
  );
  assert.equal(r.job.id, one.id);
  assert.deepEqual(r.rects[0], [
    [0, 0],
    [0.25, 0.25],
  ]);
  assert.equal(s.current().image, '0.png');
  assert.deepEqual(JSON.parse(Buffer.from(r.job.body, 'base64')), body);
  const two = await run('regenerate', { id: one.id, confirmPaid: true });
  assert.notEqual(s.job().job.targets[0].seed, 18);
  let status = await run('status');
  assert.deepEqual(
    status.items.map((i) => i.version),
    ['original', 'edited', 'generated', 'generated'],
  );
  assert.equal(status.items[1].id, two.id);
  await run('adopt', { id: one.id, version: 'edited' });
  assert.equal(s.current().image, r.editedImage);
  assert.equal(s.current().depth, r.generated.depth);
  assert.equal(s.current().unknown, 123);
  assert.equal(s.current().replacementIdentity, 'photo:0.png');
  assert.deepEqual(s.current().camera, s.frames[0].camera);
  await run('regenerate', { id: two.id, confirmPaid: true });
  status = await run('status');
  assert.equal(status.items[1].id, one.id);
  assert.equal(status.current, 1);
  await references(ctx, 'undo');
  assert.equal(s.current().image, '0.png');
  assert.equal((await run('status')).history.length, 3);
  await references(ctx, 'redo');
  assert.equal(s.current().image, r.editedImage);
  assert.equal((await run('status')).history.length, 3);
  await run('adopt', { id: two.id, version: 'generated' });
  assert.equal((await run('status')).current, 3);
  await run('adopt', { id: one.id, version: 'original' });
  assert.equal(s.current().image, '0.png');
  s.reopen();
  assert.equal((await run('status')).items[1].id, one.id);
  assert.equal(fs.readFileSync(s.file).includes('local-synthetic-key'), false);
});
test('caption uses only C and optional text, resumes accepted job, Agent path, locked seed and manual prompt round trip', async (t) => {
  const s = setup(t),
    path = 'edits/' + require('node:crypto').randomUUID() + '.png';
  s.ctx.archive.write(s.ctx.id, {}, new Map([[path, edited]]));
  s.flags.offline = true;
  await assert.rejects(s.run('caption', { path, prompt: '山峰', confirmPaid: true }), /503/);
  const [job] = (await s.run('status')).unfinished;
  assert.ok(job.operation);
  s.reopen();
  s.flags.offline = false;
  assert.equal(
    (await s.run('resumeCaption', { signature: job.signature, confirmPaid: true })).prompt,
    '绿色远山',
  );
  assert.equal(s.tasks().length, 1);
  assert.deepEqual(Object.keys(s.tasks()[0].body.frames[0]), ['imageAsset']);
  assert.equal(s.tasks()[0].body.prompt, '山峰');
  const one = await s.run('submit', { ...s.submit, path, bytes: undefined, prompt: '雪夜', locked: true });
  assert.equal(s.tasks().at(-1).body.prompt, '雪夜');
  await s.run('regenerate', { id: one.id, confirmPaid: true });
  assert.equal(s.job().job.targets[0].seed, 18);
  const ledger = (await usage(null, 'list')).entries.filter((j) => j.sessionID === s.ctx.id);
  assert.deepEqual(
    ledger.map((j) => [j.task, j.state, j.total]),
    [
      ['caption', 'success', 20],
      ['render', 'success', 50],
      ['render', 'success', 50],
    ],
  );
});
test('unknown receipt cannot be cancelled; same idempotency key and bytes survive replay rejection, restart, camera mismatch and download failure', async (t) => {
  const s = setup(t);
  s.flags.uncertain = true;
  await assert.rejects(s.run('submit', s.submit), /待确认/);
  const id = s.job().job.id,
    again = () => s.run('resume', { id, confirmPaid: true });
  await assert.rejects(s.run('discard', { id }), /已提交/);
  assert.equal(s.tasks().length, 1);
  s.reopen();
  s.flags.uncertain = false;
  s.flags.reject = 429;
  await assert.rejects(again(), /待确认/);
  s.flags.reject = 0;
  s.flags.mismatch = true;
  await assert.rejects(again(), /机位/);
  s.flags.mismatch = false;
  s.flags.download = true;
  await assert.rejects(again(), /503/);
  s.reopen();
  s.flags.download = false;
  await again();
  assert.equal(s.tasks().length, 3);
  for (const event of s.tasks()) assert.deepEqual(event, s.tasks()[0]);
  assert.equal(s.current().image, '0.png');
  assert.ok(s.job().generated);
});
test('only unsent work can be discarded, rejection is terminal, no cancel path submits another POST', async (t) => {
  const s = setup(t);
  s.flags.pause = true;
  const pending = s.run('submit', s.submit);
  assert.equal(replaceBusy(s.ctx.archive), true);
  const id = s.job().job.id;
  await s.run('discard', { id });
  assert.equal((await pending).cancelled, true);
  assert.equal(s.tasks().length, 0);
  assert.equal((await s.run('status')).history.length, 0);
  assert.equal(s.ctx.archive.has(s.prefix + 'replacements/' + id + '/masked.exr'), false);
  s.flags.pause = false;
  s.flags.reject = 402;
  await assert.rejects(s.run('submit', s.submit), /402/);
  assert.equal(s.job().job.terminal, true);
  await assert.rejects(s.run('resume', { id: s.job().job.id, confirmPaid: true }), /结束/);
  assert.equal(s.tasks().length, 1);
});
test('guard hidden / collocated references, stale card, wrong size, missing consent and read-only mode before any network access', async (t) => {
  const s = setup(t),
    { ctx, run, submit } = s;
  for (const d of [
    { confirmPaid: false },
    { cameraKey: 'stale' },
    { referenceID: 'photo:0.png' },
    { rects: [] },
    { seed: -2 },
    { bytes: picture(16, 8, true) },
    { bytes: undefined, path: '../secrets' },
  ])
    await assert.rejects(run('submit', { ...submit, ...d }));
  ctx.archive.write(ctx.id, { 'viewfinderMedia.hiddenFrames': [1] });
  await assert.rejects(run('submit', submit), /参考/);
  const identical = s.frames.map((f) => ({ ...f, camera: s.frames[0].camera }));
  ctx.archive.write(
    ctx.id,
    { 'viewfinderMedia.referenceFrames': 'same.json', 'viewfinderMedia.hiddenFrames': [] },
    new Map([['same.json', Buffer.from(JSON.stringify(identical))]]),
  );
  assert.deepEqual((await run('status')).eligible, []);
  await assert.rejects(run('submit', submit), /参考/);
  s.reopen(false);
  await assert.rejects(run('submit', submit), /工作副本/);
  dialog.showSaveDialog = async () => ({ filePath: path.join(s.dir, 'export.png') });
  await run('export');
  assert.deepEqual(fs.readFileSync(path.join(s.dir, 'export.png')), original);
  assert.equal(s.calls.length, 0);
});
test('adopt follows a reordered card, respects inherited locks, preserves current name and pose, and rejects changed calibration', async (t) => {
  const s = setup(t),
    { ctx, run, submit } = s;
  const status = await run('status');
  const { id } = await run('submit', submit);
  const targetID = status.targetID;
  const moved = structuredClone(s.frames[0]);
  moved.label = '调整后的机位';
  moved.camera.extrinsics.position = [1, 2, 3];
  const sceneHierarchy = {
    nodes: [
      { id: 'group:1', kind: 'group', name: '组', hidden: false, locked: true },
      { id: targetID, kind: 'photo', name: moved.label, hidden: false, locked: false, parent: 'group:1' },
    ],
    solo: [],
  };
  ctx.archive.write(
    ctx.id,
    { sceneHierarchy, 'viewfinderMedia.referenceFrames': 'reordered.json' },
    new Map([['reordered.json', Buffer.from(JSON.stringify([s.frames[1], moved]))]]),
  );
  const adopt = () => run('adopt', { id, targetID, version: 'generated' });
  await assert.rejects(adopt(), /解锁/);
  sceneHierarchy.nodes[0].locked = false;
  ctx.archive.write(ctx.id, { sceneHierarchy });
  await adopt();
  const frames = ctx.archive.session(ctx.id).frames;
  assert.equal(frames[0].image, '1.png');
  assert.equal(frames[1].label, moved.label);
  assert.deepEqual(frames[1].camera, moved.camera);
  assert.equal(frames[1].image, s.job().generated.image);
  frames[1].camera.intrinsics.fx += 1;
  ctx.archive.write(
    ctx.id,
    { 'viewfinderMedia.referenceFrames': 'different.json' },
    new Map([['different.json', Buffer.from(JSON.stringify(frames))]]),
  );
  await assert.rejects(run('adopt', { id, targetID, version: 'original' }), /标定/);
});

test('locked replacement replays and regenerates with the original maximum numeric seed', async (t) => {
  const s = setup(t),
    max = '9223372036854775807';
  const args = { ...s.submit, seed: max, locked: true };
  s.flags.uncertain = true;
  await assert.rejects(s.run('submit', args));
  const id = s.job().job.id;
  s.reopen();
  s.flags.uncertain = false;
  await s.run('resume', { id, confirmPaid: true });
  await s.run('regenerate', { id, confirmPaid: true });
  s.reopen();
  assert.equal(s.tasks().length, 3);
  assert.equal(s.tasks()[0].wire, s.tasks()[1].wire);
  for (const post of s.tasks()) assert.ok(post.wire.includes('"seed":' + max));
  assert.equal(s.job().job.targets[0].seed, max);
  await assert.rejects(s.run('submit', { ...args, seed: '9223372036854775808' }));
});
