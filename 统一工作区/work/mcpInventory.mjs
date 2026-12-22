// Bind the inventory to actual scene IDs at check time, including groups created
// after plan. A parent step may explicitly cover the parts of a nested object.
import {isModelNode} from '../../Viewfinder/Web/ChiselOriginal/assets/agent-groups.mjs'
import {missing} from './mcpGate.js'

export function inspectInventory(gate,nodes,plan){
 const regions=plan.regions.length
 gate.objectSteps=gate.steps.splice(regions)
 const steps=[...gate.steps,...gate.objectSteps]
 if(gate.steps.length!==regions||gate.objectSteps.length!==(plan.objects?.length||0))
   missing(gate,'missing_steps','登记项未全部检查。')
 const byID=new Map(nodes.map(n=>[n.id,n])), groups=new Map(), planned=new Set(), paired=new Set(), named=new Set()
 for(const [i,step] of steps.entries()){
   if(step.groupID)planned.add(step.groupID)
   for(const row of step.relations)if(row.spec&&row.measure&&row.contact){
     paired.add(row.id);paired.add(row.with)
   }
   for(const id of plan.regions[i]?.nodeIDs||[])named.add(id)
 }
 const inventory=gate.inventory={modelCount:0,groupCount:0,unplanned:[],ungrouped:[],unpaired:[]}
 for(const n of nodes){
   if(!isModelNode(n))continue
   inventory.modelCount++
   let parent=byID.get(n.parentID)
   const seen=new Set()
   while(parent&&parent.kind!=='group'&&!seen.has(parent.id)){
     seen.add(parent.id);parent=byID.get(parent.parentID)
   }
   if(parent?.kind!=='group'){inventory.ungrouped.push(n.id);continue}
   if(!groups.has(parent))groups.set(parent,[])
   groups.get(parent).push(n.id)
 }
 inventory.groupCount=groups.size
 if(inventory.ungrouped.length)missing(gate,'ungrouped_models','请将散落物件归入对应分组。',{nodeIDs:inventory.ungrouped})
 for(const [group,ids] of groups){
   const entry={groupID:group.id,name:group.name}
   const loose=ids.filter(id=>!paired.has(id))
   if(ids.length>1&&loose.length)inventory.unpaired.push({...entry,nodeIDs:loose})
   if(planned.has(group.id))continue
   const seen=new Set()
   let parent=byID.get(group.parentID)
   while(parent&&!planned.has(parent.id)&&!seen.has(parent.id)){
     seen.add(parent.id);parent=byID.get(parent.parentID)
   }
   if(planned.has(parent?.id)&&loose.every(id=>named.has(id)))continue
   inventory.unplanned.push({...entry,nodeIDs:ids})
   missing(gate,'unplanned_group','请在 regions 或 objects 登记该组并复核。',entry)
 }
 return inventory
}
