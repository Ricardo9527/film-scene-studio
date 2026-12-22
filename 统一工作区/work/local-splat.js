import {SpzWriter} from '@film/vendor/spark/spark.module.js'
import {Vector3,Matrix4,Quaternion} from '@film/vendor/three.module.js'
import {matrix,qOf} from './core.js'
import {base64} from './resources.js'

// One oriented Gaussian for every valid source pixel. Use the source ray footprint,
// not an uncalibrated cloud, and retain the physical space of all reference cameras.
export async function localSpz(frameSet,region,progress){
 let count=0
 for(const f of frameSet)for(const z of f.d)if(z>0)count++
 if(!count)throw Error('有效深度为空')
 const out=new SpzWriter({numSplats:count,shDegree:0,flagAntiAlias:true})
 const work=document.createElement('canvas'),c=work.getContext('2d',{willReadFrequently:true})
 let n=0,probe=new Vector3(),local=new Vector3()
 const inv=region?new Matrix4().compose(new Vector3(...region.frame.position),new Quaternion(...region.frame.quaternion),new Vector3(...region.halfExtents)).invert():null
 for(const f of frameSet){
  const k=f.K,m=matrix(f.pose),q=qOf(f.pose)
  work.width=k.width;work.height=k.height
  c.drawImage(f.images.rgb,0,0,k.width,k.height)
  const p=c.getImageData(0,0,k.width,k.height).data
  for(let y=0,i=0;y<k.height;y++){
   for(let x=0;x<k.width;x++,i++){
    const d=f.d[i];if(!(d>0))continue
    probe.set((x+.5-k.cx)*d/k.fx,(k.cy-y-.5)*d/k.fy,-d).applyMatrix4(m)
    out.setCenter(n,probe.x,probe.y,probe.z)
    out.setRgb(n,p[i*4]/255,p[i*4+1]/255,p[i*4+2]/255)
    const t=inv&&local.copy(probe).applyMatrix4(inv),inside=!t||Math.max(Math.abs(t.x),Math.abs(t.y),Math.abs(t.z))<=1
    const footprint=inside?.64:.85
    out.setScale(n,d/k.fx*footprint,d/k.fy*footprint,d/k.fy*.18)
    out.setQuat(n,q.x,q.y,q.z,q.w)
    out.setAlpha(n,inside?.84:.55);n++
   }
   if((y&63)===0){progress(n/count);await (globalThis.scheduler?.yield?.()||new Promise(r=>setTimeout(r,0)))}
  }
 }
 if(out.clippedCount)throw Error('当前场景超出 SPZ 编码范围，请调整场景尺度')
 return {spz:base64(await out.finalize()),count}
}
