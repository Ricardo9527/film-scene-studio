import {postToFilmScene} from "/workspace-host.mjs";
import{a as e}from"./rolldown-runtime-B0Z9INg1.js";import{t}from"./react-tJoFEaIy.js";import{t as n}from"./jsx-runtime-B74pBk57.js";import{t as r}from"./button-CfWfhMLl.js";import{E as i,Lt as a,U as o,an as s,ar as c,fa as l,io as u,ir as d,jn as f,mo as p,no as m,on as h,pn as g,qa as _,ro as v,ta as y,tr as b}from"./three.core-DPcSYvwZ.js";import{i as x,o as S,r as C}from"./three.module--siJ5jIJ.js";import"./parametric-geometry-DPS6BQu5.js";import{Y as w,a as ee,c as te,i as T,l as E,r as D,s as ne}from"./shaders-9Sr_lcgJ.js";import{C as re,c as O,i as ie,o as ae,p as k,t as oe}from"./frustum-frame-geometry-DfIN736v.js";import{_ as A,d as se}from"./events-e51d7528.esm-BZt5F7RS.js";import{t as ce}from"./react-three-fiber.esm-Dh_g78SS.js";import{t as le}from"./animate-DRk3okAD.js";var ue=`
  uniform bool uIsOrthographic;
  uniform float uExpand;
  uniform float uPixelExpand;
  uniform float uViewportHeight;
  varying vec3 vViewNormal;
  varying vec3 vViewDir;

  void main() {
    // An InstancedMesh places its copies with a per-instance matrix that three
    // declares but does not apply for a ShaderMaterial, so every copy would
    // otherwise land on top of the first. The normal takes the same matrix, or a
    // non-uniformly scaled instance reads its fresnel off the unscaled shape.
    vec3 localPosition = position;
    vec3 localNormal = normal;
    #ifdef USE_INSTANCING
      localPosition = (instanceMatrix * vec4(position, 1.0)).xyz;
      localNormal = mat3(instanceMatrix) * normal;
    #endif
    // Pushed along its own normal, which is what makes a back-face shell an
    // outline of even width rather than a larger copy of the shape: a scale
    // grows every feature by the same FRACTION, so the band it leaves is
    // proportional to whatever it stands beside, and it moves the parts apart.
    // After the instance matrix, so an instanced outline expands about its own
    // copy rather than about the geometry's origin.
    vec4 viewPosition = modelViewMatrix * vec4(localPosition + localNormal * uExpand, 1.0);
    vViewNormal = normalize(normalMatrix * localNormal);
    // A second widening, in PIXELS rather than in the geometry's own units, so a
    // shell reads at the same width wherever the thing it rings has got to. The
    // world size of a pixel at this depth falls out of the projection: the
    // matrix's [1][1] is 1/tan(fov/2), and an orthographic camera has one
    // answer for the whole frame rather than one per depth.
    if (uPixelExpand > 0.0) {
      float depth = uIsOrthographic ? 1.0 : -viewPosition.z;
      float worldPerPixel = 2.0 * depth / (projectionMatrix[1][1] * uViewportHeight);
      viewPosition.xyz += vViewNormal * uPixelExpand * worldPerPixel;
    }
    // Perspective: direction surface -> camera (camera at view-space origin).
    // Orthographic: constant view direction down +Z in view space.
    vViewDir = uIsOrthographic ? vec3(0.0, 0.0, 1.0) : normalize(-viewPosition.xyz);
    gl_Position = projectionMatrix * viewPosition;
  }
`,de=e=>`
  ${e?w:``}
  uniform vec3 uColorIn;
  uniform vec3 uColorOut;
  uniform float uPower;
  uniform float uOpacity;
  varying vec3 vViewNormal;
  varying vec3 vViewDir;

  void main() {
    float facing = clamp(dot(normalize(vViewNormal), normalize(vViewDir)), 0.0, 1.0);
    float fresnel = pow(1.0 - facing, uPower);
    ${e?`if (uOpacity < screenDoorThreshold(gl_FragCoord.xy)) discard;`:``}
    gl_FragColor = vec4(mix(uColorIn, uColorOut, fresnel), ${e?`1.0`:`uOpacity`});
  }
`;function j({colorIn:e,colorOut:t,power:n=2,opacity:r=1,expand:i=0,pixelExpand:a=0,dithered:s=!1,side:c=0,depthTest:l=!0,depthWrite:u=!0}){return new y({uniforms:{uColorIn:{value:new o(e)},uColorOut:{value:new o(t)},uPower:{value:n},uOpacity:{value:r},uExpand:{value:i},uPixelExpand:{value:a},uViewportHeight:{value:1},uIsOrthographic:{value:!1}},vertexShader:ue,fragmentShader:de(s),transparent:!0,depthTest:l,depthWrite:u,side:c,toneMapped:!1,fog:!1})}function fe(e,t){e.uniforms.uIsOrthographic.value=t}function pe(e,t){e.uniforms.uViewportHeight.value=t}function me(e,t){e.uniforms.uPixelExpand.value=t}var M=e(t(),1),N=e(n(),1),he=`#A7A098`,ge=`#7F776F`,_e=`#D0CBC5`,ve=`#F5F2EF`,ye=`#2C2724`,be=`var(--spot-300)`;function xe(e,t,n){return{accent:e?n:t.selected,hover:t.hovered,body:_e,frustum:e?he:ge,outline:e?ve:ye}}function Se(e,t){return t.selected?e.accent:t.hovered?e.hover:e.frustum}function Ce(e,t){return t.selected?e.accent:t.hovered?e.hover:e.body}var we=1.5;x.line={worldUnits:{value:1},linewidth:{value:1},resolution:{value:new m},dashOffset:{value:0},dashScale:{value:1},dashSize:{value:1},gapSize:{value:1}},C.line={uniforms:_.merge([x.common,x.fog,x.line]),vertexShader:`
		#include <common>
		#include <color_pars_vertex>
		#include <fog_pars_vertex>
		#include <logdepthbuf_pars_vertex>
		#include <clipping_planes_pars_vertex>

		uniform float linewidth;
		uniform vec2 resolution;

		attribute vec3 instanceStart;
		attribute vec3 instanceEnd;

		attribute vec3 instanceColorStart;
		attribute vec3 instanceColorEnd;

		#ifdef WORLD_UNITS

			varying vec4 worldPos;
			varying vec3 worldStart;
			varying vec3 worldEnd;

			#ifdef USE_DASH

				varying vec2 vUv;

			#endif

		#else

			varying vec2 vUv;

		#endif

		#ifdef USE_DASH

			uniform float dashScale;
			attribute float instanceDistanceStart;
			attribute float instanceDistanceEnd;
			varying float vLineDistance;

		#endif

		float trimSegmentAlpha( const in vec4 start, const in vec4 end ) {

			// compute the interpolation factor needed to trim the segment so it terminates
			// between the camera plane and the near plane

			// conservative estimate of the near plane
			float a = projectionMatrix[ 2 ][ 2 ]; // 3nd entry in 3th column
			float b = projectionMatrix[ 3 ][ 2 ]; // 3nd entry in 4th column

			// we need different nearEstimate formula for reversed and default depth buffer
			// a is positive with a reversed depth buffer so it can be used for controlling the code flow
			float nearEstimate = ( a > 0.0 ) ? ( - b / ( a + 1.0 ) ) : ( - 0.5 * b / a );

			return ( nearEstimate - start.z ) / ( end.z - start.z );

		}

		void main() {

			#ifdef USE_COLOR

				vColor.xyz = ( position.y < 0.5 ) ? instanceColorStart : instanceColorEnd;

			#endif

			float aspect = resolution.x / resolution.y;

			// camera space
			vec4 start = modelViewMatrix * vec4( instanceStart, 1.0 );
			vec4 end = modelViewMatrix * vec4( instanceEnd, 1.0 );

			#ifdef USE_DASH

				float lineDistanceStart = dashScale * instanceDistanceStart;
				float lineDistanceEnd = dashScale * instanceDistanceEnd;

			#endif

			#ifdef WORLD_UNITS

				worldStart = start.xyz;
				worldEnd = end.xyz;

			#else

				vUv = uv;

			#endif

			// special case for perspective projection, and segments that terminate either in, or behind, the camera plane
			// clearly the gpu firmware has a way of addressing this issue when projecting into ndc space
			// but we need to perform ndc-space calculations in the shader, so we must address this issue directly
			// perhaps there is a more elegant solution -- WestLangley

			bool perspective = ( projectionMatrix[ 2 ][ 3 ] == - 1.0 ); // 4th entry in the 3rd column

			if ( perspective ) {

				if ( start.z < 0.0 && end.z >= 0.0 ) {

					float alpha = trimSegmentAlpha( start, end );
					end.xyz = mix( start.xyz, end.xyz, alpha );

					#ifdef USE_DASH

						lineDistanceEnd = mix( lineDistanceStart, lineDistanceEnd, alpha );

					#endif

				} else if ( end.z < 0.0 && start.z >= 0.0 ) {

					float alpha = trimSegmentAlpha( end, start );
					start.xyz = mix( end.xyz, start.xyz, alpha );

					#ifdef USE_DASH

						lineDistanceStart = mix( lineDistanceEnd, lineDistanceStart, alpha );

					#endif

				}

			}

			#ifdef USE_DASH

				vLineDistance = ( position.y < 0.5 ) ? lineDistanceStart : lineDistanceEnd;
				vUv = uv;

			#endif

			// clip space
			vec4 clipStart = projectionMatrix * start;
			vec4 clipEnd = projectionMatrix * end;

			// ndc space
			vec3 ndcStart = clipStart.xyz / clipStart.w;
			vec3 ndcEnd = clipEnd.xyz / clipEnd.w;

			// direction
			vec2 dir = ndcEnd.xy - ndcStart.xy;

			// account for clip-space aspect ratio
			dir.x *= aspect;
			dir = normalize( dir );

			#ifdef WORLD_UNITS

				vec3 worldDir = normalize( end.xyz - start.xyz );
				vec3 tmpFwd = normalize( mix( start.xyz, end.xyz, 0.5 ) );
				vec3 worldUp = normalize( cross( worldDir, tmpFwd ) );
				vec3 worldFwd = cross( worldDir, worldUp );
				worldPos = position.y < 0.5 ? start: end;

				// height offset
				float hw = linewidth * 0.5;
				worldPos.xyz += position.x < 0.0 ? hw * worldUp : - hw * worldUp;

				// don't extend the line if we're rendering dashes because we
				// won't be rendering the endcaps
				#ifndef USE_DASH

					// cap extension
					worldPos.xyz += position.y < 0.5 ? - hw * worldDir : hw * worldDir;

					// add width to the box
					worldPos.xyz += worldFwd * hw;

					// endcaps
					if ( position.y > 1.0 || position.y < 0.0 ) {

						worldPos.xyz -= worldFwd * 2.0 * hw;

					}

				#endif

				// project the worldpos
				vec4 clip = projectionMatrix * worldPos;

				// shift the depth of the projected points so the line
				// segments overlap neatly
				vec3 clipPose = ( position.y < 0.5 ) ? ndcStart : ndcEnd;
				clip.z = clipPose.z * clip.w;

			#else

				vec2 offset = vec2( dir.y, - dir.x );
				// undo aspect ratio adjustment
				dir.x /= aspect;
				offset.x /= aspect;

				// sign flip
				if ( position.x < 0.0 ) offset *= - 1.0;

				// endcaps
				if ( position.y < 0.0 ) {

					offset += - dir;

				} else if ( position.y > 1.0 ) {

					offset += dir;

				}

				// adjust for linewidth
				offset *= linewidth;

				// adjust for clip-space to screen-space conversion // maybe resolution should be based on viewport ...
				offset /= resolution.y;

				// select end
				vec4 clip = ( position.y < 0.5 ) ? clipStart : clipEnd;

				// back to clip space
				offset *= clip.w;

				clip.xy += offset;

			#endif

			gl_Position = clip;

			vec4 mvPosition = ( position.y < 0.5 ) ? start : end; // this is an approximation

			#include <logdepthbuf_vertex>
			#include <clipping_planes_vertex>
			#include <fog_vertex>

		}
		`,fragmentShader:`
		uniform vec3 diffuse;
		uniform float opacity;
		uniform float linewidth;

		#ifdef USE_DASH

			uniform float dashOffset;
			uniform float dashSize;
			uniform float gapSize;

		#endif

		varying float vLineDistance;

		#ifdef WORLD_UNITS

			varying vec4 worldPos;
			varying vec3 worldStart;
			varying vec3 worldEnd;

			#ifdef USE_DASH

				varying vec2 vUv;

			#endif

		#else

			varying vec2 vUv;

		#endif

		#include <common>
		#include <color_pars_fragment>
		#include <fog_pars_fragment>
		#include <logdepthbuf_pars_fragment>
		#include <clipping_planes_pars_fragment>

		vec2 closestLineToLine(vec3 p1, vec3 p2, vec3 p3, vec3 p4) {

			float mua;
			float mub;

			vec3 p13 = p1 - p3;
			vec3 p43 = p4 - p3;

			vec3 p21 = p2 - p1;

			float d1343 = dot( p13, p43 );
			float d4321 = dot( p43, p21 );
			float d1321 = dot( p13, p21 );
			float d4343 = dot( p43, p43 );
			float d2121 = dot( p21, p21 );

			float denom = d2121 * d4343 - d4321 * d4321;

			float numer = d1343 * d4321 - d1321 * d4343;

			mua = numer / denom;
			mua = clamp( mua, 0.0, 1.0 );
			mub = ( d1343 + d4321 * ( mua ) ) / d4343;
			mub = clamp( mub, 0.0, 1.0 );

			return vec2( mua, mub );

		}

		void main() {

			float alpha = opacity;
			vec4 diffuseColor = vec4( diffuse, alpha );

			#include <clipping_planes_fragment>

			#ifdef USE_DASH

				if ( vUv.y < - 1.0 || vUv.y > 1.0 ) discard; // discard endcaps

				if ( mod( vLineDistance + dashOffset, dashSize + gapSize ) > dashSize ) discard; // todo - FIX

			#endif

			#ifdef WORLD_UNITS

				// Find the closest points on the view ray and the line segment
				vec3 rayEnd = normalize( worldPos.xyz ) * 1e5;
				vec3 lineDir = worldEnd - worldStart;
				vec2 params = closestLineToLine( worldStart, worldEnd, vec3( 0.0, 0.0, 0.0 ), rayEnd );

				vec3 p1 = worldStart + lineDir * params.x;
				vec3 p2 = rayEnd * params.y;
				vec3 delta = p1 - p2;
				float len = length( delta );
				float norm = len / linewidth;

				#ifndef USE_DASH

					#ifdef USE_ALPHA_TO_COVERAGE

						float dnorm = fwidth( norm );
						alpha = 1.0 - smoothstep( 0.5 - dnorm, 0.5 + dnorm, norm );

					#else

						if ( norm > 0.5 ) {

							discard;

						}

					#endif

				#endif

			#else

				#ifdef USE_ALPHA_TO_COVERAGE

					// artifacts appear on some hardware if a derivative is taken within a conditional
					float a = vUv.x;
					float b = ( vUv.y > 0.0 ) ? vUv.y - 1.0 : vUv.y + 1.0;
					float len2 = a * a + b * b;
					float dlen = fwidth( len2 );

					if ( abs( vUv.y ) > 1.0 ) {

						alpha = 1.0 - smoothstep( 1.0 - dlen, 1.0 + dlen, len2 );

					}

				#else

					if ( abs( vUv.y ) > 1.0 ) {

						float a = vUv.x;
						float b = ( vUv.y > 0.0 ) ? vUv.y - 1.0 : vUv.y + 1.0;
						float len2 = a * a + b * b;

						if ( len2 > 1.0 ) discard;

					}

				#endif

			#endif

			#include <logdepthbuf_fragment>
			#include <color_fragment>

			gl_FragColor = vec4( diffuseColor.rgb, alpha );

			#include <tonemapping_fragment>
			#include <colorspace_fragment>
			#include <fog_fragment>
			#include <premultiplied_alpha_fragment>

		}
		`};var P=class extends y{constructor(e){super({type:`LineMaterial`,uniforms:_.clone(C.line.uniforms),vertexShader:C.line.vertexShader,fragmentShader:C.line.fragmentShader,clipping:!0}),this.isLineMaterial=!0,this.setValues(e)}get color(){return this.uniforms.diffuse.value}set color(e){this.uniforms.diffuse.value=e}get worldUnits(){return`WORLD_UNITS`in this.defines}set worldUnits(e){e===!0!==this.worldUnits&&(this.needsUpdate=!0),e===!0?this.defines.WORLD_UNITS=``:delete this.defines.WORLD_UNITS}get linewidth(){return this.uniforms.linewidth.value}set linewidth(e){this.uniforms.linewidth&&(this.uniforms.linewidth.value=e)}get dashed(){return`USE_DASH`in this.defines}set dashed(e){e===!0!==this.dashed&&(this.needsUpdate=!0),e===!0?this.defines.USE_DASH=``:delete this.defines.USE_DASH}get dashScale(){return this.uniforms.dashScale.value}set dashScale(e){this.uniforms.dashScale.value=e}get dashSize(){return this.uniforms.dashSize.value}set dashSize(e){this.uniforms.dashSize.value=e}get dashOffset(){return this.uniforms.dashOffset.value}set dashOffset(e){this.uniforms.dashOffset.value=e}get gapSize(){return this.uniforms.gapSize.value}set gapSize(e){this.uniforms.gapSize.value=e}get opacity(){return this.uniforms.opacity.value}set opacity(e){this.uniforms&&(this.uniforms.opacity.value=e)}get resolution(){return this.uniforms.resolution.value}set resolution(e){this.uniforms.resolution.value.copy(e)}get alphaToCoverage(){return`USE_ALPHA_TO_COVERAGE`in this.defines}set alphaToCoverage(e){this.defines&&(e===!0!==this.alphaToCoverage&&(this.needsUpdate=!0),e===!0?this.defines.USE_ALPHA_TO_COVERAGE=``:delete this.defines.USE_ALPHA_TO_COVERAGE)}},F;function Te(){if(F)return F;let e=C.line;if(!e)throw Error(`GradientStopsLineMaterial: ShaderLib has no line shader`);return F={vertexShader:E(e.vertexShader,`void main() {`,[`attribute vec2 gradientT;`,`varying float vGradientT;`,`void main() {`,`	vGradientT = ( position.y < 0.5 ) ? gradientT.x : gradientT.y;`].join(`
`),`GradientStopsLineMaterial`),fragmentShader:E(E(e.fragmentShader,`void main() {`,[`uniform vec3 gradientColorStart;`,`uniform vec3 gradientColorMid;`,`uniform vec3 gradientColorEnd;`,`uniform float gradientAlphaStart;`,`uniform float gradientAlphaMid;`,`uniform float gradientAlphaEnd;`,`varying float vGradientT;`,`void main() {`].join(`
`),`GradientStopsLineMaterial`),`gl_FragColor = vec4( diffuseColor.rgb, alpha );`,[`vec3 gradientColor = ( vGradientT < 0.5 )`,`		? mix( gradientColorStart, gradientColorMid, vGradientT * 2.0 )`,`		: mix( gradientColorMid, gradientColorEnd, vGradientT * 2.0 - 1.0 );`,`	float gradientAlpha = ( vGradientT < 0.5 )`,`		? mix( gradientAlphaStart, gradientAlphaMid, vGradientT * 2.0 )`,`		: mix( gradientAlphaMid, gradientAlphaEnd, vGradientT * 2.0 - 1.0 );`,`	gl_FragColor = vec4( gradientColor, alpha * gradientAlpha );`].join(`
`),`GradientStopsLineMaterial`)},F}var I=class extends P{constructor(e){super(e);let{vertexShader:t,fragmentShader:n}=Te();this.vertexShader=t,this.fragmentShader=n,this.uniforms.gradientColorStart={value:new o(16777215)},this.uniforms.gradientColorMid={value:new o(16777215)},this.uniforms.gradientColorEnd={value:new o(16777215)},this.uniforms.gradientAlphaStart={value:1},this.uniforms.gradientAlphaMid={value:1},this.uniforms.gradientAlphaEnd={value:1}}slot(e){let t=this.uniforms[e];if(!t)throw Error(`GradientStopsLineMaterial: no uniform ${e}`);return t}get gradientColorStart(){return this.slot(`gradientColorStart`).value}get gradientColorMid(){return this.slot(`gradientColorMid`).value}get gradientColorEnd(){return this.slot(`gradientColorEnd`).value}get gradientAlphaStart(){return this.slot(`gradientAlphaStart`).value}set gradientAlphaStart(e){this.slot(`gradientAlphaStart`).value=e}get gradientAlphaMid(){return this.slot(`gradientAlphaMid`).value}set gradientAlphaMid(e){this.slot(`gradientAlphaMid`).value=e}get gradientAlphaEnd(){return this.slot(`gradientAlphaEnd`).value}set gradientAlphaEnd(e){this.slot(`gradientAlphaEnd`).value=e}},Ee=1e5,De=new i,L=new v,R=class extends s{constructor(){super(),this.isLineSegmentsGeometry=!0,this.type=`LineSegmentsGeometry`,this.setIndex([0,2,1,2,3,1,2,4,3,4,5,3,4,6,5,6,7,5]),this.setAttribute(`position`,new a([-1,2,0,1,2,0,-1,1,0,1,1,0,-1,0,0,1,0,0,-1,-1,0,1,-1,0],3)),this.setAttribute(`uv`,new a([-1,2,1,2,-1,1,1,1,-1,-1,1,-1,-1,-2,1,-2],2))}applyMatrix4(e){let t=this.attributes.instanceStart,n=this.attributes.instanceEnd;return t!==void 0&&(t.applyMatrix4(e),n.applyMatrix4(e),t.needsUpdate=!0),this.boundingBox!==null&&this.computeBoundingBox(),this.boundingSphere!==null&&this.computeBoundingSphere(),this}setPositions(e){let t;e instanceof Float32Array?t=e:Array.isArray(e)&&(t=new Float32Array(e));let n=new h(t,6,1);return this.setAttribute(`instanceStart`,new g(n,3,0)),this.setAttribute(`instanceEnd`,new g(n,3,3)),this.instanceCount=this.attributes.instanceStart.count,this.computeBoundingBox(),this.computeBoundingSphere(),this}setColors(e){let t;e instanceof Float32Array?t=e:Array.isArray(e)&&(t=new Float32Array(e));let n=new h(t,6,1);return this.setAttribute(`instanceColorStart`,new g(n,3,0)),this.setAttribute(`instanceColorEnd`,new g(n,3,3)),this}fromWireframeGeometry(e){return this.setPositions(e.attributes.position.array),this}fromEdgesGeometry(e){return this.setPositions(e.attributes.position.array),this}fromMesh(e){return this.fromWireframeGeometry(new p(e.geometry)),this}fromLineSegments(e){let t=e.geometry;return this.setPositions(t.attributes.position.array),this}computeBoundingBox(){this.boundingBox===null&&(this.boundingBox=new i);let e=this.attributes.instanceStart,t=this.attributes.instanceEnd;e!==void 0&&t!==void 0&&(this.boundingBox.setFromBufferAttribute(e),De.setFromBufferAttribute(t),this.boundingBox.union(De))}computeBoundingSphere(){this.boundingSphere===null&&(this.boundingSphere=new l),this.boundingBox===null&&this.computeBoundingBox();let e=this.attributes.instanceStart,t=this.attributes.instanceEnd;if(e!==void 0&&t!==void 0){let n=this.boundingSphere.center;this.boundingBox.getCenter(n);let r=0;for(let i=0,a=e.count;i<a;i++)L.fromBufferAttribute(e,i),r=Math.max(r,n.distanceToSquared(L)),L.fromBufferAttribute(t,i),r=Math.max(r,n.distanceToSquared(L));this.boundingSphere.radius=Math.sqrt(r),isNaN(this.boundingSphere.radius)&&console.error(`THREE.LineSegmentsGeometry.computeBoundingSphere(): Computed radius is NaN. The instanced position data is likely to have NaN values.`,this)}}toJSON(){}},z=new Set;function Oe(e){return z.add(e),()=>{z.delete(e)}}function ke(){for(let e of z)e()}var Ae=class{value;controls=null;constructor(e){this.value=e}setTarget(e,t={}){if(this.controls?.stop(),this.value===e){this.controls=null;return}this.controls=le(this.value,e,{duration:.18,ease:`easeOut`,...t,onUpdate:e=>{this.value=e,ke()}})}set(e){this.controls?.stop(),this.controls=null,this.value=e,ke()}stop(){this.controls?.stop(),this.controls=null}};function je(){let e=A(e=>e.invalidate);return(0,M.useEffect)(()=>Oe(e),[e]),null}var B=new u,Me=new v,Ne=new v,V=new u,H=new u,U=new u,W=new v,G=new d,K=new f,Pe=new v,q=new i,J=new l,Y=new u,X,Z;function Fe(e,t,n){return Y.set(0,0,-t,1).applyMatrix4(e.projectionMatrix),Y.multiplyScalar(1/Y.w),Y.x=Z/n.width,Y.y=Z/n.height,Y.applyMatrix4(e.projectionMatrixInverse),Y.multiplyScalar(1/Y.w),Math.abs(Math.max(Y.x,Y.y))}function Ie(e,t){let n=e.matrixWorld,r=e.geometry,i=r.attributes.instanceStart,a=r.attributes.instanceEnd,o=Math.min(r.instanceCount,i.count);for(let r=0,s=o;r<s;r++){K.start.fromBufferAttribute(i,r),K.end.fromBufferAttribute(a,r),K.applyMatrix4(n);let o=new v,s=new v;X.distanceSqToSegment(K.start,K.end,s,o),s.distanceTo(o)<Z*.5&&t.push({point:s,pointOnLine:o,distance:X.origin.distanceTo(s),object:e,face:null,faceIndex:r,uv:null,uv1:null})}}function Le(e,t,n){let r=t.projectionMatrix,i=e.material.resolution,a=e.matrixWorld,o=e.geometry,s=o.attributes.instanceStart,c=o.attributes.instanceEnd,l=Math.min(o.instanceCount,s.count),u=-t.near;X.at(1,U),U.w=1,U.applyMatrix4(t.matrixWorldInverse),U.applyMatrix4(r),U.multiplyScalar(1/U.w),U.x*=i.x/2,U.y*=i.y/2,U.z=0,W.copy(U),G.multiplyMatrices(t.matrixWorldInverse,a);for(let t=0,o=l;t<o;t++){if(V.fromBufferAttribute(s,t),H.fromBufferAttribute(c,t),V.w=1,H.w=1,V.applyMatrix4(G),H.applyMatrix4(G),V.z>u&&H.z>u)continue;if(V.z>u){let e=V.z-H.z,t=(V.z-u)/e;V.lerp(H,t)}else if(H.z>u){let e=H.z-V.z,t=(H.z-u)/e;H.lerp(V,t)}V.applyMatrix4(r),H.applyMatrix4(r),V.multiplyScalar(1/V.w),H.multiplyScalar(1/H.w),V.x*=i.x/2,V.y*=i.y/2,H.x*=i.x/2,H.y*=i.y/2,K.start.copy(V),K.start.z=0,K.end.copy(H),K.end.z=0;let o=K.closestPointToPointParameter(W,!0);K.at(o,Pe);let l=b.lerp(V.z,H.z,o),d=l>=-1&&l<=1,f=W.distanceTo(Pe)<Z*.5;if(d&&f){K.start.fromBufferAttribute(s,t),K.end.fromBufferAttribute(c,t),K.start.applyMatrix4(a),K.end.applyMatrix4(a);let r=new v,i=new v;X.distanceSqToSegment(K.start,K.end,i,r),n.push({point:i,pointOnLine:r,distance:X.origin.distanceTo(i),object:e,face:null,faceIndex:t,uv:null,uv1:null})}}}var Q=class extends c{constructor(e=new R,t=new P({color:Math.random()*16777215})){super(e,t),this.isLineSegments2=!0,this.type=`LineSegments2`}computeLineDistances(){let e=this.geometry,t=e.attributes.instanceStart,n=e.attributes.instanceEnd,r=new Float32Array(2*t.count);for(let e=0,i=0,a=t.count;e<a;e++,i+=2)Me.fromBufferAttribute(t,e),Ne.fromBufferAttribute(n,e),r[i]=i===0?0:r[i-1],r[i+1]=r[i]+Me.distanceTo(Ne);let i=new h(r,2,1);return e.setAttribute(`instanceDistanceStart`,new g(i,1,0)),e.setAttribute(`instanceDistanceEnd`,new g(i,1,1)),this}raycast(e,t){let n=this.material.worldUnits,r=e.camera;if(r===null&&!n&&console.error(`LineSegments2: "Raycaster.camera" needs to be set in order to raycast against LineSegments2 while worldUnits is set to false.`),n===!1&&(this.material.resolution.x===0||this.material.resolution.y===0))return;let i=e.params.Line2===void 0?0:e.params.Line2.threshold||0;X=e.ray;let a=this.matrixWorld,o=this.geometry,s=this.material;Z=s.linewidth+i,o.boundingSphere===null&&o.computeBoundingSphere(),J.copy(o.boundingSphere).applyMatrix4(a);let c;if(c=n?Z*.5:Fe(r,Math.max(r.near,J.distanceToPoint(X.origin)),s.resolution),J.radius+=c,X.intersectsSphere(J)===!1)return;o.boundingBox===null&&o.computeBoundingBox(),q.copy(o.boundingBox).applyMatrix4(a);let l;l=n?Z*.5:Fe(r,Math.max(r.near,q.distanceToPoint(X.origin)),s.resolution),q.expandByScalar(l),X.intersectsBox(q)!==!1&&(n?Ie(this,t):Le(this,r,t))}onBeforeRender(e){let t=this.material.uniforms;t&&t.resolution&&(e.getViewport(B),this.material.uniforms.resolution.value.set(B.z,B.w))}},Re=new o;function ze({color:e,cornerHoveredRef:t,depth:n,hovered:r,invalidate:i,pixelToWorldAt:a,projection:o,selected:s}){let c=(0,M.useRef)([]),{geometry:l,line:u,occludedLine:d,positions:f}=(0,M.useMemo)(()=>{let e=oe,t=new R,n=new h(new Float32Array(e*6),6,1);t.setAttribute(`instanceStart`,new g(n,3,0)),t.setAttribute(`instanceEnd`,new g(n,3,3));let r=new h(new Float32Array(e*2).fill(1),2,1);t.setAttribute(`gradientT`,new g(r,2,0)),t.instanceCount=e;let i=e=>{let n=new I({depthWrite:!1,linewidth:3,transparent:!0,worldUnits:!1,...e?{depthFunc:6}:{}});D(n);let r=new Q(t,n);return r.frustumCulled=!1,r.renderOrder=e?.85:.95,r.raycast=()=>null,r};return{geometry:t,line:i(!1),occludedLine:i(!0),positions:n}},[]);return(0,M.useEffect)(()=>()=>{l.dispose(),u.material.dispose(),d.material.dispose()},[l,u,d]),se(({gl:l,size:p})=>{let m=O(s,r,t?.current??!1);Re.set(e);for(let e of[u,d]){let t=e.material;t.resolution.set(p.width,p.height),te(t,l.getPixelRatio());for(let e of[`gradientColorStart`,`gradientColorMid`,`gradientColorEnd`])(t.uniforms[e]?.value)?.copy(Re)}T(u.material,m),T(d.material,m*ee);let h=a(n),g=[o.fovDeg,o.aspectWidth,o.aspectHeight,o.dollyZoom,n,h];if(g.every((e,t)=>e===c.current[t]))return;let _=ie(o,n,h);ae(_,f.array),f.needsUpdate=!0,c.current=g,i?.()}),(0,N.jsxs)(N.Fragment,{children:[(0,N.jsx)(`primitive`,{object:u}),(0,N.jsx)(`primitive`,{object:d})]})}var Be=[[-1,-1],[1,-1],[1,1],[-1,1]],$=.18,Ve=new o;function He(e,t){return e.length===t.length&&e.every((e,n)=>e===t[n])}function Ue({aspectHeight:e,aspectWidth:t,color:n,cornerHoveredRef:r,dollyZoom:i,extent:a,fovDeg:o,hovered:s,invalidate:c,selected:l}){let u=(0,M.useRef)([]),d=(0,M.useRef)({coverage:O(l,s,r?.current??!1),elapsed:$}),{geometry:f,line:p,occludedLine:m}=(0,M.useMemo)(()=>{let e=new R,t=Be.length*16,n=new h(new Float32Array(t*6),6,1);e.setAttribute(`instanceStart`,new g(n,3,0)),e.setAttribute(`instanceEnd`,new g(n,3,3));let r=new h(new Float32Array(t*2),2,1);e.setAttribute(`gradientT`,new g(r,2,0)),e.instanceCount=t;let i=t=>{let n=new I({depthWrite:!1,linewidth:we,transparent:!0,worldUnits:!1,...t?{depthFunc:6}:{}});D(n);let r=new Q(e,n);return r.frustumCulled=!1,r.renderOrder=t?.8:.9,r.raycast=()=>null,r};return{geometry:e,line:i(!1),occludedLine:i(!0)}},[]);return(0,M.useEffect)(()=>()=>{f.dispose(),p.material.dispose(),m.material.dispose()},[f,p,m]),se(({gl:h,size:g},_)=>{let v=d.current,y=O(l,s,r?.current??!1);if(y!==v.coverage&&v.elapsed>=$&&(v.elapsed=0),v.elapsed<$){v.elapsed=Math.min(v.elapsed+_,$);let e=v.elapsed/$;v.coverage+=(y-v.coverage)*e,c?.()}Ve.set(n);for(let e of[p,m]){let t=e.material;t.resolution.set(g.width,g.height),te(t,h.getPixelRatio());for(let e of[`gradientColorStart`,`gradientColorMid`,`gradientColorEnd`])(t.uniforms[e]?.value)?.copy(Ve)}T(p.material,v.coverage),T(m.material,v.coverage*ee);let b=[o,t,e,i,a];if(He(b,u.current))return;let x={aspectHeight:e,aspectWidth:t,dollyZoom:i,fovDeg:o},S=f.getAttribute(`instanceStart`),C=f.getAttribute(`gradientT`),w=S.data.array,E=C.data.array,D=0;for(let[e,t]of Be)for(let n=0;n<16;n+=1){let r=n/16,i=(n+1)/16,o=a-k,s=k+o*r,c=k+o*i,l=re(x,s),u=re(x,c),d=D*6;w[d]=e*l.halfWidth,w[d+1]=t*l.halfHeight,w[d+2]=-s,w[d+3]=e*u.halfWidth,w[d+4]=t*u.halfHeight,w[d+5]=-c,E[D*2]=1-r,E[D*2+1]=1-i,D+=1}S.data.needsUpdate=!0,C.data.needsUpdate=!0,u.current=b}),(0,N.jsxs)(N.Fragment,{children:[(0,N.jsx)(`primitive`,{object:p}),(0,N.jsx)(`primitive`,{object:m})]})}var We={createFresnelMaterial:j,createOccludedFresnelMaterial:e=>{let t=j(e);return t.depthFunc=6,t.depthWrite=!1,ne(t),t},FrustumFrames:ze,FrustumLines:Ue},Ge=(0,M.createContext)(We);function Ke(){return(0,M.use)(Ge)}var qe=8e6;function Je(e,t,n,r,i=!1){let a=Math.sqrt(qe/Math.max(1,e*t)),o=Math.min(n,r,a);return Math.max(1,i&&e*o>3e3?o/Math.SQRT2:o)}function Ye({children:e,className:t,frameloop:n,gl:i,maxDpr:a=2,paused:o=!1,reduced:s=!1,...c}){let[l,u]=(0,M.useState)(!1),[d,f]=(0,M.useState)(()=>Je(window.innerWidth,window.innerHeight,window.devicePixelRatio,a,s));return l?(0,N.jsx)(`div`,{className:`flex h-full w-full items-center justify-center ${t??``}`,role:`alert`,children:(0,N.jsxs)(`div`,{className:`flex max-w-sm flex-col items-center rounded-4 ui-material-popup px-6 py-5 text-center shadow-lg`,children:[(0,N.jsx)(`p`,{className:`text-sm font-medium`,children:`3D is not available in this browser`}),(0,N.jsx)(`p`,{className:`mt-0.5 text-xs text-neutral-subdued`,children:`Turn on graphics acceleration in your browser settings, or try another browser.`}),(0,N.jsx)(r,{className:`mt-3`,onClick:()=>window.location.reload(),size:`sm`,children:`Reload`})]})}):(0,N.jsxs)(ce,{...c,className:t,dpr:d,frameloop:o?`never`:n,gl:e=>{try{return new S({...e,...i})}catch(e){postToFilmScene("error",{message:e instanceof Error?e.message:"无法初始化 Chisel 视口。"});throw u(!0),e}},children:[(0,N.jsx)(Ze,{maxDpr:a,onDpr:f,reduced:s}),(0,N.jsx)(Xe,{paused:o}),e]})}function Xe({paused:e}){let t=A(e=>e.invalidate);return(0,M.useEffect)(()=>{e||t()},[t,e]),null}function Ze({maxDpr:e,onDpr:t,reduced:n}){let{height:r,width:i}=A(e=>e.size),[a,o]=(0,M.useState)(window.devicePixelRatio);return(0,M.useEffect)(()=>{let e=window.matchMedia(`(resolution: ${a}dppx)`),t=()=>o(window.devicePixelRatio);return e.addEventListener(`change`,t),()=>e.removeEventListener(`change`,t)},[a]),(0,M.useEffect)(()=>{t(Je(i,r,a,e,n))},[a,r,e,t,n,i]),null}export{Se as _,Ue as a,me as b,Ae as c,I as d,P as f,Ce as g,xe as h,Ke as i,R as l,be as m,Je as n,Q as o,we as p,Ge as r,je as s,Ye as t,Ee as u,j as v,pe as x,fe as y};