'use strict'
const fs=require('node:fs/promises')
const path=require('node:path')
const {randomUUID}=require('node:crypto')

const defaults=Object.freeze({
  autoSave:true,autoBackup:true,unit:'metric',reduce:false,previews:true,
  hoverFill:true,fillAmount:0.12,hoverOutline:true,through:true,orbitOutline:'auto',
  invertMouse:false,invertTouch:false,retina:true,curveDetail:1,pipRenderScale:1,alphaCutouts:true,
  batchCountdown:true,videoCountdown:true,splatCountdown:true
})
const allowed={
  unit:['metric','imperial'],orbitOutline:['auto','on','off'],
  curveDetail:[0.5,0.75,1,1.25,1.5,1.75,2],pipRenderScale:[0.5,0.75,1]
}
function options(input,base=defaults) {
  const result={...base}
  for (const [key,value] of Object.entries(input||{})) {
    if (!Object.hasOwn(defaults,key)) continue
    if (typeof value!==typeof defaults[key] || (allowed[key]&&!allowed[key].includes(value)) ||
        (key==='fillAmount'&&(!Number.isFinite(value)||value<0||value>2))) throw Error('无效的设置项 '+key)
    result[key]=value
  }
  return result
}
const publicSite=({id,name,model,wire,endpoint,uploadEndpoint,pollEndpoint,revision})=>
  ({id,name,model,wire,endpoint,uploadEndpoint,pollEndpoint,revision})
function cleanKey(key) {
  if (typeof key!=='string'||!key.trim()||/[\r\n\0]/.test(key)) throw Error('请输入有效的 API Key')
  return key.trim()
}
async function fallbackKey(env,home) {
  if (env.WLT_API_KEY?.trim()) return {key:cleanKey(env.WLT_API_KEY),source:'environment'}
  let file
  try { file=await fs.readFile(path.join(home,'.codex','secrets','atlas.env'),'utf8') }
  catch(e) { if (e.code==='ENOENT') return {key:'',source:''}; throw Error('无法读取备用 Atlas 配置') }
  const m=file.match(/^\s*(?:export[ \t]+)?WLT_API_KEY[ \t]*=[ \t]*(?:"([^"\r\n]*)"|'([^'\r\n]*)'|([^#\s]+))/m)
  const key=m?.slice(1).find(Boolean)?.trim()
  return key ? {key,source:'file'} : {key:'',source:''}
}
async function atomicWrite(file,bytes) {
  const tmp=path.join(path.dirname(file),'.'+randomUUID()+'.tmp')
  try {
    await fs.writeFile(tmp,bytes,{flag:'wx',mode:0o600,flush:true})
    await fs.rename(tmp,file)
  } finally { await fs.unlink(tmp).catch(()=>{}) }
}
async function preferences({directory,documents,safeStorage,home,env=process.env,offline=false,validateSite}) {
  const file=path.join(directory,'studio-settings-v1.json')
  const defaultDirectory=path.join(documents,'Film Scene','Projects')
  await fs.mkdir(directory,{recursive:true,mode:0o700})
  let state={options:{...defaults},recent:[],sites:[],notes:[]}, queue=Promise.resolve()
  try {
    const raw=JSON.parse(await fs.readFile(file,'utf8'))
    state={...state,...raw,options:options(raw.options)}
    if (![state.sites,state.recent,state.notes].every(Array.isArray)) throw Error()
  } catch(e) {
    if (e.code!=='ENOENT') throw Error('无法读取 Studio 设置，已保留原文件。请检查 '+file)
  }
  function update(change) {
    const write=queue.then(async()=>{
      const next=structuredClone(state)
      await change(next)
      await atomicWrite(file,JSON.stringify(next))
      state=next
    })
    queue=write.catch(()=>{})
    return write
  }
  async function encrypt(key) {
    if (offline) throw Error('当前为离线验证模式')
    if (!await safeStorage.isAsyncEncryptionAvailable()) throw Error('系统密钥存储暂不可用')
    return (await safeStorage.encryptStringAsync(cleanKey(key))).toString('base64')
  }
  async function decrypt(secret) {
    if (offline) return ''
    try { return (await safeStorage.decryptStringAsync(Buffer.from(secret,'base64'))).result }
    catch { throw Error('系统无法解密已保存的 API Key，请在设置中重新输入') }
  }
  async function atlas() {
    if (offline) return {key:'',source:''}
    if (state.atlas) return {key:await decrypt(state.atlas),source:'settings'}
    return fallbackKey(env,home)
  }
  return {
    get options() { return state.options },
    get projectDirectory() { return state.directory||defaultDirectory },
    get backupDirectory() { return path.join(directory,'Backups') },
    get recent() { return state.recent },
    get resume() { return state.resume },
    get notes() { return state.notes },
    noteRule:note=>update(s=>{ s.notes.push(note) }),
    remember:doc=>update(s=>{
      const record={path:doc.path,id:doc.id,workspace:doc.kind==='archive'}
      s.resume=record
      s.recent=[record,...s.recent.filter(r=>r.path!==doc.path)]
    }),
    clearRecent:()=>update(s=>{s.recent=[]}),
    setDirectory:folder=>update(s=>{s.directory=folder}),
    change:patch=>update(s=>{s.options=patch===null ? {...defaults}:options(patch,s.options)}),
    async settings() {
      let status
      try {
        const a=await atlas()
        status={configured:!!a.key,source:a.source,custom:!!state.atlas}
      } catch(e) { status={configured:false,custom:!!state.atlas,error:e.message} }
      return {options:state.options,defaultDirectory,directory:this.projectDirectory,atlas:status,sites:state.sites.map(publicSite)}
    },
    async atlasKey() { return (await atlas()).key },
    saveAtlas:key=>update(async s=>{s.atlas=await encrypt(key)}),
    removeAtlas:()=>update(s=>{delete s.atlas}),
    saveSite:(site,key)=>update(async s=>{
      const item=publicSite(site)
      if (typeof item.id!=='string'||!item.id) throw Error('站点标识无效')
      const prior=s.sites.find(x=>x.id===item.id)
      const changed=!prior||['endpoint','uploadEndpoint','pollEndpoint'].some(k=>(prior[k]||'')!==(item[k]||''))
      if (!key && changed) throw Error('新增站点或更改地址时需重新输入密钥')
      item.revision=changed||key||['model','name','wire'].some(k=>prior[k]!==item[k]) ? randomUUID() : prior.revision
      const secret=key?await encrypt(key):prior.secret
      await validateSite({...item,key:await decrypt(secret)})
      s.sites=[{...item,secret},...s.sites.filter(x=>x.id!==item.id)]
    }),
    removeSite:id=>update(s=>{s.sites=s.sites.filter(x=>x.id!==id)}),
    async seedreamSite() {
      const current=state.sites[0]
      return current&&!offline ? {...publicSite(current),key:await decrypt(current.secret)} : null
    },
    drain:()=>queue
  }
}
module.exports={preferences,defaults,options,atomicWrite}
