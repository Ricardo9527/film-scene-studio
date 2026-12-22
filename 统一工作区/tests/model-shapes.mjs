import {bundle,checksum} from './model-run.mjs'
import assert from 'node:assert/strict'
Error.stackTraceLimit=0
const M=await bundle("export * from './modelGeometry.js'")
const kinds=['box','spheroid','cylinder','capsule','blob','dome','torus','room','roof','curve','wall','tree','terrain']
for(const k of kinds){
 const ns=M.construct(k,[0,0,0],0),n=ns[0]
 let g=M.solid(n,ns);assert.ok(g,k);console.log(k,g.attributes.position.count,checksum(g),M.shapeInfo(n,ns).length)
 if(k==='wall'){
  const first=checksum(g)
  const added=M.makeOpening(ns,n,true)
  const second=checksum(M.solid(n,ns))
  assert.notEqual(first,second)
  M.changeBuild(ns,added,{action:'setOpeningParameters',profile:'roundedArch'})
  assert.notEqual(second,checksum(M.solid(n,ns)))
 }
}
const group={...M.canon('group','布尔组'),boolean:true}
const ns=[group,...M.construct('box',[0,0,0]),...M.construct('box',[.31,.32,.33])]
ns[1].parentId=group.id;ns[1].csg='union';ns[2].parentId=group.id;ns[2].csg='cut'
const cut=M.solid(group,ns),union=M.solid(group,ns.map(n=>n===ns[2]?{...n,csg:'union'}:n))
assert.notEqual(checksum(cut),checksum(union))
console.log('CSG',cut.attributes.position.count,union.attributes.position.count)
for(let k of ['tree','terrain','dome','roof']){
 const s=new Set()
 for(let i=0;i<M.presets[k].length;i++){
  const ns=M.construct(k,[0,0,0],i)
  if(k==='roof')M.changeBuild(ns,ns[0],{action:'setRoofParameters',preset:M.presetName(k,i)})
  const g=M.solid(ns[0],ns);assert.ok(g,k+'/'+i);s.add(checksum(g));g.dispose()
 }
 console.log(k,M.presets[k].length,'presets',s.size,'mesh hashes')
}
