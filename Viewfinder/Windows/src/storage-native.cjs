'use strict'

const { createHash } = require('node:crypto')
const path = require('node:path').posix

// Convert legacy sessions to work/unifiedInput.js payloads only. Never write
// these projections back to native rows or expose stored request bodies.
function nativeInput(doc, rows, read, exists) {
  const warnings = []
  const sessions = doc.sessions.map(id => readSession(rows.get(id), read, exists, warnings))
  return { id: doc.id, name: doc.name, current: doc.sessions.includes(doc.lastOpenedSessionId)
    ? doc.lastOpenedSessionId : doc.sessions[0] || '', sessions, warnings }
}

function hierarchy(tree) {
  const children = new Map(), ordered = new Map()
  for (const node of tree?.nodes || []) {
    const key = node.parent || ''
    if (!children.has(key)) children.set(key, [])
    children.get(key).push(node)
  }
  const solo = new Set(tree?.solo || [])
  function visit(parent, visible, locked, included) {
    let protectedChild = false, visibleChild = false
    for (const node of children.get(parent) || []) {
      if (ordered.has(node.id)) throw Error('工程场景树存在重复节点。')
      const chosen = included || solo.has(node.id)
      const item = { name: node.name, index: ordered.size, locked: locked || node.locked,
        visible: solo.size ? chosen : visible && !node.hidden }
      ordered.set(node.id, item)
      const sub = visit(node.id, item.visible, item.locked, chosen)
      item.locked ||= sub.protectedChild
      if (solo.size) item.visible ||= sub.visibleChild
      protectedChild ||= item.locked
      visibleChild ||= item.visible
    }
    return { protectedChild, visibleChild }
  }
  visit('', true, false, false)
  return ordered
}

function photoID(frame) {
  return frame.sceneID ? 'photo:' + frame.sceneID.toUpperCase() : frame.replacementIdentity || 'photo:' + frame.image
}

function identifyDuplicates(entries) {
  const counts = new Map(), indices = new Map()
  for (const e of entries) counts.set(photoID(e), (counts.get(photoID(e)) || 0) + 1)
  for (const e of entries) {
    const id = photoID(e)
    if (counts.get(id) === 1) continue
    const i = indices.get(id) || 0
    const hex = createHash('sha256').update(id + '/legacy-frame/' + i).digest('hex').toUpperCase()
    e.sceneID = [hex.slice(0, 8), hex.slice(8, 12), hex.slice(12, 16), hex.slice(16, 20), hex.slice(20, 32)].join('-')
    indices.set(id, i + 1)
  }
}

function history(records, live) {
  const successes = records.filter(record => record.generated)
  if (!successes.length) return []
  const result = []
  let active = false
  const matches = entry => live.image === entry.image && live.depth === entry.depth
  function add(record, version, entry, current = matches(entry)) {
    if (!active && current) { active = true; return }
    result.push({ ...entry, version, recordID: record.job?.id })
  }
  add(records[0], 'original', records[0].original)
  const groups = Map.groupBy(successes, r => r.editedFingerprint ?? r.editedImage)
  const priority = r => r.editedAdoptionOrder != null ? r.editedAdoptionOrder + 3 :
    r.active === 'edited' ? (r.isCurrent ? 2 : 1) : 0
  const edited = r => ({ ...r.generated, image: r.editedImage })
  for (const record of successes) {
    const group = groups.get(record.editedFingerprint ?? record.editedImage)
    if (group[0] === record) {
      const preferred = group.reduce((a, b) => priority(a) > priority(b) ? a : b)
      add(preferred, 'edited', edited(preferred), group.some(r => matches(edited(r))))
    }
    add(record, 'generated', record.generated)
  }
  return result
}

function readSession(session, read, exists, warnings) {
  const prefix = 'sessions/' + session.id.toUpperCase() + '/'
  const warn = text => warnings.push(session.name + ' · ' + text)
  function key(name) {
    if (typeof name !== 'string' || /[\\:\0]/.test(name) ||
        name.split('/').some(segment => !segment || segment === '.' || segment === '..')) throw Error('素材路径无效。')
    return prefix + name
  }
  function data(name) { return read(key(name)) }
  function image(name) {
    const bytes = data(name)
    const mime = bytes[0] === 0xff && bytes[1] === 0xd8 ? 'jpeg' :
      bytes.toString('ascii', 1, 4) === 'PNG' ? 'png' :
      bytes.toString('ascii', 8, 12) === 'WEBP' ? 'webp' :
      bytes.toString('ascii', 0, 3) === 'GIF' ? 'gif' :
      bytes.toString('ascii', 8, 12) === 'avif' ? 'avif' : null
    if (!mime) throw Error('无法识别图片编码。')
    return 'data:image/' + mime + ';base64,' + bytes.toString('base64')
  }
  const media = session.viewfinderMedia || {}, start = session.viewfinderStart || {}
  const tree = hierarchy(session.sceneHierarchy)
  const staged = (session.generation?.staged || []).map(t => ({ ...t, enabled: true }))
  const [width, height] = ({ '4:3': [960, 720], '3:4': [528, 704], '9:16': [720, 1280] })[session.workFormat] || [1280, 720]
  for (const item of session.sceneHierarchy?.nodes || []) {
    const fov = item.fov ?? 50
    if (!item.camera || !(fov > 0 && fov < 180)) continue
    const fy = height / (2 * Math.tan(fov * Math.PI / 360))
    const meta = tree.get(item.id)
    const camera = { intrinsics: { width, height, fx: fy, fy, cx: width / 2, cy: height / 2 },
      extrinsics: { coordinateSystem: 'rub', ...item.camera.pose } }
    staged.push({ id: item.camera.id, name: item.name, label: item.name, camera,
      enabled: !!meta?.visible, locked: !!meta?.locked })
  }
  const entries = []
  if (media.referenceFrames) {
    const list = JSON.parse(data(media.referenceFrames).toString())
    const base = media.referenceFrames.slice(0, media.referenceFrames.lastIndexOf('/') + 1)
    if (!Array.isArray(list) || !list.length) throw Error('参考机位清单为空或损坏。')
    for (const row of list) {
      const stem = row.image.slice(0, row.image.length - path.extname(row.image).length)
      const confidence = stem === 'rgb' ? 'confidence.png' : stem + '-confidence.png'
      const linear = stem === 'rgb' ? 'linear.exr' : stem + '-depth.exr'
      if (!row.confidence && exists(key(base + confidence))) row.confidence = confidence
      if (!row.linear && !row.depth.endsWith('/scene-depth.f32') && exists(key(base + linear))) row.linear = linear
      for (const prop of ['image', 'depth', 'confidence', 'linear']) if (row[prop]) row[prop] = base + row[prop]
      entries.push(row)
    }
  }
  function frame(row) {
    const out = { ...row, image: image(row.image), camera: { ...row.camera,
      extrinsics: { ...row.camera.extrinsics, coordinateSystem: 'rub' } } }
    if (row.linear) {
      try { out.exr = data(row.linear).toString('base64') }
      catch { warn(row.label + ' 的 EXR 不可用，尝试读取原始深度。') }
    }
    if (!out.exr) {
      try {
        const raw = data(row.depth)
        if (raw.length >= 4 && raw.readUInt32LE(0) === 0x01312f76) out.exr = raw.toString('base64')
        else { out.f32 = raw.toString('base64'); out.gzip = raw[0] === 0x1f && raw[1] === 0x8b }
      } catch { warn(row.label + ' 缺少深度，只载入照片。') }
    }
    delete out.confidence
    if (row.confidence) {
      try { out.confidence = data(row.confidence).toString('base64') }
      catch { warn(row.label + ' 缺少置信图。') }
    }
    return out
  }
  identifyDuplicates(entries)
  const frames = entries.map((entry, nativeIndex) => {
    const identity = photoID(entry), item = tree.get(identity)
    const enabled = !media.hiddenFrames?.includes(nativeIndex) && (!item || item.visible)
    const past = history((session.replacements || []).filter(r => r.targetID === identity), entry)
    const versions = []
    for (const old of past) {
      try { versions.push(frame(old)) } catch { warn(entry.label + ' 的一个历史版本无法读取。') }
    }
    return { ...frame(entry), nativeIndex, identity, label: item?.name || entry.label,
      enabled, locked: !!item?.locked, history: versions }
  })
  frames.sort((a, b) => (tree.get(a.identity)?.index ?? Infinity) - (tree.get(b.identity)?.index ?? Infinity))
  const seen = new Set(entries.map(e => e.image))
  const inputs = [...(start.photos || []), media.firstPhoto, session.pendingPhoto?.original,
    ...(session.pendingMultiPhoto?.inputs || []).map(p => p.original),
    ...(start.textImages?.versions || []).flatMap(v => (v.candidates || []).map(p => p.original))]
  const photos = [], splats = [], modelAssets = Object.create(null)
  for (const input of new Set(inputs)) {
    if (!input || seen.has(input)) continue
    try { photos.push({ image: image(input), label: path.basename(input) }) }
    catch { warn('一张源图无法读取。') }
  }
  for (const name of [...(media.previousSplats || []), media.splat].filter(Boolean)) {
    try { splats.push({ name: session.splatNames?.[name] || path.basename(name),
      bytes: data(name).toString('base64'), selected: media.splat === name }) }
    catch { warn('高斯素材无法读取。') }
  }
  const chiselZip = session.tool === 'chisel' && exists(key('chisel/original.scene'))
    ? data('chisel/original.scene').toString('base64') : undefined
  for (const obj of session.chisel?.objects || []) {
    if (!obj.assetPath || modelAssets[obj.assetPath]) continue
    try { modelAssets[obj.assetPath] = data('chisel/models/' + obj.assetPath).toString('base64') }
    catch { warn('白模资源无法读取。') }
  }
  const clean = JSON.parse(JSON.stringify(session, (k, v) => k === 'body' || k === 'replacementPromptJobs' ? undefined : v))
  for (const track of clean.videoPaths || []) {
    const row = tree.get('path:' + track.id)
    if (row) { track.hidden = !row.visible; track.sceneParentLocked = row.locked }
    for (const pose of track.keys || []) {
      const camera = tree.get('camera:' + pose.id)
      if (camera) pose.hidden = !camera.visible
      if (camera?.locked) (track.sceneLockedKeys ??= []).push(pose.id)
    }
  }
  return { ...clean, prompt: media.importedPrompt ?? start.prompt ?? '', staged, frames, photos, splats, chiselZip, modelAssets }
}

module.exports = { nativeInput }
