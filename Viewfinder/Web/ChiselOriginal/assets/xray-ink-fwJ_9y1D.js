import{Lt as e,U as t,an as n,j as r,no as i,on as a,pn as o,ta as s}from"./three.core-DPcSYvwZ.js";import{Q as c}from"./terrain-features-SWjtyh4D.js";import{A as l,G as u,J as d,K as f,U as p,W as m,Y as h,d as g,k as _,q as v}from"./shaders-9Sr_lcgJ.js";import{r as ee,t as te}from"./plan-edges-KvponLVC.js";import{c as y,m as b}from"./viewport-visuals-Pu9cCJcz.js";import{t as x}from"./outline-style-DjdsCR--.js";function S(e){return e===`hidden`||e===`unpainted`}var C=.5,w=.4,T=.5;function E(e,t,n=!1){return t===`revealed`?w:t===`dimmed`?C:t===void 0&&n?T:1}function ne({cullBackfaces:e,seeInside:t}){return t===!0?1:e?0:2}function re({hovered:e,selected:t}){return t?e?`selectedHovered`:`selected`:e?`hovered`:`idle`}var D={edge:`light-dark(var(--color-gray-900), var(--color-gray-900))`,fill:`light-dark(var(--color-gray-100), var(--color-gray-500))`},ie=D.fill,O=`light-dark(var(--color-gray-100), var(--color-gray-900))`,ae=O,oe=O,se=`color-mix(in oklab, ${D.fill}, white 0%)`,ce=`light-dark(var(--color-gray-200), var(--color-gray-800))`,k={edge:y,fill:y},A={mesh:{hovered:D,idle:D,selected:D,selectedHovered:D},terrain:{hovered:k,idle:k,selected:k,selectedHovered:k}};function j(){let{edge:e,fill:t}=M(`idle`),n=g({color:t,edgeColor:e,minOpacity:1,maxOpacity:1,power:2});return n.uniforms.uDepthFade=m,n.uniforms.uDepthFadeColor=u,Object.assign(n,{polygonOffset:!0,polygonOffsetFactor:1,polygonOffsetUnits:2}),n}function M(e,t,n=`mesh`,r){let i=A[n][e];return{edge:G(t??i.edge),fill:G(r??i.fill)}}var N=.3,P=.1,F=new t,I=new t;function L(e,t,n=1){return I.set(t),{edge:z(e.edge,Math.min(N*n,1)),fill:z(e.fill,Math.min(P*n,1))}}function R(){return G(x)}function z(e,t){return`#${F.set(e).lerp(I,t).getHexString()}`}function B(){let e=G(y);return{edge:e,fill:e}}function V(e){return e.themeColors?{ink:G(_),paper:G(l)}:{ink:e.ink,paper:e.paper}}var H=new Map,U=!1;function W(){if(U||typeof document>`u`)return;U=!0;let e=()=>H.clear();matchMedia(`(prefers-color-scheme: dark)`).addEventListener(`change`,e),new MutationObserver(e).observe(document.documentElement,{attributeFilter:[`data-spot`,`style`],attributes:!0})}function G(e){W();let t=H.get(e);if(t!==void 0)return t;let n=document.createElement(`span`);n.style.display=`none`,n.style.color=e,document.documentElement.append(n);let r=getComputedStyle(n).color;n.remove();let i=b(r);return H.set(e,i),i}var le=Math.cos(32*Math.PI/180),ue=Math.cos(2*Math.PI/180),K=2e4,de=4e4;function fe(e,t=-1){let n=e=>Math.round((Math.min(Math.max(e,-1),1)+1)*50);return 1+n(e)+101*n(t)}function q(e,t,n,r=!0){let i=Math.floor(e.length/3),a=new Float32Array(i).fill(.5),o=new Float32Array(i),s=Math.floor(i/2),c=(t,n)=>e[t*3+n]??0,l=new Map,u=[];for(let e=0;e<s*2;e+=1){if(!t[e-e%2])continue;let n=`${Math.round(c(e,0)*1e4)},${Math.round(c(e,1)*1e4)},${Math.round(c(e,2)*1e4)}`,r=l.get(n)??[];r.push(e),l.set(n,r),u[e]=r}let d=new Float32Array(s),f=e=>{let t=e^1,n=d[e>>1]||1;return[(c(t,0)-c(e,0))/n,(c(t,1)-c(e,1))/n,(c(t,2)-c(e,2))/n]};for(let e=0;e<s;e+=1)d[e]=Math.hypot(c(e*2+1,0)-c(e*2,0),c(e*2+1,1)-c(e*2,1),c(e*2+1,2)-c(e*2,2));let p=new Int32Array(s*2).fill(-1);for(let e of l.values()){if(e.length<2)continue;let t=e.map(e=>f(e)),n=[];for(let r=0;r<e.length;r+=1)for(let i=r+1;i<e.length;i+=1){let[e,a]=[t[r],t[i]];if(!e||!a)continue;let o=e[0]*a[0]+e[1]*a[1]+e[2]*a[2];o<-le&&n.push([o,r,i])}for(let[,t,r]of n.toSorted((e,t)=>e[0]-t[0])){let[n,i]=[e[t],e[r]];n!==void 0&&i!==void 0&&p[n]===-1&&p[i]===-1&&(p[n]=i,p[i]=n)}}let m=e=>{let t=f(e),n=-1;for(let r of u[e]??[]){if(r===e)continue;let i=f(r);n=Math.max(n,-(i[0]*t[0]+i[1]*t[1]+i[2]*t[2]))}return n},h=(e,t)=>[e?.[t*3]??0,e?.[t*3+1]??0,e?.[t*3+2]??0],g=e=>{let[t,r]=[h(n?.a,e),h(n?.b,e)],i=t[0]*r[0]+t[1]*r[1]+t[2]*r[2];return t.some(Boolean)&&r.some(Boolean)?i:-1},_=e=>{let t=f(e),r=!1;for(let i of u[e]??[])for(let e of[n?.a,n?.b]){let n=h(e,i),a=-(n[0]*t[0]+n[1]*t[1]+n[2]*t[2]);if(a>.1)return!1;a<-.1&&(r=!0)}return r};for(let e=0;e<s*2;e+=1){if(!t[e-e%2]||p[e]!==-1||a[e]!==.5)continue;let n=[],i=f(e),s=0,c=!0;for(let t=e;t!==-1;t=p[t^1]??-1){n.push(t),s+=d[t>>1]??0;let e=f(t);c&&=e[0]*i[0]+e[1]*i[1]+e[2]*i[2]>ue}if(s<=0)continue;if(c&&r){let t=(n.at(-1)??e)^1,[r,i]=[e,t].map(e=>fe(m(e),g(e))+(_(e)?de:0));for(let e of n)o[e]=r,o[e^1]=i;o[e]=r+K,o[t]=i+K}let l=0;for(let e of n)a[e]=l/s,l+=d[e>>1]??0,a[e^1]=l/s}return{along:a,tips:o}}var pe=45,me=15e5,J=.45,Y=`light-dark(var(--color-gray-500), var(--color-gray-900))`,X=`var(--color-gray-400)`,he={dark:`var(--color-gray-900)`,light:`var(--color-gray-100)`};function ge(e,t,n){return t?he[t]:e===`light`&&n===`dark`?X:Y}var Z=new WeakMap,_e=new WeakMap,Q=new WeakMap;function ve(t,n=!1){let i=Z.get(t);if(i)return n&&$(i),i;let a=t.getIndex(),o=(a?a.count:t.getAttribute(`position`)?.count??0)/3,s=new r,l=t.userData[te]?.();if(o<=me){let n=a&&!l?t.toNonIndexed():t,r=l?.positions??n.getAttribute(`position`)?.array;if(r){let{crease:i,faceA:a,faceB:o,segments:u}=ee(r,c(t)??pe,l?.normals??n.getAttribute(`normal`)?.array,l?.within);s.setAttribute(`position`,new e(u,3)),s.setAttribute(`faceA`,new e(a,3)),s.setAttribute(`faceB`,new e(o,3)),s.setAttribute(`crease`,new e(i,1));let{along:d}=q(u,i,void 0,!1);s.setAttribute(`along`,new e(d,1))}n!==t&&n.dispose()}return Z.set(t,s),n&&$(s),s}function $(t){let n=t.getAttribute(`position`),r=t.getAttribute(`crease`),[i,a]=[t.getAttribute(`faceA`),t.getAttribute(`faceB`)];if(t.getAttribute(`tip`)||!n||!r||!i||!a)return;let{tips:o}=q(n.array,r.array,{a:i.array,b:a.array});t.setAttribute(`tip`,new e(o,1))}function ye(t,r=!1){let i=r?Q:_e,s=i.get(t);if(s)return s;let c=new n,l=r?[-1,0,1,2]:[0,1];c.setIndex(l.slice(1).flatMap((e,t)=>[0,1,2,2,1,3].map(e=>e+t*2))),c.setAttribute(`position`,new e(l.flatMap(e=>[-1,e,0,1,e,0]),3));let u=(e,n)=>new a(t.getAttribute(e)?.array??new Float32Array,n*2),d=u(`position`,3);c.setAttribute(`instanceStart`,new o(d,3,0)),c.setAttribute(`instanceEnd`,new o(d,3,3)),c.instanceCount=d.count;for(let[e,t]of[[`faceA`,3],[`faceB`,3],[`crease`,1]])c.setAttribute(e,new o(u(e,t),t,0));let f=u(`along`,1);if(c.setAttribute(`alongStart`,new o(f,1,0)),c.setAttribute(`alongEnd`,new o(f,1,1)),r){let e=u(`tip`,1);c.setAttribute(`tipStart`,new o(e,1,0)),c.setAttribute(`tipEnd`,new o(e,1,1))}return t.boundingSphere||t.computeBoundingSphere(),c.boundingSphere=t.boundingSphere,t.boundingBox||t.computeBoundingBox(),c.boundingBox=t.boundingBox,i.set(t,c),c}function be(e){return new s({clipping:!0,depthFunc:e?6:3,depthWrite:!1,fragmentShader:`
      ${h}
      ${p}
      #include <clipping_planes_pars_fragment>
      uniform vec3 uColor;
      uniform float uOpacity;
      uniform float uStipple;
      varying vec2 vWorldXZ;
      uniform float uExtendFade;
      varying float vAlong;
      varying float vAcross;
      varying float vWidth;
      varying float vStrength;
      varying float vTaper;
      varying vec2 vRunsOn;
      varying float vPast;

      void main() {
        #include <clipping_planes_fragment>
        // One screen door for both: a hidden line's stipple, and a run's fade
        // at its full width, vPast running 0 to 1 along it. Blended thinner,
        // runs crossing at a corner stacked brighter than the lines they ran
        // on from; and through two doors, a hidden line's run would not start
        // to fade until it was fainter than the stipple.
        float cover = uStipple > 0.0 ? uStipple : 1.0;
        if (vPast > 0.0) cover *= pow(max(1.0 - vPast, 0.0), uExtendFade);
        if (cover < 1.0 && screenDoorThreshold(gl_FragCoord.xy) > cover) discard;
        // How much of its width the line keeps here. Tapered, it is whole
        // over its middle and thins to nothing over the last third at either
        // end.
        // vRunsOn is how much of its run each end of the line has, 0 to 1,
        // and an end gives up its taper as its run grows.
        float keep = 1.0;
        if (vTaper > 0.5) {
          keep = smoothstep(0.0, 0.35, min(max(vAlong, vRunsOn.x), max(1.0 - vAlong, vRunsOn.y)));
        }
        float strength = vStrength;
        if (keep < 1.0) {
          float width = vWidth * keep;
          if (abs(vAcross) * vWidth > max(width, 1.0)) discard;
          strength *= min(width, 1.0);
        }
        // Lines blend, so the depth fade thins them rather than dithering them:
        // a dithered line breaks into dots.
        gl_FragColor = vec4(uColor, uOpacity * strength * depthFadeKeep(vWorldXZ));
        #include <colorspace_fragment>
      }
    `,side:2,transparent:!0,uniforms:{uColor:{value:new t},uDepthFade:m,uInnerWidth:{value:1},uLensWarp:v,uLensWarpCentre:d,uOpacity:{value:0},uOuterWidth:{value:1},uResolution:{value:new i(1,1)},uExtend:{value:0},uExtendBack:{value:1},uExtendCull:{value:1},uExtendFade:{value:1},uExtendGrow:{value:1},uExtendMax:{value:1e9},uExtendMin:{value:0},uExtendOutline:{value:0},uExtendRound:{value:1},uExtendScale:{value:0},uExtendSmooth:{value:0},uTaper:{value:0},uStipple:{value:e?J:0}},vertexShader:`
      #include <clipping_planes_pars_vertex>
      ${f}
      attribute vec3 instanceStart;
      attribute vec3 instanceEnd;
      attribute vec3 faceA;
      attribute vec3 faceB;
      attribute float crease;
      attribute float alongStart;
      attribute float alongEnd;
      attribute float tipStart;
      attribute float tipEnd;
      uniform float uExtend;
      uniform float uExtendBack;
      uniform float uExtendCull;
      uniform float uExtendGrow;
      uniform float uExtendMax;
      uniform float uExtendMin;
      uniform float uExtendOutline;
      uniform float uExtendRound;
      uniform float uExtendScale;
      uniform float uExtendSmooth;
      uniform float uTaper;
      uniform float uInnerWidth;
      uniform float uOuterWidth;
      uniform vec2 uResolution;
      varying vec2 vWorldXZ;
      varying float vAlong;
      varying float vAcross;
      varying float vWidth;
      varying float vStrength;
      varying float vTaper;
      varying vec2 vRunsOn;
      varying float vPast;

      // How far a corner may be pulled toward the eye, in its own steps aside.
      const float FLAT_REACH = 64.0;
      const float SMOOTH_REACH = 16.0;

      // Slides end along the segment onto the near plane, from a start that is
      // in front of the eye, and its place along the line with it.
      void trimSegment(const in vec4 start, inout vec4 end, float alongStart, inout float alongEnd) {
        float near = -0.5 * projectionMatrix[3][2] / projectionMatrix[2][2];
        float kept = (near - start.z) / (end.z - start.z);
        end.xyz = mix(start.xyz, end.xyz, kept);
        alongEnd = mix(alongStart, alongEnd, kept);
      }

      // How far along the segment from here the frame (plus a guard band) begins, in view
      // slopes, so an end far off screen does not lend its warp to the visible part.
      float frameEntry(float here, float there, float lo, float hi) {
        float d = there - here;
        if (here < lo && d > 0.0) return (lo - here) / d;
        if (here > hi && d < 0.0) return (hi - here) / d;
        return 0.0;
      }

      vec2 clipToFrame(vec2 here, vec2 there) {
        vec2 extent = 1.1 / vec2(projectionMatrix[0][0], projectionMatrix[1][1]);
        vec2 lo = uLensWarpCentre - extent;
        vec2 hi = uLensWarpCentre + extent;
        float u = max(frameEntry(here.x, there.x, lo.x, hi.x), frameEntry(here.y, there.y, lo.y, hi.y));
        return clamp(mix(here, there, min(u, 1.0)), lo, hi);
      }

      // How far toward the eye a corner moves to lie on a face: the face's
      // plane runs through edge with the normal given, and the corner stands
      // aside from it. Never away from the eye, and no further than limit,
      // which a face seen edge on would otherwise pass.
      float pullOnto(const in vec3 normal, const in vec3 edge, const in vec3 aside, bool perspective, float limit) {
        float pull;
        if (perspective) {
          float onEdge = dot(normal, edge);
          float onCorner = dot(normal, edge + aside);
          // The face falls away past its own horizon: the corner's line of
          // sight never meets it.
          if (onEdge * onCorner <= 0.0) return 0.0;
          pull = (1.0 - onEdge / onCorner) * -edge.z;
        } else {
          float rise = -dot(normal, aside);
          if (abs(normal.z) * limit <= abs(rise)) return rise * normal.z > 0.0 ? limit : 0.0;
          pull = rise / normal.z;
        }
        return clamp(pull, 0.0, limit);
      }

      // The way a view-space direction runs from a point, in the drawing
      // buffer's pixels, unscaled.
      vec2 onScreen(const in vec3 from, const in vec3 direction, bool perspective) {
        vec2 run = perspective ? direction.xy * -from.z + from.xy * direction.z : direction.xy;
        return run * vec2(projectionMatrix[0][0], projectionMatrix[1][1]) * uResolution;
      }

      // Whether the mesh lets a straight line run on past the end a tip code
      // tells of (lineParameters), 1 or 0: not into its own shape, not into
      // another line leaving that end within uExtendCull of the run's way,
      // and not off an edge whose faces meet more gently than uExtendRound,
      // which is one facet of a rounded surface. Both are cosines.
      float runKept(float code) {
        if (code < 0.5 || code > 35000.0) return 0.0;
        float pair = mod(code, 20000.0) - 1.0;
        float turn = floor((pair + 0.5) / 101.0);
        float crowding = pair - 101.0 * turn;
        return crowding / 50.0 - 1.0 <= uExtendCull && turn / 50.0 - 1.0 <= uExtendRound ? 1.0 : 0.0;
      }

      // The whole line's length on screen in pixels, from one segment of it
      // in view space: a straight line's ends lie where its places along run
      // out to 0 and 1.
      float lineOnScreen(const in vec3 start, const in vec3 end) {
        float share = alongEnd - alongStart;
        if (abs(share) < 1e-6) return 0.0;
        vec3 whole = (end - start) / share;
        vec3 from = start - whole * alongStart;
        vec4 a = projectionMatrix * vec4(from, 1.0);
        vec4 b = projectionMatrix * vec4(from + whole, 1.0);
        // An end behind the eye has no place on screen; the line is long.
        if (a.w <= 0.0 || b.w <= 0.0) return 1e9;
        return 0.5 * length((b.xy / b.w - a.xy / a.w) * uResolution);
      }

      // How much deeper, in clip space over w, the line is where it has run
      // on by ran on screen than at the end it left: from is that end and
      // way where the line goes, both in clip space. A run kept at its
      // end's depth drew over any surface that lay behind the end and in
      // front of the line.
      float runDepth(const in vec4 from, const in vec4 way, const in vec2 ran) {
        float depth = from.z / from.w;
        float gain = dot(way.xy - way.w * (from.xy / from.w + ran), ran);
        // The line reaches its vanishing point first, and is as far as can be.
        if (gain <= 0.0) return 1.0 - depth;
        vec4 at = from + way * (from.w * dot(ran, ran) / gain);
        return clamp(at.z / at.w, -1.0, 1.0) - depth;
      }

      void main() {
        bool past = position.y < -0.5 || position.y > 1.5;
        vec4 start = modelViewMatrix * vec4(instanceStart, 1.0);
        vec4 end = modelViewMatrix * vec4(instanceEnd, 1.0);
        // An edge is outline where its faces turn opposite ways to the eye,
        // asked once for the segment so its four corners agree. An open edge
        // carries no second face, so its product is zero and it is always
        // outline; inside the outline only a crease draws.
        vec3 toEye = isOrthographic ? vec3(0.0, 0.0, 1.0) : -0.5 * (start.xyz + end.xyz);
        vec3 normalA = normalMatrix * faceA;
        vec3 normalB = normalMatrix * faceB;
        float facing = dot(normalA, toEye) * dot(normalB, toEye);
        bool outline = facing <= 0.0;
        // A segment running behind the eye is cut where it leaves the view:
        // projected whole, its far end comes back mirrored.
        // How much of its run each end keeps as the view has it, 0 to 1 and
        // never a jump: a line fades its runs in over a band round uExtendMin
        // pixels of length, and, where hidden lines are not drawn, out as
        // both its faces turn from the eye. uExtendSmooth is the band's width.
        float runPixels = 0.0;
        vec2 runs = vec2(0.0);
        if (uExtend > 0.0) {
          runPixels = lineOnScreen(start.xyz, end.xyz);
          float seen = uExtendGrow;
          if (uExtendMin > 0.0) {
            seen *= smoothstep(uExtendMin * (1.0 - uExtendSmooth), uExtendMin * (1.0 + uExtendSmooth) + 1e-3, runPixels);
          }
          if (uExtendBack < 0.5 && dot(faceA, faceA) > 0.0 && dot(faceB, faceB) > 0.0) {
            vec3 eye = normalize(toEye);
            float turned = max(dot(normalize(normalA), eye), dot(normalize(normalB), eye));
            seen *= smoothstep(-0.8 * uExtendSmooth, 0.8 * uExtendSmooth + 1e-3, turned);
          }
          // Asked for the outline's runs alone, an edge gives its runs up
          // as it turns from outline to inner. An open edge is always outline.
          if (uExtendOutline > 0.5 && dot(faceA, faceA) > 0.0 && dot(faceB, faceB) > 0.0) {
            vec3 toward = normalize(toEye);
            float sides = dot(normalize(normalA), toward) * dot(normalize(normalB), toward);
            // Whole while the edge is outline, a face seen edge on included,
            // and fading only once both faces show.
            seen *= 1.0 - smoothstep(0.0, 0.2 * uExtendSmooth + 1e-3, sides);
          }
          runs = vec2(runKept(tipStart), runKept(tipEnd)) * seen;
        }
        bool perspective = projectionMatrix[2][3] == -1.0;
        bool cutStart = false;
        bool cutEnd = false;
        vec2 alongLine = vec2(alongStart, alongEnd);
        if (perspective) {
          if (start.z < 0.0 && end.z >= 0.0) {
            trimSegment(start, end, alongLine.x, alongLine.y);
            cutEnd = true;
          } else if (end.z < 0.0 && start.z >= 0.0) {
            trimSegment(end, start, alongLine.y, alongLine.x);
            cutStart = true;
          }
        }
        vec4 clipStart = projectionMatrix * start;
        vec4 clipEnd = projectionMatrix * end;
        vec2 along = (clipEnd.xy / clipEnd.w - clipStart.xy / clipStart.w) * uResolution;
        // Past the far plane, so the whole quad is clipped away. A segment
        // seen end on has no direction to widen across.
        if ((!outline && crease < 0.5) || dot(along, along) < 1e-8) {
          gl_Position = vec4(0.0, 0.0, 2.0, 1.0);
          return;
        }
        bool atEnd = position.y > 0.5;
        vec4 mvPosition = atEnd ? end : start;
        #include <clipping_planes_vertex>
        vWorldXZ = (cameraPosition + transpose(mat3(viewMatrix)) * mvPosition.xyz).xz;
        vAlong = atEnd ? alongLine.y : alongLine.x;
        vAcross = position.x;
        float width = outline ? uOuterWidth : uInnerWidth;
        if (projectionMatrix[2][3] == -1.0 && uLensWarp.x > 0.0) {
          vec4 other = atEnd ? start : end;
          vec2 here = clipToFrame(mvPosition.xy / -mvPosition.z, other.xy / -other.z);
          width *= lensWarpLineWidening(here, along);
        }
        // A quad under a pixel wide drops pixels along its length, so a line
        // asked for thinner (or thinned by the warp's stretch) keeps the pixel
        // and gives up that share of its strength: half a CSS pixel reads the
        // same on a 1x screen as on a 2x.
        vWidth = max(width, 1.0);
        vStrength = min(width, 1.0);
        vTaper = uTaper > 0.5 && !outline ? 1.0 : 0.0;
        // As the fragments read it: x is the end where the line's places begin.
        vRunsOn = alongStart <= alongEnd ? runs : runs.yx;
        vec4 clip = atEnd ? clipEnd : clipStart;
        vec2 across = normalize(vec2(-along.y, along.x)) * position.x;
        vec2 widen = across * vWidth / uResolution * clip.w;
        clip.xy += widen;
        // The corner in view space, at the edge's depth, and which face it
        // hangs over: a segment runs the way its first face winds, so that
        // face lies to the left of it seen from outside, and the second to
        // the right. Crossed before the model's matrix, which may mirror.
        vec3 aside = vec3(widen / vec2(projectionMatrix[0][0], projectionMatrix[1][1]), 0.0);
        vec3 run = instanceEnd - instanceStart;
        vec3 intoA = mat3(modelViewMatrix) * cross(faceA, run);
        vec3 intoB = mat3(modelViewMatrix) * cross(run, faceB);
        // A flat face is its plane as far as the line is wide, down to a
        // degree off edge on. A smooth surface's rim is not: its last facet
        // is all but edge on, and its plane leaves the surface for whatever
        // stands in front, so it is followed a quarter as far.
        float limit = (crease > 0.5 ? FLAT_REACH : SMOOTH_REACH) * length(aside);
        // Short of the eye, whatever the lens.
        if (perspective) limit = min(limit, -0.5 * mvPosition.z);
        float pull = 0.0;
        if (dot(faceA, faceA) > 0.0 && dot(onScreen(mvPosition.xyz, intoA, perspective), across) > 0.0) {
          pull = pullOnto(normalA, mvPosition.xyz, aside, perspective, limit);
        }
        if (dot(faceB, faceB) > 0.0 && dot(onScreen(mvPosition.xyz, intoB, perspective), across) > 0.0) {
          pull = max(pull, pullOnto(normalB, mvPosition.xyz, aside, perspective, limit));
        }
        if (pull > 0.0) {
          // Along the corner's own line of sight, so it stays where it is on screen.
          vec3 corner = mvPosition.xyz + aside;
          corner = perspective ? corner * (1.0 + pull / corner.z) : corner + vec3(0.0, 0.0, pull);
          clip = projectionMatrix * vec4(corner, 1.0);
        }
        // A row past an end with no run lies on the end's own row, corner for
        // corner, so its quad has no area. A row past an end lies that end's run further along the line as it
        // lies on screen, as deep as the line is there: the set distance and
        // a share of the line's own length, by how much of it the end keeps.
        // An end cut at the near plane is no corner and has none.
        vPast = past ? 1.0 : 0.0;
        if (past && !(atEnd ? cutEnd : cutStart)) {
          // A line with an end behind the eye has no length on screen to take a share of.
          float share = runPixels < 1e8 ? uExtendScale * runPixels : 0.0;
          // Only from the point that is the line's own end, not from a joint along it.
          float isEnd = step(15000.0, mod(atEnd ? tipEnd : tipStart, 40000.0));
          float reach = min(uExtend + share, uExtendMax) * (atEnd ? runs.y : runs.x) * isEnd;
          if (reach > 0.0) {
            vec2 ran = normalize(along) * (atEnd ? 2.0 : -2.0) * reach / uResolution;
            vec4 onward = projectionMatrix * vec4(atEnd ? end.xyz - start.xyz : start.xyz - end.xyz, 0.0);
            clip.z += runDepth(atEnd ? clipEnd : clipStart, onward, ran) * clip.w;
            clip.xy += ran * clip.w;
          }
        }
        gl_Position = clip;
      }
    `})}export{R as C,V as S,L as T,S as _,ye as a,E as b,N as c,oe as d,ie as f,j as g,ae as h,ve as i,P as l,se as m,J as n,be as o,O as p,X as r,ge as s,Y as t,ce as u,re as v,ne as w,B as x,M as y};