'use strict'

const { test } = require('node:test')
const assert = require('node:assert/strict')
const { expect } = require('@playwright/test')
const fs = require('node:fs/promises')
const os = require('node:os')
const path = require('node:path')
const { launch, root } = require('./harness.cjs')
const { createStorage } = require('../src/storage.cjs')

// Stub native file/confirmation panels only. The actual window, shortcuts,
// project bridge, transfer protocol, storage worker and close handling run.
async function panels(app, { save = [], open = [], confirm = [] }) {
  await app.evaluate(({ dialog }, script) => {
    const events = []
    globalThis.storageEvents = events
    dialog.showSaveDialog = async (_window, options) => {
      events.push(['save', options.title])
      const filePath = script.save.shift()
      return { canceled: !filePath, filePath }
    }
    dialog.showOpenDialog = async (_window, options) => {
      events.push(['open', options.title])
      const file = script.open.shift()
      return { canceled: !file, filePaths: file ? [file] : [] }
    }
    dialog.showMessageBox = async (_window, options) => {
      events.push(['confirm', options.message])
      return { response: script.confirm.shift() ?? options.cancelId }
    }
  }, { save, open, confirm })
}

const project = page => page.locator('#top .project')
const scene = page => page.locator('#top .sceneName .trim')
const command = (page, code) => page.evaluate(code => window.filmWindows.request('command', { code }), code)

async function rename(page, name) {
  await page.locator('#top .sceneName').click()
  await page.locator('#pop [data-a="pr:rename"]').click()
  await page.locator('#projectValue').fill(name)
  await page.locator('dialog[open] [data-a^="pr:named:rename:"]').click()
  await expect(scene(page)).toHaveText(name)
}

async function closeNormally({ app, page, errors }) {
  const closed = page.waitForEvent('close', { timeout: 15000 })
  const exited = app.waitForEvent('close', { timeout: 20000 })
  await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].close())
  await closed
  await exited
  assert.deepEqual(errors, [])
}

async function isolated(t, testBody) {
  const profile = await fs.realpath(await fs.mkdtemp(path.join(os.tmpdir(), 'studio-window-')))
  const reader = createStorage()
  const instances = []
  async function start(args) {
    const instance = await launch(t, args, profile)
    instances.push(instance)
    instance.page.setDefaultTimeout(15000)
    return instance
  }
  try { await testBody(profile, start, reader) }
  finally {
    await reader.close()
    for (const instance of instances) await instance.stop()
    await fs.rm(profile, { recursive: true, force: true, maxRetries: 5 })
  }
}

test('offline Studio edits, saves, cancels switches, handles damage, resumes and recovers a backup', async t => {
  await isolated(t, async (profile, start, reader) => {
    const settings = path.join(profile, 'studio-settings-v1.json')
    await fs.writeFile(settings, JSON.stringify({ options: { autoSave: false } }))
    const original = path.join(profile, '原始工程.filmscene')
    const copy = path.join(profile, '副本.filmscene')
    const damaged = path.join(profile, '损坏工程.filmscene')
    await fs.writeFile(damaged, 'damaged')
    const first = await start(['--blank'])
    const { app, page } = first
    await panels(app, { save: [original, copy], open: [copy, damaged], confirm: [1, 2] })
    await page.locator('#startName').fill('庭院初稿')
    await page.locator('[data-start="model"]').click()
    await expect(scene(page)).toHaveText('庭院初稿')
    await page.keyboard.press('Control+s')
    await expect(project(page)).toHaveText('原始工程', { timeout: 15000 })
    assert.equal((await reader.inspect(original)).active.name, '庭院初稿')

    await rename(page, '夜景副本')
    await page.keyboard.press('Control+Shift+s')
    await expect(page.locator('#toast')).toContainText('已另存副本', { timeout: 15000 })
    assert.equal((await reader.inspect(copy)).active.name, '夜景副本')
    assert.equal((await reader.inspect(original)).active.name, '庭院初稿')
    await expect(project(page)).toHaveText('原始工程')
    await rename(page, '保留我的修改')
    assert.equal(await command(page, 'openProject'), false)
    await expect(scene(page)).toHaveText('保留我的修改')
    await expect(project(page)).toHaveText('原始工程')
    assert.deepEqual(await page.evaluate(() => window.filmWorkspace.pending()), ['原始工程'])

    // Even after confirming discard, a failed open must leave the live
    // document and its writable source binding intact.
    await page.keyboard.press('Control+o')
    await expect(page.locator('#toast')).toContainText(/database|工程|文件/i)
    await expect(scene(page)).toHaveText('保留我的修改')
    assert.deepEqual(await page.evaluate(() => window.filmWorkspace.pending()), ['原始工程'])
    assert.deepEqual(await app.evaluate(() => globalThis.storageEvents.map(x => x[0])),
      ['save', 'save', 'open', 'confirm', 'open', 'confirm'])
    assert.equal(await fs.readFile(damaged, 'utf8'), 'damaged')
    await page.keyboard.press('Control+s')
    await expect(page.locator('#toast')).toContainText('已保存')
    const current = await reader.inspect(original)
    assert.equal(current.active.name, '保留我的修改')
    assert.equal((await reader.inspect(copy)).active.name, '夜景副本')
    await closeNormally(first)

    const second = await start([])
    await expect(project(second.page)).toHaveText('原始工程')
    await expect(scene(second.page)).toHaveText('保留我的修改')
    const bound = await reader.open(original)
    const backup = await reader.backup({ directory: path.join(profile, 'Backups'),
      revision: bound.revision, name: '恢复测试' })
    await reader.release(bound.revision)
    const before = await fs.readFile(backup.path)
    await panels(second.app, { open: [copy, backup.path] })
    assert.equal(await command(second.page, 'openProject'), true)
    await expect(scene(second.page)).toHaveText('夜景副本')
    assert.equal(await command(second.page, 'openProject'), true)
    await expect(project(second.page)).toHaveText('恢复测试 · 恢复副本')
    await expect(scene(second.page)).toHaveText('保留我的修改')
    const recovered = JSON.parse(await fs.readFile(settings, 'utf8')).resume
    assert.notEqual(recovered.id, current.projectID)
    assert.notEqual(recovered.path, backup.path)
    await rename(second.page, '仅修改恢复副本')
    await second.page.keyboard.press('Control+s')
    await expect(second.page.locator('#toast')).toContainText('已保存')
    await closeNormally(second)
    assert.equal((await reader.inspect(recovered.path)).active.name, '仅修改恢复副本')
    assert.equal((await reader.inspect(original)).active.name, '保留我的修改')
    assert.deepEqual(await fs.readFile(backup.path), before)
  })
})

test('autosave binds a new project and closing immediately flushes the last edit', async t => {
  await isolated(t, async (profile, start, reader) => {
    const first = await start(['--blank'])
    const { app, page } = first
    await panels(app, {})
    await page.locator('#startName').fill('自动保存')
    await page.locator('[data-start="model"]').click()
    await expect(project(page)).toHaveText('自动保存', { timeout: 20000 })
    const file = path.join(profile, 'Documents', 'Film Scene', 'Projects', '自动保存.filmscene')
    const before = await reader.inspect(file)
    assert.equal(before.active.name, '自动保存')
    await rename(page, '关闭时保存')
    await closeNormally(first)
    assert.equal((await reader.inspect(file)).active.name, '关闭时保存')
    const next = await start([file])
    await expect(scene(next.page)).toHaveText('关闭时保存')
    await expect(project(next.page)).toHaveText('自动保存')
    await closeNormally(next)
  })
})

test('optional TeaHouse example saves its cameras and assets and reopens independently', async t => {
  const resources = process.env.FS_EXECUTABLE
    ? path.join(path.dirname(process.env.FS_EXECUTABLE), 'resources')
    : path.join(root, 'dist')
  try { await fs.access(path.join(resources, 'Unified', 'TeaHouse.json')) }
  catch (error) {
    if (error.code !== 'ENOENT') throw error
    return t.skip('此构建未附带竹林茶楼示例')
  }
  await isolated(t, async (profile, start, reader) => {
    const file = path.join(profile, '茶楼场景.filmscene')
    const first = await start(['--blank'])
    await panels(first.app, { save: [file] })
    assert.equal(await command(first.page, 'example'), true)
    await expect(project(first.page)).toHaveText('竹林茶楼')
    const current = await scene(first.page).innerText()
    await first.page.keyboard.press('Control+s')
    await expect(project(first.page)).toHaveText('茶楼场景', { timeout: 90000 })
    const info = await reader.inspect(file)
    assert.ok(info.assetCount > 0)
    assert.ok(info.active.cameraCount > 0)
    assert.equal(info.sessions.length, 2)
    assert.equal(info.active.name, current)
    await closeNormally(first)
    const second = await start([file])
    await expect(project(second.page)).toHaveText('茶楼场景')
    await expect(scene(second.page)).toHaveText(current)
    await second.page.locator('#top .sceneName').click()
    await expect(second.page.locator('#pop .sceneRow')).toHaveCount(2)
    await second.page.keyboard.press('Escape')
    await closeNormally(second)
  })
})
