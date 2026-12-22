'use strict'
const $ = selector => document.querySelector(selector)
const request = action => window.filmWindows.request(action, {})
const dateLabel = (time, year = false) => {
  const d = new Date(time)
  return (year ? d.getFullYear() + '年' : '') + (d.getMonth() + 1) + '月' + d.getDate() + '日'
}
const timestamp = new Intl.DateTimeFormat('zh-CN', {
  hourCycle:'h23', year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',second:'2-digit'
})
function node(tag, text, className) {
  const element = document.createElement(tag)
  if (text != null) element.textContent = text
  if (className) element.className = className
  return element
}
function button(text, active, handler) {
  const el = node('button', text)
  el.setAttribute('aria-pressed', active)
  el.onclick = handler
  return el
}
function swatch(task) {
  const element = node('i', null, 'swatch')
  element.style.backgroundColor = '#' + (task ? tasks[task][3] : '9E9E9E')
  return element
}
function nameCell(name, task) {
  const text = node('span',name,'trim')
  text.title = name
  if (task) text.prepend(swatch(task))
  return text
}

let data = normalize([]), report, today, anchor, lastMonth
const filter = {preset:'近 30 天', tasks:new Set(), projects:new Set(), day:null, byProject:false}
function choices(id, trigger, title, values, set, showColor) {
  const names = new Map(values)
  $(trigger).textContent = !set.size ? '全部' + title : set.size === 1 ? names.get([...set][0]) : title + ' · ' + set.size
  const list = $(id)
  const scrollTop = list.scrollTop
  function toggle(key) {
    if (key == null) set.clear()
    else if (!set.delete(key)) set.add(key)
    filter.day = null
    render()
  }
  list.replaceChildren(button('全部' + title,!set.size,() => toggle(null)))
  for (const [key,label] of names) {
    const el = button('',set.has(key),() => toggle(key))
    el.append(nameCell(label, showColor ? key : null))
    list.append(el)
  }
  if (!names.size) list.append(node('p','暂无项目','empty'))
  list.scrollTop = scrollTop
}
function rangeLabel() {
  return dateLabel(report.start,true) + ' – ' + dateLabel(report.end,true)
}
function selectRange(preset, custom) {
  Object.assign(filter,{day:null,preset,custom})
  $('#calendar').hidePopover()
  render()
}
function monthView(first) {
  const month = node('div',null,'month'), start = new Date(first)
  month.append(node('b',start.getFullYear() + ' 年 ' + (start.getMonth()+1) + ' 月'))
  for (const day of '日一二三四五六') month.append(node('span',day,'secondary'))
  for (let i = 0; i < start.getDay(); i++) month.append(node('span'))
  const end = shift(first,0,1)
  for (let day = first; day < end; day = shift(day,1)) {
    const active = anchor == null ? day >= report.start && day <= report.end : anchor === day
    const el = button(new Date(day).getDate(),active,() => {
      if (anchor != null) selectRange(null,[Math.min(anchor,day),Math.max(anchor,day)])
      else {anchor = day; calendar()}
    })
    el.ariaLabel = dateLabel(day,true)
    el.disabled = day > today
    month.append(el)
  }
  return month
}
function calendar() {
  const sidebar = node('aside'), main = node('main'), months = node('div',null,'months')
  for (const name of Object.keys(presets)) sidebar.append(button(name, name === filter.preset && anchor == null, () => selectRange(name)))
  months.append(monthView(shift(lastMonth,0,-1)),monthView(lastMonth))
  main.append(months)
  for (const step of [-1,1]) {
    const target = shift(lastMonth,0,step)
    const el = button(step < 0 ? '‹' : '›',false,() => { lastMonth = target; calendar() })
    el.ariaLabel = step < 0 ? '上个月' : '下个月'
    el.disabled = target > today
    main.append(el)
  }
  const note = node('p', anchor == null ? rangeLabel() + ' · ' + report.days.length + ' 天' :
    '已选 ' + dateLabel(anchor,true) + ' · 请选择结束日期')
  note.append(node('small',Intl.DateTimeFormat().resolvedOptions().timeZone))
  main.append(note)
  $('#calendar').replaceChildren(sidebar,main)
}
$('#calendar').addEventListener('beforetoggle', e => {
  if (e.newState === 'open') {
    lastMonth = monthStart(report.end)
    anchor = null
    calendar()
  }
})

function renderChart() {
  if (!report) return
  const {days,total,series,empty} = report
  $('#total').textContent = digits(total)
  $('#empty').textContent = empty
  $('#empty').hidden = !empty
  $('#hover').textContent = ''
  const target = days.reduce((peak,d) => Math.max(peak,d.total),0) / 3
  const base = target ? 10 ** Math.floor(Math.log10(target)) : 1
  const unit = Math.max(1,Math.ceil(target / base) * base)
  const axis = $('#axis'), bars = $('#bars'), legend = $('#legend')
  axis.replaceChildren()
  for (let i = 0; i < 4; i++) axis.append(node('div', i && !total ? '' : i * unit))
  $('#plot').style.setProperty('--axis-width', axis.offsetWidth + 'px')
  const stride = Math.max(bars.clientWidth / days.length,5)
  const labelGap = Math.ceil(76 / stride)
  const items = document.createDocumentFragment()
  for (const [i,day] of days.entries()) {
    const col = button('',day.day === report.selected,() => {
      filter.day = day.day === report.selected ? null : day.day
      render()
    })
    if (i % labelGap === 0 && (i === 0 || (days.length - i)*stride >= 76)) col.append(node('span',dateLabel(day.day)))
    const details = Object.entries(day.credits).map(([task,amount]) => tasks[task][0] + ' ' + digits(amount))
    col.title = col.ariaLabel = dateLabel(day.day,true) + ' · ' + digits(day.total) + '\n' + details.join('，')
    col.onmouseenter = col.onfocus = () => { $('#hover').textContent = dateLabel(day.day) + ' · ' + digits(day.total) }
    col.onmouseleave = col.onblur = () => { $('#hover').textContent = '' }
    for (const [index,group] of series.entries()) {
      const amount = group.reduce((sum,key) => sum + (day.credits[key] || 0), 0)
      if (!amount) continue
      const block = swatch(index === 7 ? null : group[0])
      block.className = ''
      block.style.height = amount / (unit * 3) * 100 + '%'
      col.append(block)
    }
    items.append(col)
  }
  const scroll = bars.scrollLeft
  bars.replaceChildren(items)
  bars.scrollLeft = scroll
  legend.replaceChildren()
  for (const [index,group] of series.entries()) {
    const label = node('span',index === 7 ? '其他' : tasks[group[0]][0])
    label.title = group.map(id => tasks[id][0]).join('、')
    label.prepend(swatch(index === 7 ? null : group[0]))
    legend.append(label)
  }
}

function breakdown() {
  const {selected,successful} = report
  $('#byTask').setAttribute('aria-pressed', !filter.byProject)
  $('#byProject').setAttribute('aria-pressed', filter.byProject)
  $('#selected').textContent = selected == null ? '' : dateLabel(selected)
  $('#whole').hidden = selected == null
  const table = $('#breakdown')
  table.replaceChildren()
  function line(label, count, total, task) {
    const row = node('div',null,'line')
    row.append(nameCell(label,task),node('span',count),node('span',total))
    table.append(row)
  }
  line(filter.byProject ? '项目' : '任务','成功笔数','积分')
  for (const item of report.breakdown) line(item.name,digits(item.count),digits(item.total),filter.byProject ? null : item.key)
  if (!successful.length) table.append(node('div','暂无成功任务','empty'))
  line('合计',digits(successful.length),digits(totals(successful)))
}
function record(row) {
  const {price,task,state} = row
  const [name,identifier,unit] = tasks[task]
  const format = price.output || (price.kind === 'render' ? 'RGBD' : '')
  const extra = price.kind === 'splat' || price.title === name ? '' : price.title?.replace('Render · ','')
  const title = state === 'queued' ? '新视角生成 · 等待机位' : [name,extra,format].filter(Boolean).join(' · ')
  const amount = state === 'queued' ? '批次未定' : ['unsent','rejected'].includes(state) ? '0' : digits(row.total)
  const details = node('details'), summary = node('summary')
  const taskLabel = node('span',(row.retryOf ? '重试 · ' : '') + title)
  taskLabel.prepend(swatch(task))
  summary.append(node('time',timestamp.format(row.date)),taskLabel,node('span',states[state],state === 'success' ? '' : 'secondary'),node('span',amount))
  const lines = []
  if (state !== 'queued') {
    const basis = price.quantity === 1 ? digits(price.first) : price.first === price.extra ?
      price.quantity + ' × ' + price.first : price.first + ' + ' + (price.quantity - 1) + ' × ' + price.extra
    const rate = (price.rate || '').split(' · ').filter(part => part !== '本地估算').join(' · ')
    lines.push(name + ' · ' + identifier, [rate,basis,price.quantity + ' ' + unit].filter(Boolean).join(' · '))
  }
  lines.push('本地编号  ' + row.id)
  if (row.operation) lines.push('Atlas 任务  ' + row.operation)
  if (row.retryOf) lines.push('重试来源  ' + row.retryOf)
  lines.push('操作组  ' + row.group)
  details.dataset.id = row.id
  details.append(summary,node('p',lines.join('\n')))
  return details
}
function records() {
  const uncertain = report.details.filter(row => ['failed','uncertain'].includes(row.state)).length
  $('#count').textContent = '共 ' + report.details.length + ' 笔 · 扣费待确认 ' + uncertain + ' 笔'
  const panel = $('#records'), entries = document.createDocumentFragment()
  const opened = new Set([...panel.querySelectorAll('details[open]')].map(el => el.dataset.id))
  if (!report.details.length) entries.append(node('div',report.empty || '当天没有任务','empty panel'))
  for (const rows of groups(report.details,'group').values()) {
    const row = rows[0], group = node('article',null,'panel')
    const heading = node('div',null,'row spread heading')
    heading.append(nameCell(data.projects.get(row.projectID) + '  /  ' + row.session))
    if (rows.length > 1) heading.append(node('span','同次操作 · ' + rows.length + ' 笔 · 成功合计 ' + digits(totals(rows))))
    group.append(heading)
    for (const item of rows) {
      const details = record(item)
      details.open = opened.has(item.id)
      group.append(details)
    }
    entries.append(group)
  }
  panel.replaceChildren(entries)
}

function render() {
  report = usage(data,filter,today)
  choices('#taskList','#tasks','任务',Object.keys(tasks).filter(k => k !== 'frameboy').map(k => [k,tasks[k][0]]),filter.tasks,true)
  choices('#projectList','#projects','项目',[...data.projects].sort((a,b) => a[1].localeCompare(b[1])),filter.projects,false)
  $('#dates').textContent = filter.preset ?? rangeLabel()
  renderChart()
  breakdown()
  records()
}
function pricing() {
  const prices = $('#prices'), head = node('header',null,'row spread')
  head.append(node('h2','计价说明（积分）'),node('span','Atlas · 2026-12-07','secondary'))
  prices.append(head)
  for (const [task,[name,identifier,,,rate,availability]] of Object.entries(tasks)) {
    const row = node('div')
    row.title = identifier
    row.append(nameCell(name,task),node('span',rate),node('span',availability,'secondary'))
    prices.append(row)
  }
  prices.append(node('p','每批从首帧重新计价。提示词增强只计独立请求。另存已有 PLY 或 SPZ 免费。'),
    node('p','Frameboy 仅供核对 Studio 账单。播放不足 5 秒或因服务器停止而结束时免费。'))
}

$('#byTask').onclick = () => { filter.byProject = false; render() }
$('#byProject').onclick = () => { filter.byProject = true; render() }
$('#whole').onclick = () => { filter.day = null; render() }
$('#billing').onclick = () => request('billing').catch(error => { $('.warning').textContent = error.message })
new ResizeObserver(renderChart).observe($('#plot'))
let refreshID = 0, midnight
window.refreshCredits = async () => {
  const id = ++refreshID
  try {
    const result = await request('credits')
    if (id !== refreshID) return
    data = normalize(result.entries)
    $('.warning').textContent = result.warning || ''
    today = shift(Date.now())
    render()
    clearTimeout(midnight)
    midnight = setTimeout(window.refreshCredits,shift(today,1) - Date.now())
  } catch (error) {
    if (id === refreshID) $('.warning').textContent = error.message
  }
}
pricing()
window.addEventListener('focus',window.refreshCredits)
window.refreshCredits()
