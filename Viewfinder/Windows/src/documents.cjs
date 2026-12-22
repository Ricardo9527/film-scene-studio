'use strict'
const fs=require('node:fs/promises')
const path=require('node:path')
const {randomUUID}=require('node:crypto')
const {safeName}=require('./transfers.cjs')

const projectFile=[{name:'Film Scene 工程',extensions:['filmscene']}]
const unbound=()=>({kind:'native',token:randomUUID(),id:randomUUID(),name:'未命名工程'})
function fileName(name) {
  return [...safeName(name).replace(/\.filmscene$/i,'')].slice(0,64).join('')||'新工程'
}
async function unused(folder,base) {
  for (let i=1;;i++) {
    const file=path.join(folder,base+(i===1?'':' '+i)+'.filmscene')
    try { await fs.lstat(file) } catch(e) {
      if (e.code==='ENOENT') return file
      throw e
    }
  }
}

// Native paths are bound to a single live page token. Keep the old binding
// until the workspace has successfully decoded AND rendered the replacement.
function createDocuments({storage,prefs,transfers,page,notify,dialogs,resources,onCommit,onRecent,readOnly=false}) {
  let active={...unbound(),token:'window'}, candidate, switching=false, writing=false, closing=false
  const backupDirectory=prefs.backupDirectory
  const release=async doc=>{if (doc?.revision) await storage.release(doc.revision)}
  async function remember(doc) {
    if (!doc.path || readOnly) return
    try { await prefs.remember(doc); onRecent?.(doc.path) }
    catch { notify('工程已打开或保存，但未能更新最近工程记录') }
  }
  async function leave(permit) {
    const state=await page('flush',permit)
    if (state==='clean'||state==='saved') return true
    if (state==='failed') {
      const action=await dialogs.message({type:'warning',message:'无法自动保存工程',
        detail:'请检查保存位置和可用空间。当前窗口中的更改仍然保留。',
        buttons:['继续编辑','另存副本…'],defaultId:0,cancelId:0})
      if (action===1) await page('save',true)
      return false
    }
    const pending=state==='manual' ? await page('pending',true,permit) : null
    if (!Array.isArray(pending)) { notify('正在保存工程或提交任务，请稍后再试'); return false }
    if (!pending.length) return true
    const action=await dialogs.message({type:'question',message:'要保存对“'+pending.join('、')+'”的更改吗？',
      detail:'不保存将丢失本次修改。',buttons:['保存','取消','不保存'],defaultId:0,cancelId:1})
    return action===2 || (action===0 && await page('save',false,true))
  }
  async function switchTo(request) {
    if (switching || closing) return false
    if (request.path && path.resolve(request.path)===active.path && !request.force) return true
    if (request.example && active.kind==='example') return true
    switching=true
    const permit=randomUUID()
    try {
      if (!await leave(permit)) return false
      if (request.path) {
        const {projectDirectory}=prefs
        const next=await storage.open(request.path,readOnly?{readOnly:true}:{backupDirectory,projectDirectory})
        candidate={...next,token:randomUUID()}
        if (request.id && (next.id!==request.id || (request.workspace&&next.kind!=='archive')))
          throw Error('原位置的工程已更改，请手动打开。')
      } else candidate=request.example ? {kind:'example',token:randomUUID(),name:'竹林茶楼'} : unbound()
      if (!await page('replace',candidate.token,permit)) return false
      const previous=active
      active=candidate
      candidate=null
      onCommit?.(active)
      await release(previous).catch(()=>{})
      await remember(active)
      await page('reconnect',active.token).catch(()=>notify('自动接续未启动，请在后台任务中继续。'))
      return true
    } finally {
      transfers.release()
      const failed=candidate
      candidate=null
      switching=false
      await release(failed).catch(()=>{})
    }
  }
  async function save(op,args) {
    if (writing) throw Error('正在写入工程')
    if (readOnly && op!=='copy') throw Error('当前为只读预览，请另存工程副本')
    const origin=active, revision=origin.revision
    writing=true
    try {
      if (op==='backup' && args.stored===true) {
        if (args.project!==origin.token) throw Error('原工程已关闭')
        if (!revision) return null
        return await storage.backup({directory:backupDirectory,revision,name:args.name}) ? true : null
      }
      return await transfers.consume(args.token,origin.token,async item=>{
        if (op==='backup') {
          return !!await storage.backup({directory:backupDirectory,revision,name:item.name,
            fallbackID:origin.token,uploadPath:item.file})
        }
        const copy=op==='copy'
        let target=origin.path
        if (!target || copy || origin.readOnly) {
          const folder=prefs.projectDirectory
          await fs.mkdir(folder,{recursive:true})
          const base=fileName(item.name)+(origin.path?' 副本':'')
          target=await unused(folder,base)
          if (op!=='autosave' && op!=='checkpoint') {
            target=await dialogs.save({title:copy?'另存工程副本':'保存工程',filters:projectFile,defaultPath:target})
            if (!target) return ''
            if (!/\.filmscene$/i.test(target)) target+='.filmscene'
            if (origin.path===target) throw Error('请为副本选择新的文件名')
          }
        }
        if (active!==origin) throw Error('工程已切换，未覆盖原件')
        const result=await storage.save({path:target,revision,copy,uploadPath:item.file})
        if (!copy) {
          Object.assign(origin,result)
          await remember(origin)
        }
        return path.basename(result.path)
      })
    } finally { writing=false }
  }
  return {
    get active(){ return active },
    get busy(){ return switching||closing||writing },
    switchTo,save,
    async load() {
      const doc=candidate||active
      let bytes=doc.bytes
      if (doc.kind==='example') bytes=await fs.readFile(path.join(resources,'TeaHouse.json'))
      else if (!doc.path) bytes=Buffer.from(JSON.stringify({id:doc.id,name:doc.name}))
      if (!bytes) throw Error('当前工程已载入')
      delete doc.bytes
      return transfers.load({...doc,name:doc.path ? path.parse(doc.path).name:doc.name,bytes})
    },
    async confirmClose() {
      if (closing||switching) return false
      closing=true
      const permit=randomUUID()
      let allowed=false
      try { allowed=await leave(permit) && await page('confirmClose',permit); return allowed }
      finally { closing=!!allowed }
    },
    async choose() {
      const [file]=await dialogs.open({title:'打开工程',filters:projectFile,properties:['openFile'],defaultPath:prefs.projectDirectory})
      return file ? switchTo({path:file}):false
    }
  }
}
module.exports={createDocuments,unused,fileName}
