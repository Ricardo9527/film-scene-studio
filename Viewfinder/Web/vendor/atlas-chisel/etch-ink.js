// World Labs Atlas, etch-ink-CJUnUHog.js. GPU material factory G and setup K/q.
// Its unrelated React controls are omitted. The GPU functions are unchanged.
import {Color as r, Vector3 as i, ShaderMaterial as a} from '../three.module.js';
import {L as s, M as c, N as l, U as u, W as d, Y as f, j as p, z as m} from './shaders-9Sr_lcgJ.js';
function G(e,t=!1){return new a({...t?{blending:2}:{},depthFunc:e?6:3,depthWrite:!1,polygonOffset:!0,polygonOffsetFactor:-1,polygonOffsetUnits:-1,fragmentShader:`
      ${p}
      ${f}
      ${u}
      uniform vec3 uColor;
      uniform float uOpacity;
      varying vec3 vViewNormal;
      varying vec3 vViewDir;
      varying vec3 vViewPosition;
      varying vec2 vWorldXZ;

      void main() {
        float coverage = hatchShade(
          vec3(uHatchMidGrey), vViewNormal, vViewDir, vViewPosition, vec3(0.0), vec3(1.0)
        ).r;
        if (coverage <= 0.0) discard;
        float keep = depthFadeKeep(vWorldXZ);
        gl_FragColor = vec4(uColor, clamp(coverage * uOpacity * keep, 0.0, 1.0));
        #include <colorspace_fragment>
      }
    `,side:2,transparent:!0,uniforms:{...m(),uColor:{value:new r},uDepthFade:d,uOpacity:{value:0}},vertexShader:`
      ${l}
      varying vec3 vViewNormal;
      varying vec3 vViewDir;
      varying vec3 vViewPosition;
      varying vec2 vWorldXZ;

      void main() {
        #include <beginnormal_vertex>
        #include <defaultnormal_vertex>
        #include <begin_vertex>
        #include <project_vertex>
        vViewNormal = normalize(transformedNormal);
        vViewDir = -mvPosition.xyz;
        vViewPosition = mvPosition.xyz;
        // Back from view space, which is where instancing and batching have already been applied.
        vWorldXZ = (cameraPosition + transpose(mat3(viewMatrix)) * mvPosition.xyz).xz;
        ${c}
      }
    `})}function K(e,t,n){s(e.uniforms,t),e.uniforms.uHatchPaperFromSurface.value=0,e.uniforms.uHatchPixelHeight.value=n}function q(e,t,n){s({...e.uniforms,uHatchLight:{value:new i},uSurfaceLight:{value:new i}},t),e.uniforms.uHatchFromBehind.value=1,e.uniforms.uHatchPaperFromSurface.value=0,e.uniforms.uHatchPixelHeight.value=n}
export {G as createEtchMaterial, K as setEtchParams, q as setLightEtchParams};
