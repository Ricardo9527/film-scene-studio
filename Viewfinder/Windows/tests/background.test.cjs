'use strict'
const {test}=require('node:test')
const assert=require('node:assert/strict')
const vm=require('node:vm')
const fs=require('node:fs')
const path=require('node:path')
const os=require('node:os')

// Run the entrypoints in a Node VM. No window manager, Electron or user profile.
function run(file, context) {
  const source=fs.readFileSync(path.resolve(__dirname,'../src',file),'utf8')
  vm.runInNewContext('(function(){\n'+source+'\n})()',context,{filename:file})
}
function bootstrap(t,argv,profile) {
  const events=[], dialog={}
  const app={
    commandLine:{getSwitchValue:()=>profile},
    setActivationPolicy:mode=>events.push(mode),
    exit:code=>events.push(code), quit:()=>{},
    setPath:(key,dir)=>{assert.ok(fs.statSync(dir).isDirectory()); events.push(key)},
    setAppUserModelId:()=>{}, requestSingleInstanceLock:()=>false
  }
  run('main.cjs',{
    __dirname,console:{error:()=>{}},process:{platform:'darwin',argv:['host','.',...argv],cwd:process.cwd},
    require:name=>name==='electron'?{app,dialog,protocol:{registerSchemesAsPrivileged(){}}}:
      name.startsWith('node:')?require(name):{}
  })
  return {events,dialog}
}
test('background check cannot fall back to visible launch without isolated offline arguments',t=>{
  for (const [argv,data] of [[['--offline'],''],[[],'profile']])
    assert.deepEqual(bootstrap(t,['--background-check',...argv],data).events,['prohibited',1])
})
test('background native prompts cancel without showing a window, normal launch keeps the native handlers',async t=>{
  const base=fs.mkdtempSync(path.join(os.tmpdir(),'studio-silent-'))
  t.after(()=>fs.rmSync(base,{recursive:true,force:true}))
  const profile=path.join(base,'新用户')
  const {events,dialog}=bootstrap(t,['--background-check','--offline'],profile)
  assert.deepEqual(events,['prohibited','userData'])
  assert.equal((await dialog.showOpenDialog()).canceled,true)
  assert.equal((await dialog.showSaveDialog()).filePath,undefined)
  assert.equal((await dialog.showMessageBox(null,{cancelId:1})).response,1)
  const normal=bootstrap(t,[],profile)
  assert.deepEqual(normal.events,['userData'])
  assert.deepEqual(Object.keys(normal.dialog),[])
})
test('preload clears a single trusted click after blur, switching documents or consuming approval',async ()=>{
  const handlers={},hooks={}
  let api,now=0
  run('preload.cjs',{
    process:{isMainFrame:true},location:{pathname:'/Workspace.html'},performance:{now:()=>now},
    window:{addEventListener:(name,cb)=>{handlers[name]=cb}},
    require:()=>({contextBridge:{exposeInMainWorld:(_,host)=>{api=host}},ipcRenderer:{
      invoke:async (_channel,_args,activated)=>({ok:true,value:activated}),
      sendSync:()=>({}),on:(name,cb)=>{hooks[name]=cb}
    }})
  })
  const click=()=>handlers.click({isTrusted:true,button:0})
  const approve=()=>api.workspace({op:'approve',activation:true})
  handlers.click({isTrusted:false,button:0})
  assert.equal(await approve(),false)
  click(); handlers.blur()
  assert.equal(await approve(),false)
  click(); hooks['studio:clear-activation']()
  assert.equal(await approve(),false)
  click(); now+=3001
  assert.equal(await approve(),false)
  click()
  assert.equal(await api.workspace({op:'approveSeedream'}),true)
  assert.equal(await approve(),false)
})
