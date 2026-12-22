'use strict'

const { crc32 } = require('node:zlib')
const yauzl = require('yauzl')
const workspace = 'unified/workspace-v1.zip'
const marker = 'unified/restored-copy'

// Check the ZIP before taking a write lock. Never unpack user-supplied names
// to disk. Studio writes STORE, so large media can be checked in place.
async function validateWorkspace(bytes) {
  const zip = await new Promise((resolve, reject) =>
    yauzl.fromBuffer(bytes, { lazyEntries: true, strictFileNames: true },
      (error, result) => error ? reject(error) : resolve(result)))
  const names = new Set()
  let manifest
  try {
    await new Promise((resolve, reject) => {
      zip.once('error', reject)
      zip.once('end', resolve)
      zip.on('entry', entry => {
        checkEntry(entry).then(() => zip.readEntry()).catch(reject)
      })
      zip.readEntry()
    })
  } finally { zip.close() }

  async function checkEntry(entry) {
    const name = entry.fileName
    if (names.has(name) || name.includes('\0') || entry.isEncrypted()) throw Error('工作区文件名重复或内容加密。')
    names.add(name)
    const at = entry.relativeOffsetOfLocalHeader
    if (bytes.readUInt32LE(at) !== 0x04034b50) throw Error('工作区 ZIP 文件头损坏。')
    const start = at + 30 + bytes.readUInt16LE(at + 26) + bytes.readUInt16LE(at + 28)
    if (start + entry.compressedSize > bytes.length ||
        bytes.readUInt16LE(at + 8) !== entry.compressionMethod ||
        bytes.toString('utf8', at + 30, at + 30 + bytes.readUInt16LE(at + 26)) !== name) {
      throw Error('工作区 ZIP 目录与内容不一致。')
    }
    let content, crc = 0
    if (entry.compressionMethod === 0) {
      content = bytes.subarray(start, start + entry.uncompressedSize)
      crc = crc32(content)
    } else {
      const stream = await new Promise((resolve, reject) =>
        zip.openReadStream(entry, (error, result) => error ? reject(error) : resolve(result)))
      const parts = []
      for await (const chunk of stream) {
        crc = crc32(chunk, crc)
        if (name === 'manifest.json') parts.push(chunk)
      }
      if (name === 'manifest.json') content = Buffer.concat(parts)
    }
    if (crc !== entry.crc32) throw Error('工作区素材校验失败。')
    if (name === 'manifest.json') manifest = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(content))
  }
  const project = manifest?.project
  if (manifest?.product !== 'Film Scene · 交互原型' || manifest.version !== 2 ||
      !Array.isArray(manifest.photos) || !project?.id || !project.scenes?.[project.current] ||
      !Object.values(project.scenes).every(s => s?.photoPose && Array.isArray(s.cams) && Array.isArray(s.paths))) {
    throw Error('工作区版本不受支持或场景清单不完整。')
  }
  function checkMedia(value, file) {
    if (value !== 'internal/' + file || !names.has(file)) throw Error('工作区缺少本地素材。')
  }
  for (const photo of manifest.photos) {
    if (photo.builtIn) continue
    const base = 'media/' + photo.id + '/'
    for (const key of ['lineURL', 'url', 'depthURL', 'inputDepthURL', 'idURL', 'voxelURL', 'movieURL', 'posterURL']) {
      if (photo[key]) checkMedia(photo[key], base + key)
    }
    for (const [i, frame] of (photo.atlasFrames || []).entries()) {
      for (const key of ['rgb', 'exr', 'confidence', 'mask']) {
        if (frame[key] || key === 'rgb' || (key === 'exr' && photo.returnDepth)) {
          checkMedia(frame[key], base + 'frames/' + i + '/' + key)
        }
      }
    }
  }
  return manifest
}

// Mirrors ProjectArchive.replaceWorkspace. Keep timestamps, names, long inline
// EXRs and media in distinct rows. Empty parts preserve alignment after deletions.
function replaceWorkspace(db, bytes) {
  const previous = new Map()
  for (const { part, name } of db.prepare(`
    SELECT h.part,n.bytes AS name FROM assets h JOIN assets n ON n.path=h.path AND n.part=h.part+1
    WHERE h.path=? AND length(h.bytes)=30 AND substr(h.bytes,1,4)=x'504b0304'
      AND length(n.bytes) BETWEEN 1 AND 131070
      AND h.part BETWEEN 0 AND (SELECT count(*) FROM assets WHERE path=?)`).iterate(workspace, workspace)) {
    previous.set(Buffer.from(name).toString('latin1'), part)
  }
  let at = 0, last = -1, part = 0
  const members = []
  while (at + 30 <= bytes.length && bytes.readUInt32LE(at) === 0x04034b50) {
    const length = bytes.readUInt32LE(at + 18)
    const filename = bytes.readUInt16LE(at + 26)
    const tail = filename + bytes.readUInt16LE(at + 28)
    const start = at + 30 + tail
    if ((bytes.readUInt16LE(at + 6) & 8) || !tail || start + length > bytes.length) break
    const name = bytes.toString('latin1', at + 30, start)
    if (previous.get(name) > last) last = previous.get(name)
    else previous.clear()
    const manifest = bytes.readUInt16LE(at + 8) === 0 && name.slice(0, filename) === 'manifest.json'
    members.push({ at, start, name, length, manifest })
    at = start + length
  }
  const upsert = db.prepare(`INSERT INTO assets(path,part,bytes) VALUES (?,?,?)
    ON CONFLICT(path,part) DO UPDATE SET bytes=excluded.bytes WHERE bytes<>excluded.bytes`)
  function append(data) { upsert.run(workspace, part++, data) }
  function copy(from, end) {
    for (let pos = from; pos < end; pos += 1 << 20) append(bytes.subarray(pos, Math.min(end, pos + (1 << 20))))
  }
  for (const member of members) {
    const { start, name, length } = member
    while (part < previous.get(name)) append(Buffer.alloc(0))
    append(bytes.subarray(member.at, member.at + 30))
    append(bytes.subarray(member.at + 30, start))
    let written = start
    const end = start + length
    if (member.manifest) {
      for (let cursor = start; cursor < end;) {
        const quote = bytes.indexOf(34, cursor)
        if (quote < 0 || quote >= end) break
        if (quote - cursor >= 4096) {
          copy(written, cursor)
          copy(cursor, quote)
          written = quote
        }
        cursor = quote + 1
      }
    }
    copy(written, end)
  }
  copy(at, bytes.length)
  db.prepare('DELETE FROM assets WHERE path=? AND part>=?').run(workspace, part)
}

module.exports = { workspace, marker, validateWorkspace, replaceWorkspace }
