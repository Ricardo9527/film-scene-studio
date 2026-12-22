import {Mesh, PlaneGeometry, NotEqualStencilFunc, Vector3} from './vendor/three.module.js';
import {E as createGridMaterial, D as setGridSolid, L as setHatch, O as hatch, F as pixelRatio} from './vendor/atlas-chisel/shaders-9Sr_lcgJ.js';
import {l as rimStrength} from './vendor/atlas-chisel/geometry-presets-DeCjX-jF.js';
import {atlasColor, atlasGray, gridScale} from './chisel-materials.js';

export function createChiselGrid() {
  const material = createGridMaterial();
  const mesh = new Mesh(new PlaneGeometry(1,1),material);
  const dir = new Vector3();
  const u = material.uniforms;
  mesh.frustumCulled = false;
  mesh.raycast = () => {};
  function setAppearance({view,geometry,blueprint}) {
    const plan = view === 'blueprint';
    const solid = view === 'geometry' && geometry.groundSurface;
    mesh.visible = view !== 'splat';
    setGridSolid(material,solid);
    material.depthTest = !plan;
    material.stencilWrite = solid;
    material.stencilWriteMask = 0;
    material.stencilRef = 1;
    material.stencilFunc = NotEqualStencilFunc;
    mesh.renderOrder = plan ? 2000 : solid ? 1 : 0;
    u.uColor.value.setHex(plan ? (blueprint.colors ? 0xffffff : 0x575451) :
      solid ? atlasColor(geometry.ink === 'light' ? atlasGray[400] : atlasGray[900]) : 0x575451);
    u.uUnderColor.value.setHex(0xd4483b);
    u.uFillColor.value.setHex(atlasColor(atlasGray[500],geometry.brightness));
    u.uEdgeColor.value.setHex(atlasColor(atlasGray[900],geometry.brightness));
    setHatch(u,{...hatch,paperFromSurface:1,surfaceWeight:0});
    u.uHatchPaper.value.setHex(atlasColor('#1a1918'));
    u.uHatchInk.value.setHex(atlasColor(geometry.ink === 'light' ? atlasGray[100] : atlasGray[900]));
    u.uHatchStrength.value = plan ? 0 : geometry.etching;
    u.uInnerContrast.value = rimStrength(geometry);
    u.uHatchOver.value = 1;
    u.uDepthFadeOn.value = 1;
    u.uOpacity.value = plan ? blueprint.grid : geometry.grid;
  }
  function setViewport(camera,height,dpr,extent) {
    camera.getWorldDirection(dir);
    const {blend,cell} = gridScale(camera,height,dir.y);
    const reach = Math.max(extent,5);
    const end = reach*3;
    const relative = Math.min(1,4000*cell*10**-blend/end);
    pixelRatio.value = dpr;
    u.uHatchPixelHeight.value = height;
    u.uCellSize.value = cell;
    u.uBlend.value = blend;
    u.uFadeStart.value = reach*1.15*relative;
    u.uFadeEnd.value = end*relative;
    u.uQuadSize.value = 2*(end*relative+10*cell);
  }
  return {mesh,setAppearance,setViewport,dispose() {mesh.geometry.dispose();material.dispose();}};
}
