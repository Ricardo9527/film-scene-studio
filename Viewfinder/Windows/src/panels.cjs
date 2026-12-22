'use strict'
const {BrowserWindow,dialog,shell}=require('electron')
const {mkdir}=require('node:fs/promises')
const {protect,pageURL,webPreferences}=require('./pages.cjs')
const {testAtlas}=require('./cloud.cjs')

function panels({workspace,prefs,options,cloud,apply,offline,register,background}) {
  const open={}
  async function show(role,pane='general') {
    if (open[role]&&!open[role].isDestroyed()) {
      const existing=open[role]
      if (!background) {
        if (existing.isMinimized()) existing.restore()
        existing.show()
      }
      if (role==='settings') await existing.webContents.executeJavaScript('window.showStudioPane?.('+JSON.stringify(pane)+')')
      else await existing.webContents.executeJavaScript('window.refreshCredits?.()')
      return true
    }
    const settings=role==='settings'
    const panel=new BrowserWindow({
      parent:workspace,show:false,backgroundColor:'#1c1d1f',useContentSize:true,
      ...(settings ? {title:'设置',width:674,height:478,resizable:false,maximizable:false}
        : {title:'Atlas 消耗记录',width:960,height:720,minWidth:560,minHeight:425}),
      autoHideMenuBar:true,webPreferences:{...webPreferences(),...(background?{disableDialogs:true}:{})}
    })
    open[role]=panel
    panel.removeMenu()
    const cleanup=register(panel,role,protect(panel,role))
    panel.on('closed',()=>{ cleanup(); if(open[role]===panel) delete open[role] })
    try {
      await panel.loadURL(pageURL(role)+(settings?'?pane='+encodeURIComponent(pane):''))
      if (!background&&!panel.isDestroyed()) panel.show()
    } catch(e) {
      if (!panel.isDestroyed()) panel.destroy()
      throw e
    }
    return true
  }
  async function request(role,action,data) {
    if (background && ['billing','developers','billingDocs','revealDirectory'].includes(action)) return false
    if (role==='credits') {
      if (action==='credits') return {entries:await cloud.history(),warning:''}
      if (action==='billing') return shell.openExternal('https://atlas.worldlabs.ai/settings/usage/developer')
    }
    if (role!=='settings') throw Error('无法执行此系统命令')
    if (offline&&['saveAtlas','removeAtlas','removeSite','saveSite'].includes(action)) throw Error('当前为离线验证模式')
    switch(action) {
      case 'settings':return prefs.settings()
      case 'setOptions':
      case 'resetOptions':
        await prefs.change(action==='resetOptions'?null:data)
        await apply(options())
        return true
      case 'resetDirectory': await prefs.setDirectory(null); return true
      case 'chooseDirectory': {
        const result=await dialog.showOpenDialog(open.settings,{title:'选择工程目录',
          defaultPath:prefs.projectDirectory,properties:['openDirectory','createDirectory']})
        if (result.canceled) return false
        await prefs.setDirectory(result.filePaths[0]);return true
      }
      case 'revealDirectory': {
        await mkdir(prefs.projectDirectory,{recursive:true})
        const error=await shell.openPath(prefs.projectDirectory)
        if (error) throw Error(error)
        return true
      }
      case 'saveAtlas': await prefs.saveAtlas(data.key);return true
      case 'removeAtlas': await prefs.removeAtlas();return true
      case 'testAtlas':
        if (offline) throw Error('当前为离线验证模式')
        return testAtlas(data.key||await prefs.atlasKey())
      case 'saveSite':await prefs.saveSite(data.site,data.key);return true
      case 'removeSite':await prefs.removeSite(data.id);return true
      case 'developers':return shell.openExternal('https://atlas.worldlabs.ai/developers')
      case 'billingDocs':return shell.openExternal('https://docs.atlas.worldlabs.ai/billing')
      default:throw Error('未知的设置操作')
    }
  }
  return {show,request}
}
module.exports={panels}
