import { stringifySeeds } from './seed';
import { journal, moveHistory, recordHistory } from './sceneHistory';
import { sceneInfo, scene } from './scene';
import { randomUUID } from 'node:crypto';
import { DatabaseSync } from 'node:sqlite';
import { openSync, closeSync, writeFileSync, unlinkSync } from 'node:fs';
import { mkdtemp, readFile, rm, link, copyFile, constants } from 'node:fs/promises';
import { basename, dirname, extname, join } from 'node:path';
import { Archive, camera, safeKey } from './archive';
import { formats, type Fields, type Frame, type SessionView, type Camera } from './contracts';
import { decodeDepth, encodeDepth } from './depth';
import { exportReferences, readReferences, photo, type Payload } from './referencesZip';
export { readReferences, exportReferences };

type Context = { archive: Archive; id: string };
type Photo = Frame & { sceneID?: string; replacementIdentity?: string };
interface Version {
  label: string;
  path: string;
  owner: string;
}
interface Node {
  id: string;
  parent?: string;
  kind: string;
  hidden: boolean;
  locked?: boolean;
}
type Snapshot = Record<string, unknown>;
type Change = { before: Snapshot; after: Snapshot };
const uuid = () => randomUUID().toUpperCase();
const photoID = (frame: Photo) =>
  frame.sceneID ? 'photo:' + frame.sceneID : (frame.replacementIdentity ?? 'photo:' + frame.image);
const dialog = () => (require('electron') as typeof import('electron')).dialog;
const filter = (kind?: string) => [
  {
    name: '空间参考和高斯场景',
    extensions: kind === 'references' ? ['zip'] : kind === 'splats' ? ['spz'] : ['zip', 'spz'],
  },
];
const choose = async (kind?: string) =>
  (
    await dialog().showOpenDialog({
      title: '导入空间参考或高斯场景',
      properties: ['openFile'],
      filters: filter(kind),
    })
  ).filePaths[0];
const filename = (name: string) => name.replace(/[\\/:*?"<>|\x00-\x1f]/g, '-').trim() || '空间参考';

function revision(row: any) {
  const media = row.viewfinderMedia ?? {};
  return JSON.stringify([
    media.referenceFrames,
    media.hiddenFrames,
    media.splat,
    media.previousSplats,
    row.sceneHierarchy,
    row.splatNames,
  ]);
}
function checkWritable({ archive, id }: Context) {
  if (!archive.writable) throw Error('请先另存工作副本');
  const row = archive.rows.get(id) as any;
  if (!row || row.tool !== 'viewfinder') throw Error('请选择取景会话');
  if (row.viewfinderTask && !row.viewfinderTask.finished) throw Error('请先完成或取消当前任务');
}

// Keep immutable manifests and source files. Only the affected fields participate in undo.
export function commit(
  ctx: Context,
  fields: Fields,
  assets = new Map<string, Buffer>(),
  skipHistory: string[] = [],
) {
  checkWritable(ctx);
  const { archive, id } = ctx,
    row = archive.rows.get(id)!;
  const stack = journal(ctx);
  const before: Fields = {},
    after: Fields = {};
  for (const [key, value] of Object.entries(fields)) {
    if (key === 'referenceResults' || skipHistory.includes(key)) continue;
    before[key] = row[key] ?? null;
    after[key] = value;
  }
  archive.write(id, fields, assets);
  recordHistory(ctx, stack, 'references', restoreReferences.bind(null, { before, after }));
}
function restoreReferences(entry: Change, ctx: Context, action: 'undo' | 'redo') {
  checkWritable(ctx);
  const fields = { ...(action === 'undo' ? entry.before : entry.after) };
  const live = ctx.archive.rows.get(ctx.id)!;
  // Preserve unrelated changes made by the caption, import and reconstruction tools.
  if ('viewfinderMedia' in fields) {
    const target = (fields.viewfinderMedia ?? {}) as Fields;
    const other = ((action === 'undo' ? entry.after : entry.before).viewfinderMedia ?? {}) as Fields;
    const media = { ...(live.viewfinderMedia as Fields) };
    for (const key of new Set([...Object.keys(target), ...Object.keys(other)])) {
      if (JSON.stringify(target[key]) === JSON.stringify(other[key])) continue;
      if (key === 'caption' && (media.caption as any)?.text !== (other.caption as any)?.text) continue;
      if (key in target) media[key] = target[key];
      else delete media[key];
    }
    fields.viewfinderMedia = Object.keys(media).length ? media : null;
  }
  const current = live.cameraState as Fields | undefined;
  if (fields.cameraState && current) {
    const state = fields.cameraState as Fields;
    fields.cameraState = {
      ...current,
      frameIndex: state.frameIndex ?? -1,
      selectedFrames: state.selectedFrames ?? [],
    };
  }
  if ('replacements' in fields) {
    const records = ctx.archive.rows.get(ctx.id)?.replacements as any[] | undefined;
    const saved = new Map(((fields.replacements ?? []) as any[]).map((v) => [v.job.id, v]));
    fields.replacements = (records ?? []).map((record) => {
      const old = saved.get(record.job.id);
      if (!old) return record;
      return {
        ...record,
        active: old.active,
        isCurrent: old.isCurrent,
        editedAdoptionOrder: old.editedAdoptionOrder,
      };
    });
  }
  ctx.archive.write(ctx.id, fields);
}
function manifest(frames: Frame[], assets: Map<string, Buffer>) {
  if (!frames.length) return undefined;
  const path = 'frames-' + uuid() + '.json';
  assets.set(path, Buffer.from(stringifySeeds(frames)));
  return path;
}
function nearest(k: Camera['intrinsics']) {
  const distance = ([w, h]: number[]) => Math.abs(Math.log((k.width * h) / (w * k.height)));
  return Object.keys(formats).sort((a, b) => distance(formats[a]) - distance(formats[b]))[0];
}
export function append(ctx: Context, payload: Payload, name: string, initial = false) {
  const { archive, id } = ctx,
    row = archive.rows.get(id)! as any,
    view = archive.session(id);
  const fields: Fields = {},
    media = { ...row.viewfinderMedia },
    assets = payload.assets;
  if (payload.frames.length) {
    const frames = [...view.frames, ...payload.frames];
    media.referenceFrames = manifest(frames, assets);
    media.hiddenFrames = [...view.hidden, ...payload.hidden.map((i) => i + view.frames.length)];
    media.emptyContext = false;
    if (!view.frames.length) {
      media.firstPhoto = frames[0].image;
      media.importedPrompt = payload.prompt ?? media.importedPrompt;
      media.caption = payload.caption ?? media.caption;
      fields.previewRelativePath = 'sessions/' + id + '/' + media.firstPhoto;
      fields.workFormat = nearest(frames[0].camera.intrinsics);
      fields.showSplat = false;
    } else if (media.caption && !payload.frames.every((f) => (f as any).videoFrame))
      media.caption = { ...media.caption, stale: true };
    if (row.sceneHierarchy) {
      const nodes = [...row.sceneHierarchy.nodes];
      for (const [i, frame] of payload.frames.entries())
        nodes.push({
          id: photoID(frame),
          kind: 'photo',
          name: frame.label,
          locked: false,
          hidden: payload.hidden.includes(i),
        });
      fields.sceneHierarchy = { ...row.sceneHierarchy, nodes };
    }
  }
  if (payload.splats.length) {
    const paths = [...(media.previousSplats ?? []), media.splat, ...payload.splats].filter(Boolean);
    media.splat = paths.pop();
    media.previousSplats = paths;
    const names = { ...row.splatNames };
    payload.splats.forEach(
      (path, i) => (names[path] = name + (payload.splats.length > 1 ? ' ' + (i + 1) : '')),
    );
    fields.splatNames = names;
    if (!view.frames.length && !payload.frames.length) fields.showSplat = true;
  }
  fields.viewfinderMedia = media;
  if (initial) archive.write(id, fields, assets);
  else commit(ctx, fields, assets);
}
export async function appendAsset(ctx: Context, path: string) {
  checkWritable(ctx);
  const { archive, id } = ctx,
    before = revision(archive.rows.get(id));
  const payload = await readReferences(path, archive.session(id).frames[0]?.camera.intrinsics);
  if (before !== revision(archive.rows.get(id))) throw Error('参考帧已变化，请重新追加');
  append(ctx, payload, basename(path, extname(path)));
  return { frames: payload.frames.length, splats: payload.splats.length };
}

export function createAssetProject(target: string, payload: Payload, name: string) {
  const now = new Date().toISOString().replace(/\.\d{3}Z$/, 'Z'),
    id = uuid(),
    dates = { createdAt: now, updatedAt: now };
  const header = {
    ...dates,
    id: uuid(),
    name: basename(target, extname(target)),
    schemaVersion: 1,
    sessions: [id],
    lastOpenedSessionId: id,
    lastOpenedSessionByTool: { viewfinder: id },
  };
  const session = { ...dates, id, tool: 'viewfinder', name, viewfinderStart: { kind: 'empty', photos: [] } };
  closeSync(openSync(target, 'wx'));
  try {
    const db = new DatabaseSync(target);
    try {
      db.exec(
        'PRAGMA application_id=0x4653434E; PRAGMA user_version=1; BEGIN IMMEDIATE; CREATE TABLE manifest(key TEXT PRIMARY KEY,json BLOB NOT NULL); CREATE TABLE assets(path TEXT NOT NULL,part INTEGER NOT NULL,bytes BLOB NOT NULL,PRIMARY KEY(path,part))',
      );
      const set = db.prepare('INSERT INTO manifest VALUES(?,?)');
      set.run('project', Buffer.from(JSON.stringify(header)));
      set.run(id, Buffer.from(JSON.stringify(session)));
      db.exec('COMMIT');
    } finally {
      db.close();
    }
    const archive = new Archive(target, true);
    try {
      append({ archive, id }, payload, name, true);
      archive.session(id);
    } finally {
      archive.close();
    }
    return id;
  } catch (error) {
    unlinkSync(target);
    throw error;
  }
}
export async function createFromAsset(
  path?: string,
  kind?: 'references' | 'splats',
  destination?: string,
): Promise<string | null> {
  const source = path ?? (await choose(kind));
  if (!source) return null;
  const name = basename(source, extname(source)),
    payload = await readReferences(source);
  const { filePath } = destination
    ? { filePath: destination }
    : await dialog().showSaveDialog({
        title: '新建 Film Scene 工程',
        defaultPath: filename(name) + '.filmscene',
        filters: [{ name: 'Film Scene', extensions: ['filmscene'] }],
      });
  if (!filePath) return null;
  const target = /\.filmscene$/i.test(filePath) ? filePath : filePath + '.filmscene';
  createAssetProject(target, payload, name);
  return target;
}

export async function saveReferences(archive: Archive, view: SessionView, options: any, target: string) {
  const dir = await mkdtemp(join(dirname(target), '.filmscene-')),
    file = join(dir, 'export.zip');
  try {
    const fd = openSync(file, 'wx');
    let result;
    try {
      result = exportReferences(archive, view, options, (chunk) => writeFileSync(fd, chunk));
    } finally {
      closeSync(fd);
    }
    // Publish the finished ZIP only at an unused path, including on volumes without hard links.
    try {
      await link(file, target);
    } catch (error) {
      const code = (error as NodeJS.ErrnoException).code;
      if (!['EPERM', 'EINVAL', 'ENOTSUP', 'EOPNOTSUPP', 'EXDEV', 'ENOSYS'].includes(code ?? '')) throw error;
      await copyFile(file, target, constants.COPYFILE_EXCL);
    }
    return { ...result, path: target };
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'EEXIST') throw Error('请使用新文件名，原文件已保留');
    throw error;
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}

function lockedFrames(nodes: Node[], frames: Frame[]) {
  const byID = new Map(nodes.map((n) => [n.id, n])),
    locked: number[] = [];
  for (const [i, f] of frames.entries()) {
    const seen = new Set<string>();
    let node = byID.get(photoID(f));
    while (node && !seen.has(node.id)) {
      if (node.locked) {
        locked.push(i);
        break;
      }
      seen.add(node.id);
      node = byID.get(node.parent ?? '');
    }
  }
  return locked;
}

export async function references(ctx: Context, action: string, data: any = {}): Promise<any> {
  const { archive, id } = ctx,
    view = archive.session(id),
    row = archive.rows.get(id) as any;
  const frames: Photo[] = view.frames,
    media = { ...row.viewfinderMedia },
    nodes: Node[] = row.sceneHierarchy?.nodes ?? [];
  const locked = [...new Set([...lockedFrames(nodes, frames), ...sceneInfo(archive, id).locks])],
    versions: Version[] = [...(row.referenceResults ?? [])];
  if (action === 'status') {
    const stack = journal(ctx);
    return {
      undo: !!stack.undo.length,
      redo: !!stack.redo.length,
      locked,
      splats: (media.previousSplats?.length ?? 0) + Number(!!media.splat),
      versions: frames.map((f) => versions.filter((v) => v.owner === photoID(f) && v.path !== f.image)),
    };
  }
  if (action === 'export') {
    const { filePath } = await dialog().showSaveDialog({
      title: '导出空间参考',
      defaultPath: filename(view.name) + '.zip',
      filters: [{ name: '空间参考', extensions: ['zip'] }],
    });
    return filePath
      ? saveReferences(archive, view, data, /\.zip$/i.test(filePath) ? filePath : filePath + '.zip')
      : null;
  }
  checkWritable(ctx);
  if (action === 'undo' || action === 'redo') {
    moveHistory(ctx, action);
    return true;
  }
  if (action === 'append') {
    const path = await choose();
    return path ? appendAsset(ctx, path) : null;
  }
  const indices: number[] =
    action === 'edit' ? data.changes?.map((c: any) => c.index) : (data.indices ?? [data.index]);
  if (
    !Array.isArray(indices) ||
    !indices.length ||
    new Set(indices).size !== indices.length ||
    indices.some((i) => !Number.isInteger(i) || !frames[i])
  )
    throw Error('请选择有效参考帧');
  if (action !== 'visibility' && indices.some((i) => locked.includes(i))) throw Error('所选机位已锁定');
  const assets = new Map<string, Buffer>(),
    fields: Fields = {},
    hidden = new Set(view.hidden);
  const selected = new Set(indices.map((i) => photoID(frames[i])));
  const remember = (f: Photo) => {
    const owner = photoID(f);
    if (!versions.some((v) => v.owner === owner && v.path === f.image))
      versions.push({
        owner,
        path: f.image,
        label: f.label + ' · 版本 ' + (1 + versions.filter((v) => v.owner === owner).length),
      });
    fields.referenceResults = versions;
  };
  if (action === 'visibility') {
    if (row.sceneHierarchy?.solo?.length) {
      await scene(ctx, 'toggle', { indices, hidden: data.hidden });
      return true;
    }
    if (typeof data.hidden !== 'boolean') throw Error('请指定显隐状态');
    for (const i of indices) data.hidden ? hidden.add(i) : hidden.delete(i);
    media.hiddenFrames = [...hidden].sort((a, b) => a - b);
    if (nodes.length)
      fields.sceneHierarchy = {
        ...row.sceneHierarchy,
        nodes: nodes.map((n) => (selected.has(n.id) ? { ...n, hidden: data.hidden } : n)),
      };
  } else if (action === 'remove') {
    const removed = new Set(indices),
      map = new Map<number, number>();
    let next = 0;
    frames.forEach((f, i) => {
      if (removed.has(i)) remember(f);
      else map.set(i, next++);
    });
    const remap = (ids: number[]) => ids.flatMap((i) => (map.has(i) ? [map.get(i)!] : []));
    media.hiddenFrames = remap(view.hidden);
    if (row.cameraState)
      fields.cameraState = {
        ...row.cameraState,
        frameIndex: map.get(row.cameraState.frameIndex) ?? -1,
        selectedFrames: remap(row.cameraState.selectedFrames ?? []),
      };
    const remaining = frames.filter((_, i) => !removed.has(i));
    if (nodes.length)
      fields.sceneHierarchy = {
        ...row.sceneHierarchy,
        nodes: nodes.filter((n) => !selected.has(n.id)),
        solo: (row.sceneHierarchy.solo ?? []).filter((s: string) => !selected.has(s)),
      };
    media.referenceFrames = manifest(remaining, assets);
    if (!remaining.length) {
      media.emptyContext = !media.splat;
      fields.showSplat = !!media.splat;
    }
    if (media.caption) media.caption = { ...media.caption, stale: true };
  } else if (action === 'replace' || action === 'restore') {
    if (indices.length !== 1) throw Error('请选择一张参考帧');
    const f = frames[indices[0]],
      k = f.camera.intrinsics;
    let image: string;
    if (action === 'replace') {
      const path = (
        await dialog().showOpenDialog({
          title: '替换同尺寸画面',
          properties: ['openFile'],
          filters: [{ name: '照片', extensions: ['png', 'jpg', 'jpeg', 'webp'] }],
        })
      ).filePaths[0];
      if (!path) return null;
      const rgb = await readFile(path);
      image = 'references/' + uuid() + '/replacement.' + photo(rgb, k);
      assets.set(image, rgb);
    } else {
      const version = versions.find((v) => v.owner === photoID(f) && v.path === data.path);
      if (!version) throw Error('此画面不属于当前机位');
      image = safeKey(version.path);
      photo(archive.data('sessions/' + id + '/' + image), k);
    }
    remember(f);
    f.replacementIdentity = photoID(f);
    f.image = image;
    remember(f);
    media.referenceFrames = manifest(frames, assets);
    if (media.caption) media.caption = { ...media.caption, stale: true };
  } else if (action === 'edit') {
    for (const c of data.changes) {
      const f = frames[c.index],
        k = f.camera.intrinsics;
      const { fx = k.fx, fy = k.fy, cx = k.cx, cy = k.cy, scale = 1 } = c;
      const pose = camera({
        intrinsics: { ...k, fx, fy, cx, cy },
        extrinsics: { position: c.position, quaternion: c.quaternion, coordinateSystem: 'rub' },
      });
      if (
        !Number.isFinite(scale) ||
        scale <= 0 ||
        Math.abs(Math.hypot(...pose.extrinsics.quaternion) - 1) > 1e-5
      )
        throw Error('请检查旋转和深度倍率');
      if (scale !== 1 || fx !== k.fx || fy !== k.fy || cx !== k.cx || cy !== k.cy) {
        const get = (path: string) => archive.data('sessions/' + id + '/' + safeKey(path));
        let exr = f.linear ? get(f.linear) : encodeDepth(get(f.depth), k);
        if (scale !== 1) {
          const raw = decodeDepth(exr, k).raw;
          for (let i = 0; i < raw.length; i += 4) raw.writeFloatLE(raw.readFloatLE(i) * scale, i);
          exr = encodeDepth(raw, k);
          const prefix = 'references/' + uuid() + '/';
          f.depth = prefix + 'depth.f32';
          f.linear = prefix + 'linear.exr';
          assets.set(f.linear, exr);
        }
        const geometry = decodeDepth(exr, pose.intrinsics);
        if (!Number.isFinite(geometry.bounds[3])) throw Error('深度范围无效');
        if (scale !== 1) assets.set(f.depth, geometry.raw);
        f.focusDistance = geometry.focusDistance;
        f.bounds = geometry.bounds;
      }
      f.camera = pose;
    }
    media.referenceFrames = manifest(frames, assets);
  } else throw Error('未知空间参考操作');
  if (revision(row) !== revision(archive.rows.get(id))) throw Error('参考帧已变化，请重试');
  fields.viewfinderMedia = media;
  commit(ctx, fields, assets);
  return true;
}
