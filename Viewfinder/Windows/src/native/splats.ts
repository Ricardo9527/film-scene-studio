import { journal, recordHistory, moveHistory } from './sceneHistory';
import { sceneInfo } from './scene';
import { recordUsage, type UsageEvent } from './usage';
import { dialog } from 'electron';
import { readFile, writeFile, rename, rm, copyFile, constants } from 'node:fs/promises';
import { basename, dirname, join } from 'node:path';
import { randomUUID, createHash } from 'node:crypto';
import { setImmediate as yieldToUI } from 'node:timers/promises';
import { type Archive, safeKey, camera } from './archive';
import { Atlas, Problem, identifier } from './atlas';
import { type Camera, type Fields, formats } from './contracts';
import { decodeDepth, encodeDepth, checkImage } from './depth';
import { validateSpz, toPly } from './splatsCodec';
export { validateSpz, viewportSpz } from './splatsCodec';

interface Context {
  archive: Archive;
  id: string;
  key: () => string;
  notify: (progress: any) => void;
}
type Mode = 'draft' | 'refined';
interface Region {
  frame: Camera['extrinsics'];
  halfExtents: number[];
}
interface Input {
  image: string;
  depth: string;
  convert: boolean;
  camera: Camera;
}
interface Output {
  count?: string;
  assetId: string;
}
interface Job {
  id: string;
  mode: Mode;
  frames: Input[];
  regionOfInterest?: Region;
  prompt: { source: string; text?: string };
  started: string;
  body?: string;
  operation?: string;
  failure?: string;
  terminal: boolean;
  results: { path: string; count?: string }[];
  submitted?: boolean;
  cancelRequested?: boolean;
  outputs?: Output[];
  phase?: string;
}
interface Session {
  viewfinderMedia?: {
    splat?: string;
    previousSplats?: string[];
    referenceFrames?: string;
    importedPrompt?: string;
    caption?: { text: string; stale: boolean };
  };
  viewfinderStart?: { prompt?: string };
  viewfinderSettings?: { prompt?: string };
  splatNames?: Record<string, string>;
  splatRegion?: Region;
  splatJobs?: Job[];
  showSplat?: boolean;
}
interface State {
  run?: { job: Job; controller: AbortController };
  selected?: string | null;
  last?: string;
  revision?: string;
  validation: Map<string, boolean>;
}
const archives = new WeakMap<Archive, Map<string, State>>();
function state(archive: Archive, id: string) {
  let sessions = archives.get(archive);
  if (!sessions) archives.set(archive, (sessions = new Map()));
  let s = sessions.get(id);
  if (!s) sessions.set(id, (s = { validation: new Map() }));
  return s;
}
export function splatsBusy(archive: Archive) {
  return Array.from(archives.get(archive)?.values() ?? []).some((s) => !!s.run);
}
function row({ archive, id }: Pick<Context, 'archive' | 'id'>): Session {
  const s = archive.rows.get(id);
  if (!s || s.tool !== 'viewfinder') throw Error('请选择 Viewfinder 会话');
  return s;
}
function paths(s: Session) {
  const m = s.viewfinderMedia;
  return [
    ...new Set(
      [...(m?.previousSplats ?? []), ...(m?.splat ? [m.splat] : [])]
        .map(safeKey)
        .filter((p) => /\.spz$/i.test(p)),
    ),
  ];
}
function checkPath(s: Session, p: unknown) {
  const key = safeKey(p);
  if (!paths(s).includes(key)) throw Error('找不到这份 SPZ');
  return key;
}
function displayed(s: Session, st: State) {
  if (st.selected !== undefined && (!st.selected || paths(s).includes(st.selected))) return st.selected;
  return s.showSplat || !s.viewfinderMedia?.referenceFrames ? (s.viewfinderMedia?.splat ?? null) : null;
}
export function selectedSpz(archive: Archive, id: string, revision: string | null): string | undefined {
  const s = row({ archive, id }),
    st = state(archive, id);
  if (revision != null && revision !== st.revision) return;
  const path = revision == null ? s.viewfinderMedia?.splat : displayed(s, st);
  return path ? checkPath(s, path) : undefined;
}
const pending = (j: Job) => !j.terminal && !j.results.length;
const uuid = () => randomUUID().toUpperCase();
function region(r?: Region | null): Region | undefined {
  if (r == null) return;
  const { position, quaternion, coordinateSystem } = r.frame;
  const vector = (a: number[], n: number) => Array.isArray(a) && a.length === n && a.every(Number.isFinite);
  if (
    !vector(position, 3) ||
    !vector(quaternion, 4) ||
    Math.abs(Math.hypot(...quaternion) ** 2 - 1) > 1e-6 ||
    !vector(r.halfExtents, 3) ||
    r.halfExtents.some((a) => a <= 0) ||
    (coordinateSystem ?? 'rub').toLowerCase() !== 'rub'
  )
    throw Error('重建重点区域无效，请重新设置。');
  return { frame: { position, quaternion, coordinateSystem: 'rub' }, halfExtents: r.halfExtents };
}
function prompt(s: Session, use: boolean): Job['prompt'] {
  if (!use) return { source: '不发送提示词' };
  const c = s.viewfinderMedia?.caption;
  if (c && !c.stale && c.text?.trim()) return { text: c.text, source: '已保存的场景描述（增强文本）' };
  const text = s.viewfinderSettings?.prompt ?? s.viewfinderMedia?.importedPrompt ?? s.viewfinderStart?.prompt;
  return text?.trim() ? { text, source: '当前原文' } : { source: '缺少文本，请先填写场景描述' };
}
export function splatIssue(inputs: Input[], mode: Mode): string | undefined {
  const limit = mode === 'draft' ? 32 : 512;
  if (inputs.length < 2) return '请启用至少 2 张带有效线性深度的照片。';
  if (inputs.length > limit)
    return (
      (mode === 'draft' ? '草稿' : '精修') +
      '最多 ' +
      limit +
      ' 张，请选中多余照片，按 H 停用至少 ' +
      (inputs.length - limit) +
      ' 张。'
    );
  const { width, height } = inputs[0].camera.intrinsics;
  if (
    !Object.values(formats).some(([w, h]) => w === width && h === height) ||
    inputs.some(({ camera: { intrinsics: k } }) => k.width !== width || k.height !== height)
  )
    return '请按 H 停用网格不符的帧，统一为 1280×720、720×1280、960×720 或 528×704。';
}
function binary(ctx: Context, path: string) {
  return ctx.archive.data('sessions/' + ctx.id + '/' + safeKey(path));
}
function material(ctx: Context, f: Input) {
  const c = camera(f.camera),
    k = c.intrinsics;
  const rgb = binary(ctx, f.image),
    ext = checkImage(rgb, k.width, k.height);
  const depth = binary(ctx, f.depth);
  if (!f.convert) decodeDepth(depth, k);
  return { rgb, ext, linear: f.convert ? encodeDepth(depth, k) : depth };
}
async function inspect(ctx: Context, hidden: number[]) {
  const { archive, id } = ctx,
    s = row(ctx),
    st = state(archive, id);
  const view = archive.session(id);
  if (!Array.isArray(hidden) || hidden.some((i) => !Number.isInteger(i) || !view.frames[i]))
    throw Error('参考帧显隐无效');
  const info = sceneInfo(archive, id);
  const disabled = new Set([...hidden, ...info.hidden]),
    frames: Input[] = [],
    invalid: string[] = [];
  for (const index of info.order) {
    const f = view.frames[index];
    if (disabled.has(index)) continue;
    const input = { image: f.image, depth: f.linear ?? f.depth, convert: !f.linear, camera: f.camera };
    const key = JSON.stringify([input.image, input.depth, input.convert, input.camera.intrinsics]);
    if (!st.validation.has(key)) {
      try {
        material(ctx, input);
        st.validation.set(key, true);
      } catch {
        st.validation.set(key, false);
      }
      await yieldToUI();
    }
    if (st.validation.get(key)) frames.push(input);
    else invalid.push(f.label);
  }
  const p = prompt(s, true);
  const fingerprint = createHash('sha256')
    .update(JSON.stringify([frames, invalid, p, s.splatRegion]))
    .digest('hex');
  return {
    frames,
    info: {
      count: frames.length,
      invalid,
      prompt: p,
      fingerprint,
      draft: splatIssue(frames, 'draft'),
      refined: splatIssue(frames, 'refined'),
    },
  };
}
function summary(ctx: Context) {
  const s = row(ctx),
    st = state(ctx.archive, ctx.id);
  const jobs = s.splatJobs ?? [];
  const job = jobs.find(pending) ?? jobs[0];
  const cards = paths(s)
    .map((path) => {
      const j = jobs.find((j) => j.results.some((o) => o.path === path));
      const count = j?.results.find((o) => o.path === path)?.count;
      const label = j
        ? (j.mode === 'draft' ? '草稿' : '精修') + (count ? ' · ' + count : '')
        : basename(path, '.spz');
      return {
        path,
        name: s.splatNames?.[path] ?? label,
        frames: j?.frames.length,
        started: j?.started,
        region: !!j?.regionOfInterest,
      };
    })
    .sort(
      (a, b) =>
        (b.started ?? '').localeCompare(a.started ?? '') ||
        a.path.localeCompare(b.path, undefined, { numeric: true }),
    );
  const last = st.last && cards.some((c) => c.path === st.last) ? st.last : s.viewfinderMedia?.splat;
  return {
    cards,
    last,
    selected: displayed(s, st),
    region: s.splatRegion ?? null,
    undo: !!journal(ctx).undo.length,
    redo: !!journal(ctx).redo.length,
    job: job && {
      id: job.id,
      pending: pending(job),
      running: !!st.run,
      mode: job.mode,
      frames: job.frames.length,
      operation: job.operation,
      phase: job.phase ?? (pending(job) ? '等待恢复' : '已完成'),
      error: job.failure,
      download: !!job.outputs,
      region: !!job.regionOfInterest,
      source: job.prompt.source,
    },
  };
}
function account(ctx: Context, job: Job, state: UsageEvent['state']) {
  recordUsage(ctx.archive, ctx.id, { id: job.id, task: job.mode, operation: job.operation, state });
}
function saveJob(ctx: Context, job: Job, phase: string, files?: Map<string, Buffer>) {
  const s = row(ctx),
    st = state(ctx.archive, ctx.id);
  const jobs = s.splatJobs ?? [];
  job.phase = phase;
  const fields: Fields = { splatJobs: [job, ...jobs.filter((j) => j.id !== job.id)] };
  if (files) {
    const list = [...paths(s), ...files.keys()];
    const selected = displayed(s, st);
    const active = selected ?? list.at(-1);
    fields.viewfinderMedia = {
      ...s.viewfinderMedia,
      splat: active,
      previousSplats: list.filter((p) => p !== active),
    };
    fields.showSplat = !!selected;
  }
  ctx.archive.write(ctx.id, fields, files);
  notify(ctx);
}
function notify(ctx: Context) {
  ctx.notify({ ...summary(ctx).job, session: ctx.id });
}
async function requestCancel(api: Atlas, job: Job) {
  await api.api('operations/' + identifier(job.operation) + ':cancel', {
    requestId: job.id,
    reason: 'Cancelled in Film Scene',
  });
}
function unpackBody(job: Job) {
  const body = JSON.parse(Buffer.from(job.body!, 'base64').toString());
  if (
    body.refine !== (job.mode === 'refined') ||
    !Array.isArray(body.posedFrames) ||
    body.posedFrames.length !== job.frames.length
  )
    throw Error('已保存的重建请求与输入快照不符');
  for (const f of body.posedFrames) {
    identifier(f.imageAsset?.assetId);
    identifier(f.depth?.depthAsset?.assetId);
    camera(f.camera);
  }
  return body;
}
async function run(ctx: Context, job: Job, api: Atlas, signal: AbortSignal) {
  if (!job.operation) {
    if (!job.body) {
      saveJob(ctx, job, '上传照片和深度');
      const posedFrames = await Promise.all(
        job.frames.map(async (f) => {
          await yieldToUI();
          signal.throwIfAborted();
          const { rgb, ext, linear } = material(ctx, f);
          const [imageAsset, depthAsset] = await Promise.all([
            api.upload(rgb, ext),
            api.upload(linear, 'exr'),
          ]);
          return { imageAsset, camera: f.camera, depth: { depthAsset } };
        }),
      );
      signal.throwIfAborted();
      const roi = region(job.regionOfInterest);
      if (roi) {
        const q = roi.frame.quaternion;
        roi.frame.quaternion = q.map((a) => a / Math.hypot(...q));
      }
      const body = {
        posedFrames,
        refine: job.mode === 'refined',
        regionOfInterest: roi,
        ...(job.prompt.text ? { prompt: job.prompt.text, enhancePrompt: false } : {}),
      };
      // Swift encodes SplatJob.body as base64 Data. The immutable job UUID is its billing key.
      job.body = Buffer.from(JSON.stringify(body)).toString('base64');
    }
    const body = unpackBody(job);
    job.submitted = true;
    account(ctx, job, 'submitted');
    saveJob(ctx, job, '正在提交');
    const ack = await api.api('tasks:posedImages2Splats', body, job.id);
    job.operation = identifier(ack.id);
    account(ctx, job, 'submitted');
    saveJob(ctx, job, '等待云端结果');
  }
  if (job.cancelRequested && !job.outputs) await requestCancel(api, job);
  while (!job.outputs) {
    const op = await api.api('operations/' + identifier(job.operation) + ':wait', { timeoutSecs: 30 });
    if (op.id !== job.operation) throw new Problem('操作编号不匹配，已保留原任务。');
    if (!op.done) continue;
    if (op.error) {
      account(ctx, job, 'failed');
      const code = (op.error as Fields).code;
      job.terminal = true;
      const cancelled = code === 1 || code === 'CANCELLED';
      if (!cancelled) job.failure = '云端重建失败，请核对素材和账户。';
      saveJob(ctx, job, cancelled ? '云端已取消' : '云端重建失败');
      return;
    }
    account(ctx, job, 'success');
    const output = op.response as {
      draftSplat?: { assetId: string };
      refinedSplats?: Record<string, { assetId: string }>;
    };
    const outputs: Output[] =
      job.mode === 'draft'
        ? [{ assetId: identifier(output?.draftSplat?.assetId) }]
        : Object.entries(output?.refinedSplats ?? {})
            .sort(([a], [b]) => a.localeCompare(b, undefined, { numeric: true }))
            .map(([count, v]) => ({ count, assetId: identifier(v.assetId) }));
    if (!outputs.length) throw new Problem('Atlas 未返回精修 SPZ，请继续原任务。');
    job.outputs = outputs;
    saveJob(ctx, job, '下载 SPZ');
  }
  const entries = await Promise.all(
    job.outputs.map(async (o, i) => {
      const bytes = await api.download(o.assetId);
      validateSpz(bytes);
      return { path: 'outputs/' + job.id + '/' + i + '.spz', count: o.count, bytes };
    }),
  );
  job.results = entries.map(({ path, count }) => ({ path, count }));
  saveJob(
    ctx,
    job,
    job.cancelRequested ? '云端已完成，已保留结果' : '重建完成',
    new Map(entries.map((o) => [o.path, o.bytes])),
  );
}
function launch(ctx: Context, job: Job) {
  const st = state(ctx.archive, ctx.id);
  if (st.run) throw Error('当前会话已有重建任务。');
  if (!['refined', 'draft'].includes(job.mode) || !/^[\da-f]{8}(-[\da-f]{4}){3}-[\da-f]{12}$/i.test(job.id))
    throw Error('原重建任务记录损坏。');
  if (!job.operation) {
    const issue = splatIssue(job.frames, job.mode);
    if (issue) throw Error(issue);
    region(job.regionOfInterest);
  }
  const controller = new AbortController(),
    api = new Atlas(ctx.key(), controller.signal);
  job.failure = undefined;
  st.run = { job, controller };
  try {
    if (!job.operation) account(ctx, job, 'preparing');
    saveJob(ctx, job, job.operation ? '继续原任务' : '准备重建');
  } catch (e) {
    st.run = undefined;
    throw e;
  }
  void run(ctx, job, api, controller.signal)
    .catch((e) => {
      if (controller.signal.aborted) return;
      controller.abort();
      account(
        ctx,
        job,
        e instanceof Problem && e.rejected
          ? 'rejected'
          : job.submitted || job.operation
            ? 'uncertain'
            : 'unsent',
      );
      if (e instanceof Problem && e.rejected) job.submitted = false;
      job.results = [];
      job.failure = e instanceof Problem ? e.message : '素材或服务响应异常，请核对后继续原任务。';
      try {
        saveJob(ctx, job, '等待恢复');
      } catch {
        ctx.notify({ session: ctx.id, id: job.id, error: '工程写入失败，请检查磁盘。', running: false });
      }
    })
    .finally(() => {
      st.run = undefined;
      notify(ctx);
    });
}
async function cancel(ctx: Context) {
  const st = state(ctx.archive, ctx.id);
  const job = st.run?.job ?? structuredClone(row(ctx).splatJobs?.find(pending));
  if (!job || !pending(job)) return;
  if (job.outputs) throw Error('云端已完成，可继续下载原结果。');
  if (!job.operation && (job.submitted === false || !job.body)) {
    st.run?.controller.abort();
    job.terminal = true;
    job.failure = undefined;
    account(ctx, job, 'unsent');
    saveJob(ctx, job, '本地任务已撤回');
    return;
  }
  job.cancelRequested = true;
  if (!job.operation) {
    saveJob(
      ctx,
      job,
      st.run ? '收到操作号后请求取消' : '提交结果未确认。仅在点击继续后按原键恢复并请求取消。',
    );
    return;
  }
  saveJob(ctx, job, '等待确认取消');
  if (!st.run) {
    launch(ctx, job);
    return;
  }
  await requestCancel(new Atlas(ctx.key()), job);
}

function choose(ctx: Context, path: string | null) {
  const { archive, id } = ctx,
    s = row(ctx),
    st = state(archive, id);
  if (path !== null) {
    checkPath(s, path);
    if (!archive.has('sessions/' + id + '/' + path)) throw Error('缺少素材 · ' + path);
  }
  if (archive.writable) {
    const fields: Fields = { showSplat: path !== null };
    if (path)
      fields.viewfinderMedia = {
        ...s.viewfinderMedia,
        splat: path,
        previousSplats: paths(s).filter((p) => p !== path),
      };
    archive.write(id, fields);
  }
  st.selected = path;
  if (path) st.last = path;
  st.revision = uuid();
}
function editRegion(ctx: Context, value: Region | null) {
  const s = row(ctx);
  if (!s.viewfinderMedia?.referenceFrames) throw Error('需要先添加空间参考');
  if (value !== null && (!value || value.halfExtents?.some((n) => n < 0.05)))
    throw Error('全尺寸至少为 0.1 米');
  const next = region(value) ?? null;
  const current = s.splatRegion ?? null;
  if (JSON.stringify(current) === JSON.stringify(next)) return;
  const stack = journal(ctx);
  ctx.archive.write(ctx.id, { splatRegion: next });
  recordHistory(ctx, stack, 'region', ({ archive, id }, action) => {
    archive.write(id, { splatRegion: action === 'undo' ? current : next });
  });
}
function remove(ctx: Context, path: string) {
  const s = row(ctx),
    st = state(ctx.archive, ctx.id);
  const remaining = paths(s).filter((p) => p !== path),
    active = remaining.at(-1);
  const media = { ...s.viewfinderMedia, splat: active, previousSplats: remaining.slice(0, -1) };
  const names = { ...s.splatNames };
  delete names[path];
  const jobs = (s.splatJobs ?? []).flatMap((j) => {
    const results = j.results.filter((r) => r.path !== path);
    return results.length === j.results.length ? [j] : results.length ? [{ ...j, results }] : [];
  });
  const fields = {
    splatNames: names,
    splatJobs: jobs,
    viewfinderMedia: media,
    showSplat: s.showSplat === true && s.viewfinderMedia?.splat !== path,
  };
  // Preserve a binary if another record still references it, including unknown future fields.
  const full = 'sessions/' + ctx.id + '/' + path;
  const referenced = (o: unknown): boolean =>
    o === path || o === full || (!!o && typeof o === 'object' && Object.values(o).some(referenced));
  const keep = referenced({ ...s, ...fields }) || referenced(ctx.archive.session(ctx.id).frames);
  ctx.archive.write(ctx.id, fields, undefined, undefined, keep ? [] : [path]);
  if (st.selected === path) st.selected = media.referenceFrames ? null : active;
  st.revision = uuid();
}
async function exportSplat(ctx: Context, path: string, ext: string) {
  if (ext !== 'spz' && ext !== 'ply') throw Error('请选择 SPZ 或 PLY');
  const label = summary(ctx)
    .cards.find((c) => c.path === path)!
    .name.replace(/[\\/:*?"<>|\u0000-\u001f]/g, '_');
  const { filePath } = await dialog.showSaveDialog({
    title: '导出高斯场景',
    defaultPath: label + '.' + ext,
    filters: [{ name: ext.toUpperCase(), extensions: [ext] }],
  });
  if (!filePath) return;
  const content = binary(ctx, path);
  const target = filePath.toLowerCase().endsWith('.' + ext) ? filePath : filePath + '.' + ext;
  const temporary = join(dirname(target), '.' + uuid() + '.tmp');
  try {
    await writeFile(temporary, ext === 'ply' ? toPly(content) : content, { flag: 'wx' });
    // Never replace an existing, unconfirmed file after appending a missing suffix.
    if (target !== filePath) {
      await copyFile(temporary, target, constants.COPYFILE_EXCL);
    } else await rename(temporary, target);
    return target;
  } finally {
    await rm(temporary, { force: true });
  }
}
export async function splats(ctx: Context, action: string, data: any = {}) {
  const { archive, id } = ctx,
    s = row(ctx),
    st = state(archive, id);
  switch (action) {
    case 'list':
      return { ...summary(ctx), revision: (st.revision ??= uuid()) };
    case 'status':
      return (await inspect(ctx, data.hidden)).info;
    case 'select':
      choose(ctx, data.path);
      return { ...summary(ctx), revision: st.revision };
    case 'export':
      return exportSplat(ctx, checkPath(s, data.path), data.format);
  }
  if (!archive.writable) throw Error('请先另存工作副本');
  switch (action) {
    case 'import': {
      const file = (
        await dialog.showOpenDialog({
          title: '导入高斯场景',
          properties: ['openFile'],
          filters: [{ name: 'SPZ', extensions: ['spz'] }],
        })
      ).filePaths[0];
      if (!file) return;
      const bytes = await readFile(file);
      validateSpz(bytes);
      const live = row(ctx),
        path = 'imports/' + uuid() + '/scene.spz';
      archive.write(
        id,
        {
          viewfinderMedia: { ...live.viewfinderMedia, splat: path, previousSplats: paths(live) },
          splatNames: { ...live.splatNames, [path]: basename(file).replace(/\.spz$/i, '') },
          showSplat: true,
        },
        new Map([[path, bytes]]),
      );
      st.selected = path;
      st.last = path;
      st.revision = uuid();
      return { ...summary(ctx), revision: st.revision };
    }
    case 'rename': {
      const path = checkPath(s, data.path);
      if (typeof data.name !== 'string' || !data.name.trim()) throw Error('请输入名称。');
      archive.write(id, { splatNames: { ...s.splatNames, [path]: data.name.trim() } });
      break;
    }
    case 'delete':
      if (data.confirm !== true) throw Error('请先确认删除。');
      remove(ctx, checkPath(s, data.path));
      break;
    case 'undo':
    case 'redo':
      moveHistory(ctx, action);
      break;
    case 'region':
      editRegion(ctx, data.region);
      break;
    case 'start': {
      if (data.mode !== 'draft' && data.mode !== 'refined') throw Error('请选择草稿或精修。');
      const { frames, info } = await inspect(ctx, data.hidden);
      if (row(ctx) !== s || data.fingerprint !== info.fingerprint)
        throw Error('重建输入已变化，请重新核对。');
      if (s.splatJobs?.some(pending) || st.run) throw Error('已有重建任务，请先处理。');
      const issue = splatIssue(frames, data.mode);
      if (issue) throw Error(issue);
      const p = prompt(s, data.usePrompt === true);
      if (data.usePrompt && !p.text) throw Error(p.source);
      launch(ctx, {
        id: uuid(),
        mode: data.mode,
        frames,
        prompt: p,
        regionOfInterest: region(s.splatRegion),
        terminal: false,
        started: new Date().toISOString().replace(/\.\d{3}Z$/, 'Z'),
        results: [],
      });
      break;
    }
    case 'resume': {
      const j = s.splatJobs?.find(pending);
      if (!j || data.id !== j.id) throw Error('找不到原任务。');
      launch(ctx, structuredClone(j));
      break;
    }
    case 'cancel':
      if (data.id !== s.splatJobs?.find(pending)?.id) throw Error('任务已结束。');
      await cancel(ctx);
      break;
    default:
      throw Error('未知重建操作');
  }
  return { ...summary(ctx), revision: st.revision };
}
