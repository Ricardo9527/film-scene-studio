import * as T from '@film/vendor/three.module.js'
import {ViewfinderCamera,fitGate} from '@film/camera.js'
import {normalizedWheelDelta} from '@film/film-space-navigation.js'
import {clamp,location,qOf} from './core.js'
import {decodeZ,depthRange,paintGrayDepth,imageOf,fromBytes} from './resources.js'
import {formatElapsed} from './atlas-operation.js'

async function confidenceImage(asset){
 if(!asset.confidence)return null
 const url=fromBytes(asset.confidence,'image/png')
 try{return await imageOf({url})}finally{URL.revokeObjectURL(url)}
}

// Private scene and rig. The two point sets use the workspace shader and share
// one RGB texture and one eye, including when switching back from the wipe.
function createCloud(api,canvas,frames,[image,...masks]){
 const scene=new T.Scene(),rig=new ViewfinderCamera()
 const {pose,K,d,_scale}=frames[0]
 const center=d[Math.floor(K.height/2)*K.width+Math.floor(K.width/2)]
 rig.recallFrame({camera:{intrinsics:K,extrinsics:{position:location(pose),quaternion:qOf(pose).toArray()}},
  focusDistance:center*_scale||pose.depth})
 rig.orbit(-60,18)
 const gl=new T.WebGLRenderer({canvas,alpha:false,antialias:false})
 gl.setClearColor(0x101113)
 const photo=new T.Texture(image)
 photo.colorSpace=T.SRGBColorSpace;photo.needsUpdate=true
 function dispose(){
  for(const pts of scene.children){
   const u=pts.material.uniforms
   u.mask.value?.dispose();u.zmap.value.dispose()
   pts.geometry.dispose();pts.material.dispose()
  }
  photo.dispose();scene.clear();gl.dispose();gl.forceContextLoss()
 }
 try{
  for(const [i,frame] of frames.entries()){
   const pts=api.stage.pointCloud(frame),u=pts.material.uniforms,opt=api.U.cloud
   scene.add(pts)
   u.photo.value=photo;u.pointScale.value=opt.points
   u.cull.value=opt.cull;u.cap.value=opt.cap;u.confidence.value=opt.confidence
   if(masks[i]){
    const mask=new T.Texture(masks[i])
    mask.generateMipmaps=false;mask.minFilter=T.LinearFilter;mask.needsUpdate=true
    u.mask.value=mask;u.hasConfidence.value=true
   }
  }
 }catch(error){dispose();throw error}
 function draw(which){
  const w=canvas.clientWidth,h=canvas.clientHeight
  if(!w||!h)return
  const dpr=api.U.retina===false?1:window.devicePixelRatio
  const width=Math.round(w*dpr),height=Math.round(h*dpr)
  if(canvas.width!==width||canvas.height!==height)gl.setSize(width,height,false)
  rig.setViewport(w,h,true)
  for(const [i,pts] of scene.children.entries()){
   pts.visible=i===which
   pts.material.uniforms.outputFocal.value=height*rig.camera.projectionMatrix.elements[5]*.5
  }
  gl.render(scene,rig.camera)
 }
 return {draw,rig,dispose}
}

export function openDepthReview(api,original,candidate,{onApply,onDiscard,elapsedMs,cameraID},finish){
 const {h,btn,ib,dlg}=api
 const assets=[original,candidate]
 const frames=assets.map(a=>({pose:a.pose,K:a.K,d:a.d||decodeZ(a.exr,a.K),_scale:a.placementScale||1}))
 const {width,height}=frames[0].K
 const toggle=(key,text,selected)=>btn('vi:review:'+key,text,'',selected?'on':'','aria-pressed="'+selected+'"')
 const elapsed=Number.isFinite(elapsedMs)?'<span class="jobDuration">生成用时 <time>'+formatElapsed(elapsedMs)+'</time></span>':''
 api.showDialog('viewer','重新生成深度',
  '<section class="viSpace viScreen viReview">'+
   '<header><span class="trim">'+h(cameraID?'机位 '+cameraID+' · 重新生成深度':original.name||'重新生成深度')+'</span>'+
   '<div class="segments" role="group" aria-label="预览方式">'+toggle('depth','深度图',true)+toggle('cloud','点云',false)+'</div>'+
   '<div>'+elapsed+ib('vi:finish','x','关闭并保留候选|Esc','',16,'title="关闭并保留候选"')+'</div></header>'+
   '<div class="viBoard"><div class="viStack"><canvas class="viBase"></canvas><canvas class="viOther"></canvas>'+
    '<span class="viBefore">原深度</span><span class="viAfter">新深度</span>'+
    '<div class="viDivider" tabindex="0" autofocus role="slider" aria-label="深度分割线" aria-valuemin="0" aria-valuemax="100"></div></div>'+
    '<canvas class="viCloud" aria-label="点云预览" hidden></canvas><small class="viLoading" role="status" hidden></small></div>'+
   '<footer><span class="viHint"></span><div class="segments" role="group" aria-label="点云版本" hidden>'+
    toggle('old','原深度',false)+toggle('new','新深度',true)+'</div>'+
    '<div>'+btn('vi:review:discard','放弃')+btn('vi:review:apply','应用新深度','','primary')+'</div></footer>'+
  '</section>','','viDialog')
 const root=dlg.querySelector('.viReview'),find=s=>root.querySelector(s)
 const board=find('.viBoard'),stack=find('.viStack'),canvas=find('.viCloud'),status=find('.viLoading')
 const owns=()=>api.dialogKind==='viewer'&&dlg.open&&root.isConnected
 const button=key=>find('[data-a="vi:review:'+key+'"]')
 const range=depthRange(frames[0].d,frames[1].d)
 // Matching metres must have the same shade even if the two EXRs have different extrema.
 frames.forEach(({d,K},i)=>paintGrayDepth(find(i?'.viOther':'.viBase'),d,K.width,K.height,range))
 let amount=50,spatial=false,which=1,cloud,loading=false,busy=false,closed=false,drag
 function wipe(value){
  amount=clamp(value,0,100)
  const divider=find('.viDivider')
  divider.style.left=amount+'%';divider.setAttribute('aria-valuenow',Math.round(amount))
  find('.viOther').style.clipPath='inset(0 0 0 '+amount+'%)'
  find('.viBefore').hidden=stack.clientWidth*amount/100<75
  find('.viAfter').hidden=stack.clientWidth*(1-amount/100)<75
 }
 function draw(){
  if(spatial)return cloud?.draw(which)
  const gate=fitGate(board.clientWidth,board.clientHeight,width/height,100)
  Object.assign(stack.style,{width:gate.width+'px',height:gate.height+'px'})
  wipe(amount)
 }
 function update(){
  stack.hidden=spatial;canvas.hidden=!spatial;find('footer .segments').hidden=!spatial
  find('.viHint').textContent=spatial?'拖动旋转 · 滚轮缩放':'拖动分割线对比'
  status.hidden=!spatial||!loading
  for(const [key,on] of Object.entries({depth:!spatial,cloud:spatial,old:!which,new:!!which})){
   button(key).classList.toggle('on',on)
   button(key).setAttribute('aria-pressed',on)
  }
  draw()
 }
 async function action(key){
  if(closed||busy)return
  if(key==='apply'||key==='discard'){
   busy=button('apply').disabled=button('discard').disabled=true
   try{
    const done=await (key==='apply'?onApply():onDiscard())
    if(done!==false)finish()
   }catch(error){
    if(owns()){status.hidden=false;status.textContent=error.message||'操作没有完成'}
    else api.handleError(error)
   }finally{busy=button('apply').disabled=button('discard').disabled=false}
   return
  }
  if(key==='new'||key==='old')which=key==='new'?1:0
  spatial=key!=='depth';drag=null
  update()
  if(!spatial||cloud||loading)return
  loading=true;status.hidden=false;status.textContent='正在载入点云…'
  try{
   const images=await Promise.all([imageOf({url:original.url}),...assets.map(confidenceImage)])
   if(closed||!owns())return
   cloud=createCloud(api,canvas,frames,images)
   status.hidden=true;draw()
  }catch(error){
   if(!closed&&spatial){status.hidden=false;status.textContent='点云预览失败 · '+error.message}
  }finally{loading=false}
 }
 function keyboard(e){
  if(e.metaKey||e.ctrlKey)return false
  if(e.code==='Escape'){e.preventDefault();finish()}
  if(e.code==='ArrowLeft'||e.code==='ArrowRight'){
   e.preventDefault()
   const right=e.code==='ArrowRight'
   if(spatial)action(right?'new':'old')
   else wipe(amount+(right?1:-1)*(e.shiftKey?10:1))
  }
  return true
 }
 function move(e){
  if(drag?.id!==e.pointerId)return
  if(!spatial){
   const box=stack.getBoundingClientRect()
   return wipe((e.clientX-box.left)/box.width*100)
  }
  const dx=e.clientX-drag.x,dy=e.clientY-drag.y
  drag.x=e.clientX;drag.y=e.clientY
  if(drag.pan)cloud.rig.pan(dx,dy,cloud.rig.gate.height)
  else cloud.rig.orbit(dx,dy)
  draw()
 }
 board.addEventListener('pointerdown',e=>{
  if(drag||!e.isPrimary||(!spatial&&(e.button!==0||!stack.contains(e.target)))||(spatial&&!cloud))return
  board.setPointerCapture(e.pointerId)
  drag={id:e.pointerId,x:e.clientX,y:e.clientY,pan:e.button!==0||e.shiftKey}
  if(!spatial)move(e)
 })
 board.addEventListener('pointermove',move)
 board.addEventListener('lostpointercapture',()=>{drag=null})
 canvas.addEventListener('wheel',e=>{
  e.preventDefault()
  if(!cloud||!spatial)return
  cloud.rig.wheel(normalizedWheelDelta(e.deltaY,e.deltaMode,canvas.clientHeight),e.ctrlKey)
  draw()
 },{passive:false})
 const resize=new ResizeObserver(draw)
 resize.observe(board);update()
 // Host dialogs can replace the existing dialog body without closing it first.
 const replaced=new window.MutationObserver(()=>{if(!owns())finish()})
 replaced.observe(dlg,{childList:true})
 function dispose(){
  closed=true;resize.disconnect();replaced.disconnect()
  cloud?.dispose();cloud=null
 }
 return {action,keyboard,owns,dispose}
}
