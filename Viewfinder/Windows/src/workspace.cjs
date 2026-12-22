'use strict'
const {app,BrowserWindow,dialog,Menu,ipcMain,nativeImage,shell}=require('electron')
const fs=require('node:fs/promises')
const path=require('node:path')
const {randomUUID}=require('node:crypto')
const {createTransfers,filtersFor}=require('./transfers.cjs')
const {createDocuments}=require('./documents.cjs')
const {createCloud}=require('./cloud.cjs')
const {panels}=require('./panels.cjs')
const {template}=require('./menu.cjs')
const {pageURL,protect,webPreferences}=require('./pages.cjs')

const commands=new Set(['newProject','openProject','saveProject','saveCopy','preferences','settings','history','example','backupFolder'])
const same=(a,b)=>a && b && path.resolve(a).toLowerCase()===path.resolve(b).toLowerCase()
async function createWorkspace({directory,prefs,resources,storage,offline,readOnly,initial,background,onClose}) {
  const win=new BrowserWindow({
    title:'Film Scene Studio',width:1450,height:860,minWidth:820,minHeight:600,
    backgroundColor:'#1c1d1f',show:false,useContentSize:true,autoHideMenuBar:true,
    ...(process.platform==='win32' ? {titleBarStyle:'hidden',titleBarOverlay:{color:'#1f2022',symbolColor:'#e3e5e8',height:45}} : {}),
    webPreferences:{...webPreferences(),...(background?{backgroundThrottling:false,disableDialogs:true}:{})}
  })
  const contents=win.webContents, registry=new Map()
  function register(panel,role,allowed) {
    const client=panel.webContents
    registry.set(client,{role,allowed})
    return ()=>registry.delete(client)
  }
  register(win,'workspace',protect(win,'workspace'))
  const alive=()=>!win.isDestroyed()&&!contents.isDestroyed()
  const options=()=>readOnly ? {...prefs.options,autoSave:false,autoBackup:false} : prefs.options
  const js=code=>contents.executeJavaScript(code)
  const page=(name,...args)=>js('window.filmWorkspace['+JSON.stringify(name)+'](...'+JSON.stringify(args)+')')
  const notify=msg=>{if(alive()) js('window.filmNotify?.('+JSON.stringify(msg)+')').catch(()=>{})}
  const dialogAPI={
    async message(options) { return (await dialog.showMessageBox(win,{title:'Film Scene Studio',...options})).response },
    async open(options) { return (await dialog.showOpenDialog(win,options)).filePaths },
    async save(options) { return (await dialog.showSaveDialog(win,options)).filePath }
  }
  let initialized=false,launching=true,queued=initial,closing=false,closed=false,mcpActive=false
  const transfers=createTransfers(await fs.mkdtemp(path.join(directory,'Transfer-')))
  const cloud=createCloud({
    directory,atlasKey:()=>prefs.atlasKey(),seedreamSite:()=>prefs.seedreamSite(),
    seedreamSettings:()=>windows.show('settings','seedream'),
    confirm:async({title,detail,button})=>(await dialogAPI.message({type:'question',message:title,detail,
      buttons:['取消',button],defaultId:0,cancelId:0}))===1,
    progress:message=>alive()&&js('window.filmSeedreamStatus?.('+JSON.stringify(message)+')'),
    openDraft:async url=>{
      if (offline||!url.startsWith('codex://threads/new?prompt=')) return false
      await shell.openExternal(url)
      return true
    },
    imageSize:bytes=>nativeImage.createFromBuffer(bytes).getSize(),
    ...(offline?{fetch:async()=>{throw Error('当前为离线验证模式')}}:{})
  })
  const clearInput=()=>{if(alive())contents.send('studio:clear-activation')}
  win.on('blur',clearInput)
  const windows=panels({workspace:win,prefs,options,cloud,apply:values=>page('preferences',values),offline,register,background})
  const documents=createDocuments({storage,prefs,transfers,page,notify,dialogs:dialogAPI,resources,readOnly,
    onCommit:()=>{clearInput();cloud.reset()},onRecent:file=>{
      if (!offline) app.addRecentDocument(file)
      installMenu()
    }})
  const ready=()=>initialized&&!launching&&!closing&&!documents.busy&&!mcpActive&&alive()
  async function open(request) {
    if (!request) return false
    if (!initialized||launching) {queued=request;return true}
    if (!ready()) {notify('请等待当前操作完成');return false}
    return documents.switchTo(request)
  }
  async function start() {
    initialized=true
    let notice=''
    try {
      while (queued) {
        const request=queued
        queued=null
        if (!await documents.switchTo(request)) { queued=null;break }
      }
    } catch(e) {
      notice=(initial?.id?'未能恢复工程':'未能打开工程')+' · '+e.message
    } finally {
      launching=false
      const title=await page('finishLaunch',notice)
      if (alive() && title) win.title=title
    }
  }
  const run=async code=>{
    if (!ready()) { notify('工程正在更新，请稍后再试'); return false }
    switch(code) {
      case 'openProject':return documents.choose()
      case 'newProject':return open({})
      case 'example':return open({example:true})
      case 'saveProject':return page('save',false)
      case 'saveCopy':return page('save',true)
      case 'preferences':return windows.show('settings')
      case 'settings':return windows.show('settings','atlas')
      case 'history':return windows.show('credits')
      case 'revealProject':
        if (background) return false
        if (!documents.active.path) {notify('请先保存工程');return false}
        shell.showItemInFolder(documents.active.path)
        return true
      case 'backupFolder': {
        if (background) return false
        await fs.mkdir(prefs.backupDirectory,{recursive:true})
        const message=await shell.openPath(prefs.backupDirectory)
        if (message) throw Error(message)
        return true
      }
      default:await page('command',code);return true
    }
  }
  const guard=fn=>(...args)=>Promise.resolve(fn(...args)).catch(error=>notify(error.message))
  function installMenu() {
    const menu=Menu.buildFromTemplate(template({recent:prefs.recent,run:guard(run),
      selected:guard(file=>open({path:file})),
      clearRecent:guard(async()=>{await prefs.clearRecent();if(!offline)app.clearRecentDocuments();installMenu()})
    }))
    if (process.platform==='darwin') Menu.setApplicationMenu(menu)
    else { win.setMenu(menu);win.setMenuBarVisibility(false) }
  }
  async function exportFile(item) {
    const target=await dialogAPI.save({title:'导出',defaultPath:item.name})
    if (!target) return ''
    if (/\.filmscene[. ]*$/i.test(target)||same(target,documents.active.path)) throw Error('请勿覆盖工程文件。')
    const temp=path.join(path.dirname(target),'.'+randomUUID()+'.tmp')
    try {
      await fs.copyFile(item.file,temp,fs.constants.COPYFILE_EXCL)
      await fs.rename(temp,target)
      return path.basename(target)
    } finally { await fs.unlink(temp).catch(()=>{}) }
  }
  async function handle(args,activation) {
    const {op,token,i}=args
    const doc=documents.active
    const context={document:doc.token,activation:activation===true&&ready()&&win.isFocused()&&!win.isMinimized(),
      current:()=>alive()&&doc===documents.active&&!closing,workspace:doc.path}
    switch(op) {
      case 'load': return documents.load()
      case 'read':return transfers.read(i)
      case 'release':return transfers.release()
      case 'ready':
        if (!initialized) start().catch(e=>notify(e.message))
        return true
      case 'chrome':
        if (!launching&&typeof args.title==='string'&&args.title) win.title=args.title
        return true
      case 'begin':return transfers.begin(args)
      case 'part':return transfers.part(args)
      case 'discard':return transfers.discard(token)
      case 'pickFiles': {
        if (!ready()) return []
        const list=await dialogAPI.open({title:args.title,filters:filtersFor(args.accept),
          properties:['openFile',...(args.multiple?['multiSelections']:[])]})
        return context.current()?transfers.picked(list):[]
      }
      case 'pickedPart':return transfers.pickedPart(token,i)
      case 'pickedDone':return transfers.pickedDone(token)
      case 'export':return transfers.consume(token,'',exportFile)
      case 'save':case 'copy':case 'backup':case 'autosave':case 'checkpoint':return documents.save(op,args)
      case 'readAtlas':return transfers.readAtlas(token,i)
      case 'discardAtlas':return transfers.discardAtlas(token)
      case 'status':case 'approve':case 'approveSeedream':case 'seedreamInfo':case 'seedreamSettings':
        return cloud.handle(args,context)
      case 'atlas':case 'editHandoff':case 'seedreamGenerate':
        return transfers.consume(token,doc.token,async item=>{
          const result=await cloud.handle(args,{...context,project:item.project,bytes:await fs.readFile(item.file)})
          if (!context.current()) throw Error('原工程已关闭')
          return Buffer.isBuffer(result)?transfers.reply(result):result
        })
      default:
        if (commands.has(op)) return run(op)
        throw Error('无法完成工作区操作')
    }
  }
  function check(event) {
    const registration=registry.get(event.sender)
    if (!registration?.allowed(event)) throw Error('请求来源无效')
    return registration.role
  }
  const wrap=fn=>async(event,...args)=>{
    try {return {ok:true,value:await fn(check(event),...args)}}
    catch(e){return {ok:false,error:e.message||'操作失败'}}
  }
  function onOptions(e) {
    try { e.returnValue=check(e)==='workspace'?options():{} }catch{e.returnValue={}}
  }
  ipcMain.on('studio:options',onOptions)
  ipcMain.handle('studio:workspace',wrap((role,args,active)=>{
    if (role!=='workspace'||typeof args?.op!=='string') throw Error('无效的工作区请求')
    return handle(args,active)
  }))
  ipcMain.handle('studio:request',wrap((role,action,data)=>{
    if (role!=='workspace') return windows.request(role,action,data)
    if (action!=='command'||!commands.has(data?.code)) throw Error('无效的工作区命令')
    return run(data.code)
  }))
  installMenu()
  win.on('close',e=>{
    if (closed) return
    e.preventDefault()
    if (closing) return
    if (mcpActive||documents.busy) {notify('正在保存或编辑，请稍后关闭');return}
    closing=true
    ;(async()=>{
      try {
        if (!initialized||await documents.confirmClose()) {
          closed=true
          win.destroy()
        }
      } catch(e) { notify('未关闭工程 · '+e.message) }
      finally { closing=false }
    })()
  })
  win.on('closed',()=>{
    cloud.reset()
    ipcMain.off('studio:options',onOptions)
    ipcMain.removeHandler('studio:workspace')
    ipcMain.removeHandler('studio:request')
    onClose(transfers)
  })
  contents.on('render-process-gone',(_e,details)=>{
    if (closed||!alive()) return
    if (!background) dialog.showErrorBox('工作区已停止','工作区意外中断（'+details.reason+'）。请重新打开上一次保存的工程或备份。')
    win.destroy()
  })
  if (!background) win.once('ready-to-show',()=>win.show())
  await win.loadURL(pageURL('workspace'))
  return {
    win,open,ready,documents,
    async invoke(name,args) {
      if (!ready()) throw Error('NOT_READY 请等待窗口中的操作完成')
      mcpActive=true
      try {
        // Construct a data argument, never a command from arbitrary JavaScript.
        const encoded=JSON.stringify(JSON.stringify([name,args]))
        return await js('globalThis.filmSceneMCP(...JSON.parse('+encoded+'))')
      } finally {mcpActive=false}
    }
  }
}
module.exports={createWorkspace}
