import {keyLabel} from './keyLabels.js'
import {cameraTitle,cameraCaption} from './cameraName.js'
import {readURL,imageOf,toBytes,fromBytes,refFor,adoptPlacement} from './resources.js'
import {placedCamera,sceneDepthBytes} from './media-depth.js'
import {bytes,angles,qOf,vec,location,matrix} from './core.js'
import {Matrix4,Vector3,Quaternion,Euler} from '@film/vendor/three.module.js'
import {zipSync} from '@film/vendor/libs/fflate.module.js'

const desc={photo:'照片',splat:'Splat',video:'视频'}
const clean=s=>String(s||'').replace(/[\\/:*?"<>|\u0000-\u001f]/g,'_')
const dt=t=>new Date(t).toLocaleString('zh-CN',{hour12:false,year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit'})
const imgType=ext=>'image/'+(ext==='jpg'?'jpeg':ext)
export default function create(api){
 const {$,all,h,btn,ib,icon,option,sel,tab,tick,row,gap,sep,pad,formInput,ok,asset,assets,closeDialog,showDialog,popup,toastMsg,saveAs}=api
 let f={},ids=new Set(),last=null,visible=[],dragData=new Map(),rev=0,fromView=null
 const name=a=>[api.project.name,api.scenes[a.scene]?.name||a.sceneName,a.camID,a.camID&&a.kind==='photo'?cameraTitle(a):a.name].filter(Boolean).map(clean).join('_')
 function placement(a,c,scene=api.S){
   if(!c||!a)return a
   const shot=placedCamera(a,c)
   return {...a,pose:shot.pose,placedCamera:shot,name:cameraCaption(c),explicitName:!!c.explicitName,sceneName:scene.name,scene:scene.id,camID:c.id,identity:c.identity,lookScene:scene.id,sourceID:a.id}
 }
 const sourceName=a=>api.scenes[a.scene]?.name||a.sceneName||'未放置'
 const favorite=a=>api.project.favorites.includes(a.id)
 const refs=a=>Object.values(api.scenes).filter(s=>s.cams.some(c=>c.asset===a.id)||s.splat===a.id||s.cover===a.id||s.paths.some(p=>p.takes?.includes(a.id))||s.styleID===a.id||s.iterations?.some(r=>r.settings?.styleID===a.id)||api.media.reviewReferences?.(a,s)||assets().some(t=>t.kind==='video'&&t.scene===s.id&&t.snapshot?.cams?.some(c=>c.asset===a.id)))
 const size=a=>a.fileSize??(a.spz?.length*.75||0)+(a.exr?.length*.75||0)+(a.builtIn&&a.kind==='photo'?api.byId(a.originalNo)?.[a.light].length*.75:Math.round(a.url?.length*.75||0))
 function star(a){
   const p=api.project
   api.rememberLibrary('素材收藏','favorites')
   if(favorite(a))p.favorites=p.favorites.filter(k=>k!==a.id)
   else p.favorites.push(a.id)
   api.changes.finish()
 }
 async function savePhoto(a,layer='rgb',canvas){
  const data=await output(a,layer,canvas)
  await api.files.quickSave(data.blob,data.name,data.ext)
 }
 async function output(a,layer='rgb',canvas){
   const parts={depth:'深度',input:'白模输入',raw:'原图',id:'ID',currentID:'当前白模ID',white:'当前白模',voxel:'体素',exr:'米制深度'}
   const title=name(a)+(parts[layer]?'_'+parts[layer]:'')
   if(layer==='exr'){
     const c=a.placedCamera
     const depth=sceneDepthBytes(a,c&&c.scale!==1?api.frameFor(c):null,c)
     return {name:title,ext:'exr',blob:new Blob([depth],{type:'image/x-exr'})}
   }
   const image=layer==='rgb'&&api.media.hasLook?.(a)
   if(image||['currentID','white'].includes(layer)){
     const c=canvas||await api.media.color(await imageOf(a),a)
     return {name:title,ext:'png',blob:await new Promise((ok,fail)=>c.toBlob(b=>b?ok(b):fail(Error('无法导出当前画面'))))}
   }
   const url={depth:a.depthURL,input:a.inputDepthURL,id:a.idURL,voxel:a.voxelURL}[layer]||a.url
   const ext=layer==='rgb'||layer==='raw'?a.ext||'png':'png'
   return {name:title,ext,blob:new Blob([await readURL(url)],{type:imgType(ext)})}
 }
 function dragOutput(a){
   if(!api.media.hasLook?.(a))return {url:a.url,type:imgType(a.ext||'png'),name:name(a)+'.'+(a.ext||'png')}
   if(!a._img){imageOf(a).then(()=>dragOutput(a));return null}
   const canvas=api.media.color(a._img,a)
   const url=canvas.toDataURL('image/png')
   return {url,type:'image/png',name:name(a)+'.png'}
 }
 async function copy(a){
   const png=output(a).then(async result=>{
     if(result.blob.type==='image/png')return result.blob
     const im=await imageOf(a),c=document.createElement('canvas');c.width=a.width;c.height=a.height
     c.getContext('2d').drawImage(im,0,0)
     return new Promise(resolve=>c.toBlob(resolve))
   })
   try{
    await navigator.clipboard.write([new ClipboardItem({'image/png':png})])
    toastMsg('已复制成片')
   }catch{toastMsg('浏览器未允许写入剪贴板，可下载成片')}
 }
 function open(opts={}){
  if(!opts.keep){
   f={kind:'all',scene:'all',camera:'all',star:false,identity:null,layout:'grid',size:195,search:'',order:'desc',...opts}
   ids=new Set();last=null
  }
  const defaultCams=new Map()
  for(const a of assets())if(a.camID)defaultCams.set(a.camID,a.camID)
  const head='<div class="libTop">'+sel('lib:kind','素材类型',[['all','全部类型'],['photo','照片'],['video','视频'],['splat','Splat']],f.kind)+
  sel('lib:scene','来源场景',[['all','全部场景'],...Object.values(api.scenes).map(s=>[s.id,s.name])],f.scene)+
  sel('lib:camera','机位筛选',[['all','全部机位'],...[...defaultCams].sort().map(([k])=>[k,'机位 '+k])],f.camera)+
  btn('lib:fav',icon('star',14)+'收藏','只看收藏',f.star?'on':'')+ib('lib:order','arrow-down-up',f.order==='desc'?'最新在前':'最早在前')+
  '<label class="libSearch">'+icon('search',14)+'<input aria-label="搜索素材" placeholder="搜索" data-input="lib:search" value="'+h(f.search)+'"></label>'+gap+
  ib('lib:style:grid','layout-grid','网格',f.layout==='grid'?'on':'')+ib('lib:style:list','list','列表',f.layout==='list'?'on':'')+ib('lib:style:strip','gallery-horizontal-end','轮播',f.layout==='strip'?'on':'')+
  api.range('lib:size',f.size,120,420,10,'缩略图大小')+'</div>'
  const msg=f.resultIDs?'<div class="libFilter">当前渲染版本　'+btn('lib:clear','清除筛选'+icon('x',12))+'</div>':f.identity?'<div class="libFilter">机位历史　'+h(f.title)+'　'+btn('lib:clear','清除筛选'+icon('x',12))+'</div>':''
  showDialog('library','工程素材库',head+msg+'<div id="libResults" tabindex="0"></div>','<div id="libFoot"></div>','assetDlg')
  refresh()
 }
 function refresh(){
  if(!$('#libResults'))return
  visible=assets().filter(a=>!f.identity||(f.history?f.history.includes(a.id):a.identity===f.identity))
    .filter(a=>!f.resultIDs||f.resultIDs.includes(a.id))
    .filter(a=>f.kind==='all'||a.kind===f.kind)
    .filter(a=>f.scene==='all'||f.scene===a.scene||api.scenes[f.scene]?.cams.some(c=>c.asset===a.id))
    .filter(a=>f.camera==='all'||f.camera===a.camID)
    .filter(a=>!f.star||favorite(a))
    .filter(a=>[a.name,a.prompt,a.source,a.sceneName].join(' ').toLowerCase().includes(f.search.toLowerCase()))
    .sort((a,b)=>(f.order==='asc'?1:-1)*(a.time-b.time))
  ids=new Set([...ids].filter(k=>api.assets().some(a=>a.id===k)))
  const list=$('#libResults')
  list.className='libItems '+f.layout;list.style.setProperty('--assetWidth',f.size+'px')
  list.innerHTML=visible.map(a=>{
    const used=refs(a),adopted=f.history&&api.cam(f.cid)?.asset===a.id
    return '<article class="assetCard" data-asset="'+a.id+'" draggable="true">'+
     btn('lib:sel:'+a.id,'<div class="assetImage"><img loading="lazy" draggable="false" alt="" src="'+h(f.resultIDs&&api.S.depthThumbnails?.includes(a.id)&&a.depthURL||a.url)+'">'+
       '<span class="assetType">'+icon(({photo:'image',splat:'blend',video:'film'})[a.kind],13)+
       (a.kind==='splat'?'SPZ':a.kind==='video'?(a.duration?.toFixed(1)||'')+' s':a.camID||'RGB')+
       '</span>'+(adopted?'<span class="adopted">已采用</span>':'')+'</div>'+
       '<div class="assetCaption"><b class="trim">'+h(a.name)+'</b><small>'+h(sourceName(a))+' · '+dt(a.time)+'</small></div>',
       '','assetMain','aria-pressed="'+ids.has(a.id)+'"')+
     ib('lib:star:'+a.id,'star',favorite(a)?'取消收藏':'收藏',favorite(a)?'fav':'',14)+ib('lib:context:'+a.id,'ellipsis','素材操作','moreAsset',15)+'</article>'
  }).join('')||'<p class="empty">没有符合条件的素材</p>'
  footer()
 }
 function footer(){
  const q=$('#libFoot');if(!q)return
  const list=selected(),one=list.length===1?list[0]:null
  all('[data-asset]').forEach(e=>{const on=ids.has(e.dataset.asset);e.classList.toggle('chosen',on);e.querySelector('.assetMain').setAttribute('aria-pressed',on)})
  const eligible=one?.kind==='photo'&&f.identity&&api.cam(f.cid)?.asset!==one.id
  q.innerHTML=btn('pr:import',icon('image-plus',15)+'导入')+btn('lib:manage','管理'+icon('chevron-down',12),'素材管理','','aria-haspopup="true"')+sep+
    '<small>已选 '+ids.size+' · 当前 '+visible.length+'</small>'+gap+
    (eligible?btn('lib:adopt:'+one.id,'恢复此版本','','sub'):'')+
    (one?btn('lib:open:'+one.id,'查看','','sub'):'')+
    (list.length?ib('lib:removeMany','trash-2','删除已选','','15'):'')+
    (list.length&&list.every(a=>a.kind==='photo')?btn('lib:add','加入当前场景','','sub'):'')+
    btn('lib:export','导出所选…','','primary',list.length?'':'disabled')
 }
 function selected(){return [...ids].map(asset).filter(Boolean)}
 function choose(key,e){
  if(e.detail>1)return view(key)
  const i=visible.findIndex(a=>a.id===key),j=visible.findIndex(a=>a.id===last)
  if(!(e.metaKey||e.ctrlKey))ids.clear()
  if(e.shiftKey&&j>=0)for(let a of visible.slice(Math.min(i,j),Math.max(i,j)+1))ids.add(a.id)
  else {if(ids.has(key))ids.delete(key);else ids.add(key);last=key}
  footer()
 }
 function view(key){
  const a=asset(key)
  if(!a)return
  fromView=api.dialogKind==='library'
  if(a.kind==='photo')return api.viewer.show(a,{fromLibrary:fromView})
  if(a.kind==='video')return api.player.open(a)
  return showSplat(a)
 }
 function showSplat(a){
   if(!a)return
   if(a.scene!==api.S.id){
    return api.confirm('在来源场景中查看？','将切换到「'+sourceName(a)+'」，保留原场景构图。',async()=>{
      if(!api.scenes[a.scene])return toastMsg('原场景已移除')
      await api.switchScene(a.scene);await api.viewbar.activate('splat',a.id)
    })
   }
   closeDialog();return api.viewbar.activate('splat',a.id)
 }
 function context(e){
  const card=e.target.closest('[data-asset],[data-splat]')
  if(!card)return false
  e.preventDefault()
  showMenu(asset(card.dataset.asset||card.dataset.splat),{x:e.clientX,y:e.clientY})
  return true
 }
 function showMenu(a,b){
   if(!a)return
   const used=refs(a),cmd=(key,label,ico)=>option('lib:'+key+':'+a.id,label,ico)
   let html
   const rm=cmd('remove',a.kind==='splat'?'删除…':'删除素材…','trash-2').replace('<button ',used.length&&a.kind==='photo'?'<button disabled title="请先解除场景引用" ':'<button ')
   if(a.kind==='splat')html=cmd('rename','重命名…','pencil')+cmd('spz','导出 SPZ…','download')+cmd('ply','导出 PLY…','download')+'<hr>'+rm
   else if(a.kind==='video')html=cmd('open','播放成片','play')+cmd('star',favorite(a)?'取消收藏':'收藏','star')+cmd('exportOne','导出…','download')+rm
   else html=cmd('open','查看照片','image')+cmd('place','加入当前场景','plus')+cmd('star',favorite(a)?'取消收藏':'收藏','star')+
     cmd('reuse','复用此照片的提示词','type')+cmd('exportOne','导出…','download')+'<hr>'+
     (used.length?cmd('refs','查看引用场景 · '+used.length,'layers')+rm.replace('<button ','<button disabled '):rm)
   popup('lib-menu-'+a.id,b,html)
 }
 async function dropItems(list,cleanup=false){
  const protectedAsset=a=>refs(a).some(s=>a.kind==='photo'||s.id!==api.S.id)
  const owned=list.filter(a=>!protectedAsset(a))
  const dropping=owned.filter(a=>!cleanup||!favorite(a))
  const count=dropping.length,skipped=list.length-count
  if(!count)return toastMsg(cleanup?'暂无可以清理的照片':'所选素材仍被场景引用，已保留')
  const names=dropping.map(a=>a.name).join('、')
  const total=(await Promise.all(dropping.map(async a=>a.url?.startsWith('blob:')&&!a.builtIn?(await readURL(a.url)).length+(a.exr?.length||0)*.75:size(a)))).reduce((m,v)=>m+v,0)
  const warn=dropping.some(a=>a.kind!=='photo'&&refs(a).length)?'会同时解除当前场景对该结果的引用。已抽取的照片和机位保留。':''
  const title=(cleanup?'清理':'删除')+' '+count+' 项素材？'
  api.confirm(title,names+'。'+warn+(skipped?'另保留 '+skipped+' 项。':'')+'预计释放 '+(total/1048576).toFixed(2)+' MB。'+(cleanup?'仅清理当前工程，无法撤销。':keyLabel('可用 ⌘Z 撤销。')),()=>{
    if(dropping.some(a=>protectedAsset(a)||cleanup&&favorite(a)))return toastMsg('引用或收藏状态已变更，已取消操作')
    if(!cleanup)api.rememberLibrary('删除素材','hidden')
    const set=new Set(dropping.map(a=>a.id))
    for(const a of dropping){
      if(a.kind==='splat'&&api.S.splat===a.id){api.S.splat=null;if(api.U.layer==='splat')api.U.layer=api.viewbar.best3d()}
      if(a.kind==='video')api.S.takes=(api.S.takes||[]).filter(k=>k!==a.id)
      if(a.kind==='video')for(const p of api.S.paths){if(p.selected===a.id)p.selected=null;p.takes=p.takes?.filter(k=>k!==a.id)||[]}
    }
    if(cleanup)api.project.files=api.project.files.filter(k=>!set.has(k))
    else api.project.hidden.push(...set)
    api.changes.finish();api.render();open({keep:true})
  })
 }
 function restore(a){
   const c=api.cam(f.cid);if(!a||!c)return
   if(c.locked)return toastMsg('请先解锁机位')
   api.remember('恢复照片版本');adoptPlacement(c,a)
   closeDialog();api.refreshScene();api.recall(c.id)
 }
 function action(code,b,e){
  const [,k,key,camKey]=code.split(':'),a=asset(key)
  switch(k){
   case 'browse':case 'clear':return open()
   case 'return':return open({keep:true})
   case 'history':{const c=api.cam(key);return open({identity:c.identity,cid:key,history:c.history,title:c.name})}
   case 'sel':return choose(key,e)
   case 'open':return view(key)
   case 'context':return showMenu(a,b)
   case 'star':star(a);return refresh()
   case 'fav':f.star=!f.star;return open({keep:true})
   case 'style':f.layout=key;return open({keep:true})
   case 'order':f.order=f.order==='desc'?'asc':'desc';return open({keep:true})
   case 'manage':{
     const allSelected=visible.length&&visible.every(item=>ids.has(item.id))
     const select=visible.length?option('lib:all',allSelected?'取消全选':'全选当前结果','square-dashed',allSelected?'':'⌘A')+'<hr>':''
     return popup('lib-manage',b,select+option('lib:clean','清理工程中未使用的照片…','trash-2','','danger'))
   }
   case 'all':if(visible.every(a=>ids.has(a.id)))visible.forEach(a=>ids.delete(a.id));else visible.forEach(a=>ids.add(a.id));return footer()
   case 'quick':return savePhoto(placement(a,camKey?api.cam(camKey):null))
   case 'copy':return copy(placement(a,camKey?api.cam(camKey):null))
   case 'exr':return savePhoto(placement(a,camKey?api.cam(camKey):null),'exr')
   case 'place':case 'add':return api.files.place(k==='place'?[a]:selected())
   case 'adopt':return restore(a)
   case 'reuse':closeDialog();return api.pipeline.reuse(a)
   case 'refs':return showDialog('usage','引用场景',refs(a).map(s=>btn('pr:switch:'+s.id,h(s.name)+gap+icon('chevron-right'),'','full')).join(''),btn('lib:return','返回素材库'))
   case 'remove':case 'removeMany':return dropItems(a?[a]:selected())
   case 'clean':return dropItems(assets().filter(a=>a.kind==='photo'),true)
   case 'rename':return showDialog('assetRename','重命名',formInput('assetName','名称',a.name,'autofocus'),ok('lib:renamed:'+key,'保存'))
   case 'renamed':{let n=$('#assetName').value.trim();if(!n)return;a.name=n;a.explicitName=true;closeDialog();return open({keep:true})}
   case 'spz':return saveAs(new Blob([toBytes(a.spz)]),name(a),'spz')
   case 'ply':{const blob=awaitablePly(a);return blob}
   case 'export':case 'exportOne':return api.files.exportBox(a?[a]:selected())
  }
 }
 async function awaitablePly(a){saveAs(await api.stage.splats.ply(a),name(a),'ply')}
 function input(el,e){
  if(api.dialogKind!=='library')return
  const k=(el.dataset.input||el.dataset.range).split(':')[1]
  if(k==='search'&&f.search===el.value)return
  f[k]=el.value;refresh()
 }
 function init(){
   document.addEventListener('dragstart',e=>{
    const card=e.target.closest('[data-asset]');if(!card)return
    const a=asset(card.dataset.asset);if(!a||a.kind!=='photo')return
    e.dataTransfer.setData('application/x-film-photo',a.id)
    const d=dragOutput(a);if(d)e.dataTransfer.setData('DownloadURL',d.type+':'+d.name+':'+d.url)
   })
   document.addEventListener('keydown',e=>{
    if(api.dialogKind!=='library'||e.target.matches('input,textarea,select'))return
    if((e.metaKey||e.ctrlKey)&&e.code==='KeyA'){e.preventDefault();ids=new Set(visible.map(a=>a.id));footer()}
    if(e.code==='Enter'&&ids.size===1&&e.target.closest('[data-asset]')){e.preventDefault();view([...ids][0])}
   })
 }
 return {init,open,refresh,output,placement,action,input,savePhoto,dragOutput,context,showSplat,copy,refs,name,selected}
}
