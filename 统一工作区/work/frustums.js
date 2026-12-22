// Reference-photo geometry and hit hulls live in one scene. The helper scene
// never enters RGBD captures, generated inputs, snapshots or the camera monitor.
import * as T from '@film/vendor/three.module.js'
import {parametricGeometry} from '@film/chisel-parametric.js'
import {studio} from '@film/studio-theme.js'
import {visibleBounds,overviewPose as fitOverview} from '@film/show-all.js'
import {createGate} from './frustum-native.js'
import {angles,location,qOf,outputOf,samePose} from './core.js'
import {markerLens} from './cameraLens.js'

// The reconstruction box only shades the display. A photo's position in the
// box comes from its measured depth, independent of the marker-size setting.
export function intoRegion(region,target=new T.Matrix4()){
 if(!region?.frame||!region.halfExtents?.every(v=>v>0&&Number.isFinite(v)))return null
 return target.compose(new T.Vector3(...region.frame.position),new T.Quaternion(...region.frame.quaternion).normalize(),new T.Vector3(...region.halfExtents)).invert()
}
const atEye=(a,eye)=>a.group.position.distanceToSquared(eye)<1e-12
const signature=k=>[k.width,k.height,k.fx,k.fy,k.cx,k.cy].join('/')
const tint=(selected,hovered)=>selected?studio.select:hovered?studio.hover:studio.outline
function createEntry(c,k) {
 const a=createGate(k,c.id,null)
 a.signature=signature(k)
 a.group.name=c.name
 a.group.userData.id=c.id
 a.plane.visible=false
 // A scaled reference can be smaller than the physical near clip. At its
 // own eye only, keep the exact projected image without moving the plate.
 a.atEyeUniform={value:false}
 a.region={regionOn:{value:false},sampleToRegion:{value:new T.Matrix4()},
   measuredDepth:{value:null},depthGrid:{value:new T.Vector2(k.width,k.height)},
   photoLens:{value:new T.Vector4(k.fx,k.fy,k.cx,k.cy)}}
 a.plane.material.onBeforeCompile=shader=>{
   Object.assign(shader.uniforms,a.region)
   shader.fragmentShader=`
     uniform bool regionOn;
     uniform mat4 sampleToRegion;
     uniform sampler2D measuredDepth;
     uniform vec2 depthGrid;
     uniform vec4 photoLens;
   `+shader.fragmentShader.replace('#include <map_fragment>',`
     #include <map_fragment>
     #ifdef USE_MAP
       if(regionOn){
         vec2 px=clamp(floor(vec2(vMapUv.x,1.-vMapUv.y)*depthGrid),vec2(0.),depthGrid-1.);
         float d=texelFetch(measuredDepth,ivec2(px),0).r;
         vec2 ray=(px+.5-photoLens.zw)/photoLens.xy;
         vec3 local=(sampleToRegion*vec4(ray.x*d,-ray.y*d,-d,1.)).xyz;
         if(d<=0.||any(greaterThan(abs(local),vec3(1.00001))))diffuseColor.rgb*=.3;
       }
     #endif
   `)
   shader.uniforms.atCapture=a.atEyeUniform
   shader.vertexShader='uniform bool atCapture;\n'+shader.vertexShader.replace('#include <project_vertex>',
     '#include <project_vertex>\nif(atCapture && gl_Position.w>0.) gl_Position.z=max(gl_Position.z,-gl_Position.w);')
 }
 a.points={visible:false}
 a.material={uniforms:{hasConfidence:{value:false},confidence:{value:null},threshold:{value:0}}}
 if(!c.asset){
   const geometry=parametricGeometry({kind:'camera',camera:{fov:T.MathUtils.radToDeg(2*Math.atan2(k.height,2*k.fy))}})
   const body=a.body=new T.Mesh(geometry,new T.MeshBasicMaterial({color:0x27292c,toneMapped:false}))
   const edges=new T.LineSegments(new T.EdgesGeometry(geometry),a.outline.material)
   body.userData.index=c.id
   edges.renderOrder=a.outline.renderOrder
   body.add(edges)
   a.group.add(body)
 }
 return a
}
function release(a) {
 a.group.removeFromParent()
 const materials=new Set()
 a.group.traverse(x=>{x.geometry?.dispose();if(x.material)materials.add(x.material)})
 for(const mat of materials)mat.dispose()
 a.owned?.dispose()
 a.source=null
}
function setMap(a,texture) {
 if(a.plane.material.map===texture)return
 if(!!a.plane.material.map!==!!texture)a.plane.material.needsUpdate=true
 a.plane.material.map=texture
}
function syncSource(a,asset,f,api){
 if(!asset)return
 if(a.source!==asset.url){
   a.owned?.dispose();a.owned=null;a.source=asset.url;a.loading=null
   setMap(a,null)
 }
 if(f?.pts){
   // RGBD sources use the exact same GPU photo for points and their plane.
   setMap(a,f.pts.material.uniforms.photo.value)
   return
 }
 if(a.loading||a.owned||f?.warming||!asset.url)return
 const expected=asset.url
 a.loading=api.image(asset).then(img=>{
   if(a.source!==expected||a.plane.material.map)return
   a.owned=new T.Texture(img)
   a.owned.colorSpace=T.SRGBColorSpace
   a.owned.needsUpdate=true
   setMap(a,a.owned)
   api.redraw()
 }).catch(error=>{if(a.source===expected)api.handleError(error)})
}
function configure(a,pose,scale){
 const {group,plane,outline,picker,origin,body}=a
 group.position.fromArray(location(pose))
 group.quaternion.copy(qOf(pose)).normalize()
 // Increasing the display multiplier moves the plate along the camera's
 // optical axis, scaling its lateral offset and four sides by the same amount.
 plane.position.copy(origin).multiplyScalar(scale)
 plane.scale.setScalar(scale)
 outline.scale.setScalar(scale)
 picker.scale.copy(outline.scale)
 body?.scale.setScalar(scale)
}
export function markersEnabled(api) {
 const {S,U}=api
 if(!U.showCams)return false
 if(!S.movie)return true
 return !api.play&&(api.outside()||U.layer==='plan')&&!U.lHide&&['cam','objects'].includes(U.left)
}

export class CameraMarkers{
 constructor(api){
   this.api=api;this.scene=new T.Scene()
   this.entries=new Map();this.hover=null
   this.pickers=[];this.nearPlates=[]
 }
 dispose(){
   for(const a of this.entries.values())release(a)
   this.entries.clear();this.pickers=[];this.nearPlates=[];this.hover=null
 }
 setHover(id){
   if(this.hover===id)return
   this.hover=id;this.api.redraw()
 }
 prepare(camera,active,shownPose=c=>c.pose){
   const {api,scene,entries}=this,{S,U}=api
   if(this.owner!==S.id){this.dispose();this.owner=S.id}
   const enabled=this.enabled=markersEnabled(api)
   this.region=intoRegion(api.pipeline?.regionPreview,this.region||undefined)
   const preferred=!S.movie&&api.cam(S.last)
   const fmt=outputOf(S),frames=new Map(active.map(f=>[f.no,f]))
   const live=new Set(),pickers=[],nearPlates=[]
   for(const c of S.cams){
     const key=c.identity||c.id,asset=api.asset(c.asset)
     if(!api.allowed(c)||c.asset&&!asset?.url)continue
     const f=frames.get(c.id),k=markerLens(c,asset,fmt),pose=shownPose(c)
     let a=entries.get(key)
     if(a&&(a.signature!==signature(k)||!!a.body===!!c.asset||a.index!==c.id)){
       release(a);entries.delete(key);a=null
     }
     if(!a){a=createEntry(c,k);entries.set(key,a);scene.add(a.group)}
     live.add(key)
     a.placement=c;a.frame=f
     a.data=f?.d;a.points.visible=!!f&&U.layer==='cloud'
     if(f){
       const u=a.material.uniforms
       u.threshold.value=U.cloud.confidence;u.hasConfidence.value=!!f.pts?.material.uniforms.hasConfidence.value
       u.confidence.value=f.pts?.material.uniforms.mask.value
     }
     if(enabled)syncSource(a,asset,f,api)
     const spatialScale=f?(pose.previewScale??c.scale??1):1
     a.depthScale=f?spatialScale/(c.scale||1):1
     configure(a,pose,(U.camSize||1)*spatialScale)
     const depth=f?.pts?.material.uniforms.zmap?.value
     a.region.regionOn.value=!!(depth&&this.region)
     a.region.measuredDepth.value=depth||null
     if(depth&&this.region){
       a.group.updateMatrix()
       a.region.sampleToRegion.value.multiplyMatrices(this.region,a.group.matrix)
         .scale(new T.Vector3(spatialScale,spatialScale,spatialScale))
     }
     const own=atEye(a,camera.position)
     // Coincident cameras are independent in the strip. A newly staged or
     // disabled camera must not inherit a different frame's photo at recall.
     const impostor=own&&preferred&&preferred!==c&&samePose(preferred.pose,pose)
     const visible=enabled&&!impostor
     const {outline,picker,plane,body}=a
     a.group.visible=visible
     outline.visible=visible&&!own
     if(body)body.visible=outline.visible
     plane.visible=visible&&!!asset&&!!plane.material.map
     a.atEyeUniform.value=own;plane.frustumCulled=!own
     plane.material.depthTest=!own
     plane.renderOrder=own?(preferred===c?2:1):-1
     outline.material.color.setHex(tint(api.studio?.selected(c),this.hover===c.id))
     if(outline.visible)pickers.push(picker)
     if(body?.visible)pickers.push(body)
     if(own&&plane.visible)nearPlates.push(a)
   }
   for(const [key,a] of entries)if(!live.has(key)){release(a);entries.delete(key)}
   this.pickers=pickers;this.nearPlates=nearPlates.sort((a,b)=>Number(b.placement===preferred)-Number(a.placement===preferred))
   scene.updateMatrixWorld(true)
 }
 render(gl,camera){
   if(!this.enabled||!this.entries.size)return
   gl.render(this.scene,camera)
 }
 frameAt(raycaster,camera){
   if(!this.enabled||!markersEnabled(this.api)||!this.pickers.length)return null
   // Raycaster.near/far are distances along the ray. Camera clipping planes
   // are perpendicular to its forward vector. Do not hit a clipped cone.
   const along=raycaster.ray.direction.dot(camera.getWorldDirection(new T.Vector3()))
   return raycaster.intersectObjects(this.pickers,false)
    .find(hit=>hit.distance*along>=camera.near&&hit.distance*along<=camera.far)?.object.userData.index??null
 }
 depthAt(raycaster){
   // At a source pose orbit around the RGBD surface, never around the
   // 40 cm display plane. Its UV uses the original depth grid.
   for(const a of this.nearPlates){
     if(!a.data)continue
     const hit=raycaster.intersectObject(a.plane,false)[0]
     if(!hit)continue
     const {width:w,height:h}=a.k
     const x=T.MathUtils.clamp(Math.floor(hit.uv.x*w),0,w-1)
     const y=T.MathUtils.clamp(Math.floor((1-hit.uv.y)*h),0,h-1)
     const d=a.data[y*w+x]
     if(d>0)return raycaster.ray.at(d*a.depthScale*hit.distance/-a.plane.position.z,new T.Vector3())
   }
   return null
 }
 overview(stage){
   const {api}=this,{S,U,rig}=api,{camera}=rig
   const combined={bounds:new T.Box3(),parts:[]}
   const add=source=>{
     const {bounds,parts}=visibleBounds(camera,source)
     combined.bounds.union(bounds);combined.parts.push(...parts)
   }
   const refs=[]
   for(const a of this.entries.values()){
     if(!a.points.visible&&!a.group.visible)continue
     // Use a detached transform for display-disabled references so fitting
     // the active cloud cannot change marker visibility or editing state.
     a.boundsGroup??=new T.Group()
     const group=a.boundsGroup
     group.position.copy(a.group.position);group.quaternion.copy(a.group.quaternion)
     a.fit??={group,plane:{visible:false},picker:a.picker,points:a.points,material:a.material}
     a.fit.plane.visible=a.group.visible;a.fit.data=a.data;a.fit.k=a.k
     refs.push(a.fit)
   }
   add({references:{assets:refs}})
   if(api.model.hasMesh?.(S)&&(U.layer==='geo'||U.layer==='plan'||U[U.layer]?.edges>0))add({scene:api.model.group(S)})
   if(U.layer==='splat'&&stage.splats.current===S.splat&&stage.splats.mesh){
     const mesh=stage.splats.mesh
     add({splat:{mesh,bounds:mesh.getBoundingBox()}})
   }
   if(S.movie&&api.outside()){
     const m=new T.Matrix4().makeRotationFromQuaternion(camera.quaternion.clone().invert())
     for(const path of S.paths.filter(p=>!p.hidden)){
       const box=new T.Box3()
       for(let t=0;t<=path.end;t++)box.expandByPoint(new T.Vector3().fromArray(location(api.sample(path,t))).applyMatrix4(m))
       if(!box.isEmpty()){combined.bounds.union(box);combined.parts.push(box)}
     }
   }
   const p=fitOverview(rig,combined,U.autoLens?camera.fov:50)
   if(!p)return null
   const [x,y,z]=p.position.toArray()
   camera.far=Math.max(camera.far,p.far,camera.position.distanceTo(p.pivot)+p.far)
   return {...api.nowCam(),x,y,z,...angles(p.orientation),depth:p.target.distanceTo(p.position),
     lens:outputOf(S).sensor*.5/Math.tan(T.MathUtils.degToRad(p.fov*.5))}
 }
}
