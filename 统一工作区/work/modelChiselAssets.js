// Resolve asset IDs through current-scene bindings only. Never accept a URL
// from the guest, including when it requests a past iteration.
import {Box3,Vector3} from '@film/vendor/three.module.js'
import {base64} from './resources.js'
import * as G from './modelGeometry.js'
import {requireModelGroup} from 'studio-chisel/agent-groups.mjs'
import {reparentKeepingWorld} from 'studio-chisel/blockout-actions.mjs'

export async function fetchLocal(url){
 if(!/^(blob:|data:)/.test(url))throw Error('仅能读取本地素材。')
 const response=await fetch(url)
 if(!response.ok)throw Error('素材已失效。')
 return response.blob()
}
export async function studioPictures(api,attachment){
 const photos=new Map(),references=[],iterations=[]
 for(const camera of api.S.cams){
  for(const id of new Set([camera.asset,...camera.history||[]])){
   const a=id&&api.asset?.(id)
   if(!a?.url||a.kind!=='photo')continue
   const cameraID=camera.chiselCamera?.node.id??camera.id
   const ref={cameraID,iterationID:id,imageID:id,hasPose:!!camera.pose}
   photos.set(id,a)
   references.push(ref)
   let row=iterations.find(v=>v.id===id)
   if(!row)iterations.push(row={id,views:{},poses:{},prompt:a.prompt||'',model:a.model||'Studio'})
   row.views[cameraID]={status:'ready',imageUrl:id}
   row.poses[cameraID]=camera.pose
  }
 }
 async function image(id){
  const a=photos.get(id)
  if(!a)throw Error('机位没有关联该版本。')
  const blob=await fetchLocal(a.url)
  if(!blob.type.startsWith('image/'))throw Error('素材并非图像。')
  return {mediaType:blob.type,base64:base64(new Uint8Array(await blob.arrayBuffer()))}
 }
 const uploads=[]
 if(attachment){
  const id=attachment.replace(/^(?:picture|reference|attachment):/u,''),a=photos.get(id)
  if(a)uploads.push({id,name:a.name||a.id,kind:'image',...await image(id)})
 }
 const pictures=[...photos.values()].map(a=>({id:a.id,at:{assetId:a.id},kind:'reference',label:a.name||a.id,from:'Studio'}))
 return {iterations,references,callbacks:{uploads:()=>uploads,pictures:()=>pictures,plannedPicture:()=>undefined,assetImage:image,fetchImage:image}}
}
function entries(s){
 const result=[...s.modelKit||[]]
 for(const n of s.models||[])if(n.kind==='import'&&G.meshFor(n.asset)){
  const root=structuredClone(n)
  G.applyLocal(root,G.world(s.models,n));delete root.parentId;delete root.scatter
  result.push({id:n.id,name:n.name,top:[n.id],nodes:[root]})
 }
 return result
}
function piece(item,scene){
 const {root}=new G.ModelCache().build({models:item.nodes})
 const size=new Box3().setFromObject(root,true).getSize(new Vector3()).toArray()
 return {id:'fs-native-'+item.id,name:item.name,kitName:scene.name,size,unitScale:1,item}
}
export function studioKits(api,state){
 const other=()=>Object.values(api.project.scenes).filter(s=>s!==api.S)
 const current=()=>entries({...api.S,modelKit:state.modelKit})
 return {
  kit:()=>current().map(v=>piece(v,api.S)),
  projectKits:async()=>other().map(s=>({scene:{id:s.id,name:s.name},pieces:entries(s).map(k=>{
   const {id,name,size}=piece(k,s)
   return {id,name,size}
  })})).filter(s=>s.pieces.length),
  importKitPiece:async (scene,id)=>{
   const source=other().find(s=>s.id===scene)
   const item=source&&entries(source).find(k=>'fs-native-'+k.id===id)
   if(!item)throw Error('来源构件已变化。')
   const copy=structuredClone(item)
   copy.name=G.names(current(),item.name)
   copy.id=G.ids()
   state.modelKit.push(copy)
   return copy.name
  }
 }
}
export function placeStudioKit(scene,{item,name},poses,parentId){
 const nodes=scene.nodes(),parent=requireModelGroup(nodes,parentId),added=[],ids=[]
 for(const pose of poses){
  const {copies,roots}=G.duplicates(item.nodes,item.top,[0,0,0],true)
  let root=G.indexOf(copies,roots[0])
  if(roots.length>1){
   const group=G.canon('group',name,root.position)
   for(const id of roots)G.reparent(copies,G.indexOf(copies,id),group)
   copies.unshift(group);root=group
  }
  root.name=name;root.position=pose.position;root.rotation=pose.rotation??root.rotation
  root.scale=root.scale.map((x,i)=>x*pose.scale[i])
  ids.push(root.id)
  for(const n of copies)added.push(n===root?reparentKeepingWorld(n,parent,nodes):n)
 }
 scene.commitKit(added)
 return ids
}
