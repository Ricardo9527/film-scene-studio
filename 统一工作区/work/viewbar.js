import {keyLabel} from './keyLabels.js'
import {lengthValue,unitScale} from './cameraReadout.js'
import {cameraCaption} from './cameraName.js'
import {resolveWalkCollision} from './modelCollision.js'
import {lensMM,outputOf} from "./core.js"
import {Box3,Vector3,Quaternion,Matrix4,Euler} from '@film/vendor/three.module.js'
import {clamp,rad,deg,samePose,vec,location,forward,angles,stamp} from './core.js'
import {geometryPreset,viewOptions} from './white.js'
import {set,looking} from './space.js'
const titles={plan:'蓝图',geo:'几何体',cloud:'点云',splat:'Splat'}
const icons={plan:'map',geo:'box',cloud:'component',splat:'blend'}
const toKey=k=>'vw:'+k
export default function create(api){
 const {$,icon,h,btn,ib,option,sel,tick,row,range,gap,sep,chevron,popup,hidePop,render,redraw,stage,rig,toastMsg,putText}=api
 const hasWhite=()=>api.model.hasMesh?.(api.S)&&stage.gpu
 const hasCloud=()=>api.S.cams.some(c=>{
   const a=api.asset(c.asset)
   return a?.exr&&a.pose&&a.url
 })
 const splats=()=>api.assets().filter(a=>a.kind==='splat'&&a.spz&&(a.scene===api.S.id||a.id===api.S.splat))
 const selectedSplat=()=>api.S.splat&&splats().find(a=>a.id===api.S.splat)
 const available=k=>k==='plan'||k==='geo'&&stage.gpu||k==='cloud'&&hasCloud()||k==='splat'&&stage.gpu&&splats().length>0
 function best3d(preferred){
   const splat=stage.gpu&&selectedSplat()
   if(preferred==='splat'&&splat)return 'splat'
   if(preferred==='geo'&&hasWhite())return 'geo'
   if(api.active().length)return 'cloud'
   if(hasWhite())return 'geo'
   if(splat)return 'splat'
   return stage.gpu?'geo':'cloud'
 }
 const why=k=>k==='geo'?'几何体视图需要 WebGL 2':k==='cloud'?'没有带深度和标定的参考照片':k==='splat'?'暂无高斯结果，可从渲染设置发起重建':''
 const get=k=>k.split('.').reduce((a,b)=>a[b],api.U)
 function put(k,v){const ks=k.split('.'),last=ks.pop();ks.reduce((a,b)=>a[b],api.U)[last]=v}
 const sw=(k,name,disabled=false,tip='')=>tick('vw:toggle:'+k,name,get(k),'',disabled).replace('<button ',tip?'<button data-tip="'+h(tip)+'" ':'<button ')
 const slider=(k,label,min=0,max=1,step=.01,unit='%',disabled=false,help='')=>{
   const v=get(k),t=unit==='%'?Math.round(v*100):+v.toFixed(2)
   const r=range('vw:'+k,v,min,max,step,label).replace('<input ',help?'<input data-tip="'+h(help)+'" ':'<input ')
   return row(label,(disabled?r.replace('<input ','<input disabled '):r)+'<output data-unit="'+unit+'">'+t+unit+'</output>','vwRange'+(disabled?' subdued':''))
 }
 const segment=(k,items)=>'<div class="segments">'+items.map(([v,t])=>btn('vw:pick:'+k+':'+v,h(t),'',get(k)===v?'on':'','aria-pressed="'+(get(k)===v)+'"')).join('')+'</div>'
 const fold=(name,html,open=false)=>'<details class="ctrlFold" '+(open?'open':'')+'><summary>'+icon('chevron-right',12)+name+'</summary><div>'+html+'</div></details>'
 const header=(name,extra='')=>'<div class="vwHead"><b>'+name+'</b>'+gap+extra+'</div>'
 const optHeader=(k)=>header(titles[k],ib('vw:reset:'+k,'rotate-ccw','恢复'+titles[k]+'设置','',13))
 const guideControls=()=>sw('corner','取景四角')+sw('third','三分线')+sw('center','取景中心')+sw('horizon','水平仪')+
   '<hr>'+row('画幅遮罩',sel('vw:mask','画幅遮罩',[[0,'关闭'],[1.85,'1.85 : 1'],[2,'2 : 1'],[21/9,'21 : 9'],[2.35,'2.35 : 1'],[2.39,'2.39 : 1']],api.U.mask))+
   row('取景框',range('vw:percent',api.U.percent??Math.round(stage.gw/Math.min(stage.w,stage.h*outputOf(api.S).aspect)*100),25,100,1,'取景框大小')+'<output data-unit="percent">'+(api.U.percent?api.U.percent+'%':'自动')+'</output>'+ib('vw:fit','rotate-ccw','自动适配取景框','',13))+
   sw('black','框外全黑',false,'框外全黑|V')
 function sheet(k){
   const {S,U}=api
   if(k==='view'&&!U.modelTools)api.model?.controls?.step?.()
   switch(k){
   case 'plan':return optHeader(k)+slider('blueprint.grid','网格不透明度',0,1,.01,'%',!S.ground)+slider('blueprint.contour','地形等高线')+slider('blueprint.visible','线条不透明度')+slider('blueprint.hidden','隐藏线')+sw('blueprint.colors','蓝图配色')
   case 'geo':{
    const g=U.geometry
    return optHeader(k)+segment('geometry.style',[['solid','实体'],['xray','X 光']])+row('墨色',segment('geometry.ink',[['light','深底浅线'],['dark','浅底深线']]))+
      sw('geometry.back','隐藏背面')+
      fold('表面',slider('geometry.etching','刻线')+slider('geometry.brightness','亮度')+slider('geometry.rimContrast','面明暗')+slider('geometry.depthFade','距离淡化'))+
      fold('线条',slider('geometry.visible','可见线')+slider('geometry.hidden','隐藏线')+slider('geometry.outerWidth','外轮廓宽度',.5,4,.25,' px')+
       slider('geometry.innerWidth','内部线宽度',.5,4,.25,' px')+slider('geometry.hiddenWidth','X 光宽度',.5,4,.25,' px')+
       sw('geometry.lineExtend.on','延长线条')+(g.lineExtend.on?sw('geometry.lineExtend.outlineOnly','仅延长轮廓')+slider('geometry.lineExtend.distance','延长距离',2,400,1,' px')+slider('geometry.lineExtend.byLength','按边长延长')+slider('geometry.lineExtend.minLength','最小长度',0,200,1,' px')+slider('geometry.lineExtend.fade','延长渐细'):''))+
      fold('地面',tick('vw:ground','实心地面',S.ground)+slider('geometry.grid','网格不透明度',0,1,.01,'%',!S.ground)+slider('geometry.contour','地形等高线'))
   }
   case 'cloud':return optHeader(k)+slider('cloud.points','点大小',.25,4,.25,'×',false,'点云半径倍数')+slider('cloud.confidence','最低置信度',0,1,.01,'%',false,'保留没有置信图的帧')+sw('cloud.cap','限制点大小',false,'开启后在所有距离限制大点，关闭时仅在靠近时限制')+sw('cloud.cull','背面剔除',false,'隐藏背向观察者的表面点')+'<hr>'+slider('cloud.edges','白模轮廓',0,1,.01,'%',!hasWhite())+slider('cloud.hidden','隐藏线',0,1,.01,'%',!hasWhite())+(!hasWhite()?'<p class="note">添加白模后可叠加轮廓。</p>':'')
   case 'splat':return header('Splat 版本')+splats().map(a=>'<div class="splatItem" data-splat="'+a.id+'">'+option('vw:version:'+a.id,a.name,a.id===S.splat?'check':'blend')+ib('lib:context:'+a.id,'ellipsis','版本操作')+'</div>').join('')+
    '<hr>'+slider('splat.edges','白模轮廓',0,1,.01,'%',!hasWhite())+slider('splat.hidden','隐藏线',0,1,.01,'%',!hasWhite())
   case 'nav':return header('导航')+(U.projection==='iso'?'<p class="note">等轴测使用环绕。退出后恢复之前的导航模式。</p>':
     segment('nav',[['fly','自由'],['walk','步行']])+(U.nav==='fly'?slider('flySpeed','移动速度',.5,40,.5,' m/s'):slider('runSpeed','步行速度',.5,20,.5,' m/s')+slider('eye','视线高度',.5,3,.1,' m')+slider('jump','跳跃高度',.1,5,.1,' m')+sw('collision','步行碰撞',!hasWhite())))
   case 'view':return header('投影')+segment('projection',[['normal','直线'],['iso','等轴测'],['panini','Panini'],['fish','鱼眼']])+
    (U.projection==='iso'?'<div class="turns">'+btn('vw:turn:-1',icon('rotate-ccw',14)+'向左转')+btn('vw:turn:1',icon('rotate-cw',14)+'向右转')+'</div>'+slider('isoHeight','可见高度',.5,160,.1,' m')+'<p class="note">按住 '+keyLabel('⇧')+' 环绕可吸附角度。</p>':
     U.projection!=='normal'?slider('warp',U.projection==='fish'?'鱼眼强度':'Panini 强度',.01,1,.01,''):'')+
    '<hr>'+sw('showCams','显示机位',false,'同时显示机位视锥与已采用的照片，待拍机位显示摄影机')+slider('camSize','机位大小',.25,4,.25,'×',!U.showCams,'照片平面离机位的距离，相对默认值的倍数')+slider('gizmoScale','操纵器大小',.25,2,.25,'%')
   case 'guides':return header('取景')+guideControls()
   case 'lens':return option('vw:autoLens','自动','aperture')+'<hr>'+[18,24,28,32,35,40,50,65,85,100,110].map(n=>option('vw:lens:'+n,n+' mm',Math.abs((api.outside()?api.nowCam():api.physical()).lens-n)<.05?'check':'')).join('')
   }
 }
 function show(k,b){
   if(!available(k)&&titles[k])return
   popup('vw-'+k,b,sheet(k),'settingsPop viewMenu '+(k==='lens'?'lensMenu':''))
 }
 function refresh(k){
  if(!k)return
  const open=[...api.pop.querySelectorAll('details')].map(n=>n.open),scroll=api.pop.scrollTop
  api.pop.innerHTML=sheet(k);api.pop.querySelectorAll('details').forEach((n,i)=>n.open=open[i]);api.pop.scrollTop=scroll
  const rect=api.pop.getBoundingClientRect()
  if(rect.bottom>innerHeight-8)api.pop.style.top=Math.max(8,innerHeight-8-rect.height)+'px'
 }
 function top(){
   const {S,U}=api
   const split=(k,label,i,action='vw:layer:'+k,active=U.layer===k,enabled=available(k))=>{
    const hint=enabled?label:why(k),disabled=enabled?'':'disabled'
    return '<div class="vwSplit '+(active?'chosen ':'')+(enabled?'':'disabled')+'" '+(enabled?'':'data-tip="'+hint+'"')+'>'+
       btn(action,icon(i,14)+'<span>'+label+'</span>',label,'vwMain','aria-pressed="'+active+'" '+disabled)+ib('vw:menu:'+k,'chevron-down',label+'选项','vwArrow',12,disabled)+'</div>'
   }
   const iso=U.projection==='iso'
   const title=iso?'环绕':U.nav==='fly'?'自由':'步行'
   $('#modes').innerHTML='<div class="vwSources">'+Object.keys(titles).map(k=>split(k,titles[k],icons[k])).join('')+'</div>'+sep+
     '<div class="vwModel">'+btn('md:add',icon('plus',15)+'<span>添加</span>'+chevron,'添加场景对象','modebtn')+
     btn('md:snap',icon('magnet',14)+'<span>吸附</span>'+chevron,'操纵器与吸附','modebtn')+'</div>'+gap+
     (iso?ib('vw:turn:-1','rotate-ccw','向左转|[')+ib('vw:turn:1','rotate-cw','向右转|]'):'')+
     btn('vw:menu:nav',icon(iso?'orbit':U.nav==='fly'?'navigation':'footprints',14)+'<span>'+title+'</span>'+chevron,'导航模式','modebtn nav')+
     btn('vw:menu:view',icon('eye',15)+'<span>显示</span>'+chevron,'显示设置','modebtn')+
     split('guides','取景','scan','vw:framing',U.frame,true)
   guides()
 }
 function guides(){
  const {U}=api
  const inset=U.mask!=='0'?Math.max(0,(1-outputOf(api.S).aspect/Number(U.mask))*50):0
  $('#guides').innerHTML=(U.corner?'<div class="corners"><i></i><i></i><i></i><i></i></div>':'')+
   '<div class="maskGate" style="inset:'+inset+'% 0">'+(U.third?'<div class="thirds"></div>':'')+(U.center?'<div class="cross"></div>':'')+
   (U.horizon?'<div id="level"></div>':'')+'</div>'+
   (inset?'<div class="matte" style="height:'+inset+'%"></div><div class="matte bottom" style="height:'+inset+'%"></div>':'')
 }
 function bar(){
   const {S,U}=api,ext=api.outside(),v=ext?api.nowCam():api.physical()
   const field=(id,name,unit)=>'<label class="scrubber" data-scrub="'+id+'" data-tip="左右拖动或输入'+name+'"><span>'+name+'</span>'+api.input(id,api.short(v[id],2),name,'id="bar-'+id+'" inputmode="decimal"')+'<small>'+unit+'</small></label>'
   const length=(key,name,extra='')=>{
     const value=api.short(lengthValue(v,key,U.unit),2),unit=U.unit==='imperial'?'ft':'m'
     const attrs='id="bar-'+key+'" inputmode="decimal" data-scrub-step="0.01"'+(key==='distance'?' min="'+(.01/unitScale(U.unit))+'"':'')
     const help=key==='distance'?'固定画面中心，左右拖动或输入距离来推拉相机':'左右拖动或输入机高'
     return '<label class="scrubber height '+extra+'" data-tip="'+help+'" data-scrub="'+key+'"><span>'+name+'</span>'+
       api.input(key,value,name,attrs)+'<small>'+unit+'</small></label>'
   }
   const isIso=U.projection==='iso'
   $('#lens').innerHTML=(S.movie?'<span class="ft">帧 <b id="fnum"></b></span>'+sep:'')+
   (isIso?'<span>等轴测</span>':'<div class="focalGroup">'+field('lens',ext?'观察焦距':S.movie?'拍摄焦距':'焦距','mm')+ib('vw:menu:lens','chevron-down','选择常用焦距','arrow',12)+'</div>')+
   (!ext&&!isIso?field('roll','横滚','°')+ib('vw:level','rotate-ccw','调平|\\','',13,'id="levelNow"'):'')+
   (ext?'':length('height','机高')+length('distance','距中心','dist'))+
   gap+'<span id="shotLabel"></span>'+
   ib('vw:pip','picture-in-picture-2','相机小窗',(S.movie?ext&&api.path().pip!==false:U.pip)?'on':'',16,S.movie&&!ext?'disabled':'')+(U.restore?ib('full','minimize','退出视口全屏|Esc'):'')
 }
 function update(p){
  const {S,U}=api,ext=api.outside(),v=ext?p:api.physical()
  for(const k of ['lens','roll']){
   const input=$('#bar-'+k)
   if(input&&input!==document.activeElement&&!input.hasAttribute('data-scrubbing'))input.value=api.short(v[k],k==='lens'?2:1)
  }
  if($('#level'))$('#level').style.transform='translate(-50%,-50%) rotate('+(-p.roll)+'deg)'
  if($('#levelNow'))$('#levelNow').hidden=Math.abs(p.roll)<.05
  putText('#fnum',api.path()?.t||0)
  for(const key of ['height','distance']){
   const input=$('#bar-'+key)
   if(!input)continue
   if(input!==document.activeElement&&!input.hasAttribute('data-scrubbing'))input.value=api.short(lengthValue(v,key,U.unit),2)
   input.nextElementSibling.textContent=U.unit==='imperial'?'ft':'m'
  }
  const c=api.cam(S.last)
  putText('#shotLabel',S.movie?'':c?c.id+' · '+cameraCaption(c)+(samePose(c.pose,v)?'':'　已调整'):'')
 }
 function input(el){
  const {U}=api,key=(el.dataset.range||el.dataset.input).slice(3)
  put(key,key==='mask'?el.value:+el.value)
  const out=el.nextElementSibling
  if(out?.tagName==='OUTPUT'){
   const u=out.dataset.unit
   out.textContent=(u==='%'?Math.round(get(key)*100):get(key))+(u==='percent'?'%':u)
  }
  if(key==='mask')guides()
  if(key==='eye'||key==='runSpeed'||key==='jump'||key==='flySpeed'){api.navApply();if(U.nav==='walk')api.updatePose()}
  api.saveView();redraw()
 }
 function lens(v,automatic=false){
   api.U.autoLens=automatic
   if(api.outside()){
    api.finishMove();rig.setLens(lensMM(v));api.updatePose()
   }else{api.adjust('lens',v);api.moveEnd()}
 }
 function turn(sign){
   const {U}=api,c=rig.camera,q=new Quaternion().setFromAxisAngle(new Vector3(0,1,0),-sign*Math.PI/4)
   const p=c.position.clone().sub(rig.orbitPivot).applyQuaternion(q).add(rig.orbitPivot)
   const pose={...api.nowCam(),x:p.x,y:p.y,z:p.z,...angles(q.multiply(c.quaternion))}
   api.updatePose(pose);api.transition(pose,300,true)
 }
 function collide(pos){
   const g=api.model.group?.(api.S)
   if(g)resolveWalkCollision(rig,g,pos,api.U.eye)
 }
 function setProjection(k){
  api.U.projection=k
  if(k==='iso'){
   const p=api.nowCam(),pivot=rig.target
   p.yaw=Math.round(p.yaw/45)*45;p.pitch=-35.26439;p.roll=0
   const pos=pivot.clone().addScaledVector(forward(p),-(p.depth||10))
   Object.assign(p,{x:pos.x,y:pos.y,z:pos.z})
   api.updatePose(p);api.transition(p,410,true)
  }
  top();bar();redraw()
 }
 async function activate(k,version=null){
  const {S,U}=api
  if(!available(k))return toastMsg(why(k))
  if(k==='splat'){
    const a=splats().find(item=>item.id===(version||S.splat))||splats()[0]
    if(!a)return
    try{toastMsg('读取高斯数据…');await stage.splats.select(a)}catch(e){if(api.S===S)toastMsg('无法载入高斯数据 · '+e.message);return}
    if(api.S!==S||stage.splats.current!==a.id)return
    S.splat=a.id;toastMsg(a.name+'　·　'+stage.splats.mesh.numSplats.toLocaleString()+' 个高斯点')
  }
  U.layer=S.layer=k;top();bar();redraw()
 }
 function action(code,b){
  const [,a,k,v]=code.split(':'),{U,S}=api,open=api.menu.slice(3)
  if(a==='menu')return show(k,b)
  if(a==='toggle'){
    put(k,!get(k))
    if(k==='black'||k==='corner'||k==='third'||k==='center'||k==='horizon')guides()
    api.saveView();refresh(open);redraw();return
  }
  if(a==='pick'){
   if(k==='projection')setProjection(v)
   else if(k==='nav'){U.nav=v;api.navApply();api.updatePose();top()}
   else{
    put(k,v)
    if(k.startsWith('geometry.'))Object.assign(U.geometry,geometryPreset(U.geometry.style,U.geometry.ink),{back:U.geometry.back})
   }
   refresh(open);redraw();return
  }
  if(a==='fit'){U.percent=null;api.saveView();refresh('guides');return redraw()}
  if(a==='ground'){api.remember('地面显隐');S.ground=!S.ground;refresh(open);api.leftHTML();redraw();return}
  if(a==='reset'){
   Object.assign(U[k==='plan'?'blueprint':k==='geo'?'geometry':k],viewOptions()[k==='plan'?'blueprint':k==='geo'?'geometry':k])
   refresh(open);redraw();return
  }
  hidePop()
  if(a==='layer')return activate(k)
  if(a==='version')return activate('splat',k)
  if(a==='framing'){U.frame=!U.frame;top();redraw();return}
  if(a==='autoLens'){const refs=api.active(),v=refs.length?refs.reduce((a,b)=>a+Math.atan(b.K.height*.5/b.K.fy)*2,0)/refs.length:rad(50);return lens(outputOf(api.S).sensor*.5/Math.tan(v/2),true)}
  if(a==='lens')return lens(+k)
  if(a==='turn')return turn(+k)
  if(a==='level'){api.adjust('roll',0);api.moveEnd();return}
  if(a==='pip'){
    if(S.movie){if(api.outside())api.path().pip=api.path().pip===false}
    else if(!S.cams.some(c=>api.allowed(c)))return popup('noPip',b,option('add','从当前视角添加相机','plus'))
    else U.pip=!U.pip
    bar();redraw();return
  }
 }
 function axis(k,mod=false){
  if(k===0)return api.doAction('resetView')
  if(k===5)return setProjection(api.U.projection==='iso'?'normal':'iso')
  const at=rig.orbitPivot.clone(),delta=rig.camera.position.clone().sub(at)
  const sign=mod?-1:1,r=delta.length()||rig.viewDepth
  const axes={1:[0,0,sign],3:[sign,0,0],7:[0,sign,.00001]}
  if(axes[k])delta.copy(vec(axes[k]).normalize().multiplyScalar(r))
  else if(k===9)delta.negate()
  else if([4,6,8,2].includes(k)){
    const axis=[4,6].includes(k)?new Vector3(0,1,0):new Vector3(1,0,0).applyQuaternion(rig.camera.quaternion)
    delta.applyAxisAngle(axis,rad(([4,8].includes(k)?-1:1)*15))
  }else return
  const v=looking(at.clone().add(delta),at,rig.focal);api.updatePose(v);api.transition(v,410,true)
 }
 return {action,top,bar,guides,update,input,turn,collide,available,selectedSplat,best3d,activate,lens,axis,setProjection}
}
