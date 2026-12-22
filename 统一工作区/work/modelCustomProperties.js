// The native panel has several interactive controls that aren't generic fields.
// Keep their transient selections and pointer state separate from model history.
import * as G from './modelGeometry.js'
import * as N from './modelNative.js'

const clamp=(v,a=0,b=1)=>Math.min(b,Math.max(a,v))
const prefix='md:custom:'
const copy=structuredClone
const sorted=rows=>rows.slice().sort((a,b)=>a.x-b.x)
const circuitNames={union:'并集',subtract:'减去',intersect:'交集'}
function appendCircuits(ns,base,paths,name){
 if(typeof paths==='string'){
  if(paths.includes('hole'))throw Error('结果包含孔洞，单条闭合曲线无法表示。')
  if(paths.includes('nothing'))throw Error('所选轮廓运算后为空。')
  if(paths.includes('folds'))throw Error('偏移后轮廓自交，请减小偏移距离。')
  if(paths.includes('vertices'))throw Error('两条曲线的顶点总数超过原版运算范围。')
  throw Error('请检查两条轮廓是否闭合并围成有效面积。')
 }
 const ids=[]
 for(const [i,rows] of paths.entries()){
  const label=name+(paths.length>1?' '+(i+1):'')
  const next={...G.canon('curve',G.names(ns,label),[...base.position]),parentId:base.parentId,
   closed:true,rotation:[...base.rotation],scale:[...base.scale]}
  ids.push(next.id)
  ns.push(next)
  for(const [j,p] of rows.entries()){
   const point=N.point(next,p.position,j+1,p.corner)
   point.tension=p.tension
   if(p.radius>0)point.radius=p.radius
   if(p.chamfer)point.chamfer=true
   ns.push(point)
  }
 }
 return ids
}
function writeStops(n,fn){
 const stops=N.radiusStops(n.tube)
 n.tube=N.withRadiusStops(n.tube,fn(stops,n.tube))
}
function profilePoints(n,roof){
 return sorted(roof?N.roofProfile(n.cap):n.tube.width?.length?n.tube.width:[{x:0,y:1},{x:1,y:1}])
}
function curveMark(points,roof,active=-1){
 const top=10,w=236,h=roof?76:148
 const xy=(x,y)=>(top+w*x).toFixed(2)+','+(top+h*(1-y)).toFixed(2)
 const samples=N.profileSamples(points,128,{straightEnds:true})
 let grid=''
 for(const i of [.25,.5,.75])grid+='M'+xy(0,i)+'L'+xy(1,i)+'M'+xy(i,0)+'L'+xy(i,1)
 const diag='M'+xy(0,0)+'L'+xy(1,1)+(roof?'M'+xy(0,1)+'L'+xy(1,0):'')
 const main=Array.from(samples,(y,i)=>xy(i/(samples.length-1),y)).join(' ')
 return '<path class="mcGrid" d="'+grid+'"/><path class="mcGuide" d="'+diag+'"/>'+
  '<polyline points="'+main+'"/>'+points.map(({x,y},i)=>
   '<circle data-stop="'+i+'" class="'+(i===active?'picked':'')+'" cx="'+(top+x*w)+'" cy="'+(top+(1-y)*h)+'" r="3.7"/>').join('')
}
function closestPoint(rows,point,r){
 let best=-1,dist=10
 rows.forEach((p,i)=>{
  const d=Math.hypot((p.x-point.x)*r.w,(p.y-point.y)*r.h)
  if(d<dist){dist=d;best=i}
 })
 return best
}
export function createCustomProperties(api,ops,ui){
 const {btn,ib,input,icon,short,h}=api
 const {current,selected,run,list,guard,S,node,chosen}=ops
 let source=null,offset=.1,selection=new Set(),gesture=null,scrub=null
 function sync(n=current()){
  if(source?.id!==n?.id||source?.scene!==S()){
   source={id:n?.id,scene:S()};offset=.1;selection.clear()
  }
  if(n?.tube)for(const k of selection)if(k>=N.radiusStops(n.tube).length)selection.delete(k)
 }
 const rows=(name,contents)=>'<div class="mcLine '+name+'">'+contents+'</div>'
 const numeric=(k,v,label,prefixText,min,max,step,disabled=false)=>
  '<label class="mcNumber" '+ui.help(label)+'><span>'+prefixText+'</span>'+
   input(prefix+k,short(v,5),label,'type="number" step="any" min="'+min+'" max="'+max+'" data-delta="'+step+'" '+(disabled?'disabled':''))+'</label>'
 function radiusRows(n){
  const stops=N.radiusStops(n.tube)
  return stops.map(({radius,t},i)=>{
   const title='半径 '+(i+1),position='半径 '+(i+1)+' 在曲线上的位置'
   return '<div class="mcStop" data-mc-index="'+i+'" aria-selected="'+selection.has(i)+'">'+
    btn(prefix+'select:'+i,String(i+1),'选择半径控制点 '+(i+1),'mcSelect','aria-pressed="'+selection.has(i)+'"')+
    numeric('radius:'+i,radius,title,'m',N.minTubeRadius,N.maxTubeRadius,.005)+
    '<div class="mcPosition" '+ui.help(position)+'><span>曲线 %<output>'+short(t,2)+'</output></span>'+
    '<input type="range" aria-label="'+position+'" data-input="'+prefix+'position:'+i+
    '" value="'+t+'" min="0" max="1" step=".01" style="--pct:'+t*100+'%"></div>'+
    ib(prefix+'drop:'+i,'x','删除 '+title,'',12)+'</div>'
  }).join('')
 }
 function chart(n,roof){
  const label=roof?'屋顶剖面曲线':'半径宽度曲线'
  const svg='<svg class="mcGraph'+(roof?' mcSlope':'')+'" aria-label="'+label+'" tabindex="0" data-profile="'+(roof?'roof':'tube')+
    '" viewBox="0 0 256 '+(roof?96:168)+'" preserveAspectRatio="none" '+ui.help('单击空白处添加点，拖动调整，双击删除内部点')+'>'+
    curveMark(profilePoints(n,roof),roof)+'</svg>'
  return '<div class="mcGraphHead"><span>'+label+'</span>'+ib('md:'+(roof?'roofCurve':'curveWidth'),'maximize-2','展开'+label,'',12)+'</div>'+svg
 }
 function html(f){
  const n=current();sync(n)
  if(!n)return ''
  switch(f.id){
   case 'pointActions':{
    const canAdd=N.allowAddPoint(n,G.points(list(),n).length)
    return rows('mcActions',(canAdd?ui.act('addPoint','添加点','plus'):'')+ui.act('editPoints','编辑控制点','diamond')+ui.act('allPoints','全选点',''))
   }
   case 'windowHole':{
    const on=n.hole===false,wall=node(n.parentId)
    return rows('mcInset','<span>内嵌</span>'+numeric('depth',n.depth??.1,'内嵌深度','m',.01,wall.thickness,.01,!on)+
      btn(prefix+'inset','<i class="switch"></i>','','toggle','role="switch" aria-label="内嵌" aria-checked="'+on+'"'))
   }
   case 'radiusControlRows':return radiusRows(n)
   case 'addRadiusControl':return btn(prefix+'addRadius',icon('plus',13)+'添加半径','','sub mcAdd')
   case 'tubeWidthCurve':return chart(n,false)
   case 'room-cap-slope-curve':return chart(n,true)
   case 'circuitOffset':return rows('mcOffset',numeric('offset',offset,'偏移距离','偏移',-1e6,1e6,.01)+
    btn(prefix+'copyOffset',offset<0?'向内复制':'偏移副本','','sub',!offset?'disabled':''))
   case 'curveSetOps':{
    const curves=selected(),same=curves.every(o=>o.closed===n.closed)
    const canCombine=curves.length===2&&same&&n.closed
    return btn('md:loft','穿过所选曲线放样',same?'':'所选曲线应当全部闭合或全部开放','sub wide',same?'':'disabled')+
      (canCombine?rows('mcActions',Object.entries(circuitNames).map(([op,title])=>btn(prefix+'combine:'+op,title,'','sub')).join('')):'')
   }
  }
  return ''
 }
 function imports(){
  const nodes=selected()
  if(!nodes.length||!nodes.every(n=>n.kind==='import'))return ''
  const values=nodes.map(n=>n.unitScale||1)
  const value=values.every(v=>v===values[0])?Number(values[0].toPrecision(3))+'x':'混合'
  const files=nodes.map(n=>n.fileName)
  const name=files.every(x=>x===files[0])?files[0]:'混合'
  const step=(k,i,title,enabled)=>ib(prefix+'scale:'+k,i,title,'',14,enabled?'':'disabled')
  return ui.fold('导入',api.row('来源','<span class="trim">'+h(name)+'</span>')+
   rows('mcScale','<span>导入缩放</span>'+step('down','minus','缩小到十分之一',values.some(v=>v>1e-6))+
   '<span class="mono">'+value+'</span>'+step('up','plus','放大十倍',values.some(v=>v<1e6))),true,'import')
 }
 function writeOne(label,fn,el=null,live=false){
  const n=current()
  if(!n)return
  guard()
  const edit=ns=>{
   const draft=G.indexOf(ns,n.id)
   if(!draft)throw Error('当前物体已变化')
   fn(draft,ns)
  }
  if(live)ui.preview(el,label,edit)
  else ui.commit(el,label,edit)
 }
 function chooseStop(i,add){
  if(!add)selection.clear()
  if(add&&selection.has(i))selection.delete(i)
  else selection.add(i)
 }
 function action(code,arg,e){
  const n=current()
  if(!n)return false
  sync(n)
  if(code==='deleteStamp')writeOne('删除地形印章',q=>{
   if(!q.stamps?.[+arg])return
   q.stamps.splice(+arg,1)
   if(q.stamps.length===0)delete q.stamps
  })
  else if(code==='inset')writeOne('窗体内嵌',q=>{q.hole=q.hole===false})
  else if(code==='addRadius')writeOne('添加半径',q=>writeStops(q,(stops,tube)=>stops.concat({radius:tube.radius,t:.5})))
  else if(code==='drop'||code==='delete'){
   const targets=code==='drop'?new Set([+arg]):new Set(selection)
   if(!targets.size)return true
   selection.clear()
   writeOne('删除半径控制点',q=>writeStops(q,stops=>stops.filter((p,i)=>!targets.has(i))))
  }else if(code==='select'||code==='all'||code==='invert'){
   if(code==='select')chooseStop(+arg,e?.metaKey||e?.ctrlKey||e?.shiftKey)
   else selection=new Set(N.radiusStops(n.tube).map((p,i)=>i).filter(i=>code==='all'||!selection.has(i)))
   api.rightHTML()
  }else if(code==='copyOffset'){
   if(!offset||n.kind!=='curve'||!n.closed)return true
   guard()
   run('偏移复制',ns=>{
    const q=G.indexOf(ns,n.id),path=N.offsetCircuit(q,ns,offset)
    return appendCircuits(ns,q,typeof path==='string'?path:[path],q.name+' offset')
   },{activate:false})
  }else if(code==='combine'){
   const ids=guard().map(n=>n.id)
   if(ids.length!==2||!Object.hasOwn(circuitNames,arg))return true
   run('曲线'+circuitNames[arg],ns=>{
    const [p,q]=ids.map(id=>G.indexOf(ns,id))
    return appendCircuits(ns,p,N.combineCircuits(p,q,ns,arg),p.name+' '+arg)
   },{activate:false})
  }else if(code==='scale'){
   const ids=guard().filter(n=>n.kind==='import').map(n=>n.id)
   run('导入缩放',ns=>{
    let changed=false
    for(const id of ids){
     const q=G.indexOf(ns,id),old=q.unitScale||1
     q.unitScale=clamp(old*(arg==='down'?.1:10),1e-6,1e6)
     if(q.unitScale===old)continue
     q.scale=q.scale.map(v=>v*q.unitScale/old);changed=true
    }
    if(!changed)return false
   },{activate:false})
  }else return false
  return true
 }
 function edit(field,arg,el,live){
  if(!current()||el.matches(':disabled'))return true
  sync()
  if(!Number.isFinite(el.valueAsNumber)){
   if(!live){ui.cancel();api.rightHTML()}
   return true
  }
  const v=clamp(el.valueAsNumber,+el.min,+el.max)
  if(field==='offset'){
   offset=v
   const b=el.closest('.mcOffset').querySelector('button')
   b.disabled=v===0;b.textContent=v<0?'向内复制':'偏移副本'
   return true
  }
  if(field==='depth'){
   writeOne('调整内嵌深度',(n,ns)=>{
    if(n.hole===false)n.depth=N.clampInset(v,G.indexOf(ns,n.parentId))
   },el,live)
   return true
  }
  if(field!=='radius'&&field!=='position')return false
  if(field==='position'){
   el.style.setProperty('--pct',(v*100)+'%')
   el.closest('.mcPosition').querySelector('output').textContent=short(v,2)
  }
  writeOne(field==='position'?'移动半径控制点':'调整半径',(n,ns)=>{
   writeStops(n,stops=>stops.map((p,i)=>i!==+arg?p:field==='position'?{...p,t:v}:{...p,radius:v}))
  },el,live)
  return true
 }
 function context(e){
  const row=e.target.closest('[data-mc-index]')
  if(!row)return false
  e.preventDefault()
  const option=(k,title)=>btn(prefix+k,title,'','option full'+(k==='delete'?' danger':''))
  api.popup('mdRadiusMenu',{x:e.clientX,y:e.clientY},option('all','全选')+option('invert','反选')+
    (selection.size?'<hr>'+option('delete','删除'):''),'mdPop')
  return true
 }
 function moveProfile(e,final=false){
  if(!gesture||gesture.id!==e.pointerId)return
  const {el,rows,index,r,roof,added,origin}=gesture
  if(!el.isConnected||origin!==list()){abort();return}
  const p=local(e,r)
  if(!added&&e.type==='pointerup'&&!gesture.changed){
   gesture=null;return
  }
  const lo=index?rows[index-1].x+.001:0
  const hi=index<rows.length-1?rows[index+1].x-.001:1
  rows[index]={x:clamp(p.x,lo,Math.max(lo,hi)),y:p.y}
  gesture.changed=true
  el.innerHTML=curveMark(rows,roof,index)
  writeProfile(el,rows,roof,!final)
  if(final)gesture=null
 }
 function writeProfile(el,rows,roof,live){
  const ids=guard().map(o=>o.id)
  const edit=ns=>{
   for(const id of ids){
    const n=G.indexOf(ns,id)
    if(roof&&n.cap)n.cap={...n.cap,slopeCurve:copy(rows)}
    else if(!roof&&n.tube)n.tube={...n.tube,width:copy(rows)}
    else throw Error('轮廓所在物体已发生变化')
   }
  }
  const title=roof?'编辑屋顶剖面':'编辑管径曲线'
  if(live)ui.preview(el,title,edit)
  else ui.commit(el,title,edit)
 }
 const rect=el=>{
  const r=el.getBoundingClientRect()
  return {x:r.left+10,y:r.top+10,w:Math.max(1,r.width-20),h:Math.max(1,r.height-20)}
 }
 const local=(e,r)=>({x:clamp((e.clientX-r.x)/r.w),y:clamp(1-(e.clientY-r.y)/r.h)})
 function startProfile(el,e){
  const roof=el.dataset.profile==='roof',rows=copy(profilePoints(current(),roof)),r=rect(el)
  const p=local(e,r)
  let index=closestPoint(rows,p,r),added=index<0
  if(added){
   index=rows.findIndex(stop=>stop.x>p.x)
   if(index<0)index=rows.length
   rows.splice(index,0,p)
  }
  gesture={el,rows,index,r,roof,id:e.pointerId,added,origin:list()}
  el.setPointerCapture?.(e.pointerId)
  if(added)moveProfile(e)
 }
 function abort(){
  const had=!!(gesture||scrub)
  gesture=null;scrub=null
  return had
 }
 function init(){
  document.addEventListener('pointerdown',e=>{
   if(e.button!==0||e.target.closest('fieldset:disabled'))return
   const graph=e.target.closest('.mcGraph')
   if(graph){
    e.preventDefault()
    graph.focus({preventScroll:true})
    ops.safe(()=>startProfile(graph,e))
    return
   }
   const number=e.target.closest('.mcNumber,[data-md-scrub]')
   if(!number||e.target===document.activeElement&&e.target.matches('input'))return
   const el=number.querySelector('input')
   if(!el||el.matches(':disabled'))return
   if(el!==e.target)e.preventDefault()
   scrub={el,x:e.clientX,start:el.valueAsNumber||0,id:e.pointerId,moved:false}
   number.setPointerCapture?.(e.pointerId)
  })
  document.addEventListener('pointermove',e=>{
   if(gesture){ops.safe(()=>moveProfile(e));return}
   const d=scrub
   if(!d||d.id!==e.pointerId||!d.el.isConnected)return
   if(!d.moved&&Math.abs(e.clientX-d.x)<3)return
   d.moved=true
   const step=+(d.el.dataset.delta||.01)
   const value=d.start+step*(e.clientX-d.x)*(e.altKey?.1:e.shiftKey?1:.2)
   d.el.value=+clamp(value,Number(d.el.min),Number(d.el.max)).toFixed(6)
   d.el.dispatchEvent(new Event('input',{bubbles:true}))
  })
  document.addEventListener('pointerup',e=>{
   if(gesture){ops.safe(()=>moveProfile(e,true));return}
   const d=scrub
   if(!d||d.id!==e.pointerId)return
   scrub=null
   if(!d.el.isConnected)return
   if(d.moved)d.el.dispatchEvent(new Event('change',{bubbles:true}))
   else{d.el.focus();d.el.select()}
  })
  document.addEventListener('dblclick',e=>{
   const el=e.target.closest('.mcGraph')
   if(!el||!current()||el.closest('fieldset:disabled'))return
   const roof=el.dataset.profile==='roof'
   const rows=profilePoints(current(),roof),r=rect(el)
   const i=closestPoint(rows,local(e,r),r)
   if(i<=0||i>=rows.length-1)return
   rows.splice(i,1)
   ops.safe(()=>writeProfile(el,rows,roof,false))
  })
  document.addEventListener('click',e=>{
   const row=e.target.closest('[data-mc-index]')
   if(row&&!e.target.closest('input,button,label,fieldset:disabled'))action('select',row.dataset.mcIndex,e)
  })
 }
 function mcpField(f,{operation:op,value:v,index:i}){
   const n=current()
   if(f.id==='windowHole'&&op==='inset'&&typeof v==='boolean'){
     if((n.hole===false)!==v)action('inset')
   }else if(f.id==='windowHole'&&op==='depth'&&n.hole===false&&Number.isFinite(v)&&v>=.01&&v<=node(n.parentId).thickness){
     writeOne('调整内嵌深度',q=>{q.depth=v})
   }else if(f.id==='radiusControlRows'&&['radius','position'].includes(op)&&Number.isInteger(i)&&
       N.radiusStops(n.tube)[i]&&Number.isFinite(v)&&(op==='radius'?v>0:v>=0&&v<=1)){
     writeOne('调整半径控制点',q=>writeStops(q,rows=>rows.map((r,j)=>i===j?{...r,[op==='radius'?'radius':'t']:v}:r)))
   }else if(['room-cap-slope-curve','tubeWidthCurve'].includes(f.id)&&op==='curve'&&Array.isArray(v)&&v.length>=2&&
       v.every(({x,y},i)=>x>=0&&x<=1&&Number.isFinite(y)&&(!i||x>v[i-1].x))){
     writeProfile(null,v,f.id==='room-cap-slope-curve',false)
   }else if(f.id==='circuitOffset'&&op==='offset'&&Number.isFinite(v)&&v!==0){
     sync(n);offset=v;action('copyOffset')
   }else throw Error('当前自定义属性或参数不可用')
 }
 return {mcpField,html,imports,action,input:edit,context,init,abort}
}
