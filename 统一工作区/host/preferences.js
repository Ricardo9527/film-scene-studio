// Only application preferences travel through this channel. No credentials,
// file paths or document state are ever part of a web preference snapshot.
const fields=['autoSave','autoBackup','unit','reduce','previews','hoverFill','fillAmount',
 'hoverOutline','through','orbitOutline','invertMouse','invertTouch','retina',
 'curveDetail','pipRenderScale','alphaCutouts','batchCountdown','videoCountdown','splatCountdown']
export function configureStudio(api,prefs,initial=false){
 if(!window.filmStudio)return
 const previous={...api.U}
 for(const key of fields)if(Object.hasOwn(prefs,key))api.U[key]=prefs[key]
 document.documentElement.classList.toggle('reduceMotion',!!api.U.reduce)
 if(!api.U.previews)api.hideTip?.()
 if(!initial){
   if(api.applyViewportPreferences)api.applyViewportPreferences(previous)
   else if(previous.unit!==api.U.unit)api.render()
   else api.redraw()
 }
}
