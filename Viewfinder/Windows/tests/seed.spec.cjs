const { test, expect, _electron } = require('@playwright/test');
const { fixture } = require('./fixture.cjs');
const { Archive } = require('../dist/native/archive.js');
const fs = require('node:fs'),
  path = require('node:path');

test('render and video fields retain exact Int64 input through edit, lock and reopen', async ({}, t) => {
  const file = t.outputPath('Seed-Int64.filmscene');
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const { session } = fixture(file);
  const executablePath = process.env.FS_EXECUTABLE;
  const args = [
    ...(executablePath ? [] : ['.']),
    '--user-data-dir=' + t.outputPath('profile'),
    '--use-mock-keychain',
  ];
  if (process.env.CI) args.push('--use-angle=swiftshader', '--enable-unsafe-swiftshader');
  const max = '9223372036854775807';
  const app = await _electron.launch({ args, executablePath });
  try {
    const p = await app.firstWindow(),
      click = (name) => p.getByRole('button', { name, exact: true }).click();
    await app.evaluate(({ dialog }, file) => {
      dialog.showOpenDialog = async () => ({ filePaths: [file] });
      dialog.showMessageBox = async () => ({ response: 1 });
      globalThis.fetch = async () => {
        throw Error('offline');
      };
    }, file);
    await click('打开工程');
    await click('原地编辑…');
    await expect(p.getByText('原地编辑…')).toHaveCount(0);
    await click('进入取景');
    await expect(p.getByText('Auto', { exact: true })).toBeVisible();
    await click('提示词设置');
    const seed = p.getByLabel('种子', { exact: true });
    await seed.fill('9223372036854775808');
    await seed.press('Enter');
    await expect(p.getByText(/种子须为/)).toBeVisible();
    await seed.fill(max);
    await click('锁定');
    await expect(seed).toHaveValue(max);
    await expect(p.getByRole('button', { name: '锁定', exact: true })).toHaveAttribute(
      'aria-pressed',
      'true',
    );
    await p.screenshot({ path: t.outputPath('seed-render.png'), scale: 'css' });
    await click('关闭提示词设置');
    await click('视频');
    await click('视频生成设置');
    await p.getByLabel('下次种子').fill('9223372036854775806');
    await p.getByLabel('锁定种子').click();
    await expect(p.getByLabel('锁定种子')).toBeChecked();
    await expect(seed).toHaveValue('9223372036854775806');
    await seed.fill(max);
    await seed.press('Enter');
    await expect
      .poll(() =>
        p.evaluate(async () => {
          const s = await window.desktop.video(window.vfMcp.token, 'state');
          return s.options.seed;
        }),
      )
      .toBe(max);
    await p.screenshot({ path: t.outputPath('seed-video.png'), scale: 'css' });
    await p.getByTitle('返回首页').click();
    await click('进入取景');
    await click('提示词设置');
    await expect(seed).toHaveValue(max);
    await click('关闭提示词设置');
    await click('视频');
    await click('视频生成设置');
    await expect(seed).toHaveValue(max);
  } finally {
    await app.close();
  }
  const a = new Archive(file);
  try {
    const row = a.rows.get(session);
    for (const entry of [row.generation, row.videoOptions, row.viewfinderSettings]) {
      expect(entry.seed).toBe(max);
      expect(entry.locked).toBe(true);
    }
    const data = a.db
      .prepare('SELECT CAST(json AS TEXT) AS value FROM manifest WHERE key=?')
      .get(session).value;
    expect(data.split('"seed":' + max).length - 1).toBe(3);
  } finally {
    a.close();
  }
});
