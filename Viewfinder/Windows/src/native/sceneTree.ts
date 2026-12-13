import { createHash, randomUUID } from 'node:crypto';
import type { Frame } from './contracts';
import { assertPose, type VideoPath, type VideoKey, type Pose } from './videoModel';
// @ts-ignore The shared viewport sampler is a bundled JavaScript module.
import { pathMapping, pathOrigin, orbitKeys } from '../../../Web/video-path.js';
import { Vector3, Quaternion, Matrix4 } from 'three';

export type Transform = Pose & { scale: number[] };
export type Photo = Frame & { replacementIdentity?: string; sceneID?: string; sceneScale?: number[] };
export interface Item {
  id: string;
  name: string;
  kind: 'group' | 'path' | 'photo' | 'camera';
  parent?: string;
  camera?: VideoKey;
  fov?: number;
  groupTransform?: Transform;
  locked: boolean;
  hidden: boolean;
}
export interface Tree {
  nodes: Item[];
  solo: string[];
  legacyOrbitNodes?: Item[];
}
export interface Edit {
  tree: Tree;
  frames: Photo[];
  paths: VideoPath[];
  selection?: string;
  overrides: Map<string, boolean>;
}
export type Drop = { mode: 'above' | 'below' | 'child' | 'root' | 'out'; id?: string; depth?: number };
export const uuid = () => randomUUID().toUpperCase();
export const photoID = (f: Photo) =>
  f.sceneID ? 'photo:' + f.sceneID : (f.replacementIdentity ?? 'photo:' + f.image);
export const pathID = (id: string) => 'path:' + id;
export const keyID = (id: string) => 'camera:' + id;
export const manual = (path: VideoPath) => path.radius == null && !path.recorded;
export const geometry = (path: VideoPath) => ({ ...path, takes: [], selected: undefined });
export const fresh = (kind: Item['kind'], id: string, name: string, parent?: string): Item => ({
  kind,
  id,
  name,
  parent,
  hidden: false,
  locked: false,
});
export const newPath = (name: string, pose: Pose, fov: number, orbit = false): VideoPath => ({
  id: uuid(),
  name,
  root: pose,
  radius: orbit ? 3 : undefined,
  tilt: 0,
  count: 120,
  fps: 30,
  fov,
  closed: orbit,
  hidden: false,
  recorded: false,
  keys: orbit ? [] : [{ id: uuid(), pose, hidden: false }],
  takes: [],
});
function stableID(text: string) {
  const hex = createHash('sha256').update(text).digest('hex').slice(0, 32).toUpperCase();
  return [hex.slice(0, 8), hex.slice(8, 12), hex.slice(12, 16), hex.slice(16, 20), hex.slice(20)].join('-');
}
export function identify(frames: Photo[]) {
  const groups = new Map<string, Photo[]>();
  for (const frame of frames) {
    const id = photoID(frame);
    if (!groups.has(id)) groups.set(id, []);
    groups.get(id)!.push(frame);
  }
  for (const [id, list] of groups)
    if (list.length > 1) list.forEach((frame, i) => (frame.sceneID = stableID(id + '/legacy-frame/' + i)));
}
export class Index {
  map = new Map<string, Item>();
  children = new Map<string | undefined, Item[]>();
  rows: Item[] = [];
  protected = new Set<string>();
  inherited = new Set<string>();
  visible = new Set<string>();
  constructor(tree: Tree, overrides = new Map<string, boolean>()) {
    for (const n of tree.nodes) {
      if (this.map.has(n.id)) throw Error('场景包含重复对象');
      this.map.set(n.id, n);
      if (!this.children.has(n.parent)) this.children.set(n.parent, []);
      this.children.get(n.parent)!.push(n);
    }
    const allowed = tree.solo.length ? new Set<string>() : null;
    if (allowed) {
      const seeds = tree.solo.concat([...overrides].filter(([, v]) => !v).map(([id]) => id));
      const queue = [...seeds];
      for (const id of queue)
        if (!allowed.has(id)) {
          allowed.add(id);
          for (const n of this.child(id)) queue.push(n.id);
        }
      for (const id of seeds) for (const a of this.ancestors(id)) allowed.add(a);
    }
    const stack = this.child().slice().reverse();
    while (stack.length) {
      const n = stack.pop()!;
      this.rows.push(n);
      const children = this.child(n.id);
      for (let i = children.length - 1; i >= 0; i--) stack.push(children[i]);
      if (n.locked || (n.parent && this.inherited.has(n.parent))) this.inherited.add(n.id);
      if (
        (!n.parent || this.visible.has(n.parent)) &&
        (allowed ? allowed.has(n.id) && !overrides.get(n.id) : !n.hidden)
      )
        this.visible.add(n.id);
    }
    if (this.rows.length !== tree.nodes.length) throw Error('场景存在循环或缺少父项');
    for (let i = this.rows.length - 1; i >= 0; i--) {
      const n = this.rows[i];
      if (this.inherited.has(n.id)) this.protected.add(n.id);
      if (n.parent && this.protected.has(n.id)) this.protected.add(n.parent);
    }
  }
  child(id?: string) {
    return this.children.get(id) ?? [];
  }
  get(id: string) {
    const node = this.map.get(id);
    if (!node) throw Error('场景对象已变更');
    return node;
  }
  ancestors(id: string) {
    const list: string[] = [],
      seen = new Set([id]);
    for (let p = this.map.get(id)?.parent; p; p = this.map.get(p)?.parent) {
      if (seen.has(p)) throw Error('场景包含循环');
      seen.add(p);
      list.push(p);
    }
    return list;
  }
  subtree(id: string) {
    const ids = [id];
    for (const i of ids) for (const n of this.child(i)) ids.push(n.id);
    return ids;
  }
  roots(ids: string[]) {
    const selected = new Set(ids);
    return [...selected].filter((i) => this.map.has(i) && !this.ancestors(i).some((a) => selected.has(a)));
  }
  check(ids: string[]) {
    if (ids.some((i) => this.protected.has(i))) throw Error('对象或其层级已锁定');
  }
}
export function reconcile(e: Edit, hidden: number[] = []) {
  const { tree, paths, frames } = e;
  const prior = new Map(tree.nodes.map((n) => [n.id, n]));
  const inventory: Item[] = frames.map((f, i) => ({
    ...fresh('photo', photoID(f), f.label),
    hidden: hidden.includes(i),
  }));
  const owners = new Map<string, string>();
  for (const path of paths) {
    const id = pathID(path.id);
    inventory.push({ ...fresh('path', id, path.name), hidden: !!path.hidden });
    if (manual(path))
      path.keys.forEach((k, i) =>
        inventory.push({ ...fresh('camera', keyID(k.id), '机位 ' + (i + 1), id), hidden: !!k.hidden }),
      );
    if (path.radius == null) continue;
    if (
      !path.keys.length &&
      path.root &&
      tree.nodes.some((n) => n.parent === id && n.kind === 'camera' && !n.camera)
    ) {
      if (!Number.isInteger(path.count) || path.count < 1 || path.count > 36000)
        throw Error('旧版环绕采样数无效');
      path.keys = orbitKeys(path).map((p: Pose, i: number) => ({
        id: stableID(path.id + '/orbit/' + i),
        pose: { ...p, coordinateSystem: 'rub' },
        hidden: false,
      }));
    }
    for (const k of path.keys) {
      const old = prior.get(keyID(k.id));
      if (!old) continue;
      owners.set(old.id, id);
      k.hidden = old.hidden;
      if (old.locked && prior.has(id)) prior.get(id)!.locked = true;
      (tree.legacyOrbitNodes ??= []).push(old);
    }
  }
  for (const n of tree.nodes) {
    if (n.parent && owners.has(n.parent)) {
      const old = prior.get(n.parent)!;
      n.hidden ||= old.hidden;
      n.locked ||= old.locked;
      n.parent = owners.get(n.parent);
    }
    if (n.kind === 'group' || n.camera) inventory.push(n);
  }
  const ids = new Set(inventory.map((n) => n.id));
  if (ids.size !== inventory.length) throw Error('场景对象编号冲突');
  tree.nodes = tree.nodes.filter((n) => ids.has(n.id));
  for (const n of inventory) if (!prior.has(n.id)) tree.nodes.push(n);
  for (const n of tree.nodes) if (n.parent && !ids.has(n.parent)) delete n.parent;
  tree.solo = [...new Set((tree.solo ?? []).map((id) => owners.get(id) ?? id).filter((id) => ids.has(id)))];
  for (const id of e.overrides.keys()) if (!tree.solo.length || !ids.has(id)) e.overrides.delete(id);
  return new Index(tree, e.overrides);
}
export function cameraMap(e: Edit) {
  const m = new Map<string, { key: VideoKey; path?: VideoPath }>();
  for (const path of e.paths)
    if (manual(path)) for (const key of path.keys) m.set(keyID(key.id), { key, path });
  for (const n of e.tree.nodes) if (n.camera) m.set(n.id, { key: n.camera });
  return m;
}
export function relocate(e: Edit) {
  const cameras = cameraMap(e),
    paths = new Map(e.paths.filter(manual).map((path) => [pathID(path.id), path]));
  for (const path of paths.values()) path.keys = [];
  for (const node of new Index(e.tree).rows) {
    if (node.kind !== 'camera') continue;
    const entry = cameras.get(node.id);
    if (!entry) throw Error('缺少机位数据');
    const { key, path: from } = entry,
      to = paths.get(node.parent ?? '');
    if (from?.id !== to?.id) {
      const world = from ? pathMapping(from).world(key.pose) : key.pose;
      key.pose = to ? pathMapping(to).local(world) : world;
    }
    key.hidden = node.hidden;
    if (to) {
      to.keys.push(key);
      delete node.camera;
    } else {
      node.camera = key;
      node.fov ??= from?.fov;
    }
  }
}
export function move(e: Edit, ids: string[], drop: Drop) {
  const idx = new Index(e.tree),
    selected = idx.roots(ids),
    moving = new Set(selected);
  if (!selected.length) throw Error('请选择对象');
  idx.check(selected);
  let parent: string | undefined, before: string | undefined;
  if (drop.mode !== 'root') {
    let target = idx.get(drop.id!);
    if (drop.mode === 'out') target = idx.get([target.id, ...idx.ancestors(target.id)].reverse()[drop.depth!]);
    if (drop.mode === 'child') parent = target.id;
    else {
      if (moving.size === 1 && moving.has(target.id)) return;
      parent = target.parent;
      const siblings = idx.child(parent);
      before = siblings
        .slice(siblings.indexOf(target) + (drop.mode === 'above' ? 0 : 1))
        .find((n) => !moving.has(n.id))?.id;
    }
  }
  if (parent && (idx.inherited.has(parent) || [parent, ...idx.ancestors(parent)].some((a) => moving.has(a))))
    throw Error('不能移入自身、后代或已锁定分支');
  const nodes = e.tree.nodes.filter((n) => !moving.has(n.id));
  const i = before
    ? nodes.findIndex((n) => n.id === before)
    : nodes.map((n) => n.parent).lastIndexOf(parent) + 1;
  nodes.splice(i || before ? i : nodes.length, 0, ...selected.map((id) => ({ ...idx.get(id), parent })));
  e.tree.nodes = nodes;
  relocate(e);
}
export function toggle(e: Edit, ids: string[], hidden?: boolean) {
  const index = new Index(e.tree, e.overrides);
  const solo = e.tree.solo.length > 0;
  const hide = hidden ?? ids.every((id) => (solo ? index.visible.has(id) : !index.get(id).hidden));
  for (const id of ids) {
    if (!solo) index.get(id).hidden = hide;
    else if (hide) {
      if (index.visible.has(id)) e.overrides.set(id, true);
    } else for (const a of [id, ...index.ancestors(id)]) if (e.overrides.get(a)) e.overrides.delete(a);
  }
  if (solo && !hide) {
    const shown = new Index(e.tree, e.overrides).visible;
    for (const id of ids) if (!shown.has(id)) e.overrides.set(id, false);
  }
}
const matrix = (t: Transform) =>
  new Matrix4().compose(
    new Vector3().fromArray(t.position),
    new Quaternion().fromArray(t.quaternion).normalize(),
    new Vector3().fromArray(t.scale),
  );
const identity = (position = [0, 0, 0]) => ({ position, quaternion: [0, 0, 0, 1], scale: [1, 1, 1] });
export function valid(t: Transform) {
  assertPose(t);
  if (!Array.isArray(t.scale) || t.scale.length !== 3 || !t.scale.every((v) => Number.isFinite(v) && v > 0))
    throw Error('缩放应为正数');
  return t;
}
// Use the same positive TRS projection as Web/scene-handles.js for non-uniform scaling.
function decompose(m: Matrix4): Transform {
  const x = new Vector3(),
    y = new Vector3(),
    z = new Vector3();
  m.extractBasis(x, y, z);
  const position = new Vector3().setFromMatrixPosition(m).toArray(),
    scale = [x.length(), y.length(), z.length()];
  x.normalize();
  y.addScaledVector(x, -x.dot(y)).normalize();
  z.crossVectors(x, y);
  const quaternion = new Quaternion()
    .setFromRotationMatrix(m.makeBasis(x, y, z))
    .normalize()
    .toArray();
  return valid({ position, quaternion, scale });
}
export function transform(e: Edit, changes: { id: string; transform: Transform; origin?: number[] }[]) {
  const idx = new Index(e.tree),
    ids = changes.map((c) => c.id);
  if (!ids.length || idx.roots(ids).length !== ids.length) throw Error('请只变换选区的最上层对象');
  idx.check(ids);
  const paths = new Map(e.paths.map((path) => [pathID(path.id), path])),
    frames = new Map(e.frames.map((f) => [photoID(f), f])),
    cameras = cameraMap(e);
  function original(id: string, origin?: number[]): Transform {
    const n = idx.get(id);
    if (n.kind === 'group') return n.groupTransform ?? identity(origin);
    if (n.kind === 'photo') {
      const f = frames.get(id)!;
      return { ...f.camera.extrinsics, scale: f.sceneScale ?? [1, 1, 1] };
    }
    if (n.kind === 'path') {
      const p = paths.get(id)!;
      return p.parent ?? pathOrigin(p);
    }
    const { key, path } = cameras.get(id)!;
    return { ...(path ? pathMapping(path).world(key.pose) : key.pose), scale: [1, 1, 1] };
  }
  for (const { id, transform: target, origin } of changes) {
    const delta = matrix(valid(target)).multiply(matrix(valid(original(id, origin))).invert());
    for (const member of idx.subtree(id)) {
      const node = idx.get(member);
      if (
        member !== id &&
        ((node.kind === 'group' && !node.groupTransform) ||
          (node.kind === 'camera' && cameras.get(member)?.path))
      )
        continue;
      const next = member === id ? target : decompose(delta.clone().multiply(matrix(original(member))));
      const pose = { position: next.position, quaternion: next.quaternion, coordinateSystem: 'rub' };
      if (node.kind === 'group') node.groupTransform = next;
      if (node.kind === 'photo') {
        const f = frames.get(member)!;
        f.camera.extrinsics = pose;
        if (next.scale.some((v) => Math.abs(v - 1) > 1e-10)) f.sceneScale = next.scale;
        else delete f.sceneScale;
      }
      if (node.kind === 'path') paths.get(member)!.parent = next;
      if (node.kind === 'camera') {
        const { key, path } = cameras.get(member)!;
        key.pose = path ? pathMapping(path).local(pose) : pose;
      }
    }
  }
}
export function resetPath(e: Edit, id: string) {
  const path = e.paths.find((p) => pathID(p.id) === id);
  if (!path) throw Error('请选择路径');
  transform(e, [{ id, transform: pathOrigin(path) }]);
}
export function editKeys(e: Edit, data: { poses: Pose[]; keys: string[] }) {
  if (data.poses.length !== data.keys.length) throw Error('相机编号和位姿不匹配');
  const cameras = cameraMap(e);
  const changes = data.keys.flatMap((key, i) => {
    const id = keyID(key),
      owner = cameras.get(id),
      pose = data.poses[i];
    if (!owner) throw Error('相机已删除');
    assertPose(pose);
    const initial = owner.key.pose;
    if (
      initial.position.every((v, j) => Math.abs(v - pose.position[j]) < 1e-10) &&
      initial.quaternion.every((v, j) => Math.abs(v - pose.quaternion[j]) < 1e-10)
    )
      return [];
    return [
      { id, transform: { ...(owner.path ? pathMapping(owner.path).world(pose) : pose), scale: [1, 1, 1] } },
    ];
  });
  if (changes.length) transform(e, changes);
}

export type Clip = { nodes: Item[]; photos: Photo[]; paths: VideoPath[]; key?: VideoKey };
export function copy(e: Edit, ids: string[], duplicate = false): Clip[] {
  const index = new Index(e.tree),
    cameras = cameraMap(e);
  return index.roots(ids).map((id) => {
    const members = new Set(index.subtree(id));
    const nodes = structuredClone(index.rows.filter((n) => members.has(n.id)));
    const root = nodes[0],
      owner = cameras.get(id);
    if (!duplicate) {
      delete root.parent;
      if (owner?.path) {
        root.camera = { ...owner.key, pose: pathMapping(owner.path).world(owner.key.pose) };
        root.fov = owner.path.fov;
      }
    }
    return structuredClone({
      nodes,
      photos: e.frames.filter((f) => members.has(photoID(f))),
      paths: e.paths.filter((p) => members.has(pathID(p.id))).map(geometry),
      key: owner?.key,
    });
  });
}
export function paste(e: Edit, clips: Clip[], duplicate = false) {
  const added: string[] = [],
    index = new Index(e.tree);
  for (const clip of structuredClone(clips)) {
    const root = clip.nodes[0],
      old = root.id,
      parent = root.parent;
    if (parent && index.inherited.has(parent)) throw Error('父项已锁定');
    const ids = new Map(clip.nodes.map((n) => [n.id, uuid()]));
    const next = (id: string) => (ids.has(id) ? id.split(':')[0] + ':' + ids.get(id) : id);
    for (const frame of clip.photos) {
      frame.sceneID = ids.get(photoID(frame));
      e.frames.push(frame);
    }
    for (const p of clip.paths) {
      p.id = ids.get(pathID(p.id))!;
      for (const k of p.keys) k.id = ids.get(keyID(k.id)) ?? uuid();
      e.paths.push(p);
    }
    if (duplicate && root.kind === 'camera' && !root.camera && clip.key) {
      const path = e.paths.find((p) => pathID(p.id) === parent)!;
      path.keys.push({ ...clip.key, id: ids.get(old)! });
    }
    for (const n of clip.nodes) {
      if (n.camera) n.camera.id = ids.get(n.id)!;
      if (n.parent) n.parent = next(n.parent);
      n.id = next(n.id);
    }
    e.tree.nodes.splice(
      duplicate ? e.tree.nodes.findIndex((n) => n.id === old) + 1 : e.tree.nodes.length,
      0,
      ...clip.nodes,
    );
    added.push(root.id);
  }
  relocate(e);
  return added;
}
