import {keyLabel} from './keyLabels.js'
import {lengthField,setLength,lengthValue} from './cameraReadout.js'
import {cameraCaption} from './cameraName.js'
import {installScrub} from './numberScrub.js'
import {createCoverage} from './coverageControl.js'
import {lensMM,outputOf} from "./core.js"
import * as T from '@film/vendor/three.module.js'
import {makeStore,imageOf,id} from './resources.js'
import {viewOptions} from './white.js'
import createModel from './model.js'
import createMotion from './motion.js'
import createMedia from './media.js'
import createStudio from './studio.js'
import createLibrary from './library.js'
import createViewer from './viewer.js'
import createPipeline from './pipeline.js'
import createProjects from './projects.js'
import createPlayer from './player.js'
import createViewbar from './viewbar.js'
import {Vector3} from '@film/vendor/three.module.js'
import {zipSync} from '@film/vendor/libs/fflate.module.js'
import {navigationKeys} from '@film/camera.js'
import {normalizedWheelDelta} from '@film/film-space-navigation.js'
import {Stage,Plan,read,set,overview,looking} from './space.js'
import {angles,clamp,copy,coverageFor,deg,differs,ease,fields,forward,groups,location,mix,pad,pathFrom,prepare,put,qOf,rad,retime,samePose,sample as baseSample,scene,stamp,timeKeys,vec,bytes,moveKeys} from './core.js'

const $=s=>document.querySelector(s),all=s=>[...document.querySelectorAll(s)]
const raw=$('#assets')
const {icons,data,splats}=JSON.parse(raw.textContent);raw.remove()
const h=s=>String(s??'').replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;').replaceAll('"','&quot;').replaceAll("'",'&#39;')
const icon=(name,n=16,attr='')=>name?'<svg aria-hidden="true" viewBox="0 0 24 24" width="'+n+'" height="'+n+'" class="ico '+name+'" '+attr+'>'+(icons[name]||'')+'</svg>':''
const chevron=icon('chevron-down',12),sep='<i class="sep"></i>',gap='<i class="gap"></i>'
const keyTip=tip=>{
 const at=tip.indexOf('|')
 return at<0?tip:tip.slice(0,at+1)+keyLabel(tip.slice(at+1))
}
const btn=(action,html,tip='',cls='',attr='')=>'<button type="button" data-a="'+h(action)+'" class="'+cls+'" '+(tip?'aria-label="'+h(tip.split('|')[0])+'" data-tip="'+h(keyTip(tip))+'" ':'')+attr+'>'+html+'</button>'
const ib=(a,i,tip,cls='',n=16,extra='')=>btn(a,icon(i,n),tip,'ib '+cls,extra)
const tab=(a,text,on,ico='',tip='')=>btn(a,icon(ico)+text,tip,'tab '+(on?'active':''),'aria-pressed="'+on+'"')
const option=(a,text,i='',key='',cls='')=>btn(a,icon(i,15)+'<span>'+h(text)+'</span>'+(key?'<kbd>'+h(keyLabel(key))+'</kbd>':''),'','option '+cls)
const tick=(a,label,checked,tip='',disabled=false)=>btn(a,'<span>'+label+'</span><i class="switch"></i>',tip,'toggle','role="switch" aria-checked="'+checked+'" '+(disabled?'disabled':''))
const input=(field,val,txt,attr='')=>'<input class="number" aria-label="'+h(txt)+'" data-input="'+field+'" value="'+h(val)+'" '+attr+'>'
const sel=(a,label,items,v)=>'<label class="sel"><select aria-label="'+h(label)+'" data-input="'+a+'">'+items.map(([id,txt])=>'<option value="'+id+'" '+(v==id?'selected':'')+'>'+h(txt)+'</option>').join('')+'</select>'+chevron+'</label>'
const row=(title,v,cls='')=>'<div class="row '+cls+'"><span>'+title+'</span>'+v+'</div>'
const range=(name,v,min,max,step,label)=>'<input type="range" data-range="'+name+'" aria-label="'+label+'" value="'+v+'" min="'+min+'" max="'+max+'" step="'+step+'">'
const short=(v,n=1)=>String(+v.toFixed(n))
const fieldNames={x:'X',y:'Y',z:'Z',yaw:'水平',pitch:'俯仰',roll:'横滚',lens:'焦距'}
const small=matchMedia('(max-width: 1000px)'),phone=matchMedia('(max-width: 700px)')
const frames=data.map(prepare),byId=no=>frames.find(f=>f.no===no)
const store=makeStore(frames,splats)
const asset=k=>store.get(k)
const src=(no,l=S.light)=>asset(no)?.url||byId(no)?.src[l]||''
const makeScene=(light,name,blank=false)=>{
 const s=scene(light,frames)
 Object.assign(s,{name,light,format:0,id:blank?id('scene'):light,selectionSet:blank?[]:['05'],splat:null,geoManual:false,enhanced:'',takes:[],jobs:[],styleID:null,deleted:[],stars:[],closed:[],solo:null,showPip:false,layer:'cloud'})
 if(blank){
   s.cams=[];s.paths=[];s.next=1;s.seq=1;s.pid=null;s.last=null;s.layer='geo'
   s.prompt=s.original='';s.selection={type:'free'}
   s.photoPose=looking(new Vector3(6,4,9),new Vector3(0,1,0),32)
 }
 return s
}
const starter={night:makeScene('night','夜景'),day:makeScene('day','日景')}
Object.values(starter).forEach(s=>store.init(s))
const seedProject={id:'tea',name:'竹林茶楼',scenes:starter,current:'night',favorites:[],hidden:[],files:store.all().map(a=>a.id),options:{}}
const projects=new Map([[seedProject.id,seedProject]])
let project=seedProject,scenes=project.scenes,S=scenes.night
function preferences(){
 try{return JSON.parse(localStorage.getItem('FilmScene.proto.view.2')||'{}')}catch{return {}}
}
const studioWindow=window.filmStudio===true
let touchPointer=false
// WKWebView reports a Mac trackpad press as a mouse pointer. AppKit knows
// the source at mouseDown, before the first drag delta arrives.
if(studioWindow)window.filmStudioSetTouch=value=>{touchPointer=!!value}
const freshUI=()=>({left:'cam',right:'render',lHide:studioWindow||small.matches,rHide:studioWindow||phone.matches,fold:false,layer:'cloud',
 invertMouse:false,invertTouch:false,orbitOutline:'auto',retina:true,curveDetail:1,pipRenderScale:1,alphaCutouts:true,
 map:true,frame:true,corner:true,third:false,center:false,horizon:false,black:false,mask:'0',percent:null,pip:false,nav:'fly',
 flySpeed:7,runSpeed:3,eye:1.7,jump:.5,grid:.15,loop:true,plan:{x:-3,z:-12,height:38},
 hoverOutline:true,hoverFill:true,fillAmount:.12,through:true,previews:true,unit:"metric",reduce:false,...viewOptions(),...preferences()})
let U=freshUI()
function saveView(){
 const pref=Object.fromEntries(['percent','corner','third','center','horizon','mask','black','flySpeed','runSpeed','eye','jump','collision','gizmoScale','camSize','reduce','unit','hoverFill','fillAmount','hoverOutline','through','previews'].map(k=>[k,U[k]]))
 try{localStorage.setItem('FilmScene.proto.view.2',JSON.stringify(pref))}catch{}
}
const stage=new Stage(frames,redraw),rig=stage.rig
const mini=new Plan($('#mapDots'))
const path=()=>S.paths.find(p=>p.id===S.pid)||S.paths[0]
const cam=id=>S.cams.find(c=>c.id===id)
const eye=()=>S.selection?.type==='cam'?cam(S.selection.id):null
const outside=()=>!!(S.movie&&path()?.view==='outside')
const sample=(p,t=p.t)=>player?.sample?.(p,t)||motion?.sample?.(p,t)||baseSample(p,t)
// Camera navigation in the editing view belongs to the observer. The photographed
// pose is sampled independently and only an actual edit can replace it.
function physical(){
 const p=S.movie&&path()
 if(!p)return S.photoPose
 const preview=motion?.display?.(p)
 return preview&&preview!==p?motion.sample(preview,p.t):p.draft||sample(p)
}
// Fit only the initial edit view. Further visits recall the exact observer.
// Keep a side angle on short push-ins so the end points can be picked independently.
function editView(p){
 const bounds=new T.Box3(),first=sample(p,0),start=vec(location(first))
 for(let t=0;t<=p.end;t++)bounds.expandByPoint(vec(location(sample(p,t))))
 if(bounds.isEmpty()||!Number.isFinite(bounds.max.x))return overview(physical())
 const mid=bounds.getCenter(new T.Vector3()),size=bounds.getSize(new T.Vector3())
 const orbit=p.kind==='orbit',out=orbit?start.clone().sub(mid):start.clone().sub(vec(location(sample(p,p.end))))
 out.y=0
 if(out.lengthSq()<1e-6){out.copy(forward(first)).negate();out.y=0}
 if(out.lengthSq()<1e-6)out.z=1
 out.normalize().applyAxisAngle(new T.Vector3(0,1,0),rad(orbit?43:66))
 out.y=orbit?.52:.38;out.normalize()
 const lens=28,format=outputOf(S),w=stage.w||960,h=stage.h||540
 const px=(stage.gh||Math.min(h,w/format.aspect))*lens/format.sensor
 const span=Math.max(.95,orbit?Math.max(size.x,size.z):size.length())
 const distance=Math.max(1.7,span*px/Math.min(w*(orbit?.43:.4),h*.84),size.y*px/(h*.58))
 return looking(mid.clone().addScaledVector(out,distance),mid,lens)
}
const target=()=>outside()?(path().outside??=editView(path())):physical()
const allowed=(c,s=S)=>!s.modelSolo?.length&&!!c?.enabled&&(!c.src||s.refs)&&(!s.solo||s.solo===c.id)&&!s.closed?.includes(c.batch)
const active=(s=S)=>s.cams.filter(c=>c.asset&&allowed(c,s)).map(store.frameFor).filter(Boolean)
const staged=(s=S)=>s.cams.filter(c=>!c.asset&&c.enabled)
const taskName=()=>S.movie?'视频':'图片'
const assets=()=>project.files.map(asset).filter(a=>a&&!project.hidden.includes(a.id))
const addAsset=(a,proj=project)=>{const added=store.add(a);if(!proj.files.includes(added.id))proj.files.push(added.id);return added}
const saveVersion=(cid,data,{scene:sid=S.id,projectID,adopt=true}={})=>{
 const proj=projectID?projects.get(projectID):Array.from(projects.values()).find(a=>a.scenes[sid])||project
 const sc=proj.scenes[sid];if(!sc)throw Error('来源场景已移除')
 const c=sc.cams.find(v=>v.id===cid)
 const a=store.save(sc,c,data,{adopt})
 if(!proj.files.includes(a.id))proj.files.push(a.id)
 const f=c&&store.frameFor(c)
 if(f)stage.warm(f).then(redraw).catch(handleError)
 return a
}
const scrolls={},thumbs=new Map(),downloads=new Map()
let play=false,playStart=0,playBase=0,raf=0,tween=null,dirty=true,lastTime=0,drag=null,spaceHeld=false
let dialogKind='',menu='',lastFocus=null,popFocus=null,toastTimer=0,tipTimer=0,waitTimer=0
let referenceHash='',cov,curve=[],selectedKey=null,loading=true,viewer=null
const tip=$('#tip'),pop=$('#pop'),dlg=$('#dlg'),toast=$('#toast')
const reduced=matchMedia('(prefers-reduced-motion: reduce)')
set(rig,S.photoPose)
function handleError(e){
 if(e?.name==='AbortError')return
 console.error(e);toastMsg(e?.message||'操作没有完成')
}
window.addEventListener('unhandledrejection',e=>{e.preventDefault();handleError(e.reason)})
import {createHistory} from './history.js'
const changes=createHistory(()=>project)
function remember(label,s=S){changes.remember(label,s)}
function resetTransient(){
 scrubber?.cancel()
 studio?.resetTransient?.();motion?.resetTransient?.();model?.resetTransient?.()
 selectedKey=null;drag=null;pinch=null;clearTimeout(wheelEnd);spaceHeld=false
}
function history(back){
 const result=changes.step(back,S)
 if(!result)return toastMsg(back?'没有可撤销的编辑':'没有可重做的编辑')
 stop();rig.stop();resetTransient()
 S=scenes[S.id]=result.data
 if(S.movie&&!S.paths.some(a=>a.id===S.pid))S.movie=false
 if(S.selection?.type==='cam'&&!cam(S.selection.id))S.selection={type:'free'}
 transition(target());refreshScene();toastMsg((back?'已撤销':'已重做')+' · '+result.label)
}
function toastMsg(msg){clearTimeout(toastTimer);if(dlg.open){let n=dlg.querySelector('.feedback');if(!n){n=document.createElement('p');n.className='feedback';n.setAttribute('role','status');dlg.querySelector('.dlgBody').append(n)}n.textContent=msg;n.scrollIntoView({block:'nearest'});toastTimer=setTimeout(()=>n.remove(),2800);return}toast.hidden=false;toast.textContent=msg;toastTimer=setTimeout(()=>toast.hidden=true,2350)}
function nowCam(){return read(rig)}
function stop(){if(play){play=false;redraw()}const b=$('[data-a="play"]');if(b){b.innerHTML=icon('play',16);b.setAttribute('aria-label','播放');b.dataset.tip='播放|空格'}}
function updatePose(p=nowCam()){
 if(S.movie&&!outside())p=motion?.constrain?.(p)||p
 if(outside())path().outside={...p}
 else if(S.movie)path().draft=samePose(p,sample(path()))?null:{...p}
 else S.photoPose={...p}
 redraw()
}
function finishMove(){
 if(tween){set(rig,tween.to);tween=null}
 rig.stop();redraw()
}
function transition(to,ms=410,observerOnly=false){
 if(!observerOnly||!outside())stop()
 rig.stop()
 const from=nowCam()
 if(U.reduce||reduced.matches||samePose(from,to)){set(rig,to);tween=null}
 else tween={from,to:{...to},start:performance.now(),ms}
 redraw()
}
function startMove(){
 if(play&&!outside())stop()
 if(tween){tween=null;updatePose()}
}
function putText(s,text){
 const el=$(s);if(el&&el.textContent!==String(text))el.textContent=text
}
function hideTip(){tip.hidden=true;clearTimeout(tipTimer)}
function showDialog(kind,title,body,footer='',cls=''){
 hidePop();hideTip();stop();rig.stop();toast.hidden=true;if(kind!=='photo')viewer=null
 if(!dlg.open)lastFocus=document.activeElement
 dialogKind=kind;dlg.className=cls
 dlg.innerHTML='<div class="dlgHead"><h2 id="dlgTitle">'+h(title)+'</h2>'+gap+ib('close','x','关闭|Esc','',17)+'</div><div class="dlgBody">'+body+'</div>'+(footer?'<div class="dlgFoot">'+footer+'</div>':'')
 if(!dlg.open)dlg.showModal()
 const primary=dlg.querySelector('[autofocus]')||dlg.querySelector('.primary')||dlg.querySelector('[data-a="close"]')
 primary?.focus({preventScroll:true})
 if(primary instanceof HTMLInputElement)primary.select()
}
function closeDialog(){
 if(dialogKind==='atmosphere'&&media?.changingAtmosphere)return toastMsg('正在处理本次换景，请稍候。')
 hidePop();studio?.dialogClosing?.(dialogKind);files?.dialogClosing?.(dialogKind);media?.dialogClosing?.(dialogKind);viewerKit?.dialogClosing?.(dialogKind);player?.dialogClosing?.(dialogKind);pipeline?.dialogClosing?.(dialogKind)
 clearInterval(waitTimer);waitTimer=0
 if(!dlg.open)return
 dialogKind='';dlg.close();viewer=null;dlg.replaceChildren()
 if(lastFocus?.isConnected)lastFocus.focus({preventScroll:true})
 else $('#stage').focus({preventScroll:true})
}
const ok=(a,txt)=>btn('close','取消')+btn(a,txt,'','primary')
const formInput=(id,label,v,attrs='')=>'<label class="textRow"><span>'+label+'</span><input id="'+id+'" aria-label="'+label+'" value="'+h(v)+'" '+attrs+'></label>'
const textField=(title,v)=>formInput('name',title,v,'autofocus maxlength="40"')
function hidePop(returnFocus=false){
 if(pop.hidden)return
 pop.hidden=true;pop.replaceChildren();menu=''
 if(pop.parentNode!==document.body)document.body.append(pop)
 if(returnFocus&&popFocus?.isConnected)popFocus.focus({preventScroll:true})
}
function popup(name,b,html,cls=''){
 if(!pop.hidden&&menu===name){hidePop();return}
 hideTip();hidePop();menu=name
 popFocus=b instanceof Element?b:document.activeElement
 const box=b instanceof Element?b.getBoundingClientRect():{left:b.x,right:b.x,top:b.y,bottom:b.y}
 if(dlg.open)dlg.append(pop)
 pop.className=cls;pop.innerHTML=html;pop.hidden=false
 const w=pop.offsetWidth,t=pop.offsetHeight
 let x=box.left+w>innerWidth-8?box.right-w:box.left,y=box.bottom+6
 if(y+t>innerHeight-8)y=box.top-t-6
 pop.style.left=clamp(x,8,innerWidth-w-8)+'px';pop.style.top=clamp(y,8,innerHeight-t-8)+'px'
 pop.querySelector('button:not(:disabled)')?.focus({preventScroll:true})
}
function saveAs(blob,title,ext){
 const name=title.replace(/[\\/:*?"<>|]/g,'_')
 const n=(downloads.get(name+ext)||0)+1;downloads.set(name+ext,n)
 const a=document.createElement('a'),url=URL.createObjectURL(blob)
 a.href=url;a.download=name+(n>1?'_'+n:'')+'.'+ext;document.body.append(a);a.click();a.remove()
 setTimeout(()=>URL.revokeObjectURL(url),30000)
 toastMsg('已请求下载　'+a.download)
}
function navApply(){
 rig.navigate({mode:U.nav,flySpeed:U.flySpeed,runSpeed:U.runSpeed,eye:U.eye,jump:U.jump})
}
function applyViewportPreferences(old={}){
 // ModelCache checks the current sampling detail lazily, including scenes
 // revisited later. The camera pose and the project stay untouched.
 if(old.unit!==U.unit&&stage.ready)render()
 else redraw()
}
function focusMode(){
 if(U.restore){Object.assign(U,U.restore);delete U.restore}
 else {U.restore={lHide:U.lHide,rHide:U.rHide,fold:U.fold};U.lHide=U.rHide=U.fold=true}
 render()
}
let onConfirm=null
function confirm(title,description,fn){
 onConfirm=fn;showDialog('confirm',title,'<p>'+h(description)+'</p>',ok('confirmOK','确定'))
}
const hit=(x,y)=>stage.hit(x,y)
function planPoint(x,y){
 const {w,h}=stage,f=U.plan.height/h
 return new Vector3(U.plan.x+(x-w/2)*f,0,U.plan.z+(y-h/2)*f)
}
function scenePoint(id){
 const obj=model?.find?.(id,S)
 if(!obj)return null
 const b=new T.Box3().setFromObject(obj)
 return b.isEmpty()?obj.getWorldPosition(new Vector3()):b.getCenter(new Vector3())
}
let studio,model,motion,media,library,viewerKit,pipeline,files,player,viewbar
const api={leaveMotion,resetViewPrefs:()=>{U=freshUI();for(let k of ["percent","mask","black","third","horizon","center","reduce"])U[k]=({percent:null,mask:"0"})[k]??false;U.percent=null;saveView()},get S(){return S},get U(){return U},get scenes(){return scenes},get project(){return project},get projects(){return projects},
 get play(){return play},get spaceHeld(){return spaceHeld},get tween(){return tween},get dialogKind(){return dialogKind},get menu(){return menu},get selectedKey(){return selectedKey},
 get model(){return model},get motion(){return motion},get media(){return media},get viewer(){return viewerKit},get library(){return library},
 get files(){return files},get player(){return player},get pipeline(){return pipeline},get studio(){return studio},get viewbar(){return viewbar},
 get cov(){computeRefs();return cov},get drag(){return drag},
 $,all,icon,h,btn,ib,tab,option,tick,sel,row,range,input,formInput,short,pad,gap,sep,chevron,ok,showDialog,closeDialog,popup,hidePop,
 toastMsg,saveAs,confirm,doAction,remember,history,scrolls,rig,stage,render,redraw,draw,rightHTML,leftHTML,dockHTML,refreshScene,updatePose,
 closeSheet,nowCam,physical,transition,applyFree,adjust,seek,work,path,stop,record,active,staged,allowed,src,byId,selectCam,cam,eye,recall,addCam,
 navApply,applyViewportPreferences,hit,planPoint,pickObject:(x,y)=>stage.meshHit(x,y),objectPoint:scenePoint,toScreen:p=>stage.project(p),
 capture:(p,opt)=>stage.capture(p,opt),refreshLook:()=>{viewerKit.refreshLook?.();player.refreshLook?.()},asset,assets,addAsset,saveVersion,image:imageOf,
 frameFor:store.frameFor,switchScene,cloneScene,makeScene,showAsset:a=>a.kind==='photo'?viewerKit.show(a):a.kind==='video'?player.open(a):library.showSplat(a),
 takeBar:()=>player?.takeBar?.()||'',takeImage:()=>motion?.visualState?.preview?null:player?.takeImage?.(),onMotionEdit:(p,next)=>player?.onEdit?.(p,next),
 selectProject,computeRefs,showTop,showModes,lensBar,taskName,thumbs,saveView,putText,finishMove,handleError,togglePlay,
 frame:()=>physical(),outside,sample,small,phone,changes,toast,dlg,pop,hideTip,changeMode,moveEnd,rememberScene:(label,s)=>changes.remember(label,s),rememberLibrary:(label,k)=>changes.remember(label,S,k),
 get zoomMounted(){return !!U.restore}
}
stage.configure(api)
model=createModel(api);motion=createMotion(api);media=createMedia(api);studio=createStudio(api);library=createLibrary(api)
viewerKit=createViewer(api);pipeline=createPipeline(api);files=createProjects(api);player=createPlayer(api);viewbar=createViewbar(api)
const updateCoverage=createCoverage(api)
const channels={md:model,mo:motion,ma:media,st:studio,lib:library,vi:viewerKit,job:pipeline,pr:files,mv:player,vw:viewbar}
const channel=code=>code?.includes(':')?channels[code.split(':')[0]]:null
function initState(){
 S.selectionSet??=[];S.closed??=[];S.saved??=[]
 motion.ready?.(S);if(!S.paths.length)S.movie=false
 if(S.movie)S.pid=path().id
}
function cloneScene(name,from=S){
 const sc=copy(typeof from==='string'?scenes[from]:from)
 sc.id=id('scene');sc.name=name;sc.jobs=[];sc.maReviews=[]
 for(const c of sc.cams){
   const old=c.identity;c.identity=id('cam')
   if(thumbs.has(old))thumbs.set(c.identity,thumbs.get(old))
   c.history=[...new Set([...(c.history||[]),c.asset].filter(Boolean))]
 }
 scenes[sc.id]=sc
 return sc
}
function selectProject(p,openHome=true,requireReady=false){
 if(!p?.scenes)return
 changes.finish();project.current=S.id;project=p;scenes=p.scenes
 referenceHash=null
 const loaded=switchScene(p.current||Object.keys(scenes)[0],true,requireReady)
 if(openHome)files.home()
 return loaded
}
async function switchScene(sid,force=false,requireReady=false){
 if(!scenes[sid]||!force&&S.id===sid)return
 changes.finish();resetTransient();stop();rig.stop();hidePop();viewerKit.finish();closeDialog()
 U.hoverID=null;S.layer=U.layer;S.pip=U.pip;S.cameraUI={projection:U.projection,isoHeight:U.isoHeight,warp:U.warp,plan:copy(U.plan)}
 S=scenes[sid];project.current=sid;initState()
 U.pip=!!S.pip;selectedKey=null
 const {projection='normal',isoHeight=18,warp=.4,plan={x:-3,z:-12,height:38}}=S.cameraUI||{}
 Object.assign(U,{projection,isoHeight,warp,plan:copy(plan)})
 enterSceneView(S.layer);navApply()
 stage.ready=false;loading=true;$('#splash').hidden=false;$('#splash').textContent='载入 '+S.name
 transition(target(),550);render()
 const opening=S
 try{
   await stage.light(active())
   if(S!==opening)return
   loading=false;$('#splash').hidden=true
   await loadSceneSplat()
   redraw()
 }catch(e){
   if(S!==opening)return
   loading=false;$('#splash').hidden=true
   if(requireReady)throw e
   handleError(e)
 }
}
function computeRefs(){
 const refs=active(),tag=S.format+':'+refs.map(f=>f.worldID).join('/')
 if(tag!==referenceHash||!cov){cov=coverageFor(refs,outputOf(S));referenceHash=tag}
 return refs
}
function refreshScene(){
 referenceHash='';initState()
 const refs=computeRefs();stage.light(refs).catch(handleError);render()
}
function enterSceneView(preferred){
 // A blueprint is a temporary editing view, even when an older file saved it.
 U.layer=S.layer=viewbar.best3d(preferred)
 if(!S.cams.length&&!S.paths.length&&!model.hasMesh(S)&&U.layer==='geo'){
   U.nav='fly';U.projection='normal'
 }
}
async function loadSceneSplat(){
 if(U.layer!=='splat')return
 const scene=S,key=S.splat
 try{await stage.splats.select(asset(key))}
 catch(e){
   if(S!==scene||S.splat!==key||U.layer!=='splat')return
   U.layer=S.layer=active().length?'cloud':'geo'
   render();toastMsg('无法载入高斯数据 · '+e.message)
 }
}
function validateLayer(){
 if(!viewbar.available(U.layer)||U.layer==='splat'&&!viewbar.selectedSplat()){
   U.layer=best3d()
   if(U.layer==='splat')loadSceneSplat()
 }
 if(!model.hasMesh(S))S.geo=false
}
function showTop(){files.top()}
function showModes(){viewbar.top()}
function lensBar(){viewbar.bar()}
function sideState(){
 const d=$('#desk')
 d.dataset.panel=U.left; d.classList.toggle('lHide',U.lHide);d.classList.toggle('rHide',U.rHide);d.classList.toggle('fold',U.fold)
 d.classList.toggle('soloWorkspace',!!U.restore)
 for(const [el,on] of [['#left',!U.lHide],['#right',!U.rHide]])$(el).inert=!on
 $('#shade').hidden=!(small.matches&&!U.lHide||phone.matches&&!U.rHide)
}
function closeSheet(){
 if(!small.matches)return
 U.lHide=true;if(phone.matches)U.rHide=true;sideState();showTop()
}
let currentLeft='',currentRight=''
function replacePanel(which,key,val){
 const el=$(which),old=which==='#leftBody'?currentLeft:currentRight
 if(old)scrolls[old]=el.scrollTop
 el.innerHTML=val;el.scrollTop=scrolls[key]||0
 if(which==='#leftBody')currentLeft=key;else currentRight=key
}
function leftHTML(){
 $('#leftTabs').innerHTML=tab('left:objects','场景物体',U.left==='objects')+tab('left:cam','摄影机',U.left==='cam')+tab('left:paths','运镜',U.left==='paths')
 const name=U.left==='paths'?motion.left?.():U.left==='objects'?model.left?.():studio.left()
 replacePanel('#leftBody',S.id+'/l/'+U.left,name||'')
 $('#mapWrap').hidden=U.left!=='cam'||!S.cams.length
 $('#mapBox').hidden=!U.map
 $('#mapHead').innerHTML=btn('toggleMap',icon('map',14)+'机位分布'+gap+icon(U.map?'chevron-down':'chevron-up',13),'','full')
}
function rightHTML(){
 $('#rightTabs').innerHTML=tab('right:props','属性',U.right==='props','settings-2')+tab('right:render','渲染设置',U.right==='render','sliders-horizontal')
 const selType=S.selection?.type
 // Reopening the sidebar calls render(). Defer the camera's depth scan and
 // coverage calculation, but keep the independent capture footer current.
 if(U.rHide&&U.layer==='cloud'&&U.right==='props'&&selType==='cam'){
   if(currentRight)replacePanel('#rightBody','','')
 }else{
   let section=''
   if(U.right==='render')section=pipeline.settings()
   else if(['object','model'].includes(selType))section=model.inspector?.()
   else if(selType==='cam')section=studio.inspector()
   else if(S.movie||['path','key','point'].includes(selType))section=motion.inspector?.()
   else section=studio.inspector()
   replacePanel('#rightBody',S.id+'/r/'+U.right+'/'+(U.right==='props'?selType+'/'+(S.selection?.id||''):'settings'),section||'<p class="empty">选择对象查看属性</p>')
 }
 $('#settingsAux').innerHTML=pipeline.settingsAux()
 $('#rightBottom').innerHTML=pipeline.footer()
}
function dockHTML(){
 const old=$('#strip')?.scrollLeft||0
 const lens=$('#lens'),viewerSlot=$('#photoTools')||document.createElement('div')
 viewerSlot.id='photoTools'
 $('#lower').classList.toggle('movie',S.movie)
 $('#desk').classList.toggle('isTimeline',S.movie)
 $('#dockBar').innerHTML='<div class="dockTabs">'+tab('work:photo','机位栏',!S.movie,'gallery-horizontal')+tab('work:movie','时间线',S.movie,'chart-no-axes-gantt')+'</div>'+sep+
   (S.movie?'<div class="moHost">'+(motion.bar?.()||'')+'</div>':studio.stripBar())+
   ib('collapse',U.fold?'chevron-up':'chevron-down',U.fold?'展开底栏':'收起底栏','',15)
 if(S.movie)$('#middle').append(lens)
 else{
   $('#dockBar .dockTabs').nextElementSibling.after(lens,viewerSlot)
   viewerKit.mount?.()
 }
 $('#dockBody').hidden=U.fold
 $('#dockBody').innerHTML=S.movie?motion.body?.()||'':studio.strip()
 if($('#strip'))$('#strip').scrollLeft=old
 curve=S.movie?Array.from({length:path().end+1},(_,i)=>sample(path(),i)):[]
}
function render(){
 hideTip();validateLayer();viewerKit.validate();files.empty?.();computeRefs();showTop();sideState();leftHTML();showModes();lensBar();rightHTML();dockHTML();redraw()
 api.startFlow?.('refresh')
}
function draw(){
 if(!stage.ready)return
 const p=nowCam(),refs=computeRefs(),ext=outside()
 const shot=physical(),ipp=!pipeline?.editingRegion&&(ext?path().pip!==false:!S.movie&&U.pip)
 $('#pip').hidden=!ipp||U.layer==='plan'&&!S.movie
 let pc=[cam(S.preview),eye(),cam(S.last),...S.cams].find(c=>allowed(c))
 if(!pc&&!S.movie){$('#pip').hidden=true;putText('#pipLabel','')}
 const pip=ipp?(S.movie?shot:pc?.pose||null):null
 if(pip&&$('#pip').style.getPropertyValue('--pip-aspect')!==String(outputOf(S).aspect))$('#pip').style.setProperty('--pip-aspect',outputOf(S).aspect)
 if(pip)putText('#pipLabel',S.movie?stamp(path().t,path().fps):pc?pc.id+' · '+cameraCaption(pc):'当前取景')
 stage.draw({active:refs,pose:p,pip,external:ext,layer:U.layer,ground:S.ground,grid:U.grid,percent:U.percent,
    frame:U.frame,black:U.black})
 if(!$('#mapWrap').hidden&&U.map&&!U.lHide){
   mini.draw(refs,shot,S.cams.filter(c=>allowed(c)),S.movie?curve:[])
   pins($('#mapPins'),mini)
 }
 updateCoverage(cov,p)
 viewbar.update(p)
 motion.update?.()
 model.update?.()
 studio.update?.();pipeline.update?.();player.update?.()
}
let moved=false
function moveEnd(){
 if(S.movie&&!outside()&&!play&&path()?.draft)motion.auto?.()
 moved=false
}
function redraw(){dirty=true;if(!raf)raf=requestAnimationFrame(frame)}
function frame(time){
 raf=0
 const dt=lastTime?Math.max(0,(time-lastTime)/1000):0;lastTime=time
 // Advance transport from elapsed time, even during an observer navigation tween.
 if(play&&S.movie){
   const p=path(),count=p.end+1
   let t=playBase+Math.floor(Math.max(0,time-playStart)*(p.playFPS||p.fps)/1000)
   if(t>=count){
     if(U.loop)t%=count
     else {stop();t=p.end}
   }
   if(t!==p.t){
     p.t=t
     if(!outside())set(rig,sample(p))
     dirty=true
   }
 }
 let navigating=false
 if(tween){
   const t=clamp((time-tween.start)/tween.ms,0,1)
   set(rig,stage.tweenPose(tween,t))
   if(t===1)tween=null
   dirty=true
 }else if((!play||outside())&&(rig.keys.size||rig.velocity.lengthSq()||rig.jumpTime!=null)){
   const start=rig.jumpTime,original=rig.camera.position.clone()
   if(rig.step(dt)||start!=null){
      if(U.nav==='walk'&&U.collision)viewbar.collide(original)
      moved=true;updatePose()
   }
   navigating=!!([...rig.keys].some(k=>!k.startsWith('Shift'))||rig.velocity.lengthSq()||rig.jumpTime!=null)
   if(!navigating&&moved)moveEnd()
 }
 // Observe consecutive frames only during rotation. A long idle between
 // input events isn't a slow frame. Restore the outline on pointer release.
 const rotating=studioWindow&&drag?.moved&&!drag.second&&['orbit','look'].includes(drag.mode)
 if(rotating&&U.orbitOutline==='auto'&&!drag.touch){
   if(drag.frameAt!=null&&time-drag.frameAt>1000/40&&!drag.slow){drag.slow=true;dirty=true}
   drag.frameAt=time
 }
 if(dirty){dirty=false;draw()}
 if((tween||play||navigating||rotating&&U.orbitOutline==='auto'&&!drag.touch&&!drag.slow)&&!raf)raf=requestAnimationFrame(frame)
 if(!raf)lastTime=0
}
function pins(el,projector) {
 let out='',used=[],w=el.clientWidth,b=el.clientHeight
 for(const c of S.cams){
  if(!allowed(c))continue
  const p=projector.project(c.pose)
  if(!p.ok||p.x<0||p.x>w||p.y<0||p.y>b)continue
  let x=clamp(p.x,13,w-13),y=clamp(p.y,13,b-13),k=0
  while(used.some(a=>Math.abs(x-a.x)<24&&Math.abs(y-a.y)<22)&&k<80){
    k++;const r=Math.ceil(k/8),a=(k-1)*Math.PI/4
    x=clamp(p.x+Math.cos(a)*r*26,13,w-13);y=clamp(p.y+Math.sin(a)*r*25,13,b-13)
  }
  used.push({x,y})
  if(k)out+='<svg class="leader" width="100%" height="100%"><path d="M'+p.x+' '+p.y+'L'+x+' '+y+'"/></svg>'
  out+=btn('st:pin:'+c.id,c.id,cameraCaption(c)+' · 选中机位','pin mapPin'+(eye()?.id===c.id?' selected':''),'style="left:'+x+'px;top:'+y+'px"')
 }
 if(el._last!==out){el._last=out;el.innerHTML=out}
}
function applyFree(p,ms=530){
 if(U.layer==='plan')U.layer=best3d()
 if(S.movie){path().view='outside';path().outside=copy(p)}else S.photoPose=copy(p)
 transition(p,ms,true);render()
}
function best3d(){return viewbar.best3d()}
function selectCam(key){studio.select(key)}
function addCam(source){viewerKit.finish();studio.add(source)}
function leaveMotion(){
 if(!S.movie)return
 stop();selectedKey=null;tween=null;rig.stop()
 pipeline.closeRegion?.();viewerKit.finish?.()
 S.photoPose=copy(nowCam());S.movie=false;S.selection={type:'free'};S.selectionSet=[];U.fold=false
 S.last=null;S.preview=null
 render()
}
function recall(key){
 const c=cam(key);if(!c)return
 leaveMotion()
 if(U.layer==='plan')U.layer=best3d()
 if(c.projection){U.projection=c.projection;U.warp=c.warp??U.warp;U.isoHeight=c.isoHeight??U.isoHeight}
 else U.projection='normal'
 S.last=key;S.photoPose=copy(c.pose)
 S.preview=key
 viewerKit.followCamera(c)
 transition(c.pose,200);studio.select(key);closeSheet();showModes();lensBar()
 if(!allowed(c))toastMsg(c.asset&&!S.refs?'参考组已隐藏，已召回构图':'机位已停用，已召回构图')
}
function work(movie,pid){
 pipeline.closeRegion?.();viewerKit.finish?.()
 U.fold=false
 if(movie&&!S.paths.length)return motion.newPath()
 if(S.movie===movie&&pid==null){sideState();dockHTML();redraw();return}
 stop();selectedKey=null
 if(pid!=null)S.pid=pid
 S.movie=movie
 if(movie&&U.layer==='plan')U.layer=best3d()
 if(movie){S.selection={type:'path',id:S.pid};S.selectionSet=[];U.right='props'}
 else {S.selection=cam(S.last)?{type:'cam',id:S.last}:{type:'free'};S.selectionSet=cam(S.last)?[S.last]:[]}
 transition(target(),485);render()
}
function changeMode(){
 if(!S.movie){U.frame=!U.frame;showModes();redraw();return}
 stop();let p=path()
 if(!outside()){p.view='outside';p.outside??=editView(p);p.pip??=true}
 else p.view='shot'
 if(U.layer==='plan')U.layer=best3d()
 transition(target(),480);render()
}
function seek(t,mark=null){
 if(!S.movie)return
 stop();if(!outside())tween=null;rig.stop()
 let p=path();p.t=clamp(Math.round(t),0,p.end);p.draft=null
 if(!outside())set(rig,sample(p))
 selectedKey=mark
 S.selection=mark?{type:'key',id:p.id}:{type:'path',id:p.id}
 if(U.right==='props')rightHTML()
 redraw()
}
function togglePlay(){
 if(!S.movie)return
 if(play){stop();return}
 if(motion.busy||!path()||path().hidden)return
 if(tween&&outside())finishMove()
 let p=path();seek(p.t===p.end?0:p.t)
 play=true;playStart=performance.now();playBase=p.t
 let b=$('[data-a="play"]');if(b){b.innerHTML=icon('pause');b.setAttribute('aria-label','暂停');b.dataset.tip='暂停|空格'}
 redraw()
}
function record(which='diff'){
 if(!S.movie)return addCam()
 if(play)return
 finishMove();motion.record(which)
}
function adjust(k,n){
 if(!Number.isFinite(n))return
 if(outside()){
   if(k==='lens')return viewbar.lens(n)
   return
 }
 if(play)return
 if(path()?.selected&&S.movie&&!path()?.takeover)player.takeover()
 if(k==='lens')n=lensMM(n)
 if(k==='pitch')n=clamp(n,-89.99,89.99)
 if(['roll','yaw'].includes(k))n=((n+180)%360+360)%360-180
 finishMove()
 let pose=lengthField(k)?setLength(physical(),k,n,U.unit):{...physical(),[k]:n}
 if(S.movie&&lengthField(k))pose=motion?.constrain?.(pose)||pose
 if(!outside())set(rig,pose)
 if(S.movie)path().draft=!samePose(pose,sample(path()))||pose.smooth!==sample(path()).smooth?pose:null
 else S.photoPose=pose
 redraw()
}
function doAction(code,b,e={}){
 if(viewerKit.opened&&!dlg.open&&!/^(vi:|st:tile:|st:pin:|st:select:|st:recall:|vw:pip|toggleLeft|toggleRight|collapse|ma:)/.test(code))viewerKit.finish()
 const chan=channel(code)
 const [a,v]=code.split(':')
 if(!code.startsWith('vw:')&&!code.includes(':menu:')&&!code.startsWith('menu:')&&!code.startsWith('mo:')&&!code.startsWith('md:'))hidePop()
 if(chan){
   if(a==='ma'&&v==='edit'){viewerKit.finish();return media.edit(code.split(':')[2],code.split(':')[3])}
   if(b&&pop.contains(b)&&a!=='vw'&&a!=='mo'&&a!=='md')hidePop()
   return chan.action?.(code,b,e)
 }
 switch(a){
 case 'close':return closeDialog()
 case 'confirmOK':{const cb=onConfirm;onConfirm=null;closeDialog();return cb?.()}
 case 'undo':return history(true)
 case 'redo':return history(false)
 case 'toggleLeft':U.lHide=!U.lHide;if(phone.matches)U.rHide=true;return render()
 case 'toggleRight':U.rHide=!U.rHide;if(small.matches)U.lHide=true;return render()
 case 'left':U.left=v;leftHTML();sideState();return redraw()
 case 'right':U.right=v;rightHTML();return redraw()
 case 'toggleMap':U.map=!U.map;leftHTML();return redraw()
 case 'collapse':U.fold=!U.fold;sideState();dockHTML();return redraw()
 case 'modeC':return changeMode()
 case 'full':return focusMode()
 case 'moNew':return motion.newPath()
 case 'resetView':return cam(S.last)?recall(S.last):cam('05')?recall('05'):applyFree(looking(new Vector3(6,4,9),new Vector3(0,1,0)))
 case 'overview':return files.overview()
 case 'focus':if(outside()&&U.layer!=='plan'){const p=path();p.outside=editView(p);return transition(p.outside,360,true)}return eye()?studio.focus(eye().id):S.selection.type==='model'?model.focus?.(S.selection.id):files.overview()
 case 'work':return work(v==='movie')
 case 'add':return addCam()
 case 'key':return record(e.shiftKey?'all':'diff')
 case 'play':return togglePlay()
 case 'loop':U.loop=!U.loop;dockHTML();return redraw()
 case 'pin':return studio.action('st:pin:'+v,b,e)
 case 'recall':return recall(v)
 case 'viewer':return viewerKit.show(asset(v))
 case 'jobs':return pipeline.jobs()
 case 'library':return library.open()
 case 'help':return files.help()
 case 'export':return files.exportBox()
 case 'shoot':return pipeline.prepare()
 }
}
let lastClick={}
document.addEventListener('click',e=>{
 if(e.defaultPrevented)return
 const b=e.target.closest('button[data-a]')
 if(!b||b.disabled)return
 if(loading&&b.closest('#desk'))return
 const code=b.dataset.a,now=performance.now()
 const twice=code.startsWith('st:tile:')&&code===lastClick.code&&now-lastClick.time<420
 lastClick={code,time:twice?0:now}
 hideTip()
 if(twice)Object.defineProperty(e,'recall',{value:true})
 try{const p=doAction(code,b,e);if(p?.then)p.catch(handleError)}catch(e){handleError(e)}
})
$('#shade').onclick=closeSheet
dlg.addEventListener('cancel',e=>{e.preventDefault();if(!pop.hidden)return hidePop(true);closeDialog()})
dlg.addEventListener('click',e=>{
 const r=dlg.getBoundingClientRect()
 if(e.target===dlg&&(e.clientX<r.left||e.clientX>r.right||e.clientY<r.top||e.clientY>r.bottom))closeDialog()
})
document.addEventListener('pointerover',e=>{
 const b=e.target.closest('[data-tip]')
 if(!U.previews||!b||b.contains(e.relatedTarget)||e.pointerType==='touch'||e.buttons)return
 hideTip()
 if(dlg.open||!pop.hidden||drag)return
 tipTimer=setTimeout(()=>{
   if(!b.isConnected||!b.matches(':hover')||drag||dlg.open||!pop.hidden)return
   const [txt,key]=b.dataset.tip.split('|'),r=b.getBoundingClientRect()
   tip.classList.toggle('longHint',txt.length>30)
   tip.innerHTML=h(txt)+(key?'<kbd>'+h(keyLabel(key))+'</kbd>':'')
   tip.hidden=false
   tip.style.left=clamp((r.left+r.right-tip.offsetWidth)/2,6,innerWidth-tip.offsetWidth-6)+'px'
   tip.style.top=clamp(r.bottom+tip.offsetHeight+10>innerHeight?r.top-tip.offsetHeight-7:r.bottom+7,6,innerHeight-tip.offsetHeight-6)+'px'
 },470)
})
document.addEventListener('pointerout',e=>{
 const b=e.target.closest('[data-tip]')
 if(b&&!b.contains(e.relatedTarget))hideTip()
})
function showContext(e){
 for(const c of [viewerKit,library,pipeline,files,media,player,...(dlg.open?[]:[motion,studio,model])]){
  if(c?.context?.(e)){e.preventDefault();return}
 }
 if(e.target.closest('#stage,#left,#dockBody'))e.preventDefault()
}
const viewSurface=el=>!el.closest('button,input,select,textarea,[role="slider"]')&&el.closest('#view')
document.addEventListener('contextmenu',e=>{
 if(e.defaultPrevented)return
 // WebKit may send contextmenu while the button is down, other hosts after
 // release. The viewport owns the right-click and dispatches only on up.
 if(viewSurface(e.target)&&!viewerKit.opened&&!dlg.open&&e.pointerType!=='touch'){
   // macOS Control-click can report button 0 for both events. Plain Ctrl
   // selection still works on hosts that don't send a context menu.
   if(window.filmWindows&&e.button===0&&e.ctrlKey){e.preventDefault();return}
   if(drag?.press.ctrlKey&&drag.press.button===0){
     drag.context=true
     if(!drag.moved&&drag.mode!=='plan'){drag.mode='pan';drag.pivot=null}
   }
   if(e.button===2||drag?.context){e.preventDefault();return}
 }
 showContext(e)
})
function fieldEvent(e){
 const n=e.target,code=n.dataset.input||n.dataset.range
 if(!code||e.isComposing)return
 const module=channel(code)
 if(module)return module.input?.(n,e)
 if(e.type==='change'&&(['lens','roll'].includes(code)||lengthField(code))){
  if(n.value.trim()&&Number.isFinite(Number(n.value))){
   if(code==='lens')viewbar.lens(+n.value)
   else {adjust(code,Number(n.value));moveEnd()}
  }
  const pose=outside()?nowCam():physical()
  n.value=short(lengthField(code)?lengthValue(pose,code,U.unit):pose[code],2)
 }
}
for(const kind of ['input','change','compositionend'])document.addEventListener(kind,e=>{
 try{let x=fieldEvent(e);if(x?.then)x.catch(handleError)}catch(e){handleError(e)}
})
document.addEventListener('focusin',e=>{if(e.target.matches('input,textarea,select'))rig.stop()})
const localXY=(e,el)=>{const r=el.getBoundingClientRect();return [e.clientX-r.left,e.clientY-r.top]}
document.addEventListener('pointerdown',e=>{
 hideTip()
 const el=e.target
 if(!pop.hidden&&!pop.contains(el)&&!el.closest('button[aria-haspopup],button[data-a*=":menu:"]'))hidePop()
 if(dlg.open||loading||e.defaultPrevented||pop.contains(el))return
 const vp=viewSurface(el)
 const start=(kind,host,extra={})=>{
  drag={kind,host,id:e.pointerId,x:e.clientX,y:e.clientY,sx:e.clientX,sy:e.clientY,moved:false,...extra}
  host.setPointerCapture(e.pointerId)
 }
 if(vp){
   if(viewerKit.opened||motion.pointer?.(e)||pipeline.pointer?.(e))return
   const picking=model.controls?.armed||model.inspect?.properties?.sampling()||el.closest('[data-md-handle]')
   const left=!picking&&e.button===0&&!spaceHeld&&!e.altKey
   const pathHit=left&&S.movie?stage.motionAt?.(...localXY(e,vp)):null
   if(pathHit&&motion.beginPoint?.(pathHit,e))return
   const frameID=left&&!pathHit?stage.frameAt(...localXY(e,vp)):null
   if(!pathHit&&!frameID&&model.pointer?.(e))return
   e.preventDefault();$('#stage').focus({preventScroll:true})
   if(drag?.kind==='view'&&e.pointerType==='touch'){
     drag.second={id:e.pointerId,x:e.clientX,y:e.clientY}
     drag.dist=Math.hypot(e.clientX-drag.x,e.clientY-drag.y)
     vp.setPointerCapture(e.pointerId);return
   }
   if(drag)return
   const [x,y]=localXY(e,vp)
   const mode=U.layer==='plan'?'plan':e.button===2||spaceHeld?'pan':e.button===1||e.altKey||U.nav==='walk'?'look':'orbit'
   // Share the press ray with orbit. null means empty space, undefined
   // leaves selection to other tools (or navigation only).
   const mesh=left&&!pathHit&&!frameID&&model.controls.canSelectSurface()?stage.meshHit(x,y):undefined
   // While inspecting a moving shot keep the observer's current orbit centre.
   // A far ground hit behind a small path would otherwise throw it off screen.
   const pivot=mode!=='orbit'?null:outside()&&play?rig.orbitPivot.clone():stage.hit(x,y,mesh)
   start('view',vp,{press:e,left,context:e.button===2,mesh,pathHit,frameID,mode,pivot,touch:studioWindow&&(touchPointer||e.pointerType==='touch')})
 }
})
function withinClick(d,e){
 const distance=Math.hypot(e.clientX-d.sx,e.clientY-d.sy)
 return (d.left||d.context)&&d.press.pointerType!=='touch'?distance<=3:distance<2
}
document.addEventListener('pointermove',e=>{
 if(!drag||(e.pointerId!==drag.id&&e.pointerId!==drag.second?.id))return
 const d=drag,dx=e.clientX-d.x,dy=e.clientY-d.y
 if(!d.moved&&!d.second&&withinClick(d,e))return
 if(d.kind==='view'){
   if(!outside()&&player.takeImage?.())player.takeover()
   startMove()
   if(!d.moved&&d.pivot)rig.setOrbitPivot(d.pivot)
   if(d.second){
    if(e.pointerId===d.id){d.x=e.clientX;d.y=e.clientY}
    else {d.second.x=e.clientX;d.second.y=e.clientY}
    const dist=Math.hypot(d.second.x-d.x,d.second.y-d.y)
    if(d.dist&&dist){
     if(U.layer==='plan')U.plan.height*=d.dist/dist
     else if(U.projection==='iso')U.isoHeight*=d.dist/dist
     else dollyByScale(dist/d.dist)
    }
    d.dist=dist;d.moved=true;updatePose();return
   }
   let f=e.shiftKey&&U.projection!=='iso'?.2:1
   if(d.mode==='plan'){U.plan.x-=dx*U.plan.height/stage.h;U.plan.z-=dy*U.plan.height/stage.h;redraw()}
   else{
    if(d.mode!=='pan'&&(d.touch?U.invertTouch:U.invertMouse))f=-f
    if(d.mode==='orbit')rig.orbit(dx*f,dy*f)
    if(d.mode==='pan')rig.pan(dx*f,dy*f,stage.gh)
    if(d.mode==='look')rig.look(dx*f,dy*f)
    updatePose()
   }
 }
 d.x=e.clientX;d.y=e.clientY;d.moved=true
})
function endDrag(e){
 if(!drag||e.pointerId!==drag.id&&e.pointerId!==drag.second?.id)return
 const d=drag;drag=null
 if(!d.moved&&!d.second&&e.type==='pointerup'&&withinClick(d,e)&&!dlg.open&&!loading&&!viewerKit.opened){
   if(d.context)return showContext(d.press)
   if(d.pathHit)return motion.selectHit(d.pathHit,e)
   if(d.frameID)return studio.action('st:pin:'+d.frameID,null,{shiftKey:e.shiftKey,ctrlKey:e.ctrlKey,metaKey:e.metaKey})
   if(d.mesh!==undefined)return model.controls.surfaceClick(d.mesh,d.press)
 }
 if(d.moved&&U.projection==='iso'&&d.mode==='orbit'&&e.shiftKey){
   const p=nowCam(),pivot=rig.orbitPivot
   p.yaw=Math.round(p.yaw/45)*45;p.pitch=[-89.99,-35.26439,0,35.26439,89.99].sort((a,b)=>Math.abs(a-p.pitch)-Math.abs(b-p.pitch))[0]
   const v=pivot.clone().addScaledVector(forward(p),-rig.distance)
   Object.assign(p,{x:v.x,y:v.y,z:v.z});updatePose(p);transition(p,250,true)
 }
 if(d.moved&&d.mode!=='plan'){moveEnd();redraw()}
}
for(const event of ['pointerup','pointercancel','lostpointercapture'])document.addEventListener(event,endDrag)
let wheelEnd,pinch=null
function zoomProjection(scale){
 if(U.layer==='plan')U.plan.height=clamp(U.plan.height/scale,.1,5000)
 else if(U.projection==='iso')U.isoHeight=clamp(U.isoHeight/scale,.1,5000)
 else return false
 redraw();return true
}
// Match Viewfinder: rig.wheel applies exp(delta * .015) to the observation depth.
function dollyByScale(scale){rig.wheel(-Math.log(scale)/.015,true)}
function canPinch(x,y){
 if(document.hidden||loading||!stage.ready||dlg.open||!pop.hidden||viewerKit.opened||
    drag||scrubber.active||stage.handles?.dragging||motion.busy||pipeline.editingRegion||
    model.controls.dragging||model.controls.armed||model.inspect?.properties?.sampling())return false
 const el=document.elementFromPoint(x,y)
 return el?.matches('#world,#plan,#view')&&viewSurface(el)
}
function endPinch(){
 const changed=pinch?.changed
 pinch=null
 if(changed)moveEnd()
}
if(studioWindow)window.filmStudioMagnify=(delta,x,y,phase='none')=>{
 // A gesture that starts in a panel or leaves the canvas cannot resume over the camera.
 if(phase==='began')endPinch()
 if(phase==='cancelled'||!Number.isFinite(x)||!Number.isFinite(y)||!canPinch(x,y))return endPinch()
 if(phase==='began')pinch={changed:false}
 if(!pinch&&phase!=='none')return
 const scale=1+delta
 if(Number.isFinite(delta)&&scale>0&&scale!==1){
   if(!outside()&&player.takeImage?.())player.takeover()
   if(!zoomProjection(scale)){
     startMove();dollyByScale(scale);updatePose()
     clearTimeout(wheelEnd)
     if(pinch)pinch.changed=true
     else wheelEnd=setTimeout(moveEnd,160)
   }
 }
 if(phase==='ended')endPinch()
}
$('#view').addEventListener('wheel',e=>{
 if(e.defaultPrevented||viewerKit.opened||loading)return
 if(!outside()&&player.takeImage?.())player.takeover()
 e.preventDefault()
 const d=normalizedWheelDelta(e.deltaY,e.deltaMode,stage.h)
 if(zoomProjection(Math.exp(-d*.0015)))return
 startMove()
 if(e.ctrlKey)rig.wheel(d,true)
 else rig.setLens(lensMM(rig.focal*Math.exp(-d*.0015)))
 updatePose();clearTimeout(wheelEnd);wheelEnd=setTimeout(moveEnd,160)
},{passive:false})
$('#dockBody').addEventListener('wheel',e=>{
 const strip=$('#strip')
 if(strip&&strip.scrollWidth>strip.clientWidth&&Math.abs(e.deltaY)>Math.abs(e.deltaX)){
  e.preventDefault();strip.scrollLeft+=normalizedWheelDelta(e.deltaY,e.deltaMode,strip.clientHeight)
 }
},{passive:false})
function keyboard(e){
 if(e.isComposing||e.keyCode===229||e.defaultPrevented)return
 const field=e.target.matches('input,textarea,select,[contenteditable]'),mod=e.metaKey||e.ctrlKey
 const key=e.code,act=fn=>{e.preventDefault();if(!e.repeat)fn()}
 if(!pop.hidden){
   if(key==='Escape')return act(()=>hidePop(true))
   if(!field&&['ArrowDown','ArrowUp'].includes(key)){
    e.preventDefault();const items=[...pop.querySelectorAll('button:not([disabled])')],i=items.indexOf(document.activeElement)
    items[(i+(key==='ArrowDown'?1:-1)+items.length)%items.length]?.focus()
   }
   return
 }
 if(media.keyboard?.(e)||files.keyboard?.(e)||viewerKit.keyboard?.(e)||player.keyboard?.(e))return
 if(dlg.open){
   if(key==='Escape')return act(closeDialog)
   if(key==='Enter'&&e.target.tagName==='INPUT'){
     if(e.target.closest('.ma-look,.ma-editor,.ma-crop,.mvContent')||e.target.type==='range'||e.target.type==='checkbox')return act(()=>e.target.blur())
     return act(()=>dlg.querySelector('.primary')?.click())
   }
   return
 }
 if(field){
   if((key==='Enter'&&e.target.tagName==='INPUT')||key==='Escape')return act(()=>e.target.blur())
   if(mod&&key==='Enter'&&e.target.id==='prompt')return act(()=>pipeline.prepare())
   return
 }
 if(loading||e.target.ownerDocument?.documentElement.classList.contains('studio-starting'))return
 if(key==='Escape'&&drag&&!model.controls.armed)return act(()=>endDrag({pointerId:drag.id,type:'pointercancel'}))
 if(key==='ContextMenu'||key==='F10'&&e.shiftKey){
   const b=e.target.closest('button')
   if(b)return act(()=>{const r=b.getBoundingClientRect();b.dispatchEvent(new MouseEvent('contextmenu',{bubbles:true,clientX:r.left,clientY:r.bottom}))})
 }
 if(/^Numpad[0-9]$/.test(key))return act(()=>viewbar.axis(+key.slice(-1),mod))
 if(mod&&key==='KeyZ')return act(()=>history(!e.shiftKey))
 if(mod&&key==='Digit0')return act(()=>files.overview())
 if(mod&&key==='KeyK')return act(()=>files.commands())
 if(mod&&key==='KeyI')return act(()=>files.importPicker())
 if(mod&&key==='KeyS')return act(()=>files.save())
 if(mod&&key==='Comma'&&!e.ctrlKey)return act(()=>files.prefs())
 if((key==='Escape'&&U.restore))return act(focusMode)
 if(!mod&&!e.altKey&&key==='KeyD'&&S.movie&&path()?.view==='outside'){
   if(U.layer==='plan')return
   e.preventDefault();startMove();rig.keyDown(key,e.repeat);redraw();return
 }
 if(studio.cameraShortcut?.(e)||motion.keyboard?.(e)||model.keyboard?.(e)||studio.keyboard?.(e)){e.preventDefault();return}
 if(e.altKey&&key==='KeyF'&&eye())return act(()=>recall(eye().id))
 if(mod||e.altKey)return
 if(key==='Escape')return act(()=>{
   if(small.matches&&(!U.lHide||phone.matches&&!U.rHide))return closeSheet()
   if(play)return stop()
   if(S.movie&&path().draft){path().draft=null;transition(target());return}
   if(outside())return changeMode()
   S.selection={type:'free'};S.selectionSet=[];if(!S.movie)S.last=null;render()
 })
 if(key==='Backquote')return act(()=>doAction(e.shiftKey?'toggleLeft':'toggleRight'))
 if(key==='Slash'&&e.shiftKey)return act(()=>files.help())
 if(key==='KeyK')return act(()=>record(e.shiftKey?'all':'diff'))
 if(key==='KeyC')return act(changeMode)
 if(key==='KeyV')return act(()=>{U.black=!U.black;saveView();redraw()})
 if(key==='KeyF'&&e.shiftKey)return act(()=>{U.nav='fly';navApply();showModes()})
 if(key==='KeyR'&&e.shiftKey)return act(()=>{U.nav=U.nav==='fly'?'walk':'fly';navApply();updatePose();showModes()})
 if(key==='KeyF')return act(()=>doAction('focus'))
 if(key==='KeyR')return act(()=>doAction('resetView'))
 if(key==='Backslash')return act(()=>{if(outside()){rig.rollBy(-rig.roll);updatePose()}else{adjust('roll',0);moveEnd()}})
 if(key==='Space'){
   if(S.movie&&(!e.target.matches('button')||!e.target.matches(':focus-visible')||e.target.dataset.a==='play'))return act(togglePlay)
   if(!e.target.matches('button')){e.preventDefault();spaceHeld=true;if(U.nav==='walk')rig.jump();redraw()}return
 }
 if(['Comma','Period'].includes(key)){e.preventDefault();return studio.step(key==='Comma'?-1:1)}
 if(U.projection==='iso'&&['BracketLeft','BracketRight','ArrowLeft','ArrowRight'].includes(key))return act(()=>viewbar.turn(key.endsWith('Left')?-1:1))
 if(navigationKeys.has(key)){
   if(key.startsWith('Shift')){rig.keyDown(key,e.repeat);return}
   if(U.layer==='plan')return
   if(!outside()&&player.takeImage?.())player.takeover()
   e.preventDefault();startMove();rig.keyDown(key,e.repeat);updatePose()
 }
}
document.addEventListener('keydown',keyboard)
document.addEventListener('keyup',e=>{rig.keys.delete(e.code);if(e.code==='Space')spaceHeld=false})
window.addEventListener('blur',()=>{endPinch();rig.stop();stop();if(drag)endDrag({pointerId:drag.id,type:'pointercancel'});spaceHeld=false;hideTip()})
window.addEventListener('resize',()=>{hidePop();hideTip();redraw()})
// Crossing a breakpoint changes the panel layout, never the user's toggles.
small.addEventListener('change',render);phone.addEventListener('change',render)
new ResizeObserver(()=>redraw()).observe($('#view'))
const scrubber=installScrub(api)
async function boot(){
 try{
  for(const mod of Object.values(channels))mod.init?.()
  // Links in the review page use the two existing sample tracks. Opening
  // the ordinary file still starts in the camera strip with the original scene.
  const demo=window.location.hash
  if((demo==='#orbit'||demo==='#path')&&typeof __FS_SAMPLE_PATHS__!=='undefined'){
    S.paths=copy(__FS_SAMPLE_PATHS__)
    const track=S.paths.find(p=>(p.kind==='orbit')===(demo==='#orbit'))
    S.movie=true;S.pid=track.id;S.seq=Math.max(...S.paths.map(p=>p.id))+1
    S.selection={type:'path',id:track.id};S.selectionSet=[]
    U.left='paths';U.right='props';U.fold=false;U.layer='cloud'
    set(rig,track.outside)
  }
  initState();navApply()
  enterSceneView(U.layer??S.layer)
  render()
  await Promise.all([stage.light(active()),model.prepareTerrain().catch(()=>toastMsg('地貌引擎未就绪，普通布景仍可用'))]);loading=false
  $('#splash').hidden=true;redraw()
  if(demo==='#path'&&S.movie)motion.action('mo:point:'+path().end)
  if(demo==='#plan')studio.action('st:auto')
 }catch(err){$('#splash').hidden=false;$('#splash').textContent='载入失败 · '+err.message;console.error(err)}
}
boot()
let hoverFrame=0
function clearHover(){if(U.hoverID){U.hoverID=null;redraw()}}
$('#view').addEventListener('pointerleave',()=>{stage.hoverCamera(null);cancelAnimationFrame(hoverFrame);clearHover()})
$('#view').addEventListener('pointermove',e=>{
 if(!drag&&!e.buttons&&!viewerKit.opened&&pop.hidden&&stage.ready)stage.hoverCamera(stage.frameAt(...localXY(e,$('#view'))))
 if(drag||e.buttons||play||viewerKit.opened||!pop.hidden||!['geo','plan'].includes(U.layer)||!model.hasMesh?.(S)||!U.hoverFill&&!U.hoverOutline){clearHover();return}
 cancelAnimationFrame(hoverFrame)
 const [x,y]=localXY(e,$('#view'))
 hoverFrame=requestAnimationFrame(()=>{
   const id=stage.meshHit(x,y)?.id||null
   if(U.hoverID!==id){U.hoverID=id;redraw()}
 })
})
