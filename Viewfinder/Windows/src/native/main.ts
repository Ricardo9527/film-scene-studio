import { stringifySeeds } from './seed';
import { shell } from 'electron';
import { mkdir, mkdtemp, realpath } from 'node:fs/promises';
import { createEmpty, projectName, readEnvironmentKey, scanProjects } from './projects';
import { usage } from './usage';
import { render, renderBusy } from './render';
import { scene, sceneInfo } from './scene';
import { video, videoBusy } from './video';
import { replace, replaceBusy } from './replace';
import { startMcp, handoff } from './mcp';
import { app, BrowserWindow, dialog, ipcMain, Menu, protocol, session, safeStorage } from 'electron';
import { join, extname, basename, dirname } from 'node:path';
import { readFile, writeFile, rename, rm } from 'node:fs/promises';
import { Archive, safeKey } from './archive';
import { readFileSync, existsSync, statSync } from 'node:fs';
import { Atlas, Problem } from './atlas';
import { randomUUID } from 'node:crypto';
import { references, createFromAsset, appendAsset } from './references';
import { splats, splatsBusy, selectedSpz, viewportSpz } from './splats';
import { Cloud, createProject, imageType, createMultiProject, createTextProject } from './cloud';
import type {
  Draft,
  SessionView,
  ImportInput,
  Camera,
  RenderSettings,
  TextRequest,
  Selection,
  PhotoCrop,
} from './contracts';

const scheme = 'atlas-local',
  origin = scheme + '://app';
protocol.registerSchemesAsPrivileged([
  { scheme, privileges: { standard: true, secure: true, supportFetchAPI: true, corsEnabled: true } },
]);
const web = app.isPackaged ? join(process.resourcesPath, 'Web') : join(app.getAppPath(), '../Web');
const ui = join(__dirname, '../ui');
const recentFile = join(app.getPath('userData'), 'recent.json');
let cloud: Cloud | undefined, photo: Buffer | undefined;
const workFile = join(app.getPath('userData'), 'work.json'),
  secretFile = join(app.getPath('userData'), 'atlas.bin');
let working: Record<string, string> = {};
function identity(path: string) {
  const stat = statSync(path, { bigint: true });
  return [stat.dev, stat.ino, stat.birthtimeNs].join('-');
}
const defaultDirectory = join(app.getPath('documents'), 'Film Scene', 'Projects');
const directoryFile = join(app.getPath('userData'), 'project-location.json');
const envFile = join(app.getPath('home'), '.codex', 'secrets', 'atlas.env');
let directory = defaultDirectory;
let indexed = new Set<string>();
let preview: { token: string; id: string; splat?: string } | undefined;
async function library(action: string) {
  if (action === 'change') {
    const path = (
      await dialog.showOpenDialog({ title: '默认项目位置', properties: ['openDirectory', 'createDirectory'] })
    ).filePaths[0];
    if (path) directory = await realpath(path);
  }
  if (action === 'reset') directory = defaultDirectory;
  if (action === 'change' || action === 'reset') {
    await writeFile(directoryFile + '.tmp', JSON.stringify(directory));
    await rename(directoryFile + '.tmp', directoryFile);
  }
  if (action === 'reveal') {
    if (directory === defaultDirectory) await mkdir(directory, { recursive: true });
    const issue = await shell.openPath(directory);
    if (issue) throw Error(issue);
  }
  const result = await scanProjects(directory, recents, directory !== defaultDirectory);
  indexed = new Set(result.entries.map((e) => e.path));
  return result;
}
async function manage(action: string, data: any = {}) {
  if (action === 'current') return project?.project ?? null;
  if (action === 'reveal') {
    if (project) shell.showItemInFolder(project.filename);
    return null;
  }

  if (action === 'empty') {
    idle();
    const name = projectName(data.name);
    if (directory === defaultDirectory) await mkdir(directory, { recursive: true });
    const picked = await dialog.showSaveDialog({
      title: '新建空项目',
      filters,
      defaultPath: join(directory, name + '.filmscene'),
    });
    if (!picked.filePath) return null;
    const path = /\.filmscene$/i.test(picked.filePath) ? picked.filePath : picked.filePath + '.filmscene';
    createEmpty(path, name);
    return mount(path, true);
  }
  const a = project;
  if (!a || data.token !== a.token) throw Error('项目已切换。');
  if (action === 'enable') {
    idle();
    if (a.writable) return a.project;
    const result = await dialog.showMessageBox({
      type: 'question',
      message: '开启原地编辑？',
      detail: '本次打开期间，修改和生成将直接保存到 ' + a.filename,
      buttons: ['取消', '开启原地编辑'],
      defaultId: 0,
      cancelId: 0,
    });
    if (result.response !== 1) return null;
    const next = await mount(a.filename, false, true);
    for (const draft of data.drafts ?? []) project!.write(draft.id, {}, undefined, draft);
    return next;
  }
  if (!a.writable) throw Error('请先另存工作副本或开启原地编辑。');
  if (action === 'renameProject') {
    a.changeSessions({ rename: projectName(data.name) });
    return mount(a.filename, false, true);
  }
  const row = a.rows.get(data.id);
  if (row?.tool !== 'viewfinder') throw Error('请选择取景会话。');
  if (action === 'rename') {
    const name = String(data.name).trim();
    if (!name) throw Error('请填写会话名。');
    a.write(data.id, { name });
    return a.project;
  }
  if (action === 'delete') {
    idle();
    const choice = await dialog.showMessageBox({
      type: 'warning',
      message: '删除「' + row.name + '」？',
      detail: '该会话及其所有素材将从当前工程移除。',
      buttons: ['取消', '删除会话'],
      cancelId: 0,
      defaultId: 0,
    });
    if (choice.response !== 1) return null;
    a.changeSessions({ remove: data.id });
    return mount(a.filename, false, true);
  }
  throw Error('项目操作无效');
}
async function appended(build: (path: string) => Promise<unknown> | unknown) {
  idle();
  const a = project;
  if (!a?.writable) throw Error('请选择可写工程。');
  const dir = await mkdtemp(join(app.getPath('temp'), 'fs-session-')),
    path = join(dir, 'session.filmscene');
  try {
    await build(path);
    if (!existsSync(path)) return null;
    const source = new Archive(path);
    try {
      a.changeSessions({ add: source });
    } finally {
      source.close();
    }
    return mount(a.filename, false, true);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}
async function dropped<T>(name: string, bytes: Uint8Array, op: (p: string) => Promise<T>) {
  const ext = extname(name).toLowerCase();
  if (!['.zip', '.spz'].includes(ext)) throw Error('请选择 ZIP 或 SPZ');
  const dir = await mkdtemp(join(app.getPath('temp'), 'fs-intake-'));
  try {
    const path = join(dir, basename(name));
    await writeFile(path, bytes, { flag: 'wx' });
    return await op(path);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}
function secret() {
  if (!existsSync(secretFile) && existsSync(envFile)) {
    const key = readEnvironmentKey(readFileSync(envFile, 'utf8'));
    if (key) return key;
  }
  try {
    if (safeStorage.isEncryptionAvailable()) return safeStorage.decryptString(readFileSync(secretFile));
  } catch {
    /* Key was removed or belongs to a different OS account. */
  }
  throw new Problem('请先在 Atlas 设置保存有效密钥。');
}
async function keyAction(action: string, value?: string) {
  if (action === 'status') return existsSync(secretFile);
  if (action === 'remove') {
    await rm(secretFile, { force: true });
    return false;
  }
  if (action === 'test') {
    try {
      await new Atlas(secret()).api('assets?pageSize=1');
      return true;
    } catch (e) {
      throw Error(e instanceof Problem ? e.message : '连接失败，请检查网络和密钥。');
    }
  }
  if (action !== 'save' || typeof value !== 'string' || !value.trim() || /\s/.test(value.trim()))
    throw Error('请输入有效的 Atlas API Key。');
  try {
    if (!safeStorage.isEncryptionAvailable()) throw Error();
    await writeFile(secretFile + '.tmp', safeStorage.encryptString(value.trim()), { mode: 0o600 });
    await rename(secretFile + '.tmp', secretFile);
  } catch {
    throw Error('系统安全存储不可用，请解锁当前用户的密钥存储。');
  }
  return true;
}
async function choosePhoto() {
  const path = (
    await dialog.showOpenDialog({
      properties: ['openFile'],
      filters: [{ name: '照片', extensions: ['png', 'jpg', 'jpeg', 'webp'] }],
    })
  ).filePaths[0];
  if (!path) return null;
  photo = await readFile(path);
  const ext = imageType(photo);
  return 'data:image/' + (ext === 'jpg' ? 'jpeg' : ext) + ';base64,' + photo.toString('base64');
}
let chosen: { token: string; photos: Buffer[]; crops: Map<string, PhotoCrop>; urls: string[] } | undefined;
async function choosePhotos() {
  const { filePaths } = await dialog.showOpenDialog({
    properties: ['openFile', 'multiSelections'],
    filters: [{ name: '照片', extensions: ['jpg', 'jpeg', 'png', 'webp'] }],
  });
  if (!filePaths.length) return [];
  if (filePaths.length < 2 || filePaths.length > 64) throw Error('请选择 2–64 张有重叠的照片。');
  const photos = await Promise.all(filePaths.map((path) => readFile(path)));
  const token = randomUUID();
  const urls = photos.map((photo, i) => '/intake/' + token + '/' + i + '.' + imageType(photo));
  chosen = { token, photos, urls, crops: new Map() };
  return urls;
}
function idle() {
  if (project && (renderBusy(project) || videoBusy(project) || replaceBusy(project)))
    throw Error('任务仍在进行，请先等待完成或暂停再切换工程。');
  if (project && splatsBusy(project)) throw Error('请先完成或暂停重建。');
  if (cloud?.busy) throw Error('请等待任务结束或取消后切换工程。退出后可重开并继续原任务。');
}
async function create(input: ImportInput, append: boolean = false) {
  idle();
  if (!photo) throw Error('请先选择单图。');
  return newFile((target) => {
    createProject(target, photo!, input);
    photo = undefined;
  }, append);
}
async function newFile(build: (target: string) => void, append: boolean = false) {
  if (append) return appended(build);
  if (directory === defaultDirectory && !existsSync(directory)) await mkdir(directory, { recursive: true });
  idle();
  const { filePath } = await dialog.showSaveDialog({
    title: '新建 Film Scene 工程',
    defaultPath: join(directory, '新工程.filmscene'),
    filters,
  });
  if (!filePath) return null;
  const target = /\.filmscene$/i.test(filePath) ? filePath : filePath + '.filmscene';
  build(target);
  return mount(target, true);
}
async function work(drafts: Draft[]) {
  idle();
  const target = await save(drafts);
  return target ? mount(target, true) : null;
}
function selected(token: string) {
  if (!project?.writable || !active || active.token !== token || !cloud)
    throw Error('请先在当前会话创建工作副本。');
  return { archive: project, id: active.id, engine: cloud };
}
let project: Archive | undefined, active: SessionView | undefined;
let allowed = new Set<string>(),
  recents: string[] = [];
const mime: Record<string, string> = {
  '.js': 'text/javascript',
  '.html': 'text/html',
  '.css': 'text/css',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.png': 'image/png',
  '.webp': 'image/webp',
  '.avif': 'image/avif',
  '.json': 'application/json',
  '.wasm': 'application/wasm',
};
function response(bytes: Uint8Array | string, path: string) {
  return new Response(
    typeof bytes === 'string'
      ? bytes
      : new Uint8Array(bytes.buffer as ArrayBuffer, bytes.byteOffset, bytes.length),
    {
      headers: {
        'Content-Type': mime[extname(path).toLowerCase()] ?? 'application/octet-stream',
        'Cache-Control': 'no-store',
        'X-Content-Type-Options': 'nosniff',
      },
    },
  );
}
function asset(token: string, key: string) {
  if (!project || !active || token !== active.token || !allowed.has(key)) throw Error('素材不可用');
  return project.data('sessions/' + active.id + '/' + safeKey(key));
}
async function serve(request: Request) {
  try {
    const url = new URL(request.url);
    if (url.host !== 'app' || request.method !== 'GET') throw Error();
    const path = safeKey(decodeURIComponent(url.pathname.slice(1)));
    const [area, token, ...parts] = path.split('/');
    if (area === 'intake' && chosen?.token === token && chosen) {
      const bytes = chosen.photos[Number(parts[0].split('.')[0])];
      if (bytes && parts[0].endsWith('.' + imageType(bytes))) return response(bytes, path);
    }
    if (area === 'home' && preview && token === preview.token && project) {
      const relative = parts.join('/');
      if (relative === 'preview.html') {
        const html = await readFile(join(web, relative), 'utf8');
        return response(
          html.replace(
            '<script src="./preview.js"',
            '<script src="/bridge.js"></script><script src="./preview.js"',
          ),
          relative,
        );
      }
      if (relative === 'session.spz' && preview.splat)
        return response(
          viewportSpz(project.data('sessions/' + preview.id + '/' + safeKey(preview.splat))),
          relative,
        );
      if (relative === 'references/frames.json')
        return response(stringifySeeds(project.session(preview.id).frames), relative);
      if (relative.endsWith('.js')) return response(await readFile(join(web, relative)), relative);
    }
    if (area === 'cover' && project && token === project.token) {
      const id = parts[0],
        key = project.rows.get(id)?.previewRelativePath;
      if (typeof key === 'string' && key.startsWith('sessions/' + id + '/'))
        return response(project.data(key), key);
    }
    if (area === 'viewport' && active && token === active.token) {
      const relative = parts.join('/');
      if (relative === 'references/frames.json') return response(stringifySeeds(active.frames), relative);
      if (relative.startsWith('references/')) {
        const name = relative.slice(11);
        if (/\.(js|css|html|wasm)$/i.test(name)) throw Error('无效素材类型');
        return response(asset(token, name), relative);
      }
      if (relative === 'session.spz' && project) {
        const key = selectedSpz(project, active.id, url.searchParams.get('revision'));
        if (key) {
          allowed.add(safeKey(key));
          return response(viewportSpz(asset(token, key)), relative);
        }
      }
      if (relative === 'replacement-compare.html')
        return response(await readFile(join(web, relative)), relative);
      if (relative === 'index.html') {
        const html = await readFile(join(web, relative), 'utf8');
        return response(
          html.replace(
            '<script src="./boot.js"',
            '<script src="/bridge.js"></script><script src="./boot.js"',
          ),
          relative,
        );
      }
      if (relative.endsWith('.js')) return response(await readFile(join(web, relative)), relative);
    }
    if (path === 'index.html' || path === 'bridge.js' || /^assets\/[\w.-]+\.(js|css)$/.test(path))
      return response(await readFile(join(ui, path)), path);
  } catch (error) {
    console.warn('本地资源读取失败', error instanceof Error ? error.message : '');
  }
  return new Response('资源不可用', { status: 404 });
}
let rebuildMenu = () => {};
async function remember(path: string) {
  recents = [path, ...recents.filter((p) => p !== path)];
  rebuildMenu();
  try {
    await writeFile(recentFile + '.tmp', JSON.stringify(recents));
    await rename(recentFile + '.tmp', recentFile);
  } catch {
    console.warn('无法保存最近工程列表');
  }
}
const filters = [{ name: 'Film Scene', extensions: ['filmscene'] }];
async function openProject(path?: string) {
  idle();
  if (path !== undefined && !recents.includes(path) && !indexed.has(path))
    throw Error('请使用打开工程选择文件');
  const filename =
    path ??
    (
      await dialog.showOpenDialog({
        properties: ['openFile'],
        filters: [{ name: 'Film Scene、空间参考和 SPZ', extensions: ['filmscene', 'zip', 'spz'] }],
      })
    ).filePaths[0];
  if (!filename) return null;
  if (/\.(zip|spz)$/i.test(filename)) {
    const next = await createFromAsset(filename, /\.spz$/i.test(filename) ? 'splats' : 'references');
    return next ? mount(next, true) : null;
  }
  return mount(filename, false);
}
async function mount(filename: string, created: boolean, edit = false) {
  filename = await realpath(filename);
  if (created) {
    working[filename] = identity(filename);
    await writeFile(workFile + '.tmp', JSON.stringify(working));
    await rename(workFile + '.tmp', workFile);
  }
  const next = new Archive(filename, edit || working[filename] === identity(filename));
  next.project.token = next.token;
  preview = undefined;
  cloud = new Cloud(next, secret, (id, progress) => {
    for (const win of BrowserWindow.getAllWindows())
      if (!win.isDestroyed()) win.webContents.send('progress', id, progress);
  });
  project?.close();
  project = next;
  active = undefined;
  allowed.clear();
  await remember(filename);
  return next.project;
}
function openSession(id: string) {
  if (!project) throw Error('请先打开工程');
  const view = project.session(id);
  if (project.writable)
    project.write(id, { lastOpenedAt: new Date().toISOString().replace(/\.\d{3}Z$/, 'Z') });
  view.cloud = cloud?.progress(id);
  const media = project.rows.get(id)?.viewfinderMedia as { splat?: string } | undefined;
  allowed = new Set(view.results.map((r) => r.path));
  for (const f of view.frames) {
    allowed.add(f.depth);
    if (f.confidence) allowed.add(f.confidence);
  }
  if (media?.splat) allowed.add(safeKey(media.splat));
  active = view;
  return view;
}
async function save(drafts: Draft[]) {
  if (!project) throw Error('请先打开工程');
  const source = project;
  const path = join(
    dirname(source.filename),
    basename(source.filename, extname(source.filename)) + ' 副本.filmscene',
  );
  const { filePath } = await dialog.showSaveDialog({ title: '另存独立副本', defaultPath: path, filters });
  if (!filePath) return null;
  const target = /\.filmscene$/i.test(filePath) ? filePath : filePath + '.filmscene';
  await source.saveAs(target, drafts);
  await remember(target);
  return target;
}
async function exportImage(token: string, path: string) {
  if (
    !active?.results.some((r) => r.path === path) ||
    !mime[extname(path).toLowerCase()]?.startsWith('image/')
  )
    throw Error('请选择已有图片');
  const name = basename(path),
    suffix = extname(name).slice(1);
  const { filePath } = await dialog.showSaveDialog({
    title: '导出已有图片',
    defaultPath: name,
    filters: [{ name: '图片', extensions: [suffix] }],
  });
  if (!filePath) return null;
  const target = extname(filePath) ? filePath : filePath + '.' + suffix;
  if (extname(target).toLowerCase() !== '.' + suffix.toLowerCase()) throw Error('请保留原图扩展名');
  await writeFile(target, asset(token, path), { flag: 'wx' });
  return target;
}
const systemFiles = new Set<string>();
let uiReady = false;
function offerFile(path: string) {
  if (!/\.(filmscene|zip|spz)$/i.test(path) || !existsSync(path)) return;
  systemFiles.add(path);
  if (!uiReady) return;
  const win = BrowserWindow.getAllWindows()[0];
  if (uiReady && win) {
    win.show();
    win.focus();
    win.webContents.send('system-open', path);
  }
}
app.on('open-file', (event, path) => {
  event.preventDefault();
  offerFile(path);
});
function fromArgs(args: string[]) {
  for (const arg of args.slice(1)) if (!arg.startsWith('-')) offerFile(arg);
}
app.on('second-instance', (_, args) => fromArgs(args));
async function start() {
  fromArgs(process.argv);
  try {
    const configured = JSON.parse(await readFile(directoryFile, 'utf8'));
    if (typeof configured === 'string') directory = configured;
  } catch {
    /* default */
  }
  try {
    const parsed: unknown = JSON.parse(await readFile(recentFile, 'utf8'));
    if (Array.isArray(parsed))
      recents = parsed.filter((p) => typeof p === 'string' && /\.filmscene$/i.test(p));
  } catch {
    /* First launch. */
  }
  try {
    working = JSON.parse(await readFile(workFile, 'utf8'));
  } catch {
    /* New profile. */
  }
  protocol.handle(scheme, serve);
  session.defaultSession.setPermissionRequestHandler((_contents, _permission, answer) => answer(false));
  session.defaultSession.webRequest.onBeforeRequest(
    { urls: ['http://*/*', 'https://*/*', 'ws://*/*', 'wss://*/*'] },
    (_info, answer) => answer({ cancel: true }),
  );
  const command = (key: string) => () =>
    BrowserWindow.getFocusedWindow()?.webContents.send('system-open', key);
  rebuildMenu = () =>
    Menu.setApplicationMenu(
      Menu.buildFromTemplate([
        ...(process.platform === 'darwin' ? [{ role: 'appMenu' as const }] : []),
        {
          label: '文件',
          submenu: [
            { label: '新建工程…', accelerator: 'CmdOrCtrl+N', click: command(':new') },
            { label: '打开工程…', accelerator: 'CmdOrCtrl+O', click: command(':open') },
            {
              label: '打开最近项目',
              enabled: !!recents.length,
              submenu: recents.map((path) => ({
                label: basename(path) + '   ' + dirname(path),
                click: command(':recent:' + path),
              })),
            },
            { label: '在文件管理器中显示', click: command(':reveal') },
            { label: '导入…', accelerator: 'CmdOrCtrl+I', click: command(':import') },
            { label: '导入相机路径…', click: command(':video-import') },
            { label: '历史消耗', click: command(':usage') },
            { label: '从空间参考 ZIP 新建…', click: command(':references') },
            { label: '从 SPZ 新建…', click: command(':splats') },
            { label: '另存副本…', accelerator: 'CmdOrCtrl+Shift+S', click: command(':save') },
            { label: 'Atlas 设置…', accelerator: 'CmdOrCtrl+,', click: command(':keys') },
            { role: 'close' },
          ],
        },
        {
          label: '编辑',
          submenu: [
            { role: 'undo' },
            { role: 'redo' },
            { role: 'cut' },
            { role: 'copy' },
            { role: 'paste' },
            { role: 'selectAll' },
          ],
        },
      ]),
    );
  rebuildMenu();
  const win = new BrowserWindow({
    width: 1440,
    height: 900,
    minWidth: 800,
    minHeight: 540,
    backgroundColor: '#141415',
    webPreferences: {
      preload: join(__dirname, 'preload.js'),
      contextIsolation: true,
      sandbox: true,
      nodeIntegration: false,
    },
  });
  win.on('close', (event) => {
    if (
      project &&
      splatsBusy(project) &&
      dialog.showMessageBoxSync(win, {
        type: 'question',
        message: '重建仍在进行。关闭后可重开工程继续原任务。',
        buttons: ['继续等待', '关闭窗口'],
        cancelId: 0,
      }) !== 1
    )
      event.preventDefault();
  });
  win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  win.webContents.on('will-navigate', (e) => e.preventDefault());
  let busy = false;
  function handle<T extends unknown[]>(name: string, operation: (...args: T) => unknown) {
    ipcMain.handle(name, async (event, ...args: T) => {
      if (event.senderFrame !== win.webContents.mainFrame || event.senderFrame.url !== origin + '/index.html')
        throw Error('请求来源无效');
      if (
        ![
          'open',
          'create',
          'create-asset',
          'create-multi',
          'create-text',
          'open-system',
          'work',
          'save',
          'manage',
          'session',
          'finish',
          'import-asset',
        ].includes(name)
      )
        return operation(...args);
      if (busy) throw Error('请等待当前文件操作完成');
      busy = true;
      try {
        return await operation(...args);
      } finally {
        busy = false;
      }
    });
  }
  handle('atlas-key', (action: string, value?: string) => {
    if (action === 'save' || action === 'remove') idle();
    return keyAction(action, value);
  });
  handle('key-source', () =>
    existsSync(secretFile) ? '应用专用密钥' : existsSync(envFile) ? '~/.codex/secrets/atlas.env' : '待配置',
  );
  handle('library', library);
  handle('manage', manage);
  handle('handoff', handoff);
  handle('preview', (id: string) => {
    if (!id && project) {
      preview = { token: randomUUID(), id };
      return { url: '/home/' + preview.token + '/preview.html' };
    }
    const row = project?.rows.get(id);
    if (!row || row.tool !== 'viewfinder') return null;
    const media = row.viewfinderMedia as any;
    if (media && !media.splat) return null;
    preview = { id, token: randomUUID(), splat: media?.splat };
    return {
      url:
        '/home/' +
        preview.token +
        '/preview.html' +
        (media?.splat ? '?splat=1' + (media.referenceFrames ? '&references=1' : '') : ''),
      pose: row.cameraState,
    };
  });
  handle('finish', (token: string, draft: Draft, cover?: string) => {
    if (!project || !active || active.token !== token) throw Error('会话已经切换。');
    if (project.writable) {
      const id = active.id;
      const files = new Map<string, Buffer>(),
        fields: Record<string, unknown> = {
          lastOpenedAt: new Date().toISOString().replace(/\.\d{3}Z$/, 'Z'),
        };
      if (cover?.startsWith('data:image/png;base64,')) {
        const bytes = Buffer.from(cover.split(',')[1], 'base64');
        if (imageType(bytes) === 'png') {
          const name = active.frames.some((f) => f.image === 'preview.png')
            ? 'viewfinder-preview.png'
            : 'preview.png';
          files.set(name, bytes);
          fields.previewRelativePath = 'sessions/' + id + '/' + name;
        }
      }
      project.write(id, fields, files, draft, [...files.keys()]);
    }
    active = undefined;
    allowed.clear();
    return project.project;
  });
  handle('intake', (files: Uint8Array[]) => {
    if (!files.length || files.length > 64) throw Error('每次最多选择 64 张照片。');
    const photos = files.map((b) => Buffer.from(b)),
      token = randomUUID();
    const urls = photos.map((p, i) => '/intake/' + token + '/' + i + '.' + imageType(p));
    chosen = { token, photos, urls, crops: new Map() };
    if (photos.length === 1) photo = photos[0];
    return urls;
  });
  handle('dropped', (name: string, bytes: Uint8Array) =>
    dropped(name, bytes, async (path) => {
      idle();
      const target = await createFromAsset(path);
      return target ? mount(target, true) : null;
    }),
  );
  handle('import-asset', async (token: string, bytes?: Uint8Array, name?: string) => {
    const ctx = moduleContext(token);
    idle();
    if (!ctx.archive.writable) throw Error('请先开启编辑或另存工作副本。');
    if (bytes && name) return dropped(name, bytes, async (path) => !!(await appendAsset(ctx, path)));
    return !!(await references(ctx, 'append', {}));
  });
  handle('choose-photo', choosePhoto);
  handle('choose-photos', choosePhotos);
  handle('stage-crop', (url: string, crop: PhotoCrop) => {
    if (!chosen?.urls.includes(url)) throw Error('照片选择已变化，请重新裁切。');
    chosen.crops.set(url, crop);
  });
  handle('create-multi', (name: string, format: string, urls: string[], append: boolean = false) =>
    newFile((target) => {
      if (!chosen) throw Error('请重新选择照片');
      const input = chosen;
      if (
        urls.length !== input.urls.length ||
        urls.some((u, i) => u !== input.urls[i] || !input.crops.has(u))
      )
        throw Error('裁切图不完整');
      createMultiProject(
        target,
        name,
        format,
        input.photos,
        urls.map((u) => input.crops.get(u)!),
      );
      chosen = undefined;
    }, append),
  );
  handle('create-text', (name: string, request: TextRequest, append: boolean = false) =>
    newFile((target) => createTextProject(target, name, request), append),
  );
  handle('text-images', (token: string, request: TextRequest) => {
    const { id, engine } = selected(token);
    engine.text(id, request);
  });
  handle('select-text', (token: string, selection: Selection) => {
    const { id, engine } = selected(token);
    engine.selectText(id, selection);
  });
  handle('accept-text', (token: string, selection: Selection, input: ImportInput) => {
    const { id, engine } = selected(token);
    engine.selectText(id, selection, input);
  });
  handle('take-open', () => {
    uiReady = true;
    return systemFiles.values().next().value;
  });
  handle('open-system', async (path: string) => {
    idle();
    if (!systemFiles.delete(path)) throw Error('请在文件菜单中选择工程');
    if (/\.filmscene$/i.test(path)) return mount(path, false);
    const target = await createFromAsset(path, /\.spz$/i.test(path) ? 'splats' : 'references');
    return target ? mount(target, true) : null;
  });
  handle('create-asset', async (kind: 'references' | 'splats', append: boolean = false) => {
    if (append) return appended((path) => createFromAsset(undefined, kind, path));
    idle();
    const target = await createFromAsset(undefined, kind);
    return target ? mount(target, true) : null;
  });
  function moduleContext(token: string, channel = 'splat') {
    if (!active || active.token !== token || !project) throw Error('当前会话已切换');
    const archive = project,
      id = active.id;
    return {
      archive,
      id,
      key: () => {
        if (!archive.writable) throw Error('请先另存工作副本');
        return secret();
      },
      notify: (progress: unknown) => {
        if (active?.id === id && project === archive && !win.isDestroyed())
          win.webContents.send(channel + '-progress', active.token, progress);
      },
    };
  }
  function syncMedia(archive: Archive, id: string) {
    if (!active || archive !== project || id !== active.id) return;
    const current = archive.session(id);
    active.frames = current.frames;
    active.results = current.results;
    for (const item of current.results) allowed.add(item.path);
    for (const frame of current.frames) {
      allowed.add(frame.depth);
      if (frame.confidence) allowed.add(frame.confidence);
    }
  }
  handle('usage', (token: string, action: string, data: unknown) =>
    usage(token ? moduleContext(token, 'usage') : null, action, data),
  );
  for (const [name, module, read] of [
    ['scene', scene, ['status', 'info', 'list', 'selection', 'select', 'copy', 'inspect']],
    [
      'video',
      video,
      ['state', 'frame', 'cameras', 'export', 'beginEncode', 'encodeFrame', 'endEncode', 'abortEncode'],
    ],
    ['renderBatch', render, ['status']],
    ['replace', replace, ['status', 'export']],
  ] as const) {
    handle(name, async (token: string, action: string, data: unknown) => {
      const ctx = moduleContext(token, name === 'renderBatch' ? 'render' : name);
      if (!ctx.archive.writable && !(read as readonly string[]).includes(action))
        throw Error('请先另存工作副本或开启原地编辑。');
      const result: any = await module(ctx, action, data);
      if (
        (name === 'scene' && !['list', 'copy', 'select'].includes(action)) ||
        (name === 'replace' && action === 'adopt') ||
        (name === 'video' && action === 'extract')
      )
        syncMedia(ctx.archive, ctx.id);
      if (active?.token === token && name === 'replace' && action === 'status')
        for (const p of result?.paths ?? []) allowed.add(safeKey(p));
      return result;
    });
  }
  handle('references', (token: string, action: string, data: unknown) => {
    const ctx = moduleContext(token);
    if (!['status', 'export'].includes(action) && splatsBusy(ctx.archive))
      throw Error('重建期间请等待任务完成再编辑空间参考。');
    if (!ctx.archive.writable && !['status', 'export'].includes(action)) throw Error('请先另存工作副本。');
    return references(ctx, action, data).then((result) => {
      if (!['status', 'export'].includes(action)) syncMedia(ctx.archive, ctx.id);
      return result;
    });
  });
  handle('splats', (token: string, action: string, data: unknown) => {
    const ctx = moduleContext(token);
    if (!ctx.archive.writable && !['status', 'list', 'select', 'export', 'inspect'].includes(action))
      throw Error('请先另存工作副本。');
    if (['start', 'resume', 'import', 'delete'].includes(action) && cloud?.busy)
      throw Error('请等待当前生成任务结束。');
    return splats(ctx, action, data);
  });
  handle('create', create);
  handle('work', work);
  handle('render', (token: string, target: Camera, hidden: number[], settings: RenderSettings) => {
    const { engine, id } = selected(token);
    if (splatsBusy(engine.archive)) throw Error('重建结束后可继续渲染。');
    engine.render(id, target, hidden, settings);
  });
  handle('task', async (token: string, action: string) => {
    const { engine, id } = selected(token);
    if (action === 'resume' && splatsBusy(engine.archive)) throw Error('重建结束后可恢复生成。');
    if (action === 'cancel') await engine.cancel(id);
    else if (action === 'resume') engine.resume(id);
  });
  handle('edit', (token: string, draft: Draft) => {
    const { archive, id } = selected(token);
    archive.write(id, {}, undefined, draft);
  });
  handle('adopt', (token: string, path: string, enabled: boolean) => {
    const { archive, id } = selected(token);
    if (!active?.results.some((r) => r.path === path)) throw Error('请先选择结果。');
    const adopted = new Set(archive.session(id).adopted);
    if (enabled) adopted.add(path);
    else adopted.delete(path);
    archive.write(id, { adoptedImages: [...adopted] });
  });
  handle('open', openProject);
  handle('session', openSession);
  handle('recent', () => recents);
  handle('save', (drafts: Draft[]) => {
    idle();
    return save(drafts);
  });
  handle('export-image', exportImage);
  await win.loadURL(origin + '/index.html');
  await startMcp(win, () => ({
    archive: project,
    active,
    key: secret,
    notify: (p: any) => win.webContents.send('render-progress', active?.token, p),
    allow: (p: string) => allowed.add(safeKey(p)),
  }));
}
if (!app.requestSingleInstanceLock()) app.quit();
else
  app
    .whenReady()
    .then(start)
    .catch((error) => {
      console.error(error);
      app.quit();
    });
app.on('window-all-closed', () => {
  project?.close();
  app.quit();
});
