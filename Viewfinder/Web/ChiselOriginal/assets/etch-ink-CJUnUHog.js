import{a as e}from"./rolldown-runtime-B0Z9INg1.js";import{t}from"./react-tJoFEaIy.js";import{t as n}from"./jsx-runtime-B74pBk57.js";import{U as r,ro as i,ta as a}from"./three.core-DPcSYvwZ.js";import{Mt as o}from"./index-DcW8Ir1A.js";import{L as s,M as c,N as l,U as u,W as d,Y as f,j as p,z as m}from"./shaders-9Sr_lcgJ.js";import{a as h,c as g,i as _,l as v,o as y,r as b,s as x}from"./react-BFRJHeh2.js";import{s as S}from"./session-thumbnail-BtV00sAq.js";import{t as C}from"./truncation-tooltip-CIfXdauM.js";var w=e(n(),1);function T(e){return(0,w.jsxs)(`svg`,{"aria-hidden":!0,fill:`none`,viewBox:`0 0 24 24`,xmlns:`http://www.w3.org/2000/svg`,...e,children:[(0,w.jsx)(`path`,{d:`M13.25 17.75L11.6214 19.3787C10.4498 20.5503 8.55029 20.5503 7.37872 19.3787L4.62136 16.6213C3.44978 15.4497 3.44978 13.5503 4.62136 12.3787L6.25003 10.75`,stroke:`currentColor`,strokeWidth:`1.5`,strokeLinecap:`round`,strokeLinejoin:`round`}),(0,w.jsx)(`path`,{d:`M10.75 6.24955L12.3787 4.62087C13.5503 3.44929 15.4497 3.44929 16.6213 4.62087L19.3787 7.37823C20.5503 8.5498 20.5503 10.4493 19.3787 11.6209L17.75 13.2495`,stroke:`currentColor`,strokeWidth:`1.5`,strokeLinecap:`round`,strokeLinejoin:`round`}),(0,w.jsx)(`path`,{d:`M9 15L15 9`,stroke:`currentColor`,strokeWidth:`1.5`,strokeLinecap:`round`,strokeLinejoin:`round`})]})}function E(e){return(0,w.jsx)(`svg`,{"aria-hidden":!0,fill:`none`,viewBox:`0 0 24 24`,xmlns:`http://www.w3.org/2000/svg`,...e,children:(0,w.jsx)(`path`,{d:`M20 9L14.1213 14.8787C12.9498 16.0503 11.0503 16.0503 9.8787 14.8787L4 9`,stroke:`currentColor`,strokeWidth:`1.5`,strokeLinecap:`round`,strokeLinejoin:`round`})})}function D(e){return(0,w.jsx)(`svg`,{"aria-hidden":!0,fill:`none`,viewBox:`0 0 24 24`,xmlns:`http://www.w3.org/2000/svg`,...e,children:(0,w.jsx)(`path`,{d:`M15 20L9.12136 14.1213C7.94978 12.9498 7.94978 11.0503 9.12135 9.8787L15 4`,stroke:`currentColor`,strokeWidth:`1.5`,strokeLinecap:`round`,strokeLinejoin:`round`})})}function O(e){return(0,w.jsx)(`svg`,{"aria-hidden":!0,fill:`none`,viewBox:`0 0 24 24`,xmlns:`http://www.w3.org/2000/svg`,...e,children:(0,w.jsx)(`path`,{d:`M4 15L9.87866 9.12136C11.0502 7.94978 12.9497 7.94978 14.1213 9.12135L20 15`,stroke:`currentColor`,strokeWidth:`1.5`,strokeLinecap:`round`,strokeLinejoin:`round`})})}var k=e(t(),1);function A(e,t){if(typeof e==`function`)return e(t);e!=null&&(e.current=t)}function j(...e){return t=>{let n=!1,r=e.map(e=>{let r=A(e,t);return!n&&typeof r==`function`&&(n=!0),r});if(n)return()=>{for(let t=0;t<r.length;t++){let n=r[t];typeof n==`function`?n():A(e[t],null)}}}}function M(...e){return k.useCallback(j(...e),e)}var N=class extends k.Component{getSnapshotBeforeUpdate(e){let t=this.props.childRef.current;if(h(t)&&e.isPresent&&!this.props.isPresent&&this.props.pop!==!1){let e=t.offsetParent,n=h(e)&&e.offsetWidth||0,r=h(e)&&e.offsetHeight||0,i=getComputedStyle(t),a=this.props.sizeRef.current;a.height=parseFloat(i.height),a.width=parseFloat(i.width),a.top=t.offsetTop,a.left=t.offsetLeft,a.right=n-a.width-a.left,a.bottom=r-a.height-a.top,a.direction=i.direction}return null}componentDidUpdate(){}render(){return this.props.children}};function P({children:e,isPresent:t,anchorX:n,anchorY:r,root:i,pop:a}){let o=(0,k.useId)(),s=(0,k.useRef)(null),c=(0,k.useRef)({width:0,height:0,top:0,left:0,right:0,bottom:0,direction:`ltr`}),{nonce:l}=(0,k.useContext)(_),u=M(s,e.props?.ref??e?.ref);return(0,k.useInsertionEffect)(()=>{let{width:e,height:u,top:d,left:f,right:p,bottom:m,direction:h}=c.current;if(t||a===!1||!s.current||!e||!u)return;let g=h===`rtl`,_=n===`left`?g?`right: ${p}`:`left: ${f}`:g?`left: ${f}`:`right: ${p}`,v=r===`bottom`?`bottom: ${m}`:`top: ${d}`;s.current.dataset.motionPopId=o;let y=document.createElement(`style`);l&&(y.nonce=l);let b=i??document.head;return b.appendChild(y),y.sheet&&y.sheet.insertRule(`
          [data-motion-pop-id="${o}"] {
            position: absolute !important;
            width: ${e}px !important;
            height: ${u}px !important;
            ${_}px !important;
            ${v}px !important;
          }
        `),()=>{s.current?.removeAttribute(`data-motion-pop-id`),b.contains(y)&&b.removeChild(y)}},[t]),(0,w.jsx)(N,{isPresent:t,childRef:s,sizeRef:c,pop:a,children:a===!1?e:k.cloneElement(e,{ref:u})})}var F=({children:e,initial:t,isPresent:n,onExitComplete:r,custom:i,presenceAffectsLayout:a,mode:o,anchorX:s,anchorY:c,root:l})=>{let u=g(I),d=(0,k.useId)(),f=(0,k.useRef)(n),p=(0,k.useRef)(r);x(()=>{f.current=n,p.current=r});let m=!0,h=(0,k.useMemo)(()=>(m=!1,{id:d,initial:t,isPresent:n,custom:i,onExitComplete:e=>{u.set(e,!0);for(let e of u.values())if(!e)return;r&&r()},register:e=>(u.set(e,!1),()=>{u.delete(e),!f.current&&!u.size&&p.current?.()})}),[n,u,r]);return a&&m&&(h={...h}),(0,k.useMemo)(()=>{u.forEach((e,t)=>u.set(t,!1))},[n]),k.useEffect(()=>{!n&&!u.size&&r&&r()},[n]),e=(0,w.jsx)(P,{pop:o===`popLayout`,isPresent:n,anchorX:s,anchorY:c,root:l,children:e}),(0,w.jsx)(y.Provider,{value:h,children:e})};function I(){return new Map}var L=e=>e.key||``;function R(e){let t=[];return k.Children.forEach(e,e=>{(0,k.isValidElement)(e)&&t.push(e)}),t}var z=({children:e,custom:t,initial:n=!0,onExitComplete:r,presenceAffectsLayout:i=!0,mode:a=`sync`,propagate:o=!1,anchorX:s=`left`,anchorY:c=`top`,root:l})=>{let[u,d]=b(o),f=(0,k.useMemo)(()=>R(e),[e]),p=o&&!u?[]:f.map(L),m=(0,k.useRef)(!0),h=(0,k.useRef)(f),_=g(()=>new Map),y=(0,k.useRef)(new Set),[S,C]=(0,k.useState)(f),[T,E]=(0,k.useState)(f);x(()=>{m.current=!1,h.current=f;for(let e=0;e<T.length;e++){let t=L(T[e]);p.includes(t)?(_.delete(t),y.current.delete(t)):_.get(t)!==!0&&_.set(t,!1)}},[T,p.length,p.join(`-`)]);let D=[];if(f!==S){let e=[...f];for(let t=0;t<T.length;t++){let n=T[t],r=L(n);p.includes(r)||(e.splice(t,0,n),D.push(n))}return a===`wait`&&D.length&&(e=D),E(R(e)),C(f),null}let{forceRender:O}=(0,k.useContext)(v);return(0,w.jsx)(w.Fragment,{children:T.map(e=>{let g=L(e),v=o&&!u?!1:f===T||p.includes(g);return(0,w.jsx)(F,{isPresent:v,initial:!m.current||n?void 0:!1,custom:t,presenceAffectsLayout:i,mode:a,root:l,onExitComplete:v?void 0:()=>{if(y.current.has(g))return;if(_.has(g))y.current.add(g),_.set(g,!0);else return;let e=!0;_.forEach(t=>{t||(e=!1)}),e&&(O?.(),E(h.current),o&&d?.(),r&&r())},anchorX:s,anchorY:c,children:e},g)})})},B=`group relative isolate flex aspect-16/10 flex-col justify-end gap-0.5 overflow-hidden rounded-4 p-3 text-start no-underline outline -outline-offset-1 outline-image focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus focus-visible:outline-solid has-[[data-card-image]]:text-white`;function V({background:e,editedAt:t,icon:n,label:r,title:i}){return(0,w.jsxs)(w.Fragment,{children:[e,(0,w.jsx)(`span`,{"aria-hidden":`true`,className:`absolute inset-0 -z-1 group-hover:bg-current/10`}),(0,w.jsx)(`span`,{...C,className:`truncate text-sm font-medium`,children:i}),(0,w.jsxs)(`span`,{className:`flex min-w-0 items-center gap-1.5 text-xs opacity-75`,children:[n,(0,w.jsx)(`span`,{className:`truncate`,children:r}),t?(0,w.jsxs)(w.Fragment,{children:[(0,w.jsx)(`span`,{"aria-hidden":`true`,children:`·`}),(0,w.jsx)(`time`,{className:`shrink-0`,dateTime:t,title:new Date(t).toLocaleString(),children:S(t)})]}):null]})]})}var H=`light-dark(var(--color-gray-500), var(--color-gray-900))`,U=`var(--color-gray-100)`;function W(e){return e===`light`&&o()===`dark`?U:H}function G(e,t=!1){return new a({...t?{blending:2}:{},depthFunc:e?6:3,depthWrite:!1,polygonOffset:!0,polygonOffsetFactor:-1,polygonOffsetUnits:-1,fragmentShader:`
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
    `})}function K(e,t,n){s(e.uniforms,t),e.uniforms.uHatchPaperFromSurface.value=0,e.uniforms.uHatchPixelHeight.value=n}function q(e,t,n){s({...e.uniforms,uHatchLight:{value:new i},uSurfaceLight:{value:new i}},t),e.uniforms.uHatchFromBehind.value=1,e.uniforms.uHatchPaperFromSurface.value=0,e.uniforms.uHatchPixelHeight.value=n}export{W as a,z as c,E as d,T as f,G as i,O as l,K as n,B as o,q as r,V as s,U as t,D as u};