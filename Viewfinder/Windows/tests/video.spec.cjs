const { test, expect, _electron } = require('@playwright/test');
const { fixture, picture, id: uuid } = require('./fixture.cjs');
const { Archive } = require('../dist/native/archive.js');
const { encodeDepth } = require('../dist/native/depth.js');
const { unzipSync } = require('fflate');
const fs = require('node:fs'),
  path = require('node:path');

function project(file) {
  const { session } = fixture(file),
    archive = new Archive(file, true);
  try {
    const id = uuid(),
      pathID = uuid(),
      k = { width: 320, height: 180, fx: 240, fy: 240, cx: 160, cy: 90 };
    const cameras = [0, 1, 2].map((x) => ({
      intrinsics: k,
      extrinsics: { position: [x, 0, 0], quaternion: [0, 0, 0, 1], coordinateSystem: 'rub' },
    }));
    const path = {
      id: pathID,
      name: '手动路径',
      count: 3,
      fps: 30,
      fov: 45,
      hidden: false,
      closed: false,
      recorded: false,
      tilt: 0,
      root: cameras[0].extrinsics,
      keys: cameras.map((c) => ({ id: uuid(), pose: c.extrinsics, hidden: false })),
      selected: id,
      takes: [
        {
          id,
          cameras,
          done: true,
          terminal: false,
          seed: 42,
          fps: 23.976,
          prompt: '',
          enhance: false,
          references: archive.session(session).frames,
          returnDepth: true,
        },
      ],
    };
    const files = new Map();
    for (let i = 0; i < 3; i++) {
      const name = 'video/' + id + '/frame-000' + (i + 1);
      files.set(name + '.png', picture(k.width, k.height, i % 2));
      files.set(
        name + '-depth.exr',
        encodeDepth(Buffer.from(new Float32Array(k.width * k.height).fill(2).buffer), k),
      );
    }
    archive.write(session, { videoPaths: [path], videoSelection: pathID }, files);
  } finally {
    archive.close();
  }
  return session;
}
test('视频 · 成片跟随与取帧，七种导出，119 帧环绕、手动路径、确认取消和 FBX', async ({}, t) => {
  const file = t.outputPath('video.filmscene');
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const session = project(file),
    executablePath = process.env.FS_EXECUTABLE;
  const args = [
    ...(executablePath ? [] : [process.env.FS_VIDEO_ROOT || '.']),
    '--use-mock-keychain',
    '--user-data-dir=' + t.outputPath('profile'),
  ];
  if (process.env.CI) args.push('--use-angle=swiftshader', '--enable-unsafe-swiftshader');
  const app = await _electron.launch({
    args,
    executablePath,
    env: { ...process.env, FILM_SCENE_SERVICE_FILE: t.outputPath('service.json') },
  });
  try {
    const page = await app.firstWindow();
    const errors = [];
    page.on('pageerror', (e) => errors.push(e.message));
    const button = (name) => page.getByRole('button', { name, exact: true }).first();
    await app.evaluate(
      ({ dialog, BrowserWindow }, files) => {
        BrowserWindow.getAllWindows()[0].setContentSize(1360, 820);
        dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [files.shift()] });
        dialog.showMessageBox = async () => ({ response: 1 });
        globalThis.fetch = async () => {
          throw Error('offline video test');
        };
      },
      [file, path.resolve(__dirname, '../../Tests/fixtures/camera-ascii.fbx')],
    );
    await button('打开工程').click();
    await button('原地编辑…').click();
    await expect(button('原地编辑…')).toHaveCount(0);
    await button('进入取景').click();
    await expect(page.getByText('Auto', { exact: true })).toBeVisible();
    await button('视频').click();
    await expect(page.locator('.vf-preview img')).toBeVisible();
    await page.keyboard.press('f');
    await expect(page.locator('.vf-max')).toBeVisible();
    await page.keyboard.press('Escape');
    await page.keyboard.press('Period');
    await expect(page.getByLabel('视频播放头')).toHaveValue('1');
    const expected = picture(320, 180, true).toString('base64');
    await expect(page.locator('.vf-preview img')).toHaveAttribute('src', 'data:image/png;base64,' + expected);
    for (const mode of [
      '下载 MP4',
      '当前帧 PNG',
      '合成展示 MP4',
      '合成展示 PNG',
      '相机路径 MP4',
      '相机路径 PNG',
      '素材包 ZIP',
    ]) {
      if (mode === '合成展示 MP4')
        await page.evaluate(() =>
          Object.defineProperty(window, 'VideoEncoder', { value: undefined, configurable: true }),
        );
      const target = t.outputPath(mode + '.' + mode.slice(-3).toLowerCase());
      await app.evaluate(({ dialog }, filePath) => {
        dialog.showSaveDialog = async () => ({ filePath, canceled: false });
      }, target);
      await button('导出视频').click();
      await button(mode).click();
      await expect.poll(() => fs.existsSync(target)).toBeTruthy();
      const bytes = fs.readFileSync(target);
      if (mode.endsWith('MP4')) expect(bytes.toString('ascii', 4, 8)).toBe('ftyp');
      else if (mode.endsWith('PNG')) expect(bytes.toString('ascii', 1, 4)).toBe('PNG');
      else expect(JSON.parse(Buffer.from(unzipSync(bytes)['scene.json']).toString()).frames.length).toBe(3);
    }
    await page.screenshot({ path: t.outputPath('take.png'), scale: 'css' });
    await button('加入空间参考').click();
    await expect(button('已加入')).toBeVisible();
    await expect(page.getByLabel('视频播放头')).toHaveValue('1');
    await button('返回路径').click();
    await button('环绕').click();
    const count = page.locator('.vf-video [aria-label="帧"]');
    await count.fill('119');
    await count.press('Enter');
    await expect(page.locator('.vf-video')).toContainText('119 帧');
    await page.keyboard.press('Space');
    await expect.poll(() => page.getByLabel('视频播放头').inputValue()).not.toBe('0');
    await page.keyboard.press('Space');
    await button('相机路径').click();
    await expect(button('关键帧 · C')).toBeVisible();
    await page.keyboard.press('c');
    await page.keyboard.press('c');
    await page.locator('.vf-video button.primary').click();
    await button('取消提交').click();
    await page.getByTitle('检查器 (`)').click();
    await expect(page.locator('.vf-video')).toHaveCount(0);
    await app.evaluate(({ BrowserWindow }) =>
      BrowserWindow.getAllWindows()[0].webContents.send('system-open', ':video-import'),
    );
    await expect(page.getByText('FBX · 60 帧')).toBeVisible();
    await page.screenshot({ path: t.outputPath('fbx.png'), scale: 'css' });
    expect(errors).toEqual([]);
  } finally {
    await app.close();
  }
  const archive = new Archive(file);
  try {
    expect(archive.session(session).frames.at(-1).videoFrame.index).toBe(1);
    const paths = archive.rows.get(session).videoPaths;
    expect(paths.map((p) => p.count)).toEqual([3, 119, 120, 60]);
    expect(paths[2].keys).toHaveLength(2);
    expect(paths[2].takes).toHaveLength(0);
  } finally {
    archive.close();
  }
});
