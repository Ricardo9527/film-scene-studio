'use strict'

const { parentPort } = require('node:worker_threads')
const { DatabaseSync, backup: sqliteBackup } = require('node:sqlite')
const { randomUUID, createHash } = require('node:crypto')
const fs = require('node:fs')
const path = require('node:path')
const { workspace, marker, validateWorkspace, replaceWorkspace } = require('./storage-zip.cjs')
const { nativeInput } = require('./storage-native.cjs')
const { backupVersion, recoveryName } = require('./storage-backup.cjs')

const bindings = new Map()
const uuid = () => randomUUID().toUpperCase()
const uuidPattern = /^[a-f0-9]{8}(-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i
const timestamp = date => date.toISOString().replace(/\.\d{3}Z$/, 'Z')
const object = v => !!v && typeof v === 'object' && !Array.isArray(v)
const format = 0x4653434e
const conflict = () => Object.assign(Error('工程已在别处更改，请重新打开后再保存。'), { code: 'ESTALE' })

function checkPath(file) {
  if (typeof file !== 'string' || !path.isAbsolute(file) || path.extname(file).toLowerCase() !== '.filmscene') {
    throw Error('请选择 .filmscene 工程文件。')
  }
  return path.resolve(file)
}

function identity(file) {
  const info = fs.statSync(file, { bigint: true })
  if (!info.isFile()) throw Error('请选择 .filmscene 工程文件。')
  return info.dev + '/' + info.ino
}

function writable(file) {
  try {
    for (const entry of [file, path.dirname(file)]) fs.accessSync(entry, fs.constants.W_OK)
    return true
  } catch { return false }
}

function connect(file, mode = 'read') {
  const db = new DatabaseSync(file, { readOnly: mode === 'read' })
  try {
    db.exec('PRAGMA trusted_schema=OFF')
    if (mode === 'create') {
      db.exec(`PRAGMA journal_mode=DELETE;
        PRAGMA application_id=${format};
        PRAGMA user_version=1;
        CREATE TABLE manifest (key TEXT PRIMARY KEY, json BLOB NOT NULL);
        CREATE TABLE assets (path TEXT NOT NULL, part INTEGER NOT NULL, bytes BLOB NOT NULL, PRIMARY KEY(path,part))`)
    } else if (db.prepare('PRAGMA application_id').get().application_id !== format ||
               db.prepare('PRAGMA user_version').get().user_version !== 1) {
      throw Error('无法识别此 Film Scene 文件或格式版本。')
    }
    return db
  } catch (error) {
    db.close()
    throw error
  }
}

function dataVersion(db) { return db.prepare('PRAGMA data_version').get().data_version }
function assetSize(db, key) {
  let index = 0, size = 0
  for (const row of db.prepare('SELECT part,length(bytes) AS size FROM assets WHERE path=? ORDER BY part').iterate(key)) {
    if (row.part !== index++) throw Error('工程素材分块不连续。')
    size += row.size
  }
  return { count: index, size }
}

function readAsset(db, key, info = assetSize(db, key)) {
  if (!info.count) throw Error('缺少工程素材。')
  const data = Buffer.allocUnsafeSlow(info.size)
  let offset = 0
  for (const { bytes } of db.prepare('SELECT bytes FROM assets WHERE path=? ORDER BY part').iterate(key)) {
    if (!(bytes instanceof Uint8Array)) throw Error('工程素材损坏。')
    data.set(bytes, offset)
    offset += bytes.length
  }
  if (offset !== info.size) throw Error('工程素材长度不一致。')
  return data
}

function readState(db) {
  if (db.prepare("SELECT 1 FROM sqlite_schema WHERE type IN ('trigger','view')").get()) {
    throw Error('不支持带有触发器或视图的工程。')
  }
  const rows = new Map()
  const hash = createHash('sha256')
  for (const { key, json } of db.prepare('SELECT key,json FROM manifest ORDER BY key').iterate()) {
    if (!(json instanceof Uint8Array)) throw Error('工程记录损坏。')
    hash.update(key).update(json)
    const text = new TextDecoder('utf-8', { fatal: true }).decode(json)
    // Session rows are copied byte-for-byte. Header extensions may contain
    // 64-bit numbers, so retain their exact spelling when patching timestamps.
    rows.set(key, key === 'project' ? JSON.parse(text, (_, value, context) =>
      typeof value === 'number' && !Number.isSafeInteger(value) ? JSON.rawJSON(context.source) : value) : JSON.parse(text))
  }
  const doc = rows.get('project')
  const info = assetSize(db, workspace)
  // Early Windows Viewfinder files omitted this Mac-required empty map.
  // Populate it in memory only. Conversion always publishes a new database.
  if (!info.count && doc && !Object.hasOwn(doc, 'lastOpenedSessionByTool')) doc.lastOpenedSessionByTool = {}
  if (doc?.schemaVersion !== 1 || typeof doc.name !== 'string' || !uuidPattern.test(doc.id) ||
      !Number.isFinite(Date.parse(doc.createdAt)) || !Number.isFinite(Date.parse(doc.updatedAt)) ||
      !object(doc.lastOpenedSessionByTool) || !Object.values(doc.lastOpenedSessionByTool).every(v => uuidPattern.test(v)) ||
      (doc.lastOpenedSessionId != null && !uuidPattern.test(doc.lastOpenedSessionId)) ||
      !Array.isArray(doc.sessions) || doc.sessions.length !== new Set(doc.sessions).size ||
      rows.size !== doc.sessions.length + 1) throw Error('工程清单损坏或格式不受支持。')
  for (const id of doc.sessions) {
    const session = rows.get(id)
    if (!uuidPattern.test(id) || session?.id?.toUpperCase() !== id.toUpperCase() ||
        typeof session.name !== 'string' || !['viewfinder', 'chisel', 'relight', 'splatToMesh'].includes(session.tool) ||
        !Number.isFinite(Date.parse(session.createdAt)) || !Number.isFinite(Date.parse(session.updatedAt))) {
      throw Error('工程会话目录或内容损坏。')
    }
  }
  let token = null
  if (db.prepare("SELECT 1 FROM sqlite_schema WHERE name='save_revision'").get()) {
    const row = db.prepare('SELECT token,workspace FROM save_revision WHERE id=1').get()
    if (!uuidPattern.test(row?.token) || ![0, 1].includes(row.workspace) || !!row.workspace !== !!info.count) {
      throw Error('存档版本记录损坏或缺少原有的工作区数据。')
    }
    token = row.token
  }
  const restored = assetSize(db, marker).count > 0
  if (restored && readAsset(db, marker).toString() !== doc.id) throw Error('工程恢复标记损坏。')
  const fingerprint = JSON.stringify([hash.digest('hex'), token, info.count, info.size, restored])
  return { doc, rows, info, restored, fingerprint, version: dataVersion(db) }
}

function checkCurrent(source, db) {
  if (source.identity !== identity(source.path) || source.version !== dataVersion(source.db) ||
      source.fingerprint !== readState(db).fingerprint) throw conflict()
}

function describe(source, revision) {
  const { id, name, updatedAt } = source.doc
  return { path: source.path, revision, id, name, updatedAt, kind: source.info.count ? 'archive' : 'native',
    readOnly: !!source.readOnly || !source.info.count || !writable(source.path), ...(source.restored && { restoredID: id }) }
}

function bind(source, oldRevision) {
  const revision = uuid()
  bindings.set(revision, source)
  if (oldRevision) release({ revision: oldRevision })
  return describe(source, revision)
}
function get(revision) {
  if (revision == null) return null
  if (!bindings.has(revision)) throw conflict()
  return bindings.get(revision)
}
function release({ revision }) {
  bindings.get(revision)?.db.close()
  bindings.delete(revision)
}

function observe(file, readBytes, { offline = false, readOnly = false } = {}) {
  file = fs.realpathSync.native(checkPath(file))
  const id = identity(file)
  let db
  try {
    try { db = connect(file) }
    catch (error) {
      // A hot rollback journal can only be recovered by SQLite on a writable
      // connection. Never remove a journal or silently initialize a database.
      if (offline || readOnly || (error.errcode & 255) !== 8 || !fs.existsSync(file + '-journal') || !writable(file)) throw error
      db = connect(file, 'write')
    }
    db.exec('BEGIN')
    const state = readState(db)
    const source = { ...state, db, path: file, identity: id, readOnly }
    let bytes
    if (readBytes) {
      if (state.info.count) bytes = readAsset(db, workspace, state.info)
      else {
        if (offline) throw Error('此工程尚未保存 Studio 工作区。')
        if (db.prepare("SELECT 1 FROM assets WHERE path LIKE 'unified/%'").get()) {
          throw Error('缺少支持的工作区数据，请检查工程版本。')
        }
        const input = nativeInput(state.doc, state.rows, key => readAsset(db, key), key => assetSize(db, key).count > 0)
        bytes = Buffer.from(JSON.stringify(input))
      }
    }
    if (id !== identity(file)) throw conflict()
    db.exec('COMMIT')
    return { source, bytes }
  } catch (error) { db?.close(); throw error }
}

function validate({ revision }) {
  const source = get(revision)
  if (!source) throw conflict()
  try {
    source.db.exec('BEGIN')
    checkCurrent(source, source.db)
    source.db.exec('COMMIT')
    return true
  } catch (error) {
    try { source.db.exec('ROLLBACK') } catch {}
    if (error.code === 'ENOENT') throw conflict()
    throw error
  }
}

async function inspect({ path: file }) {
  const { source, bytes } = observe(file, true, { offline: true })
  source.db.close()
  const { project, photos } = await validateWorkspace(bytes)
  const sessions = Object.keys(project.scenes).sort().map(sessionID => {
    const scene = project.scenes[sessionID]
    return { sessionID, name: typeof scene.name === 'string' ? scene.name : sessionID, tool: 'studio',
      cameraCount: scene.cams.length, modelCount: Array.isArray(scene.models) ? scene.models.length : 0,
      pathCount: scene.paths.length }
  })
  return { offline: true, variant: 'studio', path: source.path, projectID: source.doc.id,
    project: path.parse(source.path).name, sessions, sessionID: project.current,
    active: sessions.find(item => item.sessionID === project.current), assetCount: photos.length }
}

async function open({ path: file, backupDirectory, projectDirectory, readOnly }) {
  if (!readOnly && backupDirectory && fs.existsSync(backupDirectory) &&
      path.dirname(fs.realpathSync.native(checkPath(file))) === fs.realpathSync.native(backupDirectory)) {
    if (!projectDirectory) throw Error('请先指定恢复副本保存位置。')
    file = await restore({ path: file, directory: projectDirectory })
  }
  const { source, bytes } = observe(file, true, { readOnly })
  try {
    if (source.info.count) await validateWorkspace(bytes)
    return { ...bind(source), bytes }
  } catch (error) { source.db.close(); throw error }
}

// The existing source is verified inside the write transaction or a pinned
// SQLite backup snapshot. Only the caller that committed can advance a binding.
function write(db, { source, bytes, name, date, recover, backup }) {
  db.exec('BEGIN IMMEDIATE')
  try {
    if (source) checkCurrent(source, db)
    const now = timestamp(date || new Date())
    const doc = source ? { ...source.doc } : { schemaVersion: 1, id: uuid(), name,
      createdAt: now, lastOpenedSessionByTool: {}, sessions: [] }
    doc.updatedAt = now
    if (recover || backup) doc.name = name
    if (recover) { doc.id = uuid(); doc.createdAt = now }
    db.prepare('INSERT INTO manifest(key,json) VALUES (?,?) ON CONFLICT(key) DO UPDATE SET json=excluded.json')
      .run('project', Buffer.from(JSON.stringify(doc)))
    if (bytes) replaceWorkspace(db, bytes)
    if (!backup) db.prepare('DELETE FROM assets WHERE path=?').run(marker)
    if (recover) db.prepare('INSERT INTO assets(path,part,bytes) VALUES (?,0,?)').run(marker, Buffer.from(doc.id))
    db.exec('CREATE TABLE IF NOT EXISTS save_revision (id INTEGER PRIMARY KEY CHECK(id=1), token TEXT NOT NULL, workspace INTEGER NOT NULL)')
    db.prepare('INSERT OR REPLACE INTO save_revision(id,token,workspace) VALUES (1,?,?)')
      .run(uuid(), bytes || source?.info.count ? 1 : 0)
    const result = readState(db)
    db.exec('COMMIT')
    return result
  } catch (error) {
    try { db.exec('ROLLBACK') } catch {}
    throw error
  }
}

async function snapshot(source, destination) {
  source.db.exec('BEGIN')
  try {
    checkCurrent(source, source.db)
    await sqliteBackup(source.db, destination)
    source.db.exec('COMMIT')
  } catch (error) {
    try { source.db.exec('ROLLBACK') } catch {}
    throw error
  }
}

function ensureUnused(file) {
  if (fs.existsSync(file)) throw Object.assign(Error('已有同名工程，请选择其他名称或目录。'), { code: 'EEXIST' })
  if (['-journal', '-shm', '-wal'].some(suffix => fs.existsSync(file + suffix))) throw Error('目标工程正在使用或等待恢复。')
}

async function publish(file, options) {
  ensureUnused(file)
  const stage = path.join(path.dirname(file), '.FilmScene-' + uuid() + '.filmscene')
  fs.closeSync(fs.openSync(stage, 'wx', 0o600))
  try {
    if (options.source) await snapshot(options.source, stage)
    const db = connect(stage, options.source ? 'write' : 'create')
    try {
      // The staging connection is independent of source.db. Check its manifest
      // against the pinned snapshot, then advance the private copy only.
      const source = options.source && { ...options.source, db, version: dataVersion(db), path: stage, identity: identity(stage) }
      write(db, { ...options, source })
    } finally { db.close() }
    const { source } = observe(stage, false)
    source.db.close()
    ensureUnused(file)
    // Same-directory hard linking is an atomic no-replace publish on NTFS.
    // Never fall back to rename() which can clobber a racing user file.
    fs.linkSync(stage, file)
  } finally {
    try { fs.unlinkSync(stage) } catch {}
  }
}

// Only the host supplies a temporary upload path. Read in parts so Node's
// fs.readFile length limit does not impose an extra ceiling on a Studio ZIP.
function readUpload(file) {
  const fd = fs.openSync(file, 'r')
  try {
    const stat = fs.fstatSync(fd, { bigint: true })
    if (!stat.isFile()) throw Error('缺少工程内容。')
    const bytes = Buffer.allocUnsafeSlow(Number(stat.size))
    for (let offset = 0; offset < bytes.length;) {
      const length = fs.readSync(fd, bytes, offset, Math.min(1 << 20, bytes.length - offset))
      if (!length) throw Error('工程传输中断。')
      offset += length
    }
    const after = fs.fstatSync(fd, { bigint: true })
    if (stat.size !== after.size || stat.mtimeNs !== after.mtimeNs) throw Error('工程传输内容发生变化。')
    return bytes
  } finally { fs.closeSync(fd) }
}

async function upload(bytes, uploadPath) {
  if (uploadPath != null) bytes = readUpload(uploadPath)
  if (!(bytes instanceof Uint8Array) || !bytes.length) throw Error('缺少工程内容。')
  const buffer = Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength)
  await validateWorkspace(buffer)
  return buffer
}

async function save({ path: target, revision, bytes, uploadPath, copy }) {
  const file = checkPath(target), source = get(revision)
  bytes = await upload(bytes, uploadPath)
  if (source && !copy && file === source.path) {
    if (source.readOnly || !source.info.count || !writable(file)) throw Error('请将旧版或只读工程另存为可编辑副本。')
    if (identity(file) !== source.identity) throw conflict()
    const db = connect(file, 'write')
    try {
      const state = write(db, { source, bytes })
      return bind({ ...state, db, path: file, identity: source.identity }, revision)
    } catch (error) { db.close(); throw error }
  }
  await publish(file, { source, bytes, name: path.parse(file).name })
  const result = observe(file, false).source
  if (!copy) return bind(result, revision)
  result.db.close()
  return describe(result, null)
}

async function backup({ directory, revision, bytes, uploadPath, name, fallbackID }) {
  const source = get(revision)
  if (bytes == null && uploadPath == null && !source?.info.count) return null
  if (bytes != null || uploadPath != null) bytes = await upload(bytes, uploadPath)
  name ||= source?.doc.name || '未命名工程'
  const group = source ? source.doc.id + '|' + source.path : 'draft|' + (fallbackID || uuid())
  return backupVersion(directory, group, name, (file, date) => publish(file, { source, bytes, name, date, backup: true }))
}

async function restore({ path: file, directory }) {
  const { source, bytes } = observe(file, true)
  try {
    if (source.info.count) await validateWorkspace(bytes)
    fs.mkdirSync(directory, { recursive: true })
    const folder = fs.realpathSync.native(directory)
    if (folder === path.dirname(source.path)) throw Error('请在设置中选择备份文件夹以外的工程位置。')
    const base = recoveryName(source.path, source.doc.name)
    for (let i = 1; ; i++) {
      const name = base + ' · 恢复副本' + (i === 1 ? '' : ' ' + i)
      const target = path.join(folder, name + '.filmscene')
      if (fs.existsSync(target)) continue
      try { await publish(target, { source, name, recover: true }); return target }
      catch (error) { if (error.code !== 'EEXIST') throw error }
    }
  } finally { source.db.close() }
}

const operations = { open, save, backup, restore, release, validate, inspect, close() {
  for (const revision of bindings.keys()) release({ revision })
} }
let queue = Promise.resolve()
parentPort.on('message', ({ id, op, args }) => {
  queue = queue.then(async () => {
    try {
      const result = await operations[op](args)
      const buffer = result?.kind === 'archive' && result.bytes?.buffer
      parentPort.postMessage({ id, result }, buffer ? [buffer] : [])
    } catch (error) {
      const message = (error.errcode & 255) === 5 ? '工程正在被使用，请稍后再试。' : error.message
      parentPort.postMessage({ id, error: { message, code: error.code } })
    }
  })
})
