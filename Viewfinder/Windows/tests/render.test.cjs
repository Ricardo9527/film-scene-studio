const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs'),
  os = require('node:os'),
  path = require('node:path');
const { service, route, key, rgb, camera } = require('./mock.cjs');
const workspace = fs.mkdtempSync(path.join(os.tmpdir(), 'fs-render-'));
test.after(() => fs.rmSync(workspace, { force: true, recursive: true }));
// Bundle once, as in the main process. Reference undo history lives in a module-local WeakMap.
const outfile = path.join(workspace, 'entry.cjs');
require('esbuild').buildSync({
  stdin: {
    contents:
      "export * from './render'; export * from './archive'; export * from './cloud'; export * from './usage'; export * from './references';",
    resolveDir: path.join(__dirname, '../src/native'),
  },
  platform: 'node',
  format: 'cjs',
  bundle: true,
  alias: { electron: require.resolve('electron') },
  external: [require.resolve('electron')],
  outfile,
});
const { render, renderBusy, renderBudget, Cloud, Archive, createProject, references, usage } = require(
  outfile,
);
const shot = (x) => ({ ...camera, extrinsics: { ...camera.extrinsics, position: [x, 1, 3] } });
const paid = { confirmPaid: true };
const photo = { original: rgb, crop: rgb, position: [0.25, 0.5], label: '场景照' };
const anchor = { x: 2, z: -3, yaw: Math.PI / 2 };
async function setup(t) {
  const mock = await service(),
    restore = route(mock.url),
    base = global.fetch;
  const file = path.join(workspace, crypto.randomUUID() + '.filmscene');
  const id = createProject(file, rgb, {
    name: '试拍',
    crop: 'data:image/png;base64,' + rgb.toString('base64'),
    position: [0.5, 0.5],
    format: '16:9',
    caption: false,
  });
  const updates = [],
    ctx = { id, archive: new Archive(file, true), key: () => key, notify: (p) => updates.push(p) };
  const wait = () =>
    t.waitFor(() => assert.equal(renderBusy(ctx.archive), false), { timeout: 15000, interval: 10 });
  t.after(async () => {
    await wait();
    ctx.archive.close();
    mock.stop();
    restore();
  });
  const cloud = new Cloud(ctx.archive, ctx.key, () => {});
  cloud.resume(id);
  await t.waitFor(() => assert.equal(cloud.busy, false), { timeout: 10000, interval: 5 });
  assert.equal(ctx.archive.session(id).frames.length, 1);
  const call = (action, data) => render(ctx, action, data);
  const status = () => call('status');
  const reopen = () => {
    ctx.archive.close();
    ctx.archive = new Archive(file, true);
  };
  const view = () => ctx.archive.session(id);
  const actions = () => mock.calls.filter((v) => v.url === '/tasks:atlasGenerate');
  // Extend the existing one-image fixture with the returned camera for every target.
  global.fetch = async (url, options) => {
    const response = await base(url, options);
    if (!response.ok || !String(url).endsWith(':wait')) return response;
    const op = await response.json();
    const job = actions().find(
      (j) => j.body.targetCameras.length > 1 && j.header === ctx.archive.rows.get(id).generation?.batch?.id,
    );
    if (job && op.response?.frames?.length === 1)
      op.response.frames = job.body.targetCameras.map((camera) => ({ ...op.response.frames[0], camera }));
    if (op.response && mock.flags.terminal) {
      delete op.response;
      op.error = { code: 13 };
      mock.flags.terminal = false;
    }
    return Response.json(op);
  };
  return { ...mock, ctx, call, status, wait, view, actions, updates, reopen, file };
}
test('Mac view budgets and separate depth route', () => {
  assert.deepEqual(renderBudget(11, 1, '16:9'), { widest: 12, limit: 79, separateDepth: false });
  assert.deepEqual(renderBudget(16, 32, '16:9'), { widest: 65, limit: 79, separateDepth: true });
  assert.deepEqual(renderBudget(16, 32, '9:16'), { widest: 33, limit: 127, separateDepth: true });
  assert.equal(renderBudget(111, 33, '4:3').widest, 128);
});
test('staged same-batch cameras freeze parameters, preserve next batch and cameras after reopening', async (t) => {
  const s = await setup(t);
  await s.call('stage', { camera: shot(1) });
  await assert.rejects(s.call('stage', { camera: shot(1 + 1e-7) }), /相同/);
  await s.call('stage', { camera: shot(2) });
  s.reopen();
  assert.equal((await s.status()).credits, 60);
  await assert.rejects(s.call('submit', { ...paid, credits: 50 }), /报价/);
  await assert.rejects(s.call('submit', { ...paid, hidden: [0] }), /参考/);
  assert.equal((await s.status()).staged, 2);
  await s.call('settings', { prompt: '月光', seed: 810, enhance: true });
  s.flags.delay = 160;
  const a = await s.call('submit', paid);
  assert.equal(a.settings.seed, 811);
  assert.equal(a.targets.length, 2);
  await s.call('settings', { prompt: '日光', locked: true });
  await s.call('submit', { ...paid, camera: shot(3) });
  assert.equal((await s.status()).targets.at(-1).status, '已排队');
  await s.wait();
  assert.deepEqual(
    s
      .actions()
      .map((v) => [
        v.body.prompt,
        v.body.modelParameters.seed,
        v.body.targetCameras.length,
        v.body.contextFrames.length,
      ]),
    [
      ['月光', 810, 2, 1],
      ['日光', 811, 1, 1],
    ],
  );
  assert.equal((await s.status()).saved?.text, '日光');
  assert.deepEqual(
    s.view().frames.map((f) => f.camera.extrinsics.position[0]),
    [0, 1, 2, 3],
  );
  assert.ok(
    s
      .view()
      .frames.slice(1)
      .every((f) => f.source === 'generated'),
  );
  assert.deepEqual(
    (await usage(null, 'list')).entries
      .filter((e) => e.sessionID === s.ctx.id && e.task === 'render')
      .map((e) => [e.total, e.state]),
    [
      [60, 'success'],
      [50, 'success'],
    ],
  );
  assert.ok(!fs.readFileSync(s.file).includes(key));
});
test('operation, timestamp and request survive network interruption, download resumes without submitting twice', async (t) => {
  const s = await setup(t);
  s.flags.uncertain = true;
  await s.call('submit', { ...paid, camera: shot(3) });
  await s.wait();
  const first = (await s.status()).batch;
  assert.ok(first.failure);
  s.reopen();
  s.flags.pause = true;
  await s.call('resume', { ...paid, kind: 'batch' });
  await s.wait();
  const ack = (await s.status()).batch;
  assert.equal(ack.started, first.started);
  assert.ok(ack.operation);
  assert.equal(s.actions()[0].header, s.actions()[1].header);
  assert.deepEqual(s.actions()[0].body, s.actions()[1].body);
  s.reopen();
  s.flags.download = true;
  await s.call('resume', { kind: 'batch' });
  await s.wait();
  const polls = s.calls.filter((c) => c.url.endsWith(':wait')).length;
  s.reopen();
  await s.call('resume', { kind: 'batch' });
  await s.wait();
  assert.equal(s.calls.filter((c) => c.url.endsWith(':wait')).length, polls);
  assert.equal(s.actions().length, 2);
  assert.equal(s.view().frames.length, 2);
});
test('terminal retry gets a fresh key, removed in-flight target is ignored', async (t) => {
  const s = await setup(t);
  s.flags.terminal = true;
  await s.call('stage', { camera: shot(1) });
  await s.call('stage', { camera: shot(2) });
  await s.call('submit', paid);
  await s.wait();
  const first = (await s.status()).batch;
  assert.equal(first.terminal, true);
  assert.equal(first.credits, 60);
  await assert.rejects(s.call('resume', { kind: 'batch' }), /确认/);
  s.flags.delay = 175;
  await s.call('resume', { kind: 'batch', ...paid });
  await t.waitFor(async () => assert.ok((await s.status()).batch.operation));
  assert.notEqual((await s.status()).batch.id, first.id);
  await s.call('remove', { id: (await s.status()).targets[0].id });
  await s.wait();
  assert.deepEqual(
    s.view().frames.map((f) => f.camera.extrinsics.position[0]),
    [0, 2],
  );
});
test('caption reuses enhanced prompt, import visibility marks stale, generated visibility leaves it unchanged', async (t) => {
  const s = await setup(t);
  await s.call('settings', { prompt: '原文' });
  await s.call('caption', paid);
  await s.wait();
  assert.equal((await s.status()).saved.text, '彩色摄影棚');
  await assert.rejects(s.call('settings', { prompt: '新原文' }), /清除/);
  await s.call('submit', { ...paid, camera: shot(4) });
  await s.wait();
  assert.equal(s.actions()[0].body.enhancePrompt, false);
  assert.equal(s.actions()[0].body.prompt, '彩色摄影棚');
  for (const [index, hidden, stale] of [
    [1, true, false],
    [0, true, true],
    [0, false, false],
  ]) {
    await references(s.ctx, 'visibility', { index, hidden });
    assert.equal((await s.status()).saved.stale, stale);
  }
  s.flags.terminal = true;
  await s.call('caption', paid);
  await s.wait();
  assert.equal((await s.status()).saved.text, '彩色摄影棚');
  await s.call('settings', { clearCaption: true, prompt: '新原文' });
  assert.equal((await s.status()).saved, undefined);
  assert.equal((await s.status()).settings.prompt, '新原文');
});
test('append is atomic across a bad pose, resume, anchor composition, undo and redo', async (t) => {
  const s = await setup(t);
  await assert.rejects(s.call('append', { ...paid, anchor, path: '/tmp/example.png' }), /选取/);
  await assert.rejects(s.call('append', { ...paid, anchor, photos: Array(65).fill(photo) }), /1–64/);
  s.flags.badIndex = 1;
  await s.call('append', { ...paid, anchor, photos: [photo, photo] });
  await s.wait();
  assert.equal(s.view().frames.length, 1);
  assert.ok((await s.status()).append.failure);
  s.reopen();
  s.flags.badIndex = -1;
  await s.call('resume', { kind: 'append' });
  await s.wait();
  const frames = s.view().frames;
  assert.equal(frames.length, 3);
  assert.deepEqual(frames[2].camera.extrinsics.position.map(Math.round), [5, 1, -4]);
  assert.ok(Math.abs(frames[1].camera.extrinsics.quaternion[1] - Math.SQRT1_2) < 1e-8);
  for (const f of frames.slice(1))
    for (const k of ['original', 'crop', 'image', 'depth', 'linear'])
      assert.ok(s.ctx.archive.has('sessions/' + s.ctx.id + '/' + f[k]));
  await references(s.ctx, 'undo');
  assert.equal(s.view().frames.length, 1);
  assert.equal((await s.status()).append, undefined);
  await references(s.ctx, 'redo');
  assert.equal(s.view().frames.length, 3);
  assert.equal(s.calls.filter((v) => v.url === '/tasks:images2PosedRGBD').length, 2);
});
test('cancelled append drops late results and does not enqueue a second task', async (t) => {
  const s = await setup(t);
  s.flags.delay = 200;
  await s.call('append', { ...paid, anchor, photos: [photo] });
  await t.waitFor(async () => assert.ok((await s.status()).append.operation));
  await s.call('cancel', { kind: 'append' });
  await new Promise((resolve) => setTimeout(resolve, 225));
  assert.equal(s.view().frames.length, 1);
  assert.equal((await s.status()).append, undefined);
  assert.equal(s.calls.filter((c) => c.url.endsWith(':cancel')).length, 1);
});
test('single intake persists crop and anchor, split IPC refuses missing photos before charging', async (t) => {
  const s = await setup(t);
  const token = crypto.randomUUID();
  await s.call('stagePhoto', { token, index: 0, photo });
  await assert.rejects(s.call('append', { ...paid, token, count: 2, anchor }), /裁切/);
  assert.equal(s.calls.filter((v) => v.url === '/tasks:images2PosedRGBD').length, 1);
  s.flags.pause = true;
  await s.call('append', { ...paid, token, count: 1, anchor, credits: 2 });
  await s.wait();
  s.reopen();
  const p = s.ctx.archive.rows.get(s.ctx.id).pendingPhoto;
  assert.deepEqual(p.position, photo.position);
  assert.deepEqual(p.anchor, anchor);
  assert.ok(p.operationID);
  await s.call('resume', { kind: 'append' });
  await s.wait();
  assert.deepEqual(s.view().frames.at(-1).camera.extrinsics.position.map(Math.round), [5, 1, -3]);
  assert.equal(s.calls.filter((v) => v.url === '/tasks:images2PosedRGBD').length, 2);
});
test('caption count boundary and delayed promptUsed cannot overwrite later prompt changes', async (t) => {
  const s = await setup(t);
  await s.call('settings', { prompt: '原文' });
  s.flags.delay = 100;
  await s.call('submit', { camera: shot(7), ...paid });
  await s.call('settings', { prompt: '改稿' });
  await s.wait();
  assert.equal((await s.status()).saved, undefined);
  assert.equal((await s.status()).settings.prompt, '改稿');
  const frames = Array.from({ length: 33 }, (_, i) => ({ ...s.view().frames[0], label: '重复 ' + i }));
  s.ctx.archive.write(
    s.ctx.id,
    { 'viewfinderMedia.referenceFrames': 'batch.json' },
    new Map([['batch.json', Buffer.from(JSON.stringify(frames))]]),
  );
  await assert.rejects(s.call('caption', paid), /1–32/);
  await s.call('caption', { ...paid, hidden: [0] });
  await s.wait();
  assert.equal(s.calls.find((v) => v.url === '/tasks:atlasComposePrompt').body.frames.length, 32);
  assert.equal((await s.status()).saved.text, '彩色摄影棚');
});

test('first append marks a legacy automatic caption stale and undo restores the initial input set', async (t) => {
  const s = await setup(t);
  s.ctx.archive.write(s.ctx.id, { 'viewfinderMedia.caption': { text: '旧场景', stale: false } });
  await s.call('append', { ...paid, anchor, photos: [photo] });
  await s.wait();
  assert.deepEqual((await s.status()).saved, { text: '旧场景', stale: true });
  await references(s.ctx, 'undo');
  assert.equal((await s.status()).saved.stale, false);
  await references(s.ctx, 'redo');
  assert.equal((await s.status()).saved.stale, true);
});

test('render Int64: cross 2^53, wrap at Int.max, replay exactly and retain locked seed', async (t) => {
  const s = await setup(t);
  const max = '9223372036854775807';
  await s.call('settings', {
    seed: Number.MAX_SAFE_INTEGER,
    prompt: '文字 "seed":9223372036854775807 保留',
    enhance: false,
  });
  await s.call('submit', { ...paid, camera: shot(2) });
  await s.wait();
  s.reopen();
  assert.equal((await s.status()).settings.seed, '9007199254740992');
  await s.call('settings', { seed: '9223372036854775806' });
  await s.call('submit', { ...paid, camera: shot(3) });
  await s.wait();
  s.reopen();
  assert.equal((await s.status()).settings.seed, max);
  s.flags.uncertain = true;
  await s.call('submit', { ...paid, camera: shot(4) });
  await s.wait();
  s.reopen();
  assert.equal((await s.status()).settings.seed, 0);
  const job = s.ctx.archive.rows.get(s.ctx.id).generation.batch;
  assert.ok(
    Buffer.from(job.body, 'base64')
      .toString()
      .includes('"seed":' + max),
  );
  await s.call('resume', { ...paid, kind: 'batch' });
  await s.wait();
  const [a, b] = s.actions().slice(-2);
  assert.equal(a.wire, b.wire);
  assert.equal(a.header, b.header);
  assert.ok(a.wire.includes('"seed":' + max));
  assert.equal(a.body.prompt, '文字 "seed":9223372036854775807 保留');
  await s.call('settings', { seed: max, locked: true });
  await s.call('stage', { camera: shot(5) });
  s.reopen();
  await s.call('submit', paid);
  await s.wait();
  s.reopen();
  assert.equal((await s.status()).settings.seed, max);
  assert.ok(
    s
      .actions()
      .at(-1)
      .wire.includes('"seed":' + max),
  );
  await assert.rejects(s.call('settings', { seed: '9223372036854775808' }));
  assert.equal((await s.status()).settings.seed, max);
});
