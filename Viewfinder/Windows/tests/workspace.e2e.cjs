'use strict'
const {test}=require('node:test')
const assert=require('node:assert/strict')
const path=require('node:path')
const fs=require('node:fs/promises')
const {launch,root}=require('./harness.cjs')
const {FS_SHOTS,FS_REAL_COPY,FS_WITHOUT_EXAMPLE}=process.env

test('run the Mac Studio interaction suite against the real desktop page',{skip:!!FS_WITHOUT_EXAMPLE},async t=>{
  const {app,page,errors}=await launch(t,['--example'])
  await app.evaluate(({BrowserWindow})=>BrowserWindow.getAllWindows()[0].setContentSize(1450,860))
  await page.waitForFunction(()=>innerWidth===1450&&innerHeight===860,null,{timeout:10000})
  const script=await fs.readFile(path.resolve(root,'../../统一工作区/tests/host/interaction.js'),'utf8')
  await page.exposeFunction('filmQAShot',async name=>{
    if (FS_SHOTS) await page.screenshot({path:path.join(FS_SHOTS,name+'.png')})
  })
  await page.evaluate(()=>{window.filmQAEnd=result=>{window.results=result}})
  await page.evaluate(script)
  const {ok,failure,checks}=await page.evaluate(()=>window.results)
  console.log('Workspace checks:',checks.length,checks.filter(c=>!c.ok))
  assert.ok(ok,failure)
  assert.deepEqual(errors,[])
})

test('opt-in read-only Studio fixture: 61 cameras, orbit frame 29, cancel path creation',{skip:!FS_REAL_COPY},async t=>{
  const {app,page,errors}=await launch(t,['--read-only',path.resolve(FS_REAL_COPY)])
  await app.evaluate(({BrowserWindow})=>BrowserWindow.getAllWindows()[0].setContentSize(1728,1084))
  await page.waitForFunction(()=>innerWidth===1728,null,{timeout:10000})
  const qa=()=>page.evaluate(()=>({
    title:document.title,tiles:document.querySelectorAll('#strip [data-tile]').length,
    active:document.querySelector('#strip .tile.current')?.dataset.tile,
    paths:[...document.querySelectorAll('.mo-listrow .mo-name')].map(n=>n.textContent),
    path:document.querySelector('.mo-path')?.innerText,
    frame:document.querySelector('#fnum')?.textContent,
    pip:document.getElementById('pipLabel')?.textContent
  }))
  const click=action=>page.locator('[data-a="'+action+'"]:visible').first().click({timeout:5000})
  if (await page.locator('#desk.lHide').count()) await click('toggleLeft')
  await click('left:cam')
  await click('work:photo')
  console.log(await qa())
  assert.equal((await qa()).tiles,61)
  await click('st:tile:61')
  await page.waitForTimeout(620)
  assert.equal((await qa()).active,'61')
  if (FS_SHOTS) await page.screenshot({path:path.join(FS_SHOTS,'camera61.png')})
  await click('left:paths')
  const row=page.locator('.mo-listrow .mo-name').filter({hasText:'环绕 01'}).first()
  await row.click({timeout:5000})
  await page.waitForTimeout(640)
  if (await page.locator('[data-a="mo:view:outside"]:visible').count()) await click('mo:view:outside')
  if (!await page.locator('#desk.rHide').count()) await click('toggleRight')
  await page.waitForTimeout(600)
  const ruler=page.locator('.mo-ruler')
  const rect=await ruler.boundingBox()
  assert.ok(rect)
  const end=Number(await ruler.getAttribute('aria-valuemax'))
  await page.mouse.click(rect.x+rect.width*29/end,rect.y+12)
  await page.waitForTimeout(250)
  const before=await qa()
  assert.equal(Number(before.frame),29)
  console.log(before)
  assert.equal(before.paths.length,2)
  await page.waitForTimeout(620)
  const timeline=page.locator('#rightBottom [data-a="moNew"]')
  await timeline.click({timeout:5000})
  assert.match(await page.locator('dialog[open]').innerText(),/参数化环绕/)
  if (FS_SHOTS) await page.screenshot({path:path.join(FS_SHOTS,'new-path.png')})
  await page.keyboard.press('Escape')
  await page.waitForTimeout(240)
  assert.deepEqual(await qa(),before)
  if (FS_SHOTS) await page.screenshot({path:path.join(FS_SHOTS,'timeline.png')})
  assert.deepEqual(errors,[])
})
