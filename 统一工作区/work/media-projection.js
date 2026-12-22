import {matrix,clamp} from './core.js'

// Camera axes follow Film Scene RUB. Depth is forward Z in metres and storage is top-left.
export function calibrated(frame) {
  const k=frame?.K,p=frame?.pose
  return !!(k&&p&&frame.d?.length===k.width*k.height&&k.width>0&&k.height>0&&k.fx>0&&k.fy>0&&
    [k.cx,k.cy,k.fx,k.fy,p.x,p.y,p.z,p.yaw,p.pitch,p.roll].every(Number.isFinite))
}
export function sameCenter(a,b){
 return Math.hypot(a.x-b.x,a.y-b.y,a.z-b.z)<1e-6
}
export function rectMask(w,h,rects){
 const mask=new Uint8Array(w*h)
 for(const [l,t,r,b] of rects){
   const x0=clamp(Math.floor(l*w),0,w),x1=clamp(Math.ceil(r*w),0,w)
   const y0=clamp(Math.floor(t*h),0,h),y1=clamp(Math.ceil(b*h),0,h)
   for(let y=y0;y<y1;y++)mask.fill(255,y*w+x0,y*w+x1)
 }
 return mask
}
function projectInto(origin,other){
 const a=origin.K,k=other.K
 const m=matrix(other.pose).invert().multiply(matrix(origin.pose)).elements
 const X=new Float64Array(a.width),Y=new Float64Array(a.height)
 for(let i=0;i<X.length;i++)X[i]=(i+.5-a.cx)/a.fx
 for(let i=0;i<Y.length;i++)Y[i]=(a.cy-i-.5)/a.fy
 const q={index:-1,depth:0}
 return (ix,iy,z)=>{
   const x=X[ix]*z,y=Y[iy]*z
   const d=-m[2]*x-m[6]*y+m[10]*z-m[14]
   if(d<=0)return null
   const u=Math.floor((m[0]*x+m[4]*y-m[8]*z+m[12])*k.fx/d+k.cx)
   const v=Math.floor(k.cy-(m[1]*x+m[5]*y-m[9]*z+m[13])*k.fy/d)
   if(u<0||v<0||u>=k.width||v>=k.height)return null
   q.index=v*k.width+u;q.depth=d;return q
 }
}
const depthValid=z=>Number.isFinite(z)&&z>0
// A missing surface does not authorize painting through a foreground occluder.
// Project both ways so magnification does not turn a solid patch into a dotted mask.
export function projectMask(origin,other,mask,{relative=.035,absolute=.06}={}){
 if(!calibrated(origin)||!calibrated(other)||mask.length!==origin.d.length)
   throw Error('跨机位投影需要匹配的深度、标定和选区。')
 const result=new Uint8Array(other.d.length),a=origin.K,b=other.K,one=projectInto(origin,other)
 let picked=0,missing=0,outside=0,occluded=0,uncertain=0,pixels=0
 const accept=(z,d)=>Math.abs(z-d)<=Math.max(absolute,relative*Math.min(z,d))
 for(let i=0;i<mask.length;i++){
   if(!mask[i])continue
   picked++
   const z=origin.d[i]
   if(!depthValid(z)){missing++;continue}
   const q=one(i%a.width,Math.floor(i/a.width),z)
   if(!q){outside++;continue}
   const dep=other.d[q.index]
   if(!depthValid(dep)){uncertain++;continue}
   if(!accept(dep,q.depth)){if(dep<q.depth)occluded++;else uncertain++;continue}
   if(!result[q.index]){result[q.index]=255;pixels++}
 }
 if(picked-missing-outside>0){
   const two=projectInto(other,origin)
   for(let i=0;i<result.length;i++){
    if(result[i])continue
    const z=other.d[i]
    if(!depthValid(z))continue
    const q=two(i%b.width,Math.floor(i/b.width),z)
    if(q&&mask[q.index]&&depthValid(origin.d[q.index])&&accept(origin.d[q.index],q.depth)){
     result[i]=255;pixels++
    }
   }
 }
 return {mask:result,w:b.width,h:b.height,pixels,picked,missing,outside,occluded,uncertain}
}
// A separable sliding window expands/erodes the editable area in image pixels.
export function grow(mask,w,h,amount){
 const radius=Math.abs(Math.round(amount))
 if(!radius)return mask.slice()
 const inv=amount<0,fill=x=>inv?+!x:+!!x
 function pass(src,W,H,step,stride){
   const dst=new Uint8Array(src.length)
   for(let y=0;y<H;y++){
     const at=y*stride
     let sum=0
     for(let x=0;x<Math.min(radius,W);x++)sum+=fill(src[at+x*step])
     for(let x=0;x<W;x++){
       if(x+radius<W)sum+=fill(src[at+(x+radius)*step])
       dst[at+x*step]=(inv?(!sum&&x>=radius&&x+radius<W):sum)?255:0
       if(x>=radius)sum-=fill(src[at+(x-radius)*step])
     }
   }
   return dst
 }
 return pass(pass(mask,w,h,1,w),h,w,w,1)
}
export function line(mask,w,h,x0,y0,x1,y1,radius,paint){
 const value=paint?255:0
 const stepCount=Math.max(1,Math.ceil(Math.hypot(x1-x0,y1-y0)/Math.max(1,radius*.3)))
 for(let s=0;s<=stepCount;s++){
   const x=x0+(x1-x0)*s/stepCount,y=y0+(y1-y0)*s/stepCount
   const lo=Math.max(0,Math.ceil(y-radius)),hi=Math.min(h-1,Math.floor(y+radius))
   for(let yy=lo;yy<=hi;yy++){
     const r=Math.sqrt(Math.max(0,radius**2-(y-yy)**2))
     const l=clamp(Math.ceil(x-r),0,w),q=clamp(Math.floor(x+r)+1,0,w)
     mask.fill(value,yy*w+l,yy*w+q)
   }
 }
}
export function paintMask(canvas,mask,style='overlay'){
 const ctx=canvas.getContext('2d'),buf=ctx.createImageData(canvas.width,canvas.height)
 for(let i=0,j=0;i<mask.length;i++,j+=4){
  if(style==='keep'||style==='edit'){
    const v=style==='keep'?255-mask[i]:mask[i]
    buf.data[j]=buf.data[j+1]=buf.data[j+2]=v;buf.data[j+3]=255
  }else{
    buf.data[j]=255;buf.data[j+1]=174;buf.data[j+2]=51
    buf.data[j+3]=Math.round(mask[i]*.45)
  }
 }
 ctx.putImageData(buf,0,0)
}
export function countMask(mask){
 let n=0;for(let i=0;i<mask.length;i++)if(mask[i])n++;return n
}
export function maskedDepth(depth,mask){
 if(!depth||mask.length!==depth.length)throw Error('选区与深度尺寸不一致。')
 const d=depth.slice();for(let i=0;i<mask.length;i++)if(mask[i])d[i]=0;return d
}
