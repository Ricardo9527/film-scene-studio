import {keyLabel} from './keyLabels.js'
import {buildSteps} from './modelBuild.js'
import {ModelHandles} from './modelHandles.js'
import * as T from '@film/vendor/three.module.js'
import {beginTransform,basis} from '@film/frame-transform.js'
import * as G from './modelGeometry.js'
import {allowAddPoint} from './modelNative.js'
import {applyPointTransforms} from './constructionFields.js'
import {angles} from './core.js'
const vec=(x=0,y=0,z=0)=>new T.Vector3(x,y,z)
const up=vec(0,1,0)
const pair=p=>p.x.toFixed(2)+','+p.y.toFixed(2)
const line=pts=>pts.every(p=>p.ok)?'M'+pts.map(pair).join('L'):''
const clamp=T.MathUtils.clamp
const fixed=v=>Math.round(v*10000)/10000
export function createModelTools(api,ops){
 const {S,U,list,node,current,find,selected,chosen,tools,editable,store,select,clickRow,visibleStage,run,safe}=ops
 const {$,btn,ib,icon,h,toastMsg:toast,stage}=api
 let armed=null,drag=null,settling=null,overlay=null,previous='',handles=null
 const coords=e=>{const box=$('#view').getBoundingClientRect();return [e.clientX-box.left,e.clientY-box.top]}
 const project=p=>api.toScreen(p)
 const mark=p=>({left:p.x+'px',top:p.y+'px'})
 const ray=(x,y)=>stage.pick(x,y).ray.clone()
 function pixelSize(p){
   const c=stage.viewCamera||api.rig.camera
   const d=c.isOrthographicCamera?1:Math.abs(p.clone().applyMatrix4(c.matrixWorldInverse).z)
   return Math.max(.00001,2*d/(Math.abs(c.projectionMatrix.elements[5])*stage.h))
 }
 function step(){
   const t=tools()
   if(t.gridMode==='fixed')return +t.step||1
   const c=stage.viewCamera||api.rig.camera
   const d=c.isOrthographicCamera?1:api.nowCam().depth||5
   const desire=Math.max(.0001,2*d*40/Math.abs(c.projectionMatrix.elements[5])/(stage.h||600))
   let x=Math.floor(Math.log10(desire)),fraction=desire/Math.pow(10,x),k=(fraction>=5?2:fraction>=2?1:0)+(t.rung||0)
   return Number(([1,2,5][(k%3+3)%3]*Math.pow(10,x+Math.floor(k/3))).toPrecision(6))
 }
 function snap(v,shift=false,relative=null,axis=null){
   const t=tools()
   if(t.snap===shift)return v
   const stepSize=step(),origin=relative&&t.gridRef==='relative'?relative:vec()
   v.sub(origin)
   if(axis)v.applyQuaternion(axis.clone().invert())
   for(let k of ['x','y','z'])v[k]=fixed(Math.round(v[k]/stepSize)*stepSize)
   if(axis)v.applyQuaternion(axis)
   return v.add(origin)
 }
 function surfacePoint(x,y,skip=[],floorOnly=false){
   const rc=stage.pick(x,y)
   if(!floorOnly&&tools().surface==='surface'){
    for(let row of rc.intersectObject(ops.group(),true)){
     const o=row.object,id=o.userData.id
     if(!id||!o.visible||o.userData.operand||skip.includes(id)||!ops.vis(node(id))||G.chain(list(),node(id)).some(p=>skip.includes(p.id)))continue
     const norm=row.face?.normal?.clone().transformDirection(o.matrixWorld)||up
     if(norm.dot(rc.ray.direction)>0)norm.negate()
     return {p:row.point,normal:norm}
    }
   }
   const p=rc.ray.intersectPlane(new T.Plane(up,0),vec())
   if(p&&p.distanceTo(rc.ray.origin)<Math.max(300,1000*(stage.viewCamera?.isOrthographicCamera?1:0)))return {p,normal:up}
   const f=api.hit(x,y)
   return {p:f||rc.ray.at(5,vec()),normal:up}
 }
 function position(x=stage.w/2,y=stage.h/2,shift=false){
   let p
   if(tools().surface==='off'&&U().layer==='cloud'&&api.active()?.length)p=api.hit(x,y)
   else p=surfacePoint(x,y).p
   if(!p||![p.x,p.y,p.z].every(Number.isFinite))p=vec()
   const out=snap(p,shift)
   if(Math.abs(out.y)<.0001)out.y=0
   return out
 }
 function arm(kind,choice=null,where=null){
   if(kind==='group')return ops.create(kind,choice,vec())
   const camera=kind==='camera'
   if(!camera&&!stage.gpu)return toast('建模预览需要 WebGL 2')
   api.stop();api.finishMove?.()
   if(!camera){U().left='objects';U().right='props'}
   api.closeSheet()
   if(where&&!['wall','curve','room','roof'].includes(kind))return ops.create(kind,choice,position(where.x,where.y))
   const multi=['room','curve','wall','roof'].includes(kind)
   armed={kind,choice,scene:S(),multi,camera,points:[],cursor:position(),at:[stage.w/2,stage.h/2]}
   if(where&&multi){armed.points.push(position(where.x,where.y));if(kind==='room')armed.freeform=true}
   api.render();api.redraw()
 }
 const steps=buildSteps(api,{pos:position,snap,ray,pixel:pixelSize,project,line,make:(...args)=>ops.create(...args),
  reset:()=>{armed=null;api.redraw()},active:()=>armed,normalClick:()=>finish()})
 function branch(n){
   if(!n||n.kind!=='curvePoint')return toast('请先选择曲线上的一个点')
   arm('curve');if(!armed)return
   armed.points=[find(n.id).getWorldPosition(vec())];armed.cursor=armed.points[0].clone();armed.branchId=n.id
   api.redraw()
 }
 function addPoint(n){
   if(!n||!['curve','wall'].includes(n.kind))return
   ops.guard([n])
   const points=G.points(list(),n)
   if(!allowAddPoint(n,points.length))return toast('独立屋顶最多使用四个轮廓点')
   api.stop();api.finishMove?.();api.closeSheet()
   armed={append:n.id,kind:n.kind,scene:S(),points:[],cursor:position()}
   api.redraw()
 }
 function addedPointAt(a,p){
   const n=node(a.append)
   if(!n||n!==current()||a.scene!==S())return cancel()
   ops.guard([n])
   const pts=G.points(list(),n)
   const local=p.clone().applyMatrix4(G.world(list(),n).invert())
   if(n.kind==='wall')local.y=0
   if(pts.some(t=>G.v3(t.position).distanceToSquared(local)<1e-8))return toast('请在已有点以外的位置添加')
   if(!allowAddPoint(n,pts.length))return cancel()
   armed=null
   try{
    run('添加轮廓点',ns=>{
     const path=G.indexOf(ns,n.id)
     return G.changeBuild(ns,path,{action:'addCurvePoint',curveID:n.id,position:local.toArray()})
    },{activate:false})
   }catch(e){armed=a;throw e}
 }
 function opening(n,door){
   api.stop()
   armed={opening:n.id,kind:door?'door':'window',door,scene:S(),points:[],cursor:new T.Box3().setFromObject(find(n.id)).getCenter(vec())}
   api.closeSheet();api.redraw()
 }
 function finish(){
  if(!armed)return
  if(armed.append)return cancel()
  if(armed.opening){
    const a=armed
    armed=null
    try{run('添加'+G.shapeTitles[a.kind],ns=>G.makeOpening(ns,G.indexOf(ns,a.opening),a.door,a.wallPoint).id)}
    catch(e){a.wallPoint=null;armed=a;throw e}
    return
  }
  if(armed.build)return steps.advance()
  const a=armed
  if(a.camera){
    if(a.points.length<1)return toast('先在视口点选机位')
    const eye=a.points[0].clone(),target=a.points[1]?.clone()||a.cursor.clone()
    eye.y+=a.height||1.65
    if(target.distanceTo(eye)<.01)return toast('目标与相机不能重合')
    const c=new T.PerspectiveCamera();c.position.copy(eye);c.lookAt(target)
    const pose={x:eye.x,y:eye.y,z:eye.z,...angles(c.quaternion),depth:eye.distanceTo(target),lens:api.physical().lens}
    api.leaveMotion?.()
    api.remember('放置摄影机');const saved=api.studio.addPose(pose)
    if(saved){S().selection={type:'cam',id:saved.id};S().selectionSet=[saved.id]}
    U().left='cam';armed=null;api.render();return
  }
  const min=['room','roof'].includes(a.kind)?3:2
  if(a.multi&&a.points.length>0&&a.points.length<min)return toast((a.kind==='room'||a.kind==='roof'?'闭合轮廓至少三个点':'至少两个点')+'，继续点击添加')
  let plan=a.points.length?a.points:null
  const p=plan?plan.reduce((s,v)=>s.add(v),vec()).divideScalar(plan.length):a.cursor.clone()
  if(plan){if(a.kind!=='curve')p.y=plan[0].y;plan=plan.map(v=>[v.x-p.x,a.kind==='curve'?v.y-p.y:0,v.z-p.z])}
  armed=null
  try{
    ops.create(a.kind,a.choice,p,plan,null,a.branchId)
    if(tools().rememberPlace&&!a.multi)armed=a
  }catch(e){armed=a;throw e}
 }
 function cancel(){
   finishEasing()
   if(drag)end(false)
   if(armed){armed=null;api.redraw()}
 }
 function key(e){
   if(drag){if(e.code==='Escape')end(false);return e.code==='Escape'}
   if(!armed)return false
   if(e.code==='Escape'){if(!steps.back())cancel();return true}
   if(e.code==='KeyC'&&armed.camera){armed.points=[];delete armed.height;api.redraw();return true}
   if(e.code==='KeyC'&&armed.kind==='room'){armed.freeform=!armed.freeform;armed.points=[];armed.build=null;api.redraw();return true}
   if(e.code==='Enter'||e.code==='NumpadEnter'){safe(finish);return true}
   if(e.code==='Backspace'||e.code==='Delete'){if(steps.back())return true;armed.points.pop();api.redraw();return true}
   if(e.code==='KeyK')return true
   return false
 }
 function planeGuide(p){
   const at=project(p)
   if(!at.ok)return ''
   const u=pixelSize(p)*20
   const cross=[vec(u,0),vec(0,0,u)].map(v=>line([project(p.clone().sub(v)),project(p.clone().add(v))])).join('')
   return '<path stroke="#efc263" stroke-width="1.3" d="'+cross+'"/><circle cx="'+at.x+'" cy="'+at.y+'" r="4" stroke="#f9d899" fill="#241c11"/>'
 }
 function placedUI(){
   const a=armed,title=a.camera?'摄影机':G.presets[a.kind]?.[a.choice]||G.shapeTitles[a.kind]
   if(a.append){
     const path=node(a.append)
     if(!path)return {svg:'',bar:''}
     const points=G.points(list(),path).map(p=>find(p.id).getWorldPosition(vec()))
     const world=G.world(list(),path)
     const cursor=a.cursor.clone().applyMatrix4(world.clone().invert())
     if(path.kind==='wall')cursor.y=0
     cursor.applyMatrix4(world)
     const chain=[points.at(-1),cursor,...(path.closed?[points[0]]:[])].filter(Boolean)
     const svg='<path d="'+line(chain.map(project))+'" fill="none" stroke="#efc263" stroke-width="1.4" stroke-dasharray="4 3"/>'+planeGuide(cursor)
     return {svg,bar:'<strong>添加点</strong><span>在视口中点选位置</span>'+ib('md:cancel','x','取消添加|Esc','',14)}
   }
   const draft=steps.render()
   let pts=[...a.points,a.cursor],end=a.multi&&['room','roof'].includes(a.kind)
   if(end&&a.points.length>1)pts.push(pts[0])
   const hints=a.opening?'点击墙面选位置 · 回车自动放置':draft?draft.label:a.kind==='splatCamera'?'点选全景球站位':a.kind==='room'&&!a.freeform?'点选或拖出底面':a.camera?['选站位','选目标','调机高，单击放置'][a.points.length]:
    a.multi?'点选轮廓 · 双击或回车完成':a.kind==='tree'||a.kind==='terrain'?'点击放置':'点击放置 · 拖动定尺寸'
   let svg='<path d="'+line(pts.map(project))+'" stroke="#efc263" stroke-width="1.5" fill="'+(end?'#efc26316':'none')+'"/>'
   for(let pt of pts)svg+=planeGuide(pt)
   if(!a.multi&&!a.camera&&!a.opening&&a.kind!=='splatCamera'){
     const corners=G.UNIT_PLAN.map(([x,y,z])=>project(a.cursor.clone().add(vec(x/6,0,z/4))))
     svg+='<path d="'+line([...corners,corners[0]])+'" fill="none" stroke="#fae2ad" stroke-dasharray="4 3"/>'
   }
   const label='<strong>'+icon(a.camera?'camera':'box',14)+h(title)+'</strong><span>'+h(hints)+'</span>'
   if(draft)svg=draft.svg
   const special=a.kind==='room'&&!draft?btn('md:freeRoom',a.freeform?'改用矩形':'逐点绘制','切换绘制方式','mdDone'):''
   const actions=(a.opening?btn('md:finish','自动放置','','mdDone'):'')+special+(a.multi&&a.points.length?ib('md:backPoint','undo-2','撤回上一个点','',14):'')+
     (a.multi||a.camera||draft?btn('md:finish',draft?(a.build.phase==='extent'||a.kind==='room'&&a.build.phase==='height'?'下一步':'完成'):!a.points.length&&!a.camera?'默认形体':'完成','','mdDone'):'')+ib('md:cancel','x','取消放置|Esc','',14)
   return {svg,bar:label+actions,note:draft?.note}
 }
 function placeClick(e,x,y){
   const a=armed
   if(a.scene!==S()){cancel();return}
   if(a.append)return addedPointAt(a,position(x,y,e.shiftKey))
   if(a.opening){
     const n=node(a.opening),hit=api.pickObject(x,y)
     if(hit?.id!==a.opening&&U().layer!=='plan')return toast('请在选中的墙面点击，或按回车自动放置')
     const point=hit?.point||api.hit(x,y)
     a.wallPoint=G.wallPosition(list(),n,point)
     return finish()
   }
   const p=position(x,y,e.shiftKey)
   if(a.camera&&a.points.length===2){a.height=Math.max(.1,(a.at[1]-y)*pixelSize(a.points[0])+1.65);finish();return}
   if(a.camera&&a.points.length===1)p.y+=1.35
   a.cursor=p
   if(!a.multi&&!a.camera)return finish()
   const last=a.points.at(-1)
   if(last?.distanceTo(p)<.001){
     if(a.multi)finish()
     return
   }
   if(!a.camera&&a.points.length>=3&&p.distanceTo(a.points[0])<pixelSize(p)*9)return finish()
   a.points.push(p);a.at=[x,y]
   if(a.camera&&a.points.length===2)a.height=1.65
   api.redraw()
 }
 function basisFor(){
   let nodes=selected().filter(n=>editable(n)&&n.kind!=='window'&&ops.vis(n))
   if(!nodes.length||nodes.length!==selected().length)return
   const order=chosen()
   nodes.sort((a,b)=>order.indexOf(a.id)-order.indexOf(b.id))
   const entries=nodes.map(n=>{
    let o=find(n.id),g=new T.Group()
    o.updateWorldMatrix(true,true)
    o.matrixWorld.decompose(g.position,g.quaternion,g.scale)
    const b=G.cloudBounds(o)
    return {n,group:g,index:n.id,box:b}
   })
   const cfg=tools()
   const eye=(stage.viewCamera||api.rig.camera).position
   const frame=basis(entries,{objectSpace:cfg.space==='local',centerPivot:false},eye)
   if(cfg.anchor!=='origin'&&!nodes.some(n=>n.kind==='curvePoint')){
     const box=new T.Box3();for(let it of entries)box.union(it.box)
     if(!box.isEmpty()){
       box.getCenter(frame.pivot);if(cfg.anchor==='bottom')frame.pivot.y=box.min.y
       frame.view.copy(eye).sub(frame.pivot).normalize()
     }
   }
   if(U().layer==='plan')frame.view.set(0,1,0)
   const size=pixelSize(frame.pivot)*120*(U().gizmoScale||1)
   return {entries,frame,size}
 }
 function controlPoints(n){
   if(!n)return ''
   const host=n.kind==='curvePoint'?node(n.parentId):n
   if(!['wall','curve'].includes(host?.kind))return ''
   const points=G.points(list(),host)
   if(!points.length)return ''
   const screen=points.map(o=>project(find(o.id).getWorldPosition(vec())))
   return '<path stroke="#efc263c9" fill="none" stroke-width="1.2" stroke-dasharray="5 3" d="'+line(screen)+(host.closed?'Z':'')+'"/>'+
    points.map((o,i)=>{const p=screen[i];return p.ok?'<circle data-md-pt="'+o.id+'" cx="'+p.x+'" cy="'+p.y+'" r="'+(o.id===n.id?5.5:4.5)+'" fill="'+(o.id===n.id?'#efc263':'#18191c')+'" stroke="#efc263" stroke-width="1.6"/>':''}).join('')
 }

 function bar(n){
   if(n.kind==='splatCamera')return icon('orbit',15)+'<span>全景球</span>'+ib('md:clearSel','check','完成编辑|Esc','',15)
   const isPoint=n.kind==='curvePoint',canOpen=n.kind==='wall'&&!n.capOnly,multi=selected().length>1
   const tool=(id,i,title)=>ib('md:mode:'+id,i,title,tools().mode===id?'on':'',15)
   return tool('move','move-3d','移动')+(!isPoint?tool('rotate','rotate-3d','旋转')+tool('scale','scale-3d',keyLabel('缩放，按住 ⌥ 单轴调整')):'')+
    '<i class="sep"></i>'+ib('md:space','axis-3d',tools().space==='local'?'局部坐标|T':'全局坐标|T',tools().space==='local'?'on':'',15)+
    ib('md:anchor','crosshair',({origin:'原点',center:'中心',bottom:'底部中心'})[tools().anchor]+'|⇧T','',15)+
    '<i class="sep"></i>'+
    (isPoint?ib('md:point:previous','chevron-left','上一个点','',14)+ib('md:point:next','chevron-right','下一个点','',14)+ib('md:point:after','plus','添加点','',14):
     (canOpen?ib('md:make:door','door-open','添加门','',15)+ib('md:make:window','grid-2x2','添加窗','',15):'')+
     (multi?ib('md:join','folder-plus','将所选编组|⌘G','',16):ib('md:duplicate','copy','创建副本|⌘D','',14)))+
     (U().rHide||U().right!=='props'?ib('md:props','sliders-horizontal','编辑属性','',15):'')+ib('md:clearSel','check','完成编辑|Esc','',15)
 }
 function update(){
   if(!overlay)return
   if(armed&&(armed.scene!==S()||armed.append&&current()?.id!==armed.append))armed=null
   const n=current()
   if(drag&&(drag.scene!==S()||drag.old!==list()||api.dialogKind||chosen().join('/')!==drag.ids.join('/')))end(false)
   let svg='',controls='',note='',frame=null
   if(api.pipeline?.editingRegion||api.viewer?.opened){handles?.hide();overlay.hidden=true;return}
   if(armed){
     const ui=placedUI();svg=ui.svg;controls=ui.bar
     note=ui.note||((armed.camera&&armed.points.length===2)?'机高　'+(armed.height||1.65).toFixed(2)+' m':armed.cursor.toArray().map(v=>v.toFixed(2)).join('　')+' m')
   }else if(n&&visibleStage()&&ops.vis(n)&&!api.play&&(!S().movie||api.outside?.())){
     const d=frame=drag?.basis||basisFor()
     svg=controlPoints(n)
     if(d&&!drag&&!U().restore)controls=bar(n)
     if(d){
       const b=G.cloudBounds(find(n.id)),size=b.getSize(vec())
       note=n.name+'　'+(drag?drag.value||'':b.isEmpty()?'':size.toArray().map(v=>Number(v.toFixed(2))).join(' × ')+' m')
     }
   }
   if(frame)handles?.render(frame,tools(),drag?.rig)
   else handles?.hide()
   if(!armed&&!api.play)for(const pano of list().filter(o=>o.kind==='splatCamera'&&ops.vis(o))){
      if(!U().showCams||n?.id===pano.id)continue
      const p=project(find(pano.id).getWorldPosition(vec()))
      if(!p.ok)continue
      const r=12*(U().camSize||1),stroke=pano.id===n?.id?'#efc263':'#d6d9de'
      svg+='<g transform="translate('+pair(p)+')" data-md-pan="'+pano.id+'" fill="none" stroke="'+stroke+'" stroke-width="1.2"><circle r="'+r+'"/><ellipse ry="'+r+'" rx="'+r*.42+'"/><ellipse rx="'+r+'" ry="'+r*.36+'"/></g>'
    }
   const next='<svg class="mdGizmo" width="100%" height="100%">'+svg+'</svg>'+(controls?'<div class="mdTools">'+controls+'</div>':'')+(note?'<div class="mdRead">'+h(note)+'</div>':'')
   if(next!==previous){overlay.innerHTML=next;previous=next}
   overlay.hidden=!(controls||svg||note)
 }
 function start(e,handle){
   finishEasing()
   const d=basisFor()
   if(!d||drag)return false
   handles?.render(d,tools())
   const [x,y]=coords(e),r=ray(x,y)
   const key=typeof handle==='string'?handle.split(':'):null
   const mode=key?key[0]:handle.mode,i=key?+key[1]:handle.i
   const part={mode,i,name:mode+i,singleAxis:!!(e.altKey||e.metaKey||e.ctrlKey)}
   const rig=beginTransform(d.entries,d.frame,part,r,d.size)
   if(!rig)return false
   api.stop();api.rig.stop?.()
   drag={basis:d,rig,part,scene:S(),ids:chosen().slice(),from:list(),x,y,id:e.pointerId,old:api.S.models}
   const host=$('#stage')
   host.setPointerCapture?.(e.pointerId);host.focus({preventScroll:true});e.preventDefault()
   if(stage.canvas)stage.canvas.style.cursor='grabbing'
   api.redraw()
   return true
 }
 function preview(e){
   const d=drag
   if(!d||e.pointerId!==d.id)return
   if(d.scene!==S()||api.dialogKind||d.old!==list())return end(false)
   const [x,y]=coords(e)
   if(!d.moved&&Math.hypot(x-d.x,y-d.y)<2)return
   d.moved=true
   const t=tools(),mode=d.part.mode,rs=d.rig,fr=d.basis.frame
   d.last={pointerId:e.pointerId,clientX:e.clientX,clientY:e.clientY}
   rs.point=new T.Vector2(x,y)
   d.part.singleAxis=!!(e.altKey||e.metaKey||e.ctrlKey)
   const before=rs.offset.clone(),now=performance.now()
   rs.update(ray(x,y),mode==='rotate'&&e.shiftKey,now)
   if(mode==='axis'||mode==='plane'||mode==='free'){
     let offset=rs.targetOffset.clone(),target=fr.pivot.clone().add(offset),orient=null
     if(t.surface!=='off'&&mode==='free'){
      const hit=surfacePoint(x,y,d.ids)
      target.copy(hit.p)
      if(t.normal==='normal'&&t.surface==='surface')orient=new T.Quaternion().setFromUnitVectors(up,hit.normal)
     }
     let axis=t.alignment==='local'?fr.orientation:null
     const primary=d.basis.entries[0]?.n
     if(t.alignment==='parent'&&primary.parentId)axis=find(primary.parentId)?.getWorldQuaternion(new T.Quaternion())
     snap(target,e.shiftKey,fr.pivot,axis)
     offset=target.clone().sub(fr.pivot)
     if(mode==='axis')offset.projectOnVector(fr.directions[d.part.i])
     if(mode==='plane')offset.projectOnPlane(fr.directions[d.part.i])
     if(t.wall&&primary?.kind==='wall'){
       const allWalls=d.from.filter(n=>n.kind==='wall'&&!d.ids.includes(n.id))
       const pts=(n,ns)=>G.points(ns,n).map(p=>G.v3(p.position).applyMatrix4(G.world(ns,n)))
       const p1=pts(primary,d.from)
       let min=pixelSize(target)*15,near=null
       for(const wall of allWalls){
         if(!ops.vis(wall))continue
         const p2=pts(wall,d.from)
         for(let i=0;i<p1.length;i++)for(let j=0;j<p2.length;j++){
           const distance=p1[i].clone().add(offset).distanceTo(p2[j])
           if(distance<min){min=distance;near={a:p1[i],b:p2[j],c:p1[i?i-1:1],d:p2[j?j-1:1]}}
         }
       }
       if(near){
         offset.copy(near.b).sub(near.a)
         if(t.wallMode==='turn'){
           const a=near.c.clone().sub(near.a).normalize(),b=near.b.clone().sub(near.d).normalize()
           orient=new T.Quaternion().setFromUnitVectors(a,b)
           const r=near.a.clone().sub(new T.Vector3().setFromMatrixPosition(G.world(d.from,primary)));offset.add(r).sub(r.clone().applyQuaternion(orient))
         }
       }
     }
     // Preserve the host's surface, wall and relative-grid rules. Feed
     // their final target into the same easing clock as native rotations.
     const snapped=t.snap!==!!e.shiftKey
     if((snapped&&!d.moveTarget?.equals(offset))||(!snapped&&d.snapped)){
       const delta=before.sub(offset)
       rs.ease=delta.lengthSq()>1e-20?{start:now,delta}:null
     }
     d.moveTarget=offset.clone();d.snapped=snapped
     rs.targetOffset.copy(offset)
     if(rs.ease)rs.advance(now)
     else rs.applyOffset(offset)
     for(const o of d.basis.entries){
        const baseline=G.world(d.from,o.n),rot=new T.Quaternion()
       baseline.decompose(vec(),rot,vec())
       o.group.quaternion.copy(orient?rot.premultiply(orient):rot)
     }
     d.value=offset.toArray().map(z=>z.toFixed(2)).join('　')+' m'
   }else d.value=mode==='rotate'?T.MathUtils.radToDeg(rs.angle).toFixed(1)+'°':'× '+rs.factor.toFixed(2)
   showTransform(d)
   animate(d)
 }
 function draftOf(d){
   const rs=d.rig
   const draft=structuredClone(d.from)
   if(![rs.angle,rs.factor,...rs.offset.toArray()].every(Number.isFinite))return
   const pointEdits=new Map()
   for(const entry of d.basis.entries){
     const obj=entry.group,n=G.indexOf(draft,entry.n.id)
     obj.updateMatrix();G.applyWorld(draft,n,obj.matrix)
     if(n.kind==='curvePoint')pointEdits.set(n.id,{position:n.position,rotation:n.rotation,scale:n.scale})
   }
   applyPointTransforms(draft,d.from,pointEdits)
   return draft
 }
 function fields(d,ns){
   if(d.basis.entries.length!==1||current()?.id!==d.basis.entries[0].n.id)return
   const obj=G.indexOf(ns,d.basis.entries[0].n.id)
   if(!obj)return
   for(const k of ['position','rotation','scale'])for(let i=0;i<3;i++){
     const el=$('[data-input="md:xf:'+k+':'+i+'"]')
     if(el&&el!==document.activeElement)el.value=api.short(k==='rotation'?T.MathUtils.radToDeg(obj[k][i]):obj[k][i],5)
   }
 }
 function showTransform(d){
   d.latest=null
   const draft=draftOf(d)
   if(!draft)return
   d.latest=draft
   if(d.basis.entries.some(o=>o.n.kind==='curvePoint'||o.n.sym||o.n.repeat||o.n.scatter)||draft.some(n=>n.csg||n.repeat?.originNodeId)){
     // Keep previews out of project snapshots and undo. The display cache
     // alone points at the evaluated preview until this gesture ends.
     try{const next=ops.cache.build(d.scene,draft,ops.cache.get(d.scene));next.list=d.scene.models;ops.cache.install(d.scene,next)}
     catch{d.latest=null}
   }else{
     for(let entry of d.basis.entries){
       const o=find(entry.n.id),n=G.indexOf(draft,entry.n.id);o.position.fromArray(n.position);o.rotation.set(...n.rotation);o.scale.fromArray(n.scale)
     }
     ops.group().updateMatrixWorld(true)
   }
   if(d.latest&&d===drag)fields(d,draft)
   api.redraw()
 }
 function resetDisplay(d){
   if(!d?.scene||d.scene.models!==(d.committed||d.old))return
   ops.cache.install(d.scene,ops.cache.build(d.scene,d.scene.models,ops.cache.scenes.get(d.scene)))
 }
 function finishEasing(){
   const d=settling;settling=null
   if(!d)return
   if(d.raf)cancelAnimationFrame(d.raf)
   resetDisplay(d);api.redraw()
 }
 function animate(d){
   if(d.raf||!d.rig.ease)return
   d.raf=requestAnimationFrame(now=>{
     d.raf=0
     if(d!==drag&&d!==settling)return
     if(d.scene!==S()||list()!==(d.committed||d.old))return d===drag?end(false):finishEasing()
     d.rig.advance(now)
     if(d===settling&&!d.rig.ease)return finishEasing()
     safe(()=>showTransform(d))
     animate(d)
   })
 }
 function end(save){
   const d=drag;drag=null
   if(!d)return
   if(d.raf)cancelAnimationFrame(d.raf);d.raf=0
   const el=$('#stage')
   if(el.hasPointerCapture?.(d.id))el.releasePointerCapture(d.id)
   if(stage.canvas)stage.canvas.style.cursor=''
   if(handles)handles.gizmo.hover=null
   if(d.scene!==S()||d.old!==list()){if(d.moved)resetDisplay(d);return}
   const rs=d.rig,displayed=save&&rs.ease?rs.displayedValue():null
   if(d.moved)resetDisplay(d)
   if(!save||!d.moved||!d.latest){if(d.moved)fields(d,d.old);api.redraw();return}
   if(rs.ease)rs.applyEndpoint()
   if(!rs.changes().length){fields(d,d.old);api.redraw();return}
   const latest=rs.ease?draftOf(d):d.latest
   if(!latest||d.ids.every(id=>JSON.stringify(G.indexOf(latest,id))===JSON.stringify(G.indexOf(d.old,id)))){
     fields(d,d.old);api.redraw();return
   }
   run('变换物体',ns=>{ns.splice(0,ns.length,...latest);return d.ids},{activate:false,show:false})
   if(displayed!==null&&rs.ease){
     d.committed=d.scene.models
     rs.applyDisplayed(displayed);settling=d
     showTransform(d);animate(d)
   }
 }
 function pointer(e){
   if(!armed||e.button!==0||e.altKey||e.target.closest('.pin, [data-md-pt]'))return false
   const [x,y]=coords(e)
   e.preventDefault();safe(()=>{if(!steps.down(e,x,y))placeClick(e,x,y)});return true
 }
 function canSelectSurface(){
   return !armed&&visibleStage()&&!api.play&&(!S().movie||api.outside?.()&&ops.edits())
 }
 function surfaceClick(hit,e){
   if(!canSelectSurface())return
   if(!hit){
     if(current()&&!e.shiftKey&&!e.metaKey&&!e.ctrlKey)select([])
     return
   }
   const raw=node(hit.id)
   if(!raw)return
   const scope=store().scope
   let target=raw
   for(const p of G.chain(list(),raw)){if(p.id===scope)break;if(p.kind==='group')target=p}
   clickRow(target.id,e)
 }
 let lastHover=''
 function init(){
  overlay=document.createElement('div');overlay.className='mdOverlay';overlay.hidden=true;$('#stage').append(overlay)
  if(stage.canvas)handles=new ModelHandles(api)
  const take=e=>{e.preventDefault();e.stopImmediatePropagation()}
  const canPick=e=>!armed&&!api.play&&!api.drag&&!api.spaceHeld&&!api.dialogKind&&!api.menu&&!api.viewer?.opened&&stage.ready!==false&&
     !api.model?.inspect?.properties?.sampling?.()&&e.target.closest?.('#view')&&!e.target.closest('button,input,select,textarea,[role="slider"]')
  document.addEventListener('pointerdown',e=>{
    if(drag){take(e);return}
    // Pick the handle the user actually saw, before snapping a previous
    // animation to its exact committed transform.
    const handle=handles&&e.button===0&&!e.defaultPrevented&&canPick(e)&&handles.hit(e)
    if(settling)finishEasing()
    if(!handle||e.altKey&&handle.mode!=='scale')return
    if(safe(()=>start(e,handle)))take(e)
  },true)
  overlay.addEventListener('pointerdown',e=>{
   const pan=e.target.closest('[data-md-pan]')
   if(pan){e.stopPropagation();e.preventDefault();if(e.button===0)clickRow(pan.dataset.mdPan,e);return}
   const point=e.target.closest('[data-md-pt]')
   if(point){
    take(e);if(e.button!==0)return
    clickRow(point.dataset.mdPt,e)
    if(!e.shiftKey&&!e.ctrlKey&&!e.metaKey)safe(()=>start(e,'free:0'))
   }
  })
  document.addEventListener('pointermove',e=>{
    if(drag){if(drag.id===e.pointerId){take(e);safe(()=>preview(e))}return}
    if(handles&&!handles.gizmo.layer.hidden)handles.hover(canPick(e)&&!e.buttons?e:null)
    if(!e.target.closest('#view')||api.dialogKind||api.drag)return
    const [x,y]=coords(e)
    if(armed){
      if(steps.move(e,x,y))return
      if(armed.camera&&armed.points.length===2)armed.height=Math.max(.1,1.65+(armed.at[1]-y)*pixelSize(armed.points[0]))
      armed.cursor=position(x,y,e.shiftKey);api.redraw()
    }else if(ops.panel()&&visibleStage()&&list().length){
      lastHover=api.pickObject(x,y)?.id||''
    }
  })
  $('#view').addEventListener('pointerleave',()=>{lastHover='';if(!drag)handles?.hover(null)})
  for(const kind of ['pointerup','pointercancel','lostpointercapture'])document.addEventListener(kind,e=>{
    if(armed?.build&&kind!=='lostpointercapture')safe(()=>steps.upEvent(e))
    if(!drag||e.pointerId!==drag.id||kind==='lostpointercapture'&&e.target!==$('#stage'))return
    take(e)
    if(kind==='pointerup')safe(()=>preview(e))
    safe(()=>end(kind==='pointerup'))
  },true)
  for(const kind of ['keydown','keyup'])document.addEventListener(kind,e=>{
    if(!drag)return
    take(e)
    if(e.code==='Escape'){end(false);return}
    if(drag.last&&/^(Shift|Control|Alt|Meta)/.test(e.code))safe(()=>preview({...drag.last,
      shiftKey:e.shiftKey,metaKey:e.metaKey,ctrlKey:e.ctrlKey,altKey:e.altKey}))
  },true)
  $('#view').addEventListener('wheel',e=>{if(drag)take(e)},{capture:true,passive:false})
  window.addEventListener('blur',()=>{end(false);finishEasing();lastHover=''})
 }
 return {get gizmo(){return handles?.gizmo},step,position,arm,addPoint,opening,branch,finish,cancel,init,update,pointer,canSelectSurface,surfaceClick,keyboard:key,get hover(){return lastHover},get armed(){return armed},get dragging(){return drag}}
}
