const { test, expect, _electron } = require('@playwright/test');
const { fixture, picture } = require('./fixture.cjs');
const { Archive } = require('../dist/native/archive.js');
const fs = require('node:fs'),
  path = require('node:path');
test('empty project, explicit edit, directory discovery, clipboard, session lifecycle, help and persisted cover', async ({}, t) => {
  const folder = t.outputPath('library'),
    empty = path.join(folder, '新项目.filmscene'),
    sample = path.join(folder, '原工程.filmscene');
  fs.mkdirSync(folder, { recursive: true });
  const { session } = fixture(sample);
  const initial = fs.readFileSync(sample),
    executablePath = process.env.FS_EXECUTABLE;
  const args = [
    ...(executablePath ? [] : ['.']),
    '--user-data-dir=' + t.outputPath('profile'),
    '--use-mock-keychain',
  ];
  if (process.env.CI) args.push('--use-angle=swiftshader', '--enable-unsafe-swiftshader');
  const app = await _electron.launch({ args, executablePath });
  try {
    const p = await app.firstWindow();
    p.on('pageerror', (e) => console.error(e.message));
    const click = (name) => p.getByRole('button', { name, exact: true }).click({ timeout: 8000 });
    await app.evaluate(
      ({ dialog, BrowserWindow }, [dir, file]) => {
        globalThis.fetch = async () => {
          throw Error('offline');
        };
        BrowserWindow.getAllWindows()[0].setContentSize(1440, 900);
        dialog.showOpenDialog = async () => ({ filePaths: [dir] });
        dialog.showSaveDialog = async () => ({ filePath: file });
        dialog.showMessageBox = async () => ({ response: 1 });
      },
      [folder, empty],
    );
    await click('历史消耗');
    await expect(p.getByRole('dialog', { name: '历史消耗' })).toBeVisible();
    await p.getByTitle('关闭').click();
    await click('Atlas 设置');
    await p.getByLabel('Atlas API Key').fill('test-offline-local-only');
    await click('保存密钥');
    await expect(p.getByText('已使用系统安全存储加密保存。', { exact: true })).toBeVisible();
    await click('更改位置…');
    await expect(p.locator('.location')).toHaveText(folder);
    await click('关闭');
    await p.getByTitle(sample, { exact: true }).click();
    await click('进入取景');
    await expect(p.getByText('Auto', { exact: true })).toBeVisible();
    expect(fs.readFileSync(sample)).toEqual(initial);
    await click('原地编辑…');
    await expect(p.getByText('原地编辑…')).toHaveCount(0);
    await expect(p.getByText('Auto', { exact: true })).toBeVisible();
    await p.locator('.sessionTitle').click();
    await p.getByLabel('会话名').fill('取景已重命名');
    await p.getByLabel('会话名').press('Enter');
    await expect(p.locator('.sessionTitle')).toHaveText('取景已重命名');
    await click('帮助');
    await p.getByText(/命令面板　Ctrl/).click();
    await p.getByPlaceholder('搜索命令').fill('自动视场角');
    await p.getByPlaceholder('搜索命令').press('Enter');
    await expect(p.getByText('Auto', { exact: true })).toHaveClass('on');
    await p.getByTitle('返回首页').click();
    await expect(p.locator('.hero > img')).toBeVisible();
    const a = new Archive(sample);
    try {
      expect(a.rows.get(session).name).toBe('取景已重命名');
      expect(a.has('sessions/' + session + '/preview.png')).toBe(true);
    } finally {
      a.close();
    }
    await click('新建工程');
    await click('新建空项目');
    await p.getByLabel('新建空项目').fill('新项目');
    await click('确定');
    await expect(p.getByText('开始取景')).toBeVisible();
    await expect(p.locator('iframe[title="首页 3D 预览"]')).toBeVisible();
    await expect
      .poll(() =>
        p
          .frameLocator('iframe[title="首页 3D 预览"]')
          .locator('canvas')
          .evaluate(() => !!window.homePreview),
      )
      .toBe(true);
    await click('开始取景');
    await click('关闭');
    const b = new Archive(empty);
    try {
      expect(b.rows.size).toBe(0);
    } finally {
      b.close();
    }
    await p.evaluate(
      (bytes) => {
        const dt = new DataTransfer();
        dt.items.add(new File([new Uint8Array(bytes)], 'clipboard.png', { type: 'image/png' }));
        window.dispatchEvent(new ClipboardEvent('paste', { clipboardData: dt }));
      },
      Array.from(picture(360, 220, false)),
    );
    await expect(p.getByAltText('裁切预览')).toBeVisible();
    await click('确认导入并估深');
    await expect(p.locator('.task')).toBeVisible();
    await p.getByTitle('返回首页').click();
    await click('重命名会话');
    await p.getByLabel('重命名会话').fill('纸灯笼');
    await click('确定');
    await expect(p.locator('.hero h1')).toHaveText('纸灯笼');
    await click('删除会话…');
    await expect(p.getByText('开始取景')).toBeVisible();
    const c = new Archive(empty);
    try {
      expect(c.rows.size).toBe(0);
      expect(c.db.prepare('select count(*) n from assets').get().n).toBe(0);
    } finally {
      c.close();
    }
  } finally {
    await app.close();
  }
});
