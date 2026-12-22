// Runs in the local, embedded worker. No texture, WebGL or remote dependency.
import {BufferAttribute,BufferGeometry,Mesh,MeshBasicMaterial,Group} from '@film/vendor/three.module.js'
import {sampleDepth,referenceView} from '@film/coverage.js'
import {matrix} from './core.js'
import {evaluateLayout} from './cameraPlan.js'

export function solve({geometry,meshes,refs,...settings},progress=()=>{}){
 const group=new Group(),material=new MeshBasicMaterial()
 const buffer=geometry.map(({positions,index,range})=>{
   const g=new BufferGeometry()
   g.setAttribute('position',new BufferAttribute(positions,3))
   if(index)g.setIndex(new BufferAttribute(index,1))
   if(range)g.setDrawRange(range.start,range.count)
   return g
 })
 for(const {id,geometry,matrix} of meshes){
   const obj=new Mesh(buffer[geometry],material)
   obj.userData.captureId=id
   obj.matrixAutoUpdate=false
   obj.matrix.fromArray(matrix)
   group.add(obj)
 }
 group.updateMatrixWorld(true)
 const sources=refs.filter(f=>f?.pose&&f.K?.fx>0&&f.K?.fy>0&&f.d?.length===f.K.width*f.K.height)
   .map(f=>({...f,ref:referenceView(f.no,matrix(f.pose),f.K,sampleDepth(f.d,f.K))}))
 return evaluateLayout({...settings,refs:sources,prepared:group.children.length?group:null,progress})
}
if(typeof self!=='undefined'&&typeof document==='undefined'){
 self.onmessage=({data})=>{
  try{
    const result=solve(data,phase=>self.postMessage({phase}))
    self.postMessage({result})
  }catch(error){self.postMessage({failure:error.message})}
 }
}
