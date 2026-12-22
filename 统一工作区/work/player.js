import {frameURL} from './atlas-render.js'
import {encodeFrames} from './motion-export.js'
import {zipSync} from '@film/vendor/libs/fflate.module.js'
import {outputOf,pad,copy,clamp,bytes,stamp} from './core.js'
import {id,imageOf,decodeZ,encodeZ,grayDepth,base64,calibration,bundle} from './resources.js'

export default function create(api){
 const {$,h,icon,ib,tick,btn,gap,row,formInput,sel,asset,toastMsg,showDialog,closeDialog,redraw,saveAs}=api
 let current=null,lastFrame=null,lastID='',playhead=0,playRate=24,run=0,runStart=0,offset=0,repeat=true,ping=false,look=false,format='mp4',quality=85,palette=256
 const activeTake=(p=api.path())=>api.S.movie&&p?.selected&&!p.takeover?asset(p.selected):null
 const host=()=>$('#movieFrame')
 const names=['MP4 成片','当前帧 PNG','视频素材包 ZIP','合成展示 MP4','合成展示 PNG','路径 MP4','路径图 PNG','GIF']
 const kinds=['mp4','png','zip','compare','comparePNG','route','routePNG','gif']
 let task=null,grid='rgb565',showParams=false
 function refsFor(a){return api.active(a.snapshot)}
 const decoded=new WeakMap()
 function loadFrame(f){
   if(!f?.rgb)return Promise.reject(Error('成片缺少画面数据'))
   let state=decoded.get(f)
   if(!state){
     state={url:frameURL(f)}
     decoded.set(f,state)
     state.loading=imageOf(state).then(img=>state.ready=img).catch(e=>{decoded.delete(f);throw e})
   }
   return state.loading
 }
 async function warm(a){
   if(a.atlasFrames)await Promise.all(a.atlasFrames.map(loadFrame))
   else await Promise.all(refsFor(a).map(f=>api.stage.warm(f)))
 }
 function frame(a,index,pass='rgb'){
   const i=clamp(Math.round(index),0,a.poses.length-1)
   if(pass==='depth'&&!a.returnDepth)return null
   if(a.atlasFrames){
     const f=a.atlasFrames[i]
     if(!f)throw Error('成片缺少第 '+(i+1)+' 帧')
     if(pass==='depth')return {depth:decodeZ(f.exr,f.K)}
     const img=decoded.get(f)?.ready
     if(!img)return null
     const c=document.createElement('canvas');c.width=a.width;c.height=a.height
     c.getContext('2d').drawImage(img,0,0)
     return c
   }
   return api.capture(a.poses[i],{layer:a.layer,pass,refs:refsFor(a),scene:a.snapshot,width:a.width,height:a.height})
 }
 function still(a,i,graded=true){
   const src=frame(a,i)
   if(!src)throw Error('画面加载失败，请检查源素材与浏览器 WebGL')
   return graded&&api.media.hasLook(a)?api.media.color(src,a,i/a.fps):src
 }
 async function create(job,online){
   const scene=api.projects.get(job.project)?.scenes[job.scene],path=scene?.paths.find(p=>p.id===job.pathID)
   if(!scene)throw Error('来源场景已移除')
   const n=(path?.takes?.length||0)+1,{width,height}=outputOf(job.source)
   const a={id:id('take'),kind:'video',iterationID:job.source.iterationID,scene:scene.id,sceneName:scene.name,source:'本机逐帧预演 · 非云端成片',time:Date.now(),
    pathID:job.pathID,snapshot:job.source,poses:job.poses,layer:job.layer,returnDepth:job.returnDepth,name:job.route.name+' · '+pad(n),seed:job.seed,
    prompt:job.prompt,enhanced:job.enhanced,width,height,ext:'mp4',fps:job.route.fps,duration:(job.poses.length-(job.route.kind==='orbit'?0:1))/job.route.fps}
   if(online){
     Object.assign(a,{atlasFrames:online.frames,poses:online.poses,source:'Atlas · '+job.method,
       model:job.method,operation:job.operation,batch:job.id,promptUsed:online.promptUsed,
       enhanced:job.enhance&&online.promptUsed||job.enhanced,inputs:job.refs.map(f=>f.asset),
       url:frameURL(online.frames[Math.floor(online.frames.length/2)])})
   }else{
     await warm(a)
     const mid=still(a,Math.round(job.poses.length*.5),false)
     a.url=mid.toDataURL('image/jpeg',.95)
   }
   api.changes.finish()
   api.addAsset(a,api.projects.get(job.project))
   scene.takes??=[];scene.takes.push(a.id)
   if(path){
     path.takes??=[];path.takes.push(a.id)
     const unchanged=!online||['end','fps','draft','selected','takeover','tracks','keys','kind','transform','mute','base','orbit','pace','preset','closed','locked'].every(k=>JSON.stringify(path[k])===JSON.stringify(job.route[k]))
     if(unchanged&&scene.iterationID===job.source.iterationID){path.selected=a.id;path.takeover=false;path.submitted=true;path.draft=null}
   }
   return a
 }
 function sample(p,t){
   const a=activeTake(p)
   return a?a.poses[clamp(Math.round(t),0,a.poses.length-1)]:null
 }
 function takeImage(){
   const a=activeTake()
   if(!a)return null
   const t=clamp(api.path().t,0,a.poses.length-1),key=a.id+'-'+t
   const f=a.atlasFrames?.[t]
   if(a.atlasFrames&&!f?.rgb)return null
   if(f&&!decoded.get(f)?.ready){
     if(!decoded.has(f))loadFrame(f).then(redraw).catch(e=>toastMsg('载入成片失败 · '+e.message))
     return null
   }
   if(key!==lastID){lastFrame=still(a,t,false);lastID=key}
   return lastFrame
 }
 function update(){
   const c=$('#takeFrame'),a=activeTake()
   if(!c)return
   c.hidden=!a||api.outside()||api.U.layer==='plan'
   if(c.hidden)return
   const f=takeImage()
   if(!f){c.hidden=true;return}
   if(c.dataset.key!==lastID){
    c.width=a.width;c.height=a.height
    c.getContext('2d').drawImage(f,0,0);c.dataset.key=lastID
   }
 }
 function takeBar(){
   const p=api.path()
   if(!p?.takes?.length||!api.S.movie)return ''
   return '<div class="takeList"><div class="sectionTitle">回看'+gap+ib('mv:edit','spline','返回路径预演','',14)+'</div>'+
    p.takes.slice().reverse().map(k=>asset(k)).filter(a=>a&&!api.project.hidden.includes(a.id)).map(a=>'<div class="item '+(activeTake()?.id===a.id?'selected':'')+'">'+
      btn('mv:select:'+a.id,'<img alt="" src="'+h(a.url)+'"><span class="trim">'+h(a.name)+'</span>','','itemName')+ib('mv:open:'+a.id,'play','播放成片')+'</div>').join('')+
     (activeTake()?btn('mv:takeover',icon('video',14)+'接管摄影机'+(api.outside?.()?'':' <kbd>D</kbd>'),'','sub wide'):'')+'</div>'
 }
 function mini(){
   const a=activeTake()
   if(!a)return ''
   return btn('mv:open:'+a.id,icon('film',15)+'<span class="trim">'+h(a.name)+'</span>'+gap+icon('circle-play',15),'','full')
 }
 function takeover(){
  const p=api.path(),a=activeTake(p);if(!a)return
  api.stop();const v=copy(a.poses[p.t])
  p.takeover=true;p.view='shot';p.draft=v
  api.transition(v);api.render()
  toastMsg('第 '+p.t+' 帧已接管。调整后按 K 记录。')
 }
 function pick(k){
  const p=api.path()
  if(!p)return
  if(!k){p.takeover=true;p.selected=null}
  else{p.selected=k;p.takeover=false}
  p.draft=null;api.stop();api.seek(p.t);api.render()
 }
 let previewError=null
 async function reload(){
   pause()
   const a=current,c=host(),index=playhead,retry=$('[data-a="mv:reload"]')
   if(!a||!c||retry.disabled)return
   retry.disabled=true
   try{
     if(a.atlasFrames)await loadFrame(a.atlasFrames[index])
     else {await warm(a);if(c===host())previewError=null}
   }catch(e){
     if(c===host()&&a===current&&index===playhead)toastMsg('无法重载 · '+e.message)
   }finally{
     retry.disabled=false
     if(c===host()&&a===current&&index===playhead)draw()
   }
 }
 function draw(){
   const a=current,c=host()
   if(!a||!c)return
   const error=$('#mvError')
   try{
     if(previewError)throw previewError
     const picture=still(a,playhead)
     if(c.width!==a.width)c.width=a.width
     if(c.height!==a.height)c.height=a.height
     c.getContext('2d',{willReadFrequently:true}).drawImage(picture,0,0)
     c.hidden=false;error.hidden=true
   }catch(e){
     pause()
     c.hidden=true;error.hidden=false
     error.querySelector('span').textContent='第 '+playhead+' 帧读取失败 · '+e.message
   }
   $('[data-range="mv:time"]').value=playhead
   $('#movieNow').textContent=stamp(playhead,Math.round(a.fps))+'　/　'+(a.poses.length-1)+' f'
   const p=a.poses[playhead]
   const detail=$('#mvParams')
   if(detail){
    const {intrinsics:k,extrinsics:v}=calibration(p,a.width,a.height)
    const coord=arr=>arr.map(t=>api.short(t,4)).join('　')
    detail.innerHTML='<b>第 '+playhead+' 帧 · '+a.width+' × '+a.height+'</b><div>源帧率　'+api.short(a.fps,4)+' fps</div><div>播放　'+api.short(playRate,4)+' fps</div><div>焦距　'+api.short(p.lens,3)+' mm</div><div>像素焦距　'+coord([k.fx,k.fy])+'</div><div>主点　'+coord([k.cx,k.cy])+'</div><div>位置　'+coord(v.position)+'</div><div>四元数　'+coord(v.quaternion)+'</div><div>种子　'+h(a.seed)+'</div><small>'+h(a.source)+'</small>'
   }
   $('#moviePose').textContent='第 '+playhead+' 帧　'+api.short(p.lens,2)+' mm　横滚 '+api.short(p.roll,2)+'°'
   const button=$('[data-a="mv:add"]')
   const exists=api.S.cams.some(c=>c.take===a.id&&c.takeFrame===playhead)
   button.disabled=c.hidden||!a.returnDepth||exists
   button.textContent=!a.returnDepth?'没有返回深度':exists?'已加入空间参考':'加入空间参考'
 }
 function pause(){
   if(run)cancelAnimationFrame(run)
   run=0
   const b=$('[data-a="mv:play"]');if(b)b.innerHTML=icon('play')
 }
 function play(){
   if(run)return pause()
   offset=playhead>=current.poses.length-1?0:playhead
   runStart=performance.now()
   const b=$('[data-a="mv:play"]');if(b)b.innerHTML=icon('pause')
   function step(time){
     if(!current||!host())return pause()
     let j=Math.floor((time-runStart)*playRate/1000)+offset,n=current.poses.length
     const count=ping&&n>1?2*n-2:n
     if(j>=count&&!repeat){playhead=ping?0:n-1;draw();return pause()}
     j%=count;if(j>=n)j=count-j
     if(playhead!==j){playhead=j;draw()}
     if(run)run=requestAnimationFrame(step)
   }
   run=requestAnimationFrame(step)
 }
 function body(){
  const a=current
  const versions=api.assets().filter(x=>x.kind==='video'&&x.scene===a.scene)
  return '<div class="mvContent"><div class="mvLeft"><div class="mvTop">'+sel('mv:take','切换成片',versions.map(v=>[v.id,v.name]),a.id)+
    '<small>'+(a.atlasFrames?'Atlas 成片':'本地预演')+'</small>'+gap+'<small id="moviePose"></small>'+btn('mv:params',icon('aperture',14)+'<span>镜头参数</span>','镜头参数',showParams?'on':'')+btn('mv:look',icon('sliders-horizontal',15)+'调色','',look?'on':'','aria-pressed="'+look+'"')+'</div>'+
    '<div class="mvStage" tabindex="0" aria-label="播放区，左右方向键逐帧查看">'+(showParams?'<div id="mvParams"></div>':'')+'<canvas id="movieFrame" data-ma-target="'+a.id+'"></canvas>'+
    '<div id="mvError" hidden><span role="status"></span>'+btn('mv:reload',icon('refresh-cw',14)+'重新载入当前帧','','sub')+'</div></div>'+
    '<div class="mvControls">'+ib('mv:prev','step-back','上一帧|←','mvStep')+ib('mv:play','play','播放或暂停|空格')+ib('mv:next','step-forward','下一帧|→','mvStep')+
    ib('mv:repeat','repeat','循环',repeat?'on':'')+ib('mv:ping','arrow-down-up','往返',ping?'on':'')+
    '<span id="movieNow" class="mono"></span>'+api.range('mv:time',playhead,0,a.poses.length-1,1,'逐帧定位')+api.input('mv:rate',playRate,'播放帧率','type="number" min="1" max="120"')+' <small>fps</small></div></div>'+
    (look?'<aside class="lookHolder">'+api.media.lookPanel(a)+'</aside>':'')+'</div>'
 }
 async function open(a){
   if(!a)return
   pause()
   const keep=a===current
   current=a
   if(!keep){
    playhead=api.S.movie&&api.S.id===a.scene&&api.path()?.id===a.pathID?clamp(api.path().t,0,a.poses.length-1):a.lastFrame||0
    playRate=a.playRate||a.fps
   }
   // Keep intact frames available for review even if one image fails to decode.
   // Creation and export still require every source frame to load.
   let failure=null
   if(a.atlasFrames)await Promise.allSettled(a.atlasFrames.map(loadFrame))
   else try{await warm(a)}catch(e){failure=e}
   if(current!==a)return
   previewError=failure
   const target=api.atlas&&globalThis.window?.filmStudio===true&&a.scene===api.S.id&&api.S.paths.find(p=>p.id===a.pathID)
   const rerender=target?btn('mv:rerender','重新渲染 · '+api.pipeline.renderLabel('video',target),'','sub','data-render-action'):btn('mv:rerender','重新渲染…','','sub',a.scene!==api.S.id?'disabled':'')
   showDialog('player',a.name,body(),rerender+btn('mv:attach','接管摄影机　D','', 'sub',a.scene!==api.S.id?'disabled':'')+btn('mv:add','加入空间参考','','sub')+gap+btn('mv:export','导出视频…','','primary'),'playerDlg')
   draw()
 }
 function addReference(){
   pause()
   const a=current,t=playhead
   if(host()?.hidden||!a.returnDepth||api.S.cams.some(c=>c.take===a.id&&c.takeFrame===t))return
   const depth=frame(a,t,'depth')?.depth
   if(!depth?.some(v=>v>0))return toastMsg('这帧没有有效的线性深度')
   const rgb=still(a,t,false),pose=a.poses[t],s=api.S
   const f=a.atlasFrames?.[t]
   api.remember('从成片加入空间参考')
   const c=api.studio.addPose(pose,s,a.name+' · '+t+' f')
   c.take=a.id;c.takeFrame=t
   api.saveVersion(c.id,{kind:'photo',url:f?frameURL(f):rgb.toDataURL('image/png'),pose:copy(pose),K:f?.K||calibration(pose,rgb.width,rgb.height).intrinsics,width:rgb.width,height:rgb.height,ext:f?.ext||'png',name:c.name,d:depth,
    depthURL:grayDepth(depth,rgb.width,rgb.height),exr:f?.exr||base64(encodeZ(depth,rgb.width,rgb.height)),confidence:f?.confidence,mask:f?.mask,source:f?'Atlas 成片抽帧':'本地预演抽帧',depthSource:f?'Atlas 线性深度':'原预演机位本地采集',take:a.id,frameIndex:t})
   api.refreshScene();draw()
 }
 function exportMenu(){
   const a=current
   showDialog('movieExport','导出 · '+a.name,
    row('格式',sel('mv:format','格式',kinds.map((k,i)=>[k,names[i]]),format))+
    row('播放帧率','<b>'+api.short(playRate,2)+' fps</b>')+row('往返','<b>'+(ping?'开':'关')+'</b>')+
    row('编码质量',api.range('mv:quality',quality,0,100,1,'编码质量')+'<output>'+quality+'%</output>')+
    row('GIF 色数',sel('mv:palette','GIF 色数',[[64,64],[128,128],[256,256]],palette))+
    row('GIF 网格',sel('mv:grid','GIF 网格',[['rgb444','标准'],['rgb565','精细']],grid))+
    '<div class="row" id="movieEstimate"></div>'+
    '<p class="note">' + (a.atlasFrames?'导出 Atlas 返回的成片。':'按本地场景逐帧生成预演。') + '视频和成片单帧应用调色，素材包保留原色和可用的深度。</p><p id="exportProgress"></p>',
    btn('mv:back','返回')+gap+btn('mv:run','导出','','primary'))
   estimate()
 }
 function estimate(){
   const a=current,el=$('#movieEstimate')
   if(!a||!el)return
   const frameCount=format.toLowerCase().endsWith('png')?1:ping&&format!=='zip'?a.poses.length*2-2:a.poses.length
   const pixelCount=frameCount*a.width*a.height
   const raw=format==='zip'?pixelCount*(a.returnDepth?7:3):pixelCount*3
   el.innerHTML='<span>待处理帧数　'+frameCount+'</span><small>原始像素约 '+(raw/1048576).toFixed(1)+' MiB</small>'
   for(const k of ['palette','grid']){const q=$('[data-input="mv:'+k+'"]');if(q)q.closest('.row').hidden=format!=='gif'}
   const q=$('[data-range="mv:quality"]');if(q)q.closest('.row').hidden=format==='gif'||format.toLowerCase().endsWith('png')
 }
 function renderRoute(a,t,base,mode){
   const c=document.createElement('canvas');c.width=a.width;c.height=a.height
   const g=c.getContext('2d'),w=c.width,h=c.height
   if(mode.startsWith('compare')){
     const diagram=renderRoute(a,t,null,'route')
     g.drawImage(base,0,0,w,h)
     g.drawImage(diagram,w*.72,h*.70,w*.25,h*.25)
     return c
   }
   if(!mode.startsWith('route'))return base
   g.fillStyle='#1a1c20';g.fillRect(0,0,w,h)
   const paths=a.poses,xx=paths.map(p=>p.x),zz=paths.map(p=>p.z),x=Math.min(...xx),z=Math.min(...zz),dx=Math.max(...xx)-x,dz=Math.max(...zz)-z
   const s=.66*Math.min(w/Math.max(.1,dx),h/Math.max(.1,dz))
   const point=p=>[w/2+(p.x-x-dx/2)*s,h/2+(p.z-z-dz/2)*s]
   g.strokeStyle='#33363a';g.lineWidth=1
   for(let x=0;x<w;x+=32){g.beginPath();g.moveTo(x,0);g.lineTo(x,h);g.stroke()}
   for(let y=0;y<h;y+=32){g.beginPath();g.moveTo(0,y);g.lineTo(w,y);g.stroke()}
   g.strokeStyle='#edc779';g.lineWidth=3;g.beginPath();paths.forEach((p,i)=>{i?g.lineTo(...point(p)):g.moveTo(...point(p))});g.stroke()
   g.fillStyle='white';g.beginPath();g.arc(...point(paths[t]),9,0,Math.PI*2);g.fill()
   g.font='18px sans-serif';g.fillText(a.name+'    '+t+' f',30,38)
   return c
 }
 async function exportBlob(a,mode='mp4',signal=null){
   await warm(a);await api.media.prepareLook?.(a)
   const n=a.poses.length,rate=mode==="zip"?a.fps:a===current?playRate:a.playRate||a.fps
   const back=mode!=="zip"&&a===current&&ping
   const getFrame=async i=>{
    const t=i>=n?2*n-2-i:i
    return renderRoute(a,t,still(a,t,mode!=='zip'),mode)
   }
   const onProgress=(done,count)=>api.putText('#exportProgress','本机编码　'+done+' / '+count)
   if(mode.toLowerCase().endsWith('png')){
     const canvas=await getFrame(Math.min(playhead,n-1));return new Promise(resolve=>canvas.toBlob(resolve))
   }
   const blob=await encodeFrames({count:back?n*2-2:n,width:a.width,height:a.height,fps:rate,kind:mode==='gif'?'gif':'mp4',quality:quality/100,colors:palette,grid,loop:repeat,signal,getFrame,onProgress})
   if(mode!=='zip')return blob
   const inputs=await bundle(refsFor(a),asset,a.prompt)
   const files={'video.mp4':new Uint8Array(await blob.arrayBuffer())}
   const src=JSON.parse(new TextDecoder().decode(inputs['scene.json'])).frames
   for(const item of src)for(const r of [item.imageAsset,item.depth?.depthAsset,item.depth?.confidenceAsset])if(r?.url)r.url='inputs/'+r.url
   const manifest={version:1,fps:a.fps,inputs:src,settings:{seed:a.seed,prompt:a.prompt,enhancePrompt:false,returnDepth:a.returnDepth},videoAsset:{url:'video.mp4'},frames:[]}
   for(const [k,v] of Object.entries(inputs))if(!k.endsWith('.json'))files['inputs/'+k]=v
   for(let i=0;i<n;i++){
    signal?.throwIfAborted()
    api.putText('#exportProgress','打包源帧　'+(i+1)+' / '+n)
    const name='frames/'+String(i).padStart(5,'0'),rgb=still(a,i,false)
    files[name+'.png']=bytes(rgb.toDataURL().split(',')[1])
    const entry={imageAsset:{url:name+'.png'},camera:calibration(a.poses[i],a.width,a.height)}
    if(a.returnDepth){
     const d=frame(a,i,'depth')?.depth
     if(d?.some(z=>z>0)){
       files[name+'.exr']=original?.exr?bytes(original.exr):encodeZ(d,a.width,a.height);entry.depth={depthAsset:{url:name+'.exr'}}
       if(original?.confidence){files[name+'-confidence.png']=bytes(original.confidence);entry.depth.confidenceAsset={url:name+'-confidence.png'}}
     }
    }
    manifest.frames.push(entry);await new Promise(r=>setTimeout(r,0))
   }
   files['scene.json']=new TextEncoder().encode(JSON.stringify(manifest,null,2))
   return new Blob([zipSync(files,{level:0})],{type:'application/zip'})
 }
 async function save(){
   const a=current,k=format
   if(task){task.abort();return}
   task=new AbortController()
   $('[data-a="mv:run"]').textContent='停止导出'
   try{
     const blob=await exportBlob(a,k,task.signal)
     if(!task.signal.aborted)saveAs(blob,api.library.name(a)+'_'+names[kinds.indexOf(k)],k.toLowerCase().endsWith('png')?'png':k==='zip'||k==='gif'?k:'mp4')
   }catch(e){if(e.name!=='AbortError')toastMsg(e.message)}
   finally{
    task=null
    if($('[data-a="mv:run"]'))$('[data-a="mv:run"]').textContent='导出'
    api.putText('#exportProgress','')
   }
 }
 function action(code){
  const [,k,arg]=code.split(':')
  switch(k){
   case 'select':return pick(arg)
   case 'edit':return pick(null)
   case 'takeover':return takeover()
   case 'open':return open(asset(arg))
   case 'play':return play()
   case 'prev':case 'next':pause();playhead=clamp(playhead+(k==='next'?1:-1),0,current.poses.length-1);return draw()
   case 'repeat':repeat=!repeat;$('[data-a="mv:repeat"]').classList.toggle('on',repeat);break
   case 'ping':ping=!ping;$('[data-a="mv:ping"]').classList.toggle('on',ping);break
   case 'look':look=!look;pause();return open(current)
   case 'params':showParams=!showParams;pause();return open(current)
   case 'reload':return reload()
   case 'rerender':{const a=current,p=api.S.paths.find(p=>p.id===a.pathID)
     if(!p)return toastMsg('请从原运镜所属的场景重拍')
     closeDialog();api.work(true,p.id);api.U.right='render';api.rightHTML();return api.pipeline.prepare('video')}
   case 'add':return addReference()
   case 'attach':{
    if(current.scene!==api.S.id)return toastMsg('请先切换到成片的来源场景')
    const a=current,t=playhead,p=api.S.paths.find(p=>p.id===a.pathID)
    if(!p)return toastMsg('原运镜已被移除，仍可查看或导出')
    closeDialog();api.work(true,p.id);p.selected=a.id;p.takeover=false;api.seek(t);return takeover()
   }
   case 'export':pause();return exportMenu()
   case 'back':if(!task)return open(current);return
   case 'run':return save()
  }
 }
 function input(el,e){
   const k=(el.dataset.input||el.dataset.range).split(':')[1]
   if(k==='time'&&e.type==='input'){pause();playhead=+el.value;draw()}
   else if(k==='rate'&&e.type==='change'){pause();playRate=clamp(+el.value,1,120);current.playRate=playRate;el.value=playRate}
   else if(k==='quality'){quality=+el.value;el.nextElementSibling.textContent=quality+'%'}
   else if(k==='palette')palette=+el.value
   else if(k==='grid')grid=el.value
   else if(k==='format'){format=el.value;estimate()}
   else if(k==='take'&&e.type==='change')open(asset(el.value))
 }
 function keyboard(e){
   if(e.target.matches('input:not([type="range"]),textarea,select,[contenteditable]'))return false
   if(!api.dlg.open&&!api.outside?.()&&activeTake()&&e.code==='KeyD'&&!e.metaKey&&!e.ctrlKey){e.preventDefault();takeover();return true}
   if(api.dialogKind!=='player'||e.target.closest('.ma-look'))return false
   const k={Space:'play',ArrowLeft:'prev',ArrowRight:'next',KeyD:'attach'}[e.code]
   if(!k)return false
   e.preventDefault();action('mv:'+k);return true
 }
 function dialogClosing(k){
  if(k==='player'||k==='movieExport'){pause();if(current)current.lastFrame=playhead;current=null;task?.abort()}
 }
 function init(){
  $('#gate').insertAdjacentHTML('afterbegin','<canvas id="takeFrame" hidden></canvas>')
 }
 return {init,create,frame,sample,takeImage,takeover,takeBar,mini,open,action,input,update,keyboard,refreshLook:draw,dialogClosing,exportBlob,onEdit(){lastID=''}}
}
