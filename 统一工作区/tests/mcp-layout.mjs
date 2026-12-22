// Detached Studio check with the real layout kernel. No service or workspace.
import {depsRoot} from '../work/paths.mjs'
import assert from 'node:assert/strict'
import {resolve,dirname} from 'node:path'
import {fileURLToPath} from 'node:url'
import {modelPlugin} from '../work/modelRuntime.mjs'
import {mappedCore,mappedMain} from '../work/three-shared.mjs'
const root=resolve(dirname(fileURLToPath(import.meta.url)),'..')
const web=resolve(root,'../Viewfinder/Web')
const engine=await import(resolve(depsRoot,'node_modules/esbuild/lib/main.js'))
const build=await engine.build({stdin:{resolveDir:resolve(root,'work'),contents:`
 export {reviewGeometry} from './mcpModel.js'
 export * from './mcpGate.js'
 export {layoutSeparation} from './mcpLayout.js'
 export {BoxGeometry,Group,Mesh} from '@film/vendor/three.module.js'
`},bundle:true,format:'esm',target:'safari16',plugins:[modelPlugin,{name:'three',setup(b){
 b.onLoad({filter:/three\.(core|module)-[a-zA-Z0-9_-]+\.js$/},a=>({contents:a.path.includes('three.core-')?mappedCore:mappedMain}))
}}],alias:{'@film':web,'@trial':web,three:resolve(web,'vendor/three.module.js')},loader:{'.wasm':'binary','.cube':'text'},write:false,logLevel:'silent'})
assert.deepEqual(build.warnings,[])
const {reviewGeometry,geometryChecks,newGate,finishGate,decide,layoutSeparation,BoxGeometry,Group,Mesh}=
 await import('data:text/javascript;base64,'+Buffer.from(build.outputFiles[0].text).toString('base64'))

const angle=Math.PI/4
function box(id,name,z,scale){
 return {id,name,kind:'shape',shape:'box',params:{width:1,height:1,depth:1},
  position:[z*Math.sin(angle),1,z*Math.cos(angle)],rotation:[0,angle,0],scale,locked:false,hidden:false}
}
const probe=box('probe','试块',0,[.25,.25,.25])
const separate=box('wallA','侧墙',1,[4,1,.25])
const contained=box('wallB','侧墙',0,[4,1,1])
const crossing=box('wallC','隔板',.08,[4,1,.25])
const models=[probe,separate,contained,crossing]
const api={project:{},model:{},S:{id:'test',models,cams:[],paths:[]}}
async function check(adapt=x=>x,separation=x=>x){
 const gate=newGate()
 await reviewGeometry(api,run=>geometryChecks(gate,models,[],async(name,args)=>{
  if(name==='check_cameras')return {cameras:[{id:'cam',blockedBy:'侧墙'}]}
  const value=await run(name,args)
  if(name==='layout_separation')return separation(value)
  return name==='check_layout'?adapt(value):value
 }))
 return finishGate(gate)
}
const gate=await check()
const pair=id=>v=>v.id===probe.id&&v.withinID===id
assert.ok(gate.layout.swallowed.some(pair(separate.id)))
assert.ok(gate.layout.swallowed.some(pair(contained.id)))
assert.ok(gate.issues.some(pair(contained.id)))
assert.ok(gate.issues.some(pair(crossing.id)))
assert.ok(gate.issues.some(v=>v.code==='blockedBy'))
const {evidence}=gate.verified.find(pair(separate.id))
assert.equal(evidence.method,'mesh_separating_axis')
assert.ok(Math.abs(Math.hypot(...evidence.axis)-1)<1e-10)
assert.ok(Math.abs(evidence.gapLowerBoundMeters-.75)<1e-8)
assert.equal(gate.passed,false)
gate.views.push({cameraID:'cam'})
const p={gate,plan:{regions:[]}}
assert.throws(()=>decide(api,p,JSON.stringify({note:'复核'})),/UNRESOLVED_CHECK/)
let asked=false
assert.throws(()=>decide({confirm(){asked=true}},p,JSON.stringify({note:'复核',userChoice:{
 reason:'人工复核',issueIDs:gate.issues.map(v=>v.issueID)}})),/USER_CONFIRMATION_REQUIRED/)
assert.ok(asked)
const unknown=await check(layout=>{
 delete layout.swallowed.find(pair(separate.id)).withinID
 return layout
})
assert.ok(unknown.issues.some(v=>v.id===probe.id&&v.within==='侧墙'&&!v.withinID))
const wrong=await check(undefined,result=>({...result,withinID:'other'}))
assert.equal(wrong.complete,false)
assert.ok(wrong.issues.some(pair(separate.id)))
assert.ok(wrong.issues.some(v=>v.code==='blockedBy'))
assert.equal(wrong.verified.length,0)
const truncated=await check(layout=>({...layout,omitted:{buried:1}}))
assert.equal(truncated.complete,false)
assert.equal(truncated.verified.length,0)
console.log('PASS layout with same-name objects, containment, intersection, incomplete data and confirmation')

// Rotations may also be baked into GLB vertices. The original mesh points
// are required here, because neither object's local frame contains that axis.
const wall=new Mesh(new BoxGeometry(4,1,.25).rotateY(angle))
const part=new Mesh(new BoxGeometry(.25,.25,.25))
const pieces=new Group()
pieces.add(wall)
function inspect(z){
 part.position.set(z*Math.sin(angle)+.6,0,z*Math.cos(angle)-.6)
 part.updateMatrixWorld(true)
 pieces.updateMatrixWorld(true)
 return layoutSeparation(new Map([['part',part],['pieces',pieces]]))('part','pieces')
}
assert.ok(inspect(.5)?.gapLowerBoundMeters>.19)
// A second piece inside the group overlaps the part and must also project.
const duplicate=wall.clone()
duplicate.position.copy(part.position)
pieces.add(duplicate)
assert.equal(inspect(.5),undefined)
pieces.remove(duplicate)
wall.geometry=new BoxGeometry(4,1,.25)
wall.rotation.y=angle
part.rotation.y=angle
assert.equal(inspect(.27),undefined)
assert.ok(inspect(.271)?.gapLowerBoundMeters>.02)
wall.geometry.getAttribute('position').setX(0,NaN)
assert.equal(inspect(.5),undefined)
console.log('PASS baked rotation, compound mesh, contact tolerance and unavailable vertices')
