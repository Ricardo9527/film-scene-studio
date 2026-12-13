const { test, expect, _electron: electron } = require('@playwright/test');
const { service, key } = require('./mock.cjs');
const { picture } = require('./fixture.cjs');
const { Archive } = require('../dist/native/archive.js');
const fs = require('node:fs'),
  path = require('node:path'),
  crypto = require('node:crypto');
const digest = (file) => crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex');
async function start(t, mock, source, output) {
  const executablePath = process.env.FS_EXECUTABLE;
  const args = [
    ...(executablePath ? [] : ['.']),
    '--user-data-dir=' + t.outputPath('profile'),
    '--use-mock-keychain',
  ];
  if (process.env.CI) args.push('--use-angle=swiftshader', '--enable-unsafe-swiftshader');
  const app = await electron.launch({ args, executablePath });
  try {
    const page = await app.firstWindow({ timeout: 8000 });
    await page.waitForLoadState('domcontentloaded');
    await app.evaluate(
      ({ dialog, BrowserWindow }, [src, out]) => {
        dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [src] });
        dialog.showSaveDialog = async () => ({ canceled: false, filePath: out });
        BrowserWindow.getAllWindows()[0].setContentSize(1440, 900);
      },
      [source, output],
    );
    await app.evaluate((_electron, base) => {
      const real = globalThis.fetch;
      globalThis.fetch = (url, init) => {
        const u = new URL(String(url));
        if (!['api.atlas.worldlabs.ai', 'test.invalid'].includes(u.hostname)) throw Error('unexpected host');
        return real(base + u.pathname.replace(/^\/api\/v2/, '') + u.search, init);
      };
    }, mock.url);

    page.on('pageerror', (e) => console.error(e.message.replaceAll(key, '***')));
    page.on('dialog', (d) => d.accept());
    return { app, page };
  } catch (e) {
    await app.close();
    throw e;
  }
}
const click = (page, name) => {
  return page.getByRole('button', { name, exact: true }).click({ timeout: 6000 });
};
const canvas = (page) => page.frameLocator('iframe').locator('canvas[tabindex]');
const pose = (page) => canvas(page).evaluate(() => window.viewfinder.getState());
async function move(page) {
  await expect(page.getByText('Auto', { exact: true })).toBeVisible();
  const before = (await pose(page)).position[0];
  await canvas(page).focus();
  await page.keyboard.down('d');
  try {
    await expect.poll(async () => (await pose(page)).position[0]).toBeGreaterThan(before + 0.1);
  } finally {
    await page.keyboard.up('d');
  }
  await canvas(page).evaluate(() => window.viewfinder.stop());
}
test('new file, crop, restart interrupted download, caption, two views, adopt and protect source', async ({}, t) => {
  const mock = await service();
  const source = t.outputPath('input.png'),
    file = t.outputPath('P3-sample.filmscene'),
    copy = t.outputPath('work.filmscene');
  fs.mkdirSync(path.dirname(source), { recursive: true });
  fs.writeFileSync(source, picture(900, 800, false));
  let app, page;
  try {
    ({ app, page } = await start(t, mock, source, file));
    await click(page, 'Atlas 设置');
    await page.getByLabel('Atlas API Key').fill(key);
    await click(page, '保存密钥');
    await expect(page.getByText('已使用系统安全存储加密保存。', { exact: true })).toBeVisible();
    await click(page, '测试连接');
    await expect(page.getByText(/连接成功/)).toBeVisible();
    expect(await page.getByLabel('Atlas API Key').inputValue()).toBe('');
    expect(
      await page.evaluate(() => Object.keys(window.desktop).filter((k) => /readKey|getKey/i.test(k))),
    ).toEqual([]);
    expect(fs.readFileSync(t.outputPath('profile', 'atlas.bin')).includes(key)).toBe(false);
    await click(page, '关闭');
    await click(page, '新建工程');
    await click(page, '选择照片');
    const box = await page.locator('.cropRect').boundingBox();
    await page.mouse.move(box.x + 40, box.y + 40);
    await page.mouse.down();
    await page.mouse.move(box.x + 40, box.y + 78);
    await page.mouse.up();
    await page.screenshot({ path: t.outputPath('crop.png'), scale: 'css' });
    mock.flags.download = true;
    await click(page, '确认导入并估深');
    await expect(page.locator('.task')).toContainText('503');
    await app.close();
    app = undefined;
    ({ app, page } = await start(t, mock, source, file));
    await page.locator('.recent button').first().click();
    await click(page, '进入取景');
    await click(page, '继续处理');
    await expect(page.locator('.strip .thumbnail')).toHaveCount(1);
    await expect(page.locator('.task')).toContainText('场景描述已保存');
    await expect(page.getByText('Auto', { exact: true })).toBeVisible();
    expect(mock.calls.filter((c) => c.url === '/tasks:images2PosedRGBD')).toHaveLength(1);
    expect(mock.calls.filter((c) => c.url === '/tasks:atlasComposePrompt')).toHaveLength(1);
    for (let i = 0; i < 2; i++) {
      await move(page);
      await click(page, '提示词设置');
      if (!i) await expect(page.locator('.render-settings')).toContainText('彩色摄影棚');
      await page.getByLabel('场景提示词').fill('摄影棚 ' + i);
      if (await page.getByText('清除并编辑', { exact: true }).count()) await click(page, '清除并编辑');
      await page.getByLabel('场景提示词').blur();
      await click(page, '关闭提示词设置');
      const frozen = (await pose(page)).position;
      mock.flags.delay = 950;
      await click(page, '渲染');
      await expect(page.locator('.render-target')).toHaveCount(1);
      await move(page);
      const after = (await pose(page)).position;
      await expect(page.locator('.strip .thumbnail')).toHaveCount(i + 2);
      await expect(page.getByText('Auto', { exact: true })).toBeVisible();
      await expect.poll(async () => (await pose(page)).position[0]).toBeCloseTo(after[0], 4);
      const request = mock.calls.filter((c) => c.url === '/tasks:atlasGenerate').at(-1);
      expect(request.body.targetCameras[0].extrinsics.position).toEqual(frozen);
      expect(request.body.contextFrames).toHaveLength(i + 1);
      expect(request.body.modelParameters.seed).toBe(42 + i);
    }
    await page.locator('.thumbnail').last().click();
    await click(page, '查看结果');
    await click(page, '采纳为成品');
    await expect(page.getByText('已采纳')).toBeVisible();
    await click(page, '返回取景');
    await page.locator('.eye').last().click();
    await expect(page.locator('.tile[data-hidden=true]')).toHaveCount(1);
    await page.screenshot({ path: t.outputPath('p3.png'), scale: 'css' });
    await app.close();
    app = undefined;
    expect(fs.readFileSync(file).includes(key)).toBe(false);
    const a = new Archive(file);
    try {
      const s = a.session(a.project.last);
      expect(s.frames).toHaveLength(3);
      expect(s.hidden).toEqual([2]);
      expect(s.adopted).toEqual([s.frames[2].image]);
    } finally {
      a.close();
    }
    const before = digest(file);
    const imported = t.outputPath('external.filmscene');
    fs.copyFileSync(file, imported);
    ({ app, page } = await start(t, mock, imported, copy));
    await click(page, '打开工程');
    await click(page, '进入取景');
    await expect(page.getByText('Auto', { exact: true })).toBeVisible();
    await click(page, '另存工作副本');
    await expect(page.getByText('另存工作副本')).toHaveCount(0);
    await expect(page.getByRole('button', { name: '渲染', exact: true })).toBeVisible();
    await move(page);

    await click(page, '渲染');
    await expect(page.locator('.strip .thumbnail')).toHaveCount(4);
    expect(digest(imported)).toEqual(before);
    expect(mock.calls.filter((c) => c.url === '/tasks:atlasGenerate').at(-1).body.contextFrames).toHaveLength(
      2,
    );
    await click(page, 'Atlas 设置');
    await click(page, '移除密钥');
    await expect(page.getByText(/已移除本机密钥/)).toBeVisible();
    expect(fs.existsSync(t.outputPath('profile', 'atlas.bin'))).toBe(false);
    expect(mock.calls.filter((c) => c.url.startsWith('/blob/')).every((c) => !c.authenticated)).toBeTruthy();
  } finally {
    if (app) await app.close();
    mock.stop();
  }
});

test('multi-photo crop and independent text rounds continue into the shared viewport', async ({}, t) => {
  const mock = await service();
  const files = [t.outputPath('a.png'), t.outputPath('b.png')],
    multi = t.outputPath('multi.filmscene'),
    text = t.outputPath('text.filmscene');
  fs.mkdirSync(path.dirname(multi), { recursive: true });
  files.forEach((file, i) => fs.writeFileSync(file, picture(900, 800, i)));
  const { app, page } = await start(t, mock, files[0], multi);
  try {
    await app.evaluate(({ dialog }, filePaths) => {
      dialog.showOpenDialog = async () => ({ filePaths, canceled: false });
    }, files);
    await click(page, 'Atlas 设置');
    await page.getByLabel('Atlas API Key').fill(key);
    await click(page, '保存密钥');
    await expect(page.getByText('已使用系统安全存储加密保存。', { exact: true })).toBeVisible();
    await click(page, '关闭');
    await click(page, '新建工程');
    await click(page, '多图重建');
    await click(page, '选择 2–64 张照片');
    await click(page, '裁切照片 2');
    const box = await page.locator('.cropRect').boundingBox();
    await page.mouse.move(box.x + 60, box.y + 60);
    await page.mouse.down();
    await page.mouse.move(box.x + 60, box.y + 95);
    await page.mouse.up();
    await page.screenshot({ path: t.outputPath('multi.png'), scale: 'css' });
    await click(page, '确认联合估深');
    await expect(page.locator('.strip .thumbnail')).toHaveCount(2);
    await expect(page.locator('.task')).toContainText('场景描述已保存');
    const a = new Archive(multi);
    try {
      const inputs = a.rows.get(a.project.last).viewfinderStart.multiJob.inputs;
      expect(inputs[0].position).not.toEqual(inputs[1].position);
    } finally {
      a.close();
    }
    await page.getByTitle('返回首页').click();
    await app.evaluate(({ dialog }, filePath) => {
      dialog.showSaveDialog = async () => ({ filePath, canceled: false });
    }, text);
    await click(page, '新建工程');
    await click(page, '从文字开始');
    await page.getByLabel('起始图提示词').fill('庭院');
    await click(page, '2 张');
    await click(page, '生成候选图');
    await expect(page.locator('.candidates button')).toHaveCount(2);
    await page.getByLabel('起始图提示词').fill('清晨庭院');
    await click(page, '1 张');
    await click(page, '生成候选图');
    await expect(page.locator('.candidates button')).toHaveCount(3);
    await click(page, '第 1 轮候选 2');
    await page.screenshot({ path: t.outputPath('text.png'), scale: 'css' });
    await click(page, '继续裁切所选图');
    await click(page, '确认导入并估深');
    await expect(page.locator('.strip .thumbnail')).toHaveCount(1);
    await expect(page.getByText('Auto', { exact: true })).toBeVisible();
    const b = new Archive(text);
    try {
      const history = b.session(b.project.last).textImages;
      expect(history.accepted).toEqual({ version: history.versions[0].id, index: 1 });
    } finally {
      b.close();
    }
  } finally {
    await app.close();
    mock.stop();
  }
});

test('desktop asset handoff, ZIP editing, WebGL splat switching, simulation and exports', async ({}, t) => {
  const { saveReferences } = require('../dist/native/references.js');

  const { rgb, splatBytes } = require('./mock.cjs');
  const mock = await service();
  const raw = t.outputPath('seed.filmscene'),
    file = t.outputPath('zip.filmscene'),
    zip = t.outputPath('spatial.zip'),
    spz = t.outputPath('cloud.spz');
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(spz, splatBytes());
  const { fixture } = require('./fixture.cjs');
  const { session } = fixture(raw);
  const a = new Archive(raw, true);
  try {
    const frames = a.session(session).frames;
    const grid = { width: 1280, height: 720, fx: 900, fy: 900, cx: 640, cy: 360 };
    const assets = new Map();
    frames.forEach((f, i) => {
      const stem = 'test/' + i;
      f.image = stem + '.png';
      f.depth = stem + '.f32';
      delete f.confidence;
      f.camera.intrinsics = grid;
      f.camera.extrinsics.position = [i, 1, 3];
      assets.set(f.image, rgb);
      assets.set(f.depth, Buffer.from(new Float32Array(1280 * 720).fill(4).buffer));
    });
    assets.set('grid.json', Buffer.from(JSON.stringify(frames)));
    a.write(
      session,
      { 'viewfinderMedia.referenceFrames': 'grid.json', 'viewfinderMedia.previousSplats': [] },
      assets,
    );
    await saveReferences(a, a.session(session), { spatial: true, splats: false }, zip);
  } finally {
    a.close();
  }
  const { app, page } = await start(t, mock, zip, file);
  const destination = async (out) =>
    app.evaluate(({ dialog }, filePath) => {
      dialog.showSaveDialog = async () => ({ filePath, canceled: false });
    }, out);
  try {
    await click(page, 'Atlas 设置');
    await page.getByLabel('Atlas API Key').fill(key);
    await click(page, '保存密钥');
    await expect(page.getByText('已使用系统安全存储加密保存。', { exact: true })).toBeVisible();
    await click(page, '关闭');
    await click(page, '新建工程');
    await click(page, '从 ZIP 新建');
    await expect(page.locator('.strip .thumbnail')).toHaveCount(2);
    await expect(page.getByText('Auto', { exact: true })).toBeVisible();
    await click(page, '空间参考');
    await page.locator('.ref-grid button').first().click();
    await click(page, '停用');
    await expect(page.locator('.strip [data-hidden=true]')).toHaveCount(1);
    await page.getByTitle('撤销空间参考操作').click();
    await expect(page.locator('.strip [data-hidden=true]')).toHaveCount(0);
    await destination(t.outputPath('export.zip'));
    await click(page, '导出空间参考包');
    await expect(page.locator('.ref-summary')).toContainText('已导出 2 张');
    await page.screenshot({ path: t.outputPath('references.png'), scale: 'css' });
    await click(page, '关闭空间参考');
    await click(page, '重建');
    await expect(page.locator('.vf-splats')).toContainText('有效 2 张');
    await expect(page.locator('.referenceCells i')).toHaveCount(12);
    await expect(page.locator('.referenceCells .usable')).toHaveCount(2);
    await click(page, '生成草稿 · 500');
    await click(page, '确认草稿 · 500');
    await expect(page.locator('.sp-item')).toHaveCount(1);
    await page.evaluate(() => {
      window.vfSplatReady = false;
      window.addEventListener('vf-viewport', (e) => {
        if (e.detail.splatEvent === 'ready') window.vfSplatReady = true;
      });
    });
    await click(page, 'Splats');
    await expect.poll(() => page.evaluate(() => window.vfSplatReady)).toBeTruthy();
    await expect(page.locator('.sp-select')).not.toContainText('载入中');
    await expect(page.locator('.sp-warning')).toHaveCount(0);
    await page.screenshot({ path: t.outputPath('splat.png'), scale: 'css' });
    await click(page, 'Frames');
    await destination(t.outputPath('export.ply'));
    await page.locator('.sp-more').click();
    await click(page, '导出 PLY…');
    await expect.poll(() => fs.existsSync(t.outputPath('export.ply'))).toBeTruthy();
    await click(page, '关闭重建');
    await destination(t.outputPath('standalone.filmscene'));
    await app.evaluate(({ app }, p) => app.emit('open-file', { preventDefault() {} }, p), spz);
    await expect(page.locator('iframe')).toHaveAttribute('src', /scene=splat/);
    await expect(page.getByText('Auto', { exact: true })).toBeVisible();
    await app.evaluate(({ app }, p) => app.emit('open-file', { preventDefault() {} }, p), raw);
    await expect(page.getByText('另存工作副本')).toBeVisible();
    await click(page, '空间参考');
    await expect(page.getByText('追加 ZIP / SPZ')).toBeDisabled();
    await click(page, '关闭空间参考');
    await click(page, '重建');
    await expect(page.getByText('导入 SPZ')).toBeDisabled();
    expect(mock.calls.filter((c) => c.url === '/tasks:posedImages2Splats')).toHaveLength(1);
  } finally {
    await app.close();
    mock.stop();
  }
});
