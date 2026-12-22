// Studio uses the same calibrated RUB frame for the point cloud, samples,
// alignment, and off-screen geometry. Only the durable plan belongs to S.
import * as T from '@film/vendor/three.module.js'
import {base64,calibration,imageOf,readURL,resizedCamera} from './resources.js'
import {placedCamera,sceneDepthBytes} from './media-depth.js'
import {deg,forward,location,outputOf,vec} from './core.js'
import {createUnprojector} from '../../Viewfinder/MCP/alignment.mjs'

import {measureBlockout,resolveGroups} from '../../Viewfinder/MCP/blockout-metrics.mjs'
import {inspectInventory} from './mcpInventory.mjs'
import {newGate,missing,geometryChecks,finishGate,decide} from './mcpGate.js'

const accepted=new WeakMap(),pending=new WeakMap(),statsCache=new WeakMap(),sourceSeen=new WeakMap()
const depthFormat='float32-le-camera-z-metres',rowOrder='top-to-bottom'
const f32=data=>base64(new Uint8Array(data.buffer,data.byteOffset,data.byteLength))
const fail=message=>{throw Error(message)}
const png=canvas=>{
 const data=canvas?.toDataURL('image/png')
 if(!data?.startsWith('data:image/png;base64,'))fail('无法导出 PNG，请检查视图及尺寸。')
 return data.split(',')[1]
}
function bitmap(w,h){
 const el=document.createElement('canvas')
 el.width=w;el.height=h
 return el
}
function raster(width,height,gray){
 const canvas=bitmap(width,height),ctx=canvas.getContext('2d'),pixels=ctx.createImageData(width,height)
 for(let i=0,j=0;i<width*height;i++,j+=4){
   pixels.data[j]=pixels.data[j+1]=pixels.data[j+2]=gray(i)
   pixels.data[j+3]=255
 }
 ctx.putImageData(pixels,0,0)
 return png(canvas)
}
const nodes=api=>(api.S.models||[]).map(({id,name,kind,role,parentId})=>({id,name,kind,role,parentID:parentId??null}))
const info=(api,revision)=>({projectID:api.project.id,sessionID:api.S.id,sceneID:api.S.id,revision})
const byID=(api,id)=>id&&api.S.cams.find(c=>c.identity===id||c.id===id||c.chiselCamera?.node?.id===id)||fail('未知机位 '+id)
function resolvePhoto(api,{cameraID,assetID}){
 let camera=cameraID?byID(api,cameraID):null
 if(!camera&&assetID){
   let found=api.S.cams.filter(c=>c.asset===assetID)
   if(!found.length)found=api.S.cams.filter(c=>c.history?.includes(assetID))
   if(found.length!==1)fail('照片未绑定当前场景或存在多个机位，请指定 cameraID。')
   camera=found[0]
 }
 camera??=api.eye()||api.cam(api.S.last)
 if(!camera)fail('请指定 cameraID 或 assetID，当前未选中照片机位。')
 if(assetID&&camera.asset!==assetID&&!camera.history?.includes(assetID))fail('版本不属于指定机位。')
 const asset=api.asset(assetID||camera.asset)
 if(!asset?.url||asset.kind!=='photo')fail('机位 '+camera.id+' 没有关联照片。')
 const placement=placedCamera(asset,camera)
 return {camera,asset,placement}
}
function binding({camera:c,asset:a,placement:p}){
 return {cameraID:c.id,identity:c.identity,assetID:a.id,activeAssetID:c.asset,
   crop:a.crop??null,K:a.K??a.frame?.K??null,pose:p.pose,scale:p.scale,originalPose:a.pose,
   width:a.width,height:a.height,sourceTime:a.time}
}
function matches(api,plan){
 try{
   const entry=resolvePhoto(api,plan)
   return !!entry.asset.exr&&JSON.stringify(binding(entry))===plan.binding
 }catch{return false}
}
export function blockoutState(api){
 const b=api.S.mcpBlockout
 if(!b)return null
 const {mode,referenceID,cameraID,assetID,cameraIDs}=b
 const ready=mode!=='photo'||!!b.binding&&matches(api,b)
 const valid=!!b.acceptance&&accepted.get(api.S)===subject(api.S)
 const stage=!ready?'required':valid?'accepted':b.regions?.length?'coarse':'source'
 return {mode,ready,requiresGroup:true,referenceID,cameraID,assetID,cameraIDs,
   ...(mode==='photo'?{visualReview:{stage,regions:b.regions?.length||0,objects:b.objects?.length||0,reviewID:valid?b.acceptance.reviewID:undefined}}:{})}
}
export {blockoutState as getBlockout}

function frame(api,entry){
 const {asset:a,placement:p}=entry
 const k=a.K||a.frame?.K
 if(!a.exr||!a.pose||!k)fail('REFERENCE_DEPTH_REQUIRED 照片缺少 EXR、内参或位姿。')
 if(![k.width,k.height].every(v=>Number.isSafeInteger(v)&&v>0)||!(k.fx>0&&k.fy>0)||
    ![k.fx,k.fy,k.cx,k.cy,p.scale,...location(p.pose),p.pose.yaw,p.pose.pitch,p.pose.roll].every(Number.isFinite))
   fail('无效的照片标定或机位。')
 const f=api.frameFor(p)
 if(!f||f.d.length!==k.width*k.height||f._scale!==p.scale||
    !['width','height','fx','fy','cx','cy'].every(key=>k[key]===f.K[key]))fail('深度尺寸、标定或机位比例不匹配。')
 return f
}
function stats(d){
 if(statsCache.has(d))return statsCache.get(d)
 const valid=d.filter(v=>v>0&&Number.isFinite(v)).sort()
 if(!valid.length)fail('没有有效深度。')
 const p=t=>valid[Math.floor((valid.length-1)*t)]
 const result={validPixels:valid.length,totalPixels:d.length,min:p(0),p05:p(.05),median:p(.5),p95:p(.95),max:p(1)}
 statsCache.set(d,result)
 return result
}
function sampleDepth(f,requested){
 const {width:w,height:h}=f.K,world=createUnprojector(f.c)
 const sample=([x,y])=>{
   if(!Number.isInteger(x)||!Number.isInteger(y)||x<0||x>=w||y<0||y>=h)fail('采样像素越界。')
   const z=f.d[y*w+x]
   return z>0&&Number.isFinite(z)?{pixel:[x,y],z,world:world(x,y,z)}:{pixel:[x,y],z:null,world:null}
 }
 if(requested)return requested.map(sample)
 const samples=[]
 // Match BlockoutDepthGeometry's 9 × 7 tiles. Explicit pixels are never moved.
 for(let y=0;y<7;y++)for(let x=0;x<9;x++){
   const u=Math.floor((x+.5)*w/9),v=Math.floor((y+.5)*h/7)
   let point=sample([u,v])
   if(!point.z){
     let best=Infinity
     for(let j=Math.floor(y*h/7);j<Math.floor((y+1)*h/7);j++)
       for(let i=Math.floor(x*w/9);i<Math.floor((x+1)*w/9);i++){
         const dist=(u-i)**2+(v-j)**2
         if(dist<best&&f.d[j*w+i]>0){best=dist;point=sample([i,j])}
       }
   }
   if(point.z)samples.push(point)
 }
 return samples
}
function description(api,entry,f,requested){
 const {camera:c,asset:a,placement:p}=entry,{width,height,fy}=f.K,depthStats=stats(f.d)
 const from=location(p.pose),lookAt=vec(from).addScaledVector(forward(p.pose),depthStats.median).toArray()
 return {cameraID:c.id,identity:c.identity,assetID:a.id,name:c.name,enabled:c.enabled,scale:p.scale,
   crop:a.crop??null,originalCamera:{intrinsics:f.K,extrinsics:calibration(a.pose).extrinsics},
   savedCamera:calibration(c.pose,width,height),...f.c,
   camera:{from,lookAt,roll:p.pose.roll,fov:deg(2*Math.atan(height/(2*fy))),aspect:width/height},
   depthStats,hasConfidence:!!f.confidence,samples:sampleDepth(f,requested)}
}
async function calibratedImage(a,k){
 const image=await imageOf(a)
 const w=image.naturalWidth,h=image.naturalHeight
 if(!w||!h||Math.abs(w*k.height-h*k.width)>Math.max(k.width,k.height))fail('照片与 EXR 的画幅不匹配，需重新核对裁切。')
 return image
}
async function crop(a,k,width=k.width,height=k.height){
 const image=await calibratedImage(a,k),canvas=bitmap(width,height)
 canvas.getContext('2d').drawImage(image,0,0,width,height)
 return png(canvas)
}
async function exportAsset({asset:a,placement:p},f,asset){
 if(!asset)return {}
 let assetData,assetMimeType='image/png'
 if(asset==='original'){
   const bytes=await readURL(a.url)
   assetData=base64(bytes)
   assetMimeType=bytes[0]===255?'image/jpeg':bytes[0]===137?'image/png':bytes[0]===82?'image/webp':'application/octet-stream'
 }else if(asset==='crop')assetData=await crop(a,f.K)
 else if(asset==='raw'){assetData=f32(f.d);assetMimeType='application/octet-stream'}
 else if(asset==='linear'){assetData=base64(sceneDepthBytes(a,f,p));assetMimeType='image/x-exr'}
 else if(asset==='depth'){
   const {p05,p95}=stats(f.d),span=Math.log(p95/p05)||1
   assetData=raster(f.K.width,f.K.height,i=>f.d[i]>0?Math.max(1,255-254*Math.log(f.d[i]/p05)/span):0)
 }else fail('未知参考资源。')
 return {asset,assetData,assetMimeType}
}
async function findImage(api,imageData){
 const matches=[]
 for(const c of api.S.cams){
   for(const id of new Set([c.asset,...(c.history||[])])){
     const asset=api.asset(id)
     if(asset?.url&&base64(await readURL(asset.url))===imageData)matches.push({cameraID:c.id,assetID:id})
   }
 }
 if(matches.length>1)fail('同一照片对应多个机位或版本，请用 cameraID 和 assetID 指定。')
 return matches[0]
}
function storePlan(api,scene,plan){
 if(scene!==api.S)fail('STALE_REVISION 场景已变化。')
 if(JSON.stringify(scene.mcpBlockout)!==JSON.stringify(plan)){
   const old=scene.mcpBlockout
   if(old?.binding&&old.referenceID!==plan.referenceID){
     // Keep a lightweight index, never duplicate image data or carry an
     // acceptance from a previous working camera into a different plan.
     const {referenceID,cameraID,cameraIDs,assetID,binding}=old
     scene.mcpReferences??={}
     scene.mcpReferences[referenceID]={referenceID,cameraID,cameraIDs,assetID,binding}
   }
   scene.mcpBlockout=plan
   pending.delete(scene);accepted.delete(scene);sourceSeen.delete(scene)
 }
 return blockoutState(api)
}
async function prepare(api,args){
 const {mode,revision,confirmModeChange,asset,imageData,samples}=args,scene=api.S,old=scene.mcpBlockout
 const result={...info(api,revision),mode,status:'ready',ready:true,estimatedCredits:0}
 if(!['text','style','photo'].includes(mode))fail('请选择 photo、text 或 style。')
 if(mode!=='photo'){
   if(['cameraID','cameraIDs','assetID','asset','referenceID','path','imageData','samples','confirmPaid'].some(k=>args[k]!=null&&args[k]!==false))fail('文字、风格任务不接受照片参数。')
   if(old?.mode==='photo'&&!confirmModeChange)fail('请先确认放弃照片还原约束。')
   return {...result,blockout:storePlan(api,scene,{mode})}
 }
 if(args.confirmPaid)fail('Studio 照片准备只复用本地数据，不会提交估深。')
 let {cameraID,assetID,referenceID}=args,cached
 if(referenceID){
   cached=referenceID===old?.referenceID?old:scene.mcpReferences?.[referenceID]
   if(!cached?.binding||!matches(api,cached))fail('REFERENCE_CALIBRATION_MISMATCH 参考已失效，请重新选择照片。')
   cameraID??=cached.cameraID;assetID??=cached.assetID
 }
 if(args.path&&!imageData)fail('需要原图数据以核对工程内照片。')
 function quote(reason){
   const plan={mode,cameraID,assetID,referenceID:crypto.randomUUID()}
   return {...result,...plan,status:'needsConfirmation',ready:false,estimatedCredits:2,reason,submitted:false,blockout:storePlan(api,scene,plan)}
 }
 if(imageData&&!cameraID&&!assetID){
   const found=await findImage(api,imageData)
   if(!found)return quote('场景没有相同原图，需先在 Studio 导入照片并完成估深。')
   ;({cameraID,assetID}=found)
 }
 const entry=resolvePhoto(api,{cameraID,assetID}),{camera:c,asset:a}=entry
 cameraID=c.id;assetID=a.id
 if(imageData&&base64(await readURL(a.url))!==imageData)fail('照片与请求的版本不一致。')
 if(!a.exr)return quote('缺少线性深度，请先在 Studio 完成估深。')
 const key=JSON.stringify(binding(entry)),f=frame(api,entry)
 if(referenceID&&cached.binding!==key)fail('referenceID 与所选照片不匹配。')
 const primary=description(api,entry,f,samples)
 const ids=args.cameraIDs??scene.cams.filter(x=>x.enabled&&x.asset&&x!==c).map(x=>x.id)
 const auxiliary=[...new Set(ids.map(id=>byID(api,id)))].filter(x=>x!==c)
 const references=await Promise.all(auxiliary.map(async camera=>{
   try{
     const other=resolvePhoto(api,{cameraID:camera.id}),r=frame(api,other)
     await calibratedImage(other.asset,r.K)
     return {ready:true,...description(api,other,r,samples??[[Math.floor(r.K.width/2),Math.floor(r.K.height/2)]])}
   }catch(error){
     if(args.cameraIDs)throw error
     return {cameraID:camera.id,assetID:camera.asset,ready:false,reason:error.message}
   }
 }))
 await calibratedImage(a,f.K)
 const exported=await exportAsset(entry,f,asset)
 const previous=cached??Object.values(scene.mcpReferences||{}).find(r=>r.binding===key)
 const plan=old?.binding===key?{...old}:{mode,referenceID:previous?.referenceID??crypto.randomUUID(),cameraID,assetID,binding:key}
 plan.cameraIDs=auxiliary.map(x=>x.id)
 if(!matches(api,plan))fail('STALE_REVISION 参考照片已改变。')
 return {...result,...primary,...exported,referenceID:plan.referenceID,cached:true,reusedStudio:true,
   observer:api.nowCam(),references,depthFormat,rowOrder,world:'RUB, Y up, metres. Pixel centres at (x+0.5, y+0.5).',
   blockout:storePlan(api,scene,plan)}
}

// The projection must preserve the calibrated optical centre even when only
// the raster size changes. A generic aspect-ratio reset loses this shift.
function renderCamera({intrinsics:k,extrinsics:e}){
 const c=new T.PerspectiveCamera(),n=.01
 c.position.fromArray(e.position);c.quaternion.fromArray(e.quaternion).normalize()
 c.aspect=k.width/k.height;c.near=n;c.far=1e5;c.fov=deg(2*Math.atan(k.height/(2*k.fy)))
 c.projectionMatrix.makePerspective(-n*k.cx/k.fx,n*(k.width-k.cx)/k.fx,n*k.cy/k.fy,-n*(k.height-k.cy)/k.fy,n,c.far)
 c.projectionMatrixInverse.copy(c.projectionMatrix).invert()
 c.updateMatrixWorld()
 return c
}
function draw(api,camera,width,height,pass='rgb'){
 const result=api.capture({}, {layer:'geo',camera,width,height,pass,refs:[]})
 if(!result)fail('当前场景没有可供拍摄的几何体或 WebGL 上下文。')
 return result
}
// Studio's usual ID pass is a colour preview. Give each owner an exact,
// collision-free byte code for this draw and restore every material variant.
function idPass(api,camera,w,h){
 const idMap={},codes=new Map(),restore=[]
 const solid=api.stage.solid
 if(api.S.ground)idMap['#264b78']='ground'
 let code=0
 try{
   for(const [mesh,part] of solid.parts){
     if(part.operand)continue
     let owner=mesh
     while(owner&&!owner.userData.id)owner=owner.parent
     const id=owner?.userData.id||fail('几何对象缺少稳定 ID。')
     if(!codes.has(id)){
       if(++code===0x264b78)code++
       if(code>0xffffff)fail('对象数量超出 RGB 编码范围。')
       codes.set(id,code);idMap['#'+code.toString(16).padStart(6,'0')]=id
     }
     for(const mat of [part.idMat,part.variants?.get(part.idMat)].filter(Boolean)){
       restore.push([mat,mat.color.clone()])
       mat.color.setHex(codes.get(id))
     }
   }
   return {idCanvas:draw(api,camera,w,h,'id'),idMap}
 }finally{
   for(const [mat,color] of restore)mat.color.copy(color)
 }
}
function validateSize(api,width,height){
 const context=api.stage.gl?.getContext()
 if(!context)fail('需要可用的 WebGL 上下文。')
 const limit=Math.min(context.getParameter(context.MAX_TEXTURE_SIZE),context.getParameter(context.MAX_RENDERBUFFER_SIZE))
 if(![width,height].every(v=>Number.isSafeInteger(v)&&v>0&&v<=limit))fail('采集尺寸无效，当前 WebGL 单边上限 '+limit+' 像素。')
}
function layers(api,geometry){
 const {width,height}=geometry.intrinsics,camera=renderCamera(geometry)
 validateSize(api,width,height)
 const rgbPNG=png(draw(api,camera,width,height))
 const {depth}=draw(api,camera,width,height,'depth'),{idCanvas,idMap}=idPass(api,camera,width,height)
 return {width,height,geometry,camera:geometry,rgbPNG,depthF32:f32(depth),depthFormat,rowOrder,
   maskPNG:raster(width,height,i=>depth[i]>0?255:0),idPNG:png(idCanvas),idMap}
}
async function captureLayers(api,args){
 const c=byID(api,args.cameraID),assetID=args.iterationID??c.asset
 const entry=assetID?resolvePhoto(api,{cameraID:c.id,assetID}):null
 const k=entry?.asset.K||entry?.asset.frame?.K||outputOf(api.S)
 if((args.width==null)!==(args.height==null))fail('宽高需同时指定。')
 const width=args.width??k.width,height=args.height??k.height
 validateSize(api,width,height)
 const camera=calibration(entry?.placement.pose||c.pose,width,height)
 let ref={}
 if(entry&&k.fx){
   camera.intrinsics=resizedCamera(k,width,height)
   ref={referenceData:await crop(entry.asset,k,width,height),referenceType:'image/png',
     sourceWidth:k.width,sourceHeight:k.height,referenceScale:[width/k.width,height/k.height]}
 }
 return {...info(api,args.revision),cameraID:c.id,iterationID:assetID,...ref,...layers(api,camera)}
}
async function alignment(api,{revision,frameNumbers}){
 const scene=api.S
 const frames=await Promise.all(frameNumbers.map(async frameNumber=>{
   const c=scene.cams[frameNumber-1]
   if(!c||!Number.isSafeInteger(frameNumber))fail('无效的机位序号。')
   const entry=resolvePhoto(api,{cameraID:c.id}),f=frame(api,entry)
   const image=await calibratedImage(entry.asset,f.K)
   const source=await exportAsset(entry,f,image.naturalWidth===f.K.width&&image.naturalHeight===f.K.height?'original':'crop')
   return {frameNumber,cameraID:c.id,assetID:c.asset,name:c.name,camera:f.c,
     imageData:source.assetData,mimeType:source.assetMimeType,depthF32:f32(f.d)}
 }))
 if(scene!==api.S)fail('STALE_REVISION')
 return {...info(api,revision),frames}
}
// Evaluate the actual ID/depth passes here, before serializing the report.
// Adapter files are for inspection only and cannot supply an acceptance.
function inspectView(gate,api,entry,f,regions,primary){
 const {width,height}=f.K,camera=renderCamera(f.c),cameraID=entry.camera.id
 validateSize(api,width,height)
 const {depth}=draw(api,camera,width,height,'depth')
 const {idCanvas,idMap}=idPass(api,camera,width,height)
 const pixels=idCanvas.getContext('2d').getImageData(0,0,width,height).data
 const ids=new Uint32Array(width*height)
 const codes=new Map(Object.entries(idMap).map(([k,v])=>[v,parseInt(k.slice(1),16)]))
 const known=new Set(codes.values())
 for(let i=0,j=0;i<ids.length;i++,j+=4){
   const code=pixels[j]*65536+pixels[j+1]*256+pixels[j+2]
   if(code&&!known.has(code))fail('对象 ID 与色表不匹配。')
   ids[i]=code
 }
 const up=new T.Vector3(0,1,0).applyQuaternion(camera.quaternion.clone().invert()).toArray()
 const {summary,regions:areas}=measureBlockout({width,height,intrinsics:f.K,reference:f.d,model:depth,ids,up,
   regions:regions.map(({nodeIDs=[],...region})=>({...region,expectedIDs:nodeIDs.map(n=>codes.get(n)).filter(Boolean)}))})
 resolveGroups({nodes:nodes(api),regions,idMap},areas)
 const {visibleObjects,visibleIDs,suspectTiles,...stats}=summary
 gate.views.push({cameraID,assetID:entry.asset.id,primary,...stats,suspectTiles,
   regions:areas.map(({visibleObjects,visibleIDs,...area})=>area)})
 function issue(area,label){
   if(!area.reasons.length)return
   const context={cameraID,label,reasons:area.reasons}
   if(area.reasons.some(r=>['no_reference','no_normals','group_missing','group_ambiguous','missing_expected_ids'].includes(r)))
     missing(gate,'incomplete_view',area.reasons.join(', '),context)
   else gate.issues.push({code:'visual',...context,error:area.reasons.join(', ')})
 }
 issue(summary)
 for(const area of areas)issue(area,area.label)
 if(suspectTiles.length)gate.issues.push({code:'visual_tiles',cameraID,error:suspectTiles.length+' 个未标注区域存在偏差'})
 if(primary)return {width,height,geometry:f.c,camera:f.c,rgbPNG:png(draw(api,camera,width,height)),depthF32:f32(depth),
   depthFormat,rowOrder,maskPNG:raster(width,height,i=>depth[i]>0?255:0),idPNG:png(idCanvas),idMap}
}
function subject(scene){
 return JSON.stringify([scene.models,scene.modelSolo,scene.ground,scene.cams,scene.paths,scene.mcpModelState,scene.mcpBlockout])
}
async function review(api,args,reviewGeometry,currentRevision){

 const {action,revision}=args,scene=api.S,plan=scene.mcpBlockout
 if(plan?.mode!=='photo'||!blockoutState(api)?.ready)fail('REFERENCE_DEPTH_REQUIRED 请重新准备参考照片及标定。')
 const {referenceID,cameraID}=plan,entry=resolvePhoto(api,plan),f=frame(api,entry)
 const result={...info(api,revision),referenceID,cameraID,geometry:f.c}
 const original=subject(scene)
 const current=()=>{
   if((currentRevision&&currentRevision()!==revision)||subject(scene)!==original||api.S!==scene||scene.mcpBlockout!==plan||!matches(api,plan))fail('STALE_REVISION')
 }
 if(action==='source'){
   result.cropPNG=await crop(entry.asset,f.K)
   current();sourceSeen.set(scene,referenceID)
 }else if(action==='plan'){
   if(sourceSeen.get(scene)!==referenceID)fail('请先执行 source 查看当前裁切的原图。')
   const labels=new Set()
   if(!args.regions?.length)fail('请指定标注区域。')
   for(const {label,box,group} of args.regions){
     const [x,y,w,h]=box
     if(box.length!==4||!label.trim()||!group.trim()||labels.has(label)||!box.every(Number.isInteger)||
       x<0||y<0||w<1||h<1||x+w>f.K.width||y+h>f.K.height)fail('请检查分组、标注名称和像素边界。')
     labels.add(label)
   }
   const objects=args.objects??[]
   if(!Array.isArray(objects))fail('objects 必须是数组。')
   for(const {label,group,relations} of objects){
     if(!label?.trim()||!group?.trim()||labels.has(label)||!Array.isArray(relations))fail('辅助对象需要唯一标签、分组和 relations。')
     labels.add(label)
   }
   storePlan(api,scene,{...plan,regions:structuredClone(args.regions),objects:structuredClone(objects),acceptance:null})
   result.nodes=nodes(api)
   pending.delete(scene);accepted.delete(scene)
   result.referenceDepthF32=f32(f.d)
 }else if(action==='check'){
   if(!plan.regions?.length)fail('请先用 plan 登记分组。')
   pending.delete(scene)
   const gate=newGate(),objects=nodes(api)
   result.cropPNG=await crop(entry.asset,f.K)
   current()
   try{
    await reviewGeometry(api,run=>geometryChecks(gate,objects,[...plan.regions,...plan.objects??[]],run,scene.cams.filter(c=>c.enabled||c.id===cameraID).map(c=>c.chiselCamera?.node.id??c.id)))
   }catch(e){missing(gate,'geometry_error',e.message)}
   current()
   Object.assign(result,inspectView(gate,api,entry,f,plan.regions,true),{nodes:objects,reviewID:crypto.randomUUID(),referenceDepthF32:f32(f.d)})
   // An explicit camera subset cannot hide a conflicting active photograph.
   const ids=new Set([...plan.cameraIDs||[],...scene.cams.filter(c=>c.enabled&&c.asset).map(c=>c.id)])
   ids.delete(cameraID)
   for(const id of ids){
    try{
     const other=resolvePhoto(api,{cameraID:id}),aux=frame(api,other)
     await calibratedImage(other.asset,aux.K)
     inspectView(gate,api,other,aux,[],false)
    }catch(e){missing(gate,'unavailable_view',e.message,{cameraID:id})}
   }
   current()
   inspectInventory(gate,objects,plan)
   result.gate=finishGate(gate)
   pending.set(scene,{reviewID:result.reviewID,revision,plan,original,gate:structuredClone(gate)})
 }else if(action==='accept'){
   const p=pending.get(scene)
   if(!p||!revision||!args.note?.trim()||p.plan!==plan||p.original!==original||p.revision!==revision||args.reviewID!==p.reviewID)fail('STALE_REVISION 请重新执行 check。')
   current()
   const decision=decide(api,p,args.note)
   result.reviewID=p.reviewID
   storePlan(api,scene,{...plan,acceptance:{reviewID:p.reviewID,decision,revision,gate:p.gate}})
   accepted.set(scene,subject(scene))
 }else fail('未知校准操作。')
 return {...result,regions:scene.mcpBlockout.regions||[],objects:scene.mcpBlockout.objects||[],blockout:blockoutState(api)}
}

function meshes(api,scene){
 const root=api.model.group(scene),result=[]
 root.updateWorldMatrix(true,true)
 root.traverseVisible(mesh=>{
   if(!mesh.isMesh||mesh.userData.helper||mesh.userData.operand)return
   const geometry=mesh.geometry
   if(!geometry.boundingBox)geometry.computeBoundingBox()
   const box=geometry.boundingBox.clone().applyMatrix4(mesh.matrixWorld)
   if(box.isEmpty())return
   const ids=new Set()
   for(let p=mesh;p;p=p.parent)if(p.userData.id)ids.add(p.userData.id)
   result.push({mesh,ids,box})
 })
 return result
}
function bounds(parts){
 return parts.reduce((box,part)=>box.union(part.box),new T.Box3())
}
const directions={front:[0,0,1],back:[0,0,-1],right:[1,0,0],left:[-1,0,0],top:[0,1,0],threeQuarter:[.8,.6,1]}
function framing(box,view,aspect,orthographic,section){
 const target=box.getCenter(new T.Vector3()),size=box.getSize(new T.Vector3())
 const dir=vec(directions[view]||directions.threeQuarter).normalize()
 if(section){
   const {axis,at,fraction,through,flip}=section
   if(through){
     if(axis||at!=null||fraction!=null)fail('through 与 axis/at/fraction 互斥。')
     const [[x,z],[X,Z]]=through
     dir.set(z-Z,0,X-x)
     if(!dir.lengthSq())fail('剖切线需要两个不同的点。')
     dir.normalize()
     target.addScaledVector(dir,dir.dot(new T.Vector3(x,0,z).sub(target)))
   }else{
     if(!['x','z'].includes(axis)||(at!=null)===(fraction!=null))fail('请指定剖切轴及 at 或 fraction。')
     dir.set(0,0,0);dir[axis]=-1
     target[axis]=at??(box.min[axis]+size[axis]*fraction)
   }
   if(flip)dir.negate()
   orthographic=true
 }
 const radius=Math.max(size.length()/2,.01),distance=radius*3.5+box.distanceToPoint(target)
 const camera=orthographic?new T.OrthographicCamera():new T.PerspectiveCamera(40,aspect)
 camera.position.copy(target).addScaledVector(dir,distance)
 if(view==='top'&&!section)camera.up.set(0,0,-1)
 camera.lookAt(target)
 camera.updateMatrixWorld()
 camera.near=section?distance:distance*.001;camera.far=distance*3
 let metersAcross
 if(orthographic){
   const local=box.clone().applyMatrix4(camera.matrixWorldInverse)
   const half=Math.max(Math.abs(local.min.x)/aspect,Math.abs(local.max.x)/aspect,Math.abs(local.min.y),Math.abs(local.max.y),.01)*1.1
   camera.top=half;camera.bottom=-half;camera.left=-half*aspect;camera.right=half*aspect
   metersAcross=half*aspect*2
 }else if(aspect<1)camera.fov=deg(2*Math.atan(Math.tan(Math.PI/9)/aspect))
 camera.updateProjectionMatrix();camera.updateMatrixWorld()
 return {camera,info:{position:camera.position.toArray(),target:target.toArray(),fov:camera.fov,metersAcross}}
}
function capture(api,args){
 const {only,of,section,orthographic,xray}=args,block=blockoutState(api)
 const cameraID=args.camera||args.cameraID
 const view=cameraID?'camera':section?'section':args.view??(block?.cameraID&&block.ready&&!only&&!of?'reference':'threeQuarter')
 const shot=cameraID||view==='reference'
 const scene=args._models||(!shot&&only)?{...api.S,models:args._models??api.S.models,modelSolo:shot?api.S.modelSolo:only??api.S.modelSolo}:api.S
 if(!shot&&only&&(!only.length||only.some(id=>!scene.models?.some(n=>n.id===id))))fail('请为 only 指定有效的模型 ID。')
 const parts=meshes(api,scene)
 const wanted=!shot&&of&&new Set(scene.models.filter(n=>n.name===of||n.id===of).map(n=>n.id))
 const box=bounds(wanted?parts.filter(p=>[...wanted].some(id=>p.ids.has(id))):parts)
 if(box.isEmpty())fail('指定内容中没有可见的几何体。')
 const big=args.detail==='check'||(!args.detail&&xray),width=big?1280:640,height=big?960:480
 function picture(cam,w,h){
   const canvas=api.capture({}, {layer:'geo',scene,camera:cam,width:w,height:h,pass:section&&!shot?'section':xray?'xray':'rgb',refs:[]})
   if(!canvas)fail('无法采集几何视图。')
   return canvas
 }
 if(shot){
   if(!cameraID&&(!block?.ready||!block.cameraID))fail('请先准备参考照片。')
   const c=byID(api,cameraID||block.cameraID)
   let geometry
   if(!cameraID)geometry=frame(api,resolvePhoto(api,api.S.mcpBlockout)).c
   else{
     const {width:w,height:h}=outputOf(scene)
     geometry=calibration(c.pose,w,h)
   }
   const {width:w,height:h}=geometry.intrinsics
   return {view,cameraID:c.id,camera:geometry,width:w,height:h,png:png(picture(renderCamera(geometry),w,h))}
 }
 if(view==='sheet'){
   const sheet=bitmap(1280,960),ctx=sheet.getContext('2d'),cameras={}
   for(const [i,name] of ['front','left','threeQuarter','top'].entries()){
     const {camera,info}=framing(box,name,4/3,orthographic)
     cameras[name]=info
     const x=i%2*640,y=Math.floor(i/2)*480
     ctx.drawImage(picture(camera,640,480),x,y)
     ctx.fillStyle='#fff';ctx.font='16px sans-serif';ctx.fillText(name,x+12,y+24)
   }
   return {view,cameras,width:1280,height:960,png:png(sheet)}
 }
 const {camera,info}=framing(box,view,width/height,orthographic,section)
 return {view,camera:info,width,height,png:png(picture(camera,width,height))}
}
let lastPointer
if(typeof document!=='undefined')document.addEventListener('pointermove',e=>{
 if(!e.target?.closest?.('#view'))return
 const r=e.target.closest('#view').getBoundingClientRect()
 lastPointer={x:e.clientX-r.left,y:e.clientY-r.top,time:performance.now()}
},{passive:true})
function cursor(api,parts){
 if(!lastPointer)return null
 const {x,y,time}=lastPointer,ray=api.stage.pick(x,y)
 const hit=ray.intersectObjects(parts.map(p=>p.mesh),false)[0]
 let point=hit?.point
 if(!point&&api.S.ground)point=ray.ray.intersectPlane(new T.Plane(new T.Vector3(0,1,0),0),new T.Vector3())
 if(!point)return null
 const normal=hit?.face?.normal.clone().applyNormalMatrix(new T.Matrix3().getNormalMatrix(hit.object.matrixWorld))
 return {nodeId:hit?.object.userData.id,point:point.toArray(),normal:normal?.toArray()??[0,1,0],secondsAgo:(performance.now()-time)/1000}
}
function insideMeshes(parts,eye){
 // A room's bounding box includes its empty interior. Check both directions
 // and count a shared edge only once before reporting an enclosing solid.
 const direction=new T.Vector3(.751,.339,.169).normalize()
 const rays=[direction,direction.clone().negate()].map(d=>new T.Raycaster(eye,d))
 const material=new T.MeshBasicMaterial({side:T.DoubleSide})
 try{
   return parts.filter(({mesh,box})=>{
     if(!box.containsPoint(eye))return false
     const probe=new T.Mesh(mesh.geometry,material)
     probe.matrixWorld.copy(mesh.matrixWorld)
     return rays.every(ray=>{
       const hits=ray.intersectObject(probe,false)
       return hits.filter((h,i)=>!i||h.distance-hits[i-1].distance>1e-6).length%2===1
     })
   }).map(p=>p.mesh.userData.id)
 }finally{material.dispose()}
}
function checkView(api){
 const parts=meshes(api,api.S),extent=bounds(parts),cam=api.stage.viewCamera
 cam.updateMatrixWorld()
 const clip=new T.Frustum().setFromProjectionMatrix(new T.Matrix4().multiplyMatrices(cam.projectionMatrix,cam.matrixWorldInverse))
 const inFrame=new Set(parts.filter(p=>clip.intersectsBox(p.box)).map(p=>p.mesh.userData.id))
 const visible=new Set(parts.map(p=>p.mesh.userData.id))
 const size=extent.getSize(new T.Vector3())
 const eye=cam.position,direction=cam.getWorldDirection(new T.Vector3())
 const ahead=parts.some(p=>p.box.intersectsPlane(new T.Plane().setFromNormalAndCoplanarPoint(direction,eye))||
   direction.dot(p.box.getCenter(new T.Vector3()).sub(eye))>0)
 const inside=insideMeshes(parts,eye)
 return {observer:api.nowCam(),physical:api.physical(),layer:api.U.layer,mode:api.U.nav,projection:api.U.projection,
   eye:eye.toArray(),facing:direction.toArray(),...(inside.length?{inside}:{}),
   activeTool:api.U.modelTools?.mode,hoveredId:api.U.hoverID,cursorHit:cursor(api,parts),selection:api.S.selection,
   inFrame:{of:visible.size,names:nodes(api).filter(n=>inFrame.has(n.id)).map(n=>n.name)},
   standoff:extent.isEmpty()?null:extent.distanceToPoint(eye),sceneSize:Math.max(...size.toArray()),ahead,
   boundsMethod:'World axis-aligned bounds. Frustum intersection does not test occlusion. Inside assumes closed solids.',
   control:'显示全部 (⌘0 / Ctrl+0)',enabledCameras:api.S.cams.filter(c=>c.enabled).map(c=>c.id)}
}
async function viewport(api){
 const {stage}=api
 if(!stage.ready)fail('视口尚未就绪。')
 if(api.draw)api.draw()
 else{api.redraw();await new Promise(resolve=>requestAnimationFrame(resolve))}
 const canvas=stage.lookCanvas&&!stage.lookCanvas.hidden?stage.lookCanvas:stage.canvas.hidden?stage.plan:stage.canvas
 if(!canvas.width||!canvas.height)fail('视口尚未就绪。')
 return {png:png(canvas),width:canvas.width,height:canvas.height,layer:api.U.layer,
   camera:api.nowCam(),physical:api.physical(),coverage:api.cov(api.physical())}
}
export async function mcpPhoto(api,name,args={},reviewGeometry,currentRevision){
 switch(name){
 case 'prepare_film_scene_blockout':return prepare(api,args)
 case 'review_film_scene_blockout':
 case 'blockout_visual_review':return review(api,args,reviewGeometry,currentRevision)
 case 'get_film_scene_alignment_sources':return alignment(api,args)
 case 'capture_film_scene_camera_layers':return captureLayers(api,args)
 case 'capture_film_scene_view':
 case 'capture_film_scene_chisel':return viewport(api)
 case 'capture':return capture(api,args)
 case 'check_view':return checkView(api)
 default:fail('未知照片或采集工具 '+name)
 }
}
