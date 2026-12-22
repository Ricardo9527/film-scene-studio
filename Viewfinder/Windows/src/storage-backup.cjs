'use strict'

const fs = require('node:fs')
const path = require('node:path')
const { createHash, randomUUID } = require('node:crypto')

function safeName(value, fallback) {
  const name = value.trim().replace(/[<>:"/\\|?*\x00-\x1F]/g, '-').replace(/[. ]+$/, '')
  return !name || name.startsWith('.') || Buffer.byteLength(name) > 200 ? fallback : name
}

function recoveryName(file, name) {
  const parts = path.parse(file).name.split(' · ')
  if (parts[0] === '备份' && parts.length >= 3 && /^[a-f0-9]{8}(-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(parts.at(-1))) {
    name = parts.slice(1, -1).join(' · ')
  }
  return safeName(name, '工程')
}

// Use a separate index in place of the Mac extended attribute. No index entry
// means no automatic deletion. A moved, edited or hard-linked file is unmanaged.
function signature(file) {
  const info = fs.lstatSync(file, { bigint: true })
  if (!info.isFile() || info.nlink !== 1n || !info.ino ||
      ['-journal', '-shm', '-wal'].some(suffix => fs.existsSync(file + suffix))) return null
  return [info.dev, info.ino, info.size, info.mtimeNs, info.birthtimeNs, info.ctimeNs].join('/')
}

function day(date) { return new Date(date.getFullYear(), date.getMonth(), date.getDate()).getTime() }
function stamp(date) {
  const pad = value => String(value).padStart(2, '0')
  return date.getFullYear() + '-' + pad(date.getMonth() + 1) + '-' + pad(date.getDate()) + ' ' +
    [date.getHours(), date.getMinutes(), date.getSeconds()].map(pad).join('.')
}

async function backupVersion(directory, identity, name, publish, now = new Date()) {
  const group = createHash('sha256').update(identity).digest('hex')
  const index = path.join(directory, '.studio-versions', group)
  fs.mkdirSync(index, { recursive: true })
  const versions = []
  for (const entry of fs.readdirSync(index, { withFileTypes: true })) {
    if (!entry.isFile() || !/^备份 · .+ · [0-9A-F]{8}\.filmscene\.json$/.test(entry.name)) continue
    try {
      const mark = path.join(index, entry.name)
      const file = path.join(directory, entry.name.slice(0, -5))
      const row = JSON.parse(fs.readFileSync(mark, 'utf8'))
      if (row.group === group && row.filename === path.basename(file) && row.signature &&
          Number.isSafeInteger(row.time) && Number.isSafeInteger(row.serial) && signature(file) === row.signature) {
        versions.push({ ...row, mark, file })
      }
    } catch { /* Unreadable or manually removed versions are never pruned. */ }
  }
  versions.sort((a, b) => b.time - a.time || b.serial - a.serial)
  let base = [...safeName(name, '工程')].slice(0, 64)
  while (Buffer.byteLength(base.join('')) > 160) base.pop()
  const token = randomUUID().slice(0, 8).toUpperCase()
  const filename = '备份 · ' + base.join('') + ' · ' + stamp(now) + ' · ' + token + '.filmscene'
  const file = path.join(directory, filename)
  await publish(file, now)
  const latest = { group, filename, time: now.getTime(), signature: signature(file),
    serial: versions.reduce((max, row) => Math.max(max, row.serial), 0) + 1 }
  if (!latest.signature) return { path: file }
  fs.writeFileSync(path.join(index, filename + '.json'), JSON.stringify(latest), { flag: 'wx' })
  const cutoff = new Date(day(now))
  cutoff.setDate(cutoff.getDate() - 6)
  const kept = new Set([day(now)])
  for (const [i, row] of versions.entries()) {
    const date = day(new Date(row.time))
    const daily = date >= cutoff && date <= day(now) && !kept.has(date)
    kept.add(date)
    if (i < 5 || daily || row.time > now.getTime()) continue
    try {
      if (signature(row.file) === row.signature) {
        fs.unlinkSync(row.file)
        fs.unlinkSync(row.mark)
      }
    } catch { /* A locked or concurrently modified backup stays in place. */ }
  }
  return { path: file }
}

module.exports = { backupVersion, recoveryName }
