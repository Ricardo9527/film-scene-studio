'use strict'

const { test } = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const os = require('node:os')
const { randomUUID } = require('node:crypto')
const { execFileSync } = require('node:child_process')
const { DatabaseSync } = require('node:sqlite')
const { zipSync, unzipSync } = require('fflate')
const { createStorage } = require('../src/storage.cjs')
const { workspace, marker } = require('../src/storage-zip.cjs')
const { backupVersion } = require('../src/storage-backup.cjs')

function setup(t) {
  const root = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), 'studio-archive-')))
  const storage = createStorage()
  t.after(async () => {
    await storage.close()
    fs.rmSync(root, { force: true, recursive: true })
  })
  const file = name => path.join(root, name + '.filmscene')
  return { root, storage, file, project: file('中文 工程'), directory: path.join(root, '备份') }
}

function zip(label = '第一页', ids = ['a', 'b'], level = 0) {
  const map = {}
  const photos = ids.map(id => {
    const file = 'media/' + id + '/url'
    map[file] = Buffer.alloc(1048591, id.charCodeAt(0))
    return { id, url: 'internal/' + file, exr: 'abcdef'.repeat(1000) }
  })
  const project = { current: 'scene', name: label, id: 'live', scenes: {
    scene: { cams: [], paths: [], photoPose: {}, models: [] }
  } }
  map['manifest.json'] = Buffer.from(JSON.stringify({ product: 'Film Scene · 交互原型', version: 2, project, photos }))
  return Buffer.from(zipSync(map, { level }))
}

function edit(file, action) {
  const db = new DatabaseSync(file)
  try { return action(db) } finally { db.close() }
}
function readDoc(db) { return JSON.parse(Buffer.from(db.prepare("SELECT json FROM manifest WHERE key='project'").get().json)) }
function exact(a, b) { assert.equal(Buffer.compare(a, b), 0) }

test('first save, copy, ordinary save and release keep independent revisions and native assets', async t => {
  const { storage, project, file } = setup(t)
  const first = zip(), second = zip('修改', ['b'])
  const initial = await storage.save({ path: project, bytes: first })
  await storage.release(initial.revision)
  edit(project, db => {
    assert.equal(db.prepare('PRAGMA application_id').get().application_id, 0x4653434e)
    assert.equal(db.prepare('PRAGMA user_version').get().user_version, 1)
    const doc = readDoc(db)
    doc.extension = { unknown: [1, 2, 3] }
    doc.int64 = JSON.rawJSON('9223372036854775807')
    db.prepare("UPDATE manifest SET json=? WHERE key='project'").run(Buffer.from(JSON.stringify(doc)))
    db.prepare("INSERT INTO assets VALUES ('native/raw',0,?)").run(Buffer.from('immutable'))
    db.exec('DROP TABLE save_revision')
  })
  const { revision, bytes } = await storage.open(project)
  exact(first, bytes)
  const before = fs.readFileSync(project)
  const copy = await storage.save({ revision, bytes: second, copy: true, path: file('副本') })
  exact(before, fs.readFileSync(project))
  assert.equal(copy.revision, null)
  exact((await storage.open(copy.path)).bytes, second)
  await assert.rejects(storage.save({ revision, bytes: first, path: copy.path, copy: true }), { code: 'EEXIST' })
  const result = await storage.save({ revision, bytes: second, path: project })
  assert.notEqual(result.revision, revision)
  await assert.rejects(storage.save({ revision, bytes: first, path: project }), { code: 'ESTALE' })
  await storage.release(result.revision)
  await assert.rejects(storage.save({ revision: result.revision, bytes: first, path: project }), { code: 'ESTALE' })
  edit(project, db => {
    assert.equal(db.prepare('SELECT workspace FROM save_revision').get().workspace, 1)
    assert.ok(Buffer.from(db.prepare("SELECT json FROM manifest WHERE key='project'").get().json).includes('9223372036854775807'))
    assert.deepEqual(readDoc(db).extension, { unknown: [1, 2, 3] })
    exact(db.prepare("SELECT bytes FROM assets WHERE path='native/raw'").get().bytes, Buffer.from('immutable'))
    const lengths = db.prepare('SELECT length(bytes) AS n FROM assets WHERE path=? ORDER BY part').all(workspace).map(r => r.n)
    assert.deepEqual(lengths.slice(0, 4), [0, 0, 0, 0])
    assert.ok(lengths.includes(1048576))
    assert.ok(lengths.includes(6000))
  })
  exact((await storage.open(project)).bytes, second)
})

test('failed commit rolls back, retry succeeds, stale and legacy writers cannot overwrite each other', async t => {
  const { storage, project, file, directory } = setup(t)
  const bytes = zip('同步', [])
  const { revision } = await storage.save({ path: project, bytes })
  const other = await storage.open(project)
  const lock = new DatabaseSync(project)
  try {
    lock.exec('BEGIN; SELECT * FROM manifest')
    await assert.rejects(storage.save({ path: project, revision, bytes: zip('锁定', []) }))
  } finally { lock.close() }
  exact((await storage.open(project)).bytes, bytes)
  const next = await storage.save({ path: project, revision, bytes })
  await assert.rejects(storage.save({ path: project, revision: other.revision, bytes }), { code: 'ESTALE' })
  edit(project, db => db.prepare('UPDATE assets SET bytes=zeroblob(length(bytes)) WHERE path=? AND part=0').run(workspace))
  const before = fs.readFileSync(project)
  for (const target of [project, file('不可拷贝')]) {
    await assert.rejects(storage.save({ path: target, revision: next.revision, bytes }), { code: 'ESTALE' })
  }
  await assert.rejects(storage.backup({ revision: next.revision, directory }), { code: 'ESTALE' })
  assert.ok(!fs.existsSync(file('不可拷贝')))
  exact(before, fs.readFileSync(project))
})

test('missing parts, bad data, invalid ZIP, unsupported schemas and orphan journals do not replace projects', async t => {
  const { storage, project, file } = setup(t)
  const bytes = zip()
  const { revision } = await storage.save({ path: project, bytes })
  const bad = Buffer.from(bytes)
  bad[1024] ^= 1
  const missing = unzipSync(bytes)
  delete missing['media/a/url']
  for (const content of [bad, zipSync(missing), Buffer.alloc(0), zipSync({ 'manifest.json': Buffer.from('{}') })]) {
    await assert.rejects(storage.save({ path: project, revision, bytes: content }))
  }
  exact((await storage.open(project)).bytes, bytes)
  const orphan = file('待恢复')
  fs.writeFileSync(orphan + '-journal', 'journal')
  await assert.rejects(storage.save({ path: orphan, bytes }))
  assert.ok(!fs.existsSync(orphan))
  for (const [i, sql] of [
    'DELETE FROM assets WHERE part=1', 'DELETE FROM assets', 'PRAGMA application_id=0',
    'PRAGMA user_version=2', "UPDATE save_revision SET token='bad'", 'DELETE FROM manifest',
    "UPDATE assets SET bytes=x'00' WHERE part=2"
  ].entries()) {
    const target = file(String(i))
    fs.copyFileSync(project, target)
    edit(target, db => db.exec(sql))
    const snapshot = fs.readFileSync(target)
    await assert.rejects(storage.open(target))
    await assert.rejects(storage.save({ path: target, bytes }))
    exact(snapshot, fs.readFileSync(target))
  }
})

test('stored backup, draft backup, independent recovery, marker removal and expired-version protection', async t => {
  const { root, directory, storage, project } = setup(t)
  const bytes = zip('原版', [], 6)
  assert.equal(await storage.backup({ directory, name: '没有绑定' }), null)
  const { revision, id } = await storage.save({ path: project, bytes })
  const backup = await storage.backup({ directory, revision, name: '场景:01' })
  const before = fs.readFileSync(backup.path)
  const restored = await storage.open(backup.path, { backupDirectory: directory, projectDirectory: root })
  assert.notEqual(restored.id, id)
  assert.equal(restored.restoredID, restored.id)
  exact(restored.bytes, bytes)
  const second = await storage.restore({ path: backup.path, directory: root })
  assert.notEqual(restored.path, second)
  await assert.rejects(storage.restore({ path: backup.path, directory }))
  const committed = await storage.save({ path: restored.path, revision: restored.revision, bytes: zip('恢复', []) })
  assert.equal(committed.restoredID, undefined)
  edit(restored.path, db => assert.equal(db.prepare('SELECT 1 FROM assets WHERE path=?').get(marker), undefined))
  exact(before, fs.readFileSync(backup.path))
  const draft = await storage.backup({ directory, name: '临时', fallbackID: '1', bytes })
  exact((await storage.open(draft.path)).bytes, bytes)
  const saved = []
  for (let i = 0; i < 9; i++) {
    const result = await storage.backup({ directory, name: '临时', fallbackID: '2', bytes })
    saved.push(result.path)
    if (i === 0) fs.appendFileSync(result.path, 'user edited')
  }
  assert.ok(fs.existsSync(saved[0]))
  assert.ok(!fs.existsSync(saved[1]))
  assert.ok(!fs.existsSync(saved[2]))
  assert.ok(saved.slice(-6).every(v => fs.existsSync(v)))
  assert.ok(fs.existsSync(draft.path))
})

test('retention keeps one copy per day in addition to the last six, for seven calendar days', async t => {
  const { directory } = setup(t)
  const copies = []
  for (let i = 0; i < 15; i++) {
    const now = new Date(2026, 11, Math.min(i + 1, 9), 12, i)
    const result = await backupVersion(directory, 'same', '工程', file => fs.writeFileSync(file, 'archive'), now)
    copies.push(result.path)
  }
  assert.deepEqual(copies.map(v => fs.existsSync(v)), [false, false, ...Array(6).fill(true), false, ...Array(6).fill(true)])
})

test('legacy sessions are read-only, including native photos and archived Chisel assets', async t => {
  const { storage, project, file } = setup(t)
  const bytes = zip('新版', [])
  const { revision } = await storage.save({ path: project, bytes })
  await storage.release(revision)
  const id = randomUUID().toUpperCase()
  edit(project, db => {
    db.exec('DELETE FROM assets; DROP TABLE save_revision')
    const doc = readDoc(db)
    delete doc.lastOpenedSessionByTool
    doc.sessions = [id]
    const row = { id, name: '机位', createdAt: doc.createdAt, updatedAt: doc.updatedAt, tool: 'chisel',
      viewfinderMedia: { referenceFrames: 'frames/frames.json' }, generation: { caption: { body: 'secret' } } }
    db.prepare("UPDATE manifest SET json=? WHERE key='project'").run(Buffer.from(JSON.stringify(doc)))
    db.prepare('INSERT INTO manifest VALUES (?,?)').run(id, Buffer.from(JSON.stringify(row)))
    const set = (key, value) => db.prepare('INSERT INTO assets VALUES (?,0,?)').run('sessions/' + id + '/' + key, Buffer.from(value))
    set('chisel/original.scene', 'chisel')
    set('frames/frames.json', JSON.stringify([{ label: '机位', image: 'rgb.png', depth: 'd', camera: { extrinsics: {} } }]))
    set('frames/rgb.png', [137, 80, 78, 71])
    set('frames/linear.exr', 'exr')
  })
  const raw = fs.readFileSync(project)
  const old = await storage.open(project)
  assert.equal(old.readOnly, true)
  assert.equal(old.kind, 'native')
  assert.equal(old.bytes.includes('secret'), false)
  const session = JSON.parse(old.bytes).sessions[0]
  assert.equal(session.chiselZip, Buffer.from('chisel').toString('base64'))
  assert.equal(session.frames[0].exr, Buffer.from('exr').toString('base64'))
  await assert.rejects(storage.save({ revision: old.revision, path: project, bytes }))
  const fresh = await storage.save({ revision: old.revision, path: file('转存'), bytes })
  assert.equal(fresh.kind, 'archive')
  exact(fs.readFileSync(project), raw)
  edit(fresh.path, db => assert.equal(db.prepare('SELECT count(*) n FROM manifest').get().n, 2))
})

test('optional Mac ProjectStorage → Windows → Mac ProjectStorage → Windows', {
  skip: !process.env.FS_STORAGE_SAMPLE || process.platform !== 'darwin'
}, async t => {
  const { root, storage, file } = setup(t)
  fs.copyFileSync(process.env.FS_STORAGE_SAMPLE, file('source'), fs.constants.COPYFILE_EXCL)
  const source = await storage.open(file('source'))
  assert.equal(source.kind, 'archive')
  const windows = await storage.save({ revision: source.revision, path: file('windows'), bytes: source.bytes })
  const parts = unzipSync(source.bytes)
  const manifest = JSON.parse(Buffer.from(parts['manifest.json']))
  const current = manifest.project.scenes[manifest.project.current]
  current.name = 'Windows 机位复核'
  parts['manifest.json'] = Buffer.from(JSON.stringify(manifest))
  const changed = zipSync(parts, { level: 0 })
  const edited = await storage.save({ path: file('edited'), revision: windows.revision, bytes: changed })
  await storage.release(edited.revision)
  execFileSync('/bin/bash', [path.join(__dirname, 'storage-mac.sh'), root], { stdio: 'inherit' })
  const mac = await storage.open(file('mac'))
  exact(mac.bytes, changed)
  assert.equal(mac.id, source.id)
  assert.equal((await storage.inspect(file('mac'))).active.name, 'Windows 机位复核')
  // Mac rewrites the exact same ZIP. Its part boundaries should still
  // match the incremental writer, including long inline depth runs.
  edit(file('mac'), db => {
    db.prepare('ATTACH DATABASE ? AS edited').run(file('edited'))
    const mismatch = db.prepare(`SELECT count(*) AS n FROM main.assets a
      FULL OUTER JOIN edited.assets e USING(path,part) WHERE a.bytes IS NOT e.bytes`).get()
    assert.equal(mismatch.n, 0)
  })
})

test('host upload files, offline MCP summary, binding validation, simultaneous writers and replaced files', async t => {
  const { storage, root, project, file, directory } = setup(t)
  const uploadPath = path.join(root, 'host.tmp')
  const bytes = zip('首版', [])
  fs.writeFileSync(uploadPath, bytes)
  const first = await storage.save({ uploadPath, path: project })
  assert.equal(await storage.validate(first.revision), true)
  const before = fs.readFileSync(project)
  const summary = await storage.inspect(project)
  assert.deepEqual(summary.active, { sessionID: 'scene', name: 'scene', tool: 'studio', cameraCount: 0, modelCount: 0, pathCount: 0 })
  assert.equal(summary.projectID, first.id)
  assert.equal(summary.offline, true)
  assert.equal(summary.project, path.parse(project).name)
  assert.equal(summary.assetCount, 0)
  exact(fs.readFileSync(project), before)
  const stored = await storage.backup({ directory, uploadPath, revision: first.revision })
  exact((await storage.open(stored.path)).bytes, bytes)
  const saves = await Promise.allSettled([1, 2].map(() => storage.save({ path: project, revision: first.revision, uploadPath })))
  assert.equal(saves[0].status, 'fulfilled')
  assert.equal(saves[1].reason.code, 'ESTALE')
  await assert.rejects(storage.validate(first.revision), { code: 'ESTALE' })
  await assert.rejects(storage.validate(undefined), { code: 'ESTALE' })
  const revision = saves[0].value.revision
  assert.equal(await storage.validate(revision), true)
  fs.copyFileSync(project, file('新内容'))
  try { fs.renameSync(file('新内容'), project) }
  catch (error) {
    // Windows may refuse the rename while SQLite owns a file handle.
    if (process.platform !== 'win32' || !['EPERM', 'EBUSY', 'EACCES'].includes(error.code)) throw error
    return
  }
  await assert.rejects(storage.validate(revision), { code: 'ESTALE' })
  await assert.rejects(storage.save({ revision, path: project, uploadPath }), { code: 'ESTALE' })
})

test('SQLite hot journal is untouched by offline inspection and recovered by the editor', async t => {
  const { storage, project } = setup(t)
  const bytes = zip()
  const { revision } = await storage.save({ path: project, bytes })
  await storage.release(revision)
  // Exit the child in the middle of a transaction, after dirty pages spill.
  execFileSync(process.execPath, ['-e', `
    const db = new (require('node:sqlite').DatabaseSync)(process.argv[1])
    db.exec('PRAGMA cache_size=2; BEGIN IMMEDIATE; DELETE FROM manifest; DELETE FROM assets')
    process.exit(0)`, project])
  assert.ok(fs.existsSync(project + '-journal'))
  await assert.rejects(storage.inspect(project))
  await assert.rejects(storage.open(project, { readOnly: true }))
  assert.ok(fs.existsSync(project + '-journal'))
  const recovered = await storage.open(project)
  assert.ok(!fs.existsSync(project + '-journal'))
  exact(recovered.bytes, bytes)
})

test('read-only previews and legacy projects cannot write back, even with a valid revision', async t => {
  const { storage, project, file } = setup(t)
  const bytes = zip('只读预览', [])
  const initial = await storage.save({ path: project, bytes })
  await storage.release(initial.revision)
  const saved = fs.readFileSync(project)
  const preview = await storage.open(project, { readOnly: true })
  assert.equal(preview.readOnly, true)
  await assert.rejects(storage.save({ path: project, revision: preview.revision, bytes }))
  const target = await storage.save({ path: file('编辑版'), revision: preview.revision, bytes, copy: false })
  assert.equal(target.readOnly, false)
  exact(saved, fs.readFileSync(project))
})
