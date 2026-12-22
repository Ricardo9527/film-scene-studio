import{ro as e,ta as t}from"./three.core-DPcSYvwZ.js";import{J as n,q as r}from"./shaders-9Sr_lcgJ.js";import{t as i}from"./fullscreen-DZYQHUy6.js";var a={kind:`none`,strength:0},o=.4,s={fisheye:`Fish-eye`,none:`Rectilinear`,panini:`Panini`};function c(e){return e.kind===`none`||e.strength<=0}function l(e,t){let n=Math.tan(e*.5);return{sx:n*t,sy:n}}function u(e,t){return(t+1)/(t*Math.sqrt(e*e+1)+1)}function d(e,t,n){if(c(e))return 1;let{sx:r,sy:i}=l(t,n);return 1/u(e.kind===`panini`?r:Math.hypot(r,i),e.strength)}function f(e,t,n,r,i,a){if(c(e))return[t,n];let{sx:o,sy:s}=l(i,a),d=u(e.kind===`panini`?t*o:Math.hypot(t*o,n*s),e.strength)*r;return[t*d,n*d]}function p(e,t,n,r,i,a){if(c(e))return[1,0,0,1];let{sx:o,sy:s}=l(i,a),d=t*o,f=n*s,p=e.strength,m=e.kind===`panini`?d:Math.hypot(d,f),h=Math.sqrt(m*m+1),g=u(m,p),_=-(p+1)*p/(h*(p*h+1)**2),v=_*d,y=e.kind===`panini`?0:_*f;return[r*(g+d*v),r*d*y,r*f*v,r*(g+f*y)]}function m(e,t,n,r,i,a){let[o,s,c,l]=p(e,t,n,r,i,a);return Math.sqrt(Math.abs(o*l-s*c))}new e;function h(e,t,i){if(!e||c(e)){r.value.set(0,1,0),n.value.set(0,0);return}r.value.set(e.strength,t,+(e.kind===`panini`));let a=i?.projectionMatrix.elements;n.value.set(a?a[8]/a[0]:0,a?a[9]/a[5]:0)}function g(e,t,n,r,i,a){if(c(e))return[t,n];let{sx:o,sy:s}=l(i,a);if(e.kind===`panini`){let i=_(t,e.strength,r,o),a=u(i*o,e.strength)*r;return[i,a===0?n:n/a]}let d=v(t,n,e.strength,r,o,s);return d===0?[t,n]:[t/d,n/d]}function _(e,t,n,r){if(e===0)return 0;let i=e=>e*u(e*r,t)*n,a=n*(t+1),o=e*e*t*t*r*r-a*a,s=2*a*e,c=e*e*(t*t-1);if(Math.abs(o)<1e-12)return s===0?e:-c/s;let l=s*s-4*o*c;if(l<0)return e;let d=Math.sqrt(l),f=(-s+d)/(2*o),p=(-s-d)/(2*o);return Math.abs(i(f)-e)<=Math.abs(i(p)-e)?f:p}function v(e,t,n,r,i,a){let o=Math.hypot(e*i,t*a),s=r*(n+1),c=n*n-1,l=2*s,d=n*n*o*o-s*s;if(Math.abs(c)<1e-12)return l===0?r:-d/l;let f=l*l-4*c*d;if(f<0)return r;let p=Math.sqrt(f),m=(-l+p)/(2*c),h=(-l-p)/(2*c),g=e=>e>0?Math.abs(u(o/e,n)*r-e):1/0;return g(m)<=g(h)?m:h}var y=`
  precision highp float;
  varying vec2 vUv;
  uniform sampler2D uScene;
  uniform float uStrength;
  uniform float uZoom;
  uniform float uEdgeSlopeX;
  uniform float uEdgeSlopeY;
  uniform float uPanini;

  float warpScale(float reach, float d) {
    return (d + 1.0) / (d * sqrt(reach * reach + 1.0) + 1.0);
  }

  float paniniForwardX(float x, float d, float zoom, float sx) {
    return x * warpScale(x * sx, d) * zoom;
  }

  float solvePaniniX(float px, float d, float zoom, float sx) {
    if (px == 0.0) return 0.0;
    float k = zoom * (d + 1.0);
    float quadratic = px * px * d * d * sx * sx - k * k;
    float linear = 2.0 * k * px;
    float constant = px * px * (d * d - 1.0);
    if (abs(quadratic) < 1e-12) {
      return linear != 0.0 ? -constant / linear : px;
    }
    float discriminant = linear * linear - 4.0 * quadratic * constant;
    if (discriminant < 0.0) return px;
    float root = sqrt(discriminant);
    float first = (-linear + root) / (2.0 * quadratic);
    float second = (-linear - root) / (2.0 * quadratic);
    return abs(paniniForwardX(first, d, zoom, sx) - px) <=
      abs(paniniForwardX(second, d, zoom, sx) - px) ? first : second;
  }

  float solveFisheyeScale(float radius, float d, float zoom) {
    float k = zoom * (d + 1.0);
    float quadratic = d * d - 1.0;
    float linear = 2.0 * k;
    float constant = d * d * radius * radius - k * k;
    if (abs(quadratic) < 1e-12) {
      return linear != 0.0 ? -constant / linear : zoom;
    }
    float discriminant = linear * linear - 4.0 * quadratic * constant;
    if (discriminant < 0.0) return zoom;
    float root = sqrt(discriminant);
    float first = (-linear + root) / (2.0 * quadratic);
    float second = (-linear - root) / (2.0 * quadratic);
    float firstError = first > 0.0 ? abs(warpScale(radius / first, d) * zoom - first) : 1e30;
    float secondError = second > 0.0 ? abs(warpScale(radius / second, d) * zoom - second) : 1e30;
    return firstError <= secondError ? first : second;
  }

  vec2 unwarp(vec2 p, float d, float zoom, float sx, float sy, bool panini) {
    if (panini) {
      float x = solvePaniniX(p.x, d, zoom, sx);
      float scale = warpScale(x * sx, d) * zoom;
      return vec2(x, scale != 0.0 ? p.y / scale : p.y);
    }
    float radius = length(vec2(p.x * sx, p.y * sy));
    float scale = solveFisheyeScale(radius, d, zoom);
    return scale != 0.0 ? p / scale : p;
  }

  void main() {
    if (uStrength <= 0.0) {
      gl_FragColor = texture2D(uScene, vUv);
      return;
    }
    vec2 ndc = vUv * 2.0 - 1.0;
    vec2 source =
      unwarp(ndc, uStrength, uZoom, uEdgeSlopeX, uEdgeSlopeY, uPanini >= 0.5) * 0.5 + 0.5;
    // Rays outside the rectilinear frustum were never rendered. Nothing is the honest answer
    // there; clamping the edge texels would smear them outward instead.
    if (any(lessThan(source, vec2(0.0))) || any(greaterThan(source, vec2(1.0)))) {
      gl_FragColor = vec4(0.0);
      return;
    }
    gl_FragColor = texture2D(uScene, source);
  }
`;function b(){return new t({depthTest:!1,depthWrite:!1,fragmentShader:y,uniforms:{uScene:{value:null},uStrength:{value:0},uZoom:{value:1},uEdgeSlopeX:{value:1},uEdgeSlopeY:{value:1},uPanini:{value:0}},vertexShader:i})}function x(e,t,n,r){let{sx:i,sy:a}=l(n,r);e.uniforms.uStrength.value=c(t)?0:t.strength,e.uniforms.uZoom.value=d(t,n,r),e.uniforms.uEdgeSlopeX.value=i,e.uniforms.uEdgeSlopeY.value=a,e.uniforms.uPanini.value=+(t.kind===`panini`)}export{d as a,h as c,f as d,b as i,x as l,o as n,c as o,s as r,m as s,a as t,g as u};