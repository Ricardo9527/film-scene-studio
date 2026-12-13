import React, { useEffect, useState, useRef } from 'react';
import { Download, Eye, EyeOff, FilePlus2, ImagePlus, Redo2, Trash2, Undo2, X } from 'lucide-react';
import { Euler, Quaternion } from 'three';
import type { Desktop, Frame, SessionView } from '../native/contracts';
import './references.css';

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
interface Status {
  undo: boolean;
  redo: boolean;
  locked: number[];
  splats: number;
  versions: { label: string; path: string }[][];
}
interface Report {
  frames: number;
  splats: number;
  failures: string[];
  path: string;
}
const degrees = 180 / Math.PI;
function calibration(f: Frame) {
  const { extrinsics: e, intrinsics: k } = f.camera;
  const angles = new Euler().setFromQuaternion(new Quaternion().fromArray(e.quaternion).normalize(), 'ZYX');
  return [
    ...e.position,
    angles.x * degrees,
    angles.y * degrees,
    angles.z * degrees,
    k.fx,
    k.fy,
    k.cx,
    k.cy,
    1,
  ];
}

function Numbers({
  frame,
  apply,
  disabled,
}: {
  frame: Frame;
  apply: (payload: any) => void;
  disabled: boolean;
}) {
  const initial = calibration(frame),
    display = initial.map((v) => String(+v.toPrecision(9)));
  const [values, setValues] = useState(display);
  const changed = values.some((v, i) => v !== display[i]);
  const numbers = values.map((v, i) => (v === display[i] ? initial[i] : Number(v)));
  const valid =
    values.every((v, i) => v.trim() && Number.isFinite(numbers[i])) &&
    numbers[6] > 0 &&
    numbers[7] > 0 &&
    numbers[10] > 0;
  function submit(event: React.FormEvent) {
    event.preventDefault();
    if (!valid || disabled || !changed) return;
    const [x, y, z, rx, ry, rz, fx, fy, cx, cy, scale] = numbers;
    const rotation = numbers.slice(3, 6).some((v, i) => v !== initial[3 + i]);
    const quaternion = rotation
      ? new Quaternion().setFromEuler(new Euler(rx / degrees, ry / degrees, rz / degrees, 'ZYX')).toArray()
      : frame.camera.extrinsics.quaternion;
    apply({ position: [x, y, z], quaternion, fx, fy, cx, cy, scale });
  }
  const input = (title: string, offset: number, labels: string[]) => (
    <div className="ref-fields">
      <span>{title}</span>
      {labels.map((label, i) => (
        <label key={label}>
          {label}
          <input
            aria-label={title + ' ' + label}
            type="number"
            step="any"
            value={values[offset + i]}
            onChange={(event) => setValues(values.map((v, j) => (j === offset + i ? event.target.value : v)))}
          />
        </label>
      ))}
    </div>
  );
  return (
    <form onSubmit={submit}>
      <fieldset disabled={disabled}>
        {input('位置', 0, ['X', 'Y', 'Z'])}
        {input('旋转 °', 3, ['X', 'Y', 'Z'])}
        {input('焦距 px', 6, ['fx', 'fy'])}
        {input('主点 px', 8, ['cx', 'cy'])}
        {input('深度', 10, ['倍率'])}
        <div className="ref-line">
          <small>
            {frame.camera.intrinsics.width} × {frame.camera.intrinsics.height} · RUB
          </small>
          <span className="spacer" />
          <button type="button" disabled={!changed} onClick={() => setValues(display)}>
            重置
          </button>
          <button className="primary" disabled={!changed || !valid}>
            应用校准
          </button>
        </div>
      </fieldset>
    </form>
  );
}

export function References({ view, writable, api, reload, report, close, hidden, progress }: Props) {
  const call = (action: string, data?: any) => window.desktop.references(view.token, action, data);
  const [status, setStatus] = useState<Status>(),
    [busy, setBusy] = useState(false),
    pending = useRef(false);
  const [summary, setSummary] = useState<Report>(),
    [includeHidden, setIncludeHidden] = useState(false);
  const [spatial, setSpatial] = useState(view.frames.length > 0),
    [splats, setSplats] = useState(true);
  const [selected, setSelected] = useState<number[]>(
    () =>
      api()?.getState()?.selectedFrames ??
      view.cameraState?.selectedFrames ??
      (view.frames.length ? [0] : []),
  );
  const blocked = !writable || !!(progress && !progress.finished && !progress.cancelled);
  const ids = view.frames.map((_, i) => i);
  const current = selected.at(-1) ?? -1,
    frame = view.frames[current],
    anyLocked = selected.some((i) => status?.locked.includes(i));
  const disabled = blocked || busy || !status;
  const fail = (e: unknown) =>
    report(
      String(e instanceof Error ? e.message : e).replace(
        /^Error invoking remote method '[^']+': (Error: )?/,
        '',
      ),
    );
  async function run(action: string, data?: any) {
    if (pending.current) return;
    pending.current = true;
    setBusy(true);
    report('');
    setSummary(undefined);
    try {
      const result = await call(action, data);
      if (result && action === 'export') setSummary(result);
      else if (result) reload();
    } catch (e) {
      if (action === 'edit')
        api()?.applyFrames?.(
          data.changes.map((c: any) => ({ index: c.index, ...view.frames[c.index].camera.extrinsics })),
        );
      fail(e);
    } finally {
      pending.current = false;
      setBusy(false);
    }
  }
  function remove(indices: number[]) {
    if (
      indices.length &&
      window.confirm('从空间参考移除 ' + indices.length + ' 张照片？原图会保留在查看结果中。')
    )
      void run('remove', { indices });
  }
  useEffect(() => {
    let live = true;
    call('status')
      .then((s) => {
        if (live) setStatus(s);
      })
      .catch(fail);
    return () => {
      live = false;
    };
  }, [view.token, hidden]);
  useEffect(() => {
    const locks = blocked || !status ? ids : status.locked;
    let viewport = api();
    viewport?.setScenePhotoLocks(locks);
    const listen = (event: Event) => {
      const d = (event as CustomEvent).detail;
      if (!d) return;
      if (!viewport && api()) {
        viewport = api();
        viewport?.setScenePhotoLocks(locks);
      }
      if (Array.isArray(d.selectedFrames))
        setSelected((old) => (old.join() === d.selectedFrames.join() ? old : d.selectedFrames));
      if (blocked || !status || pending.current) return;
      if (d.frameEdits?.length) void run('edit', { changes: d.frameEdits });
      if (d.deleteFrames?.length) remove(d.deleteFrames);
      if (d.toggleFrames?.length)
        void run('visibility', {
          indices: d.toggleFrames,
          hidden: !d.toggleFrames.some((i: number) => hidden.includes(i)),
        });
    };
    window.addEventListener('vf-viewport', listen);
    return () => {
      window.removeEventListener('vf-viewport', listen);
      viewport?.setScenePhotoLocks(ids);
    };
  }, [view.token, blocked, status, hidden]);
  useEffect(() => {
    const key = (event: KeyboardEvent) => {
      if (
        event.isComposing ||
        event.repeat ||
        event.defaultPrevented ||
        event.target instanceof HTMLInputElement ||
        event.target instanceof HTMLTextAreaElement ||
        document.querySelector('.shade,.lightbox')
      )
        return;
      if (event.code === 'Escape') {
        close();
        return;
      }
      if (disabled) return;
      if (event.ctrlKey || event.metaKey) {
        if (event.code === 'KeyZ' || event.code === 'KeyY') {
          event.preventDefault();
          const action = event.shiftKey || event.code === 'KeyY' ? 'redo' : 'undo';
          if (status[action]) void run(action);
        }
        return;
      }
      if (!selected.length) return;
      if (event.code === 'KeyH')
        void run('visibility', { indices: selected, hidden: !selected.some((i) => hidden.includes(i)) });
      if ((event.code === 'Backspace' || event.code === 'Delete') && !anyLocked) remove(selected);
    };
    window.addEventListener('keydown', key);
    return () => window.removeEventListener('keydown', key);
  });

  return (
    <section className="ref-panel" aria-label="空间参考管理">
      <div className="ref-line ref-title">
        <h3>空间参考</h3>
        <span>
          {view.frames.length - hidden.length} / {view.frames.length}
        </span>
        <span className="spacer" />
        <button title="撤销空间参考操作" disabled={disabled || !status?.undo} onClick={() => run('undo')}>
          <Undo2 />
        </button>
        <button title="重做空间参考操作" disabled={disabled || !status?.redo} onClick={() => run('redo')}>
          <Redo2 />
        </button>
        <button aria-label="关闭空间参考" onClick={close}>
          <X />
        </button>
      </div>
      <div className="ref-scroll">
        {!writable ? (
          <p>另存工作副本后可编辑空间参考。</p>
        ) : blocked ? (
          <p>任务完成后可编辑空间参考。</p>
        ) : null}
        <div className="ref-line">
          <button className="ref-fill" disabled={disabled} onClick={() => run('append')}>
            <FilePlus2 />
            追加 ZIP / SPZ
          </button>
          <button disabled={busy || !ids.length} onClick={() => setSelected(ids)}>
            全选
          </button>
        </div>
        {!!ids.length && (
          <>
            <div className="ref-grid">
              {view.frames.map((item, i) => (
                <button
                  title={item.label}
                  key={i}
                  aria-pressed={selected.includes(i)}
                  data-hidden={hidden.includes(i)}
                  onClick={(e) => {
                    if (e.ctrlKey || e.metaKey)
                      setSelected(selected.includes(i) ? selected.filter((v) => v !== i) : [...selected, i]);
                    else if (e.shiftKey && current >= 0)
                      setSelected(ids.slice(Math.min(i, current), Math.max(i, current) + 1));
                    else {
                      setSelected([i]);
                      api()?.recall(i);
                    }
                  }}
                >
                  <img
                    loading="lazy"
                    alt={item.label}
                    src={
                      '/viewport/' +
                      view.token +
                      '/references/' +
                      item.image.split('/').map(encodeURIComponent).join('/')
                    }
                  />
                  <span>
                    {i + 1}
                    {item.source === 'generated' ? ' ★' : ''}
                  </span>
                  {hidden.includes(i) && <EyeOff />}
                </button>
              ))}
            </div>
            <div className="ref-line">
              <span>已选 {selected.length}</span>
              <span className="spacer" />
              <button
                disabled={disabled || !selected.length}
                onClick={() =>
                  run('visibility', { indices: selected, hidden: !selected.some((i) => hidden.includes(i)) })
                }
              >
                {selected.some((i) => hidden.includes(i)) ? (
                  <>
                    <Eye />
                    启用
                  </>
                ) : (
                  <>
                    <EyeOff />
                    停用
                  </>
                )}
              </button>
              <button disabled={disabled || !selected.length || anyLocked} onClick={() => remove(selected)}>
                <Trash2 />
                移除
              </button>
            </div>
            <small>Ctrl 多选，Shift 连选。可在视口拖动机位手柄。</small>
          </>
        )}
        <details className="ref-export" open>
          <summary>导出 ZIP</summary>
          <label>
            <input
              type="checkbox"
              checked={spatial}
              disabled={!ids.length}
              onChange={(e) => setSpatial(e.target.checked)}
            />
            空间参考 · RGB、深度和机位
          </label>
          <label>
            <input
              type="checkbox"
              checked={includeHidden}
              disabled={!spatial || !hidden.length}
              onChange={(e) => setIncludeHidden(e.target.checked)}
            />
            包含已停用的 {hidden.length} 张
          </label>
          <label>
            <input
              type="checkbox"
              checked={!!status?.splats && splats}
              disabled={!status?.splats}
              onChange={(e) => setSplats(e.target.checked)}
            />
            已有 SPZ · {status?.splats ?? 0} 份
          </label>
          <button
            className="primary ref-fill"
            disabled={
              busy ||
              !((spatial && (includeHidden || ids.length > hidden.length)) || (splats && status?.splats))
            }
            onClick={() => run('export', { spatial, splats, includeHidden, hidden })}
          >
            <Download />
            导出空间参考包
          </button>
          {summary && (
            <div className="ref-summary" role="status">
              已导出 {summary.frames} 张参考、{summary.splats} 份 SPZ，失败 {summary.failures.length} 项。
              <p>{summary.path}</p>
              {summary.failures.map((s, i) => (
                <p key={i}>{s}</p>
              ))}
            </div>
          )}
        </details>
        {frame && selected.length === 1 && (
          <div className="ref-calibration">
            <div className="ref-line">
              <h3>{frame.label}</h3>
              <span className="spacer" />
              {anyLocked ? <span>已锁定</span> : null}
              <button disabled={disabled || anyLocked} onClick={() => run('replace', { index: current })}>
                <ImagePlus />
                替换画面
              </button>
            </div>
            <p>同尺寸图片沿用当前机位和深度。</p>
            {status?.versions[current]?.map((v) => (
              <button
                key={v.path}
                disabled={disabled || anyLocked}
                onClick={() => run('restore', { index: current, path: v.path })}
              >
                恢复 {v.label}
              </button>
            ))}
            <Numbers
              key={view.token + current}
              frame={frame}
              disabled={disabled || anyLocked}
              apply={(values) => run('edit', { changes: [{ index: current, ...values }] })}
            />
          </div>
        )}
        {busy && <p role="status">正在处理…</p>}
      </div>
    </section>
  );
}
