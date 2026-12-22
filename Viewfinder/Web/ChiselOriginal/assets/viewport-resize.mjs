const deferredRenderers = new WeakSet();
const pendingResizes = new WeakMap();

export function deferFilmSceneViewportResize(renderer) {
  if (!renderer.isWebGLRenderer || !renderer.domElement.closest?.('[data-film-scene-viewport]')) return;
  deferredRenderers.add(renderer);
  return () => deferredRenderers.delete(renderer);
}

export function resizeViewport(renderer, width, height, dpr, updateStyle) {
  if (deferredRenderers.has(renderer)) {
    // Canvas dimension writes clear WebGL. Keep them inside the frame that redraws it.
    pendingResizes.set(renderer, () => {
      if (dpr > 0 && renderer.getPixelRatio() !== dpr) renderer.setPixelRatio(dpr);
      renderer.setSize(width, height, updateStyle);
    });
    return;
  }
  pendingResizes.delete(renderer);
  if (dpr > 0) renderer.setPixelRatio(dpr);
  renderer.setSize(width, height, updateStyle);
}

export function applyViewportResize(renderer) {
  const resize = pendingResizes.get(renderer);
  if (!resize) return;
  pendingResizes.delete(renderer);
  resize();
}
