// Reports are produced only by Studio's detached Chisel state and registered
// camera passes. The caller supplies expectations, never measurements.
import {isModelNode} from '../../Viewfinder/Web/ChiselOriginal/assets/agent-groups.mjs'
const fail=message=>{throw Error(message)}
const text=s=>typeof s==='string'&&s.trim()
const distance=n=>Number.isFinite(n)&&n>=0
const version=1
export function newGate(){
 return {version,complete:true,passed:false,steps:[],views:[],issues:[],verified:[]}
}
export function missing(gate,code,error,context={}){
 gate.complete=false
 gate.issues.push({code,error,...context})
}
function unique(nodes,ref){
 const matches=nodes.filter(n=>n.id===ref||n.name===ref)
 if(!text(ref)||matches.length!==1)fail('对象不存在或不唯一 '+ref)
 return matches[0]
}
function children(nodes,group){
 const ids=new Set([group.id])
 for(const parent of ids)for(const n of nodes)if(n.parentID===parent)ids.add(n.id)
 return nodes.filter(n=>ids.has(n.id)&&isModelNode(n))
}
export async function geometryChecks(gate,nodes,regions,run,cameraIDs=[]){
 const call=async(name,args,context={})=>{
  try{
   const value=await run(name,args)
   if(!value||args?.id&&value.id!==args.id||args?.withinID&&value.withinID!==args.withinID)fail('对象不匹配')
   return value
  }catch(e){missing(gate,'check_error',name+' '+e.message,{...context,args})}
 }
 const supports=new Map()
 for(const {label,group,relations,nodeIDs=[]} of regions){
  const step={label,group,objects:[],relations:[]}
  gate.steps.push(step)
  try{
   const parent=unique(nodes.filter(n=>n.kind==='group'),group)
   step.groupID=parent.id
   step.objects=children(nodes,parent)
   if(!step.objects.length||nodeIDs.some(id=>!step.objects.some(n=>n.id===id)))fail('分组为空或对象不属于该组')
   if(!Array.isArray(relations))missing(gate,'missing_relations','缺少 relations',{label})
   if(!relations?.length){
    if(step.objects.length>1)missing(gate,'missing_pairs','多部件组需要声明物理关系',{label})
    for(const obj of step.objects)await inspect(obj)
   }else{
    const checked=new Set()
    for(const spec of relations){
     try{
      const a=unique(nodes,spec.id),b=unique(nodes,spec.with)
      if(!isModelNode(a)||!isModelNode(b)||a===b||!step.objects.some(n=>n.id===a.id||n.id===b.id))fail('关系须包含本组部件和另一对象')
      if(spec.kind==='clearance'){
       if(!distance(spec.minMeters)||spec.maxMeters!=null&&(!distance(spec.maxMeters)||spec.maxMeters<spec.minMeters))fail('净距范围无效')
      }else if(spec.kind!=='contact')fail('未知关系')
      await inspect(a,b,spec)
      checked.add(a.id);checked.add(b.id)
     }catch(e){missing(gate,'invalid_relation',e.message,{label,spec})}
    }
    // Also collect dimensions and neighbours of any undeclared members.
    for(const obj of step.objects)if(!checked.has(obj.id))await inspect(obj)
   }
   async function inspect(a,b,spec){
    const id=a.id,other=b?.id,context={label,id,with:other}
    const measure=await call('measure',other?{id,to:other}:{id},context)
    const contact=await call('contact',other?{id,with:other}:{id},context)
    const d=measure?.distanceMeters
    const row={...context,spec,measure,contact,distanceMeters:d}
    step.relations.push(row)
    if(!measure||!contact)return
    if(measure.size?.length!==3||!measure.size.every(distance)||!Array.isArray(contact.touching)||!Array.isArray(contact.intersecting))fail('尺寸或接触报告不完整')
    if(!other)return
    const meets=[...contact.touching,...contact.intersecting].some(n=>n.id===other)
    if(!distance(d)||measure.to?.id!==other||!distance(measure.to.surfaceGap)||(!meets&&contact.apart?.id!==other))fail('没有完整表面距离及接触结果')
    row.passed=spec.kind==='contact'?meets&&d<=.02:d>=spec.minMeters&&d<=(spec.maxMeters??Infinity)
    if(!row.passed)gate.issues.push({...context,code:spec.kind,distanceMeters:d,error:a.name+' / '+b.name+' 间距 '+Number(d.toFixed(6))+' m'})
    // A triangle intersection with a measured support reaching the ground
    // independently resolves a bounding-box floating warning, never a gap.
    if(spec.kind==='contact'&&meets&&d===0&&measure.box[1]>0){
     const base=await call('measure',{id:other},context)
     if(base?.box?.[1]<=0&&base.box[4]>=measure.box[1])supports.set(id,{base,measure,contact})
    }
   }
  }catch(e){missing(gate,'incomplete_step',e.message,{label,group})}
 }
 const layout=gate.layout=await call('check_layout')
 const cameras=gate.cameras=await call('check_cameras')
 if(!Array.isArray(layout?.extent)||layout.extent.length!==6||!layout.extent.every(Number.isFinite)||
  !['floating','buried','swallowed'].every(k=>Array.isArray(layout[k]))||Object.values(layout.omitted||{}).some(Boolean))
  missing(gate,'incomplete_layout','布局结果缺失或截断')
 else{
  for(const code of ['floating','buried','swallowed','shelves','scatters']){
   for(const finding of layout[code]||[]){
    const issue={code,...finding}
    let evidence
    if(code==='floating')evidence=supports.get(finding.id)
    if((code==='buried'||code==='swallowed')&&text(finding.id)&&text(finding.withinID)){
     const {id,withinID}=finding
     evidence=(await call('layout_separation',{id,withinID}))?.evidence
    }
    if(evidence)gate.verified.push({...issue,evidence})
    else gate.issues.push(issue)
   }
  }
 }
 if(!Array.isArray(cameras?.cameras)||!cameras.cameras.length||cameraIDs.some(id=>!cameras.cameras.some(c=>c.id===id)))missing(gate,'incomplete_cameras','缺少机位检查')
 else for(const c of cameras.cameras){
  for(const code of ['blockedBy','filledBy','underGroundBy','crowdedBy','walledIn'])
   if(c[code]!=null)gate.issues.push({code,cameraID:c.id,name:c.name,error:String(c[code])})
 }
}
export function finishGate(gate){
 gate.issues.forEach((v,i)=>v.issueID=String(i+1))
 gate.passed=gate.complete&&!gate.issues.length
 return gate
}

export function decide(api,p,note){
 const {gate,plan}=p
 if(gate?.version!==version||!gate.complete||gate.steps.length!==plan.regions.length||
    !gate.layout||!gate.cameras||!gate.views.length)fail('INCOMPLETE_CHECK 请补齐检查并重新 check。')
 const decision=JSON.parse(note)
 const {matched=[],exceptions=[],userChoice}=decision
 const left=new Set(plan.regions.map(r=>r.label))
 if(!text(decision.note)||!Array.isArray(matched)||!Array.isArray(exceptions))fail('请提供复核结论')
 for(const label of matched)if(!left.delete(label)||gate.issues.some(v=>v.label===label))fail('区域有偏差、重复或不存在 '+label)
 for(const {label,reason} of exceptions)if(!left.delete(label)||!text(reason))fail('例外原因缺失或标签错误 '+label)
 if(left.size)fail('缺少区域复核 '+[...left].join('、'))
 if(gate.passed&&!gate.issues.length)return decision
 const ids=userChoice?.issueIDs
 if(!text(userChoice?.reason)||!Array.isArray(ids)||ids.length!==gate.issues.length||gate.issues.some(v=>!ids.includes(v.issueID)))
  fail('UNRESOLVED_CHECK '+gate.issues.map(v=>v.code+' '+(v.error||v.name||v.id||'')).join('、'))
 // No MCP command can click the local confirmation. Retry the same receipt
 // after approval, and bind the decision to the full set of actual findings.
 if(p.confirmed!==note){
  api.confirm('保留这些白模偏差？',gate.issues.map(v=>[v.issueID,v.code,v.label,v.cameraID,v.name,v.error].filter(Boolean).join(' ')).join('、')+'。'+userChoice.reason,()=>{p.confirmed=note})
  fail('USER_CONFIRMATION_REQUIRED 请在 Studio 确认取舍后重试同一 accept。')
 }
 return decision
}
