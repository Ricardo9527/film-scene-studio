import { type Seed } from './seed';
import type { Camera, Frame } from './contracts';
import { quote } from './usageReport';

export interface VideoOptions {
  seed: Seed;
  locked: boolean;
  enhance: boolean;
  returnDepth: boolean;
}
export type Pose = Camera['extrinsics'];
export interface VideoKey {
  id: string;
  pose: Pose;
  hidden: boolean;
}
export interface VideoTake {
  id: string;
  fps: number;
  cameras: Camera[];
  resultCameras?: Camera[];
  references: Frame[];
  prompt: string;
  seed: Seed;
  enhance: boolean;
  returnDepth?: boolean;
  done: boolean;
  terminal: boolean;
  failure?: string;
  promptUsed?: string;
  body?: string;
  operation?: string;
  submitted?: boolean;
  cancelRequested?: boolean;
  outputs?: { image: string; depth?: string }[];
}
export interface VideoPath {
  id: string;
  name: string;
  root?: Pose;
  parent?: Pose & { scale: number[] };
  radius?: number;
  tilt: number;
  count: number;
  fps: number;
  fov: number;
  closed: boolean;
  hidden: boolean;
  keys: VideoKey[];
  recorded: boolean;
  duration?: number;
  source?: string;
  selected?: string;
  takes: VideoTake[];
  orbitCalibration?: { radius: number; tilt: number };
  sceneSuppressOrbit?: boolean;
  sceneParentLocked?: boolean;
  sceneSingle?: boolean;
}
export type TakeView = Pick<
  VideoTake,
  'id' | 'fps' | 'done' | 'terminal' | 'failure' | 'operation' | 'returnDepth' | 'promptUsed'
> & { running: boolean; count: number; added: number[] };
export type PathView = Omit<VideoPath, 'takes'> & { takes: TakeView[] };
export type VideoState = {
  paths: PathView[];
  selection?: string;
  options: VideoOptions;
  caption?: string;
  prompt: string;
  revision: string;
};
export const modes = {
  movie: '下载 MP4',
  png: '当前帧 PNG',
  assets: '素材包 ZIP',
  composition: '合成展示 MP4',
  still: '合成展示 PNG',
  path: '相机路径 MP4',
  diagram: '相机路径 PNG',
};
export type Mode = keyof typeof modes;
export function extension(mode: Mode) {
  return mode === 'assets' ? 'zip' : ['png', 'still', 'diagram'].includes(mode) ? 'png' : 'mp4';
}
export function price(count: number, depth: boolean) {
  return quote('render', count, depth ? 'RGBD' : 'RGB').total;
}
export function limit(inputs: number) {
  return Math.max(0, Math.min(900, (113 - inputs) * 15 + 1));
}
export function visible(p: PathView | VideoPath) {
  return p.recorded || (p.radius != null && !p.keys.length && !p.sceneSuppressOrbit)
    ? p.count
    : p.keys.filter((k) => !k.hidden).length;
}
export function issue(p: PathView | VideoPath, n: number) {
  if (p.hidden) return '请先显示路径。';
  if (visible(p) < 2 && !p.recorded) return '请添加至少两个可见关键帧。';
  if (p.takes.some((t) => !t.done && !t.terminal)) return '此路径已有生成任务。';
  if (n < 1 || n > 64) return '请启用 1–64 张空间参考。';
  if (p.count < 1 || p.count > limit(n)) return '当前参考最多支持 ' + limit(n) + ' 帧。';
}
export function assertPose(p: Pose) {
  if (
    !p ||
    !Array.isArray(p.position) ||
    p.position.length !== 3 ||
    !p.position.every(Number.isFinite) ||
    !Array.isArray(p.quaternion) ||
    p.quaternion.length !== 4 ||
    !p.quaternion.every(Number.isFinite) ||
    Math.abs(p.quaternion.reduce((s, x) => s + x * x, 0) - 1) >= 1e-5 ||
    (p.coordinateSystem ?? 'rub').toLowerCase() !== 'rub'
  )
    throw Error('请使用有效的 RUB 机位。');
}
export function recording(data: any): Pick<VideoPath, 'fps' | 'count' | 'fov' | 'keys'> {
  const { kind, version, fps, cameras } = data;
  if (
    kind !== 'worldlabs.camera-path' ||
    version !== 1 ||
    !Number.isFinite(fps) ||
    fps <= 0 ||
    fps > 60 ||
    !Array.isArray(cameras) ||
    cameras.length < 2
  )
    throw Error('请选择有效的 World Labs 相机路径。');
  const keys = cameras.map(({ extrinsics: pose, intrinsics: k }: Camera) => {
    if (
      !k ||
      ![k.fy, k.width, k.height].every((x) => Number.isFinite(x) && x > 0) ||
      pose?.coordinateSystem !== 'rub'
    )
      throw Error('录制机位的标定无效。');
    assertPose(pose);
    return { id: crypto.randomUUID().toUpperCase(), pose, hidden: false };
  });
  const k = cameras[0].intrinsics;
  return {
    count: keys.length,
    fps,
    keys,
    fov: Math.max(25, Math.min(90, (360 * Math.atan(k.height / 2 / k.fy)) / Math.PI)),
  };
}
