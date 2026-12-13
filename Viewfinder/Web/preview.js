import * as T from './vendor/three.module.js';
import { makeGalleryPreview } from './gallery-preview.js';
import { duration as selectionDuration } from './show-all.js';

const DEFAULT_POSE = {
  position: [5.7, 2.55, 9.5],
  target: [-0.2, 1.6, -1.4],
  roll: 0,
  focal: 35,
};

const entryAngles = new T.Vector2(T.MathUtils.degToRad(0.9), T.MathUtils.degToRad(0.3));
const entryDuration = 2500;
const dragDuration = 800;
const dragThreshold = 3;
const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)');
const MAX_YAW = T.MathUtils.degToRad(6);
const MAX_PITCH = T.MathUtils.degToRad(3);

const canvas = document.querySelector('canvas');
let failed = false;
function showCover(error) {
  failed = true;
  window.webkit?.messageHandlers.homePreview?.postMessage({error: String(error)});
}
canvas.addEventListener('webglcontextlost', () => showCover('WebGL context lost'));
window.addEventListener('error', event => showCover(event.message));
window.addEventListener('unhandledrejection', event => showCover(event.reason));

const renderer = new T.WebGLRenderer({ canvas, antialias: false, powerPreference: 'high-performance' });
const camera = new T.PerspectiveCamera(40, 16 / 9, 0.035, 220);

function applyLens(focalMm) {
  const aspect = Math.max(0.1, camera.aspect || 16 / 9);
  const gateHeight = Math.min(24, 36 / aspect);
  camera.fov = T.MathUtils.radToDeg(2 * Math.atan(gateHeight / (2 * focalMm)));
  camera.updateProjectionMatrix();
}

function normalizePose(pose) {
  const validPos = Array.isArray(pose?.position) && pose.position.length === 3 && pose.position.every(Number.isFinite);
  const validTarget = Array.isArray(pose?.target) && pose.target.length === 3 && pose.target.every(Number.isFinite);
  return {
    position: validPos ? pose.position : DEFAULT_POSE.position,
    target: validTarget ? pose.target : DEFAULT_POSE.target,
    roll: Number.isFinite(pose?.roll) ? pose.roll : DEFAULT_POSE.roll,
    focal: Number.isFinite(pose?.focal) && pose.focal > 0 ? pose.focal : DEFAULT_POSE.focal,
  };
}

const currentPos = new T.Vector3(...DEFAULT_POSE.position);
const currentTarget = new T.Vector3(...DEFAULT_POSE.target);
let currentRoll = DEFAULT_POSE.roll;
let currentFocal = DEFAULT_POSE.focal;

const goalPos = currentPos.clone();
const goalTarget = currentTarget.clone();
let goalRoll = currentRoll;
let goalFocal = currentFocal;

// Hover and drag share one angular offset around the unmodified preview pose.
const angles = new T.Vector2();
const targetAngles = new T.Vector2();
const increments = [];
let entryPlayed = false;
let inside = false;
let drag = null;
let lastGestureWasDrag = false;

let frameID = 0;
let lastTime = null;
let readySent = false;

function draw() {
  const offset = currentPos.clone().sub(currentTarget);
  const spherical = new T.Spherical().setFromVector3(offset);
  spherical.theta += angles.x;
  spherical.phi -= angles.y;
  spherical.makeSafe();

  const finalPos = currentTarget.clone().add(new T.Vector3().setFromSpherical(spherical));
  camera.position.copy(finalPos);
  camera.lookAt(currentTarget);
  camera.rotateZ(currentRoll);
  if (!content.intrinsics) applyLens(currentFocal);
  camera.updateMatrixWorld();

  renderer.render(content.scene, camera);

  if (!readySent && (!content.isDrawable || content.isDrawable())) {
    readySent = true;
    window.webkit?.messageHandlers.homePreview?.postMessage({ ready: true });
  }
}

function tick(now) {
  frameID = 0;
  const dt = lastTime === null ? 0.016 : Math.min(0.05, (now - lastTime) / 1000);
  lastTime = now;

  const poseAlpha = 1 - Math.exp(-6.5 * dt);

  currentPos.lerp(goalPos, poseAlpha);
  currentTarget.lerp(goalTarget, poseAlpha);
  currentRoll = T.MathUtils.lerp(currentRoll, goalRoll, poseAlpha);
  currentFocal = T.MathUtils.lerp(currentFocal, goalFocal, poseAlpha);

  // Spread each target change over time. Overlapping steps blend continuously,
  // including reversals, and end exactly at the bounded target.
  angles.copy(targetAngles);
  for (let i = increments.length - 1; i >= 0; i--) {
    const {start, duration, delta} = increments[i];
    if (now >= start + duration) increments.splice(i, 1);
    else angles.addScaledVector(delta, T.MathUtils.smoothstep(now - start, 0, duration) - 1);
  }

  draw();

  const poseSettled =
    currentPos.distanceToSquared(goalPos) < 1e-6 &&
    currentTarget.distanceToSquared(goalTarget) < 1e-6 &&
    Math.abs(currentRoll - goalRoll) < 1e-4 &&
    Math.abs(currentFocal - goalFocal) < 1e-3;
  if (!poseSettled || increments.length) {
    schedule();
  } else {
    currentPos.copy(goalPos);
    currentTarget.copy(goalTarget);
    currentRoll = goalRoll;
    currentFocal = goalFocal;
    lastTime = null;
  }
}

function schedule() {
  if (content && !failed && !frameID) frameID = requestAnimationFrame(tick);
}

function setPose(pose, instant = false) {
  const next = normalizePose(pose);

  goalPos.set(...next.position);
  goalTarget.set(...next.target);
  goalRoll = next.roll;
  goalFocal = next.focal;

  if (instant) {
    currentPos.copy(goalPos);
    currentTarget.copy(goalTarget);
    currentRoll = goalRoll;
    currentFocal = goalFocal;
  }
  schedule();
}

function glideTo(yaw, pitch, duration) {
  const x = T.MathUtils.clamp(yaw, -MAX_YAW, MAX_YAW);
  const y = T.MathUtils.clamp(pitch, -MAX_PITCH, MAX_PITCH);
  if (x === targetAngles.x && y === targetAngles.y) return;
  if (!reducedMotion.matches) {
    const delta = new T.Vector2(x, y).sub(targetAngles);
    increments.push({start: performance.now(), duration, delta});
  }
  targetAngles.set(x, y);
  schedule();
}

function stopAtCurrentView() {
  increments.length = 0;
  targetAngles.copy(angles);
}

function setInside(value) {
  if (inside === value) return;
  inside = value;
  if (!inside || entryPlayed || drag) return;
  entryPlayed = true;
  if (!reducedMotion.matches) glideTo(entryAngles.x, entryAngles.y, entryDuration);
}

function beginDrag(event) {
  if (event.button !== 0 || drag) return;
  lastGestureWasDrag = false;
  drag = {id: event.pointerId, x: event.clientX, y: event.clientY, moved: false};
  canvas.setPointerCapture(event.pointerId);
}

function movePointer(event) {
  if (!drag || event.pointerId !== drag.id) return;
  if (!(event.buttons & 1)) return endDrag(event);
  let dx = event.clientX - drag.x, dy = event.clientY - drag.y;
  if (!drag.moved) {
    const distance = Math.hypot(dx, dy);
    if (distance <= dragThreshold) return;
    drag.moved = true;
    entryPlayed = true;
    // A fresh gesture starts at the displayed frame, even during a cue or coast.
    stopAtCurrentView();
    dx *= 1 - dragThreshold / distance;
    dy *= 1 - dragThreshold / distance;
  }
  // Consume even the excess travel at the boundary so reversing always responds.
  drag.x = event.clientX;
  drag.y = event.clientY;
  glideTo(targetAngles.x - dx * MAX_YAW / (canvas.clientWidth * 0.15),
          targetAngles.y + dy * MAX_PITCH / (canvas.clientHeight * 0.15), dragDuration);
}

function endDrag(event) {
  if (!drag || drag.id !== event.pointerId) return;
  lastGestureWasDrag = drag.moved;
  drag = null;
  if (canvas.hasPointerCapture(event.pointerId)) canvas.releasePointerCapture(event.pointerId);
}

function fitCoverProjection(lens, width, height) {
  // Match SwiftUI's centred scaledToFill crop in source-photo pixel coordinates.
  const scale = Math.max(width / lens.width, height / lens.height);
  const cropW = width / scale, cropH = height / scale;
  const pixelAspect = lens.fy / lens.fx;
  camera.fov = T.MathUtils.radToDeg(2 * Math.atan(lens.height / (2 * lens.fy)));
  camera.setViewOffset(lens.width * pixelAspect, lens.height,
    (lens.width - lens.cx - cropW / 2) * pixelAspect, lens.height - lens.cy - cropH / 2,
    cropW * pixelAspect, cropH);
}

function resize() {
  const width = Math.max(1, window.innerWidth);
  const height = Math.max(1, window.innerHeight);
  camera.aspect = width / height;
  renderer.setPixelRatio(window.devicePixelRatio || 1);
  renderer.setSize(width, height, false);
  if (content.intrinsics) fitCoverProjection(content.intrinsics, width, height);
  draw();
}

let content;
const query = new URLSearchParams(location.search);
try {
  if (query.has('splat')) {
    const {loadSplatScene} = await import('./splat-scene.js');
    content = await loadSplatScene(renderer, query.has('references'), schedule);
    camera.near = content.near;
    camera.far = content.far;
    setPose(content.pose, true);
  } else {
    content = makeGalleryPreview(renderer);
  }
  window.homePreview = {
    setInside,
    setPose(pose, instant, selectionChanged) {
      if (content.pose) return;
      if (selectionChanged) {
        if (drag) endDrag({pointerId: drag.id});
        stopAtCurrentView();
        entryPlayed = false;
        glideTo(0, 0, selectionDuration);
      }
      setPose(pose, instant);
    },
    setMode(mode) {
      content.setMode?.(mode);
      schedule();
    },
  };
  window.addEventListener('resize', resize);
  canvas.addEventListener('pointerdown', beginDrag);
  canvas.addEventListener('pointermove', movePointer);
  canvas.addEventListener('pointerup', endDrag);
  canvas.addEventListener('pointercancel', endDrag);
  canvas.addEventListener('lostpointercapture', endDrag);
  // AppKit tracks the entire hero, including controls outside the DOM.
  if (!query.has('nativeBoundary')) {
    document.documentElement.addEventListener('pointerenter', () => setInside(true));
    document.documentElement.addEventListener('pointerleave', () => setInside(false));
  }
  window.addEventListener('blur', () => {
    if (drag) endDrag({pointerId: drag.id});
  });
  reducedMotion.addEventListener('change', () => {
    if (reducedMotion.matches) stopAtCurrentView();
  });
  canvas.addEventListener('dblclick', () => {
    if (lastGestureWasDrag) return;
    window.webkit?.messageHandlers.homePreview?.postMessage({action: 'open'});
  });
  resize();
} catch (error) {
  showCover(error);
}
