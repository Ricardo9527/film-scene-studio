// Editable width/roof profiles. Widths use world-length radii in the UI and the
// native normalized representation in the document (curve-file / scene-curve).
import {clamp} from './core.js'
import * as G from './modelGeometry.js'
export function curveEditor(api,ops) {
 const {$,btn,ib,h,icon,short,toastMsg:toast}=api
 let state=null,drag=null
 const pct=v=>Number((100*v).toFixed(2))
 function open(roof){
  const n=ops.current()
  if(!n)return
  const stored=roof?n.cap?.slopeCurve:n.tube?.width
  const base=roof?1:n.tube?.radius||.1
  const raw=stored?.length?stored:roof?[{x:0,y:0},{x:.5,y:.5},{x:1,y:1}]:[{x:0,y:1},{x:.5,y:1},{x:1,y:1}]
  state={node:n.id,roof,base,rows:raw.map(({x,y})=>({x,y:y*base})),selected:new Set([0])}
  api.showDialog('mdProfile',roof?'屋顶坡度曲线':'管径曲线','<p class="note">点空白处插入，拖动调整，双击内部点删除。</p><div class="mdCurveBox"><svg id="mdCurve" viewBox="0 0 360 145" aria-label="拖动轮廓控制点"></svg></div>'+
   '<div class="mdCurveButtons">'+btn('md:graph:add',icon('plus',14)+'添加点','','sub')+api.gap+btn('md:graph:all','全选')+btn('md:graph:invert','反选')+btn('md:graph:remove','删除所选')+'</div>'+
   '<div class="mdCurveList" id="mdCurveList"></div>',api.ok('md:graph:apply','应用'),'mdCurveDialog')
  paint()
 }
 function paint(){
  const el=$('#mdCurveList')
  if(!el||!state)return
  const {rows,roof,selected}=state
  const title=roof?'高度 (%)':'半径 (m)'
  const field=(i,k,v,label,disabled=false)=>'<input type="number" data-input="md:profile:'+i+':'+k+'" min="0" '+(k==='x'||roof?'max="100" ':'')+'step="any" value="'+v+'" aria-label="点 '+(i+1)+' '+label+'" '+(disabled?'disabled':'')+'>'
  el.innerHTML='<header><span>控制点</span><span>位置 (%)</span><span>'+title+'</span><span></span></header>'+rows.map((p,i)=>{
    const pin=i===0||i===rows.length-1
    return '<div class="'+(selected.has(i)?'selected':'')+'">'+btn('md:graph:select:'+i,icon('circle-dot',13)+' '+String(i+1),'选择控制点 '+(i+1),'','aria-pressed="'+selected.has(i)+'"')+field(i,'x',pct(p.x),'位置',roof&&pin)+field(i,'y',roof?pct(p.y):short(p.y,5),roof?'高度':'半径')+ib('md:graph:drop:'+i,'x','删除控制点 '+(i+1),'',14,pin?'disabled':'')+'</div>'
  }).join('')
  draw()
 }
 function maximum(){return state.roof?1:Math.max(state.base,...state.rows.map(p=>p.y)) * 1.18}
 function draw(){
  const svg=$('#mdCurve');if(!svg)return
  const m=drag?.max??maximum()
  const pp=state.rows.map(p=>[12+336*p.x,133-121*(p.y/m)])
  const lines=Array.from({length:5},(_,i)=>'<path stroke="#4c535b" stroke-opacity=".4" d="M12 '+(12+i*121/4)+'h336 M'+(12+i*84)+' 12v121"/>').join('')
  svg.innerHTML=lines+'<polyline points="'+pp.map(p=>p.join(',')).join(' ')+'" fill="none" stroke="#eec677" stroke-width="1.5"/>'+
   pp.map(([x,y],i)=>'<circle data-index="'+i+'" cx="'+x+'" cy="'+y+'" r="5" stroke-width="1.5" stroke="#efc263" fill="'+(state.selected.has(i)?'#efc263':'#191a1b')+'"/>').join('')
 }
 function choose(i,include){
  if(!include)state.selected.clear()
  if(include&&state.selected.has(i))state.selected.delete(i)
  else state.selected.add(i)
 }
 function insert(x,y){
  const rows=state.rows
  if(x==null){
    let max=0
    for(let i=1;i<rows.length;i++)if(rows[i].x-rows[i-1].x>max){
      max=rows[i].x-rows[i-1].x;x=rows[i-1].x+max/2;y=(rows[i].y+rows[i-1].y)/2
    }
  }
  const i=rows.findIndex(p=>p.x>x)
  if(i<=0||x-rows[i-1].x<.001||rows[i].x-x<.001)return -1
  rows.splice(i,0,{x,y});choose(i,false);return i
 }
 function change(i,k,v){
  const r=state.rows
  if(k==='x'){
   if(state.roof&&(!i||i===r.length-1))return
   const lo=i?r[i-1].x+.001:0,hi=i<r.length-1?r[i+1].x-.001:1
   r[i].x=clamp(v,lo,hi)
  }else r[i].y=state.roof?clamp(v,0,1):Math.max(.0001,v)
 }
 function input(i,k,val){if(!state)return;if(Number.isFinite(val))change(i,k,k==='x'||state.roof?val/100:val);paint()}
 function act(cmd,id,e={}){
   if(!state)return
   const v=+id,{rows,roof}=state
   if(cmd==='add')insert()
   if(cmd==='select')choose(v,e.metaKey||e.shiftKey||e.ctrlKey)
   if(cmd==='all')state.selected=new Set(rows.map((_,i)=>i))
   if(cmd==='invert')state.selected=new Set(rows.map((_,i)=>i).filter(i=>!state.selected.has(i)))
   if(cmd==='remove'||cmd==='drop'){
    const next=rows.filter((p,i)=>i===0||i===rows.length-1||(cmd==='drop'?i!==v:!state.selected.has(i)))
    if(rows.length===next.length)return toast('保留首尾端点，请选择内部控制点')
    state.rows=next;state.selected.clear()
   }
   if(cmd==='apply'){
     const n=ops.current()
     if(n?.id!==state.node)return toast('选择已变化，请重新打开曲线')
     ops.guard()
     const base=roof?1:Math.max(state.base,...rows.map(p=>p.y))
     const pairs=rows.map(p=>[p.x,p.y/base])
     ops.run(roof?'编辑屋面坡度':'编辑管径曲线',ns=>{
       const host=G.indexOf(ns,n.id)
       G.changeBuild(ns,host,roof?{action:'setRoofParameters',profile:'custom',slopeCurve:pairs}:{action:'setCurveParameters',tube:{width:pairs,radius:base}})
     })
     state=null;drag=null;api.closeDialog();return
   }
   paint()
 }
 function init(){
   function coords(el,e,m){
    const rect=el.getBoundingClientRect()
    return {x:clamp(((e.clientX-rect.left)/rect.width*360-12)/336,0,1),y:clamp((133-(e.clientY-rect.top)/rect.height*145)/121,0,1)*m}
   }
   document.addEventListener('pointerdown',e=>{
    if(!state||e.button!==0)return
    const el=e.target.closest('#mdCurve')
    if(!el)return
    e.preventDefault();let index=Number(e.target.dataset.index),max=maximum()
    if(!Number.isInteger(index)){
      const {x,y}=coords(el,e,max);index=insert(x,y);if(index<0)return
    }else{
      if(e.detail>=2){act('drop',index);return}
      choose(index,e.shiftKey||e.metaKey||e.ctrlKey)
    }
    drag={el,id:e.pointerId,index,max}
    el.setPointerCapture?.(e.pointerId);paint()
   })
   document.addEventListener('pointermove',e=>{
    if(!drag||e.pointerId!==drag.id||!drag.el.isConnected||!state)return
    const {x,y}=coords(drag.el,e,drag.max)
    change(drag.index,'x',x);change(drag.index,'y',y)
    paint()
   })
   for(const name of ['pointerup','pointercancel','lostpointercapture'])document.addEventListener(name,e=>{
    if(drag?.id===e.pointerId){drag=null;paint()}
   })
   document.addEventListener('dblclick',e=>{
     if(state&&e.target.closest('#mdCurve circle'))act('drop',e.target.dataset.index)
   })
 }
 return {open,init,input,act}
}
