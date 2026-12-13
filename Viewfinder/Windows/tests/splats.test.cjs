const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs'),
  os = require('node:os'),
  path = require('node:path');
const { gzipSync, gunzipSync, zstdCompressSync } = require('node:zlib');
const { fixture, picture } = require('./fixture.cjs');
const { buildSync } = require('esbuild');
const root = path.join(__dirname, '..', 'src', 'native');
const dialog = {};
const code = buildSync({
  stdin: {
    contents:
      "export * from './splats';export * from './splatsCodec'; export {Archive} from './archive'; export {encodeDepth} from './depth';",
    resolveDir: root,
  },
  bundle: true,
  write: false,
  external: ['electron'],
  platform: 'node',
  format: 'cjs',
}).outputFiles[0].text;
const bundle = { exports: {} };
new Function('module', 'require', code)(bundle, (id) => (id === 'electron' ? { dialog } : require(id)));
const { Archive, splats, splatsBusy, selectedSpz, splatIssue, validateSpz, viewportSpz, toPly, encodeDepth } =
  bundle.exports;
function spz(version = 3) {
  const header = Buffer.alloc(version === 4 ? 32 : 16);
  header.write('NGSP');
  header.writeUInt32LE(version, 4);
  header.writeUInt32LE(1, 8);
  header[12] = 1;
  header[13] = 12;
  const pos = Buffer.alloc(version === 1 ? 6 : 9);
  if (version === 1) [0x3c00, 0xc000, 0x4200].forEach((v, i) => pos.writeUInt16LE(v, 2 * i));
  else [1, -2, 3].forEach((v, i) => pos.writeIntLE(v * 4096, 3 * i, 3));
  const attrs = [
    pos,
    Buffer.from([128]),
    Buffer.from([130, 144, 120]),
    Buffer.from([16, 32, 48]),
    Buffer.from(version < 3 ? [128, 128, 128] : [0, 0, 0, 192]),
    Buffer.from([129, 130, 131, 132, 133, 134, 135, 136, 137]),
  ];
  if (version !== 4) return gzipSync(Buffer.concat([header, ...attrs]));
  header[15] = attrs.length;
  header.writeUInt32LE(32, 16);
  const streams = attrs.map((a) => zstdCompressSync(a)),
    toc = Buffer.alloc(16 * attrs.length);
  for (const [i, a] of attrs.entries()) {
    toc.writeBigUInt64LE(BigInt(streams[i].length), 16 * i);
    toc.writeBigUInt64LE(BigInt(a.length), 16 * i + 8);
  }
  return Buffer.concat([header, toc, ...streams]);
}
test('SPZ v1–4 to RDF 3DGS PLY preserves SH, opacity, scale, permutation, rotation and v4 viewport compatibility', () => {
  for (const v of [1, 2, 3, 4]) {
    const b = spz(v);
    validateSpz(b);
    const ply = toPly(b),
      start = ply.indexOf('end_header\n') + 11;
    assert.equal(ply.length - start, 26 * 4);
    assert.match(ply.subarray(0, start).toString(), /property float f_rest_8/);
    const vals = Array.from({ length: 26 }, (_, i) => ply.readFloatLE(start + 4 * i));
    assert.deepEqual(vals.slice(0, 6), [1, 2, -3, 0, 0, 0]);
    assert.deepEqual(
      vals.slice(9, 18),
      [-1, -4, 7, -2, -5, 8, -3, -6, 9].map((k) => k / 128),
    );
    assert.ok(Math.abs(vals[18] - Math.log(128 / 127)) < 1e-6);
    assert.deepEqual(vals.slice(19, 22), [-9, -8, -7]);
    assert.ok(vals[22] > 0.999);
    assert.deepEqual(toPly(viewportSpz(b)), ply);
  }
  const decoded = gunzipSync(spz());
  decoded.writeUInt32LE(2, 8);
  for (const b of [Buffer.alloc(0), Buffer.from('fake'), gzipSync(decoded), spz(4).subarray(0, -1)])
    assert.throws(() => validateSpz(b), /SPZ/);
});
const width = 960,
  height = 720;
const k = { width, height, fx: 900, fy: 900, cx: width / 2, cy: height / 2 };
const key = 'mock-secret-splat-never-persist';
const roi = {
  frame: { position: [1, 2, 3], quaternion: [0, Math.SQRT1_2, 0, Math.SQRT1_2], coordinateSystem: 'rub' },
  halfExtents: [1, 2, 3],
};
function setup(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'fs-p4-splat-')),
    file = path.join(dir, 'sample.filmscene');
  const { session: id, frames, prefix } = fixture(file);
  const ctx = { archive: new Archive(file, true), id, key: () => key, notify: () => {} };
  const raw = Buffer.from(new Float32Array(width * height).fill(2).buffer);
  const assets = new Map();
  const f = [...frames, frames[1]].map((source, i) => {
    const image = i + '.png',
      depth = i + '.f32',
      linear = i === 0 ? '0.exr' : undefined;
    assets.set('new/' + image, picture(width, height, i));
    assets.set('new/' + depth, i === 2 ? Buffer.alloc(raw.length) : raw);
    if (linear) assets.set('new/' + linear, encodeDepth(raw, k));
    return { ...source, image, depth, linear, camera: { ...source.camera, intrinsics: k } };
  });
  assets.set('new/frames.json', Buffer.from(JSON.stringify(f)));
  ctx.archive.write(
    id,
    {
      viewfinderMedia: {
        referenceFrames: 'new/frames.json',
        importedPrompt: '原文',
        caption: { text: '增强', stale: false },
      },
    },
    assets,
  );
  const calls = [],
    flags = {};
  let asset = 0;
  const before = global.fetch;
  global.fetch = async (url, init) => {
    const route = url.split('/api/v2/').pop();
    const req = {
      route,
      key: init.headers?.['Idempotency-Key'],
      body: init.body ? JSON.parse(init.body) : {},
    };
    calls.push(req);
    const json = (body) => Response.json(body);
    if (route.startsWith('https://example.invalid/')) {
      assert.equal(init.headers?.['WLT-Api-Key'], undefined);
      if (flags.download) {
        flags.download = false;
        throw Error('offline');
      }
      return new Response(spz());
    }
    assert.equal(init.headers['WLT-Api-Key'], key);
    if (route === 'assets') return json({ id: 'asset' + ++asset });
    if (route.startsWith('tasks:')) {
      if (flags.uncertain) {
        flags.uncertain = false;
        throw Error('no reply');
      }
      if (flags.reject) return new Response('', { status: 402 });
      return json({ id: 'op' });
    }
    if (route === 'operations/op:cancel') {
      flags.cancelled = true;
      return json({});
    }
    if (route === 'operations/op:wait') {
      if (flags.pause) {
        flags.pause = false;
        throw Error('offline');
      }
      if (flags.cancelled) return json({ id: 'op', done: true, error: { code: 1 } });
      return json({
        id: 'op',
        done: true,
        response: {
          draftSplat: { assetId: 'draft' },
          refinedSplats: { 1000: { assetId: 'large' }, 100: { assetId: 'small' } },
        },
      });
    }
    if (route.endsWith(':createReadUrl')) return json({ readUrl: 'https://example.invalid/' + route });
    throw Error('Unexpected ' + route);
  };
  const go = (action, data) => splats(ctx, action, data);
  const reopen = (writable = true) => {
    ctx.archive.close();
    ctx.archive = new Archive(file, writable);
  };
  const wait = async () => {
    await t.waitFor(() => assert.equal(splatsBusy(ctx.archive), false), { timeout: 10000, interval: 5 });
    return go('list');
  };
  const start = async (mode = 'draft', usePrompt = false) => {
    const { fingerprint } = await go('status', { hidden: [] });
    return go('start', { mode, usePrompt, fingerprint, hidden: [] });
  };
  const jobs = () => ctx.archive.rows.get(id).splatJobs;
  t.after(() => {
    global.fetch = before;
    ctx.archive.close();
    fs.rmSync(dir, { recursive: true, force: true });
  });
  return { ctx, go, reopen, wait, calls, flags, start, dir, file, prefix, jobs };
}
test('read-only export and selection, revision, rename, confirmed atomic deletion and preserved future data', async (t) => {
  const { ctx, go, reopen, dir, file, prefix } = setup(t);
  const input = path.join(dir, 'room.spz');
  fs.writeFileSync(input, spz());
  dialog.showOpenDialog = async () => ({ filePaths: [input] });
  const first = (await go('import')).selected,
    second = (await go('import')).selected;
  await go('rename', { path: first, name: '室内' });
  const before = fs.readFileSync(file);
  reopen(false);
  const picked = await go('select', { path: first });
  assert.equal(selectedSpz(ctx.archive, ctx.id, picked.revision), first);
  assert.equal(selectedSpz(ctx.archive, ctx.id, 'wrong'), undefined);
  assert.equal(picked.cards.find((c) => c.path === first).name, '室内');
  const framesOnly = await go('select', { path: null });
  assert.equal(framesOnly.selected, null);
  assert.equal(framesOnly.last, first);
  for (const format of ['spz', 'ply']) {
    const out = path.join(dir, 'export.' + format);
    dialog.showSaveDialog = async () => ({ filePath: out });
    await go('export', { format, path: second });
    assert.deepEqual(fs.readFileSync(out), format === 'ply' ? toPly(spz()) : spz());
  }
  for (const action of ['region', 'import', 'start', 'delete', 'cancel', 'resume', 'rename'])
    await assert.rejects(go(action), /工作副本/);
  await assert.rejects(go('export', { format: 'spz', path: 'history.png' }), /SPZ/);
  assert.deepEqual(fs.readFileSync(file), before);
  reopen();
  await assert.rejects(go('delete', { path: first }), /确认/);
  await go('delete', { path: first, confirm: true });
  assert.equal(ctx.archive.has(prefix + first), false);
  ctx.archive.write(ctx.id, { extraReference: second });
  await go('delete', { path: second, confirm: true });
  assert.equal(ctx.archive.has(prefix + second), true);
  assert.deepEqual(ctx.archive.rows.get(ctx.id).future, { unknown: 17 });
});
test('region validation, one undo per commit, removal, input counts and draft/refined limits', async (t) => {
  const { go, ctx } = setup(t);
  await assert.rejects(go('region', { region: { ...roi, halfExtents: [1, -1, 2] } }));
  await go('region', { region: roi });
  await go('region', { region: null });
  assert.deepEqual((await go('undo')).region, roi);
  assert.equal((await go('redo')).region, null);
  const info = await go('status', { hidden: [] });
  assert.equal(info.count, 2);
  assert.equal(info.invalid.length, 1);
  assert.match((await go('status', { hidden: [1] })).draft, /至少 2/);
  const inputs = ctx.archive.session(ctx.id).frames;
  assert.equal(splatIssue(Array(32).fill(inputs[0]), 'draft'), undefined);
  assert.match(splatIssue(Array(33).fill(inputs[0]), 'draft'), /按 H/);
  assert.equal(splatIssue(Array(512).fill(inputs[0]), 'refined'), undefined);
  assert.match(splatIssue(Array(513).fill(inputs[0]), 'refined'), /512/);
  inputs[1].camera.intrinsics.width = 1280;
  assert.match(splatIssue(inputs, 'refined'), /网格/);
  await go('region', { region: roi });
  await assert.rejects(go('start', { mode: 'draft', hidden: [], fingerprint: info.fingerprint }), /已变化/);
});
test('fresh prompt, frozen ROI, ordered cameras, all refined sizes, draft omission and current selection retained', async (t) => {
  const { go, wait, start, calls, ctx, file, jobs } = setup(t);
  await go('region', { region: roi });
  await start('refined', true);
  await assert.rejects(start('draft'), /已有重建任务/);
  await go('region', { region: null });
  const result = await wait();
  assert.equal(result.selected, null);
  assert.equal(result.cards.length, 2);
  const task = calls.find((c) => c.route === 'tasks:posedImages2Splats');
  assert.equal(task.body.refine, true);
  assert.equal(task.body.prompt, '增强');
  assert.equal(task.body.enhancePrompt, false);
  assert.deepEqual(
    task.body.posedFrames.map((f) => f.camera.extrinsics.position[0]),
    [0, 1.5],
  );
  assert.deepEqual(jobs()[0].regionOfInterest, roi);
  assert.deepEqual(task.body.regionOfInterest, {
    ...roi,
    frame: {
      ...roi.frame,
      quaternion: roi.frame.quaternion.map((n) => n / Math.hypot(...roi.frame.quaternion)),
    },
  });
  assert.deepEqual(
    jobs()[0].results.map((o) => o.count),
    ['100', '1000'],
  );
  assert.deepEqual(JSON.parse(Buffer.from(jobs()[0].body, 'base64')), task.body);
  const selected = result.cards[1].path;
  await go('select', { path: selected });
  await start();
  assert.equal((await wait()).selected, selected);
  const draft = calls.filter((c) => c.route.startsWith('tasks:'))[1];
  assert.equal(draft.body.refine, false);
  for (const p of ['prompt', 'enhancePrompt', 'regionOfInterest']) assert.equal(p in draft.body, false);
  ctx.archive.write(ctx.id, { 'viewfinderMedia.caption': { text: '过期', stale: true } });
  assert.equal((await go('status', { hidden: [] })).prompt.text, '原文');
  assert.equal(fs.readFileSync(file).includes(key), false);
});
test('uncertain receipt never resubmits on cancellation and explicit resume reuses one key and exact request', async (t) => {
  const { go, wait, start, calls, flags, reopen } = setup(t);
  flags.uncertain = true;
  await start();
  const id = (await wait()).job.id;
  reopen();
  await go('cancel', { id });
  assert.equal(calls.filter((c) => c.route.startsWith('tasks:')).length, 1);
  await go('resume', { id });
  assert.equal((await wait()).job.phase, '云端已取消');
  const submissions = calls.filter((c) => c.route.startsWith('tasks:'));
  assert.deepEqual(submissions[0], submissions[1]);
  assert.equal(submissions[0].key, id);
  assert.equal(calls.filter((c) => c.route.endsWith(':cancel')).length, 1);
});
test('wait and download restart without new submission, rejected requests can be withdrawn locally', async (t) => {
  const { go, wait, start, calls, flags, reopen } = setup(t);
  flags.pause = true;
  await start();
  const j = (await wait()).job;
  assert.equal(j.operation, 'op');
  reopen();
  flags.download = true;
  await go('resume', { id: j.id });
  assert.ok((await wait()).job.download);
  reopen();
  await go('resume', { id: j.id });
  assert.equal((await wait()).cards.length, 1);
  assert.equal(calls.filter((c) => c.route.startsWith('tasks:')).length, 1);
  assert.equal(calls.filter((c) => c.route.endsWith(':wait')).length, 2);
  flags.reject = true;
  await start();
  const rejected = (await wait()).job;
  assert.match(rejected.error, /402/);
  await go('cancel', { id: rejected.id });
  assert.equal((await go('list')).job.pending, false);
  assert.equal(calls.filter((c) => c.route.startsWith('tasks:')).length, 2);
});
