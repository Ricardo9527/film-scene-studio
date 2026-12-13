import { parseSeeds, stringifySeeds } from './seed';
import { type Archive } from './archive';
import { Atlas, identifier, Problem } from './atlas';
import { validateCamera, imageType } from './cloud';
import { decodeDepth, encodeDepth } from './depth';
import { photo } from './referencesZip';
import { matches } from './renderRules';
import { recordUsage, type UsageEvent } from './usage';
import {
  discardable,
  group,
  prompts,
  read,
  records,
  type Context,
  type Job,
  type RecordB,
} from './replaceModel';

type Run = { job: Job; controller: AbortController; phase: string };
const runs = new WeakMap<Archive, Map<string, Run>>();
export function replaceBusy(archive: Archive) {
  return !!runs.get(archive)?.size;
}
export function running(ctx: Context) {
  const run = runs.get(ctx.archive)?.get(ctx.id);
  return run && { jobID: run.job.id, phase: run.phase };
}
export function abort(ctx: Context, r: RecordB) {
  if (!discardable(r)) throw Error('预览已提交或扣费待确认，请继续原任务。');
  const run = runs.get(ctx.archive)?.get(ctx.id);
  if (run?.job.id === r.job.id) run.controller.abort();
  recordUsage(ctx.archive, ctx.id, { id: r.job.id, task: 'render', state: 'unsent', group: group(r) });
}
async function prepare(ctx: Context, api: Atlas, r: RecordB) {
  const t = r.job.targets[0],
    a = r.reference;
  const context = async (camera: typeof t.camera, image: string, depth: Buffer) => {
    const bytes = read(ctx, image),
      ext = photo(bytes, camera.intrinsics);
    const [imageAsset, depthAsset] = await Promise.all([api.upload(bytes, ext), api.upload(depth, 'exr')]);
    return { camera: validateCamera(camera), imageAsset, depth: { depthAsset } };
  };
  const linear = a.linear ? read(ctx, a.linear) : encodeDepth(read(ctx, a.depth), a.camera.intrinsics);
  const contextFrames = await Promise.all([
    context(a.camera, a.image, linear),
    context(t.camera, r.editedImage, read(ctx, r.maskedDepth)),
  ]);
  return {
    contextFrames,
    targetCameras: [validateCamera(t.camera)],
    modelParameters: { seed: t.seed },
    enhancePrompt: t.enhance,
    returnDepth: true,
    ...(t.prompt.trim() ? { prompt: t.prompt } : {}),
  };
}
async function materialize(api: Atlas, r: RecordB, output: any, assets: Map<string, Buffer>) {
  const list = output?.frames,
    t = r.job.targets[0];
  if (!Array.isArray(list) || list.length !== 1 || !matches(t.camera, validateCamera(list[0].camera)))
    throw Error('结果数量或机位与原机位不符，请核对原任务。');
  const f = list[0],
    k = t.camera.intrinsics,
    load = (v: any) => api.download(identifier(v?.assetId));
  const [rgb, linear, confidence, mask] = await Promise.all([
    load(f.imageAsset),
    load(f.depth?.depthAsset),
    f.depth?.confidenceAsset ? load(f.depth.confidenceAsset) : undefined,
    f.maskAsset ? load(f.maskAsset) : undefined,
  ]);
  const { raw, bounds, focusDistance } = decodeDepth(linear, k);
  const folder = 'replacements/' + r.job.id + '/result/';
  const put = (path: string, b: Buffer) => {
    assets.set(folder + path, b);
    return folder + path;
  };
  if (confidence) photo(confidence, k, true);
  if (mask) put('mask.png', mask);
  r.generated = {
    camera: t.camera,
    label: r.original.label,
    source: 'generated',
    operationID: r.job.operation,
    image: put('rgb.' + photo(rgb, k), rgb),
    linear: put('linear.exr', linear),
    depth: put('depth.f32', raw),
    confidence: confidence ? put('confidence.png', confidence) : undefined,
    bounds,
    focusDistance,
  };
}
// Persist the immutable body and dispatch marker before the paid request. Resuming
// an accepted operation never enters the submission branch.
export async function execute(ctx: Context, job: Job, r?: RecordB, signature?: string) {
  const { archive, id } = ctx;
  let tasks = runs.get(archive);
  if (!tasks) runs.set(archive, (tasks = new Map()));
  if (tasks.has(id)) throw Error('当前会话已有局部修改任务。');
  const run = { job, controller: new AbortController(), phase: '准备素材' };
  tasks.set(id, run);
  const signal = run.controller.signal;
  const notify = (phase: string) => {
    run.phase = phase;
    ctx.notify({ id, jobID: job.id, phase, running: true, canCancel: r && discardable(r) });
  };
  const save = (assets = new Map<string, Buffer>(), done = false) => {
    signal.throwIfAborted();
    if (r) {
      const list = records(ctx).slice(),
        i = list.findIndex((item) => item.job.id === job.id);
      if (i < 0) throw Error('原任务已移除。');
      list[i] = r;
      archive.write(id, { replacements: list }, assets);
    } else {
      const jobs = { ...prompts(ctx) };
      if (done) delete jobs[signature!];
      else jobs[signature!] = job;
      archive.write(id, { replacementPromptJobs: jobs });
    }
  };
  const log = (state: UsageEvent['state']) =>
    recordUsage(archive, id, {
      id: job.id,
      task: r ? 'render' : 'caption',
      state,
      title: r ? '生成替换预览' : '重新生成替换提示词',
      group: r ? group(r) : job.id,
      operation: job.operation,
      targets: job.targets.map((t) => t.id),
    });
  const uncertain = !job.operation && (r ? !discardable(r) : (job.dispatched ?? !!job.body));
  let success = false;
  try {
    const api = new Atlas(ctx.key(), signal);
    delete job.failure;
    if (!job.operation) {
      log('preparing');
      if (!job.body) {
        notify('上传素材');
        let body;
        if (r) body = await prepare(ctx, api, r);
        else {
          const bytes = read(ctx, job.editedImage!);

          const imageAsset = await api.upload(bytes, imageType(bytes));
          body = { frames: [{ imageAsset }], prompt: job.direction || undefined };
        }
        job.body = Buffer.from(stringifySeeds(body)).toString('base64');
      }
      signal.throwIfAborted();
      const body = parseSeeds(Buffer.from(job.body, 'base64').toString('utf8'));
      if (r) r.dispatched = true;
      else job.dispatched = true;
      save();
      log('submitted');
      notify('正在提交');
      const ack = await api.api('tasks:' + (r ? 'atlasGenerate' : 'atlasComposePrompt'), body, job.id);
      job.operation = identifier(ack.id);
      log('submitted');
      save();
    }
    notify('等待云端结果');
    while (true) {
      const response = await api.api('operations/' + identifier(job.operation) + ':wait', {
        timeoutSecs: 30,
      });
      if (response.id !== job.operation) throw new Problem('返回的操作编号不匹配，请继续原任务。');
      if (!response.done) continue;
      if (response.error) throw new Problem('云端任务已结束，未能生成结果。', true);
      success = true;
      log('success');
      const output: any = response.response;
      if (!r) {
        const prompt = output?.enhancedPrompt;
        if (typeof prompt !== 'string' || !prompt.trim()) throw Error('返回提示词为空，请继续原任务。');
        save(undefined, true);
        return { prompt };
      }
      notify('正在下载图片和深度');
      const assets = new Map<string, Buffer>();
      await materialize(api, r, output, assets);
      save(assets);
      return { id: job.id };
    }
  } catch (error) {
    if (signal.aborted) return { cancelled: true };
    const rejected = error instanceof Problem && error.rejected && !uncertain;
    job.terminal = !!(rejected || (error instanceof Problem && error.terminal));
    const submitted = !!(job.operation || r?.dispatched || job.dispatched || uncertain);
    if (r) delete r.generated;
    job.failure = error instanceof Error ? error.message : '生成中断，请继续原任务。';
    if (!job.terminal && submitted && !job.operation) job.failure += ' 扣费状态待确认，只能使用原请求继续。';
    if (!success) log(rejected ? 'rejected' : job.terminal ? 'failed' : submitted ? 'uncertain' : 'unsent');
    save();
    throw Error(job.failure);
  } finally {
    tasks.delete(id);
    ctx.notify({ id, jobID: job.id, running: false });
  }
}
