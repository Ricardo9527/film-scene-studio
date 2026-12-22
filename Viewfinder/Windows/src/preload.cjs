'use strict'
const {contextBridge,ipcRenderer}=require('electron')

// Capture one physical activation in the isolated world. A synthetic click or
// an IPC payload supplied by the application page cannot manufacture this bit.
if (process.isMainFrame) {
  const call=async (channel,...args)=>{
    const reply=await ipcRenderer.invoke(channel,...args)
    if (!reply.ok) throw Error(reply.error)
    return reply.value
  }
  const host={request:(action,payload={})=>call('studio:request',action,payload)}
  if (location.pathname==='/Workspace.html') {
    let activation=-Infinity
    window.addEventListener('click',event=>{
      if (event.isTrusted && event.button===0) activation=performance.now()
    },true)
    window.addEventListener('blur',()=>{activation=-Infinity})
    ipcRenderer.on('studio:clear-activation',()=>{activation=-Infinity})
    host.workspace=args=>{
      const approval=args?.op==='approve'||args?.op==='approveSeedream'
      const activated=approval && performance.now()-activation<3000
      if (approval) activation=-Infinity
      return call('studio:workspace',args,activated)
    }
    host.options=ipcRenderer.sendSync('studio:options')
  }
  contextBridge.exposeInMainWorld('filmWindows',host)
}
