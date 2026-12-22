'use strict'
const {randomUUID}=require('node:crypto')
const {PublicError,check,text,positive,object,parse}=require('./cloud-protocol.cjs')
const {createAtlas}=require('./cloud-atlas.cjs')
const {testAtlas}=require('./cloud-transport.cjs')
const {generate,profile,validateSite}=require('./cloud-seedream.cjs')
const {createEdit}=require('./cloud-edit.cjs')

// One instance per window. Binding, activation and uploaded bytes are supplied
// by native code only; never take these capabilities from an IPC payload.
function createCloud(configuration) {
  const options={fetch:globalThis.fetch,...configuration}
  const atlas=createAtlas(options),edit=createEdit(options),approvals=new Map()
  let seed,abort=new AbortController()
  function reset() {
    approvals.clear()
    seed=null
    abort.abort()
    abort=new AbortController()
    atlas.reset()
    edit.reset()
  }
  async function handle(args,ctx={}) {
    try {
      const {document,activation,project,bytes,workspace}=ctx
      const signal=abort.signal
      const current=()=>!signal.aborted && ctx.current?.()===true
      switch (args.op) {
        case 'status': return {configured:text(await options.atlasKey())}
        case 'seedreamSettings': await options.seedreamSettings();return profile(await options.seedreamSite())
        case 'seedreamInfo': return profile(await options.seedreamSite())
        case 'approve': {
          const {task,count,credits,projectID,sceneID}=args
          if (!(activation===true && current() && text(document) && document===args.project && text(projectID) && text(sceneID) &&
            ['atlasGenerate','atlasChisel','images2PosedRGBD','posedImages2Splats'].includes(task) && positive(count) && positive(credits))) return null
          const time=performance.now(),key=randomUUID()
          for (const [id,v] of approvals) if (time-v.time>120000) approvals.delete(id)
          approvals.set(key,{time,document,task,count,credits,projectID,sceneID})
          return key
        }
        case 'approveSeedream': {
          const {phase,revision,cameras,fresh,resolution}=args
          check(activation===true && current() && text(document) && text(phase) && text(revision) && text(resolution) &&
            Array.isArray(cameras) && cameras.length && cameras.every(text) && Number.isSafeInteger(fresh) && fresh>=0 && fresh<=cameras.length,'本次点击已失效，请重新点击生成。')
          seed={document,key:randomUUID(),phase,revision,cameras:cameras.slice(),fresh,resolution}
          return seed.key
        }
        case 'seedreamGenerate': {
          const ticket=seed
          seed=null
          check(current() && text(workspace) && project===document && ticket?.document===document && ticket,'请先保存工程，并重新点击生成。')
          const result=await generate(options,JSON.parse(bytes),ticket,current,signal)
          return Buffer.from(JSON.stringify(result))
        }
        case 'atlas': {
          check(Buffer.isBuffer(bytes) && current(),'无效的 Atlas 请求。')
          const request=parse(bytes)
          check(object(request),'无效的 Atlas 请求。')
          const approval=approvals.get(request.approval)
          approvals.delete(request.approval)
          return await atlas.atlas(request,{document,workspace,project,current},approval)
        }
        case 'editHandoff':
          check(current(),'修改任务已关闭。')
          return await edit.handle(JSON.parse(bytes),current)
        default: check(false,'未知的云端请求。')
      }
    } catch (error) {
      if (error instanceof PublicError) throw error
      throw new PublicError('无法读取配置、任务回执或素材。请检查本机文件，已提交的任务请继续原任务。')
    }
  }
  return {handle,reset,history:atlas.history}
}
module.exports={createCloud,validateSite,testAtlas}
