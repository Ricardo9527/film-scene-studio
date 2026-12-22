'use strict'
const {app,protocol,session,dialog,safeStorage}=require('electron')
const path=require('node:path')
const {mkdirSync}=require('node:fs')
const {installProtocol}=require('./pages.cjs')
const {preferences}=require('./preferences.cjs')
const {validateSite}=require('./cloud.cjs')
// Node worker_threads and the offline MCP reader use the same unpacked worker.
const {createStorage}=require(app.isPackaged?path.join(process.resourcesPath,'MCP/storage.cjs'):'./storage.cjs')
const {startService}=require('./mcp.cjs')
const {createWorkspace}=require('./workspace.cjs')

const argv=process.argv.slice(app.isPackaged ? 1:2)
const readOnly=argv.includes('--read-only')
const offline=readOnly||argv.includes('--offline')
const dataArg=app.commandLine.getSwitchValue('user-data-dir')
const background=argv.includes('--background-check')
if (background) {
  if (process.platform==='darwin') app.setActivationPolicy('prohibited')
  if (!offline || !dataArg) {
    console.error('后台验证需要离线模式和独立数据目录')
    app.exit(1)
    return
  }
  // Never fall back to a native prompt if a test misses a dialog stub.
  // A test may supply its own scripted responses in this isolated process.
  dialog.showMessageBox=async (_win,options)=>({response:options.cancelId??0})
  dialog.showOpenDialog=async ()=>({canceled:true,filePaths:[]})
  dialog.showSaveDialog=async ()=>({canceled:true,filePath:undefined})
  dialog.showErrorBox=(title,message)=>console.error(title,message)
}
const dataFolder=process.platform==='win32'?'Film Scene Studio':'Film Scene Studio Windows Dev'
const directory=dataArg ? path.resolve(dataArg) : path.join(app.getPath('appData'),dataFolder)
const resources=path.join(app.isPackaged?process.resourcesPath:path.join(__dirname,'../dist'),'Unified')
mkdirSync(directory,{recursive:true})
app.setPath('userData',directory)
app.setAppUserModelId('studio.filmscene.studio')
protocol.registerSchemesAsPrivileged([{scheme:'atlas-local',privileges:{standard:true,secure:true,supportFetchAPI:true}}])
const projectPath=(args,cwd)=> {
  const target=args.find(a=>!a.startsWith('-')&&/\.filmscene$/i.test(a))
  return target && path.resolve(cwd,target)
}
let host,storage,prefs,service,ending=false,incoming=projectPath(argv,process.cwd())
function receive(file) {
  if (ending) return
  if (!host) {if(file)incoming=file;return}
  if (!background) {
    if (host.win.isMinimized()) host.win.restore()
    host.win.show()
    host.win.focus()
  }
  if (file) host.open({path:file}).catch(e=>dialog.showErrorBox('无法打开工程',e.message))
}
async function finish(transfers) {
  if (ending) return
  ending=true
  await Promise.allSettled([service?.close(),storage?.close(),prefs?.drain(),transfers?.close()])
  app.quit()
}
async function boot() {
  const ses=session.defaultSession
  ses.setPermissionRequestHandler((_contents,permission,done)=>done(permission==='clipboard-sanitized-write'||permission==='fullscreen'))
  ses.setPermissionCheckHandler((_contents,permission)=>permission==='clipboard-sanitized-write'||permission==='fullscreen')
  ses.on('will-download',e=>e.preventDefault())
  installProtocol(protocol,resources)
  prefs=await preferences({
    directory,home:app.getPath('home'),documents:offline?path.join(directory,'Documents'):app.getPath('documents'),
    safeStorage,validateSite,offline
  })
  storage=createStorage()
  const initial=incoming?{path:incoming}:argv.includes('--example')?{example:true}:argv.includes('--blank')?null:prefs.resume
  host=await createWorkspace({directory,storage,prefs,offline,readOnly,resources,initial,background,onClose:finish})
  if (incoming && incoming!==initial?.path) receive(incoming)
  if (!ending && !readOnly && !argv.includes('--no-mcp')) {
    try {
      service=await startService({directory,storage,prefs,host,version:app.getVersion()})
      if (ending) await service.close()
    } catch(e) { console.warn('Studio 本地连接不可用',e.message) }
  }
}
if (!app.requestSingleInstanceLock()) app.quit()
else {
  app.on('second-instance',(_event,args,cwd)=>receive(projectPath(args,cwd)))
  app.on('open-file',(event,file)=>{event.preventDefault();receive(file)})
  app.on('window-all-closed',()=>{})
  app.whenReady().then(boot).catch(e=>{
    console.error(e)
    if (!background) dialog.showErrorBox('Film Scene Studio 启动失败',e.message)
    app.exit(1)
  })
}
