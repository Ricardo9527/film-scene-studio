import { SeedInput } from './SeedInput';
import React, { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { Copy, Check, Trash2, Sparkles, RefreshCcw, X, ChevronDown, ChevronUp } from 'lucide-react';
import { formats, type SessionView } from '../native/contracts';
import { problem } from './cloud';

type Panel = { close: () => void; execute: (action: string, data?: any) => Promise<any> };
function Caption({ text }: { text: string }) {
  const [open, set] = useState(false);
  const fields = useMemo(() => {
    try {
      const o = JSON.parse(text);
      if (o && typeof o === 'object' && !Array.isArray(o)) return Object.entries(o);
    } catch {}
  }, [text]);
  const plain = (v: any): string =>
    Array.isArray(v)
      ? v.map(plain).join('、')
      : v && typeof v === 'object'
        ? Object.entries(v)
            .map(([k, t]) => k + ' · ' + plain(t))
            .join('\n')
        : String(v);
  return (
    <div className="render-caption">
      <div
        data-open={open}
        onClick={() => {
          if (!window.getSelection()?.toString()) set(!open);
        }}
      >
        {fields?.length
          ? fields.map(([name, v]) => (
              <section key={name}>
                <small>{name}</small>
                {name.toLowerCase() === 'tags' && Array.isArray(v)
                  ? v.map((t, i) => <span key={i}>{plain(t)}</span>)
                  : plain(v)}
              </section>
            ))
          : text}
      </div>
      <button onClick={() => set(!open)}>
        {open ? <ChevronUp /> : <ChevronDown />}
        {open ? '收起' : '展开完整描述'}
      </button>
    </div>
  );
}
export function RenderSettings({
  state,
  close,
  execute,
  writable,
  count,
}: Panel & { state: any; writable: boolean; count: number }) {
  const [draft, setDraft] = useState<string>(),
    [error, fail] = useState(''),
    [copied, copy] = useState(false);
  const text = useRef<HTMLTextAreaElement>(null);
  const { settings: s, saved, caption: job } = state;
  const dirty = draft !== undefined && draft !== s.prompt;
  const raw = draft ?? s.prompt;
  useLayoutEffect(() => {
    if (text.current) {
      text.current.style.height = 'auto';
      text.current.style.height = text.current.scrollHeight + 3 + 'px';
    }
  }, [raw]);
  const persist = async (action: string, data: any) => {
    fail('');
    try {
      await execute(action, data);
      setDraft(undefined);
    } catch (e) {
      fail(problem(e));
    }
  };
  const setting = (patch: any) => persist('settings', patch);
  const blocked =
    !job && (count < 1 || count > 32) ? '需启用 1–32 张参考照片' : state.append ? '请先完成照片定位' : '';
  const label = job?.running ? '生成中' : saved?.stale ? '需更新' : saved ? '已保存' : '未生成';
  const generate = job
    ? job.credits
      ? '重试 · ' + job.credits + ' 分'
      : '继续原任务'
    : (saved ? '重新生成' : '生成') + ' · 20 分';
  return (
    <div
      className="shade render-overlay"
      onClick={(e) => {
        if (e.target === e.currentTarget) close();
      }}
    >
      <section className="sheet render-settings" role="dialog" aria-label="提示词设置">
        <h3>
          提示词设置
          <div className="spacer" />
          <button aria-label="关闭提示词设置" onClick={close}>
            <X />
          </button>
        </h3>
        <div className="render-line">
          <b>场景描述</b>
          <small>{label}</small>
          <div className="spacer" />
          <button
            title={blocked || generate}
            aria-label={generate}
            disabled={!writable || !!blocked || (!!saved && dirty) || job?.running}
            onClick={() =>
              persist(job ? 'resume' : 'caption', {
                kind: 'caption',
                id: job?.id,
                credits: job?.credits ?? 20,
                confirmPaid: true,
              })
            }
          >
            {saved || job ? <RefreshCcw /> : <Sparkles />}
          </button>
          {saved && (
            <>
              <button
                title="复制完整描述"
                aria-label="复制完整描述"
                onClick={() =>
                  navigator.clipboard
                    .writeText(saved.text)
                    .then(() => copy(true))
                    .catch((e) => fail(problem(e)))
                }
              >
                {copied ? <Check /> : <Copy />}
              </button>
              <button
                title="清除完整描述"
                aria-label="清除完整描述"
                disabled={!writable}
                onClick={() => setting({ clearCaption: true, ...(dirty ? { prompt: draft } : {}) })}
              >
                <Trash2 />
              </button>
            </>
          )}
        </div>
        <textarea
          ref={text}
          aria-label="场景提示词"
          placeholder="描述场景、氛围和光线…"
          value={raw}
          readOnly={!writable}
          onChange={(e) => setDraft(e.target.value)}
          onBlur={() => {
            if (!saved && dirty) void setting({ prompt: draft });
          }}
        />
        {saved && dirty && (
          <div className="render-line">
            <button className="primary" onClick={() => setting({ prompt: draft, clearCaption: true })}>
              清除并编辑
            </button>
            <button onClick={() => setDraft(undefined)}>保留描述</button>
          </div>
        )}
        {saved && <Caption text={saved.text} />}
        {saved?.stale && <p>导入照片已变化。渲染将沿用完整描述，直至重新生成或清除。</p>}
        {blocked && <p>{blocked}</p>}
        {job && (
          <p>
            {job.failure ?? job.phase ?? '描述任务待恢复'}{' '}
            <button disabled={!writable} onClick={() => persist('cancel', { kind: 'caption', id: job.id })}>
              移除任务
            </button>
          </p>
        )}
        <h4>生成设置</h4>
        <div className="render-config">
          <span>种子</span>
          <div>
            {['递增', '锁定'].map((label, i) => (
              <button
                key={i}
                disabled={!writable}
                aria-pressed={s.locked === !!i}
                onClick={() => setting({ locked: !!i })}
              >
                {label}
              </button>
            ))}
          </div>
          <SeedInput label="种子" value={s.seed} disabled={!writable} submit={(seed) => setting({ seed })} />
          <span style={{ gridColumn: '1 / span 2' }}>提示词增强</span>
          <input
            type="checkbox"
            aria-label="提示词增强"
            checked={!saved && s.enhance}
            disabled={!writable || !!saved}
            onChange={(e) => setting({ enhance: e.target.checked })}
          />
        </div>
        {error && (
          <p className="warning" role="alert">
            {error}
          </p>
        )}
      </section>
    </div>
  );
}
export type Intake = { files: File[]; anchor: { x: number; z: number; yaw: number } };
export function RenderCrop({ intake, view, close, execute }: Panel & { intake: Intake; view: SessionView }) {
  const { files, anchor } = intake;
  const [index, select] = useState(0),
    [positions, setPositions] = useState(files.map(() => [0.5, 0.5])),
    [format, setFormat] = useState(view.format);
  const [ratio, setRatio] = useState(1),
    [error, fail] = useState(''),
    [sending, wait] = useState(false);
  const urls = useMemo(() => files.map((f) => URL.createObjectURL(f)), [files]);
  useEffect(() => () => urls.forEach((u) => URL.revokeObjectURL(u)), [urls]);
  const [w, h] = formats[format] ?? formats['16:9'],
    fw = Math.min(1, w / h / ratio),
    fh = Math.min(1, (ratio * h) / w);
  const [x, y] = positions[index],
    drag = useRef<number[] | null>(null),
    credits = 2 * files.length;
  async function submit() {
    wait(true);
    const token = crypto.randomUUID();
    try {
      const staged = await Promise.allSettled(
        files.map(async (file, i) => {
          const im = new Image();
          im.src = urls[i];
          await im.decode();
          const iw = im.naturalWidth,
            ih = im.naturalHeight,
            width = Math.min(iw, (ih * w) / h),
            height = Math.min(ih, (iw * h) / w);
          const position = positions[i],
            canvas = document.createElement('canvas');
          canvas.width = w;
          canvas.height = h;
          const c = canvas.getContext('2d', { alpha: false })!;
          c.imageSmoothingQuality = 'high';
          c.drawImage(im, (iw - width) * position[0], (ih - height) * position[1], width, height, 0, 0, w, h);
          const png = await new Promise<Blob>((resolve, reject) =>
            canvas.toBlob((b) => (b ? resolve(b) : reject(Error('无法裁切照片。'))), 'image/png'),
          );
          await execute('stagePhoto', {
            token,
            index: i,
            photo: {
              original: new Uint8Array(await file.arrayBuffer()),
              crop: new Uint8Array(await png.arrayBuffer()),
              label: file.name,
              position,
            },
          });
        }),
      );
      const rejected = staged.find((item) => item.status === 'rejected');
      if (rejected) throw rejected.reason;
      await execute('append', { token, count: files.length, format, anchor, confirmPaid: true, credits });
      close();
    } catch (e) {
      await execute('discardPhotos', { token }).catch(() => {});
      fail(problem(e));
      wait(false);
    }
  }
  return (
    <div className="shade">
      <section role="dialog" aria-label="追加照片" className="sheet wide">
        <h3>
          添加照片 · {index + 1} / {files.length}
          <div className="spacer" />
          <button aria-label="关闭" disabled={sending} onClick={close}>
            <X />
          </button>
        </h3>
        <div className="intake">
          <div className="cropWell">
            <div className="cropSource">
              <img
                src={urls[index]}
                alt="裁切预览"
                draggable={false}
                onError={() => fail('无法读取照片，请检查格式。')}
                onLoad={(e) => setRatio(e.currentTarget.naturalWidth / e.currentTarget.naturalHeight)}
              />
              <div
                className="cropRect"
                style={{
                  left: (1 - fw) * x * 100 + '%',
                  top: (1 - fh) * y * 100 + '%',
                  width: fw * 100 + '%',
                  height: fh * 100 + '%',
                }}
                onPointerDown={(e) => {
                  e.currentTarget.setPointerCapture(e.pointerId);
                  drag.current = [e.clientX, e.clientY, x, y];
                }}
                onLostPointerCapture={() => (drag.current = null)}
                onPointerMove={(e) => {
                  if (!drag.current) return;
                  const [sx, sy, px, py] = drag.current,
                    r = e.currentTarget.parentElement!.getBoundingClientRect();
                  const clamp = (v: number) => Math.max(0, Math.min(1, v));
                  const p = [
                    fw < 1 ? clamp(px + (e.clientX - sx) / r.width / (1 - fw)) : 0.5,
                    fh < 1 ? clamp(py + (e.clientY - sy) / r.height / (1 - fh)) : 0.5,
                  ];
                  setPositions((old) => old.map((v, i) => (i === index ? p : v)));
                }}
              />
            </div>
          </div>
          <section>
            <label>
              画幅 · {w} × {h}
            </label>
            {view.frames.length ? (
              <b>{format} · 已锁定</b>
            ) : (
              <div className="formats">
                {Object.keys(formats).map((r) => (
                  <button key={r} className={r === format ? 'on' : ''} onClick={() => setFormat(r)}>
                    {r}
                  </button>
                ))}
              </div>
            )}
            <p>拖动白框调整构图。原图保存在工程里，上传框内照片估深。</p>
            <p>
              {files.length > 1
                ? '仅本次选中的照片参与联合估深，整组放在当前水平机位。'
                : '新机位以当前镜头前方 5 个单位为锚点。'}
            </p>
            <p>{files.length} 张照片，每张 2 分</p>
            {error && (
              <p role="alert" className="warning">
                {error}
              </p>
            )}
            <button className="primary" disabled={sending} onClick={submit}>
              {sending ? '正在准备' : '确认导入 · ' + credits}
            </button>
          </section>
        </div>
        <div className="cropStrip">
          {urls.map((url, i) => (
            <button key={url} onClick={() => select(i)} data-active={i === index}>
              <img src={url} alt={'裁切照片 ' + (i + 1)} />
              {i + 1}
            </button>
          ))}
        </div>
      </section>
    </div>
  );
}
