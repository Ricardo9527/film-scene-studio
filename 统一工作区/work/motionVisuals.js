// A viewport-only render pass. Every key, dot and hit primitive uses the same
// RUB pose and camera calibration as the timeline, not a screen-space icon.
import * as T from '@film/vendor/three.module.js'
import {LineSegments2} from '@film/vendor/lines/LineSegments2.js'
import {LineSegmentsGeometry} from '@film/vendor/lines/LineSegmentsGeometry.js'
import {LineMaterial} from '@film/vendor/lines/LineMaterial.js'
import {frustum,trajectory} from '@film/video-helpers.js'
import {spline} from '@film/video-path.js'
import {studio} from '@film/studio-theme.js'
import {bytes,clamp,qOf,location,outputOf,matrix,vec,forward} from './core.js'
import {intrinsicsFor} from './cameraLens.js'
import {spatialTimes,easeWeight,paceAt,coords} from './motion-path.js'
import {cameraGLB,cameraStyle,bodyScale,pointStyle,occlusion,leader,cameraTarget,worldSizing,sharpTurn} from './motionNative.js'

const up=new T.Vector3(0,1,0),dark=new T.Color(0)
// The legacy orbit uses Atlas --spot-500. Apply its tint to the path and
// all unselected wires, reserving the warm accent for the live camera.
const orbitInk=0x676eae,orbitBase=new T.Color(studio.path)
const position=p=>vec(location(p))
const samePath=(a,b)=>a!=null&&b!=null&&String(a)===String(b)
const keyFor=h=>h?[h.pathId,h.kind,h.index??h.t??h.frame].join('/'):''
const nearestFrame=(f,end)=>clamp(Math.round(f),0,end)
const finitePoint=a=>a?.length===3&&a.every(Number.isFinite)
const transformVertex=(v,m)=>v.clone().applyMatrix4(m)
const span=(a,b)=>[a.x,a.y,a.z,b.x,b.y,b.z]
const gateK={width:2,height:2,fx:1,fy:1,cx:1,cy:1}

// The old VideoHelpers makes a picker per sampled pose. Start with a unit
// gate and include pixel aspect and the principal point in each instance.
// At zero depth the shear is always zero: the camera's real eye never moves.
export function gateMatrix(p,fmt){
 const k=intrinsicsFor(p,fmt.width,fmt.height)
 return matrix(p).multiply(new T.Matrix4().set(
   k.width/(2*k.fx),0,(k.cx-k.width/2)/k.fx,0,
   0,k.height/(2*k.fy),(k.height/2-k.cy)/k.fy,0,
   0,0,1,0,
   0,0,0,1))
}

export function physicalGate(p,fmt,size){
 const k=intrinsicsFor(p,fmt.width,fmt.height),m=matrix(p)
 const {wires,hull}=frustum(k,size)
 const lines=wires.flatMap(v=>transformVertex(v,m).toArray())
 hull.dispose()
 return lines
}

function targetSampler(api,p){
 const anchors=(p.targets||[]).map(coords).filter(finitePoint)
 const curve=anchors.length?spline(anchors.map(position=>({position,quaternion:[0,0,0,1]})),false):null
 const aim=key=>{
   const a=key?.aim
   if(!a||p.mute?.aim)return null
   if(a.mode==='legacy')return curve
   const value=a.mode==='object'?api.objectPoint?.(a.id)||a.point:a.point
   const point=value&&coords(value)
   return finitePoint(point)?()=>({position:point}):null
 }
 const entries=(p.keys.yaw||[]).map(k=>({...k,resolve:aim(k)}))
 function at(pose,frame){
   const i=entries.findLastIndex(k=>k.t<=frame),left=entries[i],right=entries[i+1]
   const a=left?.resolve?.(pose.lookAt||0)?.position,b=right?.resolve?.(pose.lookAt||0)?.position
   if(!a)return null
   if(!b)return vec(a)
   const interval=right.t-left.t
   if(!interval)return vec(a)
   const smooth=clamp((pose.smooth||0)*p.fps,0,interval)
   const linear=clamp((frame-left.t)/interval,0,1)
   const mix=smooth?easeWeight('smooth',clamp((frame-(right.t-smooth))/smooth,0,1)):
     clamp(easeWeight(left.ease||'smooth',linear),0,1)
   return vec(a).lerp(vec(b),mix)
 }
 return {curve,anchors,at}
}

// One sample per real frame. Orbit closure is a visual edge, never an extra
// camera or a duplicate terminal frame. Key times remain editing identifiers.
export function sampleVisualPath(api,p){
 const motion=api.motion,fmt=outputOf(api.S),orbit=p.kind==='orbit'
 const targets=targetSampler(api,p)
 const frames=Array.from({length:p.end+1},(_,frame)=>{
   const pose=motion.sample(p,frame,fmt)
   return {kind:orbit?'orbit':'frame',frame,index:frame,t:frame,pose,
     point:position(pose),target:targets.at(pose,frame),pathId:p.id}
 })
 const keys=orbit||p.kind==='fbx'||p.kind==='json'?[]:spatialTimes(p).map((t,index)=>{
   const at=motion.timeOf?.(p,t)??t
   const pose=motion.pickedPoint?.(p,t)??motion.sample(p,at,fmt)
   return {kind:'key',pathId:p.id,t,index,frame:nearestFrame(at,p.end),point:position(pose),pose}
 })
 const targetKeys=targets.anchors.map((xyz,index)=>{
   const point=vec(xyz)
   let nearest=0,d=Infinity
   frames.forEach(f=>{if(f.target){const dist=f.target.distanceToSquared(point);if(dist<d){d=dist;nearest=f.frame}}})
   const frame=Number.isFinite(d)?nearest:Math.round(p.end*index/Math.max(1,targets.anchors.length-1))
   return {kind:'target',pathId:p.id,index,t:frame,frame,point}
 })
 const positions=frames.map(f=>f.point.toArray())
 const bend=sharpTurn.rates(positions,p.fps)
 const begin=new T.Color(pointStyle.start),end=new T.Color(pointStyle.end),warn=new T.Color('#fd7464')
 const colors=frames.map((f,i)=>begin.clone().lerp(end,paceAt(p,i)).lerp(warn,sharpTurn.amount(bend[i]||0)))
 const targetFrames=frames.flatMap(f=>f.target?[{...f,point:f.target,kind:'targetPath'}]:[])
 return {p,fmt,orbit,frames,keys,targetFrames,targetKeys,targets,colors,
   closed:orbit||p.closed&&keys.length>=3}
}

function disposeTree(group){
 const mats=new Set(),geometries=new Set()
 group.traverse(obj=>{
   if(obj.material)mats.add(obj.material)
   if(obj.geometry)geometries.add(obj.geometry)
   if(obj.isInstancedMesh)obj.dispose()
 })
 mats.forEach(m=>m.dispose())
 geometries.forEach(g=>g.dispose())
 group.removeFromParent()
}
const linePairs=points=>{
 const segments=[]
 for(let i=1;i<points.length;i++)segments.push(...span(points[i-1],points[i]))
 return segments
}

// Match native screen-door occlusion. Never clear the scene depth before this
// pass: an object in front of the path leaves only its dim hidden-line pass.
function occluded(material){
 material.depthTest=true;material.depthWrite=false;material.depthFunc=T.GreaterDepth
 if(material.isShaderMaterial){
   material.fragmentShader=occlusion.patch(material.fragmentShader)
   material.uniforms.occlusionDitherPixelScale={value:1}
 }else occlusion.apply(material)
 return material
}
function dual(group,normal,order){
 normal.frustumCulled=false
 normal.renderOrder=order
 normal.material.transparent=true
 normal.material.depthTest=true
 normal.material.depthWrite=false
 const hidden=normal.clone()
 hidden.material=occluded(normal.material.clone())
 hidden.renderOrder=order-.01
 hidden.raycast=()=>{}
 group.add(hidden,normal)
 return {normal,hidden}
}
function wire(group,positions,px,color,order,colors=null,dashed=false){
 if(!positions.length)return null
 const geometry=new LineSegmentsGeometry().setPositions(positions)
 if(colors)geometry.setColors(colors)
 const mat=new LineMaterial({color,linewidth:px,vertexColors:!!colors,transparent:true,depthWrite:false,
   worldUnits:false,toneMapped:false,dashed,dashSize:leader.dash,gapSize:leader.gap})
 const line=new LineSegments2(geometry,mat)
 if(dashed)line.computeLineDistances()
 const pair=dual(group,line,order)
 pair.width=px
 return pair
}
function syncLine(pair,width,height,dpr,through,alpha=1){
 if(!pair)return
 pair.hidden.visible=through&&pair.normal.visible
 for(const obj of [pair.normal,pair.hidden]){
   const mat=obj.material
   mat.resolution.set(width,height)
   mat.linewidth=pair.width*dpr
   mat.opacity=alpha
   if(mat.uniforms?.occlusionDitherPixelScale)mat.uniforms.occlusionDitherPixelScale.value=dpr
 }
}
function changeLine(pair,segments,dash=false){
 const g=pair.normal.geometry,previous=g.getAttribute('instanceStart')?.data
 if(previous&&previous.array.length===segments.length){
   previous.array.set(segments);previous.needsUpdate=true
   g.computeBoundingBox();g.computeBoundingSphere()
 }else g.setPositions(segments)
 if(dash)pair.normal.computeLineDistances()
}

let disc
function dotMap(){
 if(disc)return disc
 const data=new Uint8Array(32*32*4)
 for(let y=0;y<32;y++)for(let x=0;x<32;x++){
   const offset=(y*32+x)*4
   data.fill(255,offset,offset+3)
   data[offset+3]=Math.hypot(x+.5-16,y+.5-16)<=15?255:0
 }
 disc=new T.DataTexture(data,32,32)
 disc.magFilter=disc.minFilter=T.LinearFilter;disc.needsUpdate=true
 return disc
}
function dots(group,items,colors,order){
 if(!items.length)return null
 const g=new T.BufferGeometry().setFromPoints(items.map(i=>i.point))
 if(colors)g.setAttribute('color',new T.Float32BufferAttribute(colors.flatMap(c=>c.toArray()),3))
 const mat=new T.PointsMaterial({size:2.7,sizeAttenuation:false,alphaTest:.5,map:dotMap(),transparent:true,vertexColors:!!colors,depthWrite:false,toneMapped:false})
 return dual(group,new T.Points(g,mat),order)
}
function syncDots(pair,size,color,alpha,through,dpr){
 if(!pair)return
 pair.normal.visible=size>0;pair.hidden.visible=through&&size>0
 for(const obj of [pair.normal,pair.hidden]){
   obj.material.size=size*dpr;obj.material.color.set(color);obj.material.opacity=alpha
 }
 // Alpha-tested dots retain a complete centre on both passes.
 for(const obj of [pair.normal,pair.hidden])obj.material.alphaTest=.48*alpha
 occlusion.ratio(pair.hidden.material,dpr)
}

function addGateBank(group,items,format,size){
 if(!items.length)return null
 const {hull,wires}=frustum(gateK,size)
 const pick=new T.InstancedMesh(hull,new T.MeshBasicMaterial({side:T.DoubleSide,visible:false}),items.length)
 const positions=[]
 items.forEach((item,i)=>{
   const m=gateMatrix(item.pose,format)
   pick.setMatrixAt(i,m)
   item.lines=wires.flatMap(v=>transformVertex(v,m).toArray())
   positions.push(...item.lines)
 })
 pick.computeBoundingBox()
 pick.boundingSphere=pick.boundingBox.getBoundingSphere(new T.Sphere())
 group.add(pick)
 const normal=wire(group,positions,1,studio.outline,11)
 const accent=wire(group,items[0].lines,2,studio.select,12)
 accent.normal.visible=accent.hidden.visible=false
 return {pick,items,normal,accent,signature:null}
}

function bodyGeometry(){
 const data=bytes(cameraGLB),view=new DataView(data.buffer,data.byteOffset,data.length)
 const n=view.getUint32(12,true),doc=JSON.parse(new TextDecoder().decode(data.subarray(20,20+n)))
 const buffer=data.byteOffset+28+n
 const attr=(index,dims)=>{
   const item=doc.accessors[index],v=doc.bufferViews[item.bufferView]
   const kind=item.componentType===5126?Float32Array:Uint16Array
   return new T.BufferAttribute(new kind(data.buffer,buffer+(v.byteOffset||0)+(item.byteOffset||0),item.count*dims),dims)
 }
 return doc.meshes[0].primitives.map(p=>new T.BufferGeometry()
   .setAttribute('position',attr(p.attributes.POSITION,3))
   .setAttribute('normal',attr(p.attributes.NORMAL,3))
   .setIndex(attr(p.indices,1)).rotateY(Math.PI/2))
}

// The original 3D UI camera model, exact Fresnel shaders and 2 px back shell.
// The body extends behind the optical centre; the frustum extends in front.
export function cameraBody(){
 const root=new T.Group()
 const styles=cameraStyle.colors(true,{selected:pointStyle.selected,hovered:pointStyle.hot},pointStyle.selected)
 const body=cameraStyle.material({colorIn:styles.body,colorOut:styles.body,power:2})
 const shell=cameraStyle.material({colorIn:0,colorOut:0,pixelExpand:2,side:T.BackSide})
 const hidden=occluded(cameraStyle.material({colorIn:styles.body,colorOut:styles.body,power:2}))
 const pick=[]
 for(const geometry of bodyGeometry()){
   const solid=new T.Mesh(geometry,body),edge=new T.Mesh(geometry,shell),ghost=new T.Mesh(geometry,hidden)
   ghost.renderOrder=18;edge.renderOrder=19;solid.renderOrder=20
   root.add(ghost,edge,solid);pick.push(solid)
 }
 const bounds=new T.Box3().setFromObject(root)
 const factor=bodyScale(Math.max(-bounds.min.z,bounds.max.z))
 return {root,pick,body,shell,hidden,styles,factor}
}
export function syncBody(actor,pose,camera,cssHeight,dpr,size,through,state){
 const {root,factor,body,shell,hidden,styles}=actor
 const at=position(pose)
 root.position.copy(at);root.quaternion.copy(qOf(pose))
 const scale=worldSizing.size({camera,worldPosition:at,viewportHeight:cssHeight,
   worldSize:.3*size,minPixels:80*size,maxPixels:168*size})
 root.scale.setScalar(factor*scale*size)
 const color=new T.Color(cameraStyle.body(styles,state))
 for(const material of [body,shell,hidden])cameraStyle.orthographic(material,!!camera.isOrthographicCamera)
 cameraStyle.viewport(shell,cssHeight*dpr)
 cameraStyle.pixelExpand(shell,2*dpr)
 for(const material of [body,hidden]){
   material.uniforms.uColorIn.value.copy(color)
   material.uniforms.uColorOut.value.copy(color).lerp(dark,.35)
 }
 hidden.visible=through
 hidden.uniforms.occlusionDitherPixelScale.value=dpr
 root.updateMatrixWorld(true)
}

function routeVisual(api,p,active){
 const data=sampleVisualPath(api,p)
 const {frames,orbit,keys,targetKeys,targetFrames,colors,fmt,closed}=data
 const group=new T.Group(),size=api.U.camSize||1
 const points=frames.map(f=>f.point)
 // Use the pre-d35bade orbit route: the closed spline is a visual seam.
 // For manual paths the dots and the line are sampled from the edited tracks.
 const raw=frames.map(f=>({position:f.point.toArray(),quaternion:qOf(f.pose).toArray()}))
 const native=orbit?trajectory({radius:p.radius,closed:true},{keys:raw},active):null
 const spans=native?.positions||linePairs(closed?points.concat(points.slice(0,1)):points)
 const brightness=native?.colors.map((v,i)=>v/(i%3===0?orbitBase.r:i%3===1?orbitBase.g:orbitBase.b))
 const route=wire(group,spans,active?3:1.7,orbit?orbitInk:active?0xffedb7:studio.path,6,brightness)
 const trail=dots(group,frames,colors,13)
 const targetDots=dots(group,targetFrames,null,13.1)
 const targetTrack=wire(group,linePairs(targetFrames.map(a=>a.point)),1,pointStyle.target,6.1)
 const marks=[...keys,...targetKeys].map(item=>({
   item,core:dots(group,[item],null,15),edge:dots(group,[item],null,14)
 }))
 const bank=addGateBank(group,orbit?frames:keys,fmt,size)
 if(orbit&&bank)for(const obj of [bank.normal.normal,bank.normal.hidden])obj.material.color.setHex(orbitInk)
 group.name='Path '+p.id
 return {...data,group,route,trail,targetDots,targetTrack,marks,bank,active,size}
}
function updateRow(row,owner,dt){
 const {dpr,width,height,api,hover,selected,through}=owner
 const {active,route,bank,orbit,marks}=row
 const hot=samePath(hover?.pathId,row.p.id)
 const activeTarget=hot&&['target','targetPath'].includes(hover.kind)
 const state=api.motion.visualState||{}
 if(route){
   route.width=hot?4:active?3:1.7
   if(!orbit)route.normal.material.color.set(active?0xffedb7:hot?studio.hover:studio.path)
 }
 const alpha=hot||active?1:.56
 syncLine(route,width,height,dpr,through,alpha)
 syncLine(row.targetTrack,width,height,dpr,through,activeTarget ? .6 : .07*alpha)
 syncDots(row.trail,orbit?0:2.7,0xffffff,alpha,through,dpr)
 syncDots(row.targetDots,2.7,pointStyle.target,alpha,through,dpr)
 if(bank){
   const highlighted=bank.items.filter(item=>hot&&(hover.kind===item.kind&&hover.index===item.index)||
     active&&((item.kind==='key'&&selected.has(item.t))||item.kind==='orbit'&&state.orbitFrame===item.frame))
   const next=highlighted.map(i=>i.index).join(',')
   if(bank.signature!==next){
     bank.signature=next
     if(next)changeLine(bank.accent,highlighted.flatMap(i=>i.lines))
   }
   bank.normal.width=orbit?1:1.1
   bank.accent.width=orbit?1.7:2
   bank.normal.normal.visible=!!api.U.showCams
   bank.accent.normal.visible=!!api.U.showCams&&highlighted.length>0
   syncLine(bank.normal,width,height,dpr,through,active?1:.64)
   syncLine(bank.accent,width,height,dpr,through)
 }
 for(const mark of marks){
   const {item}=mark,target=item.kind==='target'
   const hovered=hot&&hover.kind===item.kind&&hover.index===item.index
   const selectedPoint=active&&(target?state.targetSel===item.index:selected.has(item.t))
   // Only an individual knot is in point-edit mode. The route being active
   // does not enlarge every camera and look-at key at once.
   const info={inEditMode:false,targetPath:target,pointSelected:selectedPoint,pointHovered:hovered,
     pathHovered:hot,pathPointHovered:hot&&hover.kind===item.kind,pathSelected:active}
   const px=pointStyle.pointSize(info)||(active?pointStyle.defaultDot:0)
   const color=hovered&&!selectedPoint?pointStyle.hover:selectedPoint||target?pointStyle.pointColor(info):'#a3a3a6'
   mark.state??=pointStyle.animate(px,color)
   if(pointStyle.advance(mark.state,px,color,dt))owner.animating=true
   syncDots(mark.core,mark.state.size,mark.state.color,alpha,through,dpr)
   const rim=hovered||selectedPoint?2*pointStyle.pointRim(mark.state.size):target?0:1.4
   syncDots(mark.edge,active&&rim?mark.state.size+rim:0,
     selectedPoint?pointStyle.hot:pointStyle.core(info),alpha,through,dpr)
 }
}

function makeActor(scene){
 const body=cameraBody(),group=new T.Group()
 const frame=wire(group,new Float32Array(48),2,studio.outline,17)
 const guide=wire(group,new Float32Array(6),leader.width,pointStyle.target,9,null,true)
 const target=new T.Group()
 const marker=new T.Mesh(new T.RingGeometry(.7,1,40),new T.MeshBasicMaterial({side:T.DoubleSide,
   transparent:true,color:pointStyle.target,toneMapped:false,depthWrite:false}))
 const ring=dual(target,marker,18)
 const pie=dots(target,[{point:new T.Vector3()}],null,19)
 group.add(body.root,target);scene.add(group)
 return {body,group,frame,guide,ring,pie,target}
}
function updateActor(owner,camera){
 const {actor,row,api,dpr,width,height,through}=owner
 actor.group.visible=!!row&&!!api.U.showCams
 if(!actor.group.visible)return
 const {frame,guide,target,ring,pie}=actor
 const p=row.p
 const shot=api.physical?.()||api.motion.sample(p,p.t)
 const point=position(shot),key=nearestFrame(p.t,p.end)
 const focus=row.targets.at(shot,p.t)
 const highlighted=owner.hover?.kind==='camera'&&samePath(owner.hover.pathId,p.id)
 const state={hovered:highlighted,selected:api.S.selection?.type==='pathCamera'}
 const size=api.U.camSize||1
 const cssHeight=camera.isOrthographicCamera?owner.stage.h:owner.stage.gh||owner.stage.h
 syncBody(actor.body,shot,camera,cssHeight,dpr,size,through,state)
 actor.position=point;actor.focus=focus;actor.pose=shot;actor.frameIndex=key
 // A rolled, shifted or zooming gate follows the actual timeline pose.
 const fmt=outputOf(api.S),sig=[...location(shot),shot.yaw,shot.pitch,shot.roll,shot.lens,
   shot.K?.fx,shot.K?.fy,shot.K?.cx,shot.K?.cy,shot.K?.width,shot.K?.height,fmt.width,fmt.height,size].join('/')
 if(sig!==actor.signature){
   changeLine(frame,physicalGate(shot,fmt,size))
   actor.signature=sig
 }
 frame.normal.material.color.set(state.hovered?studio.hover:state.selected||row.orbit?studio.select:studio.outline)
 frame.width=row.orbit?1.65:state.hovered?2.5:2
 syncLine(frame,width,height,dpr,through)
 guide.normal.visible=target.visible=!!focus&&point.distanceToSquared(focus)>1e-10
 if(!guide.normal.visible){guide.hidden.visible=false;return}
 const dir=cameraTarget(point.toArray(),focus.toArray(),shot.roll||0)
 if(!dir){target.visible=guide.normal.visible=guide.hidden.visible=false;return}
 const style=leader.style({hovered:highlighted||owner.hover?.kind==='target',selected:state.selected})
 const mid=point.clone().addScaledVector(dir.offset,.5)
 const path=leader.samples(point,focus,null)
 const scale=worldSizing.pixels({camera,worldPosition:mid,viewportHeight:cssHeight,pixelSize:1})
 changeLine(guide,linePairs(path),true)
 for(const obj of [guide.normal,guide.hidden]){
   obj.material.color.set(state.selected?style.color:pointStyle.target)
   obj.material.dashScale=1/Math.max(1e-8,scale)
 }
 guide.width=highlighted?leader.width:1.5
 syncLine(guide,width,height,dpr,through,Math.max(.96,style.coverage))
 target.position.copy(focus);target.quaternion.copy(camera.quaternion)
 target.scale.setScalar(worldSizing.pixels({camera,worldPosition:focus,viewportHeight:cssHeight,pixelSize:5}))
 ring.normal.material.color.set(owner.hover?.kind==='target'?studio.select:pointStyle.target)
 ring.hidden.visible=through;occlusion.ratio(ring.hidden.material,dpr)
 syncDots(pie,3,pointStyle.target,1,through,dpr)
}

// Make the overlay projection identical to the viewport, including
// orthographic plans, shifted lenses and a warped navigation camera.
function project(stage,point){
 const p=stage.project(point)
 return p?.ok&&Number.isFinite(p.x+p.y)?p:null
}
function visibleAt(stage,x,y){
 const pip=stage.pip?.parentElement
 if(!pip||pip.hidden||!stage.view?.getBoundingClientRect)return true
 const a=stage.view.getBoundingClientRect(),b=pip.getBoundingClientRect()
 return x+a.left<b.left||x+a.left>=b.right||y+a.top<b.top||y+a.top>=b.bottom
}
function makeLabels(stage){
 if(!stage.view?.append||typeof document==='undefined')return null
 const el=document.createElement('div');el.className='mv3Labels';el.hidden=true
 el.setAttribute('aria-hidden','true');stage.view.append(el);return el
}
function labelPositions(owner){
 const {api,stage,hover}=owner
 const available=[]
 if(!api.U.showCams||!owner.visible)return available
 const used=[]
 const body=owner.actor?.group.visible&&owner.actor.body.root
 let cameraBox=null
 if(body){
   const world=new T.Box3().setFromObject(body)
   const corners=[]
   for(let i=0;i<8;i++){
     const p=project(stage,new T.Vector3(i&1?world.min.x:world.max.x,i&2?world.min.y:world.max.y,i&4?world.min.z:world.max.z))
     if(p)corners.push(p)
   }
   if(corners.length)cameraBox=new T.Box2().setFromPoints(corners).expandByVector(new T.Vector2(15,13))
 }
 for(const row of owner.rows.values()){
   const keys=row.orbit?row.frames:row.keys
   const hot=samePath(hover?.pathId,row.p.id)
   for(const k of keys){
     const direct=hot&&hover.kind===k.kind&&hover.index===k.index
     const chosen=row.active&&(row.orbit?api.motion.visualState?.orbitFrame===k.frame:owner.selected.has(k.t))
     if(!direct&&(!row.active||row.orbit&&!chosen))continue
     const at=k.point.clone().addScaledVector(up.clone().applyQuaternion(qOf(k.pose)),.18*row.size)
     const anchor=project(stage,k.point),p=project(stage,at)
     if(!anchor||!p||anchor.x<0||anchor.y<0||anchor.x>=stage.w||anchor.y>=stage.h)continue
     if(!owner.through&&stage.meshHit&&['geo','plan'].includes(api.U.layer)){
       const wall=stage.meshHit(anchor.x,anchor.y)
       if(wall&&wall.distance+.0001<stage.pick(anchor.x,anchor.y).ray.origin.distanceTo(k.point))continue
     }
     const ys=k.lines?[3,15,27,39].map(i=>project(stage,new T.Vector3().fromArray(k.lines,i))?.y).filter(Number.isFinite):[]
     let y=Math.min(anchor.y-17,p.y,...ys.map(v=>v-12))
     const overlaps=(x,y)=>cameraBox&&cameraBox.containsPoint(new T.Vector2(x,y))
     if(overlaps(p.x,y))y=cameraBox.min.y-1
     if(y<10)y=Math.max(anchor.y+17,...ys.map(v=>v+12))
     if(y<10||y>=stage.h-10||p.x<9||p.x>=stage.w-9||overlaps(p.x,y)||!visibleAt(stage,p.x,y))continue
     available.push({...p,y,index:k.index,key:keyFor(k),priority:direct?2:chosen?1:0,chosen:direct||chosen})
   }
 }
 available.sort((a,b)=>b.priority-a.priority)
 for(const p of available){
   if(used.some(q=>Math.abs(q.x-p.x)<24&&Math.abs(q.y-p.y)<19))continue
   used.push(p)
 }
 return used
}
function updateLabels(owner){
 if(!owner.labels)return
 const live=new Set()
 for(const item of labelPositions(owner)){
   let el=owner.badges.get(item.key)
   if(!el){
     el=document.createElement('span');el.textContent=String(item.index+1)
     owner.labels.append(el);owner.badges.set(item.key,el)
   }
   live.add(item.key)
   el.classList.toggle('selected',item.chosen)
   el.style.left=item.x+'px';el.style.top=item.y+'px'
 }
 for(const [k,el] of owner.badges)if(!live.has(k)){el.remove();owner.badges.delete(k)}
}

function tag(api,p,active){
 const bound=(p.keys.yaw||[]).flatMap(k=>k.aim?.id?[coords(api.objectPoint?.(k.aim.id)||k.aim.point||[])]:[])
 return JSON.stringify([p.id,p.moRevision,p.kind,p.fps,p.end,p.radius,p.tilt,p.closed,p.mute,p.transform,p.targets,
   api.S.format,api.U.camSize,active,bound])
}
function available(api){
 const {S,U}=api
 return !!S?.movie&&!api.pipeline?.editingRegion&&!api.viewer?.opened&&!api.motion?.visualState?.drawing&&
   (U.layer==='plan'||api.outside?.())
}
function clipDistance(camera,ray,point){
 const d=point.clone().applyMatrix4(camera.matrixWorldInverse)
 return -d.z>=camera.near&&-d.z<=camera.far?point.distanceTo(ray.origin):Infinity
}
function detail(sample,point,distance,occluded){
 const {kind,pathId,index,t,frame}=sample
 return {kind,pathId,index,t,frame,point:point.toArray(),distance,occluded}
}
export class MotionVisuals{
 constructor(stage,api){
   this.stage=stage;this.api=api;this.rows=new Map()
   this.scene=new T.Scene()
   this.labels=makeLabels(stage);this.badges=new Map()
   this.hover=null;this.visible=false;this.selected=new Set()
   this.actor=null
   this.onHover=e=>{
     if(!this.visible||e.buttons||api.drag||api.dlg?.open||api.menu||api.model?.controls?.dragging||
       api.motion?.busy||api.motion?.visualState?.preview||e.target.closest('button,input,select,textarea,[role="slider"]')){
       if(this.hover)this.setHover(null)
       return
     }
     const r=stage.view.getBoundingClientRect()
     this.setHover(this.at(e.clientX-r.left,e.clientY-r.top))
   }
   this.leave=()=>this.setHover(null)
   stage.view?.addEventListener?.('pointermove',this.onHover)
   stage.view?.addEventListener?.('pointerleave',this.leave)
 }
 setHover(hit){
   if(hit){
     const row=this.rows.get(hit.pathId)
     if(!row)return
     if(!Number.isInteger(hit.index)){
       const items=hit.kind==='key'?row.keys:row.frames
       const item=items.find(k=>k.t===hit.t)
       if(item)hit={...hit,index:item.index}
     }
   }
   if(keyFor(this.hover)===keyFor(hit))return
   this.hover=hit;this.api.redraw()
 }
 prepare(camera,width,height,now=performance.now()){
   const {api,stage}=this
   this.visible=available(api)
   if(this.labels)this.labels.hidden=!this.visible
   if(!this.visible){
     this.hover=null
     if(this.owner!==api.S)this.clear()
     return false
   }
   if(this.owner!==api.S){this.clear();this.owner=api.S}
   this.camera=camera;this.width=width;this.height=height
   this.dpr=width/(stage.w||width);this.through=api.U.through!==false
   this.animating=false
   const dt=this.lastTime==null ? .1 :Math.max(0,(now-this.lastTime)/1000);this.lastTime=now
   const selection=api.motion.selection||[],chosen=api.path(),state=api.motion.visualState||{}
   this.selected=new Set(selection.filter(k=>k.group==='pos'||k.group==='master').map(k=>k.t))
   if(state.pointSel!=null)this.selected.add(state.pointSel)
   const live=new Set()
   this.row=null
   for(const path of api.S.paths){
     const active=samePath(path.id,chosen?.id),p=active&&state.preview||path
     if(p.hidden)continue
     const id=p.id,signature=tag(api,p,active)
     let row=this.rows.get(id)
     if(!row||row.p!==p||row.signature!==signature||active&&state.preview&&state.preview!==path){
       if(row)disposeTree(row.group)
       row=routeVisual(api,p,active)
       row.signature=signature;this.rows.set(id,row)
       this.scene.add(row.group)
     }
     if(active)this.row=row
     updateRow(row,this,dt)
     live.add(id)
   }
   for(const [id,row] of this.rows)if(!live.has(id)){disposeTree(row.group);this.rows.delete(id)}
   if(this.hover&&!live.has(this.hover.pathId))this.hover=null
   this.actor??=makeActor(this.scene)
   updateActor(this,camera)
   this.scene.updateMatrixWorld(true)
   updateLabels(this)
   if(this.animating)stage.refresh()
   return true
 }
 render(gl,camera,width,height){
   if(this.prepare(camera,width,height))gl.render(this.scene,camera)
 }
 at(x,y){
   const {stage,api,camera}=this
   if(!this.visible||!available(api)||api.dlg?.open||api.motion?.visualState?.picking||api.model?.controls?.dragging||
     x<0||y<0||x>stage.w||y>stage.h||!visibleAt(stage,x,y))return null
   const cast=stage.pick(x,y),ray=cast.ray.clone()
   const towards=ray.direction.dot(camera.getWorldDirection(new T.Vector3()))
   if(towards<=0)return null
   const picker=new T.Raycaster(ray.origin,ray.direction,camera.near/towards,camera.far/towards)
   picker.camera=camera;picker.params.Line2={threshold:7*this.dpr}
   const candidates=[]
   const add=(item,pixelError,priority,where=item.point)=>{
     const distance=clipDistance(camera,ray,where)
     if(Number.isFinite(distance))candidates.push({item,where,distance,priority,pixelError})
   }
   const pointHit=(item,radius,priority)=>{
     const q=project(stage,item.point)
     if(!q)return
     const err=Math.hypot(x-q.x,y-q.y)
     if(err<=radius)add(item,err,priority)
   }
   for(const row of this.rows.values()){
     const bonus=row.active?0:1
     for(const item of row.targetKeys)pointHit(item,8,bonus)
     for(const item of row.keys)pointHit(item,8,bonus)
     if(row.bank&&api.U.showCams){
       const gate=picker.intersectObject(row.bank.pick,false)[0]
       if(gate){
         const item=row.bank.items[gate.instanceId]
         const origin=project(stage,item.point)
         if(origin)add(item,Math.hypot(x-origin.x,y-origin.y),4+bonus,gate.point)
       }
     }
     for(const f of row.frames)pointHit(f,5,(row.orbit?0:6)+bonus)
     for(const f of row.targetFrames)pointHit(f,5,6+bonus)
     for(const [line,kind] of [[row.route,'path'],[row.targetTrack,'targetPath']]){
       if(!line?.normal.visible)continue
       const hit=picker.intersectObject(line.normal,false)[0]
       if(hit){
         const where=hit.pointOnLine||hit.point
         const list=kind==='targetPath'?row.targetFrames:row.frames
         const nearest=list.reduce((best,item)=>where.distanceToSquared(item.point)<where.distanceToSquared(best.point)?item:best)
         add({...nearest,kind},0,8+bonus,where)
       }
     }
   }
   if(this.actor?.group.visible&&this.row){
     const {body,focus,position,frameIndex}=this.actor
     const pathId=this.row.p.id
     const hit=picker.intersectObjects(body.pick,false)[0]
     if(hit)add({pathId,kind:'camera',index:frameIndex,frame:frameIndex,t:frameIndex},0,2,hit.point)
     if(focus){
       const item={pathId,kind:'targetPath',index:frameIndex,frame:frameIndex,t:frameIndex,point:focus}
       pointHit(item,8,2)
       const rayNear=new T.Vector3(),near=new T.Vector3()
       ray.distanceSqToSegment(position,focus,rayNear,near)
       const projected=project(stage,near)
       if(projected&&Math.hypot(x-projected.x,y-projected.y)<3)add(item,0,9,near)
     }
   }
   if(!candidates.length)return null
   const surface=(api.U.layer==='geo'||api.U.layer==='plan'||api.U[api.U.layer]?.edges>0)&&
     stage.meshHit?.(x,y)
   const wall=surface?.distance??Infinity
   for(const c of candidates)c.occluded=c.distance>wall+1e-4
   candidates.sort((a,b)=>Number(a.occluded)-Number(b.occluded)||a.priority-b.priority||
     a.pixelError-b.pixelError||a.distance-b.distance)
   const best=candidates[0]
   if(best.occluded&&!this.through)return null
   return detail(best.item,best.where,best.distance,best.occluded)
 }
 clear(){
   for(const row of this.rows.values())disposeTree(row.group)
   this.rows.clear();this.hover=null;this.row=null
   for(const el of this.badges.values())el.remove()
   this.badges.clear()
   if(this.actor){disposeTree(this.actor.group);this.actor=null}
 }
 dispose(){
   this.clear();this.labels?.remove()
   this.stage.view?.removeEventListener?.('pointermove',this.onHover)
   this.stage.view?.removeEventListener?.('pointerleave',this.leave)
 }
}
