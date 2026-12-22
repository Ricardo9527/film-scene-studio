// Native Chisel descriptor adapters. Call the original callbacks on a draft for each edit.
// The draft never becomes part of the scene until the edit is committed.
import * as F from './nativeFields.js'
import * as G from './modelGeometry.js'
import {applyPointTransforms,constructionActions,sampleTubeSection} from './constructionFields.js'
import {createModifiers} from './modelModifiers.js'
import {createCustomProperties} from './modelCustomProperties.js'
const labels={'properties.position':'位置','properties.rotation':'旋转','properties.scale':'缩放'}
const norm=v=>Object.is(v,-0)?0:v
const bounds=(x,f)=>Math.max(f.min??-1e6,Math.min(f.max??1e6,x))
const digits=f=>Math.min(6,Math.max(0,Math.ceil(-Math.log10(f.step||.01))))
const snap=(x,f)=>bounds(norm(+((Math.round(x/(f.step||.01)))*(f.step||.01)).toFixed(digits(f))),f)
const label=f=>labels[f.labelKey]||f.label||f.id
const shown=(f,x)=>x==='mixed'?'混合':f.topLabel&&x>=f.max?f.topLabel:((+x.toFixed(digits(f)))+(f.unit?(['%','°'].includes(f.unit)?'':' ')+f.unit:''))
function valueAt(f,p){
 if(f.track?.valueAt)return f.track.valueAt(p)
 if(f.taper==='log'&&f.min>0)return f.offAtZero&&p<=0?0:snap(f.min*Math.pow(f.max/f.min,p),f)
 return snap(p,f)
}
function positionOf(f,v){
 if(f.track?.positionOf)return f.track.positionOf(v)
 if(f.track?.valueAt){
   let l=0,r=1
   for(let i=0;i<30;i++){const c=(l+r)/2;if(f.track.valueAt(c)<v)l=c;else r=c}
   return (l+r)/2
 }
 if(f.taper==='log'&&f.min>0)return Math.log(Math.max(v,f.min)/f.min)/Math.log(f.max/f.min)
 return v
}
function host(ns,context){
 const get=id=>G.indexOf(ns,id)
 const update=(ids,fn)=>{for(const id of ids){const n=get(id);if(!n||G.locked(ns,n))throw Error('请先解锁所选物体');fn(n)}}
 const shape=(n,p)=>{
  if(!Object.values(p).every(v=>typeof v!=='number'||Number.isFinite(v)))throw Error('请填写有效参数')
  n.params={...n.params,...p};n.presetIndex=null
 }
 return {
  ...constructionActions(ns,context),
  geoFetching:[],waterUnavailable:[],
  setSemanticLabel:(ids,v)=>update(ids,n=>{if(v?.trim()){n.semanticLabel=v.trim();delete n.semanticLabelOff}else delete n.semanticLabel}),
  setSemanticLabelOff:(ids,v)=>update(ids,n=>{if(v)n.semanticLabelOff=true;else delete n.semanticLabelOff}),
  setTransforms(rows){
    const points=new Map()
    for(const {id,transform:t} of rows){
     const n=get(id)
     if(t.scale.some(v=>Math.abs(v)<1e-6))throw Error('不能将任一轴缩放到零')
     if(n.kind==='curvePoint')points.set(id,t)
     else Object.assign(n,t)
    }
    applyPointTransforms(ns,ns,points)
  },
  previewShapeParams(id,{params,position}){const n=get(id);shape(n,params);n.position=position},
  setShapeParams:(ids,fn)=>update(ids,n=>shape(n,fn(n))),
  commitShapeParams(){},
  previewTreeParams:(ids,fn)=>update(ids,n=>shape(n,fn(n.params))),
  commitTreeParams(){}
 }
}
export function sectionsFor(ns,ids,context={}){
 const selected=ns.filter(n=>ids.includes(n.id))
 const n=selected[0],many=selected.length>1
 if(!n)return []
 const a=host(ns,context),unit='metric'
 const same=kind=>selected.every(o=>o.kind===kind)
 const sections=[F.label(selected,a)]
 // Child openings are located on their wall. They do not take an independent XYZ transform.
 const primary=G.indexOf(ns,ids.at(-1))||selected.at(-1)
 const ground=primary.kind==='curvePoint'?G.indexOf(ns,primary.parentId):primary
 const support=!!(ground?.grounded||ground?.shape==='terrain')
 const offset=(support||context.gizmo==='simple'||context.placed)?context.offset??0:null
 if(!same('window'))sections.push(F.transform(selected,ns,a,unit,offset))
 const pieces=[...new Set(selected.map(n=>n.kind==='instance'?G.indexOf(ns,n.sourceId):n).filter(Boolean))]
 if(pieces.length&&pieces.every(x=>x.kind==='shape'))sections.push(F.shape(pieces,a,unit))
 if(!many&&n.kind==='shape'&&n.shape==='terrain'){
  sections.push(...F.terrainDetails(n,a.setTerrainFeatures),F.terrainStamps(n,a,unit))
 }
 if(same('group'))sections.push(F.blending(selected,a))
 if(pieces.length&&pieces.every(x=>x.kind==='tree'))sections.push(...F.tree(pieces,a))
 if(same('wall'))sections.push(...(many?F.walls(selected,ns,a):F.wall(n,ns,a)))
 if(same('curve'))sections.push(...(many?[F.curves(selected,ns,a)]:F.curve(n,ns,a)))
 if(same('window')){
  const rows=many?F.openings(selected,ns,a):F.opening(n,G.indexOf(ns,n.parentId),ns,a)
  // The unified inspector retains the previous prototype's numeric wall station.
  if(!many&&rows[0])rows[0].fields.unshift({id:'windowStation',kind:'number',label:'沿墙距离',min:0,step:.01,unit:'m',value:n.station,
    onChange:v=>{if(v>=n.width/2)G.changeBuild(ns,n,{action:'setOpeningParameters',station:v})},
    onCommit:v=>G.changeBuild(ns,G.indexOf(ns,n.id),{action:'setOpeningParameters',station:v})})
  sections.push(...rows)
 }
 if(same('curvePoint'))sections.push(F.point(selected,a))
 return sections.filter(Boolean)
}
function lookup(sections,key){
 for(const s of sections){
   for(const f of s.fields)if(s.id+'/'+f.id===key)return f
   const sub=lookup(s.sections||[],key)
   if(sub)return sub
 }
}
// Keep the baseline module's semantic selectors for controls with a one-to-one equivalent.
function selector(f,s,i){
 const key=s.id+'/'+f.id
 if(s.id==='transform')return 'xf:'+f.id+':'+i
 if(f.id==='size')return 'param:'+['width','height','depth'][i]
 if(f.id==='fillet'&&f.kind==='vector')return 'param:fillet'+['X','Y','Z'][i]
 if(f.id==='windowType')return 'build:profile'
 if(f.id==='windowStation')return 'build:station'
 if(f.id==='room-floor-thickness')return 'build:floorThickness'
 if(f.id==='room-cap-preset')return 'roof:preset'
 if(s.id==='shapeParams'||s.id.startsWith('tree'))return 'param:'+f.id
 return 'field:'+key+(i===undefined?'':':'+i)
}
export function createProperties(api,ops,ui){
 const {S,current,list,chosen,guard,cache,run}=ops
 const {h,btn,ib,icon,short}=api
 let active=null,drag=null,sampleTube=null,widthEditor='stops'
 const idOf=()=>chosen().join(' ')
 const help=v=>v?' data-tip="'+h(v)+'" aria-description="'+h(v)+'"':''
 const render=()=>api.rightHTML()
 const custom=createCustomProperties(api,ops,{...ui,help,preview,commit,cancel})
 function cancel(refresh=false){
  drag=null
  const customActive=custom.abort()
  if(active){
    const {s,original}=active;active=null
    if(s.models===original)cache.install(s,cache.build(s,original,cache.get(s)))
    if(s===S()){api.redraw();if(refresh)render()}
  }else if(customActive&&refresh)render()
 }
 function preview(el,name,edit){
  if(active&&(active.el!==el||active.s!==S()||active.original!==list()||active.ids!==idOf()))cancel()
  const s=S(),original=list()
  if(!active)active={s,el,original,ids:idOf()}
  const ns=structuredClone(original)
  // A drag returning to its starting value must also restore the first mesh.
  const next=cache.build(s,edit(ns)===false?original:ns,cache.get(s))
  // A subsequent get(s) should use this mesh even though the immutable scene is untouched.
  next.list=original
  cache.install(s,next);api.redraw()
 }
 function commit(el,name,edit){
  const t=active
  if(t&&(t.el!==el||t.s!==S()||t.original!==list()||t.ids!==idOf())){cancel(true);return}
  try{
   const ok=run(name,ns=>{
     if(edit(ns)===false||JSON.stringify(ns)===JSON.stringify(list()))return false
   },{activate:false})
   if(ok){active=null;api.changes?.finish()}
   else {cancel();render()}
  }catch(e){cancel();throw e}
 }
 const modifiers=createModifiers(api,ops,{...ui,help,preview,commit,cancel})
 function context(){
   const tools=ops.tools?.()||{}
   const item=current(),placed=tools.gizmo!=='standard'&&tools.surface&&tools.surface!=='off'
   const object=item&&ops.find?.(item.id)
   const box=object&&placed?G.cloudBounds(object):null
   const offset=box&&!box.isEmpty()?Math.max(0,-box.min.y):0
   return {gizmo:tools.gizmo,placed,offset,tubeWidthEditor:widthEditor,setTubeWidthEditor(v){widthEditor=v},nodeSampling:sampleTube}
 }
 function update(key,op,args,el=null,live=false){
  guard()
  const ids=chosen(),f=lookup(sectionsFor(list(),ids,context()),key)
  if(!f||f.disabled)throw Error('此属性当前不可用')
  const apply=ns=>{
   const field=lookup(sectionsFor(ns,ids,context()),key)
   if(!field||field.disabled)return false
   if(op==='toggle')field.onToggle(args[0])
   else if(op==='alt')field.toggle.onChange(args[0])
   else if(op==='clear')(field.clearable?.onClear||field.onClear)?.()
   else {
    field.onChange?.(...args)
    if(!live)field.onCommit?.(...args)
   }
  }
  const title='调整'+label(f)
  if(live)preview(el,title,apply)
  else commit(el,title,apply)
 }
 function number(f,s,i,v,prefix,suffix='',extra=''){
   const code='md:'+selector(f,s,i),key=s.id+'/'+f.id
   const title=label(f)+(f.kind==='slider'?'数值':i==null?'':' '+prefix)
   const limit=f.topLabel&&v!=='mixed'&&v>=f.max
   const maxLabel=f.topLabel?'<output class="mpLimit" '+(limit?'':'hidden')+'>'+h(f.topLabel)+'</output>':''
   return '<label class="mpNumber" data-axis="'+h(prefix)+'"><b>'+h(prefix)+'</b>'+
    api.input(code,v==='mixed'||v==null||f.clearable?.unset?'':short(+v,5),title,'data-prop="'+h(key)+'" data-axis="'+(i??'')+'" type="number" step="any" inputmode="decimal" placeholder="'+h(f.clearable?.placeholder??'混合')+'" '+extra)+
    (suffix?'<small>'+suffix+'</small>':'')+maxLabel+'</label>'
 }
 function field(f,s){
  const key=s.id+'/'+f.id,id='md:field:'+key,name=label(f),v=f.value,mixed=v==='mixed'
  const choice=(op,options,val)=>'<div class="mpSegments" role="group" aria-label="'+h(name)+'">'+options.map((o,j)=>
    btn('md:'+op+':'+key+':'+j,h(o.label),o.description||'','','aria-pressed="'+(String(o.value)===String(val))+'" aria-label="'+h(o.label)+'"')).join('')+'</div>'
  const line=(title=name,text='')=>'<div class="mpLegend"><span>'+h(title)+'</span>'+text+'</div>'
  const alt=f.toggle?choice('alternate',[{label:f.toggle.off.label,value:false},{label:f.toggle.on.label,value:true}],f.toggle.value):''
  const caption=f.labelHidden?'':line(name+(f.unit?' ('+f.unit+')':''))
  const slider=f.kind==='slider'
  const hint=f.disabled&&f.hint?f.hint:f.description||f.hint
  let body=''
  if(f.kind==='readonly')body=line(name,'<span class="mpRead">'+h(v??'')+'</span>')
  if(f.kind==='segmented')body=(f.labelHidden?'':line())+choice('pickField',f.options,v)
  if(f.kind==='toggle')body=api.tick('md:toggleField:'+key,name,v===true)
  if(f.kind==='optionalText'){
   body='<div class="mpTag">'+api.tick('md:enableField:'+key,name,f.active===true)+
   (f.active===false?'':api.input(id,mixed?'':v,name,'maxlength="120" data-prop="'+key+'" placeholder="'+(mixed?'混合':'物体名称')+'"'))+'</div>'
  }
  if(f.kind==='select'){
   const opts=f.options.map(o=>[o.value,o.label])
   if(mixed)opts.unshift(['mixed','混合'])
   body=api.row(h(name),api.sel('md:'+selector(f,s),name,opts,v).replace('<select ','<select data-prop="'+key+'" '))
  }
  if(f.kind==='vector'||f.kind==='range'||f.kind==='numberPair'){
   const keys=f.kind==='vector'?(f.axes||['X','Y','Z']):f.kind==='range'?['最小','最大']:['起点','终点']
   body=caption+'<div class="mpVector">'+keys.map((a,i)=>number(f,s,i,mixed?'mixed':v[i],a)).join('')+alt+'</div>'
  }
  if(f.kind==='number')body=caption+'<div class="mpVector mpSingle">'+number(f,s,undefined,v,f.unit||'#')+alt+
    (f.clearable&&!f.clearable.unset?ib('md:clearField:'+key,'x','清除'+name,'',13):'')+'</div>'
  if(slider){
    const mapped=!!f.track||f.taper==='log'&&f.min>0
    const min=mapped?0:f.min,max=mapped?1:f.max
    const p=positionOf(f,mixed?f.min:v),x=Math.max(min,Math.min(max,p))
    body=line(name)+
     '<div class="mpSlider">'+api.range(id,x,min,max,mapped?'any':f.step||.01,name).replace('<input ','<input data-prop="'+key+'" style="--pct:'+((x-min)/Math.max(max-min,1e-9)*100)+'%" aria-valuetext="'+h(shown(f,v))+'" ')+
     number(f,s,undefined,v,'',f.unit||'')+'</div>'
  }
  if(f.kind==='nodeRef'){
    const sampling=sampleTube?.key===key&&sampleTube.id===current()?.id
    body=api.row(name,'<span class="mpRead'+(f.missing?' missing':'')+'">'+h(v)+'</span>'+ib('md:clearField:'+key,'x','清除'+name,'',13)+ib('md:sampleField:'+key,'pipette','选取'+name,sampling?'on':'',14))
  }
  if(f.kind==='custom')body=custom.html(f)
  if(!body)return ''
  return '<div class="mpField mp-'+f.kind+(f.typed?' typed':'')+'" data-field="'+key+'"'+help(hint)+'>'+
   (f.disabled?'<fieldset disabled>':'')+body+(f.disabled?'</fieldset>':'')+'</div>'
 }
 function html(ns,ids){
  const group=s=>{
   const del=s.id.match(/^terrainStamp-(\d+)$/)
   const items=s.fields.map(f=>field(f,s)).join('')+(s.sections||[]).map(group).join('')+
     (del?btn('md:custom:deleteStamp:'+del[1],icon('trash-2',12)+'删除'+h(s.title),'','sub wide'):'')
   if(!items)return ''
   return s.title?ui.fold(h(s.title)+(s.titleDetail?' <small>'+h(s.titleDetail)+'</small>':''),items,true,s.id):items
  }
  const sections=sectionsFor(ns,ids,context())
  return sections.map(group).join('')+custom.imports()
 }
 function inputEvent(el,e,kind,k,i){
  if(kind==='custom')return custom.input(k,i,el,e.type==='input')
  if(kind==='mod')return modifiers.input(k,i,el,e.type==='input')
  const key=el.dataset.prop
  if(!key)return false
  const live=e.type!=='change',f=lookup(sectionsFor(list(),chosen(),context()),key)
  if(!f||f.disabled)return true
  const axis=el.dataset.axis
  let v=el.value,args
  if(el.type==='number'||el.type==='range'){
    if(!Number.isFinite(el.valueAsNumber)){if(!live){cancel();render()}return true}
    v=el.type==='range'?valueAt(f,el.valueAsNumber):bounds(el.valueAsNumber,f)
    if(f.kind==='slider'){
      v=snap(v,f)
      const group=el.closest('.mpSlider'),range=group.querySelector('input[type=range]'),num=group.querySelector('input[type=number]')
      if(el!==range)range.value=positionOf(f,v)
      if(el!==num)num.value=v
      const maxLabel=group.querySelector('.mpLimit')
      if(maxLabel)maxLabel.hidden=v<f.max
      range.setAttribute('aria-valuetext',shown(f,v))
      range.style.setProperty('--pct',100*(range.value-range.min)/(range.max-range.min||1)+'%')
    }
    if(f.kind==='vector')args=[+axis,v]
    if(f.kind==='numberPair'||f.kind==='range'){
     const vals=Array.isArray(f.value)?[...f.value]:[f.min??0,f.max??0]
     vals[+axis]=v
     if(f.kind==='range'&&vals[0]>vals[1])vals.reverse()
     args=[vals]
    }
  }else if(live)return true
  update(key,'change',args||[v],el,live)
  return true
 }
 function action(op,k,i,e){
   if(op==='custom')return custom.action(k,i,e)
   if(op==='mod')return modifiers.action(k,i,e)
   if(!['toggleField','enableField','alternate','pickField','clearField','sampleField'].includes(op))return false
   const f=lookup(sectionsFor(list(),chosen(),context()),k)
   if(!f||f.disabled)return true
   if(op==='sampleField'){
    if(!stopSampling()){sampleTube={scene:S(),key:k,id:current().id,nodeIds:chosen(),purpose:f.id};api.toastMsg('选取一条闭合曲线作为截面，Esc 取消')}
    render()
   }else if(op==='clearField')update(k,'clear',[])
   else if(op==='toggleField')update(k,'change',[f.value!==true])
   else if(op==='enableField')update(k,'toggle',[f.active!==true])
   else if(op==='alternate')update(k,'alt',[+i===1])
   else if(op==='pickField')update(k,'change',[f.options[+i].value])
   return true
 }
 function stopSampling(){const last=!!sampleTube;sampleTube=null;return modifiers.cancel()||last}
 function sample(id){
   if(!sampleTube)return modifiers.sample(id)
   const q=sampleTube,o=ops.node(id)
   if(q.scene!==S()||q.id!==current()?.id||q.nodeIds.join()!==chosen().join()){sampleTube=null;return false}
   if(!o?.closed||o.kind!=='curve'||o.id===q.id){sampleTube=null;render();api.toastMsg('请选取另一条闭合曲线');return true}
   guard()
   sampleTube=null
   try{run('设置管道截面',ns=>{sampleTubeSection(ns,q,id)},{activate:false})}catch(e){render();throw e}
   return true
 }
 function init(){
  custom.init()
  document.addEventListener('keydown',e=>{
   if(e.code==='Escape'&&(active||drag||sampleTube||modifiers.sampling())){
    e.preventDefault();e.stopImmediatePropagation()
    stopSampling();cancel();render()
   }
  },true)
  document.addEventListener('pointerdown',e=>{
   const field=e.target.closest('.mpNumber')
   if(!field||e.button!==0||e.target.matches('input')&&document.activeElement===e.target)return
   const el=field.querySelector('input')
   if(!el||el.matches(':disabled'))return
   const f=lookup(sectionsFor(list(),chosen(),context()),el.dataset.prop)
   if(!f)return
   if(e.target!==el)e.preventDefault()
   drag={el,f,id:e.pointerId,from:e.clientX,start:el.valueAsNumber||0,moved:false}
   field.setPointerCapture?.(e.pointerId)
  })
  document.addEventListener('pointermove',e=>{
   const d=drag
   if(!d||d.id!==e.pointerId||!d.el.isConnected)return
   const dist=e.clientX-d.from
   if(!d.moved&&Math.abs(dist)<3)return
   d.moved=true
   const v=d.start+dist*(d.f.step||.01)*(e.altKey?.1:e.shiftKey?1:.2)
   d.el.value=d.f.kind==='slider'||d.f.step===1?snap(v,d.f):+bounds(v,d.f).toFixed(5)
   d.el.dispatchEvent(new Event('input',{bubbles:true}))
  })
  document.addEventListener('pointerup',e=>{
   if(!drag||drag.id!==e.pointerId)return
   const d=drag;drag=null
   if(d.moved)d.el.dispatchEvent(new Event('change',{bubbles:true}))
   else{d.el.focus();d.el.select()}
  })
  document.addEventListener('pointercancel',()=>cancel(true),true)
  window.addEventListener('blur',()=>cancel(true))
 }
 function mcpSections(){
   const describe=s=>({id:s.id,fields:s.fields.map(f=>({key:s.id+'/'+f.id,kind:f.kind,label:label(f),
    value:f.value,disabled:f.disabled,min:f.min,max:f.max,options:f.options?.map(o=>o.value)})),sections:s.sections?.map(describe)})
   return sectionsFor(list(),chosen(),context()).map(describe)
 }
 function mcpEdit(op){
   if(JSON.stringify(op.ids)!==JSON.stringify(chosen()))throw Error('选区已改变')
   guard()
   const f=lookup(sectionsFor(list(),chosen(),context()),op.key)
   if(!f||f.disabled||f.kind==='readonly')throw Error('选区无此可写属性')
   if(op.action==='customField')return custom.mcpField(f,op)
   const {value:v,axis,operation='value'}=op
   const num=x=>Number.isFinite(x)&&bounds(x,f)===x
   if(operation==='clear'&&(f.clearable||f.onClear))return update(op.key,'clear',[])
   if(operation==='toggle'&&f.onToggle&&typeof v==='boolean')return update(op.key,'toggle',[v])
   if(operation==='alt'&&f.toggle&&typeof v==='boolean')return update(op.key,'alt',[v])
   if(operation!=='value')throw Error('不可用的属性操作')
   if(f.kind==='vector'&&Number.isInteger(axis)&&axis<f.value.length&&num(v))return update(op.key,'change',[axis,v])
   const ok=['number','slider'].includes(f.kind)&&num(v)||
    ['numberPair','range'].includes(f.kind)&&Array.isArray(v)&&v.length===2&&v.every(num)&&(f.kind!=='range'||v[0]<=v[1])||
    ['select','segmented'].includes(f.kind)&&f.options.some(o=>o.value===v)||
    f.kind==='toggle'&&typeof v==='boolean'||
    ['text','optionalText'].includes(f.kind)&&typeof v==='string'&&(f.id!=='name'||v.trim())||
    ['axisRow','toggles'].includes(f.kind)&&Array.isArray(v)&&v.every(x=>f.options.some(o=>o.value===x))
   if(!ok)throw Error('属性值超出可用范围')
   update(op.key,'change',[v])
 }
 return {mcpSections,mcpEdit,html,modifiers,context:custom.context,inputEvent,action,init,sample,sampling:()=>!!sampleTube||modifiers.sampling(),
    cancel(){cancel();stopSampling()},abort:cancel,preview,commit}
}
