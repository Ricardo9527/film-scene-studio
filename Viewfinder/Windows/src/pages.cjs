'use strict'
const path=require('node:path')
const fs=require('node:fs/promises')
const root='atlas-local://app/'
const names={workspace:'Workspace.html',settings:'settings.html',credits:'credits.html'}
const assets=new Set(['settings.html','settings.js','settings.css','panels.css','credits.html','credits.js','credits.css','usage.js'])
const ui=path.join(__dirname,'../ui')
const text=file=>fs.readFile(file,'utf8')

async function workspaceHTML(folder) {
  const [page,style,platform]=await Promise.all([
    text(path.join(folder,names.workspace)),text(path.join(ui,'platform.css')),text(path.join(ui,'platform.js'))
  ])
  // Equivalent to the document-start user script in UnifiedWindow.swift.
  // Only packaged platform code is injected. Keep preferences as data via the isolated preload.
  return page.replace('</head>',()=>'<style>'+style+'</style><script>window.filmStudio=true;window.studioLaunching=true;window.studioPreferences=window.filmWindows.options;\n'+
    platform.replace(/<\/script/gi,'<\\/script')+'\n</script></head>')
}
function installProtocol(protocol,folder) {
  protocol.handle('atlas-local',async request=>{
    const url=new URL(request.url), name=url.pathname.slice(1)
    if (request.method!=='GET'||url.host!=='app'||url.username||url.password||
        (name!==names.workspace&&!assets.has(name))) return new Response(null,{status:404})
    const headers={'Content-Type':({'html':'text/html','css':'text/css','js':'text/javascript'})[name.split('.').pop()]+'; charset=utf-8',
      'Cache-Control':'no-store','X-Content-Type-Options':'nosniff','Content-Security-Policy':"frame-ancestors 'none'; object-src 'none'; form-action 'none'"}
    const body=name===names.workspace ? await workspaceHTML(folder) : await text(path.join(ui,name))
    return new Response(body,{headers})
  })
}
function pageURL(role) {return root+names[role]}
function protect(window,role) {
  const contents=window.webContents
  contents.setWindowOpenHandler(()=>({action:'deny'}))
  contents.on('will-navigate',event=>event.preventDefault())
  contents.on('will-attach-webview',event=>event.preventDefault())
  contents.on('will-redirect',event=>event.preventDefault())
  contents.on('will-frame-navigate',event=>event.preventDefault())
  contents.on('before-input-event',(e,input)=>{
    if (input.code==='F5'||(input.control||input.meta)&&['KeyR','Equal','Minus'].includes(input.code)) e.preventDefault()
  })
  if (role==='workspace') contents.once('dom-ready',()=>{
    contents.setVisualZoomLevelLimits(1,1).catch(error=>{
      if (!contents.isDestroyed()) console.warn('无法锁定页面缩放',error.message)
    })
  })
  return event=>{
    if (window.isDestroyed()||contents.isDestroyed()||event.sender!==contents||!event.senderFrame||
        event.senderFrame!==contents.mainFrame||event.senderFrame.url.split('?')[0]!==pageURL(role)) return false
    return true
  }
}
const webPreferences=()=>({
  preload:path.join(__dirname,'preload.cjs'),sandbox:true,contextIsolation:true,
  nodeIntegration:false,webSecurity:true,webviewTag:false,navigateOnDragDrop:false
})
module.exports={pageURL,installProtocol,protect,webPreferences,workspaceHTML}
