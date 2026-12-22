'use strict'
const fs=require('node:fs/promises')
const path=require('node:path')
const os=require('node:os')
const {_electron}=require('@playwright/test')
const root=path.resolve(__dirname,'..')

async function launch(t,args=[],profile) {
  const data=profile || await fs.mkdtemp(path.join(os.tmpdir(),'film-studio-win-'))
  const {FS_EXECUTABLE,...env}=process.env
  // Never inherit a developer's API key. Offline mode also disables file fallbacks.
  delete env.WLT_API_KEY
  delete env.ELECTRON_RUN_AS_NODE
  const errors=[]
  const app=await _electron.launch({
    executablePath:FS_EXECUTABLE||require('electron'),cwd:root,env,
    args:[...(FS_EXECUTABLE?[]:[root]),'--user-data-dir='+data,'--offline',
      ...(process.env.FS_E2E_FOCUS==='1'?[]:['--background-check']),...args],
    timeout:90000
  })
  const child=app.process()
  let done=false
  async function stop() {
    if (done) return
    done=true
    if (child.exitCode===null && child.signalCode===null) {
      await app.evaluate(({app})=>app.exit()).catch(()=>{})
      if (child.exitCode===null && child.signalCode===null) await new Promise(resolve=>child.once('exit',resolve))
    }
    if (!profile) await fs.rm(data,{recursive:true,force:true,maxRetries:5})
  }
  t.after(stop)
  app.on('window',p=>p.on('pageerror',e=>errors.push(e.message)))
  child.stderr.on('data',b=>{
    if (/UnhandledPromiseRejection|uncaught exception/i.test(String(b))) errors.push(String(b).slice(0,350))
    if (process.env.FS_TRACE) console.error(b.toString().slice(0,350))
  })
  const page=await app.firstWindow()
  if (process.env.FS_TRACE) page.on('console',msg=>console.log(msg.type(),msg.text().slice(0,220)))
  try {
    await page.waitForFunction(()=>!!window.filmWorkspace && window.studioLaunching===false && document.querySelector('#splash')?.hidden, null,{timeout:90000})
  } catch(e) {
    console.error(await page.evaluate(()=>[location.href,document.title,document.body?.innerText?.slice(0,320)]).catch(()=>null),errors)
    throw e
  }
  return {app,page,errors,data,stop}
}
module.exports={launch,root}
