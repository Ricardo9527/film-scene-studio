'use strict'
const {test}=require('node:test')
const assert=require('node:assert/strict')
const fs=require('node:fs/promises')
const path=require('node:path')
const {launch}=require('./harness.cjs')

// Drive Chromium input in the actual sandboxed page. This probe only asks for
// the two native approval capabilities. It does not supply a trusted-input bit.
async function activationProbe(page) {
  await page.evaluate(()=>{
    const btn=document.createElement('button')
    btn.id='approval-test'
    btn.dataset.renderAction=''
    btn.textContent='验证授权'
    btn.style='position:fixed;top:50%;left:50%;z-index:2147483647;width:145px;height:48px'
    document.body.append(btn)
    const atlas={op:'approve',task:'atlasChisel',project:'window',projectID:'p',sceneID:'s',count:1,credits:40}
    const seed={op:'approveSeedream',phase:'A',revision:'test',cameras:['1'],fresh:1,resolution:'2K'}
    const request=msg=>window.filmWindows.workspace(msg)
    const probe=window.cloudProbe={entries:[],atlas,seed,request,mode:'atlas'}
    btn.onclick=()=>{
      if (probe.mode==='atlas') probe.entries.push(Promise.all([request(atlas),request(atlas)]))
      if (probe.mode==='seed') probe.entries.push(Promise.all([request(seed),request(atlas)]))
    }
    probe.upload=async body=>{
      const text=JSON.stringify(body)
      const token=await request({op:'begin',project:'window',name:'offline request',size:text.length})
      await request({op:'part',token,bytes:btoa(text)})
      return token
    }
  })
  return page.locator('#approval-test')
}
const readEntries=page=>page.evaluate(()=>Promise.all(window.cloudProbe.entries.splice(0)))
const ask=page=>page.evaluate(()=>window.cloudProbe.request(window.cloudProbe.atlas))

const focused={skip:process.env.FS_E2E_FOCUS==='1'?false:'requires foreground native windows'}

async function saveFixture(app,page,data) {
  // Select a synthetic save destination only within the harness profile.
  const target=path.join(data,'cloud-test.filmscene')
  await app.evaluate(({dialog},file)=>{dialog.showSaveDialog=async()=>({filePath:file,canceled:false})},target)
  assert.equal(await page.evaluate(()=>window.filmWorkspace.save()),true)
  assert((await fs.stat(target)).size>0)
}

test('offline Electron rejects synthetic approvals, foreign uploads and cloud requests',async t=>{
  const {app,page,errors,data}=await launch(t,['--blank'])
  const probe=await activationProbe(page)
  assert.equal(await ask(page),null)
  await probe.evaluate(button=>button.click())
  assert.deepEqual(await readEntries(page),[[null,null]])
  await assert.rejects(page.evaluate(()=>window.cloudProbe.request({...window.cloudProbe.seed,activation:true})),/点击/)
  await saveFixture(app,page,data)
  assert.deepEqual(await page.evaluate(()=>window.filmWindows.workspace({op:'status'})),{configured:false})
  assert.deepEqual(await page.evaluate(()=>window.filmWindows.workspace({op:'seedreamInfo'})),{})
  const oldToken=await page.evaluate(async()=>{
    const {upload}=window.cloudProbe
    return upload({action:'wait',operation:'offline',projectID:'p',sceneID:'s'})
  })
  await assert.rejects(page.evaluate(token=>window.filmWindows.workspace({op:'atlas',token}),oldToken),/API Key/)
  const op=await page.evaluate(async()=>{
    const {upload,request}=window.cloudProbe
    const token=await upload({action:'wait',operation:'offline',projectID:'p',sceneID:'s'})
    const newProject=await request({op:'newProject'})
    return {token,newProject}
  })
  assert.equal(op.newProject,true)
  await assert.rejects(page.evaluate(token=>window.filmWindows.workspace({op:'atlas',token}),op.token),/切换|关闭/)
  await page.evaluate(token=>window.filmWindows.workspace({op:'discard',token}),op.token)
  assert.deepEqual(await fs.readdir(path.join(data,'Atlas-v1','receipts')).catch(e=>{if(e.code==='ENOENT')return [];throw e}),[])
  assert.deepEqual(errors,[])
})

test('Electron isolated-world activation resists reuse, timeout and window changes',focused,async t=>{
  const {app,page,errors}=await launch(t,['--blank'])
  const probe=await activationProbe(page)
  await probe.dblclick()
  const receipts=await readEntries(page)
  assert.equal(receipts.length,2)
  for (const [ticket,duplicate] of receipts) {
    assert.match(ticket,/^[a-f0-9-]{36}$/i)
    assert.equal(duplicate,null)
  }
  assert.notEqual(receipts[0][0],receipts[1][0])
  await page.evaluate(()=>{window.cloudProbe.mode='none'})
  await probe.click()
  // Exercise the real 3-second native activation lifetime, without a fake timer.
  await page.waitForTimeout(3100)
  assert.equal(await ask(page),null)
  const opening=app.waitForEvent('window')
  await page.locator('[data-a="pr:atlasSettings"]').click()
  const settings=await opening
  await settings.locator('#atlasKey').waitFor()
  await app.evaluate(({BrowserWindow})=>BrowserWindow.getAllWindows().find(w=>w.webContents.getURL().includes('/settings.html')).focus())
  // Playwright can emulate DOM focus, so verify the real native window.
  assert.equal(await app.evaluate(({BrowserWindow})=>BrowserWindow.getFocusedWindow()?.webContents.getURL().includes('/settings.html')),true)
  assert.equal(await ask(page),null)
  await assert.rejects(settings.evaluate(()=>window.filmWindows.request('testAtlas',{key:'offline-fixture'})),/离线/)
  assert.equal(await settings.evaluate(()=>typeof window.filmWindows.workspace),'undefined')
  await settings.close()
  assert.equal(await ask(page),null)
  assert.deepEqual(errors,[])
})

test('Electron offline cloud IPC consumes one trusted Seedream ticket only once',focused,async t=>{
  const {app,page,errors,data}=await launch(t,['--blank'])
  const probe=await activationProbe(page)
  await saveFixture(app,page,data)
  await page.evaluate(()=>{window.cloudProbe.mode='seed'})
  await probe.click()
  const [[approval,reuse]]=await readEntries(page)
  assert.match(approval,/^[a-f0-9-]{36}$/i)
  assert.equal(reuse,null)
  const send=()=>page.evaluate(async approval=>{
    const {upload,request}=window.cloudProbe
    const token=await upload({phase:'A',revision:'test',resolution:'2K',approval,prompt:'offline',inputs:{a:'',b:''},
      jobs:[{camera:'1',refs:['a','b'],width:1280,height:720}]})
    return request({op:'seedreamGenerate',token})
  },approval)
  await assert.rejects(send(),/站点/)
  await assert.rejects(send(),/重新点击/)
  assert.deepEqual(errors,[])
})
