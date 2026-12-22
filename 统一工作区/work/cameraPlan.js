// Local camera placement. World positions in metres, camera axes right/up/back.
// Chisel supplies its first candidate grid, real mesh visibility tests and
// surface sampling. Calibrated RGBD supplies additional, observed surfaces.
// A proposed camera is a prediction, never a new observation for reconstruction.
import {Vector3 as V, PerspectiveCamera, Matrix3, Euler} from '@film/vendor/three.module.js'
import {angles,qOf,coverageFor,forward,outputOf,lensMM} from './core.js'
import {layoutAt,candidateShots,stageBounds,stageSurfaceCells,firstHit,measured,heroChecks,enclosed,groundUnderStage} from './surfaceNative.js'
const axes=[1,-1].flatMap(v=>[new V(v,0,0),new V(0,v,0),new V(0,0,v)])
const cos20=Math.cos(Math.PI/9),rad=Math.PI/180
const world=p=>new V(p.x,p.y,p.z)
const qtile=(values,q)=>values.length?values[Math.floor((values.length-1)*q)]:0
const pct=x=>x==null?null:Math.round(x*100)

function aimed(eye,at,lens){
 const c=new PerspectiveCamera()
 c.position.copy(eye);c.lookAt(at)
 return {x:eye.x,y:eye.y,z:eye.z,...angles(c.quaternion),lens:lensMM(lens),depth:eye.distanceTo(at)}
}
function sensor(p,fmt,K){
 const fy=p.lens/fmt.sensor,fx=fy/fmt.aspect
 return {p,eye:world(p),rot:qOf(p).invert(),fx:K?K.fx/K.width:fx,fy:K?K.fy/K.height:fy,cx:K?K.cx/K.width:.5,cy:K?K.cy/K.height:.5}
}
const tmp=new V()
function project(s,x){
 const v=tmp.copy(x).sub(s.eye).applyQuaternion(s.rot),z=-v.z
 if(!(z>.001))return false
 const a=s.cx+s.fx*v.x/z,b=s.cy-s.fy*v.y/z
 if(!(a>=0&&a<1&&b>=0&&b<1))return false
 s.u=a;s.v=b;s.z=z;return true
}
function sampleZ(s){
 const {K,d}=s.ref
 return d[Math.floor(s.v*K.height)*K.width+Math.floor(s.u*K.width)]
}
function quantized(x,step){return Math.floor(x.x/step)+','+Math.floor(x.y/step)+','+Math.floor(x.z/step)}
function visibleInMesh(g,eye,pt,margin){
 const ray=tmp.copy(pt).sub(eye),d=ray.length()
 if(d<=.005)return false
 return !firstHit(g,eye,ray.divideScalar(d),Math.max(.001,d-margin))
}
function support(view,pt){
 if(!project(view,pt))return false
 const z=sampleZ(view)
 return z>0&&Math.abs(z-view.z)<=Math.max(.055,.05*z)
}
function validSpace(sensors,x){
 for(const s of sensors){
  if(x.distanceTo(s.eye)<.01)return true
  if(!project(s,x))continue
  const z=sampleZ(s)
  if(z>s.z+Math.max(.08,.025*s.z))return true
 }
 return false
}

// Estimate a normal from each patch of the existing RGBD depth grid. Do not
// bridge silhouettes, invalid pixels, or backfaces when scoring new views.
function normalsOf(view){
 const {points:w,samples}=view
 const normals=new Array(w.length/3)
 const a=new V(),v=new V(),normal=new V()
 for(const tri of samples.triangles){
  a.fromArray(w,tri.a)
  normal.fromArray(w,tri.b).sub(a).cross(v.fromArray(w,tri.c).sub(a)).normalize()
  if(normal.dot(v.copy(view.position).sub(a))<0)normal.negate()
  for(const k of [tri.a,tri.b,tri.c])(normals[k/3]??=new V()).add(normal)
 }
 return normals.map(v=>v.normalize())
}
function usable(f){
 const k=f?.K,p=f?.pose
 return !!(k&&p&&f?.d?.length===k.width*k.height&&k.fx>0&&k.fy>0&&
  Number.isFinite(k.cx+k.cy+k.fx+k.fy+p.x+p.y+p.z+p.yaw+p.pitch+p.roll+p.lens)&&
  f.ref?.samples?.triangles?.length&&f.ref?.points?.length)
}
function sceneInputs(mesh,cams,refs,fmt,ground){
 const sources=refs.filter(usable).map(f=>({...sensor(f.pose,fmt,f.K),ref:f}))
 const depths=sources.map(s=>s.ref.ref.scale).sort((a,b)=>a-b)
 const scale=Math.max(.1,qtile(depths,.5))
 const cells=[]
 const map=new Map(),stats={points:0,behind:0,matched:0,duplicates:0,white:0,cloud:0}
 if(mesh){
   // In a solid block (including a lone column or slab) all of the
   // original interior probes can be inside the mesh. Chisel then falls
   // back to the supplied eyes. Include legal exterior probes even when
   // there is no existing camera. They never count as real coverage.
   const box=stageBounds(mesh)
   const probes=candidateShots([box],false,()=>ground?0:undefined,layoutAt(0))
     .map(x=>x.position).filter(p=>!box.containsPoint(p))
   const {centres}=stageSurfaceCells(mesh,[...sources.map(s=>s.eye),...probes])
   for(const pt of centres)cells.push({x:pt,type:0,eyes:[],weight:1})
   stats.white=centres.length
 }
 const zone=mesh?stageBounds(mesh).getCenter(new V()):null,reach=mesh?stageBounds(mesh).getSize(new V()).lengthSq()*1.4:Infinity
 const unit=Math.max(.035,.021*scale)
 for(const s of sources){
   const ref=s.ref.ref, w=ref.points, normals=normalsOf(ref)
   for(let j=0;j<w.length;j+=3){
     const x=new V().fromArray(w,j)
     if(!Number.isFinite(x.x+x.y+x.z))continue
     const distance=x.distanceTo(s.eye)
     if(distance<.03||distance>ref.scale*3.5)continue
     if(ground&&x.y<-.05&&!mesh)continue

     stats.points++
     if(mesh){
       const ray=tmp.copy(x).sub(s.eye).normalize(),tol=Math.max(.06,.05*distance)
       const hit=firstHit(mesh,s.eye,ray,distance+tol)
       if(hit){if(Math.abs(hit.distance-distance)<=tol)stats.matched++;else stats.behind++;continue}
     }
     const id=quantized(x,unit)
     const n=normals[j/3]
     const layer=mesh&&x.distanceToSquared(zone)>reach ? .16 : 1
     if(!map.has(id))map.set(id,{x,n,type:1,eyes:[s.eye],weight:(n?1:.32)*layer})
     else{const c=map.get(id);if(!c.eyes.includes(s.eye))c.eyes.push(s.eye);stats.duplicates++}
   }
 }
 const subset=[...map.values()];stats.cloud=subset.length
 // Pixels behind a known opaque white-model face are not extra coverage.
 // A return in front remains an occluder; unknown pixels add no surface.
 for(const item of subset){
   if(mesh)item.weight*=Math.min(1,Math.max(1,stats.white)/Math.max(1,subset.length))
   cells.push(item)
 }
 for(const cell of cells){
  for(const s of sources)if(!cell.eyes.includes(s.eye)&&support(s,cell.x)&&
   (!mesh||visibleInMesh(mesh,s.eye,cell.x,.05)))cell.eyes.push(s.eye)
 }
 const active=new Set(sources.map(v=>v.ref.no))
 const pending=cams.filter(c=>!c.asset&&c.enabled!==false&&!active.has(c.id)&&c.pose&&(!c.projection||c.projection==='normal'))
 return {mesh,cells,sources,pending,stats,scale,fmt}
}
function visible(scene,p){
 const s=sensor(p,scene.fmt,p.K)
 const {cells,mesh}=scene
 const depth=new Float32Array(64*40).fill(Infinity)
 const hits=[],id=[],zs=[],coord=[]
 let nearest=Infinity
 for(let i=0;i<cells.length;i++){
  const {x,type,n}=cells[i]
  if(n&&n.dot(tmp.copy(s.eye).sub(x))<=0)continue
  if(!project(s,x))continue
  if(mesh&&!visibleInMesh(mesh,s.eye,x,type?Math.max(.045,.042*s.z):.05))continue
  const bin=Math.floor(s.u*64)+Math.floor(s.v*40)*64
  if(type&&s.z<depth[bin])depth[bin]=s.z
  id.push(i);zs.push(s.z);coord.push(bin)
  nearest=Math.min(nearest,s.z)
 }
 let core=0
 for(let i=0;i<id.length;i++)if(zs[i]<depth[coord[i]]*1.085+.025){
  hits.push(id[i]);const x=coord[i]%64,y=coord[i]>>6
  if(x>=12&&x<=51&&y>=8&&y<=31)core++
 }
 return {hits,core,nearest}
}
function observe(cell,eye){
 if(cell.multi)return
 const d=tmp.copy(cell.x).sub(eye).normalize()
 if(cell.dirs.some(v=>d.dot(v)<=cos20))cell.multi=true
 cell.dirs.push(d.clone())
}
function mark(cells,item){
 for(const j of item.hits)observe(cells[j],item.eye)
}
function same(a,b,unit){
 const near=a.eye.distanceTo(b.eye)
 return near<.02*unit || (near<.12*unit&&a.dir.dot(b.dir)>Math.cos(14*rad))
}

// Solve for the area that the calibrated photos frame in common. The small
// depth term resolves a single image and parallel viewing rays. When cameras
// face unrelated areas, keep the ordinary surface planner instead.
function commonFocus(sources){
 if(!sources.length)return null
 const A=new Matrix3().multiplyScalar(0),b=new V()
 const depthWeight=.035
 for(const s of sources){
   const dir=forward(s.p),{x,y,z}=dir,d=1+depthWeight
   const near=new Matrix3().set(d-x*x,-x*y,-x*z,-x*y,d-y*y,-y*z,-x*z,-y*z,d-z*z)
   const t=s.ref.ref.scale,cz=s.p.depth
   const depth=cz>.35*t&&cz<2*t?cz:t
   b.add(s.eye.clone().applyMatrix3(near)).addScaledVector(dir,depthWeight*depth)
   for(let k=0;k<9;k++)A.elements[k]+=near.elements[k]
 }
 const at=b.applyMatrix3(A.invert())
 const peers=sources.filter(s=>project(s,at)&&s.z>s.ref.ref.scale*.4&&
   Math.abs(s.u-.5)<=.38&&Math.abs(s.v-.5)<=.38)
 return peers.length>=sources.length*.66?at:null
}
function framing(p,fmt,at){
 if(!at)return 1
 const view=sensor(p,fmt)
 if(!project(view,at))return 0
 const d=Math.hypot((view.u-.5)*2,(view.v-.5)*2)
 return Math.max(0,Math.min(1,(1-d)*1.8))
}
function referenceCandidates(s,add){
 const {ref:f,eye}=s,view=qOf(f.pose)
 const pts=f.ref.samples.points,depths=[]
 for(let j=2;j<pts.length;j+=3)if(pts[j]<0)depths.push(-pts[j])
 depths.sort((a,b)=>a-b)
 const z=qtile(depths,.5);if(z<.1)return
 const k=f.K,r=.5*k.width/k.fx,u=.5*k.height/k.fy
 const toWorld=(a,b,c)=>new V(a*z*r,b*z*u,-c*z).applyQuaternion(view).add(eye)
 for(const advance of [.25,.43,.62,.77]){
   for(const [ax,ay] of [[-1,0],[1,0],[0,.88],[0,-.72],[.76,.81],[-.76,.81],[.72,-.61],[-.72,-.61],[0,0]]){
    const x=.91*ax*advance,y=.91*ay*advance
    const pos=toWorld(x,y,advance)
    for(const [i,j] of [[-.25*ax,-.28*ay],[1.04*ax,.88*ay],[.32*ax,.2*ay],[.78*ax,-.27]]){
     const aim=toWorld(i,j,1.17)
     add(aimed(pos,aim,f.pose.lens*.75),'ref')
    }
   }
 }
}
function surroundingScene(inputs,add){
 const {mesh,cells,fmt}=inputs
 // Ignore far sky samples when framing. Use measured points, not inferred hidden faces.
 const pts=cells.map(c=>c.x)
 const coord=k=>pts.map(p=>p[k]).sort((a,b)=>a-b)
 const median=k=>qtile(coord(k),.5)
 const centre=new V(median('x'),median('y'),median('z'))
 const radius=qtile(pts.map(p=>p.distanceTo(centre)).sort((a,b)=>a-b),.60)
 if(radius<.05)return
 const r=mesh?stageBounds(mesh).getSize(new V()).length():Math.min(inputs.scale,1.32*radius)
 const base=mesh?stageBounds(mesh).getCenter(new V()):centre
 const units=mesh?1:Math.max(.25,.1*inputs.scale)
 const h=mesh?Math.max(0,stageBounds(mesh).min.y):qtile(coord('y'),.09)
 for(let i=0;i<24;i++){
   const a=i*Math.PI/12
   for(let [factor,height] of [[.82,1.6],[.93,3.2],[1,6]]){
     const pos=new V(base.x+r*factor*Math.cos(a),h+height*units,base.z+r*factor*Math.sin(a))
     const aim=base.clone()
     if(!mesh)aim.y=Math.max(aim.y,h+1.25*units)
     add(aimed(pos,aim,.5*fmt.sensor/Math.tan(24*rad)),'shell')
   }
 }
}
function focusViews(inputs,add){
 const {sources,fmt}=inputs
 const anchors=sources.map(s=>{
   const centre=[],f=s.ref
   const points=f.ref.points
   for(let j=0;j<points.length;j+=3){
     const v=new V().fromArray(points,j)
     if(project(s,v)&&Math.abs(s.u-.5)<.2&&Math.abs(s.v-.5)<.21)centre.push(s.z)
   }
   const z=qtile(centre.sort((a,b)=>a-b),.5)||f.ref.scale
   return s.eye.clone().addScaledVector(forward(f.pose),z)
 })
 const focus=new V()
 for(const k of ['x','y','z']){
   const coord=anchors.map(a=>a[k]).sort((a,b)=>a-b)
   focus[k]=(qtile(coord,.5)+coord[Math.ceil((coord.length-1)*.5)])/2
 }
 for(const [i,s] of sources.entries()){
   const f=s.ref, k=f.K, view=qOf(f.pose)
   const aim=anchors[i]
   const z=s.eye.distanceTo(aim)
   for(const ahead of [.34,.51,.67])for(const x of [-.84,0,.84])for(const y of [-.48,.04,.68]){
     const delta=new V(x*.5*k.width/k.fx,y*.5*k.height/k.fy,-1).applyQuaternion(view)
     const eye=s.eye.clone().addScaledVector(delta,z*ahead)
     for(const at of [focus,aim]){
       if(at.distanceTo(eye)<z*.26)continue
       add(aimed(eye,at,Math.min(f.pose.lens,fmt.sensor*1.35)),'ref')
     }
   }
 }
}
function surfaceViews(inputs,add){
 const {sources,fmt}=inputs
 for(const s of sources){
   const {ref:f,eye}=s
   const q=qOf(f.pose),r=.5*f.K.width/f.K.fx,u=.5*f.K.height/f.K.fy
   const points=f.ref.points
   const targets=[[],[],[]]
   for(let i=0;i<points.length;i+=3){
     const v=new V().fromArray(points,i)
     if(!project(s,v)||s.z>f.ref.scale*2||s.z<f.ref.scale*.45)continue
     targets[Math.min(2,Math.floor(s.u*3))].push(v)
   }
   const aims=targets.filter(g=>g.length>2).map(g=>g.reduce((p,x)=>p.add(x),new V()).multiplyScalar(1/g.length))
   for(const a of [-.84,0,.84])for(const h of [-.35,.23,.8])for(const offset of [.36,.68]){
     const pos=new V(a*r,h*u,-1).multiplyScalar(f.ref.scale*offset).applyQuaternion(q).add(eye)
     for(const aim of aims)add(aimed(pos,aim,fmt.sensor/(2*Math.tan(25*rad))),'ref')
   }
 }
}
// A pair of real views also supports intermediate viewpoints aimed at the
// shared centre. Only positions in observed free space pass the add() gate.
function bridgeCandidates(inputs,add){
 const {sources,fmt}=inputs
 for(let i=0;i<sources.length;i++){
   const a=sources[i],f=a.ref
   const anchor=a.eye.clone().addScaledVector(forward(f.pose),f.ref.scale)
   for(let j=i+1;j<sources.length;j++){
     const b=sources[j],h=b.ref
     const span=a.eye.distanceToSquared(b.eye)
     if(span<1e-8||span>4*Math.max(f.ref.scale,h.ref.scale)**2)continue
     if(sources.some(v=>v!==a&&v!==b&&v.eye.distanceToSquared(a.eye)<span&&v.eye.distanceToSquared(b.eye)<span))continue
     const aim=b.eye.clone().addScaledVector(forward(h.pose),h.ref.scale)
     const mid=aim.clone().lerp(anchor,.5),dist=Math.min(f.ref.scale,h.ref.scale)
     for(const ratio of [.22,.5,.78]){
       const base=a.eye.clone().lerp(b.eye,ratio)
       for(const advance of [.37,.58,.73]){
         const eye=base.clone().lerp(mid,advance)
         for(const dy of [0,.22,-.08]){
           const pos=eye.clone();pos.y+=dist*dy
           for(const at of [mid,anchor,aim])add(aimed(pos,at,.5*fmt.sensor/Math.tan(26*rad)),'ref')
         }
       }
     }
   }
 }
}
function meshCandidates(inputs,nodes,ground,add,fmt){
 const {mesh,cells,stats}=inputs
 const box=stageBounds(mesh),mid=box.getCenter(new V()),size=box.getSize(new V())
 const floor=ground?Math.max(box.min.y,0):box.min.y
 const above=(x,z)=>groundUnderStage(nodes,ground,x,z)?.top
 const centres=cells.slice(0,stats.white).map(e=>e.x)
 const candidates=candidateShots([box],false,above,layoutAt(0))
 // With a roof overhead, a downward-only grid leaves the ceiling and upper
 // walls uncovered. Pair its human-height views with upward views, using
 // the same collision, wall-distance, and occlusion checks as the grid.
 const up=new V(0,1,0)
 for(const t of [...candidates]){
   if(!box.containsPoint(t.position))continue
   const dir=t.lookAt.clone().sub(t.position).normalize()
   if(dir.y<-.4||dir.y>=0)continue
   const roof=firstHit(mesh,t.position,up,size.y)
   if(!roof||roof.distance<.6)continue
   // A low, nearly level diagonal shot covers the upper and lower walls
   // together. Wide framing helps inside rooms with little setback.
   const aim=mid.clone()
   if(aim.distanceTo(t.position)>size.y*.75)
      add(aimed(t.position,aim,fmt.sensor*.5/Math.tan(34*rad)),'interior')
   dir.y=0;dir.normalize()
   dir.y=Math.tan(18*rad)
   candidates.push({position:t.position,lookAt:t.position.clone().add(dir)})
 }
 for(const t of candidates){
  const c=measured(t,nodes,mesh,ground,centres)
  if(!c)continue
  const p=aimed(c.eye,new V(...c.shot.target.position),fmt.sensor/(2*Math.tan(c.shot.camera.fov*rad/2)))
  add(p,'original')
 }
 // Keep V3's off-axis approaches as options. Varying radius and eye
 // height offers intermediate bearings between the fixed grid positions.
 const extent=Math.max(1,size.length()*.96)
 const turns=Math.ceil(2*Math.PI*extent/Math.max(1,size.length()*.1))
 for(let j=0;j<turns;j++){
   const az=j*Math.PI*(3-Math.sqrt(5)),r=extent*(.76+.26*Math.abs(Math.cos(j*.92)))
   const eye=mid.clone().add(new V(Math.cos(az)*r,Math.sin(az*1.8)*.25*r,r*Math.sin(az)))
   eye.y=Math.max(floor+.75,eye.y)
   add(aimed(eye,mid,32),'offset')
 }
 const r=Math.hypot(size.x,size.z)/2
 // Tall structures need enough setback to fit more than one storey.
 if(size.y>r){
   const setback=r+size.y/(2*Math.tan(24*rad))
   for(let j=0;j<12;j++){
     const a=j*Math.PI/6
     for(const y of [1.6,Math.max(3.2,.84*size.y)]){
       const eye=new V(mid.x+setback*Math.cos(a),floor+y,mid.z+setback*Math.sin(a))
       add(aimed(eye,mid,fmt.sensor*.5/Math.tan(27*rad)),'facade')
     }
   }
 }
 for(let j=0;j<18;j++)for(const [height,d,aim] of [[1.6,1.22,.34],[3.2,1.14,.35],[Math.max(3.2,size.y+.42*r),1.07,.47],[Math.max(3.2,size.y+.1*r),1.74,.28],[1.6,1.85,.55]]){
  const a=j*2*Math.PI/18
  const pos=new V(mid.x+r*d*Math.cos(a),floor+height,mid.z+r*d*Math.sin(a))
  const p=aimed(pos,new V(mid.x,box.min.y+aim*size.y,mid.z),d>=1.6?32:.5*fmt.sensor/Math.tan(24*rad))
  add(p,'edge')
 }
}
// A first and a second view can have high combined coverage yet fail to
// share a surface. Track connected groups on the *actual visible samples*.
// Keep a camera that connects groups even after all their cells are covered.
function connectedSets(pool,cells){
 const components=new Set(),indexes=new Uint32Array(cells.length)
 let token=0
 const live=a=>[...a.links].map(find).filter(Boolean)
 function find(root){
   while(root?.parent)root=root.parent
   return root
 }
 function attach(row){
   if(!row.hits.length)return
   const group={parent:null}
   for(const c of live(row)){
     c.parent=group
     components.delete(c)
   }
   components.add(group)
   token++
   for(const j of row.hits)indexes[j]=token
   for(const p of pool){
     if(p.used||p===row)continue
     const need=Math.ceil(Math.min(row.hits.length,p.hits.length)*.30)
     let shared=0
     for(const j of p.hits)if(indexes[j]===token&&++shared>=need){
       p.links.add(group)
       break
     }
   }
 }
 return {attach,groups:components,links:a=>new Set(live(a)).size}
}
// A view that was useful early can become redundant after both of its
// neighbours have been chosen. Check from the end back to the start, keeping
// coverage, actual parallax, usable high angles and overlaps intact.
function refineMesh(cells,pool,prior,chosen,scale,hasHigh){
 const observations=()=>{
   for(const c of cells){
     c.multi=false;c.dirs=[]
     for(const eye of c.eyes)observe(c,eye)
   }
   for(const p of prior)mark(cells,p)
 }
 function marginal(view){
   let first=0,second=0,weight=0
   for(const i of view.hits){
     const cell=cells[i]
     if(cell.multi)continue
     if(!cell.dirs.length){weight+=.25*cell.weight;first++;continue}
     const d=tmp.copy(cell.x).sub(view.eye).normalize()
     if(cell.dirs.some(prev=>prev.dot(d)<=cos20)){weight+=cell.weight;second++}
   }
   return {first,second,weight}
 }
 const marks=new Uint32Array(cells.length)
 let visit=0
 function linked(a,b){
   visit++
   for(const i of a.hits)marks[i]=visit
   const need=.3*Math.min(a.hits.length,b.hits.length)
   let n=0
   for(const i of b.hits)if(marks[i]===visit&&++n>=need)return true
   return false
 }
 for(let k=chosen.length-1;k>=0;k--){
   const old=chosen[k],rest=chosen.filter(x=>x!==old)
   observations()
   for(const row of rest)mark(cells,row)
   const gate=!hasHigh&&!rest.some(v=>v.high)
   const keep=prior.concat(rest).filter(v=>linked(v,old))
   let best=old,base=marginal(old),top=base.weight
   for(const a of pool){
     if(a.used||gate&&old.high&&!a.high||rest.some(b=>same(a,b,scale)))continue
     const gain=marginal(a)
     if(gain.first<base.first||gain.second<base.second||gain.weight<=top)continue
     if(keep.some(v=>!linked(v,a)))continue
     best=a;top=gain.weight
   }
   if(best!==old){
     old.used=false;best.used=true;chosen[k]=best
   }
 }
 observations()
 for(const a of chosen){a.delta={...marginal(a),join:a.delta?.join||0};mark(cells,a)}
}
export function evaluateLayout({cams,refs,prepared,nodes=[],ground=true,format=0,count=6,progress=()=>{}}){
 if(!Number.isSafeInteger(count)||count<=0)throw new RangeError("请输入正整数")
 const fmt=typeof format==='object'?format:outputOf({format})
 progress("surface")
 const inputs=sceneInputs(prepared,cams,refs,fmt,ground)
 const {mesh,cells,sources,pending,stats}=inputs
 const empty={poses:[],stats,detail:[]}
 if(!cells.length)return empty
 progress("candidate")
 const pool=[]
 const overlap=coverageFor(sources.map(s=>s.ref),fmt)
 const scale=mesh?Math.max(.5,stageBounds(mesh).getSize(new V()).length()*.62):inputs.scale
 const all=cams.filter(c=>c.pose).map(c=>({p:c.pose,eye:world(c.pose),dir:forward(c.pose)}))
 const seen=new Set()
 const focus=mesh?null:commonFocus(sources)
 const centre=mesh?stageBounds(mesh).getCenter(new V()):focus
 // Keep whole-scene bearings available when the mesh explains only part of
 // the measured depth. Use the extent to assess framing, never as evidence
 // that the missing surface exists.
 const mismatch=mesh&&stats.points?1-stats.matched/stats.points:0
 const box=mesh?stageBounds(mesh):null
 const boundary=[]
 if(mismatch>0)for(const x of [box.min.x,box.max.x])for(const y of [box.min.y,box.max.y])for(const z of [box.min.z,box.max.z])boundary.push(new V(x,y,z))
 function azimuth(eye){
   return centre?Math.atan2(eye.x-centre.x,eye.z-centre.z):0
 }
 function add(p,kind){
  if(!Number.isFinite(p.x+p.y+p.z+p.pitch+p.yaw+p.lens)||!(p.depth>.05&&p.lens>0))return
  const eye=world(p),dir=forward(p),shape={p,dir,eye}
  const floor=mesh?groundUnderStage(nodes,ground,p.x,p.z)?.top:ground?0:null
  if(floor!=null&&eye.y-floor<.6-1e-5)return
  if(all.some(c=>same(c,shape,scale)))return
  const key=[...eye.toArray(),p.pitch,p.yaw,p.lens].map(v=>v.toFixed(3)).join('/')
  if(seen.has(key))return;seen.add(key)
  if((kind==='ref'||!mesh)&&!validSpace(sources,eye))return
  const framingScore=framing(p,fmt,focus)
  if(focus&&kind!=='centre'&&framingScore<.9&&eye.distanceTo(focus)>scale*.28)
    add(aimed(eye,focus,p.lens),'centre')
  if(mesh&&kind!=='original'){
    if(enclosed(mesh,eye))return
    if(firstHit(mesh,eye,dir,Math.max(.18,p.depth*.22)))return
    for(const ax of axes)if(firstHit(mesh,eye,ax,.23))return
  }
  const check=sources.length?overlap.measure(p).result:null,ov=check?.overlap??null
  if(sources.length&&!(ov>=.3))return
  // A projected sliver is not a useful bridge. Require actual known detail
  // and a connection to one photo. White geometry can support wider views.
  if(!mesh&&(!(ov>=.4)||!(check.detail>=1/3)||!(check.connections[0]?.overlap>=.24)))return
  const {hits,core,nearest}=visible(inputs,p)
  if(!hits.length||!core||nearest<.15)return
  const high=p.pitch<=-20&&hits.filter(i=>cells[i].x.y<=eye.y-2.2).length>=hits.length*.2
  const detail=check?.detail??1
  const fit=Math.min(1,core/Math.max(1,hits.length*.32))
  const link=check?.connections[0]?.overlap??1
  const view=sensor(p,fmt)
  const framed=boundary.length?boundary.filter(v=>project(view,v)).length/boundary.length:1
  const band=ov==null?1:Math.min(1,detail/.4)*Math.min(1,.5/ov)
  const assurance=1-mismatch*(.5*(1-framed)+.35*(1-band))
  const quality=mesh ? (.9+.1*fit)*assurance : (.45+.55*Math.min(1,detail/.57))*(.78+.22*fit)*(.64+.36*Math.min(1,link/.36))
  const supported=!mesh&&link>=.3&&ov>=.51
  pool.push({p,eye,dir,kind,ov,hits,core,high,supported,az:azimuth(eye),quality:quality*(.34+.66*framingScore)})
 }
 let pendingHigh=false
 const prior=[]
 for(const c of pending){
  const eye=world(c.pose),{hits}=visible(inputs,c.pose)
  if(hits.length)prior.push({hits,eye})
  if(c.pose.pitch<=-20&&hits.some(i=>eye.y-cells[i].x.y>=2.2))pendingHigh=true
 }
 if(mesh)meshCandidates(inputs,nodes,ground,add,fmt)
 for(const s of sources)referenceCandidates(s,add)
 if(sources.length)surroundingScene(inputs,add)
 if(!mesh){surfaceViews(inputs,add);bridgeCandidates(inputs,add);focusViews(inputs,add)}
 stats.pool=pool.length
 progress("rank")
 // Reuse the visibility results when checking another ordering. An
 // alternative never changes an existing pose or consumes an extra slot.
 function rank(candidates,startHigh=false){
  const pool=candidates.map(a=>({...a}))
  for(const c of cells){
    c.multi=false;c.dirs=[]
    for(const eye of c.eyes)observe(c,eye)
  }
  for(const p of prior){p.used=false;mark(cells,p)}
  const before=cells.filter(c=>c.multi).length
  const live=[...all],chosen=[]
  const network=mesh?connectedSets([...pool,...prior],cells):null
  if(network){
    for(const a of [...pool,...prior])a.links=new Set()
    for(const p of prior){
      p.used=true
      network.attach(p)
    }
  }
  const directions=[...sources.map(v=>azimuth(v.eye)),...pending.map(c=>azimuth(world(c.pose)))]
  // A high camera counts only when tilted down toward actual visible surfaces.
  let highNeeded=!sources.some(v=>v.p.pitch<=-20&&cells.some(c=>c.eyes.includes(v.eye)&&v.eye.y-c.x.y>=2.2))
  if(pendingHigh)highNeeded=false
  const initiallyHigh=!highNeeded
  for(let n=0;n<count;n++){
    let best,bestScore=0
    for(const a of pool){
      if(a.used||live.some(v=>same(a,v,scale)))continue
      if(startHigh&&n===0&&!a.high)continue
      let gain=0,first=0,second=0
      const {hits,eye}=a
      for(const j of hits){
        const cell=cells[j]
        if(cell.multi)continue
        if(!cell.dirs.length){gain+=.25*cell.weight;first++;continue}
        const d=tmp.copy(cell.x).sub(eye).normalize()
        if(cell.dirs.some(v=>v.dot(d)<=cos20)){gain+=cell.weight;second++}
      }

      const common=a.ov??.72
      const bridge=mesh ? .76+.24*Math.min(1,common/.5) : .52+.48*Math.min(1,common/.68)
      const factor=a.high ? (highNeeded?(mesh?1.48:1.22):.84) : 1
      // Vary the bearing of the new photographs as well as their distance.
      // Credit only real new views, never add a shot just to close a ring.
      let separate=1
      if(centre&&directions.length){
        let gap=Math.PI
        for(const angle of directions){
          const arc=Math.abs(a.az-angle)
          gap=Math.min(gap,arc,2*Math.PI-arc)
        }
        separate=(mesh ? .68 : .62)+Math.min(1,gap/(42*rad))*(mesh ? .32 : .38)
        if(mismatch)separate*=1+mismatch*Math.min(1,gap/(75*rad))
      }
      const supported=mesh||a.supported?1:.56
      // Similar angles on the same side can be useful at another height,
      // but not at the expense of a genuinely different bridge view.
      const echo=!mesh&&chosen.some(b=>b.dir.dot(a.dir)>Math.cos(22*rad)&&b.eye.distanceTo(a.eye)<.38*scale&&a.ov<.62)
      const links=network?.links(a)??0
      const connected=!network||!network.groups.size||links>0
      const join=Math.max(0,links-1)
      const score=(gain+.025*cells.length*join)*bridge*factor*a.quality*separate*supported*(echo ? .38 : 1)*(connected?1:.36)
      if(score>bestScore){
        best=a;bestScore=score
        best.delta={first,second,join}
      }
    }
    // Do not manufacture redundant cameras to hit a requested count.
    if(!best)break
    best.used=true;live.push(best);chosen.push(best);mark(cells,best)
    network?.attach(best)
    directions.push(best.az)
    if(best.high)highNeeded=false
  }
  // A partial blockout must not undo the contributions of the RGBD views.
  if(mesh&&!sources.length&&chosen.length>1)refineMesh(cells,pool,prior,chosen,scale,initiallyHigh)
  const summary={...stats,before,components:network?.groups.size??null,after:cells.filter(c=>c.multi).length}
  return {poses:chosen.map(c=>c.p),stats:summary,detail:chosen.map(c=>[c.kind,pct(c.ov),c.high,c.delta.first,c.delta.second,c.delta.join])}
 }
 const preferred=rank(pool)
 // Chisel's group checks use a 16:9 frustum. Other aspects use the actual
 // output frustum and the visibility graph above. Never score RGBD as a mesh.
 if(!mesh||sources.length||fmt.aspect!==16/9||!preferred.poses.length)return preferred
 function inspect(plan){
   const poses=[...pending.map(c=>c.pose),...plan.poses]
   const cameras=poses.map((p,i)=>({
     id:'plan-check-'+i,name:'Camera '+i,kind:'camera',
     position:[p.x,p.y,p.z],rotation:new Euler().setFromQuaternion(qOf(p),'XYZ').toArray().slice(0,3),
     scale:[1,1,1],hidden:false,locked:false,
     fov:2*Math.atan(fmt.sensor/(2*p.lens))/rad
   }))
   const flags=heroChecks([...nodes,...cameras],mesh).map(x=>x.kind)
   // The user chooses the number of additions. Never force the Hero quota.
   plan.stats.findings=flags.filter(k=>k!=='count')
   return plan.stats.findings
 }
 const issues=inspect(preferred)
 if(!issues.length||preferred.poses.length<2)return preferred
 const alternatives=[]
 if(issues.includes('elevated')&&pool.some(p=>p.high))alternatives.push(rank(pool,true))
 if(issues.some(k=>k==='split'||k==='arc'||k==='triangulated'))
   alternatives.push(rank(pool.filter(a=>a.kind!=='offset')))
 let result=preferred
 for(const alt of alternatives){
   if(!alt.poses.length||alt.stats.after<preferred.stats.after)continue
   const flags=inspect(alt)
   if(flags.length<result.stats.findings.length||
     flags.length===result.stats.findings.length&&alt.stats.after>result.stats.after)result=alt
 }
 return result
}
