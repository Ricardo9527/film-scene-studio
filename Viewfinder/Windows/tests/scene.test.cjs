const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const { tmpdir } = require('node:os');
const { join } = require('node:path');
const { Archive } = require('../dist/native/archive.js');
const { scene, scenePaths, sceneInfo, saveScenePaths } = require('../dist/native/scene.js');
const { fixture, id: uuid } = require('./fixture.cjs');

function setup(t) {
  const dir = fs.mkdtempSync(join(tmpdir(), 'fs-tree-')),
    file = join(dir, 'tree.filmscene');
  const { session: id, prefix } = fixture(file);
  const archive = new Archive(file, true);
  t.after(() => {
    archive.close();
    fs.rmSync(dir, { recursive: true, force: true });
  });
  return {
    archive,
    id,
    prefix,
    file,
    run: (action, data) => scene({ archive, id }, action, data),
    row: () => archive.rows.get(id),
  };
}
const q = [0, 0, 0, 1];
const pose = (x = 0) => ({ position: [x, 0, 0], quaternion: q, coordinateSystem: 'rub' });
const tr = (x, scale = [1, 1, 1]) => ({ ...pose(x), scale });
const move = (run, ids, id, mode = 'child') => run('move', { ids, drop: { id, mode } });
const transform = (run, id, x, scale) =>
  run('transform', { ids: [id], changes: [{ id, origin: [0, 0, 0], transform: tr(x, scale) }] });
test('nested selection, hierarchy order, cycles, ancestor protection, effective visibility, Solo and reopen', async (t) => {
  const { archive, id, run, file, row } = setup(t);
  const {
    nodes: [{ id: a }, { id: b }],
  } = await run('list');
  const {
    selected: [g],
  } = await run('group');
  const {
    selected: [sub],
  } = await run('group', { ids: [g] });
  await move(run, [a], sub);
  assert.deepEqual(sceneInfo(archive, id).order, [1, 0]);
  await assert.rejects(move(run, [g], a), /自身/);
  await move(run, [g, a], b, 'above');
  assert.deepEqual(sceneInfo(archive, id).order, [0, 1]);
  await run('lock', { ids: [a] });
  await assert.rejects(run('delete', { ids: [g] }), /锁定/);
  await assert.rejects(transform(run, g, 3), /锁定/);
  await run('toggle', { ids: [g] });
  assert.deepEqual(sceneInfo(archive, id).hidden, [0]);
  assert.deepEqual((await run('solo', { ids: [a] })).hidden, [1]);
  assert.deepEqual((await run('toggle', { ids: [b] })).hidden, []);
  assert.deepEqual(row().viewfinderMedia.hiddenFrames, [1]);
  const readonly = new Archive(file);
  try {
    assert.deepEqual(sceneInfo(readonly, id).hidden, [1]);
    await assert.rejects(scene({ archive: readonly, id }, 'delete', { ids: [b] }), /工作副本/);
  } finally {
    readonly.close();
  }
  assert.deepEqual((await run('solo', { ids: [] })).hidden, [0]);
  await run('lock', { ids: [a] });
  await run('ungroup', { ids: [sub] });
  assert.equal((await run('list')).nodes.find((n) => n.id === a).parent, g);
});
test('one frame hierarchy transform bakes scaled Z, preserves camera state, undo and redo use immutable manifests', async (t) => {
  const { archive, id, run, prefix, row } = setup(t);
  archive.write(id, { cameraState: { frameIndex: 1, selectedFrames: [1], position: [9, 9, 9] } });
  const {
    nodes: [{ id: a }, { id: b }],
  } = await run('list');
  await move(run, [b], a);
  const {
    selected: [g],
  } = await run('group');
  await move(run, [a, b], g);
  const before = row().viewfinderMedia.referenceFrames;
  const result = await transform(run, g, 5, [2, 3, 4]);
  assert.deepEqual(result.frames[1].camera.extrinsics.position, [8, 0, 0]);
  assert.equal(result.frames[0].camera.intrinsics.fx, 480);
  assert.equal(result.frames[0].camera.intrinsics.fy, 320);
  assert.equal(result.frames[0].focusDistance, 16);
  assert.equal(archive.data(prefix + result.frames[0].depth).readFloatLE(0), 16);
  assert.equal(archive.data(prefix + result.frames[1].depth).readFloatLE(0), 20);
  const after = row().viewfinderMedia.referenceFrames;
  await run('undo');
  assert.equal(row().viewfinderMedia.referenceFrames, before);
  assert.equal(archive.session(id).frames[1].focusDistance, 5);
  await run('redo');
  assert.equal(row().viewfinderMedia.referenceFrames, after);
  await transform(run, g, 8, [2, 3, 4]);
  assert.equal(archive.session(id).frames[0].depth, result.frames[0].depth);
  assert.deepEqual(row().cameraState.position, [9, 9, 9]);
  await run('rename', { ids: [b], name: '  参考照  ' });
  assert.equal(archive.session(id).frames[1].label, '参考照');
  assert.deepEqual((await run('undo')).selected, [b]);
  assert.equal(archive.session(id).frames[1].label, '镜头 2');
  await run('redo');
  assert.equal(archive.session(id).frames[1].label, '参考照');
  assert.deepEqual(row().future, { unknown: 17 });
});
test('duplicate subtree, paste to root, independent IDs, delete and restore, no partial writes for bad scales', async (t) => {
  const { archive, id, run, row } = setup(t);
  const {
    nodes: [{ id: a }, { id: b }],
  } = await run('list');
  await move(run, [b], a);
  const cloned = await run('duplicate', { ids: [a, b] });
  assert.equal(cloned.frames.length, 4);
  assert.equal(new Set(cloned.nodes.map((n) => n.id)).size, 4);
  await run('copy', { ids: [b] });
  const result = await run('paste');
  assert.equal(result.nodes.find((n) => n.id === result.selected[0]).parent, undefined);
  assert.equal((await run('delete', { ids: [a] })).frames.length, 3);
  await run('undo');
  assert.equal(archive.session(id).frames.length, 5);
  const before = JSON.stringify(row());
  await assert.rejects(transform(run, a, 1, [1, 0, 2]), /缩放/);
  assert.equal(JSON.stringify(row()), before);
});
test('manual path key relocation and independent camera preserve world pose/FOV, path order and locks', async (t) => {
  const { archive, id, run, row } = setup(t);
  const {
    selected: [path],
    paths: [p],
  } = await run('path', { pose: pose(1), fov: 73 });
  const first = 'camera:' + p.keys[0].id;
  await transform(run, path, 5, [2, 2, 2]);
  const {
    selected: [key],
  } = await run('camera', { ids: [path], pose: pose(9) });
  assert.equal(row().videoPaths[0].keys[1].pose.position[0], 3);
  await move(run, [key], first, 'above');
  assert.equal(row().videoPaths[0].keys[0].pose.position[0], 3);
  await run('copy', { ids: [key] });
  const detached = (await run('paste')).paths.find((p) => p.sceneSingle);
  assert.equal(detached.fov, 73);
  assert.equal(detached.keys[0].pose.position[0], 9);
  await move(run, [key], undefined, 'root');
  assert.equal(row().videoPaths[0].keys.length, 1);
  assert.equal(row().sceneHierarchy.nodes.find((n) => n.id === key).camera.pose.position[0], 9);
  await run('lock', { ids: [first] });
  assert.equal(scenePaths(archive, id)[0].sceneParentLocked, true);
  assert.throws(() => saveScenePaths(archive, id, [{ ...row().videoPaths[0], count: 61 }]), /锁定/);
  await run('toggle', { ids: [first] });
  assert.equal(scenePaths(archive, id)[0].keys[0].hidden, true);
});
test('history preserves latest takes, does not duplicate output or delete a pending path', async (t) => {
  const { archive, id, run, row } = setup(t);
  const {
    selected: [path],
  } = await run('orbit', { pose: pose(0), fov: 55 });
  const [p] = row().videoPaths;
  saveScenePaths(archive, id, [{ ...p, count: 60 }], p.id);
  const take = { id: uuid(), done: true, terminal: true };
  archive.write(id, { videoPaths: [{ ...row().videoPaths[0], takes: [take], selected: take.id }] });
  await run('undo');
  assert.equal(row().videoPaths[0].count, 120);
  assert.equal(row().videoPaths[0].selected, take.id);
  await run('duplicate', { ids: [path] });
  assert.deepEqual(row().videoPaths[1].takes, []);
  await run('undo');
  archive.write(id, {
    videoPaths: [{ ...row().videoPaths[0], takes: [{ id: uuid(), done: false, terminal: false }] }],
  });
  await assert.rejects(run('delete', { ids: [path] }), /视频任务/);
});
test('legacy Orbit flattens sampled cameras and keeps child pose, sample edits and inherited state', async (t) => {
  const { archive, id, run, row } = setup(t);
  const {
    selected: [path],
    nodes: [photo],
  } = await run('orbit', { pose: pose(), fov: 60 });
  const sample = { id: uuid(), pose: pose(7), hidden: false };
  const sampleID = 'camera:' + sample.id;
  const tree = structuredClone(row().sceneHierarchy);
  tree.nodes[0].parent = sampleID;
  tree.nodes.push({
    id: sampleID,
    kind: 'camera',
    name: '旧环绕采样',
    hidden: true,
    locked: true,
    parent: path,
  });
  archive.write(id, { sceneHierarchy: tree, videoPaths: [{ ...row().videoPaths[0], keys: [sample] }] });
  const result = await run('list');
  assert.equal(result.nodes.find((n) => n.id === photo.id).parent, path);
  assert.equal(result.paths[0].keys[0].hidden, true);
  assert.equal(result.paths[0].keys[0].pose.position[0], 7);
  assert.equal(
    result.nodes.some((n) => n.id === sampleID),
    false,
  );
  assert.equal(result.paths[0].sceneParentLocked, true);
});

test('delete last references, undo, redo and preserve the original header photo', async (t) => {
  const { archive, id, row, run } = setup(t);
  archive.write(id, { 'viewfinderMedia.firstPhoto': 'history.png' });
  const ids = (await run('list')).nodes.map((n) => n.id);
  assert.equal((await run('delete', { ids })).frames.length, 0);
  assert.equal(row().viewfinderMedia.emptyContext, true);
  assert.equal(row().viewfinderMedia.firstPhoto, undefined);
  assert.equal((await run('undo')).frames.length, 2);
  assert.equal(row().viewfinderMedia.firstPhoto, 'history.png');
  assert.equal(row().viewfinderMedia.emptyContext, undefined);
  assert.equal((await run('redo')).frames.length, 0);
});
test('attached video editing updates descendants once and key selection restores active path', async (t) => {
  const { archive, id, row, run } = setup(t);
  const {
    nodes: [{ id: a }],
  } = await run('list');
  const {
    paths: [first],
    nodes,
  } = await run('path', { pose: pose(1), fov: 53 });
  const key = nodes.find((n) => n.kind === 'camera').id;
  await run('orbit', { pose: pose(2) });
  await move(run, [a], key);
  await run('select', { ids: [key] });
  assert.equal(row().videoSelection, first.id);
  await run('keys', { keys: [first.keys[0].id], poses: [pose(3)] });
  assert.deepEqual(archive.session(id).frames[0].camera.extrinsics.position, [2, 0, 0]);
  await run('undo');
  assert.deepEqual(archive.session(id).frames[0].camera.extrinsics.position, [0, 0, 0]);
});
test('one chronological undo journal for append, tree rename, path, ROI and reference visibility', async (t) => {
  const { append, references } = require('../dist/native/references.js');
  const { splats } = require('../dist/native/splats.js');
  const { archive, id, run, row } = setup(t);
  const ctx = {
    archive,
    id,
    key: () => {
      throw Error('offline');
    },
    notify: () => {},
  };
  const initial = archive.session(id);
  const photo = { ...initial.frames[0], label: '追加照片', sceneID: uuid() };
  append(ctx, { frames: [photo], hidden: [], splats: [], assets: new Map() }, '新照片');
  const added = (await run('list')).nodes[2].id;
  await run('rename', { ids: [added], name: '第三机位' });
  const region = { frame: pose(), halfExtents: [1, 2, 3] };
  await splats(ctx, 'region', { region });
  await run('path', { pose: pose(3), fov: 61 });
  await references(ctx, 'visibility', { indices: [1], hidden: true });
  assert.deepEqual(archive.session(id).hidden, [1]);
  await run('undo');
  assert.deepEqual(archive.session(id).hidden, []);
  await references(ctx, 'undo');
  assert.equal(row().videoPaths.length, 0);
  await run('undo');
  assert.equal(row().splatRegion, null);
  await references(ctx, 'undo');
  assert.equal(archive.session(id).frames[2].label, '追加照片');
  await references(ctx, 'undo');
  assert.deepEqual(archive.session(id).frames, initial.frames);
  assert.equal((await run('list')).canUndo, false);
  assert.equal((await references(ctx, 'status')).redo, true);
  await splats(ctx, 'redo');
  assert.equal(archive.session(id).frames.length, 3);
  await run('redo');
  assert.equal(archive.session(id).frames[2].label, '第三机位');
  await references(ctx, 'redo');
  assert.deepEqual(row().splatRegion, region);
  await run('redo');
  assert.equal(row().videoPaths[0].fov, 61);
  await references(ctx, 'redo');
  assert.deepEqual(archive.session(id).hidden, [1]);
  await run('undo');
  await splats(ctx, 'region', { region: null });
  assert.equal((await references(ctx, 'status')).redo, false);
  assert.equal((await run('list')).canRedo, false);
});
test('undo from another panel preserves later captions, Splat selection, camera and generation fields', async (t) => {
  const { commit, references } = require('../dist/native/references.js');
  const { archive, id, run, row } = setup(t);
  const ctx = { archive, id };
  const media = row().viewfinderMedia;
  commit(ctx, { viewfinderMedia: { ...media, hiddenFrames: [0] }, generation: { waiting: [] } }, new Map(), [
    'generation',
  ]);
  await run('group');
  const latest = {
    ...row().viewfinderMedia,
    splat: 'scan.spz',
    previousSplats: [],
    caption: { text: '新描述', stale: false },
  };
  archive.write(id, {
    viewfinderMedia: latest,
    generation: { waiting: [], seed: 112 },
    cameraState: { ...pose(5), target: [0, 0, -1], roll: 0, focal: 45 },
  });
  await references(ctx, 'undo');
  await run('undo');
  assert.equal(row().viewfinderMedia.splat, 'scan.spz');
  assert.equal(row().viewfinderMedia.caption.text, '新描述');
  assert.equal(row().generation.seed, 112);
  assert.deepEqual(row().cameraState.position, [5, 0, 0]);
  assert.deepEqual(archive.session(id).hidden, []);
});
test('scaling a legacy photo with an inferred EXR never reuses its unscaled depth for generation', async (t) => {
  const { archive, id, run, prefix } = setup(t);
  const { encodeDepth, decodeDepth } = require('../dist/native/depth.js');
  const frame = archive.session(id).frames[0],
    k = frame.camera.intrinsics;
  const inferred = frame.image.replace(/\.png$/, '-depth.exr');
  const previous = encodeDepth(archive.data(prefix + frame.depth), k);
  archive.write(id, {}, new Map([[inferred, previous]]));
  assert.equal(archive.session(id).frames[0].linear, inferred);
  const {
    nodes: [photo],
  } = await run('list');
  const {
    frames: [scaled],
  } = await transform(run, photo.id, 1, [2, 2, 2]);
  assert.notEqual(scaled.linear, inferred);
  assert.equal(archive.data(prefix + scaled.depth).readFloatLE(0), 8);
  assert.equal(
    decodeDepth(archive.data(prefix + scaled.linear), scaled.camera.intrinsics).raw.readFloatLE(0),
    8,
  );
  assert.equal((await run('undo')).frames[0].linear, inferred);
  assert.deepEqual(archive.data(prefix + inferred), previous);
});
