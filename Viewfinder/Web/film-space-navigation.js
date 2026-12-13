// Camera navigation functions from Film Space Desktop (director-console/app/camera-viewport-navigation.js).
const cameraFocalLengthMinimum = 12;
const cameraFocalLengthMaximum = 200;
const defaultCameraFocalLength = 35;
const focalWheelSensitivity = 0.0015;
const dollyWheelSensitivity = 0.0015;
const pinchDollyMultiplier = 10;
const pointerOrbitSensitivity = 0.0032;
const authoringTranslationReferenceDistance = 5;
const authoringTranslationReferenceVerticalFov = 44;
const authoringTranslationMinimumScale = 0.02;
const authoringTranslationPrecisionMultiplier = 0.2;

export function normalizedWheelDelta(deltaY, deltaMode = 0, pageHeight = 800) {
  const value = Number(deltaY);
  if (!Number.isFinite(value)) return 0;
  if (deltaMode === 1) return value * 16;
  if (deltaMode === 2) return value * Math.max(1, Number(pageHeight) || 800);
  return value;
}

export function focalLengthAfterWheel(currentFocalLength, wheelDelta) {
  const current = clamp(
    finiteOr(currentFocalLength, defaultCameraFocalLength),
    cameraFocalLengthMinimum,
    cameraFocalLengthMaximum
  );
  return clamp(
    current * Math.exp(-finiteOr(wheelDelta, 0) * focalWheelSensitivity),
    cameraFocalLengthMinimum,
    cameraFocalLengthMaximum
  );
}

export function dollyWheelDeltaForPinch(wheelDelta) {
  return finiteOr(wheelDelta, 0) * pinchDollyMultiplier;
}

export function orbitDistanceAfterWheel(
  currentDistance,
  wheelDelta,
  minDistance = 0.12,
  maxDistance = 250
) {
  const minimum = Math.max(0.001, finiteOr(minDistance, 0.12));
  const maximum = Math.max(minimum, finiteOr(maxDistance, 250));
  const current = clamp(finiteOr(currentDistance, minimum), minimum, maximum);
  return clamp(
    current * Math.exp(finiteOr(wheelDelta, 0) * dollyWheelSensitivity),
    minimum,
    maximum
  );
}

export function planarNavigationBasis(forwardInput, fallbackInput = null) {
  const forward = normalizedPlanarDirection(forwardInput)
    || normalizedPlanarDirection(fallbackInput)
    || { x: 0, y: 0, z: -1 };
  return {
    forward,
    right: {
      x: cleanZero(-forward.z),
      y: 0,
      z: cleanZero(forward.x),
    },
  };
}

export function cameraAuthoringTranslationSpeedScale(
  distanceInput,
  verticalFovDegreesInput,
  precision = false
) {
  const distance = Math.max(0, finiteOr(distanceInput, authoringTranslationReferenceDistance));
  const verticalFovDegrees = clamp(
    finiteOr(verticalFovDegreesInput, authoringTranslationReferenceVerticalFov),
    1,
    179
  );
  const visibleHeightScale = Math.tan(verticalFovDegrees * Math.PI / 360)
    / Math.tan(authoringTranslationReferenceVerticalFov * Math.PI / 360);
  const automaticScale = clamp(
    distance / authoringTranslationReferenceDistance * visibleHeightScale,
    authoringTranslationMinimumScale,
    1
  );
  return automaticScale * (precision ? authoringTranslationPrecisionMultiplier : 1);
}

export function worldUnitsPerScreenPixel(distance, verticalFovDegrees, viewportHeight) {
  const safeDistance = Math.max(0.001, finiteOr(distance, 1));
  const safeHeight = Math.max(1, finiteOr(viewportHeight, 1));
  const halfFov = clamp(finiteOr(verticalFovDegrees, 45), 1, 179) * Math.PI / 360;
  return 2 * safeDistance * Math.tan(halfFov) / safeHeight;
}

export function sphericalOrbitAfterPointer(
  spherical,
  deltaX,
  deltaY,
  sensitivity = pointerOrbitSensitivity
) {
  const radius = Math.max(0.001, finiteOr(spherical?.radius, 1));
  const theta = finiteOr(spherical?.theta, 0)
    - finiteOr(deltaX, 0) * finiteOr(sensitivity, pointerOrbitSensitivity);
  const phi = clamp(
    finiteOr(spherical?.phi, Math.PI / 2)
      - finiteOr(deltaY, 0) * finiteOr(sensitivity, pointerOrbitSensitivity),
    0.025,
    Math.PI - 0.025
  );
  return { radius, theta, phi };
}

function normalizedPlanarDirection(value) {
  const x = finiteOr(value?.x, 0);
  const z = finiteOr(value?.z, 0);
  const length = Math.hypot(x, z);
  if (length < 0.000001) return null;
  return {
    x: cleanZero(x / length),
    y: 0,
    z: cleanZero(z / length),
  };
}

function cleanZero(value) {
  return Math.abs(value) < 1e-12 ? 0 : value;
}

function finiteOr(value, fallback) {
  const number = Number(value);
  return Number.isFinite(number) ? number : fallback;
}

function clamp(value, minimum, maximum) {
  return Math.max(minimum, Math.min(maximum, value));
}
