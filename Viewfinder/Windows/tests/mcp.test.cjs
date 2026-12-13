const test = require('node:test'),
  assert = require('node:assert/strict');
const fs = require('node:fs'),
  { join } = require('node:path'),
  { tmpdir } = require('node:os');
const client = require('./mcpClient.cjs'),
  { fixture } = require('./fixture.cjs');
test('Viewfinder stdio discovery, offline inspection and paid/edit argument gates', async (t) => {
  const d = fs.mkdtempSync(join(tmpdir(), 'vf-mcp-')),
    file = join(d, '离线.filmscene');
  const { session } = fixture(file),
    before = fs.readFileSync(file);
  const c = client(join(d, 'service.json'));
  t.after(() => {
    c.close();
    fs.rmSync(d, { recursive: true, force: true });
  });
  const list = (await c.rpc('tools/list')).tools;
  assert.equal(list.length, 15);
  assert.ok(!list.some((t) => t.name.includes('chisel')));
  assert.equal((await c.tool('get_film_scene_service_status')).running, false);
  const project = await c.tool('get_film_scene_project', { path: file });
  assert.equal(project.offline, true);
  assert.equal(project.viewfinders[0].sessionID, session);
  assert.equal(project.viewfinders[0].frames.length, 2);
  assert.deepEqual(fs.readFileSync(file), before);
  for (const name of ['render_film_scene_view', 'add_film_scene_photo', 'generate_film_scene_caption']) {
    const result = await c.raw(name, { revision: 'stale' });
    assert.match(result.content[0].text, /Missing confirmPaid/);
  }
  for (const bad of ['9223372036854775808', '1.2', '-1', 'not a number']) {
    const invalid = await c.raw('set_film_scene_settings', { revision: 'test', seed: bad });
    assert.match(invalid.content[0].text, /Invalid seed/);
  }
  const result = await c.raw('return_film_scene_edit', {
    path: file,
    revision: 'x',
    taskID: 'x',
    confirmed: true,
    rects: [{ x: 0.9, y: 0.2, width: 0.2, height: 0.1 }],
  });
  assert.match(result.content[0].text, /Rectangles/);
});
