// One draw per source. Keep pixel order inside a conservative rectangle.
// External views index a surface attribute, so only skip whole rows there.
const f32=Math.fround,abs=Math.abs

// Depth is along the optical axis before placement scale. Rows and groups of
// rows need just two floats each. Optionally fill the original surface mask
// during this pass, including its zero first and last rows.
export function buildCloudBounds(raw,k,surface){
 const count=raw.length,w=k.width,h=k.height
 if(!Number.isSafeInteger(w)||!Number.isSafeInteger(h)||w<=0||h<=0||w*h!==count)return {count,w,h,far:0}
 const group=Math.ceil(Math.sqrt(h)),groups=Math.ceil(h/group),root=h+groups
 const low=new Float32Array(root+1).fill(Infinity),high=new Float32Array(root+1)
 const fx=f32(k.fx),fy=f32(k.fy),cx=f32(k.cx),cy=f32(k.cy)
 let positive=0,valid=fx>0&&fy>0&&Number.isFinite(fx+fy+cx+cy)
 for(let y=0,i=0;y<h;y++){
   let near=Infinity,far=0
   const fill=surface&&y>0&&y<h-1
   for(const end=i+w;i<end;i++){
     const d=raw[i]
     if(fill){
       const t=.009*d
       surface[i]=+(Math.min(abs(raw[i-1]-d),abs(raw[i+1]-d))<t&&Math.min(abs(raw[i-w]-d),abs(raw[i+w]-d))<t)
     }
     if(!Number.isFinite(d))valid=false
     else if(d>0){
       positive++
       if(d<near)near=d
       if(d>far)far=d
     }
   }
   const g=h+Math.floor(y/group)
   low[y]=near;high[y]=far
   if(near<low[g])low[g]=near
   if(far>high[g])high[g]=far
   if(near<low[root])low[root]=near
   if(far>high[root])high[root]=far
 }
 if(surface){surface.fill(0,0,w);surface.fill(0,count-w)}
 return {count,valid,positive,w,h,group,root,low,high,far:high[root],fx,fy,
   left:(.5-cx)/fx,right:(w-.5-cx)/fx,top:(cy-.5)/fy}
}

// Match the two separate WebGL uniforms. Combining view and projection
// first can lose precision with large world translations. No per-draw arrays.
const eye=new Float32Array(16),projection=new Float32Array(16),planes=new Float64Array(21)
const xPlane=new Float64Array(14)
function prepare(bounds,model,camera,scale,pointScale,width,height,rect){
 const m=model?.elements,v=camera?.matrixWorldInverse?.elements,p=camera?.projectionMatrix?.elements
 if(m?.length!==16||v?.length!==16||p?.length!==16||!(width>0&&height>0&&scale>0&&pointScale>=0))return false
 projection.set(p)
 const ortho=!!camera.isOrthographicCamera
 if(projection[3]!==0||projection[7]!==0||projection[11]!== (ortho?0:-1)||projection[15]!== (ortho?1:0))return false
 for(let i=0;i<16;i+=4){
   for(let j=0;j<4;j++)eye[i+j]=v[j]*m[i]+v[j+4]*m[i+1]+v[j+8]*m[i+2]+v[j+12]*m[i+3]
 }
 if(eye[3]!==0||eye[7]!==0||eye[11]!==0||eye[15]!==1)return false
 const {left,right,top,fy,h,far}=bounds
 const focalProduct=abs(f32(pointScale)*f32(height*p[5]*.5)),radius=focalProduct/fy
 // A finite JavaScript product can still overflow the shader's float.
 if(!(Math.max(far*scale,focalProduct,focalProduct*far*scale)<3e38))return false
 const maxX=Math.max(abs(left),abs(right)),maxY=Math.max(abs(top),abs(top-(h-1)/fy))
 const dx=abs(eye[0])*maxX+abs(eye[4])*maxY+abs(eye[8])
 const dy=abs(eye[1])*maxX+abs(eye[5])*maxY+abs(eye[9])
 const dz=abs(eye[2])*maxX+abs(eye[6])*maxY+abs(eye[10])
 // Bound roundoff by absolute term magnitudes before cancellation. In
 // particular, a nearly cancelled far plane must still include both z terms.
 const eps=2**-16
 if(!Number.isFinite(width+height+radius+scale+dx+dy+dz+far)||
    !(Math.max(dx,dy,dz,maxX,maxY)*far*scale<3e38))return false
 for(let i=0;i<7;i++){
   const row=i>>1,sign=i&1?-1:1,front=i===6
   // A point can overlap an edge even when its centre is outside. In
   // perspective its 1/z size cancels clip.w. In ortho both divisors are 1.
   // size <= scaled depth, including cap. Allow the minimum sprite and rounding.
   const pixel=row===0?1/width:row===1?1/height:0
   const grow=1+3*pixel,extra=radius*pixel
   const x=front?0:sign*projection[row],y=front?0:sign*projection[row+4]
   const z=front?-1:sign*projection[row+8]+grow*projection[11]
   const w=front?-.05:sign*projection[row+12]+grow*projection[15]
   const az=front?1:abs(projection[row+8])+grow*abs(projection[11])
   const aw=front?.05:abs(projection[row+12])+grow*abs(projection[15])
   const slope=abs(x)*dx+abs(y)*dy+az*dz+extra
   const offset=abs(x*eye[12])+abs(y*eye[13])+az*abs(eye[14])+aw
   if(!(slope*far*scale+offset<3e38))return false
   const a=x*eye[0]+y*eye[1]+z*eye[2],b=x*eye[4]+y*eye[5]+z*eye[6]
   const c=x*eye[8]+y*eye[9]+z*eye[10],d=x*eye[12]+y*eye[13]+z*eye[14]+w
   // Maximise the half-space distance over every possible source x. The
   // remaining affine function in y is multiplied by a positive raw depth.
   planes[i*3]=(Math.max(a*left,a*right)+b*top-c+extra+eps*slope)*scale
   planes[i*3+1]=-b/fy*scale
   planes[i*3+2]=d+eps*(1+offset)
   if(rect){
     xPlane[2*i]=a/bounds.fx*scale
     xPlane[2*i+1]=(a*left+b*top-c+extra+eps*slope)*scale
   }
 }
 return true
}

function intersects(bounds,index,first,last){
 const hi=bounds.high[index]
 if(!hi)return false
 const lo=bounds.low[index]
 for(let i=0;i<planes.length;i+=3){
   const slope=planes[i]+planes[i+1]*(planes[i+1]>0?last:first)
   if(slope*(slope>0?hi:lo)+planes[i+2]<0)return false
 }
 return true
}

// First and last potentially visible rows suffice. Skip entire groups when
// possible and refine just the boundary groups, never increasing draw calls.
function edge(bounds,forward){
 const {h,group,root}=bounds,step=forward?1:-1
 for(let i=forward?h:root-1;i>=h&&i<root;i+=step){
   const first=(i-h)*group,last=Math.min(first+group,h)-1
   if(!intersects(bounds,i,first,last))continue
   for(let row=forward?first:last;row>=first&&row<=last;row+=step)
     if(intersects(bounds,row,row,row))return row
 }
 return -1
}

// Camera matrices must be current. model is the displayed source transform,
// including any placement preview. Invalid inputs fail open to the full draw.
function select(bounds,model,camera,scale,pointScale,width,height,out,rect){
 if(rect)rect.set(0,0,bounds.w||1)
 out.start=0;out.count=bounds.count
 if(!bounds.valid||!prepare(bounds,model,camera,f32(scale),pointScale,width,height,rect))return out
 const first=intersects(bounds,bounds.root,0,bounds.h-1)?edge(bounds,true):-1
 if(first<0){out.count=0;return out}
 const last=edge(bounds,false)
 if(!rect){
   out.start=first*bounds.w
   out.count=(last-first+1)*bounds.w
   return out
 }
 // For positive raw depth D, divide each half-space by D. Its maximum
 // at a source column is A*x + B*y + C + offset/D. Choose the favourable
 // row and depth independently. This admits extra pixels but never drops
 // one that can contribute. No column index or depth rescan is required.
 let left=0,right=bounds.w-1
 const near=bounds.low[bounds.root],far=bounds.far
 for(let i=0;i<7;i++){
   const A=xPlane[i*2],B=planes[i*3+1],offset=planes[i*3+2]
   if(!A)continue
   const limit=-(xPlane[i*2+1]+B*(B>0?last:first)+offset/(offset>0?near:far))/A
   if(!Number.isFinite(limit))continue
   // Round outwards to retain a pixel at both floating-point boundaries.
   if(A>0)left=Math.max(left,Math.floor(limit))
   else right=Math.min(right,Math.ceil(limit))
 }
 if(right<left){out.count=0;return out}
 const stride=right-left+1
 rect.set(left,first,stride)
 out.count=(last-first+1)*stride
 return out
}

export function cloudDrawRange(bounds,model,camera,scale,pointScale,width,height,out={}){
 return select(bounds,model,camera,scale,pointScale,width,height,out,null)
}

// Internal views read raw depth from zmap by source pixel. The original
// surface attribute remains indexed by source ID on the external row path.
export function cloudDrawRect(bounds,model,camera,scale,pointScale,width,height,out,rect){
 return select(bounds,model,camera,scale,pointScale,width,height,out,rect)
}
