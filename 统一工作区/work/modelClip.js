// Clip the seed in its own coordinate space before generating copies.
// No hidden clipping planes are required in the viewport or exported GLB.
import {Matrix4,Vector3,Plane,BufferGeometry,Float32BufferAttribute} from '@film/vendor/three.module.js'
const axisVector=i=>new Vector3().setComponent(i,1)
function cut(tri,plane){
 const out=[]
 let a=tri.at(-1),da=plane.distanceToPoint(a.p)
 for(const b of tri){
   const db=plane.distanceToPoint(b.p)
   if((da<0)!==(db<0)){
    const t=da/(da-db)
    out.push({p:a.p.clone().lerp(b.p,t),n:a.n.clone().lerp(b.n,t).normalize()})
   }
   if(db>=0)out.push(b)
   a=b;da=db
 }
 return out
}
export function cropCopies(g,settings,local){
 const {mirrorClip,radialClip,axis,count,origin=[0,0,0]}=settings||{}
 if(!mirrorClip&&!radialClip)return g
 if(!g.boundingBox)g.computeBoundingBox()
 const center=g.boundingBox.getCenter(new Vector3()).applyMatrix4(local).sub(new Vector3(...origin))
 const inverse=local.clone().invert(),planes=[]
 const add=n=>planes.push(new Plane().setFromNormalAndCoplanarPoint(n,new Vector3(...origin)).applyMatrix4(inverse))
 if(mirrorClip)for(const i of settings.mirror){
   const dir=axisVector(i)
   if(dir.dot(center)<0)dir.negate()
   add(dir)
 }
 if(radialClip&&axis!=null&&count>=2){
   const u=axisVector(axis)
   const r=center.clone().projectOnPlane(u)
   if(r.lengthSq()<1e-11)r.copy(axisVector((axis+1)%3))
   r.normalize()
   const seg=(settings.degrees||360)*Math.PI/180/(count-(settings.degrees===360?0:1))
   for(const sign of [-1,1]){
     const inward=Math.max(0,Math.PI/2-seg/2)
     add(r.clone().applyAxisAngle(u,sign*inward))
   }
 }
 if(!planes.length)return g
 let positions=[],normals=[]
 const a=g.attributes.position,b=g.attributes.normal,idx=g.index
 for(let i=0;i<(idx?.count??a.count);i+=3){
   let polygon=[]
   for(let j=0;j<3;j++){
     const k=idx?idx.getX(i+j):i+j
     polygon.push({p:new Vector3().fromBufferAttribute(a,k),n:new Vector3().fromBufferAttribute(b,k)})
   }
   for(const plane of planes){polygon=cut(polygon,plane);if(polygon.length<3)break}
   for(let j=2;j<polygon.length;j++)for(const p of [polygon[0],polygon[j-1],polygon[j]]){
     positions.push(p.p.x,p.p.y,p.p.z);normals.push(p.n.x,p.n.y,p.n.z)
   }
 }
 if(!positions.length)throw Error('当前裁剪面没有保留几何，请移动对称原点。')
 const result=new BufferGeometry()
 result.setAttribute('position',new Float32BufferAttribute(positions,3))
 result.setAttribute('normal',new Float32BufferAttribute(normals,3))
 result.computeBoundingBox();result.computeBoundingSphere();g.dispose()
 return result
}
