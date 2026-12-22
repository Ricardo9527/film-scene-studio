import {maskPNG,rgbPNG} from './mask-png.js'
// Multi-view local edits. The caller owns the review, save and adoption steps.
// Inputs and masks describe the same frozen cameras used for projection.
import {copy} from './core.js'
import {base64,calibration,decodeZ,fromBytes,grayDepth,readURL} from './resources.js'
import {canvas,copyPixels,dimensions} from './media-grade.js'
import {calibrated,countMask,sameCenter} from './media-projection.js'
import {blendRGB,depthFor} from './media-edit.js'
import {runAtlas,readBatch} from './atlas-operation.js'
import {atlasImage} from './atlas-input.js'
import {returnedCamera} from './atlas-render.js'

const appearancePrompt=`在图3原始照片上同步图1中同一物体的局部外观修改。图1是已经确认的另一机位照片，提供物体的颜色、纹理、材质和光照参考。
图2是图3机位的灰度深度图，近亮远暗，用于约束空间、透视和遮挡。严格保留图3的相机、画幅、裁切、轮廓、位置、比例和背景。只呈现这一视角能看到的部分，反射和阴影符合图3视角。输出一张与图3画幅比例一致的彩色照片。`
const png=c=>c.toDataURL('image/png').split(',')[1]
const encode=c=>new Promise((resolve,reject)=>c.toBlob(b=>b?resolve(URL.createObjectURL(b)):reject(Error('局部修改合成失败')),'image/png'))
const bad=(id,e,operation,retryable=false)=>({id,error:e?.message||String(e),operation,retryable})
const sameRatio=(w,h,a)=>w>0&&h>0&&Math.abs(w/h/(a.width/a.height)-1)<=.005
function check(item,depth){
 const {frame,w,h,asset,mask,id}=item
 if(!calibrated(frame)||frame.K.width!==w||frame.K.height!==h||!asset?.exr||!asset.url||
    !sameRatio(w,h,asset)||!frame.d.some(z=>z>0&&Number.isFinite(z)))
    throw Error('机位 '+id+' 需要与原图一致的标定和有效深度。')
 if(mask?.length!==w*h||!countMask(mask))throw Error('机位 '+id+' 选区为空或与相机尺寸不同。')
 if(depth&&(w!==1280||h!==720))throw Error('Atlas 形状同步需要 1280 × 720 的相机标定。')
 // Neither later brush strokes nor a separate legacy depth selection may
 // change the pixels receiving a submitted edit.
 return {...item,mask:mask.map(v=>v?255:0)}
}
function cameraFor(item){
 return {intrinsics:copy(item.frame.K),extrinsics:calibration(item.cam.pose).extrinsics}
}
function requireScope(api,scope,targets){
 if(api.project!==scope.project||api.S!==scope.scene)throw Error('工程或场景已切换，已停止提交。')
 if(api.cam)for(const {id,cam} of targets){
   const current=api.cam(id)
   if(!current||current.identity!==cam.identity||current.asset!==cam.asset||
      (current.scale??1)!==(cam.scale??1)||JSON.stringify(current.pose)!==JSON.stringify(cam.pose))
      throw Error('机位 '+id+' 已变化，请重新打开修改。')
 }
}
async function atlasRequest(api,targets,edited,prompt,seed,extra=[]){
 if(targets.length>32)throw Error('Atlas 每批最多 32 张含图目标，请选至多 31 个其他机位。')
 if(targets.every(i=>sameCenter(i.cam.pose,targets[0].cam.pose)))throw Error('返回深度需要至少两个位置不同的机位。')
 if(!/^\d{1,19}$/.test(String(seed))||BigInt(seed)>9223372036854775807n||(typeof seed==='number'&&!Number.isSafeInteger(seed)))
    throw Error('Atlas 种子无效，请使用完整的整数。')
 const files={}
 function attach(n,bytes){
   const assetId='asset_'+n
   files[assetId]={bytes}
   return {assetId}
 }
 // Atlas Chisel inpainting: the confirmed view is the last target, all
 // white. The other views use black for editable pixels. Input depth is
 // for projection only, never an instruction to retain obsolete geometry.
 const targetFrames=await Promise.all(targets.map(async (item,index)=>{
   const {w,h,mask}=item,hero=index===targets.length-1
   const source=await api.image(hero?edited:item.asset)
   const keep=base64(maskPNG(mask,w,h,hero?'anchor':'keep'))
   return {camera:cameraFor(item),imageAsset:attach(index*2,base64(rgbPNG(copyPixels(source,w,h)))),
     maskAsset:attach(index*2+1,keep)}
 }))
 const contextFrames=await Promise.all(extra.map(async ({item,candidate},i)=>{
   const rgb=rgbPNG(copyPixels(await api.image(candidate),item.w,item.h))
   return {camera:cameraFor(item),imageAsset:attach(targets.length*2+i,base64(rgb))}
 }))
 return {task:'atlasChisel',files,body:{targetFrames,...(extra.length?{contextFrames}:{}),returnDepth:true,enhancePrompt:false,
   prompt:prompt||'按照最后一张已确认的照片，在各机位的可修改区域还原同一物体的形状和外观，保持原有透视、遮挡及背景。',
   modelParameters:{seed:Number.isSafeInteger(Number(seed))?Number(seed):String(seed)}}}
}
async function composite(api,item,render,exact=false){
 const {asset,mask,w,h}=item
 if(exact){
   // Keep an independent URL, so discarding the editor draft cannot revoke
   // the adopted, full-resolution imported image.
   return fromBytes(await readURL(render.url),render.ext==='jpg'?'image/jpeg':'image/'+(render.ext||'png'))
 }
 const [before,after]=await Promise.all([api.image(asset),render.decoded||api.image(render)])
 const [width,height]=dimensions(after)
 if(!render.decoded&&!sameRatio(width,height,asset))throw Error('结果画幅不符，已停止回贴。')
 return encode(blendRGB(before,after,mask,w,h))
}
function photo(item,main,depth,prompt,operation){
 const {id,cam,asset,mask}=item,n=countMask(mask)
 return {kind:'photo',camID:id,identity:cam.identity,name:cam.name,parentAsset:asset.id,
    pose:copy(cam.pose),width:asset.width,height:asset.height,ext:'png',prompt,enhanced:'',operation,
    edit:{mode:'multi',type:depth?'shape':'color',hero:main.id,maskCount:n,depthMaskCount:depth?n:0}}
}
async function confidenceFor(api,item,after){
 const old=item.asset.confidence
 if(!old&&!after)return
 // No confidence map means no rejection in the renderer. White keeps that
 // behavior on the half of a mixed result lacking confidence information.
 const {w,h,mask}=item
 const white=()=>{
   const c=canvas(w,h),ctx=c.getContext('2d')
   ctx.fillStyle='white';ctx.fillRect(0,0,w,h);return c
 }
 const before=old?await atlasImage(api,{bytes:old},item.frame.K):white()
 return png(blendRGB(before,after||white(),mask,w,h))
}
async function shapeSync(api,scope,targets,{edited,prompt,seed,resume,extra=[],redo=false,progress},state){
 if(!api.atlas)throw Error('请在 Studio 配置 Atlas 后再同步形状。')
 if(resume!=null){
   if(typeof resume!=='string'||!resume)throw Error('原任务编号无效，已停止提交。')
   state.operation=resume
 }
 const main=targets.at(-1)
 const result=await runAtlas(msg=>{
   if(msg.action==='submit')requireScope(api,scope,[...targets,...extra.map(v=>v.item)])
   progress?.(msg.action)
   return api.atlas(msg,scope)
 },state,()=>atlasRequest(api,targets,edited,prompt,seed,extra))
 const {response:{frames},output}=result
 if(!Array.isArray(frames)||frames.length!==targets.length)throw Error('Atlas 返回帧数与提交机位不一致。')
 // A redo needs the second target for depth reconstruction only. Never
 // download or adopt another version for the fully protected anchor.
 const rows=await Promise.all((redo?targets.slice(0,1):targets).map(async (item,index)=>{
   const row=frames[index],hero=item===main
   try{
     returnedCamera(row.camera,cameraFor(item),false)
     const imageFor=file=>atlasImage(api,file,item.frame.K)
     const [receivedDepth,image,conf]=await readBatch([
       output(row.depth?.depthAsset,({bytes})=>decodeZ(bytes,item.frame.K)),
       !hero&&output(row.imageAsset,imageFor),
       row.depth?.confidenceAsset&&output(row.depth.confidenceAsset,imageFor)])
     if(!receivedDepth.some((z,i)=>item.mask[i]&&z>0))throw Error('选区内未返回有效深度。')
     const data=depthFor({...item,receivedDepth},true,item.mask)
     if(!data.exr)throw Error('无法合成选区深度。')
     data.confidence=await confidenceFor(api,item,conf)
     const asset={...photo(item,main,true,prompt,state.operation),...data,source:'Atlas · 多机位局部修改',
        depthSource:'选区内 Atlas 深度 · 选区外沿用原图',seed,editSeed:String(seed),
        ext:hero?edited.ext||'png':'png',url:await composite(api,item,hero?edited:{decoded:image},hero)}
     return {id:item.id,asset}
   }catch(e){return bad(item.id,e,state.operation)}
 }))
 // Release the native recovery record only once the owner persists all candidates.
 if(rows.every(row=>row.asset))Object.defineProperty(rows,'release',{value:result.release})
 return rows
}
async function colorSync(api,scope,items,main,{edited,site,prompt,resume,refRows}){
 if(!api.seedream?.generate||!site?.revision)throw Error('请先在设置中配置 Seedream 站点。')
 const inputs={}
 const keys=refRows?refRows.map(v=>'ref'+v.item.id):['hero']
 const photos=refRows?refRows.map(v=>v.candidate):[edited]
 await Promise.all(photos.map(async (a,i)=>{inputs[keys[i]]=base64(await readURL(a.url))}))
 const jobs=await Promise.all(items.map(async ({asset,id,w,h,frame})=>{
   const rgb='rgb'+id,depth='depth'+id
   inputs[rgb]=base64(await readURL(asset.url))
   inputs[depth]=grayDepth(frame.d,w,h).split(',')[1]
   if(resume!=null&&(typeof resume[id]!=='string'||!resume[id]))throw Error('机位 '+id+' 缺少原任务号，已停止提交。')
   return {camera:id,width:asset.width,height:asset.height,refs:[...keys,depth,rgb],resume:resume?.[id]??null}
 }))
 const count=keys.length
 const instruction=count===1?appearancePrompt:
   '图1至图'+count+'是勾选的同一场景修改结果。根据这些视角同步主体外观。图'+(count+1)+'是目标深度图，近亮远暗。只修改图'+(count+2)+'中的相应主体，严格保留这张原片的构图、比例、裁切、遮挡及背景。输出与目标原片同画幅的一张彩色图。'
 const body={phase:refRows?'local':'B',revision:site.revision,resolution:'2K',inputs,jobs,
   prompt:instruction+(prompt?'\n局部外观要求：'+prompt:'')}
 requireScope(api,scope,[main,...items,...(refRows||[]).map(v=>v.item)])
 const results=await api.seedream.generate(body,scope.project,scope.scene)
 if(!results)throw Error('已取消同步。')
 if(!Array.isArray(results)||results.length!==items.length)throw Error('站点返回结果数异常，请先核对站点任务。')
 return Promise.all(items.map(async(item,index)=>{
   const entry=results[index],id=item.id
   if(entry?.camera!==id)return bad(id,'站点返回机位不符，请核对原任务。',resume?.[id])
   const operation=entry.task||resume?.[id]
   let url
   try{
     if(entry.error||!entry.bytes)throw Error(entry.error||'未收到图片，请核对原任务。')
     url=fromBytes(entry.bytes,entry.mime)
     const asset={...photo(item,main,false,prompt,operation),...depthFor(item,false),
        source:(site.model||'Seedream')+' · 多机位局部修改',seed:null,seedreamSize:body.resolution,
        seedreamPhase:'B',url:await composite(api,item,{url})}
     return {id,asset}
   }catch(e){return bad(id,e,operation,!!entry.retryable)}
   finally{if(url)URL.revokeObjectURL(url)}
 }))
}
export async function syncViews(api,{main,items,edited,depth,prompt='',seed,site,resume,progress}){
 const scope={project:api.project,scene:api.S},state={}
 if(!items.length)return []
 const targets=[...items,main]
 try{
   if(!edited?.url)throw Error('请先确认修改后的主图。')
   if(new Set(targets.map(i=>i.id)).size!==targets.length)throw Error('机位重复，请重新选择。')
   const checked=targets.map(i=>check(i,depth))
   const [w,h]=dimensions(await api.image(edited))
   if(w!==main.asset.width||h!==main.asset.height)throw Error('主图尺寸已变化，请导回原始尺寸。')
   const options={edited,prompt:prompt.trim(),seed,site,resume,progress}
   return depth?await shapeSync(api,scope,checked,options,state):
     await colorSync(api,scope,checked.slice(0,-1),checked.at(-1),options)
 }catch(e){
   return (depth?targets:items).map(i=>bad(i.id,e,depth?state.operation:resume?.[i.id],!!state.terminal))
 }
}

// The review list is the only reference selector. Input pixels always come
// from the original target, never a rejected candidate or another revision.
export function selectedRefs(rows,target,main){
 return rows.filter(({item})=>item.id!==target.id&&item.pick==='yes')
   .sort((a,b)=>Number(b.item.id===main)-Number(a.item.id===main))
}
export function redoIssue(item,refs,depth,site){
 if(!refs.length)return '请在左侧勾选至少一个其他机位作为参考。'
 if(!countMask(item.mask))return '请先画出修改范围。'
 if(refs.some(v=>v.item.id===item.id||v.item.pick!=='yes'||!v.candidate?.url)||
   new Set(refs.map(v=>v.item.id)).size!==refs.length)return '参考机位已改变，请重新选择。'
 if(depth){
   if(!refs.some(v=>!sameCenter(item.cam.pose,v.item.cam.pose)))return '更新深度需要另一位置的参考机位。'
   if(8+refs.length-1>128)return '参考机位超出 Chisel 的视图预算。'
 }else{
   if(!site?.revision)return '请先配置 Seedream 站点。'
   const host=site.endpoint?new URL(site.endpoint).hostname:''
   if(/(^|\.)toapis\.com$/i.test(host)&&refs.length>8)return '本站另需原片和深度图，请保留至多 8 张参考。'
 }
 return ''
}
export async function redoView(api,{item,refs,depth,prompt,seed,site,approval,progress,mainID,resume}){
 const issue=redoIssue(item,refs,depth,site)
 if(issue)throw Error(issue)
 const scope={project:api.project,scene:api.S,approval}
 const target=check(item,depth)
 const anchor=depth?refs.find(v=>!sameCenter(item.cam.pose,v.item.cam.pose)):refs[0]
 const state={}
 const options={edited:anchor.candidate,prompt:prompt.trim(),seed,site,redo:true,progress,
   extra:refs.filter(v=>v!==anchor),refRows:refs,resume:resume?(depth?resume:{[item.id]:resume}):undefined}
 try{
   requireScope(api,scope,[item,...refs.map(v=>v.item)])
   const rows=depth?await shapeSync(api,scope,[target,anchor.item],options,state):
     await colorSync(api,scope,[target],anchor.item,options)
   const row=rows[0]
   if(!row?.asset){
     state.terminal=!!row?.retryable
     state.operation=row?.operation||state.operation
     throw Error(row?.error||'没有收到图片。')
   }
   row.asset.edit.hero=mainID
   row.asset.edit.references=refs.map(v=>v.item.id)
   return {asset:row.asset,release:rows.release}
 }catch(e){
   if(state.operation&&!state.terminal)e.resume=state.operation
   throw e
 }
}
