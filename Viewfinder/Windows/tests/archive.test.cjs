const test = require('node:test'),
  assert = require('node:assert/strict');
const fs = require('node:fs'),
  path = require('node:path'),
  os = require('node:os'),
  crypto = require('node:crypto');
const { fixture, id } = require('./fixture.cjs');
const { Archive, safeKey } = require('../dist/native/archive.js');
const hash = (data) => crypto.createHash('sha256').update(data).digest('hex');
function setup(t, issue) {
  const folder = fs.mkdtempSync(path.join(os.tmpdir(), 'viewfinder-'));
  t.after(() => fs.rmSync(folder, { recursive: true, force: true }));
  const file = path.join(folder, '中文 工程.filmscene');
  return { ...fixture(file, issue), file, out: path.join(folder, 'copy.filmscene') };
}
test('only a requested session loads its RGBD manifest, nested paths and legacy confidence', (t) => {
  const { file, session, prefix } = setup(t);
  const a = new Archive(file);
  try {
    const s = a.session(session);
    assert.equal(s.frames.length, 2);
    assert.equal(s.results.length, 3);
    assert.equal(s.frames[1].confidence, '局部/画面 1-confidence.png');
    assert.equal(a.data(prefix + s.frames[0].depth).length, 320 * 180 * 4);
    assert.throws(() => a.db.exec('DELETE FROM assets'), /readonly/);
  } finally {
    a.close();
  }
});
for (const issue of ['version', 'session', 'axes', 'escape', 'gap', 'missing'])
  test('reject ' + issue, (t) => {
    const { file, session, prefix } = setup(t, issue);
    if (['version', 'session'].includes(issue)) {
      assert.throws(() => new Archive(file));
      return;
    }
    const a = new Archive(file);
    try {
      if (issue === 'gap') assert.throws(() => a.data(prefix + '局部/0.f32'), /分块/);
      else if (issue === 'missing') assert.throws(() => a.data(prefix + '局部/画面 0.png'), /缺少/);
      else assert.throws(() => a.session(session));
    } finally {
      a.close();
    }
  });
test('reject filesystem and malformed paths', () => {
  for (const p of ['../key', '/root', 'C:/dir', 'a\\b', 'a//b', 'a/./b', '\0'])
    assert.throws(() => safeKey(p));
});
test('save independent snapshots, preserve unrelated rows and every asset, refuse aliases', async (t) => {
  const { file, out, session, chisel, frames } = setup(t);
  const before = hash(fs.readFileSync(file)),
    a = new Archive(file);
  try {
    await assert.rejects(a.saveAs(file, []), /新的文件名/);
    await assert.rejects(a.saveAs(out, [{ id: chisel, hidden: [1] }]));
    assert.equal(fs.existsSync(out), false);
    const cameras = [{ id: id(), camera: frames[1].camera }];
    await a.saveAs(out, [
      {
        id: session,
        hidden: [0],
        cameras,
        pose: { position: [1, 2, 3], target: [1, 2, 0], roll: 0, focal: 35 },
      },
    ]);
    const b = new Archive(out);
    try {
      const s = b.session(session);
      assert.deepEqual(s.hidden, [0]);
      assert.equal(s.targets[0].id, cameras[0].id);
      assert.equal(s.cameraState.focal, 35);
      assert.equal(b.rows.get(session).future.unknown, 17);
      assert.deepEqual(b.rows.get(chisel), a.rows.get(chisel));
      assert.equal(b.header.extra, 'header');
      const rows = (db) => db.prepare('SELECT * FROM assets ORDER BY path,part').all();
      assert.deepEqual(rows(a.db), rows(b.db));
    } finally {
      b.close();
    }
    assert.equal(hash(fs.readFileSync(file)), before);
  } finally {
    a.close();
  }
});

test('volume without hard links uses exclusive copy and protects existing files', async (t) => {
  const { file, out } = setup(t);
  const a = new Archive(file);
  t.mock.method(require('node:fs/promises'), 'link', async () => {
    throw Object.assign(new Error('unsupported'), { code: 'ENOTSUP' });
  });
  try {
    await a.saveAs(out, []);
    const b = new Archive(out);
    try {
      assert.deepEqual(b.header, a.header);
    } finally {
      b.close();
    }
    const before = hash(fs.readFileSync(out));
    await assert.rejects(a.saveAs(out, []), /新的文件名/);
    assert.equal(hash(fs.readFileSync(out)), before);
  } finally {
    a.close();
  }
});
