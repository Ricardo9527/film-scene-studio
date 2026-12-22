import {describeLook,setLook} from '@film/ChiselOriginal/assets/look-controls.mjs'
import {newProfile,initialLook,presets,flares} from './media-grade.js'
import {newLookSet} from './media-look.js'
import {setSnapshot} from './snapshot.js'
export {snapshotState} from "./snapshot.js"

const same=(a,b)=>JSON.stringify(a)===JSON.stringify(b)
const sectionKeys={
 grade:['temperature','tint','exposure','contrast','highlights','shadows','whites','blacks'],
 curves:['curves'],global:['globalHue','globalSaturation','globalVibrance','globalLightness'],
 selective:['selectiveBandCount','selectiveBandDividers','selectiveHueShift','selectiveSaturation','selectiveLightness']
}
const profileID=(p,i)=>p.id||'look-'+i
const group=(p,k)=>sectionKeys[k]?p.grade:k==='toneMap'?p.toneMap:p.effects[k]
const keys=k=>sectionKeys[k]||Object.keys(group(initialLook,k)).filter(f=>f!=='enabled'&&f!=='importedLuts')
function native(api){
 const list=api.S.maLook?.base||newLookSet(),p=list.items[list.idx],id=profileID(p,list.idx)
 const profiles=list.items.map((item,i)=>({name:item.name,id:profileID(item,i)}))
 const dirty={}
 for(const k of [...Object.keys(sectionKeys),'toneMap',...Object.keys(initialLook.effects)]){
   dirty[k]=keys(k).some(f=>!same(group(p,k)?.[f],group(initialLook,k)[f]))
 }
 const effects=structuredClone(p.effects),lut=effects.colorLut,cubes=api.media.sceneLuts()
 lut.importedLuts=Array.from(cubes,([url,{name,inputSpace}])=>({url,name,inputSpace}))
 if(cubes.has(lut.preset)){lut.customUrl=lut.preset;lut.preset='custom'}
 const lensFlarePreset=Object.keys(flares).find(k=>Object.entries(flares[k]).every(([f,v])=>same(effects.lensFlare[f],v)))||'custom'
 return {viewport:{look:{...p,id,profiles,rowLook:id,staff:false,dirty,effects,lutPresets:presets.map(([id])=>id),lensFlarePreset}}}
}
export function lookState(api){return describeLook(native(api))}

function edit(list,command,a,b,c){
 const p=list.items[list.idx],g=p.grade,divs=g.selectiveBandDividers
 switch(command){
 case 'look.set':{
   // setLook restricts the path and checks the value before we clone or write the scene.
   const target=a.slice(0,-1).reduce((o,key)=>o[key],p)
   target[a.at(-1)]=structuredClone(b)
   // Studio's inspector enables the edited slider's group. Presets keep their own on/off switch.
   if(a[0]==='grade'){
     const section=Object.keys(sectionKeys).find(k=>sectionKeys[k].includes(a[1]))
     if(section)g[{grade:'enabled',curves:'curveEnabled',global:'globalEnabled',selective:'selectiveEnabled'}[section]]=true
   }else if(a.at(-1)!=='enabled'&&a.at(-1)!=='preset')target.enabled=true
   if(a[1]==='lensFlare'&&a[2]!=='enabled')target.preset='custom'
   break
 }
 case 'look.visibility':p.visibility[a]=b;break
 case 'look.band':g[a][b]=c;g.selectiveEnabled=true;break
 case 'look.reset':
   for(const f of keys(a))group(p,a)[f]=structuredClone(group(initialLook,a)[f])
   break
 case 'look.moveDivider':divs[a]=b;break
 case 'look.addDivider':case 'look.removeDivider':{
   const add=command==='look.addDivider',i=add?divs.filter(n=>n<a).length:a
   if(add)divs.splice(i,0,a)
   else divs.splice(i,1)
   for(const k of ['selectiveHueShift','selectiveSaturation','selectiveLightness']){
     if(add)g[k].splice(i+1,0,g[k][i])
     else g[k].splice(i+1,1)
   }
   g.selectiveBandCount=divs.length+1;break
 }
 case 'look.lensFlarePreset':Object.assign(p.effects.lensFlare,structuredClone(flares[a]),{preset:a});break
 case 'look.lutPreset':case 'look.lutImported':p.effects.colorLut.preset=a;break
 case 'look.rename':p.name=a;break
 case 'look.select':list.idx=list.items.findIndex((item,i)=>profileID(item,i)===a);break
 case 'look.add':case 'look.duplicate':{
   const item=command==='look.add'?newProfile('风格'):structuredClone(p),base=item.name
   for(let i=2;list.items.some(v=>v.name===item.name);i++)item.name=base+' '+i
   item.id='look-'+crypto.randomUUID()
   list.items.push(item);list.idx=list.items.length-1;break
 }
 default:throw Error('未知调色操作 '+command)
 }
}
export async function lookControl(api,op){
 if(op.action==='snapshot'||op.action==='snapshotLayer')return setSnapshot(api,op)
 if(op.action!=='look')throw Error('未知操作')
 await setLook(op,native(api),(_,command,...args)=>{
   const list=structuredClone(api.S.maLook?.base||newLookSet())
   if(command==='look.lutSpace')api.media.setLutSpace(...args)
   else edit(list,command,...args)
   api.media.commit()
   api.remember('场景调色')
   api.S.maLook={specific:{},...api.S.maLook,base:list,viewport:true}
   return api.media.refreshSceneLook()
 })
}
