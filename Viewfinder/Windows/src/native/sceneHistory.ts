import type { Archive } from './archive';
import type { Clip } from './sceneTree';
import type { VideoPath } from './videoModel';

type Context = { archive: Archive; id: string };
type Direction = 'undo' | 'redo';
type Step = { kind: 'scene' | 'references' | 'region'; apply: (ctx: Context, action: Direction) => void };
export interface Journal {
  undo: Step[];
  redo: Step[];
  revision: string;
  overrides: Map<string, boolean>;
  clip: Clip[];
  selected: string[];
}
// One stack per open archive and session, including when several esbuild entry
// points receive the same Archive. No state is serialized into the project.
const journals = Symbol.for('studio.filmscene.sceneHistory');
type Owner = Archive & { [journals]?: Map<string, Journal> };
function geometry({ archive, id }: Context) {
  const row = archive.rows.get(id) as any;
  if (!row || row.tool !== 'viewfinder') throw Error('请选择取景会话');
  const media = row.viewfinderMedia;
  return JSON.stringify([
    media?.referenceFrames,
    media?.hiddenFrames,
    row.sceneHierarchy,
    row.videoPaths?.map(({ takes, selected, ...path }: VideoPath) => path),
  ]);
}
export function journal(ctx: Context) {
  const all = ((ctx.archive as Owner)[journals] ??= new Map<string, Journal>());
  let history = all.get(ctx.id);
  if (!history) {
    history = { undo: [], redo: [], revision: geometry(ctx), overrides: new Map(), clip: [], selected: [] };
    all.set(ctx.id, history);
  }
  return history;
}
// Register only after the SQLite transaction succeeds. All other edits, including
// camera motion, job progress and completed video takes, leave the order intact.
export function recordHistory(ctx: Context, stack: Journal, kind: Step['kind'], apply: Step['apply']) {
  stack.undo.push({ kind, apply });
  stack.redo.length = 0;
  stack.revision = geometry(ctx);
}
export function moveHistory(ctx: Context, action: Direction) {
  if (!ctx.archive.writable) throw Error('请先另存工作副本');
  const stack = journal(ctx),
    step = stack[action].at(-1);
  if (!step) throw Error('没有可用的历史步骤');
  if (geometry(ctx) !== stack.revision) throw Error('参考帧或场景层级在此编辑后已更新。');
  step.apply(ctx, action);
  stack[action].pop();
  stack[action === 'undo' ? 'redo' : 'undo'].push(step);
  stack.revision = geometry(ctx);
  return step.kind;
}
