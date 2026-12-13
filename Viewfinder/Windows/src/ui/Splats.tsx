import React, { useEffect, useRef, useState } from 'react';
import { Box, Download, FilePlus2, Focus, Redo2, Undo2, X } from 'lucide-react';
import { Euler, Quaternion } from 'three';
import type { SessionView, Desktop } from '../native/contracts';
import './splats.css';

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
  targets?: { status: string; failure?: string }[];
}
type Mode = 'draft' | 'refined';
interface Region {
  frame: { position: number[]; quaternion: number[]; coordinateSystem: string };
  halfExtents: number[];
}
interface Card {
  path: string;
  name: string;
  frames?: number;
  started?: string;
  region: boolean;
}
interface Listing {
  cards: Card[];
  selected: string | null;
  last?: string;
  revision: string;
  region: Region | null;
  undo: boolean;
  redo: boolean;
  job?: {
    id: string;
    mode: Mode;
    phase: string;
    running: boolean;
    pending: boolean;
    frames: number;
    source: string;
    error?: string;
    operation?: string;
    download: boolean;
    region: boolean;
  };
}
interface Check {
  count: number;
  invalid: string[];
  prompt: { text?: string; source: string };
  fingerprint: string;
  draft?: string;
  refined?: string;
}
const title = { draft: '草稿', refined: '精修' },
  price = { draft: '500', refined: '5,000' };
const axes = ['X', 'Y', 'Z'];
const rows = ['中心', '全尺寸', '旋转'];
function values(r: Region) {
  const e = new Euler().setFromQuaternion(new Quaternion().fromArray(r.frame.quaternion).normalize(), 'YXZ');
  return [
    ...r.frame.position,
    ...r.halfExtents.map((h) => h * 2),
    ...[e.x, e.y, e.z].map((a) => (a * 180) / Math.PI),
  ];
}
function adjusted(r: Region, i: number, n: number) {
  const next = structuredClone(r);
  if (i < 3) next.frame.position[i] = n;
  else if (i < 6) next.halfExtents[i - 3] = n / 2;
  else {
    const a = values(r);
    a[i] = n;
    const [x, y, z] = a.slice(6).map((v) => ((v % 360) * Math.PI) / 180);
    next.frame.quaternion = new Quaternion().setFromEuler(new Euler(x, y, z, 'YXZ')).toArray();
  }
  return next;
}
type FieldProps = {
  i: number;
  r: Region;
  preview: (r: Region | null) => void;
  save: (r: Region) => void;
  disabled: boolean;
};
function Numeric({ i, r, preview, save, disabled }: FieldProps) {
  const [draft, setDraft] = useState<string>();
  const drag = useRef<{ x: number; r: Region; n: number; next?: Region }>(undefined);
  const size = i >= 3 && i < 6;
  const n = values(r)[i];
  const value = String(Math.abs(n) < 1e-12 ? 0 : +n.toPrecision(6));
  const cancel = () => {
    drag.current = undefined;
    setDraft(undefined);
    preview(null);
  };
  return (
    <label>
      <span>{axes[i % 3]}</span>
      <input
        aria-label={rows[Math.floor(i / 3)] + ' ' + axes[i % 3]}
        disabled={disabled}
        value={draft ?? value}
        inputMode="decimal"
        onChange={(e) => setDraft(e.target.value)}
        onBlur={(e) => {
          const raw = e.currentTarget.value.trim().replace(',', '.');
          const num = Number(raw);
          setDraft(undefined);
          if (raw && Number.isFinite(num) && num !== Number(value) && (!size || num >= 0.1))
            save(adjusted(r, i, num));
        }}
        onKeyDown={(e) => {
          if (e.key === 'Enter') e.currentTarget.blur();
          if (e.key === 'Escape') {
            e.preventDefault();
            cancel();
          }
        }}
        onPointerDown={(e) => {
          if (e.button !== 0 || disabled) return;
          e.currentTarget.setPointerCapture(e.pointerId);
          drag.current = { x: e.clientX, r, n };
        }}
        onPointerMove={(e) => {
          const d = drag.current;
          if (!d || !(e.buttons & 1)) return;
          const dx = e.clientX - d.x;
          if (!dx) return;
          d.x = e.clientX;
          d.n += dx * (i >= 6 ? 1 : 0.01) * (e.shiftKey ? 10 : e.altKey ? 0.1 : 1);
          if (size) d.n = Math.max(0.1, d.n);
          d.next = adjusted(d.r, i, d.n);
          setDraft(String(+d.n.toPrecision(6)));
          preview(d.next);
        }}
        onPointerCancel={cancel}
        onPointerUp={(e) => {
          const d = drag.current;
          drag.current = undefined;
          if (d?.next) {
            setDraft(undefined);
            save(d.next);
          } else e.currentTarget.select();
        }}
      />
    </label>
  );
}

function ReferenceMeter({ count, pending }: { count: number; pending: number }) {
  const cells = Math.max(12, count + pending);
  return (
    <div
      className="referenceMeter"
      data-ready={count >= 12}
      data-projected={count < 12 && count + pending >= 12}
      title="建议准备 12 张以上不同视角的参考。虚线为待生成机位，白色刻线为 12 张。"
      aria-label={'已启用 ' + count + ' 张参考，待生成 ' + pending + ' 张，建议 12 张以上'}
    >
      <div className="referenceCells">
        {Array.from({ length: cells }, (_, i) => (
          <i key={i} className={i < count ? 'usable' : i < count + pending ? 'planned' : ''} />
        ))}
        <b style={{ left: (12 / cells) * 100 + '%' }} />
      </div>
      <div>
        参考 {count}　待生成 {pending}
        <span>建议 12 张以上</span>
      </div>
    </div>
  );
}
export function Splats({ view, writable, api, reload, report, close, hidden, targets = [] }: Props) {
  const [state, setState] = useState<Listing>();
  const [check, setCheck] = useState<Check>();
  const [editing, setEditing] = useState(false);
  const [preview, setPreview] = useState<Region | null>(null);
  const [drag, setDrag] = useState(false);
  const [usePrompt, setPrompt] = useState(false);
  const [ticket, confirm] = useState<Mode>();
  const [menu, setMenu] = useState<Card>();
  const [dialog, setDialog] = useState<'delete' | 'rename'>();
  const [name, setName] = useState('');
  const [loading, setLoading] = useState('');
  const [locked, setLocked] = useState(false);
  const [error, setError] = useState('');
  const current = useRef<string | null>(null),
    request = useRef(''),
    mounted = useRef(false);
  const restored = useRef(false);
  const frames = !!view.frames.length;
  const call = (action: string, data?: any) => window.desktop.splats(view.token, action, data);
  function fail(e: unknown) {
    const text = String(e instanceof Error ? e.message : e).replace(
      /^Error invoking remote method '[^']+': (Error: )?/,
      '',
    );
    if (mounted.current) setError(text);
    else report(text);
  }
  function display(next: Listing) {
    const v = api();
    if (!v) return;
    request.current = next.revision;
    setEditing(false);
    setPreview(null);
    setLoading(next.selected ?? '');
    v.setSplatRegion(null, false);
    v.selectSplat(next.revision, !!next.selected);
  }
  async function act(action: string, data?: any) {
    if (locked) return;
    if (action === 'undo' || action === 'redo') {
      window.dispatchEvent(new CustomEvent('vf-scene-command', { detail: { action } }));
      return;
    }
    confirm(undefined);
    setError('');
    setLocked(true);
    try {
      const next = await call(action, data);
      if (!mounted.current || !next) return;
      if (action === 'export') {
        report('已导出 ' + next);
        return;
      }
      setState(next);
      if (action === 'delete' && state?.selected === data.path && !frames) {
        reload();
        return;
      }
      if (action === 'import' && view.scene === 'empty') {
        reload();
        return;
      }
      if (
        action === 'select' ||
        action === 'import' ||
        (action === 'delete' && state?.selected === data.path)
      )
        display(next);
      if (action === 'region') {
        window.dispatchEvent(new CustomEvent('vf-scene-stack', { detail: next }));
        setPreview(null);
        if (!next.region) setEditing(false);
      }
    } catch (e) {
      fail(e);
      setPreview(null);
      if (editing) api()?.setSplatRegion(state?.region ?? null, !!state?.region);
    } finally {
      setLocked(false);
    }
  }
  useEffect(() => {
    mounted.current = true;
    let live = true;
    const v = api();
    const refresh = () =>
      call('list')
        .then((s: Listing) => {
          if (live) {
            setState(s);
            if (!s.region) setEditing(false);
          }
        })
        .catch(fail);
    void refresh();
    function progress(e: Event) {
      const p = (e as CustomEvent).detail;
      if (p.session === view.id) void refresh();
    }
    const onScene = () => {
      setPreview(null);
      confirm(undefined);
      void refresh();
    };
    window.addEventListener('vf-scene-changed', onScene);
    window.addEventListener('vf-splat-progress', progress);
    return () => {
      live = false;
      mounted.current = false;
      window.removeEventListener('vf-scene-changed', onScene);
      window.removeEventListener('vf-splat-progress', progress);
      const viewport = v ?? api();
      viewport?.setSplatRegion(null, false);
      if (frames) viewport?.selectSplat(crypto.randomUUID(), false);
    };
  }, [view.token]);
  const roi = JSON.stringify(state?.region);
  useEffect(() => {
    if (!frames || !state) return;
    let live = true;
    confirm(undefined);
    setCheck(undefined);
    void call('status', { hidden })
      .then((s) => {
        if (live) setCheck(s);
      })
      .catch(fail);
    return () => {
      live = false;
    };
  }, [JSON.stringify(hidden), roi, view.token]);
  useEffect(() => {
    const v = api();
    if (!state || !v || restored.current) return;
    restored.current = true;
    if (frames && state.selected) display(state);
    else current.current = state.selected;
  });
  useEffect(() => {
    api()?.setSplatRegion(editing ? state?.region : null, editing && !!state?.region);
  }, [editing, roi]);
  useEffect(() => {
    const onViewport = (e: Event) => {
      const d = (e as CustomEvent).detail;
      if (d.hideMenu && !dialog) setMenu(undefined);
      if (d.splatEvent && d.id === request.current) {
        if (d.splatEvent === 'ready' || d.splatEvent === 'frames') {
          current.current = state?.selected ?? null;
          setLoading('');
        }
        if (d.splatEvent === 'failed') {
          setLoading('');
          setError('SPZ 读取失败，请检查素材。');
          if (frames)
            void call('select', { path: d.hasPrevious ? current.current : null })
              .then(setState)
              .catch(fail);
        }
      }
      if (!editing) return;
      if (d.splatRegionDragging !== undefined) {
        setDrag(d.splatRegionDragging);
        if (!d.splatRegionDragging) setPreview(null);
      }
      if (d.splatRegionPreview) setPreview(d.splatRegionPreview);
      if (d.splatRegionCommit) void act('region', { region: d.splatRegionCommit });
      if (d.splatRegionFinish) setEditing(false);
    };
    const key = (e: KeyboardEvent) => {
      if (e.defaultPrevented || e.target instanceof HTMLInputElement) return;
      if (e.key === 'Escape') {
        if (dialog) setDialog(undefined);
        else if (menu) setMenu(undefined);
        else if (ticket) confirm(undefined);
        else if (editing) setEditing(false);
        else close();
      }
      if (editing && (e.ctrlKey || e.metaKey) && e.code === 'KeyZ' && !drag) {
        e.preventDefault();
        void act(e.shiftKey ? 'redo' : 'undo');
      }
    };
    window.addEventListener('vf-viewport', onViewport);
    window.addEventListener('keydown', key);
    return () => {
      window.removeEventListener('vf-viewport', onViewport);
      window.removeEventListener('keydown', key);
    };
  });
  function fit(mode: 'view' | 'scene') {
    const next = api()?.fitSplatRegion(mode);
    if (!next) {
      setError('当前没有可用的三维采样，请启用参考帧。');
      return;
    }
    setEditing(true);
    void act('region', { region: next });
  }
  const job = state?.job;
  const region = preview ?? state?.region;
  const disabled = locked || drag;
  const blocked =
    disabled || editing || !writable || !!job?.pending || !check || (usePrompt && !check.prompt.text);
  const issue = check?.refined ?? check?.draft;
  return (
    <>
      <section
        className="vf-splats"
        aria-label="高斯重建"
        onClick={() => {
          if (!dialog) setMenu(undefined);
        }}
      >
        <div className="sp-line">
          <strong>高斯重建</strong>
          <span className="spacer" />
          <button disabled={!writable || disabled} onClick={() => void act('import')}>
            <FilePlus2 />
            导入 SPZ
          </button>
          <button aria-label="关闭重建" onClick={close}>
            <X />
          </button>
        </div>
        {!writable && <p>只读工程可查看和导出。另存工作副本后可编辑和重建。</p>}
        {frames && (
          <>
            <div className="sp-line">
              <button
                className={!state?.selected ? 'on' : ''}
                disabled={disabled}
                onClick={() => void act('select', { path: null })}
              >
                Frames
              </button>
              <button
                className={state?.selected ? 'on' : ''}
                disabled={!state?.cards.length || disabled}
                onClick={() =>
                  void act('select', { path: state?.selected ?? state?.last ?? state?.cards[0].path })
                }
              >
                Splats
              </button>
              <span className="spacer" />
              <button
                title={state?.selected ? '切回 Frames 后编辑重点区域' : ''}
                disabled={disabled || !writable || !!state?.selected}
                onClick={() => {
                  confirm(undefined);
                  if (state?.region) setEditing(!editing);
                  else fit('view');
                }}
              >
                <Focus />
                {editing ? '完成编辑' : state?.region ? '编辑重点区域' : '设置重点区域'}
              </button>
            </div>
            <ReferenceMeter
              count={view.frames.length - hidden.length}
              pending={targets.filter((t) => !t.failure && t.status !== '失败').length}
            />
            <p title={check?.invalid.join('、')}>
              {check
                ? '有效 ' + check.count + ' 张 · 无效 ' + check.invalid.length + ' 张'
                : '正在校验照片与深度…'}
              {state?.region ? ' · 重点区域' : ' · 整场'}
            </p>
            <label>
              <input
                type="checkbox"
                checked={usePrompt}
                disabled={!writable || !!job?.pending}
                onChange={(e) => {
                  setPrompt(e.target.checked);
                  confirm(undefined);
                }}
              />
              使用当前提示词
            </label>
            {usePrompt && check && <p title={check.prompt.text}>{check.prompt.source}</p>}
            {issue && <p className="sp-warning">{issue}</p>}
            {ticket && check ? (
              <div className="sp-confirm">
                <b>确认{title[ticket]}重建？</b>
                <p>
                  向 Atlas 上传 {check.count} 张照片及深度，{state?.region ? '使用重点区域' : '整场重建'}
                  。成功后消耗 {price[ticket]} 积分。
                </p>
                <div className="sp-line">
                  <button onClick={() => confirm(undefined)}>取消</button>
                  <button
                    className="primary"
                    disabled={blocked || !!check[ticket]}
                    onClick={() =>
                      void act('start', { mode: ticket, hidden, usePrompt, fingerprint: check.fingerprint })
                    }
                  >
                    确认{title[ticket]} · {price[ticket]}
                  </button>
                </div>
              </div>
            ) : (
              <div className="sp-line sp-actions">
                {(['draft', 'refined'] as const).map((m) => (
                  <button
                    key={m}
                    className="primary"
                    disabled={blocked || !!check?.[m]}
                    title={check?.[m] ?? '成功后消耗 ' + price[m] + ' 积分'}
                    onClick={() => confirm(m)}
                  >
                    生成{title[m]} · {price[m]}
                  </button>
                ))}
              </div>
            )}
          </>
        )}
        {job && (
          <div className="sp-job">
            <strong>
              {title[job.mode]} · {job.phase}
            </strong>
            <small title={job.operation}>
              {job.frames} 张 · {job.source}
              {job.region ? ' · 重点区域' : ''}
            </small>
            {job.error && <p className="sp-warning">{job.error}</p>}
            {job.pending && writable && (
              <div className="sp-line">
                {!job.running && (
                  <button
                    className="on"
                    disabled={disabled}
                    onClick={() => void act('resume', { id: job.id })}
                  >
                    {job.operation ? '继续原任务' : '继续原任务 · ' + price[job.mode]}
                  </button>
                )}
                {!job.download && (
                  <button disabled={disabled} onClick={() => void act('cancel', { id: job.id })}>
                    取消任务
                  </button>
                )}
              </div>
            )}
          </div>
        )}
        {error && (
          <p className="sp-warning" role="alert">
            {error}
          </p>
        )}
        <div className="sp-results">
          <b>高斯场景 · {state?.cards.length ?? 0}</b>
          {state?.cards.map((c) => (
            <div
              key={c.path}
              className="sp-item"
              data-selected={state.selected === c.path}
              onContextMenu={(e) => {
                e.preventDefault();
                setMenu(c);
                confirm(undefined);
              }}
            >
              <button
                className="sp-select"
                disabled={disabled}
                title={c.name}
                onClick={() => void act('select', { path: c.path })}
              >
                <Box />
                <span>
                  {loading === c.path ? '载入中… ' : ''}
                  {c.name}
                  {c.frames && (
                    <small>
                      {c.frames} 张 · {new Date(c.started!).toLocaleString()}
                      {c.region ? ' · 重点区域' : ''}
                    </small>
                  )}
                </span>
              </button>
              <button
                className="sp-more"
                aria-label={'导出 ' + c.name}
                onClick={(e) => {
                  e.stopPropagation();
                  setMenu(menu?.path === c.path ? undefined : c);
                  confirm(undefined);
                }}
              >
                <Download />
              </button>
              {menu?.path === c.path && (
                <div className="sp-menu">
                  {['spz', 'ply'].map((format) => (
                    <button
                      key={format}
                      disabled={locked}
                      onClick={() => void act('export', { path: c.path, format })}
                    >
                      导出 {format.toUpperCase()}…
                    </button>
                  ))}
                  {writable && (
                    <>
                      <button
                        disabled={disabled}
                        onClick={(e) => {
                          e.stopPropagation();
                          setName(c.name);
                          setDialog('rename');
                        }}
                      >
                        重命名…
                      </button>
                      <button
                        disabled={disabled}
                        onClick={(e) => {
                          e.stopPropagation();
                          setDialog('delete');
                        }}
                      >
                        删除…
                      </button>
                    </>
                  )}
                </div>
              )}
            </div>
          ))}
        </div>
      </section>
      {dialog && menu && (
        <div className="shade">
          <form
            className="sheet sp-form"
            onSubmit={(e) => {
              e.preventDefault();
              void act(dialog, { path: menu.path, name, confirm: true });
              setDialog(undefined);
              setMenu(undefined);
            }}
          >
            <h3>{dialog === 'delete' ? '删除这份高斯场景？' : '重命名高斯场景'}</h3>
            {dialog === 'delete' ? (
              <p>「{menu.name}」将从工程中删除，无法撤销。</p>
            ) : (
              <input autoFocus aria-label="名称" value={name} onChange={(e) => setName(e.target.value)} />
            )}
            <div className="sp-line">
              <button
                type="button"
                onClick={() => {
                  setDialog(undefined);
                  setMenu(undefined);
                }}
              >
                取消
              </button>
              <button className="primary" disabled={dialog === 'rename' && !name.trim()}>
                {dialog === 'delete' ? '确认删除' : '保存'}
              </button>
            </div>
          </form>
        </div>
      )}
      {editing && region && (
        <section className="vf-splats sp-region" aria-label="重点区域">
          <div className="sp-line">
            <strong>重点区域</strong>
            <span className="spacer" />
            <button title="撤销区域编辑" disabled={!state?.undo || disabled} onClick={() => void act('undo')}>
              <Undo2 />
            </button>
            <button title="重做区域编辑" disabled={!state?.redo || disabled} onClick={() => void act('redo')}>
              <Redo2 />
            </button>
            <button className="on" disabled={disabled} onClick={() => setEditing(false)}>
              完成
            </button>
          </div>
          {rows.map((label, k) => (
            <div key={label}>
              <b>
                {label} · {k === 2 ? '°' : 'm'}
              </b>
              <div className="sp-line sp-numbers">
                {axes.map((axis, a) => (
                  <Numeric
                    key={axis}
                    r={region}
                    i={k * 3 + a}
                    disabled={disabled}
                    preview={(r) => {
                      setPreview(r);
                      api()?.previewSplatRegion(r ?? state?.region);
                    }}
                    save={(r) => void act('region', { region: r })}
                  />
                ))}
              </div>
            </div>
          ))}
          <p>左右拖动数值，Shift 快调，Alt 微调。</p>
          <div className="sp-line">
            <button disabled={disabled} onClick={() => fit('view')}>
              适配视图
            </button>
            <button disabled={disabled} onClick={() => fit('scene')}>
              适配场景
            </button>
            <button disabled={disabled} onClick={() => void act('region', { region: null })}>
              移除
            </button>
          </div>
        </section>
      )}
    </>
  );
}
