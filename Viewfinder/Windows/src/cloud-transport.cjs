'use strict'
const {randomUUID}=require('node:crypto')
const fs=require('node:fs/promises')
const {atomicWrite}=require('./preferences.cjs')
const {setTimeout:delay}=require('node:timers/promises')
const {PublicError, check, object, text, identifier, sign, secure, mime}=require('./cloud-protocol.cjs')
const base='https://api.atlas.worldlabs.ai/api/v2/'
const offline='Atlas 网络请求中断，请继续原任务。'
const advice={401:'请检查 API Key 是否正确或已失效。',403:'请确认该 Key 已开启访问权限。',402:'项目余额不足或已达消费上限。',429:'请求过于频繁，请稍后重试。'}
async function testAtlas(key,send=fetch) {
  check(text(key),'请先配置 Atlas API Key。')
  let res
  try {
    res=await send(base+'assets?pageSize=1',{headers:{'WLT-Api-Key':key,Accept:'application/json'},redirect:'error',signal:AbortSignal.timeout(15000)})
    await res.body?.cancel()
  } catch {throw new PublicError('无法连接 Atlas 服务，请检查网络。')}
  check(res.ok,'Atlas 连接测试失败（HTTP '+res.status+'）。'+(advice[res.status]||''))
  return '连接成功 · Key 有效并具备资产访问权限'
}

// Only reads may be replayed. Retry-After from any storage host pauses
// admission of other reads too. Never apply this loop to a paid POST.
function createTransport(send,deadlineFile) {
  let deadline=0, backoff=1, loaded, writing=Promise.resolve()
  function loadDeadline() {
    return loaded??=fs.readFile(deadlineFile,'utf8').then(value=>{
      const saved=Number(value)
      if (Number.isFinite(saved)) deadline=Math.max(deadline,saved)
    }).catch(()=>{})
  }
  const retryAfter=()=>Math.max(0,(deadline-Date.now())/1000)
  async function http(url, options, read) {
    let attempts=0
    if (read) await loadDeadline()
    for (;;) {
      while (read && retryAfter()) await delay(Math.min(2147483647,retryAfter()*1000),null,{signal:options.signal})
      let res
      try {
        res=await send(url,{...options,redirect:'error',credentials:'omit'})
        if (!read || res.status!==429) {
          if (read && res.ok && !retryAfter()) backoff=1
          return res
        }
      } catch (e) {
        if (read && !options.signal?.aborted && attempts<3 &&
            ['ECONNRESET','ETIMEDOUT','UND_ERR_SOCKET','UND_ERR_HEADERS_TIMEOUT','UND_ERR_CONNECT_TIMEOUT'].includes(e.cause?.code)) {
          await delay((250+Math.random()*125)*2**attempts++,null,{signal:options.signal})
          continue
        }
        throw new PublicError(offline)
      }
      const retry=res.headers.get('retry-after')?.trim()
      const seconds=retry && (/^\d+(\.\d+)?$/.test(retry)?Number(retry):(Date.parse(retry)-Date.now())/1000)
      const next=Date.now()+1000*(seconds>0 && Number.isFinite(seconds)?seconds:backoff)
      if (!retryAfter()) backoff=Math.min(60,backoff*2)
      if (next>deadline) {
        deadline=next
        writing=writing.then(()=>atomicWrite(deadlineFile,String(deadline))).catch(()=>{})
        await writing
      }
      await res.body?.cancel()
    }
  }
  return function client(key,signal) {
    async function api(path,body,idempotency) {
      const read=body===undefined || path.endsWith(':wait') || path.endsWith(':createReadUrl')
      const headers={'WLT-Api-Key':key}
      if (idempotency) headers['Idempotency-Key']=idempotency
      if (body!==undefined) headers['Content-Type']='application/json'
      const res=await http(base+path,{headers,method:body===undefined?'GET':'POST',
        body:typeof body==='string'?body:JSON.stringify(body),signal:read?signal:undefined},read)
      if (!res.ok || path.startsWith('assets:batchGet') && res.status!==200) {
        const err=new PublicError('Atlas 请求失败（HTTP '+res.status+'）。'+(advice[res.status]||
          ([400,422].includes(res.status)?'请检查输入图片、深度和机位。':'请稍后继续原任务。')))
        err.rejected=path.startsWith('tasks:') && [400,401,402,403,422,429].includes(res.status)
        await res.body?.cancel().catch(()=>{})
        throw err
      }
      const json=await res.json().catch(()=>null)
      check(object(json),'Atlas 回执格式异常，请继续原任务。')
      return json
    }
    async function existing(ids) {
      const tasks=[],present=new Set()
      for (let i=0;i<ids.length;i+=100) {
        const batch=ids.slice(i,i+100)
        tasks.push(api('assets:batchGet?'+batch.map(id=>'ids='+id).join('&')).then(({assets})=>{
          const seen=new Set()
          check(Array.isArray(assets),'Atlas 素材核对失败，未提交生成。')
          for (const {id,state} of assets) {
            check(batch.includes(id) && !seen.has(id) && ['READY','DELETED'].includes(state),'Atlas 素材状态异常，未提交生成。')
            seen.add(id)
            if (state==='READY') present.add(id)
          }
        }))
      }
      await Promise.all(tasks)
      return present
    }
    async function upload({ext,data}) {
      const asset={displayName:'viewfinder.'+ext}
      if (data.length<10*1024*1024) asset.base64=data.toString('base64')
      const {id}=await api('assets',{asset},'vf-'+randomUUID())
      check(identifier(id),'Atlas 未返回素材编号。')
      if (!asset.base64) {
        const path='assets/'+id
        const {uploadUrl,method,headers}=await api(path+':createUploadUrl',{contentType:mime(ext),contentLength:data.length})
        check(['PUT','POST'].includes(method) && object(headers),'上传地址无效。')
        const res=await http(secure(uploadUrl).href,{method,headers,body:data,signal},false)
        await res.body?.cancel()
        check(res.ok,'Atlas 大文件上传失败。')
        check((await api(path+':completeUpload',{})).id===id,'上传回执与原始素材不符。')
      }
      return id
    }
    async function download(id,link) {
      // Authenticated operations supply links. Never attach WLT-Api-Key to a CDN.
      const get=url=>http(secure(url).href,{signal},true)
      if (link) {
        const res=await get(link)
        if (res.status===200) return Buffer.from(await res.arrayBuffer())
        await res.body?.cancel()
        check([400,401,403,404,410].includes(res.status),'Atlas 素材下载失败，请继续原任务。')
      }
      const {readUrl}=await api('assets/'+id+':createReadUrl',{})
      const res=await get(readUrl)
      check(res.status===200,'Atlas 素材下载失败，请继续原任务。')
      return Buffer.from(await res.arrayBuffer())
    }
    return {api,existing,upload,download,retryAfter:async()=>{await loadDeadline();return retryAfter()}}
  }
}

// Compatible with Mac/ChiselAtlasAssets.swift. The same signed project cache
// works on either platform with the same key. Shared work ends at upload.
function createAssetCache() {
  const latest=new Map(),active=new Map()
  let order=0
  const index=(key,digest)=>sign(key,'atlas/bytes/v1/'+digest)
  const token=(key,i,id)=>id+'.'+sign(key,'atlas/asset/v1/'+i+'/'+id)
  function remember(key,i,id,serial) {
    if (!(latest.get(i)?.serial>serial)) latest.set(i,{serial,id,token:token(key,i,id)})
    return latest.get(i)
  }
  async function resolve(key,client,files,cache) {
    const unique=new Map(),indices=new Map(),jobs=new Map(),serial=++order
    for (const [local,file] of files) {
      const i=index(key,file.digest)
      indices.set(local,i)
      if (active.has(i)) jobs.set(i,active.get(i))
      else {
        const saved=latest.get(i)?.token ?? cache[i]
        const id=typeof saved==='string' && saved.split('.')[0]
        const candidate=identifier(id) && token(key,i,id)===saved?id:null
        unique.set(i,{file,candidate})
      }
    }
    const ids=[...new Set([...unique.values()].map(e=>e.candidate).filter(Boolean))]
    const lookup=client.existing(ids)
    for (const [i,{file,candidate}] of unique) {
      const job=lookup.then(async present=>{
        const found=present.has(candidate)
        const id=found?candidate:await client.upload(file)
        check(found || id!==candidate,'Atlas 未返回新的素材编号。')
        return remember(key,i,id,serial)
      }).finally(()=>active.delete(i))
      active.set(i,job)
      jobs.set(i,job)
    }
    const used={},resolved=new Map()
    await Promise.all(Array.from(jobs,async ([i,promise])=>{
      const entry=await promise
      used[i]=entry.token
      resolved.set(i,entry.id)
    }))
    return {ids:new Map(Array.from(indices,([k,i])=>[k,resolved.get(i)])),used}
  }
  function delta(used,cache,recover) {
    const result={}
    for (const [i,v] of Object.entries(used||{})) {
      const current=latest.get(i)?.token??v
      if (cache[i]!==current && !(recover && cache[i])) result[i]=current
    }
    return result
  }
  function output(key,id) {
    const serial=++order
    return digest=>{
      const i=index(key,digest)
      return {[i]:remember(key,i,id,serial).token}
    }
  }
  return {resolve,delta,output}
}
module.exports={createTransport,createAssetCache,testAtlas}
