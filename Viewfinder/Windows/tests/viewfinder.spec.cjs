const { test, expect, _electron: electron } = require('@playwright/test');
const { fixture } = require('./fixture.cjs');
const { Archive } = require('../dist/native/archive.js');
const fs = require('node:fs'),
  path = require('node:path'),
  crypto = require('node:crypto');
const hash = (file) => crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex');
async function launch(t, file) {
  const executablePath = process.env.FS_EXECUTABLE;
  const args = [...(executablePath ? [] : ['.']), '--user-data-dir=' + t.outputPath('profile')];
  if (process.env.CI) args.push('--use-angle=swiftshader', '--enable-unsafe-swiftshader');
  const app = await electron.launch({ args, executablePath });
  try {
    const page = await app.firstWindow();
    page.on('dialog', (dialog) => dialog.accept());
    page.on('pageerror', (e) => console.error('page error', e.message));
    page.on('console', (msg) => {
      if (msg.type() === 'error') console.error(msg.text());
    });
    await app.evaluate(({ dialog, BrowserWindow }, filename) => {
      dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [filename] });
      BrowserWindow.getAllWindows()[0].setContentSize(1440, 900);
    }, file);
    await page.getByRole('button', { name: '打开工程' }).click();
    await page.getByRole('button', { name: '进入取景' }).click();
    return { app, page, view: page.frameLocator('iframe') };
  } catch (e) {
    await app.close();
    throw e;
  }
}
async function output(app, file) {
  await app.evaluate(({ dialog }, filePath) => {
    dialog.showSaveDialog = async () => ({ filePath, canceled: false });
  }, file);
}
const state = (view) => view.locator('canvas[tabindex]').evaluate(() => window.viewfinder.getState());
async function waitReady(page, view) {
  await expect(page.getByText('Auto', { exact: true })).toBeVisible();
  await expect(view.locator('#status')).toHaveCount(0);
  expect(await view.locator('canvas[tabindex]').evaluate((el) => !!el.getContext('webgl2'))).toBe(true);
}
test('offline viewport, camera, visibility, results and independent project copy', async ({}, t) => {
  const file = t.outputPath('test.filmscene'),
    saved = t.outputPath('saved.filmscene'),
    image = t.outputPath('one.png');
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const { session, prefix } = fixture(file),
    before = hash(file);
  const { app, page, view } = await launch(t, file);
  try {
    await waitReady(page, view);
    expect(await page.evaluate(() => [typeof window.require, typeof window.process])).toEqual([
      'undefined',
      'undefined',
    ]);
    const canvas = view.locator('canvas[tabindex]');
    await page.locator('.strip').getByRole('button', { name: '镜头 2', exact: true }).click();
    await expect.poll(async () => (await state(view)).position[0]).toBeCloseTo(1.5, 5);
    await canvas.focus();
    await page.keyboard.down('w');
    try {
      await expect.poll(async () => (await state(view)).position[2]).toBeLessThan(-0.01);
    } finally {
      await page.keyboard.up('w');
    }
    await canvas.hover();
    const focal = (await state(view)).focal;
    await page.mouse.wheel(0, -100);
    await expect.poll(async () => (await state(view)).focal).not.toBe(focal);
    await page.getByRole('button', { name: '隐藏镜头 1' }).click();
    await expect(page.getByRole('button', { name: '显示镜头 1' })).toBeVisible();
    await view.locator('#coverage button').click();
    await expect(view.locator('#coverage button')).toHaveAttribute('aria-expanded', 'true');
    await page.getByRole('button', { name: '加机位' }).click();
    await expect(page.getByText('暂存机位 1')).toBeVisible();
    await page.getByRole('button', { name: '查看结果' }).click();
    await expect(page.getByRole('dialog').locator('img')).toBeVisible();
    await output(app, image);
    await page.getByRole('dialog').getByText('导出图片').click();
    await expect.poll(() => fs.existsSync(image)).toBeTruthy();
    await page.getByText('返回取景').click();
    await output(app, saved);
    await page.getByText('另存副本').click();
    await expect(page.getByText(/已另存到/)).toBeVisible();
    const b = new Archive(saved);
    try {
      expect(b.session(session).targets).toHaveLength(1);
      expect(b.session(session).hidden).toEqual([0]);
      expect(fs.readFileSync(image)).toEqual(b.data(prefix + '局部/画面 0.png'));
    } finally {
      b.close();
    }
    expect(hash(file)).toEqual(before);
    await page.getByTitle('返回首页').click();
    await page.locator('.recent button').first().click();
    await page.getByText('进入取景').click();
    await waitReady(page, view);
    await expect(page.getByText('暂存机位 1')).toBeVisible();
    await page.screenshot({ path: t.outputPath('synthetic.png') });
  } finally {
    await app.close();
  }
});
test('missing asset produces a visible error and home stays available', async ({}, t) => {
  const file = t.outputPath('missing.filmscene');
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fixture(file, 'missing');
  const { app, page } = await launch(t, file);
  try {
    await expect(page.locator('.failure')).toBeVisible();
    await page.getByTitle('返回首页').click();
    await expect(page.getByText('进入取景')).toBeVisible();
  } finally {
    await app.close();
  }
});
test('local mixed project and matched viewport', async ({}, t) => {
  test.skip(!process.env.FS_SAMPLE);
  const file = t.outputPath('mixed.filmscene');
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.copyFileSync(process.env.FS_SAMPLE, file);
  const before = hash(file);
  const { app, page, view } = await launch(t, file);
  try {
    await waitReady(page, view);
    const a = new Archive(file);
    try {
      expect((await state(view)).position).toEqual(a.session(a.project.last).cameraState.position);
      await page.screenshot({ path: t.outputPath('workspace.png'), scale: 'css' });
      await page.getByRole('button', { name: '显示', exact: true }).click();
      await page.getByText('对照视口').click();
      await page.getByRole('button', { name: '显示', exact: true }).click();
      await expect
        .poll(() => view.locator('canvas[tabindex]').evaluate((el) => [el.clientWidth, el.clientHeight]))
        .toEqual([960, 600]);
      await page.locator('iframe').screenshot({ path: t.outputPath('viewport-960x600.png'), scale: 'css' });
      await page.locator('.strip .eye').first().click();
      await page.getByText('加机位').click();
      await expect(page.getByText('暂存机位 1')).toBeVisible();
      const copy = t.outputPath('real-copy.filmscene');
      await output(app, copy);
      await page.getByText('另存副本').click();
      await expect(page.getByText(/已另存到/)).toBeVisible();
      const b = new Archive(copy);
      try {
        expect(b.session(a.project.last).hidden).toContain(0);
        expect(b.session(a.project.last).targets).toHaveLength(1);
        for (const s of a.project.sessions)
          if (s.id !== a.project.last) expect(b.rows.get(s.id)).toEqual(a.rows.get(s.id));
        const digest = (db) =>
          [...db.prepare('SELECT * FROM assets ORDER BY path,part').iterate()].map((r) => [
            r.path,
            r.part,
            crypto.createHash('sha256').update(r.bytes).digest('hex'),
          ]);
        expect(digest(b.db)).toEqual(digest(a.db));
      } finally {
        b.close();
      }
      await page.getByTitle('返回首页').click();
      await expect
        .poll(() => page.locator('.hero > img').evaluate((img) => img.naturalWidth))
        .toBeGreaterThan(0);
      await page.screenshot({ path: t.outputPath('home.png'), scale: 'css' });
      for (const session of a.project.sessions.filter(
        (s) => s.tool === 'viewfinder' && s.id !== a.project.last,
      )) {
        await page.locator('.sessions button').filter({ hasText: session.name }).click();
        await page.getByText('进入取景').click();
        await waitReady(page, view);
        await expect
          .poll(async () => (await state(view)).position)
          .toEqual(a.session(session.id).cameraState.position);
        await page.getByTitle('返回首页').click();
      }
      expect(hash(file)).toEqual(before);
    } finally {
      a.close();
    }
  } finally {
    await app.close();
  }
});
