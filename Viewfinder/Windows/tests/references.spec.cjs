const { test, expect, _electron: electron } = require('@playwright/test');
const { fixture, picture } = require('./fixture.cjs');
const { Archive } = require('../dist/native/archive.js');
const { readReferences } = require('../dist/native/references.js');
const fs = require('node:fs'),
  path = require('node:path');
test('space references: ZIP creation, lens calibration, replacement, export, append and undo in Electron', async ({}, t) => {
  const source = t.outputPath('source.filmscene'),
    zip = t.outputPath('first.zip'),
    work = t.outputPath('book.filmscene'),
    edit = t.outputPath('replacement.png'),
    second = t.outputPath('after.zip');
  fs.mkdirSync(path.dirname(source), { recursive: true });
  fixture(source);
  fs.writeFileSync(edit, picture(320, 180, 1));
  const before = fs.readFileSync(source);
  const executablePath = process.env.FS_EXECUTABLE;
  const args = [...(executablePath ? [] : ['.']), '--user-data-dir=' + t.outputPath('profile')];
  if (process.env.CI) args.push('--use-angle=swiftshader', '--enable-unsafe-swiftshader');
  const app = await electron.launch({ args, executablePath });
  try {
    const page = await app.firstWindow();
    page.on('dialog', (dialog) => dialog.accept());
    page.on('pageerror', (err) => console.error(err.message));
    await app.evaluate(
      ({ dialog, BrowserWindow }, files) => {
        BrowserWindow.getAllWindows()[0].setContentSize(1440, 900);
        dialog.showOpenDialog = async () => ({ filePaths: [files.shift()] });
        dialog.showSaveDialog = async () => ({ filePath: files.shift() });
      },
      [source, zip, zip, work, edit, second, zip],
    );
    const button = (name) => page.getByRole('button', { name, exact: true });
    const panel = page.locator('.ref-panel'),
      cards = panel.locator('.ref-grid button');
    await button('打开工程').click();
    await button('进入取景').click();
    await button('空间参考').click();
    await expect(button('追加 ZIP / SPZ')).toBeDisabled();
    await panel.getByLabel(/已有 SPZ/).uncheck();
    await button('导出空间参考包').click();
    await expect(panel.getByRole('status')).toContainText('已导出 2 张参考');
    expect(fs.readFileSync(source)).toEqual(before);
    await app.evaluate(({ BrowserWindow }) =>
      BrowserWindow.getAllWindows()[0].webContents.send('system-open', ':references'),
    );
    await expect(panel).toHaveCount(0);
    await expect.poll(() => fs.existsSync(work)).toBeTruthy();
    await button('空间参考').click();
    await expect(cards).toHaveCount(2);
    await cards.first().click();
    const x = panel.getByLabel('位置 X', { exact: true });
    await x.fill('2.75');
    await panel.getByLabel('旋转 ° Y', { exact: true }).fill('35');
    await button('应用校准').click();
    await expect(page.getByTitle('撤销空间参考操作')).toBeEnabled();
    await expect(x).toHaveValue('2.75');
    await button('替换画面').click();
    await expect(panel.getByRole('button', { name: /恢复 镜头 1/ })).toBeVisible();
    await button('停用').click();
    await expect(button('启用')).toBeVisible();
    await panel.getByLabel(/包含已停用/).check();
    await button('导出空间参考包').click();
    await expect(panel.getByRole('status')).toContainText('已导出 2 张参考');
    const pack = await readReferences(second);
    expect(pack.frames[0].camera.extrinsics.position[0]).toBe(2.75);
    expect(pack.hidden).toEqual([0]);
    expect(pack.assets.get(pack.frames[0].image)).toEqual(fs.readFileSync(edit));
    await button('追加 ZIP / SPZ').click();
    await expect(cards).toHaveCount(4);
    await page.getByTitle('撤销空间参考操作').click();
    await expect(cards).toHaveCount(2);
    await page.screenshot({ path: t.outputPath('reference-panel.png'), scale: 'css' });
    const db = new Archive(work);
    try {
      expect(db.session(db.project.last).frames.length).toBe(2);
    } finally {
      db.close();
    }
  } finally {
    await app.close();
  }
});
