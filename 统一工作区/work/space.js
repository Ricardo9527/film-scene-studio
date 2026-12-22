import {drawCloudPip,clearCloudPip} from './cloudPip.js'
import {buildCloudBounds,cloudDrawRange,cloudDrawRect} from './cloudVisibility.js'
import {MotionVisuals} from './motionVisuals.js'
import {CameraMarkers,intoRegion} from './frustums.js'
import {CameraHandles,canScaleReferences,scaleReferences,scaledTransforms} from './cameraHandles.js'
import {withLens,lensOf,tweenPose} from './cameraLens.js'
import {outputOf} from './core.js'
import {SolidScene,depthCode} from './white.js'
import {Splats} from './splats.js'
import {fromBytes} from './resources.js'
import * as T from '@film/vendor/three.module.js'
import {ViewfinderCamera,viewAngles} from '@film/camera.js'
import {angles,clamp,deg,forward,location,matrix,qOf,rad,samePose,vec} from './core.js'
const $=s=>document.querySelector(s)
const ratio=()=>window.devicePixelRatio||1
const dir=new T.Vector3(),point=new T.Vector3()
export const read=rig=>{
 let {x,y,z}=rig.camera.position
 return withLens({x,y,z,...angles(rig.camera.quaternion),lens:rig.focal,depth:rig.viewDepth},rig.referenceLens)
}
export function set(rig,p){
 rig.referenceLens=lensOf(p.K)
 rig.restorePose({position:location(p),quaternion:qOf(p).toArray(),viewDepth:p.depth})
 rig.setLens(p.lens)
}
export function looking(pos,target,lens=32){
 const c=new T.PerspectiveCamera();c.position.copy(pos);c.lookAt(target)
 return {x:pos.x,y:pos.y,z:pos.z,...angles(c.quaternion),lens,depth:target.distanceTo(pos)}
}
export function overview(p) {
 const at=vec(location(p)),pivot=at.clone().addScaledVector(forward(p),6)
 return looking(at.clone().add(new T.Vector3(9,7.3,8.5).applyQuaternion(qOf(p))),pivot,28)
}
const makeRig=()=>{const r=new ViewfinderCamera();r.setGatePercent(100);return r}

// Same optical-axis convention as Viewfinder/Web/reference-scene.js.
// Unproject each sample from the original camera. No animated CSS transforms of photographs.
const vertexShader=`
attribute float surface;
uniform bool externalView,cull,cap,hasConfidence,regionOn;
uniform mat4 worldToRegion;
varying float outsideRegion;
uniform float confidence;
uniform sampler2D zmap,mask;
uniform vec4 lens;
uniform vec2 dims;
uniform vec3 sourceRect;
uniform float pointScale,outputFocal,ortho,referenceScale;
varying vec2 st;
varying float z;
vec3 at(ivec2 p){
 float d=texelFetch(zmap,p,0).r;
 vec2 r=(vec2(p)+.5-lens.zw)/lens.xy;
 return vec3(r.x,-r.y,-1.)*d;
}
void main(){
  int w=int(sourceRect.z);
  ivec2 px=ivec2(sourceRect.xy)+ivec2(gl_VertexID % w,gl_VertexID / w);
  float d=texelFetch(zmap,px,0).r*referenceScale;
  vec2 p=vec2(px)+.5;
  st=vec2(p.x/dims.x,1.-p.y/dims.y);
  vec2 r=(p-lens.zw)/lens.xy;
  vec4 localSample=vec4(r.x*d,-r.y*d,-d,1.);
  vec4 eye=modelViewMatrix*localSample;
  outsideRegion=regionOn&&any(greaterThan(abs((worldToRegion*modelMatrix*localSample).xyz),vec3(1.00001)))?1.:0.;
  z=-eye.z;
  gl_Position=projectionMatrix*eye;
  float blend=cap?1.:1.-smoothstep(2.,30.,length(eye.xyz));
  float size=mix(d,min(d,10.),blend);
  gl_PointSize=max(1.,pointScale*outputFocal*size/(lens.y*max(.01,mix(z,1.,ortho))));
  bool hidden=d<=0.||z<=.05||(externalView&&surface<.5);
  if(hasConfidence && confidence>0. && textureLod(mask,st,0.).r<confidence)hidden=true;
  if(cull){
    ivec2 last=ivec2(dims)-1;
    vec3 dx=at(min(last,px+ivec2(1,0)))-at(max(ivec2(0),px-ivec2(1,0)));
    vec3 dy=at(min(last,px+ivec2(0,1)))-at(max(ivec2(0),px-ivec2(0,1)));
    hidden=hidden||dot(normalMatrix*cross(dy,dx),-eye.xyz)<0.;
  }
  if(hidden)gl_Position=vec4(2.,2.,2.,1.);
}`
const fragmentShader=`
uniform sampler2D photo;uniform bool depthOnly;uniform bool externalView;
varying vec2 st;varying float z;varying float outsideRegion;
${depthCode}
void main(){
 if(depthOnly){gl_FragColor=zColor(z);return;}
 vec3 rgb=texture2D(photo,st).rgb*mix(1.,.3,outsideRegion);
 if(externalView) rgb=mix(rgb,vec3(.08,.09,.1),smoothstep(34.,105.,z)*.86);
 gl_FragColor=vec4(rgb,1.);
 #include <colorspace_fragment>
}`
function pointCloud(f) {
 const k=f.K, geo=new T.BufferGeometry()
 const raw=f._samples||f.d
 // The shader reads centre and neighbour depths from the same texture.
 // With no duplicate position buffer, Three needs an explicit point count.
 geo.setDrawRange(0,raw.length)
 // Drop only isolated samples and stretching along depth breaks in the external inspection view.
 const v=new Uint8Array(raw.length),bounds=buildCloudBounds(raw,k,v)
 geo.setAttribute('surface',new T.BufferAttribute(v,1))
 const far=Math.fround(bounds.far*(f._scale??1))
 geo.boundingSphere=new T.Sphere(new T.Vector3(0,0,-far/2),far*Math.hypot(k.width/(2*k.fx),k.height/(2*k.fy),.5))
 const zmap=new T.DataTexture(raw,k.width,k.height,T.RedFormat,T.FloatType);zmap.needsUpdate=true
 const mat=new T.ShaderMaterial({
   uniforms:{externalView:{value:false},regionOn:{value:false},worldToRegion:{value:new T.Matrix4()},referenceScale:{value:f._scale||1},lens:{value:new T.Vector4(k.fx,k.fy,k.cx,k.cy)},dims:{value:new T.Vector2(k.width,k.height)},
    sourceRect:{value:new T.Vector3(0,0,k.width)},pointScale:{value:1},outputFocal:{value:1},photo:{value:null},depthOnly:{value:false},mask:{value:null},zmap:{value:zmap},cull:{value:false},cap:{value:false},confidence:{value:0},hasConfidence:{value:false},ortho:{value:0}},
   vertexShader,fragmentShader
 })
 const pts=new T.Points(geo,mat);pts.matrixAutoUpdate=false;pts.matrix.copy(matrix(f.pose));pts.frustumCulled=false
 pts.cloudBounds=bounds
 return pts
}
function image(src) {
 let i=new Image();i.src=src
 return i.decode().then(()=>i)
}
function fit(canvas,w,h,d=ratio()){
 let nw=Math.max(1,Math.round(w*d)),nh=Math.max(1,Math.round(h*d))
 if(canvas.width!==nw||canvas.height!==nh){canvas.width=nw;canvas.height=nh}
}
function clear2D(canvas,s=ratio()){
 const c=canvas.getContext('2d')
 c.setTransform(1,0,0,1,0,0);c.clearRect(0,0,canvas.width,canvas.height);c.scale(s,s);return c
}
export class Stage {
 pointCloud(f){return pointCloud(f)}
 constructor(frames,update) {
  this.frames=frames;this.refresh=update
  this.view=$('#view');this.canvas=$('#world');this.pip=$('#pipImage');this.plan=$('#plan')
  this.rig=makeRig();this.mini=makeRig()
  this.ready=false;this.cache={}
  this.gate=$('#gate')
  this.ground=new T.GridHelper(100,50,0x818388,0x565961);this.ground.material.transparent=true;this.ground.material.depthWrite=false
  this.groundScene=new T.Scene();this.groundScene.add(this.ground)
  this.cloud=new T.Scene()
  this.background=new T.Color(0x101113)
  try{
    const context=this.canvas.getContext('webgl2',{alpha:false,antialias:false,stencil:true})
    if(context){
     this.gl=new T.WebGLRenderer({canvas:this.canvas,context,alpha:false,antialias:false,stencil:true})
     this.gl.autoClear=false
     const restore=()=>{clearCloudPip(this);this.refresh()}
     this.canvas.addEventListener('webglcontextrestored',restore)
     this.pip.addEventListener('contextrestored',restore)
    }
  }catch(e){console.warn('使用软件点云预览',e)}
  this.gpu=!!this.gl
  this.id="rgb";this.w=0;this.solid=new SolidScene(update);this.splats=new Splats(this);this.pools=new Map();this.ray=new T.Raycaster();this.offRig=makeRig();this.h=0;this.points=1.45
 }
 async loadCloud(f,epoch){
   const maskURL=f.confidence&&fromBytes(f.confidence,'image/png')
   const [rgb,confidence]=await Promise.all([
     f.images?.rgb?.src===f.src.rgb?f.images.rgb:image(f.src.rgb),
     maskURL?image(maskURL).finally(()=>URL.revokeObjectURL(maskURL)):null
   ])
   if(epoch!==this.cloudEpoch)return
   const pts=pointCloud(f),u=pts.material.uniforms
   const photo=new T.Texture(rgb)
   photo.colorSpace=T.SRGBColorSpace;photo.needsUpdate=true
   u.photo.value=photo
   if(confidence){
     const mask=new T.Texture(confidence)
     mask.generateMipmaps=false;mask.minFilter=T.LinearFilter;mask.needsUpdate=true
     u.mask.value=mask;u.hasConfidence.value=true
   }
   pts.visible=false
   this.cloud.add(pts)
   return pts
 }
 async warm(f){
   if(f.pts){f.pts.matrix.copy(matrix(f.pose));f.pts.matrixWorldNeedsUpdate=true;return}
   if(f.warming)return f.warming
   const slot=(f._cloud??={}),epoch=this.cloudEpoch
   slot.load??=this.loadCloud(f,epoch).catch(error=>{
     delete slot.load
     if(epoch===this.cloudEpoch)throw error
   })
   f.warming=slot.load.then(pts=>{
     if(pts&&epoch===this.cloudEpoch){
       f.pts=pts;f.images={rgb:pts.material.uniforms.photo.value.image}
     }
   }).finally(()=>{delete f.warming})
   return f.warming
 }
 async light(refs){
   const token=this.wanted=Symbol()
   await Promise.all(refs.map(f=>this.warm(f)))
   if(this.wanted!==token)return
   this.ready=true;this.refresh()
 }
 configure(api){
   this.api=api
   this.markers=new CameraMarkers(api)
   if(this.gpu)this.handles=new CameraHandles(this,api)
   if(this.gpu)this.motionVisuals=new MotionVisuals(this,api)
 }
 motionAt(x,y){return this.ready&&this.motionVisuals?.at(x,y)||null}
 hoverMotion(hit){this.motionVisuals?.setHover(hit)}
 cameraHandles(cameras){this.handles?.update(cameras)}
 canScaleReferences(cameras){return canScaleReferences(this.api,cameras)}
 scaleReferences(cameras,targetScale){return scaleReferences(this.api,cameras,targetScale)}
 frameAt(x,y){
   if(!this.ready||!this.gpu||this.handles?.dragging||this.api.viewer?.opened||this.api.model.controls?.armed)return null
   if(x<0||y<0||x>this.w||y>this.h)return null
   return this.markers.frameAt(this.pick(x,y),this.viewCamera)
 }
 hoverCamera(id){this.markers.setHover(id)}
 overviewPose(){return this.markers.overview(this)}
 tweenPose(tween,t){return tweenPose(tween,t,outputOf(this.api.S))}
 preview(c){return this.scalePreview?.get(c)||this.handles?.shownPose(c)||c.pose}
 previewScale(cameras,value){
   this.scalePreview=null
   const items=cameras&&scaledTransforms(this.api,cameras,value)
   if(items)this.scalePreview=new Map(items.map(({camera:c,position:[x,y,z],scale})=>[c,{...c.pose,x,y,z,previewScale:scale}]))
   this.refresh()
 }

 // Only a document replacement retires all frames. Scene changes and
 // visibility toggles can still reuse the same images and GPU resources.
 resetCloud(){
   this.cloudEpoch=Symbol();this.wanted=null;this.active=[]
   clearCloudPip(this)
   for(const p of [...this.cloud.children]){
    p.removeFromParent()
    for(const k of ['photo','mask','zmap'])p.material.uniforms[k].value?.dispose()
    p.material.dispose();p.geometry.dispose()
   }
 }
 size(percent){
  let w=this.view.clientWidth,h=this.view.clientHeight
  if(!w||!h)return
  const a=outputOf(this.api.S).aspect
  let d=this.api.U.retina===false?1:ratio(),gw=Math.max(1,Math.min(w-2*Math.min(w*.04,38),(h-2*Math.min(h*.052,28))*a))
  if(percent!=null)gw=Math.min(w,h*a)*percent/100
  if(this.w===w&&this.h===h&&this.gw===gw&&this.dpr===d&&this.rig.camera.aspect===a)return
  this.w=w;this.h=h;this.gw=gw;this.gh=gw/a;this.dpr=d;this.rig.camera.aspect=a;this.mini.camera.aspect=a;this.pip.parentElement.style.aspectRatio=String(a)
  if(this.gl)this.gl.setSize(Math.round(w*d),Math.round(h*d),false)
  else fit(this.canvas,w,h,d)
  this.rig.setViewport(w,h,true)
  this.rig.setGatePercent(100*gw/Math.min(w,h*a))
  Object.assign(this.gate.style,{width:gw+'px',height:this.gh+'px'})
 }
 // Surface under the pointer. Iterate along the ray in the nearest RGBD views.
 get viewCamera(){return this.orthoCamera||this.rig.camera}
 pick(x,y){
   const cam=this.viewCamera;cam.updateMatrixWorld()
   const p=this.orthoCamera?{x,y}:this.unwarp(x,y)
   this.ray.setFromCamera(new T.Vector2(p.x/this.w*2-1,1-p.y/this.h*2),cam)
   return this.ray
 }
 meshHit(x,y) {
   const group=this.api.model.group?.(this.api.S)
   if(!group)return null
   group.updateMatrixWorld(true)
   const hits=this.pick(x,y).intersectObject(group,true)
   for(const hit of hits){
     let obj=hit.object,ok=true
     for(let n=obj;n;n=n.parent)if(!n.visible||n.userData.helper)ok=false
     if(!ok)continue
     while(obj&&!obj.userData.id)obj=obj.parent
     if(obj)return {id:obj.userData.id,name:obj.userData.name||obj.name,point:hit.point,distance:hit.distance,object:obj}
   }
   return null
 }
 hit(x,y,meshHit) {
   if(this.api?.U.layer==='plan')return this.api.planPoint(x,y)
   const pick=this.pick(x,y),ray=pick.ray.direction.clone(),origin=pick.ray.origin.clone(),pivot=new T.Vector3()
   const sourcePoint=this.markers.depthAt(pick)
   if(sourcePoint)return sourcePoint
   const mesh=meshHit===undefined?this.meshHit(x,y):meshHit
   if(mesh&&this.api.U.layer==='geo')return mesh.point
   const sorted=this.api.U.layer==='geo'?[]:this.order(this.rig,this.active||[])
   let best=Infinity
   for(const f of sorted){
    const inv=matrix(f.pose).invert(), o=origin.clone().applyMatrix4(inv), r=ray.clone().transformDirection(inv)
    if(r.z>=-.05)continue
    let t=(f.pose.depth+o.z)/-r.z,ok=false
    const k=f.K
    for(let i=0;i<8;i++){
     const a=o.clone().addScaledVector(r,t)
     if(a.z>=0)break
     let u=Math.floor(k.cx-k.fx*a.x/a.z),v=Math.floor(k.cy+k.fy*a.y/a.z)
     if(u<0||u>=k.width||v<0||v>=k.height)break
     let z=f.d[v*k.width+u];if(!z)break
     let next=(z+o.z)/-r.z
     if(next<=0)break
     ok=Math.abs(next-t)<.025;t=next
     if(ok)break
    }
    if(ok&&t<best)best=t
    if(ok&&f===sorted[0])break
   }
   if(mesh&&mesh.distance<best)return mesh.point
   if(!isFinite(best))best=this.ground.visible&&ray.y<-.001&&origin.y>0?-origin.y/ray.y:3
   return pivot.copy(origin).addScaledVector(ray,best)
 }
 order(rig,active){
   let c=rig.camera
   const cost=f=>f.ref.position.distanceTo(c.position)+14*f.ref.rotation.angleTo(c.quaternion)
   return [...active].sort((a,b)=>cost(a)-cost(b))
 }
 getOrtho(cam,h,aspect,pose){
   const c=new T.OrthographicCamera(-h*aspect*.5,h*aspect*.5,h*.5,-h*.5,.01,3000)
   c.position.copy(cam.position);c.quaternion.copy(cam.quaternion);c.updateMatrixWorld()
   return c
 }
 // The same ray mapping as Chisel lens-warp. Inversion is radial for fisheye and cylindrical for Panini.
 warpValues(){
   const u=this.api.U
   if(!['panini','fish'].includes(u.projection))return null
   const m=this.rig.camera.projectionMatrix.elements,sy=1/m[5],sx=1/m[0],p=u.warp
   const k=u.projection==='panini'?0:1,x=sx*this.gw/this.w,y=sy*this.gh/this.h
   const gain=(Math.sqrt(1+x*x+k*y*y)*p+1)/(1+p)
   return {sx,sy,p,k,gain}
 }
 unwarp(x,y){
   const v=this.warpValues()
   if(!v)return {x,y}
   const {sx,sy,p,k,gain}=v
   let a=x/this.w*2-1,b=y/this.h*2-1,t=1
   for(let i=0;i<10;i++)t=(Math.sqrt(1+((a*sx)**2+k*(b*sy)**2)*t*t)*p+1)/(gain*(1+p))
   return {x:(a*t+1)*this.w/2,y:(b*t+1)*this.h/2}
 }
 warped(w,h){
   const m=this.warpValues(),r=this.gl
   if(!m)return null
   if(!this.warp){
    const target=new T.WebGLRenderTarget(w,h,{stencilBuffer:true})
    target.texture.colorSpace=T.SRGBColorSpace
    const s=new T.Scene(),c=new T.Camera()
    const mat=new T.ShaderMaterial({depthTest:false,depthWrite:false,
     uniforms:{tex:{value:target.texture},dim:{value:new T.Vector2()},warp:{value:new T.Vector3()}},
     vertexShader:'varying vec2 coord;void main(){coord=uv*2.-1.;gl_Position=vec4(position.xy,0.,1.);}',
     fragmentShader:`varying vec2 coord; uniform sampler2D tex;uniform vec2 dim;uniform vec3 warp;
       void main(){vec2 v=coord*dim;float r=v.x*v.x+warp.z*v.y*v.y;
       float t=1.;for(int i=0;i<10;i++)t=(sqrt(1.+r*t*t)*warp.x+1.)/(warp.y*(1.+warp.x));
       vec2 p=coord*t;gl_FragColor=max(abs(p.x),abs(p.y))>1.?vec4(.006,.006,.007,1.):texture2D(tex,p*.5+.5);
       #include <colorspace_fragment>
       }`})
    s.add(new T.Mesh(new T.PlaneGeometry(2,2),mat))
    this.warp={s,c,mat,target}
   }
   const {target,mat}=this.warp;target.setSize(w,h)
   mat.uniforms.dim.value.set(m.sx,m.sy);mat.uniforms.warp.value.set(m.p,m.gain,m.k)
   r.setRenderTarget(target)
   return this.warp
 }
 drawCloud(c,refs,h,ext,pass,opt,ui,w){
   const gl=this.gl,sorted=this.order({camera:c},refs)
   const region=ui&&pass==='rgb'&&intoRegion(this.api.pipeline?.regionPreview)
   const chosen=!this.api.S.movie&&sorted.find(f=>f.no===this.api.S.last)
   const best=chosen&&samePose(chosen.pose,sorted[0]?.pose)?chosen:sorted[0]
   for(const pts of this.cloud.children)pts.visible=false
   for(const f of refs){
     if(!f.pts)continue
     const placement=ui&&this.api.cam(f.no)
     const display=placement?this.preview(placement):f.pose
     f.pts.matrix.copy(matrix(display));f.pts.matrixWorldNeedsUpdate=true
     const u=f.pts.material.uniforms
     u.regionOn.value=!!region
     if(region)u.worldToRegion.value.copy(region)
     u.referenceScale.value=display.previewScale??f._scale??1
     const {geometry,cloudBounds}=f.pts
     if(!ext&&(ui||c===this.mini.camera)){
       cloudDrawRect(cloudBounds,f.pts.matrix,c,u.referenceScale.value,opt.points,w,h,geometry.drawRange,u.sourceRect.value)
     }else{
       u.sourceRect.value.set(0,0,u.dims.value.x)
       if(ui)cloudDrawRange(cloudBounds,f.pts.matrix,c,u.referenceScale.value,opt.points,w,h,geometry.drawRange)
       else geometry.setDrawRange(0,cloudBounds.count)
     }
     if(!geometry.drawRange.count)continue
     f.pts.visible=true
     u.outputFocal.value=h*c.projectionMatrix.elements[5]*.5;u.pointScale.value=opt.points
     u.externalView.value=ext;u.ortho.value=c.isOrthographicCamera?1:0
     u.cull.value=opt.cull;u.cap.value=opt.cap;u.confidence.value=opt.confidence
     u.depthOnly.value=pass==='depth'
   }
   const prefer=best?.pts&&!ext&&!c.isOrthographicCamera&&best.ref.position.distanceTo(c.position)<best.pose.depth*.45&&best.ref.rotation.angleTo(c.quaternion)<.65
   const drawBest=prefer&&best.pts.visible
   if(prefer)best.pts.visible=false
   if(!prefer||refs.length>1)gl.render(this.cloud,c)
   if(prefer){
     gl.clearDepth()
     if(!drawBest)return
     for(const f of refs)if(f.pts)f.pts.visible=f===best
     gl.render(this.cloud,c)
   }
 }
 renderScene(c,active,w,h,external,layer,s,pass='rgb',ui=true){
   const opt=this.api.U,{gl}=this
   c.updateMatrixWorld()
   gl.setViewport(0,0,w,h)
   const color=pass==='depth'||pass==='id'||pass==='lines'?0:pass==='section'?0xf3f1ed:layer==='geo'?0x191817:layer==='plan'?(opt.blueprint.colors?0x1c3553:0x151619):0x101113
   gl.setClearColor(color,1);gl.clear()
   if(layer==='cloud'&&['rgb','depth'].includes(pass))this.drawCloud(c,active,h,external,pass,opt.cloud,ui,w)
   if(layer==='splat'&&this.splats.current===s.splat&&pass==='rgb')gl.render(this.splats.scene,c)
   const geo=layer==='geo'||layer==='plan'
   if(geo||pass==='lines'||(ui&&opt[layer]?.edges>0&&this.api.model.hasMesh?.(s))){
     this.solid.refresh(this.api.model.group?.(s),s,ui&&s.selection?.type==='model'?s.selection.id:null,opt.alphaCutouts)
     this.solid.draw(gl,c,s,layer,opt,pass,w,h,ui,this.api.drag)
   }
   if(!geo&&ui&&s.ground&&external&&opt.grid>0){
    this.ground.material.opacity=opt.grid;gl.render(this.groundScene,c)
   }
   if(ui&&pass==='rgb'){
     this.markers.render(gl,c)
     this.motionVisuals?.render(gl,c,w,h)
   }
 }
 capture(p,{scene=this.api.S,layer=this.api.U.layer,pass='rgb',width=1280,height=720,refs=null,asyncPixels=false,camera=null}={}){
   if(!this.gl||!p)return null
   if(typeof scene==='string')scene=this.api.scenes[scene]
   const gl=this.gl,w=width,h=height
   if(['white','lines','id'].includes(pass))layer='geo'
   if(layer==='plan')layer=this.api.model.hasMesh?.(scene)?'geo':'cloud'
   // The editor grid is never a renderable blockout or a depth source.
   if(layer==='geo'&&!this.api.model.hasMesh?.(scene))return null
   if(layer==='splat'&&pass==='depth')return null
   if(!camera){
     const rig=this.offRig;rig.camera.aspect=w/h;set(rig,p);rig.setViewport(w,h,true)
     camera=rig.camera
   }
   const old=gl.getRenderTarget()
   // Linear RGBA bytes encode IEEE depth. Keep a distinct target so a prior
   // sRGB image cannot leave the next depth pass in an sRGB attachment.
   const depth=pass==='depth',key=depth?'depthCaptureTarget':'captureTarget'
   const rt=this[key]??=new T.WebGLRenderTarget(w,h,{stencilBuffer:true,colorSpace:depth?T.NoColorSpace:T.SRGBColorSpace})
   rt.setSize(w,h)
   const data=new Uint8Array(w*h*4)
   let pending
   try{
     gl.setRenderTarget(rt)
     this.renderScene(camera,refs||this.api.active(scene),w,h,false,layer,scene,pass,false)
     if(asyncPixels&&gl.readRenderTargetPixelsAsync){
       // Only batch previews use an asynchronous read. The bundled Three
       // version rebinds its PBO after the fence. Release it here so other
       // synchronous reads can still run while the user cancels or navigates.
       pending=gl.readRenderTargetPixelsAsync(rt,0,0,w,h,data)
       const ctx=gl.getContext()
       ctx.bindBuffer(ctx.PIXEL_PACK_BUFFER,null)
     }else gl.readRenderTargetPixels(rt,0,0,w,h,data)
   }finally{gl.setRenderTarget(old);gl.setViewport(0,0,this.canvas.width,this.canvas.height)}
   const finish=()=>captureCanvas(data,w,h,pass)
   return pending?pending.then(finish):finish()
 }

 software(rig,active,canvas,layer){
   const c=canvas.getContext('2d'),w=canvas.width,h=canvas.height
   if(!c)return
   const img=c.createImageData(w,h), dest=new Uint32Array(img.data.buffer),zbuf=new Float32Array(w*h).fill(Infinity)
   dest.fill(0xff131110)
   const cam=rig.camera;cam.updateMatrixWorld()
   const mvp=cam.projectionMatrix.clone().multiply(cam.matrixWorldInverse)
   let order=this.order(rig,active)
   for(let f of order){
     if(!f.sw||f.sw.id!==this.id){
       const el=document.createElement('canvas')
       el.width=f.K.width;el.height=f.K.height
       const ctx=el.getContext('2d');ctx.drawImage(f.images[this.id],0,0,el.width,el.height)
       f.sw={id:this.id,p:new Uint32Array(ctx.getImageData(0,0,el.width,el.height).data.buffer)}
     }
     const m=mvp.clone().multiply(matrix(f.pose)).elements,k=f.K,colors=f.sw.p
     for(let y=0,i=0;y<k.height;y++)for(let x=0;x<k.width;x++,i++){
       const z=-f.d[i]; if(!z)continue
       const X=(k.cx-x-.5)*z/k.fx,Y=(y+.5-k.cy)*z/k.fy
       const Z=m[3]*X+m[7]*Y+m[11]*z+m[15]
       if(Z<.05)continue
       const a=Math.floor((1+(m[0]*X+m[4]*Y+m[8]*z+m[12])/Z)*w/2)
       const b=Math.floor((1-(m[1]*X+m[5]*Y+m[9]*z+m[13])/Z)*h/2)
       if(a<0||a>=w||b<0||b>=h)continue
       const q=Z*(f===order[0]?.9:1), col=colors[i]
       let r=Math.max(1,Math.ceil(this.api.U.cloud.points*h*cam.projectionMatrix.elements[5]*(-z)/(2*k.fy*Z)))
       for(let v=b;v<Math.min(b+r,h);v++)for(let u=a;u<Math.min(a+r,w);u++){const j=v*w+u;if(q<zbuf[j]){zbuf[j]=q;dest[j]=col}}
     }
   }
   c.putImageData(img,0,0)
 }
 draw({active,pose,pip,external,layer,ground,grid,percent,frame,black}){
   this.size(percent);if(!this.ready||!this.w)return
   const {U,S}=this.api
   this.active=active;this.ground.visible=ground
   const plan=layer==='plan',iso=U.projection==='iso',warped=!plan&&this.warpValues()
   this.orthoCamera=null
   if(iso&&!plan)this.orthoCamera=this.getOrtho(this.rig.camera,U.isoHeight*this.h/this.gh,this.w/this.h)
   if(plan){
     const c=this.getOrtho(this.rig.camera,U.plan.height,this.w/this.h)
     c.position.set(U.plan.x,500,U.plan.z);c.up.set(0,0,-1);c.lookAt(U.plan.x,0,U.plan.z);c.updateMatrixWorld()
     this.orthoCamera=c
   }
   this.plan.hidden=true;this.canvas.hidden=false
   this.gate.hidden=plan||external
   this.handles?.step()
   this.markers.prepare(this.viewCamera,active,c=>this.preview(c))
   this.gate.classList.toggle('off',!frame)
   this.gate.classList.toggle('black',black)
   this.gate.classList.toggle('masking',U.mask!=='0'&&frame)
   const full=this.canvas,gl=this.gl
   if(pip&&!$('#pip').hidden){
     const p=this.pip;fit(p,p.clientWidth,p.clientHeight,this.dpr*(U.pipRenderScale??1));set(this.mini,pip)
     if(gl){
       let w=p.width,h=p.height
       if(this.api.takeImage?.()){
          clearCloudPip(this)
          clear2D(p,1).drawImage(this.api.takeImage(),0,0,w,h)
       }else{
         const base=plan?(this.api.model.hasMesh?.(S)?'geo':'cloud'):layer
         const paint=()=>{
           this.renderScene(this.mini.camera,active,w,h,false,base,S,'rgb',false)
           clear2D(p,1).drawImage(full,0,full.height-h,w,h,0,0,w,h)
         }
         if(base==='cloud')drawCloudPip(this,active,paint)
         else{clearCloudPip(this);paint()}
       }
     }else{clearCloudPip(this);this.software(this.mini,active,p,'cloud')}
   }else clearCloudPip(this)
   if(gl){
    let pass=warped&&this.warped(full.width,full.height)
    this.renderScene(this.viewCamera,active,full.width,full.height,external,layer,S)
    if(pass){
      gl.setRenderTarget(null);gl.setViewport(0,0,full.width,full.height);gl.clear()
      gl.render(pass.s,pass.c)
    }
   }else if(layer==='cloud')this.software(this.rig,active.filter(f=>f.pts),full,layer)
   else if(plan){this.canvas.hidden=true;this.plan.hidden=false}
   this.api.media?.drawViewportLook?.(this,pose)
 }
 project(p) {
   const c=this.viewCamera;c.updateMatrixWorld()
   const a=vec(location(p)).project(c)
   const u=!this.orthoCamera&&this.warpValues()
   if(u){
    const t=u.gain*(1+u.p)/(1+u.p*Math.sqrt(1+(a.x*u.sx)**2+u.k*(a.y*u.sy)**2))
    a.x*=t;a.y*=t
   }
   return {x:(a.x+1)*this.w*.5,y:(1-a.y)*this.h*.5,ok:a.z<1&&a.z>-1}
 }
}
// A plan made from actual depth samples, in X/Z. Two stacked viewpoints share one footprint.
export class Plan {
 constructor(canvas){this.canvas=canvas;this.base=document.createElement('canvas')}
 project(p){return {x:this.x+p.x*this.s,y:this.y+p.z*this.s,ok:true}}
 draw(active,pose,cams,curve=[],large=false){
   const can=this.canvas,w=can.clientWidth,h=can.clientHeight
   if(!w||!h)return
   const tag=[w,h,ratio(),...active.map(f=>f.worldID)].join('/')
   this.s=Math.min((w-36)/44,(h-36)/32)
   this.x=w*.5+2*this.s;this.y=h*.5+12*this.s
   if(tag!==this.tag){
     this.tag=tag
     fit(can,w,h);fit(this.base,w,h)
     const c=clear2D(this.base)
     c.fillStyle=large?'#11171c':'#17191c';c.fillRect(0,0,w,h)
     const grid=this.s*5
     c.fillStyle=large?'#3b4954':'#383a3c'
     for(let x=this.x%grid;x<w;x+=grid)for(let y=this.y%grid;y<h;y+=grid)c.fillRect(x,y,1.1,1.1)
     c.fillStyle=large?'rgba(160,192,207,.16)':'rgba(173,183,191,.062)'
     for(const f of active){
       let m=matrix(f.pose).elements,k=f.K,step=large?3:7
       for(let j=0;j<k.height;j+=step)for(let i=0;i<k.width;i+=step){
         let z=-f.d[j*k.width+i]
         if(!z)continue
         const u=(k.cx-i-.5)*z/k.fx,v=(j+.5-k.cy)*z/k.fy
         let x=m[0]*u+m[4]*v+m[8]*z+m[12],y=m[1]*u+m[5]*v+m[9]*z+m[13],b=m[2]*u+m[6]*v+m[10]*z+m[14]
         if(y<.4||y>12)continue
         c.fillRect(this.x+x*this.s,this.y+b*this.s,large?1.25:.85,large?1.25:.85)
       }
     }
   }
   let c=clear2D(can);c.drawImage(this.base,0,0,w,h)
   c.lineWidth=1;c.lineJoin='round'
   for(let a of cams){
     const p=this.project(a.pose)
     c.save();c.translate(p.x,p.y);c.rotate(-rad(a.pose.yaw))
     c.beginPath();c.moveTo(0,0);c.lineTo(-6,-11);c.lineTo(6,-11);c.closePath()
     c.strokeStyle=a.enabled?'#888e9999':'#68686865';c.stroke();c.restore()
   }
   if(curve.length){
     c.beginPath();c.strokeStyle='#e5bc6c';c.lineWidth=1.7
     curve.forEach((v,i)=>{const a=this.project(v);i?c.lineTo(a.x,a.y):c.moveTo(a.x,a.y)})
     c.stroke()
   }
   const pos=this.project(pose)
   c.save();c.translate(pos.x,pos.y);c.rotate(-rad(pose.yaw))
   const r=16*this.s,t=Math.atan(18/pose.lens)
   c.beginPath();c.moveTo(0,0);c.arc(0,0,r,-Math.PI/2-t,-Math.PI/2+t);c.closePath()
   let g=c.createLinearGradient(0,0,0,-r);g.addColorStop(0,'#ffc86258');g.addColorStop(1,'#ffc8620b')
   c.fillStyle=g;c.fill();c.strokeStyle='#ffce7077';c.lineWidth=1;c.stroke()
   c.fillStyle='#ffda8e';c.beginPath();c.arc(0,0,3,0,7);c.fill();c.restore()
   c.fillStyle='#9da1a5';c.font='10px ui-monospace, monospace'
   c.fillText('5 m',10,h-16);c.fillRect(10,h-10,this.s*5,1)
 }
}

function captureCanvas(data,w,h,pass){
   const out=new Uint8ClampedArray(data.length),stride=w*4
   for(let i=0;i<h;i++)out.set(data.subarray((h-1-i)*stride,(h-i)*stride),i*stride)
   const canvas=document.createElement('canvas');canvas.width=w;canvas.height=h
   const ctx=canvas.getContext('2d')
   if(pass==='depth'){
     const z=new Float32Array(out.buffer);canvas.depth=z
     const display=ctx.createImageData(w,h)
     for(let i=0;i<z.length;i++){if(!Number.isFinite(z[i])||z[i]<=0)z[i]=0
       const a=z[i]?255/(1+z[i]*.035):0;display.data[i*4]=display.data[i*4+1]=display.data[i*4+2]=a;display.data[i*4+3]=255}
     ctx.putImageData(display,0,0)
   }else ctx.putImageData(new ImageData(out,w,h),0,0)
   return canvas
 }
