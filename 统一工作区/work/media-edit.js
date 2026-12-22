import {persistAtlasResult} from './atlas-operation.js'
import {maskPNG} from './mask-png.js'
import {candidate as skyCandidate,packet as skyPacket,fingerprint} from './atmosphere.js'
import {syncViews,selectedRefs,redoIssue,redoView} from './local-sync.js'
import {toBytes,fromBytes} from './resources.js'
import {ensureReview,clearReview,pendingReviews,reviewSnapshot,reviewReferences,resolveReview,decodeMask,coded} from './media-queue.js'
import {zipSync} from '@film/vendor/libs/fflate.module.js'
import {coverageScene,evaluateCoverage} from '@film/coverage.js'
import {qOf,vec,location} from './core.js'
import {clamp,copy,nearestFormat} from './core.js'
import {atlasPhoto,gridForInput} from './atlas-input.js'
import {renderInputs,returnedCamera} from './atlas-render.js'
import {base64,encodeZ,decodeZ,readURL,grayDepth,calibration,adoptPlacement} from './resources.js'
import {scaleOf,rawSamples,sceneDepthBytes} from './media-depth.js'
import {canvas,copyPixels} from './media-grade.js'
import {projectMask,calibrated,countMask,rectMask,grow,line,paintMask,sameCenter,maskedDepth} from './media-projection.js'


const names={single:'修改单个视角',multi:'同步修改多个视角',world:'整场换景'}
const widthOf=x=>x.naturalWidth||x.width
const heightOf=x=>x.naturalHeight||x.height
const by=(s)=>document.querySelector(s)
const bin=async c=>new Promise((resolve,reject)=>c.toBlob(a=>a?resolve(a):reject(Error('无法写入画面')),'image/png'))
const asPNG=async c=>new Uint8Array(await (await bin(c)).arrayBuffer())
const bytes=s=>new TextEncoder().encode(s)
const txt=v=>bytes(JSON.stringify(v,null,2))
const pct=(n,d)=>d?(100*n/d).toFixed(1)+'%':'—'
const imageColor=(v)=>v.length===7&&/^#[0-9a-f]+$/i.test(v)?v:'#d8a15d'
export function blendRGB(before,after,mask,w,h,options){
 const out=copyPixels(before),W=out.width,H=out.height,c=out.getContext('2d',{willReadFrequently:true})
 const edit=copyPixels(after||before,W,H),b=edit.getContext('2d').getImageData(0,0,W,H)
 if(options?.enabled){
   const [r,g,z]=imageColor(options.hex).slice(1).match(/../g).map(v=>parseInt(v,16)/255)
   const k=options.strength/100,amp=Math.pow(2,options.exposure),col=[r,g,z]
   for(let j=0;j<b.data.length;j+=4){
     const luma=(.2126*b.data[j]+.7152*b.data[j+1]+.0722*b.data[j+2])
     for(let c=0;c<3;c++)b.data[j+c]=amp*((1-k)*b.data[j+c]+k*1.22*col[c]*luma)
   }
 }
 const a=c.getImageData(0,0,W,H)
 for(let y=0;y<H;y++){
   const row=Math.floor((y+.5)*h/H)*w
   for(let x=0;x<W;x++){
    const m=mask[row+Math.floor((x+.5)*w/W)]
    if(!m)continue
    let j=(y*W+x)*4
    a.data[j]=b.data[j];a.data[j+1]=b.data[j+1];a.data[j+2]=b.data[j+2];a.data[j+3]=b.data[j+3]
   }
 }
 c.putImageData(a,0,0);return out
}
export function depthFor(item,shape,mask){
 const {asset,frame}=item,k=asset.K||frame?.K
 const placementScale=scaleOf(item.cam)
 const inherited={placementScale,exr:asset.exr,depthURL:asset.depthURL,K:k,depthSource:asset.exr?'沿用原图 · '+asset.name:asset.depthSource,confidence:asset.confidence}
 if(!shape)return inherited
 const raw=rawSamples(asset,frame,item.cam)
 if(!raw||!k||raw.length!==mask?.length)return {depthSource:'改图未附深度'}
 const d=maskedDepth(raw,mask)
 if(item.receivedDepth){
   if(item.receivedDepth.length!==d.length)throw Error('导入深度与原始网格不一致。')
   // Returned images and white-model measurements use scene metres. The
   // untouched exterior and the adopted version still share the source units.
   for(let i=0;i<d.length;i++)if(mask[i])d[i]=item.receivedDepth[i]/placementScale
 }
 if(!d.some(v=>v>0))return {depthSource:'选区覆盖全部有效深度'}
 return {placementScale,K:k,d,exr:base64(encodeZ(d,k.width,k.height)),depthURL:grayDepth(d,k.width,k.height),depthSource:item.receivedDepth?'罩内导回 EXR · 罩外沿用原图':'罩内留空 · 罩外沿用原图'}
}
function initItem(c,api){
 const a=api.asset(c.asset)
 let frame=null;try{frame=api.frameFor(c)}catch{}
 const k=frame?.K??a.K
 const w=k?.width||a.width,h=k?.height||a.height
 return {id:c.id,name:c.name,cam:copy(c),asset:a,frame,w,h,mask:new Uint8Array(w*h),depthMask:null,rects:[],history:[],base:null,projected:null,expanded:0,pick:'pending',included:false,changed:false}
}
function sampleAsset(api,item,mode){
 const f=item.asset,orig=f.originalNo
 if(!orig||f.detachedSample||!(f.builtIn||f.originalNo&&f.matchSource))return null
 const source=api.byId(orig)
 const url=source?.src?.[mode]
 if(!url)return null
 const known=api.asset(mode+'-'+orig)
 return {url,width:known?.width||(mode==='night'?2560:1280),height:known?.height||(mode==='night'?1440:720),ext:mode==='night'?'png':'jpg',originalNo:orig,matchSource:true,light:mode}
}
export default function createEditor(api){
 const {btn,ib,h,icon,gap,sel,row,range,tick,toastMsg}=api
 let E=null,drag=null,serial=0,initDone=false,closing=false
 const studio=!!api.editTransfer
 const badge=()=>E.timed?api.jobClock?.html(E.timed)||'':''
 const follow=session=>job=>{if(session===E&&active()){E.timed=job;refresh()}}
 const unified=()=>studio&&!world()
 const active=()=>E&&by('.ma-editor-body')&&api.dlg?.open
 const localCam=()=>E.items.get(E.id)
 const hero=()=>E.items.get(E.main)
 const multi=()=>E.mode==='multi',world=()=>E.mode==='world'
 const all=()=>Array.from(E.items.values())
 const visible=()=>E.mode==='single'?[hero()]:all()
 const inputItems=()=>world()?all().filter(v=>v.included&&v.match):multi()?all().filter(v=>v.included&&countMask(v.mask)):[hero()].filter(v=>countMask(v.mask))
 const tone=()=>E.kind==='color'
 const sampleTitle=()=>E.light==='night'?'夜景':'日景'
 function edit(camID,mode='single',frozen=null){
  const list=frozen?.cams||api.S.cams
  const c=camID==null?list.find(v=>api.asset(v.asset)?.kind==='photo'):list.find(v=>v.id===camID)
  if(!c?.asset||api.asset(c.asset)?.kind!=='photo'||!api.asset(c.asset)?.url)return toastMsg('请先选择一张已拍照片')
  api.stop();api.hidePop()
  const input=list.filter(c=>api.asset(c.asset)?.url&&api.asset(c.asset)?.kind==='photo'&&api.asset(c.asset).width&&api.asset(c.asset).height)
  if(!input.includes(c))return toastMsg('照片缺少尺寸信息，请先重新导入')
  const items=new Map(input.map(c=>[c.id,initItem(c,api)]))
  const a=api.asset(c.asset)
  E={sid:api.S.id,project:api.project?.id,items,id:c.id,main:c.id,mode:'single',kind:'color',step:'edit',
   light:(a.light||api.S.light)==='night'?'day':'night',tool:'rect',channel:'rgb',view:'before',overlay:true,
   split:50,brush:22,prompt:'',seed:api.S.seed??a.seed??42,locked:api.S.locked,ref:null,refCandidate:null,refMode:'image',showAll:false,
   color:{enabled:false,hex:'#d8a15d',strength:30,exposure:0},dest:'replace',destName:'',busy:false,candidates:[],pendingClose:false,selectRect:-1,proposed:0,revision:0,dirty:false}
  hero().included=true
  if(mode==='world'||mode==='multi'&&(!studio||frozen))setMode(mode)
  api.showDialog('ma-edit','修改照片 · '+c.id+'　'+c.name,'<div class="ma-editor-body"></div>','','ma-editor')
  refresh()
 }
 function setMode(mode){
   E.mode=mode;E.id=E.main;E.selectRect=-1;E.pendingClose=false;E.step='edit';E.channel='rgb';E.refCandidate=null
   E.view=world()?'compare':'before'
   E.dest=world()?'new':'replace'
   E.destName=api.S.name+' · '+(world()?sampleTitle():'修改')
   if(world()){
     for(let v of all()){
       v.match=v.worldFile||sampleAsset(api,v,E.light);v.included=!!v.match
     }
     if(!hero().match){const first=all().find(v=>v.match);if(first)E.id=first.id}
   }
 }
 function mark(item=localCam(),channel=E.channel){
   if(channel==='depth'&&!tone())return item.depthMask??=item.mask.slice()
   return item.mask
 }
 function undoable(item=localCam()){
  const m=mark(item)
  item.history.push({brush:item.brush?.slice(),mask:m.slice(),channel:E.channel,rects:copy(item.rects),expanded:item.expanded,changed:item.changed,maskSource:item.maskSource,defaultAll:item.defaultAll,included:item.included})
  E.dirty=true;E.revision++
 }
 function setMask(item,m){
   if(unified()){item.defaultAll=false;item.depthMask=null;item.maskSource='手动修正'}
   if(E.channel==='depth'&&!tone())item.depthMask=m
   else item.mask=m
   if(item.id===E.main&&E.proposed)E.stale=true
   item.expanded=0;item.changed=true
   item.included=countMask(item.mask)>0&&(!unified()||!item.excluded)
 }
 function restore(){
   const i=localCam(),s=i.history.pop()
   if(!s)return
   E.channel=s.channel;setMask(i,s.mask);i.rects=s.rects;i.brush=s.brush;i.expanded=s.expanded
   if(unified())Object.assign(i,{changed:s.changed,maskSource:s.maskSource,defaultAll:s.defaultAll,included:s.included})
   E.selectRect=-1;refresh()
 }
 function project(automatic=false){
   const base=hero()
   if(!countMask(base.mask))return toastMsg('先在主图上画出修改范围')
   if(!calibrated(base.frame))return toastMsg('主图缺少可用的深度与标定，仍可逐张手动画区')
   if(!unified()&&E.proposed&&all().some(i=>i!==base&&i.changed)&&!E.replaceMask){
     E.replaceMask=true;refresh();toastMsg('再次确认会覆盖其他机位已校正的选区');return
   }
   let n=0
   for(const v of all()){
    if(v===base)continue
    if(!calibrated(v.frame)){v.included=false;continue}
    const result=projectMask(base.frame,v.frame,base.mask)
    v.projected=result;v.base=result.mask.slice()
    if(unified()&&v.changed){
       if(v.included)n++
       continue
    }
    v.mask=result.mask.slice();v.maskSource='自动投影'
    v.depthMask=base.depthMask&&!tone()?projectMask(base.frame,v.frame,base.depthMask).mask:null
    v.rects=[];v.brush=v.mask.slice();v.included=result.pixels>0&&(!unified()||!v.excluded);v.changed=false;v.expanded=0;v.history=[]
    if(v.included)n++
   }
   if(automatic){E.proposed=1;E.stale=false;return}
   E.id=E.main;E.channel='rgb';E.view=unified()&&base.file?'compare':'before';E.proposed=1;E.stale=false;E.replaceMask=false;E.overlay=E.view==='before';E.dirty=true;E.selectRect=-1
   refresh();toastMsg('已选 '+n+' 个其他机位，手动选区已保留')
 }
 const chip=(dest,label,selected,extra='')=>btn('ma:ed:'+dest,label,'',selected?'on':'','aria-pressed="'+selected+'" '+extra)
 const lineID=i=>h(i.id)+'　'+h(i.name)
 const action=(name,label,ico='',cls='',off=false)=>btn('ma:ed:'+name,(ico?icon(ico,14):'')+label,'',cls,off?'disabled':'')
 const ic=(name,i,label,cls='',off=false)=>ib('ma:ed:'+name,i,label,cls,15,off?'disabled':'')
 const rowSection=(title,body,post='')=>'<div class="ma-sec"><h3>'+title+gap+post+'</h3>'+body+'</div>'
 const choices=(arr,on,act)=>'<div class="ma-tabs">'+arr.map(([k,v,off])=>chip(act+':'+k,v,k===on,off?'disabled':'')).join('')+'</div>'
 const message=m=>'<p class="ma-note">'+h(m)+'</p>'
 const textfield=(label,key,value,extra='')=>'<label class="ma-textfield"><span>'+label+'</span><input data-input="ma:ed:'+key+'" value="'+h(value)+'" '+extra+'></label>'
 function switcher(){
   if(studio)return '<div class="ma-steps"><b>'+(world()?'整场换景':hero().file?'核对改图':'选择修改范围')+'</b>'+gap+
     (world()?'':!hero().file?action('mode:world','整场换景','layers','sub'):'')+'</div>'
   return '<div class="ma-steps">'+choices([['single','单机位'],['multi','多机位同步'],['world','整场换景']],E.mode,'mode')+gap+
   '<span class="ma-metric">'+icon('cloud-off',13)+' 本地编辑</span></div>'
 }
 function leftColumn(){
   const t=E.step==='review'?E.candidates.map(v=>v.item):visible()
   if(!multi()&&!world())return ''
   if(studio&&E.step==='review'){
     const full=t.every(i=>i.pick==='yes')
     return '<aside class="ma-ed-left"><div class="ma-list-title">机位'+gap+action(full?'none':'all',full?'取消全选':'全选','','',E.busy)+'</div><div class="ma-ed-list">'+
       t.map(v=>'<div class="ma-list-card '+(v.id===E.id?'selected':'')+'">'+
         btn('ma:ed:item:'+v.id,'<img alt="" src="'+h(v.candidate.url)+'"><div><b>'+h(v.id)+'</b><small>'+(v.id===E.main?'主图':v.pick==='yes'?'已选':'未选')+'</small></div>',v.name,'ma-list-pic')+
         ib('ma:ed:select:'+v.id,v.pick==='yes'?'square-check':'square',(v.pick==='yes'?'取消勾选 ':'勾选 ')+v.id,'ma-pick '+(v.pick==='yes'?'checked':''),18,'role="checkbox" aria-checked="'+(v.pick==='yes')+'" '+(E.busy?'disabled':''))+'</div>').join('')+'</div></aside>'
   }
   return '<aside class="ma-ed-left"><div class="ma-list-title">'+(E.step==='review'?'候选':world()?'原场景':'机位复核')+gap+'<small>'+t.length+' 张</small></div><div class="ma-ed-list">'+t.map(v=>{
     const pic=E.step==='review'?v.candidate.url:v.asset.url
     const status=E.step==='review'?({pending:'待选',yes:'采用',no:'不采用'})[v.pick]:world()?(v.worldFile?'手动导回':v.match?'同机位样例':'待导回'):
      v.id===E.main?'主图':v.changed?'已校正':!v.frame?'缺深度':v.projected?(v.projected.pixels?'有重叠':v.projected.occluded?'被遮挡':'未命中'):'待投影'
     return '<div class="ma-list-card '+(v.id===E.id?'selected':'')+'">'+
       btn('ma:ed:item:'+v.id,'<img alt="" src="'+h(pic)+'"><div><b>'+h(v.id)+'</b><small>'+status+'</small></div>',v.name,'ma-list-pic')+
       (E.step==='edit'?ic('include:'+v.id,v.included?'circle-check':'circle',v.included?'从本批排除':'加入本批',v.included?'checked':'',!world()&&v.id===E.main):'')+'</div>'
   }).join('')+'</div></aside>'
 }
 function reviewImage(i){return unified()&&i.editedID&&!i.useAtlas?api.asset(i.editedID):i.candidate}
 const localReview=()=>unified()&&multi()&&E.step==='review'
 const canRedo=i=>localReview()&&i!==hero()&&!!i.candidate
 const noResult=i=>unified()&&E.step==='edit'&&(!hero().file||i!==hero())
 function reviewOptions(i){
   if(!i.redo)i.redo={prompt:i.candidate.prompt||E.prompt||api.S.prompt||'',seed:String(i.candidate.editSeed??i.candidate.seed??E.seed??42),locked:!!E.locked}
   return i.redo
 }
 function stash(i){
   if(!canRedo(i))return
   i.versions??=[]
   const ix=i.versions.findIndex(v=>v.asset===i.candidate.id)
   const mask=coded(i.mask)
   const version={asset:i.candidate.id,mask,generated:ix>=0?i.versions[ix].generated:mask,redo:{...reviewOptions(i)}}
   if(ix<0)i.versions.push(version)
   else i.versions[ix]=version
 }
 function chooseVersion(i,delta){
   stash(i)
   const ix=i.versions.findIndex(v=>v.asset===i.candidate.id)
   const v=i.versions[ix+delta],candidate=api.asset(v?.asset)
   if(!v||!candidate?.url)throw Error('未找到该版本。')
   i.mask=decodeMask(v.mask,i.w*i.h);i.brush=i.mask.slice();i.rects=[];i.history=[];i.defaultAll=false
   i.redo={...v.redo};i.candidate=candidate;i.file={...candidate,saved:true}
   E.candidates.find(row=>row.item===i).candidate=candidate
   E.view='compare';E.status='';E.timed=null
   ensureReview(api,E)
 }
 function versionControl(i){
   if(!canRedo(i)||E.maskEdit||!(i.versions?.length>1))return ''
   const index=i.versions.findIndex(v=>v.asset===i.candidate.id)
   return '<div class="ma-versions" aria-label="候选版本">'+ic('prevVersion','chevron-left','上一个版本','',index<=0||E.busy)+
     '<span>'+(index+1)+' / '+i.versions.length+'</span>'+ic('nextVersion','chevron-right','下一个版本','',index===i.versions.length-1||E.busy)+'</div>'
 }
 function redoPanel(item){
   const refs=selectedRefs(E.candidates,item,E.main),opts=reviewOptions(item)
   const issue=E.forceNew?'来源机位已变化，无法在本批重新生成。':redoIssue(item,refs,!tone(),E.site)
   const cards=refs.map(({item:i,candidate})=>'<figure><img src="'+h(candidate.url)+'" alt="参考机位 '+h(i.id)+'"><figcaption>'+h(i.id)+(i===hero()?' 主图':'')+'</figcaption></figure>').join('')
   const off=E.busy?'disabled':''
   return rowSection('重新生成', '<div class="ma-refTitle">参考机位 <span>'+refs.length+' 张</span></div>'+
     (cards?'<div class="ma-reviewRefs">'+cards+'</div>':'')+
     action('editMask','编辑遮罩','paintbrush','sub wide',E.busy)+
     '<label class="ma-retryPrompt">提示词<textarea aria-label="重新生成提示词" data-input="ma:ed:redoPrompt" '+off+'>'+h(opts.prompt)+'</textarea></label>'+
     (tone()?message((E.site?.name||'Seedream')+' · 2K · 费用由站点结算。'):
       '<div class="ma-seed">'+textfield('种子','seed',opts.seed,'inputmode="numeric" '+off)+ic('redoLock',opts.locked?'lock':'lock-open',opts.locked?'解锁种子':'锁定种子',opts.locked?'on':'',E.busy)+'</div>')+
     (issue?message(issue):'')+
     btn('ma:ed:redo',icon('rotate-ccw',14)+(E.busy?'生成中…':tone()?'重新生成 · 1 张':'重新生成 · 60 积分'),'','primary wide',(!tone()?'data-render-action ':'')+(issue||E.busy?'disabled':'')))
 }
 function editMask(i){
   stash(i)
   E.maskEdit={mask:i.mask.slice(),rects:copy(i.rects),brush:i.brush?.slice(),defaultAll:i.defaultAll,
     changed:i.changed,included:i.included,maskSource:i.maskSource,history:i.history,view:E.view,overlay:E.overlay}
   i.history=[];i.brush??=i.mask.slice();i.maskSource='';i.defaultAll=false
   E.selectRect=-1;E.channel='rgb';E.view='before';E.overlay=true;E.tool='add';E.status=''
 }
 function closeMask(accept){
   const old=E.maskEdit,i=localCam()
   if(!old)return
   if(accept&&!countMask(i.mask))throw Error('请画出修改范围，或取消本次编辑。')
   const {view,overlay,...previous}=old
   if(!accept)Object.assign(i,previous)
   else {i.history=[];stash(i);ensureReview(api,E)}
   E.maskEdit=null;E.view=view;E.overlay=overlay;E.selectRect=-1
 }
 function progress(action){
   const text={submit:'正在提交…',wait:'正在生成…',output:'正在下载…'}[action]
   if(!text||!E?.busy)return
   E.status=text
   const el=by('#editStatus')
   if(el)el.textContent=text
 }
 async function redo(i){
   if(!canRedo(i)||E.maskEdit||E.forceNew||E.busy)return
   validCapture()
   const session=E,project=api.project,refs=selectedRefs(E.candidates,i,E.main)
   const issue=redoIssue(i,refs,!tone(),E.site)
   if(issue)throw Error(issue)
   const opts=reviewOptions(i)
   if(!tone()&&(!/^\d{1,19}$/.test(opts.seed)||BigInt(opts.seed)>9223372036854775807n))throw Error('种子应为 0 至 9223372036854775807 的整数')
   const seed=opts.locked?opts.seed:String(crypto.getRandomValues(new Uint32Array(1))[0])
   const prompt=opts.prompt.trim()
   if(!prompt)throw Error('请填写本机位的提示词。')
   stash(i)
   const approval=tone()?null:api.approveAction?.('atlasChisel',2,60)
   E.busy=true;E.status='正在准备…'
   const timer=E.timed=api.jobClock.begin('局部重做','机位 '+i.id,tone()?undefined:60)
   refresh()
   let result,added
   try{
     const scope=Object.create(api)
     if(tone()){
       const ticket=await api.seedream.authorize('local',[i.id],E.site.revision,'2K')
       scope.seedream={...api.seedream,generate:(body,...args)=>api.seedream.generate({...body,approval:ticket},...args)}
     }
     result=await redoView(scope,{item:i,refs,mainID:E.main,depth:!tone(),site:E.site,seed,prompt,approval,progress})
     if(session!==E||!active())throw Error('选片已关闭。')
     validCapture()
     const candidate=api.saveVersion(i.id,{...result.asset,editGroup:i.candidate.editGroup,batch:i.candidate.batch},{scene:E.sid,adopt:false})
     added=true
     timer.operation=candidate.operation
     i.candidate=candidate;i.file={...candidate,saved:true};i.redo={prompt,seed,locked:opts.locked}
     E.candidates.find(v=>v.item===i).candidate=candidate
     stash(i)
     E.view='compare';E.status=''
     api.jobClock.end(timer)
     ensureReview(api,E)
     const receipt=await persistAtlasResult(api,project,api.S,result.release&&timer.operation,result.release)
     if(!receipt.saved)E.status='新版本已收到，请保存工程。'
     else if(!receipt.released)E.status='结果已保存，重开工程时将重试清理本地回执。'
   }catch(err){
     if(result&&!added)URL.revokeObjectURL(result.asset.url)
     if(E===session)E.status=added?'新版本已保留，请核对保存状态。':(err.message||'生成失败。')+(err.resume?' 请先核对原任务，避免重复扣费。':'')
   }finally{
     api.jobClock.end(timer,'未完成')
     if(E===session){E.busy=false;refresh()}
   }
 }
 function centerColumn(){
   const item=localCam(),review=E.step==='review',hasDepth=!!(review?item.candidate?.depthURL:item.asset.depthURL)
   const choicesNow=E.maskEdit?[['before','原图']]:noResult(item)?
     [['before','原图'],...(hasDepth?[['depth','深度']]:[]),...(api.model?.hasMesh?.(api.S)?[['white','白模']]:[])]:
     [['before','原图'],['after',review?'候选':'效果'],['compare','对比'],['depth','深度',!hasDepth],['white','白模',!api.model?.hasMesh?.(api.S)]]
   const canPaint=(E.step==='edit'||E.maskEdit&&item!==hero())&&!world()&&!['compare','depth','white','ref'].includes(E.view)
   return '<div class="ma-ed-mid"><div class="ma-ed-status"><span class="trim">'+lineID(item)+'</span>'+gap+'<small>'+item.asset.width+' × '+item.asset.height+'</small></div>'+
     '<div class="ma-ed-stage" data-ma-drop="photo"><div id="ma-frame" class="'+(canPaint?'drawing':'')+'" style="--ma-split:'+E.split+'%;--ma-ratio:'+(item.asset.width/item.asset.height)+';aspect-ratio:'+item.asset.width+'/'+item.asset.height+'">'+
     '<canvas id="ma-img"></canvas><canvas id="ma-compare"></canvas><canvas id="ma-mask"></canvas><svg id="ma-rects" viewBox="0 0 1000 1000" preserveAspectRatio="none"></svg><div class="ma-divide"></div></div><span class="ma-stage-note"></span></div>'+
     '<div class="ma-ed-tools">'+choices(choicesNow,E.view,'view')+versionControl(item)+gap+
     (!world()&&!review?ic('overlay',E.overlay?'eye':'eye-off','显示修改区域',E.overlay?'on':''):'')+
     (E.view==='compare'?range('ma:ed:split',E.split,0,100,1,'分割位置'):'')+'</div></div>'
 }
 const onlineEdit=()=>api.atlas&&!multi()&&!tone()&&!world()
 function footer(){
   const review=E.step==='review',items=E.candidates.map(i=>i.item),n=items.filter(v=>v.pick==='yes').length,rest=items.filter(v=>v.pick==='pending').length
   if(E.maskEdit&&localCam()===hero())return '<div class="ma-ed-footer">'+gap+action('maskCancel','返回选片','','primary')+'</div>'
   if(E.maskEdit)return '<div class="ma-ed-footer">'+action('maskCancel','取消')+gap+action('maskDone','完成','','primary')+'</div>'
   if(studio&&review){
     return '<div class="ma-ed-footer">'+statusLine()+gap+
       action('finish',n?'应用 '+n+' 张':'仅存入素材库','','primary',E.busy)+'</div>'
   }
   if(studio&&world()&&!E.pendingClose)return '<div class="ma-ed-footer">'+gap+action('build','查看 '+inputItems().length+' 张换景图','','primary',E.busy||!inputItems().length)+'</div>'
   if(studio&&E.pendingClose)return '<div class="ma-ed-footer"><span>关闭会丢弃未应用的修改</span>'+gap+action('keep','留在此页')+action('exit','丢弃并关闭','','sub')+'</div>'
   if(E.pendingClose)return '<div class="ma-ed-footer"><span>'+(review&&rest?'还有 '+rest+' 张待选择':'关闭本次修改？')+'</span>'+gap+action('keep','继续'+(review?'选片':'编辑'))+(review?action('later','稍后选片','clock','sub'):'')+action('exit','放弃本次修改','','sub')+(review&&rest&&n?action('finishRest','其余不采用并结束','','primary'):'')+'</div>'
   if(unified()&&!review)return studioFooter()
   return '<div class="ma-ed-footer">'+action('leave','放弃')+(review?action('back','返回调整','undo-2')+action('later','稍后选片','clock'):E.step==='edit'&&E.previous?action('cancelAdjust','取消调整','undo-2'):'')+gap+
      (review?'<span class="ma-choice-count">采用 '+n+'　不采用 '+(items.length-rest-n)+'　待选 '+rest+'</span>'+action('finish',items.length===1?'采用当前版本':'确认并结束','','primary',E.busy):
       E.step==='confirm'?action('back','返回调整')+action('build','建立本地候选','',onlineEdit()?'sub':'primary',E.busy)+
        (onlineEdit()?action('atlas',E.busy?'Atlas 处理中…':'在线生成 · 50 积分','','primary',E.busy):''):
       (multi()&&E.id!==E.main?action('main','回到主图','focus'):'')+
       (!world()?action('package','导出修改包','download','sub',E.busy):'')+action('confirm','预览修改','arrow-right','primary',E.busy))+'</div>'
 }
 function inFile(label,item=localCam()){
   return '<input type="file" id="ma-photoFile" hidden accept="image/png,image/jpeg,image/webp"><input type="file" id="ma-depthFile" hidden accept=".exr">'+
     action('import',label,'file-up','sub wide')+
     (world()||tone()?'':action('importDepth',item.receivedDepth?'已导回深度 · 更换':'导回成图深度 EXR','layers','sub wide',!item.frame))+
     action('export','导出原图','download','full')
 }
 function referenceOptions(){
   const main=hero()
   const candidates=all().filter(v=>v!==main&&calibrated(v.frame)&&api.allowed(v.cam)&&v.w===main.w&&v.h===main.h&&!sameCenter(v.cam.pose,main.cam.pose))
   if(calibrated(main.frame))for(const v of candidates){
    if(v.overlap!==undefined||!v.frame.ref)continue
    const p=main.cam.pose
    v.overlap=evaluateCoverage(coverageScene([v.frame.ref]),{position:vec(location(p)),rotation:qOf(p),intrinsics:main.frame.K}).overlap
   }
   const visible=E.showAll?candidates:candidates.filter(v=>v.overlap!==0||E.ref===v.id||E.refCandidate===v.id)
   return rowSection('辅助参考',sel('ma:ed:reference','选择参考机位',[['none','选择其他机位'],...visible.map(v=>[v.id,v.id+' · '+v.name+(v.overlap==null?'':'　'+Math.round(v.overlap*100)+'%')])],E.refCandidate||E.ref||'none')+
     (E.refCandidate&&E.view==='ref'?choices([['image','机位'],['mask','覆盖']],E.refMode,'reference')+
       '<div class="ma-inline">'+action('refExit','取消选择','','sub')+action('refSet','选择该机位','','sub')+'</div>'+message('空格切换机位与覆盖，确认后用于本次修改。'):
       E.ref?row('已选辅助',action('refView',h(E.ref)+' · 预览','focus','sub'))+action('refClear','移除辅助参考','x','full'):'')+tick('ma:ed:allRefs','显示全部可选',E.showAll)+
     (candidates.length?'':message('需要不同位置且已启用的有效 RGBD 照片。')))
 }
 function instructions(){
  return rowSection('本次修改提示词','<textarea data-input="ma:ed:prompt" aria-label="本次修改提示词" placeholder="留空沿用场景描述" '+(E.busy?'disabled':'')+'>'+h(E.prompt)+'</textarea>'+
    (unified()&&E.promptSource?'<span class="ma-prompt-source ma-note">'+h(E.promptSource)+'</span>':'')+
    (!unified()||!tone()&&(multi()||!hero().receivedDepth)?'<div class="ma-seed">'+textfield('种子','seed',E.seed,'inputmode="numeric"')+ic('lock',E.locked?'lock':'lock-open',E.locked?'解锁种子':'锁定种子')+'</div>':'')+
    (api.atlas&&(!multi()||studio)&&!world()?action('compose',E.preparingPrompt?'正在增强…':'Atlas 增强提示词 · 20 积分','wand-sparkles','full',E.busy||!hero().file)+
      message('可选。使用导回的主图和当前文字，增强后仍可编辑。'):'')+
    (studio?'':action('codex','复制改图交接说明','copy','full')+message(api.atlas?(onlineEdit()?'导回改图并选好辅助机位后，可在预览页提交 Atlas。':'本模式使用本地合成。在线生成位于单个视角的「形状与遮挡」。'):'设定随修改包导出，原型不发出在线请求。')))
 }

 function selectionBlock(item){
    const m=mark(item),proj=item.projected
    return rowSection('选区',(!unified()&&!tone()?choices([['rgb','画面'],['depth','深度']],E.channel,'channel'):'')+
      '<div class="ma-ed-brush">'+ic('tool:rect','square-dashed','矩形框选',E.tool==='rect'?'on':'')+ic('tool:add','paintbrush','涂抹',E.tool==='add'?'on':'')+ic('tool:remove','eraser','擦除',E.tool==='remove'?'on':'')+
      gap+ic('undo','undo-2','撤销此机位选区','',!item.history.length)+ic('clear','trash-2','清空选区','',!countMask(m))+'</div>'+
      (E.tool==='rect'?'<div class="ma-brush-note"><span>拖动框选、移动或调边</span>'+ic('rectDelete','minus','删除所选矩形','',E.selectRect<0)+'</div>':
       row('笔刷',range('ma:ed:brush',E.brush,1,160,1,'笔刷半径')+'<output>'+E.brush+' px</output>'))+
      row('选区占比','<b id="ma-area">'+pct(countMask(m),m.length)+'</b>')+
      '<div class="ma-inline">'+action('full','全图','','sub')+action('regionGrow','扩张','','sub')+action('regionShrink','收缩','','sub')+sel('ma:ed:expand','调整像素',[[1,'1 px'],[4,'4 px'],[8,'8 px'],[16,'16 px'],[32,'32 px'],[48,'48 px'],[72,'72 px']],E.expand||8)+'</div>'+
      (E.channel==='depth'?action('linkMasks','恢复跟随画面','link','full'):'')+
      (unified()&&item.maskSource?message(item.maskSource):'')+
      (multi()&&!E.maskEdit?(item===hero()?unified()?message('主图修改后自动投影，保留其他机位的手动选区。'):action('project',E.replaceMask?'确认覆盖并重新投影':E.stale?'主图已变，重新投影':E.proposed?'重新投影到其他机位':'投影到其他机位','layers','sub wide',!calibrated(item.frame)):proj?message('主图投影命中 '+proj.pixels.toLocaleString()+' 像素。剔除前景遮挡 '+proj.occluded.toLocaleString()+' 点，未确认 '+proj.uncertain.toLocaleString()+' 点。')+
      action('restoreProjection','恢复自动选区','rotate-ccw','full'):message('可直接手动画区，或先返回主图计算投影。')):''))
 }
 function statusLine(){
   const text=E.status||(E.busy?(E.preparingPrompt?'正在增强…':'正在处理…'):E.timed?.elapsedMs!=null?(E.timed.error||E.timed.state==='未完成'?'未完成':'生成完成'):'')
   return '<span id="editStatus" class="ma-choice-count" role="status">'+h(text)+'</span>'+badge()
 }
 function studioFooter(){
   const main=hero(),ready=!!main.file,confirm=E.step==='confirm'
   const local=!multi()&&(tone()||main.receivedDepth)
   const submit=multi()?'sync':local?'build':'atlas'
   const label=multi()?(tone()?'同步 '+(inputItems().length-1)+' 个机位':'Atlas 同步并更新深度'):local?'建立候选':'Atlas 更新深度 · 50 积分'
   return '<div class="ma-ed-footer">'+(confirm?action('back','上一步','','sub',E.busy):action('leave','取消'))+
     gap+statusLine()+
     (confirm?action(submit,label,'','primary',E.busy):ready?
       (multi()&&hero()!==localCam()?action('main','回到主图','focus'):'')+(local?action('applyLocal','应用到机位 '+h(E.main),'','primary',E.busy):action('confirm','核对生成内容','arrow-right','primary',E.busy)):
       action('import','导回改图','file-up','primary',E.busy))+'</div>'
 }
 function studioPanel(item){
   const main=hero(),returned=!!main.file
   if(E.step==='confirm'){
     const list=inputItems(),n=list.length-1
     const detail=multi()?(tone()?(E.site?.name||'Seedream')+' · 2K · '+n+' 张，费用由站点结算。主图作为参考，每个机位另附自己的原片与灰度深度图。':
       'Atlas · '+(50+n*10)+' 积分。保留导回的主图，更新各机位选区内的深度。'):
       tone()?'保留原机位、镜头和深度。仅合成选区内的改图，无需生成。':
       main.receivedDepth?'仅使用选区内导回的深度，其他区域沿用原深度。':'提交辅助机位和改图到 Atlas。返回后可选择保留导回的画面或采用 Atlas 画面。'
     return rowSection('确认修改',row('主图','<b>'+h(main.id)+'</b>')+
       (multi()?row('同步至','<b>'+h(list.filter(i=>i!==main).map(i=>i.id).join('、'))+'</b>'):'')+
       message(detail)+(multi()&&tone()?action('site','站点设置','','sub wide',E.busy):''))
   }
   let s=selectionBlock(item)
   if(returned)s+=rowSection('应用范围',choices([['single','当前机位'],['multi','同步其他机位',all().length<2]],E.mode,'scope')+
     (multi()?message('查看左侧机位的投影选区，修正范围或取消勾选。'):''))
   if(item===main&&!returned){
     s+=rowSection('外部改图',action('handoff',E.task?'重新发送到 Codex 草稿':'在 Codex 中打开','arrow-up-right','primary wide',E.busy)+
       (E.task?message(E.task.opened?'草稿已打开。在 Codex 中补充要求并发送，回图后这里会自动显示对比。':'未能打开 Codex。可复制文件夹路径交给 Codex。')+
       action('folder','复制交接目录','copy','full')+action('stopWait','停止等待','','full'):
       message('可先框选要改的部分。草稿附原图、选区和已有深度的本地路径，由你发送。'))+
       '<input type="file" id="ma-photoFile" hidden accept="image/png,image/jpeg,image/webp">',
       ib('ma:ed:more','ellipsis','更多改图操作','',16,'aria-haspopup="true"'))
   }
   if(!returned)return s
   s+=rowSection('深度',tick('ma:ed:updateDepth','更新选区内的深度',!tone())+
      '<details class="ma-advice"><summary>何时更新深度？</summary>'+message(main.advice||'颜色和光照变化可沿用原深度。物体形状或遮挡变化时开启。')+'</details>'+
      (!tone()&&!multi()?'<input type="file" id="ma-depthFile" hidden accept=".exr">'+action('importDepth',main.receivedDepth?'已导入 EXR · 更换':'已有深度文件？导入 EXR','layers','full',!main.frame)+(main.receivedDepth?action('clearDepth','移除导入深度','','full'):''):''))
   if(!tone()&&!multi()&&!main.receivedDepth)s+=referenceOptions()
   s+=instructions()
   if(!multi()&&(tone()||main.receivedDepth))s+=rowSection('应用到',choices([['replace','当前场景'],['new','新建场景']],E.dest,'dest')+
      (E.dest==='new'?textfield('场景名称','destName',E.destName,'maxlength="70"'):message('仅替换选区内的内容，原片保留在机位历史中。')))
   if(item===main)s+=rowSection('改图',message(main.file.name)+
     '<input type="file" id="ma-photoFile" hidden accept="image/png,image/jpeg,image/webp">'+action('import','更换改图','file-up','sub wide')+
     action('discardFile','移除改图','x','full'))
   return s
 }
 function rightColumn(){
  const item=localCam()
  let s=''
  if(E.maskEdit){
    s=item===hero()?rowSection('主图遮罩',message('黄色为主图修改范围。')):selectionBlock(item)+action('resetMask','恢复上次生成的遮罩','rotate-ccw','sub wide')
  }else if(studio&&E.step==='review'){
    const sky=world()&&item.candidate.seedreamPhase&&hero().candidate?.seedreamPhase==='A'
    s=rowSection('机位 '+h(item.id)+((world()||multi())&&hero()===item?' · 主图':''),
      (sky?action('regenerate','重新生成 '+h(item.id)+' · 1 张','rotate-ccw','sub wide',E.busy||!E.site?.revision)+
        message(E.site?.revision?E.site.name+' · '+(item.candidate.seedreamSize||'2K')+' · 由站点计费，仅重做此图。':'请先配置 Seedream 站点。'):'')+
      (unified()&&item.editedID?choices([['external','导回图 + 新深度'],['atlas','Atlas 图 + 新深度']],item.useAtlas?'atlas':'external','resultRGB'):'')+
      action('saveCandidate','下载这张图','download','full'))
    if(canRedo(item))s+=redoPanel(item)
    else if(localReview())s+=action('editMask','查看遮罩','eye','sub wide',E.busy)
    s+=rowSection('应用到',(!E.forceNew?choices([['replace','当前场景'],['new','新建场景']],E.dest,'dest'):'')+
      (E.dest==='new'?textfield('场景名称','destName',E.destName,'maxlength="70"')+message('原场景保留。新场景中，未勾选的候选对应机位将留作待拍。'):message('只替换勾选的照片。原片保存在机位历史中。')))
    s+='<details class="ma-sec"><summary>照片信息</summary>'+message(item.candidate.source||'')+message(item.candidate.depthSource||'沿用原深度')+(item.candidate.seed!=null?message('种子 '+item.candidate.seed):'')+'</details>'
  }else if(E.step==='review'){
    const pick=item.pick
    s=rowSection('结果复核',message(world()?'对比原图与同机位换景图片。':tone()?'外观修改沿用原深度与机位。':'仅在选区内使用导回深度。没有导回的区域留空。')+
     (E.candidates.length>1?choices([['yes','采用'],['no','不采用']],pick,'pick')+action('all','全部采用','check-check','sub wide')+action('none','全部不采用','','sub wide'):'')+
     (unified()&&item.editedID?choices([['external','导回图 + 新深度'],['atlas','Atlas 图 + 新深度']],item.useAtlas?'atlas':'external','resultRGB'):'')+
     row('生成来源','<span>'+h(item.candidate.source)+'</span>')+(item.candidate.seed!=null?row('使用种子','<span>'+h(item.candidate.seed)+'</span>'):'')+
     row('深度','<span>'+h(item.candidate.depthSource||'无可用深度')+'</span>')+
     action('saveCandidate','下载当前候选','download','full'))
    s+=rowSection('采用后',message(E.dest==='new'?'新建「'+E.destName+'」。未采用的候选留在库里，对应机位转为待拍。':'采用的照片替换原机位，未采用的候选留库，原机位保留。'))
  }else if(unified()){s=studioPanel(item)
  }else if(E.step==='confirm'){
    const jobs=inputItems()
    s=rowSection('确认本批范围',row('来源','<b>'+h(api.S.name)+'</b>')+row('机位','<b>'+h(jobs.map(i=>i.id).join('、'))+'</b>')+
      row('修改','<b>'+(world()?sampleTitle():tone()?'只换外观':'局部修改形状')+'</b>')+row('费用','<b>本地操作 · 0 积分</b>')+
      (onlineEdit()?message('在线生成需 50 积分。提交辅助机位、合成改图与选区内已清空的深度。结果仅在选区内生效，手动导回的深度与白模仅供本地或导出。'):'')+
      message(world()?'用已存样例或逐张导回的图片。没有调用在线换景。':'本地合成导回图片与选区。不会生成未拍到的区域。'))
    s+=rowSection('保存去向',choices([['replace','覆盖当前场景'],['new','新建场景']],E.dest,'dest')+
      (E.dest==='new'?textfield('场景名称','destName',E.destName,'maxlength="70"')+message('保存当前快照，确认采用后才创建新场景。'):message('预览时保留当前版本。确认采用后可在机位历史中恢复。')))
  }else if(world()){
    const ready=inputItems().length
    s=rowSection('整体外观',choices([['day','日景'],['night','夜景']],E.light,'light')+
      row('就绪','<b>'+ready+' / '+all().length+'</b>')+
      message(E.light==='night'?'方案 B　以 05 夜景主图统一光色，各机位使用自己的日景原图和对应深度。':'查看同机位的日景原片，保留当前机位的位置、朝向和镜头。')+
      message('已有样例可直接比较。其他构图请逐张导回同尺寸照片，关闭勾选可跳过。'))
    s+=rowSection('机位 '+item.id,inFile(item.worldFile?'更换已导回照片':'导回同机位照片')+
      (item.worldFile?action('discardFile','恢复样例','rotate-ccw','full'):message(item.match?'使用已存的'+sampleTitle()+'版本':'该机位没有匹配的样例')))
    if(!studio)s+=instructions()
  }else{
    s=rowSection('修改内容',choices([['color','只换外观'],['shape','形状与遮挡']],E.kind,'kind')+
      (tone()?message('更换颜色或光线时仅修改 RGB，沿用原图的相机和深度。'):message('分开修正画面和深度选区。深度选区外沿用原值，区内暂留空或导回 EXR。')))
    s+=selectionBlock(item)
    s+=rowSection('画面来源',inFile(item.file?'更换改图':'导回同尺寸改图')+
      (item.file?message(item.file.name)+action('discardFile','移除改图','x','full'):'')+
      (tone()?tick('ma:ed:tint','本地换色与调光',E.color.enabled)+(E.color.enabled?
       row('颜色','<input type="color" data-input="ma:ed:hex" aria-label="局部颜色" value="'+imageColor(E.color.hex)+'">')+
       row('混合',range('ma:ed:strength',E.color.strength,0,100,1,'混合强度')+'<output>'+E.color.strength+'%</output>')+
       row('曝光',range('ma:ed:exposure',E.color.exposure,-2,2,.1,'局部曝光')+'<output>'+E.color.exposure+'</output>'):''):
       (api.model?.hasMesh?.(api.S)?tick('ma:ed:white','随包另附白模输入深度',E.white===true):message('可先在场景搭建白模，再回到这里采集白模深度。'))))
    if(!multi()&&!tone())s+=referenceOptions()
    s+=instructions()
  }
  return '<aside class="ma-ed-right">'+s+'</aside>'
 }
 function refresh(){
  const box=by('.ma-editor-body')
  if(!box||!E)return
  if(noResult(localCam())&&['compare','after'].includes(E.view)){E.view='before';E.overlay=true}
  if(studio&&by('#dlgTitle'))by('#dlgTitle').textContent=world()?'整场换景':multi()?'同步修改照片':'修改照片 · '+E.main
  if(unified()&&multi()&&E.step==='edit'&&E.stale&&!drag&&countMask(hero().mask)&&calibrated(hero().frame))project(true)
  const x=E.resetScroll?0:by('.ma-ed-right')?.scrollTop||0,l=by('.ma-ed-list')?.scrollTop||0
  E.resetScroll=false
  box.innerHTML=(E.maskEdit?'<div class="ma-steps"><b>机位 '+h(E.id)+'　/　'+(localCam()===hero()?'查看遮罩':'编辑遮罩')+'</b></div>':studio&&E.step==='review'?'<div class="ma-steps"><b>'+(world()?'整场换景':'修改照片')+'　/　选择要应用的照片</b></div>':E.step==='edit'?switcher():'<div class="ma-steps"><b>'+names[E.mode]+'　/　'+(E.step==='review'?'比较并采用':'确认范围')+'</b>'+gap+'<span class="ma-metric">'+(studio?(multi()&&tone()?'Seedream':onlineEdit()||multi()?'Atlas':'本地编辑'):onlineEdit()?'局部修改':'本地编辑')+'</span></div>')+
    '<div class="ma-ed-work">'+leftColumn()+centerColumn()+rightColumn()+'</div>'+footer()
  by('.ma-ed-right').scrollTop=x
  if(E.maskEdit||E.busy)by('.ma-ed-left')?.setAttribute('inert','')
  if(E.busy)by('.ma-ed-right')?.setAttribute('inert','')
  if(by('.ma-ed-list'))by('.ma-ed-list').scrollTop=l
  redraw().catch(report)
 }
 function report(err){if(active())toastMsg(err?.message||'无法加载本地图片')}
 function loadBase(item){return api.image(item.asset)}
 async function makePreview(item){
   const original=await loadBase(item)
   if(world())return (item.worldFile||item.match)?api.image(item.worldFile||item.match):original
   const file=item.file
   const changed=file?await api.image(file):null
   if(!changed&&!(tone()&&E.color.enabled))return original
   return blendRGB(original,changed,item.mask,item.w,item.h,tone()?E.color:null)
 }
 function drawTo(c,img){
   c.width=widthOf(img);c.height=heightOf(img);c.getContext('2d').drawImage(img,0,0,c.width,c.height)
 }
 async function redraw(){
   const i=localCam(),token=++serial,el=by('#ma-frame'),which=E.view
   if(!el)return
   const pre=by('#ma-img'),post=by('#ma-compare'),mask=by('#ma-mask'),lines=by('#ma-rects')
   const note=by('.ma-stage-note')
   el.classList.toggle('splitNow',which==='compare')
   mask.hidden=lines.hidden=world()||(E.step!=='edit'&&!E.maskEdit)||!E.overlay||which==='compare'||which==='ref'
   const base=await loadBase(i)
   if(serial!==token||!el.isConnected)return
   let result=base,status=''
   if(which==='depth'){
    const dep=E.step==='review'?i.candidate?.depthURL:i.asset.depthURL
    if(dep){result=await api.image({url:dep});status=E.step==='review'?i.candidate?.depthSource||'采用深度':i.asset.depthSource||'参考深度'}
   }else if(which==='white'){
    const cap=api.capture(i.cam.pose,{layer:'geo',pass:'depth',width:i.w,height:i.h})
    if(cap){result=cap;status='当前几何重新采集 · 非历史输入'}
    else status='白模不可用，显示原图'
   }else if(which==='ref'){
    const ref=E.items.get(E.refCandidate||E.ref)
    if(ref&&E.refMode==='image'){result=await loadBase(ref);status='辅助参考 · '+ref.id}
    else if(ref&&calibrated(i.frame)&&calibrated(ref.frame)){
      const test=projectMask(ref.frame,i.frame,new Uint8Array(ref.w*ref.h).fill(255))
      const overlay=canvas(i.w,i.h);paintMask(overlay,test.mask)
      result=copyPixels(base);result.getContext('2d').drawImage(overlay,0,0,result.width,result.height)
      status=ref.id+' 覆盖 '+pct(test.pixels,i.w*i.h)
    }
   }else if(which!=='before'){
    result=E.step==='review'?await api.image(reviewImage(i)):await makePreview(i)
    if(result===base)status='尚无修改图，显示原片'
    else if(which==='compare')status='左侧原图　/　右侧'+(E.step==='review'?'候选':'修改后')
   }
   if(serial!==token||!el.isConnected)return
   drawTo(pre,which==='compare'?base:result)
   if(which==='compare')drawTo(post,result)
   note.textContent=status
   if(!mask.hidden)paint()
 }
 function paint(){
   const v=localCam(),m=mark(v),c=by('#ma-mask'),svg=by('#ma-rects')
   if(!c||c.hidden)return
   if(c.width!==v.w||c.height!==v.h){c.width=v.w;c.height=v.h}
   paintMask(c,m)
   const list=E.channel==='rgb'?v.rects:[]
   svg.innerHTML=list.map((r,i)=>{
    const coords=[r[0]*1000,r[1]*1000,(r[2]-r[0])*1000,(r[3]-r[1])*1000]
    return '<rect x="'+coords[0]+'" y="'+coords[1]+'" width="'+coords[2]+'" height="'+coords[3]+'" class="'+(i===E.selectRect?'picked':'')+'"/>'+
     (i===E.selectRect?[0,2].flatMap(x=>[1,3].map(y=>'<rect class="handle" x="'+(r[x]*1000-4)+'" y="'+(r[y]*1000-6)+'" width="8" height="12"/>')).join(''):'')
   }).join('')
   if(by('#ma-area'))by('#ma-area').textContent=pct(countMask(m),m.length)
 }
 function setView(name){
  if(E.view==='ref')E.refCandidate=null
  E.view=name
  if(!world()&&['before','after'].includes(name))E.overlay=true
  refresh()
 }
 function point(e,r){
    return [clamp((e.clientX-r.left)/r.width,0,1),clamp((e.clientY-r.top)/r.height,0,1)]
 }
 function pointerDown(e){
   const el=e.target.closest?.('#ma-frame')
   if(!active()||!el||e.button!==0||E.busy)return
   const box=el.getBoundingClientRect(),[x,y]=point(e,box)
   if(E.view==='compare'){
    drag={mode:'split',box,pid:e.pointerId};el.setPointerCapture(e.pointerId);pointerMove(e);return
   }
   if(world()||E.step!=='edit'&&(!E.maskEdit||localCam()===hero())||!['before','after'].includes(E.view))return
   const v=localCam()
   undoable(v);E.overlay=true
   if(unified()&&v.defaultAll&&E.tool!=='remove'){v.defaultAll=false;v.mask.fill(0);v.brush=v.mask.slice();v.rects=[]}
   by('#ma-mask').hidden=by('#ma-rects').hidden=false
   drag={mode:E.tool,box,x,y,pid:e.pointerId}
   el.setPointerCapture(e.pointerId)
   if(E.tool==='rect'){
    if(E.channel==='rgb'){
      const edge=10/box.width,edgeY=10/box.height
      const i=v.rects.findLastIndex(([l,t,r,b])=>x>=l-edge&&x<=r+edge&&y>=t-edgeY&&y<=b+edgeY)
      if(i>=0){
        const a=v.rects[i]
        drag.index=i;drag.prev=a.slice()
        drag.h=Math.abs(x-a[0])<edge?0:Math.abs(x-a[2])<edge?2:-1
        drag.v=Math.abs(y-a[1])<edgeY?1:Math.abs(y-a[3])<edgeY?3:-1
        drag.mode='move';E.selectRect=i
      }else{
        drag.index=v.rects.length;v.rects.push([x,y,x,y]);E.selectRect=drag.index
      }
      drag.free=v.brush?.slice()||new Uint8Array(v.w*v.h)
    }else drag.start=mark(v).slice()
   }
   pointerMove(e);e.preventDefault()
 }
 function rect(t,u,x,y){return [Math.min(t,x),Math.min(u,y),Math.max(t,x),Math.max(u,y)]}
 function combine(v,free){
   const a=rectMask(v.w,v.h,v.rects)
   if(free)for(let i=0;i<a.length;i++)if(free[i])a[i]=255
   return a
 }
 function pointerMove(e){
   const d=drag
   if(!d||e.pointerId!==d.pid||!active())return
   const [x,y]=point(e,d.box),v=localCam()
   if(d.mode==='split'){
    E.split=Math.round(x*100);by('#ma-frame').style.setProperty('--ma-split',E.split+'%')
    const r=by('.ma-ed-tools [type="range"]');if(r)r.value=E.split
    return
   }
   if(d.mode==='move'){
     const p=d.prev.slice()
     if(d.h<0&&d.v<0){
      const dx=clamp(x-d.x,-p[0],1-p[2]),dy=clamp(y-d.y,-p[1],1-p[3])
      p[0]+=dx;p[2]+=dx;p[1]+=dy;p[3]+=dy
     }else {if(d.h>=0)p[d.h]=x;if(d.v>=0)p[d.v]=y}
     v.rects[d.index]=rect(...p)
     setMask(v,combine(v,d.free))
   }else if(d.mode==='rect'){
     const r=rect(d.x,d.y,x,y)
     if(E.channel==='rgb'){v.rects[d.index]=r;setMask(v,combine(v,d.free))}
     else{
       const mask=rectMask(v.w,v.h,[r])
       for(let i=0;i<mask.length;i++)if(d.start[i])mask[i]=255
       setMask(v,mask)
     }
   }else{
    const m=mark(v);line(m,v.w,v.h,d.x*v.w,d.y*v.h,x*v.w,y*v.h,E.brush,d.mode==='add')
    if(E.channel==='rgb'){v.rects=[];v.brush=m.slice();E.selectRect=-1}
    d.x=x;d.y=y;setMask(v,m)
   }
   paint()
 }
 function pointerUp(e){
   if(!drag||drag.pid!==e.pointerId)return
   const d=drag;drag=null
   if(d.mode==='split'||!active())return
   const v=localCam();v.rects=v.rects.filter(([l,t,r,b])=>r-l>1/v.w&&b-t>1/v.h)
   if(e.type==='pointercancel'){restore();return}
   refresh()
 }

 function validCapture(){
   if(!E||api.S.id!==E.sid||api.project?.id!==E.project)throw Error('场景已切换，请回到来源场景。')
   for(const i of (E.step==='review'?E.candidates.map(x=>x.item):inputItems())){
     const c=api.cam(i.id)
     if(!c||c.asset!==i.cam.asset||scaleOf(c)!==scaleOf(i.cam)||JSON.stringify(c.pose)!==JSON.stringify(i.cam.pose))throw Error('机位 '+i.id+' 已变化，请重新打开修改。')
   }
 }
 function dismissTicket(session){
   clearTimeout(session.poll)
   const task=session.task
   session.task=null
   if(task)api.editTransfer({action:'dismiss',taskID:task.taskID}).catch(()=>{})
 }
 function checkMain(session,main){
   const current=api.cam(main.id)
   if(E!==session||!active()||E.sid!==api.S.id||E.project!==api.project.id||!current||fingerprint(current)!==fingerprint(main.cam))throw Error('来源机位已改变，请重新打开修改。')
 }
 async function handoff(){
   const session=E,i=hero()
   checkMain(session,i);dismissTicket(E)
   E.busy=true;E.status='正在准备原图与选区…';refresh()
   try{
     const layer=canvas(i.w,i.h)
     const mask=base64(maskPNG(i.mask,i.w,i.h)),preview=copyPixels(await loadBase(i),i.w,i.h)
     paintMask(layer,i.mask);preview.getContext('2d').drawImage(layer,0,0)
     const payload={action:'open',project:E.project,scene:E.sid,sceneName:api.S.name,identity:i.cam.identity||i.id,
       meta:jobMeta(i),prompt:E.prompt,scenePrompt:api.S.prompt,rgb:base64(await readURL(i.asset.url)),
       mask,preview:base64(await asPNG(preview)),depth:i.asset.exr?base64(sceneDepthBytes(i.asset,i.frame,i.cam)):undefined}
     checkMain(session,i)
     const ticket=await api.editTransfer(payload)
     session.task=ticket
     try{checkMain(session,i)}catch(e){dismissTicket(session);throw e}
     E.dirty=true;E.status='等待 Codex 回图';const revision=E.revision;E.poll=setTimeout(()=>checkReturn(session,i,ticket,revision),1200)
   }finally{if(session===E){E.busy=false;if(!E.task)E.status='';refresh()}}
 }
 async function checkReturn(session,i,ticket,revision){
   const pending=()=>session===E&&active()&&E.task===ticket
   if(!pending())return
   try{
     checkMain(session,i)
     const result=await api.editTransfer({action:'poll',taskID:ticket.taskID})
     if(!pending())return
     if(!result.ready||drag||E.busy||E.pendingClose){
       E.poll=setTimeout(()=>checkReturn(session,i,ticket,revision),1500);return
     }
     if(result.taskID!==ticket.taskID)throw Error('回图任务编号不符。')
     let mask,depth
     if(result.mask&&E.revision===revision){
       const url=fromBytes(result.mask,'image/png')
       try{
         const img=await api.image({url})
         if(widthOf(img)!==i.w||heightOf(img)!==i.h)throw Error('回图选区尺寸错误。')
         const pixels=copyPixels(img).getContext('2d').getImageData(0,0,i.w,i.h).data
         mask=new Uint8Array(i.w*i.h)
         for(let j=0;j<mask.length;j++)mask[j]=pixels[j*4]>=128?255:0
       }finally{URL.revokeObjectURL(url)}
     }
     if(result.exr&&i.frame)depth=decodeZ(result.exr,i.frame.K)
     if(!pending())return
     checkMain(session,i)
     await receive(new File([toBytes(result.rgb)],'Codex 改图.png',{type:'image/png'}),false,{ticket,mask,depth,revision,advice:result.depthAdvice,note:result.note,prompt:result.prompt})
   }catch(e){if(pending()){E.status=e.message;refresh()}}
 }
 async function synchronize(){
   const main=hero(),session=E,project=api.project,items=validate().filter(i=>i!==main)
   if(E.dest==='new'&&!E.destName.trim())throw Error('请填写新场景名称。')
   if(tone()&&!E.site?.revision)throw Error('请先配置 Seedream 站点。')
   E.busy=true;E.status='正在准备…'
   const timer=E.timed=api.jobClock.begin(tone()?'Seedream 局部同步':'Chisel 局部同步','主图 '+E.main+' → '+items.map(i=>i.id).join('、'),tone()?undefined:50+items.length*10)
   refresh()
   let edited
   try{
     const scope=Object.create(api)
     if(tone()){
       const approval=await api.seedream.authorize('B',items.map(i=>i.id),E.site.revision,'2K')
       scope.seedream={...api.seedream,generate:(body,...args)=>api.seedream.generate({...body,approval},...args)}
     }
     edited=await prepareCandidate(main)
     validCapture()
     if(!E.locked)E.seed=crypto.getRandomValues(new Uint32Array(1))[0]
     const rows=await syncViews(scope,{main,items,edited,depth:!tone(),prompt:E.prompt.trim()||(!tone()?api.S.prompt:''),seed:String(E.seed),site:E.site,progress})
     if(E!==session||!active())return
     validCapture()
     const failures=rows.filter(r=>r.error)
     timer.operation=rows.find(r=>r.operation)?.operation||rows.find(r=>r.asset?.operation)?.asset.operation
     if(!rows.some(r=>r.asset))throw Error(failures[0]?.error||'没有同步结果。')
     if(tone()){rows.unshift({id:main.id,asset:edited});edited=null}
     E.snapshot=reviewSnapshot(api.S)
     const group=crypto.randomUUID()
     E.candidates=rows.filter(r=>r.asset).map(({id,asset})=>{
       const item=E.items.get(id),candidate=api.saveVersion(id,{...asset,editGroup:group,batch:group},{scene:E.sid,adopt:false})
       item.candidate=candidate;item.pick='yes'
       return {item,candidate}
     })
     E.step='review';E.resetScroll=true;E.id=E.candidates[0].item.id;
     for(const {item} of E.candidates)stash(item)
     E.view='compare';E.label=names.multi;E.previous=null
     E.status=failures.length?'未完成 '+failures.map(r=>r.id).join('、')+' · '+failures[0].error:''
     api.jobClock.end(timer,failures.length?'部分失败':'已完成')
     ensureReview(api,E)
     const receipt=await persistAtlasResult(api,project,api.S,rows.release&&timer.operation,rows.release)
     if(!receipt.saved)E.status+=' 请保存工程。'
     else if(!receipt.released)E.status+=' 结果已保存，重开工程时将重试清理本地回执。'
   }catch(e){if(E===session)E.status=e.message}
   finally{api.jobClock.end(timer,'未完成');if(edited)URL.revokeObjectURL(edited.url);if(session===E){E.busy=false;refresh()}}
 }
 async function receive(file,asDepth=false,reply=null){
  if(!active()||!file||E.busy||E.step!=='edit')return
  const session=E,i=localCam()
  if(unified()&&i!==hero())return toastMsg('请先回到主图导入改图。')
  if(unified()&&asDepth&&!i.file)return toastMsg('请先导回改图。')
  const serial=session.loadID=crypto.randomUUID()
  try{
   if(asDepth){
     if(!i.frame||!file.name.toLowerCase().endsWith('.exr'))throw Error('请导入与原标定对应的场景米制 EXR')
     const d=decodeZ(new Uint8Array(await file.arrayBuffer()),i.frame.K)
     if(!active()||E!==session)return
     if(session.loadID!==serial)return
     if(unified())E.kind='shape'
     i.receivedDepth=d;E.dirty=true;refresh();toastMsg('只在深度选区内使用导入值')
     return
   }
   if(!['image/jpeg','image/png','image/webp'].includes(file.type))throw Error('请选择本地 JPEG、PNG 或 WebP 照片')
   const url=URL.createObjectURL(file)
   let im
   try{
     im=await api.image({url})
     if(!active()||E!==session||session.loadID!==serial||E.step!=='edit'||reply&&E.task!==reply.ticket){URL.revokeObjectURL(url);return}
     if(unified())checkMain(session,i)
     if(widthOf(im)!==i.asset.width||heightOf(im)!==i.asset.height)throw Error('导回图片须为 '+i.asset.width+' × '+i.asset.height+'，请保持原图构图。')
   }catch(err){URL.revokeObjectURL(url);throw err}
   const entry={url,width:widthOf(im),height:heightOf(im),name:file.name,ext:file.type==='image/jpeg'?'jpg':file.type.split('/')[1]}
   if(world()){
    if(i.worldFile&&!i.worldFile.saved)URL.revokeObjectURL(i.worldFile.url)
    i.match=i.worldFile=entry;i.included=true
   }
   else {if(i.file?.url&&!i.file.saved)URL.revokeObjectURL(i.file.url);i.file=entry}
   if(unified()){
     dismissTicket(E);E.status='';E.dirty=true
     i.receivedDepth=reply?.depth||null
     i.advice=reply?({update:'Codex 建议更新深度。',keep:'Codex 建议沿用原深度。',unsure:'请核对形状和遮挡是否有变化。'}[reply.advice]||'')+(reply.note||''):''
     E.kind=i.receivedDepth||reply?.advice==='update'?'shape':'color'
     const manual=reply&&reply.revision!==E.revision
     const proposed=!manual&&reply?.mask&&countMask(reply.mask)>0
     if(proposed||(!manual&&!countMask(i.mask))){
       if(proposed)undoable(i)
       i.mask=proposed?reply.mask:new Uint8Array(i.w*i.h).fill(255)
       i.brush=i.mask.slice();i.rects=[];i.expanded=0;E.selectRect=-1
       i.defaultAll=!proposed;i.changed=false
     }
     i.maskSource=manual?'手动修正':proposed?'Codex 实际修改范围':i.defaultAll?'全图':'原选区'
     E.prompt=typeof reply?.prompt==='string'?reply.prompt.trim():''
     E.promptSource=E.prompt?'Codex 回传':''
     E.timed=null
     i.included=true;i.depthMask=null;E.mode='single';E.view='compare';E.overlay=false;E.proposed=0;E.stale=false
     by('.ma-ed-right').scrollTop=0;refresh();return
   }
   E.dirty=true;E.view=world()?'compare':'before';E.overlay=true
   refresh()
   if(!world()&&!countMask(i.mask))toastMsg('已导回，请框选修改区域或选择全图')
  }catch(err){report(err)}
 }
 function validate(forPack=false){
   validCapture()
   const jobs=inputItems()
   if(E.view==='ref'&&E.refCandidate)throw Error('请先确认辅助机位或取消选择。')
   if(!jobs.length)throw Error(world()?'请选择至少一张有对应图片的机位。':'请先画出要修改的选区。')
   if(!world()&&!countMask(hero().mask))throw Error('请在主图上先标出要改的区域。')
   if(multi()&&E.stale)throw Error('主图的选区已变化，请重新投影后复核其他机位。')
   if(multi()&&jobs.length<2&&!E.proposed)throw Error('请先投影主图选区，或逐个机位手动标出区域。')
   if(!world()&&!tone()&&jobs.some(i=>!countMask(i.depthMask||i.mask)))throw Error('请标记发生形状变化的深度范围。')
   if(unified()){
    if(!hero().file)throw Error('请先导回修改后的照片。')
    if(multi()&&jobs.length<2)throw Error('请至少选择一个有选区的其他机位。')
    if(multi()&&jobs.some(i=>!calibrated(i.frame)))throw Error('同步机位需要可用的深度与标定。')
   }else if(!world()&&!forPack){
    const missing=jobs.filter(i=>!i.file&&!(tone()&&E.color.enabled))
    if(missing.length)throw Error('请给 '+missing.map(i=>i.id).join('、')+' 导回对应照片'+(tone()?'，或开启本地换色与调光。':'，也可先导出修改包。'))
   }
   if(!/^\d{1,19}$/.test(String(E.seed))||BigInt(E.seed)>9223372036854775807n)throw Error('种子应为 0 至 9223372036854775807 的整数')
   return jobs
 }
 function whiteOf(item){
   if(!E.white||tone()||world())return null
   const c=api.capture(item.cam.pose,{layer:'geo',pass:'depth',width:item.w,height:item.h})
   if(!c?.depth)throw Error('当前白模深度不可用，请检查几何体与观察位置。')
   return c.depth
 }
 function jobMeta(i){
   const K=i.frame?.K||i.asset.K
   const pose=i.cam.pose
   const c=pose?calibration(pose,i.w,i.h):null
   if(c&&K)c.intrinsics=copy(K)
   return {camID:i.id,name:i.name,sourceAsset:i.asset.id,sourceSize:[i.asset.width,i.asset.height],camera:c,
     maskSize:[i.w,i.h],rectangles:i.rects,modifiedPixels:countMask(i.mask),changedDepthPixels:tone()?0:countMask(i.depthMask||i.mask),
     placementScale:scaleOf(i.cam),depthUnit:'m',depthSpace:'scene',placementScaleApplied:true,visibility:i.projected?{hidden:i.projected.occluded,unconfirmed:i.projected.uncertain,missing:i.projected.missing}:null}
 }
 function brief(){
  return '请以'+api.S.name+'中机位 '+E.main+'「'+hero().name+'」为主图，保持原图分辨率与构图。'+
    (world()?'将整个场景调整为'+sampleTitle()+'。':tone()?'只修改指定区域的颜色、光照与质感，保留几何和遮挡。':'按图像选区调整物体形状。返回同构图改图及场景米制深度。包内深度已应用校正比例，请保留遮挡前景。')+
    (multi()?'同步机位 '+inputItems().map(i=>i.id).join('、')+'，请逐张核对遮挡与选区。':'')+
    ' 修改要求　'+(E.prompt.trim()||api.S.prompt||'按所选区域调整')
 }
 async function pack(){
   const jobs=validate(true),tag=E
   E.busy=true;refresh()
   try{
    const manifest={version:1,type:'local-edit-review',scene:E.sid,sceneName:api.S.name,hero:E.main,scope:E.mode,kind:E.kind,
      prompt:E.prompt.trim()||api.S.prompt,seed:String(E.seed),seedLocked:E.locked,description:brief(),reference:!world()&&!multi()&&!tone()?E.ref:null,
      maskConvention:'White retains original. Black allows changes. Masks are separate, aligned to the calibration grid.',frames:[]}
    const files={}
    await Promise.all(jobs.map(async i=>{
     const name='Camera-'+i.id,meta=jobMeta(i)
     meta.original=name+'.'+(i.asset.ext||'png');files[meta.original]=await readURL(i.asset.url)
     if(i.asset.exr){
       meta.depth=name+(scaleOf(i.cam)===1?'-original.exr':'-scene-depth.exr')
       files[meta.depth]=sceneDepthBytes(i.asset,i.frame,i.cam)
     }
     if(i.file){meta.edit=name+'-edited.'+i.file.ext;files[meta.edit]=await readURL(i.file.url)}
     else if(tone()&&E.color.enabled){meta.edit=name+'-local.png';files[meta.edit]=await asPNG(await makePreview(i,true))}
     const c=canvas(i.w,i.h)
     paintMask(c,i.mask,'keep')
     meta.imageKeep=name+'-rgb-keep.png';files[meta.imageKeep]=await asPNG(c)
     if(!tone()){
      const m=i.depthMask||i.mask
      paintMask(c,m,'keep');meta.depthKeep=name+'-depth-keep.png';files[meta.depthKeep]=await asPNG(c)
      if(i.frame?.d){meta.released=name+'-depth-open.exr';files[meta.released]=encodeZ(maskedDepth(i.frame.d,m),i.w,i.h)}
      const white=whiteOf(i)
      if(white){meta.white=name+'-white-input.exr';files[meta.white]=encodeZ(white,i.w,i.h)}
     }
     manifest.frames.push(meta)
    }))
    if(!world()&&!multi()&&!tone()&&E.ref&&E.items.has(E.ref)){
      const item=E.items.get(E.ref),a=item.asset
      manifest.auxiliary=jobMeta(item)
      manifest.auxiliary.original='Reference-'+E.ref+'.'+a.ext
      files[manifest.auxiliary.original]=await readURL(a.url)
      if(a.exr){
       manifest.auxiliary.depth='Reference-'+E.ref+'-depth.exr'
       files[manifest.auxiliary.depth]=sceneDepthBytes(a,item.frame,item.cam)
      }
    }
    if(tag!==E||!active())return
    manifest.frames.sort((a,b)=>a.camID.localeCompare(b.camID))
    files['edit.json']=txt(manifest);files['交接说明.txt']=bytes(brief())
    api.saveAs(new Blob([zipSync(files,{level:0})],{type:'application/zip'}),api.S.name+'_修改包_'+E.main,'zip')
    api.pipeline?.log?.(E.sid,{title:'修改包',subject:names[E.mode]+' · '+jobs.length+' 张',state:'已导出',camID:E.main})
   }finally{if(tag===E&&active()){E.busy=false;refresh()}}
 }
 async function prepareCandidate(i){
   const shape=!world()&&!tone()
   const data=depthFor(i,shape,shape?(i.depthMask||i.mask):null)
   let file
   if(world()){
     const target=i.worldFile||i.match
     file={url:target.url,width:target.width,height:target.height,ext:target.ext,light:target.light,originalNo:target.originalNo,matchSource:target.matchSource}
     await api.image(target)
   }else{
     const out=await makePreview(i,true)
     file={url:URL.createObjectURL(await bin(out)),width:out.width,height:out.height,ext:'png'}
   }
   const source=world()?(i.worldFile?'手动换景 · 导回':sampleTitle()+' · 既有样例'):i.file?'外部改图 · 本地合成':'局部调光 · 本地合成'
   return {...data,...file,kind:'photo',name:i.cam.name,pose:copy(i.cam.pose),source,prompt:E.prompt.trim()||api.S.prompt,
    enhanced:E.prompt.trim()?'':api.S.enhanced||'',seed:null,editSeed:String(E.seed),seedLocked:E.locked,
    parentAsset:i.asset.id,edit:{hero:E.main,exterior:world(),type:world()?'light':E.kind,ref:E.ref,mode:E.mode,
      ...(world()?{}:{maskCount:countMask(i.mask),depthMaskCount:shape?countMask(i.depthMask||i.mask):0,rects:copy(i.rects),tint:tone()?copy(E.color):null})}}
 }
 // The original view and the edited view share exact target intrinsics. Only
 // the edited depth is masked, after applying this placement's scale once.
 function replacementInputs(){
   if(!api.atlas||world()||multi()||tone())throw Error('在线预览适用于单个视角的形状与遮挡修改')
   const item=hero(),ref=E.items.get(E.ref)
   if(!calibrated(item.frame)||!gridForInput([{width:item.w,height:item.h}]))throw Error('需要带标定和米制深度的工作画幅照片')
   if(!ref||!calibrated(ref.frame)||!api.allowed(api.cam(ref.id))||sameCenter(ref.cam.pose,item.cam.pose)||ref.w!==item.w||ref.h!==item.h)
     throw Error('请先选择另一位置、相同网格的已启用辅助机位')
   if(E.locked&&!Number.isSafeInteger(Number(E.seed)))throw Error('锁定的种子不能超过 9007199254740991')
   return {item,ref}
 }
 // Match ReplacementPromptInput. This is a separate request about the
 // imported edit alone, regardless of the current masks or auxiliary view.
 async function composeReplacement(){
   validCapture()
   const session=E,item=hero(),file=item.file
   if(!api.atlas||world()||!file)throw Error('请先导回需要描述的改图')
   const prompt=E.prompt.trim()?E.prompt:''
   if([...prompt].length>4500)throw Error('改图方向最多 4500 字符')
   E.timed=null;E.busy=E.preparingPrompt=true;E.request=crypto.randomUUID();refresh()
   try{
     if(!file.promptAsset||!api.project.files.includes(file.promptAsset)){
        const png=await bin(copyPixels(await api.image(file)))
        if(E!==session||!active())return
        validCapture()
        file.promptAsset=api.addAsset({kind:'photo',name:item.cam.name+' · 导回改图',width:file.width,height:file.height,
          source:'外部改图',url:URL.createObjectURL(png),ext:'png',parentAsset:item.asset.id,scene:E.sid,sceneName:api.S.name}).id
     }
     await api.startReplacementPrompt({request:E.request,edited:file.promptAsset,main:E.main,prompt},follow(session))
   }finally{if(E===session&&active()){E.busy=E.preparingPrompt=false;refresh()}}
 }
 api.receiveReplacementPrompt=({job,project})=>{
   if(active()&&api.project===project&&api.S.id===job.scene&&E.request===job.request&&hero().file?.promptAsset===job.edited){
     E.prompt=job.text;E.promptSource='Atlas 已增强';E.dirty=true;refresh()
   }else toastMsg('改图提示词已保存，可在来源工程的生成记录中查看')
 }
 async function submitReplacement(){
   validate()
   if(E.dest==='new'&&!E.destName?.trim())throw Error('请填写新场景名称。')
   const {item,ref}=replacementInputs(),token=E
   E.timed=null;E.busy=true;refresh()
   try{
     const blob=await bin(await makePreview(item))
     if(E!==token||!active())return
     validCapture()
     const edited=api.addAsset({kind:'photo',name:item.cam.name+' · 改图',width:item.asset.width,height:item.asset.height,
       source:'外部改图 · 局部合成',url:URL.createObjectURL(blob),ext:'png',parentAsset:item.asset.id,scene:E.sid,sceneName:api.S.name})
     if(!E.locked)E.seed=crypto.getRandomValues(new Uint32Array(1))[0]
     E.request=crypto.randomUUID()
     await api.startAtlasReplacement({request:E.request,edited:edited.id,snapshot:reviewSnapshot(api.S),main:item.id,ref:ref.id,
       mask:coded(item.mask),depthMask:coded(item.depthMask||item.mask),dest:E.dest,destName:E.destName,seed:Number(E.seed),
       locked:E.locked,prompt:E.prompt.trim(),recordID:E.recordID},follow(token))
   }finally{if(E===token&&active()){E.busy=false;refresh()}}
 }
 function replacementItems(job,source){
   const item=k=>{
     const c=job.snapshot.cams.find(c=>c.id===k)
     if(!c||!source(c.asset))throw Error('本批原片已移除')
     return initItem(c,api)
   }
   const main=item(job.main),ref=item(job.ref)
   main.mask=decodeMask(job.mask,main.w*main.h)
   main.depthMask=decodeMask(job.depthMask,main.w*main.h)
   if(!calibrated(main.frame)||!calibrated(ref.frame)||!countMask(main.mask)||!countMask(main.depthMask))throw Error('修改任务缺少有效的标定、深度或选区')
   return {main,ref}
 }
 api.replacementRequest=async(job,source)=>{
   const {main,ref}=replacementItems(job,source),edited=source(job.edited)
   if(!edited?.url)throw Error('本批改图已移除')
   const shape=maskedDepth(main.frame.d,main.depthMask)
   const c={...edited,exr:base64(encodeZ(shape,main.w,main.h))}
   const target={pose:main.cam.pose}
   const context=[{asset:ref.asset.id,K:ref.frame.K,pose:ref.cam.pose,scale:scaleOf(ref.cam)},
      {asset:c.id,K:main.frame.K,pose:main.cam.pose,scale:1}]
   const request=await renderInputs({asset:k=>k===c.id?c:source(k)},{
     type:'photo',method:'atlasGenerate',layer:'cloud',items:[target],returnDepth:true,seed:job.seed,enhance:false,
     source:{format:nearestFormat(main.w,main.h)},refs:context,prompt:job.prompt||job.snapshot.prompt||job.snapshot.original||''})
   request.body.targetCameras=[request.body.contextFrames[1].camera]
   return request
 }
 api.receiveReplacement=async({job,project},result)=>{
   const source=k=>project.files.includes(k)?api.asset(k):null
   const {main,ref}=replacementItems(job,source)
   const row=result.response.frames[0]
   returnedCamera(row.camera,{intrinsics:main.frame.K,extrinsics:calibration(main.cam.pose).extrinsics},false)
   const raw=await atlasPhoto(api,result.output,row,true)
   let blob,data
   try{
      const rgb=blendRGB(await api.image(main.asset),await api.image(raw),main.mask,main.w,main.h)
      blob=await bin(rgb)
      data=depthFor({...main,receivedDepth:raw.frame.d},true,main.depthMask)
      if(!data.exr)throw Error('返回结果缺少有效的合成深度')
   }finally{URL.revokeObjectURL(raw.url)}
   const dest=project.scenes[job.scene],cam=dest?.cams.find(c=>c.identity===main.cam.identity&&c.id===main.id)
   const candidate=api.addAsset({...data,kind:'photo',scene:job.scene,sceneName:dest?.name||job.snapshot.name,
      camID:main.id,identity:main.cam.identity,pose:copy(main.cam.pose),parentAsset:main.asset.id,batch:job.id,editGroup:job.id,
      name:main.cam.name,source:'Atlas · 局部修改',prompt:job.prompt||job.snapshot.prompt||job.snapshot.original||'',
      seed:job.seed,editSeed:String(job.seed),seedLocked:job.locked,depthSource:'选区内 Atlas 深度 · 选区外沿用原图',
      operation:job.operation,width:main.asset.width,height:main.asset.height,url:URL.createObjectURL(blob),ext:'png',
      edit:{mode:'single',type:'shape',hero:main.id,ref:ref.id,maskCount:countMask(main.mask),depthMaskCount:countMask(main.depthMask)}},project)
   if(!dest){toastMsg('来源场景已移除，修改结果已存入素材库');return}
   if(cam)cam.history=[...new Set([...(cam.history||[]),candidate.id])]
   main.editedID=job.edited;main.pick='yes'
   const review=ensureReview(api,{...job,id:job.main,kind:'shape',mode:'single',label:'Atlas · 局部修改',
     candidates:[{item:main,candidate}]},dest)
   if(active()&&E.request===job.request&&api.project===project&&api.S===dest){
      done()
      await resumeReview({project:project.id,scene:dest.id,reviewID:review.reviewID})
      if(E?.recordID===review.reviewID){E.timed=job;refresh()}
   }else toastMsg(project.name+' / '+dest.name+' · 局部修改完成，可在后台任务继续选片')
 }
 async function build(){
   const jobs=validate()
   if(E.dest==='new'&&!E.destName?.trim())throw Error('请填写新场景名称。')
   const token=E,group=crypto.randomUUID()
   E.snapshot=reviewSnapshot(api.S);E.busy=true;refresh()
   try{
    const results=await Promise.all(jobs.map(prepareCandidate))
    if(E!==token||!active())return
    validCapture()
    if(!unified())api.remember('保存修改候选')
    E.candidates=jobs.map((item,n)=>{
      const candidate=api.saveVersion(item.id,{...results[n],batch:group,editGroup:group},{scene:E.sid,adopt:false})
      if(world()&&item.worldFile)item.worldFile.saved=true
      item.candidate=candidate;item.pick=studio||jobs.length===1?'yes':'pending'
      return {item,candidate}
    })
    E.step='review';E.view='compare';E.id=jobs[0].id;E.pendingClose=false;E.saved=true;E.previous=null
   }finally{if(E===token&&active()){E.busy=false;refresh()}}
 }
 async function finish(){
  const selected=E.candidates.filter(v=>v.item.pick==='yes')
  if(studio&&selected.length&&E.dest==='new'&&!E.destName?.trim())throw Error('请填写新场景名称。')
  if(!studio&&E.candidates.some(v=>v.item.pick==='pending')){E.pendingClose=true;refresh();return}
  if(!selected.length){clearReview(api,E);done();toastMsg('候选已保留在素材库，没有修改场景');return}
  const fresh=E.dest==='new'
  if(!fresh)validCapture()
  const files=new Map()
  for(const {item,candidate} of selected){
    const file=reviewImage(item)
    if(file!==candidate)files.set(item,new Blob([await readURL(file.url)],{type:'image/png'}))
  }
  if(!fresh)validCapture()
  if(!fresh)api.remember('采用修改后的照片')
  const dest=fresh?api.cloneScene(E.destName.trim(),E.snapshot):api.S
  if(world()&&fresh)dest.light=E.light
  for(const {item,candidate} of E.candidates){
   const c=dest.cams.find(x=>x.id===item.id)
   if(!c)continue
   c.history=[...new Set([...(c.history||[]),candidate.id])]
   if(item.pick==='yes'){
     let adopted=candidate
     if(files.has(item)){
       const {id,maResourceKey,...version}=candidate
       adopted=api.addAsset({...version,url:URL.createObjectURL(files.get(item)),source:'导回图 · Atlas 深度',scene:dest.id,sceneName:dest.name,identity:c.identity},api.project)
       c.history.push(adopted.id)
     }
     adoptPlacement(c,adopted);c.enabled=item.cam.enabled
   }else if(fresh){c.asset=null;c.src=null}
  }
  if(!unified()&&E.prompt.trim()){dest.prompt=E.prompt.trim();dest.enhanced=''}
  else if(world()&&api.scenes[E.light]?.original){dest.prompt=api.scenes[E.light].original;dest.enhanced=''}
  const n=selected.length
  clearReview(api,E)
  api.pipeline?.log?.(dest.id,{title:names[E.mode],subject:'采用 '+n+' / '+E.candidates.length+' 张',state:'已完成',camID:E.main})
  done()
  if(fresh)await api.switchScene(dest.id)
  else await api.refreshScene()
  toastMsg((fresh?'已创建「'+dest.name+'」':'已更新当前场景')+' · 采用 '+n+' 张')
 }
 function done(){
   closing=true;api.closeDialog();closing=false;cleanup();api.pipeline?.update?.()
 }
 function pauseReview(){
   if(E?.step!=='review')return
   E.label=names[E.mode]
   ensureReview(api,E)
   done();toastMsg('已保留勾选，可从后台任务继续')
 }
 async function resumeReview(entry){
   if(!entry)return
   const p=api.projects?.get(entry.project)||(!api.projects?api.project:null)
   if(!p)return toastMsg('来源工程未打开，保留原选片记录')
   if(api.project?.id!==p.id)await api.selectProject(p,false)
   if(!api.scenes[entry.scene])return toastMsg('来源场景已移除')
   if(api.S.id!==entry.scene)await api.switchScene(entry.scene)
   const record=api.S.maReviews?.find(r=>r.reviewID===entry.reviewID)
   if(!record)return toastMsg('这批选片已结束')
   const {records,scene}=resolveReview(api,record)
   edit(record.main,record.mode,scene)
   if(!E)return
   const changed=records.some(v=>{
     const live=api.cam(v.id),prior=scene.cams.find(c=>c.id===v.id)
     return !live||live.asset!==v.origin.id||scaleOf(live)!==scaleOf(prior)||JSON.stringify(live.pose)!==JSON.stringify(prior.pose)
   })
   Object.assign(E,{recordID:record.reviewID,light:record.light,kind:record.kind,seed:record.seed,locked:record.locked,ref:record.ref,prompt:record.prompt,view:'compare',
    step:'review',snapshot:scene,dest:changed?'new':record.dest,destName:record.destName||scene.name+' · 修改',saved:true,dirty:true})
   for(const item of all())item.included=false
   E.candidates=records.map(v=>{
     const item=E.items.get(v.id)
     if(!item)throw Error('拍摄机位缺失')
     item.candidate=v.candidate;item.pick=v.pick;item.included=true
     if(v.versions){item.versions=v.versions;item.redo=v.versions.find(x=>x.asset===v.candidate.id)?.redo}
     if(studio&&item.pick==='pending')item.pick=record.rows.every(row=>row.pick==='pending')?'yes':'no'
     if(world())item.match=item.worldFile={...v.candidate,saved:true}
     else {
       item.mask=decodeMask(v.mask,item.w*item.h);item.brush=item.mask.slice()
       item.depthMask=v.depth?decodeMask(v.depth,item.w*item.h):null
       item.useAtlas=!!v.useAtlas;item.editedID=v.edited?.id;item.file={...(v.edited||v.candidate),saved:true}
     }
     return {item,candidate:v.candidate}
   })
   E.id=records.some(r=>r.id===record.active)?record.active:records[0].id
   E.forceNew=changed;E.timed=record.timed;E.resetScroll=true
   if(localReview())for(const {item} of E.candidates)stash(item)
   refresh()
   if(studio&&(world()||multi()&&tone())){
     const session=E
     try{const site=await api.seedream.profile();if(session===E&&active()){E.site=site;refresh()}}catch{}
   }
   if(changed)toastMsg('原场景已变化，采用时将按本批快照建立独立场景')
 }
 function cleanup(){
   if(!E)return
   serial++
   if(E.task)dismissTicket(E)
   for(const i of all()){
    if(i.file?.url&&!i.file.saved)URL.revokeObjectURL(i.file.url)
    if(i.worldFile?.url&&!i.worldFile.saved)URL.revokeObjectURL(i.worldFile.url)
   }
   drag=null;E=null
 }
 function exit(){
  if(!active())return
  if(E.busy)return toastMsg('正在处理，请稍候')
  if(E.maskEdit){closeMask(false);E.resetScroll=true;refresh();return}
  if(studio&&E.step==='review')return pauseReview()
  if(E.step==='confirm'){E.step='edit';E.status='';refresh();return}
  if(E.pendingClose){E.pendingClose=false;refresh();return}
  if(E.view==='ref'){E.refCandidate=null;E.view='before';refresh();return}
  if(E.step==='review'||E.dirty){E.pendingClose=true;refresh();return}
  done()
 }
 // Reuse the same A/B input builder. A rejected choice stays intact until a
 // validated, full-resolution replacement has been saved as a new candidate.
 async function regenerate(i){
   validCapture()
   if(!world()||!E.site?.revision)throw Error('请先选择重做的机位。')
   const session=E,project=api.project,scene=api.S,phase=i===hero()?'A':'B',site=E.site
   const state={source:hero().asset.id,main:E.main,choice:hero().candidate.id,
     resolution:i.candidate.seedreamSize||'2K',brief:E.prompt,sign:{[i.id]:fingerprint(i.cam)}}
   E.busy=true;E.status='正在准备…'
   const timer=E.timed=api.jobClock.begin('换景重做','机位 '+i.id)
   refresh()
   try{
     const approval=await api.seedream.authorize(phase,[i.id],site.revision,state.resolution)
     const packet=await skyPacket(api,state,phase,[i.id],site.revision)
     validCapture()
     const [result]=await api.seedream.generate({...packet,approval},project,scene)
     if(session!==E||!active())return
     validCapture()
     if(result?.error||!result?.bytes||result.camera!==i.id)throw Error(result?.error||'未取得对应机位图片，请先核对站点记录。')
     const url=fromBytes(result.bytes,result.mime)
     let replacement
     try{
       const image=await api.image({url})
       validCapture()
       const data=skyCandidate(api,api.cam(i.id),{url,width:widthOf(image),height:heightOf(image),task:result.task,ext:result.mime==='image/jpeg'?'jpg':result.mime.split('/')[1]},phase,E.prompt,site)
       replacement=api.addAsset({...data,seedreamSize:state.resolution,editGroup:i.candidate.editGroup},project)
     }catch(e){URL.revokeObjectURL(url);throw e}
     i.candidate=replacement;i.pick='yes'
     E.candidates.find(v=>v.item===i).candidate=replacement
     i.match=i.worldFile={...replacement,saved:true}
     E.view='compare';E.label=names.world
     api.jobClock.end(timer)
     ensureReview(api,E)
     E.status=await api.persistAtlas(project)?'':'候选已返回，请保存工程。'
   }catch(e){E.status=e.message}
   finally{api.jobClock.end(timer,'未完成');if(session===E){E.busy=false;refresh()}}
 }
 async function dispatchEdit(code){
  if(!active()||E.busy)return
  const [,,a,k]=code.split(':'),i=localCam()
  if(E.maskEdit&&!['maskCancel','maskDone','resetMask','tool','undo','rectDelete','clear','full','regionGrow','regionShrink'].includes(a))return
  switch(a){
    case 'redo':return redo(i)
    case 'redoLock':if(canRedo(i)){const o=reviewOptions(i);o.locked=!o.locked;stash(i)}break
    case 'prevVersion':case 'nextVersion':if(canRedo(i))chooseVersion(i,a==='prevVersion'?-1:1);break
    case 'editMask':if(localReview()){editMask(i);E.resetScroll=true}break
    case 'maskCancel':case 'maskDone':closeMask(a==='maskDone');E.resetScroll=true;break
    case 'resetMask':{
      const v=i.versions?.find(x=>x.asset===i.candidate.id)
      if(!v||!E.maskEdit)return
      undoable(i);setMask(i,decodeMask(v.generated,i.w*i.h));i.brush=i.mask.slice();i.rects=[];E.selectRect=-1;break
    }
    case 'edit':return
    case 'regenerate':return regenerate(i)
    case 'select':{
      const target=E.items.get(k)
      target.pick=target.pick==='yes'?'no':'yes'
      E.status='';break
    }
    case 'applyLocal':{
      if(!unified()||multi()||!tone()&&!hero().receivedDepth)return
      const session=E
      await build()
      if(E===session&&E.step==='review')return finish()
      return
    }
    case 'handoff':return handoff()
    case 'folder':await navigator.clipboard.writeText(E.task.folder);return toastMsg('已复制交接目录')
    case 'stopWait':dismissTicket(E);E.status='';break
    case 'scope':
      if(!hero().file||E.mode===k)return
      setMode(k)
      if(multi()&&(!E.proposed||E.stale)){
        if(countMask(hero().mask)&&calibrated(hero().frame))return project()
        E.view='before';E.overlay=true;break
      }
      E.view='compare';break
    case 'updateDepth':E.kind=tone()?'shape':'color';E.channel='rgb';E.refCandidate=null;E.view='compare';break
    case 'clearDepth':hero().receivedDepth=null;break
    case 'sync':return synchronize()
    case 'site':E.site=await api.seedream.profile(true);break
    case 'resultRGB':i.useAtlas=k==='atlas';break
    case 'mode':
      if(k==='world'&&api.seedream&&!world()){
        if(E.dirty&&!E.askWorld){E.askWorld=true;return toastMsg('切换会离开本次局部修改。再次点整场换景确认。')}
        const i=E.main;done();return api.media.atmosphere(i)
      }
      setMode(k);break
    case 'kind':E.kind=k;E.channel='rgb';E.view='before';E.overlay=true;break
    case 'item':
      E.status='';E.id=k;E.selectRect=-1;E.channel='rgb';E.resetScroll=true
      if(unified()&&multi()&&E.step==='edit'){E.view=k===E.main?'compare':'before';E.overlay=k!==E.main}
      else if(E.view==='ref'||E.view==='depth'&&!localCam().asset.depthURL)E.view='before'
      break
    case 'main':E.id=E.main;E.view=unified()&&hero().file?'compare':'before';E.overlay=E.view==='before';E.channel='rgb';break
    case 'light':E.light=k;setMode('world');break
    case 'include':{
     const v=E.items.get(k)
     if(!v.included&&world()&&!v.match&&!v.worldFile)return toastMsg('请先导回 '+v.id+' 的换景图片')
     if(!v.included&&!world()&&!countMask(v.mask))return toastMsg('请先选中 '+v.id+' 并标出区域')
     v.included=!v.included;if(unified())v.excluded=!v.included;break
    }
    case 'view':return setView(k)
    case 'overlay':E.overlay=!E.overlay;break
    case 'channel':E.channel=k;E.selectRect=-1;E.view='before';E.overlay=true;break
    case 'tool':E.tool=k;E.view='before';E.overlay=true;break
    case 'undo':return restore()
    case 'rectDelete':
     if(E.selectRect>=0){undoable(i);i.rects.splice(E.selectRect,1);setMask(i,combine(i,i.brush));E.selectRect=-1}
     break
    case 'clear':case 'full':case 'regionGrow':case 'regionShrink':case 'restoreProjection':{
     undoable(i)
     const newValue=a==='clear'?new Uint8Array(i.w*i.h):a==='full'?new Uint8Array(i.w*i.h).fill(255):a==='restoreProjection'?i.projected.mask.slice():grow(mark(i),i.w,i.h,(E.expand||8)*(a==='regionGrow'?1:-1))
     setMask(i,newValue)
     if(unified()&&a==='restoreProjection'){i.changed=false;i.maskSource='自动投影';i.included=!!countMask(i.mask)&&!i.excluded}
     if(E.channel==='rgb'){i.rects=[];i.brush=newValue.slice()}
     E.selectRect=-1;E.overlay=true;E.view='before';break
    }
    case 'linkMasks':i.depthMask=null;break
    case 'project':return project()
    case 'tint':E.color.enabled=!E.color.enabled;E.view=E.color.enabled?'after':'before';E.overlay=!E.color.enabled;E.dirty=true;break
    case 'white':E.white=!E.white;if(E.white)E.view='white';break
    case 'lock':E.locked=!E.locked;break
    case 'allRefs':E.showAll=!E.showAll;break
    case 'reference':E.refMode=k;E.view='ref';break
    case 'refSet':E.ref=E.refCandidate;E.refCandidate=null;E.view='before';E.dirty=true;break
    case 'refClear':E.ref=E.refCandidate=null;E.view='before';break
    case 'refView':E.refCandidate=E.ref;E.refMode='image';E.view='ref';break
    case 'refExit':E.refCandidate=null;E.view='before';break
    case 'import':return by('#ma-photoFile')?.click()
    case 'importDepth':return by('#ma-depthFile')?.click()
    case 'discardFile':if(unified()){setMode('single');E.prompt='';E.promptSource='';i.receivedDepth=null;i.advice='';E.kind='color';E.view='before';E.overlay=true;E.proposed=0;E.stale=false}
     if(world()){if(i.worldFile&&!i.worldFile.saved)URL.revokeObjectURL(i.worldFile.url);i.worldFile=null;i.match=sampleAsset(api,i,E.light);i.included=!!i.match}else{if(i.file?.url&&!i.file.saved)URL.revokeObjectURL(i.file.url);i.file=null};break
    case 'more':return api.popup('editOptions',by('[data-a="ma:ed:more"]'),api.option('ma:ed:export','导出原图','download'))
    case 'export':return api.saveAs(new Blob([await readURL(i.asset.url)],{type:'image/'+(i.asset.ext==='jpg'?'jpeg':i.asset.ext||'png')}),i.name+'_原图',i.asset.ext||'png')
    case 'codex':try{await navigator.clipboard.writeText(brief());toastMsg('已复制，可连同修改包交给 Codex')}catch{api.saveAs(new Blob([brief()],{type:'text/plain'}),'修改说明','txt')}return
    case 'package':return pack()
    case 'confirm':
      validate()
      if(unified()){
        if(multi()&&tone())E.site=await api.seedream.profile()
        if(!multi()&&!tone()&&!hero().receivedDepth)replacementInputs()
        E.status='';E.id=E.main;by('.ma-ed-right').scrollTop=0
      }else E.id=inputItems()[0].id
      E.step='confirm';E.view='compare';break
    case 'back':
     E.status='';E.timed=null
     if(studio&&E.step==='review')return
     if(E.step==='review')E.previous={id:E.id,mode:E.mode,kind:E.kind,light:E.light,dest:E.dest,destName:E.destName,prompt:E.prompt,candidates:E.candidates,snapshot:E.snapshot}
     E.step='edit';E.pendingClose=false;E.view=world()?'compare':'before';break
    case 'cancelAdjust':if(E.previous){Object.assign(E,E.previous);E.previous=null;E.step='review';E.view='compare';E.pendingClose=false}
     break
    case 'build':if(unified()&&(multi()||!tone()&&!hero().receivedDepth))return;return build()
    case 'atlas':return submitReplacement()
    case 'compose':return composeReplacement()
    case 'dest':E.dest=k;break
    case 'pick':i.pick=k;break
    case 'all':case 'none':for(const v of E.candidates)v.item.pick=a==='all'?'yes':'no';break
    case 'saveCandidate':return api.saveAs(new Blob([await readURL(reviewImage(i).url)],{type:i.candidate.ext==='jpg'?'image/jpeg':'image/png'}),i.name+'_候选',i.candidate.ext||'png')
    case 'finish':{
      const session=E
      if(studio){E.busy=true;refresh()}
      try{return await finish()}finally{if(studio&&E===session){E.busy=false;refresh()}}
    }
    case 'finishRest':for(const v of E.candidates)if(v.item.pick==='pending')v.item.pick='no';E.pendingClose=false;return finish()
    case 'keep':E.pendingClose=false;break
    case 'leave':return exit()
    case 'later':return pauseReview()
    case 'exit':clearReview(api,E);return done()
    default:return
  }
  refresh()
 }
 let previewRequest=0
 function input(el,e){
  if(!active()||E.busy)return
  const k=(el.dataset.input||el.dataset.range||'').split(':')[2]
  if(k==='reference'){
   if(e.type!=='change')return
   E.refCandidate=el.value==='none'?null:el.value;E.view=E.refCandidate?'ref':'before';E.refMode='image';return refresh()
  }
  if(k==='split'){E.split=+el.value;by('#ma-frame')?.style.setProperty('--ma-split',E.split+'%');return}
  if(canRedo(localCam())&&['redoPrompt','seed'].includes(k)){
    const i=localCam(),o=reviewOptions(i)
    if(k==='seed'){o.seed=el.value;o.locked=true}
    else o.prompt=el.value
    const v=i.versions.find(x=>x.asset===i.candidate.id)
    if(v)v.redo={...o}
    return
  }
  if(k==='prompt'||k==='seed'||k==='destName'){if(k==='prompt'){E.promptSource='';by('.ma-prompt-source')?.remove()}E[k]=el.value;E.dirty=true;return}
  if(k==='brush'||k==='expand'){E[k]=+el.value;if(el.nextElementSibling?.tagName==='OUTPUT')el.nextElementSibling.textContent=el.value+' px';return}
  if(['strength','exposure','hex'].includes(k)){
   E.color[k]=k==='hex'?el.value:+el.value;E.dirty=true
   if(el.nextElementSibling?.tagName==='OUTPUT')el.nextElementSibling.textContent=el.value+(k==='strength'?'%':'')
   if(!previewRequest)previewRequest=requestAnimationFrame(()=>{previewRequest=0;if(active())redraw().catch(report)})
  }
 }
 function keyboard(e){
   if(!active()||e.isComposing)return false
   if(e.key==='Escape'){exit();return true}
   if(E.busy)return true
   if(E.step==='review'&&(!E.maskEdit||localCam()===hero()))return (e.ctrlKey||e.metaKey)&&e.code==='KeyZ'&&!e.target.closest('input,textarea')
   if(e.target.closest('input,textarea,select,[contenteditable]'))return false
   if((e.ctrlKey||e.metaKey)&&e.code==='KeyZ'){restore();return true}
   if(e.code==='Space'&&E.view==='ref'){E.refMode=E.refMode==='image'?'mask':'image';refresh();return true}
   if(e.key==='Delete'||e.key==='Backspace'){if(E.selectRect>=0)dispatchEdit('ma:ed:rectDelete');return true}
   return false
 }
 function init(){
  if(initDone)return
  initDone=true
  document.addEventListener('change',e=>{
    if(['ma-photoFile','ma-depthFile'].includes(e.target.id))receive(e.target.files?.[0],e.target.id==='ma-depthFile')
  })
  document.addEventListener('pointerdown',pointerDown)
  document.addEventListener('pointermove',pointerMove)
  for(const type of ['pointerup','pointercancel','lostpointercapture'])document.addEventListener(type,pointerUp)
  document.addEventListener('paste',e=>{
   if(!active()||e.target.closest?.('input,textarea'))return
   const file=e.clipboardData?.files?.[0]
   if(file){e.preventDefault();e.stopImmediatePropagation();receive(file)}
  },true)
  for(const type of ['dragover','drop'])document.addEventListener(type,e=>{
    if(!active()||!e.target.closest?.('[data-ma-drop="photo"]'))return
    e.preventDefault();e.stopImmediatePropagation()
    if(type==='drop'){const file=e.dataTransfer?.files?.[0];receive(file,file?.name?.toLowerCase().endsWith('.exr'))}
  },true)
  api.dlg.addEventListener('click',e=>{
   if(active()&&(e.target.closest('[data-a="close"]')||e.target===api.dlg)){
     e.preventDefault();e.stopImmediatePropagation();exit()
   }
  },true)
  api.dlg.addEventListener('cancel',e=>{if(active()){e.preventDefault();e.stopImmediatePropagation();exit()}},true)
 }
 async function mcpDraft(camID,file,rects,ticketID){
   if(ticketID&&E?.task?.taskID!==ticketID)throw Error('原回图任务已关闭')
   if(!ticketID){
     if(api.dialogKind)throw Error('请先完成当前弹窗中的编辑')
     edit(camID)
   }
   if(!active()||E.main!==camID||E.id!==camID||E.busy)throw Error('目标改图窗口已变化')
   const item=hero(),previous=item.file
   const mask=new Uint8Array(item.w*item.h)
   for(const r of rects)for(let y=Math.floor(r.y*item.h);y<Math.ceil((r.y+r.height)*item.h);y++){
     mask.fill(255,y*item.w+Math.floor(r.x*item.w),y*item.w+Math.min(item.w,Math.ceil((r.x+r.width)*item.w)))
   }
   await receive(file,false,{ticket:E.task,mask,revision:E.revision,advice:rects.length?'update':'keep'})
   if(!item.file||item.file===previous)throw Error('回图未载入，请核对格式、尺寸和当前任务')
 }
 return {mcpDraft,mcpTicket:()=>E?.task&&{id:E.task.taskID,camID:E.main,asset:hero().asset.id,identity:hero().cam.identity},init,edit,resumeReview,pendingReviews:()=>pendingReviews(api),reviewReferences,action:code=>dispatchEdit(code).catch(report),input,keyboard,dialogClosing(kind){if(kind==='ma-edit'&&!closing)cleanup()}}
}
