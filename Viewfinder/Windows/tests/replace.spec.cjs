const { test, expect, _electron } = require('@playwright/test');
const { fixture, picture } = require('./fixture.cjs');
const { service, key } = require('./mock.cjs');
const { Archive } = require('../dist/native/archive.js');
const fs = require('node:fs'),
  path = require('node:path');
const click = (page, name) =>
  page.getByRole('button', { name, exact: true }).first().click({ timeout: 9000 });
test('local replacement: draw, pick A, coverage overlay, caption, RGBD preview, two depths, adopt and undo', async ({}, t) => {
  const dir = t.outputPath('replace'),
    file = path.join(dir, 'synthetic.filmscene');
  fs.mkdirSync(dir, { recursive: true });
  const { session: id } = fixture(file),
    archive = new Archive(file, true);
  const k = { width: 1280, height: 720, fx: 920, fy: 920, cx: 640, cy: 360 };
  const frames = archive.session(id).frames.map((f, i) => ({
    ...f,
    image: i + '.png',
    depth: i + '.f32',
    confidence: undefined,
    camera: { ...f.camera, intrinsics: k },
  }));
  const raw = Buffer.from(new Float32Array(k.width * k.height).fill(4).buffer),
    edited = picture(k.width, k.height, true);
  archive.write(
    id,
    { 'viewfinderMedia.referenceFrames': 'frames.json' },
    new Map([
      ['frames.json', Buffer.from(JSON.stringify(frames))],
      ['0.png', picture(k.width, k.height, false)],
      ['1.png', edited],
      ['0.f32', raw],
      ['1.f32', raw],
    ]),
  );
  archive.close();
  const mock = await service(),
    executablePath = process.env.FS_EXECUTABLE;
  const args = [
    ...(executablePath ? [] : [process.env.FS_REPLACE_ROOT || '.']),
    '--user-data-dir=' + t.outputPath('profile'),
    '--use-mock-keychain',
  ];
  if (process.env.CI) args.push('--use-angle=swiftshader', '--enable-unsafe-swiftshader');
  let app;
  try {
    app = await _electron.launch({
      args,
      executablePath,
      env: { ...process.env, FILM_SCENE_SERVICE_FILE: path.join(dir, 'service.json') },
    });
    const page = await app.firstWindow();

    page.on('pageerror', (e) => console.error(e.message.replaceAll(key, '***')));
    await app.evaluate(
      ({ dialog, BrowserWindow }, [file, base]) => {
        dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [file] });
        dialog.showMessageBox = async () => ({ response: 1 });
        BrowserWindow.getAllWindows()[0].setContentSize(1360, 830);
        const original = globalThis.fetch;
        globalThis.fetch = (url, init) => {
          const u = new URL(String(url));
          if (!['api.atlas.worldlabs.ai', 'test.invalid'].includes(u.hostname))
            throw Error('unexpected host');
          return original(base + u.pathname.replace(/^\/api\/v2/, '') + u.search, init);
        };
      },
      [file, mock.url],
    );
    await page.waitForLoadState('domcontentloaded');
    await page.evaluate((key) => window.desktop.key('save', key), key);
    await click(page, '打开工程');
    await click(page, '原地编辑…');
    await expect(page.getByRole('button', { name: '原地编辑…' })).toHaveCount(0);
    await click(page, '进入取景');
    await expect(page.getByText('Auto', { exact: true })).toBeVisible();
    await page.locator('.strip .thumbnail').first().click();
    const modal = page.locator('.vf-replace');
    const viewport = page.frameLocator('iframe[title=取景器]').locator('canvas[tabindex]');
    await expect(page.locator('.rx-entry button').first()).toBeEnabled();
    const observation = await viewport.evaluate(() => window.viewfinder.getState());
    await page.evaluate(() =>
      window.dispatchEvent(
        new CustomEvent('vf-edit-return', {
          detail: {
            taskID: 'synthetic-event',
            index: 0,
            path: '1.png',
            rects: [{ x: 0.05, y: 0.2, width: 0.15, height: 0.4 }],
          },
        }),
      ),
    );
    await expect(modal.getByText(/带入的选区待确认/)).toBeVisible();
    await expect.poll(() => page.evaluate(() => window.vfMcp.draft?.awaitingRegionConfirmation)).toBe(true);
    await click(modal, '完成框选');
    await expect.poll(() => page.evaluate(() => window.vfMcp.draft?.awaitingRegionConfirmation)).toBe(false);
    await click(modal, '放弃');
    await expect.poll(() => page.evaluate(() => window.vfMcp.draft)).toBeNull();
    const restored = await viewport.evaluate(() => window.viewfinder.getState());
    expect(restored.selectedFrames).toEqual(observation.selectedFrames);
    expect(restored.position).toEqual(observation.position);
    await click(page, '局部修改');
    await modal
      .locator('input[type=file]')
      .setInputFiles({ name: 'edited.png', mimeType: 'image/png', buffer: edited });
    await expect(modal.getByText('重新导入改图 C')).toBeVisible();
    const box = await modal.locator('.rx-board').boundingBox();
    const drag = async (x, y, w, h) => {
      await page.mouse.move(box.x + box.width * x, box.y + box.height * y);
      await page.mouse.down();
      await page.mouse.move(box.x + box.width * (x + w), box.y + box.height * (y + h), { steps: 5 });
      await page.mouse.up();
    };
    await drag(0.2, 0.3, 0.22, 0.14);
    await drag(0.53, 0.33, 0.13, 0.32);
    await expect(modal.locator('[data-rect]')).toHaveCount(2);
    await drag(0.55, 0.45, 0.035, 0.05);
    await expect(modal.locator('[data-rect]')).toHaveCount(2);
    await page.keyboard.press('Delete');
    await expect(modal.locator('[data-rect]')).toHaveCount(1);
    await click(modal, '完成框选');
    await click(modal, '选择参考机位…');
    await modal.locator('.rx-strip button').first().click();
    await click(modal, '取消选择');
    await expect(modal.getByText('生成替换预览 · 50 分')).toBeDisabled();
    await click(modal, '选择参考机位…');
    await modal.locator('.rx-strip button').first().click();
    await page.keyboard.press('Space');
    await expect(modal.locator('.rx-mask')).toBeVisible();
    await page.screenshot({ path: t.outputPath('replace-overlay.png') });
    await click(modal, '确认选择');
    await click(modal, '重新生成提示词 · 20 分');
    await click(modal, '取消');
    expect(mock.calls.filter((c) => c.url.startsWith('/tasks:'))).toHaveLength(0);
    await click(modal, '重新生成提示词 · 20 分');
    await click(modal, '确认生成 · 20 分');
    await expect(modal.getByLabel('本次替换提示词')).toHaveValue('彩色摄影棚');
    await modal.getByLabel('局部种子').fill('9223372036854775808');
    await expect(modal.getByText(/种子须为/)).toBeVisible();
    await modal.getByLabel('局部种子').fill('9223372036854775807');
    await click(modal, '未锁定');
    await click(modal, '生成替换预览 · 50 分');
    await click(modal, '确认生成 · 50 分');
    const frame = modal.frameLocator('iframe').locator('canvas');
    await expect(modal.getByText('有效深度 100%')).toBeVisible();
    expect(await frame.evaluate(() => window.pairState().validFraction)).toBe(1);
    await click(modal, '同深度查看改图 C');
    await expect(modal.getByLabel('预览画面版本')).toHaveValue('1');
    await click(modal, '返回调整');
    await expect(modal.getByLabel('本次替换提示词')).toHaveValue('彩色摄影棚');
    await expect(modal.getByLabel('局部种子')).toHaveValue('9223372036854775807');
    await click(modal, '放弃');
    await page.getByLabel('当前版本').selectOption('2');
    await click(modal, '重新生成 · 50 分');
    await click(modal, '确认生成 · 50 分');
    await expect(modal.getByLabel('预览画面版本')).toHaveValue('3');
    await click(modal, '同深度查看改图 C');
    await expect(modal.getByLabel('改图深度').locator('option')).toHaveCount(2);
    await modal.getByLabel('改图深度').selectOption({ index: 0 });
    await expect(modal.getByText('有效深度 100%')).toBeVisible();
    await page.screenshot({ path: t.outputPath('replace-pair.png') });
    await click(modal, '采用此版本');
    const selected = page.locator('.rx-entry option:checked');
    await expect(selected).toHaveText(/外部改图/);
    await page.locator('header [title="撤销"]').click();
    await expect(selected).toHaveText(/原图/);
    expect(mock.calls.filter((c) => c.url === '/tasks:atlasGenerate')).toHaveLength(2);
    for (const c of mock.calls.filter((c) => c.url === '/tasks:atlasGenerate'))
      expect(c.wire).toContain('"seed":9223372036854775807');
    expect(mock.calls.filter((c) => c.url === '/tasks:atlasComposePrompt')).toHaveLength(1);
  } finally {
    await app?.close();
    mock.stop();
  }
});
