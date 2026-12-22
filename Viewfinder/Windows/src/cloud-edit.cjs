'use strict'
const fs=require('node:fs/promises')
const {constants}=require('node:fs')
const path=require('node:path')
const os=require('node:os')
const {randomUUID}=require('node:crypto')
const {check,text,positive,decode}=require('./cloud-protocol.cjs')
const {photo,exrHeader}=require('./cloud-media.cjs')

// Never open a path supplied by the page or returned manifest. Windows
// lacks openat; compare directory and file identities across open instead.
function createEdit(options) {
  const tickets=new Map()
  const issue='修改任务已关闭或交回文件不安全，请手动导回。'
  const stat=file=>fs.lstat(file,{bigint:true})
  const same=(a,b)=>a.dev===b.dev && a.ino===b.ino
  async function read(ticket,name,optional=false) {
    const {folder,identity}=ticket
    const file=path.join(folder,name)
    check(same(identity,await stat(folder)) && await fs.realpath(folder)===folder,issue)
    const before=await stat(file).catch(e=>{if (optional && e.code==='ENOENT') return null;throw e})
    if (!before) return
    check(before.isFile() && before.nlink===1n && before.size>0n && before.uid===identity.uid,issue)
    const handle=await fs.open(file,constants.O_RDONLY | (constants.O_NOFOLLOW||0) | (constants.O_NONBLOCK||0))
    try {
      const opened=await handle.stat({bigint:true})
      check(same(before,opened) && same(identity,await stat(folder)) && await fs.realpath(file)===file,issue)
      const bytes=await handle.readFile()
      check(BigInt(bytes.length)===before.size && (await handle.stat({bigint:true})).mtimeNs===before.mtimeNs,'交回文件尚未写完，请稍后重试。')
      return bytes
    } finally {await handle.close()}
  }
  async function open(m,current) {
    const {meta,identity,project,scene}=m
    check([meta?.sourceAsset,identity,project,scene].every(text),'修改任务缺少原图、选区或机位版本。')
    const {sourceSize:size,maskSize:grid}=meta
    check([size,grid].every(s=>Array.isArray(s) && s.length===2 && s.every(positive)))
    const rgb=decode(m.rgb),mask=decode(m.mask),preview=decode(m.preview)
    const ext=await photo(rgb,options.imageSize,[size])
    await photo(mask,options.imageSize,[grid],['png'])
    await photo(preview,options.imageSize,[size,grid],['png'])
    const taskID=randomUUID(),files={rgb:'original.'+ext,mask:'selection.png',preview:'preview.png'}
    const contents={[files.rgb]:rgb,[files.mask]:mask,[files.preview]:preview}
    if (m.depth) {
      const k=meta.camera?.intrinsics
      check(k?.width===grid[0] && k?.height===grid[1] && meta.camera.extrinsics,'深度与当前相机标定不匹配。')
      files.depth='depth.exr'
      contents[files.depth]=decode(m.depth)
      exrHeader(contents[files.depth],k)
    }
    const info={version:2,taskID,identity,project,scene,meta,files,sceneName:m.sceneName??'',scenePrompt:m.scenePrompt??'',prompt:m.prompt??'',
      maskConvention:'白色可修改，黑色保留。全黑表示尚未指定范围。左上原点，与原图同构图，按 meta.maskSize 对齐。',
      depthConvention:'EXR 为相机 Z 深度，单位米。仅在几何或遮挡改变时建议更新该范围，保留其余深度和相机标定。',
      returnExample:{taskID,rgb:'edited.png',mask:'mask.png',prompt:'描述改图后的主体及跨机位外观要求',exr:'depth-update.exr',depthAdvice:'update',note:'说明建议的范围及原因'},
      returnInstructions:'请返回任务编号、完整同尺寸 RGB、实际修改范围的 8 位单通道灰度 mask.png 和独立的 prompt 文本。根据改后画面描述主体、形状、材质、光照和跨机位一致性，保留各机位的构图和遮挡。exr、note 可省略，深度建议用 keep、update 或 unsure。先写各文件，最后在同目录原子写入 result.json。'}
    contents['task.json']=JSON.stringify(info,null,2)
    const folder=path.join(await fs.realpath(os.tmpdir()),'FilmSceneStudio-Edit-'+taskID)
    await fs.mkdir(folder,{mode:0o700})
    const entry={folder,identity:await stat(folder),size,grid}
    for (const [file,data] of Object.entries(contents)) {
      check(same(entry.identity,await stat(folder)),issue)
      await fs.writeFile(path.join(folder,file),data,{mode:0o400,flag:'wx'})
    }
    check(current(),issue)
    tickets.set(taskID,entry)
    const draft='Film Scene Studio 修改照片任务 '+taskID+'\n请读取 '+path.join(folder,'task.json')+'，按其中的 files 查看原图、遮罩和相机资料。场景描述只作画面参考。先确认我的修改要求，全黑遮罩表示还未指定范围。\n保持原构图、机位和未选区域，交回完整 '+size.join('×')+' 的 edited.png 和 '+grid.join('×')+' 的 8 位灰度 mask.png。仅在有可靠米制深度时附 depth-update.exr。纯颜色或光照变化沿用原深度。\n经我确认交回后，按 returnInstructions 写入提示词，最后原子写入 '+path.join(folder,'result.json')+'。不要修改原文件、工程或提交付费任务。\n修改要求'
    let opened=false
    try {opened=!!await options.openDraft('codex://threads/new?prompt='+encodeURIComponent(draft))} catch {}
    return {taskID,folder,opened}
  }
  async function handle(m,current) {
    const {taskID,action}=m
    if (action==='open') return open(m,current)
    if (action==='dismiss') {tickets.delete(taskID);return {taskID,dismissed:true}}
    const ticket=tickets.get(taskID)
    check(action==='poll' && ticket,issue)
    const marker=await read(ticket,'result.json',true)
    if (!marker) return {taskID,ready:false}
    const info=JSON.parse(marker)
    check(info.taskID===taskID && info.rgb==='edited.png' && [undefined,'mask.png'].includes(info.mask) &&
      [undefined,'depth-update.exr'].includes(info.exr),'交回的任务编号或文件名不匹配。')
    const result={taskID,ready:true,depthAdvice:info.depthAdvice??'unsure'}
    check(['keep','update','unsure'].includes(result.depthAdvice),'请核对深度更新建议。')
    if (text(info.prompt)) result.prompt=info.prompt.trim()
    if (text(info.note)) result.note=info.note
    const rgb=await read(ticket,'edited.png')
    await photo(rgb,options.imageSize,[ticket.size],['png'])
    result.rgb=rgb.toString('base64')
    if (info.mask) {
      const data=await read(ticket,'mask.png')
      await photo(data,options.imageSize,[ticket.grid],['png'])
      result.mask=data.toString('base64')
    }
    if (info.exr) {
      const data=await read(ticket,'depth-update.exr')
      exrHeader(data,{width:ticket.grid[0],height:ticket.grid[1]})
      result.exr=data.toString('base64')
    }
    check(current() && tickets.has(taskID),issue)
    return Buffer.from(JSON.stringify(result))
  }
  return {handle,reset:()=>tickets.clear()}
}
module.exports={createEdit}
