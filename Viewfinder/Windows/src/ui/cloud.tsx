import React, { useState, useEffect, useRef } from 'react';
import { X, KeyRound, ImagePlus, LoaderCircle } from 'lucide-react';
import {
  formats,
  type ImportInput,
  type ProjectView,
  type Selection,
  type TextRequest,
  type SessionView,
  type Progress,
} from '../native/contracts';
const api = window.desktop;
type Close = { close: () => void };
export const problem = (e: unknown) =>
  String(e instanceof Error ? e.message : e).replace(/^Error invoking remote method '[^']+': (Error: )?/, '');
function Panel({
  title,
  children,
  close,
  wide = false,
}: Close & { title: string; children: React.ReactNode; wide?: boolean }) {
  return (
    <div className="shade">
      <section className={'sheet' + (wide ? ' wide' : '')} role="dialog" aria-label={title}>
        <h3>
          {title}
          <div className="spacer" />
          <button aria-label="关闭" onClick={close}>
            <X />
          </button>
        </h3>
        {children}
      </section>
    </div>
  );
}
export function Keys({ close, onChange }: Close & { onChange?: () => void }) {
  const input = useRef<HTMLInputElement>(null);
  const [source, setSource] = useState(''),
    [directory, setDirectory] = useState('');
  async function location(action: 'scan' | 'reveal' | 'change' | 'reset') {
    try {
      const result = await api.library(action);
      setDirectory(result.directory);
      if (result.error) setNote(result.error);
      if (action !== 'scan') onChange?.();
    } catch (e) {
      setNote(problem(e));
    }
  }
  const [configured, setConfigured] = useState(false),
    [note, setNote] = useState(''),
    [waiting, setWaiting] = useState(false);
  useEffect(() => {
    void api.source().then(setSource);
    void location('scan');
    api
      .key('status')
      .then(setConfigured)
      .catch(() => setNote('无法读取密钥状态'));
  }, []);
  async function execute(action: 'save' | 'test' | 'remove') {
    setWaiting(true);
    setNote('');
    try {
      const result = api.key(action, action === 'save' ? input.current?.value : undefined);
      if (input.current) input.current.value = '';
      setConfigured(await result);
      setSource(await api.source());
      setNote(
        {
          save: '已使用系统安全存储加密保存。',
          test: '连接成功，密钥可访问项目素材。',
          remove: '已移除本机密钥。',
        }[action],
      );
    } catch (e) {
      setNote(problem(e));
    } finally {
      setWaiting(false);
    }
  }
  return (
    <Panel title="Atlas 设置" close={close}>
      <label>
        <KeyRound />
        API Key · {source || '待配置'}
      </label>
      <input
        aria-label="Atlas API Key"
        type="password"
        ref={input}
        autoComplete="off"
        placeholder={configured ? '输入新密钥以替换' : '输入项目密钥'}
      />
      <p>密钥由本机系统加密保存。连接测试只查询一条素材记录。</p>
      <p role="status">{note}</p>
      <div className="sheetActions">
        <button disabled={!configured || waiting} onClick={() => execute('remove')}>
          移除密钥
        </button>
        <button disabled={source === '待配置' || waiting} onClick={() => execute('test')}>
          测试连接
        </button>
        <button className="primary" disabled={waiting} onClick={() => execute('save')}>
          保存密钥
        </button>
      </div>
      <hr />
      <h4>默认项目位置</h4>
      <p className="location">{directory}</p>
      <div className="sheetActions">
        <button onClick={() => location('reveal')}>显示目录</button>
        <button onClick={() => location('reset')}>恢复默认</button>
        <button onClick={() => location('change')}>更改位置…</button>
      </div>
    </Panel>
  );
}
type IntakeProps = Close & {
  empty?: () => void;
  append?: boolean;
  initial?: string[];
  submit: (input: ImportInput) => Promise<void>;
  mount?: (p: ProjectView, automatic: boolean) => Promise<void>;
  candidate?: { src: string; format: string; name: string };
};
function FormatPicker({ format, change }: { format: string; change: (r: string) => void }) {
  return (
    <div className="formats">
      {Object.keys(formats).map((r) => (
        <button key={r} className={format === r ? 'on' : ''} onClick={() => change(r)}>
          {r}
        </button>
      ))}
    </div>
  );
}
function Prompt({
  initial,
  submit,
  disabled,
}: {
  initial?: TextRequest;
  submit: (req: TextRequest) => Promise<void>;
  disabled?: boolean;
}) {
  const [req, set] = useState(initial ?? { prompt: '', format: '16:9', count: 1 }),
    [error, fail] = useState(''),
    [sending, wait] = useState(false);
  return (
    <section className="prompt">
      <label>场景提示词</label>
      <textarea
        aria-label="起始图提示词"
        placeholder="描述空间布局、材质、光线和观察方向"
        value={req.prompt}
        onChange={(e) => set({ ...req, prompt: e.target.value })}
      />
      <label>画幅</label>
      <FormatPicker format={req.format} change={(format) => set({ ...req, format })} />
      <label>候选张数</label>
      <div className="formats">
        {[1, 2, 4].map((count) => (
          <button
            key={count}
            className={count === req.count ? 'on' : ''}
            onClick={() => set({ ...req, count })}
          >
            {count} 张
          </button>
        ))}
      </div>
      <p>本轮提交场景提示词，预计 {req.count * 40} 分。选图后的估深和描述单独确认。</p>
      {error && <p className="warning">{error}</p>}
      <button
        className="primary"
        disabled={disabled || sending || !req.prompt.trim()}
        onClick={async () => {
          wait(true);
          fail('');
          try {
            await submit(req);
          } catch (e) {
            fail(problem(e));
          } finally {
            wait(false);
          }
        }}
      >
        生成候选图
      </button>
    </section>
  );
}
export function TextStart({
  view,
  progress,
  report,
}: {
  view: SessionView;
  progress?: Progress;
  report: (s: string) => void;
}) {
  const history = view.textImages!;
  const [choice, select] = useState<Selection | undefined>(history.selected),
    [cropping, setCropping] = useState(false);
  const version = history.versions.find((v) => v.id === choice?.version),
    selected = choice && version?.candidates?.[choice.index];
  const src = (path: string) =>
    '/viewport/' + view.token + '/references/' + path.split('/').map(encodeURIComponent).join('/');
  const waiting = !!progress && !progress.finished;
  return (
    <div className="textStart">
      <div className="rounds">
        {history.versions.map((v, i) => (
          <section key={v.id}>
            <h3>
              第 {i + 1} 轮 · {v.request.format} · {v.request.count} 张
            </h3>
            <p>{v.request.prompt}</p>
            {v.failure && <p className="warning">{v.failure}</p>}
            <div className="candidates">
              {v.candidates?.map((c, index) => (
                <button
                  key={index}
                  aria-label={'第 ' + (i + 1) + ' 轮候选 ' + (index + 1)}
                  disabled={waiting}
                  data-active={choice?.version === v.id && choice.index === index}
                  onClick={async () => {
                    const next = { version: v.id, index };
                    try {
                      await api.selectText(view.token, next);
                      select(next);
                    } catch (e) {
                      report(problem(e));
                    }
                  }}
                >
                  <img src={src(c.original)} alt={c.promptUsed ?? v.request.prompt} />
                </button>
              ))}
            </div>
          </section>
        ))}
      </div>
      <section className="textControls">
        <Prompt
          initial={history.versions.at(-1)?.request}
          submit={(r) => api.text(view.token, r)}
          disabled={waiting}
        />
        <button disabled={waiting || !selected} onClick={() => setCropping(true)} className="primary">
          继续裁切所选图
        </button>
      </section>
      {cropping && selected && version && choice && (
        <Intake
          candidate={{ src: src(selected.original), format: version.request.format, name: view.name }}
          close={() => setCropping(false)}
          submit={async (input) => {
            await api.acceptText(view.token, choice, input);
            setCropping(false);
          }}
        />
      )}
    </div>
  );
}
export function Intake({
  close,
  submit,
  mount,
  candidate,
  empty,
  append = false,
  initial = [],
}: IntakeProps) {
  const [mode, setMode] = useState<'single' | 'multi' | 'text'>(initial.length > 1 ? 'multi' : 'single');
  const [photos, setPhotos] = useState<string[]>(initial.length > 1 ? initial : []),
    [index, setIndex] = useState(0),
    [positions, setPositions] = useState<number[][]>(initial.map(() => [0.5, 0.5]));
  const multi = mode === 'multi';
  const image = useRef<HTMLImageElement>(null),
    drag = useRef<number[] | null>(null);
  const [single, setSrc] = useState(candidate?.src ?? (initial.length === 1 ? initial[0] : '')),
    [format, setFormat] = useState(candidate?.format ?? '16:9'),
    [name, setName] = useState(candidate?.name ?? (initial.length > 1 ? '多图重建' : '单图取景'));
  const src = multi ? photos[index] : single;
  const [singlePosition, setSinglePosition] = useState([0.5, 0.5]);
  const position = multi ? (positions[index] ?? [0.5, 0.5]) : singlePosition;
  function setPosition(p: number[]) {
    if (!multi) setSinglePosition(p);
    else setPositions((old) => old.map((v, i) => (i === index ? p : v)));
  }
  const [ratio, setRatio] = useState(1),
    [caption, setCaption] = useState(true);
  const [error, setError] = useState(''),
    [waiting, setWaiting] = useState(false);
  const [w, h] = formats[format],
    fw = Math.min(1, w / h / ratio),
    fh = Math.min(1, (ratio * h) / w);
  const left = (1 - fw) * position[0],
    top = (1 - fh) * position[1];
  async function choose() {
    try {
      if (multi) {
        const urls = await api.choosePhotos();
        if (urls.length) {
          setPhotos(urls);
          setPositions(urls.map(() => [0.5, 0.5]));
          setIndex(0);
          setError('');
        }
        return;
      }
      const data = await api.choosePhoto();
      if (data) {
        setSrc(data);
        setPosition([0.5, 0.5]);
        setError('');
      }
    } catch (e) {
      setError(problem(e));
    }
  }
  async function confirm() {
    if (!image.current || !image.current.naturalWidth) return;
    setWaiting(true);
    try {
      function render(im: HTMLImageElement, p: number[]) {
        const iw = im.naturalWidth,
          ih = im.naturalHeight;
        const width = Math.min(iw, (ih * w) / h),
          height = Math.min(ih, (iw * h) / w);
        const canvas = document.createElement('canvas');
        canvas.width = w;
        canvas.height = h;
        const ctx = canvas.getContext('2d', { alpha: false })!;
        ctx.imageSmoothingQuality = 'high';
        ctx.drawImage(im, (iw - width) * p[0], (ih - height) * p[1], width, height, 0, 0, w, h);
        return canvas.toDataURL('image/png');
      }
      if (multi) {
        await Promise.all(
          photos.map(async (url, i) => {
            const im = new Image();
            im.src = url;
            await im.decode();
            await api.stageCrop(url, { crop: render(im, positions[i]), position: positions[i] });
          }),
        );
        const project = await api.createMulti(name, format, photos, append);
        if (project) await mount!(project, true);
      } else await submit({ format, name, position, caption, crop: render(image.current, position) });
    } catch (e) {
      setError(problem(e));
    } finally {
      setWaiting(false);
    }
  }
  return (
    <Panel title={candidate ? '裁切候选图' : append ? '新建会话' : '新建工程'} close={close} wide>
      {!candidate && (
        <div className="tabs">
          {(['multi', 'single', 'text'] as const).map((m, i) => (
            <button
              key={m}
              className={mode === m ? 'on' : ''}
              disabled={waiting}
              onClick={() => {
                setMode(m);
                setName(['多图重建', '单图取景', '文字取景'][i]);
                setError('');
              }}
            >
              {['多图重建', '从单图开始', '从文字开始'][i]}
            </button>
          ))}
          <div className="spacer" />
          {!append && <button onClick={empty}>新建空项目</button>}
          {(['references', 'splats'] as const).map((kind, i) => (
            <button
              key={kind}
              onClick={async () => {
                try {
                  const p = await api.createFromAsset(kind, append);
                  if (p) await mount!(p, false);
                } catch (e) {
                  setError(problem(e));
                }
              }}
            >
              {i ? '从 SPZ 新建' : '从 ZIP 新建'}
            </button>
          ))}
        </div>
      )}
      {mode === 'text' ? (
        <div className="textNew">
          <label>会话名称</label>
          <input value={name} onChange={(e) => setName(e.target.value)} />
          <Prompt
            submit={async (request) => {
              const p = await api.createText(name, request, append);
              if (p) await mount!(p, true);
            }}
          />
          {error && <p className="warning">{error}</p>}
        </div>
      ) : (
        <>
          <div className="intake">
            <div className="cropWell">
              {src ? (
                <div className="cropSource">
                  <img
                    ref={image}
                    draggable={false}
                    key={src}
                    src={src}
                    alt="裁切预览"
                    onLoad={(e) => {
                      const im = e.currentTarget;
                      setRatio(im.naturalWidth / im.naturalHeight);
                    }}
                    onError={() => setError('无法解码照片，请重新选择。')}
                  />
                  <div
                    className="cropRect"
                    style={{
                      left: left * 100 + '%',
                      top: top * 100 + '%',
                      width: fw * 100 + '%',
                      height: fh * 100 + '%',
                    }}
                    onPointerDown={(e) => {
                      e.currentTarget.setPointerCapture(e.pointerId);
                      drag.current = [e.clientX, e.clientY, ...position];
                    }}
                    onPointerUp={() => (drag.current = null)}
                    onLostPointerCapture={() => (drag.current = null)}
                    onPointerMove={(e) => {
                      if (!drag.current) return;
                      const [x, y, px, py] = drag.current,
                        rect = e.currentTarget.parentElement!.getBoundingClientRect();
                      const clamp = (n: number) => Math.min(1, Math.max(0, n));
                      setPosition([
                        fw < 1 ? clamp(px + (e.clientX - x) / (rect.width * (1 - fw))) : 0.5,
                        fh < 1 ? clamp(py + (e.clientY - y) / (rect.height * (1 - fh))) : 0.5,
                      ]);
                    }}
                  />
                </div>
              ) : (
                <button onClick={choose}>
                  <ImagePlus />
                  {multi ? '选择 2–64 张照片' : '选择照片'}
                </button>
              )}
            </div>
            <section>
              <label>会话名称</label>
              <input disabled={!!candidate} value={name} onChange={(e) => setName(e.target.value)} />
              <label>
                画幅 · {w} × {h}
              </label>
              <FormatPicker
                format={format}
                change={(r) => {
                  setFormat(r);
                  setSinglePosition([0.5, 0.5]);
                  setPositions(photos.map(() => [0.5, 0.5]));
                }}
              />
              <p>
                {multi
                  ? '选择同一场景中有重叠的照片。点下方缩略图，逐张拖动白框调整构图。'
                  : '拖动白框确定构图。原图保存在本地工程，仅上传框内的 PNG。'}
              </p>
              {src && !candidate && <button onClick={choose}>更换照片</button>}
              {multi ? (
                <p>
                  {photos.length} 张裁切图将按顺序联合估深，前 {Math.min(photos.length, 16)} 张生成描述。估深{' '}
                  {photos.length * 2} 分，描述 20 分，预计 {photos.length * 2 + 20} 分。
                </p>
              ) : (
                <>
                  <label>
                    <input type="checkbox" checked={caption} onChange={(e) => setCaption(e.target.checked)} />
                    自动生成场景描述 · 20 分
                  </label>
                  <p>1 张照片估深 · 2 分。预计合计 {caption ? 22 : 2} 分，以 Atlas 结算为准。</p>
                </>
              )}
              {error && <p className="warning">{error}</p>}
              <button className="primary" disabled={!src || waiting} onClick={confirm}>
                {multi ? '确认联合估深' : '确认导入并估深'}
              </button>
            </section>
          </div>
          {multi && (
            <div className="cropStrip">
              {photos.map((p, i) => (
                <button
                  key={p}
                  aria-label={'裁切照片 ' + (i + 1)}
                  data-active={i === index}
                  onClick={() => setIndex(i)}
                >
                  <img src={p} alt="" />
                  {i + 1}
                </button>
              ))}
            </div>
          )}
        </>
      )}
    </Panel>
  );
}
export function TaskBar({
  progress: p,
  token,
  report,
}: {
  progress: Progress;
  token: string;
  report: (s: string) => void;
}) {
  function act(action: 'cancel' | 'resume') {
    void api.task(token, action).catch((e) => report(problem(e)));
  }
  return (
    <div className="task" role="status">
      {p.running && <LoaderCircle className="spin" />}
      <span title={p.operation}>
        {p.phase}
        {p.error ? ' · ' + p.error : ''}
      </span>
      {!p.finished && !p.running && (
        <button className="primary" onClick={() => act('resume')}>
          继续处理
        </button>
      )}
      {!p.finished && <button onClick={() => act('cancel')}>取消任务</button>}
    </div>
  );
}
