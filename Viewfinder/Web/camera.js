import * as T from './vendor/three.module.js';
import {
  cameraAuthoringTranslationSpeedScale, dollyWheelDeltaForPinch, focalLengthAfterWheel,
  orbitDistanceAfterWheel, planarNavigationBasis, sphericalOrbitAfterPointer, worldUnitsPerScreenPixel,
} from './film-space-navigation.js';

const planarKeys = ['KeyW', 'KeyA', 'KeyS', 'KeyD'];
const movementKeys = [...planarKeys, 'KeyQ', 'KeyE'];
export const navigationKeys = new Set([...movementKeys, 'ShiftLeft', 'ShiftRight', 'ArrowLeft',
  'ArrowRight', 'ArrowUp', 'ArrowDown', 'BracketLeft', 'BracketRight']);

export function averageFov(frames) {
  if (!frames.length) return 50;
  return frames.reduce((sum, {camera: {intrinsics: k}}) =>
    sum + T.MathUtils.radToDeg(2 * Math.atan2(k.height / 2, k.fy)), 0) / frames.length;
}

// Logical image gate in CSS pixels. The Mac workspace keeps its controls in
// fixed bars outside the canvas, so the gate only leaves a thin monitor margin
// above and below and room for the coverage map at the sides.
export const gateMargin = {vertical: 24, horizontal: 60};
export function fitGate(width, height, aspect, percent = null, fullByDefault = false) {
  const fit = Math.min(height,width/aspect);
  const automatic = fullByDefault ? fit : Math.min(height-2*gateMargin.vertical,(width-2*gateMargin.horizontal)/aspect);
  const h = Math.max(1,percent == null ? automatic : fit*T.MathUtils.clamp(percent,25,100)/100);
  return {width:h*aspect,height:h,x:(width-h*aspect)/2,y:(height-h)/2};
}

const validVector = (value, length) =>
  Array.isArray(value) && value.length === length && value.every(Number.isFinite);

// RUB camera: local -Z points forward. Use the same world-up yaw and pitch
// convention as Film Space, with roll about the lens axis applied last.
export function viewAngles(q) {
  const back = new T.Vector3(0, 0, 1).applyQuaternion(q);
  const horizontal = Math.hypot(back.x, back.z);
  const pitch = Math.atan2(-back.y, horizontal);
  if (horizontal < 1e-10) {
    // At a pole yaw and roll describe the same degree of freedom.
    return new T.Euler(pitch, 2 * Math.atan2(q.y, q.w), 0, 'YXZ');
  }
  const roll = Math.atan2(2 * (q.x*q.y + q.z*q.w), 1 - 2 * (q.x*q.x + q.z*q.z));
  return new T.Euler(pitch, Math.atan2(back.x, back.z), roll, 'YXZ');
}

export class ViewfinderCamera {
  constructor(centerHitDistance) {
    this.camera = new T.PerspectiveCamera(40, 16 / 9, 0.035, 220);
    // This anchor supplies the radius for pan/dolly scaling. Only an orbit
    // rotates the eye around it, and each left drag supplies its own hit.
    this.orbitPivot = new T.Vector3();
    this.velocity = new T.Vector2();
    this.keys = new Set();
    this.centerHitDistance = centerHitDistance;
    this.reset();
  }

  reset() {
    this.stop();
    this.referenceLens = null;
    this.restorePose({position:[5.7, 2.55, 9.5], target:[-0.2, 1.6, -1.4]});
    this.setLens(35);
  }

  recallFrame(frame) {
    this.stop();
    const {intrinsics: k, extrinsics: pose} = frame.camera;
    const orientation = new T.Quaternion().fromArray(pose.quaternion);
    this.referenceLens = k;
    this.camera.aspect = k.width / k.height;
    this.setLens(Math.min(24, 36 / this.camera.aspect) * k.fy / k.height);
    this.camera.position.fromArray(pose.position);
    this.align(orientation,frame.focusDistance);
    this.orbitPivot.copy(this.target);
  }

  // Depth sets the scale for dolly gestures. A compatibility target is
  // derived on demand for older readers and explicit look-at commands.
  get target() {
    return new T.Vector3(0, 0, -this.viewDepth)
      .applyQuaternion(this.camera.quaternion).add(this.camera.position);
  }

  get roll() { return viewAngles(this.camera.quaternion).z; }

  pose() {
    return {
      position: this.camera.position.toArray(),
      quaternion: this.camera.quaternion.toArray(),
      viewDepth: this.viewDepth,
      target: this.target.toArray(),
      orbitPivot: this.orbitPivot.toArray(),
      roll: this.roll,
    };
  }

  static decodePose(state) {
    if (!validVector(state?.position, 3)) return null;
    const eye = new T.Vector3().fromArray(state.position);
    const target = validVector(state.target, 3) ? new T.Vector3().fromArray(state.target) : null;
    const orientation = new T.Quaternion(0, 0, 0, 0);
    if (validVector(state.quaternion, 4)) orientation.fromArray(state.quaternion);
    const length = orientation.lengthSq();
    if (!Number.isFinite(length) || length <= 1e-16) {
      if (!target) return null;
      // Convert old target + roll poses once, including Three.js's -Z
      // fallback for a saved eye and target at the same position.
      const basis = new T.Matrix4().lookAt(eye, target, T.Object3D.DEFAULT_UP);
      orientation.setFromRotationMatrix(basis);
      if (Number.isFinite(state.roll)) {
        orientation.multiply(new T.Quaternion().setFromAxisAngle(new T.Vector3(0, 0, 1), state.roll));
      }
    }
    const distance = state.viewDepth ?? (target && eye.distanceTo(target));
    const depth = Number.isFinite(distance) && distance > 0 ? distance : 3;
    const pivot = validVector(state.orbitPivot, 3) ? new T.Vector3().fromArray(state.orbitPivot) : null;
    return {eye, orientation, depth, pivot};
  }

  restorePose(state) {
    const pose = ViewfinderCamera.decodePose(state);
    if (!pose) return false;
    this.applyPose(pose);
    return true;
  }

  applyPose({eye, orientation, depth, pivot}) {
    this.camera.position.copy(eye);
    this.align(orientation, depth);
    this.orbitPivot.copy(pivot && !pivot.equals(eye) ? pivot : this.target);
  }

  align(orientation, distance) {
    this.camera.quaternion.copy(orientation).normalize();
    this.viewDepth = Number.isFinite(distance) && distance > 0 ? distance : 3;
    this.camera.updateMatrixWorld();
  }

  stop() {
    if (this.jumpTime != null) {
      this.shiftHeight(-this.jumpOffset);
      this.jumpTime = null;
    }
    this.keys.clear();
    this.velocity.set(0, 0);
    this.basis = null;
    this.translationScale = null;
  }

  get distance() { return this.camera.position.distanceTo(this.orbitPivot); }

  setOrbitPivot(point) {
    const forward = this.camera.getWorldDirection(new T.Vector3());
    const depth = point.clone().sub(this.camera.position).dot(forward);
    if (depth <= 0) return;
    this.orbitPivot.copy(point);
    this.viewDepth = depth;
  }

  setGatePercent(value) {
    this.gatePercent = Number.isFinite(value) ? T.MathUtils.clamp(value,25,100) : null;
    this.setLens(this.focal);
  }

  get displayedGatePercent() {
    if (!this.viewport || !this.gate) return null;
    const {width,height}=this.viewport;
    return 100*this.gate.height/Math.min(height,width/this.camera.aspect);
  }

  setViewport(width, height, fullByDefault = false) {
    this.viewport = {width,height,fullByDefault};
    this.setLens(this.focal);
  }

  renderCamera(width,height) {
    // Recover the framed (not the overscan canvas) projection, including off-axis lenses.
    const {camera,referenceLens:k} = this;
    const fy = height / (2 * Math.tan(T.MathUtils.degToRad(camera.fov / 2)));
    return {intrinsics:{width,height,fy,fx:k ? fy*k.fx/k.fy : fy,
      cx:width*(k ? k.cx/k.width : .5),cy:height*(k ? k.cy/k.height : .5)},
      extrinsics:{position:camera.position.toArray(),quaternion:camera.quaternion.toArray(),coordinateSystem:'rub'}};
  }

  setFov(degrees) {
    this.setLens(Math.min(24, 36 / this.camera.aspect) / (2 * Math.tan(T.MathUtils.degToRad(degrees / 2))));
  }

  setLens(mm) {
    this.focal = mm;
    const gateHeight = Math.min(24, 36 / this.camera.aspect);
    this.camera.fov = T.MathUtils.radToDeg(2 * Math.atan(gateHeight / (2 * mm)));
    this.camera.updateProjectionMatrix();
    if (this.referenceLens) {
      const {fx, fy, cx, cy, width, height} = this.referenceLens;
      const projection = this.camera.projectionMatrix;
      projection.elements[0] *= fx / fy;
      projection.elements[8] = 1 - 2 * cx / width;
      projection.elements[9] = 2 * cy / height - 1;
    }
    if (this.viewport) {
      const {width, height} = this.viewport;
      this.gate = fitGate(width,height,this.camera.aspect,this.gatePercent,this.viewport.fullByDefault);
      // Scale both the focal and off-axis terms. Leave near/far and camera pose intact.
      const m = this.camera.projectionMatrix.elements;
      for (const i of [0, 8]) m[i] *= this.gate.width / width;
      for (const i of [5, 9]) m[i] *= this.gate.height / height;
    }
    this.camera.projectionMatrixInverse.copy(this.camera.projectionMatrix).invert();
  }

  navigate(options) {
    if (this.nav?.mode !== options.mode) {
      this.stop();
      if (options.mode === 'walk') this.shiftHeight(options.eye - this.camera.position.y);
    } else if (options.mode === 'walk' && this.nav.eye !== options.eye) {
      this.shiftHeight(options.eye - this.nav.eye);
    }
    this.nav = options;
  }

  shiftHeight(y) {
    this.camera.position.y += y;
    this.orbitPivot.y += y;
    this.camera.updateMatrixWorld();
  }

  pointerRotation(dx, dy) {
    const angles = viewAngles(this.camera.quaternion);
    const next = sphericalOrbitAfterPointer(
      {radius:1, theta:angles.y, phi:angles.x + Math.PI / 2}, dx, dy
    );
    angles.set(next.phi - Math.PI / 2, next.theta, angles.z, 'YXZ');
    return new T.Quaternion().setFromEuler(angles);
  }

  look(dx, dy) {
    if (!dx && !dy) return;
    this.camera.quaternion.copy(this.pointerRotation(dx, dy));
    this.orbitPivot.copy(this.target);
    this.camera.updateMatrixWorld();
  }

  rollBy(angle) {
    this.camera.rotateZ(angle);
    this.camera.quaternion.normalize();
    this.camera.updateMatrixWorld();
  }

  jump() {
    if (this.nav?.mode === 'walk' && this.jumpTime == null) {
      this.jumpTime = this.jumpOffset = 0;
    }
  }

  orbit(dx, dy) {
    if (!dx && !dy) return;
    const orientation = this.pointerRotation(dx, dy);
    const rotation = orientation.clone().multiply(this.camera.quaternion.clone().invert());
    // Apply the same rotation to the eye-to-hit vector and the camera basis.
    // This preserves even an off-centre hit's screen position through the drag.
    this.camera.position.sub(this.orbitPivot).applyQuaternion(rotation).add(this.orbitPivot);
    this.camera.quaternion.copy(orientation);
    this.camera.updateMatrixWorld();
  }

  pan(dx, dy, height) {
    const units = worldUnitsPerScreenPixel(this.distance, this.camera.fov, height);
    const shift = new T.Vector3(-dx * units, dy * units, 0).applyQuaternion(this.camera.quaternion);
    this.camera.position.add(shift);
    this.orbitPivot.add(shift);
    this.camera.updateMatrixWorld();
  }

  wheel(delta, dolly) {
    if (!dolly) {
      if (this.viewport) {
        const ratio = Math.exp(-delta * 0.0015);
        const fov = T.MathUtils.radToDeg(2 * Math.atan(Math.tan(T.MathUtils.degToRad(this.camera.fov / 2)) / ratio));
        this.setFov(T.MathUtils.clamp(fov, 10, 120));
      } else this.setLens(focalLengthAfterWheel(this.focal, delta));
      return;
    }
    const distance = this.viewDepth;
    const next = orbitDistanceAfterWheel(distance, dollyWheelDeltaForPinch(delta));
    this.camera.position.addScaledVector(this.camera.getWorldDirection(new T.Vector3()), distance - next);
    this.viewDepth = next;
    this.camera.updateMatrixWorld();
  }

  keyDown(code, repeat) {
    // The frame loop already drives a held key. A repeat arriving after
    // focus loss must never start a new movement.
    if (repeat || this.keys.has(code)) return;
    if (movementKeys.includes(code) && !movementKeys.some(key => this.keys.has(key))) {
      const distance = this.centerHitDistance?.() ?? this.distance;
      this.translationScale = cameraAuthoringTranslationSpeedScale(distance, this.camera.fov);
    }
    if (planarKeys.includes(code) && !planarKeys.some(key => this.keys.has(key))) {
      const forward = this.camera.getWorldDirection(new T.Vector3());
      const up = new T.Vector3(0, 1, 0).applyQuaternion(this.camera.quaternion);
      this.basis = planarNavigationBasis(forward, up);
    }
    if (code === 'BracketLeft' || code === 'BracketRight') {
      this.rollBy(T.MathUtils.degToRad(code === 'BracketLeft' ? 1 : -1));
    }
    this.keys.add(code);
  }

  step(dt) {
    if (this.jumpTime != null) {
      this.jumpTime += dt;
      const height = Math.max(0, Math.sqrt(19.62 * this.nav.jump) * this.jumpTime - 4.905 * this.jumpTime ** 2);
      this.shiftHeight(height - this.jumpOffset);
      this.jumpOffset = height;
      if (!height && dt) this.jumpTime = null;
    }
    if (!this.keys.size && !this.velocity.lengthSq()) return false;
    const axis = (positive, negative) => Number(this.keys.has(positive)) - Number(this.keys.has(negative));
    const fine = this.keys.has('ShiftLeft') || this.keys.has('ShiftRight');
    const fly = this.nav?.mode === 'fly', walk = this.nav?.mode === 'walk';
    const speed = (fly ? this.nav.flySpeed / 5.5 : walk ? this.nav.runSpeed / 5.5 : this.translationScale ?? 1) * (fine ? 0.2 : 1);
    const input = new T.Vector2(axis('KeyD', 'KeyA'), axis('KeyW', 'KeyS'));
    if (input.lengthSq() > 1) input.normalize();
    const moving = input.lengthSq() > 0;
    this.velocity.lerp(input.multiplyScalar(5.5 * speed), 1 - Math.exp(-(moving ? 8 : 10) * dt));
    if (!moving && this.velocity.lengthSq() < 0.0001) {
      this.velocity.set(0, 0);
      this.basis = null;
      if (!movementKeys.some(key => this.keys.has(key))) this.translationScale = null;
    }
    const shift = new T.Vector3(0, walk ? 0 : axis('KeyQ', 'KeyE') * 2.4 * speed * dt, 0);
    if (walk && this.basis) this.basis = planarNavigationBasis(this.camera.getWorldDirection(new T.Vector3()));
    if (this.basis) {
      const { right, forward } = this.basis;
      shift.x = (right.x * this.velocity.x + forward.x * this.velocity.y) * dt;
      shift.z = (right.z * this.velocity.x + forward.z * this.velocity.y) * dt;
    }
    if (fly) {
      const y = shift.y;
      shift.set(this.velocity.x * dt, 0, -this.velocity.y * dt).applyQuaternion(this.camera.quaternion);
      shift.y += y;
    }
    this.camera.position.add(shift);
    this.orbitPivot.add(shift);

    const yaw = axis('ArrowLeft', 'ArrowRight'), pitch = axis('ArrowUp', 'ArrowDown');
    const roll = axis('BracketLeft', 'BracketRight');
    const angle = T.MathUtils.degToRad(48) * dt;
    if (yaw || pitch) {
      const angles = viewAngles(this.camera.quaternion);
      angles.y += yaw * angle;
      angles.x = T.MathUtils.clamp(angles.x + pitch * angle, -Math.PI/2 + 0.01, Math.PI/2 - 0.01);
      this.camera.quaternion.setFromEuler(angles);
      this.viewDepth = this.distance || this.viewDepth;
      this.orbitPivot.copy(this.target);
    }
    if (roll) this.rollBy(roll * angle);
    else this.camera.updateMatrixWorld();
    return shift.lengthSq() > 0 || Boolean(yaw || pitch || roll);
  }
}

// Use the same RUB pose and pixel tolerances as RenderCamera.matches in Swift.
export function matchesRenderCamera({camera,referenceLens:lens},{intrinsics:k,extrinsics:e}) {
  const p = camera.position, q = camera.quaternion, r = e.quaternion;
  if (Math.abs(p.x-e.position[0]) >= 1e-5 || Math.abs(p.y-e.position[1]) >= 1e-5 ||
      Math.abs(p.z-e.position[2]) >= 1e-5 ||
      Math.abs(Math.abs(q.x*r[0]+q.y*r[1]+q.z*r[2]+q.w*r[3])-1) >= 1e-6) return false;
  const fy = k.height / (2 * Math.tan(T.MathUtils.degToRad(camera.fov / 2)));
  return Math.abs(k.fy-fy) < 1e-3 && Math.abs(k.fx-(lens ? fy*lens.fx/lens.fy : fy)) < 1e-3 &&
    Math.abs(k.cx-k.width*(lens ? lens.cx/lens.width : .5)) < 1e-3 &&
    Math.abs(k.cy-k.height*(lens ? lens.cy/lens.height : .5)) < 1e-3;
}
