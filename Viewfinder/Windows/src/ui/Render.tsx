import React, { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Camera, Plus, X } from 'lucide-react';
import { formats, type SessionView, type Fields } from '../native/contracts';
import { RenderSettings, RenderCrop, type Intake } from './RenderPanels';
import { problem } from './cloud';
import './render.css';

type Common = { view: SessionView; writable: boolean; api: () => any; report: (s: string) => void };
type Props = Common & {
  reload: (pose?: Fields) => void;
  close?: () => void;
  hidden: number[];
  progress?: any;
  stageReadOnly?: () => void;
};
const call = (view: SessionView, action: string, data?: any) =>
  window.desktop.renderBatch(view.token, action, data);
const editable = (e: Event) => (e.target as Element)?.closest?.('input,textarea,[contenteditable],select');
const video = () => !!document.querySelector('.editor[data-tool="video"]');
const blocked = () =>
  !!document.querySelector('.shade,[role="dialog"],.editor[data-tool="replace"],.vf-replace');
function useStatus(view: SessionView, report: Common['report'], hidden?: number[]) {
  const [state, set] = useState<any>();
  useEffect(() => {
    let active = true;
    const event = (e: Event) => {
      const p = (e as CustomEvent).detail;
      if (p?.id === view.id && p.targets) set(p);
    };
    window.addEventListener('vf-render-progress', event);
    void call(view, 'status')
      .then((v) => {
        if (active) set(v);
      })
      .catch((e) => {
        if (active) report(problem(e));
      });
    return () => {
      active = false;
      window.removeEventListener('vf-render-progress', event);
    };
  }, [view.token, hidden?.join(',')]);
  return state;
}
function Timer({ started }: { started: string }) {
  const [, tick] = useState(0);
  useEffect(() => {
    const t = setInterval(() => tick((n) => n + 1), 1000);
    return () => clearInterval(t);
  }, []);
  const seconds = Math.max(0, Math.floor((Date.now() - Date.parse(started)) / 1000));
  return (
    <span className="render-time">
      ● {Math.floor(seconds / 60)}:{String(seconds % 60).padStart(2, '0')}
    </span>
  );
}
export function RenderTargets({ view, writable, api, report, selected }: Common & { selected?: string }) {
  const state = useStatus(view, report);
  const targets: any[] = writable && state ? state.targets : view.targets;
  const focused = useRef<HTMLDivElement>(null);
  useEffect(() => {
    focused.current?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
  }, [selected, targets.length]);
  const execute = (a: string, d: any) => call(view, a, d).catch((e) => report(problem(e)));
  return (
    <>
      {targets.map((t, i) => {
        const k = t.camera.intrinsics,
          name = (t.status === '暂存' ? '暂存机位 ' : '机位 ') + (i + 1);
        const paused = (t.batch && !t.running) || (state?.resumeCredits && i === 0),
          credits = t.credits ?? state?.resumeCredits;
        return (
          <div
            className="tile render-target"
            key={t.id}
            ref={selected === t.id ? focused : undefined}
            data-active={selected === t.id}
            data-running={!!t.running}
            style={{ width: Math.max(80, Math.round((84 * k.width) / k.height)) }}
          >
            <button
              className="render-recall"
              title={t.failure || t.phase || name}
              onClick={() => api()?.recallRender(t.id)}
            >
              {t.running ? <Timer started={t.started} /> : <Camera />}
              <span>{name}</span>
              <small>
                {t.status === '暂存'
                  ? ((Math.min(24, (36 * k.height) / k.width) * k.fy) / k.height).toFixed(1) + ' mm'
                  : t.status}
              </small>
            </button>
            {writable && (
              <button
                className="render-remove"
                aria-label={'删除' + name}
                title="移除该机位"
                onClick={() => execute('remove', { id: t.id })}
              >
                <X />
              </button>
            )}
            {writable && paused && (
              <button
                className="render-retry"
                title={t.failure || '继续渲染'}
                onClick={() =>
                  execute('resume', { kind: 'batch', id: state?.batch?.id, credits, confirmPaid: true })
                }
              >
                {credits ? (t.terminal ? '重试' : '继续') + ' · ' + credits : '继续'}
              </button>
            )}
          </div>
        );
      })}
    </>
  );
}

export function Render({ view, writable, api, report, hidden, reload, stageReadOnly }: Props) {
  const state = useStatus(view, report, hidden);
  const [settings, showSettings] = useState(false),
    [intake, setIntake] = useState<Intake>(),
    [duplicate, setDuplicate] = useState(false),
    [baseline, setBaseline] = useState<boolean>();
  const [viewport, setViewport] = useState<Window>(),
    input = useRef<HTMLInputElement>(null),
    sending = useRef(false);
  const last = useRef('');
  const targets = state?.targets;
  const count = view.frames.length - hidden.length;
  function sync() {
    const v = api();
    if (!v || !targets || !writable || !viewport) return;
    const sig = JSON.stringify(targets.map((t: any) => [t.id, t.running]));
    if (sig !== last.current) {
      last.current = sig;
      v.setRenderTargets(targets);
    }
  }
  useEffect(() => {
    sync();
  }, [targets, viewport]);
  const execute = (action: string, data: any = {}) =>
    call(view, action, { ...data, ...(['submit', 'caption'].includes(action) ? { hidden } : {}) });
  async function capture(stage: boolean) {
    if (
      sending.current ||
      !api() ||
      !state ||
      (stage && duplicate) ||
      (!stage && !state.staged && baseline === false)
    )
      return;
    if (!writable) {
      if (stage) stageReadOnly?.();
      return;
    }
    sending.current = true;
    try {
      const camera =
        stage || !state.staged ? api().renderCamera(...(formats[view.format] ?? formats['16:9'])) : undefined;
      const response = await execute(stage ? 'stage' : 'submit', {
        camera,
        confirmPaid: !stage,
        credits: state.credits,
      });
      if (response.stagedID) {
        api()?.setRenderTargets(response.targets);
        api()?.recallRender(response.stagedID);
      }
    } catch (e) {
      report(problem(e));
    } finally {
      sending.current = false;
    }
  }
  function receive(files: File[]) {
    if (!files.length || blocked()) return;
    if (!writable) return report('请先另存工作副本。');
    if (state?.append) return report('请先完成或取消当前追加任务。');
    if (files.length > 64) return report('请一次选择 1–64 张照片。');
    if (files.some((f) => !(/\.(png|jpe?g|webp)$/i.test(f.name) || /^image\/(png|jpeg|webp)$/i.test(f.type))))
      return report('请选择 JPEG、PNG 或 WebP 照片。');
    const anchor = api()?.intakeAnchor?.(files.length > 1);
    if (!anchor) return report('请等待取景框就绪。');
    setIntake({ files, anchor });
  }
  useEffect(() => {
    const onProgress = (e: Event) => {
      const p = (e as CustomEvent).detail;
      if (p?.id !== view.id) return;
      if (p.error) report(p.error);
      if (p.changed) {
        const pose = api()?.getState();
        const frame = p.added?.find((v: any) => v.id === pose?.renderTargetID);
        if (frame && pose) {
          delete pose.renderTargetID;
          pose.frameIndex = frame.index;
          pose.selectedFrames = [frame.index];
        }
        reload(pose);
      }
    };
    const remove = (id: string) => {
      if (writable) void execute('remove', { id }).catch((e) => report(problem(e)));
    };
    const read = (e: Event) => {
      const d = (e as CustomEvent).detail;
      if (typeof d.hasBaseline === 'boolean') setBaseline(d.hasBaseline);
      if (typeof d.duplicateRender === 'boolean') setDuplicate(d.duplicateRender);
      if (typeof d.focal === 'number' && !viewport) {
        const f = document.querySelector<HTMLIFrameElement>('iframe[title="取景器"]')?.contentWindow;
        if (f) setViewport(f);
      }
      if (d.files?.length && d.files.every((f: File) => /^image\//.test(f.type))) receive(d.files);
      if (blocked() || video()) return;
      if (d.shortcut === 'KeyK' && !d.shiftKey && !d.altKey && !d.ctrlKey && !d.metaKey) void capture(true);
      if (d.removeRender) remove(d.removeRender);
    };
    const key = (event: Event) => {
      const e = event as KeyboardEvent;
      if (e.isComposing || e.repeat || e.ctrlKey || e.metaKey || e.altKey) return;
      if (e.key === 'Escape' && settings) {
        showSettings(false);
        return;
      }
      if (editable(e) || blocked() || video()) return;
      if (e.shiftKey && e.key === 'Enter') {
        e.preventDefault();
        e.stopImmediatePropagation();
        void capture(false);
      }
      if (!e.shiftKey && event.currentTarget === window) {
        if (e.code === 'KeyK') {
          e.preventDefault();
          void capture(true);
        }
        if (['Backspace', 'Delete'].includes(e.code)) {
          const id = api()?.getState()?.renderTargetID;
          if (id) {
            e.preventDefault();
            e.stopImmediatePropagation();
            remove(id);
          }
        }
      }
    };
    const transfer = (event: Event) => {
      if (editable(event) || blocked()) return;
      const dt = (event as ClipboardEvent).clipboardData ?? (event as DragEvent).dataTransfer;
      if (!dt?.types.includes('Files')) return;
      if (event.type === 'dragover') {
        event.preventDefault();
        return;
      }
      const files = Array.from(dt.files);
      if (!files.some((f) => /^image\//.test(f.type) || /\.(png|jpe?g|webp)$/i.test(f.name))) return;
      event.preventDefault();
      event.stopImmediatePropagation();
      receive(files);
    };
    const choose = () => {
      if (!writable) return report('请先另存工作副本。');
      if (!state?.append) input.current?.click();
      else report('请先完成当前照片任务。');
    };
    const open = () => showSettings(true);
    const windows = viewport ? [window, viewport] : [window];
    for (const win of windows) {
      win.addEventListener('keydown', key, true);
      for (const name of ['drop', 'dragover', 'paste']) win.addEventListener(name, transfer, true);
    }
    window.addEventListener('vf-render-settings', open);
    window.addEventListener('vf-render-append', choose);
    window.addEventListener('vf-viewport', read);
    window.addEventListener('vf-render-progress', onProgress);
    return () => {
      for (const win of windows) {
        win.removeEventListener('keydown', key, true);
        for (const name of ['drop', 'dragover', 'paste']) win.removeEventListener(name, transfer, true);
      }
      window.removeEventListener('vf-render-settings', open);
      window.removeEventListener('vf-render-append', choose);
      window.removeEventListener('vf-viewport', read);
      window.removeEventListener('vf-render-progress', onProgress);
    };
  });
  const n = Math.max(1, state?.staged ?? 0),
    photo = state?.append;
  return (
    <div className="render-dock">
      <input
        hidden
        type="file"
        ref={input}
        multiple
        accept="image/png,image/jpeg,image/webp"
        onChange={(e) => {
          receive(Array.from(e.target.files ?? []));
          e.target.value = '';
        }}
      />
      <button
        className="render-stage"
        title={duplicate ? '已有相同机位' : '暂存当前构图 (K)'}
        disabled={duplicate || !state || !view.frames.length || (!writable && !stageReadOnly)}
        onClick={() => capture(true)}
      >
        <Plus />
        加机位
      </button>
      <div className="render-quote">
        <div>
          出图数量<b>{n} 张</b>
        </div>
        <div>
          预计消耗<b>{state?.credits ?? 50} 分</b>
        </div>
        <button
          className="primary"
          disabled={!writable || !count || !state || (!state.staged && baseline === false)}
          title={
            !state?.staged && baseline === false
              ? '请平移相机。仅转动或变焦无法恢复深度。'
              : (state?.staged ? '渲染 ' + n + ' 个机位' : '渲染当前机位') + ' (Shift + Enter)'
          }
          onClick={() => capture(false)}
        >
          渲染
        </button>
      </div>
      {photo && (
        <div className="render-intake-status" role="status">
          <span title={photo.failure}>{photo.failure || photo.phase || '照片估深已暂停'}</span>
          {!photo.running && (
            <button
              disabled={!writable}
              onClick={() =>
                execute('resume', {
                  kind: 'append',
                  id: photo.id,
                  credits: photo.credits,
                  confirmPaid: true,
                }).catch((e) => report(problem(e)))
              }
            >
              {photo.credits ? '重试 · ' + photo.credits : '继续处理'}
            </button>
          )}
          <button
            title="取消追加"
            disabled={!writable}
            onClick={() =>
              execute('cancel', { kind: 'append', id: photo.id }).catch((e) => report(problem(e)))
            }
          >
            <X />
          </button>
        </div>
      )}
      {settings &&
        state &&
        createPortal(
          <RenderSettings
            execute={execute}
            close={() => showSettings(false)}
            state={state}
            writable={writable}
            count={count}
          />,
          document.body,
        )}
      {intake &&
        createPortal(
          <RenderCrop execute={execute} close={() => setIntake(undefined)} intake={intake} view={view} />,
          document.body,
        )}
    </div>
  );
}
