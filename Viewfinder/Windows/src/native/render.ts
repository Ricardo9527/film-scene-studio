import { type Seed, parseSeeds, stringifySeeds, normalizeSeed, nextSeed } from './seed';
import type { Archive } from './archive';
import { safeKey } from './archive';
import { Atlas, Problem, identifier } from './atlas';
import { validateCamera } from './cloud';
import { formats, type Fields, type Frame, type Camera } from './contracts';
import { checkImage, decodeDepth, encodeDepth } from './depth';
import { commit } from './references';
import { sceneInfo } from './scene';
import { recordUsage, quote, type UsageEvent } from './usage';
import { importedIDs, sameInputs } from './renderCaption';
import {
  uuid,
  now,
  price,
  matches,
  validateBatch,
  compose,
  checkIntake,
  prepareIntake,
  fromPath,
  type Photo,
  type Anchor,
} from './renderRules';
export { renderBudget, validateBatch } from './renderRules';

type Context = {
  archive: Archive;
  id: string;
  key: () => string;
  notify: (progress: any) => void;
  trustedPaths?: boolean;
};
type Kind = 'caption' | 'batch' | 'append';
type Target = {
  id: string;
  camera: Camera;
  prompt: string;
  seed: Seed;
  enhance: boolean;
  revision: string;
};
type Job = {
  id: string;
  targets: Target[];
  removed: string[];
  terminal: boolean;
  started: string;
  enhanced: boolean;
  references?: Frame[];
  inputs?: string[];
  revision?: string;
  savedCaption?: string;
  rawPrompt?: string;
  failure?: string;
  body?: string;
  operation?: string;
  submitted?: boolean;
  output?: any;
  phase?: string;
  photos?: Photo[];
  anchor?: Anchor;
  format?: string;
  retryOf?: string;
};
type Generation = {
  seed: Seed;
  locked: boolean;
  enhance: boolean;
  revision: string;
  initialCaption: boolean;
  waiting: Target[];
  queued: Job[];
  staged: Target[];
  captionInputs?: string[];
  batch?: Job;
  caption?: Job;
};
function state(ctx: Context) {
  const row = ctx.archive.rows.get(ctx.id) as any;
  if (!row || row.tool !== 'viewfinder') throw Error('请选择取景会话。');
  const s: Generation = structuredClone({
    seed: row.viewfinderSettings?.seed ?? 42,
    locked: row.viewfinderSettings?.locked ?? false,
    enhance: row.viewfinderSettings?.enhance ?? true,
    revision: uuid(),
    initialCaption: false,
    waiting: [],
    queued: [],
    staged: [],
    ...row.generation,
  });
  s.queued ??= [];
  s.staged ??= [];
  s.waiting ??= [];
  const media = row.viewfinderMedia ?? {},
    prompt = media.importedPrompt ?? row.viewfinderSettings?.prompt ?? row.viewfinderStart?.prompt ?? '';
  const p = row.pendingMultiPhoto ?? row.pendingPhoto;
  const append: Job | undefined = p
    ? {
        ...fresh(),
        ...p,
        id: p.requestID,
        operation: p.operationID,
        terminal: !!p.terminalFailure,
        format: p.format ?? row.workFormat,
        photos: p.inputs ?? [
          {
            id: p.requestID,
            original: p.original,
            crop: p.crop,
            position: p.position,
            label: p.label,
            assetID: p.assetID,
          },
        ],
      }
    : undefined;
  return { row, s, media, prompt, append };
}
function pending(job?: Job): Fields {
  if (!job) return { pendingPhoto: null, pendingMultiPhoto: null };
  const { id, operation, terminal, photos, ...other } = job;
  const common = { ...other, requestID: id, operationID: operation, terminalFailure: terminal };
  if (photos!.length > 1) return { pendingMultiPhoto: { ...common, inputs: photos } };
  return { pendingPhoto: { ...common, ...photos![0] } };
}
const stagedPhotos = new WeakMap<Archive, Map<string, { token: string; photos: any[] }>>();
function stagedInputs(ctx: Context, data: any) {
  const selected = stagedPhotos.get(ctx.archive)?.get(ctx.id);
  if (
    !selected ||
    selected.token !== data.token ||
    selected.photos.length !== data.count ||
    !Array.from(selected.photos).every(Boolean)
  )
    throw Error('照片选择已变化，请重新裁切。');
  return selected.photos;
}
const fresh = (): Job => ({
  id: uuid(),
  targets: [],
  removed: [],
  terminal: false,
  started: now(),
  enhanced: false,
});
const active = (j: Job) => j.targets.filter((t) => !j.removed?.includes(t.id));
const tasks = new WeakMap<Archive, Map<string, AbortController>>();
function workers(ctx: Context) {
  let map = tasks.get(ctx.archive);
  if (!map) tasks.set(ctx.archive, (map = new Map()));
  return map;
}
export const renderBusy = (archive: Archive) => !!tasks.get(archive)?.size;
function current(ctx: Context, kind: Kind) {
  const { s, append } = state(ctx);
  return kind === 'append' ? append : s[kind];
}
function usage(ctx: Context, kind: Kind, j: Job, event: UsageEvent['state']) {
  recordUsage(ctx.archive, ctx.id, {
    id: j.id,
    task: kind === 'batch' ? 'render' : kind === 'append' ? 'pose' : 'caption',
    state: event,
    quantity: j.photos?.length || j.targets.length || 1,
    operation: j.operation,
    retryOf: j.retryOf,
    targets: kind === 'batch' ? j.targets.map((t) => t.id) : undefined,
  });
}
function enabled(ctx: Context, hidden?: number[]) {
  const view = ctx.archive.session(ctx.id);
  const info = sceneInfo(ctx.archive, ctx.id);
  const excluded = new Set<number>([...info.hidden, ...(hidden ?? [])]);
  if (hidden && hidden.some((i) => !Number.isInteger(i) || !view.frames[i]))
    throw Error('参考已变化，请重新确认。');
  return info.order.filter((i) => !excluded.has(i)).map((i) => view.frames[i]);
}
function describe(ctx: Context, kind: Kind, job?: Job) {
  if (!job) return;
  const running = workers(ctx).has(job.id),
    retry = job.terminal || !job.operation;
  const count = job.photos?.length ?? (job.terminal || !job.body ? active(job).length : job.targets.length);
  return {
    id: job.id,
    operation: job.operation,
    kind,
    started: job.started,
    terminal: job.terminal,
    phase: job.phase,
    running,
    failure: job.failure,
    credits: !retry
      ? 0
      : kind === 'append'
        ? quote('pose', count).total
        : kind === 'caption'
          ? quote('caption').total
          : price(count),
  };
}
function status(ctx: Context) {
  const { s, media, prompt, append } = state(ctx),
    batch = describe(ctx, 'batch', s.batch);
  const waiting = s.waiting.length || s.queued[0]?.targets.length;
  const targets = (ts: Target[], status: string, extra = {}) =>
    ts.map(({ camera, id }) => ({ ...extra, id, camera, status }));
  return {
    id: ctx.id,
    settings: { prompt, seed: s.seed, locked: s.locked, enhance: s.enhance },
    saved: media.caption,
    caption: describe(ctx, 'caption', s.caption),
    append: describe(ctx, 'append', append),
    batch,
    resumeCredits: !batch && waiting ? price(waiting) : undefined,
    staged: s.staged.length,
    credits: price(s.staged.length),
    captionCredits: quote('caption').total,
    photoCredits: quote('pose').total,
    targets: [
      ...(s.batch
        ? targets(active(s.batch), batch?.running ? '生成中' : batch?.terminal ? '失败' : '暂停', {
            ...batch,
            batch: true,
          })
        : []),
      ...targets(s.waiting, '等待'),
      ...s.queued.flatMap((j) => targets(active(j), '已排队')),
      ...targets(s.staged, '暂存'),
    ],
  };
}
function notify(ctx: Context, extra = {}) {
  const result = { ...status(ctx), ...extra };
  try {
    ctx.notify(result);
  } catch {
    /* The window may already have closed. */
  }
  return result;
}
function checkCurrent(ctx: Context, kind: Kind, j: Job, signal: AbortSignal) {
  signal.throwIfAborted();
  const live = current(ctx, kind);
  if (live?.id !== j.id) throw Error('原任务已移除。');
  if (kind === 'batch') j.removed = live.removed ?? [];
}
function saveJob(ctx: Context, kind: Kind, j: Job, signal: AbortSignal, phase: string) {
  checkCurrent(ctx, kind, j, signal);
  j.phase = phase;
  const { s } = state(ctx);
  if (kind !== 'append') s[kind] = j;
  ctx.archive.write(ctx.id, kind === 'append' ? pending(j) : { generation: s });
  notify(ctx);
}
async function request(ctx: Context, api: Atlas, kind: Kind, j: Job, signal: AbortSignal) {
  const bytes = (p: string) => ctx.archive.data('sessions/' + ctx.id + '/' + safeKey(p));
  if (kind === 'append') {
    const frames = await Promise.all(
      j.photos!.map(async (p) => ({
        imageAsset: p.assetID ? { assetId: identifier(p.assetID) } : await api.upload(bytes(p.crop), 'png'),
      })),
    );
    frames.forEach((f, i) => (j.photos![i].assetID = f.imageAsset.assetId));
    return { frames, targetResolution: formats[j.format!], canonicalizeToFirstFrame: false };
  }
  const entries = j.references ?? enabled(ctx);
  if (!entries.length || (kind === 'caption' && entries.length > 32))
    throw Error('生成描述需要 1–32 张启用照片。');
  j.inputs ??= importedIDs(state(ctx).row, entries);
  const frames = await Promise.all(
    entries.map(async (f) => {
      const c = validateCamera(f.camera),
        k = c.intrinsics,
        rgb = bytes(f.image),
        ext = checkImage(rgb, k.width, k.height);
      if (kind === 'caption') return { imageAsset: await api.upload(rgb, ext) };
      const linear = f.linear ? bytes(f.linear) : encodeDepth(bytes(f.depth), k);
      const [imageAsset, depthAsset] = await Promise.all([api.upload(rgb, ext), api.upload(linear, 'exr')]);
      return { imageAsset, camera: c, depth: { depthAsset } };
    }),
  );
  checkCurrent(ctx, kind, j, signal);
  if (kind === 'caption') {
    const prompt = j.rawPrompt ?? state(ctx).prompt;
    return { frames, ...(prompt.trim() ? { prompt } : {}) };
  }
  j.targets = active(j);
  j.removed = [];
  const targetCameras = j.targets.map((t) => t.camera);
  validateBatch(ctx.archive, ctx.id, entries, targetCameras);
  const first = j.targets[0],
    prompt = j.savedCaption ?? first.prompt;
  j.enhanced = !j.savedCaption && first.enhance;
  j.revision = first.revision;
  return {
    contextFrames: frames,
    targetCameras,
    modelParameters: { seed: first.seed },
    enhancePrompt: j.enhanced,
    returnDepth: true,
    ...(prompt.trim() ? { prompt } : {}),
  };
}
async function materialize(api: Atlas, j: Job, output: any) {
  return Promise.all(
    output.frames.map(async (f: any, i: number) => {
      const photo = j.photos?.[i],
        target = j.targets[i],
        id = photo?.id ?? target.id;
      if (j.removed?.includes(id)) return;
      const c = validateCamera(f.camera),
        k = c.intrinsics;
      if (photo) {
        const [w, h] = formats[j.format!];
        if (w !== k.width || h !== k.height) throw Error('返回照片的分辨率与工作画幅不符。');
      } else if (!matches(c, target.camera)) throw Error('返回机位与提交构图不一致，已保留原任务。');
      const [rgb, exr, confidence] = await Promise.all([
        api.download(identifier(f.imageAsset.assetId)),
        api.download(identifier(f.depth.depthAsset.assetId)),
        f.depth.confidenceAsset ? api.download(identifier(f.depth.confidenceAsset.assetId)) : undefined,
      ]);
      const ext = checkImage(rgb, k.width, k.height),
        prefix = 'references/' + id + '/';
      const { raw, bounds, focusDistance } = decodeDepth(exr, k);
      const image = prefix + 'rgb.' + ext,
        depth = prefix + 'depth.f32',
        linear = prefix + 'linear.exr',
        conf = prefix + 'confidence.png';
      const assets = new Map([
        [image, rgb],
        [depth, raw],
        [linear, exr],
      ]);
      if (confidence) {
        if (checkImage(confidence, k.width, k.height) !== 'png') throw Error('置信图需要同尺寸 PNG。');
        assets.set(conf, confidence);
      }
      const frame = {
        image,
        depth,
        linear,
        confidence: confidence ? conf : undefined,
        bounds,
        focusDistance,
        label: photo?.label ?? '',
        camera: photo ? compose(c, j.anchor!) : target.camera,
        source: photo ? 'upload' : 'generated',
        intakeID: id,
        operationID: j.operation,
        original: photo?.original,
        crop: photo?.crop,
        promptUsed: output.promptUsed,
        renderSettings: target
          ? { prompt: target.prompt, seed: target.seed, enhance: j.enhanced }
          : undefined,
      };
      return { id, frame, assets };
    }),
  );
}

function complete(
  ctx: Context,
  kind: Kind,
  j: Job,
  results: Awaited<ReturnType<typeof materialize>>,
  signal: AbortSignal,
) {
  checkCurrent(ctx, kind, j, signal);
  const { archive, id } = ctx,
    { row, s, media } = state(ctx),
    view = archive.session(id);
  const caption = kind === 'caption',
    text = caption ? j.output.enhancedPrompt : j.output.promptUsed;
  if (caption && (!text || typeof text !== 'string' || !text.trim()))
    throw Error('场景描述为空，请继续读取。');
  if (kind !== 'append') delete s[kind];
  const next = { ...media };
  if (
    typeof text === 'string' &&
    text.trim() &&
    s.revision === j.revision &&
    (caption || (j.enhanced && !media.caption))
  ) {
    next.caption = { text, stale: !sameInputs(importedIDs(row, enabled(ctx)), j.inputs ?? []) };
    s.captionInputs = j.inputs;
    if (caption) s.revision = uuid();
  }
  if (caption) {
    archive.write(id, { generation: s, viewfinderMedia: next });
    notify(ctx);
    return;
  }
  if (kind === 'append') checkIntake(view.frames, j.format!);
  const assets = new Map<string, Buffer>(),
    frames = [...view.frames],
    added: { id: string; index: number }[] = [];
  const fields: Fields = { viewfinderMedia: next, ...(kind === 'append' ? pending() : { generation: s }) };
  const nodes = row.sceneHierarchy ? [...row.sceneHierarchy.nodes] : null;
  for (const item of results) {
    if (!item || j.removed?.includes(item.id)) continue;
    const { frame } = item;
    if (!frame.label) frame.label = (kind === 'append' ? '参考照片 ' : '新视角 ') + (frames.length + 1);
    added.push({ id: item.id, index: frames.length });
    frames.push(frame);
    for (const [p, b] of item.assets) assets.set(p, b);
    nodes?.push({
      kind: 'photo',
      id: 'photo:' + frame.image,
      name: frame.label,
      hidden: false,
      locked: false,
    });
  }
  if (nodes) fields.sceneHierarchy = { ...row.sceneHierarchy, nodes };
  if (!view.frames.length) {
    next.firstPhoto = frames[0].image;
    fields.previewRelativePath = 'sessions/' + id + '/' + next.firstPhoto;
    fields.showSplat = false;
  }
  next.emptyContext = false;
  next.referenceFrames = 'frames-' + uuid() + '.json';
  assets.set(next.referenceFrames, Buffer.from(stringifySeeds(frames)));
  commit(ctx, fields, assets, ['generation', 'pendingPhoto', 'pendingMultiPhoto']);
  notify(ctx, { changed: true, added });
}
async function run(ctx: Context, kind: Kind, j: Job, signal: AbortSignal) {
  const save = (phase: string) => saveJob(ctx, kind, j, signal, phase);
  const api = new Atlas(ctx.key(), signal);
  if (!j.operation) {
    if (!j.body) {
      save('上传素材');
      const body = await request(ctx, api, kind, j, signal);
      j.body = Buffer.from(stringifySeeds(body)).toString('base64');
    }
    checkCurrent(ctx, kind, j, signal);
    const body = parseSeeds(Buffer.from(j.body, 'base64').toString('utf8'));
    j.submitted = true;
    save('正在提交');
    usage(ctx, kind, j, 'submitted');
    const task = { append: 'images2PosedRGBD', batch: 'atlasGenerate', caption: 'atlasComposePrompt' }[kind];
    const ack = await api.api('tasks:' + task, body, j.id);
    j.operation = identifier(ack.id);
    usage(ctx, kind, j, 'submitted');
    save('等待云端结果');
  }
  while (!j.output) {
    const op = await api.api('operations/' + identifier(j.operation) + ':wait', { timeoutSecs: 30 });
    checkCurrent(ctx, kind, j, signal);
    if (op.id !== j.operation) throw Error('操作编号不符，请继续原任务。');
    if (!op.done) continue;
    if (op.error) throw new Problem('云端任务已失败，请检查设置后重试。', true);
    usage(ctx, kind, j, 'success');
    const output = op.response as any;
    if (kind !== 'caption') {
      if (!Array.isArray(output?.frames) || output.frames.length !== (j.photos?.length ?? j.targets.length))
        throw Error('返回机位数量不符，请继续原任务。');
      output.frames.forEach((f: any, i: number) => {
        if (j.removed?.includes(j.targets[i]?.id)) return;
        const c = validateCamera(f.camera);
        if (kind === 'batch' && !matches(c, j.targets[i].camera))
          throw Error('返回机位与提交构图不一致，请继续核对原任务。');
        if (kind === 'append') checkIntake([{ camera: c } as Frame], j.format!);
        identifier(f.imageAsset?.assetId);
        identifier(f.depth?.depthAsset?.assetId);
        if (f.depth?.confidenceAsset) identifier(f.depth.confidenceAsset.assetId);
      });
    } else if (typeof output?.enhancedPrompt !== 'string' || !output.enhancedPrompt.trim())
      throw Error('场景描述为空，请继续读取。');
    j.output = output;
    if (kind !== 'caption') save('下载 RGB 和深度');
  }
  const results = kind === 'caption' ? [] : await materialize(api, j, j.output);
  complete(ctx, kind, j, results, signal);
}
function start(ctx: Context, kind: Kind) {
  const job = current(ctx, kind);
  if (!job || workers(ctx).has(job.id)) return;
  const controller = new AbortController(),
    signal = controller.signal;
  if (job.terminal) {
    job.retryOf = job.id;
    job.id = uuid();
    job.started = now();
    job.terminal = false;
    job.operation = undefined;
    job.output = undefined;
    job.submitted = false;
    if (kind === 'batch') {
      job.targets = active(job);
      job.removed = [];
      job.body = undefined;
    }
  }
  job.failure = undefined;
  if (!job.operation && !job.submitted) usage(ctx, kind, job, 'preparing');
  if (kind === 'append') ctx.archive.write(ctx.id, pending(job));
  else {
    const { s } = state(ctx);
    s[kind] = job;
    ctx.archive.write(ctx.id, { generation: s });
  }
  workers(ctx).set(job.id, controller);
  notify(ctx);
  void run(ctx, kind, job, signal)
    .catch((error) => {
      if (signal.aborted) return;
      job.terminal = error instanceof Problem && error.terminal;
      const rejected = error instanceof Problem && error.rejected;
      if (rejected) job.submitted = false;
      usage(
        ctx,
        kind,
        job,
        job.terminal
          ? 'failed'
          : rejected
            ? 'rejected'
            : job.submitted || job.operation
              ? 'uncertain'
              : 'unsent',
      );
      job.failure = error instanceof Error ? error.message : '素材或服务响应异常。';
      saveJob(ctx, kind, job, signal, job.terminal ? '任务失败' : '等待恢复');
    })
    .finally(() => {
      workers(ctx).delete(job.id);
      if (signal.aborted) return;
      notify(ctx);
      if (kind === 'batch' && !state(ctx).s.batch) pump(ctx);
    })
    .catch(() => {
      try {
        notify(ctx, { error: '无法更新工程，请检查磁盘并重开工程。' });
      } catch {
        /* Closed project. */
      }
    });
}
function pump(ctx: Context) {
  const { s } = state(ctx);
  if (s.batch) return;
  if (s.waiting.length) {
    s.batch = { ...fresh(), targets: s.waiting };
    s.waiting = [];
  } else s.batch = s.queued.shift();
  if (!s.batch) return;
  s.batch.started = now();
  ctx.archive.write(ctx.id, { generation: s });
  start(ctx, 'batch');
}
function stop(ctx: Context, kind: Kind, j: Job) {
  const w = workers(ctx);
  w.get(j.id)?.abort();
  w.delete(j.id);
  usage(ctx, kind, j, j.submitted || j.operation ? 'uncertain' : 'unsent');
  if (j.operation && !j.terminal && !j.output) {
    try {
      void new Atlas(ctx.key())
        .api('operations/' + identifier(j.operation) + ':cancel', {
          requestId: j.id,
          reason: 'Cancelled in Film Scene',
        })
        .catch(() => {});
    } catch {
      /* Missing credentials do not prevent local removal. */
    }
  }
}
function authorized(data: any, credits: number) {
  if (credits > 0 && data.confirmPaid !== true) throw Error('请确认本次预计消耗 ' + credits + ' 分。');
  if (data.credits !== undefined && credits > data.credits) throw Error('报价已变化，请重新确认。');
}
export function render(ctx: Context, action: 'status'): Promise<ReturnType<typeof status>>;
export function render(
  ctx: Context,
  action: string,
  data?: any,
): Promise<ReturnType<typeof status> | boolean>;
export async function render(ctx: Context, action: string, data: any = {}) {
  const { archive, id } = ctx;
  if (action === 'status') return status(ctx);
  if (!archive.writable) throw Error('请先另存工作副本。');
  if (action === 'stagePhoto') {
    const { index, token, photo } = data;
    if (!Number.isInteger(index) || index < 0 || index >= 64 || typeof token !== 'string' || !token || !photo)
      throw Error('无效的照片选择。');
    let all = stagedPhotos.get(archive);
    if (!all) stagedPhotos.set(archive, (all = new Map()));
    const item = all.get(id);
    const photos = item?.token === token ? item.photos : [];
    photos[index] = photo;
    all.set(id, { token, photos });
    return true;
  }
  if (action === 'discardPhotos') {
    const all = stagedPhotos.get(archive);
    if (all?.get(id)?.token === data.token) all?.delete(id);
    return true;
  }
  const { s, media, prompt, row, append } = state(ctx);
  if (row.viewfinderTask && !row.viewfinderTask.finished) throw Error('请先完成或取消当前起步任务。');
  const target = (camera: Camera): Target => ({
    id: uuid(),
    camera: validateCamera(camera),
    revision: s.revision,
    prompt,
    seed: s.seed,
    enhance: s.enhance,
  });
  const save = (fields: Fields = {}) => archive.write(id, { generation: s, ...fields });
  if (action === 'stage') {
    const t = target(data.camera);
    const k = t.camera.intrinsics,
      format = archive.session(id).format;
    if (k.width !== formats[format]?.[0] || k.height !== formats[format]?.[1])
      throw Error('机位分辨率与当前工作画幅不一致。');
    if (status(ctx).targets.some((v) => matches(v.camera, t.camera))) throw Error('已有相同机位。');
    s.staged.push(t);
    save();
    return notify(ctx, { stagedID: t.id });
  }
  if (action === 'settings') {
    const { seed, locked, enhance, clearCaption } = data;
    if (
      media.caption &&
      !clearCaption &&
      ((data.prompt !== undefined && data.prompt !== prompt) || enhance !== undefined)
    )
      throw Error('请先清除完整描述再修改原文或增强设置。');
    if (
      (locked !== undefined && typeof locked !== 'boolean') ||
      (enhance !== undefined && typeof enhance !== 'boolean') ||
      (data.prompt !== undefined && typeof data.prompt !== 'string')
    )
      throw Error('请检查生成设置。');
    if (seed !== undefined) s.seed = normalizeSeed(seed);
    s.locked = locked ?? s.locked;
    s.enhance = enhance ?? s.enhance;
    const next = { ...media },
      old = s.caption;
    if (clearCaption || (data.prompt !== undefined && data.prompt !== prompt)) {
      s.revision = uuid();
      delete s.caption;
      delete s.captionInputs;
      delete next.caption;
      if (data.prompt !== undefined) next.importedPrompt = data.prompt;
    }
    save({
      viewfinderMedia: next,
      viewfinderSettings: {
        seed: s.seed,
        locked: s.locked,
        enhance: s.enhance,
        prompt: data.prompt ?? prompt,
      },
    });
    if (old && !s.caption) stop(ctx, 'caption', old);
  } else if (action === 'submit' || action === 'enqueue') {
    const staged = action === 'submit' && s.staged.length;
    const targets = staged ? s.staged.map((t) => ({ ...target(t.camera), id: t.id })) : [target(data.camera)];
    authorized(data, price(targets.length));
    ctx.key();
    const references = enabled(ctx, data.hidden);
    validateBatch(
      archive,
      id,
      references,
      targets.map((t) => t.camera),
    );
    const job = {
      ...fresh(),
      targets,
      references,
      inputs: importedIDs(row, references),
      savedCaption: media.caption?.text,
    };
    if (staged) s.staged = [];
    s.queued.push(job);
    if (!s.locked) s.seed = nextSeed(s.seed);
    save();
    usage(ctx, 'batch', job, 'queued');
    pump(ctx);
  } else if (action === 'caption') {
    authorized(data, quote('caption').total);
    if (s.caption || append) throw Error('请先完成定位或当前描述任务。');
    const references = enabled(ctx, data.hidden);
    if (references.length < 1 || references.length > 32)
      throw Error('本次生成描述需要启用 1–32 张参考照片。');
    ctx.key();
    s.initialCaption = true;
    s.caption = {
      ...fresh(),
      references,
      inputs: importedIDs(row, references),
      revision: s.revision,
      rawPrompt: prompt,
    };
    save();
    start(ctx, 'caption');
  } else if (action === 'append') {
    if (append) throw Error('请先完成或取消当前追加任务。');
    const view = archive.session(id),
      format = view.frames.length ? view.format : (data.format ?? view.format);
    checkIntake(view.frames, format);
    if (data.path && (!ctx.trustedPaths || !view.frames.length)) throw Error('请从已标定会话选取照片。');
    const inputsForAppend = data.token ? stagedInputs(ctx, data) : data.photos;
    authorized(data, quote('pose', data.path ? 1 : (inputsForAppend?.length ?? 1)).total);
    ctx.key();
    const photos = data.path ? await fromPath(data, format) : inputsForAppend;
    if (archive.rows.get(id) !== row) throw Error('工程已变化，请重新确认。');
    const { assets, requestID, inputs } = prepareIntake(photos, data.anchor, format);
    const job = { ...fresh(), id: requestID, photos: inputs, anchor: data.anchor, format };
    archive.write(id, { workFormat: format, ...pending(job) }, assets);
    stagedPhotos.get(archive)?.delete(id);
    start(ctx, 'append');
  } else if (action === 'remove') {
    const remove = (t: Target) => t.id !== data.id;
    s.staged = s.staged.filter(remove);
    s.waiting = s.waiting.filter(remove);
    s.queued = s.queued.filter((j) => {
      j.targets = j.targets.filter(remove);
      if (!j.targets.length) usage(ctx, 'batch', j, 'unsent');
      return j.targets.length;
    });
    let stopped: Job | undefined;
    if (s.batch && active(s.batch).some((t) => !remove(t))) {
      if (active(s.batch).length === 1) {
        stopped = s.batch;
        delete s.batch;
      } else (s.batch.removed ??= []).push(data.id);
    }
    save();
    if (stopped) {
      stop(ctx, 'batch', stopped);
      pump(ctx);
    }
  } else if (action === 'resume' || action === 'cancel') {
    const kind: Kind = data.kind;
    if (!['batch', 'caption', 'append'].includes(kind)) throw Error('请选择任务。');
    const job = current(ctx, kind);
    if (!job) {
      if (kind === 'batch' && action === 'resume' && (s.waiting.length || s.queued.length)) {
        authorized(data, price(s.waiting.length || s.queued[0].targets.length));
        ctx.key();
        pump(ctx);
        return notify(ctx);
      }
      throw Error('任务已结束或已移除。');
    }
    if (data.id && job.id !== data.id) throw Error('任务已变化，请重新确认。');
    if (action === 'resume') {
      authorized(data, describe(ctx, kind, job)!.credits);
      ctx.key();
      start(ctx, kind);
    } else {
      if (kind === 'append') archive.write(id, pending());
      else {
        delete s[kind];
        save();
      }
      stop(ctx, kind, job);
      if (kind === 'batch') pump(ctx);
    }
  } else throw Error('未知渲染操作。');
  return notify(ctx);
}
