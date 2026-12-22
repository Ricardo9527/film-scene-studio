'use strict'
const {test}=require('node:test')
const assert=require('node:assert/strict')
const {launch}=require('./harness.cjs')

test('isolated desktop loads the Studio workspace and native panels',async t=>{
  const {app,page,errors,data}=await launch(t,['--blank'])
  const checkHidden=async ()=>{
    if (process.env.FS_E2E_FOCUS!=='1')
      assert.equal(await app.evaluate(({BrowserWindow})=>BrowserWindow.getAllWindows().some(w=>w.isVisible()||w.isFocused())),false)
  }
  await checkHidden()
  const info=await page.evaluate(()=>({
    title:document.title,webgl:!!document.createElement('canvas').getContext('webgl2'),
    studio:window.filmStudio,host:!!window.filmWindows,require:typeof window.require,
    commands:typeof window.filmWorkspace.command,layer:typeof window.filmSceneMCP
  }))
  console.log(info)
  assert.ok(info.studio&&info.host&&info.webgl)
  assert.equal(info.require,'undefined')
  assert.equal(info.layer,'function')
  assert.equal(await app.evaluate(({app})=>app.getPath('userData')),data)
  assert.deepEqual(await page.evaluate(()=>window.filmWindows.workspace({op:'status'})),{configured:false})
  await assert.rejects(page.evaluate(()=>window.filmWindows.request('saveAtlas',{key:'not-a-key'})),/无效/)
  await assert.rejects(page.evaluate(()=>window.filmWindows.workspace({op:'read',i:0})),/已结束/)
  const next=app.waitForEvent('window')
  await page.keyboard.press('Control+Comma')
  const settings=await next
  await settings.waitForLoadState()
  await settings.waitForFunction(()=>!!window.showStudioPane)
  assert.equal(await settings.title(),'设置')
  await checkHidden()
  assert.equal(await settings.evaluate(()=>typeof window.filmWindows.workspace),'undefined')
  await settings.evaluate(()=>window.filmWindows.request('setOptions',{previews:false}))
  assert.equal(await page.evaluate(()=>window.studioPreferences.previews),false)
  await settings.close()
  const history=app.waitForEvent('window')
  await page.evaluate(()=>window.filmWindows.workspace({op:'history'}))
  const credits=await history
  await credits.waitForLoadState()
  assert.equal(await credits.title(),'Atlas 消耗记录')
  await checkHidden()
  assert.deepEqual(await credits.evaluate(()=>window.filmWindows.request('credits')),{entries:[],warning:''})
  await credits.close()
  assert.deepEqual(errors,[])
})
