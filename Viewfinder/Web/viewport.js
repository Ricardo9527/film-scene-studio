import {SceneHandles} from './scene-handles.js';
import {VideoHelpers} from './video-helpers.js';
import {sequence,importFBX,pathMapping} from './video-path.js';
import { splatSwitch } from './splat-switch.js';
import { coveragePanel } from './coverage-panel.js';
import * as T from './vendor/three.module.js';
import { ViewfinderCamera, navigationKeys, averageFov, matchesRenderCamera } from './camera.js';
import { visibleBounds, overviewPose, startOverview, startRecall, duration as cameraMoveDuration, lensProfile, setProfile } from './show-all.js';
import { FrameGizmo } from './frame-gizmo.js';
import { SplatRegionGizmo } from './splat-region-gizmo.js';
import { fitSplatRegion } from './splat-region.js';
import { makeGallery } from './gallery.js';
import { normalizedWheelDelta } from './film-space-navigation.js';
import {studio} from './studio-theme.js';

export async function start() {
  const canvas = document.querySelector('canvas');
  const frame = document.querySelector('#frame');
  const gate = document.querySelector('#gate');
  let auto = false, gateRect, touch = false;
  const sceneName = new URLSearchParams(location.search).get('scene');
  const renderer = new T.WebGLRenderer({canvas, antialias: false, powerPreference: 'high-performance'});
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = T.PCFShadowMap;
  renderer.shadowMap.autoUpdate = false; // All gallery lights and geometry are static.
  renderer.shadowMap.needsUpdate = true;
  renderer.toneMapping = T.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.05;
  let references = null, selectedFrame = 0, lensFrame = 0, hidden = new Set();
  const isEmpty = sceneName === 'empty';
  if (sceneName === 'references') {
    const {loadReferenceScene} = await import('./reference-scene.js');
    references = await loadReferenceScene('./references');
  }
  let scene, splat;
  let redrawSplat = () => {};
  if (sceneName === 'splat') {
    const {loadSplatScene} = await import('./splat-scene.js');
    splat = await loadSplatScene(renderer, false, () => redrawSplat());
  }
  if (isEmpty) {
    const {makeStartScene} = await import('./start-scene.js');
    scene = makeStartScene();
    document.body.classList.add('start');
    canvas.setAttribute('aria-label', '空场景取景框');
  } else {
    scene = references?.scene ?? splat?.scene ?? makeGallery();
  }
  const ray = new T.Raycaster();
  const ground = new T.Plane(new T.Vector3(0, 1, 0), 0);
  const rig = new ViewfinderCamera(() => {
    if (references || splat || isEmpty) return rig.distance;
    ray.near = rig.camera.near;
    ray.far = rig.camera.far;
    ray.setFromCamera(new T.Vector2(0, 0), rig.camera);
    return ray.intersectObjects(scene.children, false)[0]?.distance;
  });

  function resetSplatCamera() {
    rig.restorePose(splat.pose);
    rig.camera.near = splat.near;
    rig.camera.far = splat.far;
    rig.setLens(splat.pose.focal);
  }
  if (splat) resetSplatCamera();
  if (references) {
    const first = references.frames[0];


    canvas.setAttribute('aria-label', '参考帧取景框');
    rig.camera.far = Math.max(rig.camera.far, ...references.frames.map(f =>
      Math.hypot(...f.camera.extrinsics.position) + Math.hypot(...f.bounds.slice(0, 3)) + f.bounds[3])) * 2;
    rig.recallFrame(first);
  }

  function resetStartCamera() {
    rig.restorePose({position:[5,3.4,8], target:[0,0,-1.5]});
    rig.setLens(28);
  }
  if (isEmpty) resetStartCamera();

  let editPending = false, saveTimer;
  function savePose() {
    clearTimeout(saveTimer);
    if (editPending && !isEmpty && window.viewfinder) {
      window.webkit?.messageHandlers.viewport?.postMessage({pose: window.viewfinder.getState()});
    }
    editPending = false;
  }
  function markEdited() {
    editPending = true;
    clearTimeout(saveTimer);
    saveTimer = setTimeout(savePose, 250);
  }

  let motion = null;
  let renderTargets = [], renderID = null;
  // Draw saved camera frustums separately so they never enter snapshots or picking.
  const markers = new T.Scene();
  const markerMaterial = new T.LineBasicMaterial({color:studio.outline,depthTest:false,depthWrite:false,toneMapped:false});
  let video = null, preview = null, videoMode=false, treeOpen=false;
  let hoveredPhoto=-1, treeHover=null, nextTreeHover=null;
  function applyTreeHover() {
    if (!nextTreeHover) return;
    const target = nextTreeHover;
    nextTreeHover = null;
    if (treeHover?.photo !== target.photo && references) {
      references.hovered = target.photo;
      references.highlight(gizmo.ids);
    }
    if (treeHover?.video !== target.video) helpers.highlightByID(target.video);
    treeHover = target;
  }
  const photoHover = index => {
    if (index === hoveredPhoto) return;
    hoveredPhoto = index;
    window.webkit?.messageHandlers.viewport?.postMessage({scenePhotoHover:index});
  };
  const reportVideo = data => window.webkit?.messageHandlers.viewport?.postMessage({video:data});
  const helpers = new VideoHelpers(canvas,rig.camera,draw,schedule,reportVideo);
  const tool = helpers.gizmo;
  function setVideo(path,width,height,others=[],enabled=!!path,showTree=false) {
    releaseVideo();
    videoMode=enabled;
    treeOpen=showTree;
    video=helpers.set(path?[path,...others]:others,path?.id,width,height);
    draw();
  }
  function takeControl() {
    if(preview?.follow)releaseVideo();
  }
  function releaseVideo(restore=false) {
    if(!preview)return;
    if(restore){rig.recallFrame(preview.saved);auto=preview.saved.auto;}
    preview=null;
    reportVideo({stopped:true});
    schedule();
  }
  function videoFrame(index,playing,fps,take=null,follow=true) {
    if(!take && (!video || (!video.keys.length && !video.baked)))return;
    const saved=preview?.saved??{camera:window.viewfinder.renderCamera(1280,Math.round(1280/rig.camera.aspect)),focusDistance:rig.distance,auto};

    stop();
    const count=take?.length??video.count, intervals=take?count:video.intervals;
    const progress=index===null && preview ? preview.progress : (index??0)/intervals;
    preview={progress,playing,fps,take,follow,count,intervals,saved,time:performance.now(),index:-1};
    advanceVideo(preview.time);
    draw();schedule();
  }
  function advanceVideo(now) {
    const p=preview;
    if(!p)return;
    if(p.playing && now>p.time)p.progress=(p.progress+(now-p.time)*p.fps/(1000*p.count))%1;
    p.time=now;
    const i=Math.min(p.count-1,Math.floor(p.progress*p.intervals+1e-9));
    if(p.follow){
      auto=false;
      rig.recallFrame({camera:p.take?p.take[i]:video.camera(p.progress),focusDistance:p.saved.focusDistance});
    }
    reportVideoFrame(p,i);
  }
  function reportVideoFrame(p,i) {
    const g=rig.gate;
    if(i!==p.index || p.gate!==g) {
      p.index=i;p.gate=g;
      reportVideo({index:i,playing:p.playing,...(p.follow && p.take && g?{gate:[g.x,g.y,g.width,g.height]}:{})});
    }
  }
  function syncMarkers(items) {
    for (const line of markers.children) line.geometry.dispose();
    markers.clear();
    for (const {camera:{intrinsics:k,extrinsics:e}} of items) {
      const points = [];
      const corners = [[0,0],[k.width,0],[k.width,k.height],[0,k.height]].map(([x,y]) =>
        new T.Vector3((x-k.cx)/k.fx,(k.cy-y)/k.fy,-1));
      for (let i=0;i<4;i++) points.push(new T.Vector3(),corners[i],corners[i],corners[(i+1)%4]);
      const line = new T.LineSegments(new T.BufferGeometry().setFromPoints(points),markerMaterial);
      line.position.fromArray(e.position);
      line.quaternion.fromArray(e.quaternion);
      markers.add(line);
    }
  }
  function drawMarkers() {
    if (!markers.children.length) return;
    const camera = rig.camera;
    for (const line of markers.children) {
      const depth = -line.position.clone().applyMatrix4(camera.matrixWorldInverse).z;
      line.visible = depth > camera.near * 2;
      line.scale.setScalar(42 * depth / (canvas.clientHeight * camera.projectionMatrix.elements[5]));
    }
    const clear = renderer.autoClear;
    renderer.autoClear = false;
    try { renderer.render(markers,camera); } finally { renderer.autoClear = clear; }
  }
  const pending = () => renderTargets.find(item => item.id === renderID);
  function atCamera({extrinsics:e,intrinsics:k}) {
    const q = rig.camera.quaternion;
    const dot = q.x*e.quaternion[0]+q.y*e.quaternion[1]+q.z*e.quaternion[2]+q.w*e.quaternion[3];
    return Math.abs(1-Math.abs(dot)) < 1e-10 &&
      Math.hypot(rig.camera.position.x-e.position[0],rig.camera.position.y-e.position[1],
        rig.camera.position.z-e.position[2]) < 1e-7 &&
      Math.abs(rig.camera.fov-T.MathUtils.radToDeg(2*Math.atan2(k.height/2,k.fy))) < 1e-6;
  }
  function updateRenderGate() {
    const item = pending();
    const viewing = item && (motion?.renderView || (!motion && atCamera(item.camera)));
    if (!viewing) renderID = null;
    gate.classList.toggle('render-view',Boolean(viewing && item.running));
  }
  // The monitor stays clean: its only label is the red "机位 · 生成中" hint while
  // the viewer sits on a staged camera that is being generated.
  const osd = { el: gate.querySelector('.osd.generating'), key: null };
  function updateMonitor() {
    const item = pending();
    const key = Boolean(item?.running);
    if (key === osd.key) return;
    osd.key = key;
    osd.el.hidden = !key;
  }
  function recallRender(id) {
    releaseVideo();
    const item = renderTargets.find(t => t.id === id);
    if (!item) return;
    rig.jumpTime = null;
    stop();
    auto = false;
    selectedFrame = lensFrame = -1;
    gizmo?.select(-1);
    helpers.select(null);
    renderID = id;
    const distance = Math.max(rig.distance,rig.camera.near*2);
    motion = startRecall(rig,{camera:item.camera,focusDistance:distance},performance.now());
    motion.renderView = true;
    markEdited();
    draw();
    schedule();
    canvas.focus({preventScroll:true});
  }
  let drag = null, frameID = 0, lastTime = null, lastMetrics;
  function pickOrbitPoint(event) {
    const rect = canvas.getBoundingClientRect();
    const ndc = new T.Vector2(2 * (event.clientX - rect.left) / rect.width - 1,
      1 - 2 * (event.clientY - rect.top) / rect.height);
    ray.setFromCamera(ndc, rig.camera);
    const cosine = ray.ray.direction.dot(rig.camera.getWorldDirection(new T.Vector3()));
    ray.near = rig.camera.near / cosine;
    ray.far = rig.camera.far / cosine;
    const hit = references ? references.pick(renderer, rig.camera, ray, ndc)
      : isEmpty ? null : ray.intersectObjects(scene.children, true)[0]?.point;
    if (hit) return hit;
    const distance = ray.ray.distanceToPlane(ground);
    return ray.ray.at(distance !== null && distance > ray.near ? distance : 3, new T.Vector3());
  }

  const inputFov = () => averageFov((references?.frames ?? []).filter((_, i) => !hidden.has(i)));
  const marker = document.querySelector('#pivot');
  function applyPoses(changes) {
    references.apply(changes);
    const extent = Math.max(...changes.map(({index,position}) => {
      const bounds = references.frames[index].bounds;
      return Math.hypot(...position) + Math.hypot(...bounds.slice(0,3)) + bounds[3];
    }));
    if (2*extent > rig.camera.far) {
      rig.camera.far = 2*extent;
      rig.setLens(rig.focal);
    }
  }
  const updateCoverage = references && coveragePanel(references.assets,rig.camera);
  const splatRegion = references && new SplatRegionGizmo(canvas,rig.camera,draw,schedule,
    event => window.webkit?.messageHandlers.viewport?.postMessage(event));
  const gizmo = references && new FrameGizmo(canvas,rig.camera,references,draw,changes => {
    applyPoses(changes);
    window.webkit?.messageHandlers.viewport?.postMessage({frameEdits:changes});
  },schedule);
  const hierarchy=new SceneHandles(references,helpers,sceneEdits=>
    window.webkit?.messageHandlers.viewport?.postMessage({sceneEdits}));
  tool.sceneHandles=hierarchy;
  if (gizmo) { gizmo.sceneHandles=hierarchy; gizmo.select(0); }
  let splatRequested = false;
  let pendingRegionPreview = 0;
  function updateRegionPreview() {
    // Coalesce pointer motion without sending an edit or queuing stale samples.
    if (!splatRegion?.dragging?.point || pendingRegionPreview) return;
    const drag = splatRegion.dragging;
    pendingRegionPreview = requestAnimationFrame(() => {
      pendingRegionPreview = 0;
      if (splatRegion.dragging === drag && splatRegion.editingVisible) {
        window.webkit?.messageHandlers.viewport?.postMessage({splatRegionPreview:splatRegion.value()});
      }
    });
  }
  const switching = splatSwitch(async (id,dirty) => {
    const {loadSplatScene} = await import('./splat-scene.js');
    return loadSplatScene(renderer,false,dirty,'./session.spz?revision='+id);
  }, event => {
    if (event.splatEvent === 'failed' && !event.hasPrevious) splatRequested = false;
    if (gizmo) gizmo.setVisible(event.splatEvent === 'frames' ||
      (event.splatEvent === 'failed' && !event.hasPrevious));
    window.webkit?.messageHandlers.viewport?.postMessage(event);
  }, schedule);
  function draw() {
    applyTreeHover();
    marker.hidden = !drag || drag.pan || drag.look || !drag.moved;
    if (!marker.hidden) {
      const pivot = rig.orbitPivot.clone().project(rig.camera);
      marker.style.left = (1 + pivot.x) * 50 + '%';
      marker.style.top = (1 - pivot.y) * 50 + '%';
    }
    const g = rig.gate;
    if (g && gateRect !== g) {
      gateRect = g;
      if (preview?.follow && preview.take && preview.index >= 0) reportVideoFrame(preview,preview.index);
      Object.assign(gate.style, {width:g.width+'px', height:g.height+'px', left:g.x+'px', top:g.y+'px'});
    }
    references?.prepareView(rig.camera, canvas.height * rig.camera.projectionMatrix.elements[5] / 2);
    if(references)for(const {plane,outline} of references.assets){
      plane.visible=(!videoMode || treeOpen) && helpers.options.frustums;
      if(videoMode && !treeOpen)outline.visible=false;
    }
    splatRegion?.setAvailable(!videoMode && !preview && !splatRequested && !switching.active);
    // Hiding the 2D gate must not overwrite the user's overlay preference.
    const boxVisible = !!splatRegion && !splatRegion.layer.hidden;
    if (gate.hidden !== boxVisible) gate.hidden = boxVisible;
    if (boxVisible) updateRegionPreview();
    switching.draw(content => {
      if (references && content === scene && boxVisible) {
        references.renderRegion(renderer,rig.camera,splatRegion.group);
      } else renderer.render(content,rig.camera);
    },scene);
    const viewing=!!preview?.follow;
    if(!viewing && (!videoMode || helpers.options.frustums))drawMarkers();
    helpers.render(renderer,!viewing && !switching.active,!splatRegion?.editingVisible);
    if(gizmo){
      gizmo.setVisible(!splatRegion?.editingVisible && !helpers.branch && !viewing && !switching.active && (!videoMode || treeOpen));
      gizmo.render();
    }
    splatRegion?.render();
    updateCoverage?.();
    updateRenderGate();
    if (osd.el) updateMonitor();
    const metrics = {
      renderTargetID:renderID,
      duplicateRender:renderTargets.some(item => matchesRenderCamera(rig,item.camera)),
      hasBaseline: references?.frames.some((f,i) => !hidden.has(i) &&
        rig.camera.position.distanceToSquared(new T.Vector3().fromArray(f.camera.extrinsics.position)) > 1e-12) ?? false,
      selectedFrames: gizmo?.ids ?? [],
      gatePercent: Math.round(rig.displayedGatePercent ?? 100),
      frameIndex: selectedFrame, fov: rig.camera.fov, auto,
      focal: Number(rig.focal.toFixed(1)),
      height: Number(rig.camera.position.y.toFixed(2)),
      distance: Number(rig.distance.toFixed(2)),
    };
    const encoded = JSON.stringify(metrics);
    if (encoded !== lastMetrics) {
      window.webkit?.messageHandlers.viewport?.postMessage(metrics);
      lastMetrics = encoded;
    }
  }
  function tick(now) {
    frameID = 0;
    const dt = lastTime === null ? 0 : (now - lastTime) / 1000;
    lastTime = now;
    gizmo?.advance(now);
    splatRegion?.advance(now);
    if(tool.settling || tool.drag?.ease){
      const linked=(tool.settling??tool.drag)?.linked;
      tool.advance(now);
      if(!linked)helpers.refreshDrag();
    }
    if (preview) advanceVideo(now);
    if (motion) {
      if (!motion(now)) { motion.completed = true; motion = null; }
    } else if (!preview?.follow && !gizmo?.drag && !tool.drag && !splatRegion?.dragging) rig.step(dt);
    draw();
    if (editPending) markEdited();
    if (preview?.playing || motion || [...rig.keys].some(k => !k.startsWith('Shift')) || rig.velocity.lengthSq() || rig.jumpTime != null) schedule();
    else lastTime = null;
  }
  function schedule() {
    if (!frameID) frameID = requestAnimationFrame(tick);
  }
  function stop() {
    motion = null;
    tool.finish(false);
    gizmo?.finish(false);
    splatRegion?.finish(false);
    rig.stop();
    if (drag && canvas.hasPointerCapture(drag.id)) canvas.releasePointerCapture(drag.id);
    drag = null;
    marker.hidden = true;
    cancelAnimationFrame(frameID);
    frameID = 0;
    lastTime = null;
  }
  let scenePhotoOrder = null;
  function stepPhoto(step, fromIndex) {
    if (!references || gizmo?.drag || splatRegion?.dragging || ![-1,1].includes(step)) return;
    const count = references.frames.length;
    const order = scenePhotoOrder;
    const active = fromIndex ?? gizmo.ids.at(-1);
    const current = fromIndex == null && renderID
      ? count + renderTargets.findIndex(item => item.id === renderID)
      : active == null ? (step > 0 ? -1 : count) : (order ? order.indexOf(active) : active);
    const next = current + step;
    if (next < 0 || next >= count + renderTargets.length) return;
    if (next >= count) recallRender(renderTargets[next-count].id);
    else { recall(order ? order[next] : next); markEdited(); }
  }
  function recall(index, modifiers = {}) {
    releaseVideo();
    if (!references?.frames[index]) return;
    rig.jumpTime = null;
    stop();
    auto = false;
    renderID = null;
    lensFrame = index;
    helpers.select(null);
    const from = scenePhotoOrder?.indexOf(gizmo.ids.at(-1)) ?? -1;
    const at = scenePhotoOrder?.indexOf(index) ?? -1;
    if (modifiers.shiftKey && from >= 0 && at >= 0) {
      const range = scenePhotoOrder.slice(Math.min(from,at),Math.max(from,at)+1).filter(i => i !== index);
      gizmo.ids = [...range,index];
      references.highlight(gizmo.ids);
    } else gizmo.select(index, modifiers);
    selectedFrame = gizmo.ids.at(-1) ?? -1;
    motion = startRecall(rig,references.frames[index],performance.now());
    draw();
    schedule();
    canvas.focus({preventScroll:true});
  }
  function showAll() {
    releaseVideo();
    if (isEmpty || drag || gizmo?.drag || splatRegion?.dragging || motion?.showAll) return;
    gizmo?.completePreview();
    const bounds = visibleBounds(rig.camera,switching.active ? {splat:switching.active,scene:switching.active.scene} : {references,splat,scene});
    const pose = overviewPose(rig,bounds,auto ? rig.camera.fov : 50);
    if (!pose) return;
    motion = startOverview(rig,pose,performance.now());
    motion.showAll = true;
    markEdited();
    schedule();
    canvas.focus({preventScroll:true});
  }
  function resize() {
    if (!frame.clientWidth || !frame.clientHeight) return;
    if (isEmpty) rig.camera.aspect=frame.clientWidth/frame.clientHeight;
    rig.setViewport(frame.clientWidth,frame.clientHeight,isEmpty);
    renderer.setPixelRatio(window.devicePixelRatio);
    renderer.setSize(frame.clientWidth, frame.clientHeight, false);
    draw();
  }
  new ResizeObserver(resize).observe(frame);
  window.addEventListener('resize', resize);
  function releaseNavigation(code) {
    if (code) {
      if (rig.keys.delete(code)) schedule();
      return;
    }
    if (!rig.keys.size && !rig.velocity.lengthSq() && rig.jumpTime == null) return;
    rig.stop();
    schedule();
  }
  window.addEventListener('blur', () => {
    if (preview) releaseNavigation();
    else { stop(); savePose(); }
  });
  document.addEventListener('visibilitychange', () => { if (document.hidden) stop(); });
  canvas.addEventListener('contextmenu', event => event.preventDefault());
  canvas.addEventListener('pointerdown', event => {
    takeControl();
    if (drag || tool.drag || gizmo?.drag || splatRegion?.dragging || ![0,1,2].includes(event.button)) return;
    canvas.focus({preventScroll:true});
    motion = null;
    gizmo?.completePreview();
    tool.completePreview();
    canvas.setPointerCapture(event.pointerId);
    if (event.button === 0 && splatRegion?.begin(event)) {
      lastClick = null;
      rig.stop();
      event.preventDefault();
      return;
    }
    const repeat = lastClick && performance.now()-lastClick.time < 400 &&
      Math.hypot(event.clientX-lastClick.x,event.clientY-lastClick.y) <= 4;
    // A second press on the centre can still turn into a drag. Only decide
    // between a tap and a transform after the movement threshold is crossed.
    const centre=repeat && [tool,gizmo].some(g=>g && !g.parentMode && g.hit(g.point(event))?.mode==='free');
    if (event.button === 0 && !splatRegion?.editingVisible && (!repeat || centre) &&
        ((!event.altKey || (tool.parentMode && tool.hit(tool.point(event))?.mode==='scale')) && tool.begin(event) ||
          (!event.altKey && gizmo?.begin(event)))) {
      if(!centre)lastClick = null;
      rig.stop();
      event.preventDefault();
      return;
    }
    drag = {id: event.pointerId, pan: event.button === 2, x: event.clientX, y: event.clientY};
    drag.startX = drag.x; drag.startY = drag.y;
    drag.modifiedLook = event.button === 1 || event.altKey;
    drag.look = drag.modifiedLook || rig.nav?.mode === 'walk';
    if (!drag.pan && !drag.look) {
      drag.pivot = pickOrbitPoint(event);
    }
    event.preventDefault();
  });
  canvas.addEventListener('pointermove', event => {
    if (splatRegion?.dragging) return splatRegion.move(event);
    if (!drag && splatRegion?.editingVisible) return splatRegion.highlight(event);
    if(tool.drag)return tool.move(event);
    if(!drag && !gizmo?.drag && helpers.highlight(event)) { photoHover(-1); return; }
    if (gizmo?.drag) return gizmo.move(event);
    if (!drag) {
      if (treeOpen && references && !switching.active) photoHover(references.frameAt(gizmo.rayAt(gizmo.point(event))));
      return switching.active || tool.ids.length ? undefined : gizmo?.highlight(event);
    }
    if (drag.id !== event.pointerId) return;
    if (!drag.moved) {
      if (references && !switching.active && !drag.pan && !drag.modifiedLook &&
          Math.hypot(event.clientX-drag.startX,event.clientY-drag.startY) <= 4) return;
      if (drag.pivot) rig.setOrbitPivot(drag.pivot);
      markEdited();
      drag.moved = true;
      lastClick = null;
    }
    const dx = event.clientX - drag.x, dy = event.clientY - drag.y;
    drag.x = event.clientX; drag.y = event.clientY;
    const sign = (touch || event.pointerType === 'touch' ? rig.nav?.invertTouch : rig.nav?.invertMouse) ? -1 : 1;
    if (drag.pan) rig.pan(dx, dy, rig.gate?.height ?? frame.clientHeight);
    else if (drag.look) rig.look(dx * sign, dy * sign);
    else rig.orbit(dx * sign, dy * sign);
    schedule();
  });
  const endDrag = e => {
    if (splatRegion?.dragging?.id === e.pointerId) {
      if (e.type === 'pointerup') splatRegion.move(e);
      splatRegion.finish(e.type === 'pointerup');
      return;
    }
    const handle=tool.drag?.id===e.pointerId?tool:gizmo?.drag?.id===e.pointerId?gizmo:null;
    let tap=false;
    if(handle) {
      if(e.type==='pointerup')handle.move(e);
      tap=e.type==='pointerup' && !handle.parentMode && handle.drag.handle.mode==='free' && !handle.drag.point;
      handle.finish(e.type==='pointerup');
      if(!tap){lastClick=null;return;}
    }
    if (!tap && drag?.id !== e.pointerId) return;
    if (references && !switching.active && !splatRegion?.editingVisible && e.type === 'pointerup' && (tap || (!drag.pan && !drag.modifiedLook && !drag.moved))) {
      const hit=tap && handle===gizmo ? null : tap && !helpers.branch && helpers.active ?
        {row:helpers.active,item:helpers.active.items[tool.ids.at(-1)]} : helpers.hit(e);
      if(hit){
        const now=performance.now(), {row,item}=hit;
        const twice=!!item && lastClick?.path===row.path.id && lastClick?.key===item.index &&
          now-lastClick.time<400 && Math.hypot(e.clientX-lastClick.x,e.clientY-lastClick.y)<=4;
        renderID=null;
        selectedFrame=-1;
        gizmo.select(-1);
        helpers.select(hit,e);
        video=row.seq;
        drag=null;marker.hidden=true;
        lastClick=twice || !item?null:{path:row.path.id,key:item.index,time:now,x:e.clientX,y:e.clientY};
        if(twice)window.viewfinder.videoRecall({intrinsics:row.seq.camera(0).intrinsics,extrinsics:row.seq.keys[item.index]});
        draw();return;
      }
      const hadSceneSelection=tool.ids.length || helpers.branch;
      if(hadSceneSelection)helpers.select(null);
      const photosAvailable = !videoMode || treeOpen;
      const index = !photosAvailable ? -1 : tap && handle===gizmo ? gizmo.ids.at(-1) : references.frameAt(gizmo.rayAt(gizmo.point(e)));
      if(hadSceneSelection && index<0)window.webkit?.messageHandlers.viewport?.postMessage({clearSceneSelection:true});
      if(!photosAvailable){lastClick=null;drag=null;marker.hidden=true;draw();return;}
      const now = performance.now();
      if (index >= 0 && lastClick?.index === index && now-lastClick.time < 400 &&
          Math.hypot(e.clientX-lastClick.x,e.clientY-lastClick.y) <= 4) {
        lastClick = null;
        recall(index); markEdited();
      } else {
        renderID = null;
        if(treeOpen && index>=0 && (e.metaKey || e.ctrlKey || e.shiftKey)) {
          window.webkit?.messageHandlers.viewport?.postMessage({scenePhotoPick:{index,toggle:e.metaKey||e.ctrlKey,range:e.shiftKey}});
        } else {
          gizmo.select(index,e);
        }
        selectedFrame = gizmo.ids.at(-1) ?? -1;
        lastClick = index < 0 ? null : {index,time:now,x:e.clientX,y:e.clientY};
        draw();
      }
    }
    drag = null;
    marker.hidden = true;
  };
  let lastClick;
  canvas.addEventListener('pointerleave', () => {
    if (splatRegion?.editingVisible) {
      if (!splatRegion.dragging) splatRegion.highlight(null);
      return;
    }
    photoHover(-1); if(!tool.drag)helpers.highlight(null); if (!gizmo?.drag) gizmo?.highlight(null);
  });
  canvas.addEventListener('lostpointercapture', endDrag);
  canvas.addEventListener('pointerup', endDrag);
  canvas.addEventListener('pointercancel', endDrag);
  canvas.addEventListener('wheel', event => {
    takeControl();
    event.preventDefault();
    if (gizmo?.drag || tool.drag || splatRegion?.dragging) return;
    motion = null;
    markEdited();
    if (!event.ctrlKey) auto = false;
    rig.wheel(normalizedWheelDelta(event.deltaY, event.deltaMode, frame.clientHeight), event.ctrlKey);
    schedule();
  }, {passive:false});
  window.addEventListener('keydown', event => {
    if (splatRegion?.editingVisible) {
      if (event.key === 'Escape') {
        if (splatRegion.dragging) splatRegion.finish(false);
        else if (!event.repeat) window.webkit?.messageHandlers.viewport?.postMessage({splatRegionFinish:true});
        event.preventDefault(); return;
      }
      if (splatRegion.dragging) {
        if (['Shift','Alt','Meta','Control'].includes(event.key)) splatRegion.updateModifiers(event);
        event.preventDefault(); return;
      }
      if (['KeyH','Backspace','Delete'].includes(event.code) && !event.metaKey && !event.ctrlKey) {
        event.preventDefault(); return;
      }
    }
    if(tool.drag){
      if(event.key==='Escape')tool.finish(false);
      if(event.key==='Shift')tool.shift(true);
      event.preventDefault();return;
    }
    if(tool.ids.length && !event.metaKey && !event.ctrlKey && !event.altKey && !event.shiftKey && !preview){
      if(event.key==='Escape'){
        window.webkit?.messageHandlers.viewport?.postMessage({clearSceneSelection:true});
        helpers.select(null);draw();event.preventDefault();return;
      }
      // The native shortcut sends these keys to the scene tree selection.
      if (['KeyH','Backspace','Delete'].includes(event.code)) { event.preventDefault(); return; }
    }
    if (gizmo?.drag) {
      if (event.key === 'Escape') gizmo.finish(false);
      if (event.key === 'Shift') gizmo.shift(true);
      event.preventDefault(); return;
    }
    if(event.code==='Escape' && preview){releaseVideo(true);event.preventDefault();return;}
    if (event.repeat && navigationKeys.has(event.code)) {
      if (rig.keys.has(event.code)) event.preventDefault();
      return;
    }
    if(navigationKeys.has(event.code))takeControl();
    if (event.code === 'Escape' && window.webkit?.messageHandlers.viewport) {
      window.webkit.messageHandlers.viewport.postMessage({escape:true}); return;
    }
    if (event.defaultPrevented || event.isComposing || event.target?.closest?.('input,textarea,[contenteditable]')) return;
    const plain = !event.metaKey && !event.ctrlKey && !event.altKey && !event.shiftKey;
    if (plain && references) {
      const step = event.code === 'Comma' ? -1 : event.code === 'Period' ? 1 : 0;
      if (step) {
        event.preventDefault();
        stepPhoto(step);
        return;
      }
    }
    if(videoMode && (event.code==='KeyH' || ['Backspace','Delete'].includes(event.code)))return;
    if (plain && renderID && ['Backspace','Delete'].includes(event.code)) {
      event.preventDefault();
      if (!event.repeat) window.webkit?.messageHandlers.viewport?.postMessage({removeRender:renderID});
      return;
    }
    if (plain && references) {
      if (['Backspace','Delete'].includes(event.code) && gizmo.ids.length) {
        event.preventDefault();
        if (!event.repeat) window.webkit?.messageHandlers.viewport?.postMessage({deleteFrames:gizmo.ids});
        return;
      }
    }
    if (!event.metaKey && !event.ctrlKey && !event.altKey && references) {
      if (event.code === 'Escape') { gizmo?.select(-1); selectedFrame = -1; draw(); return; }
      if (plain && event.code === 'KeyH' && !event.repeat && gizmo.ids.length) {
        window.webkit?.messageHandlers.viewport?.postMessage({toggleFrames:gizmo.ids}); return;
      }
    }
    if (!event.metaKey && !event.altKey && !event.ctrlKey &&
        (navigationKeys.has(event.code) || event.code === 'Space')) motion = null;
    if (event.code === 'Space' && rig.nav?.mode === 'walk' && !event.metaKey) {
      event.preventDefault(); if (!event.repeat) { rig.jump(); schedule(); } return;
    }
    if (event.metaKey || event.altKey || event.ctrlKey || !navigationKeys.has(event.code)) return;
    event.preventDefault();
    markEdited();
    rig.keyDown(event.code, event.repeat);
    schedule();
  });
  window.addEventListener('keyup', event => {
    if (splatRegion?.dragging && ['Shift','Alt','Meta','Control'].includes(event.key)) splatRegion.updateModifiers(event);
    if(tool.drag && event.key==='Shift')tool.shift(event.shiftKey);
    if (gizmo?.drag && event.key === 'Shift') gizmo.shift(event.shiftKey);
    if (!navigationKeys.has(event.code)) return;
    event.preventDefault();
    releaseNavigation(event.code);
  }, true);
  canvas.addEventListener('webglcontextlost', event => {
    event.preventDefault(); stop();
    window.webkit?.messageHandlers.viewport?.postMessage({error:'图形上下文已中断'});
  });
  canvas.addEventListener('webglcontextrestored', () => {
    renderer.shadowMap.needsUpdate = true;
    lastMetrics = null;
    draw();
  });
  let pickingReference = false;
  const guardReferencePick = event => {
    if (!pickingReference || event.key === 'Tab') return;
    event.stopImmediatePropagation();
    event.preventDefault();
  };
  for (const type of ['keydown','pointerdown','dblclick','wheel','contextmenu'])
    window.addEventListener(type,guardReferencePick,{capture:true,passive:false});
  window.viewfinder = {
    async updateReferenceMedia(index,frame,folder,revision) {
      if(!references) throw new Error('参考场景未就绪');
      const changed=await references.updateMedia(index,frame,folder,revision);
      if(!changed)return false;
      if(changed.geometryChanged){
        updateCoverage.invalidateFrame(index);
        references.configure(helpers.options,hidden);
        const e=references.assets[index].group.position, b=frame.bounds;
        rig.camera.far=Math.max(rig.camera.far,2*(e.length()+Math.hypot(...b.slice(0,3))+b[3]));
        rig.setLens(rig.focal);
      }
      schedule();
      return true;
    },
    restoreInspectionPose(state) {
      const pose=ViewfinderCamera.decodePose(state);
      if(!pose)return;
      motion=null;rig.stop();rig.applyPose(pose);
      if(Number.isFinite(state.focal)&&state.focal>0){auto=false;rig.setLens(state.focal);}
      schedule();markEdited();
    },
    referencePickMode(active) {
      pickingReference=Boolean(active);
      if (active) { rig.stop(); releaseNavigation(); }
    },
    inspectorCoverage(index, hidden) {
      if (!updateCoverage) throw new Error('请先打开参考帧视图');
      return updateCoverage.inspect(index, hidden);
    },
    releaseNavigation,
    setVideo,videoFrame,releaseVideo,importFBX,
    sceneTreeOpen(enabled) {
      if (treeOpen === enabled) return;
      treeOpen=enabled;
      schedule();
    },
    setSceneHierarchy(nodes) {
      tool.finish(false);
      gizmo?.finish(false);
      hierarchy.set(nodes);
    },
    sceneGroupPivot(id,centerPivot=helpers.options.centerPivot) {
      return hierarchy.groupPivot(id,centerPivot);
    },
    selectSceneBranch(ids) {
      hierarchy.select(ids);
      schedule();
    },
    selectScenePhotos(ids) {
      if (!gizmo) return;
      const next=ids.filter(i=>references.assets[i]);
      const active=next.at(-1)??-1;
      if(active===selectedFrame && next.length===gizmo.ids.length && next.every((id,i)=>id===gizmo.ids[i]))return;
      gizmo.ids=next;
      references.highlight(next);
      selectedFrame=active;
      schedule();
    },
    setScenePhotoOrder(indices) {
      const count = references?.frames.length ?? 0;
      if (indices.length === count && new Set(indices).size === count &&
          indices.every(i => Number.isInteger(i) && i >= 0 && i < count)) scenePhotoOrder = indices;
    },
    setScenePhotoLocks(indices) {
      if (!gizmo) return;
      gizmo.protectedIDs=new Set(indices);
      draw();
    },
    highlightSceneHover(photo,video) {
      const target = nextTreeHover ?? treeHover;
      if (target?.photo === photo && target?.video === video) return;
      nextTreeHover = {photo,video};
      schedule();
    },
    selectSceneVideo(path,keys) {
      helpers.selectByID(path,keys);
      schedule();
    },
    clearSceneVideoSelection() {
      if(!helpers.branch && !helpers.gizmo.ids.length)return;
      helpers.clearHighlightSelection();
      schedule();
    },
    selectVideoPath(id) {
      if(helpers.active?.path.id!==id)return;
      releaseVideo();stop();helpers.selectParent();draw();canvas.focus({preventScroll:true});
    },
    localVideoPose(path,pose){return pathMapping(path).local(pose);},
    selectVideoKey(index) {
      const row=helpers.active, item=row?.items[index];
      if(!item)return;
      gizmo?.select(-1);selectedFrame=-1;
      helpers.select({row,item});draw();
    },
    videoCameras(path,width,height){return sequence(path,width,height).frames();},
    videoRecall(camera,path){
      if(path)camera={...camera,extrinsics:pathMapping(path).world(camera.extrinsics)};
      releaseVideo();stop();auto=false;
      motion=startRecall(rig,{camera,focusDistance:rig.distance},performance.now());schedule();
    },
    selectSplat(id,enabled) {
      splatRequested = enabled;
      if (enabled) splatRegion?.setAvailable(false);
      switching.select(id,enabled);
      schedule();
    },
    previewSplatRegion(region) {
      if (!splatRegion?.editingVisible || splatRegion.dragging) return;
      splatRegion.setRegion(region,true);
      schedule();
    },
    setSplatRegion(region,editing) {
      if (!splatRegion) return;
      const wasEditing = splatRegion.editingVisible;
      splatRegion.setRegion(region,editing);
      if (!wasEditing && splatRegion.editingVisible) {
        lastClick = null;
        photoHover(-1);
        helpers.highlight(null);
      }
      draw();
    },
    fitSplatRegion(mode) { return references ? fitSplatRegion(references.assets,rig.camera,mode) : null; },
    async operatorView(command) {
      // A native photo recall can start while WebKit is occluded and animation frames are paused.
      // Sample the already-due endpoint before reporting readiness to the local operator.
      const now = performance.now();
      if (motion && now >= motion.deadline && !motion(now)) {
        motion.completed = true;
        motion = null;
        draw();
        markEdited();
      }
      if (command && command.action !== 'capture') {
        if (motion || drag || gizmo?.drag || splatRegion?.dragging) throw Error('Camera busy');
        if (command.action === 'recall') recall(command.index);
        else if (command.action === 'showAll') showAll();
        else if (command.action === 'lookAt') {
          const position = command.position ?? rig.camera.position.toArray();
          const target = command.target ?? rig.target.toArray();
          const eye = new T.Vector3().fromArray(position), aim = new T.Vector3().fromArray(target);
          const distance = eye.distanceTo(aim);
          if (!Number.isFinite(distance) || distance < 1e-8) throw Error('Invalid camera distance');
          const camera = rig.camera.clone();
          camera.position.copy(eye);
          if (command.target || command.position) {
            camera.lookAt(aim);
            camera.rotateZ(command.roll ?? rig.roll);
          } else if (command.roll != null) {
            camera.rotateZ(command.roll - rig.roll);
          }
          const fov = command.fov ?? camera.fov;
          const [aspect,ratio,x,y] = lensProfile(rig.referenceLens,camera.aspect);
          const fy = .5 / Math.tan(T.MathUtils.degToRad(fov / 2));
          const intrinsics = {width:aspect,height:1,fx:fy*ratio,fy,cx:x*aspect,cy:y};
          const extrinsics = {position,quaternion:camera.quaternion.toArray()};
          auto = false;
          motion = startRecall(rig,{camera:{intrinsics,extrinsics},focusDistance:distance},performance.now(),cameraMoveDuration);
          schedule();
        } else throw Error('Unknown camera action');
        const own = motion;
        if (!own) throw Error('No visible camera target');
        // Reuse normal animation and allow user input to take over.
        // WKWebView suspends animation frames when occluded. Finish the same
        // interpolation at its deadline, only while it still owns this move.
        await new Promise(resolve => setTimeout(resolve, Math.max(0,Math.ceil(own.deadline-performance.now()))));
        if (motion === own && !own(Infinity)) {
          own.completed = true;
          motion = null;
          draw();
        }
        if (!own.completed) throw Error('Camera motion interrupted');
        markEdited();
      }
      return {pose:this.getState(),fov:rig.camera.fov,quaternion:rig.camera.quaternion.toArray(),
        moving:!!(motion || drag || gizmo?.drag || splatRegion?.dragging || rig.velocity.lengthSq() || rig.keys.size),
        coverage:updateCoverage?.result ?? null,
        ...(command?.action==='capture' ? {png:this.captureSnapshot().split(',')[1]} : {})};
    },
    renderCamera(width, height) {
      return rig.renderCamera(width,height);
    },
    showAll,
    recallRender,
    setRenderTargets(items) {
      renderTargets = items;
      syncMarkers(items);
      if (renderID && !pending()) {
        renderID = null;
        motion = null;
        markEdited();
      }
      draw();
    },
    clearSelection() { renderID = null; gizmo?.select(-1); selectedFrame = -1; draw(); },
    setGatePercent(value) { rig.setGatePercent(value); draw(); },
    setTouch(value) { touch = value; },
    configure(options) {
      motion = null;
      document.body.classList.toggle('unframed', !options.overlay);
      hidden = new Set(options.hidden ?? []);
      if (gizmo) {
        gizmo.finish(false);
        gizmo.options = options;
      }
      helpers.configure(options);
      references?.configure(options, hidden);
      hierarchy.refreshGroups();
      if (auto) rig.setFov(inputFov());
      const y = rig.camera.position.y;
      rig.navigate(options);
      if (rig.camera.position.y !== y) markEdited();
      draw();
    },
    applyFrames(changes) {
      motion = null;
      const endpoint=gizmo?.settling?.endpoint;
      const ack=endpoint?.some(item=>changes.some(c=>c.index===item.index &&
        c.position.every((v,i)=>Math.abs(v-item.position[i])<1e-9) &&
        c.quaternion.every((v,i)=>Math.abs(v-item.quaternion[i])<1e-9)));
      if (ack && !changes.some(c=>c.calibration)) {
        // Acknowledge the saved endpoint without interrupting Shift easing.
        for(const {index,position,quaternion} of changes)
          Object.assign(references.frames[index].camera.extrinsics,{position,quaternion});
      } else {
        gizmo?.finish(false);
        if (references) applyPoses(changes);
        hierarchy.refreshGroups();
      }
      draw();
    },
    setFov(value) {
      takeControl();
      motion = null;
      auto = value == null;
      rig.setFov(auto ? inputFov() : T.MathUtils.clamp(value, 10, 120));
      markEdited(); draw();
    }, stop() { releaseVideo();stop(); },
    recall(index, modifiers) { recall(index, modifiers); markEdited(); },
    stepPhoto,
    intakeAnchor(multiple = false) {
      const yaw = new T.Euler().setFromQuaternion(rig.camera.quaternion, 'YXZ').y;
      const {x,z} = rig.camera.position;
      if (multiple) return {x, z, yaw};
      return {x:x - 5*Math.sin(yaw), z:z - 5*Math.cos(yaw), yaw};
    },
    magnify: delta => {
      takeControl();
      motion = null;
      if (gizmo?.drag || splatRegion?.dragging) return;
      // Native NSEvent magnification is a relative scale; preserve the observation point.
      const scale = 1 + delta;
      if (scale <= 0) return;
      markEdited();
      rig.wheel(-Math.log(scale) / 0.015, true);
      schedule();
    },
    getState: () => ({
      ...(renderID ? {renderTargetID:renderID} : {}),
      ...(references ? {frameIndex: lensFrame, selectedFrames:gizmo.ids.slice()} : {}),
      ...(references && rig.referenceLens !== references.frames[lensFrame]?.camera.intrinsics && rig.referenceLens
          ? {interpolatedLens:lensProfile(rig.referenceLens)} : {}),
      ...rig.pose(),
      focal: rig.focal, autoFov: auto,
    }),
    setState: state => {
      const pose = ViewfinderCamera.decodePose(state);
      if (!pose) return;
      stop();
      renderID = state.renderTargetID ?? null;
      if (references?.frames[state.frameIndex]) {
        selectedFrame = lensFrame = state.frameIndex;
        gizmo.select(selectedFrame);
        rig.recallFrame(references.frames[selectedFrame]);
      }
      if (references && state.frameIndex === -1) {
        lensFrame = selectedFrame = -1;
        gizmo.select(-1);
        rig.referenceLens = null;
      }
      if (gizmo && Array.isArray(state.selectedFrames)) {
        gizmo.select(-1);
        for (const i of new Set(state.selectedFrames)) {
          if (Number.isInteger(i) && references.frames[i]) gizmo.select(i, {metaKey:true});
        }
        selectedFrame = gizmo.ids.at(-1) ?? -1;
      }
      const finished = renderID && references ? references.frames.findIndex(f => f.intakeID === renderID && f.source === 'generated') : -1;
      if (finished >= 0) {
        renderID = null;
        selectedFrame = lensFrame = finished;
        gizmo.select(finished);
        rig.recallFrame(references.frames[finished]);
      }
      const profile = state.interpolatedLens;
      if (references && Array.isArray(profile) && profile.length === 4 && profile.every(Number.isFinite)
          && profile[0] > 0 && profile[1] > 0) setProfile(rig,profile);
      rig.applyPose(pose);
      rig.camera.far = Math.max(rig.camera.far,4*rig.viewDepth);
      if (Number.isFinite(state.focal) && state.focal > 0) rig.setLens(state.focal);
      auto = state.autoFov === true;
      if (auto) rig.setFov(inputFov());
      // A completed batch may replace the manifest during an in-flight recall.
      if (pending() && !atCamera(pending().camera)) recallRender(renderID);
      else if (finished >= 0 && !atCamera(references.frames[finished].camera)) recall(finished);
      else draw();
    },
    captureSnapshot: () => {
      renderer.render(switching.active?.scene ?? scene, rig.camera);
      const png = canvas.toDataURL('image/png');
      if (splatRegion && !splatRegion.layer.hidden) draw();
      return png;
    },
  };
  redrawSplat = schedule;
  resize();
  canvas.focus({preventScroll:true});
}
