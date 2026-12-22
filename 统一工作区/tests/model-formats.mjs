import assert from 'node:assert/strict'
import {bundle} from './model-run.mjs'
const M=await bundle("export * from './modelGeometry.js';export * from './modelIO.js'")
if(!globalThis.ProgressEvent)globalThis.ProgressEvent=class ProgressEvent extends Event{constructor(type,options){super(type);Object.assign(this,options)}}
if(!globalThis.window)globalThis.window={URL:globalThis.URL}
if(!globalThis.self)globalThis.self=globalThis
const fbx=[
 '; FBX 7.4.0 project file','FBXHeaderExtension:  {','\tFBXVersion: 7400','}',
 'GlobalSettings:  {','\tProperties70:  {','\t\tP: "UnitScaleFactor","double","Number","",1','\t}','}',
 'Objects:  {','\tGeometry: 111,"Geometry::三角","Mesh" {','\t\tVertices: *9 {','\t\t\ta: 0,0,0,1,0,0,0,1,0','\t\t}',
 '\t\tPolygonVertexIndex: *3 {','\t\t\ta: 0,1,-3','\t\t}','\t}',
 '\tModel: 222,"Model::示例","Mesh" {','\t\tVersion: 232','\t\tProperties70:  {',
 '\t\t\tP: "Lcl Translation","Lcl Translation","","A",0,0,0','\t\t\tP: "Lcl Rotation","Lcl Rotation","","A",0,0,0','\t\t\tP: "Lcl Scaling","Lcl Scaling","","A",1,1,1','\t\t}','\t}','}',
 'Connections:  {','\tC: "OO",111,222','\tC: "OO",222,0','}',''
].join('\n')
const gflt={asset:{version:'2.0'},scene:0,scenes:[{nodes:[0]}],nodes:[{name:'Triangle',mesh:0}],meshes:[{primitives:[{attributes:{POSITION:0}}]}],
 accessors:[{bufferView:0,componentType:5126,count:3,type:'VEC3',min:[0,0,0],max:[1,1,0]}],bufferViews:[{buffer:0,byteLength:36}],
 buffers:[{uri:'data:application/octet-stream;base64,'+Buffer.from(new Float32Array([0,0,0,1,0,0,0,1,0]).buffer).toString('base64'),byteLength:36}]}
try{
 for(const [ext,data] of [['fbx',fbx],['gltf',JSON.stringify(gflt)]]){
  const [piece]=await M.readModelFile(new File([data],'三角.'+ext),[0,0,0]),g=M.meshFor(piece.asset)
  assert.equal(g.attributes.position.count,3);assert.equal(g.attributes.normal.count,3)
  console.log('PASS',ext,'triangle geometry')
 }
 gflt.buffers[0].uri='other.bin'
 await assert.rejects(M.readModelFile(new File([JSON.stringify(gflt)],'external.gltf'),[0,0,0]),/自包含/)
 console.log('PASS external dependency rejected')
}catch(e){console.log(e.message,e.stack?.split('\n').slice(0,7).map(x=>x.slice(-100)));process.exitCode=1}
