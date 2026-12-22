import {keyLabel} from './keyLabels.js'
import example from '../tests/model-example.json'
import * as T from '@film/vendor/three.module.js'
import * as G from './modelGeometry.js'
import {prepareTerrain,canRepeat,canCsg} from './modelNative.js'
import {createModelInspector} from './modelInspector.js'
import {createModelTools} from './modelTools.js'
import {modelGLB,readModelFile} from './modelIO.js'
import {drawingCurves,exportCurves} from './modelDrawing.js'
import {writeChisel} from './modelArchive.js'
import {serializeMeshes,sameMesh} from './projectMeshes.js'
import {location,forward} from './core.js'

const glyph={splatCamera:'orbit',box:'box',spheroid:'circle',dome:'circle',torus:'circle-dot',cylinder:'cylinder',capsule:'pill',blob:'hexagon',room:'house',roof:'triangle',wall:'brick-wall',tree:'trees',terrain:'mountain',curve:'spline',curvePoint:'diamond',window:'grid-2x2',door:'door-open',group:'folder',instance:'link-2',import:'boxes'}
const shapeKeys=['box','capsule','cylinder','dome','spheroid','torus','blob']
const geometryKind=n=>G.typeOf(n)
const childPart=n=>n?.kind==='curvePoint'||n?.kind==='window'
const objectList=n=>!childPart(n)
const words=n=>[n.name,G.typeOf(n),G.shapeTitles[G.typeOf(n)],n.semanticLabel,n.semanticClass,n.kind==='shape'?'形状':''].join(' ').toLowerCase()
const freshTools=()=>({mode:'move',space:'world',anchor:'origin',gizmo:'auto',snap:false,gridMode:'dynamic',step:1,rung:0,alignment:'world',gridRef:'relative',surface:'off',normal:'normal',wall:true,wallMode:'turn',rememberPlace:false})
export default function createModel(api){
 const {$,h,icon,btn,ib,tick,sel,row,input,formInput,option,gap,chevron,short,toastMsg:toast}=api
 const modelCache=new G.ModelCache(()=>api.U.curveDetail??1)
 let clip=null,propertyClip=null,ui=new WeakMap(),stateScene=null
 const S=()=>api.S, U=()=>api.U,list=()=>S().models||[],node=id=>G.indexOf(list(),id)
 const tools=()=>U().modelTools??=(freshTools())
 const current=()=>S().selection?.type==='model'?node(S().selection.id):null
 const chosen=()=>current()?S().modelSelection?.filter(id=>node(id))?.length?S().modelSelection.filter(id=>node(id)):[current().id]:[]
 const selected=()=>G.roots(list(),chosen())
 const group=(s=S())=>modelCache.get(s).root
 const find=(id,s=S())=>modelCache.get(s).objects.get(id)||null
 const hasMesh=(s=S())=>G.visibleNodes(s.models||[])
 const vis=n=>G.editingVisible(list(),n,S().modelSolo)
 const editable=n=>!!n&&!G.protectedTree(list(),n)
 const store=()=>{
   const scene=S()
   if(!ui.has(scene))ui.set(scene,{query:'',cursor:'',anchor:'',pointer:'',match:0,scroll:0,
     get scope(){return scene.modelScope??null},set scope(id){scene.modelScope=id},fold:new Set(),seen:new Set(),refsOpen:true,refBatches:new Set(),drop:null})
   const b=ui.get(S())
   if(b.scope&&!node(b.scope))b.scope=null
   return b
 }
 const fail=m=>{throw new Error(m)}
 const safe=fn=>{
   try{
     const v=fn()
     if(v?.catch)v.catch(err=>toast(err.message||'无法完成编辑'))
     return v
   }catch(err){toast(err.message||'无法完成编辑');return false}
 }
 const allowed=()=>!api.play&&!api.tween&&!api.dialogKind
 const panel=()=>U().left==='objects'
 const edits=()=>panel()||S().selection?.type==='model'
 const visibleStage=()=>U().layer==='geo'||U().layer==='plan'||(U()[U().layer]?.edges>0&&panel())
 function framesFor(s,ids,show=true){
   s.modelSelection=ids
   s.selection=ids.length?{type:'model',id:ids.at(-1)}:{type:'free'}
   if(!ids.length)return
   s.selectionSet=[]
   if(s===S())for(let id of ids){
    for(const p of G.chain(s.models||[],G.indexOf(s.models||[],id)))store().fold.delete(p.id)
   }
   if(show){
     U().left='objects';U().right='props'
   }
 }
 function refresh(references=false,beforeFocus){
   if(references)api.refreshScene()
   else api.render()
   if(beforeFocus&&node(beforeFocus))reveal(beforeFocus)
 }
 function run(label,edit,{activate=true,redraw=true,show=true,from=null,batch}={}){
  const s=S(),before=list(),ns=structuredClone(before)
  let ids=edit(ns)
  if(ids===false)return false
  if(ids!=null&&!Array.isArray(ids))ids=[ids]
  const keep=ids??chosen().filter(id=>G.indexOf(ns,id))
  const solo=s.modelSolo?.filter(id=>G.indexOf(ns,id))||[]
  const temp={...s,models:ns,modelSolo:solo}
  const next=modelCache.build(temp,ns,modelCache.get(s),batch?.get)
  // Commit selection only after the placement has produced valid geometry.
  // Cancelling placement must keep the edit camera and playhead intact.
  if(ids&&keep.length&&!leaveMotionForObject())return false
  api.remember(label)
  batch?.append()
  s.models=ns;s.modelSolo=solo
  modelCache.install(s,next)
  const first=G.visibleNodes(ns)&&!G.visibleNodes(before)
  if(first&&!s.geoManual)s.geo=true
  if(!G.visibleNodes(ns))s.geo=false
  if(activate&&G.visibleNodes(ns)&&!['geo','plan'].includes(U().layer)){
    if(U().layer==='cloud'&&api.active().length||U().layer==='splat'&&s.splat){
      if(U()[U().layer]&&first&&U()[U().layer].edges<=0)U()[U().layer].edges=.65
      if(first)toast('已叠加白模轮廓，可切换「几何体」查看实体')
    }else U().layer='geo'
  }
  if(ids||s.selection?.type==='model')framesFor(s,keep,show)
  if(redraw)refresh(false,keep.at(-1))
  return true
 }
 function reveal(id){
   const el=$('[data-md-row="'+CSS.escape(id)+'"]')
   if(el&&el.closest('#leftBody'))el.scrollIntoView({block:'nearest',inline:'nearest'})
 }
 function visible(){
   const d=store(),nodes=list(),query=d.query.trim().toLowerCase()
   const filtered=new Set(),match=[]
   if(query)for(let n of nodes)if(words(n).includes(query)){
      filtered.add(n.id);match.push(n.id)
      for(const a of G.chain(nodes,n))filtered.add(a.id)
   }
   const rows=[]
   function visit(parentId,depth){
     for(let n of G.children(nodes,parentId)){
      if(query&&!filtered.has(n.id))continue
      if(!d.seen.has(n.id)){d.seen.add(n.id);if(['wall','curve'].includes(n.kind))d.fold.add(n.id)}
      rows.push({n,depth,hit:query&&match.includes(n.id)})
      if(query||!d.fold.has(n.id))visit(n.id,depth+1)
     }
   }
   visit(null,0)
   return {rows,match}
 }
 function leaveMotionForObject(){
   if(!S().movie)return true
   // Motion's explicit path capture / aim picker owns that click.
   if(api.motion?.busy)return false
   api.leaveMotion?.()
   return true
 }
 function select(ids,show=false){
   if(ids.length&&inspect.properties.sampling()&&inspect.properties.sample(ids.at(-1)))return
   if(ids.length&&!leaveMotionForObject())return
   inspect.properties.abort()
   const d=store()
   if(ids.length)U().right='props'
   framesFor(S(),ids,show);d.cursor=ids.at(-1)||''
   if(ids.length)d.anchor=ids.at(-1)
   api.leftHTML();api.rightHTML();api.redraw()
 }
 function selectInScope(ids,scopeId){
   if(api.motion?.busy||inspect.properties.sampling())fail('请先结束当前编辑。')
   const d=store()
   d.scope=scopeId
   if(scopeId)d.fold.delete(scopeId)
   select(ids,true)
 }
 function clickRow(id,e={}){
   const d=store(),rows=visible().rows.map(t=>t.n.id),anchor=d.anchor
   let ids=chosen()
   if(e.metaKey||e.ctrlKey)ids=ids.includes(id)?ids.filter(x=>x!==id):[...ids,id]
   else if(e.shiftKey&&rows.includes(anchor)){
     const a=rows.indexOf(anchor),b=rows.indexOf(id);ids=rows.slice(Math.min(a,b),Math.max(a,b)+1)
     ids=ids.filter(x=>x!==id).concat(id)
   }else ids=[id]
   if(d.scope&&id!==d.scope&&!G.chain(list(),node(id)).some(x=>x.id===d.scope))d.scope=null
   select(ids)
   if(e.shiftKey)d.anchor=anchor
 }
 function focus(id=current()?.id){
  const o=find(id);if(!o)return false
  const box=G.cloudBounds(o)
  const point=box.isEmpty()?o.getWorldPosition(new T.Vector3()):box.getCenter(new T.Vector3())
  const r=box.isEmpty()?.35:Math.max(.15,box.getSize(new T.Vector3()).length()*.5)
  if(U().layer==='plan'){
    Object.assign(U().plan,{x:point.x,z:point.z,height:r*3.2});api.redraw();return true
  }
  const pose=api.nowCam()
  const eye=point.clone().addScaledVector(forward(pose),-r*(1+pose.lens/8))
  api.applyFree({...pose,x:eye.x,y:eye.y,z:eye.z,depth:point.distanceTo(eye)});return true
 }
 function scope(mode){
  const b=store(),ns=list()
  let target=node(b.scope),n=current()
  if(mode==='top'){b.scope=null;select([]);return}
  if(mode==='exit'){
   if(!target)return
   b.scope=target.parentId||null;select([target.id]);return
  }
  if(!n)return toast('先选择一个组、墙体或曲线')
  while(n&&G.children(ns,n.id).length){
    b.scope=n.id;b.fold.delete(n.id);n=G.children(ns,n.id)[0]
    if(mode!=='leaf')break
  }
  select([n.id]);reveal(n.id)
 }
 function visibility(id,lock=false){
  const ns=list(),n=node(id);if(!n)return
  if(!lock&&!n.hidden&&!vis(n))return toast('父级隐藏或处于独显范围之外')
  const ids=chosen().includes(id)?G.roots(ns,chosen()).map(o=>o.id):[id]
  const on=!(lock?n.locked:n.hidden)
  if(lock&&ids.some(i=>G.chain(ns,node(i)).some(a=>a.locked)))return toast('请先解锁父级')
  run(lock?'锁定状态':'物体显隐',draft=>{
    for(let x of draft)if(ids.includes(x.id))x[lock?'locked':'hidden']=on
  },{activate:false,show:false})
 }
 function guard(sel=selected()){
  if(!sel.length)fail('先选择要编辑的物体')
  if(sel.some(n=>!editable(n)))fail('对象、父级或子项已经锁定')
  return sel
 }
 function remove(ids=chosen(),ask=true){
   const roots=guard(G.roots(list(),ids))
   const dead=new Set(roots.flatMap(n=>G.under(list(),n.id)).map(n=>n.id))
   if(list().some(n=>!dead.has(n.id)&&(dead.has(n.sourceId)||dead.has(n.scatter?.curve)||dead.has(n.scatter?.surfaceId)||dead.has(n.tube?.section)||dead.has(n.tube?.sectionEnd)||n.loft?.through?.some(id=>dead.has(id)))))fail('该对象仍被引用，请先解除链接或散布。')
   const prev=S(),go=()=>safe(()=>{
    if(prev!==S())return
    run('删除物体',ns=>{
     for(const n of roots)if(n.kind==='curvePoint')G.changeBuild(ns,G.indexOf(ns,n.id),{action:'removeCurvePoint'})
     for(let i=ns.length-1;i>=0;i--)if(dead.has(ns[i].id))ns.splice(i,1)
     return []
    },{activate:false})
   })
   if(ask)api.confirm('删除所选物体？','共 '+dead.size+' 个节点，包含组内子项。可以撤销。',go)
   else go()
 }
 function join(bool=false,mode='cut'){
  const src=guard()
  if(src.some(childPart)||src.length<1)return toast('选择独立物体后再编组')
  if(bool&&(src.length<2||src.some(x=>!['shape','wall','curve','group'].includes(x.kind))))return toast('请至少选择两个支持布尔运算的形体')
  run(bool?'创建布尔组':'将所选编组',ns=>{
   const pick=src.map(n=>G.indexOf(ns,n.id)),g=G.canon('group',G.names(ns,bool?'布尔组合':'新建组'))
   const point=pick.reduce((p,n)=>p.add(new T.Vector3().setFromMatrixPosition(G.world(ns,n))),new T.Vector3()).divideScalar(pick.length)
   g.position=point.toArray()
   const parent=pick.every(n=>n.parentId===pick[0].parentId)?G.indexOf(ns,pick[0].parentId):null
   if(parent)G.reparent(ns,g,parent)
   ns.splice(ns.indexOf(pick[0]),0,g)
   for(const [i,n] of pick.entries()){G.reparent(ns,n,g);if(bool)n.csg=i?mode:'union'}
   if(bool)g.boolean=true
   return g.id
  })
 }
 function ungroup(){
   const gs=guard()
   if(gs.some(n=>n.kind!=='group'))fail('只能解散选中的组')
   if(gs.some(n=>list().some(x=>x.sourceId===n.id)))fail('请先解除引用此组的实例')
   run('取消编组',ns=>{
     const ids=[]
     for(let n of gs){
      let children=G.children(ns,n.id)
      for(const c of children){G.reparent(ns,c,G.indexOf(ns,n.parentId));if(n.boolean)delete c.csg;ids.push(c.id)}
      ns.splice(ns.findIndex(v=>v.id===n.id),1)
     }
     return ids
   })
 }
 const documentScope=()=>api.project||api.scenes||api
 const localClip=()=>clip?.inScope(documentScope())
 function copy(asCut=false){
   let ns=list(),sel=asCut?guard():selected()
   if(!sel.length||sel.some(childPart))return toast('请先选择独立物体')
   const payload=structuredClone(sel.flatMap(n=>G.under(ns,n.id)))
   for(let n of sel){
    const item=G.indexOf(payload,n.id)
    G.applyLocal(item,G.world(ns,n));delete item.parentId
   }
   const meshes=serializeMeshes({models:payload},G.assetData).map(data=>({data,targets:[],matches:new WeakMap()}))
   clip={nodes:payload,top:sel.map(n=>n.id),scene:S().id,cut:asCut,meshes,inScope:G.meshScope(documentScope())}
   if(asCut)remove(clip.top,false)
   else toast('已复制 '+sel.length+' 个物体')
 }
 function stageClipboard(copies,batch){
   const remap=new Map()
   for(const entry of clip.meshes){
     // Reuse this clipboard's target on repeated pastes. After reopening a
     // document, verify all arrays and the mask before trusting that ID.
     let target=entry.targets.find(id=>{
       const mesh=G.meshFor(id)
       if(!mesh)return false
       if(!entry.matches.has(mesh))entry.matches.set(mesh,sameMesh(entry.data,G.assetData(id)))
       return entry.matches.get(mesh)
     })
     if(!target){
       target=entry.targets.find(id=>!G.meshFor(id))
       if(!target){target=G.ids();entry.targets.push(target)}
       G.restoreAsset({...entry.data,id:target},batch.register)
       entry.matches.set(batch.get(target),true)
     }
     remap.set(entry.data.id,target)
   }
   for(const n of copies)if(n.kind==='import')n.asset=remap.get(n.asset)
 }
 function paste(instance=false){
   if(!clip)return toast('请先复制物体')
   const local=localClip(),same=local&&clip.scene===S().id
   if(instance&&(!same||!clip.top.every(n=>node(n))))fail('链接实例需要当前场景中的原始物体')
   const {copies,roots}=G.duplicates(clip.nodes,clip.top,same&&!clip.cut?[.5,0,.5]:[0,0,0],true)
   if(!instance&&copies.some(i=>i.sourceId&&!G.indexOf(copies,i.sourceId)&&!(local&&node(i.sourceId))))fail('跨场景前请把链接实例转为独立副本')
   const batch=!local&&clip.meshes.length?G.meshBatch():null
   try{
     if(batch)stageClipboard(copies,batch)
     run(instance?'粘贴为实例':'粘贴物体',ns=>{
       const parent=G.indexOf(ns,store().scope)
       if(instance){
         const added=clip.top.map((id,i)=>{let t=G.indexOf(copies,roots[i]);return {...G.canon('instance',t.name+' 实例',t.position),rotation:t.rotation,scale:t.scale,sourceId:node(id).sourceId||id}})
         if(parent?.kind==='group')for(let c of added)G.reparent(ns,c,parent)
         ns.push(...added);return added.map(n=>n.id)
       }
       if(parent?.kind==='group')for(let c of copies.filter(v=>roots.includes(v.id)))G.reparent(ns,c,parent)
       ns.push(...copies);return roots
     },{batch})
   }finally{batch?.discard()}
 }
 function duplicate(inst=false){
   const roots=guard()
   if(roots.some(childPart))fail('请选择独立物体或组')
   run(inst?'复制为实例':'创建物体副本',ns=>{
    if(inst){
      const adds=roots.map(r=>({...G.canon('instance',G.names(ns,r.name+' 实例'),r.position.map((n,i)=>n+(i===0?.55:0))),parentId:r.parentId,scale:[...r.scale],rotation:[...r.rotation],sourceId:r.sourceId||r.id}))
      ns.push(...adds);return adds.map(n=>n.id)
    }
    const data=G.duplicates(ns,roots.map(n=>n.id),[.55,0,.35])
    ns.push(...data.copies);return data.roots
   })
 }
 function matching(n){
   if(!n||!['shape','tree','import'].includes(n.kind)||G.children(list(),n.id).length)return []
   const key=x=>JSON.stringify([x.kind,x.shape,x.params,x.pose,x.asset,x.stamps,x.terrainFeatures])
   return list().filter(x=>x!==n&&x.kind===n.kind&&key(x)===key(n)&&!G.children(list(),x.id).length&&!list().some(t=>t.sourceId===x.id)&&editable(x))
 }
 function linkSame(){
   const source=current(),copies=matching(source)
   if(!copies.length)fail('没有参数相同的独立物件')
   api.confirm('链接 '+copies.length+' 个同形物体？','保留每件物体的位置和缩放，今后共享来源形状。',()=>safe(()=>{
    if(node(source.id)!==source)fail('来源已经改变')
    run('链接匹配物体',ns=>{
      for(const item of copies){
       const i=ns.findIndex(o=>o.id===item.id);if(i<0)fail('目标已经改变')
       const n=ns[i]
       ns[i]={...G.canon('instance',n.name,n.position),id:n.id,parentId:n.parentId,rotation:n.rotation,scale:n.scale,hidden:n.hidden,sourceId:source.id}
      }
      return source.id
    },{activate:false})
   }))
 }
 function recenter(){
   const n=current()
   if(!n||!['wall','curve'].includes(n.kind))fail('请选择墙体或曲线')
   if(list().some(v=>v.sourceId===n.id))fail('先解除实例引用')
   guard([n])
   run('重新居中原点',ns=>{
    const host=G.indexOf(ns,n.id),pts=G.points(ns,host)
    if(!pts.length)return false
    const bounds=new T.Box3();for(const p of pts)bounds.expandByPoint(G.v3(p.position))
    const center=bounds.getCenter(new T.Vector3())
    host.position=center.clone().applyMatrix4(G.matrixOf(host)).toArray()
    for(const p of pts)p.position=G.v3(p.position).sub(center).toArray()
   },{activate:false})
 }
 function loft(off=false){
   const picked=guard(),n=picked[0]
   if(!picked.every(c=>c.kind==='curve'))fail('放样要选择普通曲线')
   if(!off&&picked.length<2)fail('请至少选择两条开闭状态一致的曲线')
   run(off?'解除放样':'穿过所选曲线放样',ns=>{
     const base=G.indexOf(ns,n.id)
     G.changeBuild(ns,base,{action:'setCurveParameters',loft:off?{enabled:false}:{enabled:true,through:picked.slice(1).map(v=>v.id),ruled:false,rings:4}})
     return n.id
   })
 }
 function detach(){
   const n=current()
   if(!n||n.kind!=='instance'||!node(n.sourceId))fail('没有可解除的实例')
   guard([n])
   run('解除实例关联',ns=>{
     let {copies,roots}=G.duplicates(ns,[n.sourceId],[0,0,0],true)
     const first=G.indexOf(copies,roots[0])
     Object.assign(first,{id:n.id,name:n.name,position:n.position,rotation:n.rotation,scale:n.scale,parentId:n.parentId})
     copies.forEach(c=>{if(c.parentId===roots[0])c.parentId=n.id})
     ns.splice(ns.findIndex(o=>o.id===n.id),1,...copies);return n.id
   })
 }
 function copyAttrs(){
   const n=current();if(!n)return
   propertyClip=structuredClone(n);toast('已复制「'+n.name+'」的属性')
 }
 function pasteAttrs(){
   if(!propertyClip)fail('请先复制属性')
   const sel=guard().filter(n=>G.typeOf(n)===G.typeOf(propertyClip))
   if(!sel.length)fail('所选对象类型与复制来源不同')
   run('粘贴属性',ns=>{
    for(const c of sel){
     const n=G.indexOf(ns,c.id)
     for(const k of ['params','scale','semanticLabel','semanticClass','useCollider','cap','height','thickness','sill','type','width','floor','ceiling']){
       if(k in propertyClip)n[k]=structuredClone(propertyClip[k])
     }
    }
   })
 }

 function rename(id){
   const n=node(id);if(!n)return
   api.showDialog('modelRename','重命名物体',formInput('mdName','名称',n.name,'maxlength="80" autofocus'),api.ok('md:saveName:'+id,'确定'))
 }
 function markGround(id){
   if(!leaveMotionForObject())return
   inspect.properties.cancel()
   U().right='props';S().selection={type:'object',id};S().modelSelection=[];api.render()
 }
 function groundToggle(id){
   api.remember(id==='ground'?'地面显隐':'空间参考组显隐')
   S()[id]=!S()[id];refresh(true)
 }
 function refGroups(){
   const groups=new Map()
   for(let c of S().cams.filter(c=>c.asset)){
    const key=c.batch||''
    if(!groups.has(key))groups.set(key,[])
    groups.get(key).push(c)
   }
   return [...groups].map(([id,cams],idx)=>({id,cams,name:id?(cams[0].batchName||'参考组 '+api.pad(idx+1)):'空间参考'}))
 }
 function left(){
   const s=S(),d=store(),ns=list(),{rows,match}=visible(),ids=chosen()
   const out=(id,title,ic,on,folded,action='',sub=false)=>{
    let sel=s.selection.type==='object'&&s.selection.id===id
    const pad=folded==null?'<i></i>':ib(action,folded?'chevron-right':'chevron-down',folded?'展开'+title:'折叠'+title,'mdFold',12)
    return '<div class="item mdRow mdRoot '+(sel?'selected ':'')+(on?'':'muted')+'" style="--depth:'+(sub?1:0)+'">'+pad+
     btn('md:root:'+id,icon(ic,14)+'<span class="trim">'+h(title)+'</span>','','itemName','aria-pressed="'+sel+'"')+
     ib('md:rootEye:'+id,on?'eye':'eye-off',(on?'隐藏':'显示')+title,'eye',14)+'</div>'
   }
   const query=d.query
   const groups=refGroups()
   let refs=out('refs','空间参考','layers',s.refs,!d.refsOpen,'md:refFold')
   if(d.refsOpen&&!query)for(let [i,g] of groups.entries()){
     const folded=d.refBatches.has(g.id)
     if(g.id)refs+=out('batch-'+i,g.name,'folder',s.refs&&!s.closed.includes(g.id),folded,'md:batchFold:'+i,true)
     if(!folded)for(let c of g.cams){
       const enabled=api.allowed(c),selected=s.selection.type==='cam'&&s.selection.id===c.id
       refs+='<div data-md-reference="'+h(c.id)+'" class="item mdRow mdRef '+(enabled?'':'muted ')+(selected?'selected':'')+'" style="--depth:'+(g.id?2:1)+'"><i></i>'+
        btn('md:ref:'+c.id,icon('image',13)+'<span class="trim">'+h(c.id+' '+c.name)+'</span>','','itemName')+
        ib('md:soloRef:'+c.id,'circle-dot',s.solo===c.id?'退出独显':'单独显示照片',s.solo===c.id?'mdSolo':'mdHover',13)+
        ib('md:refEye:'+c.id,enabled?'eye':'eye-off',enabled?'停用参考':'启用参考','eye',13)+'</div>'
     }
   }
   const tree=rows.map(({n,depth,hit})=>{
     const id=n.id,k=G.typeOf(n),on=ids.includes(id),shown=vis(n),blocked=G.locked(ns,n)
     const count=G.children(ns,n.id).length
     const locked=n.locked||blocked,expand=!!query||!d.fold.has(id)
     const desc=count?String(count):n.boolean?'布尔':k==='instance'?'关联':(n.csg?({cut:'切割',union:'合并',intersect:'相交'})[n.csg]:'')
     const fold=count?ib('md:fold:'+id,expand?'chevron-down':'chevron-right',expand?'折叠节点':'展开节点','mdFold',12):'<i></i>'
     const inherited=G.chain(ns,n).some(p=>ids.includes(p.id))
     return '<div data-md-row="'+h(id)+'" draggable="'+(objectList(n)&&!blocked)+'" class="item mdRow '+(on?'selected ':'')+(inherited?'mdChild ':'')+(!shown||query&&!hit?'muted ':'')+(id===d.scope?'mdScoped ':'')+(id===d.cursor?'mdCursor':'')+'" style="--depth:'+depth+'">'+
      fold+btn('md:select:'+id,icon(glyph[k]||'box',14)+'<span class="trim">'+h(n.name)+'</span>','','itemName','aria-label="'+h(n.name)+'" aria-pressed="'+on+'"')+
      (desc?'<small>'+h(desc)+'</small>':'')+(s.modelSolo?.includes(n.id)?icon('circle-dot',12):'')+
      ib('md:lock:'+id,locked?'lock':'lock-open',blocked&&!n.locked?'上级已锁定':n.locked?'解锁':'锁定',locked?'':'mdHover',12,blocked&&!n.locked?'disabled':'')+
      ib('md:eye:'+id,shown?'eye':'eye-off',n.hidden?'显示物体':shown?'隐藏物体':'检查上级显隐',shown?'mdHover':'',13)+'</div>'
   }).join('')
   const activeScope=node(d.scope)
   const search='<div class="mdSearch">'+icon('search',13)+'<input data-input="md:filter" id="mdFilter" autocomplete="off" aria-label="搜索物体" placeholder="搜索名称或类型" value="'+h(query)+'">'+(query?'<small>'+(match.length?(Math.min(d.match+1,match.length)+' / '+match.length):'0')+'</small>'+ib('md:previous','chevron-up','上一个结果','',12)+ib('md:next','chevron-down','下一个结果','',12)+ib('md:clear','x','清除搜索','',13):'')+'</div>'
   const floor=out('ground','地面','grid-3x3',s.ground)
   return '<div id="mdTree"><div class="sectionTitle">场景物体<small>'+ns.filter(objectList).length+'</small>'+gap+
     btn('md:kit',icon('boxes',13)+'构件库','','mdKitEntry')+ib('md:treeMenu','ellipsis','场景操作','',16)+'</div>'+search+
    (activeScope?'<div class="mdScope">'+icon('scan',13)+'<span class="trim">'+h(activeScope.name)+'</span>'+gap+btn('md:scope:exit','退出一层')+btn('md:scope:top','顶层')+'</div>':'')+
    (s.modelSolo?.length||s.solo?btn('md:soloEnd',icon('circle-dot',13)+'退出 Solo','','full mdSolo'):'')+
    '<div class="mdRows">'+floor+refs+tree+'</div>'+
    (query&&!rows.length?'<p class="empty">未找到对应物体</p>':'')+
    '<div class="mdRootDrop" data-md-row="">'+(!ns.length&&!query?'<p class="mdEmpty">从视口上方「添加」开始搭建，<br>也可在此处右键放置物体。</p>':'')+'</div></div>'
 }
 function filtered(value,move=0){
   const d=store(),input=$('#mdFilter'),pos=input?.selectionStart
   if(d.query!==value)d.match=0
   d.query=value
   const {match}=visible()
   if(move&&match.length){d.match=(d.match+move+match.length)%match.length;select([match[d.match]])}
   else api.leftHTML()
   const next=$('#mdFilter')
   next?.focus({preventScroll:true});next?.setSelectionRange(pos??0,pos??0)
   if(move&&match.length)reveal(match[d.match])
 }
 function treeMenu(anchor,empty=false){
   const groups=selected().length&&selected().every(x=>x.kind==='group')
   const entries=(empty?mopt('add','添加…','plus'):'')+mopt('import','导入模型或图纸…','folder-open')+
     mopt('export','导出可见白模 · GLB','download','',!hasMesh())+mopt('exportChisel','导出布景与机位 · Chisel','file-down','',!hasMesh()&&!S().cams.length)+
     mopt('drawing','导出曲线…','spline','',!drawingCurves(S()).length)+mopt('replay','回看搭建过程','history','',!hasMesh())+
     '<hr>'+mopt('foldAll','全部折叠','chevron-right')+mopt('unfoldAll','全部展开','chevron-down')+
     '<hr>'+(empty?mopt('selectAll','全选','square-dashed','⌘A'):'')+mopt('invert','反选','replace')+
     mopt('join','将所选编组','folder-plus','⌘G',!selected().length)+mopt('ungroup','取消编组','folder-open','⇧⌘G',!groups)+
     (empty?mopt('paste','粘贴','clipboard','⌘V',!clip):'')+mopt('pasteLink','粘贴为实例','link','⌥⌘V',!localClip()||clip.scene!==S().id)
   api.popup('mdTree',anchor,entries,'mdPop')
 }
 const mopt=(a,title,ic='',key='',off=false,cl='')=>btn('md:'+a,icon(ic,15)+'<span>'+h(title)+'</span>'+(key?'<kbd>'+h(keyLabel(key))+'</kbd>':''),'','option '+cl,off?'disabled':'')
 const withBack=(title,items,back='add')=>btn('md:'+back,icon('chevron-left',14)+h(title),'','mdBack')+'<hr>'+items
 let fallAt=null
 function addMenu(b,where=null){
   fallAt=where
   const c=current(),canCut=c?.kind==='wall'&&!c.capOnly
   const shapeCells=shapeKeys.map(k=>btn('md:make:'+k,icon(glyph[k],20)+'<span>'+G.shapeTitles[k]+'</span>','','mdShape')).join('')
   const preset=(act,title,i)=>mopt(act,title,i,'›')
   const add=(k,ic=glyph[k])=>mopt('make:'+k,G.shapeTitles[k],ic)
   api.popup('mdAdd',b,'<div class="mdPopHead">形状</div><div class="mdShapeGrid">'+shapeCells+btn('md:newGroup',icon('folder-plus',20)+'<span>空组</span>','','mdShape')+'</div><hr>'+
    add('curve')+add('wall')+add('room')+add('roof')+
    (canCut?add('door')+add('window'):'')+
    '<hr>'+preset('catalog:terrain','地形','mountain')+preset('catalog:tree','树木与植被','trees')+
    '<hr>'+mopt('import','导入模型或图纸…','folder-open')+'<hr>'+
    mopt('camMenu','摄影机','camera','›'),'mdPop mdAdd')
 }
 function catalog(k,b){
   const arr=G.presets[k],tree=k==='tree'
   const head=tree?'树木与植被':'地形'
   const choices=arr.map((label,i)=>{
    const title=tree?({0:'乔木与灌木',15:'仙人掌、棕榈与蕨类',33:'团块树'})[i]:''
    return (title?'<b class="mdCat">'+title+'</b>':'')+btn('md:make:'+k+':'+i,h(label),'','mdChoice')
   }).join('')
   api.popup('mdCat'+k,b,withBack(head,'<div class="mdCatalog">'+choices+(!tree?btn('md:make:terrain','自定义地形','','mdChoice'):'')+'</div>'),'mdPop mdCatPop')
 }
 function cameraMenu(b){
   const auto=$('#dockBar [data-a="st:auto"]')?.getClientRects().length?'':mopt('auto','自动布置机位…','scan-eye')
   api.popup('mdCamera',b,withBack('摄影机',mopt('placeCamera','放置摄影机','camera','⌘P')+mopt('make:splatCamera','放置全景球','orbit')+mopt('fromView','从当前取景创建','scan','⇧⌘P',U().layer==='plan')+auto),'mdPop')
 }
 function snapMenu(b){
   const t=tools()
   const choice=(id,label,items,disabled=false)=>row(label,sel('md:pref:'+id,label,items,t[id]).replace('<select','<select '+(disabled?'disabled':'')))
   const grid=choice('alignment','网格对齐',[['world','世界'],['parent','父级'],['local','局部']],!t.snap)+choice('gridRef','参照',[['relative','相对'],['absolute','绝对']],!t.snap)+
    choice('gridMode','增量',[['dynamic','动态'],['fixed','固定']],!t.snap)+(t.gridMode==='dynamic'?row('粒度',api.range('md:pref:rung',t.rung,-3,3,1,'网格粒度')+'<output>'+short(controls.step(),3)+' m</output>'):
     row('长度（米）',input('md:pref:step',t.step,'固定增量','type="number" min="0.001" step="any"')))
   const html='<div class="mdPopHead">操纵器</div>'+choice('gizmo','手柄类型',[['auto','自动'],['standard','3D'],['simple','表面']])+choice('space','坐标空间',[['world','全局'],['local','局部']])+choice('anchor','轴心',[['origin','原点'],['center','中心'],['bottom','底部中心']])+
     '<hr>'+choice('surface','表面吸附',[['off','关闭'],['surface','表面'],['ground','仅地面']])+choice('normal','落点',[['upright','直立'],['normal','沿法线']],t.surface!=='surface')+
     tick('md:toggle:wall','墙体齐平吸附',t.wall)+choice('wallMode','衔接',[['turn','旋转'],['slide','滑动']],!t.wall)+
     '<hr>'+tick('md:toggle:snap','吸附到网格',t.snap)+grid+'<p class="note">拖动时按住 '+keyLabel('⇧')+' 临时反转网格吸附。</p>'
   api.popup('mdSnap',b,html,'settingsPop mdPop')
 }
 function objectMenu(id,b,side='tree'){
   const n=node(id)
   if(!n)return
   if(!leaveMotionForObject())return
   if(!chosen().includes(id))select([id]);else if(current()?.id!==id)select(chosen().filter(i=>i!==id).concat(id))
   const locked=G.locked(list(),n),no=!editable(n),isGroup=n.kind==='group'
   if(n.kind==='curvePoint')return pointMenu(n,b)
   const before=mopt('focus:'+id,'聚焦','focus','F')+mopt('rename:'+id,'重命名','pencil','F2',locked||chosen().length!==1)+
    (!childPart(n)?mopt('duplicate','创建副本','copy','⌘D',no)+mopt(isGroup?'ungroup':'join',isGroup?'取消编组':'编组','folder-plus',isGroup?'⇧⌘G':'⌘G',no):'')
   const after=mopt('eye:'+id,n.hidden?'显示':'隐藏',n.hidden?'eye':'eye-off','H')+mopt('lock:'+id,locked?'解锁':'锁定',locked?'lock-open':'lock','L',locked&&!n.locked)+
    '<hr>'+mopt('remove:'+id,'删除…','trash-2','⌫',no,'danger')
   const mid=childPart(n)||n.kind==='splatCamera'?'':mopt('modeling:'+id,'建模','box','›',no)
   api.popup('mdObject'+id,b,before+mid+'<hr>'+after,'mdPop')
 }
 function pointMenu(n,b){
  const host=node(n.parentId),on=G.locked(list(),n)
  api.popup('mdPoint',b,mopt('point:before','在前面添加点','plus','',on)+mopt('point:after','在后面添加点','plus','',on)+(host?.kind==='curve'?mopt('branch','从此处分支','spline','',on):'')+mopt('point:all','选择所有点','square-dashed','⌘A')+
   mopt('remove:'+n.id,'删除点','trash-2','⌫',on)+'<hr>'+mopt('point:corner','拐角',n.corner==='both'?'check':'','',on)+mopt('point:smooth','平滑点',n.corner==='smooth'?'check':'','',on)+
   mopt('point:reset',n.corner==='both'?'重置圆角':'重置张力','rotate-ccw','',on)+mopt('point:grid','吸附到网格','grid-3x3','',on)+(host?.kind==='wall'?mopt('point:ground','吸附到地面','arrow-down-to-line','',on):''),'mdPop')
 }
 function modelingMenu(id,b){
   const n=node(id),link=n.kind==='instance'
   const items=(n.kind==='wall'&&!n.capOnly?mopt('make:window','添加窗','grid-2x2')+mopt('make:door','添加门','door-open')+'<hr>':'')+
     (['wall','curve'].includes(n.kind)?mopt('recenter','重新居中原点','crosshair'):'')+
     (n.kind==='import'?mopt('replaceFile','替换文件…','replace'):'')+
     (matching(n).length?mopt('linkSame','链接到匹配项…','link-2'):'')+
     mopt('scatter',n.scatter?'散布 · '+(find(id)?.userData.placed??0)+' 件…':'散布…','route','',selected().length>1)+mopt('inspectorGroup:repetition','对称','flip-horizontal-2','',!selected().every(c=>c.kind==='import'||canRepeat(c)))+
     mopt('flip','翻转…','flip-horizontal-2')+
     (selected().length>1||n.boolean?mopt('boolean','布尔组合…','blend'):mopt('inspectorGroup:boolean','布尔','blend','',!canCsg(n,list())))+mopt('resetShape','重置形状','rotate-ccw','',!['shape','tree'].includes(n.kind))+
     '<hr>'+(link?mopt('detach','解除实例关联','link-2'):mopt('instance','复制为实例','link','⇧⌘D'))+
     mopt('copy','复制','copy','⌘C')+mopt('cut','剪切','scissors','⌘X')+mopt('copyProps','复制属性','files','⇧⌘C')+mopt('pasteProps','粘贴属性','clipboard','⇧⌘V',!propertyClip)+
     '<hr>'+mopt('solo','单独显示','circle-dot')+mopt('storeKit','存为构件…','boxes')+mopt('copyScene','复制到场景…','folder','',Object.keys(api.scenes).length<2)
   api.popup('mdModeling',b,withBack('建模',items,'menu:'+id),'mdPop')
 }

 function loadExample(){
   const s=S(),u=U()
   if(s.models?.length||s.cams?.length||s.paths?.length||s.splat||s.takes?.length||s.jobs?.length){
     toast('请在空场景里载入光廊示例，保留当前场景。')
     return false
   }
   if(!api.stage.gpu){toast('需要 WebGL 2 才能查看白模。');return false}
   const top=example.models.filter(n=>!n.parentId).map(n=>n.id)
   const {copies,roots}=G.duplicates(example.models,top,[0,0,0],true)
   const next=modelCache.build({models:copies},copies)
   if(api.dlg?.open)api.closeDialog()
   api.stop();controls.cancel()
   api.remember('载入光廊白模示例')
   s.models=copies;modelCache.install(s,next)
   if(!s.geoManual)s.geo=true
   s.ground=example.ground;s.layer=u.layer='geo';u.left='objects';u.right='props'
   u.projection='normal';u.showCams=false
   const cams=example.cameras.map(c=>api.studio.addPose(structuredClone(c.pose),s,c.name))
   const shot=cams[example.initial]
   s.last=s.preview=shot.id;s.selectionSet=[shot.id];s.selection={type:'cam',id:shot.id};s.photoPose={...shot.pose}
   for(const group of roots)store().fold.add(group)
   s.modelExample='光廊白模'
   api.transition(s.photoPose,510)
   api.refreshScene()
   // Waiting cameras show the actual local white-model composition, never a rendered photograph.
   requestAnimationFrame(()=>{
    if(S()!==s||!api.stage.ready||!api.capture||!api.thumbs)return
    try{
     for(const c of cams){
       const frame=api.capture(c.pose,{scene:s,width:320,height:180,layer:'geo'})
       if(frame&&c.identity)api.thumbs.set(c.identity,frame.toDataURL('image/jpeg',.93))
     }
     api.dockHTML();api.redraw()
    }catch{api.redraw()}
   })
   return true
 }
 function create(kind,index,position,plan=null,draw=null,branchId=null){
   const pt=position?.toArray?.()||[0,0,0]
   if(kind==='group'){
     api.showDialog('mdGroup','新建空组',formInput('mdName','名称',G.names(list(),'新建组'),'autofocus maxlength="80"'),api.ok('md:groupOK','创建'))
     return
   }
   let added
   run('添加'+(G.shapeTitles[kind]||'物体'),ns=>{
    const parts=G.construct(kind,pt,index,plan||undefined)
    const n=parts[0],parent=G.indexOf(ns,store().scope)
    n.name=G.names(ns,n.name);added=n.id
    if(draw?.h&&kind==='room'){
     n.height=draw.h
     if(draw.roof>.001)n.cap={...n.cap,hipEnd:0,pitch:2*draw.roof/Math.max(.01,Math.min(draw.w,draw.d))}
     else delete n.cap
   }
   if(draw?.h&&n.kind==='shape'){
     if(kind==='box'){Object.assign(n.params,{width:draw.w,depth:draw.d,height:draw.h})}
     else{
       const geom=G.solid(n,parts)
       const size=geom.boundingBox.getSize(new T.Vector3())
       n.scale=[draw.w/size.x,draw.h/size.y,draw.d/size.z]
       n.position[1]-=geom.boundingBox.min.y*n.scale[1]
       geom.dispose()
     }
   }
   if(n.kind==='splatCamera'){n.position[1]+=1.65;U().showCams=true}
   if(n.kind==='shape'&&n.shape==='box')n.position[1]+=n.params.height/2
   else if(!draw&&n.kind==='shape'&&['blob','cylinder','capsule','torus'].includes(n.shape)){
     const geo=G.solid(n,parts);n.position[1]-=geo.boundingBox.min.y;geo.dispose()
   }
    if(parent?.kind==='group'&&G.locked(ns,parent))fail('当前分组已锁定')
    if(branchId){
     const base=G.indexOf(ns,branchId)
     if(!base||base.kind!=='curvePoint'||G.locked(ns,base))fail('分支起点不可用')
     const w=G.matrixOf(n);n.parentId=branchId;G.applyWorld(ns,n,w)
     n.name=G.names(ns,'分支')
    }else if(parent?.kind==='group')G.reparent(ns,n,parent)
    if(kind==='tree'||kind==='terrain')n.presetIndex=index
    ns.push(...parts)
    return n.id
   })
   if(added&&U().layer==='plan'&&(kind==='terrain'||kind==='tree'))focus(added)
   if(added&&kind!=='splatCamera'&&U().layer==='geo'){
     const obj=find(added),b=G.cloudBounds(obj),r=b.getSize(new T.Vector3()).length(),dist=b.getCenter(new T.Vector3()).distanceTo(G.v3(location(api.nowCam())))
     if(dist<r*1.5)focus(added)
   }
   return added
 }
 function pickModels(accept,multiple){
   if(api.pickFiles)return api.pickFiles(accept,multiple)
   return new Promise(resolve=>{
     const el=document.createElement('input')
     el.type='file';el.accept=accept;el.multiple=multiple
     el.onchange=()=>resolve(Array.from(el.files))
     el.oncancel=()=>resolve([])
     el.click()
   })
 }
 async function replaceFile(){
   const target=current(),scene=S(),valid=api.importTarget?.()||(()=>scene===S())
   if(!target||target.kind!=='import'||!editable(target))fail('请选择未锁定的导入模型')
   const [file]=await pickModels('.glb,.gltf,.obj,.fbx',false)
   if(!file)return
   const batch=G.meshBatch()
   try{
     const [data]=await readModelFile(file,[0,0,0],batch.register)
     if(!valid()||target!==node(target.id)||!editable(target))fail('场景已变化，原件保留')
     if(data.kind!=='import'||!data.asset)fail('请选择可读的网格文件')
     batch.append()
     run('替换模型网格',ns=>{const q=G.indexOf(ns,target.id);q.asset=data.asset;q.fileName=file.name;return q.id},{activate:false})
   }finally{batch.discard()}
 }
 async function importMesh(){
   const scope=S(),valid=api.importTarget?.()||(()=>scope===S())
   const list=await pickModels('.glb,.gltf,.obj,.fbx,.svg,.dxf,.chisel',true)
   if(!list.length)return
   if(!valid())return toast('场景已切换，未导入模型')
   const point=controls.position().toArray(),batch=G.meshBatch()
   let groups
   try{
     const results=await Promise.allSettled(list.map((f,i)=>readModelFile(f,point.map((v,j)=>v+(j===0?i*2:0)),batch.register)))
     if(!valid())return toast('场景已切换，未导入模型')
     const failure=results.find(r=>r.status==='rejected')
     if(failure)throw failure.reason
     groups=results.map(r=>r.value)
     batch.append()
   }finally{batch.discard()}
   if(api.dlg.open)api.closeDialog()
   run('导入模型',ns=>{for(let g of groups)ns.push(...g);return groups.filter(g=>g.length).map(g=>g[0].id)},{redraw:false})
   let camCount=0,pathCount=0,extra=0
   for(const g of groups){
     if(g.kits?.length)(scope.modelKit??=[]).push(...g.kits)
     for(const c of g.cameras||[]){const added=api.studio.addPose(c.pose,scope,c.name);Object.assign(added,c);camCount++}
     for(const p of g.paths||[]){p.id=scope.seq++;scope.paths.push(p);if(!scope.pid)scope.pid=p.id;pathCount++}
     extra+=(g.warnings||[]).length
   }
   api.refreshScene()
   if(groups[0]?.[0])focus(groups[0][0].id)
   if(list.some(f=>f.name.toLowerCase().endsWith('.chisel')))toast('已合并布景 · '+camCount+' 个机位 · '+pathCount+' 条运镜'+(extra?' · 有 '+extra+' 组未迁移数据':' · 不含生成历史'))
 }
 let catalogRows=[]
 function kit(){
   const currentProject=api.project||{id:'workspace',name:'当前工程',scenes:api.scenes}
   const projects=[currentProject,...Array.from(api.projects?.values?.()||[]).filter(p=>p.id!==currentProject.id)]
   catalogRows=[]
   const sections=[]
   for(const project of projects){
    for(const source of Object.values(project.scenes)){
      const declared=(source.modelKit||[]).map(item=>({item,imported:false}))
      const imports=(source.models||[]).filter(n=>n.kind==='import'&&G.meshFor(n.asset)).map(n=>{
        const root=structuredClone(n)
        G.applyLocal(root,G.world(source.models,n));delete root.parentId
        delete root.scatter
        return {item:{id:n.id,name:n.name,nodes:[root],top:[root.id]},imported:true,origin:n}
      })
      const entries=[...declared,...imports]
      if(!entries.length)continue
      const context=project.name+' / '+source.name
      sections.push('<section class="mdKitGroup"><h3>'+h(context)+'</h3>'+
        entries.map(({item,imported,origin})=>{
          const index=catalogRows.push({item,origin,source,project,imported,sceneID:source.id,projectID:project.id,fingerprint:JSON.stringify(origin||item)})-1
          return '<div class="mdKitRow" data-md-kit="'+index+'">'+icon(imported?'box':'boxes',16)+
           '<div class="mdKitName"><b class="trim">'+h(item.name)+'</b><small>'+(imported?'本地网格':item.nodes.filter(objectList).length+' 个可编辑物体')+'</small></div>'+gap+
           btn('md:useKit:'+index,'放置','','sub')+
           (source===S()&&!imported?ib('md:delKit:'+item.id,'x','移出构件库','',14):'')+'</div>'
        }).join('')+'</section>')
    }
   }
   const hint='<p class="note">从已打开工程取件。保留组内层级，在当前场景放置独立副本。</p>'
   const filter='<div class="mdSearch">'+icon('search',14)+'<input aria-label="搜索构件" data-input="md:kitFilter" placeholder="搜索构件、工程或场景"></div>'
   api.showDialog('mdKit','构件库',sections.length?hint+filter+sections.join('')+'<p id="mdKitNone" class="note" hidden>没有匹配的构件。</p>':
     '<p class="note">先选中物体或编组，使用「建模 → 存为构件」。已打开工程里的构件与导入网格都可以复用。</p>',
     btn('close','关闭')+(selected().length?btn('md:storeKit','存入所选物体…','','primary'):''),'mdDialog mdKitDialog')
 }
 function filterKit(query){
   const q=query.trim().toLowerCase()
   let count=0
   for(const section of api.all('.mdKitGroup')){
     const title=section.querySelector('h3').textContent.toLowerCase();let any=false
     for(const r of section.querySelectorAll('.mdKitRow')){
       const ok=!q||title.includes(q)||r.querySelector('.mdKitName').textContent.toLowerCase().includes(q)
       r.hidden=!ok;any||=ok;if(ok)count++
     }
     section.hidden=!any
   }
   if($('#mdKitNone'))$('#mdKitNone').hidden=count>0
 }
 function useKit(index){
   const record=catalogRows[+index]
   if(!record)fail('构件清单已变化，请重新打开')
   const {project,source,item,imported,sceneID,projectID,fingerprint}=record
   const active=api.projects?.get?.(projectID)||(!api.projects?project:null)
   const s=active?.scenes?.[sceneID]
   const latest=(imported?s?.models:s?.modelKit)?.find(k=>k.id===item.id)
   if(s!==source||!latest||JSON.stringify(latest)!==fingerprint)fail('来源已变化，请重新打开构件库')
   return placeKit(sceneID,item.id,item)
 }
 function makeKit(mode){
   const sel=guard()
   if(sel.some(childPart))fail('请选择完整物体或组')
   if(mode==='storeKit')api.showDialog('mdAddKit','存为构件',formInput('mdName','构件名',sel[0].name,'autofocus maxlength="80"'),api.ok('md:storeOK','存入'))
   else api.showDialog('mdCopy','复制所选物体',row('目标场景',api.sel('md:target','目标场景',Object.values(api.scenes).filter(s=>s!==S()).map(s=>[s.id,s.name]),''))+'<p class="note">保留世界位置和原名，在目标场景建立可编辑副本。</p>',api.ok('md:copyOK','复制'))
 }
 function packageSelection(){
   const items=selected(),top=items.map(n=>n.id),nodes=structuredClone(items.flatMap(n=>G.under(list(),n.id)))
   for(let n of nodes){
    if(top.includes(n.id)){G.applyLocal(n,G.world(list(),node(n.id)));delete n.parentId}
    if([n.sourceId,n.scatter?.curve,n.scatter?.surfaceId,n.tube?.section,n.tube?.sectionEnd,...(n.loft?.through||[])].some(id=>id&&!nodes.some(c=>c.id===id)))fail('请选择引用的来源或先解除关联')
   }
   return {nodes,top}
 }
 function crossScene(){
   const id=$('[data-input="md:target"]').value,dest=api.scenes[id]
   if(!dest||dest===S())fail('请选择另一个场景')
   const {nodes,top}=packageSelection()
   const cp=G.duplicates(nodes,top,[0,0,0],true)
   const draft=[...(dest.models||[]),...cp.copies],next=modelCache.build(dest,draft)
   const previous=hasMesh(dest)
   api.rememberScene('复制物体到场景',dest)
   dest.models=draft
   if(!previous&&hasMesh(dest)&&!dest.geoManual)dest.geo=true
   modelCache.install(dest,next);api.closeDialog();toast('已复制到「'+dest.name+'」')
 }
 function placeKit(sid,kid,explicit){
   const k=explicit||api.scenes[sid]?.modelKit?.find(k=>k.id===kid);if(!k)return
   const root=G.indexOf(k.nodes,k.top[0]),offset=controls.position().sub(G.v3(root.position)).toArray()
   const data=G.duplicates(k.nodes,k.top,offset,true)
   const parent=node(store().scope)
   if(parent&&G.locked(list(),parent))fail('目标组已锁定')
   const rootCopy=G.indexOf(data.copies,data.roots[0])
   if(rootCopy&&k.name&&data.roots.length===1)rootCopy.name=k.name
   run('放置构件',ns=>{
     if(parent?.kind==='group')for(const item of data.copies.filter(c=>data.roots.includes(c.id)))G.reparent(ns,item,G.indexOf(ns,parent.id))
     ns.push(...data.copies);return data.roots
   })
   api.closeDialog();toast('已放置「'+k.name+'」的独立副本')
 }
 function setSolo(){
   const ids=chosen(),s=S()
   if(!ids.length)return
   api.remember('单独显示物体');s.solo=null
   if(s.modelSolo?.length===ids.length&&ids.every(i=>s.modelSolo.includes(i)))s.modelSolo=[]
   else s.modelSolo=ids.slice()
   api.refreshScene()
 }
 function updatePoint(op){
   const n=current(),ns=list(),host=n?.kind==='curvePoint'?node(n.parentId):n
   if(!host)return
   const pts=G.points(ns,host),i=pts.indexOf(n)
   if(op==='all')return select(pts.map(p=>p.id))
   if(op==='previous'||op==='next')return select([pts[(i+(op==='previous'?-1:1)+pts.length)%pts.length].id])
   guard()
   run('编辑轮廓',draft=>{
     const dn=G.indexOf(draft,n.id),a=G.indexOf(draft,host.id)
     if(op==='before'||op==='after'){
       const j=op==='before'?i-1:i,first=pts[j]
       const position=G.insertionPosition(pts,j+1,host.closed)
       let id=G.changeBuild(draft,a,{action:'addCurvePoint',curveID:a.id,afterID:first?.id||pts.at(-1).id,position:position.toArray()})
       if(j<0){const ix=draft.findIndex(p=>p.id===id),added=draft.splice(ix,1)[0];draft.splice(draft.findIndex(p=>p.id===pts[0].id),0,added)}
       return id
     }
     const change=op==='reset'?{radius:0,tension:0}:op==='grid'?{position:dn.position.map(v=>Math.round(v/controls.step())*controls.step())}:op==='ground'?{position:[dn.position[0],0,dn.position[2]]}:{corner:op==='corner'?'both':'smooth'}
     G.changeBuild(draft,dn,{action:'setCurvePoint',...change})
   })
 }
 let replay=null
 function preview(){
   if(replay){stopPreview();return}
   const top=G.children(list(),null).map(n=>find(n.id)).filter(o=>o?.visible)
   if(!top.length)return toast('没有可回看的物体')
   const scene=S(),start=performance.now()
   replay={scene,top}
   const show=t=>{
    if(replay?.top!==top||S()!==scene)return stopPreview()
    const count=Math.floor((t-start)/550)+1
    top.forEach((o,i)=>o.visible=i<count)
    api.redraw()
    if(count>=top.length)return stopPreview()
    replay.frame=requestAnimationFrame(show)
   }
   replay.frame=requestAnimationFrame(show)
   toast('按搭建顺序回看　·　Esc 结束')
 }
 function stopPreview(){
   if(!replay)return
   replay.top.forEach(o=>o.visible=true);cancelAnimationFrame(replay.frame);replay=null;api.redraw()
 }
 function action(code,b,e={}){
  return safe(()=>{
   const [,a,v,z]=code.split(':'),d=store(),n=current(),s=S(),t=tools()
   if(b?.closest?.('#pop')){
     const r=b.getBoundingClientRect()
     b={x:r.left,y:r.top}
   }
   if(a==='add')return addMenu(b)
   if(a==='snap')return snapMenu(b)
   if(a==='catalog')return catalog(v||'tree',b)
   if(a==='camMenu')return cameraMenu(b)
   if(a==='treeMenu')return treeMenu(b)
   if(a==='menu')return objectMenu(v,b)
   if(a==='modeling')return modelingMenu(v,b)
   if(a==='toggle'){t[v]=!t[v];refreshSnap();return}
   api.hidePop()
   if(inspect.handle(a,v,z,e))return
   switch(a){
   case 'inspectorGroup':{
    U().right='props';U().rHide=false
    if(api.small?.matches)U().lHide=true
    api.render()
    const target=api.all('#rightBody [data-fold]').find(x=>x.dataset.fold===v)
    if(target){target.open=true;target.scrollIntoView({block:'nearest'})}
    return
   }
   case 'flip':return api.popup('mdFlip',b,['X','Y','Z'].map((x,i)=>mopt('flipAxis:'+i,'沿 '+x+' 轴翻转','flip-horizontal-2')).join(''),'mdPop')
   case 'flipAxis':{
    const roots=guard()
    return run('沿轴翻转',ns=>{for(const root of roots)G.indexOf(ns,root.id).scale[+v]*=-1},{activate:false})
   }
   case 'addPoint':return controls.addPoint(n)
   case 'allPoints':d.fold.delete(n.id);return select(G.points(list(),n).map(p=>p.id))
   case 'example':return loadExample()
   case 'root':return markGround(v)
   case 'rootEye':
    if(v.startsWith('batch-')){
      const id=refGroups()[+v.slice(6)]?.id
      if(!id)return
      api.remember('参考组显隐');s.closed=s.closed.includes(id)?s.closed.filter(x=>x!==id):s.closed.concat(id);return refresh(true)
    }
    return groundToggle(v)
   case 'refFold':d.refsOpen=!d.refsOpen;return api.leftHTML()
   case 'refEye':return api.studio.visibility([api.cam(v)])
   case 'soloRef':api.remember('单独显示照片');s.modelSolo=[];s.solo=s.solo===v?null:v;return refresh(true)
   case 'batchFold':{
    const id=refGroups()[+v]?.id;if(d.refBatches.has(id))d.refBatches.delete(id);else d.refBatches.add(id);return api.leftHTML()
   }
   case 'ref': if(e.detail>1||e.recall)api.recall(v);else api.studio.select(v,e);return api.leftHTML()
   case 'select':clickRow(v,e);if(e.detail>1||e.recall)scope('enter');return
   case 'fold':if(d.fold.has(v))d.fold.delete(v);else d.fold.add(v);return api.leftHTML()
   case 'foldAll':d.fold=new Set(list().map(n=>n.id));d.refsOpen=false;return api.leftHTML()
   case 'unfoldAll':d.fold.clear();d.refsOpen=true;d.refBatches.clear();return api.leftHTML()
   case 'selectAll':if(n?.kind==='curvePoint')return updatePoint('all');return select(G.children(list(),d.scope).map(n=>n.id))
   case 'invert':return select(visible().rows.map(r=>r.n.id).filter(id=>!chosen().includes(id)))
   case 'scope':return scope(v)
   case 'search':U().left='objects';U().lHide=false;api.render();$('#mdFilter')?.focus();return
   case 'previous':return filtered(d.query,-1)
   case 'next':return filtered(d.query,1)
   case 'clear':return filtered('')
   case 'newGroup':return create('group')
   case 'groupOK':{
     const name=$('#mdName').value.trim();if(!name)fail('请填写分组名称')
     const g=G.canon('group',name)
     if(node(d.scope)?.kind==='group')g.parentId=d.scope
     api.closeDialog();return run('新建空组',ns=>{ns.push(g);return g.id},{activate:false})
   }
   case 'camera':case 'placeCamera':return controls.arm('camera')
   case 'fromView':return api.addCam()
   case 'auto':return api.doAction('st:auto')
   case 'make':
    if(v==='window'||v==='door'){
      guard()
      if(!n||n.kind!=='wall'||n.capOnly)fail('请先选择墙体或房间')
      return controls.opening(n,v==='door')
    }
    return controls.arm(v,z==null?null:+z,fallAt)
   case 'freeRoom':if(controls.armed){controls.armed.freeform=!controls.armed.freeform;controls.armed.points=[];controls.armed.build=null;api.redraw()}return
   case 'branch':guard();return controls.branch(n)
   case 'finish':return controls.finish()
   case 'cancel':return controls.cancel()
   case 'backPoint':controls.armed?.points.pop();api.redraw();return
   case 'join':return join()
   case 'ungroup':if(api.dialogKind)api.closeDialog();return ungroup()
   case 'duplicate':return duplicate()
   case 'instance':return duplicate(true)
   case 'linkSame':return linkSame()
   case 'recenter':return recenter()
   case 'loft':return loft(false)
   case 'stopLoft':return loft(true)
   case 'detach':return detach()
   case 'copy':return copy()
   case 'cut':return copy(true)
   case 'paste':return paste()
   case 'pasteLink':return paste(true)
   case 'copyProps':return copyAttrs()
   case 'pasteProps':return pasteAttrs()
   case 'remove':return remove(chosen().includes(v)?chosen():[v])
   case 'rename':return rename(v)
   case 'saveName':{
     const text=$('#mdName').value.trim();if(!text)return toast('请输入名称')
     api.closeDialog();return run('物体改名',ns=>{G.indexOf(ns,v).name=text},{activate:false})
   }
   case 'eye':return visibility(v)
   case 'lock':return visibility(v,true)
   case 'focus':return focus(v)
   case 'solo':return setSolo()
   case 'soloEnd':api.remember('退出独显');s.solo=null;s.modelSolo=[];return refresh(true)
   case 'mode':t.mode=v;api.redraw();return
   case 'space':t.space=t.space==='local'?'world':'local';api.redraw();return toast(t.space==='world'?'全局坐标':'局部坐标')
   case 'anchor':t.anchor=({origin:'center',center:'bottom',bottom:'origin'})[t.anchor];api.redraw();return toast(({origin:'原点',center:'中心',bottom:'底部中心'})[t.anchor])
   case 'props':U().right='props';U().rHide=false;if(api.phone?.matches)U().lHide=true;api.render();return
   case 'clearSel':return select([])
   case 'point':return updatePoint(v)
   case 'editPoints':d.fold.delete(n.id);select([G.points(list(),n)[0].id]);return
   case 'resetShape':guard();return run('重置形状',ns=>{G.changeShape(ns,G.indexOf(ns,n.id),{action:'resetShapeParameters'});G.indexOf(ns,n.id).presetIndex=null})
   case 'resetTransform':guard();return run('重置变换',ns=>{for(const it of selected()){const o=G.indexOf(ns,it.id);o.scale=[1,1,1];o.rotation=[0,0,0];if(o.kind!=='curvePoint')o.position=[0,0,0]}})
   case 'kit':return kit()
   case 'loadKit':return placeKit(v,z)
   case 'useKit':return useKit(v)
   case 'delKit':api.remember('移出构件库');s.modelKit=s.modelKit.filter(k=>k.id!==v);return kit()
   case 'storeKit':case 'copyScene':return makeKit(a)
   case 'storeOK':{
     const name=$('#mdName').value.trim();if(!name)fail('请填写构件名')
     const payload=packageSelection()
     api.remember('存为构件');(s.modelKit??=[]).push({...payload,id:G.ids(),name});api.closeDialog();toast('已存入构件库');return
   }
   case 'copyOK':return crossScene()
   case 'import':return importMesh()
   case 'replaceFile':return replaceFile()
   case 'drawing':{
     const all=drawingCurves(s).length,picked=drawingCurves(s,chosen()).length
     if(!all)return toast('没有可导出的可见曲线')
     const scopes=[['all','全部可见曲线 · '+all]]
     if(picked&&picked!==all)scopes.unshift(['chosen','已选曲线 · '+picked])
     return api.showDialog('mdDrawing','导出曲线',
       row('范围',sel('md:form:scope','范围',scopes,scopes[0][0]))+
       row('格式',sel('md:form:ext','格式',[['svg','SVG · 平面'],['dxf','DXF · 三维']],'svg'))+
       '<p class="note">导出曲线中心线。SVG 投影到 XZ 平面，DXF 保留三维坐标，单位为米。</p>',api.ok('md:saveDrawing','导出'),'mdDialog')
   }
   case 'saveDrawing':{
     const ext=$('[data-input="md:form:ext"]').value,picked=$('[data-input="md:form:scope"]').value==='chosen'
     const file=exportCurves(s,ext,picked?chosen():null)
     api.saveAs(new Blob([file.text],{type:file.type}),s.name+'_曲线',ext)
     api.closeDialog()
     return
   }
   case 'exportChisel':return writeChisel(s).then(data=>api.saveAs(new Blob([data],{type:'application/zip'}),s.name+'_布景','chisel'))
   case 'export':return api.saveAs(new Blob([exportModel()],{type:'model/gltf-binary'}),s.name+'_白模','glb')
   case 'replay':return preview()
   }
  })
 }
 function refreshSnap(){
   if(api.menu!=='mdSnap')return
   const b=$('[data-a="md:snap"]')
   if(!b)return
   api.hidePop();snapMenu(b)
 }
 function inputEvent(el,e){
   const [,a,k,i]=(el.dataset.input||el.dataset.range).split(':')
   try{
    if(a==='pref'){
      let t=tools()
      if(el.type==='number'&&!el.checkValidity())return
      const v=Number.isFinite(+el.value)&&el.value!==''?+el.value:el.value
      if(k==='step'&&!(v>0))return
      t[k]=v
      if(k==='rung'){el.nextElementSibling.textContent=short(controls.step(),4)+' m'}
      else if(e.type==='change')refreshSnap()
      api.redraw();return
    }
    if(a==='kitFilter')return filterKit(el.value)
    if(a==='filter'&&e.type==='input')return filtered(el.value)
    if(a==='filter')return

    inspect.inputEvent(el,e,a,k,i)

   }catch(err){inspect.properties.abort();toast(err.message);api.rightHTML()}
 }

 function context(e){
  if(inspect.properties.context(e))return true
  if(e.target.closest('#mapWrap,[data-a="toggleMap"]'))return false
  const b={x:e.clientX,y:e.clientY},r=e.target.closest('[data-md-row]'),pt=e.target.closest('[data-md-pt]'),rf=e.target.closest('[data-md-reference]')
  if(pt){select([pt.dataset.mdPt]);pointMenu(node(pt.dataset.mdPt),b);return true}
  if(e.target.closest('[data-md-pan]')){objectMenu(e.target.closest('[data-md-pan]').dataset.mdPan,b);return true}
  if(r?.dataset.mdRow){objectMenu(r.dataset.mdRow,b);return true}
  if(rf){
    const c=api.cam(rf.dataset.mdReference);if(!c)return false
    api.studio.select(c.id)
    api.popup('mdRef',b,mopt('soloRef:'+c.id,S().solo===c.id?'退出 Solo':'单独显示','circle-dot')+mopt('refEye:'+c.id,api.allowed(c)?'停用':'启用','eye')+mopt('props','属性','sliders-horizontal'),'mdPop')
    return true
  }
  if(panel()&&e.target.closest('#leftBody')){
    if(e.target.closest('.mdRoot'))return false
    treeMenu(b,true);return true
  }
  if(!e.target.closest('#view')||S().movie||e.target.closest('.pin,button')||controls.armed)return false
  if(!edits()&&!['geo','plan'].includes(U().layer))return false
  const rect=$('#view').getBoundingClientRect(),x=e.clientX-rect.left,y=e.clientY-rect.top
  const hit=visibleStage()&&api.pickObject(x,y)
  if(hit&&node(hit.id))objectMenu(hit.id,b,'view')
  else addMenu(b,{x,y})
  return true
 }
 function keyboard(e){
  if(e.target.closest('#mapWrap,[data-a="toggleMap"]'))return false
  if(api.dialogKind||e.isComposing||e.target.matches('input,select,textarea,[contenteditable]'))return false
  if(controls.keyboard(e))return true
  if(e.code==='Escape'&&replay){stopPreview();return true}
  if(!edits())return false
  const mod=e.metaKey||e.ctrlKey,shift=e.shiftKey,v=e.code
  let d=store(),n=current()
  const tree=$('#mdTree')?.matches(':hover')||e.target.closest('#mdTree')
  if(mod&&v==='KeyF')return action('md:search'),true
  if(e.repeat&&!v.startsWith('Arrow'))return false
  const cmd=op=>{action('md:'+op);return true}
  if(v==='Escape'){
    if(d.scope)return cmd('scope:exit')
    if(n)return cmd('clearSel')
    if(S().modelSolo?.length)return cmd('soloEnd')
  }
  if(tree&&['ArrowLeft','ArrowRight','ArrowUp','ArrowDown'].includes(v)){
    const ids=visible().rows.map(r=>r.n.id)
    if(!ids.length)return false
    const ix=ids.indexOf(d.cursor||n?.id),id=ids[Math.max(0,ix)],q=node(id),children=G.children(list(),id)
    if(e.altKey){
      const hits=ids.filter((id,i)=>chosen().includes(id)&&!chosen().includes(ids[i-1]))
      const order=v==='ArrowUp'?[...hits].reverse():hits
      d.cursor=order.find(k=>v==='ArrowUp'?ids.indexOf(k)<ix:ids.indexOf(k)>ix)||order[0]||id
    }else if(v==='ArrowRight'){
     if(d.fold.has(id))d.fold.delete(id);else d.cursor=children[0]?.id||id
    }else if(v==='ArrowLeft'){
     if(children.length&&!d.fold.has(id))d.fold.add(id);else d.cursor=q.parentId||id
    }else d.cursor=ids[Math.min(ids.length-1,Math.max(0,ix+(v==='ArrowUp'?-1:1)))]
    api.leftHTML();reveal(d.cursor||id);return true
  }
  const hover=tree?d.pointer:controls.hover
  if(v==='Enter'&&tree&&!mod&&!shift&&d.cursor){
    if(d.cursor===n?.id)return cmd('rename:'+n.id)
    select([d.cursor]);return true
  }
  if(v==='Enter'&&!e.target.matches('button')&&(n||d.scope))return cmd('scope:'+(mod?shift?'top':'leaf':shift?'exit':'enter'))
  if(mod){
   if(v==='KeyP')return cmd(shift?'fromView':'placeCamera')
   if(v==='KeyA')return cmd('selectAll')
   if(v==='KeyV'&&propertyClip&&shift)return cmd('pasteProps')
   if(v==='KeyV'&&clip){safe(()=>paste(e.altKey));return true}
   if(!n)return false
   if(v==='KeyG')return cmd(shift?'ungroup':'join')
   if(v==='KeyC')return cmd(shift?'copyProps':'copy')
   if(v==='KeyX')return cmd('cut')
   if(v==='KeyD')return cmd(shift?'instance':'duplicate')
   return false
  }
  if(v==='KeyT')return cmd(shift?'anchor':'space')
  if(v==='KeyG'){
   const t=tools()
   if(shift)t.surface=({off:'surface',surface:'ground',ground:'off'})[t.surface]
   else t.snap=!t.snap
   toast(shift?'表面吸附 · '+({off:'关',surface:'表面',ground:'地面'})[t.surface]:'网格吸附 · '+(t.snap?'开':'关'))
   api.redraw();return true
  }
  if(v==='KeyF'&&!tree&&!n&&hover){focus(hover);return true}
  if(v==='KeyF'&&tree&&n){reveal(n.id);return true}
  if(['KeyL','KeyH'].includes(v)&&(hover||n))return cmd((v==='KeyH'?'eye:':'lock:')+(hover||n.id))
  if(!n)return false
  if(v==='F2'&&chosen().length===1)return cmd('rename:'+n.id)
  if(['Delete','Backspace'].includes(v)){safe(()=>remove(chosen(),false));return true}
  return false
 }
 function moveNode(source,target,zone){
   const ns=list(),roots=guard(G.roots(ns,chosen().includes(source)?chosen():[source]))
   if(roots.some(childPart))return toast('控制点与开口保留在宿主下')
   if(target&&roots.some(a=>G.under(ns,a.id).some(n=>n.id===target)))return false
   let to=node(target)
   if(zone?.startsWith('indent:')){
      const level=Number(zone.split(':')[1])
      const route=[...G.chain(ns,to)].reverse().concat(to)
      to=route[Math.max(0,Math.min(route.length-1,level))]
      zone='after'
   }
   if(to&&roots.some(n=>n.id===to.id))return false
   const parent=zone==='child'?to:node(to?.parentId)
   if(parent&&roots.some(n=>G.under(ns,n.id).includes(parent)))return false
   if(parent&&(!editable(parent)||parent.kind!=='group'))fail('请拖到其他可编辑组')
   run('移动物体层级',draft=>{
    const moving=roots.map(n=>G.indexOf(draft,n.id))
    for(let a of moving)G.reparent(draft,a,G.indexOf(draft,parent?.id))
    for(let a of moving)draft.splice(draft.indexOf(a),1)
    if(to&&zone!=='child')draft.splice(draft.findIndex(a=>a.id===to.id)+(zone==='after'?1:0),0,...moving)
    else draft.push(...moving)
    if(parent)store().fold.delete(parent.id)
    return moving.map(n=>n.id)
   },{activate:false})
 }
 const ops={S,U,guard,node,selected,current,chosen,editable,group,cache:modelCache,tools,store,vis,visibleStage,edits,panel,select,clickRow,refGroups,run,safe,create,join,find,list}
 const controls=createModelTools(api,ops),inspect=createModelInspector(api,ops)
 function update(){
   if(stateScene!==S()){inspect.properties.cancel();stateScene=S();controls.cancel();stopPreview()}
   controls.update()
 }
 function init(){
  controls.init();inspect.init()
  document.addEventListener('keydown',e=>{
    if(e.target.id!=='mdFilter'||e.isComposing)return
    const op=({Enter:e.shiftKey?-1:1,ArrowDown:1,ArrowUp:-1,Escape:0})[e.key]
    if(op==null)return
    e.preventDefault();e.stopPropagation()
    if(op)filtered(e.target.value,op);else{filtered('');$('#mdFilter')?.blur()}
  },true)
  document.addEventListener('click',e=>{if(e.target.closest('#mdTree .mdRootDrop')&&!e.target.closest('button'))select([])})
  document.addEventListener('pointerover',e=>{if(e.target.closest('#mdTree'))store().pointer=e.target.closest('[data-md-row]')?.dataset.mdRow||''})
  let moving=null
  const resetDrop=()=>api.all('#mdTree [data-md-drop]').forEach(el=>delete el.dataset.mdDrop)
  document.addEventListener('dragstart',e=>{
    const row=e.target.closest('[data-md-row]')
    if(!row?.dataset.mdRow)return
    moving={id:row.dataset.mdRow,s:S()}
    e.dataTransfer.setData('application/x-fs-model',moving.id);e.dataTransfer.effectAllowed='move'
  })
  document.addEventListener('dragover',e=>{
    const r=e.target.closest('[data-md-row]');if(!r||!moving||moving.s!==S())return
    e.preventDefault();e.dataTransfer.dropEffect='move'
    const b=r.getBoundingClientRect(),y=(e.clientY-b.top)/b.height,tar=node(r.dataset.mdRow)
    const depth=tar?G.chain(list(),tar).length:0
    const next=r.nextElementSibling?.dataset.mdRow
    const final=depth>0&&(!node(next)||G.chain(list(),node(next)).length<depth)
    const open=tar?.kind==='group'&&G.children(list(),tar.id).length&&!store().fold.has(tar.id)
    let zone=tar?.kind==='group'&&y>.25&&(y<.75||open)?'child':y<.5?'before':'after'
    if(tar&&objectList(tar)&&final&&y>.5&&e.clientX-b.left<depth*12+4)zone='indent:'+Math.max(0,Math.floor((e.clientX-b.left-4)/12))
    resetDrop();r.dataset.mdDrop=zone
    if(zone.startsWith('indent:'))r.style.setProperty('--mdDropLevel',zone.split(':')[1])
  })
  document.addEventListener('drop',e=>{
    const r=e.target.closest('[data-md-row]');if(!r||!moving||moving.s!==S())return
    e.preventDefault();safe(()=>moveNode(moving.id,r.dataset.mdRow,r.dataset.mdDrop));moving=null;resetDrop()
  })
  document.addEventListener('dragend',()=>{if(!moving)return;moving=null;resetDrop()})
 }
 function serialize(s=S(),options){return serializeMeshes(s,G.assetData,options)}
 function restore(items=[],register){if(Array.isArray(items))for(const item of items)G.restoreAsset(item,register)}
 function exportModel(s=S()){return modelGLB(group(s))}
 function resetTransient(){inspect.properties.cancel();controls.cancel();stopPreview();fallAt=null;catalogRows=[]}
 return {init,prepareTerrain,resetTransient,action,update,context,keyboard,input:inputEvent,pointer:e=>{
   if(inspect.properties.sampling()&&e.button===0){
     const rect=$('#view').getBoundingClientRect(),hit=api.pickObject(e.clientX-rect.left,e.clientY-rect.top)
     if(hit?.id)safe(()=>inspect.properties.sample(hit.id))
     e.preventDefault();return true
   }
   return controls.pointer(e)
  },group,find,left,inspector:inspect.html,referenceInspector:inspect.referenceInspector,referenceCams:inspect.refCams,
  get scopeId(){return store().scope},selectInScope,hasMesh,exportModel,serialize,restore,focus,addMenu,snapMenu,create,loadExample,select,moveNode,guard,run,controls,inspect}
}
