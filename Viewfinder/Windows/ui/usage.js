'use strict'
// Snapshot of Mac/Credits.swift. Historical totals always use the price
// recorded at submission, independent of the current rate card.
const tasks = {
  pose: ['照片估深','images2PosedRGBD','张输入图','E9A60A','2 / 张输入图','可用'],
  image: ['图片生成','atlasTextToImage','张输出图','E0857A','每张输出图 · RGB 40，RGBD 50','仅 RGB'],
  render: ['新视角生成','atlasGenerate','输出帧','E16029','首帧 / 同批追加 · RGB 40 / 8，RGBD 50 / 10','可用'],
  chisel: ['Chisel 生成','atlasChisel','输出帧','8FA3B8','首帧 / 同批追加 · RGB 40 / 8，RGBD 50 / 10','可用'],
  draft: ['高斯草稿','posedImages2Splats · refine=false','次请求','3987E5','500 / 次请求','可用'],
  refined: ['高斯精修','posedImages2Splats · refine=true','次请求','66D3F5','5,000 / 次请求','可用'],
  mesh: ['云端网格生成','splats2Mesh','个世界','DCC88D','500 / 个世界','暂不可用'],
  caption: ['提示词增强','atlasComposePrompt / atlasEnhancePrompt','次请求','14AB7D','20 / 次请求','可用'],
  edit: ['图片编辑','imageEdit','次请求','F06A66','125 / 次请求','暂不可用'],
  upscale: ['图片放大','imageUpscale / marble5 image.upscale','张图片','AED768','10 / 张图片','暂不可用'],
  chiselCaption: ['Chisel 描述','chiselCaption / chiselCaptionUpdate','次请求','C9A27E','20 / 次请求','暂不可用'],
  frameboy: ['Frameboy','Atlas Studio · Frameboy','次计费会话','ABB6CC','500 / 次计费会话','仅作参考']
}
const states = {
  queued:'排队 · 待合批', preparing:'准备中', submitted:'等待结果',
  failed:'失败 · 扣费待确认', success:'成功', uncertain:'扣费待确认', unsent:'未提交', rejected:'失败 · 不计费'
}
const digits = n => n.toLocaleString('en-US')
const shift = (day, n = 0, months = 0) => {
  const d = new Date(day)
  return +new Date(d.getFullYear(), d.getMonth() + months, months ? 1 : d.getDate() + n)
}
const monthStart = day => {
  const d = new Date(day)
  return +new Date(d.getFullYear(),d.getMonth(),1)
}
const presets = {
  '今天': d => [d,d],
  '昨天': d => [shift(d,-1),shift(d,-1)],
  '近 7 天': d => [shift(d,-6),d],
  '近 30 天': d => [shift(d,-29),d],
  '近 90 天': d => [shift(d,-89),d],
  '本月至今': d => [monthStart(d),d],
  '上月': d => [shift(d,0,-1), shift(monthStart(d),-1)]
}
const totals = rows => rows.reduce((sum, row) => sum + (row.state === 'success' ? row.total : 0), 0)
const groups = (rows, property) => {
  const result = new Map()
  for (const row of rows) {
    if (!result.has(row[property])) result.set(row[property], [])
    result.get(row[property]).push(row)
  }
  return result
}

function normalize(entries) {
  const projects = new Map()
  const rows = entries.map(row => {
    const {price} = row
    const state = Object.keys(states).find(s => states[s] === row.state) || row.state
    const date = +new Date(row.date)
    const total = price.total ?? (price.first + (price.quantity - 1) * price.extra)
    if (!Number.isFinite(date) || !Number.isSafeInteger(total) || total < 0 ||
        !Object.hasOwn(tasks, price.task) || !Object.hasOwn(states, state)) throw Error('消耗记录格式异常，请核对本地记录。')
    return {...row, state, total, task:price.task, date, day:shift(date)}
  }).sort((a,b) => b.date - a.date)
  const duplicates = new Set(), seen = new Set()
  for (const {projectID,project} of rows) {
    if (projects.has(projectID)) continue
    projects.set(projectID,project)
    if (seen.has(project)) duplicates.add(project)
    seen.add(project)
  }
  for (const [id,name] of projects) if (duplicates.has(name)) projects.set(id, name + ' · ' + id.slice(0,6))
  return {rows,projects}
}

function usage(data, filter, today) {
  const [start, end] = filter.custom ?? presets[filter.preset](today)
  const matches = (set,key) => !set.size || set.has(key)
  const rows = data.rows.filter(row => row.day >= start && row.day <= end &&
    matches(filter.tasks,row.task) && matches(filter.projects,row.projectID))
  const total = totals(rows)
  const empty = !data.rows.length ? '暂无本机消耗记录' : !rows.length ? '没有符合筛选条件的记录' :
    !total ? '所选时段暂无成功任务' : ''
  const daily = new Map(), sums = new Map()
  // Local days can span 23 or 25 hours around daylight saving changes.
  for (let day = start; day <= end; day = shift(day,1)) daily.set(day, {day,total:0,credits:{}})
  for (const row of rows) {
    if (row.state !== 'success' || !row.total) continue
    const item = daily.get(row.day)
    item.total += row.total
    item.credits[row.task] = (item.credits[row.task] || 0) + row.total
    sums.set(row.task,(sums.get(row.task) || 0) + row.total)
  }
  const ranked = [...sums.keys()].sort((a,b) => sums.get(b) - sums.get(a) || a.localeCompare(b))
  const series = ranked.slice(0,7).map(task => [task])
  if (ranked.length > 7) series.push(ranked.slice(7))
  const selected = daily.has(filter.day) ? filter.day : null
  const details = selected === null ? rows : rows.filter(row => row.day === selected)
  const successful = details.filter(row => row.state === 'success')
  const breakdown = [...groups(successful, filter.byProject ? 'projectID' : 'task')]
    .map(([key,entries]) => ({key, name:filter.byProject ? data.projects.get(key) : tasks[key][0], count:entries.length, total:totals(entries)}))
    .sort((a,b) => b.total - a.total || a.name.localeCompare(b.name))
  return {start,end,total,empty,days:[...daily.values()],series,selected,details,successful,breakdown}
}
