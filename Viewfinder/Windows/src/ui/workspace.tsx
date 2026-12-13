import React, { useEffect, useRef, useState } from 'react';
import type { ProjectView } from '../native/contracts';
import { X, Search } from 'lucide-react';
type Session = ProjectView['sessions'][number];
export function Hero({ session, enter }: { session?: Session; enter: () => void }) {
  const [source, setSource] = useState<{ url: string; pose?: unknown }>();
  const frame = useRef<HTMLIFrameElement>(null);
  useEffect(() => {
    let live = true;
    setSource(undefined);
    void window.desktop
      .preview(session?.id ?? '')
      .then((v) => {
        if (live && v) setSource(v);
      })
      .catch(() => {});
    return () => {
      live = false;
    };
  }, [session?.id, session?.cover]);
  useEffect(() => {
    const listen = (e: MessageEvent) => {
      if (!source || e.source !== frame.current?.contentWindow || e.origin !== location.origin) return;
      const d = e.data?.data;
      if (d?.error) setSource(undefined);
      if (d?.action === 'open') enter();
      if (d?.ready && source.pose)
        (frame.current?.contentWindow as any)?.homePreview?.setPose(source.pose, true, true);
    };
    window.addEventListener('message', listen);
    return () => window.removeEventListener('message', listen);
  });
  if (source) return <iframe ref={frame} title="首页 3D 预览" src={source.url} />;
  if (session?.cover)
    return (
      <img
        src={session.cover}
        alt={session.name}
        onDoubleClick={enter}
        onError={(e) => (e.currentTarget.hidden = true)}
      />
    );
  return <div className="emptyPreview" onDoubleClick={enter} />;
}
export function NameDialog({
  title,
  initial,
  close,
  submit,
}: {
  title: string;
  initial: string;
  close: () => void;
  submit: (name: string) => void;
}) {
  const [name, set] = useState(initial);
  return (
    <div className="shade">
      <form
        className="sheet"
        onSubmit={(e) => {
          e.preventDefault();
          if (name.trim()) submit(name.trim());
        }}
      >
        <h3>
          {title}
          <span className="spacer" />
          <button type="button" onClick={close}>
            <X />
          </button>
        </h3>
        <input
          autoFocus
          aria-label={title}
          value={name}
          onChange={(e) => set(e.target.value)}
          onFocus={(e) => e.target.select()}
          onKeyDown={(e) => {
            if (e.key === 'Escape') close();
          }}
        />
        <div className="sheetActions">
          <button type="button" onClick={close}>
            取消
          </button>
          <button disabled={!name.trim()} className="primary">
            确定
          </button>
        </div>
      </form>
    </div>
  );
}
export type Command = [string, () => void, string?];
export function Commands({ commands, close }: { commands: Command[]; close: () => void }) {
  const [search, set] = useState(''),
    [cursor, choose] = useState(0);
  const matches = commands.filter(([name, , key]) =>
    (name + ' ' + (key ?? '')).toLowerCase().includes(search.toLowerCase()),
  );
  const fire = (index: number) => {
    if (matches[index]) {
      close();
      matches[index][1]();
    }
  };
  useEffect(() => {
    document.querySelector('.commands .on')?.scrollIntoView({ block: 'nearest' });
  }, [cursor]);
  return (
    <div className="shade" onMouseDown={close}>
      <section
        role="dialog"
        aria-label="命令面板"
        className="sheet commands"
        onMouseDown={(e) => e.stopPropagation()}
      >
        <label>
          <Search />
          <input
            autoFocus
            placeholder="搜索命令"
            value={search}
            onChange={(e) => {
              set(e.target.value);
              choose(0);
            }}
            onKeyDown={(e) => {
              if (e.nativeEvent.isComposing) return;
              if (e.key === 'Escape') close();
              if (e.key === 'Enter') fire(cursor);
              if (['ArrowUp', 'ArrowDown'].includes(e.key)) {
                e.preventDefault();
                choose((cursor + (e.key === 'ArrowUp' ? -1 : 1) + matches.length) % (matches.length || 1));
              }
            }}
          />
        </label>
        {matches.map(([title, , key], i) => (
          <button
            key={title}
            className={i === cursor ? 'on' : ''}
            onMouseMove={() => choose(i)}
            onClick={() => fire(i)}
          >
            {title}
            <span className="spacer" />
            <small>{key}</small>
          </button>
        ))}
        {!matches.length && <p>没有匹配的命令</p>}
      </section>
    </div>
  );
}
export function Lens({ value, change }: { value: number; change: (n: number | null) => void }) {
  const start = useRef<{ x: number; value: number } | null>(null);
  const [text, set] = useState<string>();
  const apply = () => {
    if (text?.trim() && Number.isFinite(Number(text)))
      change(Math.max(10, Math.min(120, Math.round(Number(text)))));
    set(undefined);
  };
  return (
    <label
      className="fov"
      onPointerDown={(e) => {
        if (e.target instanceof HTMLInputElement) return;
        start.current = { x: e.clientX, value };
        e.currentTarget.setPointerCapture(e.pointerId);
      }}
      onPointerMove={(e) => {
        if (start.current) change(Math.round(start.current.value + (e.clientX - start.current.x) / 2));
      }}
      onLostPointerCapture={() => (start.current = null)}
    >
      FOV
      <input
        type="range"
        aria-label="垂直视场角"
        min={10}
        max={120}
        value={Math.round(value)}
        onChange={(e) => change(e.target.valueAsNumber)}
      />
      <input
        className="numeric"
        aria-label="输入视场角"
        value={text ?? Math.round(value)}
        inputMode="decimal"
        onFocus={(e) => e.target.select()}
        onChange={(e) => set(e.target.value)}
        onBlur={apply}
        onKeyDown={(e) => {
          if (e.key === 'Enter') e.currentTarget.blur();
          if (e.key === 'Escape') {
            set(undefined);
            e.currentTarget.select();
          }
        }}
      />
      °
    </label>
  );
}
export function Help({ tab, close, palette }: { tab: string; close: () => void; palette: () => void }) {
  const hints =
    tab === '视频'
      ? [
          'C 添加关键帧，空格播放或暂停，逗号和句号逐帧检查。',
          '把 FBX 或 World Labs JSON 拖入工作区。选取路径后可导出。',
        ]
      : tab === '重建'
        ? [
            '先启用至少两张标定照片。切到 Frames 可调整重点区域，切到 Splats 查看重建结果。',
            '右键结果可改名、导出或删除。',
          ]
        : [
            '单击缩略图回位，Ctrl 多选，Shift 连选，H 切换启用，逗号和句号切换照片。',
            'K 加机位，Shift + Enter 提交。通过提示词设置管理描述、种子和增强。',
          ];
  return (
    <section className="help sheet">
      <h3>
        {tab}帮助
        <span className="spacer" />
        <button onClick={close}>
          <X />
        </button>
      </h3>
      {hints.map((t) => (
        <p key={t}>{t}</p>
      ))}
      <p>左拖环绕，右拖平移，中键或 Alt + 左拖转头。滚轮变焦，Ctrl + 滚轮或捏合推拉。</p>
      <p>WASD 移动，Q / E 升降，方向键转向，[ ] 横滚。Shift 精调，跑动时空格跳跃。</p>
      <button onClick={palette}>命令面板　Ctrl + K</button>
    </section>
  );
}
