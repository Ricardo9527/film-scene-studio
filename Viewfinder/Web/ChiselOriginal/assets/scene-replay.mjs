// The original replay drives the render objects and can temporarily follow them
// with the camera. Keep the editor's view independent from that preview.
const editorViews = new WeakMap();

export function savedReplayView(camera) {
  return editorViews.get(camera)?.view;
}

export function beginReplayView(camera, view, state) {
  if (editorViews.has(camera)) return;
  const {controller, intrinsics, isometric} = camera;
  editorViews.set(camera, {
    view,
    mode: controller.mode,
    lastNonWalkMode: controller.lastNonWalkMode,
    orbitPivot: controller.orbitPivot.clone(),
    orbitPivotSticky: controller.orbitPivotSticky,
    fov: intrinsics.fov,
    isometricAzimuth: isometric.azimuth,
    isometricElevation: isometric.elevation,
    isometricFrameHeight: isometric.frameHeight,
    sourceChoice: state.sourceChoice,
    coverageView: state.coverageView,
    zoom: state.replayZoom,
  });
}

export function endReplayView(camera, state, restoreCamera, notifyCamera) {
  const saved = editorViews.get(camera);
  if (!saved) return;
  const {controller, intrinsics, isometric} = camera;
  if (state.sourceChoice !== saved.sourceChoice) state.setSourceChoice(saved.sourceChoice);
  if (state.coverageView !== saved.coverageView) state.setCoverageView(saved.coverageView);
  if (state.replayZoom !== saved.zoom) state.setReplayZoom(saved.zoom);
  restoreCamera(camera, saved.view);
  controller.mode = saved.mode;
  controller.lastNonWalkMode = saved.lastNonWalkMode;
  controller.orbitPivot.copy(saved.orbitPivot);
  controller.orbitPivotSticky = saved.orbitPivotSticky;
  intrinsics.fov = saved.fov;
  isometric.azimuth = saved.isometricAzimuth;
  isometric.elevation = saved.isometricElevation;
  isometric.frameHeight = saved.isometricFrameHeight;
  editorViews.delete(camera);
  notifyCamera(camera);
}
