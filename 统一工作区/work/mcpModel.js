// Edit a detached scene. Studio owns the live selection, undo stack and save.
// QuickJS sees only the upstream allowlisted guest API.
import {Box3} from '@film/vendor/three.module.js'
import {loadForma} from '@film/vendor/forma/edge.mjs'
import formaBytes from '@film/vendor/forma/forma.wasm'
import {buildForma} from 'studio-chisel/forma-kernel.mjs'
import {engineVersion} from 'studio-chisel/forma-archive.mjs'
import {stageEdits,describeNode,describePath} from 'studio-chisel/chisel-mcp.mjs'
import {checkChiselEdits,chiselActions} from 'studio-chisel/chisel-mcp-schema.mjs'
import {requireModelGroup} from 'studio-chisel/agent-groups.mjs'
import {reparentKeepingWorld} from 'studio-chisel/blockout-actions.mjs'
import {fullLayout} from 'studio-chisel/tool-input-B7NnBwfe.js'
import {exactGap} from 'studio-chisel/curve-file-YIqJdDMZ.js'
import {createHost} from 'studio-chisel/chisel-original-bridge.mjs'
import {E as store} from 'studio-chisel/chisel-store-VdnWkLku.js'
import {upstream,sceneCommands,fsModelingSteps,triangles,sightlines,originalChecks} from 'studio-chisel/_session-BhueT7XE.js'
import {bytes,forward,location,outputOf} from './core.js'
import {studioPictures,studioKits,fetchLocal} from './modelChiselAssets.js'
import {base64} from './resources.js'
import {layoutSeparation} from './mcpLayout.js'
import {getBlockout,mcpPhoto} from './mcpPhoto.js'
import {nodesOf,modelsOf,studioEdits} from './modelChiselScene.js'
import {writeChisel} from './modelArchive.js'
import {readModelFile,modelGLB} from './modelIO.js'
import * as G from './modelGeometry.js'
export {modeling as modelCatalog} from 'studio-chisel/editor-controls.mjs'

const setupActions=new Set(['createGroup','addEmptyGroup','addPrimitive','addShape','createProcedural','addRoom','addWall','addRoof','addCurve','addOpening','duplicateNode','createScatterCurve','scatterOnCurve','createInstance','linkInstance'])
function creates(op){
 return setupActions.has(op.action)||op.action==='setRepetition'&&
   (!!op.mirror?.length||op.radialAxis&&op.radialAxis!=='none'||op.path!=null||op.radialCount!=null)
}
const fail=m=>{throw Error(m)}
const same=(a,b)=>a===b||JSON.stringify(a)===JSON.stringify(b)
function selection(s){
 if(s.movie&&s.selection?.pointID&&s.paths.some(p=>p.id===s.pid&&p.chiselNodes?.some(n=>n.id===s.selection.pointID)))return [s.selection.pointID]
 if(s.selection?.type==='cam')return [s.cams.find(c=>c.id===s.selection.id)?.chiselCamera?.node.id||s.selection.id]
 return s.selection?.type==='model'?s.modelSelection?.length?s.modelSelection:[s.selection.id]:[]
}
function signature(s){
 return JSON.stringify([s.models,s.mcpBlockout,s.mcpModelState,s.cams,s.paths,s.selection,s.modelSelection,s.modelScope])
}
async function forma(input){
 const engine=await loadForma(formaBytes)
 const {bytes,metadata}=buildForma(engine,input)
 return {file:new File([bytes],'Forma.glb',{type:'model/gltf-binary'}),metadata}
}
async function download(api,{what,format,ids=[]}){
 let data,extension,type
 const s=api.S,model=api.model
 if(what==='scene'){
  data=await writeChisel(s);extension='chisel';type='application/zip'
 }else if(what==='mesh'){
  if(ids.some(id=>!G.indexOf(s.models||[],id)))fail('选中的模型不存在。')
  const root=model.group(ids.length?{...s,modelSolo:ids}:s)
  data=modelGLB(root);extension='glb';type='model/gltf-binary'
 }else if(what==='snapshot'){
  data=bytes((await mcpPhoto(api,'capture_film_scene_chisel',{})).png);extension='png';type='image/png'
 }else{
  const c=s.cams.find(c=>c.id===(ids[0]||s.selection?.id)||c.chiselCamera?.node.id&&c.chiselCamera.node.id===ids[0])
  const id=what==='render'||what==='depth'?c?.asset:what==='splat'?(ids[0]||s.splat):ids[0]
  const asset=api.assets().find(a=>a.id===id&&a.scene===s.id)
  if(!asset)return '当前场景没有指定的本地素材。'
  if(what==='splat'&&asset.spz)return {blob:new Blob([bytes(asset.spz)],{type:'application/octet-stream'}),extension:asset.ext||'spz'}
  const url=what==='depth'?asset.depthURL:asset.url
  if(!url)return '该素材没有可导出的本地文件。'
  const blob=await fetchLocal(url)
  type=blob.type
  extension=what==='splat'?'spz':what==='video'?'mp4':type==='image/jpeg'?'jpg':type==='image/png'?'png':asset.name?.split('.').at(-1)
  if(!/^[a-z0-9]{1,10}$/i.test(extension||''))return '无法确定该素材的格式。'
  data=blob
 }
 if(format&&format.toLowerCase().replace('jpeg','jpg')!==extension)return '此素材只能保存为 '+extension
 return {blob:new Blob([data],{type}),extension}
}
function scriptScene(api,state,review){
 const commands=sceneCommands(),journal=state.journal
 let source,objects,bounds,root
 function refresh(){
  if(source===state.nodes)return
  const rows=modelsOf(state.nodes)
  const cache=new G.ModelCache().build({...api.S,models:rows},rows)
  if(review)review.separate=layoutSeparation(cache.objects)
  root=cache.root
  objects=Object.fromEntries(cache.objects)
  bounds={}
  for(const [id,obj] of cache.objects){
   const box=new Box3().setFromObject(obj,true)
   if(!box.isEmpty())bounds[id]=[...box.min.toArray(),...box.max.toArray()]
  }
  source=state.nodes
 }
 const boxes=()=>{refresh();return bounds}
 const tree=(id,field,value)=>{
  const node=G.indexOf(state.nodes,id)
  if(node?.kind!=='tree')fail('请选择树木节点。')
  commands.replace(node,{...node,[field]:value})
 }
 const capture=async args=>{
  const out=await mcpPhoto(api,'capture',{...args,_models:modelsOf(state.nodes)})
  return {...out,base64:out.png,mediaType:'image/png'}
 }
 const local=commands.editJournal
 return {...commands,hold(){},userHeld:()=>[],userPlaced:()=>new Set(),kitOnly:()=>false,
  editJournal:()=>[...journal,...local().map(e=>({...e,seq:e.seq+(journal.at(-1)?.seq||0)}))],
  cameraSightlines:()=>{
   refresh()
   // Chisel ray casts traverse all children and look up captureId on ancestors.
   // Restrict them to the visible Studio meshes, including local imports.
   const visible=root.clone()
   visible.traverse(o=>{
    if(o.userData.id)o.userData.captureId=o.userData.id
    for(const child of [...o.children])if(!child.visible||child.userData.helper||child.userData.operand)o.remove(child)
   })
   visible.updateMatrixWorld(true)
   return sightlines(state.nodes,visible)
  },
  worldBoxes:boxes,renderedBoxes:boxes,nodeTriangles:id=>{refresh();return triangles(objects,state.nodes,id)},
  setTreeParams:(id,value)=>tree(id,'params',value),setTreePose:(id,value)=>tree(id,'pose',value),
  select:ids=>state.setSelection(ids),...state.photos.callbacks,...studioKits(api,state),
  captureView:(view,options)=>capture({view,...options,of:options?.frame?.[0]}),
  captureCameraView:(id,options)=>capture({camera:api.S.cams.find(c=>c.chiselCamera?.node.id===id)?.id||id,...options}),
  viewState:()=>{
   const p=api.physical()
   return {eye:location(p),facing:forward(p).toArray(),fov:360/Math.PI*Math.atan(outputOf(api.S).sensor/(2*p.lens)),inFrame:Object.keys(boxes()),mode:'fly'}
  }
 }
}
let active,busy=false
function originalHost(api,state){
 const scene=scriptScene(api,state),s=api.S
 if(active?.s!==s||active.project!==api.project){
  active?.host.close()
  const current={current:{scene}},id=s.id
  const host=createHost(id,current,{...upstream,download:args=>download(api,args),base64:async blob=>base64(new Uint8Array(await blob.arrayBuffer()))})
  host.mounted=true
  active={s,project:api.project,host,current}
 }else active.current.current={scene}
 return {scene,host:active.host}
}
async function run(api,name,params){
 const {blockoutReady,revision,studioMemory=[],...args}=params,s=api.S,project=api.project
 const blockout=getBlockout(api),ready=blockoutReady??(!!blockout?.ready&&(blockout.mode!=='photo'||['coarse','accepted'].includes(blockout.visualReview.stage)))
 const checkReady=()=>ready||fail('BLOCKOUT_SETUP_REQUIRED 请先用 prepare_film_scene_blockout 指定来源，照片需完成 source 和 plan。')
 const initial=signature(s)
 function check(){
  if(s!==api.S||project!==api.project||initial!==signature(s))fail('STALE_REVISION 工程或场景已变化，请重新读取。')
 }
 const before=nodesOf(s),prior=s.mcpModelState||{}
 const photos=await studioPictures(api,name==='read_attachment'?args.id:null)
 check()
 const state={nodes:before,selectedIds:selection(s),scopeId:api.model.scopeId,groundSurface:!!s.ground,
  photos,modelKit:structuredClone(s.modelKit||[]),iterations:photos.iterations,agentEntries:[],kit:[],projectNotes:[],journal:[],...structuredClone(prior),agentMemory:structuredClone(studioMemory),
  setNodes:ns=>{state.nodes=ns},setSelection:ids=>{state.selectedIds=ids},
  setAgentPlan:plan=>{state.agentPlan=plan},setProjectNotes:items=>{state.projectNotes=items},
  setAgentMemory:items=>{state.agentMemory=items}}
 store.use(state)
 let reply,what='Agent 布景',journal=state.journal
 const record=(what,nodes)=>journal.push({seq:(journal.at(-1)?.seq||0)+1,action:'did',by:'agent',author:'agent',what,nodes})
 if(name===reviewGeometry){
  const review={},scene=scriptScene(api,state,review),dispatch=originalChecks(scene)
  const geometry={...scene,nodes:()=>state.nodes,groundSurface:()=>state.groundSurface}
  const report=await params.inspect(async(name,args={})=>{
   if(name==='layout_separation'){
    const {id,withinID}=args
    return {id,withinID,evidence:review.separate(id,withinID)}
   }
   if(name==='check_layout'){
    const result=await fullLayout(geometry)
    if(!result.ok)fail(result.error)
    return result.value
   }
   const result=await dispatch(name,args)
   if(result.failed)fail(result.content)
   // The script dispatcher appends a plain-language note after the JSON.
   const value=JSON.parse(result.content.replace(/\n}\n[\s\S]*$/, '\n}'))
   if(name==='measure'&&args.to)value.distanceMeters=await exactGap(geometry,args.id,args.to)
   return value
  })
  check()
  return report
 }
 if(name==='get_film_scene_chisel'){
  const ids=args.selectedOnly?state.selectedIds:args.nodeIDs
  const nodes=await Promise.all(before.filter(n=>!ids||ids.includes(n.id)).map(n=>describeNode(n,before,photos.references)))
  const paths=before.filter(n=>n.role==='flythroughPath').map(n=>describePath(n,before))
  for(const p of s.paths)if(!p.chiselNodes)paths.push({id:p.id,name:p.name,frames:p.end+1,fps:p.fps,kind:p.kind,keys:p.keys})
  check()
  return {nodes,paths,selection:state.selectedIds,scope:state.scopeId,blockout,plan:state.agentPlan,projectNotes:state.projectNotes,globalNotes:state.agentMemory,
   capabilities:{chiselActions,forma:engineVersion,cameraLayers:true},references:photos.references,dirty:false}
 }
 if(name==='edit_film_scene_chisel'){
  const ops=args.operations
  checkChiselEdits(ops)
  if(ops.some(creates))checkReady()
  const action=ops[0].action
  if(action==='undo'||action==='redo'){
   const back=action==='undo'
   if(!api.changes.can(back,s))fail(back?'没有可撤销的编辑':'没有可重做的编辑')
   api.history(back)
   return {changed:true,action}
  }
  const result=await stageEdits(state,ops,new AbortController().signal,fsModelingSteps(),forma)
  state.nodes=result.nodes
  reply={operations:result.outcomes,refs:result.identifiers}
  if(result.steps.length)record(ops.map(x=>x.action).join(', '),result.outcomes.map(o=>o.id).filter(Boolean))
 }else if(name==='import_film_scene_chisel_glb'){
  checkReady()
  const parent=requireModelGroup(before,args.parentID)
  if(!/\.glb$/i.test(args.fileName)||!args.data)fail('请提供本机 GLB。')
  const file=new File([bytes(args.data)],args.fileName,{type:'model/gltf-binary'})
  const [mesh]=await readModelFile(file,args.position??[0,0,0])
  state.nodes=[...before,reparentKeepingWorld(mesh,parent,before)]
  reply={id:mesh.id,nodeID:mesh.id,parentID:parent.id,name:mesh.name}
  record('imported GLB',[mesh.id])
 }else{
  const {host,scene}=originalHost(api,state)
  const original=await host.call({name,arguments:args,blockoutReady:!!ready},{id:s.id,name:s.name})
  if(!['run_script','set_plan','propose_memory'].includes(name)){check();return {original,changed:false}}
  journal=scene.editJournal()
  reply={original}
 }
 const changedNodes=!same(before,state.nodes),selected=state.selectedIds||[]
 const metadata={journal,agentPlan:state.agentPlan,projectNotes:state.projectNotes}
 const kitsChanged=!same(state.modelKit,s.modelKit||[])
 const changed=kitsChanged||changedNodes||!same(state.selectedIds,selection(s))||!!journal.length&&!same(journal,prior.journal)||
  !same(state.agentPlan,prior.agentPlan)||!same(state.projectNotes,prior.projectNotes||[])
 if(name==='propose_memory'&&!reply.original?.isError&&state.agentMemory.length===studioMemory.length+1){
    check()
    return {...reply,changed:true,acceptedStudioRule:state.agentMemory.at(-1)}
 }
 if(!changed){check();return {...reply,changed:false}}
 const {models,draft}=await studioEdits(api,before,state.nodes)
 check()
 const keep=selected.filter(id=>G.indexOf(models,id))
 if(changedNodes){
  const ok=api.model.run(what,ns=>{ns.length=0;for(const n of models)ns.push(n);if(keep.length)return keep},{redraw:false,activate:false,show:false})
  if(!ok)fail('当前编辑状态无法写入模型。')
 }else api.remember(what)
 if(kitsChanged)s.modelKit=state.modelKit
 Object.assign(s,draft,{mcpModelState:metadata})
 if(!changedNodes&&keep.length){s.modelSelection=keep;s.selection={type:'model',id:keep.at(-1)}}
 api.refreshScene()
 return {...reply,changed:true}
}
export async function mcpModel(api,name,args={}){
 if(busy)fail('正在执行其他建模操作。')
 busy=true
 try{return await run(api,name,args)}
 finally{busy=false}
}

export function reviewGeometry(api,inspect){
 return mcpModel(api,reviewGeometry,{inspect})
}
