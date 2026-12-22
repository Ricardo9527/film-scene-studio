import {s as T} from './three.module--siJ5jIJ.js';
import {i as stepChiselWalk, x as resetCameraInput} from './camera-controls-DTBmQydB.js';
import {navigationKeys, viewAngles, ViewfinderCamera} from './film-scene-viewfinder-camera.js';
import {normalizedWheelDelta} from './film-space-navigation.js';
import {referenceHeight} from './viewport-bottom-extension.mjs';

const navigators = new WeakMap();
const shiftKey = code => code === 'ShiftLeft' || code === 'ShiftRight';
const activeKeys = rig => [...rig.keys].some(code => !shiftKey(code));
const controls = 'input, textarea, select, [contenteditable], button, a[href], [role="button"], ' +
  '[role="slider"], [role="textbox"], [role="combobox"], [role="spinbutton"], [role="treeitem"], ' +
  '[role="tab"], [role="menu"], [role^="menuitem"], [role="option"], [role="dialog"], [data-keyboard-capture], [data-stop-controls]';

export const usesViewfinderNavigation = state => navigators.get(state)?.active() ?? false;
export const holdsViewfinderNavigation = state => navigators.get(state)?.holding() ?? false;
export const ownsViewfinderKey = (state, event) => navigators.get(state)?.ownsKey(event) ?? false;

const lensAxis = new T.Vector3(0, 0, 1);

export function viewfinderRollDegrees(rotation) {
  return T.MathUtils.radToDeg(viewAngles(rotation).z);
}

export function applyViewfinderRoll(state, degrees) {
  const {rotation} = state.pose;
  const delta = T.MathUtils.degToRad(degrees - viewfinderRollDegrees(rotation));
  const rollDelta = new T.Quaternion().setFromAxisAngle(lensAxis, delta);
  const {x, y, z, w} = new T.Quaternion().copy(rotation).multiply(rollDelta).normalize();
  Object.assign(rotation, {x, y, z, w});
}

export function setViewfinderRoll(state, degrees) {
  return navigators.get(state)?.setRoll(degrees) ?? false;
}

export function syncViewfinderNavigation(state) {
  navigators.get(state)?.syncNative();
}

export function stepViewfinderNavigation(state, seconds, walkCollider) {
  navigators.get(state)?.step(seconds, walkCollider);
}

export function installViewfinderNavigation({
  canvas, state, getCamera, enabled, isGestureBlocked, isTextEntryTarget,
  pickOrbitPoint, onCursorGestureChanged, onUserCameraMove, invalidate, notify,
}) {
  const {controller, intrinsics, pose} = state;
  const rig = new ViewfinderCamera();
  const active = () => enabled() && !state.isometric.on;
  const walking = () => controller.mode === 'walk';
  const canMove = () => active() && state.enabled && !isGestureBlocked();
  const holding = () => activeKeys(rig);
  const isControl = target => isTextEntryTarget(target) || target?.closest?.(controls);
  const doc = canvas.ownerDocument, win = doc.defaultView;
  const oldTabIndex = canvas.getAttribute('tabindex');
  if (oldTabIndex === null) canvas.tabIndex = -1;
  const claimedKeys = new Set();
  const subscriptions = new AbortController();
  const {signal} = subscriptions;
  let drag = null, suppressClick = false, gestureScale = null, written = null;
  let overCanvas = canvas.matches(':hover'), nativeMagnify = null, available = false;

  function syncNative() {
    const current = canMove();
    if (!current && available) stop();
    available = current;
    const magnify = overCanvas && active();
    if (magnify === nativeMagnify) return;
    nativeMagnify = magnify;
    win.webkit?.messageHandlers?.filmSceneChisel?.postMessage({type: 'navigation', magnify});
  }

  function adopt() {
    const camera = getCamera();
    const aspect = camera.aspect;
    const width = Math.max(canvas.clientWidth, 1), height = Math.max(referenceHeight(canvas.clientHeight), 1);
    const viewportChanged = rig.camera.aspect !== aspect || rig.viewport?.width !== width || rig.viewport?.height !== height;
    if (viewportChanged) {
      rig.camera.aspect = aspect;
      rig.setViewport(width, height, true);
    }
    const external = [pose.position.x, pose.position.y, pose.position.z,
      pose.rotation.x, pose.rotation.y, pose.rotation.z, pose.rotation.w, intrinsics.fov,
      controller.orbitTarget.x, controller.orbitTarget.y, controller.orbitTarget.z];
    const alreadyWritten = written?.every((value, index) => value === external[index]);
    // setViewport keeps the focal length. Reapply the live vertical FOV when the gate changes.
    if (viewportChanged || !alreadyWritten) rig.setFov(intrinsics.fov);
    if (alreadyWritten) return;
    const position = external.slice(0, 3), quaternion = external.slice(3, 7);
    const target = controller.orbitTarget;
    const depth = target.clone().sub(pose.position).dot(new T.Vector3(0, 0, -1)
      .applyQuaternion(new T.Quaternion().fromArray(quaternion)));
    rig.restorePose({position, quaternion, viewDepth: depth, orbitPivot: target.toArray()});
    written = external;
  }

  function syncMode() {
    const {flySpeed, walkSpeed, walkJumpHeight} = state.settings;
    const mode = walking() ? 'walk' : 'fly';
    if (rig.nav?.mode !== mode) {
      rig.navigate({mode, flySpeed, runSpeed: walkSpeed, jump: walkJumpHeight, eye: rig.camera.position.y});
    }
    Object.assign(rig.nav, {flySpeed, runSpeed: walkSpeed, jump: walkJumpHeight});
  }

  function publish() {
    const {camera, orbitPivot, target} = rig;
    const {position, quaternion, fov} = camera;
    const lensChanged = intrinsics.fov !== fov;
    const rollChanged = Math.abs(viewfinderRollDegrees(pose.rotation) - viewfinderRollDegrees(quaternion)) > 1e-6;
    Object.assign(pose.position, {x: position.x, y: position.y, z: position.z});
    Object.assign(pose.rotation, {x: quaternion.x, y: quaternion.y, z: quaternion.z, w: quaternion.w});
    intrinsics.fov = fov;
    if (walking()) intrinsics.walkFov = fov;
    else intrinsics.flyFov = fov;
    controller.orbitTarget.copy(target);
    controller.orbitPivot.copy(orbitPivot);
    controller.lastFlyPosition.copy(position);
    written = [...position.toArray(), ...quaternion.toArray(), fov, ...target.toArray()];
    motion()?.change();
    if (lensChanged || rollChanged) notify();
    if (rollChanged) win.filmSceneShell?.refreshReadout();
    invalidate();
  }

  const motion = () => win.filmSceneShell?.cameraMotion;
  function finishMotion() {
    if (!drag && !holding() && !rig.velocity.lengthSq()) motion()?.finish();
  }

  function takeControl() {
    motion()?.begin();
    // Interrupt a recall from the picture already on screen.
    adopt();
    syncMode();
    state.modeAnimation = null;
    controller.orbitPivotSticky = false;
    controller.dollyOutActive = false;
    if (!walking()) controller.moveVelocity.set(0, 0, 0);
    controller.lookVelocity.set(0, 0);
    state.zoom.pendingWheelZoom = 0;
    onUserCameraMove?.();
  }

  function setRoll(degrees) {
    if (!canMove()) return false;
    takeControl();
    applyViewfinderRoll(state, degrees);
    notify();
    win.filmSceneShell?.refreshReadout();
    invalidate();
    return true;
  }

  function endDrag() {
    if (!drag) return;
    const {id, mode, moved, captured} = drag;
    drag = null;
    if (captured && canvas.hasPointerCapture(id)) canvas.releasePointerCapture(id);
    if (moved) onCursorGestureChanged?.('none');
    finishMotion();
    if (mode === 'orbit') {
      state.input.orbiting = false;
      notify();
    }
  }

  function stop() {
    endDrag();
    rig.stop();
    finishMotion();
    if (walking()) {
      controller.moveVelocity.set(0, 0, 0);
      state.intent.axis.set(0, 0, 0);
      state.input.jump = false;
    }
    claimedKeys.clear();
    gestureScale = null;
    written = null;
  }

  function park() {
    stop();
    state.modeAnimation = null;
    state.isometric.turn = null;
    state.isometric.snapDrag = null;
    controller.moveVelocity.set(0, 0, 0);
    controller.lookVelocity.set(0, 0);
    controller.dollyOutActive = false;
    state.zoom.pendingWheelZoom = 0;
    resetCameraInput(state.input);
    state.intent.axis.set(0, 0, 0);
    state.intent.sprint = false;
  }

  function release(code) {
    if (code == null) stop();
    else if (rig.keys.delete(code)) { invalidate(); finishMotion(); }
  }

  function ownsKey(event) {
    return canMove() && !event.defaultPrevented && !event.isComposing &&
      (navigationKeys.has(event.code) || event.code === 'Space' && walking()) && !event.metaKey && !event.ctrlKey && !event.altKey &&
      !isControl(event.target) && !isControl(doc.activeElement);
  }

  function keyDown(event) {
    if (!ownsKey(event)) return;
    event.preventDefault();
    // Chisel's editor shortcuts share this event stream. An editing gesture
    // and any focused control get their original behavior through ownsKey.
    event.stopPropagation();
    if (event.repeat || rig.keys.has(event.code)) return;
    claimedKeys.add(event.code);
    if (shiftKey(event.code)) { adopt(); syncMode(); }
    else takeControl();
    if (event.code === 'Space') state.input.jump = true;
    else rig.keyDown(event.code, false);
    if (event.code.startsWith('Bracket')) publish();
    invalidate();
  }

  function keyUp(event) {
    if (!claimedKeys.delete(event.code)) return;
    event.preventDefault();
    event.stopPropagation();
    release(event.code);
  }

  function pointerDown(event) {
    if (!drag) suppressClick = false;
    if (!canMove() || drag || event.pointerType === 'touch' ||
        ![0, 1, 2].includes(event.button) || event.metaKey || event.ctrlKey) return;
    const primary = event.button === 0 && !event.altKey;
    if (primary && event.shiftKey && !holding()) return;
    const mode = event.button === 2 ? 'pan' : primary && !walking() ? 'orbit' : 'look';
    canvas.focus({preventScroll: true});
    drag = {id: event.pointerId, mode, startX: event.clientX, startY: event.clientY,
      x: event.clientX, y: event.clientY, moved: false,
      pivot: mode === 'orbit' ? pickOrbitPoint(event.clientX, event.clientY) : null};
  }

  function pointerMove(event) {
    if (drag?.id !== event.pointerId) return;
    if (!canMove()) { endDrag(); return; }
    if (!drag.moved) {
      if (Math.hypot(event.clientX - drag.startX, event.clientY - drag.startY) <= 4) return;
      takeControl();
      drag.moved = true;
      suppressClick = true;
      if (drag.pivot) rig.setOrbitPivot(drag.pivot);
      if (drag.mode === 'orbit') {
        state.input.orbiting = true;
        notify();
      }
      onCursorGestureChanged?.('camera-' + drag.mode);
      if (!canvas.hasPointerCapture(event.pointerId)) {
        try {
          canvas.setPointerCapture(event.pointerId);
          drag.captured = true;
        } catch { /* Synthetic or ended pointer. */ }
      }
    }
    const dx = event.clientX - drag.x, dy = event.clientY - drag.y;
    drag.x = event.clientX;
    drag.y = event.clientY;
    if (drag.mode === 'pan') rig.pan(dx, dy, Math.max(rig.viewport.height * intrinsics.frameShare, 1));
    else {
      const signX = controller.flyLookXInverted ? -1 : 1;
      const signY = controller.flyLookYInverted ? -1 : 1;
      if (drag.mode === 'look') rig.look(dx * signX, dy * signY);
      else {
        const sign = controller.lookInverted ? -1 : 1;
        rig.orbit(dx * sign, dy * sign);
      }
    }
    event.preventDefault();
    publish();
  }

  function wheel(delta, dolly) {
    if (!canMove() || !Number.isFinite(delta) || delta === 0) return;
    takeControl();
    rig.wheel(delta, dolly);
    publish();
    finishMotion();
  }

  function magnify(delta) {
    if (!active()) return false;
    const scale = 1 + delta;
    if (scale > 0) wheel(-Math.log(scale) / 0.015, true);
    return true;
  }

  function onWheel(event) {
    if (!active() || event.metaKey) return;
    event.preventDefault();
    wheel(normalizedWheelDelta(event.deltaY, event.deltaMode, canvas.clientHeight), event.ctrlKey);
  }

  function stepWalk(seconds, collider) {
    const axis = (positive, negative) => Number(rig.keys.has(positive)) - Number(rig.keys.has(negative));
    const fine = rig.keys.has('ShiftLeft') || rig.keys.has('ShiftRight');
    const settings = fine ? {...state.settings, walkSpeed: state.settings.walkSpeed * .2} : state.settings;
    const angle = T.MathUtils.degToRad(48) * seconds;
    const yaw = axis('ArrowLeft', 'ArrowRight') * angle;
    const pitch = axis('ArrowUp', 'ArrowDown') * angle;
    const roll = axis('BracketLeft', 'BracketRight') * angle;
    state.intent.axis.set(axis('KeyD', 'KeyA'), 0, axis('KeyW', 'KeyS'));
    state.intent.sprint = false;
    const position = pose.position;
    const x = position.x, y = position.y, z = position.z;
    stepChiselWalk(position, pose.rotation, controller, state.input, state.intent, settings, seconds, -yaw, -pitch, collider);
    if (roll) {
      adopt();
      rig.rollBy(roll);
      publish();
    }
    if (!roll && (position.x !== x || position.y !== y || position.z !== z || yaw || pitch)) motion()?.change();
    if (position.x !== x || position.y !== y || position.z !== z || yaw || pitch ||
        holding() || controller.moveVelocity.lengthSq() || controller.isJumping) invalidate();
  }

  function step(seconds, walkCollider) {
    if (!canMove()) { stop(); return; }
    if (walking()) {
      stepWalk(seconds, walkCollider);
      return;
    }
    if (!holding() && !rig.velocity.lengthSq()) return;
    adopt();
    syncMode();
    if (rig.step(seconds)) publish();
    if (holding() || rig.velocity.lengthSq()) invalidate();
    else finishMotion();
  }

  // Preserve the original editor's click/selection and placement listeners.
  // Camera gestures capture only after the same four-pixel click slop.
  canvas.addEventListener('pointerdown', pointerDown, {signal});
  canvas.addEventListener('pointerenter', () => { overCanvas = true; syncNative(); }, {signal});
  canvas.addEventListener('pointerleave', () => { overCanvas = false; syncNative(); }, {signal});
  win.addEventListener('pointermove', pointerMove, {signal});
  for (const type of ['pointerup', 'pointercancel', 'lostpointercapture']) {
    win.addEventListener(type, event => { if (drag?.id === event.pointerId) endDrag(); }, {capture: true, signal});
  }
  canvas.addEventListener('click', event => {
    if (!suppressClick) return;
    suppressClick = false;
    event.preventDefault();
    event.stopImmediatePropagation();
  }, {capture: true, signal});
  canvas.addEventListener('wheel', onWheel, {passive: false, signal});
  canvas.addEventListener('gesturestart', event => {
    if (!active()) return;
    event.preventDefault();
    gestureScale = 1;
  }, {passive: false, signal});
  canvas.addEventListener('gesturechange', event => {
    if (gestureScale == null || !active()) return;
    event.preventDefault();
    if (!(event.scale > 0)) return;
    magnify(event.scale / gestureScale - 1);
    gestureScale = event.scale;
  }, {passive: false, signal});
  canvas.addEventListener('gestureend', () => { gestureScale = null; }, {signal});
  win.addEventListener('keydown', keyDown, {capture: true, signal});
  win.addEventListener('keyup', keyUp, {capture: true, signal});
  win.addEventListener('blur', stop, {signal});
  doc.addEventListener('focusin', event => { if (isControl(event.target)) stop(); }, {signal});
  doc.addEventListener('visibilitychange', () => { if (doc.hidden) stop(); }, {signal});

  const navigation = {active, holding, ownsKey, setRoll, step, syncNative};
  const bridge = {
    active, magnify, release, stop, park,
    pick(clientX,clientY) {
      let surface;
      const point = pickOrbitPoint(clientX,clientY,hit => { surface = hit; });
      if (!point) return null;
      const object = surface?.object;
      const data = object?.userData;
      const slot = surface?.instanceId;
      const id = data?.batchSlotCopies?.[slot] ?? data?.batchSlotOwners?.[slot] ?? data?.batchMemberIds?.[slot];
      return {point:[point.x,point.y,point.z],id,object};
    },
    snapshot() {
      const camera = getCamera();
      return {position: camera.position.toArray(), quaternion: camera.quaternion.toArray(),
        fov: intrinsics.fov, projection: camera.isOrthographicCamera ? 'orthographic' : 'perspective',
        mode: walking() ? 'walk' : 'fly', animating: Boolean(state.modeAnimation)};
    },
  };
  navigators.set(state, navigation);
  win.filmSceneChiselNavigation = bridge;
  syncNative();
  return () => {
    overCanvas = false;
    syncNative();
    stop();
    subscriptions.abort();
    if (oldTabIndex === null) canvas.removeAttribute('tabindex');
    if (navigators.get(state) === navigation) navigators.delete(state);
    if (win.filmSceneChiselNavigation === bridge) delete win.filmSceneChiselNavigation;
  };
}
