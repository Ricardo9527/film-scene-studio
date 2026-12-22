const validExtension = value => Number.isFinite(value) ? Math.max(0, value) : 0;
let extension = validExtension(globalThis.filmSceneBottomExtension);
let viewportHeight = 0;
let requested;
const listeners = new Set();

function applyRequest() {
  if (!requested) return;
  const {value, height} = requested;
  if (Number.isFinite(height) && height > 0 && Math.abs(height - viewportHeight) > 1) return;
  requested = undefined;
  if (extension === value) return;
  extension = value;
  for (const listen of listeners) listen();
}

globalThis.filmSceneSetBottomExtension = (value, height) => {
  requested = {value: validExtension(value), height};
  applyRequest();
};

export function observeViewportHeight(height) {
  viewportHeight = height;
  applyRequest();
}

export function subscribeBottomExtension(listener) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export const getBottomExtension = () => extension;
export const getViewportHeight = () => viewportHeight;
export const bottomExtensionFor = (height, value = extension) => Math.min(value, Math.max(height - 1, 0));
export const referenceHeight = height => height - bottomExtensionFor(height);

export function referenceViewport(size) {
  const height = referenceHeight(size.height);
  return height === size.height ? size : {...size, height};
}

export function referenceInsets(insets, height) {
  const extra = bottomExtensionFor(height);
  return extra ? {...insets, bottom: insets.bottom - extra} : insets;
}

export function setViewportProjection(camera, width, height, shift, value) {
  if (width <= 0 || height <= 0) return;
  const fullHeight = height - bottomExtensionFor(height, value);
  if (fullHeight !== height || shift.x || shift.y) {
    camera.setViewOffset(width, fullHeight, -shift.x, -shift.y, width, height);
  } else if (camera.view?.enabled) {
    if (camera.isPerspectiveCamera) camera.aspect = width / height;
    camera.clearViewOffset();
  }
}
