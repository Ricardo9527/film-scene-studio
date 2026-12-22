// Offline renderer checks. Install Chromium for the shared workspace Playwright.
// SOURCE points at the unmodified shared Workspace.html, before the Windows shell.
'use strict'
const {test} = require('node:test')
const assert = require('node:assert/strict')
const {chromium} = require(process.env.PLAYWRIGHT_MODULE || '../../../统一工作区/node_modules/playwright')
const path = require('node:path')
const {workspaceHTML} = require('../src/pages.cjs')
const {pathToFileURL} = require('node:url')
const ui = name => path.join(__dirname, '../ui', name)
const shot = (p, name) => process.env.UI_SHOTS && p.screenshot({path:path.join(process.env.UI_SHOTS, name + '.png')})
async function page(t, width, height) {
  const browser = await chromium.launch({headless:true})
  const p = await browser.newPage({viewport:{width,height}})
  const errors = []
  t.after(async () => {await browser.close(); assert.deepEqual(errors, [])})
  p.on('pageerror', e => errors.push(e.message))
  p.on('request', r => { if (/^https?:/.test(r.url())) errors.push(r.url()) })
  p.setDefaultTimeout(6000)
  return p
}

test('Studio settings use scoped IPC, reset only options, and clear secrets on pane changes', async t => {
  const p = await page(t, 674, 478)
  await p.addInitScript(() => {
    const original = {autoSave:true,autoBackup:true,unit:'metric',reduce:false,previews:true,hoverFill:true,fillAmount:0.12,
      hoverOutline:true,through:true,orbitOutline:'auto',invertMouse:false,invertTouch:false,retina:true,
      curveDetail:1,pipRenderScale:1,alphaCutouts:true,batchCountdown:true,videoCountdown:true,splatCountdown:true}
    const state = {options:{...original},directory:'C:/测试目录',defaultDirectory:'C:/默认',atlas:{},sites:[]}
    window.calls = []
    window.filmWindows = {async request(name, args) {
      window.calls.push(name)
      if (name === 'settings') return structuredClone(state)
      if (name === 'setOptions') Object.assign(state.options, args)
      if (name === 'resetOptions') state.options = {...original}
      if (name === 'saveAtlas') state.atlas = {configured:true,custom:true,source:'settings'}
      if (name === 'saveSite') state.sites = [args.site]
      if (name === 'removeSite') state.sites = []
    }}
  })
  await p.goto(pathToFileURL(ui('settings.html')).href)
  const tab = name => p.locator('[data-pane=' + name + ']').click()
  const field = name => p.locator('[data-option=' + name + ']')
  await shot(p, 'general')
  await field('autoSave').click()
  await tab('viewport')
  await field('hoverFill').click()
  assert.ok(await field('fillAmount').isDisabled())
  await shot(p, 'viewport')
  await tab('performance')
  await field('curveDetail').selectOption('2')
  await tab('generation')
  await field('batchCountdown').click()
  await tab('atlas')
  await p.fill('#atlasKey','fake')
  assert.ok(await p.isDisabled('#testKey'))
  await p.click('#saveKey')
  await p.waitForSelector('#testKey:enabled')
  await p.click('#testKey')
  await shot(p, 'atlas')
  await tab('seedream')
  await p.fill('#name','示例项目')
  await p.selectOption('#wire','inline')
  await p.fill('#secret','demo')
  await p.click('#saveSite')
  await p.waitForSelector('#removeSite:visible')
  assert.equal(await p.inputValue('#secret'), '')
  await shot(p, 'seedream')
  await p.click('#removeSite')
  await p.keyboard.press('Escape')
  assert.ok(!await p.evaluate(() => calls.includes('removeSite')))
  await p.click('nav button:last-child')
  await p.click('dialog [value=confirm]')
  await p.evaluate(() => showStudioPane('general'))
  assert.ok(await field('autoSave').isChecked())
  assert.equal(await p.textContent('.directory span'), 'C:/测试目录')
  await tab('seedream')
  assert.equal(await p.inputValue('#name'), '示例项目')
  await tab('atlas')
  assert.equal(await p.inputValue('#atlasKey'), '')
  assert.equal(await p.evaluate(() => calls.filter(a => a === 'testAtlas').length), 1)
})

test('Windows uses shared Studio navigation and shortcuts; IME, fields and popups retain focus', async t => {
  const p = await page(t, 1728, 1084)
  const src = process.env.SOURCE || path.join(__dirname, '../dist/Unified/Workspace.html')
  const hook = /\.configure\(([\w$]+)\);(?=[\w$]+=\w+\()/
  const html = await workspaceHTML(path.dirname(src))
  assert.match(html, hook)
  await p.addInitScript(() => {
    window.calls = []
    const workspace = async ({op}) => {
      if (op === 'load') return {kind:'native',count:1}
      if (op === 'read') return btoa(JSON.stringify({name:'gestures',sessions:[{name:'test',id:'s1'}]}))
      if (op === 'status') return {configured:false}
      if (['chrome','ready','release','preferences','dirty'].includes(op)) return true
      throw Error('Unexpected host request ' + op)
    }
    window.filmWindows = {workspace, options:{autoSave:false}, async request(action, {code}) { calls.push(code) }}
  })
  const url = 'file:///workspace-ui-test.html'
  await p.route(url, r => r.fulfill({contentType:'text/html',body:html.replace(hook, '$&window.api=$1;')}))
  await p.goto(url)
  await p.waitForFunction(() => window.filmWorkspace)
  await p.evaluate(() => filmWorkspace.finishLaunch())
  await p.locator('[data-start=model]').click()
  await p.waitForFunction(() => api.stage.ready && document.getElementById('splash').hidden)
  for (const [width,height] of [[1728,1084],[1450,860],[820,600]]) {
    await p.setViewportSize({width, height})
    const right = await p.evaluate(() => Math.max(...Array.from(document.querySelectorAll('#top button'), b => b.getBoundingClientRect().right)))
    assert.ok(right <= width-140, right + 'px overlaps caption at width ' + width)
    await shot(p, 'workspace-' + width)
  }
  // Emulate a monitor change. Layout stays in CSS pixels as the
  // backing-store ratio changes. Native Windows display scaling is separate.
  const cdp = await p.context().newCDPSession(p)
  for (const deviceScaleFactor of [1,1.25,1.5,2]) {
    await cdp.send('Emulation.setDeviceMetricsOverride',{width:820,height:600,mobile:false,deviceScaleFactor})
    const metrics = await p.evaluate(() => [devicePixelRatio,innerWidth,
      document.querySelector('#top').getBoundingClientRect().height,
      Math.max(...Array.from(document.querySelectorAll('#top button'), b => b.getBoundingClientRect().right))])
    assert.deepEqual(metrics.slice(0,3),[deviceScaleFactor,820,46])
    assert.ok(metrics[3] <= 680)
  }
  await cdp.send('Emulation.clearDeviceMetricsOverride')
  await cdp.detach()
  await p.setViewportSize({width:820,height:600})
  const press = key => p.keyboard.press(key)
  for (const key of ['Control+n','Control+o','Control+s','Control+Shift+s','Control+Comma']) await press(key)
  assert.deepEqual(await p.evaluate(() => calls), ['newProject','openProject','saveProject','saveCopy','preferences'])
  await press('Control+k')
  await p.waitForSelector('dialog[open] input')
  await p.keyboard.insertText('测试')
  await press('Control+z')
  assert.equal(await p.inputValue('dialog[open] input'), '')
  await press('Control+Shift+z')
  assert.equal(await p.inputValue('dialog[open] input'), '测试')
  await press('Control+s')
  await p.evaluate(() => document.activeElement.dispatchEvent(new KeyboardEvent('keydown', {code:'Enter',isComposing:true,bubbles:true})))
  assert.ok(await p.isVisible('dialog[open] input'))
  assert.equal(await p.evaluate(() => calls.length), 5)
  await press('Escape')
  await p.waitForSelector('dialog[open]',{state:'hidden'})
  await press('Shift+Slash')
  const info = await p.textContent('.shortcuts')
  assert.doesNotMatch(info, /[⇧⌘⌥]/)
  assert.match(info, /Ctrl\+Shift\+S/)
  await press('Escape')
  const result = await p.evaluate(() => {
    const el = document.getElementById('world'), rect = el.getBoundingClientRect()
    function send(target, ctrlKey, x = rect.x + rect.width/2, y = rect.y + rect.height/2) {
      target.dispatchEvent(new WheelEvent('wheel', {clientX:x,clientY:y,deltaY:-10,ctrlKey,bubbles:true,cancelable:true}))
      return [api.rig.distance,api.rig.focal]
    }
    const before = [api.rig.distance,api.rig.focal]
    const zoom = send(el,false), dolly = send(el,true)
    send(document.querySelector('#top'),true,14,14)
    const after = send(el,true)
    return {before,zoom,dolly,after}
  })
  assert.equal(result.before[0],result.zoom[0])
  assert.ok(result.before[1] < result.zoom[1])
  assert.ok(result.dolly[0] < result.zoom[0], JSON.stringify(result))
  assert.equal(result.dolly[1],result.zoom[1])
  assert.deepEqual(result.after,result.dolly)
  await p.setViewportSize({width:1280,height:820})
  const {x,y,box,floor} = await p.evaluate(() => {
    const {model,rig,stage} = api
    const create = (y,w,h,d) => model.create('box',0,rig.camera.position.clone().set(0,y,0),null,{w,h,d})
    const box = create(0,1.8,2,1.8), floor = create(-.15,14,.15,14)
    model.select([floor])
    api.applyFree({x:0,y:1.6,z:6,depth:6,yaw:0,pitch:0,roll:0,lens:30})
    api.finishMove(); api.draw()
    const {left,top,width,height} = stage.view.getBoundingClientRect()
    return {x:left+.46*width,y:top+.54*height,box,floor}
  })
  await p.keyboard.down('Control')
  await p.mouse.click(x,y)
  await p.keyboard.up('Control')
  assert.deepEqual(await p.evaluate(() => api.S.modelSelection),[floor,box])
  const right = {button:'right'}
  await p.mouse.down(right)
  assert.ok(await p.isHidden('#pop'))
  await p.mouse.move(x+55,y+28)
  await p.mouse.move(x,y)
  await p.mouse.up(right)
  assert.ok(await p.isHidden('#pop'))
  await p.mouse.down(right)
  assert.ok(await p.isHidden('#pop'))
  await p.mouse.up(right)
  assert.ok(await p.isVisible('#pop'))
  await press('Escape')
  await p.mouse.down(right)
  await press('Escape')
  await p.mouse.up(right)
  assert.ok(await p.isHidden('#pop'))
  await p.keyboard.down('w')
  await p.evaluate(() => window.dispatchEvent(new Event('blur')))
  assert.equal(await p.evaluate(() => api.rig.keys.size),0)
  await p.keyboard.up('w')
  await p.evaluate(() => api.motion.newPath('orbit'))
  await p.fill('#moName','环绕 01')
  await p.selectOption('#dlg [data-input="mo:fps"]','24')
  await p.fill('#moCount','48')
  await p.click('#dlg .primary')
  await p.waitForFunction(() => api.S.movie)
  await p.focus('#stage')
  const frame = () => p.evaluate(() => api.S.paths.find(path => path.id === api.S.pid).t)
  await press('Control+Shift+Period')
  assert.equal(await frame(),47)
  await press('Control+Comma')
  assert.equal(await frame(),47)
  assert.equal(await p.evaluate(() => calls.at(-1)), 'preferences')
  await press('Control+Shift+Comma')
  assert.equal(await frame(),0)
  await p.evaluate(() => api.motion.seek(29))
  await p.waitForFunction(() => document.querySelector('.mo-ruler').getAttribute('aria-valuenow') === '29')
  await shot(p,'orbit-29')
  await p.locator('#lower .timelineNew').click()
  await p.waitForSelector('#moName')
  await press('Escape')
  assert.equal(await frame(),29)
  assert.equal(await p.evaluate(() => api.S.paths.length),1)
})

test('Credits report keeps price snapshots, groups, filters, calendar and details intact', async t => {
  const p = await page(t,960,720)
  await p.addInitScript(() => {
    const make = (id, task, total, state='success', offset=0, projectID='a11111A') => {
      const date = new Date()
      date.setDate(date.getDate() - offset)
      return {id,group:offset || 'group',projectID,project:'测试项目',session:'场景 <1>',date:date.toISOString(),state,
        operation:'job-' + id,price:{task,total,first:total,extra:total,quantity:1,rate:'test'}}
    }
    const entries = [
      make('a','pose',11),make('b','pose',50,'failed'),make('c','image',37,'success',1,'b22222B'),
      make('d','pose',350,'success',31),make('e','image',0,'rejected')
    ]
    window.filmWindows = {async request() { return {entries} }}
  })
  await p.goto(pathToFileURL(ui('credits.html')).href)
  assert.equal(await p.textContent('#total'),'48')
  assert.equal(await p.textContent('#count'),'共 4 笔 · 扣费待确认 1 笔')
  assert.equal(await p.locator('#bars button').count(),30)
  await shot(p,'credits')
  await p.click('#byProject')
  assert.match(await p.textContent('#breakdown'),/测试项目 · a11111/)
  await p.locator('#bars button').last().click()
  assert.equal(await p.textContent('#count'),'共 3 笔 · 扣费待确认 1 笔')
  assert.match(await p.textContent('#records'),/成功合计 11/)
  await p.click('[data-id=a] summary')
  assert.match(await p.innerText('[data-id=a]'), /job-a/)
  await p.click('#whole')
  await p.click('#tasks')
  await p.locator('#taskList button').filter({hasText:'照片估深'}).click()
  assert.equal(await p.textContent('#total'),'11')
  await p.keyboard.press('Escape')
  await p.click('#dates')
  await shot(p,'calendar')
  await p.locator('#calendar button').filter({hasText:'近 90 天'}).click()
  assert.equal(await p.textContent('#total'),'361')
  await p.setViewportSize({width:560,height:425})
  await p.click('#dates')
  await shot(p,'compact')
  const day = p.locator('.month:last-child button:enabled').first()
  await day.click()
  await day.click()
  assert.equal(await p.locator('#bars button').count(),1)
  await p.click('#pricing')
  assert.equal(await p.locator('#prices > div').count(),12)
  assert.ok(await p.evaluate(() => document.body.scrollWidth <= innerWidth))
})
