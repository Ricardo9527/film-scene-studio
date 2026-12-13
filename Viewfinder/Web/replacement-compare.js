import * as T from './vendor/three.module.js';
import {ViewfinderCamera} from './camera.js';
import {depthSummary} from './frame-inspection.js';
import {loadReferenceScene} from './reference-scene.js';
import {startRecall} from './show-all.js';

const canvas=document.querySelector('canvas'), message=document.querySelector('#message');
const tools=document.querySelector('#tools');
const rig=new ViewfinderCamera(()=>rig.distance), camera=rig.camera, ray=new T.Raycaster();
const summaries=new WeakMap(), fullDepthImages=new WeakMap();
const folder='.';
let renderer, reference, requested=0, displayed=0;
let motion=null, scheduled=false, drag=null;

const isReady=()=>!!reference && displayed===requested;

function render(now) {
  scheduled=false;
  if(!isReady()) return;
  if(motion && !motion(now)) motion=null;
  reference.prepareView(camera,canvas.height*camera.projectionMatrix.elements[5]/2);
  const asset=reference.assets[0];
  asset.outline.visible=false;
  asset.plane.visible=camera.position.distanceToSquared(asset.group.position)<1e-12;
  renderer.render(reference.scene,camera);
  if(motion) redraw();
}

function redraw() {
  if(scheduled) return;
  scheduled=true;
  requestAnimationFrame(render);
}

function resize() {
  if(!renderer) return;
  renderer.setPixelRatio(window.devicePixelRatio||1);
  renderer.setSize(innerWidth,innerHeight);
  rig.setViewport(innerWidth,innerHeight);
  redraw();
}

function captureLensChanged(previous,next) {
  return ['width','height','fx','fy','cx','cy'].some(key=>previous[key]!==next[key]);
}

function showFrame(frame, previousFrame) {
  const asset=reference.assets[0], {intrinsics:k,extrinsics}=frame.camera;
  reference.frames[0]=frame;
  asset.group.position.fromArray(extrinsics.position);
  asset.group.quaternion.fromArray(extrinsics.quaternion).normalize();
  asset.group.scale.fromArray(frame.sceneScale ?? [1,1,1]);
  asset.points.geometry.boundingSphere.set(new T.Vector3().fromArray(frame.bounds),frame.bounds[3]);
  refitCamera(frame,previousFrame,k);
  reference.scene.updateMatrixWorld(true);
  resize();
}

function refitCamera(frame, previousFrame, lens) {
  camera.far=Math.max(camera.far,(Math.hypot(...frame.bounds.slice(0,3))+frame.bounds[3]+
    Math.hypot(...frame.camera.extrinsics.position))*2);
  if(!previousFrame) {
    rig.recallFrame(frame);
  } else if(captureLensChanged(previousFrame.camera.intrinsics,lens)) {
    // Keep the observer's placement and focal length. The selected capture lens supplies the image gate.
    rig.referenceLens=lens;
    camera.aspect=lens.width/lens.height;
  }
}

function publishDepth(revision, report) {
  window.webkit?.messageHandlers.comparisonDepth?.postMessage({revision,...report});
}

window.setPairMedia=async (frame,revision)=>{
  if(revision<=requested) return;
  requested=revision;
  motion=null;
  drag=null;
  canvas.style.visibility='hidden';
  tools.hidden=true;
  message.textContent='正在载入深度…';
  message.hidden=false;
  try {
    if(!renderer) {
      renderer=new T.WebGLRenderer({canvas,antialias:false});
      renderer.outputColorSpace=T.SRGBColorSpace;
    }
    const previous=reference, old=previous?.frames[0], k=frame.camera.intrinsics;
    const canUpdate=old && old.camera.intrinsics.width===k.width && old.camera.intrinsics.height===k.height;
    if(canUpdate) {
      if(!await previous.updateMedia(0,frame,folder,revision) || requested!==revision) return;
    } else {
      const next=await loadReferenceScene(folder,[frame]);
      if(requested!==revision) { next.dispose(); return; }
      previous?.dispose();
      reference=next;
    }
    showFrame(frame,old);
    const {data}=reference.assets[0];
    let summary=summaries.get(data);
    if(!summary) {
      summary=depthSummary(data,k,640);
      summaries.set(data,summary);
    }
    displayed=revision;
    render(performance.now());
    canvas.style.visibility='visible';
    tools.hidden=false;
    message.hidden=true;
    publishDepth(revision,summary);
  } catch(error) {
    if(requested!==revision) return;
    displayed=0;
    const errorText='无法显示深度预览：'+error.message;
    message.textContent=errorText;
    publishDepth(revision,{error:errorText});
  }
};

window.addEventListener('resize',resize);
document.querySelector('#reset').onclick=()=>{
  if(!isReady()) return;
  motion=startRecall(rig,reference.frames[0],performance.now());
  redraw();
};
canvas.oncontextmenu=e=>e.preventDefault();
canvas.onpointerdown=e=>{
  if(!isReady()) return;
  motion=null;
  camera.updateMatrixWorld();
  const ndc=new T.Vector2(2*e.clientX/innerWidth-1,1-2*e.clientY/innerHeight);
  ray.setFromCamera(ndc,camera);
  const hit=reference.pick(renderer,camera,ray,ndc);
  if(hit) rig.setOrbitPivot(hit);
  drag=[e.clientX,e.clientY];
  if(e.isTrusted) canvas.setPointerCapture(e.pointerId);
};
canvas.onpointermove=e=>{
  if(!drag) return;
  const dx=e.clientX-drag[0],dy=e.clientY-drag[1];
  drag=[e.clientX,e.clientY];
  if(e.shiftKey||e.buttons===2) rig.pan(dx,dy,innerHeight);
  else rig.orbit(dx,dy);
  redraw();
};
canvas.onpointerup=canvas.onpointercancel=()=>{drag=null};
canvas.onwheel=e=>{
  e.preventDefault();
  if(!isReady()) return;
  motion=null;
  rig.wheel(e.deltaY,true);
  redraw();
};
window.capturePairSnapshot=()=>{
  if(!isReady()) return null;
  render(performance.now());
  return canvas.toDataURL('image/png');
};
window.pairState=(revision=requested)=>{
  if(!isReady() || displayed!==revision) return null;
  const {data,material}=reference.assets[0];
  return {revision,pose:{...rig.pose(),focal:rig.focal},hasConfidence:material.uniforms.hasConfidence.value,
    validFraction:summaries.get(data).validFraction};
};
window.pairDepthImage=revision=>{
  if(!isReady() || displayed!==revision) return null;
  const {data,k}=reference.assets[0];
  if(!fullDepthImages.has(data)) {
    fullDepthImages.set(data,depthSummary(data,k).depthPNG);
  }
  return fullDepthImages.get(data);
};
window.webkit?.messageHandlers.comparisonDepth?.postMessage({ready:true});
