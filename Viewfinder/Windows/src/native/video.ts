import { normalizeSeed, nextSeed } from './seed';
import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { basename, extname } from 'node:path';
import { validateCamera } from './cloud';
import { validateBatch } from './renderRules';
import { decodeDepth } from './depth';
import { append } from './references';
import { scenePaths, saveScenePaths, sceneInfo } from './scene';
import { exportVideo, software, readFrame } from './videoExport';
import {
  assertPose,
  issue,
  price,
  recording,
  type VideoState,
  type VideoOptions,
  type VideoPath,
  type VideoTake,
  type Pose,
} from './videoModel';
import { find, paths, prefix, output, running, cancel, resume, uuid, type Context } from './videoCloud';
export { videoBusy } from './videoCloud';

function state(ctx: Context): VideoState {
  const { archive, id } = ctx,
    row = archive.rows.get(id) as any;
  const view = archive.session(id);
  const options = { seed: 42, locked: false, enhance: true, returnDepth: true, ...row.videoOptions };
  const caption = row.viewfinderMedia?.caption?.text;
  const prompt = caption ?? row.viewfinderMedia?.importedPrompt ?? row.viewfinderStart?.prompt ?? '';
  const revision = createHash('sha256')
    .update(
      JSON.stringify([row.videoPaths, row.videoOptions, row.viewfinderMedia, row.sceneHierarchy, prompt]),
    )
    .digest('hex');
  const geometry: VideoPath[] = scenePaths(archive, id);
  return {
    selection: row.videoSelection,
    options,
    caption,
    prompt,
    revision,
    paths: geometry.map((p) => ({
      ...p,
      takes: (paths(ctx).find((x) => x.id === p.id)?.takes ?? []).map((t) => ({
        id: t.id,
        fps: t.fps,
        returnDepth: t.returnDepth,
        done: t.done,
        terminal: t.terminal,
        operation: t.operation,
        promptUsed: t.promptUsed,
        failure: t.failure,
        count: t.cameras.length,
        running: running(ctx, t.id),
        added: view.frames.flatMap((f: any) => (f.videoFrame?.takeID === t.id ? [f.videoFrame.index] : [])),
      })),
    })),
  };
}
function num(n: number, min: number, max: number) {
  if (!Number.isFinite(n) || n < min || n > max) throw Error('参数超出有效范围。');
  return n;
}
function key(pose: Pose) {
  assertPose(pose);
  return { pose, hidden: false, id: uuid() };
}
function create(ctx: Context, data: any) {
  const all = paths(ctx),
    label = data.orbit ? '环绕' : '相机路径';
  let n = 1;
  while (all.some((p) => p.name === label + ' ' + n)) n++;
  const p: VideoPath = {
    id: uuid(),
    name: String(data.name || label + ' ' + n),
    tilt: 0,
    fov: 50,
    closed: false,
    count: 120,
    fps: 30,
    hidden: false,
    keys: [],
    takes: [],
    recorded: false,
  };
  if (data.clip) {
    const { source, duration, count, fps, fov } = data.clip;
    const sourceData = JSON.parse(source);
    if (
      !Array.isArray(sourceData.nodes) ||
      !Array.isArray(sourceData.tracks) ||
      duration !== sourceData.duration ||
      !Number.isInteger(count)
    )
      throw Error('无效的 FBX 轨道。');
    p.source = source;
    p.duration = num(duration, Number.MIN_VALUE, Number.MAX_VALUE);
    p.count = num(count, 2, 36000);
    p.fps = num(fps, Number.MIN_VALUE, 60);
    p.fov = num(fov, 25, 90);
    p.recorded = true;
  } else if (data.recording) {
    Object.assign(p, recording(data.recording));
    p.recorded = true;
  } else {
    assertPose(data.root);
    p.root = data.root;
    p.fov = num(data.fov, 25, 90);
    if (data.orbit) {
      p.radius = 3;
      p.closed = true;
    } else if (data.first) p.keys = [key(data.root)];
  }
  saveScenePaths(ctx.archive, ctx.id, [...all, p], p.id);
}
function edit(ctx: Context, data: any) {
  const { id, param, value } = data,
    all = structuredClone(paths(ctx)),
    p = all.find((x) => x.id === id);
  const projection = state(ctx).paths.find((x) => x.id === id);
  if (!p || !projection || projection.sceneParentLocked) throw Error('请选择可编辑的路径。');
  switch (param) {
    case 'key':
      if (p.recorded || p.radius != null) throw Error('请先选择手动路径。');
      p.keys.push(key(value));
      break;
    case 'count':
      if (p.recorded || !Number.isInteger(value)) throw Error('录制路径保留原始采样。');
      p.count = num(value, 1, 900);
      break;
    case 'fps':
      if (p.duration) {
        const fps = num(value, 0.001, 60);
        p.count = Math.max(
          2,
          Math.min(36000, Math.floor(p.duration * 60 + 1e-9), Math.round(p.duration * fps)),
        );
        p.fps = Math.min(60, p.count / p.duration);
      } else if (!p.recorded) p.fps = num(value, 1, 60);
      else throw Error('录制路径保留原始帧率。');
      break;
    case 'fov':
      p.fov = num(value, 25, 90);
      break;
    case 'radius':
    case 'tilt':
      if (p.radius == null) throw Error('请选择环绕。');
      if (p.keys.length && !p.orbitCalibration) p.orbitCalibration = { radius: p.radius, tilt: p.tilt };
      if (param === 'radius') p.radius = num(value, 0.1, 1000);
      else p.tilt = num(value, -89, 89);
      break;
    case 'closed':
      if (p.recorded || p.radius != null) throw Error('请选择手动路径。');
      p.closed = !!value;
      break;
    default:
      throw Error('未知的路径参数。');
  }
  saveScenePaths(ctx.archive, ctx.id, all, id);
}
function start(ctx: Context, data: any) {
  const { archive, id } = ctx,
    s = state(ctx),
    p = s.paths.find((p) => p.id === data.id && !p.sceneSingle);
  if (!p || data.revision !== s.revision) throw Error('路径或参考已变动，请重新确认渲染。');
  const { order, hidden } = sceneInfo(archive, id),
    frames = archive.session(id).frames;
  const references = order
    .filter((i: number) => !(data.hidden ?? hidden).includes(i) && !hidden.includes(i))
    .map((i: number) => frames[i]);
  const problem = issue(p, references.length);
  if (problem) throw Error(problem);
  const { returnDepth, seed, enhance, locked } = s.options;
  if (data.cameras?.length !== p.count || data.price !== price(p.count, returnDepth))
    throw Error('帧数或价格已变更，请重新确认。');
  const cameras = data.cameras.map(validateCamera);
  validateBatch(archive, id, references, cameras, returnDepth);
  ctx.key();
  const t: VideoTake = {
    id: uuid(),
    fps: p.fps,
    cameras,
    references,
    prompt: s.prompt,
    enhance: s.caption == null && enhance,
    seed,
    returnDepth,
    done: false,
    terminal: false,
  };
  const videoPaths = paths(ctx).map((item) =>
    item.id === p.id ? { ...item, takes: [...item.takes, t] } : item,
  );
  archive.write(id, {
    videoPaths,
    videoOptions: { ...s.options, seed: locked ? seed : nextSeed(seed) },
  });
  resume(ctx, t.id);
}
function addReference(ctx: Context, takeID: string, index: number) {
  const { path, take: t } = find(ctx, takeID);
  if (!t.returnDepth) throw Error('此成片没有深度。');
  if (
    ctx.archive
      .session(ctx.id)
      .frames.some((f: any) => f.videoFrame?.takeID === takeID && f.videoFrame.index === index)
  )
    return;
  const { camera, bytes, ext } = readFrame(ctx, t, index);
  const depth = ctx.archive.data(prefix(ctx) + output(t, index, true));
  const { raw, bounds, focusDistance } = decodeDepth(depth, camera.intrinsics);
  const sceneID = uuid(),
    dir = 'references/' + sceneID + '/';
  const frame = {
    label: path.name + ' · 帧 ' + (index + 1),
    sceneID,
    source: 'generated',
    operationID: t.operation,
    videoFrame: { takeID, index },
    image: dir + 'rgb.' + ext,
    depth: dir + 'depth.f32',
    linear: dir + 'linear.exr',
    bounds,
    focusDistance,
    camera,
  };
  append(
    ctx,
    {
      frames: [frame],
      hidden: [],
      splats: [],
      assets: new Map([
        [frame.image, bytes],
        [frame.depth, raw],
        [frame.linear, depth],
      ]),
    },
    path.name,
  );
}
export async function video(ctx: Context, action: string, data: any = {}) {
  const { archive, id } = ctx;
  if (action === 'state') return state(ctx);
  if (action === 'frame') {
    const { bytes, ext } = readFrame(ctx, find(ctx, data.id).take, data.index);
    return 'data:image/' + (ext === 'jpg' ? 'jpeg' : ext) + ';base64,' + bytes.toString('base64');
  }
  if (action === 'cameras') {
    const { take: t } = find(ctx, data.id);
    if (!t.done) throw Error('成片尚未就绪。');
    return t.resultCameras ?? t.cameras;
  }
  if (action === 'export') return exportVideo(ctx, data);
  if (['beginEncode', 'encodeFrame', 'endEncode', 'abortEncode'].includes(action))
    return software(ctx, action, data);
  if (!archive.writable) throw Error('请先另存工作副本。');
  switch (action) {
    case 'pick': {
      const dialog = (require('electron') as typeof import('electron')).dialog;
      const file = (
        await dialog.showOpenDialog({
          properties: ['openFile'],
          filters: [{ name: '相机路径', extensions: ['fbx', 'json'] }],
        })
      ).filePaths[0];
      if (!file) return null;
      const ext = extname(file).toLowerCase();
      if (!['.fbx', '.json'].includes(ext)) throw Error('请选择 FBX 或 JSON 文件。');
      return { name: basename(file), bytes: await readFile(file) };
    }
    case 'create':
      create(ctx, data);
      break;
    case 'edit':
      edit(ctx, data);
      break;
    case 'options': {
      const { seed, locked, enhance, returnDepth } = { ...state(ctx).options, ...data };

      const videoOptions: VideoOptions = {
        seed: normalizeSeed(seed),
        locked: !!locked,
        enhance: !!enhance,
        returnDepth: !!returnDepth,
      };
      archive.write(id, { videoOptions });
      break;
    }
    case 'select': {
      const p = paths(ctx).find((p) => p.id === data.id);
      if (!p) throw Error('请选择已有路径。');
      if (data.take && !p.takes.some((t) => t.id === data.take && t.done)) throw Error('请选择已有成片。');
      archive.write(id, {
        videoSelection: p.id,
        ...(data.take
          ? { videoPaths: paths(ctx).map((x) => (x === p ? { ...x, selected: data.take } : x)) }
          : {}),
      });
      break;
    }
    case 'rate': {
      const { take: t } = find(ctx, data.id);
      if (!t.done) throw Error('成片尚未完成。');
      const fps = num(data.fps, 1, 120);
      archive.write(id, {
        videoPaths: paths(ctx).map((p) => ({
          ...p,
          takes: p.takes.map((x) => (x.id === t.id ? { ...x, fps } : x)),
        })),
      });
      break;
    }
    case 'start':
      start(ctx, data);
      break;
    case 'resume':
      resume(ctx, data.id);
      break;
    case 'cancel':
      await cancel(ctx, data.id);
      break;
    case 'reference':
      addReference(ctx, data.id, data.index);
      break;
    default:
      throw Error('未知的视频操作。');
  }
  return state(ctx);
}
