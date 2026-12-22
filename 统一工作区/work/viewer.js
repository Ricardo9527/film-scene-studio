import {clamp,copy} from './core.js'
import {readURL,toBytes,imageOf} from './resources.js'
import {openDepthReview} from './viewer-depth.js'
export default function create(api){
 const {$,all,h,icon,ib,btn,tab,option,row,sel,range,gap,sep,chevron,showDialog,closeDialog,popup,hidePop,toastMsg}=api
 let state=null,review=null,loadID=0,pendingImage=false
 const label={raw:'原图',depth:'深度',id:'ID 图',voxel:'体素',rgb:'调色'}
 const root=()=>$('.viSpace')
 const pick=()=>state?.a
 const contextual=a=>state?.fromLibrary||!state?.camera?a:api.library.placement(a,api.cam(state.camera))
 const photos=()=>api.assets().filter(a=>a.kind==='photo'&&a.scene===state?.a?.scene).sort((a,b)=>a.time-b.time)
 function batch(){
   const a=pick();if(!a)return []
   if(state.inline)return api.S.cams.filter(c=>c.asset).map(c=>api.library.placement(api.asset(c.asset),c)).filter(Boolean)
   const list=photos().filter(v=>v.batch&&v.batch===a.batch||a.builtIn&&v.builtIn)
   if(!list.length)return [a]
   return list.sort((a,b)=>(a.camID||'').localeCompare(b.camID||''))
 }
 function versions(){
   const a=pick();if(!a)return []
   const linked=api.cam(state.camera)
   const c=linked&&(linked.asset===a.id||linked.history?.includes(a.id))?linked:api.S.cams.find(c=>c.asset===a.id||c.history?.includes(a.id))
   if(c?.history?.length)return c.history.map(api.asset).filter(v=>v&&api.assets().includes(v)).sort((a,b)=>a.time-b.time)
   return a.identity?photos().filter(v=>a.identity===v.identity):[a]
 }
 const hasModel=()=>!!(pick()?.pose&&api.model.hasMesh?.(api.S)&&(state?.inline||pick()?.scene===api.S.id))
 function available(){return !!(pick()?.lineURL||hasModel())}
 const graded=()=>!!api.media.hasLook?.(contextual(pick()))
 const baseLayer=()=>graded()?'rgb':'raw'
 function layers(){
   const a=pick()
   const rows=['raw']
   if(a.depthURL)rows.push('depth')
   if(a.idURL)rows.push('id')
   if(a.voxelURL)rows.push('voxel')
   if(graded())rows.push('rgb')
   return rows
 }
 function layerMenu(anchor,download){
   const options=layers().map(k=>{
     const selected=state.layer===k
     const action=download?btn('vi:download:'+k,'下载'+label[k],'','layerName'):
       btn('vi:layer:'+k,'<span>'+label[k]+'</span>'+(selected?icon('check',14):''),'查看'+label[k],'layerName','aria-pressed="'+selected+'"')
     return '<div class="photoLayerRow">'+action+'</div>'
   }).join('')
   popup(download?'vi-downloads':'vi-layers',anchor,options,'photoLayers')
   const selected=api.pop.querySelector('[aria-pressed=true]')
   const box=anchor.closest('.qFile').getBoundingClientRect(),list=api.pop
   list.style.left=clamp(box.left,8,innerWidth-list.offsetWidth-8)+'px'
   if(box.top>list.offsetHeight+10)list.style.top=Math.round(box.top-list.offsetHeight-7)+'px'
   selected?.focus({preventScroll:true})
 }
 const at=(arr,x)=>{const i=state?.inline?arr.findIndex(v=>v.id===x.id&&v.camID===state.camera):-1;return i<0?arr.findIndex(v=>v.id===x.id):i}
 const passive=(allow)=>allow?'':'disabled'
 function mount(){
   const slot=$('#photoTools'),bar=root()?.querySelector('.viTools')
   if(!slot)return
   if(!state?.inline){slot.replaceChildren();return}
   if(bar)slot.replaceChildren(bar)
   slot.hidden=!!state.zen
 }
 const toolsRoot=()=>state?.inline&&$('#photoTools')?$('#photoTools'):root()
 function downloadState(){
   for(const b of toolsRoot().querySelectorAll('.qFile button'))b.disabled=pendingImage
 }
 function refreshTools(focus){
   const old=toolsRoot()?.querySelector('.viTools')
   if(!old)return
   old.outerHTML=fixedTools()
   downloadState()
   if(!state.inline)arrange()
   if(focus)toolsRoot().querySelector('[data-a="'+focus+'"]')?.focus({preventScroll:true})
 }
 function inspection(){
   const q=state
   if(!available()||q.look)return ''
   const spot=q.mode==='spot',key=spot?'size':'strength',name=spot?'聚光范围':'叠加透明度'
   const toggle=(k,t,hint)=>{
     const on=q.inspectOn&&q.mode===k
     return btn('vi:inspect:'+k,t,hint,'qEffect','aria-pressed="'+on+'"')
   }
   return '<div class="qInspect" role="group" aria-label="白模检查">'+
     toggle('spot','聚光','聚光 · 移动指针查看局部轮廓')+toggle('overlay','叠加','叠加 · 对照整张白模轮廓')+
     (q.inspectOn?'<label class="qAmount" data-tip="'+name+'">'+
        range('vi:'+key,q[key],spot?10:0,spot?65:100,1,name)+'<output>'+q[key]+'%</output></label>':'')+'</div>'
 }
 function fixedTools(){
   const a=contextual(pick()),q=state,collection=batch(),i=at(collection,a),choices=versions(),j=at(choices,a)
   const single=!q.inline
   const id=a.camID||String(i+1).padStart(2,'0')
   const step=(dir,arrow,tip,key,disabled)=>ib('vi:step:'+dir,arrow,tip+'|'+key,'viArrow',16,disabled?'disabled':'')
   const nav='<div class="qNav">'+step(-1,'chevron-left','上一张','←',i<=0)+
      '<span class="qNo">'+h(id)+'</span>'+'<span class="qName">'+h(a.name)+(q.layer==='depth'?' · '+h(a.depthSource||'参考深度'):'')+'</span>'+step(1,'chevron-right','下一张','→',i>=collection.length-1)+'</div>'
   const version=choices.length>1?btn('vi:versions','V'+(j+1)+chevron,'切换版本|↑ ↓','qVersions'):''
   const controls='<div class="qFile">'+ib('vi:save','download','下载'+label[q.layer],'',16)+
     (layers().length>1?btn('vi:downloads',chevron,'按图层下载','qDownloads','aria-haspopup="true"'):'')+
     btn('vi:layers',label[q.layer]+chevron,'选择图层','qLayer','aria-haspopup="true"')+'</div>'+
     inspection()+(q.compare!=='off'?btn('vi:compare','对比中','调整或退出照片对比','qActive'):'')+
     ib('vi:look','sliders-horizontal','调色',q.look?'on':'',16,'aria-pressed="'+q.look+'"')
   const end=(single?ib('vi:thumbs','gallery-horizontal','显示缩略图',q.thumbs?'on':'',16,'aria-pressed="'+q.thumbs+'"'):'')+ib('vi:expand',single?'minimize':'maximize',single?'返回工作区|F':'全屏查看|F','',15)+ib('vi:finish','x','退出查看|Esc','',16)
   return '<div class="viTools qFixed" role="group" aria-label="照片工具栏">'+nav+version+gap+
     '<div class="qActions">'+controls+'</div>'+gap+end+'</div>'
 }
 function frame(){
  const a=contextual(pick()),q=state
  return '<section class="viSpace '+(q.inline?'viInline':'viScreen')+(q.look?' withLook':'')+(q.zen?' viZen':'')+'">'+
   '<div class="viBoard" role="region" aria-label="照片检查">'+
    '<div class="viStack"><canvas class="viBase" data-ma-target="'+a.id+'"></canvas><div class="viDark"></div><canvas class="viAux"></canvas><canvas class="viOther"></canvas><div class="viLabel" hidden></div>'+
    '<div class="viDivider" hidden></div></div>'+fixedTools()+
    (!q.inline&&q.thumbs?'<div class="viThumbs">'+batch().map(m=>btn('vi:select:'+m.id,'<img alt="" src="'+h(m.url)+'"><span>'+h(m.camID||m.name)+'</span>',m.name,'viThumb '+(m.id===a.id?'isPicked':''))).join('')+'</div>':'')+
   '</div>'+(q.look?'<aside class="lookHolder"><div class="viLookBody">'+(api.media.lookPanel?.(a)||'')+'</div></aside>':'')+'</section>'
 }
 function replace(){
  const q=state
  if(!q||!pick())return
  if(!available()||q.look||q.compare!=='off')q.inspectOn=false
  if(!hasModel())q.inspect='lines'
  if(!layers().includes(q.layer))q.layer=baseLayer()
  const html=frame()
  if(q.inline){
    if(root())root().outerHTML=html
    else $('#stage').insertAdjacentHTML('beforeend',html)
    $('#stage').classList.add('viActive')
  }else if(api.dialogKind!=='viewer')showDialog('viewer','照片查看器',html,'','viDialog')
  else api.dlg.querySelector('.dlgBody').innerHTML=html
  mount()
  pendingImage=true
  downloadState()
  root().querySelector('.viBoard').insertAdjacentHTML('beforeend','<small class="viLoading" role="status">正在读取照片…</small>')
  const b=$('.viBoard')
  ro.disconnect();ro.observe(b);arrange()
  redraw().catch(api.handleError)
 }
 function arrange(){
  if(!state||!root())return
  const el=$('.viStack'),a=pick(),board=$('.viBoard'),w=board.clientWidth,b=board.clientHeight
  const ratio=a.width/a.height||16/9
  const thumbs=board.querySelector('.viThumbs')?.offsetHeight||0
  mount();const tools=toolsRoot().querySelector('.viTools')
  if(!state.inline)tools.style.bottom=thumbs+'px'
  const rh=Math.max(0,b-(state.inline?0:thumbs+tools.offsetHeight))
  const width=Math.min(w,rh*ratio)
  Object.assign(el.style,{width:width+'px',height:width/ratio+'px',top:rh/2+'px'})
  const dims=width+'@'+devicePixelRatio
  if(state.lastWidth!==dims&&state.inspectOn&&!pendingImage&&!pick().lineURL&&state.inspect==='lines'){
    state.lastWidth=dims
    redraw().catch(api.handleError)
  }
  state.lastWidth=dims
  board.classList.toggle('viWithThumbs',!state.inline&&state.thumbs)
 }
 const ro=new ResizeObserver(arrange)
 function compareDepth(original,candidate,options){
  if(state||review)finish()
  if(api.dlg.open)closeDialog()
  api.stop();api.finishMove()
  const active=openDepthReview(api,original,candidate,options,()=>{if(review===active)finish()})
  review=active
 }
 function finish(){
  if(review){
   const own=review.owns()
   review.dispose();review=null
   if(own)closeDialog()
   return
  }
  if(!state)return
  const wasInline=state.inline,back=state.fromLibrary
  clear();if(!wasInline&&api.dlg.open)closeDialog();if(back)api.library.open({keep:true})
  api.redraw()
 }
 function clear(){
  loadID++;pendingImage=false;ro.disconnect();root()?.remove();$('#stage').classList.remove('viActive');state=null;mount();hidePop()
 }
 function dialogClosing(k){
  if(k!=='viewer')return
  if(review){review.dispose();review=null}
  else if(state)clear()
 }
 function show(a,opts={}){
  if(!a?.url)return toastMsg('找不到对应照片')
  if(state||review)finish()
  if(api.dlg.open)closeDialog()
  api.stop();api.finishMove()
  state={a,camera:opts.camera||api.S.cams.find(c=>c.id===api.S.last&&c.asset===a.id)?.id||api.S.cams.find(c=>c.asset===a.id)?.id,fromLibrary:!!opts.fromLibrary,scene:api.S.id,inline:!!opts.inline,layer:opts.layer||'rgb',mode:'spot',size:32,fade:30,strength:65,
   inspect:'lines',compare:'off',other:null,amount:50,held:false,thumbs:true,zen:false,look:false,labels:false}
  state.inspectOn=false
  if(!opts.layer)state.layer=baseLayer()
  replace()
 }
 function layerSrc(a,kind){
  return ({rgb:a.url,raw:a.url,depth:a.depthURL,id:a.idURL,voxel:a.voxelURL})[kind]
 }
 async function image(a,kind){
  if(kind==='rgb'||kind==='raw'){
   const i=await imageOf(a)
   if(kind==='rgb'&&api.media.hasLook?.(a))return await api.media.color(i,a)
   return i
  }
  if(kind==='lines'&&a.lineURL)return imageOf({url:a.lineURL})
  if(['white','lines'].includes(kind)){
    if(!hasModel())return null
    const box=$('.viStack').getBoundingClientRect(),live=kind==='lines'
    const width=live?Math.round(box.width*devicePixelRatio):a.K?.width
    const height=live?Math.round(box.height*devicePixelRatio):a.K?.height
    return api.capture(a.pose,{pass:kind,layer:'geo',width:width||1280,height:height||720})
  }
  const url=layerSrc(a,kind)
  if(!url)return null
  return imageOf({url})
 }
 function paint(el,img){
   if(!img){el.width=1;el.height=1;return}
   el.width=img.naturalWidth||img.width;el.height=img.naturalHeight||img.height
   el.getContext('2d',{willReadFrequently:true}).drawImage(img,0,0)
 }
 async function redraw(){
  const k=++loadID,q=state,a=contextual(q.a)
  const [base,aux,other]=await Promise.all([image(a,q.layer),q.inspectOn?image(a,q.inspect):null,q.compare!=='off'&&q.other?image(api.asset(q.other),'rgb'):null])
  if(!state||k!==loadID||!root())return
  paint($('.viBase'),base);paint($('.viAux'),aux);paint($('.viOther'),other)
  $('.viLoading')?.remove();pendingImage=false
  downloadState()
  arrange();sync()
 }
 function refreshLook(){
   if(!state||!root())return
   const q=state
   if(!q.look)return
   const key=baseLayer(),a=contextual(q.a)
   if(q.layer!==key){q.layer=key;refreshTools()}
   const k=++loadID
   image(a,key).then(v=>{
      if(q===state&&q.a.id===a.id&&k===loadID&&root()){
        paint($('.viBase'),v)
        $('.viLoading')?.remove();pendingImage=false
        downloadState()
      }
   }).catch(api.handleError)
 }
 function sync(){
  if(!state||!root())return
  const q=state,z=$('.viStack'),line=q.inspect==='lines',isCompare=q.compare!=='off'&&q.other
  const strength=q.mode==='spot'?1:q.strength*.01
  const see=!!q.inspectOn&&!q.look&&!q.held&&!!(q.hover||q.mode==='overlay')&&!isCompare
  $('.viDark').style.opacity=see&&q.mode==='spot'&&line?.45*strength:0
  z.classList.toggle('aiming',q.inspectOn&&q.mode==='spot')
  const radius=q.size/100*z.clientHeight,range=(100-q.fade)+'%'
  const mask=q.mode==='spot'?'radial-gradient(circle '+radius+'px at '+(q.x||0)+'px '+(q.y||0)+'px, #000 '+range+', transparent 100%)':'none'
  Object.assign($('.viAux').style,{opacity:see?strength:0,maskImage:mask,webkitMaskImage:mask,mixBlendMode:line?'screen':'normal'})
  const o=$('.viOther'),div=$('.viDivider'),c=$('.viBase')
  o.hidden=!isCompare;div.hidden=!isCompare||q.compare!=='wipe'
  div.style.left=q.amount+'%'
  o.style.opacity=q.compare==='blend'?q.amount/100:1
  o.style.clipPath=q.compare==='wipe'?'inset(0 0 0 '+q.amount+'%)':'none'
  z.classList.toggle('side',!!isCompare&&q.compare==='pair')
  root().classList.toggle('viZen',q.zen)
  for(const n of all('[data-range^="vi:"]')){
   n.value=q[n.dataset.range.slice(3)]
   n.style.setProperty('--fill',(n.value-n.min)/(n.max-n.min)*100+'%')
   n.setAttribute('aria-valuetext',n.value+'%')
   if(n.nextElementSibling)n.nextElementSibling.textContent=n.value+'%'
  }
 }
 function menu(which,b){
  const q=state,a=q.a
  const choose=(k,items)=>'<div class="segments">'+items.map(([v,t])=>btn('vi:pick:'+k+':'+v,t,'',q[k]===v?'on':'')).join('')+'</div>'
  const slider=(k,t,min=0,max=100)=>row(t,range('vi:'+k,q[k],min,max,1,t)+'<output>'+q[k]+'%</output>','vwRange')
  let body=''
  if(which==='options'){
    body='<div class="vwHead"><b>视图选项</b>'+gap+ib('vi:reset','rotate-ccw','恢复显示设置','',14)+'</div>'+
     choose('inspect',hasModel()?[['lines','轮廓线'],['white','镂空']]:[['lines','轮廓线']])+
     (q.mode==='spot'?slider('fade','边缘柔化'):'')
  }else if(which==='compare'){
   const list=api.assets().filter(m=>m.kind==='photo'&&m.id!==a.id)
   body='<div class="vwHead"><b>照片对比</b></div>'+choose('compare',[['off','关'],['wipe','划像'],['pair','并排'],['blend','叠加']])+
      (list.length?sel('vi:other','对比照片',list.map(m=>[m.id,(api.scenes[m.scene]?.name||m.sceneName||'素材')+' · '+m.name+(m.camID?' '+m.camID:'')]),q.other):'<p class="note">库中没有其他照片</p>')+
      (['wipe','blend'].includes(q.compare)?slider('amount','比例'):'')
  }
  popup('vi-'+which,b,body,'settingsPop viMenu')
 }
 function followCamera(c){
   if(!state?.inline)return
   const a=api.asset(c?.asset)
   if(!a||state.scene!==api.S.id||!api.allowed(c)){
    clear();return
   }
   if(a.id===state.a.id&&c.id===state.camera)return
   state.camera=c.id;state.a=a;state.hover=false;state.compare='off';state.other=null
   if(!layers().includes(state.layer))state.layer=baseLayer()
   if(!available())state.inspectOn=false
   replace()
 }
 function validate(){
   if(!state?.inline)return
   const c=api.cam(state.camera)
   if(!c||!api.allowed(c)||!c.asset||api.S.id!==state.scene)clear()
   else if(state.a.id!==c.asset&&!state.versionPreview)followCamera(c)
 }
 function select(a,asVersion=false){
   if(!a||!state)return
   if(state.inline&&!asVersion){
    const c=(a.sourceID?api.cam(a.camID):null)||api.S.cams.find(c=>c.asset===a.id)
    if(c){state.versionPreview=false;api.recall(c.id);return}
   }
   if(!asVersion)state.camera=api.S.cams.find(c=>c.asset===a.id)?.id
   state.versionPreview=asVersion
   state.a=a;state.hover=false;state.compare='off';state.other=null
   if(!available())state.inspectOn=false
   replace()
 }
 function action(code,b){
  const [,a,k,value]=code.split(':')
  if(review&&a==='review')return review.action(k)
  if(review&&a==='finish')return finish()
  if(a==='open'||a==='depth')return show(api.asset(k),a==='depth'?{layer:a}:{})
  if(a==='input'){
    const url=api.asset(k)?.inputDepthURL
    if(!url)return
    if(state)finish()
    return showDialog('inputHistory','历史白模输入','<img class="inputHistory" alt="拍摄时的白模输入" src="'+h(url)+'">')
  }
  const q=state
  if(!q)return
  switch(a){
   case 'layers':case 'downloads':if(!pendingImage)return layerMenu(b,a==='downloads');return
   case 'download':{
     if(pendingImage||!layers().includes(k))return
     const a=contextual(q.a)
     toolsRoot()?.querySelector('.qDownloads')?.focus({preventScroll:true})
     return api.library.savePhoto(a,k)
   }
   case 'options':case 'compare':return menu(a,b?.isConnected?b:toolsRoot().querySelector('.qLayer'))
   case 'inspect':{
     if(!available())return
     const was=q.inspectOn,comparing=q.compare!=='off'
     q.inspectOn=!was||q.mode!==k
     q.mode=k;q.hover=false;q.held=false;q.compare='off'
     if(comparing)q.other=null
     refreshTools(code);sync()
     if(comparing||(!was&&q.inspectOn))redraw().catch(api.handleError)
     return
   }
   case 'goVersion':return select(versions()[Number(k)],true)
   case 'versions':return popup('viVersions',b,versions().map((m,i)=>option('vi:goVersion:'+i,'版本 '+(i+1),m.id===q.a.id?'check':'image')).join('')+'<hr>'+option('vi:compareHistory','对比版本…','columns-2'))
   case 'tune':return menu('options',toolsRoot().querySelector('.qEffect[aria-pressed=true]'))
   case 'pick':{
     q[k]=value
     if(k==='compare'&&!q.other)q.other=versions().filter(m=>m.id!==q.a.id).at(-1)?.id||api.assets().find(v=>v.kind==='photo'&&v.id!==q.a.id&&v.camID===q.a.camID)?.id||api.assets().find(v=>v.kind==='photo'&&v.id!==q.a.id)?.id
     replace()
     const isCompare=k==='compare'
     if(k==='compare'&&q.compare==='off')return
     return menu(isCompare?'compare':'options',toolsRoot().querySelector(isCompare?'[data-a="vi:compare"]':'.qEffect[aria-pressed=true]'))
   }
   case 'reset':Object.assign(q,{size:32,fade:30,strength:65,mode:'spot'});break
   case 'layer':
     if(!layers().includes(k))return
     q.layer=k;q.inspectOn=false;q.compare='off';q.other=null
     if(k!=='rgb')q.look=false
     replace()
     toolsRoot()?.querySelector('.qLayer')?.focus({preventScroll:true})
     return
   case 'finish':return finish()
   case 'select':return select(api.asset(k))
   case 'expand':{const copy={...q};finish();copy.inline=!q.inline;state=copy;break}
   case 'step':case 'version':{const list=a==='step'?batch():versions();return select(list[at(list,q.a)+Number(k)],a==="version")}
   case 'look':{
    q.inspectOn=false;q.look=!q.look;q.layer=baseLayer();q.compare='off'
    if(q.inline){const next={...q,inline:false};finish();state=next}
    break
   }
   case 'labels':q.labels=!q.labels;break
   case 'thumbs':q.thumbs=!q.thumbs;break
   case 'zen':q.zen=!q.zen;sync();return arrange()
   case 'save':if(pendingImage)return;return api.library.savePhoto(contextual(q.a),q.layer,$('.viBase'))
  }
  replace()
 }
 function input(el){
  if(!state)return
  if(el.dataset.range){state[el.dataset.range.slice(3)]=+el.value;sync()}
  else if(el.dataset.input==='vi:other'){state.other=el.value;redraw().catch(api.handleError)}
 }
 function init(){
  document.addEventListener('pointermove',e=>{
   const q=state;if(!q||!root())return
   const box=$('.viStack').getBoundingClientRect()
   const hover=!!e.target.closest('.viStack')
   if(q.dragging){q.amount=clamp(100*(e.clientX-box.left)/box.width,0,100);sync();return}
   if(!hover&&!q.hover)return
   q.hover=hover;q.x=e.clientX-box.left;q.y=e.clientY-box.top
   const text=$('.viLabel')
   if(q.labels&&hover&&q.layer==='id'){
    const c=$('.viBase'),rgb=c.getContext('2d').getImageData(q.x*c.width/box.width,q.y*c.height/box.height,1,1).data
    text.textContent='ID · '+[...rgb.slice(0,3)].map(v=>v.toString(16).padStart(2,'0')).join('');text.hidden=false
    Object.assign(text.style,{left:q.x+12+'px',top:q.y+8+'px'})
   }else text.hidden=true
   sync()
  })
  document.addEventListener('pointerdown',e=>{
   if(!state||!e.target.closest('.viStack'))return
   if(state.zen){state.zen=false;sync();arrange();return}
   if(state.compare==='wipe'){state.dragging=true;return}
   state.held=true;sync()
  })
  const release=e=>{if(state){
    const q=state

    q.held=false;q.dragging=false;if(e.type!=='pointerup')q.hover=false;sync()
  }}
  document.addEventListener('pointerup',release);document.addEventListener('pointercancel',release);window.addEventListener('blur',release)
  document.addEventListener('wheel',e=>{
    if(!state||!state.inspectOn||!e.target.closest('.viStack')||state.mode!=='spot')return
    e.preventDefault();state.size=clamp(Math.round(state.size*Math.exp(-e.deltaY*(e.ctrlKey?.012:.003))),10,65);sync()
  },{passive:false,capture:true})
 }
 function keyboard(e){
  if(review)return review.keyboard(e)
  if(state&&e.target.matches('.qAmount input')&&e.code.startsWith('Arrow'))return true
  if(!state||e.target.closest('.ma-look')&&e.code!=='Escape'||e.target.matches('input:not([type="range"]),textarea,select,[contenteditable]'))return false
  const a={Escape:'finish',ArrowLeft:'step:-1',ArrowRight:'step:1',ArrowUp:'version:-1',ArrowDown:'version:1',KeyZ:'zen',KeyF:'expand'}[e.code]
  if(a&&!e.metaKey&&!e.ctrlKey){e.preventDefault();action('vi:'+a)}
  return !e.metaKey&&!e.ctrlKey
 }
 function context(e){
   if(review)return true
   if(!state||!e.target.closest('.viBoard'))return false
   const a=pick()
   if(pendingImage)return true
   popup('viContext',{x:e.clientX,y:e.clientY},
     option('lib:copy:'+a.id,'复制图片','copy')+option('vi:save','下载当前图层','download')+
     (api.assets().some(m=>m.kind==='photo'&&m.id!==a.id)?option('vi:compare','照片对比…','columns-2'):'')+
     (state.layer==='id'?option('vi:labels',state.labels?'隐藏标签':'显示标签','type'):'')+
     (state.inspectOn?option('vi:tune','白模显示设置…','settings-2'):''))
   return true
 }
 return {init,mount,show,compareDepth,action,keyboard,context,input,finish,refreshLook,dialogClosing,followCamera,validate,get pendingImage(){return pendingImage},get depthAsset(){return state?.layer==='depth'?state.a.id:null},get opened(){return !!state||!!review}}
}
