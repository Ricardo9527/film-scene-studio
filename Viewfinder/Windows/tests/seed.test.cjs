const { test } = require('node:test');
const assert = require('node:assert/strict');
const { readSeed, nextSeed, parseSeeds, stringifySeeds } = require('../dist/native/seed.js');
const { Archive } = require('../dist/native/archive.js');
const { fixture } = require('./fixture.cjs');
const fs = require('node:fs'),
  path = require('node:path'),
  os = require('node:os');
test('only seed tokens use decimal strings across IPC and return to numeric JSON', () => {
  const prompt = '{"seed":9223372036854775807} 00123';
  for (const seed of [
    '0',
    '1',
    '9007199254740991',
    '9007199254740992',
    '9007199254740993',
    '9223372036854775806',
    '9223372036854775807',
  ]) {
    const raw =
      '{"prompt":' +
      JSON.stringify(prompt) +
      ',"seedText":"' +
      seed +
      '","nested":[{"seed":' +
      seed +
      ',"amount":3.125}]}';
    const parsed = structuredClone(parseSeeds(raw));
    assert.equal(parsed.nested[0].seed, BigInt(seed) <= 9007199254740991n ? Number(seed) : seed);
    assert.equal(parsed.prompt, prompt);
    assert.equal(parsed.seedText, seed);
    assert.equal(stringifySeeds(parsed), raw);
  }
  assert.equal(readSeed(' 00042 '), 42);
  assert.equal(nextSeed(9007199254740991), '9007199254740992');
  assert.equal(nextSeed('9007199254740992'), '9007199254740993');
  assert.equal(nextSeed('9223372036854775807'), 0);
  for (const v of [
    '',
    -1,
    '-1',
    '+1',
    '1e8',
    '1.5',
    '9223372036854775808',
    9007199254740992,
    NaN,
    Infinity,
    null,
  ])
    assert.equal(readSeed(v), undefined);
});
test('SQLite nested paths, autosave and copies keep exact unsigned decimal tokens', async (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'seed-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const file = path.join(dir, 'seed.filmscene'),
    copy = path.join(dir, 'copy.filmscene');
  const { session: id } = fixture(file),
    a = new Archive(file, true);
  try {
    a.write(id, { viewfinderSettings: { prompt: 'seed 001', seed: '9223372036854775806' } });
    a.write(id, { 'viewfinderSettings.seed': '9223372036854775807' });
    a.write(id, { name: '保留种子' });
    await a.saveAs(copy, []);
  } finally {
    a.close();
  }
  const b = new Archive(copy);
  try {
    const row = b.db.prepare('select cast(json as text) as text from manifest where key=?').get(id);
    assert.ok(row.text.includes('"seed":9223372036854775807'));
    assert.equal(b.session(id).settings.seed, '9223372036854775807');
    assert.equal(b.session(id).settings.prompt, 'seed 001');
  } finally {
    b.close();
  }
});
