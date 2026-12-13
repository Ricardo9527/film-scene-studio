import { parseSeeds, stringifySeeds } from './seed';
import { randomUUID } from 'node:crypto';
import { camera, type Archive } from './archive';
import { Atlas, identifier, Problem } from './atlas';
import { checkImage, decodeDepth, encodeDepth } from './depth';
import { recordUsage } from './usage';
import { assertPose, type VideoPath, type VideoTake } from './videoModel';

export type Context = { archive: Archive; id: string; key: () => string; notify: (p: any) => void };
export const uuid = () => randomUUID().toUpperCase();
export function paths(ctx: Context): VideoPath[] {
  return (ctx.archive.rows.get(ctx.id)?.videoPaths as VideoPath[]) ?? [];
}
export const prefix = (ctx: Context) => 'sessions/' + ctx.id + '/';
export const stem = (i: number) => 'frame-' + String(i + 1).padStart(4, '0');
export const output = (take: VideoTake, i: number, depth = false) =>
  'video/' + identifier(take.id) + '/' + stem(i) + (depth ? '-depth.exr' : '.png');
export function find(ctx: Context, id: string) {
  const path = paths(ctx).find((p) => p.takes.some((t) => t.id === id));
  const take = path?.takes.find((t) => t.id === id);
  if (!path || !take) throw Error('视频版本不存在。');
  return { path, take };
}
export function persist(ctx: Context, take: VideoTake) {
  const current = find(ctx, take.id);
  const all = paths(ctx).map((p) =>
    p !== current.path
      ? p
      : {
          ...p,
          takes: p.takes.map((t) => (t.id === take.id ? take : t)),
          ...(take.done ? { selected: take.id } : {}),
        },
  );
  ctx.archive.write(ctx.id, { videoPaths: all });
}
type Job = { take: VideoTake; controller: AbortController; session: string };
const active = new WeakMap<Archive, Map<string, Job>>();
export const running = (ctx: Context, id: string) => active.get(ctx.archive)?.get(id)?.session === ctx.id;
export const videoBusy = (archive: Archive) => !!active.get(archive)?.size;
function usage(
  ctx: Context,
  t: VideoTake,
  state: 'preparing' | 'submitted' | 'success' | 'failed' | 'uncertain' | 'unsent' | 'rejected',
) {
  recordUsage(ctx.archive, ctx.id, {
    id: t.id,
    task: 'render',
    state,
    quantity: t.cameras.length,
    output: t.returnDepth ? 'RGBD' : 'RGB',
    title: '视频',
    operation: t.operation,
  });
}
async function prepare(ctx: Context, t: VideoTake, api: Atlas) {
  const contextFrames = await Promise.all(
    t.references.map(async (f) => {
      const read = (path: string) => ctx.archive.data(prefix(ctx) + path),
        k = f.camera.intrinsics;
      const rgb = read(f.image),
        ext = checkImage(rgb, k.width, k.height);
      const linear = f.linear ? read(f.linear) : encodeDepth(read(f.depth), k);
      const [imageAsset, depthAsset] = await Promise.all([api.upload(rgb, ext), api.upload(linear, 'exr')]);
      return {
        imageAsset,
        depth: { depthAsset },
        camera: { ...f.camera, extrinsics: { ...f.camera.extrinsics, coordinateSystem: 'rub' } },
      };
    }),
  );
  return Buffer.from(
    stringifySeeds({
      contextFrames,
      targetCameras: t.cameras,
      returnDepth: !!t.returnDepth,
      enhancePrompt: t.enhance,
      modelParameters: { seed: t.seed },
      ...(t.prompt.trim() ? { prompt: t.prompt } : {}),
    }),
  ).toString('base64');
}
async function requestCancel(api: Atlas, t: VideoTake) {
  await api.api('operations/' + identifier(t.operation) + ':cancel', {
    requestId: t.id,
    reason: 'Cancelled in Film Scene',
  });
}
async function run(ctx: Context, job: Job) {
  const {
    take: t,
    controller: { signal },
  } = job;
  const notify = (phase: string) => ctx.notify({ id: t.id, phase, running: true, operation: t.operation });
  const api = new Atlas(ctx.key(), signal);
  t.failure = undefined;
  if (!t.operation) {
    usage(ctx, t, 'preparing');
    if (!t.body) {
      notify('上传参考');
      t.body = await prepare(ctx, t, api);
      signal.throwIfAborted();
    }
    const body = parseSeeds(Buffer.from(t.body, 'base64').toString());
    if (body.targetCameras?.length !== t.cameras.length || !!body.returnDepth !== !!t.returnDepth)
      throw Error('请求与原视频任务不一致。');
    t.submitted = true;
    persist(ctx, t);
    usage(ctx, t, 'submitted');
    notify('正在提交');
    const ack = await api.api('tasks:atlasGenerate', body, t.id);
    t.operation = identifier(ack.id);
    persist(ctx, t);
    usage(ctx, t, 'submitted');
  }
  if (!t.outputs) {
    if (t.cancelRequested) await requestCancel(api, t);
    notify('等待云端结果');
    while (true) {
      const op = await api.api('operations/' + identifier(t.operation) + ':wait', { timeoutSecs: 30 });
      if (op.id !== t.operation) throw Error('操作编号不匹配，已保留原任务。');
      if (!op.done) continue;
      if (op.error) {
        const code = (op.error as any).code;
        t.terminal = true;
        t.failure =
          code === 1 || code === 'CANCELLED' ? '云端已取消' : '云端视频生成失败，请检查输入和账户。';
        persist(ctx, t);
        usage(ctx, t, 'failed');
        return;
      }
      usage(ctx, t, 'success');
      const { frames, promptUsed } = op.response as any;
      if (!Array.isArray(frames) || frames.length !== t.cameras.length)
        throw Error('返回帧数与路径不符，请继续原任务。');
      t.resultCameras = frames.map((f, i) => {
        const target = t.cameras[i],
          c = camera(f.camera ?? target);
        assertPose(c.extrinsics);
        if (
          c.intrinsics.width !== target.intrinsics.width ||
          c.intrinsics.height !== target.intrinsics.height
        )
          throw Error('第 ' + (i + 1) + ' 帧尺寸与相机不符。');
        return c;
      });
      t.outputs = frames.map((f) => ({
        image: identifier(f.imageAsset?.assetId),
        ...(t.returnDepth ? { depth: identifier(f.depth?.depthAsset?.assetId) } : {}),
      }));
      if (typeof promptUsed === 'string') t.promptUsed = promptUsed;
      persist(ctx, t);
      break;
    }
  }
  const frames = t.outputs;
  let completed = 0;
  notify('下载 0 / ' + frames.length);
  // Store validated assets individually. A restart can skip every completed file.
  const results = await Promise.allSettled(
    frames.map(async (frame, i) => {
      const k = (t.resultCameras ?? t.cameras)[i].intrinsics;
      const downloads = await Promise.allSettled(
        (t.returnDepth ? [false, true] : [false]).map(async (depth) => {
          const name = output(t, i, depth);
          if (ctx.archive.has(prefix(ctx) + name)) return;
          const data = await api.download(identifier(depth ? frame.depth : frame.image));
          if (depth) {
            try {
              decodeDepth(data, k);
            } catch (e) {
              if ((e as Error).message !== '深度图缺少有效采样') throw e;
            }
          } else checkImage(data, k.width, k.height);
          ctx.archive.write(ctx.id, {}, new Map([[name, data]]));
        }),
      );
      for (const d of downloads) if (d.status === 'rejected') throw d.reason;
      notify('下载 ' + ++completed + ' / ' + frames.length);
    }),
  );
  for (const r of results) if (r.status === 'rejected') throw r.reason;
  t.done = true;
  t.body = undefined;
  t.outputs = undefined;
  persist(ctx, t);
}
export function resume(ctx: Context, id: string) {
  if (running(ctx, id)) return;
  const t = structuredClone(find(ctx, id).take);
  if (t.terminal || t.done) throw Error('该任务已结束。');
  const map = active.get(ctx.archive) ?? new Map<string, Job>();
  active.set(ctx.archive, map);
  const job = { take: t, controller: new AbortController(), session: ctx.id };
  map.set(id, job);
  void run(ctx, job)
    .catch((e) => {
      if (job.controller.signal.aborted) return;
      t.done = false;
      t.failure = e instanceof Error ? e.message : '生成中断，请继续原任务。';
      if (e instanceof Problem && e.rejected && !t.operation) t.submitted = false;
      persist(ctx, t);
      if (!t.outputs)
        usage(ctx, t, t.submitted === false ? 'rejected' : t.operation || t.body ? 'uncertain' : 'unsent');
    })
    .catch((e) => {
      t.failure = String(e);
    })
    .finally(() => {
      map.delete(id);
      ctx.notify({
        id,
        phase: t.failure ?? (t.cancelRequested ? '云端已完成，结果已保留' : '渲染完成'),
        running: false,
        done: t.done,
      });
    });
}
export async function cancel(ctx: Context, id: string) {
  const job = active.get(ctx.archive)?.get(id);
  const t = job?.take ?? structuredClone(find(ctx, id).take);
  if (t.done || t.terminal || t.outputs) throw Error('云端已结束，请查看结果或继续下载。');
  if (!t.operation && (!t.body || t.submitted === false)) {
    job?.controller.abort();
    t.terminal = true;
    t.failure = '本地已取消';
    persist(ctx, t);
    usage(ctx, t, 'unsent');
    return;
  }
  if (!t.operation && !job) throw Error('提交回执待确认。请核对原任务后按原幂等键继续。');
  t.cancelRequested = true;
  persist(ctx, t);
  if (!t.operation) return;
  if (!job) return resume(ctx, id);
  await requestCancel(new Atlas(ctx.key()), t);
  if (!t.done && !t.terminal) ctx.notify({ id, phase: '已请求取消，等待云端确认', running: true });
}
