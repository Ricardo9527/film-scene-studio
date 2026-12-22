'use strict'
// Per-window transfers. Neither a document nor a renderer can name a local file.
const fs = require('node:fs/promises')
const path = require('node:path')
const {randomUUID} = require('node:crypto')

const BLOCK = 768 * 1024
const descriptor = size => ({size, count: Math.ceil(size / BLOCK)})
const mime = {
  png:'image/png', jpg:'image/jpeg', jpeg:'image/jpeg', webp:'image/webp',
  heic:'image/heic', heif:'image/heif', gif:'image/gif', json:'application/json',
  glb:'model/gltf-binary', svg:'image/svg+xml', mp4:'video/mp4', obj:'text/plain',
  exr:'image/x-exr', zip:'application/zip', pdf:'application/pdf', dxf:'image/vnd.dxf'
}
function bounds(size, i) {
  const start = i * BLOCK
  if (!Number.isSafeInteger(i) || i < 0 || start >= size) throw Error('无效的文件分片位置')
  return [start, Math.min(BLOCK, size - start)]
}
function block(data,i) {
  if (!data) throw Error('读取已结束')
  const [start,length] = bounds(data.length,i)
  return data.toString('base64',start,start+length)
}
function safeName(name,fallback='未命名工程') {
  let value = String(name || '').normalize('NFC').replace(/[<>:"/\\|?*\u0000-\u001f]/g,'-')
    .trim().replace(/[. ]+$/,'')
  if (!value || value.startsWith('.')) value = fallback
  if (/^(?:con|prn|aux|nul|com[1-9¹²³]|lpt[1-9¹²³])(?:\.|$)/i.test(value)) value = '_'+value
  return value
}
function filtersFor(accept) {
  const extensions = new Set()
  for (const part of String(accept).toLowerCase().split(',').map(x=>x.trim())) {
    if (/^\.[a-z0-9]+$/.test(part)) extensions.add(part.slice(1))
    for (const [ext,type] of Object.entries(mime)) {
      if (part === type || part === 'image/*' && type.startsWith('image/')) extensions.add(ext)
    }
  }
  return extensions.size ? [{name:'支持的文件',extensions:[...extensions]}, {name:'所有文件',extensions:['*']}] : []
}
function createTransfers(directory) {
  const uploads=new Map(), replies=new Map(), selected=new Map()
  let input, closed=false
  const alive=()=>{ if (closed) throw Error('窗口已关闭') }
  async function dispose(item) {
    if (!item) return
    await item.handle?.close().catch(()=>{})
    await fs.unlink(item.file).catch(()=>{})
  }
  return {
    load({bytes,kind,name,restoredID}) {
      alive()
      input=bytes
      return {kind,...descriptor(input.length),filename:name||'',restoredID}
    },
    read(i) { return block(input,i) },
    release() { input=null; return true },
    reply(bytes) {
      alive()
      const stream=randomUUID()
      replies.set(stream,bytes)
      return {stream,...descriptor(bytes.length)}
    },
    readAtlas(token,i) { return block(replies.get(token),i) },
    discardAtlas(token) { replies.delete(token); return true },
    async picked(paths) {
      const batch=await Promise.all(paths.map(async file=>{
        const st=await fs.stat(file)
        if (!st.isFile()) throw Error('请选择普通文件')
        return {file,st, token:randomUUID()}
      }))
      alive()
      return batch.map(item=>{
        const {file,st,token}=item
        selected.set(token,item)
        const ext=path.extname(file).slice(1).toLowerCase()
        return {name:path.basename(file),token,type:mime[ext]||'application/octet-stream',...descriptor(st.size)}
      })
    },
    async pickedPart(token,i) {
      const item=selected.get(token)
      if (!item) throw Error('选取的文件已关闭')
      const {st,file}=item
      const [start,length]=bounds(st.size,i)
      const fd=await fs.open(file,'r')
      try {
        const data=Buffer.allocUnsafe(length)
        const {bytesRead}=await fd.read(data,0,length,start)
        const now=await fd.stat()
        if (now.dev!==st.dev || now.ino!==st.ino || now.size!==st.size || now.mtimeMs!==st.mtimeMs || bytesRead!==length)
          throw Error('读取时文件发生变化，请重新选择')
        return data.toString('base64')
      } finally { await fd.close() }
    },
    pickedDone(token) { selected.delete(token); return true },
    async begin({name,project,size}) {
      if (!Number.isSafeInteger(size) || size<0 || typeof project!=='string') throw Error('文件传输参数无效')
      alive()
      const token=randomUUID(), file=path.join(directory,token+'.tmp')
      const item={file, project, size, name:safeName(name), length:0, handle:await fs.open(file,'wx',0o600)}
      if (closed) { await dispose(item); alive() }
      uploads.set(token,item)
      return token
    },
    async part({token,bytes}) {
      const item=uploads.get(token)
      if (!item || item.writing || item.failed) throw Error('文件传输已中断')
      const expected=Math.min(BLOCK,item.size-item.length)
      if (!expected || typeof bytes!=='string' || bytes.length!==4*Math.ceil(expected/3)) throw Error('文件分片长度不符')
      const chunk=Buffer.from(bytes,'base64')
      if (chunk.length!==expected) throw Error('文件分片不完整')
      item.writing=true
      try {
        await item.handle.writeFile(chunk)
        item.length+=chunk.length
        return true
      } catch (e) { item.failed=true; throw e }
      finally { item.writing=false }
    },
    async consume(token,project,fn) {
      const item=uploads.get(token)
      if (!item || item.project!==project) throw Error('原工程已关闭或切换')
      if (item.writing || item.failed || item.length!==item.size) throw Error('工程分片不完整，未写入')
      uploads.delete(token)
      try {
        await item.handle.close()
        item.handle=null
        alive()
        return await fn(item)
      } finally { await dispose(item) }
    },
    async discard(token) {
      const item=uploads.get(token)
      uploads.delete(token)
      await dispose(item)
      return true
    },
    async close() {
      closed=true; input=null; replies.clear(); selected.clear()
      await Promise.all([...uploads.values()].map(dispose))
      uploads.clear()
      await fs.rmdir(directory).catch(()=>{})
    }
  }
}
module.exports={createTransfers,filtersFor,safeName,BLOCK}
