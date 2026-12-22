// Immutable snapshot of the inputs used by automatic placement. Keep images,
// the renderer and the editable scene in the main window. Worker postMessage
// copies the typed arrays. Never transfer a live depth or geometry buffer.
import {Matrix4} from '@film/vendor/three.module.js'

export function snapshotForPlan({cams,refs,group,nodes,ground,format,count}) {
 const geometry=[],meshes=[],known=new Map()
 if(group){
   group.updateWorldMatrix(true,true)
   group.traverseVisible(o=>{
     if(!o.isMesh||o.userData.operand)return
     const g=o.geometry,pos=g?.attributes?.position
     if(!pos||pos.count<3)return
     if(!known.has(g)){
       let positions=pos.array
       if(pos.isInterleavedBufferAttribute||pos.normalized||pos.itemSize!==3){
         positions=new Float32Array(pos.count*3)
         for(let i=0;i<pos.count;i++)positions.set([pos.getX(i),pos.getY(i),pos.getZ(i)],3*i)
       }
       known.set(g,geometry.length)
       geometry.push({positions,index:g.index?.array,range:g.drawRange})
     }
     const add=matrix=>meshes.push({id:o.userData.id||o.uuid,geometry:known.get(g),matrix:matrix.toArray()})
     if(!o.isInstancedMesh)return add(o.matrixWorld)
     const matrix=new Matrix4()
     for(let i=0;i<o.count;i++){
       o.getMatrixAt(i,matrix)
       add(matrix.premultiply(o.matrixWorld))
     }
   })
 }
 return {geometry,meshes,ground,format,count,nodes:nodes||[],
   cams:cams.map(({id,pose,enabled,asset,projection})=>({id,pose,enabled,asset:!!asset,projection})),
   refs:refs.map(({no,pose,K,d})=>({no,pose,K,d}))}
}
