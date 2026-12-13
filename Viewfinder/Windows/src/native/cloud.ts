import { stringifySeeds, normalizeSeed, nextSeed } from './seed';
import { recordUsage, type UsageEvent } from './usage';
import { decode as png } from 'fast-png';
import { randomUUID } from 'node:crypto';
import { DatabaseSync } from 'node:sqlite';
import { openSync, closeSync, unlinkSync } from 'node:fs';
import { basename, extname } from 'node:path';
import { Archive, camera } from './archive';
import { Atlas, identifier, Problem } from './atlas';
import {
  formats,
  type Camera,
  type Fields,
  type Frame,
  type ImportInput,
  type Progress,
  type RenderSettings,
  type PhotoCrop,
  type Selection,
  type TextHistory,
  type TextRequest,
  type TextVersion,
} from './contracts';
import { checkImage, decodeDepth, encodeDepth } from './depth';

const uuid = () => randomUUID().toUpperCase();
interface Raster {
  rgb: string;
  linear: string;
  confidence?: string;
  camera: Camera;
  prompt?: string;
}
interface Source {
  id: string;
  label: string;
  original: string;
  crop: string;
  position: number[];
  assetID?: string;
}
interface Job extends Omit<Progress, 'running'> {
  format: string;
  position?: number[];
  caption?: boolean;
  crop?: string;
  original?: string;
  references?: Frame[];
  settings?: RenderSettings;
  body?: Fields;
  output?: Raster;
  outputs?: Raster[];
  inputs?: Source[];
  version?: TextVersion;
  cancelRequested?: boolean;
  submitted?: boolean;
  group?: string;
  auto?: Job;
  captionText?: string;
}
function taskOf(a: Archive, id: string) {
  return a.rows.get(id)?.viewfinderTask as Job | undefined;
}
function status(job: Job, running: boolean): Progress {
  const { id, phase, error, kind, operation, finished, cancelled, target } = job;
  return { id, phase, error, kind, operation, finished, cancelled, target, running };
}
export function validateCamera(c: Camera) {
  camera(c);
  if (Math.abs(Math.hypot(...c.extrinsics.quaternion) - 1) > 1e-5) throw new Problem('机位旋转未归一化。');
  const { width, height, fx, fy, cx, cy } = c.intrinsics;
  const { position, quaternion } = c.extrinsics;
  return {
    intrinsics: { width, height, fx, fy, cx, cy },
    extrinsics: { position, quaternion, coordinateSystem: 'rub' },
  };
}
function validateOutput(c: Camera, job: Job) {
  const [w, h] = formats[job.format],
    k = c.intrinsics;
  if (k.width !== w || k.height !== h) throw new Problem('返回画幅与目标机位不符，已保留原任务。');
  const target = job.target;
  if (!target) return;
  const e = c.extrinsics,
    expected = target.extrinsics;
  const dot = e.quaternion.reduce((sum, v, i) => sum + v * expected.quaternion[i], 0);
  if (
    Math.abs(Math.abs(dot) - 1) >= 1e-6 ||
    e.position.some((v, i) => Math.abs(v - expected.position[i]) >= 1e-5) ||
    (['fx', 'fy', 'cx', 'cy'] as const).some((p) => Math.abs(k[p] - target.intrinsics[p]) >= 1e-3)
  )
    throw new Problem('返回机位与提交构图不一致，请继续核对原任务。');
}
export function createProject(path: string, photo: Buffer, input: ImportInput) {
  const crop = cropData(input, input.format);
  const id = uuid();
  const original = 'input/original.' + imageType(photo);
  const job: Job = {
    kind: 'pose',
    format: input.format,
    id: uuid(),
    phase: '等待估深',
    position: input.position,
    caption: input.caption,
    crop: 'input/crop.png',
    original,
  };
  return initialize(
    path,
    id,
    input.name,
    job,
    {
      viewfinderStart: { kind: 'singleImage', photos: [original] },
      viewfinderMedia: { firstPhoto: job.crop },
      previewRelativePath: 'sessions/' + id + '/' + job.crop,
    },
    new Map([
      [original, photo],
      ['input/crop.png', crop],
    ]),
  );
}
function initialize(
  path: string,
  id: string,
  name: string,
  job: Job,
  fields: Fields,
  assets: Map<string, Buffer>,
) {
  const project = uuid(),
    now = new Date().toISOString().replace(/\.\d{3}Z$/, 'Z');
  const header = {
    id: project,
    name: basename(path, extname(path)),
    createdAt: now,
    updatedAt: now,
    schemaVersion: 1,
    sessions: [id],
    lastOpenedSessionId: id,
    lastOpenedSessionByTool: { viewfinder: id },
  };
  const row = {
    id,
    tool: 'viewfinder',
    name: name.trim() || '取景',
    createdAt: now,
    updatedAt: now,
    workFormat: job.format,
    ...fields,
    viewfinderTask: job,
  };
  closeSync(openSync(path, 'wx'));
  try {
    const db = new DatabaseSync(path);
    try {
      db.exec(
        'PRAGMA application_id=0x4653434E; PRAGMA user_version=1; BEGIN IMMEDIATE; CREATE TABLE manifest(key TEXT PRIMARY KEY,json BLOB NOT NULL); CREATE TABLE assets(path TEXT NOT NULL,part INTEGER NOT NULL,bytes BLOB NOT NULL,PRIMARY KEY(path,part))',
      );
      const set = db.prepare('INSERT INTO manifest VALUES(?,?)');
      set.run('project', Buffer.from(stringifySeeds(header)));
      set.run(id, Buffer.from(stringifySeeds(row)));
      const insert = db.prepare('INSERT INTO assets VALUES(?,?,?)');
      for (const [name, bytes] of assets)
        for (let offset = 0; offset < bytes.length; offset += 1048576)
          insert.run(
            'sessions/' + id + '/' + name,
            offset / 1048576,
            bytes.subarray(offset, offset + 1048576),
          );
      db.exec('COMMIT');
    } finally {
      db.close();
    }
  } catch (e) {
    unlinkSync(path);
    throw e;
  }
  return id;
}

function cropData(input: PhotoCrop, format: string) {
  const pixels = formats[format];
  if (
    !Array.isArray(pixels) ||
    !input.crop.startsWith('data:image/png;base64,') ||
    input.position.length !== 2 ||
    !input.position.every((n) => Number.isFinite(n) && n >= 0 && n <= 1)
  )
    throw Error('画幅或裁切位置无效');
  const bytes = Buffer.from(input.crop.split(',')[1], 'base64');
  if (checkImage(bytes, ...pixels) !== 'png') throw Error('裁切图像格式无效');
  return bytes;
}
export function createMultiProject(
  path: string,
  name: string,
  format: string,
  photos: Buffer[],
  crops: PhotoCrop[],
) {
  if (photos.length < 2 || photos.length > 64 || photos.length !== crops.length)
    throw Error('请选择 2–64 张照片并逐张确认裁切。');
  const id = uuid(),
    assets = new Map<string, Buffer>();
  const inputs = photos.map((photo, i) => {
    const original = 'input/' + i + '.' + imageType(photo),
      crop = 'input/crop-' + i + '.png';
    assets.set(original, photo);
    assets.set(crop, cropData(crops[i], format));
    return { id: uuid(), label: '参考照片 ' + (i + 1), original, crop, position: crops[i].position };
  });
  const job: Job = { kind: 'pose', format, id: uuid(), phase: '等待联合估深', inputs, caption: true };
  return initialize(
    path,
    id,
    name,
    job,
    {
      viewfinderStart: { kind: 'multiImage', photos: inputs.map((i) => i.original) },
      viewfinderMedia: { firstPhoto: inputs[0].crop },
      previewRelativePath: 'sessions/' + id + '/' + inputs[0].crop,
    },
    assets,
  );
}
function textJob(request: TextRequest): Job {
  const { format, count } = request,
    prompt = request.prompt.trim();
  if (!prompt || ![1, 2, 4].includes(count) || !Array.isArray(formats[format]))
    throw Error('请输入场景提示词并选择画幅与张数。');
  const id = uuid();
  return {
    kind: 'text',
    format,
    id,
    phase: '等待生成候选',
    version: { id, request: { format, count, prompt }, terminal: false },
    body: { prompt, aspectRatio: format, numSamples: count },
  };
}
export function createTextProject(path: string, name: string, request: TextRequest) {
  const job = textJob(request);
  return initialize(
    path,
    uuid(),
    name,
    job,
    {
      viewfinderStart: {
        kind: 'text',
        photos: [],
        prompt: request.prompt,
        textImages: { versions: [job.version] },
      },
      viewfinderMedia: {},
    },
    new Map(),
  );
}
export function imageType(bytes: Buffer) {
  if (bytes.subarray(0, 8).equals(Buffer.from('89504e470d0a1a0a', 'hex'))) return 'png';
  if (bytes[0] === 255 && bytes[1] === 216) return 'jpg';
  if (bytes.toString('ascii', 8, 12) === 'WEBP') return 'webp';
  throw Error('请选择 JPEG、PNG 或 WebP 照片');
}
export { Atlas };
export class Cloud {
  private running = new Map<string, { job: Job; controller: AbortController }>();
  constructor(
    readonly archive: Archive,
    private key: () => string,
    private notify: (session: string, p: Progress) => void,
  ) {}
  get busy() {
    return this.running.size > 0;
  }
  progress(id: string) {
    const job = taskOf(this.archive, id);
    return job ? status(job, this.running.has(id)) : undefined;
  }
  private history(id: string): TextHistory {
    const s = this.archive.session(id);
    if (s.frames.length || !s.textImages || s.textImages.accepted || this.running.has(id))
      throw Error('当前会话不能修改起始图');
    return structuredClone(s.textImages);
  }
  text(id: string, request: TextRequest) {
    const history = this.history(id),
      current = taskOf(this.archive, id);
    if ((current && !current.finished) || history.versions.some((v) => !v.candidates && !v.terminal))
      throw Error('请先完成或取消当前轮次');
    const job = textJob(request);
    history.versions.push(job.version!);
    this.archive.write(id, {
      viewfinderTask: job,
      'viewfinderStart.textImages': history,
      'viewfinderStart.prompt': request.prompt,
      workFormat: request.format,
    });
    this.resume(id);
  }
  selectText(id: string, selection: Selection, input?: ImportInput) {
    const h = this.history(id),
      v = h.versions.find((v) => v.id === selection.version),
      c = v?.candidates?.[selection.index];
    const current = taskOf(this.archive, id);
    if (!c || !v || !Number.isInteger(selection.index) || (current && !current.finished))
      throw Error('请先完成当前轮次并选择候选图');
    h.selected = selection;
    if (!input) {
      this.archive.write(id, { 'viewfinderStart.textImages': h });
      return;
    }
    const crop = 'input/' + uuid() + '.png',
      bytes = cropData(input, input.format);
    h.accepted = selection;
    const job: Job = {
      kind: 'pose',
      id: uuid(),
      format: input.format,
      phase: '等待估深',
      original: c.original,
      crop,
      position: input.position,
      caption: input.caption,
    };
    this.archive.write(
      id,
      {
        viewfinderTask: job,
        workFormat: input.format,
        'viewfinderStart.textImages': h,
        'viewfinderStart.prompt': v.request.prompt,
        'viewfinderMedia.firstPhoto': crop,
        previewRelativePath: 'sessions/' + id + '/' + crop,
      },
      new Map([[crop, bytes]]),
    );
    this.resume(id);
  }
  render(id: string, target: Camera, hidden: number[], settings: RenderSettings) {
    const current = taskOf(this.archive, id);
    if (this.running.has(id) || (current && !current.finished)) throw Error('请先处理在途任务');
    const s = this.archive.session(id),
      references = s.frames.filter((_, i) => !hidden.includes(i));
    if (!references.length) throw Error('请启用至少一张空间参考');
    if (references.length > 127) throw Error('参考数量超出 Atlas 单镜视图预算，请减少本次参考。');
    const k = references[0].camera.intrinsics;
    if (
      references.some((f) => f.camera.intrinsics.width !== k.width || f.camera.intrinsics.height !== k.height)
    )
      throw Error('请停用分辨率不一致的参考帧。');
    target = validateCamera(target);
    if (
      !references.some(
        (f) =>
          Math.hypot(...f.camera.extrinsics.position.map((v, i) => v - target.extrinsics.position[i])) > 1e-6,
      )
    )
      throw Error('请先平移机位。仅转动或变焦无法恢复深度。');
    const lens = target.intrinsics;
    if (!formats[s.format] || formats[s.format][0] !== lens.width || formats[s.format][1] !== lens.height)
      throw Error('目标分辨率不受支持。');
    if (
      (references.length > 11 || s.format === '9:16') &&
      (k.width * lens.height !== k.height * lens.width ||
        Math.abs(lens.cx / lens.width - 0.5) > 0.05 ||
        Math.abs(lens.cy / lens.height - 0.5) > 0.05)
    )
      throw Error('单独重建深度需要相同画幅且主点偏移不超过 5%。');
    settings = { ...settings, seed: normalizeSeed(settings.seed) };
    if (typeof settings.prompt !== 'string') throw Error('请检查提示词和随机种子。');
    const job: Job = {
      id: uuid(),
      kind: 'render',
      format: s.format,
      phase: '准备素材',
      references,
      target,
      settings,
    };
    this.archive.write(id, { viewfinderTask: job, viewfinderSettings: settings });
    this.resume(id);
  }
  private account(id: string, job: Job, state: UsageEvent['state']) {
    recordUsage(this.archive, id, {
      id: job.id,
      task: job.kind === 'text' ? 'image' : job.kind,
      quantity: job.inputs?.length ?? job.version?.request.count ?? 1,
      operation: job.operation,
      state,
      group: job.group ?? job.id,
    });
  }
  private save(id: string, job: Job, phase: string, fields: Fields = {}, files?: Map<string, Buffer>) {
    job.phase = phase;
    if (job.kind === 'text' && job.version) {
      const history = structuredClone(this.archive.session(id).textImages!);
      const i = history.versions.findIndex((v) => v.id === job.id);
      if (i < 0) throw Error('找不到文字起图轮次');
      const v = job.version;
      v.operationID = job.operation;
      v.failure = job.error;
      v.terminal = !!job.finished && !v.candidates;
      history.versions[i] = v;
      if (v.candidates) history.selected = { version: v.id, index: 0 };
      fields['viewfinderStart.textImages'] = history;
    }
    if (
      job.kind === 'pose' &&
      job.finished &&
      (job.cancelled || job.error) &&
      this.archive.session(id).textImages
    ) {
      fields['viewfinderStart.textImages.accepted'] = null;
    }
    this.archive.write(id, { ...fields, viewfinderTask: job }, files);
    this.notify(id, status(job, this.running.has(id) && !job.finished));
  }
  resume(id: string) {
    const job = structuredClone(taskOf(this.archive, id));
    if (!job || job.finished || this.running.has(id)) return;
    if (!['pose', 'render', 'caption', 'text'].includes(job.kind) || !Array.isArray(formats[job.format]))
      throw Error('不支持的任务或画幅。');
    if (!this.archive.writable) throw Error('请先另存工作副本');
    const controller = new AbortController();
    this.running.set(id, { job, controller });
    job.error = undefined;
    void this.run(id, job, controller.signal)
      .catch((e) => {
        if (job.cancelled) return;
        const failure =
          e instanceof Problem ? e : new Problem('素材或服务响应异常，请检查文件与网络后继续原任务。');
        this.account(
          id,
          job,
          failure.rejected ? 'rejected' : job.submitted || job.operation ? 'uncertain' : 'unsent',
        );
        if (failure.rejected) job.submitted = false;
        job.error = failure.message;
        job.finished = failure.terminal;
        try {
          this.save(id, job, failure.terminal ? '任务失败' : '等待恢复');
        } catch {
          job.error = '无法更新工程，请检查磁盘并重开工程。';
        }
      })
      .finally(() => {
        this.running.delete(id);
        this.notify(id, status(job, false));
      });
  }
  async cancel(id: string) {
    const live = this.running.get(id),
      job = live?.job ?? structuredClone(taskOf(this.archive, id));
    if (!job || job.finished) return;
    if (!job.submitted && !job.operation) {
      this.account(id, job, 'unsent');
      job.cancelled = true;
      job.finished = true;
      job.error = undefined;
      live?.controller.abort();
      this.save(id, job, '本地任务已撤回');
      return;
    }
    if (!job.operation) {
      if (live) {
        job.cancelRequested = true;
        this.save(id, job, '提交结果待确认，收到操作号后请求取消');
        return;
      }
      this.save(id, job, '提交结果未确认，取消不会重发请求。仅在决定按原键恢复时点击继续处理。');
      return;
    }
    if (job.output || job.outputs || job.version?.resolvedCandidates)
      throw Error('云端已经完成，可继续下载原结果。');
    job.cancelRequested = true;
    this.save(id, job, '等待确认取消');
    // An existing operation can be polled after cancellation. Never retry a submission from here.
    if (!live) {
      this.resume(id);
      return;
    }
    const api = new Atlas(this.key());
    if (job.auto?.operation && !job.auto.finished)
      await api.api('operations/' + identifier(job.auto.operation) + ':cancel', {
        requestId: job.auto.id,
        reason: 'Cancelled in Film Scene',
      });
    if (job.operation) await this.requestCancel(id, job, api);
  }
  private async requestCancel(id: string, job: Job, api: Atlas) {
    await api.api('operations/' + identifier(job.operation) + ':cancel', {
      requestId: job.id,
      reason: 'Cancelled in Film Scene',
    });
    if (!job.finished && !job.output && !job.outputs && !job.version?.resolvedCandidates)
      this.save(id, job, '已请求取消，等待服务确认');
  }
  private async prepare(id: string, job: Job, api: Atlas): Promise<Fields> {
    const bytes = (path: string) => this.archive.data('sessions/' + id + '/' + path);
    if (job.kind === 'pose') {
      const frames = await Promise.all(
        (job.inputs?.map((i) => i.crop) ?? [job.crop!]).map(async (path) => ({
          imageAsset: await api.upload(bytes(path), 'png'),
        })),
      );
      job.inputs?.forEach((input, i) => (input.assetID = frames[i].imageAsset.assetId));
      return {
        frames,
        canonicalizeToFirstFrame: false,
        targetResolution: formats[job.format],
      };
    }
    const contextFrames = await Promise.all(
      job.references!.map(async (f) => {
        const c = validateCamera(f.camera),
          k = c.intrinsics;
        const rgb = bytes(f.image),
          ext = checkImage(rgb, k.width, k.height);
        const linear =
          f.linear && this.archive.has('sessions/' + id + '/' + f.linear)
            ? bytes(f.linear)
            : encodeDepth(bytes(f.depth), k);
        const [imageAsset, depthAsset] = await Promise.all([api.upload(rgb, ext), api.upload(linear, 'exr')]);
        return { imageAsset, camera: c, depth: { depthAsset } };
      }),
    );
    const { seed, prompt, enhance } = job.settings!;
    return {
      contextFrames,
      targetCameras: [job.target],
      modelParameters: { seed },
      enhancePrompt: enhance,
      returnDepth: true,
      ...(prompt.trim() ? { prompt } : {}),
    };
  }
  private async run(id: string, job: Job, signal: AbortSignal) {
    if (!job.operation) this.account(id, job, 'preparing');
    const api = new Atlas(this.key(), signal);
    if (!job.operation && !job.body) {
      this.save(id, job, '上传素材');
      job.body = await this.prepare(id, job, api);
      signal.throwIfAborted();
    }
    if (job.kind !== 'pose' || !job.caption || job.cancelRequested || !job.body)
      return this.execute(id, job, api);
    const primary = job;
    const child = (primary.auto ??= {
      id: uuid(),
      group: job.id,
      kind: 'caption',
      format: job.format,
      phase: '准备场景描述',
      body: { frames: (job.body.frames as Fields[]).slice(0, 16) },
    });
    this.save(id, job, '定位与场景描述');
    // Both operations consume the same uploaded crops. Persist each acknowledgement independently.
    const describe = async () => {
      if (child.finished || child.error) return;
      try {
        if (!child.operation) {
          this.account(id, child, 'preparing');
          child.submitted = true;
          this.save(id, primary, primary.phase);
          this.account(id, child, 'submitted');
          const ack = await api.api('tasks:atlasComposePrompt', child.body, child.id);
          child.operation = identifier(ack.id);
          this.account(id, child, 'submitted');
          this.save(id, primary, primary.phase);
        }
        if (primary.cancelRequested)
          await api.api('operations/' + identifier(child.operation) + ':cancel', {
            requestId: child.id,
            reason: 'Cancelled in Film Scene',
          });
        while (true) {
          const r = await api.api('operations/' + identifier(child.operation) + ':wait', { timeoutSecs: 30 });
          if (r.id !== child.operation) throw new Problem('描述操作编号不一致。');
          if (!r.done) continue;
          if (r.error) {
            this.account(id, child, 'failed');
            child.finished = true;
            child.error = '描述生成失败，可重新生成。';
            break;
          }
          this.account(id, child, 'success');
          const text = (r.response as Fields)?.enhancedPrompt;
          if (typeof text !== 'string' || !text.trim()) throw new Problem('描述结果为空，请继续读取。');
          child.captionText = text;
          child.finished = true;
          break;
        }
      } catch (e) {
        if (e instanceof Problem && e.rejected) child.submitted = false;
        this.account(id, child, child.submitted ? 'uncertain' : 'rejected');
        child.error = e instanceof Problem ? e.message : '描述中断，请继续处理。';
      }
      this.save(id, primary, primary.phase);
    };
    const [pose, description] = await Promise.allSettled([this.execute(id, job, api), describe()]);
    if (pose.status === 'rejected') throw pose.reason;
    if (description.status === 'rejected') throw description.reason;
    if (job.finished) return;
    if (child.captionText) {
      job.finished = true;
      job.phase = '场景描述已保存';
      this.save(id, job, job.phase, { 'viewfinderMedia.caption': { text: child.captionText, stale: false } });
    } else {
      this.save(id, child, child.finished ? '场景描述未完成' : '描述等待恢复');
      for (const key of Object.keys(job)) delete (job as any)[key];
      Object.assign(job, child);
    }
  }
  private async execute(id: string, job: Job, api: Atlas): Promise<void> {
    if (!job.operation) {
      job.submitted = true;
      this.save(id, job, '正在提交');
      const endpoint = {
        pose: 'images2PosedRGBD',
        render: 'atlasGenerate',
        caption: 'atlasComposePrompt',
        text: 'atlasTextToImage',
      }[job.kind];
      this.account(id, job, 'submitted');
      const ack = await api.api('tasks:' + endpoint, job.body!, job.id);
      job.operation = identifier(ack.id);
      this.account(id, job, 'submitted');
      this.save(id, job, '等待云端结果');
    }
    const resolved = () => job.outputs || job.output || job.version?.resolvedCandidates;
    if (job.cancelRequested && !resolved()) await this.requestCancel(id, job, api);
    while (!resolved()) {
      const response = await api.api('operations/' + identifier(job.operation) + ':wait', {
        timeoutSecs: 30,
      });
      if (response.id !== job.operation) throw new Problem('操作编号不匹配，已保留原任务。');
      if (!response.done) continue;
      if (response.error) {
        this.account(id, job, 'failed');
        const cancelled =
          (response.error as Fields).code === 1 || (response.error as Fields).code === 'CANCELLED';
        job.cancelled = cancelled;
        job.finished = true;
        if (!cancelled) job.error = '云端任务已失败，请检查输入和账户状态。';
        this.save(id, job, cancelled ? '云端已取消' : '云端任务失败');
        return;
      }
      this.account(id, job, 'success');
      const output = response.response as Fields;
      if (job.kind === 'caption') {
        if (typeof output.enhancedPrompt !== 'string' || !output.enhancedPrompt.trim())
          throw new Problem('场景描述为空，可继续读取。');
        job.finished = true;
        this.save(id, job, '场景描述已保存', {
          'viewfinderMedia.caption': { text: output.enhancedPrompt, stale: false },
        });
        return;
      }
      if (job.kind === 'text') {
        const v = job.version!,
          frames = output.frames as { imageAsset: { assetId: string } }[];
        if (
          frames?.length !== v.request.count ||
          (output.aspectRatio && output.aspectRatio !== v.request.format)
        )
          throw new Problem('候选图数量或画幅不符，请继续原任务。');
        v.promptUsed = typeof output.promptUsed === 'string' ? output.promptUsed : undefined;
        const prompts = Array.isArray(output.promptsUsed) ? output.promptsUsed : [];
        v.resolvedCandidates = frames.map((f, i) => ({
          original: 'imports/text-images/' + job.id + '/' + (i + 1) + '.png',
          assetID: identifier(f.imageAsset.assetId),
          promptUsed: typeof prompts[i] === 'string' ? prompts[i] : i === 0 ? v.promptUsed : undefined,
        }));
        this.save(id, job, '下载候选图');
        break;
      }
      const frames = output.frames as {
        camera: Camera;
        imageAsset: { assetId: string };
        depth: { depthAsset: { assetId: string }; confidenceAsset?: { assetId: string } };
      }[];
      if (frames?.length !== (job.inputs?.length ?? 1)) throw new Problem('返回的机位数不符，请继续原任务。');
      job.outputs = frames.map((f) => {
        const c = validateCamera(f.camera);
        validateOutput(c, job);
        return {
          camera: c,
          rgb: identifier(f.imageAsset.assetId),
          linear: identifier(f.depth.depthAsset.assetId),
          confidence: f.depth.confidenceAsset ? identifier(f.depth.confidenceAsset.assetId) : undefined,
          prompt: typeof output.promptUsed === 'string' ? output.promptUsed : undefined,
        };
      });
      this.save(id, job, '下载 RGB 和深度');
    }
    if (job.kind === 'text') {
      const v = job.version!,
        candidates = v.resolvedCandidates!;
      const files = new Map<string, Buffer>();
      await Promise.all(
        candidates.map(async (c) => {
          const data = await api.download(c.assetID!);
          if (imageType(data) !== 'png') throw new Problem('候选图不是有效 PNG，请继续下载。');
          // Text candidates use a larger raster than the RGBD grid (e.g. 2720×1536 for 16:9).
          const { width, height } = png(data),
            [w, h] = formats[v.request.format];
          if (Math.abs((width * h) / (height * w) - 1) > 0.01)
            throw new Problem('候选原图画幅与请求不一致。');
          files.set(c.original, data);
        }),
      );
      const complete = {
        ...job,
        finished: true,
        version: { ...v, candidates, resolvedCandidates: undefined },
      };
      this.save(
        id,
        complete,
        '候选图已保存',
        { previewRelativePath: 'sessions/' + id + '/' + candidates[0].original },
        files,
      );
      Object.assign(job, complete);
      return;
    }
    const outputs = job.outputs ?? [job.output!];
    const files = new Map<string, Buffer>(),
      manifest = 'frames-' + job.id + '.json',
      frames = this.archive.session(id).frames;
    const entries = await Promise.all(
      outputs.map(async (o, i) => {
        const source = job.inputs?.[i];
        const [rgb, linear, confidence] = await Promise.all([
          api.download(o.rgb),
          api.download(o.linear),
          o.confidence ? api.download(o.confidence) : undefined,
        ]);
        const k = o.camera.intrinsics;
        const ext = checkImage(rgb, k.width, k.height);
        if (confidence && checkImage(confidence, k.width, k.height) !== 'png')
          throw new Problem('置信图必须为同尺寸 PNG。');
        const { raw, bounds, focusDistance } = decodeDepth(linear, k);
        const prefix = 'references/' + (source?.id ?? job.id) + '/',
          image = prefix + 'rgb.' + ext,
          depth = prefix + 'depth.f32',
          exr = prefix + 'linear.exr';

        const entry = {
          image,
          depth,
          linear: exr,
          confidence: confidence ? prefix + 'confidence.png' : undefined,
          camera: job.target ?? o.camera,
          bounds,
          focusDistance,
          original: source?.original ?? job.original,
          crop: source?.crop ?? job.crop,
          source: job.kind === 'pose' ? 'upload' : 'generated',
          intakeID: source?.id ?? job.id,
          operationID: job.operation,
          label: job.kind === 'pose' ? (source?.label ?? '原始机位') : '新视角 ' + (frames.length + 1),
          promptUsed: o.prompt,
          renderSettings: job.settings,
        };
        files.set(image, rgb);
        files.set(depth, raw);
        files.set(exr, linear);
        if (confidence) files.set(entry.confidence!, confidence);
        return entry;
      }),
    );
    files.set(manifest, Buffer.from(stringifySeeds([...frames, ...entries])));
    const image = entries[0].image;
    const fields: Fields = { 'viewfinderMedia.referenceFrames': manifest };
    if (job.kind === 'pose') {
      fields['viewfinderMedia.firstPhoto'] = image;
      fields.previewRelativePath = 'sessions/' + id + '/' + image;
      if (job.inputs)
        fields['viewfinderStart.multiJob'] = {
          inputs: job.inputs,
          requestID: job.id,
          operationID: job.operation,
        };
      else
        fields['viewfinderStart.poseJob'] = {
          crop: job.crop,
          original: job.original,
          requestID: job.id,
          operationID: job.operation,
          position: job.position ?? [0.5, 0.5],
        };
    } else if (job.settings) {
      fields.viewfinderSettings = {
        ...job.settings,
        seed: job.settings.locked ? job.settings.seed : nextSeed(job.settings.seed),
      };
      const o = outputs[0];
      if (o.prompt && job.settings.enhance)
        fields['viewfinderMedia.caption'] = { text: o.prompt, stale: false };
    }
    if (job.kind === 'pose' && job.auto) {
      if (!this.archive.session(id).frames.some((f) => (f as any).operationID === job.operation))
        this.save(id, job, '已保存参考，等待描述', fields, files);
      return;
    }
    const caption = job.kind === 'pose' && job.caption && !job.cancelRequested;
    if (caption) {
      const next: Job = {
        ...job,
        id: uuid(),
        kind: 'caption',
        body: {
          frames: job.inputs
            ? job.inputs.slice(0, 16).map((i) => ({ imageAsset: { assetId: i.assetID } }))
            : [{ imageAsset: { assetId: outputs[0].rgb } }],
        },
        outputs: undefined,
        inputs: undefined,
        output: undefined,
        operation: undefined,
        submitted: false,
        caption: false,
      };
      this.save(id, next, '生成场景描述', fields, files);
      Object.assign(job, next);
      return this.execute(id, job, api);
    }
    job.finished = true;
    job.references = undefined;
    job.body = undefined;
    this.save(id, job, job.cancelRequested ? '云端已完成，结果已保留' : '已加入空间参考', fields, files);
  }
}
