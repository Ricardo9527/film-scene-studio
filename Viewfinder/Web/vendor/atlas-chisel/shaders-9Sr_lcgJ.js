// World Labs Atlas, shaders-9Sr_lcgJ.js. Archived shader bodies and exports.
// The import below binds the archive's Three.js identifiers to Film Scene's renderer.
import {Color as e, Vector4 as t, BufferGeometry as n, Euler as r, Vector2 as i, Vector3 as a, ShaderMaterial as o} from '../three.module.js';
var s=`
  float screenDoorThreshold(vec2 fragCoord) {
    return fract(52.9829189 * fract(dot(fragCoord, vec2(0.06711056, 0.00583715))));
  }
`,c=`
  uniform vec3 uLensWarp;
  uniform vec2 uLensWarpCentre;

  float lensWarpScale(float reach, float d) {
    return (d + 1.0) / (d * sqrt(reach * reach + 1.0) + 1.0);
  }

  // Where a view slope lands after the warp, in the same units.
  vec2 lensWarpSlope(vec2 slope) {
    if (uLensWarp.x <= 0.0) return slope;
    vec2 local = slope - uLensWarpCentre;
    float reach = uLensWarp.z > 0.5 ? local.x : length(local);
    return uLensWarpCentre + local * lensWarpScale(reach, uLensWarp.x) * uLensWarp.y;
  }

  // How many times wider a line running along dir must be drawn for the warp to leave it
  // the width it was asked for: the warp's stretch along the line over its area.
  float lensWarpLineWidening(vec2 slope, vec2 dir) {
    if (uLensWarp.x <= 0.0) return 1.0;
    float d = uLensWarp.x;
    float zoom = uLensWarp.y;
    bool panini = uLensWarp.z > 0.5;
    vec2 local = slope - uLensWarpCentre;
    float reach = panini ? local.x : length(local);
    float q = sqrt(reach * reach + 1.0);
    float scale = lensWarpScale(reach, d);
    float falloff = -(d + 1.0) * d / (q * (d * q + 1.0) * (d * q + 1.0));
    float gx = falloff * local.x;
    float gy = panini ? 0.0 : falloff * local.y;
    float a = zoom * (scale + local.x * gx);
    float b = zoom * local.x * gy;
    float c = zoom * local.y * gx;
    float e = zoom * (scale + local.y * gy);
    vec2 along = normalize(dir);
    return length(vec2(a * along.x + b * along.y, c * along.x + e * along.y)) /
      max(abs(a * e - b * c), 1e-6);
  }
`,l={value:new a(0,1,0)},u={value:new i},d=`
  uniform vec3 uDepthFade;

  float depthFadeKeep(vec2 worldXZ) {
    // An empty range has no edge to ease across: smoothstep(e, e, x) is undefined.
    if (uDepthFade.x <= 0.0 || uDepthFade.z <= uDepthFade.y) return 1.0;
    return 1.0 - uDepthFade.x * smoothstep(uDepthFade.y, uDepthFade.z, length(worldXZ));
  }

  // What is kept halfway through the fade, for the ground under what fades:
  // one tone at every depth, so it neither outshines the shapes standing on it
  // nor goes out under a camera looking straight down.
  float depthFadeMiddle() {
    return 1.0 - 0.5 * uDepthFade.x;
  }
`,f={value:new a(0,0,1)},p={value:new e},m=`
  // Minor and major differ in alpha rather than thickness: a thicker line is two
  // pixels of aliasing at a grazing angle, while alpha survives the same view and
  // cross-fades with a scalar mix.
  const float GRID_MINOR_ALPHA = 0.35;
  const float GRID_MAJOR_ALPHA = 1.0;

  float gridLineCoverage(vec2 gridPosition, float spacing, float weight) {
    vec2 cells = gridPosition / spacing;
    vec2 cellsPerPixel = max(fwidth(cells), vec2(1e-8));
    vec2 pixelsToLine = abs(fract(cells - 0.5) - 0.5) / cellsPerPixel;
    float coverage = 1.0 - min(min(pixelsToLine.x, pixelsToLine.y), 1.0);

    // Once a cell spans a pixel or two the pattern is under-sampled and turns to
    // moire. Keyed off this set's own derivative rather than the chosen level, so
    // it holds in the far field of a grazing view where a single reference point
    // under-reports density, and so a set's fade does not depend on which of the
    // three slots it currently occupies.
    float pixelsPerCell = 1.0 / max(cellsPerPixel.x, cellsPerPixel.y);
    float resolvable = smoothstep(1.5, 4.0, pixelsPerCell);

    return coverage * weight * resolvable;
  }

  // A dot at each lattice intersection, rather than a line wherever either axis
  // is near one. Same construction as far as the per-axis pixel distance: what
  // differs is combining the two. The line takes whichever axis is nearer, so a
  // fragment on one line qualifies; a dot takes the LENGTH of the pair, so only
  // a fragment near a crossing does.
  //
  // Sized in pixels, so a dot is the same mark at every camera and does not
  // stretch as the plane turns away. Carries the same resolvability guard: once
  // the spacing is a pixel or two the field is under-sampled and would turn to
  // moire.
  float gridDotCoverage(vec2 gridPosition, float spacing, float radiusPixels) {
    vec2 cells = gridPosition / spacing;
    vec2 cellsPerPixel = max(fwidth(cells), vec2(1e-8));
    vec2 pixelsToLine = abs(fract(cells - 0.5) - 0.5) / cellsPerPixel;
    float coverage = 1.0 - min(length(pixelsToLine) / radiusPixels, 1.0);

    float pixelsPerCell = 1.0 / max(cellsPerPixel.x, cellsPerPixel.y);
    return coverage * smoothstep(1.5, 4.0, pixelsPerCell);
  }

  // Contours read one axis where the grid reads two, and they combine what they
  // find differently: the grid takes whichever of x and z is nearer a line and
  // judges resolvability by the coarser of the two, which has no meaning for a
  // single axis. Sharing the body would mean carrying that choice through a
  // parameter for the sake of four lines.
  float contourCoverage(float height, float spacing, float weight) {
    float bands = height / spacing;
    float bandsPerPixel = max(fwidth(bands), 1e-8);
    float pixelsToLine = abs(fract(bands - 0.5) - 0.5) / bandsPerPixel;
    float coverage = 1.0 - min(pixelsToLine, 1.0);
    float resolvable = smoothstep(1.5, 4.0, 1.0 / bandsPerPixel);
    return coverage * weight * resolvable;
  }

  // One contour, at a height asked for rather than at every multiple of an
  // interval. A pixel wide wherever the surface crosses it, however steeply.
  float contourBand(float height, float target) {
    float perPixel = max(fwidth(height), 1e-8);
    return 1.0 - min(abs(height - target) / perPixel, 1.0);
  }

  // Contours of constant world height, spaced and weighted like the grid so a
  // metre across the ground and a metre up it are drawn as the same distance.
  float contourLines(float height, float spacing, float blend) {
    float emerging = contourCoverage(height, spacing * 0.1, GRID_MINOR_ALPHA * blend);
    float minor = contourCoverage(height, spacing, mix(GRID_MINOR_ALPHA, GRID_MAJOR_ALPHA, blend));
    float major = contourCoverage(height, spacing * 10.0, GRID_MAJOR_ALPHA);
    return max(max(emerging, minor), major);
  }

  // As blend reaches 1 the caller drops cellSize a decade and the three sets
  // shift roles. That is invisible only because each set's weight at the top of
  // the blend equals the weight of the set that replaces it at the bottom: the
  // emerging set reaches GRID_MINOR_ALPHA, and the minor set has crossfaded all
  // the way to GRID_MAJOR_ALPHA by then.
  float gridLines(vec2 gridPosition, float cellSize, float blend) {
    float emerging = gridLineCoverage(gridPosition, cellSize * 0.1, GRID_MINOR_ALPHA * blend);
    float minor = gridLineCoverage(gridPosition, cellSize, mix(GRID_MINOR_ALPHA, GRID_MAJOR_ALPHA, blend));
    float major = gridLineCoverage(gridPosition, cellSize * 10.0, GRID_MAJOR_ALPHA);
    // max, not a sum: the coarser sets' lines are a subset of the finer sets',
    // so adding them would both over-brighten every tenth line and break the
    // hand-over above.
    return max(max(emerging, minor), major);
  }
`,h={themeColors:!1,ink:`#000000`,paper:`#ffffff`,lightRotation:{x:-22.9,y:20.3,z:0},lightLock:{pitch:!1,roll:!1,yaw:!1},surfaceLightRotation:{x:-22.9,y:20.3,z:0},surfaceLightLock:{pitch:!1,roll:!1,yaw:!1},ambient:.35,exposure:1.5,surfaceWeight:.57,midGrey:.55,toneMin:0,toneMax:1,rim:0,rimWidth:.01,faceCull:1,faceCullPower:2,faceCullSpace:`light`,spacingPixels:4,thicknessPixels:2,angleStep:10,angle:4.07,facetLock:1,paperFromSurface:1,inkStrength:1,surfaceLight:1},ee=`light-dark(var(--color-gray-100), var(--color-gray-900))`,te=`light-dark(var(--color-gray-900), var(--color-gray-200))`,g=`
  varying vec2 vHatchProjection;
`,_=`
  // x is the vertical focal term, 1 / tan(fovY / 2) for a perspective lens and
  // 2 / frustum height for an orthographic one; y is -1 for perspective and 0
  // for orthographic, which is the only per-camera fact the scale still needs.
  vHatchProjection = vec2(projectionMatrix[1][1], -projectionMatrix[2][3]);
`,v=`
  ${c}
  uniform float uHatchStrength;
  uniform vec3 uHatchPaper;
  uniform vec3 uHatchInk;
  uniform vec3 uHatchLight;
  uniform float uHatchAmbient;
  uniform float uHatchSurfaceLight;
  uniform float uHatchFromBehind;
  uniform vec3 uSurfaceLight;
  uniform float uHatchExposure;
  uniform float uHatchSurfaceWeight;
  uniform float uHatchMidGrey;
  uniform vec2 uHatchToneRange;
  uniform float uHatchRim;
  uniform float uHatchRimWidth;
  uniform float uHatchSpacingPixels;
  uniform float uHatchPixelHeight;
  uniform float uHatchPixelRatio;
  uniform vec2 uHatchFaceCull;
  uniform float uHatchFaceCullLight;
  varying vec2 vHatchProjection;
  uniform float uHatchThickness;
  uniform float uHatchAngleStep;
  uniform float uHatchAngle;
  uniform float uHatchFacetLock;
  uniform float uHatchPaperFromSurface;
  uniform float uHatchInkStrength;
  uniform float uHatchOver;


  float hatchLuma(vec3 color) {
    return dot(color, vec3(0.299, 0.587, 0.114));
  }

  // How much ink one fragment takes, from the tone and where it falls in the
  // stroke cycle. width is how many radians of that cycle the fragment spans,
  // which is what antialiases the stroke edge -- and what says when the strokes
  // have become finer than the pixels can carry, at which point the surface
  // falls back to its flat tone rather than aliasing into moire.
  float hatchCoverage(float tone, float phase, float thickness, float width) {
    float wave = 0.5 + 0.5 * sin(phase);
    float filled = (wave + thickness) * tone;
    float soft = clamp(width * 0.5, 0.01, 0.5);
    float line = smoothstep(0.5 - soft, 0.5 + soft, filled);
    float resolved = 1.0 - smoothstep(1.0, 3.0, width);
    return 1.0 - mix(clamp(tone, 0.0, 1.0), line, resolved);
  }

  // Redraw a shaded colour as ink on paper. viewPosition is where the fragment
  // is in view space, which is what the strokes are laid out in: they keep a
  // fixed world size and turn with the camera, so they sit ON the surface
  // rather than sliding across it like a screen door.
  //
  // The dark scheme needs no separate mapping. Its paper is dark and its ink
  // light, so the same coverage draws the negative of the same drawing.
  vec3 hatchShade(vec3 surfaceColor, vec3 viewNormal, vec3 viewDir, vec3 viewPosition, vec3 paper, vec3 ink) {
    vec3 n = normalize(viewNormal);
    // abs() throughout, for the reason the fresnel term takes it: a double-sided
    // surface seen from behind has its normal pointing away, and a signed dot
    // would ink the whole of it.
    float facing = abs(dot(n, normalize(viewDir)));
    // The light, wrapped round the whole shape so the strokes gain weight
    // evenly from the lit side to the far one, and read off the surface's own
    // normal: a face seen from behind or through another keeps the light its
    // shape has, and neither the winding nor a smoothed normal near a
    // silhouette can flip it. A lightening etch takes the light from the
    // opposite side, so its strokes go where the light falls.
    float toLight = dot(n, normalize(uHatchLight));
    float lambert = 0.5 + 0.5 * (uHatchFromBehind > 0.5 ? -toLight : toLight);

    // The light carries the tone and the surface's own grey biases it, rather
    // than the two being multiplied outright: the editor's palette is dark
    // enough in both schemes that its luma alone drives every surface to solid
    // ink, and the reading that matters is which way the surface is turned.
    float lit = mix(uHatchAmbient, 1.0, lambert);
    float value = mix(1.0, hatchLuma(surfaceColor) / max(uHatchMidGrey, 1e-4), uHatchSurfaceWeight);
    float tone = clamp(lit * value * uHatchExposure, 0.0, 1.0);
    tone = mix(uHatchToneRange.x, uHatchToneRange.y, tone);
    // The silhouette crowds its strokes together, which is what draws the
    // shape's edge without an outline pass being asked for one.
    // Each of the branches below is an exact no-op at its parameter's off
    // value -- pow(x, 0.0) is 1, mix(a, b, 0.0) is a, and a zero amplitude adds
    // zero -- so they buy back the work without changing a pixel. Every test is
    // on a uniform, so the flow stays uniform.
    if (uHatchRim > 0.0) tone *= pow(smoothstep(0.0, uHatchRimWidth, facing), uHatchRim);

    // How many CSS pixels one world unit of this fragment spans, taken
    // from the lens's own projection: the FOV slider, a zoom and the switch to
    // an orthographic view all change that number, and strokes measured in
    // anything but pixels change weight whenever the user reframes. The
    // perspective divide is folded in by the flag rather than branched on, so
    // an orthographic camera -- which has no divide -- takes the same path.
    float depth = max(-viewPosition.z, 1e-3);
    float divisor = mix(1.0, depth, vHatchProjection.y);
    float pixelsPerUnit = vHatchProjection.x * 0.5 * uHatchPixelHeight / divisor;
    // Strokes per world unit, measured in pixels; see spacingPixels.
    float frequency = 6.2831853 * pixelsPerUnit / max(uHatchSpacingPixels, 1e-3);
    vec2 raw = viewPosition.xy * frequency;
    // In a perspective lens raw is the fragment's place on screen, in stroke cycles. A lens
    // warp moves that place after the render, so the strokes are laid out on where it lands
    // instead, and the frame on screen shows them at the spacing set. An orthographic lens is
    // never warped.
    if (uLensWarp.x > 0.0 && vHatchProjection.y > 0.5) {
      raw = lensWarpSlope(viewPosition.xy / depth) * depth * frequency;
    }
    // Measured before the rotation, which is quantized and therefore jumps from
    // facet to facet: a derivative taken after it spikes along every seam.
    float width = max(length(fwidth(raw)), 1e-6) * uHatchPixelRatio;

    float a = floor(atan(n.y, n.x) * uHatchAngleStep + 0.5) / max(uHatchAngleStep, 1e-4);
    // How head-on the FACE is, read off its own normal rather than off this
    // fragment's view direction.
    //
    // The facing term varies across a face -- the view direction does -- so scaling
    // the angle by it turned the strokes a little at every pixel, and a large
    // flat surface beat against itself into rings centred where it squares up
    // to the camera. The moire guard could not answer for it either: the
    // derivative below is taken before the rotation, on purpose, so it never
    // saw the frequency the rotation was adding.
    //
    // A flat face has one normal, so this is one value across the whole of it.
    // A curved one still varies, which is right -- there the strokes follow the
    // curvature rather than a facet.
    // Below 1, as smoothstep is undefined where its edges meet.
    a *= 1.0 - smoothstep(min(uHatchFacetLock, 0.999), 1.0, abs(n.z));
    a += 1.5707963 + uHatchAngle;
    float s = sin(a);
    float c = cos(a);
    vec2 coords = mat2(c, -s, s, c) * raw;

    float coverage = hatchCoverage(tone, coords.x, uHatchThickness, width) * uHatchInkStrength;
    // The marks belong to the edges. Laid evenly over a face that is squarely
    // in view they read as a texture ON the surface rather than as shading OF
    // it, so a front-facing fragment gives them back in the amount the cull
    // asks for and what is left is the crowding at the silhouette.
    if (uHatchFaceCull.x > 0.0) {
      // Against the light, by how far the face is turned to it: a lit face is
      // cleared and the strokes gain weight toward the far side, so a ball
      // wears them as a falloff and not as a band at the terminator.
      float squareness = uHatchFaceCullLight > 0.5 ? lambert : facing;
      coverage *= mix(1.0, pow(max(1.0 - squareness, 0.0), uHatchFaceCull.y), uHatchFaceCull.x);
    }

    vec3 base = mix(paper, surfaceColor, uHatchPaperFromSurface);
    float cover = clamp(coverage, 0.0, 1.0);
    // Laid as a blended overlay lays its ink, in display space, at the strength
    // the caller is about to mix this in by. Mixed in linear light, the same
    // coverage of a light ink reads several times brighter. The answer is the
    // one that lands the caller's linear mix on that overlay.
    if (uHatchOver > 0.5) {
      float strength = max(uHatchStrength, 1e-4);
      vec3 laid = mix(
        sRGBTransferOETF(vec4(base, 1.0)).rgb,
        sRGBTransferOETF(vec4(ink, 1.0)).rgb,
        cover * strength
      );
      return base + (sRGBTransferEOTF(vec4(laid, 1.0)).rgb - base) / strength;
    }
    return mix(base, ink, cover);
  }
`,y={value:1},b={value:new a(0,0,1)},x={value:new a(0,0,1)};function S(){let t={uHatchStrength:{value:0},uHatchPaper:{value:new e(16777215)},uHatchInk:{value:new e(0)},uHatchLight:b,uSurfaceLight:x,uHatchFromBehind:{value:0},uHatchAmbient:{value:0},uHatchSurfaceLight:{value:0},uHatchExposure:{value:1},uHatchSurfaceWeight:{value:0},uHatchMidGrey:{value:.18},uHatchToneRange:{value:new i(0,1)},uHatchRim:{value:1},uHatchRimWidth:{value:.25},uHatchSpacingPixels:{value:5},uHatchPixelHeight:{value:1e3},uHatchPixelRatio:y,uHatchFaceCull:{value:new i},uHatchFaceCullLight:{value:0},uHatchThickness:{value:.9},uHatchAngleStep:{value:4},uHatchAngle:{value:0},uHatchFacetLock:{value:.8},uHatchPaperFromSurface:{value:0},uHatchOver:{value:0},uHatchInkStrength:{value:1},uLensWarp:l,uLensWarpCentre:u};return T(t,h),t}var C=Math.PI/180,ne=new r;function w({x:e,y:t,z:n},r){return r.set(0,0,1).applyEuler(ne.set(e*C,t*C,n*C,`YXZ`))}function re(e,t){let n=e=>Math.round(e/C*10)/10;return{x:n(-Math.atan2(t,Math.hypot(e,1))),y:n(Math.atan2(e,1)),z:0}}function T(e,t){w(t.lightRotation,e.uHatchLight.value),w(t.surfaceLightRotation,e.uSurfaceLight.value),e.uHatchAmbient.value=t.ambient,e.uHatchExposure.value=t.exposure,e.uHatchSurfaceLight.value=t.surfaceLight,e.uHatchSurfaceWeight.value=t.surfaceWeight,e.uHatchMidGrey.value=t.midGrey,e.uHatchToneRange.value.set(t.toneMin,t.toneMax),e.uHatchRim.value=t.rim,e.uHatchRimWidth.value=t.rimWidth,e.uHatchFaceCull.value.set(t.faceCull,t.faceCullPower),e.uHatchFaceCullLight.value=+(t.faceCullSpace===`light`),e.uHatchSpacingPixels.value=t.spacingPixels,e.uHatchThickness.value=E(t.thicknessPixels,t.spacingPixels),e.uHatchAngleStep.value=t.angleStep,e.uHatchAngle.value=t.angle,e.uHatchFacetLock.value=t.facetLock,e.uHatchPaperFromSurface.value=t.paperFromSurface,e.uHatchInkStrength.value=t.inkStrength}function E(e,t){let n=Math.min(Math.max(e/Math.max(t,.001),0),1);return .5*Math.sin((.5-n)*Math.PI)}function ie(e,t){let n=.5-Math.asin(Math.min(Math.max(2*e,-1),1))/Math.PI;return Math.round(n*t*20)/20}var D=`
  ${g}
  uniform float uQuadSize;
  varying vec2 vGridPosition;
  varying vec3 vViewNormal;
  varying vec3 vViewPosition;

  void main() {
    // The quad is laid into XZ here rather than by rotating the mesh, so the
    // grid coordinate and the world's XZ share one orientation and the caller
    // has no sign convention to get wrong.
    vGridPosition = position.xy * uQuadSize;
    vec4 viewPosition = modelViewMatrix * vec4(vGridPosition.x, 0.0, vGridPosition.y, 1.0);
    // The plane's normal is +Y everywhere, so it is stated here rather than read
    // from the geometry: the quad's own normals point along +Z before the shader
    // lays it flat, and the fill's ramp needs the normal of the surface actually
    // drawn.
    vViewNormal = normalize(normalMatrix * vec3(0.0, 1.0, 0.0));
    vViewPosition = viewPosition.xyz;
    ${_}
    gl_Position = projectionMatrix * viewPosition;
  }
`,O=`
  ${m}
  ${s}
  ${v}
  ${d}
  uniform float uDepthFadeOn;
  uniform vec3 uDepthFadeColor;
  uniform float uBlend;
  uniform float uCellSize;
  uniform vec3 uColor;
  uniform vec3 uEdgeColor;
  uniform vec3 uFillColor;
  uniform float uFadeStart;
  uniform float uFadeEnd;
  uniform float uOpacity;
  uniform float uSolid;
  uniform float uInnerContrast;
  uniform vec3 uUnderColor;
  varying vec2 vGridPosition;
  varying vec3 vViewNormal;
  varying vec3 vViewPosition;

  // How far the underside pulls toward uUnderColor. Short of 1 so the grid still
  // reads as the grid rather than as an error state: this is telling the user
  // which side of the floor they are on, not that something is wrong.
  const float UNDER_TINT = 0.75;

  void main() {
    float alpha = gridLines(vGridPosition, uCellSize, uBlend);

    // The floor's own falloff, on the floor's own radii, measured from the world
    // origin exactly as it measures it -- so the lines stop where the surface
    // stops and the two read as one edge rather than as two circles. Radial
    // distance is the only thing deciding whether a line is drawn: how a surface
    // is angled says nothing about whether the user wants to see it, and a term
    // that reads the angle takes the grid away exactly when the view is flat
    // enough to need it most. What the lines do at a grazing angle is left to
    // the resolvability guard in gridLines, which fades a set once its own cells
    // stop spanning pixels -- measured where the under-sampling happens rather
    // than inferred from the pose.
    float reach = 1.0 - smoothstep(uFadeStart, uFadeEnd, length(vGridPosition));
    alpha *= reach * uOpacity;

    // The plane is the floor, so one of its faces is exactly the case of standing
    // under it. Taking that from the winding rather than from a uniform costs no
    // state to keep in step, and stays right on the frame the camera crosses y=0
    // and for a camera below the plane looking up at it. The quad is laid into XZ
    // by the vertex shader, which leaves its front face pointing down, so it is
    // the front face that is seen from below.
    vec3 color = mix(uColor, uUnderColor, gl_FrontFacing ? UNDER_TINT : 0.0);

    // Lines alone: the fill is off, so the quad carries nothing but the grid and
    // every pixel between the lines belongs to whatever is behind it.
    if (uSolid < 0.5) {
      if (alpha <= 0.0) discard;
      gl_FragColor = vec4(color, alpha);
      #include <colorspace_fragment>
      return;
    }

    // The fill and the lines are one surface, which is the whole point of
    // drawing them here rather than on a second quad at the same height: two
    // coplanar surfaces cannot be ordered by a depth buffer, and every nudge
    // that made one win was a number tuned against the other.
    //
    // Seen from below the floor thins to a fifth instead of sealing the scene
    // over the camera: enough surface to say the ground is there, open enough to
    // keep working through. Front-facing IS from below here, since the vertex
    // shader lays the quad flat rather than the mesh being rotated -- the
    // opposite of the winding the floor's own material read.
    float coverage = reach;
    if (gl_FrontFacing) coverage = min(coverage, 0.2);

    // Where the fill has dithered away the lines still stand, so the grid keeps
    // running out to its own fade rather than ending at the floor's stipple.
    //
    // Dithered rather than blended: with a floor under them this material is
    // opaque, so an alpha written here would be dropped by the blender and
    // every line in the fade band would come out at full strength against the
    // sky -- a hard ragged edge where the grid should be dissolving. The house
    // fade is a screen-door discard for exactly this reason, and the lines take
    // it on the same terms the fill does.
    if (coverage < screenDoorThreshold(gl_FragCoord.xy)) {
      if (alpha < screenDoorThreshold(gl_FragCoord.xy)) discard;
      gl_FragColor = vec4(color, 1.0);
      #include <colorspace_fragment>
      return;
    }

    // The staged meshes' fresnel, which on a plane is a distance ramp: the fill
    // pools under the camera and hands over to the edge colour where the surface
    // turns edge-on.
    //
    // The direction to the camera is taken per fragment, not interpolated from
    // the vertices: the quad's four corners lie past the fade, and their
    // directions average out to straight overhead across the middle. That drew
    // the whole floor face-on, lighter than the terrain meeting it wherever the
    // fill and rim differ.
    vec3 viewDir = isOrthographic ? vec3(0.0, 0.0, 1.0) : normalize(-vViewPosition);
    float facing = abs(dot(normalize(vViewNormal), viewDir));
    float fresnel = pow(1.0 - facing, 2.0);
    // As the staged meshes draw it: the rim keeps its colour, and the face is
    // set off from it by the contrast.
    vec3 inner = clamp(mix(uEdgeColor, uFillColor, uInnerContrast), 0.0, 1.0);
    vec3 fill = mix(inner, uEdgeColor, fresnel);
    // The key light on the floor, as the surfaces standing on it take it.
    if (uHatchSurfaceLight > 0.0) {
      float lit = 0.5 + 0.5 * dot(normalize(vViewNormal), normalize(uSurfaceLight));
      lit *= lit;
      fill *= mix(1.0, mix(uHatchAmbient, 1.0, lit), uHatchSurfaceLight);
    }
    // Inked under the lines, not over them: the grid rules the world and the
    // hatch draws the floor, and a ruled line that hatched with the surface
    // would stop being a measurement.
    if (uHatchStrength > 0.0) {
      fill = mix(
        fill,
        hatchShade(fill, vViewNormal, viewDir, vViewPosition, uHatchPaper, uHatchInk),
        uHatchStrength
      );
    }
    // The shapes standing on it fade with depth toward the backdrop, and a floor
    // in their color at full tone is the brightest thing in the view. It takes
    // the middle of their fade. The lines are laid after and keep their strength.
    if (uDepthFadeOn > 0.5) fill = mix(uDepthFadeColor, fill, depthFadeMiddle());
    // Opaque: composited here rather than blended by the pipeline, so the floor
    // still writes depth and still hides what is buried in it. Mixed in sRGB,
    // which is where the blender lays the lines with no floor, so they read at
    // the same strength either way.
    vec3 laid = mix(sRGBTransferOETF(vec4(fill, 1.0)).rgb, sRGBTransferOETF(vec4(color, 1.0)).rgb, alpha);
    gl_FragColor = vec4(sRGBTransferEOTF(vec4(laid, 1.0)).rgb, 1.0);
    // A ShaderMaterial gets no output conversion of its own, so a colour resolved
    // from a CSS token would land in the sRGB framebuffer still linear.
    #include <colorspace_fragment>
  }
`;function k(){return new o({uniforms:{uBlend:{value:0},uCellSize:{value:1},uColor:{value:new e(16777215)},uEdgeColor:{value:new e(16777215)},uFadeStart:{value:50},uFadeEnd:{value:100},uFillColor:{value:new e(16777215)},uOpacity:{value:1},uQuadSize:{value:1},uSolid:{value:0},uInnerContrast:{value:1},uUnderColor:{value:new e(16711680)},uDepthFade:f,uDepthFadeOn:{value:0},uDepthFadeColor:p,...S()},vertexShader:D,fragmentShader:O,transparent:!0,depthWrite:!1,polygonOffset:!0,polygonOffsetFactor:2,polygonOffsetUnits:4,side:2,toneMapped:!1,fog:!1})}function ae(e,t){let n=+!!t;e.uniforms.uSolid.value!==n&&(e.uniforms.uSolid.value=n,e.transparent=!t,e.depthWrite=t,e.needsUpdate=!0)}var A=`alphaCutout`,oe=252.45,se=256,ce=3e4,le=.5,j=new t(0,0,0,1),M=new WeakMap,N=new WeakMap;function ue(e){let n=P(e);return!n||!pe(n.map,n.channel)?null:{channel:new t().setComponent(n.channel,1),map:n.map,threshold:n.alphaTest>0?n.alphaTest:le}}function de(e){let t=P(e);return t&&t.map.image===null?t.map:null}function fe(e,t){let n=performance.now()+ce,r=()=>{e.every(e=>e.image!==null)?t():performance.now()<n&&requestAnimationFrame(r)};requestAnimationFrame(r)}function P(e){if(Array.isArray(e))return null;let{alphaMap:t,map:n}=e;if(e.alphaTest<=0&&!e.transparent)return null;let r=t??n;return r?{alphaTest:e.alphaTest,channel:t?1:3,map:r}:null}function pe(e,t){let n=M.get(e);if(n!==void 0)return n;if(e.image===null)return!1;let r=F(e.image,t);return M.set(e,r),r}function F(e,t){if(!(e instanceof HTMLImageElement||e instanceof HTMLCanvasElement||typeof ImageBitmap<`u`&&e instanceof ImageBitmap)||e.width===0||e.height===0)return!1;let n=Math.min(1,se/Math.max(e.width,e.height)),r=document.createElement(`canvas`);r.width=Math.max(1,Math.round(e.width*n)),r.height=Math.max(1,Math.round(e.height*n));let i=r.getContext(`2d`,{willReadFrequently:!0});if(!i)return!1;i.drawImage(e,0,0,r.width,r.height);let{data:a}=i.getImageData(0,0,r.width,r.height);for(let e=t;e<a.length;e+=4)if(a[e]<oe)return!0;return!1}function I(){return{uCutoutChannel:{value:j.clone()},uCutoutMap:{value:null},uCutoutThreshold:{value:0}}}function L(e,t){R(e.uniforms,t),t!==null!=(e.defines.USE_ALPHA_CUTOUT!==void 0)&&(t?e.defines.USE_ALPHA_CUTOUT=``:delete e.defines.USE_ALPHA_CUTOUT,e.needsUpdate=!0)}function R(e,t){e.uCutoutMap.value=t?.map??null,e.uCutoutChannel.value.copy(t?.channel??j),e.uCutoutThreshold.value=t?.threshold??0}function z(e){let{geometry:t,material:n}=e,r=t?.userData[A];return!r||!n||Array.isArray(n)||n.defines?.USE_ALPHA_CUTOUT===void 0?null:r}function B(e){let t=e.geometry;if(z(e)===null)return t;let r=N.get(t);if(r)return r;let i=t.getAttribute(`cutout`),a=t.getIndex(),o=a?a.count:i.count,s=e=>a?a.getX(e):e,c=[];for(let e=0;e+2<o;e+=3){let t=[s(e),s(e+1),s(e+2)];t.every(e=>i.getX(e)===0)&&c.push(...t)}let l=new n;for(let[e,n]of Object.entries(t.attributes))l.setAttribute(e,n);return l.setIndex(c),N.set(t,l),t.addEventListener(`dispose`,()=>l.dispose()),l}var V=`
  #ifdef USE_ALPHA_CUTOUT
  attribute float cutout;
  varying vec2 vCutoutUv;
  varying float vCutout;
  #endif
`,H=`
  #ifdef USE_ALPHA_CUTOUT
  vCutoutUv = uv;
  vCutout = cutout;
  #endif
`,U=`
  #ifdef USE_ALPHA_CUTOUT
  uniform sampler2D uCutoutMap;
  uniform vec4 uCutoutChannel;
  uniform float uCutoutThreshold;
  varying vec2 vCutoutUv;
  varying float vCutout;
  #endif
`,W=`
  #ifdef USE_ALPHA_CUTOUT
  if (vCutout > 0.5 && dot(texture2D(uCutoutMap, vCutoutUv), uCutoutChannel) < uCutoutThreshold) discard;
  #endif
`,me=`
  ${g}
  ${V}
  #include <skinning_pars_vertex>
  uniform bool uIsOrthographic;
  varying vec3 vViewNormal;
  varying vec3 vViewDir;
  varying vec3 vViewPosition;
  varying float vWorldY;
  varying vec2 vWorldXZ;
  varying float vWorldUp;
  varying vec2 vLocalXZ;
  #ifdef USE_INSTANCING_COLOR
    varying float vSlotHover;
  #endif
  varying float vTakesRoads;

  void main() {
    // three derives USE_SKINNING from object.isSkinnedMesh, so every skinning
    // chunk below expands to nothing for a plain Mesh and the program it
    // compiles is byte for byte the one it compiled before. The normal takes
    // the pose too, or a bent limb would light off its bind-pose orientation.
    #include <beginnormal_vertex>
    #include <skinbase_vertex>
    #include <skinnormal_vertex>
    #include <begin_vertex>
    #include <skinning_vertex>
    // three defines USE_INSTANCING from object.isInstancedMesh the same way it
    // derives USE_SKINNING, and declares instanceMatrix in the prefix; without
    // this fold every slot of an instanced batch draws at the mesh's own origin.
    #ifdef USE_INSTANCING
      transformed = (instanceMatrix * vec4(transformed, 1.0)).xyz;
      objectNormal = mat3(instanceMatrix) * objectNormal;
    #endif
    // A batch's instance colour is its slots' hover (\`lightSlots\`), only
    // while one is lit; red alone carries it.
    #ifdef USE_INSTANCING_COLOR
      vSlotHover = instanceColor.r;
    #endif
    // Split from the usual modelViewMatrix product so the world position is
    // available on its own. Taken after skinning, so a posed limb reports where
    // it actually is rather than where it binds.
    vec4 worldPosition = modelMatrix * vec4(transformed, 1.0);
    vWorldY = worldPosition.y;
    vWorldXZ = worldPosition.xz;
    // The node's own frame, so a footprint fade stays centred on the shape and
    // holds still when the node is moved or turned.
    vLocalXZ = position.xz;
    // An instanced batch (a terrain's rubble) shares this material, but its
    // position is each rock's own frame, not the terrain's, so the road mask
    // would land on the rocks at random.
    vTakesRoads = 1.0;
    #ifdef USE_INSTANCING
      vTakesRoads = 0.0;
    #endif
    vec4 viewPosition = viewMatrix * worldPosition;
    // How level the surface is, for the grid below. World space rather than
    // view: whether a face is ground does not depend on where it is looked at
    // from.
    vWorldUp = normalize(mat3(modelMatrix) * objectNormal).y;
    vViewNormal = normalize(normalMatrix * objectNormal);
    // Perspective: direction surface -> camera (camera at view-space origin).
    // Orthographic: constant view direction down +Z in view space.
    vViewDir = uIsOrthographic ? vec3(0.0, 0.0, 1.0) : normalize(-viewPosition.xyz);
    vViewPosition = viewPosition.xyz;
    ${_}
    ${H}
    gl_Position = projectionMatrix * viewPosition;
  }
`,he=`
  ${s}
  ${m}
  ${v}
  ${U}
  uniform vec3 uFillColor;
  uniform vec3 uEdgeColor;
  uniform vec3 uHoverFillColor;
  uniform vec3 uHoverEdgeColor;
  // three marks instance colour in the fragment as USE_COLOR; this material
  // takes no vertex colours, so here it means a slot's hover.
  #ifdef USE_COLOR
    varying float vSlotHover;
  #endif
  uniform float uMinOpacity;
  uniform float uMaxOpacity;
  uniform float uPower;
  uniform float uInnerContrast;
  uniform float uCoverage;
  uniform vec3 uGroundFillColor;
  uniform vec3 uGroundEdgeColor;
  uniform float uGroundBlendBase;
  uniform float uGroundBlendTop;
  uniform float uGroundBlendStrength;
  uniform vec3 uGridColor;
  uniform float uGridCellSize;
  uniform float uGridBlend;
  uniform float uGridOpacity;
  uniform float uContourOpacity;
  uniform float uFootprintRadius;
  uniform float uDepthFadeOn;
  uniform vec3 uDepthFadeColor;
  ${d}
  uniform float uFootprintFade;
  uniform float uWaterLevel;
  uniform float uWaterLevelKnown;
  uniform sampler2D uWaterMask;
  uniform float uWaterMaskShown;
  uniform vec2 uWaterMaskOrigin;
  uniform vec2 uWaterMaskSpan;
  uniform sampler2D uRoadMask;
  uniform float uRoadMaskShown;
  uniform vec2 uRoadMaskOrigin;
  uniform vec2 uRoadMaskSpan;
  uniform float uSiteBase;
  uniform float uWaterDarken;
  uniform float uWaterFlatness;
  uniform float uWaterFloor;
  uniform float uWaterFloorFade;
  uniform float uHidesGroundContour;
  uniform float uProbeHeight;
  uniform vec2 uProbeCursor;
  uniform float uProbeRadius;
  uniform float uProbeStrength;
  uniform vec3 uProbeColor;
  uniform vec3 uContourColor;
  uniform vec3 uContourUnderColor;
  uniform bool uFlipSided;
  uniform float uHollowUnderside;
  uniform float uHollow;
  varying vec3 vViewNormal;
  varying vec3 vViewDir;
  varying vec3 vViewPosition;
  varying float vWorldY;
  varying vec2 vWorldXZ;
  varying float vWorldUp;
  varying vec2 vLocalXZ;
  varying float vTakesRoads;

  void main() {
    ${W}
    // abs() rather than gl_FrontFacing: three flips the winding for a BackSide
    // material, so a geometric back face still reports as front-facing and the
    // branch would leave its normal pointing away, reading as a full-surface rim
    // instead of a silhouette. The magnitude of the dot is side-independent.
    float facing = abs(dot(normalize(vViewNormal), normalize(vViewDir)));
    float fresnel = pow(1.0 - facing, uPower);
    float tint = fresnel;
    // Whether the reverse of this triangle is the side being looked at.
    //
    // gl_FrontFacing is the only per-fragment answer to that, so the BackSide
    // case is corrected rather than avoided: three draws that side with the
    // winding reversed, which makes the built-in report every geometric back
    // face as front. The interpolated normal cannot stand in for it -- smooth
    // shading turns it toward the camera near a silhouette, so a signed dot
    // flips several times across one face and paints in slivers.
    bool showsBack = uFlipSided ? gl_FrontFacing : !gl_FrontFacing;
    // Read from underneath, which a back face alone does not say: past a
    // ridge's silhouette a sliver of the far slope's underside wins a pixel
    // here and there, seen from above, and its contour came out red.
    // Hollow, the far side of every hill shows through by design, so nothing
    // there is a reading taken from the wrong side.
    bool readFromBelow = showsBack && cameraPosition.y < vWorldY && uHollow <= 0.0;
    // Toward the floor's own colours near y = 0, so a surface resting on the
    // ground plane meets it without a step. Both ENDPOINTS are lerped rather
    // than the finished colour, which leaves the fresnel term meaning one
    // thing; the ground plane shades by the same formula, so a flat shore --
    // whose normal points up, like the plane's -- lands on the floor's exact
    // value at the seam. A uniform at zero rather than a define, so every
    // fresnel material in the app still shares one compiled program.
    // Held outright below the base, then faded to the top. The hold is what
    // lets geometry sitting near the floor rather than exactly on it still meet
    // it cleanly, which is most of what a scene actually contains.
    // Where the surface is low ground, apart from whether it takes the floor's
    // colours there: the grid reads the one and the colour the other.
    float lowGround = uGroundBlendTop > uGroundBlendBase
      ? 1.0 - smoothstep(uGroundBlendBase, uGroundBlendTop, vWorldY)
      : 0.0;
    float ground = lowGround * uGroundBlendStrength;
    // How much this fragment reads as standing water. A DEM never says where
    // water is, but it does say where the ground is FLAT, and at site scale a
    // flat patch is a pond, a lake or a river -- the surface of standing water is
    // the one thing in a landscape with no slope at all. So flatness is the test,
    // and it finds the pond on a lot that no attribute in the file mentions.
    //
    // It is a heuristic, and it says so: a graded parking lot or a building pad
    // is flat too, and on 1 m lidar those will darken. At 10 m postings they are
    // mostly under a sample.
    //
    // Under the sea-level datum there is a second, exact test -- below zero IS
    // below sea level -- and the two are taken together.
    //
    // Computed here rather than after the fill, because the fill needs it: read
    // at a grazing angle a bay fills the screen with the rim tint, and a rim
    // colour darkened by half is still brighter than the land beside it. That is
    // what made the sea the brightest thing in the frame.
    float water = 0.0;
    // Kept apart from the water term because only this half is a boundary. The
    // flatness heuristic answers in shades over whole fields, and an edge term
    // built on it would wash a flat valley floor rather than draw a line around
    // a lake. A backtick in here would end the template literal this shader is
    // written inside, which is why none of these comments carry one.
    float submerged = 0.0;
    if (uWaterDarken > 0.0) {
      // Named levelness rather than the obvious word, which is a reserved
      // interpolation qualifier in GLSL: using it as a variable fails the whole
      // fragment shader, and that takes every terrain off screen. Nothing
      // compiles a shader in a test and neither the type checker nor the linter
      // reads inside a template literal, so this comment is the guard.
      float levelness = smoothstep(uWaterFlatness, 1.0, abs(vWorldUp));
      // Flat AND low. Flatness alone darkened farmland: a field rising three
      // centimetres in a metre is level to within two degrees, and there is a lot
      // more flat field in a window than there is pond. Water also sits at the
      // BOTTOM of a landscape, so the floor of the window is the other half of
      // the test, and the two together find the pond and leave the field alone.
      float low = 1.0 - smoothstep(uWaterFloor, uWaterFloor + uWaterFloorFade, vWorldY);
      // Biased just above the datum rather than centred on it, and narrow.
      // Measured on the bay at Fisherman's Wharf: open water there is NOT
      // flattened -- it runs from -1.08 m to -0.30 m over forty metres, sloping
      // up to eight percent in places. Centred on the datum, half the bay came
      // out half-submerged, and a term that wanders cannot say where the coast
      // is. A tide's worth of ripple is not something a block-out needs: what it
      // needs is one answer per fragment, water or not.
      submerged = uWaterLevelKnown > 0.0
        ? 1.0 - smoothstep(uWaterLevel - 0.1, uWaterLevel + 0.3, vWorldY)
        : 0.0;
      water = max(levelness * low, submerged);
      // Where a hydrography source has answered, that IS the answer about where
      // water is ALLOWED. Where the waterline runs is then the surface's own
      // height, which is what keeps the coast smooth: the mask is a grid of the
      // ground's cells, ten metres at a kilometre window, and an edge it decided
      // was an edge cut into ten-metre steps. This is per fragment.
      //
      // The band is half a metre and it is measured against the data: over the
      // bay at the Golden Gate 3DEP reads from -1.60 m to +0.01 m, so every wet
      // fragment is decisively under it and none of the open water comes out
      // half submerged. Above it the ground is ashore within a metre of rise.
      if (uWaterMaskShown > 0.0) {
        vec2 wet = vec2(
          (vLocalXZ.x - uWaterMaskOrigin.x) / uWaterMaskSpan.x,
          (uWaterMaskOrigin.y + vLocalXZ.y) / uWaterMaskSpan.y
        );
        float inside = step(0.0, wet.x) * step(wet.x, 1.0) * step(0.0, wet.y) * step(wet.y, 1.0);
        // Two channels: the height the water stands at, and whether it is
        // there. The level rides the mask because this shader's own idea of it
        // was SEA level, and inland that is nonsense -- at Pittsburgh sea level
        // sits 216 m below the site's zero, so the test could never fire and
        // three rivers went unshaded.
        vec3 stated = texture2D(uWaterMask, clamp(wet, 0.0, 1.0)).rgb;
        float allowed = stated.g * inside;
        float surface = uSiteBase + stated.r;
        // A waterline against a PLANE is a height: the sea and a lake stand
        // level, so where the ground rises through them the water stops, and
        // reading that per fragment is what keeps a coast off the mask's grid.
        //
        // A river does not stand level. It falls, and the survey maps its
        // surface, so its level here IS the ground beneath it -- and a height
        // tested against itself sits on its own knee and shades nothing, which
        // is exactly what Pittsburgh's three rivers did. There the mask alone
        // says where the water is, which is all it was ever able to say.
        float byHeight = 1.0 - smoothstep(surface, surface + 0.5, vWorldY);
        water = allowed * mix(1.0, byHeight, stated.b);
        submerged = water;
      }
    }

    // The same term drives colour and opacity, so the edge tint arrives exactly
    // where the surface firms up.
    //
    // Water reads through the same two endpoints as ground contact, and then
    // darkens from there. Multiplying the surface's own fill was not enough on
    // its own: the land beside it is inked -- contours and the grid -- and flat
    // water carries none of that, so an equal fill came
    // out the brightest thing in the frame the moment the floor was switched off
    // and the terrain stopped being pulled toward the floor's darker value.
    // Taking the floor's value directly is what makes water read the same
    // whether the floor is drawn or not.
    //
    // Water also gives up the rim tint: the rim says a surface is turning away
    // from the camera, which is a fact about a solid's silhouette and means
    // nothing on a sheet of water lying flat across the window.
    float sunk = max(ground, water);
    vec3 fillColor = uFillColor;
    vec3 rimColor = uEdgeColor;
    #ifdef USE_COLOR
      fillColor = mix(fillColor, uHoverFillColor, vSlotHover);
      rimColor = mix(rimColor, uHoverEdgeColor, vSlotHover);
    #endif
    vec3 edgeColor = mix(rimColor, uGroundEdgeColor, sunk);
    // The rim keeps its colour; the contrast is the face's, set off from it:
    // 0 draws the face in the rim's colour, 1 as filled, past 1 further apart.
    vec3 innerColor = clamp(
      mix(edgeColor, mix(fillColor, uGroundFillColor, sunk), uInnerContrast),
      0.0,
      1.0
    );
    vec3 color = mix(innerColor, edgeColor, tint * (1.0 - water));
    color = mix(color, color * (1.0 - uWaterDarken), water);
    // The roads laid on this terrain, painted from the face colour rather than
    // the rimmed one: a road lies flat on the ground it crosses, so it carries
    // no silhouette of its own. Asphalt reads darker than packed earth, which
    // is all that tells a road from a path at block-out.
    if (uRoadMaskShown > 0.0) {
      vec2 onRoad = (vLocalXZ - uRoadMaskOrigin) / uRoadMaskSpan;
      float within = step(0.0, onRoad.x) * step(onRoad.x, 1.0) * step(0.0, onRoad.y) * step(onRoad.y, 1.0);
      vec4 laid = texture2D(uRoadMask, clamp(onRoad, 0.0, 1.0));
      color = mix(color, innerColor * mix(0.78, 0.5, laid.b), laid.r * within * vTakesRoads);
    }
    // The key light on the surface itself, from the side the camera sees.
    if (uHatchSurfaceLight > 0.0) {
      vec3 facingNormal = normalize(vViewNormal) * (showsBack ? -1.0 : 1.0);
      float lit = 0.5 + 0.5 * dot(facingNormal, normalize(uSurfaceLight));
      lit *= lit;
      color *= mix(1.0, mix(uHatchAmbient, 1.0, lit), uHatchSurfaceLight);
    }
    // Redrawn as ink once the surface has finished shading itself, and before
    // the grid, the contours and the probe: those are lines of a known weight
    // about the world, and running them through the hatch would make the same
    // line mean two things.
    // Not on water: the strokes follow the land's light and folds, and laid over
    // a river they made it the same texture as the bank it runs between.
    if (uHatchStrength > 0.0) {
      vec3 inked = mix(
        color,
        hatchShade(color, vViewNormal, vViewDir, vViewPosition, uHatchPaper, uHatchInk),
        uHatchStrength
      );
      color = mix(color, inked, 1.0 - water);
    }
    // The ground under shapes that fade takes the middle of their fade, as the
    // floor does, before the lines are laid so they keep their strength.
    if (uDepthFadeOn > 1.5) color = mix(uDepthFadeColor, color, depthFadeMiddle());

    // The world's grid, projected straight down onto whatever this surface is.
    // Read from world XZ rather than from a UV, so the lines are the SAME lines
    // the floor draws -- they meet the terrain's shore exactly where the floor's
    // do, which is what makes the surface read as standing in the grid instead
    // of wearing one. Branching on a uniform keeps the flow uniform, so every
    // fresnel material in the app still shares one compiled program.
    float ruled = 0.0;
    if (uGridOpacity > 0.0) {
      // Carried out on the same height the surface stops wearing the floor's
      // colour at. The grid belongs to the ground, so it should be gone by the
      // point the terrain has finished becoming something standing ON the
      // ground rather than a part of it -- one transition, read twice, instead
      // of a second falloff to keep in step with the first.
      //
      // Left alone where there is no blend configured: with no floor drawn
      // there is nothing for the grid to be leaving, and fading it against a
      // term that is zero would take it off the terrain entirely.
      //
      // Level ground carries it whatever height it is at, which is the other
      // half of the same idea: the terrain's own flat floor IS ground, so a
      // clearing dug out or stood up reads as a floor rather than as a blank
      // patch, because the world's lines run across it. Slopes keep the fade,
      // where a line projected straight down measures nothing anyway.
      float level = smoothstep(0.97, 0.999, abs(vWorldUp));
      float grounded = uGroundBlendTop > uGroundBlendBase ? max(lowGround, level) : 1.0;
      float ruling = gridLines(vWorldXZ, uGridCellSize, uGridBlend) * uGridOpacity;
      ruled = ruling * grounded;
      color = mix(color, uGridColor, ruled);
    }

    // How near the cursor this fragment is while the user is asking, 1 at the
    // pointer and 0 at the edge of the reach. Measured ON SCREEN rather than in
    // the world: what is being asked is about the ground HERE, so the reach
    // should be the same handful of pixels around the pointer whether the
    // camera is a metre off the surface or a hundred.
    float nearCursor = uProbeStrength > 0.0
      ? 1.0 - min(distance(gl_FragCoord.xy, uProbeCursor) / uProbeRadius, 1.0)
      : 0.0;

    // Contours of constant height, on the same interval the grid rules the
    // ground at -- so the spacing between two contours reads as the same metre
    // the grid squares measure, and a slope's steepness can be read off how
    // close together they crowd.
    //
    // Asking brings them up to full around the pointer whatever the slider is
    // set to, so the reading is taken against contours that are actually
    // legible rather than against whatever was left visible.
    // Whether the surface actually CROSSES a height here, rather than lying at
    // one.
    //
    // Every line below -- the contours, the probe's own, the shore -- is a band
    // one pixel of height either side of a target, and it measures that pixel by
    // how fast height changes across the fragment. On ground that does not
    // change, the measure is zero: the fragment reads as exactly on the line,
    // and all of it is drawn. A hydro-flattened bay sits dead level at exactly
    // sea level for a kilometre, which is the zero contour, so the whole bay
    // came out painted in the contour's own colour -- and in the underside's red
    // seen from below, which is what said it was a contour rather than a fill.
    //
    // Measured as a SLOPE, metres of rise per metre of ground, because height
    // per PIXEL is not the same test at two zooms. Kept far below any real
    // terrain -- half a percent -- because this is only here for ground with no
    // gradient at all: a hydro-flattened lake, a graded pad at exactly a contour
    // height. Water that merely ripples is answered by the water term itself,
    // below, and gentle farmland keeps every contour it has.
    vec2 acrossPixel = fwidth(vWorldXZ);
    float run = max(length(acrossPixel), 1e-6);
    float crossing = smoothstep(0.0005, 0.005, fwidth(vWorldY) / run);

    // How strongly a line of any kind covers this fragment, which is all the
    // underside keeps.
    float drawn = 0.0;
    float contourStrength = max(uContourOpacity, nearCursor);
    if (contourStrength > 0.0) {
      float bands = contourLines(vWorldY, uGridCellSize, uGridBlend);
      // The floor IS the contour at zero. With a solid ground drawn, the two
      // sit on the same line, and a shore meets it at a grazing angle where the
      // contour smears along the sand -- so the terrain gives that one up to
      // the surface already marking it. Faded over a fifth of the interval
      // rather than cut, or the shore would end in a hard ring of its own.
      bands *= mix(1.0, smoothstep(0.0, uGridCellSize * 0.2, abs(vWorldY)), uHidesGroundContour);
      // Not on water. A contour says how the GROUND lies, and the surface under
      // a bay is a metre of ripple in the survey -- so every band near the datum
      // is crossed again and again across the whole bay, which at any distance is
      // more lines than pixels and reads as a solid sheet of ink. What the water
      // has to say, it says as a region.
      bands *= crossing * (1.0 - water);
      // Read from underneath, the contours say so in the voice the floor's grid
      // uses for the same fact: a height read off the wrong side of a surface
      // is the one reading that is worse than none.
      drawn = bands * contourStrength;
      color = mix(color, readFromBelow ? uContourUnderColor : uContourColor, drawn);
    }

    // Sea level, ruled as one line at full weight whatever the contour slider
    // is set to and whatever the datum did with the node's zero. A coastline is
    // a fact about the ground rather than about where a node was zeroed, and it
    // is the one height on a real site that means something on its own.
    if (uWaterLevelKnown > 0.0) {
      // The shoreline is a contour at the water's height, drawn by the same
      // function every other contour on this surface is drawn by. It needed no
      // treatment of its own -- what it needed was somewhere to stand.
      //
      // Its own height test alone could not: the bay's surface crosses the datum
      // over and over, so it drew scattered line all over the water instead of
      // one line around it. Masked to the land, that goes away, and what is left
      // is exactly where the ground rises through the water -- which is what a
      // coastline is.
      // Masked on the water's INTERIOR, not on its edge. The mask ramps across a
      // texel, so one minus it is still near zero at the waterline -- exactly
      // where the contour fires -- and the two barely overlapped: the line came
      // out invisible. Killing it only where the mask is decisively wet leaves
      // the crossing itself alone.
      float openWater = smoothstep(0.5, 1.0, water);
      float shore = uWaterLevelKnown > 0.0
        ? contourBand(vWorldY, uWaterLevel) * (1.0 - openWater)
        : 0.0;
      drawn = max(drawn, shore);
      color = mix(color, readFromBelow ? uContourUnderColor : uContourColor, shore);
    }

    // The one contour the reading is taken off, drawn over the set.
    if (uProbeStrength > 0.0) {
      float lit = contourBand(vWorldY, uProbeHeight) * nearCursor * crossing;
      drawn = max(drawn, lit);
      color = mix(color, uProbeColor, lit);
    }

    // Coverage scales the stipple and leaves the tint alone, so a dimmed surface
    // still carries whatever its edge colour was saying.
    float alpha = mix(uMinOpacity, uMaxOpacity, fresnel) * uCoverage;
    // From underneath, terrain is its contours and nothing else. The far side
    // of the ground is not a surface anyone came to look at -- it is where the
    // camera has ended up -- and painting it fills the view with a slab that
    // hides the scene standing on top. The lines are what still says something
    // from down there, so they are what is left.
    if (showsBack && uHollowUnderside > 0.0) alpha = drawn;
    // Hollow all over, for a look that draws no solid ground: the surface is its
    // contours and the grid it carries, and nothing between them.
    if (uHollow > 0.0) alpha = max(drawn, ruled);

    // Only compiled where something actually stipples: a shader that CAN
    // discard gets no early depth rejection, so every covered pixel runs this
    // whole thing even where nearer geometry already won. On a solid surface
    // alpha is exactly 1 and the test could never fire, which made that a bill
    // paid for nothing on almost every draw in the scene.
    // Faded in tone, not in coverage: the fragment blends toward the backdrop's
    // colour and stays, so a far shape still hides what is behind it.
    if (uDepthFadeOn > 0.5 && uDepthFadeOn < 1.5) {
      color = mix(uDepthFadeColor, color, depthFadeKeep(vWorldXZ));
    }

    #ifdef USE_SCREEN_DOOR
    // A circular footprint dissolves toward its rim rather than stopping at an
    // edge, so fetched ground reads as ground running on instead of as a disc.
    // The same dither the floor fades with: an ordered threshold needs no
    // sorting and leaves the depth buffer honest, where a blend would need both.
    //
    // Inside the stipple guard, and it has to be: the fade is spent through the
    // discard below, so a material that fades must also define USE_SCREEN_DOOR
    // or the rim would compute and change nothing.
    //
    // Local, not world: the fade belongs to the shape's own centre, so it holds
    // still when the node is moved -- and a scrolling site moves the ground it
    // reads, never the mesh, so the rim needs no compensation for that either.
    if (uFootprintRadius > 0.0) {
      float reach = length(vLocalXZ);
      alpha *= 1.0 - smoothstep(uFootprintRadius * uFootprintFade, uFootprintRadius, reach);
    }


    if (alpha < screenDoorThreshold(gl_FragCoord.xy)) discard;
    #endif

    gl_FragColor = vec4(color, 1.0);
    // A ShaderMaterial gets no output conversion of its own, so a colour built
    // from a hex or CSS token would land in the sRGB framebuffer still linear.
    #include <colorspace_fragment>
  }
`,G=.75,ge=[`USE_SCREEN_DOOR`,`USE_ALPHA_CUTOUT`];function _e({color:t,edgeColor:n,minOpacity:r=0,maxOpacity:s=1,power:c=2,side:l=2}){let u=new o({uniforms:{uFillColor:{value:new e(t)},uEdgeColor:{value:new e(n??t)},uHoverFillColor:{value:new e(t)},uHoverEdgeColor:{value:new e(n??t)},uMinOpacity:{value:r},uMaxOpacity:{value:s},uPower:{value:c},uInnerContrast:{value:1},uCoverage:{value:1},uIsOrthographic:{value:!1},uGroundFillColor:{value:new e(t)},uGroundEdgeColor:{value:new e(n??t)},uGroundBlendBase:{value:0},uGroundBlendTop:{value:0},uGroundBlendStrength:{value:0},uGridColor:{value:new e(16777215)},uGridCellSize:{value:1},uGridBlend:{value:0},uGridOpacity:{value:0},uContourOpacity:{value:0},uFootprintFade:{value:G},uFootprintRadius:{value:0},uDepthFade:{value:new a(0,0,1)},uDepthFadeOn:{value:0},uDepthFadeColor:{value:new e},uWaterDarken:{value:0},uWaterFlatness:{value:1},uWaterLevel:{value:0},uWaterFloor:{value:0},uWaterFloorFade:{value:1},uWaterLevelKnown:{value:0},uWaterMask:{value:null},uWaterMaskOrigin:{value:new i},uWaterMaskShown:{value:0},uWaterMaskSpan:{value:new i(1,1)},uRoadMask:{value:null},uRoadMaskOrigin:{value:new i},uRoadMaskShown:{value:0},uRoadMaskSpan:{value:new i(1,1)},uSiteBase:{value:0},uHidesGroundContour:{value:0},uProbeHeight:{value:0},uProbeCursor:{value:new i},uProbeRadius:{value:1},uProbeStrength:{value:0},uProbeColor:{value:new e(16777215)},uContourColor:{value:new e(16777215)},uContourUnderColor:{value:new e(16711680)},uFlipSided:{value:!1},uHollowUnderside:{value:0},uHollow:{value:0},...I(),...S()},vertexShader:me,fragmentShader:he,defines:{USE_SCREEN_DOOR:``},transparent:!1,depthTest:!0,depthWrite:!0,side:l,toneMapped:!1,fog:!1}),d=u.customProgramCacheKey.bind(u);return u.customProgramCacheKey=()=>[d(),...ge.filter(e=>u.defines?.[e]!==void 0)].join(`|`),u}function ve(e,t){let n=e.defines??={};t!==(n.USE_SCREEN_DOOR!==void 0)&&(t?n.USE_SCREEN_DOOR=``:delete n.USE_SCREEN_DOOR,e.needsUpdate=!0)}function K(e,t,n,r){let i=e.indexOf(t);if(i===-1||e.includes(t,i+t.length))throw Error(`${r}: anchor not found exactly once in shader: ${JSON.stringify(t)}`);return e.slice(0,i)+n+e.slice(i+t.length)}var q=.3,J=`
uniform float occlusionDitherPixelScale;

float occlusionDitherThreshold( vec2 fragCoord ) {
	vec2 pixel = floor( fragCoord / occlusionDitherPixelScale );
	vec2 fine = mod( pixel, 2.0 );
	vec2 coarse = mod( floor( pixel * 0.5 ), 2.0 );
	float bayer = 4.0 * ( 2.0 * fine.x + 3.0 * fine.y - 4.0 * fine.x * fine.y )
		+ ( 2.0 * coarse.x + 3.0 * coarse.y - 4.0 * coarse.x * coarse.y );
	return ( bayer + 0.5 ) / 16.0;
}
`,ye=`if ( occlusionDitherThreshold( gl_FragCoord.xy ) > ${q} ) discard;`,Y=`void main() {`,X=new WeakMap;function be(e){return K(e,Y,`${J}\n${Y}\n\t${ye}`,`occlusion-dither`)}function Z(e){let t={value:1};e.uniforms.occlusionDitherPixelScale=t,X.set(e,t)}function xe(e){let t={value:1};X.set(e,t),e.onBeforeCompile=e=>{e.uniforms.occlusionDitherPixelScale=t,e.fragmentShader=be(e.fragmentShader)},e.needsUpdate=!0}function Se(e,t){let n=X.get(e);n&&(n.value=t)}var Q=`void main() {`;function Ce(e){e.fragmentShader=K(e.fragmentShader,Q,[`uniform float lineFadeCoverage;`,J,Q,`	if ( occlusionDitherThreshold( gl_FragCoord.xy ) > vGradientT * lineFadeCoverage ) discard;`].join(`
`),`line-fade-dither`),e.uniforms.lineFadeCoverage={value:1},Z(e)}function $(e){e.fragmentShader=K(e.fragmentShader,Q,[`uniform float lineFadeCoverage;`,J,Q,`	if ( occlusionDitherThreshold( gl_FragCoord.xy ) > lineFadeCoverage ) discard;`].join(`
`),`line-dim-dither`),e.uniforms.lineFadeCoverage={value:1},Z(e)}function we(e,t){let n=e.uniforms.lineFadeCoverage;n&&(n.value=t)}var Te=1.75,Ee=`
  uniform float uQuadSize;
  varying vec2 vQuadPosition;

  void main() {
    vQuadPosition = position.xy * uQuadSize;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(vQuadPosition, 0.0, 1.0);
  }
`,De=`
  ${m}
  ${s}
  uniform float uCellSize;
  uniform vec3 uColor;
  uniform vec2 uCursor;
  uniform float uCursorRadius;
  uniform float uDotRadiusPixels;
  uniform float uOpacity;
  uniform float uRings;
  uniform float uRingOffset;
  uniform vec2 uSnapLine;
  uniform vec2 uSnapMask;
  uniform float uSnapOpacity;
  uniform vec2 uGridOffset;
  varying vec2 vQuadPosition;

  void main() {
    // Two coordinates, because the quad is centred on the gesture while the
    // lattice is anchored at the frame's origin. Lines are counted from the
    // frame; the fade is measured from the quad.
    vec2 gridPosition = vQuadPosition + uGridOffset;
    // One noise sample for both sets of marks. Screen-door rather than blending
    // for the reason screen-door-dither.ts gives: two blended sets that cross
    // compound where they overlap, where two stippled ones hold their strength --
    // and the snapped line lies exactly along a lattice line by construction.
    float threshold = screenDoorThreshold(gl_FragCoord.xy);
    // Screen space, from the cursor. The field itself is fixed in the world --
    // every mark sits where its increment is and stays there -- and what moves
    // is the light on it, so the marks read as already being in place rather
    // than as a patch travelling with the drag. Linear falloff and framebuffer
    // pixels, the same convention the ground's height probe reads the cursor
    // with.
    float reach = 1.0 - min(distance(gl_FragCoord.xy, uCursor) / uCursorRadius, 1.0);

    // A radius has no axes to land on: its increments are circles about the
    // frame's origin, and a square lattice drawn for one would point at values
    // the drag cannot reach. contourCoverage already rules a single quantity
    // at an interval, so the radius IS that quantity and the rings are the same
    // machinery read once rather than a mark of their own.
    // Measured from the first ring rather than from the centre, so a field whose
    // increments are counted from a radius already reached lands its marks where
    // the drag lands: 0 for a field counting from the centre itself.
    float radius = length(gridPosition) - uRingOffset;

    // What the drag landed on. contourBand is a pixel wide however steeply the
    // plane is crossed, so the mark is the field's own weight at full strength
    // -- which is what makes it read as one of these marks lit rather than as
    // something else. For a ring field uSnapLine.x is the radius landed on;
    // for a dot field the pair is the coordinate on each axis.
    float snap = uRings > 0.5
      ? contourBand(radius, uSnapLine.x)
      : max(
          uSnapMask.x * contourBand(gridPosition.x, uSnapLine.x),
          uSnapMask.y * contourBand(gridPosition.y, uSnapLine.y)
        );

    // One weight for every mark: every increment is an increment, with no decade
    // to rank them by. Not the ground grid's three nested sets, whose ordinary
    // marks carry 0.35 of the ink -- a field asked for at 75% would have drawn
    // most of it at 26%.
    float field = uRings > 0.5
      ? contourCoverage(radius, uCellSize, 1.0)
      : gridDotCoverage(gridPosition, uCellSize, uDotRadiusPixels);
    float coverage = field * uOpacity;
    // The line landed on is the same ink, brighter: one hue for the whole guide,
    // so what the extra strength says is "this one" rather than "something
    // else". Whichever mark is stronger takes the pixel, which on the line is
    // always the line.
    coverage = max(coverage, snap * uSnapOpacity);

    // Nothing fills the plane. Every fragment off a line has no coverage and
    // loses here, so what hangs in the viewport is the lattice and the space
    // behind it -- the dither carries the LINES' opacity as it fades out, and
    // never a sheet.
    if (coverage * reach <= threshold) discard;

    gl_FragColor = vec4(uColor, 1.0);
    // A ShaderMaterial gets no output conversion of its own, so a colour resolved
    // from a CSS token would land in the sRGB framebuffer still linear.
    #include <colorspace_fragment>
  }
`;function Oe(){return new o({uniforms:{uCellSize:{value:1},uColor:{value:new e(16768800)},uCursor:{value:new i},uCursorRadius:{value:1},uDotRadiusPixels:{value:Te},uGridOffset:{value:new i},uOpacity:{value:.75},uQuadSize:{value:1},uRingOffset:{value:0},uRings:{value:0},uSnapLine:{value:new i},uSnapMask:{value:new i},uSnapOpacity:{value:1}},vertexShader:Ee,fragmentShader:De,transparent:!0,depthTest:!1,depthWrite:!1,side:2,toneMapped:!1,fog:!1})}export{ee as A,re as B,L as C,ae as D,k as E,y as F,p as G,ie as H,x as I,u as J,c as K,T as L,_ as M,g as N,h as O,b as P,w as R,de as S,R as T,d as U,E as V,f as W,s as Y,V as _,q as a,I as b,Se as c,_e as d,ve as f,H as g,U as h,we as i,v as j,te as k,K as l,W as m,$ as n,J as o,A as p,l as q,Ce as r,xe as s,Oe as t,G as u,fe as v,B as w,z as x,ue as y,S as z};