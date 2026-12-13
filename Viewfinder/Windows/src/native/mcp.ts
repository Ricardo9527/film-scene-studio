import { app, shell, type BrowserWindow } from 'electron';
import { randomBytes, randomUUID, createHash } from 'node:crypto';
import { createServer } from 'node:net';
import { mkdirSync, readFileSync, writeFileSync, renameSync, unlinkSync } from 'node:fs';
import { join, dirname, isAbsolute, extname } from 'node:path';
import { Archive } from './archive';
import { formats, type SessionView, type Frame } from './contracts';
import { appendAsset, references } from './references';
import { checkImage } from './depth';
import { overview, describe } from './mcpInfo';
import { render } from './render';
import { photoID, identify } from './sceneTree';
import { sceneInfo } from './scene';

type Host = {
  archive?: Archive;
  active?: SessionView;
  key: () => string;
  notify: (p: any) => void;
  allow: (p: string) => void;
};
type Args = Record<string, any>;
const digest = (s: string | Buffer) => createHash('sha256').update(s).digest('hex');
const instance = randomUUID();
const identity = photoID;
function binding(a: Archive, id: string, f: Frame) {
  const versions = a.rows.get(id)?.replacements as Args[] | undefined;
  const active = versions?.find((v) => v.targetID === identity(f) && v.isCurrent === true);
  return {
    replacement: active?.job?.id ?? null,
    version: active?.active ?? null,
    file: a.filename,
    projectID: a.header.id,
    sessionID: id,
    frameID: identity(f),
    image: f.image,
    depth: f.depth,
  };
}
const directory = () => join(app.getPath('userData'), 'MCP');
function source(a: Archive, id: string, index: number, taskID = randomUUID() as string) {
  const s = a.session(id);
  identify(s.frames);
  const f = s.frames[index];
  if (!f) throw Error('请指定有效的照片。');
  const data = a.data('sessions/' + id + '/' + f.image),
    k = f.camera.intrinsics;
  const type = checkImage(data, k.width, k.height),
    mimeType = 'image/' + (type === 'jpg' ? 'jpeg' : type);
  const b = binding(a, id, f),
    dir = join(directory(), 'edits', taskID);
  mkdirSync(dir, { recursive: true, mode: 0o700 });
  const sourcePath = join(dir, 'original.' + type);
  writeFileSync(sourcePath, data, { mode: 0o600 });
  writeFileSync(join(dir, 'binding.json'), JSON.stringify({ ...b, hash: digest(data) }), { mode: 0o600 });
  return {
    ...b,
    taskID,
    index,
    frameNumber: index + 1,
    frameName: f.label,
    sourcePath,
    mimeType,
    width: k.width,
    height: k.height,
    data: data.toString('base64'),
  };
}
function resolvePhoto(a: Archive, id: string, args: Args, pose: any) {
  const frames = a.session(id).frames;
  identify(frames);
  if (args.taskID) {
    if (!/^[a-f0-9-]{36}$/i.test(args.taskID)) throw Error('无效任务编号');
    const b = JSON.parse(readFileSync(join(directory(), 'edits', args.taskID, 'binding.json'), 'utf8'));
    const matches = frames.flatMap((f, i) => {
      const info = binding(a, id, f);
      return Object.entries(info).every(([k, v]) => b[k] === v) ? [i] : [];
    });
    if (matches.length !== 1 || digest(a.data('sessions/' + id + '/' + b.image)) !== b.hash)
      throw Error('照片版本或所属工程已变化，请重新导出。');
    return matches[0];
  }
  if (args.frameName) {
    const indices = frames.flatMap((f, i) => (f.label === args.frameName ? [i] : []));
    if (indices.length !== 1) throw Error('请按照片序号指定唯一机位。');
    return indices[0];
  }
  return args.frameNumber !== undefined
    ? args.frameNumber - 1
    : pose?.selectedFrames?.length === 1
      ? pose.selectedFrames[0]
      : -1;
}
let current: (() => Host) | undefined;
export async function handoff(token: string, index: number) {
  const h = current?.();
  if (!h?.archive?.writable || !h.active || h.active.token !== token) throw Error('请在可编辑会话中操作。');
  const { taskID, frameName } = source(h.archive, h.active.id, index);
  const prompt =
    'Film Scene 局部修改任务 ' +
    taskID +
    '\n照片：' +
    frameName.replace(/[\r\n]/g, ' ') +
    '\n修改要求：请在这里补写想修改的内容。';
  await shell.openExternal('codex://threads/new?prompt=' + encodeURIComponent(prompt));
  return taskID;
}

export function startMcp(win: BrowserWindow, host: () => Host) {
  current = host;
  let sequence = 0;
  const file = process.env.FILM_SCENE_SERVICE_FILE || join(directory(), 'service.json');
  const token = randomBytes(32).toString('hex');
  const run = (expression: string) => win.webContents.executeJavaScript(expression);
  const ui = (action: 'enter' | 'home' | 'reload' | 'edit', data?: any) =>
    run('window.vfMcp.' + action + '(' + JSON.stringify(data ?? null) + ')');
  async function snapshot() {
    const { archive: a, active } = host();
    const state = await run(
      '({route:window.vfMcp?.route,token:window.vfMcp?.token,draft:window.vfMcp?.draft})',
    );
    const info: Args = { instance, sequence, project: null, ready: false, route: state.route ?? 'home' };
    if (!a) return info;
    Object.assign(info, overview(a), { file: a.filename, writable: a.writable });
    if (state.route === 'editor' && active && state.token === active.token) {
      const { hidden } = sceneInfo(a, active.id);
      const details: Args = describe(a, active.id, hidden);
      const jobs = await render({ archive: a, id: active.id, key: host().key, notify: () => {} }, 'status');
      if (details.captionJob) details.captionJob.running = !!jobs?.caption?.running;
      if (details.renderJob) details.renderJob.running = !!jobs?.batch?.running;
      details.photoRunning = !!jobs?.append?.running || !!active.cloud?.running;
      const v = await operator(null);
      if (v) {
        details.view = v;
        info.ready = !v.moving;
      }
      if (state.draft) details.localEditDraft = state.draft;
      info.active = details;
    }
    if (a !== host().archive || active !== host().active) throw Error('STALE_REVISION');
    info.revision = digest(
      JSON.stringify([
        info,
        a.token,
        active?.token,
        a.db.prepare('PRAGMA data_version').get(),
        active && a.rows.get(active.id),
      ]),
    );
    return info;
  }
  function operator(cmd: any) {
    return run(
      'document.querySelector("iframe[title=取景器]")?.contentWindow?.viewfinder?.operatorView(' +
        JSON.stringify(cmd) +
        ') ?? null',
    );
  }
  async function handle(name: string, args: Args) {
    if (name === 'get_film_scene_service_status')
      return {
        running: true,
        version: app.getVersion(),
        variant: 'windows',
        instance,
        pid: process.pid,
        service: 'film-scene-v1',
      };
    if (name === 'open_film_scene') {
      if (win.isMinimized()) win.restore();
      win.show();
      win.focus();
      return { launched: true, instance };
    }
    const snap = await snapshot();
    if (name === 'get_film_scene_project') return snap;
    const { archive: a, active, key, notify, allow } = host();
    if (!a) throw Error('请先打开工程');
    if (
      name !== 'capture_film_scene_view' &&
      name !== 'get_film_scene_edit_source' &&
      (!snap.revision || args.revision !== snap.revision)
    )
      throw Error('STALE_REVISION');
    if (name === 'open_film_scene_session') {
      if (args.sessionID === 'home') await ui('home');
      else {
        if (
          snap.route !== 'home' ||
          !a.project.sessions.some((s) => s.id === args.sessionID && s.tool === 'viewfinder')
        )
          throw Error('请从首页选择 Viewfinder 会话。');
        await ui('enter', args.sessionID);
      }
      return { applied: true, sequence: ++sequence };
    }
    if (!active || !snap.active || !snap.ready) throw Error('请等待取景器就绪。');
    const id = active.id;
    if (name === 'capture_film_scene_view')
      return {
        ...(await operator({ action: 'capture' })),
        projectID: a.header.id,
        sessionID: id,
        revision: snap.revision,
      };
    if (name === 'get_film_scene_edit_source')
      return source(a, id, resolvePhoto(a, id, args, snap.active.view.pose), args.taskID);
    if (name === 'move_film_scene_camera') {
      if (!['showAll', 'recall', 'lookAt'].includes(args.action)) throw Error('无效相机命令');
      if (args.action === 'recall' && !active.frames[args.index]) throw Error('无效参考帧');
      if (
        args.action === 'lookAt' &&
        [args.position, args.target, args.roll, args.fov].every((v) => v === undefined)
      )
        throw Error('缺少目标机位');
      const view = await operator(args);
      if (!view || host().active !== active) throw Error('STALE_REVISION');
      return { applied: true, view, sequence: ++sequence };
    }
    if (!a.writable) throw Error('请先在应用中启用编辑或另存工作副本。');
    const ctx = { archive: a, id, key, notify, trustedPaths: true };
    const paid = () => {
      if (args.confirmPaid !== true) throw Error('请先确认本次 Atlas 费用');
    };
    const local = () => {
      if (typeof args.path !== 'string' || !isAbsolute(args.path) || args.path.includes('\0'))
        throw Error('请指定本机绝对路径');
      return args.path;
    };
    switch (name) {
      case 'return_film_scene_edit': {
        if (args.confirmed !== true || !args.taskID) throw Error('缺少回传确认。');
        if (snap.active.localEditDraft) throw Error('请先处理正在编辑的草稿。');
        const index = resolvePhoto(a, id, args, null),
          frames = a.session(id).frames;
        identify(frames);
        const f = frames[index];
        if (sceneInfo(a, id).locks.includes(index)) throw Error('请先解除机位锁定。');
        const rects = args.rects ?? [];
        if (
          !Array.isArray(rects) ||
          rects.some(
            ({ x, y, width: w, height: h }) =>
              ![x, y, w, h].every(Number.isFinite) ||
              Math.min(x, y) < 0 ||
              Math.min(w, h) <= 0 ||
              x + w > 1 + 1e-12 ||
              y + h > 1 + 1e-12,
          )
        )
          throw Error('选区越界');
        const bytes = readFileSync(local()),
          k = f.camera.intrinsics;
        const path = 'edits/' + randomUUID() + '.' + checkImage(bytes, k.width, k.height);
        a.write(id, {}, new Map([[path, bytes]]));
        allow(path);
        const delivery = JSON.stringify({ index, path, rects, taskID: args.taskID, frameID: identity(f) });
        // Wait for React to mount the receiving card before acknowledging the handback.
        const received = await run(`new Promise(resolve=>{
          const p=${delivery}
          const done=ok=>{window.removeEventListener('vf-replace-draft',ack);clearTimeout(timer);resolve(ok)}
          const ack=e=>{if(e.detail?.frameID===p.frameID && e.detail.rectCount===p.rects.length)done(true)}
          const timer=setTimeout(()=>done(false),10000)
          window.addEventListener('vf-replace-draft',ack)
          window.vfMcp.edit(p)
        })`);
        if (!received || host().active !== active) throw Error('未收到原卡确认，请检查当前会话和编辑状态。');
        return {
          applied: true,
          sequence: ++sequence,
          status: 'draft',
          taskID: args.taskID,
          frameID: identity(f),
          rectCount: rects.length,
        };
      }
      case 'edit_film_scene_frames': {
        const { action, indices } = args;
        if (action === 'delete' && args.confirmDelete !== true) throw Error('删除需要确认');
        if (action === 'pose' && indices?.length !== 1) throw Error('请指定一张照片');
        if (action === 'undo' || action === 'redo') await references(ctx, action);
        else if (action === 'pose')
          await references(ctx, 'edit', {
            changes: [{ index: indices[0], position: args.position, quaternion: args.quaternion }],
          });
        else if (['show', 'hide', 'delete'].includes(action))
          await references(ctx, action === 'delete' ? 'remove' : 'visibility', {
            indices,
            hidden: action === 'hide',
          });
        else throw Error('无效操作');
        break;
      }
      case 'import_film_scene_zip': {
        if (extname(local()).toLowerCase() !== '.zip') throw Error('请选择 ZIP 文件');
        await appendAsset(ctx, args.path);
        break;
      }
      case 'set_film_scene_settings':
        await render(ctx, 'settings', {
          prompt: args.prompt,
          clearCaption: args.clearCaption,
          seed: args.seed,
          locked: args.locked,
          enhance: args.enhance,
        });
        break;
      case 'generate_film_scene_caption':
        paid();
        await render(ctx, 'caption', { confirmPaid: true });
        break;
      case 'render_film_scene_view': {
        paid();
        const size = formats[active.format];
        if (!size) throw Error('无效画幅');
        const camera = await run(
          'document.querySelector("iframe[title=取景器]").contentWindow.viewfinder.renderCamera(...' +
            JSON.stringify(size) +
            ')',
        );
        if (host().active !== active) throw Error('STALE_REVISION');
        await render(ctx, 'enqueue', { camera, confirmPaid: true });
        break;
      }
      case 'add_film_scene_photo': {
        paid();
        local();
        const anchor = await run(
          'document.querySelector("iframe[title=取景器]").contentWindow.viewfinder.intakeAnchor(false)',
        );
        if (host().active !== active) throw Error('STALE_REVISION');
        await render(ctx, 'append', {
          path: args.path,
          cropX: args.cropX,
          cropY: args.cropY,
          anchor,
          confirmPaid: true,
        });
        break;
      }
      case 'control_film_scene_job': {
        if (args.action === 'removeTarget') await render(ctx, 'remove', { id: args.targetID });
        else if (args.action === 'discardCaption') await render(ctx, 'cancel', { kind: 'caption' });
        else if (['resumeCaption', 'resumeRender'].includes(args.action)) {
          paid();
          await render(ctx, 'resume', {
            kind: args.action === 'resumeCaption' ? 'caption' : 'batch',
            confirmPaid: true,
          });
        } else throw Error('无效任务操作');
        break;
      }
      default:
        throw Error('Unknown Viewfinder tool');
    }
    if (host().active === active) await ui('reload');
    return { applied: true, sequence: ++sequence };
  }
  let serial = Promise.resolve();
  const server = createServer((socket) => {
    socket.on('error', () => socket.destroy());
    socket.write(instance + '\n');
    let data = '';
    socket.setEncoding('utf8');
    function read(chunk: string) {
      data += chunk;
      const sep = data.indexOf('\n');
      if (sep < 0) {
        if (data.length > token.length) socket.destroy();
        return;
      }
      if (data.slice(0, sep) !== token) {
        socket.destroy();
        return;
      }
      const end = data.indexOf('\n', sep + 1);
      if (end < 0) return;
      socket.off('data', read);
      serial = serial.then(async () => {
        if (socket.destroyed) return;
        try {
          const req = JSON.parse(data.slice(sep + 1, end));
          socket.end(JSON.stringify(await handle(req.name, req.args ?? {})) + '\n');
        } catch (e) {
          socket.end(JSON.stringify({ error: e instanceof Error ? e.message : '本机请求失败' }) + '\n');
        }
      });
    }
    socket.on('data', read);
  });
  server.on('error', () => console.warn('无法启动本机 Film Scene MCP 服务'));
  server.listen(0, '127.0.0.1', () => {
    const addr = server.address();
    if (!addr || typeof addr === 'string') return;
    try {
      mkdirSync(dirname(file), { recursive: true, mode: 0o700 });
      const tmp = file + '.' + instance;
      writeFileSync(
        tmp,
        JSON.stringify({ service: 'film-scene-v1', token, port: addr.port, instance, pid: process.pid }),
        { mode: 0o600, flag: 'wx' },
      );
      renameSync(tmp, file);
    } catch {
      server.close();
      console.warn('无法注册本机服务');
    }
  });
  win.once('closed', () => {
    server.close();
    try {
      if (JSON.parse(readFileSync(file, 'utf8')).instance === instance) unlinkSync(file);
    } catch {}
  });
}
