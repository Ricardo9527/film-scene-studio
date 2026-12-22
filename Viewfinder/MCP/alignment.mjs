// Local RGBD registration in Film Scene's RUB convention. A transform maps
// old world coordinates to new world coordinates, without changing scale.
import {Quaternion, Vector3} from '../Web/vendor/three.core.js';

const up = new Vector3(0, 1, 0);
const identity = {q: new Quaternion(), t: new Vector3()};
const vector = (v, n) => Array.isArray(v) && v.length === n && v.every(Number.isFinite);
const mapPoint = (p, {q, t}) => p.clone().applyQuaternion(q).add(t);
const mean = points => points.reduce((a, b) => a.add(b), new Vector3()).divideScalar(points.length);
function percentile(values, p = .5) {
  if (!values.length) return null;
  values.sort((a,b) => a-b);
  const k = (values.length - 1) * p, i = Math.floor(k);
  return values[i] + (k - i) * (values[Math.ceil(k)] - values[i]);
}

function readFrame(frames, frameNumber) {
  const matches = frames.filter(f => f?.frameNumber === frameNumber);
  const {camera, depth} = matches[0] ?? {};
  const {position, quaternion, coordinateSystem} = camera?.extrinsics ?? {};
  const {width, height, fx, fy, cx, cy} = camera?.intrinsics ?? {};
  if (matches.length !== 1 || !vector(position, 3) || !vector(quaternion, 4) ||
      Math.abs(Math.hypot(...quaternion)-1) > .001 || (coordinateSystem != null && (typeof coordinateSystem !== 'string' || coordinateSystem.toLowerCase() !== 'rub')) ||
      ![width,height].every(n => Number.isSafeInteger(n) && n > 0) ||
      ![fx,fy,cx,cy].every(Number.isFinite) || fx <= 0 || fy <= 0 ||
      !(depth instanceof Float32Array) || depth.length !== width*height) {
    throw Error('机位 ' + frameNumber + ' 缺失、重复或 RUB 标定与深度尺寸无效。');
  }
  const q = new Quaternion(...quaternion).normalize();
  return {frameNumber, width, height, fx, fy, cx, cy, depth, q, inverse: q.clone().invert(), p: new Vector3(...position)};
}

// Pixel (0,0) denotes the centre of the top-left pixel.
function rayPoint({fx,fy,cx,cy,p,q},x,y,d) {
  return new Vector3((x+.5-cx)/fx, (cy-y-.5)/fy, -1).multiplyScalar(d).applyQuaternion(q).add(p);
}

export function createUnprojector({intrinsics,extrinsics}) {
  const cam = {...intrinsics, q:new Quaternion(...extrinsics.quaternion).normalize(),p:new Vector3(...extrinsics.position)};
  return (x,y,depth) => rayPoint(cam,x,y,depth).toArray();
}

// A clipped 9x9 neighbourhood suppresses isolated depth holes.
function unproject(cam, x, y) {
  const {width,height,depth} = cam;
  const samples = [];
  for (let v = Math.max(0,Math.round(y)-4); v <= Math.min(height-1,Math.round(y)+4); v++) {
    for (let u = Math.max(0,Math.round(x)-4); u <= Math.min(width-1,Math.round(x)+4); u++) {
      const z = depth[v*width+u];
      if (Number.isFinite(z) && z > 0) samples.push(z);
    }
  }
  const d = percentile(samples);
  const world = d === null ? null : rayPoint(cam,x,y,d);
  return {world, depth: d};
}

function observations(landmarks, cameras, moving) {
  const rows = [], labels = new Set();
  if (!Array.isArray(landmarks)) throw Error('缺少对应点。');
  for (const {label, holdout = false, points} of landmarks) {
    if (typeof label !== 'string' || !label.trim() || labels.has(label) ||
        typeof holdout !== 'boolean' || !Array.isArray(points)) throw Error('对应点名称需唯一且非空，请检查 points 和 holdout。');
    labels.add(label);
    const seen = new Set(), targets = [], sources = [];
    for (const {frameNumber,x,y} of points) {
      const cam = cameras.get(frameNumber);
      if (!cam || seen.has(frameNumber)) throw Error(label + ' 的机位重复或不在当前分组。');
      seen.add(frameNumber);
      if (![x,y].every(Number.isFinite) || x < 0 || x >= cam.width || y < 0 || y >= cam.height) {
        throw Error(label + ' 在机位 ' + frameNumber + ' 的像素坐标越界。');
      }
      const {world,depth} = unproject(cam,x,y);
      const i = moving.indexOf(frameNumber);
      if (i >= 0) sources.push({cam,i,x,y,world,depth});
      else if (world) targets.push(world);
    }
    if (!targets.length || !sources.length) throw Error(label + ' 需要移动机位标记和至少一个深度有效的固定机位标记。');
    const target = mean(targets);
    for (const source of sources) rows.push({...source,label,holdout,target,fixedDepths:targets.length});
  }
  return rows;
}

// Closed form yaw from centred XZ point pairs. A common initial pose keeps
// the subsequent reprojection optimisation on the correct side of the scene.
function initialPose(train, moving, split) {
  const paired = train.filter(r => r.world);
  if (new Set(paired.map(r => r.label)).size < 3) throw Error('配准至少需要 3 个有移动和固定深度的训练对应点。');
  if (split) {
    moving.forEach((n,i) => {
      const marks = train.filter(r => r.i === i).map(r => [r.x,r.y].join(','));
      if (new Set(marks).size < 2) throw Error('机位 ' + n + ' 至少需要 2 个不同的训练标记。');
    });
  }
  const a = mean(paired.map(r => r.world)), b = mean(paired.map(r => r.target));
  let cross = 0, dot = 0, aa = 0, bb = 0;
  for (const {world,target} of paired) {
    const u = world.clone().sub(a), v = target.clone().sub(b);
    cross += u.z*v.x - u.x*v.z;
    dot += u.x*v.x + u.z*v.z;
    aa += u.x*u.x + u.z*u.z;
    bb += v.x*v.x + v.z*v.z;
  }
  if (!(Math.hypot(cross,dot) > 1e-8 * Math.sqrt(aa*bb)) ||
      new Set(paired.map(r => r.target.toArray().join(','))).size < 3 ||
      new Set(paired.map(r => r.world.toArray().join(','))).size < 3) {
    throw Error('训练对应点水平分布退化，请选择空间上分散的标记。');
  }
  const yaw = Math.atan2(cross,dot);
  const t = b.sub(a.applyAxisAngle(up,yaw));
  return [yaw,...t.toArray(),...Array(split ? 2*(moving.length-1) : 0).fill(0)];
}

function translations(moving, q, t, offsets) {
  return moving.map((_,i) => ({
    q, t: i && offsets.length ? t.clone().add(new Vector3(offsets[2*i-2],0,offsets[2*i-1])) : t
  }));
}

function project({cam,target}, {q,t}) {
  const v = target.clone().sub(t).applyQuaternion(q.clone().invert()).sub(cam.p).applyQuaternion(cam.inverse);
  const d = Math.max(.01,-v.z);
  return {x: cam.cx-.5+cam.fx*v.x/d, y: cam.cy-.5-cam.fy*v.y/d, visible: v.z < 0};
}

function residuals(rows, transforms) {
  const r = [];
  for (const row of rows) {
    const m = transforms[row.i], pixel = project(row,m);
    r.push((pixel.x-row.x)/25, (pixel.y-row.y)/25);
    if (row.world) {
      const d = mapPoint(row.world,m).sub(row.target);
      r.push(d.x/.5,d.y/.5,d.z/.5);
    }
  }
  return r;
}

// Solve the damped, positive definite normal equations by Cholesky.
function step(H, g, lambda) {
  const L = H.map(row => row.slice()), x = g.slice();
  for (let i=0; i<x.length; i++) {
    L[i][i] *= 1+lambda;
    for (let j=0; j<=i; j++) {
      for (let k=0; k<j; k++) L[i][j] -= L[i][k]*L[j][k];
      if (i === j) {
        if (!(L[i][j] > 0)) throw Error('配准约束不足，无法确定机位。');
        L[i][j] = Math.sqrt(L[i][j]);
      } else L[i][j] /= L[j][j];
    }
    for (let j=0; j<i; j++) x[i] -= L[i][j]*x[j];
    x[i] /= L[i][i];
  }
  for (let i=x.length-1; i>=0; i--) {
    for (let j=i+1; j<x.length; j++) x[i] -= L[j][i]*x[j];
    x[i] /= L[i][i];
  }
  return x;
}

// Levenberg-Marquardt with soft-L1 weights. The only unknowns are the
// shared rotation/translation and two optional horizontal offsets per view.
function minimise(params, evaluate) {
  const cost = r => r.reduce((sum,v) => sum+Math.sqrt(1+v*v)-1, 0);
  let r = evaluate(params), loss = cost(r), lambda = .001;
  if (!Number.isFinite(loss)) throw Error('配准初值无效。');
  for (let iteration=0; iteration<100; iteration++) {
    const J = params.map((v,i) => {
      const h = 1e-6*Math.max(1,Math.abs(v)), p = params.slice();
      p[i] += h;
      return evaluate(p).map((u,k) => (u-r[k])/h);
    });
    const w = r.map(v => 1/Math.sqrt(1+v*v));
    const dot = (a,b) => a.reduce((s,v,k) => s+v*w[k]*b[k], 0);
    const H = J.map(a => J.map(b => dot(a,b))), g = J.map(a => -dot(a,r));
    while (true) {
      const delta = step(H,g,lambda);
      if (Math.hypot(...delta) < 1e-9) return params;
      const next = params.map((p,i) => p+delta[i]);
      const trial = evaluate(next), value = cost(trial);
      if (value < loss) {
        if (loss-value < 1e-11*(1+value)) return next;
        params = next; loss = value; r = trial;
        lambda = Math.max(1e-10,lambda/3);
        break;
      }
      lambda *= 10;
      if (lambda > 1e12) throw Error('配准无法继续收敛，请检查对应点和深度。');
    }
  }
  throw Error('配准未收敛，请检查对应点和深度。');
}

function measure(row, m) {
  const {x,y,visible} = project(row,m);
  return {
    x: visible ? x : null, y: visible ? y : null,
    pixelError: visible ? Math.hypot(x-row.x,y-row.y) : null,
    distance3D: row.world ? mapPoint(row.world,m).distanceTo(row.target) : null
  };
}

function summary(rows, projections) {
  const depths = new Map(rows.map(r => [r.label,r.fixedDepths]));
  function stats(stage) {
    const values = key => projections.map(r => r[stage][key]).filter(Number.isFinite);
    const px = values('pixelError'), d = values('distance3D');
    const medianPx = percentile(px), median3D = percentile(d);
    return {medianPx,maxPx:px.at(-1) ?? null,median3D,max3D:d.at(-1) ?? null,projected:px.length};
  }
  return {
    landmarks:depths.size, observations:rows.length, fixedDepths:[...depths.values()].reduce((a,b) => a+b,0),
    movingDepths:rows.filter(r => r.world).length, before:stats('before'), after:stats('after')
  };
}

export function solveAlignment(frames, {moving,fixed,mode='group',landmarks,groundBounds} = {}) {
  if (!Array.isArray(frames) || ![moving,fixed].every(g => Array.isArray(g) && g.length &&
      g.every(n => Number.isSafeInteger(n) && n > 0)) ||
      new Set([...moving,...fixed]).size !== moving.length+fixed.length) {
    throw Error('移动和固定机位必须为非空、互不重复的正整数序号。');
  }
  if (!['group','individual','ground'].includes(mode)) throw Error('未知配准模式。');
  if ((mode === 'ground' || groundBounds !== undefined) && (!vector(groundBounds,4) ||
      groundBounds[0]>=groundBounds[1] || groundBounds[2]>=groundBounds[3])) {
    throw Error('街面配准需要有效的 groundBounds [xmin,xmax,zmin,zmax]。');
  }
  const cameras = new Map([...moving,...fixed].map(n => [n,readFrame(frames,n)]));
  const rows = observations(landmarks,cameras,moving), train = rows.filter(r => !r.holdout);
  const start = initialPose(train,moving,mode !== 'group');
  const unpack = ([yaw,x,y,z,...offsets]) => translations(moving,new Quaternion().setFromAxisAngle(up,yaw),new Vector3(x,y,z),offsets);
  let transforms = unpack(minimise(start, p => residuals(train,unpack(p))));
  let ground = null;
  const warnings = [];
  if (mode === 'ground') {
    ({transforms,ground} = refineGround(train,moving,fixed,cameras,transforms,groundBounds,warnings));
  }
  const poses = moving.map((frameNumber,i) => {
    const {p,q} = cameras.get(frameNumber), m = transforms[i];
    const position = mapPoint(p,m).toArray(), quaternion = m.q.clone().multiply(q).normalize().toArray();
    if (!vector(position,3) || !vector(quaternion,4)) throw Error('配准结果无效。');
    return {frameNumber,position,quaternion};
  });
  const projections = rows.map(r => ({
    label:r.label, holdout:r.holdout, frameNumber:r.cam.frameNumber, x:r.x, y:r.y, depth:r.depth,
    before:measure(r,identity), after:measure(r,transforms[r.i])
  }));
  const training = summary(train,projections.filter(p => !p.holdout));
  const holdout = summary(rows.filter(r => r.holdout),projections.filter(p => p.holdout));
  if (training.after.projected !== train.length) throw Error('校正后训练目标位于相机后方，请检查对应点。');
  const unmarked = moving.filter((_,i) => !train.some(r => r.i === i));
  if (unmarked.length) warnings.push('以下机位没有训练标记，仅随整组移动：' + unmarked.join('、'));
  if (!holdout.landmarks) warnings.push('没有留出点，误差仅反映训练点。');
  if (rows.some(r => !r.world)) warnings.push('部分移动标记缺少深度，仅参与像素误差计算。');
  if (projections.some(r => r.before.pixelError === null || r.after.pixelError === null))
    warnings.push('部分目标在相机后方，未计入对应阶段的像素误差。');
  if (holdout.after.medianPx !== null && holdout.before.medianPx !== null && holdout.after.medianPx > holdout.before.medianPx)
    warnings.push('留出点像素误差中位数增加，建议复核标记。');
  return {mode,poses,diagnostics:{training,holdout},projections,ground,warnings};
}

// Use the low surface in each half-unit cell of a caller-selected street
// near world Y=0. The left half along X is fitted, the right half held out.
const cellSize = .5;
const heightRange = [-1.5,1.5];
function groundCells(cam, transform, [xmin,xmax,zmin,zmax]) {
  const buckets = new Map(), cells = new Map();
  const aligned = {...cam, p:mapPoint(cam.p,transform), q:transform.q.clone().multiply(cam.q)};
  for (let y=0; y<cam.height; y++) {
    for (let x=0; x<cam.width; x++) {
      const d = cam.depth[y*cam.width+x];
      if (!(d>0 && Number.isFinite(d))) continue;
      const v = rayPoint(aligned,x,y,d);
      if (v.x < xmin || v.x >= xmax || v.z < zmin || v.z >= zmax ||
          v.y <= heightRange[0] || v.y >= heightRange[1]) continue;
      const i = Math.floor((v.x-xmin)/cellSize), j = Math.floor((v.z-zmin)/cellSize);
      const key = i+','+j;
      if (!buckets.has(key)) buckets.set(key,[]);
      buckets.get(key).push(v.y);
    }
  }
  for (const [key,samples] of buckets) {
    if (samples.length >= 20) cells.set(key,percentile(samples,.2));
  }
  return cells;
}

function refineGround(train,moving,fixed,cameras,base,bounds,warnings) {
  const [xmin,xmax,zmin] = bounds;
  const scan = transforms => moving.map((n,i) => groundCells(cameras.get(n),transforms[i],bounds));
  const refs = fixed.map(n => groundCells(cameras.get(n),identity,bounds));
  const before = scan(base), fit = [], test = [];
  for (const key of before[0].keys()) {
    if (!before.every(c => c.has(key))) continue;
    const values = refs.map(c => c.get(key)).filter(Number.isFinite);
    if (values.length < Math.min(2,refs.length)) continue;
    const [i,j] = key.split(',').map(Number);
    const x = xmin+(i+.5)*cellSize, z = zmin+(j+.5)*cellSize;
    const target = percentile(values);
    if (x < (xmin+xmax)/2) {
      for (const cells of before) fit.push({p:new Vector3(x,cells.get(key),z),target});
    } else test.push({key,target});
  }
  if (fit.length < 3*moving.length) throw Error('街面训练区重叠不足，请核对 groundBounds、Y 高度和深度覆盖。');

  // B already contains the per-camera displacement. Rotate the whole result,
  // then refine one shared XYZ shift and independent horizontal corrections.
  function correction([x,y,z]) {
    const axis = new Vector3(x,y,z);
    return new Quaternion().setFromAxisAngle(axis.clone().normalize(),axis.length());
  }
  function unpack(p) {
    const q = correction(p);
    const shifts = translations(moving,q,new Vector3(...p.slice(3,6)),p.slice(6));
    return base.map((m,i) => ({q:q.clone().multiply(m.q), t:mapPoint(m.t,shifts[i])}));
  }
  const params = minimise(Array(6+2*(moving.length-1)).fill(0), p => {
    const r = residuals(train,unpack(p)), q = correction(p);
    for (const cell of fit) r.push((cell.p.clone().applyQuaternion(q).y+p[4]-cell.target)/.3);
    r.push(p[0]/.06,p[1]/.06,p[2]/.06);
    return r;
  });
  const transforms = unpack(params), after = scan(transforms);
  const common = test.filter(({key}) => after.every(c => c.has(key)));
  const error = maps => percentile(common.map(({key,target}) =>
    Math.abs(percentile(maps.map(c => c.get(key)))-target)));
  const ground = {
    bounds:bounds.slice(), cellSize, heightRange:heightRange.slice(), trainingCells:fit.length/moving.length,
    holdoutCells:test.length, comparedCells:common.length,
    beforeMedianHeightError:error(before), afterMedianHeightError:error(after)
  };
  if (!common.length) warnings.push('街面留出区没有可比网格，无法独立验收路面高度。');
  else if (ground.afterMedianHeightError > ground.beforeMedianHeightError) warnings.push('街面留出区高度误差增加。');
  return {transforms,ground};
}
