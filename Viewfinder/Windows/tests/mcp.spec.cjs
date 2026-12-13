const { test, expect, _electron } = require('@playwright/test');
const { fixture } = require('./fixture.cjs'),
  client = require('./mcpClient.cjs');
const fs = require('node:fs'),
  path = require('node:path');
test('MCP stdio to private live service: read, recall, capture, edits, stale writes and edit handoff', async ({}, t) => {
  const file = t.outputPath('live.filmscene'),
    descriptor = t.outputPath('local', 'service.json'),
    copy = t.outputPath('copy.filmscene');
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const { session } = fixture(file);
  const executablePath = process.env.FS_EXECUTABLE;
  const args = [
    ...(executablePath ? [] : ['.']),
    '--user-data-dir=' + t.outputPath('profile'),
    '--use-mock-keychain',
  ];
  if (process.env.CI) args.push('--use-angle=swiftshader', '--enable-unsafe-swiftshader');
  const app = await _electron.launch({
    executablePath,
    args,
    env: { ...process.env, FILM_SCENE_SERVICE_FILE: descriptor },
  });
  let c;
  try {
    const page = await app.firstWindow();
    page.on('dialog', (d) => d.accept());
    await app.evaluate(
      ({ dialog }, [file, copy]) => {
        global.fetch = async () => {
          throw Error('offline');
        };
        dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [file] });
        dialog.showSaveDialog = async () => ({ canceled: false, filePath: copy });
      },
      [file, copy],
    );
    const server = executablePath
      ? path.join(
          path.dirname(executablePath),
          process.platform === 'darwin' ? '../Resources' : 'resources',
          'MCP',
          'server.mjs',
        )
      : undefined;
    c = client(descriptor, server);
    await expect.poll(async () => (await c.tool('get_film_scene_service_status')).running).toBe(true);
    expect((await c.tool('open_film_scene')).launched).toBe(true);
    const project = () => c.tool('get_film_scene_project');
    const ready = async () => {
      let p;
      await expect
        .poll(async () => {
          try {
            p = await project();
            return !!p.ready;
          } catch {
            return false;
          }
        })
        .toBe(true);
      return p;
    };
    const edit = async (name, args = {}) => c.tool(name, { revision: (await ready()).revision, ...args });
    await page.getByRole('button', { name: '打开工程', exact: true }).first().click();
    await page.getByText('进入取景', { exact: true }).waitFor();
    const home = await project();
    await c.tool('open_film_scene_session', { revision: home.revision, sessionID: session });
    const old = await ready();
    await edit('move_film_scene_camera', { action: 'recall', index: 1 });
    await ready();
    expect(
      (await c.raw('edit_film_scene_frames', { action: 'hide', indices: [0], revision: old.revision }))
        .content[0].text,
    ).toContain('STALE_REVISION');
    const capture = await c.raw('capture_film_scene_view');
    expect(capture.content[1].mimeType).toBe('image/png');
    const working = page.getByRole('button', { name: '另存工作副本', exact: true });
    await working.click();
    await expect.poll(async () => (await project()).writable).toBe(true);
    await edit('edit_film_scene_frames', { action: 'hide', indices: [1] });
    expect((await ready()).active.frames[1].visible).toBe(false);
    await edit('edit_film_scene_frames', { action: 'undo' });
    expect((await ready()).active.frames[1].visible).toBe(true);
    await edit('set_film_scene_settings', { locked: true, seed: 812 });
    const state = await ready();
    expect(state.active.settings.seed).toBe(812);
    expect(
      (await c.raw('edit_film_scene_frames', { action: 'delete', indices: [0], revision: state.revision }))
        .isError,
    ).toBeTruthy();
    const max = '9223372036854775807';
    await edit('set_film_scene_settings', { locked: true, seed: JSON.rawJSON(max) });
    expect(String((await ready()).active.settings.seed)).toBe(max);
    expect(
      (
        await c.raw('set_film_scene_settings', {
          revision: (await ready()).revision,
          seed: '9223372036854775808',
        })
      ).isError,
    ).toBeTruthy();
    expect(
      String((await c.tool('get_film_scene_project', { path: copy })).viewfinders[0].settings.seed),
    ).toBe(max);
    const binding = await c.tool('get_film_scene_edit_source', { frameNumber: 1 });
    expect((await c.tool('get_film_scene_edit_source', { taskID: binding.taskID })).frameID).toBe(
      binding.frameID,
    );
    expect(binding.editingInstructions).toContain('rects');
    const alt = await c.tool('get_film_scene_edit_source', { frameNumber: 2 });
    const draft = await edit('return_film_scene_edit', {
      taskID: binding.taskID,
      path: alt.sourcePath,
      confirmed: true,
      rects: [{ x: 0, y: 0, width: 0.1, height: 0.2 }],
    });
    expect(draft.status).toBe('draft');
    expect(draft.rectCount).toBe(1);
    await expect(page.getByRole('dialog', { name: '局部修改' })).toBeVisible();
    await expect
      .poll(async () => (await project()).active?.localEditDraft)
      .toMatchObject({ frameID: binding.frameID, rectCount: 1, awaitingRegionConfirmation: true });
  } finally {
    c?.close();
    await app.close();
  }
});
