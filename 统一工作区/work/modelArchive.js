// Chisel interchange only. Images, jobs and chat attachments stay in their source document.
import * as T from '@film/vendor/three.module.js'
import {unzipSync,zipSync} from '@film/vendor/libs/fflate.module.js'
import * as N from './modelNative.js'
import * as G from './modelGeometry.js'
import {angles,qOf,location} from './core.js'
import {placementSpec,scatterFromPath} from './modelScatter.js'
import {readPath} from './motion-path.js'
import {repeatOf} from './modelModifiers.js'

const modelKinds=new Set(['group','shape','tree','wall','window','curvePoint','curve','instance','splatCamera'])
const enc=new TextEncoder(),dec=new TextDecoder()
const valid=v=>Array.isArray(v)&&v.length===3&&v.every(Number.isFinite)
export async function readChisel(bytes,name,readMesh,register=G.registerMesh){
 const pack=unzipSync(new Uint8Array(bytes),{filter:e=>e.name==='scene.json'||/^assets\/[^/\\]+\.(?:obj|gltf|glb|fbx)$/i.test(e.name)})
 if(!pack['scene.json'])throw Error('Chisel 归档缺少场景')
 const doc=JSON.parse(dec.decode(pack['scene.json']))
 const files=new Map()
 for(const n of doc.nodes||[]){
   const key=n.file?.asset
   if(!key||!Object.hasOwn(pack,key)||key==='scene.json')continue
   if(!files.has(key))files.set(key,new File([pack[key]],String(n.file.name||key).split(/[\\/]/).at(-1)))
 }
 const scene=N.decodeDoc({...doc,iterations:[],agent:[],projectNotes:[]},files)
 const all=scene.nodes,excluded=new Set(all.filter(n=>['flythroughPath','lookAtPath'].includes(n.role)).map(n=>n.id))
 const usable=all.filter(n=>!excluded.has(n.id)&&!excluded.has(n.parentId)&&!n.geo&&(modelKinds.has(n.kind)||n.file))
 if(usable.some(n=>n.shape==='terrain'&&n.terrainFeatures?.features?.length))await N.prepareTerrain()
 const idmap=new Map(usable.map(n=>[n.id,G.ids()]))
 const g=G.canon('group',name),rows=[g],cameras=[],paths=[],warnings=[]
 const imports=new Map()
 for(const n of usable){
   if(n.kind==='curvePoint'||n.kind==='window')if(!idmap.has(n.parentId))continue
   if(n.kind==='instance'&&!idmap.has(n.sourceId))continue
   if(![n.position,n.rotation,n.scale].every(valid))throw Error('归档包含无效三维变换')
   const root={...n,id:idmap.get(n.id),parentId:idmap.get(n.parentId)||g.id}
   if(n.file){
    if(!imports.has(n.file))imports.set(n.file,readMesh(n.file).then(q=>register(q)))
    root.kind='import';root.asset=await imports.get(n.file);root.fileName=n.file.name
    root.scale=n.scale.map(v=>v*(n.unitScale||1))
    delete root.file
   }
   if(root.sourceId)root.sourceId=idmap.get(n.sourceId)
   if(root.tube){if(root.tube.section)root.tube.section=idmap.get(n.tube.section)
                  if(root.tube.sectionEnd)root.tube.sectionEnd=idmap.get(n.tube.sectionEnd)}
   if(root.loft?.through){root.loft.through=root.loft.through.map(v=>idmap.get(v)).filter(Boolean);if(!root.loft.through.length)delete root.loft}
   if(root.kit?.pieces)for(let piece of root.kit.pieces)if(piece.node)piece.node=idmap.get(piece.node)
   // Native repetition is also the live representation. Parent/world and
   // custom node origins must survive cloning without linking the source scene.
   if(root.repeat?.originNodeId)root.repeat.originNodeId=idmap.get(root.repeat.originNodeId)
   if(root.repeat?.path&&idmap.has(n.parentId)){
    const path=root.repeat.path
    root.scatter=scatterFromPath(path,idmap.get(n.parentId))
    delete root.repeat.path
    if(!Object.keys(root.repeat).length)delete root.repeat
   }
   delete root.url;delete root.sourcePath
   rows.push(root)
 }
 for(const n of rows)if(n.kind==='group'&&rows.some(q=>q.parentId===n.id&&q.csg==='union'))n.boolean=true
 for(const n of all)if(n.kind==='camera'){
  try{
   const {pose}=N.resolveCamera(n,all,.01),[x,y,z]=pose.position
   const q=new T.Quaternion().setFromEuler(new T.Euler(...pose.rotation))
   const target=all.find(p=>p.id===n.lookAtId)
   const depth=target?new T.Vector3().setFromMatrixPosition(G.world(all,target)).distanceTo(new T.Vector3(x,y,z)):6
   if(!valid(pose.position)||!valid(pose.rotation)||!(n.fov>0&&n.fov<180))throw Error()
   const p={x,y,z,...angles(q),lens:10.125/Math.tan(T.MathUtils.degToRad(n.fov)*.5),depth:Math.max(depth,.1)}
   cameras.push({name:n.name,pose:p,locked:!!n.locked,enabled:!n.hidden,projection:n.isometric?'iso':n.lensWarp?.kind==='fisheye'?'fish':n.lensWarp?.kind==='panini'?'panini':'normal',warp:n.lensWarp?.strength||.4})
  }catch{warnings.push('机位 '+n.name)}
 }
 for(const n of all)if(n.role==='flythroughPath'){
   try{
    const t=N.tracks(all,n.id),curve=N.pathOf(all,n.id),fps=N.frameRate(t),count=N.frameCount(t)
    const cameras=Array.from({length:count},(_,i)=>{
      const shot=N.samplePath(t,i,null,curve)
      if(!shot)throw Error('路径没有可采样画面')
      const fy=360/Math.tan(shot.fov*Math.PI/360)
      return {intrinsics:{width:1280,height:720,fx:fy,fy,cx:640,cy:360},extrinsics:{coordinateSystem:'rub',position:shot.position,quaternion:N.orientation(shot)}}
    })
    paths.push(await readPath(new File([JSON.stringify({cameras,fps})],n.name+'.json'),0,{depth:6}))
   }catch{warnings.push('运镜 '+n.name)}
 }
 if(rows.length===1&&!cameras.length&&!paths.length)throw Error('未找到可合并的原生模型、机位或路径')
 if(rows.length===1)rows.length=0
 const kits=[]
 for(const n of rows)for(const piece of n.kit?.pieces||[]){
   const root=rows.find(a=>a.id===piece.node)
   if(!root)continue
   const nodes=structuredClone(G.under(rows,root.id))
   if(nodes.some(o=>o.sourceId&&!nodes.some(c=>c.id===o.sourceId)))continue
   const first=nodes.find(p=>p.id===root.id)
   G.applyLocal(first,G.world(rows,root));delete first.parentId
   kits.push({id:G.ids(),name:piece.name||root.name,top:[root.id],nodes})
 }
 const dropped=Number(scene.dropped||0)+all.filter(n=>!!n.geo||n.kind==='bone').length
 if(dropped)warnings.push('未迁移 '+dropped+' 个不兼容节点')
 return Object.assign(rows,{cameras,paths,kits,warnings})
}
function objFile(g,name){
 const v=g.attributes.position,index=g.index?.array,rows=[]
 for(let i=0;i<v.count;i++)rows.push('v '+v.getX(i)+' '+v.getY(i)+' '+v.getZ(i))
 for(let i=0;i<(index?.length??v.count);i+=3)rows.push('f '+[0,1,2].map(j=>(index?index[i+j]:i+j)+1).join(' '))
 return new File([rows.join('\n')],name+'.obj',{lastModified:0})
}
export async function writeChisel(s){
 const files=new Map(),nodes=structuredClone(s.models||[])
 for(const n of nodes){
  if(n.kind==='import'){
    if(!files.has(n.asset))files.set(n.asset,objFile(G.meshFor(n.asset),n.name))
    n.file=files.get(n.asset);n.format='obj';n.unitScale=1
    delete n.kind;delete n.asset
  }
  // Older .fsdemo files may still carry numeric symmetry axes or collider.
  if(n.useCollider===undefined&&n.collider!==undefined)n.useCollider=n.collider
  if(n.sym)n.repeat=repeatOf(n)
  delete n.sym
  delete n.collider
  if(n.scatter){
   const guide=nodes.find(v=>v.id===n.scatter.curve)
   if(guide){
    const s=n.scatter
    n.parentId=guide.id;n.position=[0,0,0];n.rotation=[0,0,0]
    n.repeat={...n.repeat,path:placementSpec(s)}
   }
  }
 }
 for(const c of s.cams||[]){
   const p=c.pose
   if(!p||!(p.lens>0))continue
   const rot=new T.Euler().setFromQuaternion(qOf(p)).toArray().slice(0,3)
   nodes.push({...N.makeCamera(),name:c.name,position:location(p),rotation:rot,aiming:false,hidden:!c.enabled,locked:!!c.locked,fov:360/Math.PI*Math.atan(10.125/p.lens)})
 }
 if(!nodes.length)throw Error('没有可导出的物体或机位')
 const {document,assets}=N.encodeDoc(nodes,s.prompt||'',[],!!s.ground)
 const out={'scene.json':enc.encode(JSON.stringify(document))}
 for(const item of assets)out[item.path]=new Uint8Array(await item.file.arrayBuffer())
 return zipSync(out)
}
