import { SeedInput } from './SeedInput';
import React, { useEffect, useRef, useState, useLayoutEffect } from 'react';
import { createPortal } from 'react-dom';
import {
  Axis3D,
  ChevronDown,
  CirclePlus,
  Download,
  FileInput,
  Maximize2,
  Minimize2,
  Pause,
  Play,
  Repeat,
  Settings2,
  StepBack,
  StepForward,
  X,
} from 'lucide-react';
import { formats, type Camera, type SessionView, type Desktop } from '../native/contracts';
import {
  issue,
  limit,
  modes,
  price,
  visible,
  type Mode,
  type VideoState,
  type VideoOptions,
  type PathView,
} from '../native/videoModel';
import './video.css';
declare global {
  interface Window {
    desktop: Desktop;
  }
}
interface Props {
  view: SessionView;
  writable: boolean;
  api: () => any;
  reload: () => void;
  report: (s: string) => void;
  close: () => void;
  hidden: number[];
  progress?: any;
}
const dispatch = (type: string, detail: any = {}) => window.dispatchEvent(new CustomEvent(type, { detail }));
const geometry = ({ takes, selected, ...path }: PathView) => path;
const clamp = (x: number, a: number, b: number) => Math.max(a, Math.min(x, b));
const stage = () => document.querySelector<HTMLElement>('.stage');
const iframe = () => stage()?.querySelector('iframe');
const marks = new Map<string, { take: string; index: number; full: boolean; follow: boolean }>();

function Field({
  title,
  value,
  min,
  max,
  submit,
  disabled,
  digits = 3,
  step = 1,
}: {
  title: string;
  value: number;
  min: number;
  max: number;
  submit: (x: number) => void;
  disabled: boolean;
  digits?: number;
  step?: number;
}) {
  const [draft, setDraft] = useState<string>(),
    drag = useRef<{ x: number; value: number; result: number } | null>(null);
  const commit = (n: number) => {
    setDraft(undefined);
    if (Number.isFinite(n) && n !== value) submit(clamp(n, min, max));
  };
  const round = (x: number) => Number(clamp(x, min, max).toFixed(digits));
  return (
    <div className="vf-number" aria-disabled={disabled}>
      <span
        title="横拖调整，Shift 快调，Alt 微调"
        onPointerDown={(e) => {
          if (disabled || e.button !== 0) return;
          e.currentTarget.setPointerCapture(e.pointerId);
          drag.current = { x: e.clientX, value, result: value };
        }}
        onPointerMove={(e) => {
          const d = drag.current;
          if (!d) return;
          d.result = round(d.value + (e.clientX - d.x) * step * (e.shiftKey ? 1 : e.altKey ? 0.01 : 0.1));
          setDraft(String(d.result));
        }}
        onPointerCancel={() => {
          drag.current = null;
          setDraft(undefined);
        }}
        onPointerUp={() => {
          const d = drag.current;
          drag.current = null;
          if (d) commit(d.result);
        }}
      >
        {title}
      </span>
      <input
        aria-label={title}
        type="number"
        min={min}
        max={max}
        step="any"
        value={draft ?? Number(value.toFixed(digits))}
        disabled={disabled}
        onChange={(e) => setDraft(e.target.value)}
        onBlur={() => {
          if (draft) commit(round(Number(draft)));
          else setDraft(undefined);
        }}
        onKeyDown={(e) => {
          if (e.key === 'Enter') e.currentTarget.blur();
          if (e.key === 'Escape') {
            setDraft(undefined);
            e.stopPropagation();
          }
        }}
      />
    </div>
  );
}

function Thumbnail({ token, id }: { token: string; id: string }) {
  const [src, setSrc] = useState<string>();
  useEffect(() => {
    let live = true;
    window.desktop
      .video(token, 'frame', { id, index: 0 })
      .then((s) => {
        if (live) setSrc(s);
      })
      .catch(() => {});
    return () => {
      live = false;
    };
  }, [id, token]);
  return src ? <img src={src} alt="" /> : null;
}

export function Video({ view, writable, api, reload, report, hidden, progress }: Props) {
  const [state, setState] = useState<VideoState>(),
    [selected, setSelected] = useState<string>(),
    [result, setResult] = useState<string>();
  const [index, setIndex] = useState(0),
    [playing, setPlaying] = useState(false),
    [gate, setGate] = useState<number[]>(),
    [follow, setFollow] = useState(true),
    [full, setFull] = useState(false);
  const [picture, setPicture] = useState<{ src: string; id: string; index: number }>(),
    [loadError, setLoadError] = useState(false),
    [retry, setRetry] = useState(0);
  const [cameras, setCameras] = useState<{ id: string; frames: Camera[] }>(),
    [ready, setReady] = useState(!!api()),
    [settings, setSettings] = useState(false),
    [exportsOpen, setExportsOpen] = useState(false),
    [exporting, setExporting] = useState('');
  const [status, setStatus] = useState<any>(progress),
    [remaining, setRemaining] = useState(0),
    [busy, setBusy] = useState(false);
  const paths = state?.paths.filter((x) => !x.sceneSingle) ?? [],
    p = paths.find((x) => x.id === selected) ?? paths[0],
    t = p?.takes.find((x) => x.done && x.id === result);
  const pending = p?.takes.find((x) => !x.done && !x.terminal);
  const [width, height] = formats[view.format] ?? formats['16:9'],
    inputs = view.frames.length - new Set(hidden).size;
  const count = t?.count ?? p?.count ?? 0,
    fps = t?.fps ?? p?.fps ?? 30,
    canPlay = !!t || (!!p && !p.hidden && visible(p) > 0);
  const call = (action: string, data?: any) => window.desktop.video(view.token, action, data);
  const fail = (e: unknown) => report(e instanceof Error ? e.message : String(e));
  const bookmark = marks.get(view.id),
    restore = useRef(bookmark);
  const choice = useRef<{ path: string; key?: string } | undefined>(undefined),
    deadline = useRef(0);
  const cancelConfirm = () => {
    deadline.current = 0;
    setRemaining(0);
  };
  const revision = useRef(0);
  const stop = () => {
    api()?.releaseVideo();
    setPlaying(false);
    setGate(undefined);
    setIndex(0);
    setFull(false);
    setExportsOpen(false);
    cancelConfirm();
  };
  function load(
    action = 'state',
    data?: any,
    mode: 'initial' | 'path' | 'show' | 'refresh' | 'scene' = 'refresh',
  ) {
    const rev = ++revision.current;
    return call(action, data)
      .then((next: VideoState) => {
        if (rev !== revision.current) return;
        const all = next.paths.filter((x) => !x.sceneSingle);
        const id =
          mode === 'path' || mode === 'initial' || mode === 'scene' || mode === 'show'
            ? next.selection
            : selected;
        const active = all.find((x) => x.id === id) ?? all[0];
        if (mode === 'initial' || mode === 'path' || mode === 'show' || mode === 'scene') {
          stop();
          if (mode === 'initial' && restore.current && restore.current.take === active?.selected) {
            setIndex(restore.current.index);
            setFull(restore.current.full);
            setFollow(restore.current.follow);
          }
          setSelected(active?.id);
          setResult(mode === 'show' || mode === 'initial' ? active?.selected : undefined);
        }
        if (mode === 'path' && active)
          choice.current = {
            path: active.id,
            key: data?.param === 'key' ? active.keys.at(-1)?.id : undefined,
          };
        setState(next);
      })
      .catch(fail);
  }
  function select(id: string, take?: string, fromTree = false, key?: string) {
    if (take && take === t?.id) {
      seek(0);
      return;
    }
    stop();
    setSelected(id);
    setResult(take);
    setSettings(false);
    if (!fromTree && (id !== p?.id || !take)) choice.current = { path: id, key };
    if (writable) void load('select', { id, take });
    if (id === p?.id && !take && !fromTree) {
      api()?.selectVideoPath(id);
      dispatch('vf-video-changed', { path: id });
      choice.current = undefined;
    }
  }
  function edit(param: string, value: any) {
    if (p) void load('edit', { id: p.id, param, value }, 'path');
  }
  function option(change: Partial<VideoOptions>) {
    void load('options', change);
  }
  function capture(command: string) {
    if (!writable) return;
    if (command === 'import') {
      void importPath();
      return;
    }
    try {
      const v = api();
      if (!v) throw Error('请等待取景框就绪。');
      const camera: Camera = v.renderCamera(width, height),
        root = camera.extrinsics;
      if (command === 'key') {
        if (!p || p.recorded || p.radius != null || t) return;
        edit('key', p.parent ? v.localVideoPose(geometry(p), root) : root);
      } else {
        const fov = clamp((360 * Math.atan(height / (2 * camera.intrinsics.fy))) / Math.PI, 25, 90);
        void load('create', { root, fov, orbit: command === 'orbit', first: command === 'path' }, 'path');
      }
    } catch (e) {
      fail(e);
    }
  }
  async function importPath(file?: File | { name: string; bytes: Uint8Array }) {
    try {
      if (!writable) throw Error('请先另存工作副本。');
      const item = file ?? (await call('pick'));
      if (!item) return;
      const bytes: Uint8Array =
        item.bytes instanceof Uint8Array ? item.bytes : new Uint8Array(await item.arrayBuffer());
      const name = item.name.replace(/\.(fbx|json)$/i, '');
      if (/\.fbx$/i.test(item.name)) {
        const v = api();
        if (!v) throw Error('请等待取景框就绪。');
        const base64 = await new Promise<string>((resolve, reject) => {
          const reader = new FileReader();
          reader.onload = () => resolve(String(reader.result).split(',')[1]);
          reader.onerror = () => reject(reader.error);
          reader.readAsDataURL(new Blob([Uint8Array.from(bytes)]));
        });
        const clip = JSON.parse(await v.importFBX(base64));
        await load('create', { name, clip }, 'path');
      } else await load('create', { name, recording: JSON.parse(new TextDecoder().decode(bytes)) }, 'path');
    } catch (e) {
      fail(e);
    }
  }
  const output = t && cameras?.id === t.id ? cameras.frames : undefined;
  function seek(frame: number | null, play = false, tracking = follow) {
    if (!canPlay || (t && !output)) return;
    api()?.videoFrame(frame, play, fps, output ?? null, !t || tracking);
  }
  function step(by: number) {
    seek((index + count + by) % count);
  }
  function submit() {
    if (!p || !state || !deadline.current || busy || !writable) return;
    cancelConfirm();
    setBusy(true);
    try {
      const cameras = api().videoCameras(geometry(p), width, height);
      void load('start', {
        id: p.id,
        cameras,
        revision: state.revision,
        hidden,
        price: price(p.count, state.options.returnDepth),
      }).finally(() => setBusy(false));
    } catch (e) {
      setBusy(false);
      fail(e);
    }
  }
  function start() {
    if (deadline.current) {
      submit();
      return;
    }
    deadline.current = performance.now() + 5000;
    setRemaining(5);
  }
  const tick = React.useEffectEvent(() => {
    if (deadline.current) {
      const n = deadline.current - performance.now();
      if (n <= 0) submit();
      else setRemaining(Math.ceil(n / 1000));
    }
  });
  useEffect(() => {
    const timer = window.setInterval(tick, 100);
    return () => clearInterval(timer);
  }, []);
  useLayoutEffect(() => {
    cancelConfirm();
  }, [selected, state?.revision, hidden.join(','), writable, t?.id]);
  useEffect(() => {
    void load('state', {}, 'initial');
    return () => {
      revision.current++;
      api()?.setVideo(null, width, height, [], false, !!document.querySelector('[data-scene-tree]'));
    };
  }, [view.token]);
  const geometryKey = React.useMemo(() => JSON.stringify(state?.paths.map(geometry)), [state]);
  useEffect(() => {
    const v = api();
    if (!v || !state) return;
    const projected = (path: PathView) =>
      writable
        ? geometry(path)
        : { ...geometry(path), sceneParentLocked: true, sceneLockedKeys: path.keys.map((k) => k.id) };
    const others = state.paths.filter((x) => x.id !== p?.id).map(projected);
    v.setVideo(
      p ? projected(p) : null,
      width,
      height,
      others,
      true,
      !!document.querySelector('[data-scene-tree]'),
    );
    const chosen = choice.current;
    if (chosen && chosen.path === p?.id) {
      if (chosen.key) v.selectSceneVideo(chosen.path, [chosen.key]);
      else v.selectVideoPath(chosen.path);
    }
    choice.current = undefined;
    dispatch('vf-video-changed', chosen);
  }, [geometryKey, p?.id, ready, writable]);
  useEffect(() => {
    if (!t) {
      setPicture(undefined);
      setCameras(undefined);
      return;
    }
    let live = true;
    call('cameras', { id: t.id })
      .then((frames) => {
        if (live) setCameras({ id: t.id, frames });
      })
      .catch(fail);
    return () => {
      live = false;
    };
  }, [t?.id]);
  useEffect(() => {
    if (t && output && ready) {
      seek(Math.min(count - 1, index), playing);
      restore.current = undefined;
      marks.delete(view.id);
    }
  }, [output, t?.fps, ready]);
  const desired = useRef(index);
  useLayoutEffect(() => {
    desired.current = index;
  }, [index]);
  const drawing = useRef<(() => void) | undefined>(undefined);
  useEffect(() => {
    if (!t) return;
    let live = true,
      busy = false;
    const draw = async () => {
      if (busy || !live) return;
      busy = true;
      const i = desired.current;
      try {
        const src = await call('frame', { id: t.id, index: i });
        const image = new Image();
        image.src = src;
        await image.decode();
        if (live) {
          setPicture({ src, index: i, id: t.id });
          setLoadError(false);
        }
      } catch {
        if (live) setLoadError(true);
      } finally {
        busy = false;
        if (live && i !== desired.current) void draw();
      }
    };
    drawing.current = draw;
    void draw();
    return () => {
      live = false;
      drawing.current = undefined;
    };
  }, [t?.id, retry]);
  useEffect(() => {
    drawing.current?.();
  }, [index]);
  const onViewport = React.useEffectEvent((e: any) => {
    const d = e.detail;
    if (!ready && typeof d.focal === 'number') setReady(true);
    const m = d.video;
    if (!m) return;
    if (m.stopped) {
      setPlaying(false);
      setGate(undefined);
      return;
    }
    if (Number.isInteger(m.index)) {
      setIndex(m.index);
      setPlaying(m.playing);
      setGate(m.gate);
    }
  });
  const onProgress = React.useEffectEvent((event: any) => {
    const m = event.detail;
    setStatus(m);
    if (m.running === false) {
      const auto = m.done && p?.takes.some((x) => x.id === m.id);
      void load('state', {}, auto ? 'show' : 'refresh');
    }
  });
  const onCommand = React.useEffectEvent((e: any) => capture(e.detail));
  const onImport = React.useEffectEvent((e: any) => {
    void importPath(e.detail);
  });
  const onScene = React.useEffectEvent(() => {
    void load('state', {}, 'scene');
  });
  const onSelection = React.useEffectEvent((e: any) => {
    if (paths.some((x) => x.id === e.detail.path)) select(e.detail.path, undefined, true, e.detail.key);
  });
  const keyboard = React.useEffectEvent((e: KeyboardEvent) => {
    if (
      e.isComposing ||
      e.altKey ||
      e.ctrlKey ||
      e.metaKey ||
      e.shiftKey ||
      (e.target as Element)?.closest?.('textarea,input,select,[contenteditable]') ||
      document.querySelector('.shade,.vf-replace,[role=dialog]')
    )
      return;
    if (e.code === 'KeyC' && p && p.radius == null && !p.recorded && !t) {
      if (!e.repeat) capture('key');
    } else if (e.code === 'KeyF' && t) {
      if (!e.repeat) setFull(!full);
    } else if (e.code === 'Escape' && (full || remaining)) {
      setFull(false);
      cancelConfirm();
    } else if (canPlay && (e.code === 'Space' || (full && e.code === 'KeyK'))) {
      if (!e.repeat) seek(null, !playing);
    } else if (canPlay && (e.code === 'Comma' || (full && e.code === 'ArrowLeft'))) step(-1);
    else if (canPlay && (e.code === 'Period' || (full && e.code === 'ArrowRight'))) step(1);
    else if (full && e.code === 'Home') seek(0);
    else if (full && e.code === 'End') seek(count - 1);
    else return;
    e.preventDefault();
    e.stopImmediatePropagation();
  });
  useEffect(() => {
    const events: Record<string, EventListener> = {
      'vf-viewport': onViewport,
      'vf-video-progress': onProgress,
      'vf-video-import': onImport,
      'vf-video-command': onCommand,
      'vf-scene-select': onSelection,
      'vf-scene-changed': onScene,
    };
    for (const [name, fn] of Object.entries(events)) window.addEventListener(name, fn);
    const win = iframe()?.contentWindow;
    window.addEventListener('keydown', keyboard, true);
    win?.addEventListener('keydown', keyboard, true);
    return () => {
      for (const [name, fn] of Object.entries(events)) window.removeEventListener(name, fn);
      window.removeEventListener('keydown', keyboard, true);
      win?.removeEventListener('keydown', keyboard, true);
    };
  }, [ready, view.token]);
  if (!state) return <p className="vf-video">读取视频路径…</p>;
  const displayed = picture?.id === t?.id && !loadError ? picture : undefined;
  const added = displayed && t?.added.includes(displayed.index);
  async function addFrame() {
    if (!displayed || !t) return;
    seek(displayed.index);
    try {
      await call('reference', { id: t.id, index: displayed.index });
      marks.set(view.id, { take: t.id, index: displayed.index, full, follow });
      reload();
    } catch (e) {
      fail(e);
    }
  }
  async function save(mode: Mode) {
    if (!t || exporting) return;
    setExportsOpen(false);
    setExporting('准备导出');
    try {
      const { exportVideo } = await import('./VideoExport');
      const target = await exportVideo(call, t, mode, displayed?.index ?? index, setExporting);
      if (target) report('已导出 ' + target);
    } catch (e) {
      fail(e);
    } finally {
      setExporting('');
    }
  }
  const locked = !writable || !!p?.sceneParentLocked;
  const enabled = view.frames.filter((_, i) => !hidden.includes(i));
  const first = enabled[0]?.camera.intrinsics;
  const mismatched =
    first &&
    enabled.some(({ camera: { intrinsics: k } }) => k.width !== first.width || k.height !== first.height);
  const issueText =
    p &&
    (issue(p, inputs) ??
      (!formats[view.format] ? '请选择支持的画幅。' : mismatched ? '请停用分辨率不同的参考图。' : undefined));
  const opts = state.options;
  const field = (
    param: string,
    title: string,
    value: number,
    min: number,
    max: number,
    digits = 3,
    step = 1,
  ) => (
    <Field
      title={title}
      value={value}
      min={min}
      max={max}
      digits={digits}
      step={step}
      disabled={locked}
      submit={(x) => edit(param, x)}
    />
  );
  const viewport = stage(),
    frame = iframe();
  const versions = paths.flatMap((path) => path.takes.map((take, i) => ({ path, take, i })));
  return (
    <div className="vf-video">
      <div className="vf-vrow">
        <strong>路径</strong>
        <div className="spacer" />
        <button
          title="导入相机路径 · FBX / JSON"
          aria-label="导入相机路径"
          disabled={!writable}
          onClick={() => capture('import')}
        >
          <FileInput />
        </button>
        <button title="视频生成设置" aria-label="视频生成设置" onClick={() => setSettings(!settings)}>
          <Settings2 />
        </button>
      </div>
      {paths.length > 0 && (
        <select aria-label="视频路径" value={p?.id} onChange={(e) => select(e.target.value)}>
          {paths.map((path) => (
            <option key={path.id} value={path.id}>
              {path.name}
              {path.hidden ? ' · 已隐藏' : ''}
            </option>
          ))}
        </select>
      )}
      <div className="vf-vrow">
        <button disabled={!writable || !ready} onClick={() => capture('camera')}>
          <CirclePlus />
          相机路径
        </button>
        <button disabled={!writable || !ready} onClick={() => capture('orbit')}>
          <CirclePlus />
          环绕
        </button>
      </div>
      {!p && <p>新建相机路径，移动取景后按 C 记录关键帧。也可以绕视线前方 3 米的圆心创建环绕。</p>}
      {p && (
        <>
          <h4>
            预览 <small>{(count / fps).toFixed(1)} 秒</small>
          </h4>
          <div className="vf-vrow">
            <button title="上一帧（,）" disabled={!canPlay} onClick={() => step(-1)}>
              <StepBack />
            </button>
            <button title="播放或暂停（空格）" disabled={!canPlay} onClick={() => seek(null, !playing)}>
              {playing ? <Pause /> : <Play />}
            </button>
            <button title="下一帧（.）" disabled={!canPlay} onClick={() => step(1)}>
              <StepForward />
            </button>
            <input
              type="range"
              aria-label="视频播放头"
              min="0"
              max={Math.max(1, count - 1)}
              value={index}
              disabled={!canPlay || count < 2}
              onChange={(e) => seek(e.target.valueAsNumber)}
            />
            <small>
              {canPlay ? index + 1 : 0} / {canPlay ? count : 0}
            </small>
          </div>
          <h4>{t ? '成片参数' : '路径参数'}</h4>
          {t ? (
            <>
              <div className="vf-grid">
                <Field
                  title="FPS"
                  value={t.fps}
                  min={1}
                  max={120}
                  disabled={!writable}
                  submit={(fps) => void load('rate', { id: t.id, fps })}
                />
                <label>
                  <input
                    type="checkbox"
                    checked={follow}
                    onChange={(e) => {
                      setFollow(e.target.checked);
                      seek(index, playing, e.target.checked);
                    }}
                  />
                  跟随
                </label>
              </div>
              <div className="vf-vrow">
                <button onClick={() => select(p.id)}>返回路径</button>
                <button
                  disabled={!writable || !t.returnDepth || !displayed || added}
                  title={t.returnDepth ? '提取当前画面、深度与机位，0 积分' : '此成片没有深度'}
                  onClick={addFrame}
                >
                  {added ? '已加入' : '加入空间参考'}
                </button>
              </div>
              <button
                className="primary vf-wide"
                disabled={!!exporting}
                onClick={() => setExportsOpen(!exportsOpen)}
              >
                <Download />
                {exporting || '导出视频'}
                <ChevronDown />
              </button>
              {exportsOpen && (
                <div className="vf-export">
                  {(Object.keys(modes) as Mode[]).map((m) => (
                    <button key={m} onClick={() => save(m)}>
                      {modes[m]}
                    </button>
                  ))}
                </div>
              )}
              {viewport &&
                createPortal(
                  <>
                    {gate && displayed && follow && !full && (
                      <img
                        className="vf-gate"
                        alt=""
                        src={displayed.src}
                        style={{
                          left: gate[0] + (frame?.offsetLeft ?? 0),
                          top: gate[1] + (frame?.offsetTop ?? 0),
                          width: gate[2],
                          height: gate[3],
                        }}
                      />
                    )}
                    <div className={'vf-preview' + (full ? ' vf-max' : '')}>
                      <div className="vf-vrow">
                        <span>
                          {p.name} · 版本 {p.takes.indexOf(t) + 1}
                        </span>
                        <div className="spacer" />
                        <button title="切换全屏预览（F）" onClick={() => setFull(!full)}>
                          {full ? <Minimize2 /> : <Maximize2 />}
                        </button>
                        <button title="关闭成片" onClick={() => select(p.id)}>
                          <X />
                        </button>
                      </div>
                      {displayed ? (
                        <img alt="视频成片" src={displayed.src} onDoubleClick={() => setFull(!full)} />
                      ) : loadError ? (
                        <button onClick={() => setRetry(retry + 1)}>重新加载</button>
                      ) : (
                        <p>读取画面…</p>
                      )}
                    </div>
                  </>,
                  viewport,
                )}
            </>
          ) : (
            <>
              <div className="vf-grid">
                {p.recorded ? (
                  <small>
                    {p.source ? 'FBX' : '录制'} · {p.count} 帧
                  </small>
                ) : (
                  field('count', '帧', p.count, 1, Math.max(1, limit(inputs)), 0)
                )}
                {(!p.recorded || p.source) && field('fps', 'FPS', p.fps, p.source ? 0.001 : 1, 60)}
                {field('fov', 'FOV', p.fov, 25, 90, 1)}
                {p.radius != null ? (
                  <>
                    {field('radius', '半径', p.radius, 0.1, 1000, 3, 0.1)}
                    {field('tilt', '倾角', p.tilt, -89, 89)}
                  </>
                ) : (
                  !p.recorded && (
                    <button
                      aria-pressed={p.closed}
                      className={p.closed ? 'on' : ''}
                      disabled={locked}
                      title="闭合路径，至少需要三个可见机位"
                      onClick={() => edit('closed', !p.closed)}
                    >
                      <Repeat />
                      闭合路径
                    </button>
                  )
                )}
              </div>
              <div className="vf-vrow">
                <button title="选中整条路径，显示变换手柄" disabled={p.hidden} onClick={() => select(p.id)}>
                  <Axis3D />
                  整条路径
                </button>
                {!p.recorded && p.radius == null && (
                  <button disabled={locked} onClick={() => capture('key')}>
                    <CirclePlus />
                    关键帧 · C
                  </button>
                )}
              </div>
              {pending ? (
                <>
                  <p>
                    {pending.running && status?.id === pending.id
                      ? status.phase
                      : (pending.failure ?? '渲染中')}
                  </p>
                  <div className="vf-vrow">
                    {!pending.running && (
                      <button
                        className="primary"
                        disabled={!writable}
                        onClick={() => load('resume', { id: pending.id })}
                      >
                        继续任务
                      </button>
                    )}
                    <button disabled={!writable} onClick={() => load('cancel', { id: pending.id })}>
                      取消任务
                    </button>
                  </div>
                </>
              ) : (
                <>
                  <small>
                    {issueText ??
                      inputs + ' 张参考 · ' + (opts.returnDepth ? 'RGBD' : 'RGB') + ' · ' + p.count + ' 帧'}
                  </small>
                  <div className="vf-vrow">
                    <button
                      className="primary vf-wide"
                      disabled={!!issueText || busy || !writable || !ready}
                      onClick={start}
                    >
                      {remaining ? '确认 · ' + remaining + 's' : '渲染'} ·{' '}
                      {price(p.count, opts.returnDepth).toLocaleString()} 分
                    </button>
                    {!!remaining && (
                      <button aria-label="取消提交" onClick={cancelConfirm}>
                        <X />
                      </button>
                    )}
                  </div>
                </>
              )}
            </>
          )}
        </>
      )}
      {settings && (
        <div className="vf-options">
          <h4>视频生成设置</h4>
          <SeedInput
            draggable
            label={opts.locked ? '种子' : '下次种子'}
            value={opts.seed}
            disabled={!writable}
            submit={(seed) => option({ seed })}
          />
          <label>
            锁定种子
            <input
              type="checkbox"
              checked={opts.locked}
              disabled={!writable}
              onChange={(e) => option({ locked: e.target.checked })}
            />
          </label>
          <label>
            提示词增强
            <input
              type="checkbox"
              checked={state.caption == null && opts.enhance}
              disabled={!writable || state.caption != null}
              onChange={(e) => option({ enhance: e.target.checked })}
            />
          </label>
          {state.caption != null && <p>复用已保存的场景描述</p>}
          {state.prompt && <p className="vf-prompt">{state.prompt}</p>}
          <label>
            同时生成深度
            <input
              type="checkbox"
              checked={opts.returnDepth}
              disabled={!writable}
              onChange={(e) => option({ returnDepth: e.target.checked })}
            />
          </label>
          <small>
            {opts.returnDepth ? 'RGBD 首帧 50 分，同批追加 10 分/帧' : 'RGB 首帧 40 分，同批追加 8 分/帧'}
          </small>
        </div>
      )}
      {!!versions.length && (
        <>
          <h4>渲染结果</h4>
          <div className="vf-results">
            {versions.map(({ path, take, i }) => (
              <button
                key={take.id}
                title={take.failure ?? take.promptUsed ?? path.name}
                aria-pressed={t?.id === take.id}
                onClick={() =>
                  take.done
                    ? select(path.id, take.id)
                    : take.terminal
                      ? report(take.failure ?? '生成失败')
                      : select(path.id)
                }
              >
                {take.done ? (
                  <Thumbnail token={view.token} id={take.id} />
                ) : (
                  <span>{take.running ? '渲染中' : take.terminal ? '生成失败' : '继续任务'}</span>
                )}
                <small>
                  {path.name} · 版本 {i + 1}
                </small>
              </button>
            ))}
          </div>
        </>
      )}
      <details>
        <summary>快捷键与编码说明</summary>
        <p>
          C 记录机位，空格播放或暂停，逗号和句号逐帧。F 切换成片全屏，Esc
          返回。场景树可排序、隐藏和删除关键帧。
        </p>
        <p>
          WebCodecs · Mediabunny (MPL 2.0)。软件后备 h264-mp4-encoder (MIT)，含 minih264 和 libmp4v2 (MPL
          1.1)。源码 github.com/TrevorSundberg/h264-mp4-encoder 及 github.com/Vanilagy/mediabunny。
        </p>
      </details>
    </div>
  );
}
