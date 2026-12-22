// Only propose repeated editable native assemblies for human evaluation.
// Compare each member in the group's own frame, independent of placement.
function signature(value){
 return JSON.stringify(value,(_,v)=>{
   if(typeof v==='number')return Number(v.toFixed(6))
   if(v&&typeof v==='object'&&!Array.isArray(v))return Object.fromEntries(Object.entries(v).sort(([a],[b])=>a.localeCompare(b)))
   return v
 })
}
export function repeatedGroups(nodes){
 const children=new Map(),groups=new Map()
 for(const n of nodes){
   if(!n.parentID)continue
   if(!children.has(n.parentID))children.set(n.parentID,[])
   children.get(n.parentID).push(n)
 }
 const vector=a=>Array.isArray(a)&&a.length===3&&a.every(Number.isFinite)
 for(const group of nodes){
   if(group.kind!=='group'||group.sourceId||!vector(group.localScale))continue
   const parts=children.get(group.id)
   if(!parts||parts.length<2||parts.some(n=>n.kind!=='shape'||!n.shape||n.sourceId||n.procedural||
     children.has(n.id)||![n.localPosition,n.localScale,n.localRotation].every(vector)))continue
   const members=parts.map(n=>signature([n.shape,n.localPosition,n.localScale,n.localRotation,n.parameters,
      n.modeling?.booleanRole,n.modeling?.repeat,n.modeling?.objectStyle])).sort()
   const key=signature([group.localScale,members])
   if(!groups.has(key))groups.set(key,{partCount:parts.length,groups:[]})
   groups.get(key).groups.push({id:group.id,name:group.name})
 }
 return [...groups.values()].filter(g=>g.groups.length>1)
}
