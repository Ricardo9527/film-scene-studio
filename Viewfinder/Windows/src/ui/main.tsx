import { Hero, NameDialog, Commands, Help, Lens, type Command } from './workspace';
import { Render, RenderTargets } from './Render';
import { Scene } from './Scene';
import { Video } from './Video';
import { Replace } from './Replace';
import { Usage } from './Usage';
import type { ProjectIndex, Frame } from '../native/contracts';
import React, { useEffect, useRef, useState } from 'react';
import { createRoot } from 'react-dom/client';
import {
  Aperture,
  ArrowLeft,
  ChevronRight,
  ChevronLeft,
  Eye,
  EyeOff,
  FolderOpen,
  History,
  PanelRight,
  Scan,
  SlidersHorizontal,
  Move3d,
  Image as Picture,
  Camera as CameraIcon,
  Download,
  X,
  Plus,
  Save,
  House,
  RotateCcw,
} from 'lucide-react';
import type { Camera, Desktop, Draft, Fields, ProjectView, SessionView, Target } from '../native/contracts';
import { formats as sizes, type Progress } from '../native/contracts';
import { References } from './References';
import { Splats } from './Splats';
import { TextStart, Intake, Keys, TaskBar } from './cloud';
import './style.css';

interface Reading {
  fov: number;
  auto: boolean;
  focal: number;
  height: number;
  distance: number;
  gatePercent: number;
  selectedFrames: number[];
  frameIndex: number;
  duplicateRender: boolean;
  renderTargetID?: string;
}
interface Coverage {
  overlap: number | null;
  validFraction: number;
  depthPNG?: string;
  sources: { index: number; overlap: number; maskPNG: string }[];
}
interface Viewfinder {
  getState(): Fields;
  captureSnapshot(): string;
  stepPhoto(n: number): void;
  selectScenePhotos(ids: number[]): void;
  setState(state: Fields): void;
  configure(options: Fields): void;
  setFov(value: number | null): void;
  recall(index: number, modifiers?: Fields): void;
  recallRender(id: string): void;
  showAll(): void;
  clearSelection(): void;
  setRenderTargets(items: Target[]): void;
  setScenePhotoLocks(ids: number[]): void;
  setScenePhotoOrder(ids: number[]): void;
  renderCamera(width: number, height: number): Camera;
  setGatePercent(p: number | null): void;
  inspectorCoverage(i: number, hidden: number[]): Coverage;
  selectSplat(id: number, enabled: boolean): void;
}
declare global {
  interface Window {
    desktop: Desktop;
    viewfinder?: Viewfinder;
  }
}
const desktop = window.desktop;
const message = (e: unknown) =>
  String(e instanceof Error ? e.message : e).replace(/^Error invoking remote method '[^']+': (Error: )?/, '');
const pct = (value: number | null) => (value == null ? '—' : Math.round(100 * value) + '%');

const defaults = {
  overlay: true,
  frustums: true,
  points: true,
  cap: false,
  cull: true,
  frustumSize: 1,
  pointSize: 1,
  confidence: 10,
  mode: 'fly',
  invertMouse: false,
  invertTouch: false,
  flySpeed: 7,
  runSpeed: 3,
  eye: 1.7,
  jump: 0.5,
  objectSpace: false,
  centerPivot: false,
};
const photoURL = (s: SessionView, p: string) =>
  '/viewport/' + s.token + '/references/' + p.split('/').map(encodeURIComponent).join('/');
type Tool = 'references' | 'splats' | 'video' | undefined;
function App() {
  const [tool, setTool] = useState<Tool>();
  const [dialog, setDialog] = useState<
    'keys' | 'new' | 'append' | 'empty' | 'rename' | 'renameProject' | 'usage'
  >();
  const [library, setLibrary] = useState<ProjectIndex>();
  const [dropped, setDropped] = useState<string[]>([]);
  const [returned, setReturned] = useState<any>();
  const mcpDraft = useRef<unknown>(null);
  useEffect(() => {
    const update = (e: Event) => {
      mcpDraft.current = (e as CustomEvent).detail;
    };
    window.addEventListener('vf-replace-draft', update);
    return () => window.removeEventListener('vf-replace-draft', update);
  }, []);
  function scan() {
    void desktop
      .library('scan')
      .then(setLibrary)
      .catch((e) => setError(message(e)));
  }

  const autoStart = useRef('');
  const [project, setProject] = useState<ProjectView>(),
    [current, setCurrent] = useState<SessionView>();
  const [recent, setRecent] = useState<string[]>([]),
    [notice, setNotice] = useState(''),
    [error, setError] = useState(''),
    [busy, setBusy] = useState(false);
  const [selected, select] = useState('');
  useEffect(() => {
    scan();
  }, [recent]);
  const drafts = useRef(new Map<string, Draft>());
  const dirty = useRef(false);
  const sessions = project?.sessions.filter((s) => s.tool === 'viewfinder') ?? [];
  const featured = sessions.find((s) => s.id === selected) ?? sessions[0];
  useEffect(() => {
    desktop
      .recent()
      .then(setRecent)
      .catch((e) => setError(message(e)));
  }, []);
  useEffect(() => {
    if (!notice) return;
    const id = setTimeout(() => setNotice(''), 4200);
    return () => clearTimeout(id);
  }, [notice]);
  useEffect(() => {
    const closing = (event: BeforeUnloadEvent) => {
      if (dirty.current && !window.confirm('当前改动尚未另存。确定关闭工程？')) event.preventDefault();
    };
    window.addEventListener('beforeunload', closing);
    return () => window.removeEventListener('beforeunload', closing);
  }, []);
  async function run(operation: () => Promise<void>) {
    if (busy) return;
    setBusy(true);
    setError('');
    setNotice('');
    try {
      await operation();
    } catch (e) {
      setError(message(e));
    } finally {
      setBusy(false);
    }
  }
  function open(path?: string) {
    if (dirty.current && !window.confirm('当前改动尚未另存。确定切换工程？')) return;
    void run(async () => {
      const p = await desktop.open(path);
      if (!p) return;
      drafts.current.clear();
      dirty.current = false;
      setDialog(undefined);
      setTool(undefined);
      setProject(p);
      select(p.last ?? '');
      setCurrent(undefined);
      setRecent(await desktop.recent());
    });
  }
  function enter(id: string) {
    void run(async () => {
      const s = await desktop.session(id);
      select(id);
      setCurrent(s);
    });
  }
  function save() {
    void run(async () => {
      const file = await desktop.save([...drafts.current.values()]);
      if (file) {
        dirty.current = false;
        setNotice('已另存到 ' + file);
        setRecent(await desktop.recent());
      }
    });
  }
  async function mounted(p: ProjectView, id: string, automatic = false) {
    drafts.current.clear();
    dirty.current = false;
    setProject(p);
    select(id);
    setDialog(undefined);
    const next = await desktop.session(id);
    autoStart.current = automatic ? next.token : '';
    setRecent(await desktop.recent());
    setCurrent(next);
  }
  function changeProject(action: string, data: Record<string, unknown> = {}) {
    void run(async () => {
      const next = await desktop.manage(action, {
        token: project?.token,
        id: current?.id ?? featured?.id,
        ...data,
      });
      if (!next) return;
      setDialog(undefined);
      setProject(next);
      setReturned(undefined);
      if (action === 'enable') {
        dirty.current = false;
        drafts.current.clear();
        if (current) await mounted(next, current.id);
      }
      if (action === 'rename' && current) setCurrent({ ...current, name: String(data.name) });
      if (action === 'delete' || action === 'empty') {
        select(next.last ?? '');
        setCurrent(undefined);
        setTool(undefined);
        drafts.current.clear();
        dirty.current = false;
      }
      setRecent(await desktop.recent());
    });
  }
  function home() {
    if (!current || !project) return;
    void run(async () => {
      const viewport =
        document.querySelector<HTMLIFrameElement>('iframe[title=取景器]')?.contentWindow?.viewfinder;
      const draft: Draft = { id: current.id };
      if (viewport && current.scene !== 'empty') draft.pose = viewport.getState();
      const cover = project.writable && current.scene !== 'empty' ? viewport?.captureSnapshot() : undefined;
      if (!project.writable && draft.pose)
        drafts.current.set(current.id, { ...drafts.current.get(current.id), ...draft });
      const p = await desktop.finish(current.token, draft, cover);
      setProject(p);
      setReturned(undefined);
      setTool(undefined);
      setCurrent(undefined);
      setError('');
    });
  }
  function reload(pose?: Fields) {
    if (!current || !project) return;
    void run(async () => {
      if (pose && project.writable) await desktop.edit(current.token, { id: current.id, pose });
      const next = await desktop.session(current.id);
      setCurrent(next);
      setProject((await desktop.manage('current')) ?? project);
    });
  }
  useEffect(() => {
    (window as any).vfMcp = {
      get draft() {
        return mcpDraft.current;
      },
      route: current ? 'editor' : dialog ? 'draft' : 'home',
      token: current?.token,
      enter,
      home,
      reload,
      edit: (detail: any) => {
        setTool(undefined);
        setReturned(detail);
      },
    };
    return () => {
      delete (window as any).vfMcp;
    };
  });
  const receive = React.useEffectEvent(async (files: File[]) => {
    if (!files.length) return;
    try {
      const first = files[0];
      if (/\.(fbx|json)$/i.test(first.name)) {
        if (!current) throw Error('请先进入取景会话再导入路径。');
        window.dispatchEvent(new CustomEvent('vf-shell-import', { detail: first }));
        return;
      }
      if (/\.(spz|zip)$/i.test(first.name)) {
        if (files.length !== 1) throw Error('请单独导入一个 ZIP 或 SPZ。');
        const bytes = new Uint8Array(await first.arrayBuffer());
        if (current) {
          if (await desktop.importAsset(current.token, bytes, first.name)) reload();
          return;
        }
        if (dirty.current && !window.confirm('当前修改尚未另存。确定切换工程？')) return;
        const p = await desktop.dropped(first.name, bytes);
        if (p) await mounted(p, p.last ?? p.sessions[0].id);
        return;
      }
      if (current || (dialog && dialog !== 'new' && dialog !== 'append')) return;
      if (!files.every((f) => /^image\//.test(f.type) || /\.(png|webp|jpe?g)$/i.test(f.name))) return;
      const urls = await desktop.intake(
        await Promise.all(files.map(async (f) => new Uint8Array(await f.arrayBuffer()))),
      );
      setDropped(urls);
      setDialog(project?.writable ? 'append' : 'new');
    } catch (e) {
      setError(message(e));
    }
  });
  useEffect(() => {
    const forward = (e: Event) => {
      if ((e.target as HTMLElement)?.closest?.('input,textarea,[contenteditable]')) return;
      const transfer = (e as DragEvent).dataTransfer ?? (e as ClipboardEvent).clipboardData;
      if (!transfer?.types.includes('Files')) return;
      e.preventDefault();
      if (e.type !== 'dragover') void receive(Array.from(transfer.files));
    };
    const forwarded = (e: MessageEvent) => {
      if (
        e.origin === location.origin &&
        e.data?.data?.files &&
        e.source === document.querySelector('iframe')?.contentWindow
      )
        void receive(e.data.data.files);
    };
    for (const name of ['dragover', 'drop', 'paste']) window.addEventListener(name, forward);
    window.addEventListener('message', forwarded);
    return () => {
      for (const name of ['dragover', 'drop', 'paste']) window.removeEventListener(name, forward);
      window.removeEventListener('message', forwarded);
    };
  }, []);
  const systemOpen = React.useEffectEvent((command: string) => {
    if (command === ':usage') {
      setDialog('usage');
      return;
    }
    if (command === ':reveal') {
      changeProject('reveal');
      return;
    }
    if (command.startsWith(':recent:')) {
      open(command.slice(8));
      return;
    }
    if (command === ':video-import') {
      if (current) window.dispatchEvent(new Event('vf-shell-import'));
      else setError('请先进入取景会话。');
      return;
    }
    if (command === ':import') {
      if (current)
        void desktop
          .importAsset(current.token)
          .then((ok) => {
            if (ok) reload();
          })
          .catch((e) => setError(message(e)));
      else if (featured && project?.writable)
        void run(async () => {
          const view = await desktop.session(featured.id);
          if (await desktop.importAsset(view.token)) setProject((await desktop.manage('current')) ?? project);
        });
      else setDialog('new');
      return;
    }
    if (command === ':keys') {
      setDialog('keys');
      return;
    }
    if (command === ':open') {
      open();
      return;
    }
    if (command === ':save') {
      if (project) save();
      return;
    }
    if (dirty.current && !window.confirm('有尚未另存的修改，确定切换工程？')) return;
    if (command === ':new') {
      setDropped([]);
      setDialog('new');
      return;
    }
    void run(async () => {
      const next =
        command === ':references' || command === ':splats'
          ? await desktop.createFromAsset(command === ':references' ? 'references' : 'splats')
          : await desktop.openSystem(command);
      if (!next) return;
      setTool(undefined);
      const id =
        next.sessions.find((s) => s.id === next.last && s.tool === 'viewfinder')?.id ??
        next.sessions.find((s) => s.tool === 'viewfinder')?.id;
      if (id) await mounted(next, id);
      else {
        drafts.current.clear();
        dirty.current = false;
        setCurrent(undefined);
        setProject(next);
        setRecent(await desktop.recent());
      }
    });
  });
  useEffect(() => {
    const off = desktop.onOpen((command) => systemOpen(command));
    void desktop
      .takeOpen()
      .then((path) => {
        if (path) systemOpen(path);
      })
      .catch((e) => setError(message(e)));
    return off;
  }, []);
  const entries =
    library?.entries ?? recent.map((path) => ({ name: path.split(/[\\/]/).pop()!, path, recent: true }));
  const recentList = (
    <section className="recent">
      <h3>
        <History />
        工程目录
      </h3>
      {library?.error && <p className="warning">{library.error}</p>}
      {entries.map(({ path, name, recent }) => (
        <button key={path} title={path} onClick={() => open(path)}>
          <span>
            {name}
            <small>
              {recent ? '最近 · ' : ''}
              {path.split(/[\\/]/).pop()}　{path}
            </small>
          </span>
          <ChevronRight />
        </button>
      ))}
    </section>
  );
  const openButton = (
    <>
      <button onClick={() => setDialog('usage')}>历史消耗</button>
      <button onClick={() => setDialog('keys')}>Atlas 设置</button>
      <button
        onClick={() => {
          if (!dirty.current || window.confirm('有尚未另存的修改，确定切换工程？')) {
            setDropped([]);
            setDialog('new');
          }
        }}
      >
        <Plus />
        新建工程
      </button>
      <button className="primary" onClick={() => open()}>
        <FolderOpen />
        打开工程
      </button>
    </>
  );
  return (
    <>
      {current && project ? (
        <Editor
          key={current.token}
          tool={tool}
          setTool={setTool}
          project={project}
          view={current}
          draft={drafts.current.get(current.id)}
          automatic={autoStart.current === current.token}
          keys={() => setDialog('keys')}
          work={() =>
            void run(async () => {
              const next = await desktop.work([...drafts.current.values()]);
              if (next) await mounted(next, current.id);
            })
          }
          reload={reload}
          returned={returned}
          rename={(name) => changeProject('rename', { name })}
          enable={() => changeProject('enable', { drafts: [...drafts.current.values()] })}
          update={(d, changed) => {
            if (project.writable) {
              void desktop.edit(current.token, d).catch((e) => setError(message(e)));
              return;
            }
            drafts.current.set(current.id, d);
            if (changed) dirty.current = true;
          }}
          back={home}
          save={save}
          report={(s) => {
            if (s.startsWith('已导出') || s.startsWith('已保存')) {
              setNotice(s);
              setError('');
            } else setError(s);
          }}
          exportImage={(path) =>
            void run(async () => {
              const file = await desktop.exportImage(current.token, path);
              if (file) setNotice('已导出到 ' + file);
            })
          }
        />
      ) : project ? (
        <main className="home">
          <header>
            <Aperture />
            <button
              disabled={!project.writable}
              title="修改项目名称"
              onClick={() => setDialog('renameProject')}
            >
              {project.name}
            </button>
            <span className="muted">/</span>
            <span>Viewfinder</span>
            <div className="spacer" />
            {!project.writable ? (
              <button onClick={() => changeProject('enable', { drafts: [...drafts.current.values()] })}>
                原地编辑…
              </button>
            ) : (
              <button
                onClick={() => {
                  setDropped([]);
                  setDialog('append');
                }}
              >
                ＋ 新建会话
              </button>
            )}
            <button onClick={save}>
              <Save />
              另存副本
            </button>
            {openButton}
          </header>
          <div className="hero">
            <Hero session={featured} enter={() => featured && enter(featured.id)} />
            <section>
              {featured ? (
                <>
                  <small>Viewfinder</small>
                  <h1>{featured.name}</h1>
                  {project.writable && (
                    <div className="session-tools">
                      <button onClick={() => setDialog('rename')}>重命名会话</button>
                      <button onClick={() => changeProject('delete')}>删除会话…</button>
                    </div>
                  )}
                  <button className="primary" onClick={() => enter(featured.id)}>
                    进入取景 <ChevronRight />
                  </button>
                </>
              ) : (
                <>
                  <h1>工程中没有 Viewfinder 会话</h1>
                  {project.writable ? (
                    <button
                      className="primary"
                      onClick={() => {
                        setDropped([]);
                        setDialog('append');
                      }}
                    >
                      开始取景
                    </button>
                  ) : (
                    <button onClick={() => changeProject('enable')}>开启编辑</button>
                  )}
                </>
              )}
            </section>
            {entries.length > 0 && recentList}
          </div>
          <footer className="sessions">
            {project.sessions.map((s) => (
              <button
                key={s.id}
                disabled={s.tool !== 'viewfinder'}
                data-active={s.id === featured?.id}
                onClick={() => select(s.id)}
                onDoubleClick={() => enter(s.id)}
                title={s.name}
              >
                {s.cover ? (
                  <img src={s.cover} alt="" onError={(e) => (e.currentTarget.hidden = true)} />
                ) : (
                  <Move3d />
                )}
                <span>
                  {s.name}
                  <small>{s.tool === 'viewfinder' ? 'Viewfinder' : 'Chisel · 保留在工程中'}</small>
                </span>
              </button>
            ))}
          </footer>
        </main>
      ) : (
        <main className="start">
          <section>
            <Aperture size={42} />
            <h1>Film Scene</h1>
            <h2>Viewfinder</h2>
            {openButton}
          </section>
          {entries.length > 0 ? recentList : <p>打开本地 .filmscene 工程，继续取景。</p>}
        </main>
      )}
      {dialog === 'keys' && <Keys onChange={scan} close={() => setDialog(undefined)} />}
      {dialog === 'usage' && <Usage close={() => setDialog(undefined)} />}
      {(dialog === 'empty' || dialog === 'rename' || dialog === 'renameProject') && (
        <NameDialog
          title={dialog === 'empty' ? '新建空项目' : dialog === 'rename' ? '重命名会话' : '修改项目名称'}
          initial={
            dialog === 'empty' ? '' : dialog === 'rename' ? (featured?.name ?? '') : (project?.name ?? '')
          }
          submit={(name) => changeProject(dialog, { name })}
          close={() => setDialog(undefined)}
        />
      )}
      {(dialog === 'new' || dialog === 'append') && (
        <Intake
          key={dropped[0]}
          initial={dropped}
          append={dialog === 'append'}
          empty={() => setDialog('empty')}
          mount={async (p, automatic) => {
            setTool(undefined);
            await mounted(p, p.last ?? p.sessions[0].id, automatic);
          }}
          close={() => setDialog(undefined)}
          submit={async (input) => {
            const p = await desktop.create(input, dialog === 'append');
            if (p) await mounted(p, p.last!, true);
          }}
        />
      )}
      {busy && <div className="busy">正在处理文件…</div>}
      {(error || notice) && (
        <div className={'toast ' + (error ? 'warning' : '')} role="status">
          {error || notice}
          <button
            aria-label="关闭提示"
            onClick={() => {
              setError('');
              setNotice('');
            }}
          >
            <X />
          </button>
        </div>
      )}
    </>
  );
}

type Props = {
  tool: Tool;
  setTool: (value: Tool) => void;
  automatic: boolean;
  returned?: any;
  rename: (name: string) => void;
  enable: () => void;
  keys: () => void;
  work: () => void;
  reload: (pose?: Fields) => void;
  project: ProjectView;
  view: SessionView;
  draft?: Draft;
  update: (value: Draft, changed: boolean) => void;
  back: () => void;
  save: () => void;
  report: (error: string) => void;
  exportImage: (path: string) => void;
};
function Editor({
  tool,
  setTool,
  automatic,
  returned,
  rename,
  enable,
  keys,
  work,
  reload,
  project,
  view: session,
  draft,
  update,
  back,
  save,
  report,
  exportImage,
}: Props) {
  const [tree, setTree] = useState(false),
    [palette, setPalette] = useState(false),
    [help, setHelp] = useState(false),
    [title, setTitle] = useState<string>();
  const [scene, setScene] = useState<{
    order: number[];
    frames: Frame[];
    hidden: number[];
    locks: number[];
    canUndo: boolean;
    canRedo: boolean;
    selection: number[];
  }>();
  const [tasks, setTasks] = useState<Record<string, any>>({});
  useEffect(() => {
    let live = true;
    desktop
      .renderBatch(session.token, 'status')
      .then((state) => {
        if (live) setTasks((o) => (o.render ? o : { ...o, render: state }));
      })
      .catch((e) => report(message(e)));
    return () => {
      live = false;
    };
  }, [session.token]);
  const queuedImport = useRef<{ file?: File } | undefined>(undefined);
  const s = scene?.frames?.length === session.frames.length ? { ...session, frames: scene.frames } : session;
  const frame = useRef<HTMLIFrameElement>(null),
    ready = useRef(false);
  const initialPose = useRef('');
  const changes = useRef<Draft>(draft ?? { id: s.id });
  const [reading, setReading] = useState<Reading>(),
    [options, setOptions] = useState(() => {
      try {
        return { ...defaults, ...JSON.parse(localStorage.getItem('vf-options') ?? '{}') } as typeof defaults;
      } catch {
        return defaults;
      }
    });
  const [hidden, setHidden] = useState(draft?.hidden ?? s.hidden),
    [added, setAdded] = useState(draft?.cameras ?? []);
  const [inspector, setInspector] = useState(innerWidth >= 1100),
    [menu, setMenu] = useState(false);
  const [splatProgress, setSplatProgress] = useState<{ pending?: boolean; running?: boolean }>();
  useEffect(() => {
    let active = true;
    if (s.hasSplat || project.writable)
      desktop
        .splats(s.token, 'list')
        .then((list) => {
          if (active) setSplatProgress(list.job);
        })
        .catch((e) => {
          if (active) report(message(e));
        });
    return () => {
      active = false;
    };
  }, [s.token]);
  useEffect(
    () =>
      desktop.onSplat((token, p) => {
        if (token !== s.token) return;
        setSplatProgress(p);
        window.dispatchEvent(new CustomEvent('vf-splat-progress', { detail: p }));
      }),
    [s.token],
  );
  const [failed, setFailed] = useState('');
  const [result, setResult] = useState<number>(),
    [mask, setMask] = useState<string>(),
    [depth, setDepth] = useState(false);
  const [coverageOpen, setCoverageOpen] = useState(false);
  const [inspection, setInspection] = useState<Coverage>(),
    [gate, setGate] = useState<number | null>(() => Number(localStorage.getItem('gate')) || null);
  const [progress, setProgress] = useState<Progress | undefined>(s.cloud);

  const [adopted, setAdopted] = useState(s.adopted ?? []);
  const refresh = React.useEffectEvent((pose?: Fields) => reload(pose));
  const completed = useRef(s.cloud?.finished ? s.cloud.id : '');
  useEffect(() => {
    const unsubscribe = desktop.onProgress((id, p) => {
      if (id !== s.id) return;
      setProgress(p);
      if (p.kind === 'caption' && p.error && !p.running && s.scene === 'empty') {
        refresh(undefined);
        return;
      }
      if (p.finished && completed.current !== p.id) {
        completed.current = p.id;
        refresh(s.scene === 'empty' ? undefined : api()?.getState());
      }
    });
    if (automatic) void desktop.task(s.token, 'resume').catch((e) => report(message(e)));
    return unsubscribe;
  }, [s.token]);
  const [fixed, setFixed] = useState(false);
  useEffect(() => {
    const size = window.matchMedia('(min-width: 1100px)');
    const adjust = () => setInspector(size.matches);
    size.addEventListener('change', adjust);
    return () => size.removeEventListener('change', adjust);
  }, []);
  const index = reading?.frameIndex ?? -1,
    photo = s.frames[index];
  const targets = [...s.targets, ...added.map((t) => ({ ...t, status: '暂存' }))];
  const queue: (Target & { failure?: string })[] = project.writable
    ? (tasks.render?.targets ?? targets)
    : targets;
  const processing = queue.filter((t) => t.status !== '暂存').length;
  const api = () => frame.current?.contentWindow?.viewfinder;

  function change(fields: Partial<Draft>, dirty = true) {
    changes.current = { ...changes.current, ...fields };
    update(changes.current, dirty);
  }
  function snapshot() {
    const pose = api()?.getState();
    if (
      pose &&
      ready.current &&
      s.scene !== 'empty' &&
      (changes.current.pose || JSON.stringify(pose) !== initialPose.current)
    )
      change({ pose }, false);
  }
  function saveCopy() {
    snapshot();
    save();
  }
  const signal = (type: string, detail?: unknown) =>
    window.dispatchEvent(new CustomEvent('vf-' + type, { detail }));
  const sceneCommand = (action: string, data: Fields = {}) => signal('scene-command', { action, ...data });
  const tab = tool === 'video' ? '视频' : tool === 'splats' ? '重建' : '机位';
  function chooseTab(value: Tool) {
    setTool(value);
    setInspector(true);
    setHelp(false);
    setMenu(false);
  }
  function openImport(file?: File) {
    queuedImport.current = { file };
    chooseTab('video');
    if (tool === 'video' && inspector && reading) {
      queuedImport.current = undefined;
      signal('video-import', file);
    }
  }
  useEffect(() => {
    if (tool === 'video' && queuedImport.current && reading && inspector) {
      const pending = queuedImport.current;
      queuedImport.current = undefined;
      signal('video-import', pending.file);
    }
  }, [tool, !!reading, inspector]);
  useEffect(() => {
    if (!returned) return;
    setInspector(true);
    setTool(undefined);
    api()?.selectScenePhotos([returned.index]);
  }, [returned]);
  useEffect(() => {
    const detail = (e: Event) => {
      const info = (e as CustomEvent).detail;
      if (!info?.order || !info.frames) return;
      setScene(info);
      if (project.writable)
        setHidden((old) =>
          old.length === info.hidden.length && old.every((n, i) => n === info.hidden[i]) ? old : info.hidden,
        );
    };
    const path = (e: Event) => openImport((e as CustomEvent).detail);
    window.addEventListener('vf-scene-info', detail);
    window.addEventListener('vf-shell-import', path);
    const subscriptions = [
      ['render', desktop.onRender],
      ['video', desktop.onVideo],
      ['replace', desktop.onReplace],
      ['scene', desktop.onScene],
    ] as const;
    const off = subscriptions.map(([name, listen]) =>
      listen((token: string, p: any) => {
        if (token !== s.token) return;
        setTasks((old) => ({ ...old, [name]: p }));
        signal(name + '-progress', p);
      }),
    );
    return () => {
      off.forEach((stop) => stop());
      window.removeEventListener('vf-scene-info', detail);
      window.removeEventListener('vf-shell-import', path);
    };
  }, [s.token, tool, inspector]);
  async function history(redo = false) {
    const action = redo ? 'redo' : 'undo';
    if (tool === 'references' || !(redo ? scene?.canRedo : scene?.canUndo)) {
      try {
        const status = await desktop.references(s.token, 'status');
        if (status?.[action]) {
          await desktop.references(s.token, action);
          reload();
          return;
        }
      } catch (e) {
        report(message(e));
        return;
      }
    }
    sceneCommand(action);
  }
  function toggle(ids: number[]) {
    if (project.writable && tool !== 'references') {
      sceneCommand('toggle', { indices: ids });
      return;
    }
    if (project.writable && tool === 'references') {
      void desktop
        .references(s.token, 'visibility', { indices: ids, hidden: ids.every((i) => !hidden.includes(i)) })
        .then(() => reload())
        .catch((e) => report(message(e)));
      return;
    }
    const next = new Set(hidden),
      hide = ids.every((id) => !next.has(id));
    for (const id of ids) hide ? next.add(id) : next.delete(id);
    setHidden([...next]);
    change({ hidden: [...next] });
  }
  function stage() {
    const v = api();
    if (!v || !reading || reading.duplicateRender || s.scene === 'empty') return;
    const camera = v.renderCamera(...(sizes[s.format] ?? sizes['16:9']));
    const cameras = [...added, { id: crypto.randomUUID().toUpperCase(), camera }];
    change({ cameras, pose: v.getState() });
    setAdded(cameras);
    v.setRenderTargets([...targets, { ...cameras.at(-1)!, status: '暂存' }]);
    v.recallRender(cameras.at(-1)!.id);
  }
  function shortcut(
    code: string,
    keys: { shiftKey?: boolean; ctrlKey?: boolean; metaKey?: boolean; altKey?: boolean } = {},
  ) {
    if (document.querySelector('.vf-replace,.shade,[role=dialog]')) return;
    const mod = keys.ctrlKey || keys.metaKey;
    if (mod && code === 'KeyK') {
      setPalette(true);
      return;
    }
    if (keys.shiftKey && !mod && code === 'KeyF') setOptions((o) => ({ ...o, mode: 'fly' }));
    if (keys.shiftKey && !mod && code === 'KeyR')
      setOptions((o) => ({ ...o, mode: o.mode === 'walk' ? 'fly' : 'walk' }));
    if (keys.shiftKey && code === 'Slash') setHelp((v) => !v);
    if (mod && ['KeyZ', 'KeyY'].includes(code)) {
      void history(code === 'KeyY' || !!keys.shiftKey);
      return;
    }
    const sceneAction = mod
      ? ({ KeyC: 'copy', KeyV: 'paste', KeyD: 'duplicate', KeyG: 'group' } as Record<string, string>)[code]
      : keys.altKey
        ? code === 'KeyF'
          ? 'recall'
          : code === 'KeyR'
            ? 'rename'
            : undefined
        : undefined;
    if (sceneAction) sceneCommand(sceneAction);
    if (code === 'Backquote') setInspector((x) => !x);
    if (code === 'Digit0') api()?.showAll();
    if (code === 'KeyS') saveCopy();
  }
  useEffect(() => {
    const onMessage = (e: MessageEvent) => {
      if (
        e.origin !== location.origin ||
        e.source !== frame.current?.contentWindow ||
        e.data?.token !== s.token
      )
        return;
      const d = e.data.data,
        v = api();
      window.dispatchEvent(new CustomEvent('vf-viewport', { detail: d }));
      if (d.error) {
        setFailed(String(d.error).replace('[object Event]', '无法解码图片，请检查 RGB 和置信度素材。'));
        return;
      }
      if (!v) return;
      if (d.splatEvent === 'failed') {
        report('SPZ 读取失败，请检查高斯场景素材。');
      }
      if (d.hideMenu) setMenu(false);
      if (d.toggleFrames && tool !== 'references') toggle(d.toggleFrames);
      if (d.deleteFrames && tool !== 'references' && project.writable)
        sceneCommand('delete', { indices: d.deleteFrames });
      if (d.shortcut) shortcut(d.shortcut, d);
      if (d.escape && tool) setTool(undefined);
      if (d.escape && !tool) {
        setMenu(false);
        v.clearSelection();
      }
      if (d.pose && s.scene !== 'empty') change({ pose: d.pose }, false);
      if (typeof d.focal !== 'number') return;
      if (!ready.current) {
        ready.current = true;
        const ids = s.frames.map((_, i) => i);
        v.setScenePhotoLocks(project.writable ? [] : ids);
        if (gate != null) v.setGatePercent(gate);
        v.setScenePhotoOrder(ids);
        v.configure({ ...options, hidden });
        v.setRenderTargets(targets);
        const pose = changes.current.pose ?? s.cameraState;
        if (pose) v.setState(pose);
        initialPose.current = JSON.stringify(v.getState());
      }
      setReading(d);
    };
    const key = (e: KeyboardEvent) => {
      if (
        e.isComposing ||
        e.target instanceof HTMLInputElement ||
        e.target instanceof HTMLTextAreaElement ||
        e.defaultPrevented ||
        document.querySelector('.shade,.vf-replace')
      )
        return;
      if (e.code === 'Escape') {
        setMenu(false);
        setHelp(false);
        setCoverageOpen(false);
        setMask(undefined);
        setResult(undefined);
        setDepth(false);
        return;
      }
      if (result !== undefined) {
        if (e.code === 'ArrowLeft' || e.code === 'ArrowRight')
          setResult((result + s.results.length + (e.code === 'ArrowLeft' ? -1 : 1)) % s.results.length);
        return;
      }
      if (
        e.metaKey || e.ctrlKey
          ? ['Digit0', 'KeyS', 'KeyK', 'KeyZ', 'KeyY'].includes(e.code)
          : e.code === 'Backquote' || (e.shiftKey && ['KeyF', 'KeyR', 'Slash'].includes(e.code))
      ) {
        e.preventDefault();
        shortcut(e.code, e);
      }
      if (!project.writable && e.code === 'KeyH' && !e.repeat && reading?.selectedFrames.length)
        toggle(reading.selectedFrames);
    };
    window.addEventListener('message', onMessage);
    window.addEventListener('keydown', key);
    return () => {
      window.removeEventListener('message', onMessage);
      window.removeEventListener('keydown', key);
    };
  });
  useEffect(() => {
    localStorage.setItem('vf-options', JSON.stringify(options));
    if (ready.current) api()?.configure({ ...options, hidden });
  }, [options, hidden]);
  useEffect(() => {
    setMask(undefined);
    setCoverageOpen(false);
    setInspection(photo && inspector ? api()?.inspectorCoverage(index, hidden) : undefined);
    document
      .querySelector('.strip [data-active=true]')
      ?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
  }, [index, hidden, inspector, reading?.renderTargetID]);
  useEffect(() => {
    if (result !== undefined || depth) document.querySelector<HTMLButtonElement>('.lightbox button')?.focus();
  }, [result, depth]);
  const selected = s.results.findIndex((r) => r.path === photo?.image);
  function setting(key: keyof typeof defaults, label: string, min?: number, max?: number, step = 1) {
    const value = options[key];
    return (
      <label>
        {label}
        {typeof value === 'boolean' ? (
          <input type="checkbox" checked={value} onChange={() => setOptions({ ...options, [key]: !value })} />
        ) : (
          <>
            <input
              type="range"
              min={min}
              max={max}
              step={step}
              value={Number(value)}
              onChange={(e) => setOptions({ ...options, [key]: e.target.valueAsNumber })}
            />
            <output>{value}</output>
          </>
        )}
      </label>
    );
  }
  const preview = result === undefined ? undefined : s.results[result];
  const building = splatProgress?.pending || splatProgress?.running;
  const moduleProps = {
    view: s,
    writable: !!project.writable,
    api,
    reload,
    report,
    hidden,
    close: () => setTool(undefined),
    progress: splatProgress,
  };
  const textStart = !!s.textImages && !s.frames.length && !!project.writable;
  const showResults = () => setResult(selected >= 0 ? selected : 0);
  async function saveSplat() {
    try {
      const state = await desktop.splats(s.token, 'list');
      const path = state.selected ?? state.last;
      if (!path) throw Error('当前会话没有可导出的高斯场景。');
      await desktop.splats(s.token, 'export', { path, format: 'spz' });
    } catch (e) {
      report(message(e));
    }
  }
  const commands: Command[] = [
    ['切换场景层级', () => setTree(!tree)],
    ['导入相机路径 FBX / JSON', () => openImport()],
    [
      '新建相机路径',
      () => {
        chooseTab('video');
        requestAnimationFrame(() => signal('video-command', 'path'));
      },
    ],
    ...(tool === 'video' &&
    inspector &&
    Array.from(document.querySelectorAll<HTMLButtonElement>('.vf-video button')).some(
      (el) => !el.disabled && el.textContent?.includes('关键帧 · C'),
    )
      ? [['添加关键帧', () => signal('video-command', 'key'), 'C'] as Command]
      : []),
    ['回到所选机位', () => sceneCommand('recall'), 'Alt F'],
    [
      '重命名场景对象',
      () => {
        setTree(true);
        sceneCommand('rename');
      },
      'Alt R',
    ],
    ['显示全部', () => api()?.showAll(), 'Ctrl 0'],
    ['自动视场角', () => api()?.setFov(null)],
    ['切换当前取景框', () => setOptions({ ...options, overlay: !options.overlay })],
    ['切换相机标记与照片平面', () => setOptions({ ...options, frustums: !options.frustums })],
    ['切换点云', () => setOptions({ ...options, points: !options.points })],
    ['上一张照片', () => api()?.stepPhoto(-1), ','],
    ['下一张照片', () => api()?.stepPhoto(1), '.'],
    [
      '回到参考机位',
      () => {
        if (photo) api()?.recall(index);
      },
    ],
    ['切换所选参考帧显隐', () => toggle(reading?.selectedFrames ?? []), 'H'],
    ['清除选择', () => api()?.clearSelection(), 'Esc'],
    ['飞行与环绕', () => shortcut('KeyF', { shiftKey: true }), 'Shift F'],
    ['切换跑动', () => shortcut('KeyR', { shiftKey: true }), 'Shift R'],
    ['撤销', () => void history(), 'Ctrl Z'],
    ['重做', () => void history(true), 'Ctrl Y'],
    [
      '导入空间参考 ZIP',
      () =>
        void desktop
          .importAsset(s.token)
          .then((ok) => {
            if (ok) reload();
          })
          .catch((e) => report(message(e))),
      'Ctrl I',
    ],
    ['导出空间参考与高斯场景', () => setTool('references')],
    ['另存当前高斯场景 SPZ', () => void saveSplat()],
    ['显示设置', () => setMenu(true)],
    ['导航与操作对照', () => setHelp(true)],
    ['提示词设置', () => signal('render-settings')],
  ];
  return (
    <main className="editor" data-tool={tool}>
      <header>
        <button
          title="返回首页"
          onClick={() => {
            snapshot();
            back();
          }}
        >
          <House />
          {project.name}
        </button>
        <span className="muted">/</span>
        {title !== undefined ? (
          <input
            autoFocus
            value={title}
            aria-label="会话名"
            onFocus={(e) => e.target.select()}
            onChange={(e) => setTitle(e.target.value)}
            onBlur={() => {
              if (title.trim() && title !== s.name) rename(title.trim());
              setTitle(undefined);
            }}
            onKeyDown={(e) => {
              if (e.nativeEvent.isComposing) return;
              if (e.key === 'Enter') e.currentTarget.blur();
              if (e.key === 'Escape') setTitle(undefined);
            }}
          />
        ) : (
          <button className="sessionTitle" disabled={!project.writable} onClick={() => setTitle(s.name)}>
            {s.name}
          </button>
        )}
        <button title="撤销" disabled={!project.writable} onClick={() => void history()}>
          ↶
        </button>
        <button title="重做" disabled={!project.writable} onClick={() => void history(true)}>
          ↷
        </button>
        <button title="命令面板 (Ctrl + K)" onClick={() => setPalette(true)}>
          Ctrl K
        </button>
        <div className="spacer" />
        <button onClick={keys}>Atlas 设置</button>
        {!project.writable && <button onClick={enable}>原地编辑…</button>}
        <button onClick={saveCopy}>
          <Save />
          另存副本
        </button>
        {!project.writable && (
          <button
            onClick={() => {
              snapshot();
              work();
            }}
          >
            另存工作副本
          </button>
        )}
        <button disabled={!s.results.length} onClick={showResults}>
          <Picture />
          查看结果
        </button>
        <button onClick={() => setInspector(!inspector)} title="检查器 (`)">
          <PanelRight />
        </button>
      </header>
      {tool === 'references' && reading && (
        <References {...moduleProps} progress={building ? { finished: false } : progress} />
      )}
      {tool === 'splats' && reading && <Splats {...moduleProps} targets={queue} />}
      {progress && project.writable && <TaskBar progress={progress} token={s.token} report={report} />}
      {palette && <Commands commands={commands} close={() => setPalette(false)} />}
      {help && (
        <Help
          tab={tab}
          close={() => setHelp(false)}
          palette={() => {
            setHelp(false);
            setPalette(true);
          }}
        />
      )}
      <div className="workspace">
        <section className="viewer">
          <nav>
            <button className={tree ? 'on' : ''} onClick={() => setTree(!tree)}>
              场景
            </button>
            <button
              className={options.mode === 'fly' ? 'on' : ''}
              onClick={() => setOptions({ ...options, mode: 'fly' })}
            >
              飞行与环绕
            </button>
            <button
              className={options.mode === 'walk' ? 'on' : ''}
              onClick={() => setOptions({ ...options, mode: 'walk' })}
            >
              水平跑动
            </button>
            <div className="spacer" />
            <button
              className={tool === 'references' ? 'on' : ''}
              onClick={() => setTool(tool === 'references' ? undefined : 'references')}
            >
              空间参考
            </button>
            {!inspector && <button onClick={() => chooseTab('splats')}>重建</button>}
            <button onClick={() => api()?.showAll()}>
              <Scan />
              显示全部
            </button>
            <button onClick={() => setMenu(!menu)}>
              <SlidersHorizontal />
              显示
            </button>
            {menu && (
              <section className="settings">
                {setting('overlay', '取景框')}
                <label>
                  取景框大小
                  <input
                    type="range"
                    min="25"
                    max="100"
                    value={gate ?? reading?.gatePercent ?? 100}
                    onChange={(e) => {
                      localStorage.setItem('gate', e.target.value);
                      setGate(e.target.valueAsNumber);
                      api()?.setGatePercent(e.target.valueAsNumber);
                    }}
                  />
                  <button
                    title="自动适配"
                    onClick={() => {
                      localStorage.removeItem('gate');
                      setGate(null);
                      api()?.setGatePercent(null);
                    }}
                  >
                    <RotateCcw />
                  </button>
                </label>
                {setting('frustums', '相机标记与照片平面')}
                {setting('frustumSize', '标记大小', 0.25, 4, 0.05)}
                {setting('points', '点云')}
                {setting('pointSize', '点云大小', 0.25, 4, 0.05)}
                {setting('confidence', '最低置信度 %', 0, 100)}
                {setting('cap', '始终限制点大小')}
                {setting('cull', '背面剔除')}
                {options.mode === 'fly' ? (
                  setting('flySpeed', '飞行速度', 0.5, 40, 0.5)
                ) : (
                  <>
                    {setting('runSpeed', '跑动速度', 0.1, 20, 0.1)}
                    {setting('eye', '视线高度', 0.1, 4, 0.1)}
                    {setting('jump', '跳跃高度', 0, 3, 0.1)}
                  </>
                )}
                {setting('invertMouse', '反转鼠标方向')}
                {setting('invertTouch', '反转触控板视角')}
                <label>
                  对照视口 960 × 600
                  <input type="checkbox" checked={fixed} onChange={() => setFixed(!fixed)} />
                </label>
              </section>
            )}
          </nav>
          <div className={'stage' + (fixed ? ' fixed' : '')}>
            <iframe
              title="取景器"
              ref={frame}
              src={'/viewport/' + s.token + '/index.html?scene=' + s.scene}
            />
            {reading && tool !== 'references' && (
              <Scene
                {...moduleProps}
                open={tree}
                video={tool === 'video'}
                options={options}
                setOptions={setOptions}
                close={() => setTree(false)}
                progress={tasks.render}
              />
            )}
            {coverageOpen && photo && mask && (
              <button
                className="coverage-overlay"
                aria-label="关闭覆盖区域"
                onClick={() => {
                  setCoverageOpen(false);
                  setMask(undefined);
                }}
              >
                <div style={{ aspectRatio: photo.camera.intrinsics.width / photo.camera.intrinsics.height }}>
                  <img src={photoURL(s, photo.image)} alt="覆盖底图" />
                  <img src={mask} alt="机位覆盖网格" />
                </div>
                <span>点击返回取景</span>
              </button>
            )}
            {failed && <div className="failure">{failed}</div>}
            {textStart && <TextStart view={s} progress={progress} report={report} />}
            {!textStart && s.scene === 'empty' && (
              <div className="failure">
                {progress && !progress.finished
                  ? '正在准备首张参考帧，可在任务栏查看进度。'
                  : '此会话没有空间参考，可查看已有图片。'}
              </div>
            )}
          </div>
        </section>
        {inspector && (
          <aside>
            <div className="dockTabs">
              <button className={tab === '机位' ? 'on' : ''} onClick={() => chooseTab(undefined)}>
                机位{tasks.render?.batch?.running ? ' ●' : ''}
              </button>
              <button className={tab === '重建' ? 'on' : ''} onClick={() => chooseTab('splats')}>
                重建{building ? ' ●' : ''}
              </button>
              <button className={tab === '视频' ? 'on' : ''} onClick={() => chooseTab('video')}>
                视频{tasks.video?.running ? ' ●' : ''}
              </button>
              <button aria-label="帮助" onClick={() => setHelp(!help)}>
                ?
              </button>
            </div>
            {tool === 'video' ? (
              <Video {...moduleProps} progress={tasks.video} />
            ) : tool === 'splats' ? null : (
              <>
                {photo ? (
                  <>
                    <h4>{photo.label}</h4>
                    <Replace
                      key={s.token + ':' + index}
                      {...moduleProps}
                      index={index}
                      progress={tasks.replace}
                      returned={returned}
                    />
                    <button className="photo" onClick={showResults}>
                      <img src={photoURL(s, photo.image)} alt={photo.label} />
                      {mask && <img className="mask" src={mask} alt="覆盖范围" />}
                    </button>
                    <label>
                      参与空间参考
                      <input
                        type="checkbox"
                        checked={!hidden.includes(index)}
                        onChange={() => toggle([index])}
                      />
                    </label>
                    <details open>
                      <summary>
                        机位覆盖 <output>{pct(inspection?.overlap ?? null)}</output>
                      </summary>
                      {inspection && !inspection.sources.length && <p>没有其他参考机位覆盖此帧。</p>}
                      {inspection?.sources.map((source) => (
                        <button
                          key={source.index}
                          aria-label={'查看' + s.frames[source.index].label + '覆盖区域'}
                          onClick={() => {
                            setMask(source.maskPNG);
                            setCoverageOpen(true);
                          }}
                        >
                          <img
                            width="38"
                            height="24"
                            alt=""
                            src={photoURL(s, s.frames[source.index].image)}
                          />
                          {s.frames[source.index].label}
                          <output>{pct(source.overlap)}</output>
                        </button>
                      ))}
                    </details>
                    <details>
                      <summary>空间位置</summary>
                      <p>XYZ　{photo.camera.extrinsics.position.map((n) => n.toFixed(3)).join('　')}</p>
                      <p>
                        {photo.camera.intrinsics.width} × {photo.camera.intrinsics.height}　
                        {photo.focusDistance.toFixed(2)} m
                      </p>
                    </details>
                    {inspection?.depthPNG && (
                      <button className="depth" onClick={() => setDepth(true)}>
                        <img src={inspection.depthPNG} alt="深度图" />
                        有效深度 <output>{pct(inspection.validFraction)}</output>
                      </button>
                    )}
                    <button onClick={() => exportImage(photo.image)}>
                      <Download />
                      导出图片
                    </button>
                  </>
                ) : (
                  <p>{reading?.renderTargetID ? '暂存机位' : '自由取景'}</p>
                )}
                <details>
                  <summary>取景操作</summary>
                  <p>WASD 移动，Q / E 升降，Shift 精调。方向键转向，[ ] 横滚。跑动时按空格跳跃。</p>
                  <p>
                    左拖环绕，右拖平移，中键或 Alt + 左拖转头。滚轮调焦距，Ctrl +
                    滚轮推拉。逗号和句号切换照片，H 切换显隐。
                  </p>
                </details>
              </>
            )}
          </aside>
        )}
      </div>
      <footer className="dock">
        <div className="readings">
          <button onClick={() => signal('render-append')}>＋ 添加照片</button>
          <strong>空间参考</strong>
          <span>
            {s.frames.length - hidden.length} / {s.frames.length}
            {processing > 0 && ' · 处理中 ' + processing}
          </span>
          {reading && (
            <>
              <button
                className={reading.auto ? 'on' : ''}
                onClick={() => api()?.setFov(reading.auto ? reading.fov : null)}
              >
                Auto
              </button>
              <Lens value={reading.fov} change={(n) => api()?.setFov(n)} />
              <span>{reading.focal.toFixed(1)} mm</span>
              <span>机高 {reading.height.toFixed(2)} m</span>
              <span>距中心 {reading.distance.toFixed(2)} m</span>
            </>
          )}
          <button onClick={() => signal('render-settings')}>提示词设置</button>
        </div>
        <div
          className="strip"
          onWheel={(e) => {
            if (Math.abs(e.deltaY) > Math.abs(e.deltaX)) e.currentTarget.scrollLeft += e.deltaY;
          }}
        >
          {(scene?.order ?? s.frames.map((_, i) => i)).map((i) => {
            const f = s.frames[i];
            return (
              <div
                key={i}
                className="tile"
                onMouseMove={(e) =>
                  e.currentTarget.style.setProperty(
                    '--skim',
                    e.clientX - e.currentTarget.getBoundingClientRect().left + 'px',
                  )
                }
                data-active={reading?.selectedFrames.includes(i)}
                data-hidden={hidden.includes(i)}
                style={{ aspectRatio: f.camera.intrinsics.width / f.camera.intrinsics.height }}
              >
                <button
                  className="thumbnail"
                  aria-label={f.label}
                  onClick={(e) => api()?.recall(i, { metaKey: e.ctrlKey || e.metaKey, shiftKey: e.shiftKey })}
                  onDoubleClick={() => setResult(s.results.findIndex((r) => r.path === f.image))}
                >
                  {f.source === 'generated' && (
                    <i className="generated" title="生成视图">
                      ✦
                    </i>
                  )}
                  <img
                    src={photoURL(s, f.image)}
                    alt=""
                    onError={() => report('无法读取图片 · ' + f.image)}
                  />
                  <span>
                    {i + 1}　{f.label}
                  </span>
                </button>
                <button
                  title="存储图像…"
                  aria-label={'存储图像 ' + f.label}
                  className="tile-save"
                  onClick={() => exportImage(f.image)}
                >
                  <Download />
                </button>
                {project.writable && (
                  <button
                    aria-label={'移除参考帧 ' + f.label}
                    title="移除参考帧"
                    className="tile-remove"
                    disabled={scene?.locks.includes(i)}
                    onClick={() => {
                      if (window.confirm('移除「' + f.label + '」？'))
                        sceneCommand('delete', { indices: [i] });
                    }}
                  >
                    <X />
                  </button>
                )}
                <button
                  className="eye"
                  aria-label={(hidden.includes(i) ? '显示' : '隐藏') + f.label}
                  onClick={() => toggle([i])}
                >
                  {hidden.includes(i) ? <EyeOff /> : <Eye />}
                </button>
              </div>
            );
          })}
          <RenderTargets
            view={{ ...s, targets }}
            writable={!!project.writable}
            api={api}
            report={report}
            selected={reading?.renderTargetID}
          />
        </div>
        <Render {...moduleProps} progress={tasks.render} stageReadOnly={stage} />
      </footer>
      {(preview || depth) && (
        <section className="lightbox" role="dialog" aria-label="查看画面">
          <header>
            <button
              onClick={() => {
                setDepth(false);
                setResult(undefined);
                frame.current?.focus();
              }}
            >
              <ArrowLeft />
              返回取景
            </button>
            <strong>{depth ? '深度图' : preview?.label}</strong>
            <div className="spacer" />
            {preview && (
              <>
                <button onClick={() => setResult((result! - 1 + s.results.length) % s.results.length)}>
                  <ChevronLeft />
                </button>
                {result! + 1} / {s.results.length}
                <button onClick={() => setResult((result! + 1) % s.results.length)}>
                  <ChevronRight />
                </button>
                {project.writable && (
                  <button
                    onClick={async () => {
                      const enabled = !adopted.includes(preview.path);
                      try {
                        await desktop.adopt(s.token, preview.path, enabled);
                        setAdopted(
                          enabled ? [...adopted, preview.path] : adopted.filter((p) => p !== preview.path),
                        );
                      } catch (e) {
                        report(message(e));
                      }
                    }}
                  >
                    {adopted.includes(preview.path) ? '已采纳' : '采纳为成品'}
                  </button>
                )}
                <button onClick={() => exportImage(preview.path)}>
                  <Download />
                  导出图片
                </button>
              </>
            )}
          </header>
          <img
            alt={preview?.label ?? '深度图'}
            src={preview ? photoURL(s, preview.path) : inspection?.depthPNG}
            onError={() => report('无法读取图片 · ' + preview?.path)}
          />
        </section>
      )}
    </main>
  );
}
createRoot(document.getElementById('root')!).render(<App />);
