// Only replace host boundaries. Fail at build time if a V5 seam moves.
import {readFileSync} from 'node:fs'
export const hostPlugin={name:'filmscene-host',setup(build){
 build.onLoad({filter:/[\\/]work[\\/](app|core|projects)\.js$/},({path})=>{
  let src=readFileSync(path,'utf8')
  path=path.replaceAll('\\','/')
  function change(needle,value){
    if(!src.includes(needle))throw Error('Missing V5 hook: '+needle)
    src=src.replace(needle,()=>value)
  }
  if(path.endsWith('/core.js'))change('const pose=cams[4].pose,','const pose=cams[4]?.pose||{x:0,y:1.6,z:5,lens:32,yaw:0,pitch:0,roll:0,depth:5},')
  if(path.endsWith('/app.js')){
   src="import {installStudioMCP} from './studioMCP.js'\nimport {connect,download,rememberView,attachStudio} from '../host/bridge.js'\n"+src
   change('const makeScene=(light,name,blank=false)=>{\n const s=scene(light,frames)', 'const makeScene=(light,name,blank=false,inputs=frames)=>{\n const s=scene(light,inputs)')
   change('stage.configure(api)','attachStudio(api);stage.configure(api)')
   change('if(S!==opening)return','if(S!==opening)return;api.pipeline.resume()')
   change('   await loadSceneSplat()\n   redraw()', '   await loadSceneSplat()\n   if(document.hidden){finishMove();draw()}\n   redraw()')
   change("const starter={night:makeScene('night','夜景'),day:makeScene('day','日景')}","const starter=frames.length?{night:makeScene('night','夜景'),day:makeScene('day','日景')}:{night:makeScene('native','场景',true)}")
   change('Object.values(starter).forEach','if(frames.length)Object.values(starter).forEach')
   change('changes.finish();project.current=S.id;project=p;', 'changes.finish();rememberView(api);project.current=S.id;project=p;')
   change("if(mod&&key==='KeyS')return act(()=>files.save())","if(mod&&key==='KeyS')return act(()=>window.filmStudio&&e.shiftKey?undefined:window.filmWorkspace.save(e.shiftKey))")
   change('  initState();navApply()',`  const input=await connect(api,store)
  projects.clear();projects.set(input.id,input)
  project=input;scenes=project.scenes;S=scenes[project.current]
  initState();navApply();set(rig,target());if(studioWindow)installStudioMCP(api)`)
   change("$('#splash').textContent='载入失败", "document.documentElement.classList.remove('studio-launching');$('#splash').textContent='载入失败")
   change("  $('#splash').hidden=true;redraw()", "  redraw()")
   change("  if(demo==='#plan')",`  await loadSceneSplat()
  // A newly restored timeline can be visible before the WebGL backing store
  // has acquired its full layout. Complete the first frame before unmasking it.
  const nextPaint=()=>new Promise(done=>{
    if(document.hidden)return done()
    const flush=()=>{document.removeEventListener('visibilitychange',flush);done()}
    document.addEventListener('visibilitychange',flush)
    requestAnimationFrame(flush)
  })
  await nextPaint()
  // stage.light already scheduled the first cloud frame. Submit the next
  // one on a separate refresh, before the first gesture needs the surface.
  if(stage.gpu&&U.layer==='cloud'&&!document.hidden)redraw()
  else draw()
  await nextPaint()
  $('#splash').hidden=true
  window.filmWorkspace.ready()
  if(demo==='#plan')`)
   change(" const a=document.createElement('a'),url=URL.createObjectURL(blob)", " return download(blob,name+(n>1?'_'+n:'')+'.'+ext)")
   src=src.slice(0,src.indexOf(' a.href=url;a.download='))+src.slice(src.indexOf('\n}\nfunction navApply()'))
  }
  if(path.endsWith('/projects.js')){
   change("if(sig===fr[l])","if(fr&&sig===fr[l])")
   change("mark+'<strong>Film Scene</strong>'+api.chevron","mark")
   change(`'<span class="local" data-tip="本地交互原型 · 生成采用本地预演">'+icon('cloud-off',13)+'本地原型</span>'`,
     `(api.atlas?btn('pr:atlasSettings',api.configured?'Atlas':'配置 Atlas',api.configured?'Atlas Key 已配置 · 设置与测试连接':'设置 Atlas API Key','local'+(api.configured?' configured':'')):'<span class="local">本地预演</span>')`)
   change("pButton('projectOpen','打开原型工程…','folder-open','⌘O')","(api.atlas?pButton('nativeOpen','打开工程…','folder-open','⌘O'):'')+pButton('projectOpen','导入原型工程…','folder-open')")
   change("pButton('prefs','偏好设置…','settings-2','⌘,')","(api.atlas?pButton('atlasSettings','Atlas 设置…','settings-2','⌘,')+pButton('atlasHistory','Atlas 消耗记录','history'):'')+pButton('prefs','工作区偏好设置…','settings-2')")
   change("case 'projectOpen':", "case 'nativeOpen':return api.native('openProject')\n    case 'atlasSettings':return api.native('settings')\n    case 'atlasHistory':return api.native('history')\n    case 'projectOpen':")
   change("askName('projectNew'):choose('.fsdemo'", "askName('projectNew'):api.atlas?api.native('openProject'):choose('.fsdemo'")
   change("本地原型使用真实照片、深度、相机、白模与已有高斯结果。不会连接 Atlas，也不读写正式工程。付费生成只预演，预览结果会明确标注。另存为 .fsdemo 可保留本次编辑。","'+(studio?'开启自动备份后，每 10 分钟检查一次工程变化。在文件菜单中可打开备份文件夹。':'使用 ⌘S 保存工程。')+(api.atlas?'在顶栏打开 Atlas 设置与测试连接。单张拍摄立即提交。批量拍摄、视频和高斯重建的倒计时可在设置中调整。':'当前窗口仅本地预演。')+'")
   change("pButton('save','保存原型副本…','save','⌘S')","pButton('save','保存统一工作区','save','⌘S')+pButton('saveCopy','另存工程副本…','copy','⇧⌘S')+pButton('demoFile','导出原型副本…','download')")
   change("'保存原型副本'","'保存统一工作区'")
   change("case 'save':return save()", "case 'save':return window.filmWorkspace.save()\n    case 'saveCopy':return window.filmWorkspace.save(true)\n    case 'demoFile':return save()")
   change('function snapshot(){\n   const p=api.project', 'function snapshot(p=api.project){\n   const siblings=()=>Object.values(p.scenes),assets=()=>p.files.map(asset).filter(Boolean)')
   change("if(a.builtIn)return {id:a.id,scene:a.scene,identity:a.identity,builtIn:true,baseID:a.baseID||a.id,name:a.name}","")
   change('    return metadata','    return {...metadata,builtIn:false}')
   change('请选择由本原型保存的 .fsdemo 副本','无法读取工程归档')
   change('不支持的原型版本','不支持的工作区版本')
   change('缺少初始素材','此文件依赖竹林茶楼示例。可从帮助菜单打开竹林茶楼示例。')
   change('async function restoreFile(f){','async function restoreFile(f){await restore(await decode(f))}\n async function decode(f){')
   change('   await restore(m)','   return m')
   change('return {markOpened,init,dialogClosing:', 'return {markOpened,init,decode,snapshot,pack,dialogClosing:')
   change('原型使用独立的本地文件，不会改写 .filmscene。','新工程首次保存时选择新的 .filmscene 文件。')
   change('原型仅使用浏览器本地存储。目录、密钥与正式应用互相独立。自动备份只在页面打开且工程有变化时执行，建议另存原型文件。','自动备份在窗口内保留。请使用 ⌘S 把工作区存入工程。')
  }
  return {contents:src,loader:'js'}
 })
}}
