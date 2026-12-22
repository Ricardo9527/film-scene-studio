import {Box3, Matrix4, Quaternion, Vector3} from './vendor/three.module.js';

const grid = 16, resolution = 64, cells = resolution ** 2;
const detailMagnification = 2;

// Depth is already top-down optical-axis distance in the desktop archive.
export function sampleDepth(data, k) {
  if (!data) return null;
  const points = new Float32Array(grid * grid * 3).fill(NaN);
  const depths = [];
  for (let row = 0; row < grid; row++) {
    const y = Math.round(row / (grid - 1) * (k.height - 1));
    for (let col = 0; col < grid; col++) {
      const x = Math.round(col / (grid - 1) * (k.width - 1));
      const z = data[y * k.width + x];
      if (!(z > 0 && Number.isFinite(z))) continue;
      const offset = (row * grid + col) * 3;
      points[offset] = (x + .5 - k.cx) / k.fx * z;
      points[offset + 1] = (k.cy - y - .5) / k.fy * z;
      if (!Number.isFinite(points[offset]) || !Number.isFinite(points[offset + 1])) {
        points.fill(NaN, offset, offset + 3);
        continue;
      }
      points[offset + 2] = -z;
      depths.push(z);
    }
  }
  depths.sort((a,b) => a-b);
  const medianDepth = depths[Math.floor(depths.length / 2)] ?? 1;
  const far = 2 * (depths[Math.floor(depths.length * .9)] ?? medianDepth);
  const source = new Float32Array(grid * grid * 2);
  for (let i = 0; i < grid * grid; i++) {
    const z = -points[3*i + 2];
    if (z > far) points.fill(NaN, 3*i, 3*i + 3);
    source[2*i] = points[3*i] * k.fx / z / k.width * resolution;
    source[2*i+1] = points[3*i+1] * k.fy / z / k.height * resolution;
  }
  const triangles = [];
  function add(a,b,c) {
    const za = -points[3*a+2], zb = -points[3*b+2], zc = -points[3*c+2];
    if (Math.max(za,zb,zc) < Math.min(za,zb,zc) * 1.35) {
      const area = (source[2*b+1]-source[2*c+1])*(source[2*a]-source[2*c])
                 + (source[2*c]-source[2*b])*(source[2*a+1]-source[2*c+1]);
      triangles.push({a:3*a, b:3*b, c:3*c, area:Math.abs(area)});
    }
  }
  for (let y = 0; y < grid-1; y++) {
    for (let x = 0; x < grid-1; x++) {
      const i = y*grid+x;
      add(i, i+grid, i+1);
      add(i+1, i+grid, i+grid+1);
    }
  }
  return {points, triangles, medianDepth};
}

export function referenceView(id, matrix, intrinsics, samples) {
  const position = new Vector3(), rotation = new Quaternion(), scale = new Vector3();
  matrix.decompose(position, rotation, scale);
  rotation.normalize();
  const points = samples ? new Float32Array(samples.points.length) : null;
  const point = new Vector3();
  if (points) {
    for (let i = 0; i < points.length; i += 3) {
      point.fromArray(samples.points,i).applyMatrix4(matrix).toArray(points,i);
    }
  }
  return {id, position, rotation, intrinsics, samples, points,
    scale:(samples?.medianDepth ?? 1) * scale.length() / Math.sqrt(3)};
}

function duplicate(a,b) {
  const k = a.intrinsics, l = b.intrinsics;
  return a.position.distanceTo(b.position) < .025 * Math.min(a.scale,b.scale)
    && a.rotation.angleTo(b.rotation) < Math.PI / 36
    && Math.abs(Math.log((k.fx/k.width)/(l.fx/l.width))) < .05
    && Math.abs(Math.log((k.fy/k.height)/(l.fy/l.height))) < .05
    && Math.abs(k.cx/k.width - l.cx/l.width) < .01
    && Math.abs(k.cy/k.height - l.cy/l.height) < .01;
}

export function coverageScene(inputs) {
  const measured = view => Boolean(view.samples?.triangles.length);
  const views = [], bounds = new Box3(), point = new Vector3();
  for (const view of [...inputs].sort((a,b) => Number(measured(b))-Number(measured(a)))) {
    if (views.some(other => duplicate(view,other))) continue;
    views.push(view);
    bounds.expandByPoint(view.position);
    if (!view.points) continue;
    for (let i = 0; i < view.points.length; i += 3) {
      if (Number.isFinite(view.points[i])) bounds.expandByPoint(point.fromArray(view.points,i));
    }
  }
  if (bounds.isEmpty()) bounds.set(new Vector3(-1,-1,-1),new Vector3(1,1,1));
  return {views, measuredViews:views.filter(measured).length, bounds,
    center:bounds.getCenter(new Vector3()), radius:Math.max(bounds.getSize(point).length()/2,.01)};
}

export function cameraLens(fov, {width,height}) {
  const focal = height / (2 * Math.tan((fov * Math.PI / 180) / 2));
  return {width,height,fx:focal,fy:focal,cx:width/2,cy:height/2};
}

// Each view keeps the nearest triangle and its detail flag at each cell centre.
function rasterize(projected, {a,b,c,area}, depth, detail) {
  const ax = projected[a], ay = projected[a+1], az = projected[a+2];
  const bx = projected[b], by = projected[b+1], bz = projected[b+2];
  const cx = projected[c], cy = projected[c+1], cz = projected[c+2];
  if (!(az > 0 && bz > 0 && cz > 0)) return;
  const determinant = (by-cy)*(ax-cx) + (cx-bx)*(ay-cy);
  if (Math.abs(determinant) < 1e-8) return;
  const detailed = Number(Math.abs(determinant) <= detailMagnification ** 2 * area);
  const left = Math.max(0, Math.ceil(Math.min(ax,bx,cx)-.5));
  const right = Math.min(resolution-1, Math.floor(Math.max(ax,bx,cx)-.5));
  const top = Math.max(0, Math.ceil(Math.min(ay,by,cy)-.5));
  const bottom = Math.min(resolution-1, Math.floor(Math.max(ay,by,cy)-.5));
  if (left > right || top > bottom) return;
  const inverse = 1/determinant, ia = 1/az, ib = 1/bz, ic = 1/cz;
  for (let y = top; y <= bottom; y++) {
    for (let x = left; x <= right; x++) {
      const u = ((by-cy)*(x+.5-cx)+(cx-bx)*(y+.5-cy))*inverse;
      const v = ((cy-ay)*(x+.5-cx)+(ax-cx)*(y+.5-cy))*inverse;
      const w = 1-u-v;
      if (u < -1e-6 || v < -1e-6 || w < -1e-6) continue;
      const z = 1/(u*ia+v*ib+w*ic), i = y*resolution+x;
      if (z < depth[i]) {
        depth[i] = z;
        detail[i] = detailed;
      }
    }
  }
}

// A view can survive thousands of camera moves. Retain only these scratch
// buffers and never return them as source masks.
const rasterLayers = new WeakMap();

function projectView(view, camera, inverse, projected, clip) {
  let outside = 15;
  const k = camera.intrinsics, p = new Vector3();
  for (let i = 0; i < view.points.length; i += 3) {
    p.fromArray(view.points,i).applyMatrix4(inverse);
    projected[i+2] = -p.z;
    if (!(projected[i+2] > 0)) {
      clip[i] = 15;
      continue;
    }
    projected[i] = (p.x*k.fx/-p.z+k.cx)/k.width*resolution;
    projected[i+1] = (k.cy-p.y*k.fy/-p.z)/k.height*resolution;
    // Only discard a triangle when all three vertices miss the same side
    // of the cell-centre grid. Use the rounded projection rasterize reads.
    const x = projected[i], y = projected[i+1];
    clip[i] = (x < .5 ? 1 : x > resolution-.5 ? 2 : 0)
      | (y < .5 ? 4 : y > resolution-.5 ? 8 : 0);
    outside &= clip[i];
  }
  if (outside) return null;
  let layer = rasterLayers.get(view);
  if (!layer) {
    layer = {depth:new Float32Array(cells), detail:new Uint8Array(cells)};
    rasterLayers.set(view,layer);
  }
  const {depth,detail} = layer;
  depth.fill(Infinity); // Detail is read only where rasterize has written finite depth.
  const normal = new Vector3(), edge = new Vector3(), offset = new Vector3();
  for (const triangle of view.samples.triangles) {
    if (clip[triangle.a] & clip[triangle.b] & clip[triangle.c]) continue;
    p.fromArray(view.points,triangle.a);
    normal.fromArray(view.points,triangle.b).sub(p).cross(edge.fromArray(view.points,triangle.c).sub(p));
    const side = normal.dot(offset.subVectors(view.position,p));
    if (side * normal.dot(offset.subVectors(camera.position,p)) <= 0) continue;
    rasterize(projected,triangle,depth,detail);
  }
  return layer;
}

function halfAngle({width,height,cx,cy,fx,fy}) {
  return Math.atan(Math.hypot(Math.max(cx,width-cx)/fx, Math.max(cy,height-cy)/fy));
}

// For uncovered rays, nearby cameras contribute by distance. Invalid depth
// samples represent distant background and retain full angular support.
function fillGaps(view, camera, missing, overlap, detail, mask) {
  const weight = 1-camera.position.distanceTo(view.position)/(.05*view.scale);
  const points = view.samples?.points;
  if (!(weight > 0) && !points) return 0;
  if (weight <= 0 && !points.includes(NaN)) return 0;
  const k = camera.intrinsics, src = view.intrinsics;
  const ray = new Vector3(0,0,-1).applyQuaternion(camera.rotation);
  const forward = new Vector3(0,0,-1).applyQuaternion(view.rotation);
  if (ray.angleTo(forward) > halfAngle(k)+halfAngle(src)) return 0;
  const relative = view.rotation.clone().invert().multiply(camera.rotation);
  const detailed = k.fx*k.fy*src.width*src.height <= detailMagnification**2*src.fx*src.fy*k.width*k.height;
  let support = 0;
  for (let j = 0; j < missing.length; j++) {
    const i = missing[j];
    const x = (i%resolution+.5)/resolution, y = (Math.floor(i/resolution)+.5)/resolution;
    ray.set((x*k.width-k.cx)/k.fx, (k.cy-y*k.height)/k.fy, -1).applyQuaternion(relative);
    if (ray.z >= 0) continue;
    const u = (ray.x*src.fx/-ray.z+src.cx)/src.width;
    const v = (src.cy-ray.y*src.fy/-ray.z)/src.height;
    if (u < 0 || u > 1 || v < 0 || v > 1) continue;
    const index = Math.round(v*(grid-1))*grid+Math.round(u*(grid-1));
    const value = points && Number.isNaN(points[index*3+2]) ? 1 : weight;
    if (value <= 0) continue;
    support += value;
    overlap[i] = Math.max(overlap[i],value);
    if (mask) mask[i] = value;
    if (detailed) detail[i] = Math.max(detail[i],value);
  }
  return support;
}

export function evaluateCoverage(scene, camera, inspectSources = false) {
  const {views,measuredViews} = scene;
  if (!measuredViews) return {status:'unknown',overlap:null,detail:null,connections:[]};
  const inverse = new Matrix4().compose(camera.position,camera.rotation,new Vector3(1,1,1)).invert();
  const limit = new Float64Array(cells).fill(Infinity);
  const projected = new Float32Array(grid*grid*3);
  const clip = new Uint8Array(projected.length);
  const layers = views.map(view => {
    if (!view.points || !view.samples?.triangles.length) return null;
    const layer = projectView(view,camera,inverse,projected,clip);
    if (layer) for (let i = 0; i < cells; i++) limit[i] = Math.min(limit[i],layer.depth[i]);
    return layer;
  });

  // Keep the 8% depth tolerance at full precision. NaN rejects all layers
  // where no triangle was measured; only those cells need ray fallback.
  const indices = new Uint16Array(cells);
  const weights = new Float32Array(cells), best = new Float32Array(cells);
  let count = 0;
  for (let i = 0; i < cells; i++) {
    if (Number.isFinite(limit[i])) {
      limit[i] *= 1.08;
      weights[i] = 1;
    } else {
      limit[i] = NaN;
      indices[count++] = i;
    }
  }
  const missing = indices.subarray(0,count);
  const sources = views.map((view,n) => {
    const layer = layers[n], mask = inspectSources ? new Float32Array(cells) : null;
    let support = 0;
    if (layer) {
      const {depth,detail} = layer;
      for (let i = 0; i < cells; i++) {
        if (depth[i] <= limit[i]) {
          support++;
          best[i] = Math.max(best[i],detail[i]);
          if (mask) mask[i] = 1;
        }
      }
    }
    if (count) support += fillGaps(view,camera,missing,weights,best,mask);
    return {id:view.id,overlap:support/cells,mask};
  });
  let overlap = 0, detail = 0;
  for (let i = 0; i < cells; i++) {
    overlap += weights[i];
    detail += best[i];
  }
  overlap /= cells;
  detail /= cells;
  const contributions = sources.filter(c => c.overlap > 0).sort((a,b) => b.overlap-a.overlap);
  const connections = contributions.filter(c => c.overlap >= .1).slice(0,3)
    .map(({id,overlap}) => ({id,overlap}));
  let status;
  if (detail < 1/3) {
    status = measuredViews < views.length ? 'unknown' : overlap < 1/3 ? 'unseen' : 'close';
  } else {
    status = 1-overlap < .25 ? 'redundant' : 'good';
  }
  const result={status,overlap,detail,connections};
  if (inspectSources) result.contributions = contributions;
  return result;
}
