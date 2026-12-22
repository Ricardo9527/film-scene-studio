'use strict'
// Native validation follows Mac/ChiselAtlasRequest.swift and Credits.swift.
// The renderer never selects service paths, rates, or remote asset IDs.
const { createHash, createHmac } = require('node:crypto')

class PublicError extends Error {}
function check(ok, message = 'Atlas 任务输入无效。请检查提示词、机位、图像和深度。') {
  if (!ok) throw new PublicError(message)
}
const digest = b => createHash('sha256').update(b).digest('base64')
const sign = (key, data) => createHmac('sha256', key).update(data).digest('hex')
const identifier = s => typeof s === 'string' && /^[a-zA-Z0-9_-]+$/.test(s)
const object = o => o !== null && typeof o === 'object' && !Array.isArray(o)
const text = s => typeof s === 'string' && !!s.trim()
const positive = n => Number.isSafeInteger(n) && n > 0
const vector = (v, n) => Array.isArray(v) && v.length === n && v.every(Number.isFinite)
const grids = ['1280,720', '720,1280', '960,720', '528,704']
function secure(value) {
  let url
  try { url = new URL(value) } catch {}
  check(url?.protocol === 'https:' && url.host && !url.username && !url.password && !url.hash, '需要完整的 HTTPS 地址，请勿在地址中填写密钥。')
  return url
}
function decode(data) {
  check(text(data))
  const bytes = Buffer.from(data, 'base64')
  check(bytes.length && bytes.toString('base64') === data, '素材编码无效。')
  return bytes
}
function extension(buf) {
  const head = buf.toString('hex', 0, 12)
  if (head.startsWith('89504e470d0a1a0a')) return 'png'
  if (head.startsWith('ffd8ff')) return 'jpg'
  if (head.startsWith('762f3101')) return 'exr'
  if (head.startsWith('52494646') && head.endsWith('57454250')) return 'webp'
  throw new PublicError('素材格式无效。')
}
const mime = ext => ({png:'image/png',jpg:'image/jpeg',webp:'image/webp',exr:'image/x-exr'})[ext]

function keys(o, names) {
  check(object(o) && Object.keys(o).every(k => names.includes(k)))
}
function pose(p) {
  keys(p, ['position','quaternion','coordinateSystem'])
  check(vector(p.position,3) && vector(p.quaternion,4) && Math.abs(p.quaternion.reduce((s,v)=>s+v*v,0)-1)<1e-5)
  check((p.coordinateSystem ?? 'rub').toLowerCase()==='rub')
}
function lens(camera) {
  keys(camera, ['intrinsics','extrinsics'])
  const k = camera.intrinsics
  keys(k, ['width','height','fx','fy','cx','cy'])
  check(positive(k.width) && positive(k.height) && [k.fx,k.fy,k.cx,k.cy].every(Number.isFinite) && k.fx>0 && k.fy>0)
  pose(camera.extrinsics)
  return [k.width,k.height].join()
}
function budget(context,targets,returnDepth) {
  const n=context.length, m=targets.length
  const k=targets[0].intrinsics, c=context[0].camera.intrinsics
  const projected=n<=16 && m<=32 && k.height!==1280
  const steps=Math.min(16,m), gap=steps>1 ? Math.floor((m-2)/(steps-1)) : 0
  check(n+(projected?m:0)+steps-1+gap <= (projected?79:127), '本次渲染超出 Atlas 视图预算，请减少参考图或目标机位。')
  if (!returnDepth) return
  if (!projected || n>11) {
    check(k.width/k.height===c.width/c.height && targets.every(({intrinsics:l}) =>
      Math.abs(l.cx-l.width/2)<=l.width/20 && Math.abs(l.cy-l.height/2)<=l.height/20), '重建深度要求同画幅参考图，目标主点偏移须在 5% 内。')
  }
  const p=targets[0].extrinsics.position
  check([...targets,...context.map(f=>f.camera)].some(t=>t.extrinsics.position.reduce((s,x,i)=>s+(x-p[i])**2,0)>1e-12), '请先平移相机，仅转动或变焦无法恢复深度。')
}
function quote(task, title, quantity, first, extra=first, output) {
  return {kind:'catalog',rate:'Developer · 2026-12-07',task,title,quantity,first,extra,output,total:first+(quantity-1)*extra}
}
function parse(bytes) {
  // The bridge emits Int64 as a literal. Preserve it across parsing, receipt
  // creation and the paid POST, even when it exceeds Number.MAX_SAFE_INTEGER.
  return JSON.parse(bytes.toString('utf8'), (key,value,ctx) => {
    if (key === 'seed' && typeof value === 'number') {
      check(/^\d{1,19}$/.test(ctx.source) && BigInt(ctx.source)<=9223372036854775807n, '无效的 Atlas 种子。')
      return BigInt(ctx.source)
    }
    return value
  })
}
function serialize(value, ids) {
  return JSON.stringify(value, (key,v)=>{
    if (typeof v === 'bigint') return JSON.rawJSON(v.toString())
    if (key==='assetId' && ids) { check(ids.has(v)); return ids.get(v) }
    return object(v) ? Object.fromEntries(Object.keys(v).sort().map(k=>[k,v[k]])) : v
  })
}
function request(message) {
  const {task,body:b,files,requestId}=message
  check(text(requestId) && /^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/i.test(requestId) && object(files) && object(b))
  const attachments = new Map()
  function asset(o, format) {
    keys(o,['assetId'])
    const id=o.assetId
    check(identifier(id) && id.startsWith('asset_') && Object.hasOwn(files,id))
    if (!attachments.has(id)) {
      const data=decode(files[id]?.bytes)
      attachments.set(id,{data,ext:extension(data),digest:digest(data)})
    }
    const {ext,data}=attachments.get(id)
    if (format==='mask') {
      check(ext==='png' && data.length>32 && data.toString('hex',12,26)==='4948445200000500000002d00800','遮罩需要 1280 × 720 的 8 位单通道灰度 PNG。')
    } else if (format) check(format.includes(ext), '素材编码与请求字段不一致。')
  }
  function frame(f,mode) {
    const chisel=mode==='chisel'
    keys(f,mode==='context'?['imageAsset','camera']:['imageAsset','camera','depth','maskAsset'])
    const size=lens(f.camera)
    if (!chisel || f.imageAsset!==undefined) asset(f.imageAsset)
    if (f.maskAsset!==undefined) asset(f.maskAsset,chisel?'mask':null)
    const d=f.depth
    if (d!==undefined) {
      keys(d,chisel?['depthAsset','logDepthAsset','zMin','zMax','maskAsset']:['depthAsset','confidenceAsset'])
      if (d.depthAsset!==undefined) {
        check([d.logDepthAsset,d.zMin,d.zMax].every(x=>x===undefined))
        asset(d.depthAsset,['exr'])
      } else {
        check(chisel && [d.zMin,d.zMax].every(Number.isFinite) && d.zMin>0 && d.zMax>=d.zMin)
        asset(d.logDepthAsset,['png'])
      }
      if (d.maskAsset!==undefined) {check(!f.maskAsset || f.imageAsset);asset(d.maskAsset,'mask')}
      if (d.confidenceAsset!==undefined) asset(d.confidenceAsset)
    } else check(mode!=='rgbd' && (!f.maskAsset || f.imageAsset))
    return size
  }
  for (const key of ['enhancePrompt','returnDepth']) check(b[key]===undefined || typeof b[key]==='boolean')
  check(b.prompt===undefined || typeof b.prompt==='string')
  const model=b.modelParameters
  if (model!==undefined) {
    keys(model,task==='atlasGenerate'?['seed','numSteps']:['seed'])
    check(model.seed===undefined || typeof model.seed==='bigint')
    check(model.numSteps===undefined || Number.isSafeInteger(model.numSteps))
  }
  let count,price
  const render=['contextFrames','prompt','enhancePrompt','modelParameters','returnDepth']
  const context=b.contextFrames, depth=b.returnDepth
  switch (task) {
    case 'atlasTextToImage':
      keys(b,['aspectRatio','prompt','numSamples'])
      check(text(b.prompt) && ['16:9','9:16','4:3','3:4'].includes(b.aspectRatio) && [1,2,4].includes(b.numSamples))
      count=b.numSamples
      price=quote('image','图片生成',count,40,40,'RGB')
      break
    case 'images2PosedRGBD':
    case 'atlasComposePrompt': {
      const caption=task==='atlasComposePrompt'
      keys(b,caption?['frames','prompt']:['frames','canonicalizeToFirstFrame','targetResolution'])
      if (!caption) check(b.canonicalizeToFirstFrame===false && vector(b.targetResolution,2) && grids.includes(b.targetResolution.join()))
      check(Array.isArray(b.frames) && b.frames.length && b.frames.length<=(caption?32:64))
      for (const f of b.frames) {keys(f,['imageAsset']);asset(f.imageAsset,caption?['png']:['png','jpg'])}
      count=b.frames.length
      price=caption?quote('caption','提示词增强',1,20):quote('pose','照片估深',count,2)
      break
    }
    case 'atlasChisel': {
      keys(b,[...render,'targetFrames','voxelGridOrientation','voxelSize','styleReferenceImageAsset'])
      const targets=b.targetFrames
      check(text(b.prompt) && Array.isArray(targets) && targets.length && (context===undefined || Array.isArray(context)))
      const first=targets[0]
      for (const f of targets) {
        check(frame(f,'chisel')===grids[0] && ['imageAsset','depth','maskAsset'].every(k=>!!f[k]===!!first[k]) &&
          !!f.depth?.maskAsset===!!first.depth?.maskAsset)
      }
      count=targets.length
      if (depth) check(targets.some(f=>f.camera.extrinsics.position.join()!==first.camera.extrinsics.position.join()), '返回深度需要不同位置的机位。')
      if (b.styleReferenceImageAsset!==undefined) asset(b.styleReferenceImageAsset)
      check(b.voxelSize===undefined || Number.isFinite(b.voxelSize) && b.voxelSize>=0)
      check(b.voxelGridOrientation===undefined || ['world','gauge'].includes(b.voxelGridOrientation))
      for (const f of context??[]) frame(f,'context')
      check(count*(first.depth||first.imageAsset?4:1)+(context?.length??0)<=128, 'Atlas Chisel 单次最多处理 128 个视图单位。')
      break
    }
    case 'atlasGenerate': {
      keys(b,[...render,'targetCameras'])
      const targets=b.targetCameras
      check(Array.isArray(targets) && targets.length && Array.isArray(context) && context.length)
      check(new Set(targets.map(lens)).size===1 && grids.includes(lens(targets[0])))
      check(new Set(context.map(f=>frame(f,'rgbd'))).size===1)
      budget(context,targets,depth)
      count=targets.length
      break
    }
    case 'posedImages2Splats': {
      keys(b,['posedFrames','refine','enhancePrompt','prompt','regionOfInterest'])
      const {posedFrames:frames,refine,regionOfInterest:roi}=b
      check(typeof refine==='boolean' && Array.isArray(frames) && frames.length>=2 && frames.length<=(refine?512:32))
      if (roi!==undefined) {
        keys(roi,['frame','halfExtents'])
        pose(roi.frame)
        check(roi.frame.coordinateSystem==='rub' && Math.abs(roi.frame.quaternion.reduce((s,v)=>s+v*v,0)-1)<=1e-6 &&
          vector(roi.halfExtents,3) && roi.halfExtents.every(x=>x>0))
      }
      check(new Set(frames.map(f=>frame(f,'rgbd'))).size===1 && grids.includes(lens(frames[0].camera)))
      count=frames.length
      price=refine?quote('refined','高斯精修',1,5000):quote('draft','高斯草稿',1,500)
      price.kind='splat'
      break
    }
    default: check(false)
  }
  if (!price) {
    const chisel=task==='atlasChisel'
    price=quote(chisel?'chisel':'render',chisel?'Chisel 生成':'新视角生成',count,depth?50:40,depth?10:8,depth?'RGBD':'RGB')
  }
  check(Object.keys(files).length===attachments.size,'检测到额外素材，已停止上传。')
  const digests=new Map(Array.from(attachments,([id,f])=>[id,f.digest]))
  const exact=digest(serialize([task,b],digests))
  const familyBody={...b}
  if (model) {
    const {seed,...rest}=model
    familyBody.modelParameters=Object.keys(rest).length?rest:undefined
  }
  return {task,id:requestId.toUpperCase(),count,price,attachments,exact,family:digest(serialize([task,familyBody],digests)),
    seed:model?.seed?.toString(),body:ids=>serialize(b,ids)}
}
module.exports={PublicError,check,digest,sign,identifier,object,text,positive,secure,decode,extension,mime,lens,parse,request}
