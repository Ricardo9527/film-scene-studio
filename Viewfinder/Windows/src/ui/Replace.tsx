import { readSeed, seedError, type Seed } from '../native/seed';
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { ArrowLeft, Download, Lock, LockOpen, Trash2 } from 'lucide-react';
import type { Desktop, Frame, SessionView } from '../native/contracts';
import type { Rect } from '../native/replaceModel';
import { Board, Pair } from './ReplaceCanvas';
import './replace.css';

type Return = { index: number; path: string; taskID: string; rects: Rect[] };
type Props = {
  view: SessionView;
  writable: boolean;
  index: number;
  api: () => any;
  hidden: number[];
  progress?: any;
  reload: (pose?: any) => void;
  report: (s: string) => void;
  close: () => void;
  returned?: Return;
};
type Status = {
  index: number;
  targetID: string;
  cameraKey: string;
  ids: string[];
  seed: Seed;
  locked: boolean;
  eligible: number[];
  protected: boolean;
  current: number;
  currentID: string;
  items: { label: string; version: string; id: string; ids: string[]; frame: Frame }[];
  history: History[];
  unfinished: { signature: string; operation?: string; error?: string; direction?: string }[];
  running?: any;
};
type History = {
  id: string;
  editedImage: string;
  group: string;
  generated?: Frame;
  referenceID: string;
  seed: Seed;
  locked: boolean;
  prompt: string;
  rects: Rect[];
  pending: boolean;
  discardable: boolean;
  operation?: string;
  error?: string;
};
type Coverage = {
  overlap: number | null;
  measuredSourceIndices: number[];
  sources: { index: number; overlap: number; maskPNG: string }[];
};
type Mode = 'edit' | 'pick' | 'compare' | 'wait';
type Draft = { bytes?: Uint8Array; path?: string; url: string };
const desktop = (window as Window & { desktop: Desktop }).desktop;
const clean = (e: unknown) =>
  String(e instanceof Error ? e.message : e).replace(/^Error invoking remote method '[^']+': (Error: )?/, '');
const pct = (n?: number | null) => (n == null ? '未知' : Math.round(100 * n) + '%');
const seen = new Set<string>();

export function Replace({ view, writable, index, api, reload, report, hidden, returned }: Props) {
  const [s, status] = useState<Status>(),
    [mode, open] = useState<Mode>(),
    [error, fail] = useState(''),
    [hint, setHint] = useState('');
  const [confirmation, ask] = useState<{ text: string; label: string; submit: () => void }>();
  const [drawing, draw] = useState(true),
    [awaiting, waitRegions] = useState(false);
  const [draft, edit] = useState<Draft>(),
    [boxes, setBoxes] = useState<Rect[]>([]),
    [selected, select] = useState(-1);
  const [prompt, write] = useState(''),
    [seed, input] = useState('42'),
    [locked, lock] = useState(false),
    [ref, choose] = useState(''),
    [group, link] = useState('');
  const [candidate, pick] = useState(-1),
    [all, showAll] = useState(false),
    [mask, toggleMask] = useState(false),
    [coverage, measure] = useState<Coverage>();
  const [item, setItem] = useState(-1),
    [jobID, setJob] = useState(''),
    [depth, showDepth] = useState<any>();
  const [busy, setBusy] = useState(false),
    [progress, update] = useState<any>(),
    [taskID, setTaskID] = useState('');
  const observation = useRef<any>(undefined);
  const file = useRef<HTMLInputElement>(null),
    dialog = useRef<HTMLDialogElement>(null),
    operation = useRef(0);
  const live = view.frames[index],
    key = view.token + ':' + index,
    shown = !!mode;
  const url = (path: string) =>
    '/viewport/' + view.token + '/references/' + path.split('/').map(encodeURIComponent).join('/');
  const get = useCallback(
    async () => desktop.replace(view.token, 'status', { index }) as Promise<Status>,
    [key],
  );
  const pending = s?.history.find((r) => r.pending);
  const record = s?.history.find((r) => r.id === jobID);
  const version = s?.items[item];
  const reference = s?.ids.indexOf(ref) ?? -1;
  const src = draft?.url ?? (live && url(live.image));
  const model = useMemo(() => {
    if (!version || !live) return;
    const frame =
      version.version === 'edited' && record?.generated
        ? { ...record.generated, image: record.editedImage }
        : version.frame;
    return { ...frame, camera: live.camera };
  }, [version, record, live]);
  const command = (action: string, data?: any) =>
    desktop.replace(view.token, action, { index, targetID: s?.targetID, cameraKey: s?.cameraKey, ...data });
  const deleteBox = () => {
    if (selected >= 0) {
      setBoxes(boxes.filter((_, i) => i !== selected));
      select(-1);
    }
  };
  const selectable = s?.eligible.filter((i) => !hidden.includes(i)) ?? [];
  function overlap(i: number) {
    if (coverage?.overlap == null) return;
    return (
      coverage.sources.find((c) => c.index === i)?.overlap ??
      (coverage.measuredSourceIndices?.includes(i) ? 0 : undefined)
    );
  }
  const choices = selectable.filter((i) => all || overlap(i) !== 0);
  const overlay = coverage?.sources.find((c) => c.index === candidate)?.maskPNG;
  const isWaiting = busy || !!progress?.running;
  const canDiscard =
    mode !== 'wait' || (progress?.running ? progress.canCancel : (pending?.discardable ?? !busy));
  const parsedSeed = readSeed(seed);
  const validSeed = parsedSeed !== undefined;
  const submitAllowed =
    !!draft &&
    !drawing &&
    boxes.length > 0 &&
    selectable.includes(reference) &&
    !isWaiting &&
    validSeed &&
    !pending;
  useEffect(() => {
    let current = true;
    operation.current++;
    open(undefined);
    status(undefined);
    fail('');
    update(undefined);
    setBusy(false);
    if (live)
      get()
        .then((v) => {
          if (current) {
            status(v);
            update(v.running ? { ...v.running, running: true } : undefined);
          }
        })
        .catch((e) => {
          if (current) fail(clean(e));
        });
    return () => {
      current = false;
      operation.current++;
    };
  }, [key]);
  useEffect(() => {
    if (!live || shown) return;
    let current = true;
    const refresh = () =>
      get()
        .then((v) => {
          if (current) status(v);
        })
        .catch(() => {});
    window.addEventListener('vf-scene-info', refresh);
    return () => {
      current = false;
      window.removeEventListener('vf-scene-info', refresh);
    };
  }, [key, shown]);
  useEffect(() => {
    if (!shown) return;
    const a = api();
    observation.current = a?.getState();
    a?.referencePickMode?.(true);
    return () => {
      a?.referencePickMode?.(false);
    };
  }, [shown]);
  useEffect(() => {
    if (!shown) return;
    const d = dialog.current;
    if (d && !d.open) d.showModal();
    const stop = (e: Event) => e.stopPropagation();
    const keydown = (e: KeyboardEvent) => {
      const b = e.target as HTMLElement;
      if (b?.matches?.('input,textarea,[contenteditable]')) {
        e.stopPropagation();
        return;
      }
      if (e.code === 'Space' && mode === 'pick') {
        e.preventDefault();
        if (!e.repeat) toggleMask((v) => !v);
      } else if (['Delete', 'Backspace'].includes(e.key) && mode === 'edit' && drawing) {
        e.preventDefault();
        deleteBox();
      }
      e.stopPropagation();
    };
    window.addEventListener('keydown', keydown, true);
    window.addEventListener('paste', stop, true);
    return () => {
      window.removeEventListener('keydown', keydown, true);
      window.removeEventListener('paste', stop, true);
    };
  }, [shown, mode, selected, boxes, drawing]);
  useEffect(
    () => () => {
      if (draft?.bytes) URL.revokeObjectURL(draft.url);
    },
    [draft],
  );
  useEffect(() => {
    const listener = (e: Event) => {
      const p = (e as CustomEvent).detail;
      if (p.id !== view.id) return;
      update(p);
      if (!p.running)
        get()
          .then(status)
          .catch(() => {});
    };
    window.addEventListener('vf-replace-progress', listener);
    return () => window.removeEventListener('vf-replace-progress', listener);
  }, [key]);
  useEffect(() => {
    const send = (detail: any) => window.dispatchEvent(new CustomEvent('vf-replace-draft', { detail }));
    if (mode === 'edit' && draft && s)
      send({
        stage: 'draft',
        frameID: s.targetID,
        rectCount: boxes.length,
        awaitingRegionConfirmation: awaiting,
      });
    else send(null);
    return () => {
      send(null);
    };
  }, [mode, draft, s?.targetID, boxes.length, awaiting]);
  function reset() {
    draw(true);
    waitRegions(false);
    ask(undefined);
    edit(undefined);
    setBoxes([]);
    select(-1);
    input(String(s?.seed ?? 42));
    lock(false);
    choose('');
    link('');
    write('');
    setHint('');
    fail('');
    setTaskID('');
    setJob('');
    setItem(-1);
  }
  function begin() {
    reset();
    if (pending) {
      open('wait');
      setJob(pending.id);
    } else {
      open('edit');
      const n = operation.current;
      get()
        .then((next) => {
          if (operation.current === n) {
            status(next);
            input(String(next.seed));
          }
        })
        .catch((e) => fail(clean(e)));
    }
  }
  function accept(d?: Return) {
    if (!d || seen.has(d.taskID) || d.index !== index || !s || s.index !== index || !writable) return;
    if (pending || isWaiting || draft || (mode && mode !== 'edit') || (taskID && d.taskID !== taskID)) {
      fail('请先完成或放弃当前局部修改，再接收 Agent 回传。');
      return;
    }
    seen.add(d.taskID);
    reset();
    edit({ path: d.path, url: url(d.path) });
    setBoxes(d.rects);
    waitRegions(!!d.rects.length);
    select(-1);
    setTaskID(d.taskID);
    open('edit');
  }
  useEffect(() => {
    accept(returned);
    const f = (e: Event) => accept((e as CustomEvent<Return>).detail);
    window.addEventListener('vf-edit-return', f);
    return () => window.removeEventListener('vf-edit-return', f);
  }, [returned, s, mode, draft, taskID, key]);
  if (!live) return null;
  async function load(file?: File) {
    if (!file) return;
    const n = ++operation.current;
    try {
      const image = await createImageBitmap(file);
      const { width, height } = image;
      image.close();
      const k = live.camera.intrinsics;
      if (width !== k.width || height !== k.height)
        throw Error('改图应与原图同尺寸，需 ' + k.width + ' × ' + k.height + ' 像素。');
      const bytes = new Uint8Array(await file.arrayBuffer());
      if (operation.current !== n) return;
      if (taskID) seen.add(taskID);
      edit({ bytes, url: URL.createObjectURL(file) });
      setBoxes([]);
      select(-1);
      draw(true);
      waitRegions(false);
      choose('');
      write('');
      fail('');
      setHint('');
      setTaskID('');
    } catch (e) {
      fail(clean(e));
    }
  }
  async function act(fn: () => Promise<any>) {
    if (busy) return;
    setBusy(true);
    fail('');
    setHint('');
    try {
      await fn();
    } catch (e) {
      fail(clean(e));
    } finally {
      setBusy(false);
    }
  }
  function viewItem(i: number, st = s, id?: string) {
    const v = st?.items[i];
    if (!v) return;
    setItem(i);
    setJob(id ?? v.id);
    fail('');
    open('compare');
  }
  function restore(r: History) {
    edit({ url: url(r.editedImage), path: r.editedImage });
    setBoxes(r.rects);
    draw(false);
    waitRegions(false);
    select(-1);
    choose(r.referenceID);
    write(r.prompt);
    input(String(r.seed));
    lock(r.locked);
    link(r.group);
    open('edit');
    fail('');
  }
  async function run(action: string, data: any = {}, approved = false) {
    const caption = action === 'caption' || action === 'resumeCaption',
      resume = action === 'resume' || action === 'resumeCaption';
    const confirm = resume
      ? '继续同一任务，沿用原请求与幂等键。若上次尚未提交，将按原价提交。'
      : caption
        ? '将改图 C 和本次文字发送到 Atlas。'
        : '将参考 A、改图 C、原标定和处理后的深度发送到 Atlas，返回一张图与新深度。原卡保持不变。';
    if (isWaiting) return;
    if (!approved) {
      ask({
        text: confirm,
        label: caption ? '确认生成 · 20 分' : resume ? '确认继续 · 50 分' : '确认生成 · 50 分',
        submit: () => {
          ask(undefined);
          void run(action, data, true);
        },
      });
      return;
    }
    const n = ++operation.current;
    if (!caption) open('wait');
    setBusy(true);
    fail('');
    update(undefined);
    try {
      const result = await command(action, { ...data, confirmPaid: true });
      if (n !== operation.current || result.cancelled) return;
      const next = await get();
      if (n !== operation.current) return;
      status(next);
      if (caption) {
        write(result.prompt);
        setHint('已回填，可继续编辑。');
      } else
        viewItem(
          next.items.findIndex((v) => v.version === 'generated' && v.id === result.id),
          next,
        );
    } catch (e) {
      if (n !== operation.current) return;
      fail(clean(e));
      const next = await get().catch(() => undefined);
      if (next && n === operation.current) {
        status(next);
        if (!caption) {
          const task = next.history.at(-1);
          if (task && !task.generated) {
            setJob(task.id);
            open('wait');
          } else open(action === 'regenerate' ? 'compare' : 'edit');
        }
      }
    } finally {
      if (n === operation.current) {
        setBusy(false);
        update(undefined);
      }
    }
  }
  async function exit() {
    if (!canDiscard) return;
    try {
      if (mode === 'wait' && (pending || progress?.running)) {
        await command('discard', { id: progress?.jobID ?? pending?.id });
        status(await get());
      }
      operation.current++;
      setBusy(false);
      update(undefined);
      if (taskID) seen.add(taskID);
      if (observation.current && JSON.stringify(observation.current) !== JSON.stringify(api()?.getState()))
        api()?.setState(observation.current);
      reset();
      open(undefined);
    } catch (e) {
      fail(clean(e));
    }
  }
  const picker = () => {
    try {
      measure(api()?.inspectorCoverage(index, hidden));
    } catch {
      measure(undefined);
    }
    pick(selectable.includes(reference) ? reference : -1);
    toggleMask(false);
    showAll(false);
    open('pick');
  };
  const image = { bytes: draft?.bytes, path: draft?.path, prompt };
  const current = s?.items[s.current];
  const top = (
    <div className="rx-entry">
      {s?.items.length ? (
        <label>
          当前版本
          <select aria-label="当前版本" onChange={(e) => viewItem(Number(e.target.value))} value="">
            <option value="" disabled>
              {current?.label ?? '选择画面版本'}
            </option>
            {s.items.map((v, i) => (
              <option key={i} value={i}>
                {v.label}
                {s.current === i ? ' ✓' : ''}
              </option>
            ))}
          </select>
        </label>
      ) : null}
      <button disabled={!s || !writable} onClick={begin}>
        {pending ? '继续局部修改' : '局部修改'}
      </button>
      {!shown && error && <p role="alert">{error}</p>}
    </div>
  );
  const candidateFrame = view.frames[candidate];
  const last = pending ?? record;
  const previous = s?.history
    .filter((h) => h.group === last?.group && h.generated && h.id !== last?.id)
    .at(-1);
  async function previousResult() {
    if (!previous || !s) return;
    try {
      if (pending) await command('discard', { id: pending.id });
      operation.current++;
      setBusy(false);
      update(undefined);
      const next = await get();
      status(next);
      viewItem(
        next.items.findIndex((v) => v.version === 'generated' && v.id === previous.id),
        next,
      );
    } catch (e) {
      fail(clean(e));
    }
  }
  const resultItem = s?.items.findIndex((v) => v.version === 'generated' && v.id === record?.id) ?? -1;
  return (
    <>
      {top}
      {shown &&
        s &&
        createPortal(
          <dialog
            className="vf-replace"
            role="dialog"
            aria-label="局部修改"
            ref={dialog}
            onCancel={(e) => {
              e.preventDefault();
              if (confirmation) ask(undefined);
              else if (mode === 'pick') open('edit');
              else void exit();
            }}
            onDragOver={(e) => {
              e.preventDefault();
              e.stopPropagation();
            }}
            onDrop={(e) => {
              e.preventDefault();
              e.stopPropagation();
              if (mode === 'edit' && !busy) void load(e.dataTransfer.files[0]);
            }}
          >
            <div className="rx-view" inert={!!confirmation}>
              <div className="rx-head">
                <button disabled={!canDiscard} onClick={exit}>
                  <ArrowLeft />
                  机位属性
                </button>
                <strong>
                  {live.label} ·{' '}
                  {mode === 'compare' ? '画面版本' : mode === 'pick' ? '选择辅助视角 A' : '局部修改'}
                </strong>
                <span>
                  {live.camera.intrinsics.width} × {live.camera.intrinsics.height}
                </span>
              </div>
              <div className="rx-work">
                {mode === 'compare' && model ? (
                  <Pair token={view.token} frame={model} showDepth={showDepth} />
                ) : (
                  <Board
                    src={mode === 'pick' && !mask && candidateFrame ? url(candidateFrame.image) : src}
                    k={live.camera.intrinsics}
                    boxes={mode === 'pick' && !mask && candidateFrame ? [] : boxes}
                    selected={selected}
                    select={select}
                    setBoxes={setBoxes}
                    editable={!!draft && drawing && mode === 'edit' && !busy}
                    mask={mode === 'pick' && mask ? overlay : undefined}
                  />
                )}
              </div>
              {mode === 'pick' ? (
                <div className="rx-strip">
                  {choices.map((i) => (
                    <button
                      key={i}
                      aria-pressed={candidate === i}
                      onClick={() => pick(candidate === i ? -1 : i)}
                    >
                      <img src={url(view.frames[i].image)} />
                      {view.frames[i].label} · {pct(overlap(i))}
                    </button>
                  ))}
                  {!choices.length && <span>没有匹配机位，请显示全部或启用其他参考照片。</span>}
                </div>
              ) : (
                <div className="rx-tip">
                  {mode === 'wait'
                    ? (progress?.phase ?? '替换预览')
                    : mode === 'compare'
                      ? '拖动绕看 · Shift 拖动平移 · 滚轮推拉'
                      : draft && !drawing
                        ? '框选完成，可选择辅助视角。'
                        : draft
                          ? '拖动画框，拖动边角缩放，Delete 删除所选框。矩形并集只清空旧深度，整张改图都会作为参考。'
                          : '导入与原图 B 对齐的改图 C，或通过 Codex 接收修改结果。'}
                </div>
              )}
            </div>
            <div className="rx-panel" inert={!!confirmation}>
              <div className="rx-scroll">
                {mode === 'edit' && (
                  <>
                    <div className="rx-row">
                      <button aria-pressed>单视角修改</button>
                      <button disabled title="尚未开放">
                        多视角同步
                      </button>
                    </div>
                    <h3>原图 B</h3>
                    <button
                      disabled={busy}
                      onClick={() =>
                        act(async () => {
                          if (await command('export')) setHint('原图已保存。');
                        })
                      }
                    >
                      <Download />
                      导出原图
                    </button>
                    <button
                      disabled={busy || !!draft}
                      onClick={() =>
                        act(async () => {
                          const id = await desktop.handoff(view.token, index);
                          setTaskID(id);
                          setHint('已打开 Codex 草稿，等待你确认回传。');
                        })
                      }
                    >
                      在 Codex 中修改
                    </button>
                    {taskID && <small>任务 {taskID}</small>}
                    <h3>改图 C</h3>
                    <input
                      type="file"
                      hidden
                      accept=".jpg,.jpeg,.png,.webp"
                      ref={file}
                      onChange={(e) => {
                        void load(e.target.files?.[0]);
                        e.target.value = '';
                      }}
                    />
                    <button disabled={busy} onClick={() => file.current?.click()}>
                      {draft ? '重新导入改图 C' : '导入同尺寸改图 C'}
                    </button>
                    {draft && (
                      <button
                        disabled={busy || (drawing && !boxes.length)}
                        onClick={() => {
                          draw(!drawing);
                          waitRegions(false);
                          select(-1);
                        }}
                      >
                        {drawing ? '完成框选' : '继续框选'}
                      </button>
                    )}
                    {awaiting && <p>带入的选区待确认，请调整后点「完成框选」。</p>}
                    <div className="rx-row">
                      <span>{boxes.length} 个矩形</span>
                      <button disabled={busy || selected < 0} onClick={deleteBox}>
                        <Trash2 />
                        删除选中
                      </button>
                      <button
                        disabled={busy || !boxes.length || !drawing}
                        onClick={() => {
                          setBoxes([]);
                          select(-1);
                        }}
                      >
                        清空
                      </button>
                    </div>
                    <h3>辅助视角 A</h3>
                    <button disabled={busy || !boxes.length || drawing} onClick={picker}>
                      {selectable.includes(reference)
                        ? view.frames[reference].label + ' · 更换'
                        : '选择参考机位…'}
                    </button>
                    {!selectable.length && <p>需要另一张启用且位置不同的同尺寸照片。</p>}
                    <h3>本次替换提示词</h3>
                    <textarea
                      aria-label="本次替换提示词"
                      disabled={busy}
                      value={prompt}
                      onChange={(e) => write(e.target.value)}
                      placeholder="留空使用场景提示词"
                    />
                    <div className="rx-row">
                      <label>
                        种子
                        <input
                          aria-label="局部种子"
                          disabled={busy}
                          inputMode="numeric"
                          value={seed}
                          onChange={(e) => input(e.target.value)}
                        />
                      </label>
                      <button title="锁定时重新生成沿用此种子" disabled={busy} onClick={() => lock(!locked)}>
                        {locked ? <Lock /> : <LockOpen />}
                        {locked ? '已锁定' : '未锁定'}
                      </button>
                    </div>
                    {!validSeed && <p>{seedError}</p>}
                    <button disabled={busy || !draft} onClick={() => run('caption', image)}>
                      重新生成提示词 · 20 分
                    </button>
                    {s.unfinished.map((j) => (
                      <div key={j.signature}>
                        <p>{j.error || j.direction}</p>
                        <button
                          disabled={busy}
                          onClick={() => run('resumeCaption', { signature: j.signature })}
                        >
                          继续原提示词任务
                        </button>
                      </div>
                    ))}
                    {busy && <p>{progress?.phase ?? '正在处理…'}</p>}
                  </>
                )}
                {mode === 'pick' && (
                  <>
                    <h3>选择参考机位 A</h3>
                    <p>下方百分比表示该机位对整张目标图的覆盖率。未测得覆盖时也可以选择。</p>
                    <label>
                      <input type="checkbox" checked={all} onChange={(e) => showAll(e.target.checked)} />
                      显示全部可选机位
                    </label>
                    <h3>{candidateFrame?.label ?? '从下方选取一张照片'}</h3>
                    <p>目标覆盖 {pct(overlap(candidate))}</p>
                    <button disabled={!candidateFrame} onClick={() => toggleMask(!mask)}>
                      {mask ? '查看候选画面' : '查看 C 上的覆盖'} · 空格
                    </button>
                    {mask && !overlay && (
                      <p>{overlap(candidate) === 0 ? '该机位没有覆盖目标。' : '尚未取得覆盖蒙版。'}</p>
                    )}
                    <div className="rx-row">
                      <button onClick={() => open('edit')}>取消选择</button>
                      <button
                        className="primary"
                        disabled={!selectable.includes(candidate)}
                        onClick={() => {
                          choose(s.ids[candidate]);
                          open('edit');
                        }}
                      >
                        确认选择
                      </button>
                    </div>
                  </>
                )}
                {mode === 'wait' && (
                  <>
                    <h3>替换任务</h3>
                    <p>
                      {isWaiting ? (progress?.phase ?? '正在准备…') : (last?.error ?? '任务可以继续处理。')}
                    </p>
                    {previous && canDiscard && (
                      <button onClick={previousResult}>
                        {pending ? '取消本次生成，返回上次结果' : '返回上次结果'}
                      </button>
                    )}
                    {pending && !isWaiting && (
                      <button onClick={() => run('resume', { id: pending.id })}>继续原任务</button>
                    )}
                    {!canDiscard && <p>预览已提交或正在核对扣费状态。请沿用原任务继续处理。</p>}
                    {!pending && !isWaiting && last && (
                      <button onClick={() => restore(last)}>返回调整</button>
                    )}
                  </>
                )}
                {mode === 'compare' && version && (
                  <>
                    <h3>当前版本</h3>
                    <select
                      value={item}
                      aria-label="预览画面版本"
                      onChange={(e) => viewItem(Number(e.target.value))}
                    >
                      {s.items.map((v, i) => (
                        <option value={i} key={i}>
                          {v.label}
                          {s.current === i ? ' ✓' : ''}
                        </option>
                      ))}
                    </select>
                    <h3>深度</h3>
                    {version.version === 'edited' && version.ids.length > 1 ? (
                      <select aria-label="改图深度" value={jobID} onChange={(e) => setJob(e.target.value)}>
                        {version.ids.map((id, i) => (
                          <option key={id} value={id}>
                            深度 {i + 1} · 种子 {s.history.find((h) => h.id === id)?.seed}
                          </option>
                        ))}
                      </select>
                    ) : (
                      <small>{version.version === 'original' ? '原始深度' : '候选深度'}</small>
                    )}
                    {depth?.depthPNG && (
                      <button
                        title="查看完整深度"
                        onClick={() => {
                          const w = dialog.current?.querySelector('iframe')?.contentWindow as any;
                          showDepth({ ...depth, full: w?.pairDepthImage(depth.revision) });
                        }}
                      >
                        <img className="rx-depth" src={depth.depthPNG} />
                      </button>
                    )}
                    <p>{depth?.error ?? '有效深度 ' + pct(depth?.validFraction)}</p>
                    {depth?.full && (
                      <button className="rx-full" onClick={() => showDepth({ ...depth, full: null })}>
                        <img src={depth.full} />
                      </button>
                    )}
                    {record && version.version !== 'original' && (
                      <>
                        <p>
                          种子 {record.seed} · {record.locked ? '已锁定' : '未锁定'}
                        </p>
                        {version.version === 'generated' ? (
                          <button
                            onClick={() =>
                              viewItem(
                                s.items.findIndex((v) => v.version === 'edited' && v.ids.includes(jobID)),
                                s,
                                jobID,
                              )
                            }
                          >
                            同深度查看改图 C
                          </button>
                        ) : (
                          <button onClick={() => viewItem(resultItem)}>同深度查看结果 B2</button>
                        )}
                        {writable && (
                          <>
                            <button onClick={() => restore(record)}>返回调整</button>
                            <button
                              disabled={busy || !!pending}
                              onClick={() => run('regenerate', { id: record.id })}
                            >
                              重新生成 · 50 分
                            </button>
                          </>
                        )}
                      </>
                    )}
                    {s.protected && <p>机位或上级分组已锁定，请先解锁再采用。</p>}
                  </>
                )}
              </div>
              <div className="rx-foot">
                {error && <p role="alert">{error}</p>}
                {hint && <p>{hint}</p>}
                {mode === 'edit' && (
                  <button
                    className="primary"
                    disabled={!submitAllowed}
                    onClick={() =>
                      run('submit', {
                        ...image,
                        rects: boxes,
                        seed: parsedSeed,
                        locked,
                        referenceID: ref,
                        group,
                      })
                    }
                  >
                    生成替换预览 · 50 分
                  </button>
                )}
                {mode === 'compare' && version && writable && (
                  <button
                    className="primary"
                    disabled={
                      busy ||
                      s.protected ||
                      !!depth?.error ||
                      !depth ||
                      (s.current === item && s.currentID === jobID)
                    }
                    onClick={() =>
                      act(async () => {
                        const pose = observation.current ?? api()?.getState();
                        await command('adopt', { id: jobID, version: version.version });
                        open(undefined);
                        reload(pose);
                      })
                    }
                  >
                    采用此版本
                  </button>
                )}
                <button disabled={!canDiscard} onClick={exit}>
                  放弃
                </button>
              </div>
            </div>
            {confirmation && (
              <div className="rx-confirm">
                <section role="alertdialog">
                  <h3>确认使用 Atlas 积分</h3>
                  <p>{confirmation.text}</p>
                  <div className="rx-row">
                    <button autoFocus onClick={() => ask(undefined)}>
                      取消
                    </button>
                    <button className="primary" onClick={confirmation.submit}>
                      {confirmation.label}
                    </button>
                  </div>
                </section>
              </div>
            )}
          </dialog>,
          document.body,
        )}
    </>
  );
}
