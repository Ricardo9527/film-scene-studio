const { test, expect, _electron: electron } = require('@playwright/test');
const { fixture, picture } = require('./fixture.cjs');
const { Archive } = require('../dist/native/archive.js');
const fs = require('node:fs'),
  path = require('node:path'),
  { gzipSync } = require('node:zlib');
function sample() {
  const n = 256,
    raw = Buffer.alloc(16 + n * 20);
  raw.write('NGSP');
  raw.writeUInt32LE(3, 4);
  raw.writeUInt32LE(n, 8);
  raw[13] = 12;
  for (let i = 0; i < n; i++) {
    const p = 16 + 9 * i;
    raw.writeIntLE(((i % 16) - 8) * 512, p, 3);
    raw.writeIntLE(((i >> 4) - 8) * 512, p + 3, 3);
    raw.writeIntLE(-16384, p + 6, 3);
    raw[16 + 9 * n + i] = 255;
    raw.fill(159, 16 + 10 * n + 3 * i, 16 + 10 * n + 3 * i + 3);
    raw.fill(120, 16 + 13 * n + 3 * i, 16 + 13 * n + 3 * i + 3);
    raw.writeUInt32LE(0xc0000000, 16 + 16 * n + 4 * i);
  }
  return gzipSync(raw);
}
test('Splat region and local result switch, rename, export and delete in the actual viewport', async ({}, t) => {
  const source = t.outputPath('original.filmscene'),
    work = t.outputPath('copy.filmscene'),
    spz = t.outputPath('small.spz'),
    ply = t.outputPath('small.ply');
  fs.mkdirSync(path.dirname(source), { recursive: true });
  const { session, frames } = fixture(source);
  const db = new Archive(source, true);
  try {
    const assets = new Map();
    const width = 960,
      height = 720;
    const refs = frames.map((frame, i) => {
      const image = i + '.png',
        depth = i + '.f32';
      assets.set('posed/' + image, picture(width, height, i));
      assets.set('posed/' + depth, Buffer.from(new Float32Array(width * height).fill(4 + i).buffer));
      return {
        ...frame,
        image,
        depth,
        camera: { ...frame.camera, intrinsics: { width, height, fx: 720, fy: 720, cx: 480, cy: 360 } },
      };
    });
    assets.set('posed/frames.json', Buffer.from(JSON.stringify(refs)));
    db.write(
      session,
      { viewfinderMedia: { referenceFrames: 'posed/frames.json', importedPrompt: '合成测试' } },
      assets,
    );
  } finally {
    db.close();
  }
  fs.writeFileSync(spz, sample());
  const executablePath = process.env.FS_EXECUTABLE;
  const args = [
    ...(executablePath ? [] : ['.']),
    '--use-mock-keychain',
    '--user-data-dir=' + t.outputPath('profile'),
  ];
  if (process.env.CI) args.push('--use-angle=swiftshader', '--enable-unsafe-swiftshader');
  const app = await electron.launch({ args, executablePath });
  try {
    const page = await app.firstWindow(),
      v = page.frameLocator('iframe');
    page.on('pageerror', (e) => console.error(e.message));
    const click = (name) => page.getByRole('button', { name, exact: true }).click();
    await app.evaluate(
      ({ dialog, BrowserWindow }, files) => {
        BrowserWindow.getAllWindows()[0].setContentSize(1440, 900);
        dialog.showOpenDialog = async () => ({ filePaths: [files.shift()] });
        dialog.showSaveDialog = async () => ({ filePath: files.shift() });
      },
      [source, work, spz, ply],
    );
    await app.evaluate(
      (_electron, data) => {
        let serial = 0;
        globalThis.splatsCalls = [];
        globalThis.fetch = async (url, options) => {
          const route = new URL(url).pathname.split('/').at(-1);
          if (route === 'assets') return Response.json({ id: 'asset' + ++serial });
          if (route === 'tasks:posedImages2Splats') {
            const body = JSON.parse(options.body);
            globalThis.splatsCalls.push(body);
            return Response.json({ id: body.refine ? 'final' : 'draft' });
          }
          if (route.endsWith(':wait')) {
            const id = route.split(':')[0];
            return Response.json({
              id,
              done: true,
              response:
                id === 'draft'
                  ? { draftSplat: { assetId: 'small' } }
                  : { refinedSplats: { 100: { assetId: 'high' }, 200: { assetId: 'higher' } } },
            });
          }
          if (route.endsWith(':createReadUrl'))
            return Response.json({ readUrl: 'https://local.invalid/sample' });
          if (route === 'sample') return new Response(Uint8Array.from(data));
          throw Error('Unexpected network request');
        };
      },
      [...sample()],
    );
    await click('Atlas 设置');
    await page.getByLabel('Atlas API Key').fill('synthetic-splats-offline-test');
    await click('保存密钥');
    await expect(page.getByRole('status').filter({ hasText: /加密保存/ })).toBeVisible();
    await click('关闭');
    await click('打开工程');
    await click('进入取景');
    await click('另存工作副本');
    await expect(page.getByRole('button', { name: '另存工作副本' })).toHaveCount(0);
    await click('重建');
    await click('设置重点区域');
    await expect(v.locator('#gate')).toBeHidden();
    const y = page.getByLabel('旋转 Y');
    await y.fill('37');
    await y.press('Enter');
    await expect(y).toHaveValue('37');
    await page.getByTitle('撤销区域编辑').click();
    await expect(y).toHaveValue('0');
    await page.getByTitle('重做区域编辑').click();
    await expect(y).toHaveValue('37');
    await page.screenshot({ path: t.outputPath('splat-region.png'), scale: 'css' });
    const center = page.getByLabel('中心 X');
    await center.fill('0');
    await center.press('Enter');
    await expect(center).toHaveValue('0');
    const box = await v.locator('canvas[tabindex]').boundingBox();
    const cx = box.x + box.width / 2,
      cy = box.y + box.height / 2;
    await page.mouse.move(cx, cy);
    await page.mouse.down();
    await page.mouse.move(cx + 44, cy, { steps: 5 });
    await expect(center).not.toHaveValue('0');
    await page.mouse.up();
    await page.getByTitle('撤销区域编辑').click();
    await expect(center).toHaveValue('0');
    const field = await center.boundingBox();
    await page.mouse.move(field.x + 10, field.y + 10);
    await page.mouse.down();
    await page.mouse.move(field.x + 40, field.y + 10, { steps: 5 });
    await page.mouse.up();
    await expect(center).toHaveValue('0.3');
    await page.getByTitle('撤销区域编辑').click();
    await expect(center).toHaveValue('0');
    await click('完成');
    await expect(v.locator('#gate')).toBeVisible();
    const pose = () => v.locator('canvas[tabindex]').evaluate(() => window.viewfinder.getState().position);
    const before = await pose();
    await click('导入 SPZ');
    const result = page.locator('.sp-item').filter({ hasText: 'small' });
    await expect(result).toHaveAttribute('data-selected', 'true');
    await expect(result).not.toContainText('载入中');
    await expect(page.locator('.vf-splats [role=alert]')).toHaveCount(0);
    await expect(result).toHaveAttribute('data-selected', 'true');
    expect(await pose()).toEqual(before);
    await page.screenshot({ path: t.outputPath('splat-preview.png'), scale: 'css' });
    await click('关闭重建');
    await expect(page.locator('.vf-splats')).toHaveCount(0);
    await click('重建');
    await expect(result).toHaveAttribute('data-selected', 'true');
    await expect(result).not.toContainText('载入中');
    expect(await pose()).toEqual(before);
    await click('Frames');
    await expect(result).toHaveAttribute('data-selected', 'false');
    await click('Splats');
    await expect(result).toHaveAttribute('data-selected', 'true');
    await expect(result).not.toContainText('载入中');
    await click('Frames');
    await result.click({ button: 'right' });
    await click('重命名…');
    await page.getByLabel('名称', { exact: true }).fill('本地样例');
    await click('保存');
    const card = page.locator('.sp-item').filter({ hasText: '本地样例' });
    await card.hover();
    await click('导出 本地样例');
    await click('导出 PLY…');
    await expect.poll(() => fs.existsSync(ply)).toBeTruthy();
    expect(fs.readFileSync(ply).subarray(0, 80).toString()).toContain('element vertex 256');
    await expect(card).toHaveAttribute('data-selected', 'false');
    await card.click({ button: 'right' });
    await click('删除…');
    await click('确认删除');
    await expect(card).toHaveCount(0);
    await click('生成草稿 · 500');
    expect(await app.evaluate(() => globalThis.splatsCalls.length)).toBe(0);
    await click('确认草稿 · 500');
    await expect(page.locator('.sp-item')).toHaveCount(1);
    await page.getByLabel('使用当前提示词').check();
    await click('生成精修 · 5,000');
    await click('确认精修 · 5,000');
    await expect(page.locator('.sp-item')).toHaveCount(3);
    await expect(page.locator('.sp-item[data-selected=true]')).toHaveCount(0);
    const calls = await app.evaluate(() => globalThis.splatsCalls);
    expect(calls.map((c) => c.refine)).toEqual([false, true]);
    expect(calls[0].prompt).toBeUndefined();
    expect(calls[1].prompt).toEqual('合成测试');
    expect(calls[1].regionOfInterest.frame.quaternion[1]).toBeCloseTo(Math.sin((37 * Math.PI) / 360));
    await click('编辑重点区域');
    await expect(y).toHaveValue('37');
    await click('移除');
    await expect(page.getByRole('button', { name: '设置重点区域' })).toBeVisible();
    const db = new Archive(work);
    try {
      expect(db.rows.get(session).splatRegion).toBeNull();
    } finally {
      db.close();
    }
  } finally {
    await app.close();
  }
});
