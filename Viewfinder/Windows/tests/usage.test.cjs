const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const { tmpdir } = require('node:os');
const { join } = require('node:path');
const { quote, report, period, midnight, Ledger, prices } = require('../dist/native/usage.js');
const archive = (id) => ({
  writable: true,
  rows: new Map([['s', { name: '镜头' }]]),
  header: { id },
  project: { name: '工作' },
});
const a = archive('AAAAAA01'),
  b = archive('BBBBBB01');
test('rate snapshots distinguish output, first and extra frames, independent requests and catalog-only tasks', () => {
  assert.equal(quote('pose', 64).total, 128);
  assert.equal(quote('image', 4).total, 160);
  assert.equal(quote('caption').total, 20);
  assert.equal(quote('draft').total, 500);
  assert.equal(quote('refined').total, 5000);
  assert.equal(quote('render', 97, 'RGBD').total, 1010);
  assert.equal(quote('render', 97, 'RGB').total, 808);
  assert.throws(() => quote('frameboy'));
  assert.throws(() => quote('pose', 1, 'RGBD'));
  assert.throws(() => quote('pose', 0));
});
test('ledger freezes POST price and timestamp once, retains operation/retry and recovers interrupted state', (t) => {
  const dir = fs.mkdtempSync(join(tmpdir(), 'fs-ledger-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const l = new Ledger(dir);
  const add = (id, state, e = {}, time = 10) => l.record(a, 's', { id, state, task: 'render', ...e }, time);
  add('old', 'success');
  add('old', 'submitted', { operation: 'op-before-import' });
  assert.equal(l.entries().length, 0);
  add('target', 'queued');
  add('batch', 'preparing', { targets: ['target'], prompt: 'SECRET' });
  add('batch', 'submitted', { quantity: 3 }, 50);
  add('batch', 'submitted', { quantity: 7, operation: 'op' }, 70);
  add('batch', 'success');
  add('batch', 'failed');
  assert.equal(l.entries().length, 1);
  const row = l.entries()[0];
  assert.equal(row.total, 70);
  assert.equal(row.date, 50);
  assert.equal(row.operation, 'op');
  assert.equal(row.state, 'success');
  add('retry', 'preparing', { retryOf: 'batch' });
  add('unresolved', 'submitted');
  const reopened = new Ledger(dir).entries();
  assert.equal(reopened.find((e) => e.id === 'retry').group, 'batch');
  assert.equal(reopened.find((e) => e.id === 'retry').state, 'unsent');
  assert.equal(reopened.find((e) => e.id === 'unresolved').state, 'uncertain');
  for (const f of fs.readdirSync(dir)) assert.ok(!fs.readFileSync(join(dir, f), 'utf8').includes('SECRET'));
  fs.writeFileSync(join(dir, 'bad.json'), '{');
  assert.match(new Ledger(dir).warning, /合计/);
});
test('local date presets, project collisions, stack tail, filters, groups and successful-only details', () => {
  const l = new Ledger(),
    now = new Date(2024, 2, 3, 15),
    today = midnight(now);
  assert.deepEqual(period(6, now), [+new Date(2024, 1, 1), +new Date(2024, 1, 29)]);
  for (const task of Object.keys(prices).filter((k) => k !== 'frameboy')) {
    l.record(a, 's', { task, id: task, state: 'submitted', group: 'one' }, today);
    l.record(a, 's', { task, id: task, state: 'success' }, today);
  }
  l.record(b, 's', { task: 'pose', id: 'pending', state: 'submitted' }, today - 1);
  l.record(b, 's', { task: 'pose', id: 'pending', state: 'failed' }, today - 1);
  const r = report(l.entries(), period(2, now));
  assert.equal(r.chart.length, 7);
  assert.equal(r.series.length, 8);
  assert.equal(r.series.at(-1).name, '其他');
  assert.equal(r.details.length, 12);
  assert.equal(r.groups.size, 2);
  assert.equal(
    r.chart.at(-1).bars.reduce((n, v) => n + v, 0),
    r.total,
  );
  assert.equal(r.names.get(b.header.id), '工作 · BBBBBB');
  const focus = report(l.entries(), period(2, now), ['pose'], [], midnight(now, -1), true);
  assert.equal(focus.total, 2);
  assert.equal(focus.breakdown.length, 0);
  assert.equal(focus.details.length, 1);
  assert.equal(report(l.entries(), period(2, now), [], [b.header.id]).total, 0);
});
