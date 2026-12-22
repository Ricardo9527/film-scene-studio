// The RGB inset already owns a copy of the last image on its 2D canvas.
// Only the cloud pass without editor overlays can reuse that copy.
const painted=new WeakMap()
export function clearCloudPip(stage){painted.delete(stage)}

export function drawCloudPip(stage,refs,paint){
 const {gl,canvas,pip,mini:{camera},api:{S,U:{cloud}}}=stage
 const key=[gl,canvas,canvas.width,canvas.height,pip,pip.width,pip.height,
   S,S.movie,S.last,cloud.points,cloud.cap,cloud.cull,cloud.confidence,
   ...camera.matrixWorld.elements,...camera.projectionMatrix.elements]
 // frameFor replaces a frame when its placement, scale or source changes.
 // A frame can acquire its points later, without changing its own identity.
 for(const f of refs){
   const pts=f.pts,u=pts?.material.uniforms
   key.push(f,pts,pts?.parent)
   if(u)for(const name of ['photo','mask','zmap']){
     const texture=u[name]?.value
     key.push(texture,texture?.version)
   }
 }
 const last=painted.get(stage)
 if(last?.length===key.length&&key.every((v,i)=>Object.is(v,last[i])))return false
 // A failed draw may already have cleared or partially overwritten the inset.
 clearCloudPip(stage)
 paint()
 painted.set(stage,key)
 return true
}
