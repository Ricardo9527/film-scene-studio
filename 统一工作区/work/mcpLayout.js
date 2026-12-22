// A positive gap between projections of *all* vertices separates the two
// convex hulls, including their interiors. A surface gap alone cannot do this.
import {Vector3} from '@film/vendor/three.module.js'

// Keep Chisel's 2 cm contact band unresolved. Test candidate axes from the
// transformed boxes but use the built Studio geometry for every projection.
const tolerance=.02
function geometry(object){
 if(!object||object.userData.operand)return
 const meshes=[]
 let unsupported=false
 object.traverse(child=>{
  if(!child.isMesh)return
  const position=child.geometry?.getAttribute('position')
  if(!position||position.count<3||child.isInstancedMesh||child.isBatchedMesh||child.isSkinnedMesh)unsupported=true
  else meshes.push([child,position.count])
 })
 if(unsupported||!meshes.length)return
 // Include all pieces (even hidden ones), as in the full layout's Box3.
 const points=new Float64Array(3*meshes.reduce((sum,[,count])=>sum+count,0))
 const p=new Vector3(),u=new Vector3(),v=new Vector3(),face=new Vector3()
 let index=0,scale=1
 for(const [mesh,count] of meshes){
  const base=index
  for(let i=0;i<count;i++){
   mesh.getVertexPosition(i,p).applyMatrix4(mesh.matrixWorld)
   p.toArray(points,index)
   index+=3
   scale=Math.max(scale,Math.abs(p.x),Math.abs(p.y),Math.abs(p.z))
  }
  // A GLB can bake all rotation into the vertices. The largest triangle
  // gives an additional candidate face normal in linear time.
  const indices=mesh.geometry.index
  const offset=i=>base+3*(indices?indices.getX(i):i)
  const vertexCount=indices?.count??count
  if(vertexCount<3||vertexCount%3)return
  for(let i=0;i<vertexCount;i+=3){
   p.fromArray(points,offset(i))
   u.fromArray(points,offset(i+1)).sub(p)
   v.fromArray(points,offset(i+2)).sub(p)
   u.cross(v)
   if(!Number.isFinite(u.lengthSq()))return
   if(u.lengthSq()>face.lengthSq())face.copy(u)
  }
 }
 if(!Number.isFinite(scale))return
 const edges=[0,1,2].map(i=>new Vector3().setFromMatrixColumn(object.matrixWorld,i).normalize())
 const normals=edges.map((v,i)=>new Vector3().crossVectors(v,edges[(i+1)%3]))
 normals.push(face)
 return {points,edges,normals,scale,origin:new Vector3().setFromMatrixPosition(object.matrixWorld)}
}

function interval(points,{x,y,z}){
 let min=Infinity,max=-Infinity
 for(let i=0;i<points.length;i+=3){
  const d=points[i]*x+points[i+1]*y+points[i+2]*z
  min=Math.min(min,d)
  max=Math.max(max,d)
 }
 return [min,max]
}

function separate(a,b){
 if(!a||!b)return
 const axes=[...a.normals,...b.normals,new Vector3().subVectors(b.origin,a.origin)]
 for(const u of a.edges)for(const v of b.edges)axes.push(new Vector3().crossVectors(u,v))
 // Account for Float32 mesh positions and double-precision projections.
 const margin=2**-23+64*Number.EPSILON*Math.max(a.scale,b.scale)
 for(const candidate of axes){
  if(!(candidate.lengthSq()>0))continue
  const axis=candidate.clone().normalize()
  const first=interval(a.points,axis),second=interval(b.points,axis)
  const gap=Math.max(second[0]-first[1],first[0]-second[1])
  if(Number.isFinite(gap)&&gap>tolerance+margin)return {
   method:'mesh_separating_axis',axis:axis.toArray(),projectionMeters:first,withinProjectionMeters:second,
   gapLowerBoundMeters:gap,toleranceMeters:tolerance
  }
 }
}

// Lazily materialize only the objects flagged by the broad phase. Scope the
// cache to one detached build so neither edits nor another review reuse it.
export function layoutSeparation(objects){
 const cache=new Map()
 function read(id){
  if(!cache.has(id))cache.set(id,geometry(objects.get(id)))
  return cache.get(id)
 }
 return (id,withinID)=>id!==withinID&&separate(read(id),read(withinID))
}
