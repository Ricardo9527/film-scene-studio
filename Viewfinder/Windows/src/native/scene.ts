import { parseSeeds, stringifySeeds } from './seed';
import { gunzipSync } from 'node:zlib';
import { encodeDepth } from './depth';
import type { Archive } from './archive';
import { journal, moveHistory, recordHistory, type Journal } from './sceneHistory';
import type { Fields } from './contracts';
import { assertPose, type VideoPath } from './videoModel';
import {
  Index,
  identify,
  reconcile,
  pathID,
  keyID,
  photoID,
  manual,
  uuid,
  newPath,
  fresh,
  geometry,
  relocate,
  move,
  copy,
  paste,
  toggle,
  transform,
  resetPath,
  editKeys,
  type Edit,
  type Tree,
  type Photo,
} from './sceneTree';

type Context = { archive: Archive; id: string };
type Snapshot = {
  tree: Tree;
  hasTree: boolean;
  paths: VideoPath[];
  selection?: string;
  overrides: Map<string, boolean>;
  manifest?: string;
  firstPhoto?: string;
  emptyContext?: boolean;
  hidden: number[];
  stale?: boolean;
  selected: string[];
};
type Step = { before: Snapshot; after: Snapshot };
const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);
const pending = (p: VideoPath) => p.takes?.some((t) => !t.done && !t.terminal);
function read(archive: Archive, id: string) {
  const row: any = archive.rows.get(id);
  const view = archive.session(id),
    s = journal({ archive, id });
  identify(view.frames);
  const e: Edit = {
    tree: structuredClone(row.sceneHierarchy ?? { nodes: [], solo: [] }),
    frames: view.frames,
    paths: (row.videoPaths ?? []).map((p: VideoPath) => ({
      ...structuredClone(geometry(p)),
      takes: p.takes ?? [],
      selected: p.selected,
    })),
    selection: row.videoSelection,
    overrides: new Map(s.overrides),
  };
  const idx = reconcile(e, view.hidden);
  return { e, s, idx, row };
}
function indices(e: Edit, idx: Index) {
  const ids = e.frames.map(photoID),
    byID = new Map(ids.map((id, i) => [id, i]));
  return {
    order: idx.rows.filter((n) => n.kind === 'photo').map((n) => byID.get(n.id)!),
    hidden: ids.flatMap((id, i) => (idx.visible.has(id) ? [] : [i])),
    locks: ids.flatMap((id, i) => (idx.protected.has(id) ? [i] : [])),
  };
}
export function sceneInfo(archive: Archive, id: string) {
  const { e, idx } = read(archive, id);
  return indices(e, idx);
}
function projected(e: Edit, idx: Index) {
  const paths = e.paths.map((p) => {
    const id = pathID(p.id);
    return {
      ...p,
      name: idx.get(id).name,
      hidden: !idx.visible.has(id),
      sceneParentLocked: idx.protected.has(id),
      keys: manual(p) ? p.keys.map((k) => ({ ...k, hidden: !idx.visible.has(keyID(k.id)) })) : p.keys,
      sceneLockedKeys: manual(p) ? p.keys.filter((k) => idx.protected.has(keyID(k.id))).map((k) => k.id) : [],
    };
  });
  for (const n of idx.rows)
    if (n.camera && idx.visible.has(n.id)) {
      const key = { ...n.camera, hidden: false },
        locked = idx.protected.has(n.id);
      paths.push({
        ...newPath(n.name, key.pose, n.fov ?? 50),
        id: key.id,
        keys: [key],
        count: 1,
        sceneSingle: true,
        sceneParentLocked: locked,
        sceneLockedKeys: locked ? [key.id] : [],
      });
    }
  return paths;
}
export function scenePaths(archive: Archive, id: string) {
  const { e, idx } = read(archive, id);
  return projected(e, idx);
}
function snapshot(e: Edit, row: any, selected: string[]): Snapshot {
  return {
    tree: structuredClone(e.tree),
    hasTree: !!row.sceneHierarchy,
    paths: e.paths.map((p) => ({ ...structuredClone(geometry(p)), takes: p.takes, selected: p.selected })),
    selection: e.selection,
    manifest: row.viewfinderMedia?.referenceFrames,
    firstPhoto: row.viewfinderMedia?.firstPhoto,
    emptyContext: row.viewfinderMedia?.emptyContext,
    hidden: row.viewfinderMedia?.hiddenFrames ?? [],
    overrides: new Map(e.overrides),
    stale: row.viewfinderMedia?.caption?.stale,
    selected: [...selected],
  };
}
function collect(archive: Archive, id: string) {
  const { e, idx, s } = read(archive, id);
  const photos = new Map(e.frames.map((f, i) => [photoID(f), i]));
  return {
    ...indices(e, idx),
    frames: e.frames,
    solo: e.tree.solo,
    nodes: idx.rows.map((n) => ({
      ...n,
      photo: photos.get(n.id),
      visible: idx.visible.has(n.id),
      protected: idx.protected.has(n.id),
      inherited: idx.inherited.has(n.id),
    })),
    paths: projected(e, idx).map((p) => ({
      ...geometry(p),
      pending: !!pending(p),
      latest: p.takes.filter((t) => t.done).at(-1)?.id,
    })),
    canUndo: s.undo.length > 0,
    canRedo: s.redo.length > 0,
    canPaste: s.clip.length > 0,
    selected: s.selected.filter((id) => idx.map.has(id)),
  };
}
function scaleDepth(a: Archive, id: string, f: Photo, assets: Map<string, Buffer>) {
  if (!f.sceneScale) return;
  const [x, y, z] = f.sceneScale,
    k = f.camera.intrinsics,
    size = k.width * k.height * 4;
  let raw = a.data('sessions/' + id + '/' + f.depth);
  if (raw.length !== size && raw[0] === 31 && raw[1] === 139)
    raw = gunzipSync(raw, { maxOutputLength: size });
  if (raw.length !== size) throw Error('照片深度尺寸不匹配');
  for (let i = 0; i < raw.length; i += 4) {
    const v = raw.readFloatLE(i);
    raw.writeFloatLE(v * z, i);
    if (Number.isFinite(v) && !Number.isFinite(raw.readFloatLE(i))) throw Error('深度超出可保存范围');
  }
  const folder = 'references/' + uuid() + '/';
  f.depth = folder + 'scene-depth.f32';
  assets.set(f.depth, raw);
  // Archive.session discovers legacy EXR siblings by name. Keep an explicit
  // scaled EXR so a later render cannot silently rediscover the old sibling.
  if (f.linear && z !== 1) {
    f.linear = folder + 'linear.exr';
    assets.set(f.linear, encodeDepth(raw, k));
  }
  k.fx *= z / x;
  k.fy *= z / y;
  f.focusDistance *= z;
  f.bounds = f.bounds.map((v, i) => v * [x, y, z, Math.max(x, y, z)][i]);
  if (
    ![k.fx, k.fy, f.focusDistance, ...f.bounds].every(Number.isFinite) ||
    k.fx <= 0 ||
    k.fy <= 0 ||
    f.focusDistance <= 0
  )
    throw Error('缩放结果无效');
  delete f.sceneScale;
}
function guard(archive: Archive, id: string) {
  if (!archive.writable) throw Error('请先另存工作副本');
  const row = archive.rows.get(id);
  if (!row || row.tool !== 'viewfinder') throw Error('请选择取景会话');
}
function remap(before: Photo[], after: Photo[], camera: any) {
  const indices = new Map(after.map((f, i) => [photoID(f), i]));
  const index = (i: number) => (before[i] ? (indices.get(photoID(before[i])) ?? -1) : -1);
  return {
    ...camera,
    frameIndex: index(camera.frameIndex),
    selectedFrames: camera.selectedFrames?.map(index).filter((i: number) => i >= 0),
  };
}
function checkRemoval(paths: VideoPath[], next: VideoPath[]) {
  const kept = new Set(next.map((p) => p.id));
  if (paths.some((p) => pending(p) && !kept.has(p.id))) throw Error('请先完成或取消路径上的视频任务');
}
function commit(
  ctx: Context,
  ids: string[] | undefined,
  work: (e: Edit, idx: Index, s: Journal) => string[] | void,
) {
  const { archive: a, id } = ctx;
  guard(a, id);
  const { e, s, idx, row } = read(a, id);
  const before = snapshot(e, row, ids ?? s.selected),
    frames = structuredClone(e.frames);
  const selected = work(e, idx, s) ?? before.selected;
  const final = reconcile(e);
  checkRemoval(before.paths, e.paths);
  if (e.selection && !e.paths.some((p) => p.id === e.selection)) e.selection = e.paths[0]?.id;
  for (const p of e.paths) {
    const node = final.get(pathID(p.id));
    p.hidden = node.hidden;
    p.name = node.name;
    if (manual(p)) for (const k of p.keys) k.hidden = final.get(keyID(k.id)).hidden;
  }
  const assets = new Map<string, Buffer>();
  const priorNames = new Map(before.tree.nodes.map((n) => [n.id, n.name]));
  for (const f of e.frames) {
    const n = final.get(photoID(f));
    if (n.name !== priorNames.get(n.id)) f.label = n.name;
    scaleDepth(a, id, f, assets);
  }
  const changed = !same(e.frames, frames);
  const archived = indices(e, new Index(e.tree)).hidden;
  const media = { ...row.viewfinderMedia, hiddenFrames: archived };
  const fields: Fields = { sceneHierarchy: e.tree, videoPaths: e.paths, videoSelection: e.selection ?? null };
  if (changed) {
    if (e.frames.length) {
      media.referenceFrames = 'frames-' + uuid() + '.json';
      assets.set(media.referenceFrames, Buffer.from(stringifySeeds(e.frames)));
    } else delete media.referenceFrames;
    if (frames.length !== e.frames.length) {
      media.firstPhoto = e.frames[0]?.image;
      media.emptyContext = e.frames.length ? undefined : true;
      if (row.cameraState) fields.cameraState = remap(frames, e.frames, row.cameraState);
    }
  }
  if (media.caption) {
    const source = (photos: Photo[], hidden: number[]) =>
      photos
        .filter((f, i) => f.source !== 'generated' && !hidden.includes(i))
        .map((f) => f.image)
        .sort();
    if (!same(source(frames, before.hidden), source(e.frames, archived)))
      media.caption = { ...media.caption, stale: true };
  }
  if (row.viewfinderMedia || changed) fields.viewfinderMedia = media;
  const after = snapshot(e, { viewfinderMedia: media, sceneHierarchy: e.tree }, selected);
  const changedDisk =
    changed ||
    !same(before.tree, e.tree) ||
    !same(before.paths.map(geometry), e.paths.map(geometry)) ||
    !same(before.hidden, archived) ||
    before.selection !== after.selection;
  if (changedDisk) a.write(id, fields, assets);
  if (changedDisk || !same([...before.overrides], [...e.overrides])) {
    recordHistory(ctx, s, 'scene', restoreScene.bind(null, { before, after }));
  }
  s.overrides = e.overrides;
  s.selected = selected;
}
function restoreScene(step: Step, ctx: Context, action: 'undo' | 'redo') {
  const { archive: a, id } = ctx;
  guard(a, id);
  const { row, s, e } = read(a, id);
  const target = action === 'undo' ? step.before : step.after,
    other = action === 'undo' ? step.after : step.before;
  const live = new Map(e.paths.map((p) => [p.id, p]));
  checkRemoval(e.paths, target.paths);
  // Capture newly completed takes before undo removes the path, for a subsequent redo.
  for (const p of other.paths) {
    const current = live.get(p.id);
    if (current) {
      p.takes = current.takes;
      p.selected = current.selected;
    }
  }
  const paths = target.paths.map((p) => {
    const current = live.get(p.id);
    return current ? { ...p, takes: current.takes, selected: current.selected } : p;
  });
  const fields: Fields = {
    sceneHierarchy: target.hasTree ? target.tree : null,
    videoPaths: paths,
    videoSelection: target.selection ?? null,
  };
  if (row.viewfinderMedia) {
    const media = {
      ...row.viewfinderMedia,
      referenceFrames: target.manifest,
      firstPhoto: target.firstPhoto,
      emptyContext: target.emptyContext,
      hiddenFrames: target.hidden,
    };
    if (media.caption && target.stale !== other.stale)
      media.caption = { ...media.caption, stale: target.stale };
    fields.viewfinderMedia = media;
    if (row.cameraState && target.manifest !== other.manifest) {
      const next: Photo[] = target.manifest
        ? parseSeeds(a.data('sessions/' + id + '/' + target.manifest).toString('utf8'))
        : [];
      if (next.length !== e.frames.length) {
        const base = target.manifest?.split('/').slice(0, -1).join('/');
        if (base) for (const f of next) f.image = base + '/' + f.image;
        identify(next);
        fields.cameraState = remap(e.frames, next, row.cameraState);
      }
    }
  }
  a.write(id, fields);
  s.overrides = new Map(target.overrides);
  s.selected = target.selected;
}
export function saveScenePaths(archive: Archive, id: string, paths: VideoPath[], selection?: string) {
  commit({ archive, id }, undefined, (e, idx) => {
    const next = new Map(paths.map((p) => [p.id, p]));
    for (const p of e.paths) {
      const candidate = next.get(p.id);
      if (!candidate) {
        idx.check([pathID(p.id)]);
        continue;
      }
      const node = idx.get(pathID(p.id));
      if (node.hidden !== candidate.hidden) node.hidden = candidate.hidden;
      if (node.name !== candidate.name) {
        idx.check([node.id]);
        node.name = candidate.name;
      }
      if (!same({ ...geometry(p), hidden: candidate.hidden, name: candidate.name }, geometry(candidate)))
        idx.check([node.id]);
      if (manual(candidate))
        for (const k of candidate.keys) {
          const camera = idx.map.get(keyID(k.id));
          if (camera) camera.hidden = k.hidden;
        }
    }
    e.paths = structuredClone(paths);
    e.selection = selection;
    reconcile(e);
    for (const path of paths.filter(manual)) {
      const ordered = path.keys.map((k) => keyID(k.id));
      const byID = new Map(e.tree.nodes.map((n) => [n.id, n]));
      let i = 0;
      e.tree.nodes = e.tree.nodes.map((n) =>
        n.parent === pathID(path.id) && n.kind === 'camera' && !n.camera ? byID.get(ordered[i++])! : n,
      );
    }
  });
}

export async function scene(ctx: Context, action: string, data: any = {}) {
  const { archive: a, id } = ctx;
  if (action === 'list' || action === 'status') return collect(a, id);
  if (action === 'info') return sceneInfo(a, id);
  if (action === 'undo' || action === 'redo') {
    const restored = moveHistory(ctx, action);
    return { ...collect(a, id), restored };
  }
  if (action === 'copy' || action === 'select') {
    const { e, s, idx } = read(a, id);
    s.selected = [...new Set<string>(data.ids ?? [])].filter((i) => idx.map.has(i));
    if (action === 'copy') s.clip = copy(e, s.selected);
    else if (a.writable && s.selected.length) {
      const active = idx.get(s.selected.at(-1)!);
      const owner =
        active.kind === 'path'
          ? active.id
          : active.kind === 'camera' && !active.camera
            ? active.parent
            : undefined;
      const path = e.paths.find((p) => pathID(p.id) === owner);
      if (path && path.id !== e.selection) a.write(id, { videoSelection: path.id });
    }
    return collect(a, id);
  }
  commit(ctx, data.ids, (e, idx, s) => {
    const ids: string[] = data.indices
      ? data.indices.map((i: number) => photoID(e.frames[i]))
      : (data.ids ?? []);
    for (const i of ids) idx.get(i);
    const last = ids.at(-1),
      item = last ? idx.get(last) : undefined,
      roots = idx.roots(ids);
    switch (action) {
      case 'toggle':
        toggle(e, ids, data.hidden);
        break;
      case 'solo':
        e.tree.solo =
          roots.length === e.tree.solo.length && roots.every((i) => e.tree.solo.includes(i)) ? [] : roots;
        e.overrides.clear();
        break;
      case 'lock':
        for (const i of roots)
          if (idx.ancestors(i).some((a) => idx.inherited.has(a))) throw Error('请先解锁父项');
        {
          const next = !roots.every((i) => idx.get(i).locked);
          for (const i of roots) idx.get(i).locked = next;
        }
        break;
      case 'move':
        move(e, ids, data.drop);
        break;
      case 'rename':
        if (!item || typeof data.name !== 'string' || !data.name.trim()) break;
        idx.check([item.id]);
        item.name = data.name.trim();
        break;
      case 'group':
      case 'camera':
      case 'orbit':
      case 'path': {
        const parent =
          item && !idx.inherited.has(item.id) && (action === 'camera' || item.kind === 'group')
            ? item.id
            : undefined;
        const name = { group: '分组', camera: '相机', orbit: '环绕', path: '相机路径' }[action];
        const names = new Set((action === 'group' ? idx.child(parent) : idx.rows).map((n) => n.name));
        let n = 1;
        while (names.has(name + ' ' + n)) n++;
        const label = name + ' ' + n;
        if (action === 'group') {
          const key = 'group:' + uuid();
          e.tree.nodes.push(fresh('group', key, label, parent));
          return [key];
        }
        const pose = data.pose;
        assertPose(pose);
        const fov = Number.isFinite(data.fov) ? Math.min(90, Math.max(25, data.fov)) : 50;
        if (action === 'camera') {
          const key = { id: uuid(), hidden: false, pose };
          e.tree.nodes.push({ ...fresh('camera', keyID(key.id), label, parent), camera: key, fov });
          relocate(e);
          return [keyID(key.id)];
        }
        const path = newPath(label, pose, fov, action === 'orbit');
        e.paths.push(path);
        e.selection = path.id;
        return [pathID(path.id)];
      }
      case 'ungroup': {
        if (!item || item.kind !== 'group') throw Error('请选择分组');
        idx.check([item.id]);
        const children = idx.child(item.id);
        const nodes = e.tree.nodes.filter((n) => n.parent !== item.id);
        nodes.splice(nodes.indexOf(item), 1, ...children.map((n) => ({ ...n, parent: item.parent })));
        e.tree.nodes = nodes;
        relocate(e);
        return children.map((n) => n.id);
      }
      case 'duplicate':
        return paste(e, copy(e, ids, true), true);
      case 'paste':
        return paste(e, s.clip);
      case 'delete': {
        idx.check(roots);
        const gone = new Set(roots.flatMap((i) => idx.subtree(i)));
        e.tree.nodes = e.tree.nodes.filter((n) => !gone.has(n.id));
        e.frames = e.frames.filter((f) => !gone.has(photoID(f)));
        e.paths = e.paths.filter((p) => !gone.has(pathID(p.id)));
        relocate(e);
        return [];
      }
      case 'reset':
        resetPath(e, last!);
        break;
      case 'transform':
        transform(e, data.changes);
        break;
      case 'frames':
        transform(
          e,
          data.changes.map((c: any) => ({
            id: photoID(e.frames[c.index]),
            transform: { position: c.position, quaternion: c.quaternion, scale: [1, 1, 1] },
          })),
        );
        break;
      case 'keys':
        editKeys(e, data);
        break;
      default:
        throw Error('未知场景命令');
    }
  });
  return collect(a, id);
}
