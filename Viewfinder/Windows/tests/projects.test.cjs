const test = require('node:test'),
  assert = require('node:assert/strict');
const { mkdtempSync, rmSync, copyFileSync, writeFileSync, linkSync, readFileSync } = require('node:fs');
const { join } = require('node:path');
const { tmpdir } = require('node:os');
const { Archive } = require('../dist/native/archive.js');
const { createEmpty, scanProjects, readEnvironmentKey, projectName } = require('../dist/native/projects.js');
const { createProject } = require('../dist/native/cloud.js');
const { fixture, picture } = require('./fixture.cjs');
function temp(t) {
  const dir = mkdtempSync(join(tmpdir(), 'vf-library-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  return dir;
}
test('directory merges valid recents and distinct copies, drops aliases, hidden, damaged and missing paths', async (t) => {
  const dir = temp(t),
    file = join(dir, '项目.filmscene'),
    copy = join(dir, '副本.filmscene');
  fixture(file);
  copyFileSync(file, copy);
  linkSync(file, join(dir, '硬链接.filmscene'));
  copyFileSync(file, join(dir, '.hidden.filmscene'));
  writeFileSync(join(dir, 'bad.filmscene'), 'invalid');
  createEmpty(join(dir, 'empty.filmscene'), '新建');
  const index = await scanProjects(dir, [copy, copy, file, join(dir, 'missing.filmscene')], true);
  assert.equal(index.entries.length, 3);
  assert.deepEqual(
    index.entries.map((e) => e.recent),
    [true, true, false],
  );
  assert.equal(index.entries[0].path.endsWith('副本.filmscene'), true);
  assert.ok((await scanProjects(join(dir, 'offline'), [file], true)).error);
  assert.throws(() => createEmpty(file, '已有工程'));
  for (const name of ['.', 'a/b', 'a.filmscene.filmscene', 'CON', 'a:'])
    assert.throws(() => projectName(name));
});
test('append, rename and remove affect only the selected session and its owned assets', (t) => {
  const dir = temp(t),
    file = join(dir, 'mixed.filmscene'),
    added = join(dir, 'extra.filmscene');
  const { chisel } = fixture(file),
    pictureData = picture(1280, 720, false);
  const id = createProject(added, pictureData, {
    name: '新增',
    position: [0.5, 0.5],
    format: '16:9',
    caption: false,
    crop: 'data:image/png;base64,' + pictureData.toString('base64'),
  });
  const open = (w) => new Archive(file, w);
  let a = open(false);
  const source = new Archive(added);
  assert.throws(() => a.changeSessions({ add: source }));
  a.close();
  a = open(true);
  const before = a.db.prepare('SELECT * FROM assets ORDER BY path,part').all();
  a.changeSessions({ add: source });
  source.close();
  a.close();
  a = open(true);
  assert.equal(a.project.sessions.length, 3);
  assert.equal(a.project.last, id);
  a.write(id, { name: '新的取景' });
  assert.equal(a.project.sessions.at(-1).name, '新的取景');
  assert.throws(() => a.changeSessions({ remove: chisel }));
  a.changeSessions({ remove: id });
  a.close();
  a = open(false);
  assert.equal(a.project.sessions.length, 2);
  assert.deepEqual(a.db.prepare('SELECT * FROM assets ORDER BY path,part').all(), before);
  a.close();
});
test('credential fallback parses only WLT_API_KEY, without reading a personal profile', () => {
  assert.equal(readEnvironmentKey('export WLT_API_KEY = "sample-test" # ignored'), 'sample-test');
  assert.equal(readEnvironmentKey('WLT_API_KEY=foo # comment'), 'foo');
  assert.throws(() => readEnvironmentKey('WLT_API_KEY="broken'));
  assert.equal(readEnvironmentKey('OTHER=x'), undefined);
});
