import * as T from '@film/vendor/three.module.js'
import * as N from './modelNative.js'

// Keep the path schema shared by the local editor and the .chisel adapter.
const interval=a=>({min:-a,max:a})
const symmetric=(x,y,z,space)=>({bounds:interval(0),by:'random',perAxis:true,space,x:interval(x),y:interval(y),z:interval(z)})
export function placementSpec(s){
 const r={mode:s.mode||'count',circuit:s.area?'inside':'both',follow:s.follow===false?'none':s.full?'full':'upright',seed:s.seed??42}
 if(r.mode==='spacing')r.spacing=s.spacing
 else r.count=s.count
 if(s.range)r.range=s.range
 if(s.clump)r.clump=s.clump
 if(s.rotate)r.rotate=s.rotate
 else if(s.spin)r.rotate=symmetric(0,s.spin,0,'local')
 if(s.offset)r.offset=s.offset
 else if(s.spread)r.offset=symmetric(s.spread,0,s.spread,'global')
 if(s.scale)r.scale=s.scale
 else if(s.variance)r.scale={bounds:{min:1-s.variance,max:1+s.variance},by:'random'}
 if(s.ground&&s.surface!=='off')r.ground=s.ground
 if(s.reach)r.reach='ground'
 if(s.skin)r.skin=s.skin
 if(s.hang)r.hang=true
 return r
}
export function scatterFromPath(path,curve){
 const r={curve,area:path.circuit==='inside',seed:path.seed??1,count:path.count??2,spacing:path.spacing??1,mode:path.mode||'count',
   spread:0,lift:0,spin:0,variance:0,follow:path.follow!=='none',full:path.follow==='full',range:path.range,clump:path.clump,
   surface:path.ground||path.reach?'scene':'off',ground:path.ground,reach:path.reach==='ground',skin:path.skin,hang:path.hang}
 for(const k of ['rotate','offset','scale'])if(path[k])r[k]=path[k]
 r.spin=path.rotate?.y?.max||0
 r.spread=path.offset?.x?.max||0
 r.variance=Math.max(0,(path.scale?.bounds?.max||1)-1)
 return r
}
const up=new T.Vector3(0,1,0)
const down=new T.Vector3(0,-1,0)
function localBounds(o){
 const b=new T.Box3(),toLocal=o.matrixWorld.clone().invert()
 o.traverseVisible(m=>{
  if(!m.isMesh)return
  if(!m.geometry.boundingBox)m.geometry.computeBoundingBox()
  b.union(m.geometry.boundingBox.clone().applyMatrix4(toLocal.clone().multiply(m.matrixWorld)))
 })
 return b
}
// A surface is sampled once per placement on the actual triangulated meshes.
// Ignore other scatters and the guide, so results never depend on tree order.
function surfaceProbe(ns,n,ctx){
 const s=n.scatter,ground=s.ground||{}
 const floor=ctx.ground!==false&&(s.surface==='scene'||s.surface==='floor')
 const meshes=[],box=new T.Box3(),ray=new T.Raycaster(),hits=[]
 if(s.surface!=='floor')ctx.root.traverseVisible(m=>{
  if(!m.isMesh)return
  let match=!s.surfaceId
  for(let node=m;node;node=node.parent){
    const id=node.userData.id
    if(id===n.id||id===s.curve||ctx.source.get(id)?.scatter)return
    if(id===s.surfaceId)match=true
  }
  if(!match)return
  if(!m.geometry.boundingBox)m.geometry.computeBoundingBox()
  box.union(m.geometry.boundingBox.clone().applyMatrix4(m.matrixWorld))
  meshes.push(m)
 })
 const top=Math.max(0,box.max.y)+1,normalMatrix=new T.Matrix3()
 const env=(ground.gather||ground.shelter)?N.terrainProbe({id:n.id,kind:'group',position:[0,0,0],rotation:[0,0,0],scale:[1,1,1]},ns,ground):null
 return p=>{
  hits.length=0
  if(meshes.length){
    ray.set(new T.Vector3(p.x,top,p.z),down)
    ray.intersectObjects(meshes,false,hits)
  }
  const hit=hits[0]
  if(!hit&&!floor)return null
  const y=hit&&(!floor||hit.point.y>0)?hit.point.y:0
  const normal=up.clone()
  if(hit&&(!floor||hit.point.y>0)){
   normal.copy(hit.face.normal).applyMatrix3(normalMatrix.getNormalMatrix(hit.object.matrixWorld)).normalize()
   if(normal.y<0)normal.negate()
  }
  const slope=T.MathUtils.radToDeg(Math.acos(Math.min(1,normal.y)))
  const extra=env?.(p)
  return {normal,aspectX:normal.x,aspectZ:normal.z,slope,height:y,rise:1,hollow:extra?.hollow??0,shelter:extra?.shelter??.5}
 }
}
function flattenGuide(ns,guide,world){
 // World coordinates make the spacing and falloff fields stay in metres under a scaled parent.
 const copy={...guide,position:[0,0,0],rotation:[0,0,0],scale:[1,1,1],parentId:undefined,grounded:false}
 const points=ns.filter(n=>n.parentId===guide.id&&n.kind==='curvePoint').map(n=>({...n,position:new T.Vector3(...n.position).applyMatrix4(world).toArray()}))
 return [copy,...points]
}
export function scatterFrames(ns,n,guide,base,guideWorld,ctx){
 const s=n.scatter,local=base.clone().invert()
 const [source,...points]=flattenGuide(ns,guide,guideWorld)
 if(points.length<2)return []
 if(s.area){
   if(!guide.closed||points.length<3)throw Error('区域散布需要至少三个点组成的闭合轮廓')
   const vectors=points.map(q=>new T.Vector2(q.position[0],q.position[2]))
   if(Math.abs(T.ShapeUtils.area(vectors))<1e-9)throw Error('区域在 XZ 平面没有有效面积')
 }
 const path=placementSpec(s),ground=path.ground||{},stick=!!ctx&&s.surface&&s.surface!=='off'
 // The native sampler handles spacing, clumps, range and rolls. Projection below
 // can also see imported meshes, roofs, and groups outside the terrain sampler.
 delete path.ground;delete path.reach
 const mock={...n,parentId:source.id,position:[0,0,0],repeat:{path}}
 const probe=stick?surfaceProbe(ns,n,ctx):null
 const bounds=stick?localBounds(ctx.objects.get(n.id)):null
 const foot=bounds&&!bounds.isEmpty()?bounds.min.y:0
 const origin=new T.Vector3(),rotation=new T.Quaternion(),scale=new T.Vector3()
 base.decompose(origin,rotation,scale)
 const result=[],passes=stick&&s.area&&path.mode!=='spacing'?N.groundRetries:1
 let counter=0
 for(let attempt=0;attempt<passes;attempt++){
  const sampled=N.rawPlacement(mock,[source,...points,mock],attempt?'retry'+attempt:'')
  if(!sampled?.frames?.length)break
  for(const fm of sampled.frames){
    const pos=new T.Vector3(),q=new T.Quaternion(),factors=new T.Vector3()
    fm.decompose(pos,q,factors)
    q.multiply(rotation)
    factors.multiply(scale)
    if(probe){
     const surface=probe(pos),i=counter++
     if(!surface)continue
     const match=N.groundFilter(ground,surface,i,path.seed)
     if(!match)continue
     factors.multiplyScalar(match.scale)
     if(s.reach){
       const distance=pos.y-surface.height
       const extent=-foot*factors.y*new T.Vector3(0,1,0).applyQuaternion(q).y
       if(extent>1e-7&&distance>extent)factors.y*=distance/extent
     }else{
       pos.y=surface.height-match.drop
       q.premultiply(new T.Quaternion().setFromUnitVectors(up,match.up))
       pos.addScaledVector(new T.Vector3(0,1,0).applyQuaternion(q),-foot*factors.y)
     }
    }
    pos.y+=s.lift||0
    result.push(local.clone().multiply(new T.Matrix4().compose(pos,q,factors)))
    if(path.mode==='count'&&result.length>=path.count)return result
  }
 }
 return result
}
