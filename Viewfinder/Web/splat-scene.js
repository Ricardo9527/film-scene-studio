import * as T from './vendor/three.module.js';
import { SparkRenderer, SplatMesh } from './vendor/spark/spark.module.js';
import { ViewfinderCamera } from './camera.js';
import {studio} from './studio-theme.js';

export async function loadSplatScene(renderer, hasReferences, onDirty, url = './session.spz') {
  const scene = new T.Scene();
  scene.background = new T.Color(studio.splat);
  const rig = new ViewfinderCamera();
  const camera = rig.camera;
  const response = await fetch(url);
  if (!response.ok && response.status !== 0) throw new Error('读取 SPZ 失败');
  const mesh = new SplatMesh({fileBytes: new Uint8Array(await response.arrayBuffer()),
                              fileName: 'session.spz', lod: false, raycastable: false});
  await mesh.initialized;
  if (!mesh.numSplats) throw new Error('SPZ 没有高斯数据');
  scene.add(mesh);
  let intrinsics;
  const bounds = mesh.getBoundingBox();
  const sphere = bounds.getBoundingSphere(new T.Sphere());
  if (!Number.isFinite(sphere.radius)) throw new Error('SPZ 空间范围无效');
  if (hasReferences) {
    const frames = await (await fetch('./references/frames.json')).json();
    intrinsics = frames[0].camera.intrinsics;
    rig.recallFrame(frames[0]);
    camera.far = Math.max(camera.near * 2, camera.position.distanceTo(sphere.center) + sphere.radius * 2);
  } else {
    const radius = Math.max(0.01, sphere.radius);
    const depth = radius / Math.sin(T.MathUtils.degToRad(camera.fov / 2));
    camera.position.copy(sphere.center).z += depth;
    rig.align(new T.Quaternion(),depth);
    rig.orbitPivot.copy(sphere.center);
    camera.near = radius / 1000;
    camera.far = radius * 10;
  }

  const spark = new SparkRenderer({renderer, onDirty});
  scene.add(spark);
  return {
    dispose() { mesh.dispose(); spark.dispose(); },
    scene, mesh, bounds, intrinsics, near: camera.near, far: camera.far,
    pose: {...rig.pose(), focal:rig.focal},
    isDrawable: () => spark.activeSplats > 0,
  };
}
