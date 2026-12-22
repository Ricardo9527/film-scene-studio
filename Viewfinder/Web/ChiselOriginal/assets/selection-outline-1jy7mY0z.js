import{Gt as e,U as t,bt as n,do as r,io as i,no as a,ta as o}from"./three.core-DPcSYvwZ.js";import{T as s,_ as c,b as l,g as u,h as d,m as f,x as p}from"./shaders-9Sr_lcgJ.js";import"./viewport-visuals-Pu9cCJcz.js";import{u as m}from"./viewport-layer-BYwt56WK.js";function h(){let e=new Set,t=null;return{clear(){t=null},current:()=>t,publish(n){t=n;for(let t of e)t(n)},subscribe(n){return e.add(n),t&&n(t),()=>e.delete(n)}}}function g(){return new o({glslVersion:e,uniforms:{uDepth:{value:null}},vertexShader:`
      out vec2 vUv;
      void main() {
        vUv = uv;
        gl_Position = vec4(position.xy, 0.0, 1.0);
      }
    `,fragmentShader:`
      precision highp float;
      uniform sampler2D uDepth;
      in vec2 vUv;
      out vec4 fragColor;
      void main() {
        gl_FragDepth = texture(uDepth, vUv).r;
        fragColor = vec4(0.0);
      }
    `,blending:0,depthTest:!0,depthFunc:1,depthWrite:!0})}function _(e,t){e.uniforms.uDepth.value=t}function v(e,t,i=!1){let a=Math.max(1,e),o=Math.max(1,t),s=new r(a,o,{depthBuffer:i});return i&&(s.depthTexture=new n(a,o)),s}function y(e,t,n){(e.width!==t||e.height!==n)&&e.setSize(t,n)}function b(e){let t=[];if(e.traverse(e=>{e.userData.outlineProxy===!0&&t.push(e)}),t.length>0)return t;let n=e.layers.isEnabled(1),r=[];return e.traverse(t=>{!n&&t.layers.isEnabled(1)||T(t)||m(t,e)||r.push(t)}),r}var x=new t,S=[{footprint:[0,1,0,0],layer:2,visible:[1,0,0,0]},{footprint:[0,0,0,1],layer:3,visible:[0,0,1,0]}];S.map(e=>e.layer);function C(){let e=l(),t=new o({uniforms:{uChannel:{value:[0,0,0,0]},...e},vertexShader:`
      ${c}
      #include <skinning_pars_vertex>
      void main() {
        #include <skinbase_vertex>
        #include <begin_vertex>
        #include <skinning_vertex>
        ${u}
        gl_Position = projectionMatrix * modelViewMatrix * vec4(transformed, 1.0);
      }
    `,fragmentShader:`
      ${d}
      uniform vec4 uChannel;
      void main() {
        ${f}
        gl_FragColor = uChannel;
      }
    `,defines:{USE_ALPHA_CUTOUT:``},blending:5,blendEquation:100,blendSrc:201,blendDst:201,blendEquationAlpha:100,blendSrcAlpha:201,blendDstAlpha:201,depthWrite:!1,transparent:!0});return t.onBeforeRender=(n,r,i,a,o)=>{s(e,p(o)),t.uniformsNeedUpdate=!0},t}function w(e,t){let n=v(e,t,!0);n.depthTexture?.dispose(),n.depthTexture=null;let r=C();return{target:n,material:r,dispose(){n.depthTexture=null,n.dispose(),r.dispose()}}}function T(e){return e.isLineSegments2===!0}function E({camera:e,pipeline:t,renderer:n,scene:r,sceneDepth:i,slots:a}){let o=a.some(e=>e.length>0);if(!o)return{outlined:!1};let s=n.getRenderTarget(),c=n.autoClear,l=n.getClearColor(x),u=n.getClearAlpha(),d=r.overrideMaterial,f=e.layers.mask;t.target.depthTexture=i;let p=[],m=t.material.uniforms.uChannel,h=(t,n)=>{for(let e of t)for(let t of b(e))t.layers.enable(n),p.push({layer:n,object:t});e.layers.set(n)};try{n.setClearColor(0,0),n.autoClear=!1,r.overrideMaterial=t.material,n.setRenderTarget(t.target),n.clear(!0,!1,!1);for(let[i,o]of a.entries()){let a=S[i];o.length===0||!a||(h(o,a.layer),m.value=a.footprint,t.material.depthTest=!1,n.render(r,e),m.value=a.visible,t.material.depthTest=!0,n.render(r,e))}}finally{for(let{layer:e,object:t}of p)t.layers.disable(e);r.overrideMaterial=d,e.layers.mask=f,n.autoClear=c,n.setClearColor(l,u),n.setRenderTarget(s)}return{outlined:o}}var D=`
  varying vec2 vUv;
  void main() {
    vUv = uv;
    gl_Position = vec4(position.xy, 0.0, 1.0);
  }
`,O=`
  // The tone mapping and colour-space functions are three's own: it puts both
  // chunks in every program's prefix, so including them here would redefine
  // them. The exposure uniform arrives the same way, set per draw by the
  // renderer.
  uniform sampler2D uScene;
  uniform bool uPresents;
  uniform sampler2D uMask;
  uniform vec2 uResolution;
  uniform float uThickness;
  uniform vec4 uVisibleColor[2];
  uniform vec4 uOccludedColor[2];
  uniform bool uSlotActive[2];
  varying vec2 vUv;

  // Caps the neighbourhood a GLSL loop must be able to walk. Thickness is
  // clamped to this on the CPU side, so raising one means raising both.
  const int MAX_RADIUS = 4;

  void main() {
    // Premultiplied, because the renderer blends this pass onto the canvas with
    // a source factor of one.
    vec4 outColor = vec4(0.0);
    vec2 texel = 1.0 / uResolution;

    for (int slot = 0; slot < 2; slot++) {
      // An empty slot has no silhouette to find, so skip its whole neighbourhood.
      if (!uSlotActive[slot]) continue;
      vec4 here = texture2D(uMask, vUv);
      float ownFootprint = slot == 0 ? here.g : here.a;
      // Inside the object: no interior fill, so the frame shows through.
      if (ownFootprint > 0.0) continue;

      bool isOutline = false;
      bool anyVisible = false;
      for (int y = -MAX_RADIUS; y <= MAX_RADIUS; y++) {
        for (int x = -MAX_RADIUS; x <= MAX_RADIUS; x++) {
          vec2 offset = vec2(float(x), float(y));
          if (length(offset) > uThickness) continue;
          vec4 neighbour = texture2D(uMask, vUv + offset * texel);
          float footprint = slot == 0 ? neighbour.g : neighbour.a;
          if (footprint <= 0.0) continue;
          isOutline = true;
          float visible = slot == 0 ? neighbour.r : neighbour.b;
          if (visible > 0.0) anyVisible = true;
        }
      }
      if (!isOutline) continue;

      vec4 style = anyVisible ? uVisibleColor[slot] : uOccludedColor[slot];
      // Source-over of this slot onto the slots below it, so where the selection
      // and hover outlines overlap the selection wins by being second.
      outColor = vec4(style.rgb * style.a + outColor.rgb * (1.0 - style.a),
                      style.a + outColor.a * (1.0 - style.a));
    }

    // Presenting: this pass IS the frame, because the scene was rendered into a
    // texture so its depth could be reused rather than rendered a second time.
    //
    // three writes working (linear) space to a render target whatever the
    // renderer's output space says, so the encode happens here. Tone mapping
    // does NOT: every material in this viewport opts out of it, so the
    // canvas path never applies any either, and running the renderer's ACES
    // here shifted every pixel in the frame the moment something was hovered.
    // A tone-mapped material added to this scene would have to be handled
    // again -- there is nowhere else this frame can learn about one.
    if (uPresents) {
      // Opaque, because the target was cleared to the colour the canvas sits
      // on. Rendering onto transparent black instead left every pixel
      // premultiplied by an alpha this would have to divide back out, and an
      // 8-bit target cannot survive that where alpha is low -- a half-lit
      // gizmo arm came back blown out.
      vec4 base = sRGBTransferOETF(vec4(texture2D(uScene, vUv).rgb, 1.0));
      gl_FragColor = vec4(outColor.rgb + base.rgb * (1.0 - outColor.a), 1.0);
      return;
    }

    // No outline here, so leave the pixel exactly as the frame rendered it.
    if (outColor.a <= 0.0) discard;
    gl_FragColor = outColor;
  }
`;function k(){return new o({uniforms:{uScene:{value:null},uPresents:{value:!1},uMask:{value:null},uResolution:{value:new a(1,1)},uThickness:{value:2},uSlotActive:{value:Array.from({length:2},()=>!1)},uVisibleColor:{value:Array.from({length:2},()=>new i)},uOccludedColor:{value:Array.from({length:2},()=>new i)}},vertexShader:D,fragmentShader:O,blending:5,blendEquation:100,blendSrc:201,blendDst:205,blendEquationAlpha:100,blendSrcAlpha:201,blendDstAlpha:205,depthTest:!1,depthWrite:!1,transparent:!0})}function A(e,t){e.uniforms.uPresents.value!==t&&(e.uniforms.uPresents.value=t,e.blending=t?0:5)}export{v as a,_ as c,E as i,h as l,A as n,y as o,w as r,g as s,k as t};