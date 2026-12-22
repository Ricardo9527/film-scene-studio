// Review belongs to a reference crop, a camera and a scene revision. The app
// owns the durable plan. Only a completed measurement can issue a receipt.
import {mkdtemp,readFile,writeFile,rm} from 'node:fs/promises';
import {tmpdir,endianness} from 'node:os';
import {join} from 'node:path';
import {Vector3,Quaternion} from '../Web/vendor/three.core.js';
import {isModelNode} from '../Web/ChiselOriginal/assets/agent-groups.mjs';
import {createUnprojector} from './alignment.mjs';
import {measureBlockout,resolveGroups} from './blockout-metrics.mjs';
import {decodePNG,cropComparison,writeVisual} from './blockout-visual.mjs';

const name={type:'string',minLength:1};
const list={type:'array',items:name,uniqueItems:true};
const object=(properties,required=Object.keys(properties))=>({type:'object',properties,required,additionalProperties:false});
const region=object({
  label:{...name,description:'One visible source landmark. Give separate labels to turns, roof planes and gaps.'},
  group:{...name,description:'Exact planned group name or ID. Plan the group before adding geometry.'},
  box:{type:'array',items:{type:'integer',minimum:0},minItems:4,maxItems:4,description:'Integer [x,y,width,height] on the calibrated crop, top left origin.'},
  surface:{type:'string',enum:['vertical','horizontal','slope','any']},
  nodeIDs:{...list,description:'Optional specific persistent model IDs that should be visible in this box.'}
},['label','group','box']);
export const reviewFields={
  action:{type:'string',enum:['source','plan','check','accept']},
  regions:{type:'array',minItems:1,items:region,description:'plan only. Complete inventory, replacing any previous plan.'},
  focus:{...name,description:'check only. Return this labeled region at original resolution side by side as an additional image.'},
  reviewID:name,matched:list,
  exceptions:{type:'array',items:object({label:name,reason:name}),description:'Reviewed deviations or uncertain estimates, with a specific reason for each.'},
  note:{...name,description:'accept only. State what you verified, including the unmarked areas, and any limitations.'}
};
export const reviewDescription='Local photo blockout workflow. source shows the calibrated crop. Before building, plan all visible masses from the PHOTO with named groups and pixel boxes. After each meaningful coarse group, check the original camera against actual geometry, depth, normals and object IDs. Inspect the PNG and missed areas. Correct the model and check again. Before detailing, accept the latest reviewID with note and each label exactly once in matched or exceptions. Does not render via Atlas.';
const allowed={source:[],plan:['regions'],check:['focus'],accept:['reviewID','note','matched','exceptions']};
const studioKeys={plan:['objects'],accept:['userChoice']};
const text=s=>typeof s==='string'&&s.trim().length>0;
function validateAction(args,studio){
  const keys=['revision','action',...allowed[args.action]];
  if(studio)keys.push(...(studioKeys[args.action]??[]));
  for(const key of Object.keys(args))if(!keys.includes(key))throw Error(args.action+' 不接受 '+key);
  if(args.action==='plan'){
    if(!args.regions?.length) throw Error('请先根据裁切原图列出全部预期体块。');
    const labels=new Set();
    for(const {label,group,box,nodeIDs=[]} of args.regions){
      if(!text(label)||label!==label.trim()||labels.has(label)||!text(group)||group!==group.trim()||
          box[2]<1||box[3]<1||!nodeIDs.every(text)) throw Error('区域名称须唯一，组名不能为空，宽高须为正整数。');
      labels.add(label);
    }
    if(args.objects!==undefined&&!Array.isArray(args.objects))throw Error('补充物件清单须为数组。');
    for(const item of args.objects??[]){
      const {label,group,relations}=item??{};
      if(!text(label)||label!==label.trim()||labels.has(label)||!text(group)||group!==group.trim()||
          !Array.isArray(relations)||Object.keys(item).some(k=>!['label','group','relations'].includes(k))) throw Error('补充物件须有唯一标签、组名和 relations，无需像素框。');
      labels.add(label);
    }
  }
}
function linear(s,n){
  const bytes=Buffer.from(s,'base64');
  if(bytes.length!==n*4) throw Error('深度数据与参考裁切尺寸不符。');
  if(endianness()!=='LE') bytes.swap32();
  return new Float32Array(bytes.buffer,bytes.byteOffset,n);
}
function image(data) {return {type:'image',mimeType:'image/png',data};}
function reply(info,images=[]){
  return {structuredContent:info,content:[{type:'text',text:JSON.stringify(info)},...images.map(image)]};
}
function samples({geometry,referenceDepthF32,regions}){
  const {width,height}=geometry.intrinsics, depth=linear(referenceDepthF32,width*height);
  const toWorld=createUnprojector(geometry);
  return regions.map(({label,box:[x,y,w,h]})=>{
    // Sample inside each region. Never average the foreground and background
    // at an occlusion, and never silently substitute the nearest valid ray.
    const points=[];
    for (const [a,b] of [[.5,.5],[.15,.15],[.85,.15],[.15,.85],[.85,.85]]){
      const u=x+Math.floor(w*a),v=y+Math.floor(h*b),z=depth[v*width+u];
      if(z>0 && Number.isFinite(z) && !points.some(p=>p.pixel[0]===u && p.pixel[1]===v))
        points.push({pixel:[u,v],z,world:toWorld(u,v,z)});
    }
    return {label,points};
  });
}
const key=id=>'#'+id.toString(16).padStart(6,'0');
function idLayer(bytes,width,height,idMap){
  const im=decodePNG(bytes);
  if(im.width!==width||im.height!==height) throw Error('物体 ID 与标定尺寸不符。');
  const ids=new Uint32Array(width*height), known=new Set(Object.keys(idMap).map(k=>parseInt(k.slice(1),16)));
  for(let i=0,j=0;i<ids.length;i++,j+=3){
    const v=im.rgb[j]*65536+im.rgb[j+1]*256+im.rgb[j+2];
    if(v && !known.has(v)) throw Error('物体 ID 与采集色表不匹配，请重新采集。');
    ids[i]=v;
  }
  return ids;
}

// Keep image bytes and the complete identity list out of text responses.
function status(r) {
  const {projectID,sessionID,revision,sceneRevision,referenceID,cameraID,blockout}=r;
  return {projectID,sessionID,revision,sceneRevision,referenceID,cameraID,blockout,...(r.objects&&{objects:r.objects})};
}
const rounded=(_,v)=>typeof v==='number'?Number(v.toFixed(4)):v;
export async function inspectCapture(r,focus,signal) {
  const {geometry,width,height,idMap,nodes,reviewID}=r;
  if(!text(reviewID)||!r.regions?.length||!Array.isArray(nodes)||!idMap||
      r.depthFormat!=='float32-le-camera-z-metres'||r.rowOrder!=='top-to-bottom')
    throw Error('视觉校准采集不完整。请检查应用和适配器版本。');
  const target=focus && r.regions.find(region=>region.label===focus);
  if(focus && !target) throw Error('没有名为 '+focus+' 的区域，先用 source 查看清单。');
  const {intrinsics,extrinsics}=geometry;
  const photo=Buffer.from(r.cropPNG,'base64'), model=Buffer.from(r.rgbPNG,'base64'), idImage=Buffer.from(r.idPNG,'base64');
  const ids=idLayer(idImage,width,height,idMap);
  const up=new Vector3(0,1,0).applyQuaternion(new Quaternion(...extrinsics.quaternion).normalize().invert()).toArray();
  const codes=new Map(Object.entries(idMap).map(([k,v])=>[v,parseInt(k.slice(1),16)]));
  const metrics=measureBlockout({width,height,intrinsics,up,ids,
    reference:linear(r.referenceDepthF32,width*height),model:linear(r.depthF32,width*height),
    regions:r.regions.map(({nodeIDs=[],...region})=>({...region,expectedIDs:nodeIDs.map(n=>codes.get(n)).filter(Boolean)}))});
  resolveGroups(r,metrics.regions);
  signal?.throwIfAborted();
  const directory=await mkdtemp(join(tmpdir(),'film-scene-review-'));
  try{
    const {summary,regions}=metrics;
    const {report,overview}=await writeVisual({directory,width,height,photo,model,idImage,idMap,...metrics});
    const manifest=join(directory,'measurements.json');
    await writeFile(manifest,JSON.stringify({...status(r),camera:r.camera,reviewID,idMap,nodes,summary,regions,gate:r.gate},rounded,2));
    const images=[(await readFile(overview)).toString('base64')];
    if(target)images.push(cropComparison({photo,model,width,height,box:target.box}).toString('base64'));
    const names=new Map(nodes.map(n=>[n.id,n.name]));
    const compact=regions.map(({visibleObjects,visibleIDs,expectedIDs,missingExpectedIDs,...area})=>({
      ...area,visible:visibleObjects.slice(0,3).map(({id,pixels})=>({nodeID:idMap[key(id)],name:names.get(idMap[key(id)]),pixels}))
    }));
    const {suspectTiles,visibleObjects,visibleIDs,...global}=summary;
    const weight=t=>t.referencePixels*Math.max(t.missingFraction,t.farFraction,t.nearFraction,t.normalMismatchFraction);
    const outside=[...suspectTiles].sort((a,b)=>weight(b)-weight(a));
    const result={...status(r),reviewID,width,height,report,overview,manifest,gate:r.gate,regions:compact,summary:global,
      unmarked:{count:outside.length,examples:outside.slice(0,5)},
      next:r.gate&&!r.gate.passed?'请逐项查看 gate.issues，修正后重新 check。': '按原图逐区检查，并查看未标注区域。修正后用新 revision 再 check。全部核对后用 accept，异常项须说明原因。'};
    signal?.throwIfAborted();
    return reply(JSON.parse(JSON.stringify(result,rounded)),images);
  }catch(e){
    await rm(directory,{recursive:true,force:true});throw e;
  }
}

// Issued only after both the report and overview are complete. A fresh
// connection has to check again; the host independently verifies the revision.
let latest;
function decision({revision,reviewID,note,matched=[],exceptions=[],userChoice},studio){
  if(!latest || reviewID!==latest.reviewID || revision!==latest.revision)
    throw Error('STALE_REVISION 请先对当前布景执行 check 并查看校准报告。');
  if(studio&&(!latest.gate?.complete||latest.gate.version!==1))throw Error('INCOMPLETE_CHECK 请使用新版 Studio 完成检查。');
  if(studio&&!latest.gate.passed&&!userChoice)throw Error('UNRESOLVED_CHECK '+latest.gate.issues.map(i=>i.code).join('、'));
  if(!text(note)) throw Error('请说明对原图和未标注部分的检查结论。');
  const pending=new Map(latest.areas);
  for(const label of matched){
    if(!pending.has(label))throw Error('未知或重复的区域 '+label);
    if(pending.get(label).length)throw Error(label+' 存在偏差，请先修正并复核，或在 exceptions 中说明保留原因。');
    pending.delete(label);
  }
  for(const {label,reason} of exceptions){
    if(!pending.delete(label)||!text(reason))throw Error('请逐项说明偏差，检查重复或缺失的标签 '+label);
  }
  if(pending.size)throw Error('尚未核对 '+[...pending.keys()].join('、'));
  return JSON.stringify({note,matched,exceptions,userChoice});
}
export async function reviewBlockout(args,desktop,signal,studio=false){
  validateAction(args,studio);
  const {action,revision,regions,reviewID,focus}=args;
  const request={action,revision};
  // Keep non-Studio adapters independent of the optional planning module.
  const planner=studio&&action==='plan'?await import('./blockout-guidance.mjs'):null;
  if(action==='plan'){
    request.regions=regions;
    if(studio&&args.objects)request.objects=args.objects;
  }
  if(action==='accept')Object.assign(request,{reviewID,note:decision(args,studio)});
  if(action==='check'||action==='plan')latest=null;
  const r=await desktop('blockout_visual_review',request,signal);
  if(action==='check'){
    const response=await inspectCapture(r,focus,signal);
    if(studio&&(r.gate?.version!==1||r.gate.steps?.length!==r.regions.length||!Array.isArray(r.gate.issues)||
       (r.gate.objectSteps?.length??0)!==(r.objects?.length??0)||
       r.gate.complete&&(!r.gate.layout||!r.gate.cameras||!r.gate.views?.length)||
       r.gate.passed!==(r.gate.complete&&!r.gate.issues.length)))
      throw Error('INCOMPLETE_CHECK Studio 未返回新版完整检查，请更新应用。');
    latest={reviewID:r.reviewID,revision:r.revision,gate:r.gate,areas:response.structuredContent.regions.map(v=>[v.label,v.reasons])};
    if(boundary?.scope===scope(r))markReviewed(boundary,r.nodes,studio);
    return response;
  }
  if(action==='accept') { latest=null;return reply({...status(r),next:'可以针对已复核的布局添加细节。大体块有变时重新检查。'}); }
  const {intrinsics,extrinsics}=r.geometry;
  const info={...status(r),intrinsics,extrinsics,regions:r.regions};
  if(action==='source')return reply({...info,next:studio?'用 get_film_scene_alignment_sources 查看辅助原图，传 revision 和 frameNumbers。按主图与辅助机位用 plan 登记 regions、objects 和物理关系。先核对一个样件，再复制。':'先在这张裁切原图上确定主要体量、屋面、接点及遮挡，再用 plan 提交完整清单。'},[r.cropPNG]);
  latest=null;
  if(studio&&((r.objects?.length??0)!==(args.objects?.length??0)||
     args.objects?.some(({label,group},i)=>r.objects[i].label!==label||r.objects[i].group!==group)))
    throw Error('INCOMPLETE_PLAN Studio 未返回完整补充清单，请核对应用版本和当前计划。');
  info.samples=samples(r);
  const previous=boundary?.scope===scope(r)?boundary.categories:[];
  arm(r);
  if(planner){
    info.modelingGuidance=planner.modelingGuidance([...r.regions,...(r.objects??[])],r.nodes,previous);
    boundary.categories=info.modelingGuidance.categories;
  }
  return reply({...info,next:'先创建清单中的具名组，再在组内搭体块。每个主要区域完成后用 check 检查，不要逐件采集。'});
}


// On a full readback Studio checks each newly populated group once. A
// single report covers all regions if several were built in the same batch.
function scope({projectID,sessionID,blockout}){
  return JSON.stringify([projectID,sessionID,blockout?.referenceID,blockout?.cameraID]);
}
let boundary;
function arm(r){
  boundary={scope:scope(r),groups:new Set(r.regions.map(v=>v.group)),fired:false,seen:new Set()};
}
function populatedGroups(nodes,groups,studio){
  const byID=new Map(nodes.map(n=>[n.id,n]));
  // Studio tracks every populated ancestor by ID, including unplanned
  // subgroups. Legacy adapters wait for the named inventory to fill.
  const seen=new Set(),populated=new Set();
  for(const n of nodes){
    if(!isModelNode(n))continue;
    let parent=byID.get(n.parentID);
    while(parent&&!seen.has(parent.id)){
      seen.add(parent.id);
      if(parent.kind==='group'){
        if(studio||groups.has(parent.id))populated.add(parent.id);
        if(!studio&&groups.has(parent.name))populated.add(parent.name);
        if(!studio&&populated.size===groups.size)return populated;
      }
      parent=byID.get(parent.parentID);
    }
  }
  return populated;
}
function markReviewed(current,nodes,studio){
  current.seen=populatedGroups(nodes,current.groups,studio);
  current.fired=!studio&&current.seen.size===current.groups.size;
}
export async function onSceneRead(scene,args,desktop,signal,studio=false){
  const block=scene.blockout;
  if(!block?.ready || block.visualReview?.stage!=='coarse' || args.selectedOnly || args.nodeIDs || scene.dirty) return;
  const id=scope(scene);
  if(latest?.revision===scene.revision || (boundary?.scope===id && (boundary.busy||boundary.fired&&!args.review)))return;
  try{
    if(boundary?.scope!==id){
      // Reconnect or reopen. Retrieve the original inventory, never infer it
      // from the current set of objects (which could be incomplete).
      const source=await desktop('blockout_visual_review',{action:'source',revision:scene.revision},signal);
      if(scope(source)!==id)throw Error('STALE_REVISION 校准来源已改变。');
      arm(source);
    }
    const current=boundary;
    if(current.busy)return;
    if(!args.review){
      const present=populatedGroups(scene.nodes,current.groups,studio);
      if(studio){
        const added=[...present].some(g=>!current.seen.has(g));
        current.seen=present;
        if(!added)return;
      }else if(present.size!==current.groups.size)return;
    }
    current.busy=true;
    try{
      const checked=await reviewBlockout({action:'check',revision:scene.revision},desktop,signal,studio);
      markReviewed(current,scene.nodes,studio);
      scene.layoutReview=checked.structuredContent;
      return checked.content.filter(p=>p.type==='image');
    }finally{current.busy=false;}
  }catch(e){
    // A failed capture must leave the readback usable so the agent can fix
    // a moved camera. Do not mark the plan as accepted or reuse an old ID.
    signal?.throwIfAborted();
    if(!studio&&boundary?.scope===id)boundary.fired=true;
    scene.layoutReview={error:e.message,next:'检查原机位和当前修订，再调用 review_film_scene_blockout 的 check。'};
  }
}
