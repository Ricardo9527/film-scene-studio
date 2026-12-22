'use strict'
const {setTimeout:delay}=require('node:timers/promises')
const {PublicError,check,identifier,text,object,positive,decode,secure,mime}=require('./cloud-protocol.cjs')
const {photo}=require('./cloud-media.cjs')

function validateSite(site) {
  check(text(site?.name) && text(site.model) && ['inline','uploads'].includes(site.wire),'请填写站点名称、模型和接口格式。')
  const origin=secure(site.endpoint).origin
  for (const value of [site.endpoint,...(site.wire==='uploads'?[site.uploadEndpoint]:[]),...(site.pollEndpoint?[site.pollEndpoint]:[])]) {
    const url=secure(value)
    check(url.origin===origin && !url.search,'上传、查询必须与生成地址同源，地址不能包含查询参数。')
  }
  return site
}
function profile(site) {
  if (!site) return {}
  const {name,model,revision,endpoint,wire}=validateSite(site)
  return {name,model,revision,endpoint,wire}
}
const changed='机位、站点或生成选项已变化，请重新确认。未发送。'
function validate(batch,ticket) {
  const {phase,resolution,revision,jobs,inputs,prompt}=batch
  check(ticket && ticket.key===batch.approval && phase===ticket.phase && resolution===ticket.resolution &&
    revision===ticket.revision && Array.isArray(jobs) && jobs.length===ticket.cameras.length &&
    jobs.every((j,i)=>j.camera===ticket.cameras[i]) && jobs.filter(j=>j.resume==null).length===ticket.fresh,changed)
  check(['A','B','local'].includes(phase) && /^[1-4]K$/.test(resolution) && text(prompt) && object(inputs) && jobs.length,'请填写生成说明和待生成机位。')
  const cameras=new Set(),used=new Set()
  for (const {camera,refs,width,height,resume} of jobs) {
    check(/^\d+$/.test(camera) && (phase==='A'?camera===jobs[0].camera:!cameras.has(camera)) &&
      [width,height].every(n=>positive(n) && n<=2147483647) && (resume==null || identifier(resume)) &&
      Array.isArray(refs) && refs.every(id=>typeof id==='string' && Object.hasOwn(inputs,id)),'机位编号、画幅或参考图有误。')
    cameras.add(camera)
    refs.forEach(id=>used.add(id))
    if (phase==='local') {
      check(jobs.length===1 && refs.length>=3 && new Set(refs).size===refs.length && refs.at(-1)==='rgb'+camera &&
        refs.at(-2)==='depth'+camera && refs.slice(0,-2).every(id=>/^ref\d+$/.test(id) && id.slice(3)!==camera),'局部重做的参考机位或目标图不正确。')
    } else check(refs.length===(phase==='A'?2:3),'参考图数量有误。')
  }
  check(used.size===Object.keys(inputs).length,'检测到额外素材，已停止上传。')
}
function bodyFor(site,batch,{refs,width,height},images) {
  const body={model:site.model,prompt:batch.prompt},ordered=refs.map(id=>images.get(id))
  if (site.wire==='uploads') {
    const gcd=(a,b)=>b===0?a:gcd(b,a%b),d=gcd(width,height)
    return {...body,image_urls:ordered,size:width/d+':'+height/d,n:1,resolution:batch.resolution.toLowerCase(),quality:'high',output_format:'png'}
  }
  const scale=Number(batch.resolution[0])*1024/Math.sqrt(width*height)
  return {...body,image:ordered,size:Math.round(width*scale/8)*8+'x'+Math.round(height*scale/8)*8,response_format:'url'}
}
async function generate(options,batch,ticket,current,signal) {
  validate(batch,ticket)
  const site=validateSite(await options.seedreamSite())
  check(site.revision===batch.revision && text(site.key) && !/[\r\n]/.test(site.key) && current(),changed)
  const {jobs,inputs}=batch
  if (batch.phase==='local' && /(^|\.)toapis\.com$/i.test(secure(site.endpoint).hostname)) {
    check(jobs[0].refs.length<=10,'此站点最多接收 10 张图片，请保留至多 8 张参考，另需目标深度和原片。')
  }
  const progress=async label=>{
    if (current()) try {await options.progress?.(label)} catch {}
  }
  const interrupted='连接中断，请先核对站点任务，避免重复扣费。'
  async function send(url,init={}) {
    check(current() && !signal.aborted,changed)
    let res
    try {res=await options.fetch(url,{...init,credentials:'omit',redirect:'error',signal})}
    catch {throw new PublicError(interrupted)}
    check(res.ok,'服务返回 HTTP '+res.status+'。请先核对站点任务记录。')
    return res
  }
  async function request(url,body) {
    const headers={Authorization:'Bearer '+site.key}
    if (body && !(body instanceof FormData)) {
      headers['Content-Type']='application/json'
      body=JSON.stringify(body)
    }
    const res=await send(url,{headers,method:body?'POST':'GET',body})
    const value=await res.json().catch(()=>null)
    check(object(value),'站点响应格式不正确，请先核对站点任务。')
    return value
  }
  const needed=[...new Set(jobs.filter(j=>j.resume==null).flatMap(j=>j.refs))]
  const checked=await Promise.all(needed.map(async id=>{
    const data=decode(inputs[id]),ext=await photo(data,options.imageSize)
    return {id,data,ext}
  }))
  if (needed.length && site.wire==='uploads') await progress('正在上传参考图片到'+site.name+'…')
  const images=new Map()
  await Promise.all(checked.map(async ({id,data,ext})=>{
    if (site.wire==='inline') images.set(id,'data:'+mime(ext)+';base64,'+inputs[id])
    else {
      const form=new FormData()
      form.append('file',new Blob([data],{type:mime(ext)}),'reference.'+ext)
      const result=await request(site.uploadEndpoint,form)
      images.set(id,secure(result.data?.url??result.url).href)
    }
  }))
  await progress(needed.length?'正在向'+site.name+'提交生成请求…':'正在查询原任务…')
  check((await options.seedreamSite())?.revision===batch.revision && current(),changed)
  let done=0
  return Promise.all(jobs.map(async job=>{
    const result={camera:job.camera,retryable:false,task:job.resume??undefined}
    try {
      let reply
      if (!result.task) {
        reply=await request(site.endpoint,bodyFor(site,batch,job,images))
        const task=reply.task_id??reply.id
        if (identifier(task)) result.task=task
      }
      for (;;) {
        if (reply) {
          const status=String(reply.status??'').toLowerCase()
          if (['error','failed','cancelled','canceled','rejected'].includes(status) || object(reply.error)) {
            delete result.task
            result.retryable=true
            throw new PublicError('服务报告失败，重新生成可能计费。')
          }
          const row=(reply.result??reply).data?.[0]
          if (row) {
            await progress('正在下载机位 '+job.camera+' 的结果…')
            const data=row.b64_json?decode(row.b64_json):Buffer.from(await (await send(secure(row.url??row.image_url).href)).arrayBuffer())
            result.mime=mime(await photo(data,options.imageSize))
            result.bytes=data.toString('base64')
            break
          }
          check(result.task && !['completed','succeeded','success'].includes(status),'缺少结果，请先核对服务商后台。')
          await progress(site.name+' 已接单，等待生成结果…')
          await delay(2000,null,{signal})
        }
        reply=await request((site.pollEndpoint||site.endpoint).replace(/\/+$/,'')+'/'+result.task)
      }
    } catch (e) {result.error=e instanceof PublicError?e.message:interrupted}
    if (++done<jobs.length) await progress('已处理 '+done+' / '+jobs.length+' 张，等待其余结果…')
    return result
  }))
}
module.exports={generate,profile,validateSite}
