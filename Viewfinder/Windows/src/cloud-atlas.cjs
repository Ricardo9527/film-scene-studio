'use strict'
const fs=require('node:fs/promises')
const path=require('node:path')
const {check,text,object,identifier,request,digest,sign}=require('./cloud-protocol.cjs')
const {createTransport,createAssetCache}=require('./cloud-transport.cjs')
const {atomic,describe,createOutputs}=require('./cloud-outputs.cjs')

const damaged='Atlas 恢复记录损坏或与当前 Key 不符，请核对原任务。'
const busy='这次生成请求已在处理，请查看原任务。'
const held=new Set()
const terminal=row=>['success','failed','rejected'].includes(row.state)
const publicEntry=({scope,family,exact,body,used,seed,released,...entry})=>entry

// One authenticated file is both the frozen receipt and the credit entry.
// No second write can leave a paid POST without its original body and key.
function ledger(dir) {
  const root=path.join(dir,'receipts')
  const file=id=>path.join(root,id+'.json')
  async function records() {
    const names=await fs.readdir(root).catch(e=>{if (e.code==='ENOENT') return [];throw e})
    return Promise.all(names.filter(s=>s.endsWith('.json')).map(async name=>{
      const record=JSON.parse(await fs.readFile(path.join(root,name),'utf8'))
      check(text(record.seal) && record.row?.id+'.json'===name && /^[0-9A-F-]{36}\.json$/.test(name),damaged)
      return record
    }))
  }
  function verify(record,key) {
    check(record?.seal===sign(key,JSON.stringify(record?.row)),damaged)
    return record.row
  }
  async function save(row,key) {
    const seal=sign(key,JSON.stringify(row))
    await atomic(file(row.id),JSON.stringify({row,seal}))
  }
  async function read(id,key) {
    return verify(JSON.parse(await fs.readFile(file(id),'utf8')),key)
  }
  async function history() {
    return (await records()).map(({row})=>publicEntry(row)).sort((a,b)=>b.date.localeCompare(a.date))
  }
  return {records,verify,save,read,history}
}

function createAtlas(options) {
  const directory=path.join(options.directory,'Atlas-v1')
  const book=ledger(directory),transport=createTransport(options.fetch,path.join(directory,'retry-after.json')),assets=createAssetCache()
  const outputs=createOutputs(directory,assets,options.imageSize)
  const completed=new Map(),cancelling=new Set(),operations=new Map()
  let abort=new AbortController()
  const reset=()=>{
    abort.abort()
    abort=new AbortController()
    completed.clear()
    operations.clear()
    cancelling.clear()
    outputs.reset()
  }
  async function atlas(m,ctx,approval) {
    const signal=abort.signal
    const current=()=>!signal.aborted && ctx.current()
    check(current() && text(ctx.workspace) && ctx.project===ctx.document,'请先保存当前工程再使用 Atlas。')
    check(text(m.projectID) && text(m.sceneID),'缺少当前工程或场景标识。')
    const key=await options.atlasKey()
    check(text(key),'请在设置中保存 Atlas API Key，然后继续。')
    const client=transport(key,signal)
    const canonical=await fs.realpath(ctx.workspace)
    const scope=digest(JSON.stringify([process.platform==='win32'?canonical.toLowerCase():canonical,m.projectID,m.sceneID]))
    const opKey=id=>JSON.stringify([scope,id])
    const cache=object(m.assetCache)?m.assetCache:{}
    const delta=(row,recover)=>({id:row.operation,done:false,assetCache:assets.delta(row.used,cache,recover)})

    async function store(op,row) {
      if (completed.has(row.id)) return completed.get(row.id).result
      const parsed=describe(op,row)
      if (op.done) {
        row.state=op.error?'failed':'success'
        if (op.error) {row.released=true;delete row.used}
        await book.save(row,key)
        cancelling.delete(row.id)
        if (current()) completed.set(row.id,parsed)
      }
      return parsed.result
    }
    async function post(row,recover) {
      check(current() && key===await options.atlasKey() && current(),'工程或 API Key 已变更，未提交。')
      let op
      try {
        op=await client.api('tasks:'+row.task,row.body,row.id)
        check(identifier(op.id) && typeof op.done==='boolean','未收到有效的 Atlas 操作编号，请核对原任务。')
      } catch (e) {
        row.state=e.rejected?'rejected':'uncertain'
        if (e.rejected) {row.released=true;delete row.body;delete row.used}
        await book.save(row,key)
        throw e
      }
      row.operation=op.id
      row.state='submitted'
      delete row.body
      await book.save(row,key)
      if (current()) operations.set(opKey(row.operation),row.id)
      // Even if the initial result is incomplete, deliver the operation ID.
      // A subsequent wait re-reads it without another paid submission.
      if (op.done) {
        try {await store(op,row)} catch {}
      }
      return delta(row,recover)
    }
    async function submit(req) {
      const records=await book.records()
      check(!records.some(({row})=>row.id===req.id),busy)
      const matches=records.filter(({row})=>row.scope===scope && row.family===req.family && !row.released)
      check(matches.length<=1,damaged)
      if (matches.length) {
        const old=book.verify(matches[0],key)
        check(old.exact===req.exact && old.task===req.task,'原任务的种子或输入不同，请从原迭代继续。')
        if (old.operation) {
          check(!m.savedOperations?.includes(old.operation),'上次结果已保存，任务回执未清理。本次未提交。')
          return delta(old,true)
        }
        const age=Date.now()-Date.parse(old.date)
        check(age>=0 && age<30*86400000 && !terminal(old) && text(old.body),'原 Atlas 回执待核对，请先查看 Developer 用量。')
        check(current() && await options.confirm({title:'恢复原任务？',button:'恢复原任务',
          detail:'原报价 '+old.price.total+' Atlas Developer 积分，种子 '+(old.seed??'未指定')+'。\n将用原请求和原幂等键重试提交。如果原键已失效，可能产生新的费用。'})===true,'已取消恢复原任务。')
        const latest=await book.read(old.id,key)
        check(JSON.stringify(latest)===JSON.stringify(old),damaged)
        return post(old,true)
      }
      const approved=approval && performance.now()-approval.time<=120000 && approval.document===ctx.document &&
        approval.projectID===m.projectID && approval.sceneID===m.sceneID && approval.task===req.task &&
        approval.count===req.count && approval.credits===req.price.total
      const volume=Array.from(req.attachments.values()).reduce((s,f)=>s+f.data.length,0)
      const amount=req.price.total.toLocaleString('en-US')
      const size=volume.toLocaleString('en-US')+' 字节'
      const rate=req.price.rate+(req.price.output?' · '+req.price.output:'')
      const quote='预计 '+amount+' Atlas Developer 积分（'+rate+'）。'
      let detail=quote+'\n'+req.task+' · '+req.count+' 个机位或帧。将向当前 Key 的 Atlas 项目提交机位、本次提示词及 '+
        req.attachments.size+' 份素材（'+size+'）。实际费用以 Atlas 结算为准。'
      if (req.task==='atlasTextToImage') {
        detail='将向当前 Key 的 Atlas 项目提交提示词，生成 '+req.count+' 张 '+m.body.aspectRatio+' 图片。\n'+quote+'选图后估深另行确认。'
      } else if (req.task==='images2PosedRGBD') {
        detail='将向当前 Key 的 Atlas 项目提交本批 '+req.count+' 张照片（'+size+'），估算深度和机位。\n'+quote+'场景描述另行确认。'
      } else if (req.task==='atlasComposePrompt') {
        detail='本次将提交 '+req.count+' 张参考图和原始提示词。\n预计 '+amount+' Atlas Developer 积分，按一次增强请求计费。图片渲染另行确认。\natlasComposePrompt · '+size
      }
      check(current() && (approved || await options.confirm({title:'提交'+req.price.title+'？',detail,button:'确认提交 · '+amount+' 积分'})===true),'已取消本次生成。')
      check(current() && key===await options.atlasKey() && current(),'工程或 API Key 已变更，未上传。')
      const row={id:req.id,group:req.id,projectID:m.projectID,sessionID:m.sceneID,project:text(m.projectName)?m.projectName:'统一工作区',
        session:text(m.sceneName)?m.sceneName:'场景',task:req.task,count:req.count,price:req.price,date:new Date().toISOString(),
        scope,family:req.family,exact:req.exact,seed:req.seed,state:'submitted'}
      try {
        const {ids,used}=await assets.resolve(key,client,req.attachments,cache)
        check(current(),'已取消本次生成。')
        row.body=req.body(ids)
        row.used=used
      } catch (e) {
        await book.save({...row,state:'unsent',released:true},key)
        throw e
      }
      await book.save(row,key)
      return post(row,false)
    }
    if (m.action==='submit') {
      const req=request(m)
      const lock=scope+req.family
      check(!held.has(lock) && !held.has(req.id),busy)
      held.add(lock);held.add(req.id)
      try {return await submit(req)}
      finally {held.delete(lock);held.delete(req.id)}
    }
    const id=m.operation
    check(identifier(id),'无效的 Atlas 操作编号。')
    let row
    if (operations.has(opKey(id))) row=await book.read(operations.get(opKey(id)),key)
    else {
      const record=(await book.records()).find(r=>r.row.scope===scope && r.row.operation===id)
      check(record,'只能读取原工程位置已确认提交的 Atlas 任务。')
      row=book.verify(record,key)
      operations.set(opKey(id),row.id)
    }
    check(row.operation===id && row.scope===scope && current(),damaged)
    const cached=completed.get(row.id)
    const opPath='operations/'+id
    const source=asset=>{
      const type=cached?.types.get(asset)
      check(identifier(asset) && type,'只能下载所选任务的生成结果。')
      return type
    }
    switch (m.action) {
      case 'get':
      case 'wait': {
        if (cached) return cached.result
        const op=await (m.action==='wait'?client.api(opPath+':wait',{timeoutSecs:30}):client.api(opPath))
        return store(op,row)
      }
      case 'downloadStatus': return {retryAfter:await client.retryAfter()}
      case 'prepareOutputs':
        check(Array.isArray(m.assets))
        m.assets.forEach(source)
        for (const asset of m.assets) outputs.prepare(client,key,row,asset,source(asset),signal)
        return {done:true}
      case 'output':
        return Buffer.from(JSON.stringify(await outputs.output(client,key,row,m.asset,source(m.asset),signal)))
      case 'invalidateOutput':
        source(m.asset)
        await outputs.invalidate(key,row,m.asset,m.checkpoint)
        return {}
      case 'release':
        check(terminal(row),'Atlas 任务尚未结束，已保留恢复记录。')
        if (!row.released) {
          row.released=true
          delete row.used
          await book.save(row,key)
        }
        completed.delete(row.id)
        await outputs.release(row)
        return {}
      case 'cancel':
        if (cached || terminal(row)) return {status:'finished'}
        if (cancelling.has(row.id)) return {status:'requested'}
        cancelling.add(row.id)
        // The workspace keeps waiting for an authoritative terminal result.
        try {await client.api(opPath+':cancel',{requestId:row.id,reason:'Cancelled in Film Scene'})}
        catch (e) {cancelling.delete(row.id);throw e}
        return {status:'requested'}
      default: check(false)
    }
  }
  return {atlas,history:book.history,reset}
}
module.exports={createAtlas}
