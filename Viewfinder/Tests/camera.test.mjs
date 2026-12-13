import assert from 'node:assert/strict';
import test from 'node:test';
import { Quaternion, Vector3 } from '../Web/vendor/three.module.js';
import { ViewfinderCamera, matchesRenderCamera } from '../Web/camera.js';

const near = (a, b, tolerance = 1e-6) => assert.ok(Math.abs(a-b) <= tolerance, a + ' vs ' + b);
function hold(camera, seconds, fps = 60) {
  for (let i = 0; i < Math.round(seconds * fps); i++) camera.step(1 / fps);
}
const rig = () => new ViewfinderCamera(() => 9);

test('wheel changes only the lens, dolly only the pose', () => {
  const r = rig(), p = r.camera.position.clone(), d = r.distance;
  r.wheel(-50, false);
  assert.ok(r.focal > 35);
  near(r.camera.position.distanceTo(p), 0);
  const lens = r.focal;
  r.wheel(-5, true);
  assert.ok(r.distance < d);
  near(r.focal, lens);
});

test('W remains level when looking up; Q/E and precision agree', () => {
  const r = rig();
  r.keyDown('ArrowUp'); hold(r, 0.3); r.stop();
  const y = r.camera.position.y;
  r.keyDown('KeyW'); hold(r, 1); near(r.camera.position.y, y); r.stop();
  r.keyDown('KeyQ'); hold(r, 1);
  const raised = r.camera.position.y - y;
  r.stop(); r.keyDown('ShiftLeft'); r.keyDown('KeyE'); hold(r, 1);
  near((r.camera.position.y-y) / raised, 0.8);
});

test('release decelerates and planar travel is stable across refresh rates', () => {
  function distance(fps) {
    const r = rig(), p = r.camera.position.clone();
    r.keyDown('KeyW'); hold(r, 1, fps);
    const held = r.camera.position.distanceTo(p);
    r.keys.clear(); hold(r, 1, fps);
    assert.ok(r.camera.position.distanceTo(p) > held);
    return held;
  }
  near(distance(30) / distance(120), 1, 0.03);
});

test('orbit and pan preserve radius; roll survives orbit; reset restores framing', () => {
  const r = rig(), p = r.camera.position.clone(), t = r.target.clone(), d = r.distance;
  r.orbit(60, -15); near(r.distance, d); assert.ok(r.camera.position.distanceTo(p) > 1);
  const q = r.camera.quaternion.clone();
  r.pan(15, 5, 600); near(r.distance, d); assert.ok(r.target.distanceTo(t) > 0); near(r.camera.quaternion.angleTo(q), 0);
  r.keyDown('BracketLeft'); hold(r, 0.25); assert.ok(r.roll > 0);
  const a = r.roll; r.orbit(-2, 3); near(r.roll, a);
  r.reset(); near(r.camera.position.distanceTo(p), 0); near(r.roll, 0);
});

test('all exported viewpoints recall their position, orientation and pixel framing', () => {
  const frames = [
    { position: [0, 1, 4], quaternion: [0, 0, 0, 1], width: 640, height: 480 },
    { position: [3, -2, 1], quaternion: [0.1, 0.2, -0.1, 0.96], width: 960, height: 540 },
  ].map(({position, quaternion, width, height}) => ({
    focusDistance: 8,
    camera: {extrinsics: {position, quaternion: new Quaternion(...quaternion).normalize().toArray()},
      intrinsics: {width, height, cx: width / 2 + 9, cy: height / 2 - 4, fx: 567, fy: 550}},
  }));
  const rig = new ViewfinderCamera();
  for (const frame of frames) {
    rig.keyDown('KeyW'); hold(rig, 0.2);
    rig.recallFrame(frame);
    const {intrinsics: k, extrinsics} = frame.camera;
    const position = new Vector3().fromArray(extrinsics.position);
    const rotation = new Quaternion().fromArray(extrinsics.quaternion).normalize();
    near(rig.camera.position.distanceTo(position), 0);
    near(rig.camera.quaternion.angleTo(rotation), 0);
    near(rig.distance, frame.focusDistance);
    assert.equal(rig.step(1 / 60), false);
    for (const [u, v] of [[0.5, 0.5], [k.width / 2, k.height / 2], [k.width - 0.5, k.height - 0.5]]) {
      const point = new Vector3((u - k.cx) / k.fx, (k.cy - v) / k.fy, -1)
        .applyQuaternion(rotation).add(position).project(rig.camera);
      near((1 + point.x) * k.width / 2, u, 1e-4);
      near((1 - point.y) * k.height / 2, v, 1e-4);
    }
  }
});

test('off-centre orbit keeps the picked pixel and radius through repeated drags with roll', () => {
  const r = rig();
  r.keyDown('BracketLeft'); hold(r, 0.2); r.stop();
  const direction = r.camera.getWorldDirection(new Vector3());
  const pivot = new Vector3(0.55, -0.3, 0.2).unproject(r.camera);
  pivot.sub(r.camera.position).normalize().multiplyScalar(7.32).add(r.camera.position);
  const pixel = pivot.clone().project(r.camera);
  const origin = r.camera.position.clone(), orientation = r.camera.quaternion.clone();
  r.setOrbitPivot(pivot);
  near(r.camera.position.distanceTo(origin), 0);
  near(r.camera.quaternion.angleTo(orientation), 0);
  near(r.distance, 7.32);
  for (const delta of [[42, 15], [-9, 19], [12, -28]]) {
    r.orbit(...delta);
    const current = pivot.clone().project(r.camera);
    near(current.x, pixel.x); near(current.y, pixel.y);
    near(r.distance, 7.32); near(r.orbitPivot.distanceTo(pivot), 0);
  }
  assert.ok(r.camera.getWorldDirection(new Vector3()).distanceTo(direction) > 0.01);
  const beforePan = r.camera.position.clone();
  r.pan(18, -8, 500);
  const shift = r.camera.position.clone().sub(beforePan);
  near(r.orbitPivot.distanceTo(pivot.clone().add(shift)), 0);
});

test('pinching after an off-centre pick still travels along the optical axis', () => {
  const r = rig(), start = r.camera.position.clone();
  const forward = r.camera.getWorldDirection(new Vector3());
  const point = new Vector3(1, 0, -4).applyQuaternion(r.camera.quaternion).add(start);
  r.setOrbitPivot(point);
  const previousDistance = r.distance;
  r.wheel(-10, true);
  const travel = r.camera.position.clone().sub(start);
  near(travel.clone().cross(forward).length(), 0);
  assert.ok(travel.dot(forward) > 0 && r.distance < previousDistance);
  near(r.orbitPivot.distanceTo(point), 0);
});

import { averageFov } from '../Web/camera.js';

test('full canvas projects all four calibrated corners to the inset gate before and after FOV and recall', () => {
  const r = rig();
  for (const [width,height] of [[1280,720],[960,720],[528,704],[720,1280]]) {
    const k = {width,height,fx:855,fy:827,cx:width/2+31,cy:height/2-11};
    const frame = {focusDistance:6,camera:{intrinsics:k,extrinsics:{position:[3,2,4],quaternion:[.12,.22,.33,.85]}}};
    for (const [w,h] of [[880,423],[1200,620],[1880,1000],[900,1230]]) {
      r.recallFrame(frame); r.setViewport(w,h);
      const pos = r.camera.position.clone(), quat = r.camera.quaternion.clone();
      r.setFov(120); near(r.camera.fov,120); near(pos.distanceTo(r.camera.position),0);
      near(quat.angleTo(r.camera.quaternion),0);
      r.recallFrame(frame);
      const g = r.gate;
      assert.ok(g.x>=gateMargin.horizontal-1e-9 && g.y>=gateMargin.vertical-1e-9);
      for(const x of [0,width]) for(const y of [0,height]) {
        const p = new Vector3((x-k.cx)/k.fx,(k.cy-y)/k.fy,-1).applyQuaternion(quat).add(pos).project(r.camera);
        near((p.x+1)*w/2,g.x+x/width*g.width);
        near((1-p.y)*h/2,g.y+y/height*g.height);
      }
    }
  }
});

test('Auto averages vertical angles, fly follows pitch and walk jumps back to eye height', () => {
  const frames = [30,80].map(a=>({camera:{intrinsics:{height:600,fy:300/Math.tan(a*Math.PI/360)}}}));
  near(averageFov(frames),55); near(averageFov([]),50);
  const r=rig(), config={mode:'fly',flySpeed:4,runSpeed:3,eye:1.7,jump:1};
  r.navigate(config); const y=r.camera.position.y;
  r.keyDown('KeyW');hold(r,1);r.stop();assert.ok(r.camera.position.y<y);
  r.navigate({...config,mode:'walk'}); const base=r.camera.position.y;
  r.jump();hold(r,.45);near(r.camera.position.y,base+1,.001);hold(r,.6);near(r.camera.position.y,base);
});

import { fitGate, gateMargin } from '../Web/camera.js';
test('gate fills the fixed-chrome canvas and leaves only the monitor margin', () => {
  // 1440×900 window with the inspector open: 1136×605 canvas, 4:3 gate as in the design.
  const design = fitGate(1136,605,4/3);
  near(design.height,605-2*gateMargin.vertical); near(design.y,gateMargin.vertical);
  for (const a of [16/9,4/3,3/4,9/16]) for (const [w,h] of [[576,300],[880,420],[1136,605],[1728,925],[900,1230]]) {
    const g = fitGate(w,h,a);
    near(g.width/g.height,a);
    assert.ok(g.y >= gateMargin.vertical - 1e-9 && g.x >= gateMargin.horizontal - 1e-9);
    // One margin is always tight, so the frame is as large as the canvas allows.
    assert.ok(Math.abs(g.y-gateMargin.vertical) < 1e-6 || Math.abs(g.x-gateMargin.horizontal) < 1e-6);
  }
});
test('one fly mode supports pivot orbit, stationary look and forward flight', () => {
  const r = rig();
  r.navigate({mode:'fly',flySpeed:5.5});
  r.setViewport(1200,620);
  const start=r.camera.position.clone(), pivot=r.orbitPivot.clone();
  r.orbit(71,23);
  assert.ok(start.distanceTo(r.camera.position)>0.1);
  near(r.camera.position.distanceTo(pivot),start.distanceTo(pivot));
  const p=r.camera.position.clone(), q=r.camera.quaternion.clone();
  r.look(41,-32);
  near(r.camera.position.distanceTo(p),0);
  assert.ok(q.angleTo(r.camera.quaternion)>.01);
  const forward=r.camera.getWorldDirection(new Vector3());
  r.keyDown('KeyW'); hold(r,.5);r.stop();
  assert.ok(r.camera.position.clone().sub(p).normalize().dot(forward)>.99999);
});

test('stationary look preserves focus through repeated drags and arrow input in fly and walk', () => {
  for (const mode of ['fly', 'walk']) {
    const r = rig();
    r.navigate({mode, eye:1.7, flySpeed:7, runSpeed:3});
    const eye = r.camera.position.clone();
    const offAxis = new Vector3(1, 0.3, -4).applyQuaternion(r.camera.quaternion).add(eye);
    r.setOrbitPivot(offAxis);
    const depth = eye.distanceTo(r.target);
    for (const [dx,dy] of [[15,5],[-10,-3],[20,-8],[0,0]]) {
      const before = r.camera.quaternion.clone();
      r.look(dx,dy);
      near(r.distance,depth);
      near(eye.distanceTo(r.target),depth);
      if (dx || dy) assert.ok(before.angleTo(r.camera.quaternion)>0.001);
    }
    for (const key of ['ArrowLeft','ArrowUp','ArrowRight','ArrowDown']) {
      const before = r.camera.quaternion.clone();
      r.keyDown(key,false);
      hold(r,0.1);
      r.stop();
      assert.ok(before.angleTo(r.camera.quaternion)>0.05);
      near(r.distance,depth);
      near(eye.distanceTo(r.camera.position),0);
    }
  }
});

test('a quaternion alone restores the view, including vertical frames and a zero-length legacy target', () => {
  const r = rig();
  for (const sign of [-1,1]) {
    const q = new Quaternion().setFromAxisAngle(new Vector3(1,0,0), sign*Math.PI/2);
    const position = [19,2,-3];
    assert.ok(r.restorePose({position, quaternion:q.toArray(), viewDepth:9}));
    near(r.camera.quaternion.angleTo(q),0);
    const saved = r.pose();
    r.reset();
    assert.ok(r.restorePose({...saved, target:position, roll:2}));
    near(r.camera.quaternion.angleTo(q),0);
    near(r.viewDepth,9);
    const before = r.camera.position.clone();
    r.rollBy(.4);
    near(r.camera.getWorldDirection(new Vector3()).y,sign);
    near(before.distanceTo(r.camera.position),0);
    const legacy = {...saved,quaternion:[0,0,0,0],target:position,viewDepth:0,orbitPivot:position};
    assert.ok(r.restorePose(legacy));
    near(r.distance,3);
    near(r.camera.getWorldDirection(new Vector3()).z,-1);
    const old = r.pose();
    assert.equal(r.restorePose({position,quaternion:[NaN,0,0,0]}),false);
    assert.deepEqual(r.pose(),old);
  }
});

test('navigation is independent of target mutation and a coincident pivot', () => {
  const r = rig();
  r.camera.lookAt = () => assert.fail('free rotation must not invoke lookAt');
  const eye = r.camera.position.clone(), q = r.camera.quaternion.clone();
  r.target.copy(eye);
  r.orbitPivot.copy(eye);
  r.keyDown('ArrowLeft'); hold(r,.5); r.stop();
  near(q.angleTo(r.camera.quaternion),24*Math.PI/180);
  near(r.camera.position.distanceTo(eye),0);
  r.look(52,-9);
  r.keyDown('BracketLeft'); hold(r,.25); r.stop();
  near(r.roll,13*Math.PI/180);
  near(r.camera.position.distanceTo(eye),0);
  assert.ok(r.distance>0);
});

test('staged composition ignores recall drift but distinguishes pose, zoom and optical center', () => {
  const r = rig(), c = r.camera;
  c.position.set(1,2,3);
  c.quaternion.identity();
  c.fov = 90;
  r.referenceLens = null;
  const saved = {intrinsics:{width:960,height:720,fx:360,fy:360,cx:480,cy:360},
    extrinsics:{position:[1,2,3],quaternion:[0,0,0,-1]}};
  const matches = () => matchesRenderCamera(r,saved);
  assert.ok(matches());
  c.position.x += 1e-6; assert.ok(matches());
  c.position.x += .01; assert.ok(!matches());
  c.position.x = 1; c.rotateY(.05); assert.ok(!matches());
  c.quaternion.identity(); c.fov = 89; assert.ok(!matches());
  c.fov = 90; r.referenceLens = {...saved.intrinsics,cx:481}; assert.ok(!matches());
  r.referenceLens.cx = 480; assert.ok(matches());
});

test('late D repeats cannot restart movement after focus loss or a native release', () => {
  for (const mode of ['walk','fly']) {
    const r = rig();
    r.navigate({mode,eye:1.7,flySpeed:7,runSpeed:3});
    r.keyDown('KeyD',false);
    hold(r,1);
    const p = r.camera.position.clone();
    r.keyDown('KeyD',true);
    hold(r,2);
    assert.ok(r.camera.position.distanceTo(p)>5);
    r.stop();
    const stopped = r.camera.position.clone();
    r.keyDown('KeyD',true);
    hold(r,2);
    assert.equal(r.keys.size,0);
    near(r.camera.position.distanceTo(stopped),0);
    r.keyDown('KeyD',false);hold(r,.5);
    r.keys.delete('KeyD');r.keyDown('KeyD',true);
    hold(r,2);
    assert.equal(r.keys.size,0);
    assert.equal(r.velocity.lengthSq(),0);
    assert.ok(r.camera.position.distanceTo(stopped)>1);
  }
});

test('photo recall, staged camera and output all use the centred resized gate', () => {
  const r = rig();
  for (const [width,height] of [[1280,720],[960,720],[528,704],[720,1280]]) {
    const k={width,height,fx:926,fy:903,cx:width*.48,cy:height*.53};
    const frame={focusDistance:5,camera:{intrinsics:k,extrinsics:{position:[2,4,1],quaternion:[0,0,0,1]}}};
    for (const percent of [25,50,90,100]) {
      r.setViewport(1136,605);r.setGatePercent(percent);r.recallFrame(frame);
      r.setViewport(901,701);
      const g=r.gate, shot=r.renderCamera(width,height);
      near(r.displayedGatePercent,percent);near(g.x+g.width/2,901/2);near(g.y+g.height/2,701/2);
      for(const key of ['fx','fy','cx','cy'])near(shot.intrinsics[key],k[key]);
      r.camera.updateMatrixWorld();
      for(const x of [0,width])for(const y of [0,height]){
        const v=new Vector3((x-k.cx)/k.fx,(k.cy-y)/k.fy,-1).add(r.camera.position).project(r.camera);
        near((v.x+1)*901/2,g.x+(x/width)*g.width);near((1-v.y)*701/2,g.y+(y/height)*g.height);
      }
    }
    r.setGatePercent(null);assert.deepEqual(r.gate,fitGate(901,701,width/height));
  }
});
