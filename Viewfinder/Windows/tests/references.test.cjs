const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const { join } = require('node:path');
const { tmpdir } = require('node:os');
const { gzipSync } = require('node:zlib');
const { zipSync, unzipSync } = require('fflate');
const { encode } = require('fast-png');
const { Archive } = require('../dist/native/archive.js');
const {
  readReferences,
  appendAsset,
  saveReferences,
  createFromAsset,
  createAssetProject,
  references,
} = require('../dist/native/references.js');
const { fixture, picture } = require('./fixture.cjs');
const json = (v) => Buffer.from(JSON.stringify(v));
function setup(t, issue) {
  const dir = fs.mkdtempSync(join(tmpdir(), 'fs-references-'));
  const file = join(dir, 'original.filmscene'),
    { session: id, prefix, frames } = fixture(file, issue);
  const handles = [];
  t.after(() => {
    for (const a of handles) a.close();
    fs.rmSync(dir, { recursive: true, force: true });
  });
  const open = (path, writable = true) => {
    const a = new Archive(path, writable);
    handles.push(a);
    return a;
  };
  const archive = open(file);
  const view = () => archive.session(id),
    row = () => archive.rows.get(id);
  const run = (action, data) => references({ archive, id }, action, data);
  const zip = async (options = {}, name = 'out.zip') =>
    saveReferences(archive, view(), { splats: false, ...options }, join(dir, name));
  return { dir, id, prefix, archive, file, open, frames, view, row, run, zip };
}
function dialogs(t, open, save) {
  const key = require.resolve('electron'),
    before = require.cache[key];
  require.cache[key] = {
    loaded: true,
    exports: {
      dialog: {
        showOpenDialog: async () => ({ filePaths: open ? [open] : [] }),
        showSaveDialog: async () => ({ filePath: save }),
      },
    },
  };
  t.after(() => {
    if (before) require.cache[key] = before;
    else delete require.cache[key];
  });
}
function spz() {
  const data = Buffer.alloc(16 + 19);
  data.writeUInt32LE(0x5053474e);
  data.writeUInt32LE(2, 4);
  data.writeUInt32LE(1, 8);
  data[13] = 12;
  return gzipSync(data);
}
test('ZIP round-trip preserves RGB, top-down Z, RUB, confidence, source, caption and hidden selection', async (t) => {
  const s = setup(t);
  s.archive.write(s.id, {
    'viewfinderMedia.importedPrompt': '夜色',
    'viewfinderMedia.caption': { text: '原始描述', stale: false },
  });
  await s.run('visibility', { indices: [0], hidden: true });
  const first = await s.zip();
  assert.equal(first.frames, 1);
  const single = await readReferences(first.path);
  assert.equal(single.frames[0].source, 'generated');
  assert.deepEqual(single.frames[0].camera, s.frames[1].camera);
  assert.deepEqual(single.assets.get(single.frames[0].confidence), picture(320, 180, 1));
  const result = await s.zip({ includeHidden: true }, 'both.zip');
  const bytes = fs.readFileSync(result.path),
    entries = unzipSync(bytes);
  assert.equal(JSON.parse(Buffer.from(entries['export.json'])).spatial, 2);
  const pack = await readReferences(result.path);
  assert.deepEqual(pack.hidden, [0]);
  assert.equal(pack.prompt, '夜色');
  assert.equal(pack.caption.text, '原始描述');
  assert.deepEqual(pack.assets.get(pack.frames[0].image), picture(320, 180, 0));
  assert.equal(pack.assets.get(pack.frames[1].depth).readFloatLE(), 5);
  const path = join(s.dir, 'from-zip.filmscene'),
    id = createAssetProject(path, pack, '双机位');
  const a = s.open(path),
    ctx = { archive: a, id };
  await appendAsset(ctx, result.path);
  assert.deepEqual(a.session(id).hidden, [0, 2]);
  assert.equal(a.session(id).frames.length, 4);
  await references(ctx, 'undo');
  assert.equal(a.session(id).frames.length, 2);
  await references(ctx, 'redo');
  assert.equal(a.session(id).frames.length, 4);
  assert.deepEqual(fs.readFileSync(result.path), bytes);
  assert.throws(() => createAssetProject(path, pack, '覆盖'), /EEXIST/);
});
test('remove remaps lens, selection, hidden references and scene tree, keeps results and supports undo to empty', async (t) => {
  const s = setup(t),
    before = s.view().frames;
  const nodes = before.map((f) => ({
    id: 'photo:' + f.image,
    kind: 'photo',
    hidden: false,
    locked: false,
    name: f.label,
  }));
  s.archive.write(s.id, {
    cameraState: {
      position: [0, 1, 2],
      target: [0, 0, 0],
      roll: 0,
      focal: 35,
      frameIndex: 1,
      selectedFrames: [0, 1],
    },
    sceneHierarchy: { nodes, solo: [] },
  });
  await s.run('visibility', { indices: [1], hidden: true });
  await s.run('remove', { indices: [0] });
  assert.deepEqual(s.view().hidden, [0]);
  assert.equal(s.view().cameraState.frameIndex, 0);
  assert.deepEqual(s.view().cameraState.selectedFrames, [0]);
  assert.deepEqual(s.row().sceneHierarchy.nodes, [{ ...nodes[1], hidden: true }]);
  assert.ok(s.view().results.some((r) => r.path === before[0].image));
  await s.run('remove', { indices: [0] });
  assert.equal(s.view().scene, 'empty');
  assert.equal(s.view().cameraState.frameIndex, -1);
  await s.run('undo');
  await s.run('undo');
  assert.equal(s.view().cameraState.frameIndex, 1);
  assert.deepEqual(s.view().frames, before);
  await s.run('undo');
  assert.deepEqual(s.view().hidden, []);
  await s.run('redo');
  assert.deepEqual(s.view().hidden, [1]);
  assert.equal(s.row().future.unknown, 17);
});
test('multi-frame edits validate as a unit, update calibration and preserve original depth on undo', async (t) => {
  const s = setup(t),
    start = s.view().frames;
  const edits = start.map((_, index) => ({
    index,
    position: [0, index, 5],
    quaternion: [0, 1, 0, 0],
    fx: 310,
    fy: 311,
    cx: 162,
    cy: 93,
    scale: 2,
  }));
  await assert.rejects(s.run('edit', { changes: [edits[0], { ...edits[1], scale: 0 }] }));
  assert.deepEqual(s.view().frames, start);
  await s.run('edit', { changes: edits });
  const frame = s.view().frames[1];
  assert.deepEqual(frame.camera.extrinsics.quaternion, [0, 1, 0, 0]);
  assert.equal(frame.camera.intrinsics.fy, 311);
  assert.equal(frame.focusDistance, 10);
  assert.equal(s.archive.data(s.prefix + frame.depth).readFloatLE(), 10);
  assert.equal(s.archive.data(s.prefix + start[1].depth).readFloatLE(), 5);
  const pack = await readReferences((await s.zip()).path);
  assert.equal(pack.frames[1].focusDistance, 10);
  await s.run('undo');
  assert.deepEqual(s.view().frames, start);
});
test('same-size image replacement persists after reopen and restores independently of pose and depth', async (t) => {
  const s = setup(t),
    path = join(s.dir, 'edit.png'),
    before = s.view().frames[0];
  dialogs(t, path);
  fs.writeFileSync(path, picture(4, 8, 1));
  await assert.rejects(s.run('replace', { index: 0 }), /尺寸/);
  fs.writeFileSync(path, picture(320, 180, 1));
  await s.run('replace', { index: 0 });
  const a = s.open(s.file),
    ctx = { archive: a, id: s.id },
    edited = a.session(s.id).frames[0];
  assert.notEqual(edited.image, before.image);
  assert.equal(edited.depth, before.depth);
  const status = await references(ctx, 'status');
  assert.equal(status.versions[0][0].path, before.image);
  await assert.rejects(references(ctx, 'restore', { index: 0, path: '../other' }));
  await references(ctx, 'restore', { index: 0, path: before.image });
  assert.equal(a.session(s.id).frames[0].image, before.image);
  assert.ok(a.session(s.id).results.some((r) => r.path === edited.image));
});
test('SPZ-only creation, first RGBD append, mixed package and cancelled save', async (t) => {
  const s = setup(t),
    path = join(s.dir, 'cloud.spz');
  fs.writeFileSync(path, spz());
  dialogs(t, path, undefined);
  assert.equal(await createFromAsset(), null);
  const file = join(s.dir, 'cloud.filmscene'),
    id = createAssetProject(file, await readReferences(path), '高斯');
  const a = s.open(file),
    ctx = { archive: a, id };
  assert.equal(a.session(id).scene, 'splat');
  const solo = await saveReferences(a, a.session(id), { spatial: false }, join(s.dir, 'splat.zip'));
  assert.equal((await readReferences(solo.path)).splats.length, 1);
  await appendAsset(ctx, (await s.zip()).path);
  assert.equal(a.session(id).scene, 'references');
  const both = await saveReferences(a, a.session(id), {}, join(s.dir, 'mixed.zip'));
  const loaded = await readReferences(both.path);
  assert.equal(loaded.frames.length, 2);
  assert.deepEqual(loaded.assets.get(loaded.splats[0]), spz());
  fs.writeFileSync(path, 'not spz');
  await assert.rejects(appendAsset(ctx, path), /SPZ/);
});
test('8 and 16 bit logarithmic depth decode at both endpoints', async (t) => {
  const s = setup(t);
  for (const depth of [8, 16]) {
    const png = encode({
      width: 2,
      height: 1,
      depth,
      channels: 1,
      data: depth === 8 ? new Uint8Array([255, 0]) : new Uint16Array([65535, 0]),
    });
    const camera = {
      ...s.frames[0].camera,
      intrinsics: { width: 2, height: 1, fx: 2, fy: 2, cx: 1, cy: 0.5 },
    };
    const frame = {
      camera,
      imageAsset: { url: 'x.png' },
      depth: { logDepthAsset: { url: 'd.png' }, zMin: 1, zMax: 7 },
    };
    const path = join(s.dir, 'log.zip');
    fs.writeFileSync(path, zipSync({ 'scene.json': json([frame]), 'x.png': picture(2, 1, 0), 'd.png': png }));
    const loaded = await readReferences(path),
      grid = loaded.assets.get(loaded.frames[0].depth);
    assert.equal(grid.readFloatLE(), 1);
    assert.equal(grid.readFloatLE(4), 7);
    await assert.rejects(appendAsset(s, path), /画幅/);
  }
});
test('path traversal, missing files, CRC damage, incompatible cameras and mismatched counts leave archive intact', async (t) => {
  const s = setup(t),
    before = fs.readFileSync(s.file),
    zip = await s.zip(),
    pack = unzipSync(fs.readFileSync(zip.path)),
    bad = join(s.dir, 'bad.zip');
  const cameras = JSON.parse(Buffer.from(pack['cameras.json']));
  const attempt = async (bytes) => {
    fs.writeFileSync(bad, bytes);
    await assert.rejects(appendAsset(s, bad));
    assert.deepEqual(fs.readFileSync(s.file), before);
  };
  await attempt(zipSync({ ...pack, '../x': json({}) }));
  await attempt(zipSync({ ...pack, 'cameras.json': json([]) }));
  await attempt(
    zipSync({
      ...pack,
      'cameras.json': json(cameras.map((c) => ({ ...c, imageAsset: { url: '../escaped' } }))),
    }),
  );
  await attempt(zipSync({ ...pack, 'scene.json': json(cameras.map((c) => ({ ...c, camera: {} }))) }));
  const corrupt = Buffer.from(zipSync(pack, { level: 0 }));
  corrupt[corrupt.indexOf('机位') + 1] ^= 1;
  await attempt(corrupt);
  delete pack['002-depth.exr'];
  await attempt(zipSync(pack));
});
test('read-only export reports partial failures and protects pre-existing destination on all failures', async (t) => {
  const s = setup(t, 'missing'),
    a = s.open(s.file, false),
    view = a.session(s.id),
    target = join(s.dir, 'partial.zip');
  const ctx = { archive: a, id: s.id };
  await assert.rejects(references(ctx, 'remove', { indices: [0] }), /工作副本/);
  const result = await saveReferences(a, view, { splats: false }, target);
  assert.equal(result.frames, 1);
  assert.equal(result.failures.length, 1);
  const prior = fs.readFileSync(target);
  await assert.rejects(saveReferences(a, view, { hidden: [1], splats: false }, target), /缺少/);
  await assert.rejects(saveReferences(a, view, { splats: false }, target), /原文件/);
  assert.deepEqual(fs.readFileSync(target), prior);
});

test('Mac scene order and inherited locks survive re-export and local edits', async (t) => {
  const s = setup(t),
    frames = s.view().frames;
  const nodes = [
    { id: 'g', name: '组', kind: 'group', locked: true, hidden: false },
    { id: 'photo:' + frames[0].image, name: '前', kind: 'photo', hidden: false },
    { id: 'photo:' + frames[1].image, parent: 'g', name: '后', kind: 'photo', hidden: false },
  ];
  s.archive.write(s.id, { sceneHierarchy: { nodes, solo: [] } });
  assert.deepEqual((await s.run('status')).locked, [1]);
  await assert.rejects(s.run('remove', { indices: [1] }), /锁定/);
  const pack = await readReferences((await s.zip()).path);
  assert.deepEqual(
    pack.frames.map((f) => f.source),
    ['generated', 'input'],
  );
});
test('local 65 + 55 reference import and export retain all camera indices', async (t) => {
  const s = setup(t);
  const rgb = picture(2, 1, 0),
    d = encode({ width: 2, height: 1, depth: 8, channels: 1, data: new Uint8Array([0, 255]) });
  const makeZip = (n, start) => {
    const frames = Array.from({ length: n }, (_, i) => ({
      imageAsset: { url: 'x.png' },
      depth: { logDepthAsset: { url: 'z.png' }, zMin: 1, zMax: 3 },
      camera: {
        intrinsics: { width: 2, height: 1, fx: 2, fy: 2, cx: 1, cy: 0.5 },
        extrinsics: { ...s.frames[0].camera.extrinsics, position: [i + start, 0, 0] },
      },
    }));
    const path = join(s.dir, n + '.zip');
    fs.writeFileSync(path, zipSync({ 'cameras.json': json(frames), 'x.png': rgb, 'z.png': d }));
    return path;
  };
  const target = join(s.dir, 'many.filmscene');
  const id = createAssetProject(target, await readReferences(makeZip(65, 0)), '大场景'),
    archive = s.open(target);
  await appendAsset({ archive, id }, makeZip(55, 65));
  const exported = await saveReferences(archive, archive.session(id), {}, join(s.dir, 'combined.zip'));
  const pack = await readReferences(exported.path);
  assert.equal(pack.frames.length, 120);
  for (const [i, f] of pack.frames.entries()) assert.equal(f.camera.extrinsics.position[0], i);
});
