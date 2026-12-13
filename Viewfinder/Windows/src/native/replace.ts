import { stringifySeeds, normalizeSeed } from './seed';
import { createHash, randomInt } from 'node:crypto';
import { writeFile } from 'node:fs/promises';
import { commit } from './references';
import { photo } from './referencesZip';
import { uuid, validateBatch } from './renderRules';
import { sceneInfo } from './scene';
import { abort, execute, running } from './replaceCloud';
import {
  catalog,
  checkAnchor,
  family,
  group,
  identified,
  maskDepth,
  newJob,
  pending,
  photoID,
  prompts,
  read,
  records,
  rects,
  row,
  suitable,
  fingerprint,
  cameraKey,
  type Context,
  type Photo,
  type RecordB,
  type Version,
} from './replaceModel';
export { replaceBusy } from './replaceCloud';

function source(ctx: Context, live: Photo, data: any, list: RecordB[]) {
  const bytes = data.bytes instanceof Uint8Array ? Buffer.from(data.bytes) : null;
  if (bytes) return bytes;
  const path = safeSource(data.path);
  if (!list.some((r) => r.editedImage === path) && !/^edits\/[0-9a-f-]{36}\.(jpg|webp|png)$/i.test(path))
    throw Error('改图来源不属于本机位。');
  return read(ctx, path);
}
function safeSource(path: unknown) {
  if (typeof path !== 'string') throw Error('请选择同尺寸的改图。');
  return path;
}
function manual(ctx: Context, live: Photo, data: any, list: RecordB[]) {
  const bytes = source(ctx, live, data, list),
    ext = photo(bytes, live.camera.intrinsics);
  return { bytes, ext };
}
function adopt(
  ctx: Context,
  frames: Photo[],
  index: number,
  list: RecordB[],
  selected: RecordB,
  version: Version,
) {
  if (!['original', 'edited', 'generated'].includes(version) || !list.some((r) => r.generated))
    throw Error('请选择已有版本。');
  const chosen = version === 'original' ? list[0] : selected;
  const media = version === 'original' ? chosen.original : chosen.generated;
  if (!media) throw Error('生成结果尚未就绪。');
  const live = frames[index];
  checkAnchor(chosen, live, list);
  const image = version === 'edited' ? chosen.editedImage : media.image;
  for (const path of [image, media.depth, media.linear, media.confidence])
    if (path && !ctx.archive.has('sessions/' + ctx.id + '/' + path)) throw Error('该版本素材缺失。');
  if (
    image === live.image &&
    media.depth === live.depth &&
    (version !== 'edited' || chosen.editedAdoptionOrder != null)
  )
    return;
  const last = Math.max(0, ...list.map((r) => r.editedAdoptionOrder ?? 0));
  const replacements = records(ctx).map((r, i) => {
    if (r.targetID !== chosen.targetID) return r;
    const updated = { ...r, isCurrent: r.job.id === chosen.job.id };
    if (updated.active === 'edited' && updated.editedAdoptionOrder == null)
      updated.editedAdoptionOrder = r.isCurrent ? 0 : i - records(ctx).length;
    if (updated.isCurrent) {
      updated.active = version;
      if (version === 'edited') updated.editedAdoptionOrder = last + 1;
    }
    return updated;
  });
  const { depth, linear, confidence, bounds, focusDistance } = media;
  frames[index] = {
    ...live,
    replacementIdentity: chosen.targetID,
    image,
    depth,
    linear,
    confidence,
    bounds,
    focusDistance,
  };
  const path = 'frames-' + uuid() + '.json';
  commit(
    ctx,
    { replacements, viewfinderMedia: { ...row(ctx).viewfinderMedia, referenceFrames: path } },
    new Map([[path, Buffer.from(stringifySeeds(frames))]]),
  );
}
export async function replace(ctx: Context, action: string, data: any = {}): Promise<any> {
  const { archive, id } = ctx,
    view = archive.session(id),
    s = row(ctx);
  if (action !== 'status' && action !== 'export' && !archive.writable)
    throw Error('请先另存工作副本或开启原地编辑。');
  const frames = identified(view.frames),
    ids = frames.map(photoID);
  const index = typeof data.targetID === 'string' ? ids.indexOf(data.targetID) : data.index;
  if (!Number.isInteger(index) || !frames[index]) throw Error('原照片已移除，请重新选择。');
  const live = frames[index],
    targetID = ids[index],
    list = records(ctx).filter((r) => r.targetID === targetID);
  const info = sceneInfo(archive, id);
  const find = (jobID: string) => {
    const r = list.find((r) => r.job.id === jobID);
    if (!r) throw Error('未找到对应的替换任务。');
    return r;
  };
  if (action === 'status') {
    const result = catalog(ctx, list, live);
    const unfinished = Object.entries(prompts(ctx))
      .filter(([, job]) => !job.terminal && job.targetID === targetID)
      .map(([signature, j]) => ({
        signature,
        operation: j.operation,
        error: j.failure,
        direction: j.direction,
      }));
    return {
      ...result,
      index,
      targetID,
      cameraKey: cameraKey(live),
      ids,
      seed: s.generation?.seed ?? s.viewfinderSettings?.seed ?? 42,
      locked: s.generation?.locked ?? s.viewfinderSettings?.locked ?? false,
      protected: info.locks.includes(index),
      eligible: info.order.filter(
        (i: number) => i !== index && !info.hidden.includes(i) && suitable(frames[i], live),
      ),
      running: running(ctx),
      unfinished,
    };
  }
  if (data.cameraKey && data.cameraKey !== cameraKey(live))
    throw Error('原卡画面或标定已改变，请重新打开局部修改。');
  if (action === 'export') {
    const bytes = read(ctx, live.image),
      ext = photo(bytes, live.camera.intrinsics);
    const { filePath } = await (require('electron') as typeof import('electron')).dialog.showSaveDialog({
      title: '导出原图 B',
      defaultPath: live.label.replace(/[\\/:*?"<>|\x00-\x1f]/g, '-') + '.' + ext,
      filters: [{ name: '原始图片', extensions: [ext] }],
    });
    if (!filePath) return false;
    await writeFile(filePath, bytes, { flag: 'wx' });
    return true;
  }
  if (action === 'discard') {
    const r = find(data.id);
    abort(ctx, r);
    const kept = records(ctx).filter((rec) => rec.job.id !== r.job.id);
    const used = new Set([
      ...kept.flatMap((rec) => [rec.editedImage, rec.maskedDepth]),
      ...frames.map((f) => f.image),
    ]);
    const removed = [r.editedImage, r.maskedDepth].filter(
      (path) => path.startsWith('replacements/' + r.job.id + '/') && !used.has(path),
    );
    archive.write(id, { replacements: kept }, undefined, undefined, removed);
    return;
  }
  if (running(ctx)) throw Error('请先等待本次局部修改任务。');
  if (action === 'adopt') {
    if (info.locks.includes(index)) throw Error('请先解锁机位或其所在分组。');
    return adopt(ctx, frames, index, list, find(data.id), data.version);
  }
  if (data.confirmPaid !== true) throw Error('请先确认本次 Atlas 积分。');
  if (action === 'caption' || action === 'resumeCaption') {
    let signature: string;
    if (action === 'caption') {
      const { bytes, ext } = manual(ctx, live, data, list);
      const direction = typeof data.prompt === 'string' && data.prompt.trim() ? data.prompt : '';
      if ([...direction].length > 4500) throw Error('改图方向最多 4500 字符。');
      signature = createHash('sha256')
        .update(createHash('sha256').update(bytes).digest())
        .update(direction)
        .digest('hex');
      const existing = prompts(ctx)[signature];
      if (!existing || existing.terminal) {
        const job = newJob(),
          path = 'replacements/' + job.id + '/caption.' + ext;
        archive.write(
          id,
          {
            replacementPromptJobs: {
              ...prompts(ctx),
              [signature]: { ...job, editedImage: path, targetID, direction, dispatched: false },
            },
          },
          new Map([[path, bytes]]),
        );
      }
    } else signature = String(data.signature);
    const job = prompts(ctx)[signature];
    if (!job || job.terminal || (action === 'resumeCaption' && job.targetID !== targetID))
      throw Error('没有可恢复的提示词任务。');
    return execute(ctx, structuredClone(job), undefined, signature);
  }
  if (action === 'resume') {
    const r = structuredClone(find(data.id));
    if (!pending(r)) throw Error('此预览任务已经结束。');
    return execute(ctx, r.job, r);
  }
  if (list.some(pending)) throw Error('这台机位已有待完成的替换，请继续原任务。');
  const assets = new Map<string, Buffer>();
  let r: RecordB;
  if (action === 'regenerate') {
    const old = find(data.id);
    if (!old.generated) throw Error('替换结果尚未就绪。');
    checkAnchor(old, live, list);
    const target = { ...old.job.targets[0], id: uuid() };
    const used = new Set(list.filter((v) => group(v) === group(old)).map((v) => v.job.targets[0].seed));
    if (!old.seedLocked)
      do {
        target.seed = randomInt(0x80000000);
      } while (used.has(target.seed));
    r = {
      ...old,
      job: newJob([target]),
      dispatched: false,
      operationGroupID: group(old),
      isCurrent: undefined,
      active: undefined,
      editedAdoptionOrder: undefined,
      generated: undefined,
    };
  } else if (action === 'submit') {
    const ref = ids.indexOf(data.referenceID);
    if (ref < 0 || ref === index || info.hidden.includes(ref) || !suitable(frames[ref], live))
      throw Error('请选择已启用、分辨率相同且位置不同的参考机位。');
    const original = data.group ? list.find((v) => group(v) === data.group) : undefined;
    if (data.group && !original) throw Error('原任务组不存在。');
    if (original) checkAnchor(original, live, list);
    const b = original?.original ?? live,
      a = frames[ref];
    if (!suitable(a, b)) throw Error('请选择与原机位位置不同的参考。');
    validateBatch(archive, id, [a, b], [b.camera]);
    const boxes = rects(data.rects);
    const seed = normalizeSeed(data.seed);
    const enteredPrompt = typeof data.prompt === 'string' ? data.prompt.trim() : '';
    const caption = s.viewfinderMedia?.caption?.text;
    const prompt =
      enteredPrompt ||
      (caption?.trim() ? caption : (s.viewfinderMedia?.importedPrompt ?? s.viewfinderStart?.prompt ?? ''));
    const job = newJob([
      {
        id: uuid(),
        camera: b.camera,
        prompt,
        revision: s.generation?.revision ?? uuid(),
        seed,
        enhance: false,
      },
    ]);
    const path = 'replacements/' + job.id + '/',
      maskedDepth = path + 'masked.exr';
    const { bytes, ext } = manual(ctx, b, data, list);
    const editedFingerprint = fingerprint(bytes, b.camera.intrinsics);
    const prior = list.find((item) => {
      if (pending(item) || !archive.has('sessions/' + id + '/' + item.editedImage)) return false;
      try {
        return (
          (item.editedFingerprint ??
            fingerprint(read(ctx, item.editedImage), item.original.camera.intrinsics)) === editedFingerprint
        );
      } catch {
        return false;
      }
    });
    const editedImage = prior?.editedImage ?? path + 'edited.' + ext;
    if (!prior) assets.set(editedImage, bytes);
    assets.set(maskedDepth, maskDepth(ctx, b, boxes));
    const regions = boxes.map(({ x, y, width, height }) => [
      [x, y],
      [width, height],
    ]);
    r = {
      targetID,
      referenceID: ids[ref],
      original: b,
      reference: a,
      editedImage,
      editedFingerprint,
      maskedDepth,
      rect: regions[0],
      rects: regions,
      job,
      depthFamily: family(list, b),
      seedLocked: data.locked === true,
      operationGroupID: data.group || undefined,
      enteredPrompt,
      dispatched: false,
    };
  } else throw Error('未知局部修改操作。');
  archive.write(id, { replacements: [...records(ctx), r] }, assets);
  return execute(ctx, r.job, r);
}
