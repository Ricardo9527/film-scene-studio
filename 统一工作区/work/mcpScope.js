// Use the original Chisel hierarchy rules (including hidden/locked children)
// while keeping selection in the same Studio scene as the tree and viewport.
import {W as enter,K as innermost,G as exit,tt as scopeNodes} from 'studio-chisel/chisel-store-VdnWkLku.js'
import {v as makePoint} from 'studio-chisel/scene-curve-deGnkerw.js'
import {chain,indexOf,locked,insertionPosition,points} from './modelGeometry.js'
import {sampleChiselPath} from './modelChiselScene.js'

function activePath(s){
 return s.movie?s.paths.find(p=>p.id===s.pid):null
}
function selectedModels(s){
 return s.selection?.type==='model'?(s.modelSelection?.length?s.modelSelection:[s.selection.id]):[]
}
export function scopeState(api){
 const s=api.S,scope=api.model.scopeId,p=activePath(s)
 const point=s.selection?.pointID&&p?.chiselNodes?.find(n=>n.id===s.selection.pointID&&n.kind==='curvePoint')
 return {scope,scopeId:scope,selection:point?[point.id]:selectedModels(s),
   pathPoint:point?{pathID:point.parentId,id:point.id}:null}
}
function pathPoint(api,{pathID,id,operation}){
 const s=api.S,p=activePath(s),graph=p?.chiselNodes
 const root=graph?.find(n=>n.role==='flythroughPath'&&n.id===pathID)
 const pts=root?points(graph,root):[],i=pts.findIndex(n=>n.id===id)
 if(i<0)throw Error('请选择当前路径的控制点。')
 if(operation==='select')return api.motion.selectAuthoredPoint(id)
 if(!['before','after'].includes(operation))throw Error('未知路径点操作。')
 if(api.play||p.locked||locked([...(s.models||[]),...graph],pts[i]))throw Error('请先暂停播放并解除路径或控制点锁定。')
 if(p.submitted)throw Error('运镜已提交，请先复制路径再编辑。')
 // MCP provides no pointer location. Use Studio's existing curve placement
 // rule and resample the authored graph before committing a single undo step.
 const index=operation==='before'?i:i+1
 const position=insertionPosition(pts,index,root.closed).toArray()
 const added=makePoint(root,position,pts.length+1)
 const next=graph.slice()
 next.splice(graph.indexOf(pts[i])+(index-i),0,added)
 const baked=sampleChiselPath([...(s.models||[]),...next],root,next,p.id)
 const updated={...p,chiselNodes:next,recording:baked.recording,sourceLens:baked.sourceLens,base:baked.base,
   moRevision:(p.moRevision||0)+1,draft:null}
 api.remember('添加运镜控制点')
 s.paths[s.paths.indexOf(p)]=updated
 if(p.selected!=null&&!p.takeover){updated.takeover=true;api.onMotionEdit?.(p,updated)}
 api.motion.selectAuthoredPoint(added.id)
 if(updated.view!=='outside')api.transition(api.motion.sample(updated),260)
}
export async function scopeControl(api,op){
 if(api.motion?.busy)throw Error('请先结束当前编辑。')
 if(op.action==='pathPoint')return pathPoint(api,op)
 const s=api.S,nodes=s.models||[],scopeId=api.model.scopeId,selected=selectedModels(s)
 if(op.action==='select'){
   if(!op.ids.every(id=>indexOf(nodes,id)))throw Error('模型选择已失效')
   const keep=scopeId&&op.ids.every(id=>chain(nodes,indexOf(nodes,id)).some(n=>n.id===scopeId))
   return api.model.selectInScope(op.ids,keep?scopeId:null)
 }
 if(op.action==='selectAll')return api.model.selectInScope(scopeNodes(nodes,scopeId),scopeId)
 const next=op.value==='enter'?enter({nodes,selected}):op.value==='innermost'?innermost({nodes,selected}):
   op.value==='exit'?exit({nodes,scopeId}):op.value==='top'?{scopeId:null,selected:[]}:null
 if(next)api.model.selectInScope(next.selected,next.scopeId)
}
