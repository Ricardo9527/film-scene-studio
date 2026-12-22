import {clamp,grids,labels,nearestFormat as nearestIndex} from './core.js'
import {canvas} from './media-grade.js'
import {normalizedWheelDelta} from '@film/film-space-navigation.js'

// Match WorkFormat and WorkFormat.nearest in Viewfinder/Mac/SinglePhoto.swift.
export const workFormats=grids.map(([w,h],i)=>({id:labels[i],w,h}))
export function nearestFormat(width,height){return workFormats[nearestIndex(width,height)]}
export function cropBounds(w,h,grid,{u=.5,v=.5,extent=1}={}){
 if(!(w>0&&h>0&&grid?.w>0&&grid?.h>0))throw Error('图片或目标画幅无效')
 const ratio=grid.w/grid.h,W=Math.min(w,h*ratio),H=W/ratio
 const min=Math.min(1,Math.max(1/W,1/H))
 const scale=Number.isFinite(extent)?clamp(extent,min,1):1
 const width=W*scale,height=H*scale
 return {x:clamp(u,0,1)*(w-width),y:clamp(v,0,1)*(h-height),width,height,min}
}
export async function cropBlob(item,format,original=false){
 const {image,width:w,height:h}=item
 const area=cropBounds(w,h,format,item),W=original?Math.max(1,Math.round(area.width)):format.w,H=original?Math.max(1,Math.round(area.height)):format.h
 const out=canvas(W,H),ctx=out.getContext('2d')
 if(!ctx)throw Error('无法建立裁切画布')
 ctx.imageSmoothingEnabled=true;ctx.imageSmoothingQuality='high'
 ctx.drawImage(image,area.x,area.y,area.width,area.height,0,0,W,H)
 const blob=await new Promise((resolve,reject)=>out.toBlob(b=>b?resolve(b):reject(Error('裁切图片写入失败')),'image/png'))
 return {blob,W,H,area}
}
export default function createCrop(api){
 const {btn,ib,icon,gap,row,range,tick,h,toastMsg}=api
 let state=null,drag=null,timer=null,started=false
 const $=s=>document.querySelector(s)
 const selected=()=>state.rows[state.index]
 const currentRect=()=>cropBounds(selected().width,selected().height,state.grid,selected())
 const active=()=>state&&api.dlg?.open&&$('.ma-crop-view')
 const check=(code,i,tip,cls='',disabled=false)=>ib('ma:crop:'+code,i,tip,cls,15,disabled?'disabled':'')
 const action=(code,text,cls='')=>btn('ma:crop:'+code,text,'',cls)
 const stop=()=>{
   if(timer!==null)clearInterval(timer)
   timer=null
   const b=$('[data-a="ma:crop:play"]')
   if(b){b.innerHTML=icon('play',14);b.setAttribute('aria-label','播放预览');b.dataset.tip='播放预览'}
 }
 function cleanup(){stop();state=null;drag=null}
 function redraw(){
   if(!active())return
   const item=selected(),area=currentRect(),grid=state.grid
   const styles=$('.ma-crop-rect').style
   Object.assign(styles,{left:(100*area.x/item.width)+'%',top:(100*area.y/item.height)+'%',width:(100*area.width/item.width)+'%',height:(100*area.height/item.height)+'%'})
   if(state.direct)return
   $('.ma-crop-info').textContent=Math.round(area.width)+' × '+Math.round(area.height)
   $('.ma-crop-origin').textContent=Math.round(area.x)+' , '+Math.round(area.y)+' px'
   const x=$('[data-range="ma:crop:x"]'),y=$('[data-range="ma:crop:y"]'),k=$('[data-range="ma:crop:extent"]')
   x.disabled=item.width-area.width<.001;y.disabled=item.height-area.height<.001
   x.value=Math.round(item.u*1000);y.value=Math.round(item.v*1000)
   x.nextElementSibling.value=x.disabled?'—':Math.round(area.x)+' px'
   y.nextElementSibling.value=y.disabled?'—':Math.round(area.y)+' px'
   k.min=Math.max(.01,area.min*100);k.value=100*item.extent;k.nextElementSibling.value=Math.round(1000*item.extent)/10+'%'
   $('.ma-crop-grid').textContent=grid.w+' × '+grid.h
 }
 function syncControls(){
   if(state.rows.length<2)return ''
   return btn('ma:crop:sync','同步构图到整批…','','sub','aria-haspopup="true"')+
     ib('ma:crop:undoSync','undo-2','撤销同步构图','',15,state.syncUndo?'':'hidden')
 }
 function body(){
   const {rows,index,grid,match,locked}=state,item=selected(),n=rows.length
   const bar=n>1?'<div class="ma-controls">'+check('prev','chevron-left','上一张')+check('play',timer?'pause':'play',timer?'暂停预览':'播放预览')+check('next','chevron-right','下一张')+'</div>':''
   const slider=(k,name)=>row(name,range('ma:crop:'+k,0,0,k==='extent'?100:1000,k==='extent'?.1:1,name)+'<output></output>')
   const thumb=n>1?'<div class="ma-crop-strip">'+rows.map((v,i)=>btn('ma:crop:pick:'+i,'<img src="'+h(v.asset.url)+'" alt=""><small>'+(i+1)+'</small>',v.asset.name||String(i+1),index===i?'chosen':'','aria-current="'+(i===index)+'"')).join('')+'</div>':''
   const photo='<div class="ma-crop-stage"><div class="ma-crop-photo" style="--ratio:'+(item.width/item.height)+'"><img src="'+h(item.asset.url)+'" alt="原始照片" draggable="false">'+
      '<div class="ma-crop-rect" role="group" aria-label="'+(state.direct?'拖动裁切框，拖角或滚轮缩放。方向键移动，加减键缩放。':'拖动裁切框，拖角缩放')+'" tabindex="0"><span class="ma-crop-caption"></span>'+['nw','ne','sw','se'].map(k=>'<i data-ma-handle="'+k+'"></i>').join('')+'</div></div></div>'
   if(state.direct){
     const strip=n>1?'<div class="cropBatch">'+thumb+bar+'<span class="mono" aria-live="polite">'+(index+1)+' / '+n+'</span>'+syncControls()+'</div>':''
     return '<div class="ma-crop-view"><div class="ma-crop-main">'+photo+strip+'</div></div>'
   }
   const gridInput=workFormats.map(f=>btn('ma:crop:ratio:'+f.id.replace(':','-'),'<span>'+f.id+'</span><small>'+f.w+' × '+f.h+'</small>','','ma-ratio '+(grid.id===f.id?'chosen':''),'aria-pressed="'+(grid.id===f.id)+'"'+(locked&&f!==grid?' disabled':''))).join('')
   return '<div class="ma-crop-view"><div class="ma-crop-main"><div class="ma-crop-head"><b class="trim">'+h(item.asset.name||'照片')+'</b><small>'+item.width+' × '+item.height+'</small>'+gap+bar+'<small>'+(index+1)+' / '+n+'</small></div>'+
    photo+thumb+'</div>'+
    '<aside class="ma-crop-side"><div class="ma-sec"><h3>工作画幅</h3><div class="ma-ratio-grid">'+gridInput+'</div>'+
      (match?tick('ma:crop:lock','匹配当前参考网格',locked):'<small>按首图比例选择，可调整。</small>')+
      '<small>整批共用画幅，每张照片单独构图。</small></div>'+
    '<div class="ma-sec"><h3>裁切位置'+gap+check('reset','rotate-ccw','恢复居中裁切')+'</h3>'+
       slider('extent','范围')+slider('x','水平')+slider('y','垂直')+
       row('原图左上角','<small class="ma-crop-origin"></small>')+row('原尺寸裁片','<small class="ma-crop-info"></small>')+
       action('full',icon('download',14)+' 下载原尺寸裁片','sub wide')+
       (n>1?'<div class="ma-inline">'+syncControls()+'</div>':'')+'</div>'+
    '<div class="ma-sec"><h3>估深输入</h3>'+row('工作网格','<b class="ma-crop-grid"></b>')+row('本批照片','<b>'+n+' 张</b>')+
     row(api.atlas?'定位预计费用':'本机旧费率估算','<b>'+n*2+' 积分</b>')+
     (api.atlas?'<small>裁切免费并保留原片。返回后选择估深定位，上传前单独确认。</small>':'<small>仅准备本批裁片，实际消耗 0 积分。原图继续保留，裁片不自动沿用旧机位与深度。</small>')+
     (n>64?'<p class="note">本批超过一次 64 张输入范围，请分批处理。</p>':'')+'</div></aside></div>'
 }
 function refresh(){
   if(!active())return
   if(state.direct){
     const item=selected(),photo=$('.ma-crop-photo')
     photo.style.setProperty('--ratio',item.width/item.height)
     const image=photo.querySelector('img')
     if(image.getAttribute('src')!==item.asset.url)image.src=item.asset.url
     for(const button of api.all('.cropFormats button')){
       const on=button.dataset.a==='ma:crop:ratio:'+state.grid.id.replace(':','-')
       button.classList.toggle('chosen',on)
       button.setAttribute('aria-pressed',String(on))
       button.disabled=state.locked&&!on
     }
     const strip=$('.ma-crop-strip')
     if(strip){
       const current=strip.querySelector('.chosen')
       current.classList.remove('chosen');current.setAttribute('aria-current','false')
       const next=strip.children[state.index]
       next.classList.add('chosen');next.setAttribute('aria-current','true')
       next.scrollIntoView({block:'nearest',inline:'nearest'})
       $('.cropBatch .mono').textContent=(state.index+1)+' / '+state.rows.length
       const play=$('[data-a="ma:crop:play"]')
       play.innerHTML=icon(timer?'pause':'play',15)
       play.setAttribute('aria-label',timer?'暂停预览':'播放预览')
     }
     redraw()
     return
   }
   const top=$('.ma-crop-side').scrollTop
   api.dlg.querySelector('.dlgBody').innerHTML=body();$('.ma-crop-side').scrollTop=top
   redraw()
   $('.ma-crop-strip .chosen')?.scrollIntoView({block:'nearest',inline:'nearest'})
 }
 function more(anchor){
   const {option}=api
   const actions=[
     state.match?option('ma:crop:lock','匹配参考画幅 '+state.match.id,state.locked?'check':''):null,
     state.extras?option('close','仅入库'):null,
     state.extras&&state.rows.length===1?option('pr:style','用作风格参考'):null
   ].filter(Boolean)
   if(actions.length)api.popup('cropOptions',anchor,actions.join(''))
 }
 function display(){
   const n=state.rows.length,title=n===1?'裁切照片':'批量裁切 · '+n+' 张'
   if(state.direct){
     const ratios=workFormats.map(f=>{
       const chosen=f===state.grid
       return btn('ma:crop:ratio:'+f.id.replace(':','-'),f.id,'',chosen?'chosen':'','aria-pressed="'+chosen+'"'+(state.locked&&!chosen?' disabled':''))
     }).join('')
     const options=(state.extras||state.match)?ib('ma:crop:more','ellipsis','更多裁切操作','',17,'aria-haspopup="true" title="更多裁切操作"'):''
     const done=btn('ma:crop:done','开始处理 · '+n*2+' 积分','','primary','data-pose-count="'+n+'" aria-describedby="cropFee"')
     const footer='<div class="cropFormats" role="group" aria-label="画幅">'+ratios+'</div>'+
       action('reset',icon('rotate-ccw',14)+'重置')+options+gap+
       '<small id="cropFee">保留原片，提交至 Atlas 估深</small>'+action('back',state.back?'返回候选图':'返回','sub')+done
     api.showDialog('ma-crop',title,body(),footer,'ma-crop studioCrop')
   }else{
     const extras=state.extras?btn('close','仅入库')+(n===1?btn('pr:style','用作风格参考'):''):''
     api.showDialog('ma-crop',title,body(),action('back',state.back?'返回候选图':'返回用途')+extras+gap+action('done','完成裁切 · 准备估深','primary'),'ma-crop')
   }
   redraw()
 }
 async function crop(list,callback,{back,aspect,extras}={}){
   if(!list?.length||!list.every(a=>a?.kind==='photo'&&a.url))return toastMsg('请先选择照片')
   const project=api.project.id,sid=api.S.id
   const data=await Promise.all(list.map(async a=>{
      const image=await api.image(a),width=image.naturalWidth||image.width,height=image.naturalHeight||image.height
      if(!(width>0&&height>0))throw Error('原图尺寸无效')
      return {image,width,height,u:.5,v:.5,extent:1,asset:a}
   }))
   if(project!==api.project.id||sid!==api.S.id)return toastMsg('场景已变化，请重新选择照片')
   const activeFrames=api.active()
   const match=activeFrames.length?workFormats.find(f=>activeFrames.every(ref=>ref.K?.width===f.w&&ref.K?.height===f.h)):null
   cleanup()
   state={project,sid,back,extras,direct:globalThis.window?.filmStudio===true&&!!api.atlas,rows:data,index:0,grid:match||workFormats.find(f=>f.id===aspect)||nearestFormat(data[0].width,data[0].height),match,locked:!!match,callback,busy:false}
   display()
 }
 function pos(x,y){
   const a=selected(),area=currentRect()
   if(a.width-area.width>.001)a.u=clamp(x/(a.width-area.width),0,1)
   if(a.height-area.height>.001)a.v=clamp(y/(a.height-area.height),0,1)
 }
 function choose(i){
   const n=state.rows.length;state.index=(i+n)%n;refresh()
 }
 function play(){
   if(timer)return stop()
   timer=setInterval(()=>{if(active())choose(state.index+1);else stop()},1000)
   refresh()
 }
 function cropInput(el,e){
   if(!active()||state.busy)return
   stop()
   const k=(el.dataset.range||'').split(':')[2],i=selected()
   if(k==='x')i.u=+el.value/1000
   if(k==='y')i.v=+el.value/1000
   if(k==='extent')i.extent=clamp(+el.value/100,currentRect().min,1)
   redraw()
 }
 async function submit(){
   const s=state,b=$('[data-a="ma:crop:done"]')
   const approval=s.direct?api.takePoseApproval?.(s.rows.length):undefined
   s.busy=true;b.disabled=true;b.textContent='正在准备裁片'
   let newRows=[]
   try{
     // Preserve exact bytes and source identity when the crop is unchanged.
     const images=await Promise.all(s.rows.map(i=>s.direct&&i.width===s.grid.w&&i.height===s.grid.h&&i.extent===1&&
       ['png','jpg'].includes(i.asset.ext)?null:cropBlob(i,s.grid)))
     if(state!==s||api.project.id!==s.project||api.S.id!==s.sid)return
     newRows=images.map((result,i)=>{
      const a=s.rows[i]
      if(!result)return a.asset
      const {blob,W,H,area}=result
      return {kind:'photo',scene:api.S.id,sceneName:api.S.name,width:W,height:H,ext:'png',url:URL.createObjectURL(blob),fileSize:blob.size,name:(a.asset.name||'照片')+' · 裁片',source:'本地裁片 · '+s.grid.id,cropSourceID:a.asset.id,
       crop:{originalWidth:a.width,originalHeight:a.height,x:area.x,y:area.y,width:area.width,height:area.height,format:s.grid.id,gridWidth:W,gridHeight:H}}
     })
     api.closeDialog()
     cleanup()
     if(s.callback)await s.callback(newRows,approval)
     else {newRows.forEach(v=>api.addAsset(v));await api.files.place(newRows)}
   }finally{
     if(s===state){s.busy=false;b.disabled=false;b.textContent=s.direct?'开始处理 · '+s.rows.length*2+' 积分':'完成裁切 · 准备估深'}
   }
 }
 async function command(code){
   if(!active()||state.busy)return
   const [,,key,n]=code.split(':'),item=selected()
   if(key==='play')return play()
   stop()
   switch(key){
    case 'more':return more($('[data-a="ma:crop:more"]'))
    case 'pick':return choose(+n)
    case 'prev':return choose(state.index-1)
    case 'next':return choose(state.index+1)
    case 'reset':item.u=item.v=.5;item.extent=1;break
    case 'lock':state.locked=!state.locked;if(state.locked)state.grid=state.match;break
    case 'ratio':if(!state.locked)state.grid=workFormats.find(v=>v.id===n.replace('-',':'))||state.grid;break
    case 'sync':
      if(state.rows.length<2)return
      return api.popup('cropSync',$('[data-a="ma:crop:sync"]'),
        '<p>用第 '+(state.index+1)+' 张的裁切位置和比例覆盖其余 '+(state.rows.length-1)+' 张的构图？</p>'+
        api.option('ma:crop:cancelSync','取消')+api.option('ma:crop:applySync','确认同步到整批','check'),'cropSync')
    case 'cancelSync':return $('[data-a="ma:crop:sync"]').focus()
    case 'applySync':{
      if(state.rows.length<2)return
      const {u,v,extent}=item
      state.syncUndo={source:item,u,v,extent,before:state.rows.map(({u,v,extent})=>({u,v,extent}))}
      for(const row of state.rows)Object.assign(row,{u,v,extent})
      $('[data-a="ma:crop:undoSync"]').hidden=false
      $('[data-a="ma:crop:sync"]').focus()
      toastMsg('已同步到整批，可逐张微调或撤销同步');return
    }
    case 'undoSync':{
      const undo=state.syncUndo
      if(!undo)return
      // Keep any individual adjustments made after synchronization.
      state.rows.forEach((row,index)=>{
        if(row!==undo.source&&row.u===undo.u&&row.v===undo.v&&row.extent===undo.extent)Object.assign(row,undo.before[index])
      })
      state.syncUndo=null
      $('[data-a="ma:crop:undoSync"]').hidden=true
      $('[data-a="ma:crop:sync"]').focus()
      toastMsg('已撤销同步，保留后续单张调整')
      return redraw()
    }
    case 'back':{
      const {rows,direct,back}=state
      api.closeDialog();cleanup()
      if(back)return back()
      if(!direct)return api.files.place(rows.map(v=>v.asset))
      return
    }
    case 'full':{
      const {blob}=await cropBlob(item,state.grid,true)
      return api.files.quickSave(blob,(item.asset.name||'照片')+'_原尺寸裁片','png')
    }
    case 'done':return submit()
   }
   refresh()
 }
 function onDown(e){
  if(!active()||state.busy||e.button!==0)return
  const frame=e.target.closest('.ma-crop-rect')
  if(!frame)return
  stop();e.preventDefault()
  const r=frame.parentElement.getBoundingClientRect(),area=currentRect()
  drag={id:e.pointerId,mode:e.target.dataset.maHandle,startX:e.clientX,startY:e.clientY,area,r,base:cropBounds(selected().width,selected().height,state.grid)}
  frame.setPointerCapture(e.pointerId)
 }
 function onMove(e){
  const d=drag
  if(!active()||!d||e.pointerId!==d.id||state.busy)return
  const i=selected(),a=d.area
  const deltaX=(e.clientX-d.startX)*i.width/d.r.width,deltaY=(e.clientY-d.startY)*i.height/d.r.height
  if(!d.mode)pos(a.x+deltaX,a.y+deltaY)
  else{
    const left=d.mode.endsWith('w'),top=d.mode.startsWith('n')
    const x=left?a.x+a.width:a.x,y=top?a.y+a.height:a.y
    const limitX=left?x:i.width-x,limitY=top?y:i.height-y
    const ratio=state.grid.w/state.grid.h
    const amount=(a.width+(left?-1:1)*deltaX)*ratio+(a.height+(top?-1:1)*deltaY)
    const nh=clamp(amount/(ratio*ratio+1),Math.max(1,1/ratio),Math.min(limitX/ratio,limitY))
    i.extent=clamp(nh/d.base.height,d.base.min,1)
    const next=currentRect();pos(left?x-next.width:x,top?y-next.height:y)
  }
  redraw()
 }
 // Keep the image point under the cursor fixed while changing the crop.
 function zoom(factor,u=.5,v=.5){
  stop()
  const item=selected(),before=currentRect()
  item.extent=clamp(item.extent*factor,before.min,1)
  const after=currentRect()
  pos(before.x+(before.width-after.width)*u,before.y+(before.height-after.height)*v)
  redraw()
 }
 function wheel(e){
   if(!state?.direct||!active()||state.busy||drag||!e.target.closest('.ma-crop-stage'))return
   e.preventDefault()
   const rect=$('.ma-crop-rect').getBoundingClientRect()
   const delta=normalizedWheelDelta(e.deltaY,e.deltaMode,rect.height)
   zoom(Math.exp(delta*.0015),clamp((e.clientX-rect.left)/rect.width,0,1),clamp((e.clientY-rect.top)/rect.height,0,1))
 }
 function keyboard(e){
  if(!active()||e.isComposing||e.target.matches('input,textarea,select,[contenteditable]'))return false
  if(state.direct&&e.target.closest('.ma-crop-rect')&&['Equal','Minus','NumpadAdd','NumpadSubtract'].includes(e.code)&&!e.ctrlKey&&!e.metaKey){
    if(!state.busy)zoom(['Equal','NumpadAdd'].includes(e.code) ? .9 : 1/.9)
    return true
  }
  if(e.code==='ArrowLeft'||e.code==='ArrowRight'){
    if(e.target.closest('.ma-crop-rect')){
      stop();const r=currentRect();pos(r.x+(e.code==='ArrowLeft'?-1:1)*(e.shiftKey?10:1),r.y);redraw()
    }else command('ma:crop:'+(e.code==='ArrowLeft'?'prev':'next'))
    return true
  }
  if((e.code==='ArrowUp'||e.code==='ArrowDown')&&e.target.closest('.ma-crop-rect')){
    stop();const r=currentRect();pos(r.x,r.y+(e.code==='ArrowUp'?-1:1)*(e.shiftKey?10:1));redraw();return true
  }
  if(e.code==='Space'&&state.rows.length>1&&!e.target.matches('button')){if(!e.repeat)play();return true}
  return false
 }
 function init(){
  if(started)return
  started=true
  api.dlg?.addEventListener('wheel',wheel,{passive:false})
  document.addEventListener('pointerdown',onDown)
  document.addEventListener('pointermove',onMove)
  for(const ev of ['pointerup','pointercancel','lostpointercapture'])document.addEventListener(ev,e=>{if(drag&&drag.id===e.pointerId)drag=null})
 }
 return {init,crop,action:command,input:cropInput,keyboard,dialogClosing:k=>{if(k==='ma-crop')cleanup()}}
}
