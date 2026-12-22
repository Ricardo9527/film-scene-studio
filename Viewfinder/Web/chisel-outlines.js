import {
  BufferGeometry, Float32BufferAttribute, GreaterDepth, Group, LineBasicMaterial,
  LineSegments, Mesh, Vector2, Vector3
} from './vendor/three.module.js';
import {lineInstances,lineMaterial,meshEdges} from './vendor/atlas-chisel/xray-lines.js';
import {n as planEdges} from './vendor/atlas-chisel/plan-edges-KvponLVC.js';
import {
  i as presets, c as presetFor, n as widths, t as defaultExtend, r as extendSmooth
} from './vendor/atlas-chisel/geometry-presets-DeCjX-jF.js';
import {atlasColor,atlasGray} from './chisel-materials.js';

function ignoreRaycast() {}

function edgeObject(Type,geometry,material,order) {
  const object = new Type(geometry,material);
  object.renderOrder = order;
  object.raycast = ignoreRaycast;
  return object;
}

function topology(geometry) {
  if (!geometry.boundingBox) geometry.computeBoundingBox();
  const size = geometry.boundingBox.getSize(new Vector3());
  const minimum = Math.min(size.x,size.y,size.z);
  // Forma supports thinner boxes than the archive's 1e-4 vertex weld.
  // Plan such boxes at unit size, then restore the metric scale on the group.
  const normalized = minimum > 0 && minimum < 0.001;
  const source = normalized ? geometry.clone().scale(1/size.x,1/size.y,1/size.z) : geometry;
  if (!source.getAttribute('normal')) source.computeVertexNormals();
  const edges = meshEdges(source,true);
  const instances = lineInstances(edges,true);

  // The upstream shader keeps silhouettes even where crease is zero. The
  // selected outline can therefore reuse its view-dependent silhouette test.
  const silhouette = edges.clone();
  silhouette.getAttribute('crease').array.fill(0);
  const selection = lineInstances(silhouette,false);
  const triangles = source.index ? source.toNonIndexed() : source;
  const blueprint = new BufferGeometry().setAttribute('position',new Float32BufferAttribute(
    planEdges(triangles.getAttribute('position').array,45),3
  ));
  if (triangles !== source) triangles.dispose();
  if (normalized) source.dispose();
  return {
    instances,selection,blueprint,scale:normalized ? size : null,
    dispose() {
      for (const buffer of [instances,selection,blueprint,silhouette,edges]) buffer.dispose();
    }
  };
}

export function createChiselOutlines(schedule) {
  const solid = lineMaterial(false), hidden = lineMaterial(true);
  const selected = lineMaterial(false), selectedHidden = lineMaterial(true);
  const plan = new LineBasicMaterial();
  const hiddenPlan = new LineBasicMaterial({depthFunc:GreaterDepth,depthWrite:false,transparent:true});
  const strokes = [solid,hidden,selected,selectedHidden];
  const materials = [...strokes,plan,hiddenPlan];
  const cache = new WeakMap();
  const dimension = new Vector2();
  let dpr = 1, outer = widths.outer, inner = widths.inner, hiddenWidth = widths.hidden;
  let extend = defaultExtend;
  let extendAnimation = null;
  for (const mat of strokes) {
    const u = mat.uniforms;
    u.uStipple.value = 0;
    u.uTaper.value = 1;
    u.uExtendSmooth.value = extendSmooth;
    u.uExtendCull.value = Math.cos(75*Math.PI/180);
    u.uExtendRound.value = Math.cos(65*Math.PI/180);
  }
  for (const mat of [selected,selectedHidden]) {
    mat.uniforms.uColor.value.setHex(atlasColor('oklch(56% .085 174)'));
    // outline-style-DjdsCR--.js, selected visible and occluded alphas.
    mat.uniforms.uOpacity.value = mat === selected ? 1 : .35;
  }

  function updateWidths() {
    solid.uniforms.uInnerWidth.value = inner * dpr;
    solid.uniforms.uOuterWidth.value = outer * dpr;
    hidden.uniforms.uInnerWidth.value = hidden.uniforms.uOuterWidth.value = hiddenWidth * dpr;
    selected.uniforms.uInnerWidth.value = selected.uniforms.uOuterWidth.value = Math.max(outer,2) * dpr;
    selectedHidden.uniforms.uInnerWidth.value = selectedHidden.uniforms.uOuterWidth.value = dpr;
    for (const mat of [solid,hidden]) {
      const u = mat.uniforms;
      u.uExtend.value = extend.on ? extend.distance * dpr : 0;
      u.uExtendFade.value = 1 + 3 * extend.fade;
      u.uExtendOutline.value = +extend.outlineOnly;
      u.uExtendScale.value = extend.byLength;
      u.uExtendMin.value = extend.minLength * dpr;
      u.uExtendMax.value = 400 * dpr;
    }
  }

  function setGrow(value) {
    solid.uniforms.uExtendGrow.value = hidden.uniforms.uExtendGrow.value = value;
  }

  function animateExtension() {
    if (extendAnimation !== null) cancelAnimationFrame(extendAnimation);
    extendAnimation = null;
    if (!extend.on || !schedule || matchMedia('(prefers-reduced-motion: reduce)').matches) {
      setGrow(1);
      return;
    }
    setGrow(0);
    const start = performance.now();
    function step(time) {
      const progress = Math.min((time-start)/150,1);
      setGrow(progress);
      schedule();
      extendAnimation = progress < 1 ? requestAnimationFrame(step) : null;
    }
    extendAnimation = requestAnimationFrame(step);
  }

  function setViewport(renderer) {
    const ratio = renderer.getPixelRatio();
    if (ratio !== dpr) {
      dpr = ratio;
      updateWidths();
    }
    renderer.getDrawingBufferSize(dimension);
    for (const mat of strokes) mat.uniforms.uResolution.value.set(dimension.x,dimension.y);
  }

  function setAppearance(settings) {
    const view = settings.view ?? 'geometry';
    const geometry = settings.geometry ?? {}, blueprint = settings.blueprint ?? {};
    const xray = (geometry.style ?? settings.style) !== 'solid';
    const ink = geometry.ink ?? (xray ? 'light' : 'dark');
    const preset = presets[presetFor(xray ? 'xray' : 'solid',ink)].look;
    const front = geometry.visible ?? preset.lines.visible;
    const back = geometry.hidden ?? preset.lines.hidden;
    // xray-ink.ge(ink, null, 'dark') resolves light lines to gray-400.
    const color = atlasColor(ink === 'light' ? atlasGray[400] : atlasGray[900]);
    for (const mat of [solid,hidden]) {
      mat.uniforms.uColor.value.setHex(color);
      mat.uniforms.uExtendBack.value = +(back > 0);
    }
    solid.uniforms.uOpacity.value = front;
    hidden.uniforms.uOpacity.value = back;
    solid.visible = view === 'geometry' && front > 0;
    hidden.visible = view === 'geometry' && back > 0;
    outer = geometry.outerWidth ?? widths.outer;
    inner = geometry.innerWidth ?? widths.inner;
    hiddenWidth = geometry.hiddenWidth ?? widths.hidden;
    const wasExtended = extend.on;
    extend = {...defaultExtend,...geometry.lineExtend};
    if (wasExtended !== extend.on) animateExtension();
    updateWidths();

    const planColor = blueprint.colors === false ? atlasColor(atlasGray[100]) : 0xffffff;
    for (const mat of [plan,hiddenPlan]) mat.color.setHex(planColor);
    plan.opacity = blueprint.visible ?? 1;
    plan.transparent = plan.opacity < 1;
    hiddenPlan.opacity = blueprint.hidden ?? .35;
    plan.visible = view === 'blueprint' && plan.opacity > 0;
    hiddenPlan.visible = view === 'blueprint' && hiddenPlan.opacity > 0;
    selected.visible = selectedHidden.visible = view !== 'splat';
  }

  function forGeometry(geometry) {
    let entry = cache.get(geometry);
    if (!entry) {
      entry = {data:topology(geometry),users:0};
      cache.set(geometry,entry);
    }
    entry.users++;
    const {data} = entry;
    const group = new Group();
    if (data.scale) group.scale.copy(data.scale);
    for (const mat of [solid,hidden]) {
      const stroke = edgeObject(Mesh,data.instances,mat,3);
      // Extensions can enter the viewport even when the underlying edge is off screen.
      stroke.frustumCulled = false;
      group.add(stroke);
    }
    group.add(edgeObject(LineSegments,data.blueprint,plan,1),edgeObject(LineSegments,data.blueprint,hiddenPlan,1));
    const highlight = new Group();
    highlight.add(edgeObject(Mesh,data.selection,selected,4),edgeObject(Mesh,data.selection,selectedHidden,4));
    highlight.visible = false;
    group.add(highlight);
    let disposed = false;
    return {
      group, setSelected(value) { highlight.visible = value; },
      dispose() {
        if (disposed) return;
        disposed = true;
        group.removeFromParent();
        if (--entry.users === 0) {
          data.dispose();
          cache.delete(geometry);
        }
      }
    };
  }

  setAppearance({style:'hatched'});
  return {forGeometry,setAppearance,setViewport,dispose() {
    if (extendAnimation !== null) cancelAnimationFrame(extendAnimation);
    for (const mat of materials) mat.dispose();
  }};
}
