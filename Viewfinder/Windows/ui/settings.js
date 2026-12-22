'use strict'
const $ = selector => document.querySelector(selector)
const request = (action, payload = {}) => window.filmWindows.request(action, payload)
const icon = name => '<svg aria-hidden="true"><use href="#icon-' + name + '"></use></svg>'
const panes = {
  general: ['通用', 'settings', general],
  viewport: ['视口与操作', 'scan', viewport],
  performance: ['性能', 'gauge', performancePane],
  generation: ['生成', 'camera', generation],
  atlas: ['Atlas API', 'key-round', atlas],
  seedream: ['Seedream 5.5', 'images', seedream]
}
const content = $('#content')
let pane, settings, options, queue = Promise.resolve()

function message(text = '', warning = false) {
  $('#status').textContent = text
  $('#status').classList.toggle('warning', warning)
}
function fail(error) { message(error.message || '无法读取或更改设置。', true) }
function confirmAction(question, detail, label, action) {
  const dialog = $('dialog')
  $('#question').textContent = question
  $('dialog p').textContent = detail
  $('dialog .danger').textContent = label
  dialog.returnValue = 'cancel'
  $('dialog form').onsubmit = event => {
    event.preventDefault()
    dialog.close()
    if (event.submitter?.value === 'confirm') action()
  }
  dialog.showModal()
}
function display(name) {
  message()
  pane = Object.hasOwn(panes, name) ? name : 'general'
  for (const button of document.querySelectorAll('[data-pane]')) {
    if (button.dataset.pane === pane) button.setAttribute('aria-current', 'page')
    else button.removeAttribute('aria-current')
  }
  $('h1').textContent = panes[pane][0]
  content.replaceChildren()
  panes[pane][2]()
  content.scrollTop = 0
}
async function load(name) {
  settings = await request('settings')
  options = settings.options
  display(name)
}
window.showStudioPane = name => {
  queue = queue.then(() => load(name)).catch(fail)
  return queue
}
function saveAction(action, payload, feedback) {
  const owner = pane
  const controls = [...document.querySelectorAll('nav button:enabled, #content :is(button,input,select):enabled')]
  for (const control of controls) control.disabled = true
  queue = queue.then(async () => {
    await request(action, payload)
    await load(pane)
    if (owner === pane) message(feedback)
  }).catch(fail).finally(() => {
    for (const control of controls) control.disabled = false
  })
}

function line(label, control, hint = '') {
  return '<div class="row spread"><div>' + label + (hint ? '<small>' + hint + '</small>' : '') + '</div>' + control + '</div>'
}
function toggle(key, label, hint) {
  return line(label, '<input role="switch" type="checkbox" aria-label="' + label + '" data-option="' + key + '"' +
    (options[key] ? ' checked' : '') + '>', hint)
}
function choices(key, label, values, hint) {
  const controls = values.map(([value, title]) => '<button data-option="' + key + '" value="' + value +
    '" aria-pressed="' + (value === options[key]) + '">' + title + '</button>').join('')
  return line(label, '<div class="segmented" role="group" aria-label="' + label + '">' + controls + '</div>', hint)
}
function group(title, ...rows) {
  return '<section><h2>' + title + '</h2><div class="group">' + rows.join('') + '</div></section>'
}
function general() {
  content.innerHTML = group('默认工程位置',
    '<div class="row directory">' + icon('folder') + '<span class="trim"></span><button id="choose">更改…</button></div>',
    '<div class="row spread"><button id="revealFolder">在文件资源管理器中显示</button><button id="resetFolder">恢复默认位置</button></div>') +
    group('工程',
      toggle('autoSave', '自动保存', '编辑后自动写入工程。关闭后可按 Ctrl+S 保存。'),
      toggle('autoBackup', '自动备份', '每 10 分钟备份有变化的工程，保留最近 6 份和近 7 天的每日备份。双击备份可恢复为副本。')) +
    group('界面',
      choices('unit', '距离单位', [['metric','公制'], ['imperial','英制']]),
      toggle('reduce', '减弱动态效果'), toggle('previews', '显示操作提示'))
  $('.directory span').textContent = $('.directory span').title = settings.directory
  $('#choose').onclick = () => saveAction('chooseDirectory')
  $('#resetFolder').disabled = settings.directory === settings.defaultDirectory
  $('#resetFolder').onclick = () => saveAction('resetDirectory')
  $('#revealFolder').onclick = () => request('revealDirectory').catch(fail)
}
function updateFill() {
  const slider = $('[data-option=fillAmount]')
  slider.disabled = !options.hoverFill
  slider.closest('.spread').toggleAttribute('data-disabled', slider.disabled)
  $('output').value = Math.round(100 * slider.value) + '%'
}
function viewport() {
  content.innerHTML = group('选择与轮廓',
    toggle('hoverFill','悬停填充'),
    line('填充强度', '<div class="row"><input aria-label="填充强度" type="range" data-option="fillAmount" min="0" max="2" step="0.01" value="' + options.fillAmount + '"><output></output></div>'),
    toggle('hoverOutline','悬停轮廓'), toggle('through','穿透物体显示轮廓'),
    choices('orbitOutline','旋转视角时显示轮廓',[['auto','自动'],['on','开启'],['off','关闭']]),
    toggle('alphaCutouts','纹理镂空','新导入的 GLB 使用首张内嵌透明贴图。')) +
    group('视角方向', toggle('invertMouse','反转鼠标视角'), toggle('invertTouch','反转触控板和触摸视角'))
  updateFill()
}
function performancePane() {
  content.innerHTML = group('视口绘制',
    toggle('retina','高密度显示','使用显示器的原生像素倍率绘制视口。'),
    line('曲线细节','<select aria-label="曲线细节" data-option="curveDetail"></select>','调整圆角、拱门和穹顶等曲面的平滑度。'),
    choices('pipRenderScale','相机小窗分辨率',[[0.5,'50%'],[0.75,'75%'],[1,'100%']],'仅调整预览小窗的清晰度。'))
  const select = $('[data-option=curveDetail]')
  for (let n = 2; n <= 8; n++) select.add(new Option(n * 25 + '%', n / 4))
  select.value = options.curveDetail
}
function generation() {
  content.innerHTML = group('提交前倒计时', toggle('batchCountdown','批量拍摄'), toggle('videoCountdown','视频渲染'),
    toggle('splatCountdown','高斯重建')) + '<p class="secondary">开启后有 5 秒可以取消，或选择立即提交。单张拍摄始终立即提交。</p>'
}
function updateOption(control) {
  const key = control.dataset.option
  if (!key) return
  const value = control.type === 'checkbox' ? control.checked :
    typeof options[key] === 'number' ? +control.value : control.value
  if (value === options[key]) return
  options[key] = value
  message()
  if (control.matches('button')) {
    for (const item of control.parentNode.children) item.setAttribute('aria-pressed', item === control)
  }
  if (key === 'hoverFill' || key === 'fillAmount') updateFill()
  queue = queue.then(async () => {
    if (options[key] !== value) return
    try { await request('setOptions', {[key]:value}) }
    catch (error) {
      if (options[key] === value) await load(pane)
      fail(error)
    }
  }).catch(fail)
}
content.addEventListener('input', event => updateOption(event.target))
content.addEventListener('click', event => {
  if (event.target.matches('button[data-option]')) updateOption(event.target)
})

function atlas() {
  const state = settings.atlas
  const custom = state.custom || state.source === 'settings'
  content.innerHTML =
    '<div class="group row" id="atlasState"><div><h2></h2><small></small></div><button class="danger" id="removeKey">移除专用 Key</button></div>' +
    '<section><h2>项目 API Key</h2><div class="row"><input id="atlasKey" aria-label="项目 API Key" autocomplete="off" spellcheck="false" type="password" placeholder="粘贴 World Labs Atlas 项目 Key"><button id="reveal"></button></div></section>' +
    '<div class="row" title="保存 Key 后可测试连接。"><button class="primary" id="saveKey"></button><button id="testKey">测试连接</button></div>' +
    '<div id="links" class="secondary"><p>优先使用此处保存的专用 Key，未设置时读取 WLT_API_KEY 环境变量或 ~/.codex/secrets/atlas.env 中的 WLT_API_KEY。</p>' +
    '<div class="row"><button class="plain" id="developers">获取 Atlas API Key</button><button class="plain" id="billingDocs">账号、余额与计费说明</button></div></div>'
  const source = {settings:'Film Scene 专用设置',environment:'WLT_API_KEY 环境变量',file:'~/.codex/secrets/atlas.env'}
  $('#atlasState').toggleAttribute('data-ready', state.configured)
  $('#atlasState h2').textContent = state.configured ? 'Atlas API Key 已配置' : '尚未配置 Atlas API Key'
  $('#atlasState small').textContent = state.error || (state.source ? '当前来源：' + (source[state.source] || state.source) : '可先在本地取景，调用云端功能前再配置。')
  $('#removeKey').hidden = !custom && !state.error
  $('#removeKey').onclick = () => confirmAction('移除 Film Scene 专用 Key？', '移除后将自动使用可用的 WLT_API_KEY。', '移除', () => saveAction('removeAtlas', {}, '已移除专用 Key'))
  const key = $('#atlasKey'), save = $('#saveKey'), test = $('#testKey'), reveal = $('#reveal')
  const update = () => {
    save.disabled = !key.value.trim()
    test.disabled = !state.configured || !!key.value.trim()
    reveal.title = reveal.ariaLabel = key.type === 'password' ? '显示 Key' : '隐藏 Key'
    reveal.innerHTML = icon(key.type === 'password' ? 'eye' : 'eye-off')
  }
  update()
  reveal.onclick = () => { key.type = key.type === 'password' ? 'text' : 'password'; update() }
  key.oninput = () => { update(); message() }
  save.textContent = custom ? '更新 Key' : '保存 Key'
  save.onclick = () => {
    saveAction('saveAtlas', {key:key.value.trim()}, '专用 Key 已保存')
  }
  test.onclick = async () => {
    test.disabled = key.disabled = true
    message('正在测试与 Atlas 服务的连接…')
    try {
      const result = await request('testAtlas', {key:''})
      if (test.isConnected) message(typeof result === 'string' ? result : '连接成功')
    } catch (error) { if (test.isConnected) fail(error) }
    finally { test.disabled = key.disabled = false }
  }
  for (const id of ['developers', 'billingDocs']) $('#' + id).onclick = () => request(id).catch(fail)
}

function seedream(site = settings.sites[0]) {
  message()
  const saved = !!site
  site ??= {id:crypto.randomUUID(), name:'', endpoint:'', model:'doubao-seedream-5-5', wire:'uploads', uploadEndpoint:'', pollEndpoint:''}
  const field = (id, title, placeholder, type = 'text') =>
    '<label><span>' + title + '</span><input id="' + id + '" autocomplete="off" spellcheck="false" type="' + type + '" placeholder="' + placeholder + '"></label>'
  content.innerHTML =
    '<div class="row"><h2>整场换景</h2><select id="sitePicker" aria-label="选择站点"></select><button id="add">添加站点</button></div>' +
    '<div class="fields">' +
    field('name','站点名称','自定义名称') + field('endpoint','生成地址','https://站点/v1/images/generations') +
    field('model','模型 ID','站点提供的模型名称') +
    '<label><span>接口格式</span><select id="wire"><option value="inline">直接传图 · image</option><option value="uploads">先上传 · image_urls</option></select></label>' +
    field('uploadEndpoint','上传地址','https://站点/v1/uploads/images') +
    field('pollEndpoint','查询地址','可选，默认在生成地址后追加任务 ID') +
    field('secret','API Key',saved ? '地址未改时可留空沿用' : '在本机加密保存','password') +
    '</div><p class="secondary">使用完整 HTTPS 地址和 Bearer 密钥。上传、查询需与生成地址同源。站点单独计费，保存设置不会生成图片。</p>' +
    '<div class="row spread" id="siteActions"><button class="danger" id="removeSite">移除…</button><button class="primary" id="saveSite">保存并使用</button></div>'
  const select = $('#sitePicker')
  select.hidden = $('#add').hidden = !settings.sites.length
  for (const item of settings.sites) select.add(new Option(item.name, item.id))
  if (!saved) select.add(new Option('新站点', site.id))
  select.value = site.id
  select.onchange = () => seedream(settings.sites.find(item => item.id === select.value))
  $('#add').onclick = () => seedream(null)
  const keys = ['name','endpoint','model','wire','uploadEndpoint','pollEndpoint']
  for (const key of keys) $('#' + key).value = site[key] ?? ''
  const update = () => { $('#uploadEndpoint').parentNode.hidden = $('#wire').value !== 'uploads' }
  $('#wire').onchange = update
  update()
  $('#removeSite').hidden = !saved
  $('#removeSite').onclick = () => confirmAction('移除此站点及保存的密钥？', site.name, '移除',
    () => saveAction('removeSite', {id:site.id}, '已移除站点'))
  $('#saveSite').onclick = () => {
    const draft = {id:site.id}
    for (const key of keys) draft[key] = $('#' + key).value.trim()
    if (draft.wire !== 'uploads') draft.uploadEndpoint = ''
    saveAction('saveSite', {site:draft, key:$('#secret').value.trim()}, '已使用「' + draft.name + '」')
  }
}
for (const [id, [name, glyph]] of Object.entries(panes)) {
  const button = document.createElement('button')
  button.className = 'plain'
  button.innerHTML = icon(glyph) + name
  button.dataset.pane = id
  button.onclick = () => settings ? display(id) : window.showStudioPane(id)
  $('nav').append(button)
}
const reset = document.createElement('button')
reset.className = 'plain'
reset.textContent = '恢复默认设置…'
reset.onclick = () => confirmAction('恢复工作区的默认设置？', '保留工程、默认保存位置、站点和密钥。', '恢复默认设置',
  () => saveAction('resetOptions'))
$('nav').append(reset)
window.showStudioPane(new URLSearchParams(location.search).get('pane'))
