'use strict'
const fs=require('node:fs/promises')
const path=require('node:path')
const {atomicWrite}=require('./preferences.cjs')
const {check,identifier,object,sign,digest,secure,decode,lens,mime,extension}=require('./cloud-protocol.cjs')
const {photo,verifyDepth,linearDepth}=require('./cloud-media.cjs')

async function atomic(file,data) {
  await fs.mkdir(path.dirname(file),{recursive:true,mode:0o700})
  return atomicWrite(file,data)
}
const pick=(o,names)=>Object.fromEntries(names.filter(k=>o[k]!=null).map(k=>[k,o[k]]))
const labels={1:'已取消 Atlas 任务。',3:'Atlas 拒绝了输入，请核对图片、遮罩和相机参数。',8:'Atlas 额度或容量不足。',14:'Atlas 服务暂时不可用。'}

// Never expose signed URLs, service diagnostics or inline payloads through
// operation metadata. Only these freshly returned IDs are downloadable.
function describe(op,row) {
  check(op.id===row.operation && typeof op.done==='boolean','Atlas 回执与任务不符。')
  const result=pick(op,['id','done','createdAtSecs','expiresAtSecs']),types=new Map()
  if (op.metadata) result.metadata=pick(op.metadata,['state','task','progress'])
  if (!op.done) return {result,types}
  if (op.error) {
    const code=Number.isSafeInteger(op.error.code)?op.error.code:-1
    result.error={code,message:labels[code]||'Atlas 任务失败（'+code+'）。'}
    return {result,types}
  }
  const r=op.response,task=row.price.task
  check(object(r),'Atlas 任务已结束，缺少结果。')
  const out=result.response=pick(r,['promptsUsed','aspectRatio','requestId','promptUsed','enhancedPrompt'])
  if (['pose','image'].includes(task)) check(r.frames?.length===row.price.quantity,'Atlas 返回的帧数与请求不符。')
  function add(ref,type,k,log) {
    const id=ref?.assetId
    check(identifier(id),'Atlas 返回的素材缺少编号。')
    let link
    try {link=secure(ref.url??ref.readUrl).href} catch {}
    types.set(id,{type,link,lens:k,...log})
    return {assetId:id}
  }
  if (Array.isArray(r.frames)) out.frames=r.frames.map((f,i)=>{
    const frame=pick(f,['caption','centroidWorld'])
    if (task==='caption') return frame
    if (f.camera) {
      frame.camera={intrinsics:pick(f.camera.intrinsics,['width','height','fx','fy','cx','cy']),
        extrinsics:pick(f.camera.extrinsics,['position','quaternion','coordinateSystem'])}
      lens(frame.camera)
    }
    const k=frame.camera?.intrinsics,d=f.depth,img=f.imageAsset
    if (task==='pose') check(k && d,'Atlas 估深结果缺少有效的深度或机位。')
    if (task==='image' && !img?.assetId && typeof img?.base64==='string') {
      const assetId='inline_'+row.id+'_'+i
      types.set(assetId,{type:'inline',encoded:img.base64.split(',').at(-1)})
      frame.imageAsset={assetId}
    } else frame.imageAsset=add(img,'png',k)
    if (f.maskAsset) frame.maskAsset=add(f.maskAsset,'png',k)
    if (d) {
      const depth=frame.depth={}
      if (d.depthAsset) depth.depthAsset=add(d.depthAsset,'exr',k)
      else {
        check(k && Number.isFinite(d.zMin) && Number.isFinite(d.zMax) && d.zMin>0 && d.zMax>=d.zMin,'缺少有效的对数深度标定。')
        depth.depthAsset=add(d.logDepthAsset,'log',k,{low:d.zMin,high:d.zMax})
      }
      if (d.confidenceAsset) depth.confidenceAsset=add(d.confidenceAsset,'png',k)
    }
    return frame
  })
  if (r.draftSplat) out.draftSplat=add(r.draftSplat,'splat')
  if (object(r.refinedSplats)) out.refinedSplats=Object.fromEntries(Object.entries(r.refinedSplats).map(([k,v])=>[k,add(v,'splat')]))
  return {result,types}
}

function createOutputs(directory,assets,imageSize) {
  const transfers=new Map(),consumers=new Map()
  const folder=row=>path.join(directory,'downloads',row.id)
  function location(key,row,id) {
    const index=sign(key,'download/v1/'+row.id+'/'+row.operation+'/'+id)
    return {index,file:path.join(folder(row),index+'.asset')}
  }
  async function load(client,key,row,id,source,signal,preload,verified) {
    const {file,index}=location(key,row,id)
    function checkpoint(data) {
      const hash=digest(data)
      return {hash,checkpoint:sign(key,index+'/'+hash)}
    }
    let raw,saved,proof
    try {
      const data=await fs.readFile(file)
      const candidate=checkpoint(data.subarray(64))
      if (data.length>64 && data.toString('ascii',0,64)===candidate.checkpoint) {
        proof=candidate
        raw=data.subarray(64)
        saved=true
      }
    } catch(e) {if (e.code!=='ENOENT') throw e}
    const remember=assets.output(key,id)
    const {type,lens:k}=source
    raw??=await client.download(id,source.link)
    signal.throwIfAborted()
    check(raw.length,'Atlas 返回的素材为空。')
    let bytes=raw,format='application/octet-stream'
    if (type==='log') {bytes=linearDepth(raw,source);format=mime('exr')}
    proof??=checkpoint(raw)
    // The prefetch validated this exact authenticated checkpoint in this run.
    if (type==='exr') {
      if (verified!==proof.checkpoint) await verifyDepth(raw,k)
      format=mime('exr')
    }
    if (type==='png') format=mime(verified===proof.checkpoint ? extension(raw) :
      await photo(raw,imageSize,k?[[k.width,k.height]]:null,['png','jpg']))
    signal.throwIfAborted()
    if (!saved) await atomic(file,Buffer.concat([Buffer.from(proof.checkpoint),raw]))
    if (preload) return {verified:proof.checkpoint}
    return {bytes:bytes.toString('base64'),mime:format,assetCache:remember(proof.hash),checkpoint:proof.checkpoint}
  }
  function prepare(client,key,row,id,source,signal) {
    const {file}=location(key,row,id)
    if (source.type==='inline' || transfers.has(file) || consumers.has(file)) return
    // Prefetch writes to disk only. The bridge drains one large reply at a time.
    const done=load(client,key,row,id,source,signal,true).catch(error=>({error}))
    transfers.set(file,done)
  }
  async function consume(client,key,row,id,source,signal) {
    if (source.type==='inline') {
      await photo(decode(source.encoded),imageSize,null,['png'])
      return {bytes:source.encoded,mime:mime('png'),assetCache:{}}
    }
    const {file}=location(key,row,id)
    const pending=transfers.get(file)
    let verified
    if (pending) {
      const result=await pending
      if (transfers.get(file)===pending) transfers.delete(file)
      if (result?.error) throw result.error
      verified=result?.verified
    }
    return load(client,key,row,id,source,signal,false,verified)
  }
  function output(client,key,row,id,source,signal) {
    const {file}=location(key,row,id)
    if (consumers.has(file)) return consumers.get(file)
    const promise=consume(client,key,row,id,source,signal).finally(()=>{
      if (consumers.get(file)===promise) consumers.delete(file)
    })
    consumers.set(file,promise)
    return promise
  }
  async function invalidate(key,row,id,checkpoint) {
    const {file}=location(key,row,id)
    check(typeof checkpoint==='string' && /^[a-f0-9]{64}$/.test(checkpoint))
    try {
      const bytes=await fs.readFile(file)
      if (bytes.toString('ascii',0,64)===checkpoint) await fs.unlink(file)
    } catch (e) {if (e.code!=='ENOENT') throw e}
  }
  async function release(row) {
    for (const [file,done] of transfers) if (path.dirname(file)===folder(row)) {
      await done
      transfers.delete(file)
    }
    await Promise.allSettled([...consumers].filter(([file])=>path.dirname(file)===folder(row)).map(([,done])=>done))
    await fs.rm(folder(row),{recursive:true,force:true})
  }
  return {prepare,output,invalidate,release,reset:()=>{transfers.clear();consumers.clear()}}
}
module.exports={atomic,describe,createOutputs}
