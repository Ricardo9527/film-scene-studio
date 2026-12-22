import {Box3, Group, Mesh, Vector3} from './vendor/three.module.js';
import {
  d as createSurfaceMaterial, f as setScreenDoor, L as setHatchParams,
  O as hatchParams, F as hatchPixelRatio, W as depthFade, G as depthFadeColor
} from './vendor/atlas-chisel/shaders-9Sr_lcgJ.js';
import {
  i as presets, c as presetFor, a as lightHatchParams, l as innerContrast
} from './vendor/atlas-chisel/geometry-presets-DeCjX-jF.js';
import {
  createEtchMaterial, setEtchParams, setLightEtchParams
} from './vendor/atlas-chisel/etch-ink.js';

// Dark theme tokens from styles-KEw6PaP3.css. As in viewport-visuals' color
// resolver, let the browser do the OKLab mix and the 8-bit sRGB conversion.
export const atlasGray = {
  100:'oklch(97% .001 70)', 400:'oklch(71% .004 70)',
  500:'oklch(57.5% .005 70)', 900:'oklch(21.5% .002 70)'
};
let colorProbe;
export function atlasColor(css,brightness = 0.5) {
  colorProbe ??= document.createElement('canvas').getContext('2d',{willReadFrequently:true});
  const percent = Math.abs(brightness - 0.5) * 200;
  colorProbe.fillStyle = percent === 0 ? css :
    'color-mix(in oklab, ' + css + ', ' + (brightness < 0.5 ? 'black ' : 'white ') + percent + '%)';
  colorProbe.fillRect(0,0,1,1);
  const [r,g,b] = colorProbe.getImageData(0,0,1,1).data;
  return (r << 16) | (g << 8) | b;
}

// Atlas viewport-visuals computes a logarithmic metric grid. Terrain
// contours derive their screen-adaptive height bands from the same scale.
export function gridScale(camera,height,forwardY) {
  let unitsPerPixel;
  if (camera.isOrthographicCamera) {
    unitsPerPixel = (camera.top-camera.bottom)/(camera.zoom*height);
  } else {
    const altitude = Math.max(Math.abs(camera.position.y),1e-6);
    const reach = camera.position.y*forwardY < 0
      ? Math.min(altitude/Math.abs(forwardY),20*altitude) : 20*altitude;
    unitsPerPixel = 2*reach*Math.tan(camera.fov*Math.PI/360)/height;
  }
  const log = Math.log10(10*unitsPerPixel);
  const level = Math.ceil(log);
  return {cell:10**level,blend:level-log};
}

export function createChiselMaterials() {
  // _session.M8 + xray-ink.j draw the depth-writing shape. On shapes, M8
  // leaves the integrated hatch at zero; _session.l_t draws the three
  // separate etch meshes sharing that exact geometry.
  const face = createSurfaceMaterial({
    color:atlasColor(atlasGray[500]), edgeColor:atlasColor(atlasGray[900]),
    minOpacity:1, maxOpacity:1, power:2
  });
  Object.assign(face,{polygonOffset:true,polygonOffsetFactor:1,polygonOffsetUnits:2});
  face.uniforms.uDepthFade = depthFade;
  face.uniforms.uDepthFadeColor = depthFadeColor;
  face.uniforms.uDepthFadeOn.value = 1;
  setScreenDoor(face,false);
  const visible = createEtchMaterial(false);
  const hidden = createEtchMaterial(true);
  const light = createEtchMaterial(false,true);
  const etches = [visible,hidden,light];
  const surfaces = [face,...etches];
  const bounds = new Box3();
  const forward = new Vector3();
  let terrainGrid = 0;
  let terrainContour = 0;
  let fadeAmount = 0.2;
  let extent = 0;

  setHatchParams(face.uniforms,hatchParams);
  setEtchParams(visible,hatchParams,1);
  setEtchParams(hidden,hatchParams,1);
  setLightEtchParams(light,lightHatchParams,1);
  light.uniforms.uColor.value.setHex(atlasColor(atlasGray[100]));
  light.uniforms.uOpacity.value = 1;

  function setAppearance(settings) {
    const geometry = settings.geometry ?? {};
    const isXray = (geometry.style ?? settings.style) !== 'solid';
    const ink = geometry.ink ?? (isXray ? 'light' : 'dark');
    const {look:preset,layers,ground} = presets[presetFor(isXray ? 'xray' : 'solid',ink)];
    const brightness = geometry.brightness ?? preset.brightness;
    const etching = geometry.etching ?? preset.etching;
    const hiddenLines = geometry.hidden ?? preset.lines.hidden;
    const displayGeometry = (settings.view ?? 'geometry') === 'geometry';
    face.visible = settings.view !== 'splat';
    face.colorWrite = displayGeometry;
    face.polygonOffsetUnits = displayGeometry ? 2 : 1;
    face.uniforms.uFillColor.value.setHex(atlasColor(atlasGray[500],brightness));
    face.uniforms.uEdgeColor.value.setHex(atlasColor(atlasGray[900],brightness));
    face.uniforms.uInnerContrast.value = innerContrast({rimContrast:geometry.rimContrast ?? preset.rimContrast});
    terrainGrid = displayGeometry ? geometry.grid ?? layers.grid : 0;
    terrainContour = displayGeometry ? geometry.contour ?? layers.contour : 0;
    const terrainInk = atlasColor(ink === 'light' ? atlasGray[400] : atlasGray[900]);
    face.uniforms.uGridColor.value.setHex(terrainInk);
    face.uniforms.uContourColor.value.setHex(terrainInk);
    face.uniforms.uContourUnderColor.value.setHex(0xd4483b);
    face.uniforms.uHidesGroundContour.value = +(geometry.groundSurface ?? ground);
    const inkColor = atlasColor(ink === 'light' ? atlasGray[100] : atlasGray[900]);
    visible.uniforms.uColor.value.setHex(inkColor);
    hidden.uniforms.uColor.value.setHex(inkColor);
    visible.uniforms.uOpacity.value = etching;
    hidden.uniforms.uOpacity.value = etching * hiddenLines;
    visible.visible = displayGeometry && etching > 0;
    hidden.visible = displayGeometry && etching * hiddenLines > 0;
    light.visible = displayGeometry && lightHatchParams.inkStrength > 0;
    fadeAmount = geometry.depthFade ?? 0.2;
    depthFade.value.set(extent > 0 && displayGeometry ? fadeAmount : 0,0,extent || 1);
  }

  function setViewport(cssHeight,dpr,camera) {
    hatchPixelRatio.value = dpr;
    face.uniforms.uIsOrthographic.value = Boolean(camera.isOrthographicCamera);
    for (const material of surfaces) material.uniforms.uHatchPixelHeight.value = cssHeight;
    const {cell,blend} = gridScale(camera,cssHeight,camera.getWorldDirection(forward).y);
    face.uniforms.uGridCellSize.value = cell;
    face.uniforms.uGridBlend.value = blend;
  }

  function prepareSurface(_renderer,_scene,_camera,geometry,material) {
    const terrain = Boolean(geometry.userData.terrainTopIndexCount);
    const grid = terrain ? terrainGrid : 0;
    const contour = terrain ? terrainContour : 0;
    const uniforms = material.uniforms;
    if (uniforms.uGridOpacity.value === grid && uniforms.uContourOpacity.value === contour) return;
    uniforms.uGridOpacity.value = grid;
    uniforms.uContourOpacity.value = contour;
    material.uniformsNeedUpdate = true;
  }

  function setSceneExtent(meshes,background) {
    // _session.stt measures the furthest horizontal corner from the origin
    // for each world-space bounding box, including transformed shapes.
    extent = 0;
    for (const mesh of meshes) {
      mesh.updateWorldMatrix(true,false);
      if (!mesh.geometry.boundingBox) mesh.geometry.computeBoundingBox();
      bounds.copy(mesh.geometry.boundingBox).applyMatrix4(mesh.matrixWorld);
      if (bounds.isEmpty()) continue;
      extent = Math.max(extent,Math.hypot(
        Math.max(Math.abs(bounds.min.x),Math.abs(bounds.max.x)),
        Math.max(Math.abs(bounds.min.z),Math.abs(bounds.max.z))
      ));
    }
    depthFade.value.set(extent > 0 && face.colorWrite ? fadeAmount : 0,0,extent || 1);
    if (background?.isColor) depthFadeColor.value.copy(background);
  }

  function createEtching(geometry) {
    const group = new Group();
    for (const material of etches) {
      const pass = new Mesh(geometry,material);
      pass.renderOrder = 2;
      pass.raycast = ignoreEtching;
      group.add(pass);
    }
    return group;
  }

  function dispose() {
    for (const material of surfaces) material.dispose();
  }

  setAppearance({style:'hatched'});
  return {plain:face,selected:face,prepareSurface,createEtching,setAppearance,setViewport,setSceneExtent,depthFadeUniform:depthFade,dispose};
}

function ignoreEtching() {}
