import {cloudBounds} from './show-all.js';
import {centroid} from './frame-transform.js';
import * as T from './vendor/three.module.js';
import {studio} from './studio-theme.js';

// One box in world space. Transform samples into its local [-1,1] volume.
const regionLight = `
  uniform bool regionActive;
  uniform mat4 sampleToRegion;
  float regionBrightness(vec3 samplePosition) {
    vec3 p = (sampleToRegion * vec4(samplePosition, 1.)).xyz;
    return any(greaterThan(abs(p),vec3(1.00001))) ? .18 : 1.;
  }`;

// Each vertex is one RGBD pixel. Its index identifies the source ray and its
// attribute holds optical-axis depth in metres (zero means no usable surface).
const vertexShader = `
  ${regionLight}
  varying float pointBrightness;
  uniform vec4 lens;
  uniform vec2 grid;
  uniform float outputFocal, pointScale, threshold;
  uniform bool hasConfidence, cull, cap;
  uniform sampler2D confidence, depths;
  vec3 sampleAt(ivec2 p) {
    float z = texelFetch(depths, p, 0).r;
    vec2 r = (vec2(p) + .5 - lens.zw) / lens.xy;
    return vec3(r.x, -r.y, -1.) * z;
  }
  varying vec2 photoUV;
  varying float eyeDepth;
  void main() {
    float depth = position.x;
    if (depth <= 0.) {
      gl_Position = vec4(2., 2., 2., 1.);
      gl_PointSize = 1.;
      return;
    }
    int width = int(grid.x);
    vec2 pixel = vec2(gl_VertexID % width, gl_VertexID / width) + 0.5;
    vec2 ray = (pixel - lens.zw) / lens.xy;
    vec3 samplePosition = vec3(ray.x * depth, -ray.y * depth, -depth);
    pointBrightness = regionActive ? regionBrightness(samplePosition) : 1.;
    vec4 view = modelViewMatrix * vec4(samplePosition, 1.);
    eyeDepth = -view.z;
    gl_Position = projectionMatrix * view;

    photoUV = vec2(pixel.x / grid.x, 1. - pixel.y / grid.y);
    bool hidden = hasConfidence && textureLod(confidence, photoUV, 0.).r < threshold;
    ivec2 p = ivec2(pixel), last = ivec2(grid) - 1;
    if (cull) {
      vec3 dx = sampleAt(min(last,p+ivec2(1,0))) - sampleAt(max(ivec2(0),p-ivec2(1,0)));
      vec3 dy = sampleAt(min(last,p+ivec2(0,1))) - sampleAt(max(ivec2(0),p-ivec2(0,1)));
      vec3 normal = normalMatrix * cross(dy, dx);
      hidden = hidden || dot(normal, -view.xyz) < 0.;
    }
    if (hidden) gl_Position = vec4(2.,2.,2.,1.);
    float blend = cap ? 1. : 1. - smoothstep(2.,30.,length(view.xyz));
    float radiusScale = mix(depth,min(depth,10.),blend);
    gl_PointSize = max(1., pointScale * outputFocal * radiusScale / (lens.y * -view.z));
  }`;
const fragmentShader = `
  uniform sampler2D photo;
  uniform bool pickDepth;
  varying float pointBrightness;
  varying vec2 photoUV;
  varying float eyeDepth;
  void main() {
    if (pickDepth) {
      uint bits = floatBitsToUint(eyeDepth);
      gl_FragColor = vec4(uvec4(bits, bits >> 8u, bits >> 16u, bits >> 24u) & uvec4(255u)) / 255.;
      return;
    }
    gl_FragColor = texture2D(photo, photoUV);
    gl_FragColor.rgb *= pointBrightness;
    #include <colorspace_fragment>
  }`;

async function localFile(url) {
  const response = await fetch(url);
  if (!response.ok && response.status !== 0) throw new Error('无法读取 ' + url);
  return response;
}

function assetURL(folder,path) {
  return folder.replace(/\/$/,'')+'/'+path.split('/').map(encodeURIComponent).join('/');
}

async function loadDepth(folder,frame) {
  const bytes=await (await localFile(assetURL(folder,frame.depth))).arrayBuffer();
  const raw=frame.depth.endsWith('.f32') ? bytes : await new Response(
    new Blob([bytes]).stream().pipeThrough(new DecompressionStream('gzip'))
  ).arrayBuffer();
  const data=new Float32Array(raw), k=frame.camera.intrinsics;
  if(data.length!==k.width*k.height) throw new Error(frame.label+'的深度尺寸与照片不符');
  return data;
}

function depthTexture(data,k) {
  const texture=new T.DataTexture(data,k.width,k.height,T.RedFormat,T.FloatType);
  texture.needsUpdate=true;
  return texture;
}

function pointGeometry(data,bounds) {
  const geometry=new T.BufferGeometry();
  geometry.setAttribute('position',new T.BufferAttribute(data,1));
  geometry.boundingSphere=new T.Sphere(new T.Vector3().fromArray(bounds),bounds[3]);
  return geometry;
}

function gateCorners(k,d) {
  return [[0,0],[k.width,0],[k.width,k.height],[0,k.height]].map(([x,y]) =>
    new T.Vector3((x-k.cx)/k.fx*d,(k.cy-y)/k.fy*d,-d));
}

function outlineLines(corners) {
  return corners.flatMap((v,i)=>[new T.Vector3(),v,v,corners[(i+1)%4]]);
}

export async function loadReferenceScene(folder, entries) {
  const frames = entries ?? await (await localFile(folder + '/frames.json')).json();
  const scene = new T.Scene();
  scene.background = new T.Color(studio.surround);
  const textures = new T.TextureLoader();
  const regionActive = {value:false}, worldToRegion = new T.Matrix4();
  const assets = await Promise.all(frames.map(async (frame,index) => {
    const k=frame.camera.intrinsics;
    const [texture,data,confidence]=await Promise.all([
      textures.loadAsync(assetURL(folder,frame.image)),loadDepth(folder,frame),
      frame.confidence ? textures.loadAsync(assetURL(folder,frame.confidence)) : null
    ]);
    texture.colorSpace=T.SRGBColorSpace;
    const depths=depthTexture(data,k);
    const group = new T.Group();
    group.position.fromArray(frame.camera.extrinsics.position);
    group.quaternion.fromArray(frame.camera.extrinsics.quaternion).normalize();
    if (frame.sceneScale) group.scale.fromArray(frame.sceneScale);
    const geometry = pointGeometry(data,frame.bounds);
    const material = new T.ShaderMaterial({
      uniforms: {
        regionActive, sampleToRegion:{value:new T.Matrix4()},
        lens: {value: new T.Vector4(k.fx, k.fy, k.cx, k.cy)},
        grid: {value: new T.Vector2(k.width, k.height)}, photo: {value: texture}, outputFocal: {value: 1},
        pickDepth: {value: false}, depths:{value:depths}, confidence:{value:confidence ?? texture},
        hasConfidence:{value:!!confidence}, threshold:{value:.1}, pointScale:{value:1},
        cull:{value:true}, cap:{value:false},
      }, vertexShader, fragmentShader,
    });
    const points = new T.Points(geometry, material);
    group.add(points);

    const distance = 0.4;
    const plane = new T.Mesh(new T.PlaneGeometry(distance*k.width/k.fx, distance*k.height/k.fy),
      new T.MeshBasicMaterial({map: texture, side: T.DoubleSide, toneMapped: false}));
    plane.position.set((k.width/2-k.cx)*distance/k.fx, (k.cy-k.height/2)*distance/k.fy, -distance);
    // The source photo covers the cloud at its capture pose. Use the depth at
    // each photo pixel there too, never the flat display plane's own distance.
    plane.material.onBeforeCompile = shader => {
      for (const key of ['regionActive','sampleToRegion','grid','lens','depths']) {
        shader.uniforms[key] = material.uniforms[key];
      }
      shader.fragmentShader = `
        ${regionLight}
        uniform vec4 lens;
        uniform vec2 grid;
        uniform sampler2D depths;
      ` + shader.fragmentShader.replace('#include <map_fragment>', `
        #include <map_fragment>
        if (regionActive) {
          vec2 pixel = clamp(floor(vec2(vMapUv.x,1.-vMapUv.y)*grid),vec2(0.),grid-1.);
          float d = texelFetch(depths,ivec2(pixel),0).r;
          vec2 ray = (pixel+.5-lens.zw)/lens.xy;
          diffuseColor.rgb *= d>0. ? regionBrightness(vec3(ray.x*d,-ray.y*d,-d)) : .18;
        }
      `);
    };
    plane.renderOrder = -1;
    group.add(plane);
    scene.add(group);
    const corners=gateCorners(k,distance), lines=outlineLines(corners);
    const outline = new T.LineSegments(new T.BufferGeometry().setFromPoints(lines),
      new T.LineBasicMaterial({color:studio.outline, transparent:true, opacity:.8, depthTest:false, depthWrite:false}));
    outline.renderOrder = 1003;
    group.add(outline);
    // Pick both the gate and the four sides, even when photos are hidden.
    const hull = new T.BufferGeometry().setFromPoints([new T.Vector3(),...corners]);
    hull.setIndex([0,1,2,0,2,3,0,3,4,0,4,1,1,2,3,1,3,4]);
    const picker = new T.Mesh(hull,new T.MeshBasicMaterial({side:T.DoubleSide,visible:false}));
    picker.userData.index = index;
    group.add(picker);
    const asset = {group,index,picker,initialFocus:frame.focusDistance,center:centroid(data,k),plane,origin:plane.position.clone(),outline,points,material,data,k};
    cloudBounds(asset);
    return asset;
  }));
  const revisions = new Map();
  async function updateMedia(index,frame,folder,revision) {
    const a=assets[index], previous=frames[index];
    if (!a || !frame || !Number.isSafeInteger(revision)) throw new Error('参考帧更新无效');
    if (revision <= (revisions.get(index) ?? -1)) return false;
    revisions.set(index,revision);
    const k=frame.camera.intrinsics;
    if (k.width!==a.k.width || k.height!==a.k.height) throw new Error('参考帧尺寸已更改');
    const lensChanged=['fx','fy','cx','cy'].some(key=>k[key]!==a.k[key]);
    const newDepth=previous.depth!==frame.depth || lensChanged;
    const newConfidence=previous.confidence!==frame.confidence;
    const resources=await Promise.allSettled([
      previous.image!==frame.image ? textures.loadAsync(assetURL(folder,frame.image)) : null,
      newDepth ? loadDepth(folder,frame) : null,
      newConfidence && frame.confidence ? textures.loadAsync(assetURL(folder,frame.confidence)) : null
    ]);
    const [texture,data,confidence]=resources.map(r=>r.status==='fulfilled'?r.value:null);
    const failure=resources.find(r=>r.status==='rejected');
    if (failure || revisions.get(index)!==revision) {
      texture?.dispose();confidence?.dispose();
      if(revisions.get(index)!==revision) return false;
      throw failure.reason;
    }
    const u=a.material.uniforms, oldColor=u.photo.value, oldConfidence=u.hasConfidence.value?u.confidence.value:null;
    if (texture) {
      texture.colorSpace=T.SRGBColorSpace;
      a.plane.material.map=u.photo.value=texture;
    }
    if(newConfidence || !oldConfidence){
      u.hasConfidence.value=!!frame.confidence;
      u.confidence.value=confidence??u.photo.value;
    }
    if(data){
      const oldGeometry=a.points.geometry, oldDepth=u.depths.value;
      a.points.geometry=pointGeometry(data,frame.bounds);
      u.depths.value=depthTexture(data,k);
      a.data=data;a.center=centroid(data,k);a.initialFocus=frame.focusDistance;
      if(lensChanged){
        const d=-a.origin.z, corners=gateCorners(k,d);
        u.lens.value.set(k.fx,k.fy,k.cx,k.cy);
        a.plane.geometry.dispose();a.plane.geometry=new T.PlaneGeometry(d*k.width/k.fx,d*k.height/k.fy);
        a.origin.set((k.width/2-k.cx)*d/k.fx,(k.cy-k.height/2)*d/k.fy,-d);
        a.outline.geometry.setFromPoints(outlineLines(corners));a.outline.geometry.computeBoundingSphere();
        a.picker.geometry.setFromPoints([new T.Vector3(),...corners]);a.picker.geometry.computeBoundingSphere();
      }
      a.k=k;
      a.group.scale.fromArray(frame.sceneScale??[1,1,1]);
      oldGeometry.dispose();oldDepth.dispose();
    }
    if(texture)oldColor.dispose();
    if(newConfidence)oldConfidence?.dispose();
    // Keep camera and hierarchy identities: only this frame's assets changed.
    Object.assign(previous,{image:frame.image,depth:frame.depth,linear:frame.linear,confidence:frame.confidence,
      bounds:frame.bounds,focusDistance:frame.focusDistance});
    return {geometryChanged:newDepth||newConfidence};
  }
  const planes = assets.map(asset => asset.plane);
  const pickTarget = new T.WebGLRenderTarget(1, 1);
  const bytes = new Uint8Array(4);
  const pixel = new DataView(bytes.buffer);
  const empty = new T.Color(0);
  return {scene, frames, assets, updateMedia,
    dispose() {
      revisions.clear();
      pickTarget.dispose();
      for (const {group, material} of assets) {
        const u = material.uniforms;
        u.photo.value.dispose();
        u.depths.value.dispose();
        if (u.hasConfidence.value) u.confidence.value.dispose();
        group.traverse(object => {
          object.geometry?.dispose();
          object.material?.dispose();
        });
      }
      scene.clear();
    },
    highlight(ids) {
      for (const a of assets) a.outline.material.color.setHex(ids.includes(a.index) ? studio.select : this.hovered === a.index ? studio.hover : studio.outline);
    },
    apply(changes) {
      for (const {index,position,quaternion,calibration,label} of changes) {
        const {group,k,initialFocus} = assets[index];
        if (typeof label === 'string') frames[index].label = label;
        if(calibration) {
          // Keep the original GPU buffer; its model matrix expresses the
          // equivalent of the baked depth and lens in the current revision.
          const {focusDistance,fx,fy,bounds}=calibration,z=focusDistance/initialFocus;
          group.scale.set(z*k.fx/fx,z*k.fy/fy,z);
          Object.assign(frames[index],{focusDistance,bounds});
          frames[index].camera.intrinsics={...k,fx,fy};
        }
        group.position.fromArray(position);
        group.quaternion.fromArray(quaternion).normalize();
        Object.assign(frames[index].camera.extrinsics,{position,quaternion});
      }
    },
    frameAt(raycaster) {
      const candidates = assets.filter(a => a.plane.parent.visible && a.outline.visible).map(a => a.picker);
      const hit = raycaster.intersectObjects(candidates, false)[0];
      return hit?.object.userData.index ?? -1;
    },
    configure(o, hidden) {
      for (const [i, asset] of assets.entries()) {
        const {plane,origin,outline,points,material,picker} = asset;
        plane.parent.visible = !hidden.has(i);
        plane.visible = o.frustums;
        outline.userData.enabled = o.frustums;
        outline.scale.setScalar(o.frustumSize);
        picker.scale.copy(outline.scale);
        plane.position.copy(origin).multiplyScalar(o.frustumSize);
        plane.scale.setScalar(o.frustumSize);
        points.visible = o.points;
        const u = material.uniforms;
        u.threshold.value = o.confidence / 100;
        u.pointScale.value = o.pointSize;
        u.cull.value = o.cull; u.cap.value = o.cap;
      }
    },
    renderRegion(renderer, camera, box) {
      if (!box) return renderer.render(scene,camera);
      box.updateMatrix();
      worldToRegion.copy(box.matrix).invert();
      for (const {group, material} of assets) {
        if (!group.visible) continue;
        group.updateWorldMatrix(true,false);
        material.uniforms.sampleToRegion.value.multiplyMatrices(worldToRegion,group.matrixWorld);
      }
      regionActive.value = true;
      try { renderer.render(scene,camera); }
      finally { regionActive.value = false; }
    },
    prepareView(camera, focal) {
      for (const {material, plane, outline} of assets) {
        material.uniforms.outputFocal.value = focal;
        // At the original viewpoint the visible photo supplies the pick depth.
        // Keep stray cloud samples from covering those source pixels.
        const atCapture = plane.parent.position.distanceToSquared(camera.position) < 1e-12;
        outline.visible = !atCapture && outline.userData.enabled !== false;
        plane.renderOrder = atCapture ? 1 : -1;
        plane.material.depthTest = !atCapture;
      }
    },
    pick(renderer, camera, raycaster, ndc) {
      const ray = raycaster.ray;
      if (planes[0].visible) {
        const hit = raycaster.intersectObjects(planes.filter(p => p.parent.visible && p.visible), false)[0];
        if (hit && hit.object.parent.position.distanceToSquared(ray.origin) < 1e-12) {
          const {plane, data, k} = assets[planes.indexOf(hit.object)];
          const x = Math.min(k.width - 1, Math.max(0, Math.floor(hit.uv.x * k.width)));
          const y = Math.min(k.height - 1, Math.max(0, Math.floor((1 - hit.uv.y) * k.height)));
          const depth = data[y * k.width + x];
          if (depth > 0) return ray.at(depth * hit.distance / -plane.position.z, new T.Vector3());
        }
      }

      // Rasterize the same cloud footprints as the visible viewport into one pixel.
      // Offsetting the viewport preserves point size and perspective at the cursor.
      const size = renderer.getDrawingBufferSize(new T.Vector2());
      const x = T.MathUtils.clamp(Math.floor((ndc.x + 1) * size.x / 2), 0, size.x - 1);
      const y = T.MathUtils.clamp(Math.floor((ndc.y + 1) * size.y / 2), 0, size.y - 1);
      pickTarget.viewport.set(-x, -y, size.x, size.y);
      const previousTarget = renderer.getRenderTarget();
      const background = scene.background;
      const planesVisible = planes[0].visible;
      const outlines = assets.map(a => a.outline.visible);
      for (const a of assets) a.outline.visible = false;
      try {
        scene.background = empty;
        for (const {plane, material} of assets) {
          plane.visible = false;
          material.uniforms.pickDepth.value = true;
        }
        renderer.setRenderTarget(pickTarget);
        renderer.render(scene, camera);
        renderer.readRenderTargetPixels(pickTarget, 0, 0, 1, 1, bytes);
      } finally {
        renderer.setRenderTarget(previousTarget);
        scene.background = background;
        assets.forEach((a,i) => a.outline.visible = outlines[i]);
        for (const {plane, material} of assets) {
          plane.visible = planesVisible;
          material.uniforms.pickDepth.value = false;
        }
      }
      const depth = pixel.getFloat32(0, true);
      if (!(depth >= camera.near && depth <= camera.far)) return null;
      const forward = camera.getWorldDirection(new T.Vector3());
      return ray.at(depth / ray.direction.dot(forward), new T.Vector3());
    },
  };
}
