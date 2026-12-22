import {autoPlacement} from './autoPlacement.js'
import {cameraTitle,cameraCaption} from './cameraName.js'
import {lensMM,outputOf} from "./core.js"
import {Vector3} from '@film/vendor/three.module.js'
import {clamp,vec,location,copy,samePose,qOf,coverageFor} from './core.js'
import {looking} from './space.js'
import {id} from './resources.js'
export default function create(api){
 const {$,all,ib,btn,h,icon,option,sep,gap,sel,tick,row,formInput,ok,pad,short,chevron,cam,eye,popup,toastMsg,render,remember,redraw,refreshScene,closeDialog,showDialog,asset,active}=api
 let rangeStart=null,clipboard=null,posePreview=null
 const openedPose=new Set(),valid=new WeakMap()
 const token=c=>api.S.id+'/'+(c?.identity||'')
 function resetTransient(){placement.cancel();rangeStart=null;posePreview=null;api.stage.cameraHandles?.(null)}
 const names={x:'X',y:'Y',z:'Z',yaw:'水平',pitch:'俯仰',roll:'横滚',lens:'焦距'}
 const selected=c=>api.S.selectionSet.includes(c.id)&&api.S.selection.type==='cam'
 const refs=()=>api.S.cams.filter(c=>selected(c))
 const label=c=>c.id+'　'+cameraCaption(c)
 const missingDepth=c=>!!c.asset&&!asset(c.asset)?.exr
 const visible=c=>api.allowed(c)
 const depthAttr=c=>missingDepth(c)?'disabled':''
 const tag=(title,n,aux='')=>'<div class="sectionTitle">'+title+'<small>'+n+'</small>'+gap+aux+'</div>'
 function left(){
  const {S}=api
  return tag('机位',S.cams.length,ib('add','plus','从当前构图添加机位','cameraAdd',16,api.U.layer==='plan'?'disabled':''))+
   S.cams.map(c=>'<div class="item '+(selected(c)?'selected ':'')+(visible(c)?'':'muted')+'" data-cam="'+c.id+'">'+
     btn('st:select:'+c.id,'<span class="idx">'+c.id+'</span>'+icon(c.asset?'camera':'scan',15)+'<span class="trim">'+h(cameraCaption(c))+'</span>'+gap+(c.locked?icon('lock',12):''),'','itemName','aria-label="机位 '+c.id+' '+h(cameraCaption(c))+'" aria-pressed="'+selected(c)+'"')+
     ib('st:eye:'+c.id,visible(c)&&!missingDepth(c)?'eye':'eye-off',missingDepth(c)?'无空间深度':!S.refs&&c.asset?'参考组已隐藏':c.enabled?'隐藏机位':'显示机位','eye',14,depthAttr(c))+'</div>').join('')+
   (S.cams.length?'':'<p class="empty">在三维视图按 K 保存当前构图</p>')
 }
 function stripBar(){
   const n=refs().length
   return (n>1?btn('st:batch',icon('layers',14)+'已选 '+n+chevron,'操作所选机位','batchMenu'):'')+
     btn('st:auto',icon('scan-eye',15)+'<span>自动布置</span>','自动布置机位','newMove autoCam')+
     btn('moNew',icon('spline',15)+'<span>新建运镜</span>','新建运镜','newMove startMo')
 }
 function strip(){
   const {S,U}=api
   const fixed=(id,i,name,tip,attr='')=>btn(id,icon(i,17)+'<span>'+name+'</span>',tip,'fixedTile',attr)
   const rows=S.cams.slice()
   for(const pending of api.pipeline?.pendingShots?.()||[]){
     const index=rows.findIndex(row=>Number(row.pending?.number||row.id)>Number(pending.number))
     rows.splice(index<0?rows.length:index,0,{pending})
   }
   const textStart=api.atlas&&globalThis.window?.filmStudio===true&&!rows.length
   return '<div class="filmRow">'+fixed('pr:import','import','导入照片','导入照片|⌘I')+
    (textStart?fixed('job:textStart','type','文字生图','文字生图'):'')+'<div id="strip">'+rows.map(c=>{
    if(c.pending){
      const {id,number,preview,aspect,status,timer}=c.pending
      const img=/^data:image\/(jpeg|png);base64,/.test(preview)?'<img alt="" draggable="false" src="'+h(preview)+'">':icon('camera',20)
      return '<div class="tile pendingShot'+(84*aspect<86?' narrow':'')+'" style="width:'+Math.round(84*aspect)+'px" data-pending-shot="'+h(id)+'">'+
        btn('job:jobs',img+'<span class="num">'+h(number)+'</span><span class="queued" data-shot-status="'+h(number)+'">'+h(status)+'</span>'+timer,'当前取景 · 机位 '+number,'thumb')+'</div>'
    }
    const a=asset(c.asset),image=(a&&S.depthThumbnails?.includes(a.id)&&a.depthURL)||a?.url||api.thumbs.get(c.identity)
    const aspect=a?.width&&a?.height?a.width/a.height:outputOf(S).aspect
    const w=Math.max(1,Math.round(84*aspect))
    const state=api.pipeline?.phase?.(c)||(!c.asset?'待拍':'')
    const badge=api.atlas?'<span class="queued" data-shot-status="'+h(c.id)+'"'+(state?'':' hidden')+'>'+h(state)+'</span>':(!c.asset?'<span class="queued">待拍</span>':'')
    return '<div class="tile '+(selected(c)?'current ':'')+(visible(c)?'':'muted')+(w<86?' narrow':'')+'" style="width:'+w+'px" data-tile="'+c.id+'">'+
     btn('st:tile:'+c.id,(image?'<img alt="" draggable="false" src="'+h(image)+'">':icon('scan',20))+'<span class="num">'+c.id+'</span>'+badge+(api.pipeline?.shotTimer?.(c)||'')+(!visible(c)?'<i>'+icon('eye-off',18)+'</i>':''),'机位栏 '+c.id+' '+cameraCaption(c),'thumb','draggable="true" aria-pressed="'+selected(c)+'"')+
     '<div class="tools">'+ib('st:eye:'+c.id,visible(c)&&!missingDepth(c)?'eye':'eye-off',missingDepth(c)?'无空间深度':c.asset?(visible(c)?'停用参考':'启用参考'):(visible(c)?'排除出待拍':'恢复待拍'),'',13,depthAttr(c))+
     (c.asset?ib('lib:quick:'+c.asset+':'+c.id,'download','下载成片','',13):'')+ib('st:remove:'+c.id,'x','移除机位','',14)+'</div></div>'
   }).join('')+'</div>'+fixed('add','plus','加机位','添加待拍机位|K',U.layer==='plan'?'disabled':'')+'</div>'
 }
 function sync(){
   all('[data-cam],[data-tile]').forEach(el=>{
     const c=cam(el.dataset.cam||el.dataset.tile)
     const on=c&&selected(c)
     el.classList.toggle(el.dataset.cam?'selected':'current',!!on)
     el.querySelector('button')?.setAttribute('aria-pressed',String(!!on))
   })
   if(!api.S.movie){
    const s=$('#strip')?.scrollLeft||0
    const b=$('#dockBar .batchMenu')
    if(b||refs().length>1){api.dockHTML();$('#strip').scrollLeft=s}
   }
   if(api.U.right==='props')api.rightHTML()
   redraw()
 }
 function select(cid,e={}){
   api.leaveMotion?.()
   const {S}=api,c=cam(cid);if(!c)return
   let ids=new Set(S.selection.type==='cam'?S.selectionSet:[])
   if(e.shiftKey&&rangeStart&&token(cam(rangeStart.id))===rangeStart.token){
    if(!e.ctrlKey&&!e.metaKey)ids.clear()
    let a=S.cams.indexOf(cam(rangeStart.id)),b=S.cams.indexOf(c)
    S.cams.slice(Math.min(a,b),Math.max(a,b)+1).forEach(x=>ids.add(x.id))
   }else if(e.metaKey||e.ctrlKey){
     if(ids.has(cid))ids.delete(cid);else ids.add(cid)
     rangeStart={id:cid,token:token(c)}
   }else{ids=new Set([cid]);rangeStart={id:cid,token:token(c)}}
   S.selectionSet=[...ids];S.selection=ids.size?{type:'cam',id:ids.has(cid)?cid:S.selectionSet.at(-1)}:{type:'free'}
   if(!e.keepPanel)api.U.right='props'
   sync()
   for(let k of ['cam','tile'])$('[data-'+k+'="'+cid+'"]')?.scrollIntoView({block:'nearest',inline:'nearest'})
 }
 function section(t,body){return '<section class="ins"><div class="insTitle">'+t+'</div>'+body+'</section>'}
 function positionFields(p,readOnly=false,c=null){
  const labels=list=>'<div class="camFields">'+list.map(k=>'<label><span>'+names[k]+'</span>'+
    api.input('st:pose:'+k,short(p[k],4),names[k],'data-tip="'+(k==='lens'?(c?.asset?'已拍镜头 · 原始焦距（mm）':'焦距（mm）'):names[k]+(['x','y','z'].includes(k)?'（米）':'（度）'))+'" inputmode="decimal" type="number" step="any" '+(readOnly||c?.asset&&k==='lens'?'readonly':''))+'</label>').join('')+'</div>'
  return labels(['x','y','z'])+labels(['yaw','pitch'])+labels(['roll','lens'])
 }
 function permittedScale(cs){
  return api.stage.canScaleReferences?.(cs)?row('等比缩放', '<label class="propInput">'+api.input('st:pose:scale',short(cs.at(-1).scale||1,4),'空间参考等比缩放','type="number" step="any" min="0.00001"')+'<small>×</small></label>'):''
 }
 function inOrder(){
   const cs=refs(),primary=eye()
   return primary&&cs.includes(primary)?cs.filter(c=>c!==primary).concat(primary):cs
 }
 function validPct(f){
   if(!f?.d?.length)return '—'
   if(!valid.has(f.d)){
    const {d}=f
    let n=d===f._samples?f.pts?.cloudBounds?.positive:null
    if(n==null){
      n=0
      for(let i=0;i<d.length;i++)if(Number.isFinite(d[i])&&d[i]>0)n++
    }
    valid.set(f.d,n)
   }
   const n=valid.get(f.d)
   return '<span data-tip="'+n.toLocaleString('zh-CN')+' / '+f.d.length.toLocaleString('zh-CN')+' 像素">'+short(n/f.d.length*100,2)+'%</span>'
 }
 function inspector(){
  const {S}=api,c=eye()
  if(!c)return section('当前构图',positionFields(api.physical(),true))
  if(refs().length>1)return section('已选 '+refs().length+' 个机位',permittedScale(inOrder())+
    btn('st:visAll','切换显隐','','sub wide')+btn('st:copy','复制机位','复制机位|⌘C','sub wide')+btn('pr:exportSel','导出所选…','','sub wide')+btn('st:removeAll','移除所选机位…','','sub wide'))
  const a=asset(c.asset),f=api.frameFor(c)
  const title=icon('camera',15)+btn('st:rename:'+c.id,h(label(c)),'重命名机位 '+label(c)+'|F2','trim cameraName')
  const shot=a?btn('vi:open:'+a.id,'<img alt="" src="'+h(a.url)+'">'+icon('expand',15),'放大查看','propPhoto')+
    btn('ma:edit:'+c.id,icon('brush',15)+'修改照片','修改照片','editPhoto wide')+
    btn('lib:history:'+c.id,icon('history',14)+'历史版本'+gap+'<small>'+Math.max(1,c.history?.length||0)+'</small>'+icon('chevron-right',13),'查看历史版本','full'):'<p class="note">待拍机位</p>'
  let out=section(title,shot+
    btn('st:recall:'+c.id,icon('focus',14)+'回到机位','','full')+tick('st:eye:'+c.id,a?'启用空间参考':'加入待拍',visible(c)&&!missingDepth(c),'',missingDepth(c))+
    (!S.refs&&f?'<p class="note">父组「空间参考」已隐藏。</p>':'')+tick('st:lock:'+c.id,'锁定位姿',c.locked))
  out+='<details class="ctrlFold camSpatial" data-spatial="'+h(token(c))+'" '+(openedPose.has(token(c))?'open':'')+'><summary>'+icon('chevron-right',12)+'空间位置与姿态'+gap+'<small>'+short(c.pose.lens,2)+' mm</small></summary><div>'+
    positionFields(c.pose,c.locked,c)+permittedScale([c])+
    (c.locked?'':btn('st:rewrite:'+c.id,'以当前取景更新','','sub wide',a?'data-tip="只更新位置和旋转，保持原始标定"':''))+
    (a?.pose&&(!samePose(c.pose,a.pose)||(c.scale||1)!==(a.placementScale||1))?btn('st:restorePose:'+c.id,'恢复拍摄时的机位','','sub wide',c.locked?'disabled':''):'')+'</div></details>'
  if(a){
   const enabled=active().filter(x=>x.no!==c.id)
   const cov=coverageFor(enabled,f?.K||outputOf(S))(c.pose)
   const info=[['来源',a.source],['原始尺寸',a.width+' × '+a.height],['深度',a.depthSource||'无'],['种子',a.seed??'未记录'],['模型',a.model||'未记录']]
   out+=section('照片',row('有效深度像素',validPct(f))+row('机位覆盖',btn('ma:coverage:'+c.id,'<b>'+(cov==null?'—':Math.round(cov*100)+'%')+'</b>'+icon('chevron-right',12),'查看参考覆盖','valueBtn',f?'':'disabled'))+(f?btn('vi:depth:'+a.id,'<img class="depthThumb" src="'+a.depthURL+'" alt="">查看深度'+gap+icon('chevron-right',13),'','full'):'')+
     (api.atlas&&api.media?.depthLabel?btn('ma:depth:open:'+c.id,icon('refresh-cw',14)+'<span>'+api.media.depthLabel(c.id)+'</span>','','editPhoto wide',f?'':'data-render-action'):'')+
     '<details class="ctrlFold"><summary>'+icon('chevron-right',12)+'生成信息</summary><div>'+info.map(([k,v])=>row(k,'<span class="trim" title="'+h(v)+'">'+h(v)+'</span>')).join('')+
     (a.inputDepthURL?btn('vi:input:'+a.id,'查看历史白模输入','','sub wide'):'')+
     btn('job:reuse:'+c.id,'复用提示词','','sub wide')+(a.seed!=null?btn('job:seed:'+c.id,'复制原种子','','sub wide'):'')+
     (a.prompt?'<p class="note">'+h(a.prompt)+'</p>':'')+(a.enhanced?'<p class="note">'+h(a.enhanced)+'</p>':'')+'</div></details>')
  }
  return out
 }
 function addPose(p,s=api.S,name=null,reserved=null){
   // A restored scene may already occupy a reservation. In that case
   // keep the incoming result in the library instead of renumbering it.
   if(reserved&&s.cams.some(c=>Number(c.id)===Number(reserved)))return null
   const next=api.pipeline?.nextShotNumber?.(s)??s.next
   const no=reserved||pad(next),identity=id('cam')
   const c={id:no,identity,pose:copy(p),asset:null,src:null,name:String(name??'').trim(),history:[],locked:false,enabled:true}
   s.next=Math.max(next,Number(no)+1)
   const index=reserved?s.cams.findIndex(other=>Number(other.id)>Number(no)):-1
   if(index<0)s.cams.push(c)
   else s.cams.splice(index,0,c)
   return c
 }
 function add(source){
   const {S,U}=api
   if(U.layer==='plan'&&!source)return toastMsg('请切回三维视图后添加取景')
   api.stop();api.finishMove();remember(source?'复制机位':'添加待拍机位')
   const p=source?.pose||api.physical(),c=addPose(p,S,source?cameraTitle(source):null)
   Object.assign(c,{projection:source?.projection||U.projection,warp:source?.warp??U.warp,isoHeight:source?.isoHeight??U.isoHeight})
   if(!source){
    const im=api.capture(p,{width:320,height:Math.round(320/outputOf(S).aspect)})
    if(im)api.thumbs.set(c.identity,im.toDataURL('image/jpeg',.93))
    if(!S.movie){S.last=c.id;S.photoPose=copy(p)}
   }
   if(!S.movie)U.fold=false
   render();select(c.id)
   const available=api.pipeline?.availableShots?.()||api.staged()
   toastMsg(c.id+' 已加入待拍　·　'+(available.includes(c)?'共 '+available.length+' 个可拍':'同构图已有任务，暂不重复拍摄'))
 }
 function remove(cs){
   const items=cs.filter(c=>c&&!c.locked)
   if(!items.length)return toastMsg('请先解锁机位')
   api.confirm('移除 '+items.map(c=>c.id).join('、')+' 机位？','已拍照片仍会留在素材库。'+(cs.length>items.length?'已锁定机位将保留。':''),()=>{
     const {S}=api
     remember('移除机位');S.cams=S.cams.filter(c=>!items.includes(c))
     if(!cam(S.last))S.last=null
     if(!cam(S.preview))S.preview=null
     if(!cam(S.solo))S.solo=null
     S.selectionSet=[];S.selection={type:'free'}
     refreshScene()
   })
 }
 function visibility(cs){
   cs=cs.filter(c=>!missingDepth(c))
   if(cs.some(c=>c.asset&&!api.S.refs))return toastMsg('请先在场景物体里显示「空间参考」组')
   if(!cs.length)return
   remember('切换机位显隐')
   const on=cs.some(c=>!c.enabled)
   for(const c of cs)c.enabled=on
   refreshScene()
   if(api.dialogKind==='references')api.pipeline.refs()
 }
 function menu(cid,b,tile=false){
  const c=cam(cid);if(!c)return
  if(!tile&&!selected(c))select(cid)
  const common=option('st:rename:'+cid,'重命名','pencil')+option('st:copy:'+cid,'复制机位','copy','⌘C')
  const reshoot=tile&&c.asset&&api.atlas&&globalThis.window?.filmStudio===true
  const quote=reshoot&&api.pipeline.reshootQuote(cid)
  const shoot=quote?.busy?btn('job:jobs',quote.label+' · 查看','','option'):quote?btn('job:reshoot:'+cid,icon('rotate-cw',15)+'<span>重新拍摄 · '+quote.label+
    (quote.warning?'<small class="photoWarning">'+quote.warning+'</small>':'')+'</span>','','option reshoot',quote.confirm?'':'data-render-action'):option('job:reshoot:'+cid,'重新拍摄','rotate-cw')
  const depth=reshoot&&api.media?.depthLabel?btn('ma:depth:open:'+cid,icon('refresh-cw',15)+'<span>'+api.media.depthLabel(cid)+'</span>','','option',missingDepth(c)?'data-render-action':''):''
  const items=tile&&c.asset?shoot+depth+option('job:reuse:'+cid,'复用此照片的提示词','type')+option('lib:copy:'+c.asset+':'+c.id,'复制图片','copy'):
    common+(tile?'':option('st:focus:'+cid,'聚焦','focus','F')+option('st:lock:'+cid,c.locked?'解锁':'锁定',c.locked?'lock-open':'lock'))+'<hr>'+option('st:remove:'+cid,'移除机位…','trash-2','','danger')
  popup('st-'+cid,b,items)
 }
 function focus(cid){
  const c=cam(cid);if(!c)return
  select(cid)
  const v=vec(location(c.pose)),off=new Vector3(2.2,1.6,4.2).applyQuaternion(qOf(c.pose))
  api.U.showCams=true;api.applyFree(looking(v.clone().add(off),v,32));api.closeSheet()
 }
 function step(dir){
   const {S}=api,n=S.cams.findIndex(c=>c.id===S.last),target=S.cams[n<0?dir<0?S.cams.length-1:0:n+dir]
   if(target)api.recall(target.id)
 }
 function input(el,e){
  if(!el.dataset.input?.startsWith('st:pose:'))return
  const c=eye(),v=Number(el.value),k=el.dataset.input.split(':')[2]
  if(!c||c.locked||c.asset&&k==='lens'||el.readOnly||!Number.isFinite(v)||el.value.trim()==='')return
  if(k==='scale'){
    if(e.type==='change'&&(!api.stage.scaleReferences(inOrder(),v)))api.rightHTML()
    return
  }
  if(!(k in names))return
  const value=k==='lens'?lensMM(v):k==='pitch'?clamp(v,-89.99,89.99):v
  if(e.type==='input'){
    if(!posePreview||posePreview.c!==c||posePreview.k!==k)posePreview={s:api.S,c,k,from:c.pose[k]}
    c.pose[k]=value
    api.redraw();return
  }
  if(e.type!=='change')return
  if(posePreview?.c===c&&posePreview.k===k)c.pose[k]=posePreview.from
  posePreview=null
  if(c.pose[k]===value){api.redraw();return}
  remember('校正机位');c.pose[k]=value
  if(!c.asset)api.thumbs.delete(c.identity)
  api.changes.finish();refreshScene()
 }
 function cancelPose(){
  if(!posePreview)return
  const {c,k,from}=posePreview;c.pose[k]=from;posePreview=null;api.redraw()
 }
 const placement=autoPlacement(api,addPose)
 function dialogClosing(kind){if(kind==='autoCam')placement.cancel()}
 const canPaste=()=>clipboard?.project===api.project.id&&clipboard.items.length
 const copySet=c=>((!c||selected(c))&&refs().length?refs():c?[c]:[]).map(o=>copy({name:cameraTitle(o),explicitName:!!o.explicitName,pose:o.pose,projection:o.projection||'normal',warp:o.warp,isoHeight:o.isoHeight}))
 function copyCameras(c){
   const items=copySet(c);if(!items.length)return
   clipboard={project:api.project.id,items}
   toastMsg('已复制 '+items.length+' 个机位，可在同一工程粘贴')
 }
 function pasteCameras(items,duplicate=false){
   if(!items?.length)return
   api.leaveMotion();api.stop()
   const {S,U}=api
   remember(duplicate?'创建机位副本':'粘贴机位')
   const cs=items.map(o=>Object.assign(addPose(o.pose,S,o.name),{explicitName:o.explicitName,projection:o.projection,warp:o.warp,isoHeight:o.isoHeight}))
   S.selectionSet=cs.map(c=>c.id);S.selection={type:'cam',id:cs.at(-1).id}
   U.left='cam';U.fold=false;U.right='props';rangeStart={id:cs.at(-1).id,token:token(cs.at(-1))}
   api.changes.finish();render()
   for(const key of ['cam','tile'])$('[data-'+key+'="'+cs.at(-1).id+'"]')?.scrollIntoView({block:'nearest',inline:'nearest'})
   toastMsg('已添加 '+cs.length+' 个待拍机位')
 }
 function cameraShortcut(e){
   if(!e.metaKey&&!e.ctrlKey||e.altKey||e.shiftKey||api.S.movie&&api.U.left!=='cam')return false
   const {S,U}=api
   if(e.target.closest('input,textarea,select,[contenteditable],.viSpace,#photoTools,.mo-inspector,.moHost,.mo-timeline'))return false
   if(e.code==='KeyV'&&U.left==='cam'&&canPaste()&&!S.movie&&(S.selection.type!=='model'||e.target.closest('#leftBody'))){pasteCameras(clipboard.items);return true}
   if(!refs().length||S.movie||!['KeyC','KeyD'].includes(e.code))return false
   // The browser also uses Cmd/Ctrl+D. Consume the key only in the selected-camera context.
   if(e.code==='KeyD')e.preventDefault?.()
   if(e.repeat)return true
   if(e.code==='KeyC')copyCameras()
   else pasteCameras(copySet(),true)
   return true
 }
 function action(code,b,e={}){
  const [,a,v]=code.split(':'),{S,U}=api,c=cam(v)
  if(a==='select'||a==='pin'||a==='tile'){
    if(e.metaKey||e.ctrlKey||e.shiftKey)return select(v,e)
    if(a==='tile'&&(e.detail>1||e.recall)&&c.asset)return api.viewer.show(asset(c.asset),{inline:true,camera:c.id})
    if(a==='pin'){api.leaveMotion();return select(v,e)}
    if(a==='select'&&e.detail>1)return
    return api.recall(v)
  }
  if(a==='recall')return api.recall(v)
  if(a==='auto')return placement.open()
  if(a==='plan')return placement.run()
  if(a==='copy')return copyCameras(c)
  if(a==='duplicate')return pasteCameras(copySet(c),true)
  if(a==='paste'&&canPaste())return pasteCameras(clipboard.items)
  if(a==='remove')return remove([c])
  if(a==='eye')return visibility([c])
  if(a==='focus')return focus(v)
  if(a==='lock'){remember('机位锁定');c.locked=!c.locked;return render()}
  if(a==='rename')return showDialog('renameCam','重命名机位',formInput('camName','名称',cameraTitle(c),'placeholder="未命名" maxlength="70" autofocus'),ok('st:named:'+v,'确定'))
  if(a==='named'){
   const name=$('#camName').value.trim()
   remember('重命名机位');c.name=name;c.explicitName=!!name;closeDialog();return render()
  }
  if(a==='rewrite'&&!c.locked){
   const dest=copy(api.physical())
   const commit=()=>{
    if(api.S!==S||c!==cam(v)||c.locked)return
    remember('更新机位')
    if(c.asset){for(const k of ['x','y','z','yaw','pitch','roll'])c.pose[k]=dest[k]}
    else{c.pose=dest;c.projection=U.projection;c.warp=U.warp;c.isoHeight=U.isoHeight;api.thumbs.delete(c.identity)}
    refreshScene()
   }
   return c.asset?api.confirm('校正 '+v+' 机位？','照片平面与点云会随相机一起移动，保留原始标定。',commit):commit()
  }
  if(a==='restorePose'&&!c.locked){remember('恢复原始位姿');c.pose=copy(asset(c.asset).pose);c.scale=asset(c.asset).placementScale||1;refreshScene();return}
  if(a==='batch')return popup('multi',b,option('st:visAll','切换显隐','eye','H')+option('st:copy','复制机位','copy','⌘C')+option('pr:exportSel','导出所选…','download')+option('st:removeAll','移除所选机位…','trash-2'))
  if(a==='visAll')return visibility(refs())
  if(a==='removeAll')return remove(refs())
 }
 function context(e){
   const pin=e.target.closest('.pin'),c=e.target.closest('[data-cam]'),tile=e.target.closest('[data-tile]')
   const where={x:e.clientX,y:e.clientY}
   if(!pin&&!c&&!tile){
     const view=e.target.closest('#view')
     if(view&&!api.viewer.opened){
       const rect=view.getBoundingClientRect(),hit=api.stage.frameAt(e.clientX-rect.left,e.clientY-rect.top)
       if(hit){menu(hit,where);return true}
     }
     if(api.U.left==='cam'&&e.target.closest('#leftBody')&&canPaste()){
      popup('pasteCams',where,option('st:paste','粘贴机位','clipboard','⌘V'));return true
     }
     return false
   }
   menu(c?.dataset.cam||tile?.dataset.tile||pin?.dataset.a.split(':').at(-1),where,!!tile)
   return true
 }
 function keyboard(e){
   if(api.S.selection.type!=='cam'||api.S.movie&&e.target.closest('#dockBody'))return false
   if(e.code==='KeyH'&&!e.metaKey&&!e.ctrlKey&&!e.repeat)return visibility(refs()),true
   if(e.code==='F2'&&eye())return action('st:rename:'+eye().id),true
   if((e.ctrlKey||e.metaKey)&&e.code==='KeyA'&&(api.U.left==='cam'||!api.S.movie)){
    api.S.selectionSet=api.S.cams.map(c=>c.id);sync();return true
   }
   if((e.code==='Delete'||e.code==='Backspace')&&!api.S.movie)return remove(refs()),true
   if(e.code==='Enter'&&eye()&&!eye().asset&&!eye().locked&&!e.target.matches('button'))return action('st:rewrite:'+eye().id),true
   if(e.code==='Enter'&&eye()&&e.target.closest('.itemName'))return api.recall(eye().id),true
   return false
 }
 function update(){
   const s=api.S,cs=inOrder()
   if(s.selection?.type==='object'&&s.selection.id==='refs')cs.push(...s.cams.filter(c=>c.asset&&visible(c)))
   if(s.selection?.type==='object'&&s.selection.id.startsWith('batch-'))cs.push(...(api.model.referenceCams?.()||[]))
   const show=cs.length&&!s.movie&&api.U.showCams&&!api.viewer.opened&&cs.every(c=>visible(c)&&!c.locked)
   api.stage.cameraHandles(show?cs:null)
 }
 function init(){
  document.addEventListener('toggle',e=>{
    const el=e.target,k=el.dataset?.spatial
    if(k&&el.isConnected){if(el.open)openedPose.add(k);else openedPose.delete(k)}
  },true)
  document.addEventListener('keydown',e=>{
    if(e.code==='Escape'&&posePreview){
      e.stopImmediatePropagation();e.preventDefault()
      cancelPose();api.rightHTML()
    }
  },true)
  window.addEventListener('blur',()=>{if(posePreview){cancelPose();api.rightHTML()}})
  document.addEventListener('dragstart',e=>{
   const el=e.target.closest('[data-tile]');if(!el)return
   const c=cam(el.dataset.tile),a=asset(c.asset)
   if(!a){e.preventDefault();return}
   e.dataTransfer.setData('application/x-film-photo',a.id)
   const output=api.library.dragOutput(api.library.placement(a,c))
   if(output)e.dataTransfer.setData('DownloadURL',output.type+':'+output.name+':'+output.url)
   else{e.preventDefault();toastMsg('正在准备调色成片，请稍后再拖出')}
   e.dataTransfer.effectAllowed='copy'
  })
 }
 return {init,update,cancelPose,dialogClosing,cameraShortcut,resetTransient,left,strip,stripBar,inspector,action,select,add,addPose,step,context,keyboard,input,focus,remove,visibility,selected}
}
