// In workspace v2, node.asset is a document-wide ID. The outer modelData
// array is only a list of batches; its indices never identify the owner.
// v2 used to save only live scenes and kits. Old Atlas and review snapshots
// can still name deleted meshes. Keep those snapshots and any surviving data.
export function* meshSources(project,photos){
 const live=new Set(Object.values(project.scenes))
 const scenes=new Set(live)
 for(const job of project.atlasJobs||[]){
   if(job.source)scenes.add(job.source)
   if(job.snapshot)scenes.add(job.snapshot)
 }
 for(const item of photos)if(item.snapshot)scenes.add(item.snapshot)
 for(const scene of scenes){
   yield {scene,historyOnly:!live.has(scene)}
   for(const review of scene.maReviews||[])if(review.snapshot)scenes.add(review.snapshot)
 }
}

function* meshIDs(scene){
 const groups=[scene.models||[],...(scene.modelKit||[]).map(k=>k.nodes||[])]
 for(const nodes of groups)for(const node of nodes){
   if(node.kind!=='import')continue
   if(typeof node.asset!=='string'||!node.asset)throw Error('导入模型缺少网格标识：'+(node.name||node.id||'未命名'))
   yield node.asset
 }
}

export function serializeMeshes(scene,read,{seen=new Set(),historyOnly=false}={}){
 const items=[]
 for(const id of meshIDs(scene)){
   if(seen.has(id))continue
   const data=read(id)
   if(!data&&historyOnly)continue
   if(!data)throw Error('无法保存，缺少导入网格：'+id)
   seen.add(id)
   items.push(data)
 }
 return items
}

// Only older snapshots can contain duplicate payloads. Compare them before
// allocating any GPU resources or typed arrays, including cutout data.
export function sameMesh(a,b){
 const same=(x,y)=>x===y||Array.isArray(x)&&Array.isArray(y)&&x.length===y.length&&x.every((n,i)=>n===y[i])
 if(!same(a.position,b.position)||!same(a.normal,b.normal)||!same(a.index??null,b.index??null))return false
 const x=a.mask,y=b.mask
 if(!x||!y)return x==null&&y==null
 return ['width','height','wrapS','wrapT','threshold','alpha','uv','cutout'].every(key=>same(x[key],y[key]))
}

export function readMeshBatches({project,modelData=[]}){
 const indexed=new Map()
 if(!Array.isArray(modelData))throw Error('工作区网格清单无效')
 for(const batch of modelData){
   // Older workspaces without the model module emitted {} for empty scenes.
   if(!Array.isArray(batch)){
     if(batch&&typeof batch==='object'&&!Object.keys(batch).length)continue
     throw Error('工作区网格清单无效')
   }
   for(const item of batch){
     if(typeof item?.id!=='string'||!item.id)throw Error('工作区网格标识无效')
     if(item.index!=null&&!Array.isArray(item.index))throw Error('工作区网格索引无效：'+item.id)
     if(item.mask!=null&&typeof item.mask!=='object')throw Error('工作区网格蒙版无效：'+item.id)
     const previous=indexed.get(item.id)
     if(!previous)indexed.set(item.id,item)
     else if(!sameMesh(previous,item))throw Error('工作区包含标识相同、内容不同的网格：'+item.id)
   }
 }
 for(const scene of Object.values(project?.scenes||{}))for(const id of meshIDs(scene)){
   if(!indexed.has(id))throw Error('工作区缺少引用的网格：'+id)
 }
 return indexed.size?[[...indexed.values()]]:[]
}
