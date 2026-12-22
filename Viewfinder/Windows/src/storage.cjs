'use strict'

const path = require('node:path')
const { Worker, isMarkedAsUntransferable } = require('node:worker_threads')

// A revision is a one-use capability for one open snapshot. A successful
// non-copy save supersedes it. A failed save never advances it.
function createStorage() {
  const worker = new Worker(path.join(__dirname, 'storage-worker.cjs'))
  const pending = new Map()
  let serial = 0, closing, failure
  function stop(error) {
    failure = error
    for (const job of pending.values()) job.reject(error)
    pending.clear()
  }
  worker.on('error', stop)
  worker.on('exit', code => stop(failure || Error('工程存储服务已关闭 (' + code + ')')))
  worker.on('message', ({ id, result, error }) => {
    const job = pending.get(id)
    if (!job) return
    pending.delete(id)
    if (error) return job.reject(Object.assign(Error(error.message), { code: error.code }))
    if (result?.bytes) {
      const { buffer, byteOffset, byteLength } = result.bytes
      result.bytes = Buffer.from(buffer, byteOffset, byteLength)
    }
    job.resolve(result)
  })
  function call(op, args = {}) {
    if (closing || failure) return Promise.reject(failure || Error('工程存储服务正在关闭。'))
    return new Promise((resolve, reject) => {
      const id = ++serial
      // transfer:true explicitly hands over a disposable, unpooled upload.
      const bytes = args.bytes
      const transfer = args.transfer && bytes?.buffer instanceof ArrayBuffer &&
        bytes.byteLength === bytes.buffer.byteLength && !isMarkedAsUntransferable(bytes.buffer)
      pending.set(id, { resolve, reject })
      try { worker.postMessage({ id, op, args }, transfer ? [bytes.buffer] : []) }
      catch (error) { pending.delete(id); reject(error) }
    })
  }
  return {
    open: (file, options) => call('open', { ...options, path: file }),
    validate: revision => call('validate', { revision }),
    inspect: file => call('inspect', { path: file }),
    save: args => call('save', args),
    backup: args => call('backup', args),
    restore: args => call('restore', args),
    release: revision => call('release', { revision }),
    close: () => closing ??= call('close').finally(() => worker.terminate())
  }
}

module.exports = { createStorage }
