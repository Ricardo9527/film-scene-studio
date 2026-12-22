import {engine,newProfile,presets,lutTable,previewLUT,copyPixels,initialLook,hasEffect,channels,sampleCurve,flares} from './media-grade.js'
import {viewportCanvas} from './snapshot.js'
import {clamp} from './core.js'
import {calibration,refFor} from './resources.js'
const category={
 color:['colorLut','grade','curves','global','selective','toneMap'],
 effects:['vignette','bloom','lensFlare','chromaticAberration','depthOfField','depthFog','pixelArt','crt','grain']
}
const titles={
 colorLut:'颜色 LUT',grade:'曝光与对比度',curves:'曲线',global:'全局颜色',selective:'可选颜色',toneMap:'色调映射',
 vignette:'暗角',bloom:'泛光',lensFlare:'镜头光晕',chromaticAberration:'色差',depthOfField:'景深',depthFog:'雾',pixelArt:'8 位',crt:'CRT',grain:'胶片颗粒'
}
const modeNames=[['LINEAR','无'],['ACES_FILMIC','ACES Filmic'],['AGX','AgX'],['NEUTRAL','中性'],['REINHARD','Reinhard'],['CINEON','Cineon']]
const flareNames=[['cleanModern','简洁现代'],['classicAnamorphic','经典变形宽银幕'],['scifiBlue','科幻'],['vintageWarm','复古暖调'],['starFilter','星芒滤镜'],['dreamHaze','梦幻']]
const primaryKeys=['temperature','tint','exposure','contrast','highlights','shadows','whites','blacks','enabled']
const specs={
 grade:[['色温','temperature',-1,1],['色调','tint',-1,1],['曝光','exposure',-5,5,.1],['对比度','contrast',0,2],['高光','highlights',-1,1],['阴影','shadows',-1,1],['白色','whites',-1,1],['黑色','blacks',-1,1]],
 global:[['色相','globalHue',-180,180,1],['饱和度','globalSaturation',-1,1],['自然饱和度','globalVibrance',-1,1],['明度','globalLightness',-1,1]],
 selective:[['色相','selectiveHueShift',-180,180,1],['饱和度','selectiveSaturation',-1,1],['明度','selectiveLightness',-1,1]],
 vignette:[['强度','amount',0,1],['半径','radius',0,1.5],['柔和度','softness',0,1.5]],
 bloom:[['阈值','threshold',0,1],['强度','intensity',0,2],['半径','radius',.5,8,.1]],
 lensFlare:[['强度','intensity',0,1],['阈值','threshold',0,1],['模糊','blur',0,1],['拖尾强度','streakStrength',0,3],['拖尾拉伸','streakStretch',1,4],['鬼影数量','ghostCount',2,8,1],['鬼影间距','ghostDispersal',0,1],['鬼影色散','ghostChromatic',0,1],['光晕半径','haloRadius',0,1],['光晕厚度','haloThickness',0,1],['星芒强度','starburstIntensity',0,1],['灰尘强度','dirtMaskIntensity',0,100,1],['灰尘模糊','dirtMaskBlur',0,1]],
 chromaticAberration:[['强度','amount',0,1]],
 depthOfField:[['焦点平滑','autofocusSmoothing',0,1],['对焦距离','focusDistance',0,100,.1],['对焦范围','focusRange',.1,50,.1],['最大模糊','maxBlur',.01,12],['叶片数量','bokehBlades',3,9,1],['高光增益','highlightGain',0,1],['猫眼','catEye',0,1],['旋涡','swirl',0,1]],
 depthFog:[['近','near',0,100,.1],['远','far',0,200,.1],['距离密度','density',0,1],['地面高度','heightGroundLevel',-50,50,.1],['厚度','heightThickness',.5,100,.5],['高度密度','heightDensity',0,1]],
 pixelArt:[['像素大小','pixelSize',1,32,1],['抖动','ditherStrength',0,1],['调色板强度','paletteIntensity',0,1]],
 crt:[['扫描线','scanLineCount',50,800,10],['暗度','scanLineIntensity',0,1],['滚动速度','scanLineSpeed',-.1,.1,.005],['拖影','blurOffset',0,.005,.0001],['辉光','bloomIntensity',.5,3,.05]],
 grain:[['强度','intensity',0,.5],['大小','size',1,8,.5],['速度','speed',0,5,.1]]
}
const flags={curves:'curveEnabled',global:'globalEnabled',selective:'selectiveEnabled'}
const enabledKey=g=>flags[g]||'enabled'
const bag=(p,g)=>flags[g]||g==='grade'?p.grade:g==='toneMap'?p.toneMap:p.effects[g]
const isEnabled=(p,g)=>bag(p,g)[enabledKey(g)]
const isDepth=g=>g==='depthOfField'||g==='depthFog'
const clone=v=>structuredClone(v)
function clearGroup(p,g){
 const init=bag(initialLook,g),dest=bag(p,g)
 if(!flags[g]&&g!=='grade')Object.assign(dest,clone(init))
 else{
   const keys=g==='grade'?primaryKeys:g==='curves'?['curveEnabled','curves']:Object.keys(init).filter(k=>k.startsWith(g))
   for(const k of keys)dest[k]=clone(init[k])
 }
}
export function hueFor(rgb){
 const [r,g,b]=rgb,hi=Math.max(r,g,b),lo=Math.min(r,g,b),d=hi-lo
 if(d<1)return null
 return ((hi===r?(g-b)/d:hi===g?(b-r)/d+2:(r-g)/d+4)*60+360)%360
}
export function insertPoint(pts,x,y=sampleCurve(pts,x)){
 if(x<=.005||x>=.995||pts.some(p=>Math.abs(p.x-x)<.005))return -1
 const i=pts.findIndex(p=>p.x>x)
 pts.splice(i,0,{x,y:clamp(y,0,1)});return i
}
export function newLookSet(){return {idx:0,items:[newProfile('原片')]}}
export default function createLook(api){
 const {h,btn,ib,icon,toastMsg,sel,row,tick,range,gap}=api
 const cubes=new Map(),render=engine(api,cubes),levels=new Map(),photos=new Map()
 let source=null,tab='color',scope='asset',band=0,channel='master',peak=0,picker=false,rename=false,pickedCurve=null,clipboard=null,dragging=null,renderId=0,focus=null,sampling=false,initDone=false,projectID,sceneID
 const hasTarget=(s,a)=>!!s&&!!a&&(s.cams?.some(c=>c.asset===a.id)||s.takes?.some(t=>t===a.id||t.asset===a.id||t.id===a.id))
 const targetOf=e=>e.target.closest?.('canvas[data-ma-target]')||e.target.closest?.('.viStack,.mvStage')?.querySelector('canvas[data-ma-target]')
 const folded=new Set(['colorLut','grade'])
 const host=()=>document.querySelector('#dlg .ma-look')||document.querySelector('.ma-look')
 const sceneOf=a=>api.scenes[a?.lookScene]||(hasTarget(api.S,a)?api.S:api.scenes[a?.scene]||api.S)
 function syncCubes(){
  if(projectID!==api.project?.id){projectID=api.project?.id;cubes.clear();levels.clear();photos.clear()}
  const input=api.project?.options?.maTables||{}
  for(const [key,value] of Object.entries(input))if(!cubes.has(key)&&/^custom-[a-z0-9-]+$/.test(key)&&value&&typeof value.cube==='string'){
    try{if(lutTable(key,value.cube))cubes.set(key,value)}catch{}
  }
 }
 function persistCubes(){
  if(!api.project)return
  api.project.options??={}
  api.project.options.maTables=Object.fromEntries(cubes.entries())
 }
 function storage(asset){
   const s=sceneOf(asset)
   if(!s.maLook)s.maLook={base:newLookSet(),specific:{}}
   return s.maLook
 }
 function setFor(asset,own=false){
   const s=storage(asset)
   if(own)return s.specific[asset.id]??=clone(s.base)
   return s.specific[asset.id]||s.base
 }
 const current=()=>scope==='scene'?storage(source).base:setFor(source)
 const profile=()=>current().items[current().idx]
 const effective=a=>{
  syncCubes()
  const data=sceneOf(a)?.maLook
  if(!data)return null
  const sets=scope==='scene'&&a?.id===source?.id&&host()?data.base:data.specific[a.id]||data.base
  return sets.items[sets.idx]
 }
 let transaction=null
 function commit(){
   const tx=transaction;transaction=null
   if(!tx||!api.rememberScene||tx.project!==api.project?.id)return
   const scene=api.scenes[tx.before.id]
   if(scene&&JSON.stringify(tx.before.maLook)!==JSON.stringify(scene.maLook))api.rememberScene(tx.label,tx.before)
 }
 function cancelScrub(){
   const tx=transaction;transaction=null
   if(!tx||tx.project!==api.project?.id)return false
   const scene=api.scenes[tx.before.id]
   if(!scene)return false
   if(tx.before.maLook===undefined)delete scene.maLook
   else scene.maLook=clone(tx.before.maLook)
   refresh(true)
   // Drawing an empty Look panel lazily obtains its default profile. A
   // cancelled gesture must not create a scene override in the document.
   if(tx.before.maLook===undefined)delete scene.maLook
   return true
 }
 function begin(hostKey,label){
   if(transaction?.hostKey===hostKey)return
   commit()
   if(api.rememberScene)transaction={hostKey,label,before:clone(sceneOf(source)),project:api.project?.id}
   else api.remember(label)
 }
 function remembered(what='调色'){
   commit()
   if(api.rememberScene)api.rememberScene(what,sceneOf(source))
   else if(sceneOf(source)===api.S)api.remember(what)
 }
 function editable(action,continuous=false){
   if(!continuous)remembered(action)
   const obj=scope==='scene'?storage(source).base:setFor(source,true)
   return obj.items[obj.idx]
 }
 let lastVideoDepth=null
 function frameFor(asset,time){
   if(asset?.kind==='video'){
     if(!asset.returnDepth||!asset.snapshot||!asset.poses?.length||typeof api.capture!=='function')return null
     const index=Number.isFinite(time)?clamp(Math.round(time*asset.fps),0,asset.poses.length-1):
        lastVideoDepth?.asset===asset?lastVideoDepth.index:0
     if(lastVideoDepth?.asset===asset&&lastVideoDepth.index===index)return lastVideoDepth.frame
     const p=asset.poses[index]
     const z=asset.atlasFrames?api.player.frame(asset,index,'depth'):api.capture(p,{layer:asset.layer,pass:'depth',refs:api.active(asset.snapshot),scene:asset.snapshot,width:asset.width,height:asset.height})
     const d=z?.depth
     const frame=d?.some(v=>v>0&&Number.isFinite(v))?{d,pose:p,K:calibration(p,asset.width,asset.height).intrinsics}:null
     lastVideoDepth={asset,index,frame}
     return frame
   }
   if(asset?.kind!=='photo')return null
   const scene=sceneOf(asset),cam=asset.placedCamera||scene.cams?.find(c=>c.asset===asset.id&&c.id===asset.camID)
   if(cam&&(asset.placedCamera||scene===api.S)){
     const f=api.frameFor?.(cam);if(f?.d)return f
   }
   if(asset?.frame?.d&&asset.frame.K)return {...asset.frame,pose:asset.pose||asset.frame.pose}
   if(asset?.d&&asset.K)return asset
   if(asset?.exr&&asset?.pose){try{return refFor(asset)}catch{}}
   const match=api.byId?.(asset?.camID)
   if(match?.d&&asset?.exr&&asset.exr===match.exr)return {...match,pose:asset.pose??match.pose}
   return null
 }
 function snapshotColor(src,asset,time=0){
   if(!asset?.id)return copyPixels(src)
   const p=effective(asset)
   if(!p)return copyPixels(src)
   const needsDepth=p.visibility.effects&&(p.effects.depthFog.enabled||p.effects.depthOfField.enabled)
   return render.paint(src,p,needsDepth?frameFor(asset,time):null,time,source?.id===asset.id?focus:null)
 }
 const refresh=(rebuild=false)=>{
   if(rebuild)panelRefresh()
   if(renderId)return
   renderId=requestAnimationFrame(()=>{renderId=0;api.refreshLook()})
 }
 function panelRefresh(){
   const root=host();if(!root||!source)return
   const prior=root.parentElement,scroll=prior?.scrollTop||0,own=root.scrollTop
   root.innerHTML=html()
   if(prior)prior.scrollTop=scroll
   root.scrollTop=own;loadThumbs()
 }
 async function loadThumbs(){
   if(!picker||!source||!host())return
   const key=source.id,asset=source
   try{
    let input=photos.get(key)
    if(!input){
     const im=await api.image(asset)
     if(!im)return
     const w=168,h=Math.max(1,Math.round(w*im.naturalHeight/im.naturalWidth))
     input=copyPixels(im,w,h);photos.clear();photos.set(key,input)
    }
    if(key!==source?.id||!picker)return
    for(const el of host()?.querySelectorAll('[data-ma-lut]')||[]){
     const id=el.dataset.maLut,custom=cubes.get(id)
     const k=key+'|'+id+'|'+(custom?.inputSpace||'')
     if(!levels.has(k)){
       const table=lutTable(id,custom?.cube)
       if(!table)continue
       const thumb=previewLUT(input,table,custom?.inputSpace)
       levels.set(k,thumb.toDataURL('image/jpeg',.9))
     }
     el.src=levels.get(k)
    }
   }catch{const n=host()?.querySelector('[data-ma-lut-note]');if(n)n.textContent='当前素材暂无静帧缩略图'}
 }
 function sliders(p,g,from=0,to=Infinity,off=false){
   const obj=bag(p,g)
   return specs[g].slice(from,to).map(([label,key,min,max,step=.01])=>{
    const v=g==='selective'?obj[key][band]:obj[key]
    return slider(g,label,key,v,min,max,step,off)
   }).join('')
 }
 function slider(g,title,key,v,min,max,step,disabled=false){
   const nm='ma:'+g+':'+key
   return '<label class="ma-slider '+(disabled?'ma-dim':'')+'"><span>'+title+'</span>'+range(nm,v,min,max,step,title).replace('<input','<input '+(disabled?'disabled':'')+' ')+
   '<input class="ma-val" aria-label="'+title+'数值" data-input="'+nm+'" type="number" min="'+min+'" max="'+max+'" step="'+step+'" value="'+h(v)+'" '+(disabled?'disabled':'')+'></label>'
 }
 const flip=(p,g,id,name)=>tick('ma:toggle:'+g+':'+id,name,bag(p,g)[id])
 const choose=(p,g,id,title,options,off=false)=>row(title,sel('ma:'+g+':'+id,title,options,bag(p,g)[id]).replace('<select','<select '+(off?'disabled':'')+' '))
 const swatch=(p,g,id,title)=>row(title,'<input type="color" aria-label="'+title+'" data-input="ma:'+g+':'+id+'" value="'+h(bag(p,g)[id])+'">')
 const pts=(g,name)=>g==='curves'?profile().grade.curves[name]:bag(profile(),g)[name]
 function curveBody(g,name){
   const ps=pts(g,name)
   const point=v=>100*(1-v)
   return '<svg aria-label="曲线控制点" viewBox="0 0 200 100" preserveAspectRatio="none"><path d="M0 100L200 0" stroke="#ffffff24"/><polyline points="'+ps.map(p=>[p.x*200,point(p.y)].join(',')).join(' ')+'" stroke="currentColor" fill="none" vector-effect="non-scaling-stroke" stroke-width="1.35"/>'+ps.map((p,i)=>'<circle data-p="'+i+'" r="2.6" cx="'+p.x*200+'" cy="'+point(p.y)+'" fill="'+(pickedCurve===name&&i===peak?'var(--warm)':'#eceff4')+'" stroke="#303237" stroke-width=".6"/>').join('')+'</svg>'
 }
 function curve(g,name,title){
   const a=pts(g,name)
   return '<div class="ma-curvebar"><span>'+title+'</span>'+gap+
     ib('ma:curveAdd:'+g+':'+name,'plus','添加点','',13)+ib('ma:curveDel:'+g+':'+name,'minus','删除选中点','',13,pickedCurve===name&&peak>0&&peak<a.length-1?'':'disabled')+
     ib('ma:curveCopy:'+g+':'+name,'copy','复制曲线','',13)+ib('ma:curvePaste:'+g+':'+name,'clipboard','粘贴曲线','',13,clipboard?'':'disabled')+ib('ma:curveReset:'+g+':'+name,'rotate-ccw','重置曲线','',13)+
     '</div><div tabindex="0" role="group" aria-label="'+title+'，拖动控制点调整" class="ma-curve ma-'+name+'" data-ma-curve="'+g+':'+name+'">'+curveBody(g,name)+'</div>'
 }
 function lutList(p){
   let a=p.effects.colorLut,chosen=a.preset,cube=cubes.get(chosen)
   const text=cube?.name||presets.find(v=>v[0]===chosen)?.[1]||'选择查找表'
   let body=btn('ma:pickLut',icon('grid-2x2',14)+'<span class="trim">'+h(text)+'</span>'+gap+icon(picker?'chevron-up':'chevron-down',13),'','ma-field')
   if(picker){
    body+='<div class="ma-lutdrop" data-ma-drop="lut">'+btn('ma:importLut',icon('plus',14)+'导入 .cube','','sub')+'<span data-ma-lut-note>或拖放到这里</span><input type="file" accept=".cube" id="ma-lutfile" hidden></div>'
    if(cubes.size)body+='<div class="ma-caption">已导入</div>'+Array.from(cubes,([id,c])=>'<div class="ma-lut-item" data-ma-custom="'+id+'">'+btn('ma:lut:'+id,'<span class="trim">'+h(c.name)+'</span>'+(id===chosen?icon('check',13):''),'','full')+ib('ma:lutMenu:'+id,'ellipsis','管理查找表','',14)+'</div>').join('')
    body+='<div class="ma-lut-grid">'+presets.map(([id,name])=>btn('ma:lut:'+id,'<img alt="" data-ma-lut="'+id+'"><span>'+name+'</span>',name,id===chosen?'picked':'')).join('')+'</div>'
   }
   body+=slider('colorLut','强度','intensity',a.intensity,0,1,.01)
   if(cube)body+=row('输入色彩空间',sel('ma:lut:space','输入色彩空间',[['rec709','Rec.709'],['logc','LogC'],['slog3','S-Log3']],cube.inputSpace))
   return body
 }
 function selective(p){
   const v=p.grade.selectiveBandDividers,m=[0,...v,360]
   band=clamp(band,0,v.length)
   return '<div class="ma-curvebar"><span>色相带 '+(band+1)+'</span>'+gap+ib('ma:bandAdd','plus','添加分隔','',13,m.length>=9?'disabled':'')+
    ib('ma:bandRemove','minus','删除相邻分隔','',13,v.length<=1?'disabled':'')+
    ib('ma:pickBand','pipette','从画面吸取色相',sampling?'on':'',14)+'</div>'+
    '<div class="ma-hue" aria-label="色相带">'+m.slice(0,-1).map((x,i)=>btn('ma:band:'+i,'','色相带 '+(i+1),i===band?'selected':'','style="left:'+x/3.6+'%;width:'+(m[i+1]-x)/3.6+'%"')).join('')+
     v.map((x,i)=>'<i tabindex="0" role="slider" aria-label="色相带分隔 '+(i+1)+'" aria-valuenow="'+x+'" data-ma-divider="'+i+'" style="left:'+x/3.6+'%"></i>').join('')+'</div>'+sliders(p,'selective')
 }
 function content(p,g){
  const x=bag(p,g),s=(i,j,disabled)=>sliders(p,g,i,j,disabled),t=(k,n)=>flip(p,g,k,n),q=(k,l,opts,off)=>choose(p,g,k,l,opts,off)
  if(g==='colorLut')return lutList(p)
  if(g==='curves')return '<div class="ma-tabs small">'+channels.map(k=>btn('ma:channel:'+k,k==='master'?'RGB':k.toUpperCase(),'',channel===k?'on':'')).join('')+'</div>'+curve(g,channel,'通道曲线')
  if(g==='selective')return selective(p)
  if(g==='toneMap')return q('mode','算子',modeNames)
  if(g==='lensFlare')return q('preset','风格',x.preset==='custom'?[...flareNames,['custom','自定义']]:flareNames)+s(0,3)+swatch(p,g,'tint','色调')+s(3,10)+t('starburstEnabled','星芒')+s(10,11,!x.starburstEnabled)+t('dirtMaskEnabled','镜头灰尘')+q('dirtMaskTexture','灰尘纹理',[['default','默认'],['dust','灰尘'],['grime','污垢'],['scratches','划痕']],!x.dirtMaskEnabled)+s(11,13,!x.dirtMaskEnabled)
  if(g==='chromaticAberration')return s()+curve(g,'edgeCurve','衰减')
  if(g==='depthOfField')return t('autofocusCursor','跟随光标对焦')+s(0,1,!x.autofocusCursor)+s(1,2,x.autofocusCursor)+s(2,4)+q('bokehShape','焦外形状',[['blades','光圈叶片'],['disc','圆盘'],['gaussian','高斯']])+s(4,5,x.bokehShape!=='blades')+s(5)+curve(g,'focusCurve','对焦衰减')
  if(g==='depthFog')return swatch(p,g,'color','雾色')+t('distanceEnabled','距离雾')+s(0,3,!x.distanceEnabled)+curve(g,'densityCurve','距离衰减')+t('heightEnabled','高度雾')+s(3,6,!x.heightEnabled)+curve(g,'heightFalloffCurve','高度衰减')
  if(g==='pixelArt')return s(0,1)+q('colorDepth','每通道颜色数',[2,4,8,16,32,64,128,256].map(v=>[v,v]))+s(1,2)+q('palettePreset','调色板',[['none','无'],['c64','Commodore 64'],['gameboy','Game Boy'],['nes','NES'],['pico8','PICO-8'],['cga','CGA']])+s(2,3,x.palettePreset==='none')
  return s()
 }
 function html(){
   const p=profile(),list=current(),on=p.visibility[tab]
   return '<div class="ma-look-top"><div class="ma-title"><span class="ma-caption trim">'+h(sceneOf(source).name||'场景')+' · '+h(source.camID||'当前版本')+'</span>'+gap+btn('ma:sceneApply','套用到整场','','sub')+'</div><div class="ma-tabs">'+btn('ma:scope:asset','此版本','',scope==='asset'?'on':'')+btn('ma:scope:scene','整场','',scope==='scene'?'on':'')+'</div><div class="ma-profile">'+
    (rename?'<input id="ma-name" aria-label="风格名称" maxlength="60" value="'+h(p.name)+'">'+ib('ma:renameDone','check','完成命名'):
    sel('ma:profile:idx','当前风格',list.items.map((x,i)=>[i,x.name]),list.idx)+ib('ma:profiles','ellipsis','管理风格'))+'</div><div class="ma-tabs">'+
    btn('ma:tab:color','颜色','',tab==='color'?'on':'')+btn('ma:tab:effects','效果','',tab==='effects'?'on':'')+
    ib('ma:bypass',on?'eye':'eye-off',on?'隐藏当前组':'显示当前组','',15)+'</div></div>'+
    (!on?'<div class="ma-caption">这一组已隐藏，参数保留。</div>':'')+
    category[tab].map(g=>{
     const open=folded.has(g),active=isEnabled(p,g)
     return '<section class="ma-block '+(active?'enabled':'')+'" data-ma-group="'+g+'"><div class="ma-fold">'+btn('ma:open:'+g,icon(open?'chevron-down':'chevron-right',13)+titles[g],'','full','aria-expanded="'+open+'"')+ib('ma:reset:'+g,'rotate-ccw','重置'+titles[g],'',12)+tick('ma:toggle:'+g+':'+enabledKey(g),'',active,'启用'+titles[g])+'</div>'+
     (open?'<div class="ma-inner">'+(isDepth(g)&&!frameFor(source)?'<p class="note">当前画面没有可用的米制深度，跳过此效果。</p>':'')+content(p,g)+'</div>':'')+'</section>'
    }).join('')
 }
 function panel(asset){
   if(!asset?.id)return ''
   commit();syncCubes()
   if(asset.id!==source?.id||asset.placedCamera?.identity!==source?.placedCamera?.identity||sceneID!==sceneOf(asset).id){scope='asset';focus=null;sampling=false;rename=false;picker=false;peak=0;levels.clear()}
   source=asset;sceneID=sceneOf(asset).id
   requestAnimationFrame(loadThumbs)
   return '<div class="ma-look">'+html()+'</div>'
 }

 function sceneLuts(){syncCubes();return cubes}
 function setLutSpace(key,inputSpace){
   sceneLuts().get(key).inputSpace=inputSpace
   persistCubes()
 }
 async function refreshSceneLook(){
   const {items,idx}=api.S.maLook.base
   await render.load(items[idx])
   panelRefresh();api.refreshLook();api.redraw()
 }
 function drawViewportLook(stage,pose){
   const data=api.S.maLook
   if(!data?.viewport&&!api.U.snapshotPrefs&&!stage.lookCanvas)return
   const src=stage.canvas.hidden?stage.plan:stage.canvas
   const p=data?.viewport&&data.base.items[data.base.idx]
   let graded=null
   if(p&&api.U.layer!=='plan'&&hasEffect(p,sceneLuts())){
     let depth=null
     if(p.visibility.effects&&(p.effects.depthOfField.enabled||p.effects.depthFog.enabled)&&stage.viewCamera.isPerspectiveCamera){
       const {width,height}=src,camera=stage.viewCamera
       const z=stage.capture(pose,{camera,width,height,pass:'depth',refs:stage.active})
       if(z?.depth)depth={pose,d:z.depth,K:{width,height,fy:camera.projectionMatrix.elements[5]*height/2}}
     }
     graded=render.paint(src,p,depth,performance.now()/1000)
   }
   viewportCanvas(stage,src,graded,pose)
 }
 function importLut(file,strict=false){
   syncCubes()
   if(!file||!/[.]cube$/i.test(file.name))return toastMsg('请选择 .cube 查找表')
   return file.text().then(cube=>{
     const key='custom-'+crypto.randomUUID(),lut=lutTable(key,cube)
     if(!lut?.size||lut.rgb.length!==3*lut.size**3||!lut.rgb.every(Number.isFinite)||lut.domain.max.some((v,i)=>v<=lut.domain.min[i]))throw Error()
     cubes.set(key,{cube,name:file.name.replace(/[.]cube$/i,''),inputSpace:'rec709'});persistCubes()
     if(strict){
       api.remember('导入场景 LUT')
       const data=api.S.maLook??={base:newLookSet(),specific:{}}
       data.viewport=true
       const p=data.base.items[data.base.idx]
       p.effects.colorLut.preset=key;p.effects.colorLut.enabled=true;p.visibility.color=true
       return refreshSceneLook()
     }
     if(host())handle('ma:lut:'+key)
   }).catch(e=>{if(strict)throw Error('无效的 LUT');toastMsg('未能读取该 LUT，请核对 .cube 文件内容和尺寸')})
 }
 function curveOp(action,g,name){
   if(action==='curveCopy'){clipboard=clone(pts(g,name));toastMsg('已复制曲线');panelRefresh();return}
   const p=editable('编辑曲线'),obj=bag(p,g),target=g==='curves'?obj.curves:obj,ps=target[name]
   if(action==='curveAdd'){
    let i=0
    for(let j=0;j<ps.length-1;j++)if(ps[j+1].x-ps[j].x>ps[i+1].x-ps[i].x)i=j
    peak=insertPoint(ps,(ps[i].x+ps[i+1].x)/2)
   }else if(action==='curveDel'){
    if(pickedCurve!==name||peak<1||peak>=ps.length-1)return
    ps.splice(peak,1);peak=0
   }else if(action==='curvePaste'&&clipboard)target[name]=clone(clipboard)
   else if(action==='curveReset'){target[name]=[{x:0,y:0},{x:1,y:1}];peak=0}
   pickedCurve=name;obj[enabledKey(g)]=true;refresh(true)
 }
 function namePrompt(){
   rename=true;panelRefresh()
   const i=host()?.querySelector('#ma-name');i?.focus();i?.select()
 }
 const menuOpt=(a,name,disabled=false)=>btn('ma:'+a,name,'','option',disabled?'disabled':'')
 function handle(code,b){
   const [,a,k,id]=code.split(':')
   if(!source)return
   const root=host()
   if(a==='profiles'){
    api.popup('ma-looks',b,menuOpt('newProfile','新建风格')+menuOpt('duplicate','复制')+menuOpt('rename','重命名')+'<hr>'+menuOpt('removeProfile','删除',current().items.length<=1))
    return
   }
   if(a==='lutMenu'){
    api.popup('ma-custom',b,menuOpt('lutName:'+k,'重命名')+menuOpt('lutDel:'+k,'删除'))
    return
   }
   api.hidePop()
   if(a==='tab'){tab=k;sampling=false;panelRefresh();return}
   if(a==='scope'){scope=k;sampling=false;rename=false;refresh(true);return}
   if(a==='sceneApply'){
    const bar=root.querySelector('.ma-title')
    bar.innerHTML='<b>覆盖整场微调？</b>'+gap+btn('ma:never','取消')+btn('ma:applyAll','套用','','sub')
    return
   }
   if(a==='applyAll'){
    remembered('调色套用到整场')
    const all=storage(source),chosen=clone(current())
    all.base=chosen;all.specific={};scope='scene';refresh(true);toastMsg('整场已统一调色');return
   }
   if(a==='never'){panelRefresh();return}
   if(a==='newProfile'||a==='duplicate'){
    editable('新建风格');const list=current(),p=a==='newProfile'?newProfile('新风格'):clone(profile())
    if(a==='duplicate'){p.name+=' 副本';delete p.id}
    list.items.push(p);list.idx=list.items.length-1;namePrompt();refresh();return
   }
   if(a==='rename'){namePrompt();return}
   if(a==='renameDone'){
    const n=root.querySelector('#ma-name').value.trim()
    if(!n)return toastMsg('请输入风格名称')
    editable('重命名风格').name=n;rename=false;panelRefresh();return
   }
   if(a==='removeProfile'&&current().items.length>1){
    editable('删除风格');const list=current();list.items.splice(list.idx,1);list.idx=Math.max(0,list.idx-1);refresh(true);return
   }
   if(a==='bypass'){const p=editable('调色旁路');p.visibility[tab]=!p.visibility[tab];refresh(true);return}
   if(a==='open'){if(!folded.delete(k))folded.add(k);panelRefresh();return}
   if(a==='toggle'){
    const p=editable(titles[k]),o=bag(p,k)
    o[id]=!o[id]
    if(id!==enabledKey(k))o[enabledKey(k)]=true
    if(o[id])folded.add(k)
    if(k==='colorLut'&&id==='enabled'&&o.enabled&&o.preset==='none')picker=true
    refresh(true);return
   }
   if(a==='reset'){
    if(!b?.classList.contains('ask')){
     b?.classList.add('ask');if(b)b.innerHTML=icon('check',13)
     setTimeout(()=>{if(b?.isConnected){b.classList.remove('ask');b.innerHTML=icon('rotate-ccw',12)}},2400)
     toastMsg('再点一次重置「'+titles[k]+'」');return
    }
    clearGroup(editable('重置'+titles[k]),k);refresh(true);return
   }
   if(a==='pickLut'){picker=!picker;panelRefresh();return}
   if(a==='importLut'){document.querySelector('#ma-lutfile')?.click();return}
   if(a==='lut'){
     if(!cubes.has(k)&&!presets.some(([n])=>n===k))return
     const p=editable('套用 LUT')
     p.effects.colorLut.preset=k;p.effects.colorLut.enabled=true
     p.visibility.color=true;picker=false;refresh(true);return
   }
   if(a==='lutName'){
    const item=cubes.get(k);if(!item)return
    const row=[...root.querySelectorAll('[data-ma-custom]')].find(el=>el.dataset.maCustom===k)
    row.innerHTML='<input class="ma-lut-rename" aria-label="查找表名称" value="'+h(item.name)+'" maxlength="60">'+ib('ma:lutNameSave:'+k,'check','完成命名')
    row.querySelector('input').select();return
   }
   if(a==='lutNameSave'){
    const input=root.querySelector('.ma-lut-rename')
    if(!input?.value.trim())return toastMsg('名称不能为空')
    cubes.get(k).name=input.value.trim();persistCubes();panelRefresh();return
   }
   if(a==='lutDel'){
    const used=Object.values(api.scenes).some(s=>s.maLook&&[s.maLook.base,...Object.values(s.maLook.specific)].some(v=>v.items.some(it=>it.effects.colorLut.preset===k)))
    if(used)return toastMsg('该 LUT 正在使用中，请先重置对应分组')
    cubes.delete(k);persistCubes();panelRefresh();return
   }
   if(a==='channel'){channel=k;peak=0;pickedCurve=null;panelRefresh();return}
   if(a.startsWith('curve')){curveOp(a,k,id);return}
   if(a==='band'){band=Number(k);panelRefresh();return}
   if(a==='bandAdd'||a==='bandRemove'){
    const p=editable('调整色相带'),obj=p.grade,divs=obj.selectiveBandDividers
    const bounds=[0,...divs,360],fields=['selectiveHueShift','selectiveSaturation','selectiveLightness']
    if(a==='bandAdd'){
      if(divs.length>=7)return
      let i=band
      if(bounds[i+1]-bounds[i]<20){for(let j=0;j<divs.length+1;j++)if(bounds[j+1]-bounds[j]>bounds[i+1]-bounds[i])i=j}
      divs.splice(i,0,Math.round((bounds[i]+bounds[i+1])/2))
      for(const f of fields)obj[f].splice(i,0,obj[f][i])
      band=i
    }else{
      if(divs.length<=1)return
      const i=clamp(Number.isInteger(+k)?+k:band,0,divs.length-1);divs.splice(i,1)
      for(const f of fields)obj[f].splice(i+1,1)
      band=Math.min(band,divs.length)
    }
    obj.selectiveBandCount=divs.length+1;obj.selectiveEnabled=true;refresh(true);return
   }
   if(a==='pickBand'){sampling=!sampling;panelRefresh();if(sampling)toastMsg('点击画面选取色相，Esc 取消');return}
 }
 function input(el,e){
   const [,g,k]=(el.dataset.input||el.dataset.range||'').split(':')
   if(!source||!g)return
   if(el.tagName==='SELECT'&&e.type!=='change')return
   if(el.type==='number'&&e.type!=='change')return
   if(g==='profile'){
    editable('切换风格');current().idx=Number(el.value);refresh(true);return
   }
   if(g==='lut'){
    const item=cubes.get(profile().effects.colorLut.preset)
    if(item){item.inputSpace=el.value;persistCubes()}
    refresh(true);return
   }
   if(!titles[g])return
   const value=el.type==='number'||el.type==='range'?clamp(+el.value,+el.min,+el.max):k==='colorDepth'?Number(el.value):el.value
   if(typeof value==='number'&&!Number.isFinite(value))return
   begin(el,titles[g])
   const p=editable(titles[g],true),o=bag(p,g)
   if(g==='selective')o[k][band]=value
   else o[k]=value
   if(k==='preset'&&g==='lensFlare')Object.assign(o,clone(flares[value]))
   else if(g==='lensFlare')o.preset='custom'
   o[enabledKey(g)]=true
   const section=el.closest('.ma-block')
   if(section){
    section.classList.add('enabled');section.querySelector('.ma-fold .toggle')?.setAttribute('aria-checked','true')
    const pair=el.closest('.ma-slider')
    if(pair)for(const other of pair.querySelectorAll('input'))if(other!==el||e.type==='change')other.value=String(value)
   }
   if(e.type==='change'||el.tagName==='SELECT')commit()
   refresh(el.tagName==='SELECT'||g==='lensFlare'&&e.type==='change')
 }
 function onDrag(e){
  if(!dragging||e.pointerId!==dragging.pid)return
  const {el,g,name,index,type}=dragging
  const r=el.getBoundingClientRect(),x=clamp((e.clientX-r.left)/r.width,0,1),y=clamp(1-(e.clientY-r.top)/r.height,0,1)
  if(type==='curve'){
    const a=pts(g,name),p=a[index];if(!p)return
    p.y=y;if(index&&index<a.length-1)p.x=clamp(x,a[index-1].x+.005,a[index+1].x-.005)
    el.innerHTML=curveBody(g,name)
  }else{
    const q=profile().grade.selectiveBandDividers
    q[index]=clamp(Math.round(x*360),(q[index-1]??0)+10,(q[index+1]??360)-10)
    const d=el.querySelectorAll('i')[index];d.style.left=q[index]/3.6+'%';d.setAttribute('aria-valuenow',q[index])
    const rows=el.querySelectorAll('button'),m=[0,...q,360]
    for(let n of [index,index+1]){rows[n].style.left=m[n]/3.6+'%';rows[n].style.width=(m[n+1]-m[n])/3.6+'%'}
  }
  refresh()
 }
 function onDown(e){
   if(!source||!host()||e.button!==0)return
   let c=e.target.closest('[data-ma-curve]'),d=e.target.closest('[data-ma-divider]')
   if(c){
    const [g,name]=c.dataset.maCurve.split(':')
    begin(c,'调整曲线');const p=editable('调整曲线',true),arr=pts(g,name),r=c.getBoundingClientRect()
    const x=clamp((e.clientX-r.left)/r.width,0,1),y=clamp(1-(e.clientY-r.top)/r.height,0,1)
    peak=arr.findIndex(t=>Math.hypot((t.x-x)*r.width,(t.y-y)*r.height)<9)
    if(peak<0)peak=insertPoint(arr,x,y)
    if(peak<0)return
    pickedCurve=name;bag(p,g)[enabledKey(g)]=true
    c.setPointerCapture(e.pointerId);dragging={el:c,pid:e.pointerId,index:peak,type:'curve',g,name};onDrag(e);e.preventDefault()
   }else if(d){
    begin(d,'移动色带分隔');const p=editable('移动色带分隔',true);p.grade.selectiveEnabled=true
    let bar=d.closest('.ma-hue');bar.setPointerCapture(e.pointerId)
    dragging={el:bar,pid:e.pointerId,type:'hue',index:+d.dataset.maDivider};onDrag(e);e.preventDefault()
   }else if(sampling&&targetOf(e)){
    const v=targetOf(e)
    if(v.dataset.maTarget!==String(source.id))return
    const [x,y]=relative(e,v)
    try{
     const pixel=v.getContext('2d')?.getImageData(Math.floor(x*v.width),Math.floor(y*v.height),1,1).data
     const hue=hueFor(pixel)
     if(hue==null){toastMsg('这里接近灰色，请另选一点');return}
     band=profile().grade.selectiveBandDividers.filter(b=>hue>=b).length;sampling=false
     panelRefresh()
    }catch{toastMsg('无法读取这个位置')}
    e.preventDefault();e.stopImmediatePropagation()
   }
 }
 function relative(e,el){const r=el.getBoundingClientRect();return [clamp((e.clientX-r.left)/r.width,0,.999999),clamp((e.clientY-r.top)/r.height,0,.999999)]}
 function context(e){
  const target=e.target,cl=target.closest('[data-ma-custom]'),cv=target.closest('[data-ma-curve]'),hue=target.closest('.ma-hue')
  if(!host()||!(cl||cv||hue))return false
  e.preventDefault()
  const b={x:e.clientX,y:e.clientY}
  if(cl)handle('ma:lutMenu:'+cl.dataset.maCustom,b)
  else if(cv){
    const [g,name]=cv.dataset.maCurve.split(':'),s=':'+g+':'+name
    api.popup('ma-curve',b,menuOpt('curveAdd'+s,'添加点')+menuOpt('curveDel'+s,'删除点',pickedCurve!==name||peak<=0||peak>=pts(g,name).length-1)+menuOpt('curveCopy'+s,'复制曲线')+menuOpt('curvePaste'+s,'粘贴曲线',!clipboard)+menuOpt('curveReset'+s,'重置曲线'))
  }else{
    const divs=profile().grade.selectiveBandDividers
    const index=target.dataset.maDivider
    band=divs.filter(v=>v<relative(e,hue)[0]*360).length
    api.popup('ma-band',b,index!=null?menuOpt('bandRemove:'+index,'删除分隔',divs.length<=1):menuOpt('bandAdd','在此处添加分隔',divs.length>=7))
  }
  return true
 }
 function key(e){
   if(!host()||e.isComposing)return false
   if(e.key==='Escape'&&(sampling||rename||picker)){
     sampling=false;rename=false;picker=false;panelRefresh();return true
   }
   if(e.key==='Enter'&&e.target.id==='ma-name'){handle('ma:renameDone');return true}
   if(e.key==='Enter'&&e.target.closest('.ma-lut-rename')){handle('ma:lutNameSave:'+e.target.closest('[data-ma-custom]').dataset.maCustom);return true}
   return false
 }
 function init(){
   if(initDone)return
   initDone=true
   document.addEventListener('focusout',e=>{if(e.target===transaction?.hostKey)commit()})
   document.addEventListener('change',e=>{if(e.target.id==='ma-lutfile')importLut(e.target.files[0])})
   document.addEventListener('pointerdown',onDown,true)
   document.addEventListener('pointermove',e=>{
     if(dragging){onDrag(e);return}
     const v=targetOf(e)
     if(!v||!source||v.dataset.maTarget!==String(source.id)||!host())return
     const p=profile().effects.depthOfField
     if(!p.enabled||!p.autofocusCursor)return
     const f=frameFor(source);if(!f)return
     const [x,y]=relative(e,v)
     const z=f.d[Math.floor(x*f.K.width)+Math.floor(y*f.K.height)*f.K.width]
     if(z>0&&Number.isFinite(z)){focus=focus?focus*p.autofocusSmoothing+z*(1-p.autofocusSmoothing):z;refresh()}
   })
   for(const z of ['pointerup','pointercancel','lostpointercapture'])document.addEventListener(z,e=>{
    if(dragging&&e.pointerId===dragging.pid){dragging=null;commit();refresh(true)}
   })
   for(const z of ['dragover','drop'])document.addEventListener(z,e=>{
     if(!e.target.closest?.('[data-ma-drop="lut"]'))return
     e.stopImmediatePropagation();e.preventDefault();if(z==='drop')importLut(e.dataTransfer.files?.[0])
   },true)
 }
 const prepareLook=a=>effective(a)?render.load(effective(a)):Promise.resolve()
 return {sceneLuts,setLutSpace,refreshSceneLook,drawViewportLook,importLut,init,commit,cancelScrub,action:handle,lookPanel:panel,color:snapshotColor,hasLook:a=>!!a?.id&&hasEffect(effective(a),cubes),input,keyboard:key,context,prepareLook,preloadLook:prepareLook}
}
