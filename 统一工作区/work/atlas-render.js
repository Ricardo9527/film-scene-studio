import {maskPNG} from './mask-png.js'
import {bytes,copy,grids,outputOf,samePose} from './core.js'
import {calibrated} from './media-projection.js'
import {calibration,base64,readURL,imageOf,poseFrom,encodeZ,decodeZ,grayDepth,refFor} from './resources.js'
import {inputRequest} from './atlas-input.js'
import {runAtlas,readBatch} from './atlas-operation.js'
import {SpzReader} from '@film/vendor/spark/spark.module.js'

// Matches Chisel's 16 geometry adherence stops, from loose to exact.
const voxelSizes=[.3,.275,.25,.225,.2,.175,.15,.12,.1,.075,.05,.025,.02,.01,.005,0]
export const voxelFor=percent=>voxelSizes[Math.round(percent*.15)]
const poses=j=>j.type==='video'?j.poses:j.items.map(i=>i.pose)
const moved=(p,origin)=>Math.hypot(p.x-origin.x,p.y-origin.y,p.z-origin.z)>1e-6
export const distinct=points=>points.some((p,i)=>i>0&&moved(p,points[0]))

// Chisel uses only target centres. Generate also sees the remaining RGBD cameras.
export function photoDepth(geo,targets,refs){
 return distinct(targets)||(!geo&&refs.some(r=>moved(r.pose,targets[0]??refs[0].pose)))
}

// Depth regeneration follows the selected photo's calibration, independently
// of the viewfinder output format, white model and batch selection.
export function depthRequest(api,camID,refCamIDs){
 const s=api.S,p=api.project,c=api.cam(camID)
 if(!api.atlas)throw Error('请在 Studio 配置 Atlas 后再生成深度。')
 if(!c?.asset)throw Error('请先选择有照片的机位。')
 const photo=api.asset(c.asset)
 const item={id:c.id,identity:c.identity,previous:c.asset,pose:copy(c.pose),scale:c.scale||1}
 // A first depth needs only the RGB pixels. Preserve the camera already
 // calibrated in this scene instead of adopting a new single-image origin.
 if(!photo?.exr){
   if(!photo?.url)throw Error('原照片不可用。')
   const format=grids.findIndex(([w,h])=>Math.abs(photo.width/photo.height/(w/h)-1)<=.005)
   if(format<0)throw Error('照片画幅不支持 Atlas 估深。')
   const [w,h]=grids[format]
   item.K=photo.K?.width===w&&photo.K.height===h?copy(photo.K):calibration(item.pose,w,h).intrinsics
   return freezeAtlas({type:'depth',title:'生成深度',subject:'机位 '+camID,scene:s.id,sceneName:s.name,project:p.id,projectName:p.name,
     items:[item],refs:[],source:{format},layer:'cloud',number:1,method:'images2PosedRGBD',time:Date.now()})
 }
 const refs=[...new Set([camID,...refCamIDs])].map(no=>{
   const cam=api.cam(no),a=api.asset(cam?.asset),f=cam&&api.frameFor(cam)
   if(!a?.url||!a.exr||!calibrated(f)||!f.d.some(v=>v>0&&Number.isFinite(v))||
      !(a.width>0&&a.height>0&&Number.isFinite(cam.scale??1)&&(cam.scale??1)>0)||
      Math.abs(a.width/a.height/(f.K.width/f.K.height)-1)>.005)
     throw Error('机位 '+no+' 缺少与照片匹配的有效深度或标定。')
   return f
 })
 const k=refs[0].K,format=grids.findIndex(([w,h])=>w===k.width&&h===k.height)
 if(format<0)throw Error('原照片的标定尺寸不支持 Atlas 生成深度。')
 if(!distinct(refs.map(f=>f.pose)))throw Error('请至少选择一个与目标位置不同的参考机位。')
 const j=freezeAtlas({type:'depth',title:'重新生成深度',subject:'机位 '+camID,scene:s.id,sceneName:s.name,project:p.id,projectName:p.name,
   items:[item],refs,source:{format},layer:'cloud',number:1,method:'atlasGenerate',returnDepth:true,enhance:false,
   prompt:s.prompt||'',enhanced:s.useEnhanced!==false&&s.enhanced||'',seed:String(s.seed),time:Date.now()})
 const issue=onlineIssue(j)
 if(issue)throw Error(issue)
 return j
}

export function freezeAtlas(j){
 j.online=true
 // Camera/depth placements are immutable snapshots. GPU objects, images and
 // decoded arrays must never enter the project manifest.
 j.refs=j.refs.map(f=>({asset:f.asset,no:f.no,K:copy(f.K),pose:copy(f.pose),scale:f._scale||1}))
 if(j.type==='photo')j.returnDepth=photoDepth(j.layer==='geo',poses(j),j.refs)
 if(j.type==='compose'){
   j.method='atlasComposePrompt';j.title='增强场景描述';j.estimate=20
   j.number=j.layer==='geo'?j.items.length:j.refs.length
   j.subject=j.number+(j.layer==='geo'?' 张白模图':' 张参考图')
 }
 return j
}
export function onlineIssue(j){
 const {width,height}=outputOf(j.source),n=j.number,r=j.refs.length
 if(j.type==='compose')return n<1||n>32?'场景描述需要 1–32 张图片，请调整启用的机位。':null
 if(j.type==='splat')return j.quality==='draft'&&r>32?'Atlas 草稿最多接受 32 张参考。请调整启用范围或选择精修。':null
 if(!/^\d{1,19}$/.test(j.seed)||BigInt(j.seed)>9223372036854775807n)return '无效的 Atlas 种子。'
 // A frozen photo's returnDepth already encodes the position check. Videos
 // and explicit depth requests choose depth independently of camera motion.
 const checkPosition=j.returnDepth&&!(j.type==='photo'&&j.online)
 if(j.layer==='geo'){
   if(width!==1280||height!==720)return 'Atlas 白模拍摄需要 16:9（1280 × 720）。请切换输出画幅。'
   if(!(j.enhanced||j.prompt).trim())return '请先填写白模拍摄提示词。'
   if(r+n*4>128)return '白模目标每帧占 4 个视图，参考各占 1 个。本次共 '+(r+n*4)+' 个，超过 128。请减少目标或参考，长运镜可关闭「遵循白模」后使用 RGBD 参考。'
   if(checkPosition&&!distinct(poses(j)))return '白模返回深度需要目标相机平移。可以取消「同时生成深度」。'
   return
 }
 if(j.style)return 'Atlas Generate 不支持风格图。请先移除风格图，或使用白模拍摄。'
 if(!r)return '缺少有效的 RGBD 参考。'
 const k=j.refs[0].K
 if(j.refs.some(f=>f.K.width!==k.width||f.K.height!==k.height))return '请停用分辨率不一致的参考帧。'
 // RenderBudget and validateGeneration in Mac/Generation.swift.
 const projected=r<=16&&n<=32&&width!==720,keys=Math.min(16,n)
 const cost=r+(projected?n:0)+keys-1+(keys>1?Math.floor((n-2)/(keys-1)):0)
 const budget=projected?79:127
 if(cost>budget)return '本次最宽步骤需要 '+cost+' 个视图，超过预算 '+budget+'。请减少参考或目标。'
 if(!j.returnDepth)return
 if(checkPosition&&!photoDepth(false,poses(j),j.refs))return '返回深度需要不同位置的相机，请平移或取消深度。'
 if(!projected||r>11){
   if(width*k.height!==height*k.width)return '此批次返回深度需要同画幅参考。'
   if(poses(j).some(p=>{
     const {cx,cy}=j.type==='depth'?k:calibration(p,width,height).intrinsics
     return Math.abs(cx-width/2)>width/20||Math.abs(cy-height/2)>height/20
   }))return '此批次返回深度需要目标主点在中心 5% 内。'
 }
}
function canvas(w,h){
 const c=document.createElement('canvas');c.width=w;c.height=h
 return c
}
async function photoData(a,k,png=false){
 if(!a?.url)throw Error('原参考照片已移除，无法恢复')
 if(a.width===k.width&&a.height===k.height&&(!png||a.ext==='png'))return base64(await readURL(a.url))
 const c=canvas(k.width,k.height)
 c.getContext('2d').drawImage(await imageOf(a),0,0,c.width,c.height)
 return c.toDataURL().split(',')[1]
}

export async function renderInputs(api,j){
 const files={},geo=j.layer==='geo',task=j.method
 if(task==='images2PosedRGBD'){
   const [{previous,K}]=j.items,a=api.asset(previous)
   let photo=a
   if(a?.width!==K.width||a.height!==K.height||!['jpg','png'].includes(a.ext)){
     photo={width:K.width,height:K.height,ext:'png',url:'data:image/png;base64,'+await photoData(a,K,true)}
   }
   return inputRequest({task,inputs:[previous]},()=>photo)
 }
 let seq=0
 function attach(bytes){
   const assetId='asset_'+seq++
   if(!bytes)throw Error('输入素材为空')
   files[assetId]={bytes}
   return {assetId}
 }
 const {width,height}=outputOf(j.source)
 const capture=(pose,pass)=>api.capture(pose,{pass,scene:j.source,layer:'geo',width,height,refs:[]})
 const prompt=j.enhanced||j.prompt
 if(task==='atlasComposePrompt'){
   const frames=geo?j.items.map(({pose})=>({imageAsset:attach(capture(pose,'white')?.toDataURL().split(',')[1])})):
     await Promise.all(j.refs.map(async f=>({imageAsset:attach(await photoData(api.asset(f.asset),f.K,true))})))
   return {task,files,body:{frames,prompt:j.prompt}}
 }
 const contextFrames=await Promise.all(j.refs.map(async f=>{
   const a=api.asset(f.asset)
   const frame={camera:{intrinsics:f.K,extrinsics:calibration(f.pose).extrinsics},imageAsset:attach(await photoData(a,f.K))}
   if(task!=='atlasChisel'){
     const exr=f.scale===1?a.exr:base64(encodeZ(refFor(a).d.map(v=>v*f.scale),f.K.width,f.K.height))
     frame.depth={depthAsset:attach(exr)}
     if(j.type!=='depth'&&a.confidence)frame.depth.confidenceAsset=attach(a.confidence)
   }
   return frame
 }))
 if(task==='posedImages2Splats'){
   const body={posedFrames:contextFrames,refine:j.quality==='refine'}
   if(j.usePrompt)Object.assign(body,{prompt,enhancePrompt:false})
   if(j.region)body.regionOfInterest={halfExtents:j.region.halfExtents,frame:{...j.region.frame,coordinateSystem:'rub'}}
   return {task,body,files}
 }
 const body={contextFrames,prompt,returnDepth:!!j.returnDepth,enhancePrompt:!!j.enhance,modelParameters:{seed:Number.isSafeInteger(Number(j.seed))?Number(j.seed):j.seed}}
 if(j.type==='depth')body.targetCameras=[contextFrames[0].camera]
 else if(!geo)body.targetCameras=poses(j).map(p=>calibration(p,width,height))
 else{
   if(j.style)body.styleReferenceImageAsset=attach(base64(await readURL(api.asset(j.style)?.url)))
   body.voxelSize=voxelFor(j.fidelity)
   body.targetFrames=poses(j).map((p,i)=>{
     const z=capture(p,'depth')
     if(!z?.depth?.some(v=>v>0))throw Error('第 '+(i+1)+' 个目标没有白模深度，请检查构图。')
     const depth={depthAsset:attach(base64(encodeZ(z.depth,width,height)))}
     if(j.mask)depth.maskAsset=attach(base64(maskPNG(z.depth,width,height,'depth')))
     if(j.type==='photo')Object.assign(j.items[i],{inputDepthURL:z.toDataURL(),idURL:capture(p,'id')?.toDataURL(),lineURL:capture(p,'lines')?.toDataURL()})
     return {camera:calibration(p,width,height),depth}
   })
 }
 return {task,body,files}
}

export function returnedCamera(c,expected,video){
 const {intrinsics:k,extrinsics:e}=c||{},target=expected.extrinsics
 if(!e||k?.width!==expected.intrinsics.width||k?.height!==expected.intrinsics.height||
    !Array.isArray(e.quaternion)||Math.abs(Math.hypot(...e.quaternion)-1)>1e-5)throw Error('Atlas 结果缺少有效的相机或分辨率不符')
 const normalized={intrinsics:k,extrinsics:{...e,coordinateSystem:(e.coordinateSystem||'rub').toLowerCase()}}
 const pose=poseFrom(normalized)
 if(!video){
   const dot=e.quaternion.reduce((n,v,i)=>n+v*target.quaternion[i],0)
   if(Math.abs(Math.abs(dot)-1)>=1e-6||e.position.some((v,i)=>Math.abs(v-target.position[i])>=1e-5)||
      ['fx','fy','cx','cy'].some(key=>Math.abs(k[key]-expected.intrinsics[key])>=1e-3))throw Error('Atlas 返回的机位与目标不符，请检查原任务。')
 }
 return pose
}
export const frameURL=f=>'data:image/'+(f.ext==='jpg'?'jpeg':'png')+';base64,'+f.rgb
async function receiveFrames(j,result,update){
 const {response,output}=result,{width,height}=outputOf(j.source),frames=response.frames,targets=poses(j)
 if(!frames||frames.length!==targets.length)throw Error('Atlas 返回帧数与目标数量不符')
 const video=j.type==='video'
 // The native video path and RGB-only Chisel path allow an omitted camera.
 // Never substitute a target for an invalid calibration that was returned.
 const models=frames.map((f,i)=>{
   const expected=calibration(targets[i],width,height)
   const camera=f.camera??(video||!j.returnDepth?expected:null)
   return {pose:returnedCamera(camera,expected,video),K:camera.intrinsics}
 })
 let done=0
 // A frame may have several independently recoverable assets. Cache only
 // validated results and finish all outstanding reads before allowing retry.
 const cache=downloads.get(j)||new Map()
 downloads.set(j,cache)
 const results=await readBatch(frames.map(async (f,i)=>{
   const K=models[i].K
   async function read(role,ref,validate){
     const key=JSON.stringify([j.operation,i,role,ref?.assetId,width,height])
     if(cache.has(key))return cache.get(key)
     const value=await output(ref,validate)
     cache.set(key,value)
     return value
   }
   const image=async file=>{
     const data={rgb:file.bytes,ext:file.mime==='image/jpeg'?'jpg':'png'}
     const el=await imageOf({url:frameURL(data)})
     if(el.naturalWidth!==width||el.naturalHeight!==height)throw Error('第 '+(i+1)+' 帧图像尺寸与相机不一致')
     return data
   }
   const auxiliary=async file=>(await image(file)).rgb
   const [picture,z,confidence,mask]=await readBatch([
     read('rgb',f.imageAsset,image),
     j.returnDepth&&read('depth',f.depth?.depthAsset,file=>{
       const d=decodeZ(file.bytes,K)
       return {exr:file.bytes,d:video?undefined:d}
     }),
     j.returnDepth&&f.depth?.confidenceAsset&&read('confidence',f.depth.confidenceAsset,auxiliary),
     f.maskAsset&&read('mask',f.maskAsset,auxiliary)])
   j.state='下载结果 '+(++done)+' / '+frames.length;j.progress=done/frames.length;update()
   return {...picture,K,exr:z?.exr,confidence:confidence||undefined,mask:mask||undefined,...(video?{}:{d:z?.d})}
 }))
 if(video)return {frames:results,poses:models.map(m=>m.pose)}
 return {photos:results.map((f,i)=>{
   const c=j.items[i],d=f.d
   return [c,{name:c.name||'未命名',explicitName:!!c.explicitName,placementScale:1,pose:copy(c.pose),
     width,height,K:f.K,url:frameURL(f),ext:f.ext,exr:f.exr,confidence:f.confidence,mask:f.mask,d,
     depthURL:d&&grayDepth(d,width,height),depthSource:d?'Atlas 线性深度':undefined,
     idURL:c.idURL,lineURL:c.lineURL,inputDepthURL:c.inputDepthURL}]
 })}
}
const downloads=new WeakMap()
async function receiveDepth(j,{response,output}){
 if(!Array.isArray(response.frames)||response.frames.length!==1)throw Error('Atlas 深度结果需要恰好一个目标机位。')
 const [{camera,depth}]=response.frames,first=j.method==='images2PosedRGBD'
 const {K,pose,scale}=first?j.items[0]:j.refs[0]
 if(first){
   if(camera?.intrinsics?.width!==K.width||camera.intrinsics.height!==K.height)throw Error('估深结果与照片尺寸不符。')
 }else returnedCamera(camera,{intrinsics:K,extrinsics:calibration(pose).extrinsics},false)
 const [{bytes:exr,d},conf]=await readBatch([
   output(depth?.depthAsset,({bytes})=>({bytes,d:decodeZ(bytes,K)})),
   depth?.confidenceAsset&&output(depth.confidenceAsset,async file=>{
     const img=await imageOf({url:'data:image/png;base64,'+file.bytes})
     if(img.naturalWidth!==K.width||img.naturalHeight!==K.height)throw Error('置信图与相机尺寸不同。')
     return file
   })])
 // Atlas sees scene metres. Store the candidate in asset space so applying it
 // at the original placement will multiply by the camera scale exactly once.
 if(scale!==1)for(let i=0;i<d.length;i++)d[i]/=scale
 return {exr:scale===1?exr:base64(encodeZ(d,K.width,K.height)),confidence:conf?.bytes,
   depthURL:grayDepth(d,K.width,K.height),depthSource:first?'Atlas 单图估深':'Atlas 重新生成深度'}
}
export async function renderAtlas(api,j,scope,update,checkpoint){
 let known=j.operation
 const call=msg=>{
   if(j.type==='depth'){
     const {project,scene}=scope
     if(api.project!==project||project.scenes[j.scene]!==scene)throw Error('原工程或场景已关闭，请重开后继续。')
     if(msg.action==='submit'){
       const item=j.items[0],c=scene.cams.find(c=>c.id===item.id)
       if(!c||c.identity!==item.identity||c.asset!==item.previous||
          (c.scale||1)!==item.scale||!samePose(c.pose,item.pose))
         throw Error('目标机位已变化，请移除旧任务并重新选择。')
     }
   }
   return api.atlas(msg,scope)
 }
 const result=await runAtlas(call,j,()=>renderInputs(api,j),async()=>{
   j.state='Atlas 生成中';update()
   if(!known){known=j.operation;await checkpoint()}
 })
 const {response,output,release}=result
 j.state='下载结果';j.progress=0;update()
 if(j.type==='depth'){
   const depth=await receiveDepth(j,result)
   return j.method==='images2PosedRGBD'?{firstDepth:depth,release}:{candidate:depth,release}
 }
 if(j.type==='compose'){
   const text=response.enhancedPrompt||response.promptUsed
   if(!text?.trim())throw Error('Atlas 未返回增强描述')
   return {text,release}
 }
 if(j.type==='splat'){
   const entries=j.quality==='refine'?Object.entries(response.refinedSplats||{}).sort(([a],[b])=>a.localeCompare(b,undefined,{numeric:true})):
      response.draftSplat?[['',response.draftSplat]]:[]
   if(!entries.length)throw Error('Atlas 未返回所选档位的 SPZ')
   const splats=await readBatch(entries.map(([label,ref])=>output(ref,async ({bytes:spz})=>{
     const fileBytes=bytes(spz)
     const reader=new SpzReader({fileBytes});await reader.parseHeader()
     if(!reader.numSplats)throw Error('Atlas 返回了空 SPZ')
     return {label,spz,fileSize:fileBytes.length,count:reader.numSplats}
   })))
   return {splats,release}
 }
 const media=await receiveFrames(j,result,update)
 return {...media,release,promptUsed:response.promptUsed,enhancedPrompt:response.enhancedPrompt}
}
