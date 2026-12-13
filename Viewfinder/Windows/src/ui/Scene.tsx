import React, { useEffect, useRef, useState } from 'react';
import {
  Camera,
  ChevronDown,
  ChevronRight,
  Eye,
  EyeOff,
  Focus,
  Folder,
  Image,
  Lock,
  MoreHorizontal,
  Orbit,
  Plus,
  Redo2,
  Route,
  Undo2,
  X,
} from 'lucide-react';
import { Euler, Quaternion, Vector3 } from 'three';
import { formats, type Frame, type SessionView, type Desktop } from '../native/contracts';
import type { Item, Drop, Transform } from '../native/sceneTree';
import type { VideoPath } from '../native/videoModel';
import './scene.css';

interface Props {
  view: SessionView;
  writable: boolean;
  api: () => any;
  reload: (pose?: Record<string, unknown>) => void;
  report: (s: string) => void;
  close: () => void;
  hidden: number[];
  progress?: any;
  open?: boolean;
  video?: boolean;
  options: any;
  setOptions: (value: any) => void;
}
type Node = Item & { photo?: number; visible: boolean; protected: boolean; inherited: boolean };
type Path = VideoPath & { pending: boolean; latest?: string };
type State = {
  restored?: 'references' | 'scene' | 'region';
  nodes: Node[];
  frames: Frame[];
  paths: Path[];
  canUndo: boolean;
  canRedo: boolean;
  canPaste: boolean;
  order: number[];
  locks: number[];
  hidden: number[];
  selected: string[];
  solo: string[];
};
type Row = { n: Node; depth: number; last: boolean; children: boolean };
const send = (name: string, detail: any = {}) => window.dispatchEvent(new CustomEvent(name, { detail }));
const short = (id: string) => id.slice(id.indexOf(':') + 1);
const same = (a: any, b: any) => JSON.stringify(a) === JSON.stringify(b);
const message = (e: unknown) =>
  String(e).replace(/^Error: Error invoking remote method '[^']+': (Error: )?/, '');
const frames = (s: State, selected: string[]) =>
  selected.flatMap((id) => {
    const n = s.nodes.find((n) => n.id === id);
    return n?.photo == null ? [] : [n.photo];
  });
function rows(nodes: Node[], collapsed: Set<string>) {
  const displayed: Row[] = [],
    depth = new Map<string, number>(),
    parents = new Set(nodes.map((n) => n.parent));
  for (const n of nodes) {
    if (n.parent && (!depth.has(n.parent) || collapsed.has(n.parent))) continue;
    const d = n.parent ? depth.get(n.parent)! + 1 : 0;
    depth.set(n.id, d);
    const previous = displayed.at(-1);
    if (previous) previous.last = d < previous.depth;
    displayed.push({ n, depth: d, last: true, children: parents.has(n.id) });
  }
  return displayed;
}
function drop(row: Row, x: number, y: number, expanded: boolean): Drop {
  const id = row.n.id;
  if (expanded) return { id, mode: y <= 0.25 ? 'above' : 'child' };
  if (row.last && x < row.depth * 14)
    return y < 0.5 ? { id, mode: 'above' } : { id, mode: 'out', depth: Math.max(0, Math.floor(x / 14)) };
  return { id, mode: y <= 0.25 ? 'above' : y >= 0.75 ? 'below' : 'child' };
}
function Group({
  value,
  apply,
  cancel,
}: {
  value: { transform: Transform; pivot: number[] };
  apply: (t: Transform) => void;
  cancel: () => void;
}) {
  const { transform: t, pivot } = value,
    q = new Quaternion().fromArray(t.quaternion);
  const angles = new Euler().setFromQuaternion(q, 'ZYX');
  const base = [...pivot, ...[angles.x, angles.y, angles.z].map((v) => (v * 180) / Math.PI), ...t.scale];
  const initial = base.map((v) => String(Number(v.toPrecision(9))));
  const [fields, setFields] = useState(initial);
  const values = fields.map((v, i) =>
    v.trim() ? (Number(v) === Number(initial[i]) ? base[i] : Number(v)) : NaN,
  );
  const valid = values.every((v, i) => Number.isFinite(v) && (i < 6 || v > 0));
  function submit() {
    const r = values.slice(3, 6).map((v) => (v * Math.PI) / 180);
    const rotation = values.slice(3, 6).every((v, i) => v === base[3 + i])
      ? q
      : new Quaternion().setFromEuler(new Euler(r[0], r[1], r[2], 'ZYX'));
    const scale = values.slice(6);
    const local = new Vector3()
      .fromArray(pivot)
      .sub(new Vector3().fromArray(t.position))
      .applyQuaternion(q.clone().invert())
      .divide(new Vector3().fromArray(t.scale));
    const position = new Vector3()
      .fromArray(values)
      .sub(local.multiply(new Vector3().fromArray(scale)).applyQuaternion(rotation))
      .toArray();
    apply({ position, scale, quaternion: rotation.toArray() });
  }
  return (
    <div
      className="shade"
      onKeyDown={(e) => {
        if (e.key === 'Escape') {
          e.stopPropagation();
          cancel();
        }
      }}
    >
      <form
        className="sheet scene-numeric"
        onSubmit={(e) => {
          e.preventDefault();
          if (valid) submit();
        }}
      >
        <h3>变换分组</h3>
        <p>位置使用当前轴心的世界坐标</p>
        <div>
          <span />
          {['X', 'Y', 'Z'].map((a) => (
            <b key={a}>{a}</b>
          ))}
          {['位置', '旋转 °', '缩放'].map((label, k) => (
            <React.Fragment key={label}>
              <span>{label}</span>
              {[0, 1, 2].map((axis) => {
                const i = 3 * k + axis;
                return (
                  <input
                    key={i}
                    type="number"
                    step="any"
                    autoFocus={!i}
                    aria-label={label + ' ' + 'XYZ'[axis]}
                    value={fields[i]}
                    onChange={(e) => setFields(fields.map((v, j) => (i === j ? e.target.value : v)))}
                  />
                );
              })}
            </React.Fragment>
          ))}
        </div>
        <footer>
          <button type="button" onClick={cancel}>
            取消
          </button>
          <button className="primary" disabled={!valid}>
            应用
          </button>
        </footer>
      </form>
    </div>
  );
}
export function Scene({
  view,
  writable,
  api,
  reload,
  report,
  close,
  progress,
  open = true,
  video = false,
  options,
  setOptions,
}: Props) {
  const desktop = (window as unknown as Window & { desktop: Desktop }).desktop;
  const [state, setState] = useState<State>(),
    live = useRef<State | undefined>(undefined),
    current = useRef(view.token);
  const [selected, setSelected] = useState<string[]>([]),
    selection = useRef<string[]>([]),
    [hover, setHover] = useState<string>();
  const [collapsed, setCollapsed] = useState(new Set<string>()),
    [focus, setFocus] = useState<string>(),
    [rename, setRename] = useState<string>();
  const [menu, setMenu] = useState<{ id?: string; x: number; y: number }>(),
    [transform, setTransform] = useState<any>();
  const [mark, setMark] = useState<Drop>(),
    drag = useRef<string[]>([]),
    list = useRef<HTMLDivElement>(null);
  const ready = useRef<any>(null),
    fov = useRef(50),
    sync = useRef(''),
    seen = useRef(new Set<string>()),
    [intake, setIntake] = useState<any>();
  const [w, h] = formats[view.format] ?? formats['16:9'];
  const visible = rows(state?.nodes ?? [], collapsed);
  const get = (id?: string) => live.current?.nodes.find((n) => n.id === id);
  function choose(ids: string[], s = live.current, reveal = true) {
    if (!s) return;
    const targets = ids.filter((id) => s.nodes.some((n) => n.id === id)),
      n = s.nodes.find((t) => t.id === targets.at(-1));
    selection.current = targets;
    setSelected(targets);
    setFocus(n?.id);
    const v = api(),
      indices = frames(s, targets);
    sync.current = JSON.stringify(indices);
    v?.selectScenePhotos(indices);
    if (
      n?.kind === 'group' ||
      (targets.length > 1 &&
        (indices.length !== targets.length ||
          targets.some((id) => {
            let p = get(id)?.parent;
            while (p) {
              if (targets.includes(p)) return true;
              p = get(p)?.parent;
            }
            return false;
          })))
    ) {
      v?.selectSceneBranch(targets);
    } else if (n?.kind === 'path' || n?.kind === 'camera') {
      const path = n.camera?.id ?? short(n.kind === 'path' ? n.id : n.parent!);
      v?.selectSceneVideo(path, targets.map(short));
      if (reveal && !n.camera) {
        if (!video && writable)
          void desktop.scene(view.token, 'select', { ids: targets }).catch((e) => report(message(e)));
        const key = n.kind === 'camera' ? short(n.id) : undefined;
        const output = s.paths.find((p) => p.id === path)?.latest;
        if (output) seen.current.add(output);
        send('vf-scene-select', { path, key });
      }
    } else v?.clearSceneVideoSelection();
    send('vf-scene-info', {
      order: s.order,
      hidden: s.hidden,
      locks: s.locks,
      frames: s.frames,
      canUndo: s.canUndo,
      canRedo: s.canRedo,
      selection: indices,
    });
  }
  function pick(id: string, toggle = false, range = false) {
    const current = selection.current,
      order = live.current!.nodes.map((n) => n.id);
    const a = order.indexOf(current.at(-1)!),
      b = order.indexOf(id);
    choose(
      range && a >= 0
        ? [...order.slice(Math.min(a, b), Math.max(a, b) + 1).filter((i) => i !== id), id]
        : toggle
          ? current.includes(id)
            ? current.filter((i) => i !== id)
            : [...current, id]
          : [id],
    );
  }
  function install(s: State, ids: string[], previous?: State) {
    const v = api();
    if (v) {
      ready.current = v;
      const edits = s.frames.flatMap((f, index) => {
        const old = previous?.frames[index];
        if (!old || same(old, f)) return [];
        const { fx, fy } = f.camera.intrinsics;
        return [
          {
            index,
            ...f.camera.extrinsics,
            label: f.label,
            calibration:
              old.depth === f.depth && same(old.camera.intrinsics, f.camera.intrinsics)
                ? undefined
                : { fx, fy, focusDistance: f.focusDistance, bounds: f.bounds },
          },
        ];
      });
      if (edits.length) v.applyFrames(edits);
      v.setSceneHierarchy(
        s.nodes.map((n) => ({
          id: n.id,
          parent: n.parent,
          photo: n.photo,
          group: n.groupTransform,
          visible: n.visible,
          protected: !writable || n.protected,
        })),
      );
      v.setScenePhotoOrder(s.order);
      v.setScenePhotoLocks(writable ? s.locks : s.order);
      v.sceneTreeOpen(open);
      if (!video)
        v.setVideo(
          null,
          w,
          h,
          writable
            ? s.paths
            : s.paths.map((p) => ({ ...p, sceneParentLocked: true, sceneLockedKeys: p.keys.map((k) => k.id) })),
          false,
          open,
        );
    }
    choose(ids, s, false);
  }
  async function run(action: string, data: any = {}) {
    const ids = data.ids ?? selection.current;
    try {
      if (action === 'select') {
        const chosen =
          data.indices
            ?.map((i: number) => live.current?.nodes.find((n) => n.photo === i)?.id)
            .filter(Boolean) ?? ids;
        if (chosen.length === 1) pick(chosen[0], data.toggle, data.range);
        else choose(chosen);
        return;
      }
      if (action === 'rename' && data.name == null) {
        setRename(ids.at(-1));
        return;
      }
      if (action === 'recall') {
        const node = get(ids.at(-1));
        if (!node) return;
        if (node.photo != null) {
          api()?.recall(node.photo);
          return;
        }
        const p = live.current?.paths.find((p) => p.id === (node.camera?.id ?? short(node.parent ?? node.id)));
        const key = p?.keys.find((k) => k.id === short(node.id));
        if (p && key) {
          const fy = h / 2 / Math.tan((p.fov * Math.PI) / 360);
          api()?.videoRecall(
            { intrinsics: { width: w, height: h, fx: fy, fy, cx: w / 2, cy: h / 2 }, extrinsics: key.pose },
            p,
          );
        }
        return;
      }
      if (['camera', 'path', 'orbit'].includes(action)) {
        data = { ...data, pose: api().renderCamera(w, h).extrinsics, fov: fov.current };
      }
      const s: State = await desktop.scene(view.token, action, { ...data, ids });
      if (current.current !== view.token) return;
      const old = live.current;
      if (old && s.restored === 'region') {
        const updated = { ...old, canUndo: s.canUndo, canRedo: s.canRedo };
        live.current = updated;
        setState(updated);
        send('vf-scene-info', { ...updated, selection: frames(updated, selection.current) });
        send('vf-scene-changed');
        return;
      }
      if (old && (s.restored === 'references' || s.frames.length !== old.frames.length)) {
        const pose = api()?.getState();
        if (pose) {
          const oldID = old.nodes.find((n) => n.photo === pose.frameIndex)?.id;
          pose.frameIndex = s.nodes.find((n) => n.id === oldID)?.photo ?? -1;
          pose.selectedFrames = frames(s, s.restored === 'references' ? selection.current : s.selected);
        }
        reload(pose);
        return;
      }
      live.current = s;
      setState(s);
      let next = action === 'list' || action === 'copy' ? selection.current : s.selected;
      if (!old) {
        const initial = api()?.getState()?.selectedFrames ?? view.cameraState?.selectedFrames;
        next = s.selected.length
          ? s.selected
          : Array.isArray(initial)
            ? initial.flatMap((i: number) => s.nodes.filter((n) => n.photo === i).map((n) => n.id))
            : [];
        for (const path of s.paths) if (path.latest) seen.current.add(path.latest);
      }
      if (data.path) next = [data.key ? 'camera:' + data.key : 'path:' + data.path];
      if (action === 'group') {
        setRename(next[0]);
        setCollapsed((set) => {
          const result = new Set(set);
          result.delete(get(next[0])?.parent ?? '');
          return result;
        });
      }
      if (action !== 'copy') install(s, next, old);
      if (action !== 'list' && action !== 'copy') {
        send('vf-scene-changed');
        if (['path', 'orbit'].includes(action)) send('vf-scene-select', { path: short(next[0]) });
      }
    } catch (error) {
      report(message(error));
      if (['transform', 'frames', 'keys'].includes(action) && live.current) {
        const s = live.current;
        api()?.applyFrames(
          s.frames.map((f, index) => ({
            index,
            ...f.camera.extrinsics,
            calibration: { ...f.camera.intrinsics, focusDistance: f.focusDistance, bounds: f.bounds },
          })),
        );
        install(s, selection.current);
      }
    }
  }
  useEffect(() => {
    current.current = view.token;
    live.current = undefined;
    ready.current = null;
    selection.current = [];
    sync.current = '';
    setState(undefined);
    setSelected([]);
    setMenu(undefined);
    setRename(undefined);
    setTransform(undefined);
    void run('list');
    return () => {
      current.current = '';
    };
  }, [view.token]);
  useEffect(() => {
    const s = live.current;
    if (s) install(s, selection.current);
  }, [video, writable]);
  useEffect(() => {
    api()?.sceneTreeOpen(open);
    setMenu(undefined);
  }, [open]);
  useEffect(() => {
    const active = list.current?.querySelector('[data-focus=true]');
    active?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
  }, [focus, open, rename]);

  useEffect(() => {
    const render = (event: any) => {
      if (event.detail?.id === view.id && event.detail.targets) setIntake(event.detail.append);
    };
    const command = (event: any) => {
      const { action, ...args } = event.detail;
      void run(action, args);
    };
    const changed = (event: any) => {
      void run('list', event.detail ?? {});
    };
    const viewport = (event: any) => {
      const d = event.detail,
        s = live.current,
        v = api();
      if (!s || !v) return;
      if (d.focal != null) {
        fov.current = d.fov;
        if (v !== ready.current) {
          queueMicrotask(() => {
            if (api() === v)
              install(
                s,
                selection.current.length
                  ? selection.current
                  : s.nodes
                      .filter((n) => n.photo != null && d.selectedFrames.includes(n.photo))
                      .map((n) => n.id),
              );
          });
          return;
        }
        if (d.renderTargetID && selection.current.length) choose([]);
        else if (d.selectedFrames && JSON.stringify(d.selectedFrames) !== sync.current) {
          const ids = d.selectedFrames.flatMap((i: number) =>
            s.nodes.filter((n) => n.photo === i).map((n) => n.id),
          );
          choose(ids, s, false);
        }
      }
      if (d.clearSceneSelection || d.escape) choose([]);
      if (d.hideMenu) setMenu(undefined);
      if ('scenePhotoHover' in d)
        setHover(s.nodes.find((n) => n.photo != null && n.photo === d.scenePhotoHover)?.id);
      if (d.scenePhotoPick) {
        const { index, toggle, range } = d.scenePhotoPick,
          n = s.nodes.find((n) => n.photo === index);
        if (n) pick(n.id, toggle, range);
      }
      if (d.frameEdits) void run('frames', { changes: d.frameEdits });
      if (d.sceneEdits) void run('transform', { changes: d.sceneEdits });
      const eventVideo = d.video;
      if (!eventVideo?.action) return;
      const { action, path, keys, index } = eventVideo;
      const id = get('path:' + path) ? 'path:' + path : 'camera:' + path;
      if (action === 'hover') setHover(keys?.length ? 'camera:' + keys[0] : index === 0 ? id : undefined);
      if (action === 'treeSelection') choose(keys?.length ? keys.map((k: string) => 'camera:' + k) : [id]);
      if (action === 'select' && get('path:' + path) && !video && writable)
        void desktop.scene(view.token, 'select', { ids: [id] }).catch((e) => report(message(e)));
      if (action === 'parent') void run('transform', { changes: [{ id, transform: eventVideo.transform }] });
      if (action === 'edit') void run('keys', { keys, poses: eventVideo.poses });
    };
    const key = (e: KeyboardEvent) => {
      if (
        e.defaultPrevented ||
        e.isComposing ||
        (e.target as Element)?.closest?.('input,textarea,select,[contenteditable]') ||
        document.querySelector('.shade,[role=dialog]')
      )
        return;
      if (e.key === 'Escape') {
        setMenu(undefined);
        setMark(undefined);
        drag.current = [];
        return;
      }
      if (
        list.current?.contains(document.activeElement) &&
        focus &&
        ['ArrowDown', 'ArrowUp', 'ArrowLeft', 'ArrowRight', 'Enter', ' '].includes(e.key)
      ) {
        e.preventDefault();
        e.stopPropagation();
        const i = visible.findIndex((r) => r.n.id === focus),
          r = visible[i];
        if (!r) return;
        if (e.key === 'Enter' || e.key === ' ') pick(focus, e.ctrlKey || e.metaKey, e.shiftKey);
        else if (e.key === 'ArrowLeft') {
          if (r.children && !collapsed.has(focus)) fold(focus);
          else if (r.n.parent) setFocus(r.n.parent);
        } else if (e.key === 'ArrowRight') {
          if (r.children) {
            if (collapsed.has(focus)) fold(focus);
            else setFocus(visible[i + 1]?.n.id);
          }
        } else setFocus(visible[i + (e.key === 'ArrowUp' ? -1 : 1)]?.n.id ?? focus);
        return;
      }
      const action =
        e.ctrlKey || e.metaKey
          ? (
              {
                KeyZ: e.shiftKey ? 'redo' : 'undo',
                KeyY: 'redo',
                KeyD: 'duplicate',
                KeyV: 'paste',
                KeyC: 'copy',
                KeyG: 'group',
              } as Record<string, string>
            )[e.code]
          : e.altKey
            ? e.code === 'KeyF'
              ? 'recall'
              : e.code === 'KeyR'
                ? 'rename'
                : null
            : (
                { KeyH: 'toggle', Delete: 'delete', Backspace: 'delete', F2: 'rename' } as Record<
                  string,
                  string
                >
              )[e.code];
      if (!action || (!writable && !['copy', 'recall'].includes(action))) return;
      if ((action === 'undo' && !live.current?.canUndo) || (action === 'redo' && !live.current?.canRedo))
        return;
      if (!selection.current.length && !['undo', 'redo', 'paste', 'group'].includes(action)) return;
      if (action === 'paste' && !live.current?.canPaste) return;
      e.preventDefault();
      e.stopImmediatePropagation();
      if (!e.repeat) void run(action);
    };
    const frameWindow = document.querySelector<HTMLIFrameElement>('iframe[title="取景器"]')?.contentWindow;
    const frameKey = (e: KeyboardEvent) => {
      if (
        !e.ctrlKey &&
        !e.metaKey &&
        !e.altKey &&
        !e.shiftKey &&
        ['Delete', 'Backspace', 'KeyH', 'F2'].includes(e.code) &&
        (video || selection.current.some((id) => !id.startsWith('photo:')))
      )
        key(e);
    };
    frameWindow?.addEventListener('keydown', frameKey, true);
    const dismiss = (e: PointerEvent) => {
      if (!(e.target as Element).closest('.scene-menu')) setMenu(undefined);
    };
    const stack = (event: Event) => {
      const current = live.current;
      if (!current) return;
      const { undo, redo } = (event as CustomEvent).detail;
      const next = { ...current, canUndo: undo, canRedo: redo };
      live.current = next;
      setState(next);
      send('vf-scene-info', { ...next, selection: frames(next, selection.current) });
    };
    window.addEventListener('vf-scene-stack', stack);
    window.addEventListener('vf-scene-command', command);
    window.addEventListener('vf-video-changed', changed);
    window.addEventListener('vf-render-progress', render);
    window.addEventListener('vf-viewport', viewport);
    window.addEventListener('keydown', key, true);
    window.addEventListener('pointerdown', dismiss, true);
    return () => {
      frameWindow?.removeEventListener('keydown', frameKey, true);
      window.removeEventListener('vf-scene-stack', stack);
      window.removeEventListener('vf-scene-command', command);
      window.removeEventListener('vf-video-changed', changed);
      window.removeEventListener('vf-render-progress', render);
      window.removeEventListener('vf-viewport', viewport);
      window.removeEventListener('keydown', key, true);
      window.removeEventListener('pointerdown', dismiss, true);
    };
  });
  useEffect(() => {
    let valid = true;
    desktop
      .renderBatch(view.token, 'status')
      .then((r) => {
        if (valid) setIntake(r.append);
      })
      .catch(() => {});
    return () => {
      valid = false;
    };
  }, [view.token]);
  function fold(id: string) {
    setCollapsed((prev) => {
      const next = new Set(prev);
      if (!next.delete(id)) next.add(id);
      return next;
    });
  }
  function showMenu(e: React.MouseEvent, id?: string) {
    e.preventDefault();
    e.stopPropagation();
    if (id && !selected.includes(id)) pick(id);
    setMenu({
      id,
      x: Math.max(4, Math.min(innerWidth - 188, e.clientX)),
      y: Math.max(4, Math.min(innerHeight - (id ? 406 : 218), e.clientY)),
    });
  }
  function target(e: React.DragEvent) {
    const el = (e.target as Element).closest<HTMLElement>('[data-row]');
    if (!el) return { mode: 'root' } as Drop;
    const row = visible[Number(el.dataset.row)],
      box = el.getBoundingClientRect();
    return drop(
      row,
      e.clientX - box.left,
      (e.clientY - box.top) / box.height,
      row.children && !collapsed.has(row.n.id),
    );
  }
  if (!open) return null;
  const context = get(menu?.id);
  const ids = context && selected.includes(context.id) ? selected : context ? [context.id] : selected;
  const command = (label: string, action: string, disabled = false, args: any = {}) => (
    <button
      disabled={disabled || (!writable && action !== 'copy' && action !== 'recall')}
      onClick={() => {
        setMenu(undefined);
        if (action === 'numeric') {
          const result = api()?.sceneGroupPivot(context?.id, options.centerPivot);
          if (result) setTransform({ id: context!.id, ...result });
          else report('视口尚未就绪');
        } else void run(action, { ids, ...args });
      }}
    >
      {label}
    </button>
  );
  const intakeTask =
    intake ?? progress?.append ?? (progress?.kind === 'pose' && !progress.finished ? progress : undefined);
  return (
    <div className="scene-panel" data-scene-tree="">
      <div className="scene-top">
        <strong>场景</strong>
        <button title="撤销" disabled={!writable || !state?.canUndo} onClick={() => run('undo')}>
          <Undo2 />
        </button>
        <button title="重做" disabled={!writable || !state?.canRedo} onClick={() => run('redo')}>
          <Redo2 />
        </button>
        <span className="spacer" />
        {!!state?.solo.length && (
          <button className="scene-solo" disabled={!writable} onClick={() => run('solo', { ids: [] })}>
            退出 Solo
          </button>
        )}
        <button title="添加场景对象" aria-label="添加场景对象" onClick={(e) => showMenu(e)}>
          <Plus />
        </button>
        <button title="关闭场景" onClick={close}>
          <X />
        </button>
      </div>
      <div className="scene-axes">
        <button
          title="切换变换空间"
          onClick={() => setOptions({ ...options, objectSpace: !options.objectSpace })}
        >
          {options.objectSpace ? '局部' : '全局'} <ChevronDown />
        </button>
        <button title="切换轴心" onClick={() => setOptions({ ...options, centerPivot: !options.centerPivot })}>
          {options.centerPivot ? 'Center · 中心' : 'Origin · 原点'} <ChevronDown />
        </button>
      </div>
      <div
        className="scene-list"
        role="tree"
        aria-label="场景层级"
        aria-multiselectable="true"
        tabIndex={0}
        ref={list}
        data-root={mark?.mode === 'root'}
        onDragOver={(e) => {
          if (!drag.current.length) return;
          e.preventDefault();
          e.dataTransfer.dropEffect = 'move';
          const box = e.currentTarget.getBoundingClientRect();
          if (e.clientY < box.top + 28) e.currentTarget.scrollBy(0, -16);
          if (e.clientY > box.bottom - 28) e.currentTarget.scrollBy(0, 16);
          setMark(target(e));
        }}
        onDrop={(e) => {
          if (!drag.current.length) return;
          e.preventDefault();
          const d = target(e);
          void run('move', { ids: drag.current, drop: d });
          setMark(undefined);
          drag.current = [];
        }}
        onDragEnd={() => {
          setMark(undefined);
          drag.current = [];
        }}
        onMouseLeave={() => api()?.highlightSceneHover(null, null)}
      >
        {intakeTask && (
          <div className="scene-intake">
            <Image />
            <span>{intakeTask.failure || intakeTask.error || intakeTask.phase || '照片估深'}</span>
            <button
              disabled={!writable}
              title="移除"
              onClick={() =>
                void (
                  intake
                    ? desktop.renderBatch(view.token, 'cancel', { kind: 'append', id: intake.id })
                    : desktop.task(view.token, 'cancel')
                ).catch((error) => report(message(error)))
              }
            >
              <X />
            </button>
          </div>
        )}
        {visible.map(({ n, depth, children }, i) => {
          const path = n.kind === 'path' ? state?.paths.find((p) => p.id === short(n.id)) : undefined;
          const Icon =
            n.kind === 'group'
              ? Folder
              : n.kind === 'photo'
                ? Image
                : n.kind === 'camera'
                  ? Camera
                  : path?.radius != null
                    ? Orbit
                    : Route;
          const active = selected.includes(n.id);
          return (
            <div
              role="treeitem"
              aria-level={depth + 1}
              aria-selected={active}
              aria-expanded={children ? !collapsed.has(n.id) : undefined}
              key={n.id}
              data-row={i}
              data-id={n.id}
              data-focus={focus === n.id}
              data-hover={hover === n.id}
              data-dim={!n.visible}
              data-drop={mark?.id === n.id ? mark.mode : undefined}
              style={{ paddingLeft: depth * 14 }}
              onContextMenu={(e) => showMenu(e, n.id)}
              onMouseEnter={() =>
                api()?.highlightSceneHover(
                  n.photo ?? null,
                  ['path', 'camera'].includes(n.kind) ? short(n.id) : null,
                )
              }
              draggable={writable && rename !== n.id && !n.protected}
              onDragStart={(e) => {
                drag.current = active ? selected : [n.id];
                if (!active) choose(drag.current);
                e.dataTransfer.setData('application/x-filmscene-node', n.id);
                e.dataTransfer.effectAllowed = 'move';
              }}
            >
              <button
                disabled={!children}
                title={collapsed.has(n.id) ? '展开' : '折叠'}
                onClick={() => fold(n.id)}
              >
                {children && (collapsed.has(n.id) ? <ChevronRight /> : <ChevronDown />)}
              </button>
              <Icon />
              {rename === n.id ? (
                <input
                  autoFocus
                  aria-label="重命名"
                  defaultValue={n.name}
                  onFocus={(e) => e.target.select()}
                  onKeyDown={(e) => {
                    if (e.key === 'Escape') {
                      e.stopPropagation();
                      e.currentTarget.value = '';
                      setRename(undefined);
                    }
                    if (e.key === 'Enter' && !e.nativeEvent.isComposing) e.currentTarget.blur();
                  }}
                  onBlur={(e) => {
                    const name = e.currentTarget.value.trim();
                    setRename(undefined);
                    if (name && name !== n.name) void run('rename', { ids: [n.id], name });
                  }}
                />
              ) : (
                <button
                  className="scene-name"
                  title={n.name}
                  onClick={(e) => {
                    pick(n.id, e.ctrlKey || e.metaKey, e.shiftKey);
                    list.current?.focus({ preventScroll: true });
                  }}
                  onDoubleClick={() => {
                    if (n.kind === 'photo' || n.kind === 'camera') void run('recall', { ids: [n.id] });
                    else if (writable && !n.protected) setRename(n.id);
                  }}
                >
                  <span>{n.name}</span>
                </button>
              )}
              {path?.pending ? (
                <small>生成中</small>
              ) : path?.latest && !seen.current.has(path.latest) ? (
                <small>新成片</small>
              ) : null}
              {n.inherited && (
                <button
                  disabled={!n.locked || !writable}
                  title={n.locked ? '解锁' : '父级锁定'}
                  onClick={() => run('lock', { ids: [n.id] })}
                >
                  <Lock />
                </button>
              )}
              {(n.photo != null || n.kind === 'camera') && (
                <button
                  title="回到机位"
                  className="scene-secondary"
                  onClick={() => {
                    pick(n.id);
                    void run('recall', { ids: [n.id] });
                  }}
                >
                  <Focus />
                </button>
              )}
              <button
                title={n.visible ? '隐藏' : '显示'}
                disabled={!writable}
                onClick={() => run('toggle', { ids: active ? selected : [n.id] })}
              >
                {n.visible ? <Eye /> : <EyeOff />}
              </button>
              <button title="更多操作" className="scene-secondary" onClick={(e) => showMenu(e, n.id)}>
                <MoreHorizontal />
              </button>
            </div>
          );
        })}
        {!visible.length && !intakeTask && <p>点 ＋ 添加场景对象</p>}
      </div>
      {menu && (
        <div className="scene-menu" style={{ left: menu.x, top: menu.y }}>
          {context ? (
            <>
              {command('重命名', 'rename', context.protected)}
              {(context.kind === 'photo' || context.kind === 'camera') && command('回到机位', 'recall')}
              {command(
                context.visible
                  ? context.kind === 'photo'
                    ? '停用'
                    : '隐藏'
                  : context.kind === 'photo'
                    ? '启用'
                    : '显示',
                'toggle',
              )}
              {command(state?.solo.includes(context.id) ? '退出 Solo' : 'Solo', 'solo')}
              {command(context.locked ? '解锁' : '锁定', 'lock', context.inherited && !context.locked)}
              <hr />
              {command('复制', 'copy')}
              {command('创建副本', 'duplicate')}
              {context.kind === 'path' &&
                command('重置路径变换', 'reset', context.protected, { ids: [context.id] })}
              {context.kind === 'group' && (
                <>
                  {command('变换分组…', 'numeric', context.protected)}
                  {command('解散分组', 'ungroup', context.protected, { ids: [context.id] })}
                </>
              )}
              {context.parent && command('移到根级', 'move', context.protected, { drop: { mode: 'root' } })}
              <hr />
              {command('删除', 'delete', context.protected)}
            </>
          ) : (
            <>
              {command('新建分组', 'group')}
              {command('新建相机', 'camera')}
              {command('新建相机路径', 'path')}
              {command('新建环绕', 'orbit')}
              <hr />
              {command('粘贴', 'paste', !state?.canPaste)}
              {!!state?.solo.length && command('退出 Solo', 'solo', false, { ids: [] })}
            </>
          )}
        </div>
      )}
      {transform && (
        <Group
          value={transform}
          cancel={() => setTransform(undefined)}
          apply={(t) => {
            setTransform(undefined);
            void run('transform', {
              changes: [{ id: transform.id, origin: transform.transform.position, transform: t }],
            });
          }}
        />
      )}
    </div>
  );
}
