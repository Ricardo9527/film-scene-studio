// Common white-model properties. The native Chisel helpers own eligibility,
// implicit clipping, repeat normalization and which nodes take part in CSG.
import * as G from './modelGeometry.js'
import * as N from './modelNative.js'

const axes=['x','y','z']
const roles={none:'无',union:'合并',cut:'切割',intersect:'相交'}
const origins={parent:'父级',world:'世界',node:'自定义'}
const axisTitles={mirror:'镜像',radialAxis:'径向'}
const clipTitles={mirrorClip:'在镜像平面处裁剪',radialClip:'在扇区处裁剪'}
const fields={
 radialCount:{title:'副本',min:2,max:36,step:1,unit:''},
 radialSweep:{title:'扫掠',min:15,max:360,step:15,unit:'°'}
}
const hints={
 mirror:'沿经过重复原点的平面复制内容。选两个轴会得到它们的所有组合，所以两个轴就是四个副本。',
 radialAxis:'让内容绕重复坐标系的这个轴旋转。',
 radialSweep:'副本绕行的范围。转满一整圈就会闭合成环。',
 repeatOrigin:'读取平面和轴所用的坐标系。“世界”既取世界的原点，也取世界的坐标轴，因此即使父级发生了旋转，仍会沿世界平面镜像。',
 repeatOriginNode:'读取平面和轴所用坐标系的节点。移动该节点，它们也随之移动。',
 repeatOffset:'沿该坐标系自身的轴，让原点偏离该坐标系。',
 seeInside:'切掉相机与内部之间的一切遮挡。',
 useCollider:'关闭后，在“奔跑”模式下相机可以直接穿过此形体。',
 noCollider:'此形体用于去除几何体，所以这里没有可碰撞的东西。'
}
const mixed=Symbol('mixed')
const common=(nodes,read)=>{
 const first=read(nodes[0])
 return nodes.every(n=>read(n)===first)?first:mixed
}
const imports=n=>n.kind==='import'
const canRepeat=n=>imports(n)||N.canRepeat(n)
const canClip=n=>!imports(n)&&N.canClipRepeat(n)
const hasCollider=n=>(n.useCollider??n.collider)!==false
const shape=n=>n.kind==='shape'
const surface=n=>shape(n)||imports(n)
const interior=n=>shape(n)&&n.shape!=='terrain'

// The previous prototype used numeric axes in sym and a duplicate collider flag.
// Convert those only at the edit / archive boundary, never while reading a panel.
export function repeatOf(n){
 const s=n.sym
 if(!s)return n.repeat
 const mirror=(s.mirror||[]).map(i=>axes[i]).filter(Boolean)
 const repeat={...n.repeat,mirror,mirrorClip:s.mirrorClip,
  radialAxis:axes[s.axis],radialCount:s.count,radialSweep:s.degrees,
  radialClip:s.radialClip,originOffset:s.origin}
 return N.normalizeRepeat(repeat)
}

function info(nodes,ns){
 const sets=nodes.map(n=>repeatOf(n)||{})
 const mirror=axes.filter(a=>sets.every(r=>r.mirror?.includes(a)))
 const radial=axes.filter(a=>sets.every(r=>r.radialAxis===a))
 const clip=nodes.every(canClip)
 const active=!!(mirror.length||radial.length)
 return {nodes,sets,mirror,radial,clip,active,
  mirrorClip:clip&&sets.every(r=>r.mirrorClip===true),
  radialClip:clip&&nodes.every((n,i)=>N.radialClipped(n.sym?{...n,repeat:sets[i]}:n,ns)),
  offset:common(sets,r=>!!r.originOffset),
  origin:common(sets,r=>r.origin||'parent')}
}
const inRange=(v,f)=>Math.max(f.min,Math.min(f.max,Math.round(v/f.step)*f.step))
const pct=(value,{min,max})=>Math.max(0,Math.min(100,100*(value-min)/(max-min)))+'%'
const prefix='md:mod:'

export function createModifiers(api,ops,ui){
 const {btn,ib,short,h}=api
 const {list,guard,run,node,S,chosen,current}=ops
 const {fold,help}=ui
 const selected=()=>chosen().map(node).filter(Boolean)
 let pick=null
 function sampling(){
  if(pick&&(pick.scene!==S()||pick.models!==list()||pick.ids.join('/')!==chosen().join('/')))pick=null
  return !!pick
 }
 function cancel(){
  if(!pick)return false
  pick=null
  api.rightHTML()
  return true
 }
 function sample(id){
  if(!sampling())return false
  if(!node(id))return true
  pick=null
  setRepeat('设置重复原点',{origin:'node',originNodeId:id})
  return true
 }
 const wrap=(key,body,cls='')=>'<div class="mdMod '+cls+'" '+(hints[key]?help(hints[key]):'')+'>'+body+'</div>'
 const toggle=(code,label,value,disabled=false)=>btn(prefix+code,
   '<span>'+label+(value===mixed?' <small>混合</small>':'')+'</span><i class="switch"></i>','','toggle',
   'role="switch" aria-label="'+label+'" aria-checked="'+(value===true)+'" '+(disabled?'disabled':''))
 const group=(label,items,key,isOn,dim=false)=>{
  const parts=Object.entries(items).map(([code,text])=>btn(prefix+key+':'+code,text,'','',
    'aria-label="'+(axes.includes(code)?label+' ':'')+text+'" aria-pressed="'+isOn(code)+'"')).join('')
  return '<div role="group" aria-label="'+label+'" class="mdModSeg'+(dim?' dim':'')+'">'+parts+'</div>'
 }
 function axisButtons(key,data){
  const title=axisTitles[key],which=key==='mirror'?data.mirror:data.radial
  const enabled=which.length>0,clip=key==='mirror'?'mirrorClip':'radialClip'
  const picks=group(title,{x:'X',y:'Y',z:'Z'},key,k=>which.includes(k),!enabled)
  const scissors=data.clip?ib(prefix+clip,'scissors',clipTitles[clip],'mdModClip',12,
   'aria-pressed="'+data[clip]+'" '+(enabled?'':'disabled')):''
  const on=btn(prefix+key+':toggle','<i class="switch"></i>','','toggle mdModEnable',
    'role="switch" aria-label="'+title+'开关" aria-checked="'+enabled+'"')
  return wrap(key,'<span>'+title+'</span>'+picks+scissors+on,'mdModAxis')
 }
 function slider(k,reps){
  const f=fields[k],value=common(reps,r=>r[k]??(k==='radialCount'?6:360))
  const current=value===mixed?f.min:value
  const bounds='min="'+f.min+'" max="'+f.max+'" step="'+f.step+'"'
  return wrap(k,'<div class="mdModLabel"><span>'+f.title+'</span><label data-md-scrub><input type="number" data-input="'+prefix+k+
    '" aria-label="'+f.title+'数值" data-delta="'+f.step+'" '+bounds+' value="'+(value===mixed?'':value)+'" placeholder="混合">'+f.unit+'</label></div>'+
    '<input type="range" data-input="'+prefix+k+'" aria-label="'+f.title+'" '+bounds+' value="'+current+
    '" style="--pct:'+pct(current,f)+'">','mdModSlider')
 }
 function boolean(nodes,ns){
  if(!nodes.every(n=>N.canCsg(n,ns)))return ''
  const role=common(nodes,n=>n.csg||'none')
  const missing=G.csgNoBase(ns)
  let body=group('操作',roles,'csg',k=>role===k)
  if(nodes.every(n=>missing.has(n.id)))body+='<div class="mdModNotice"><span>暂时没有可作用的对象</span>请在此行上方放一个“合并”，或将其设为“无”。</div>'
  return fold('布尔',body,true,'boolean')
 }
 function repetition(nodes,ns){
  if(!nodes.every(canRepeat))return ''
  const data=info(nodes,ns),{sets,origin,offset}=data
  const counts=common(nodes,n=>n.scatter?(ops.find(n.id)?.userData?.placed??0):G.symmetry(ns,n).length)
  const detail=counts===mixed?'混合':counts===1?'':counts+' 个副本'
  let body=''
  if(data.active){
   body+=wrap('repeatOrigin','<span>原点</span>'+group('原点',origins,'repeatOrigin',k=>origin===k),'mdModOrigin')
   if(origin==='node'){
    const id=common(sets,r=>r.originNodeId||''),target=id!==mixed&&node(id)
    body+=wrap('repeatOriginNode','<span>来自</span><span class="trim'+(target?'':' missing')+'">'+h(target?.name||(id===mixed?'混合':'无'))+'</span>'+
     ib(prefix+'clearOrigin','x','清除 来自','',12)+ib(prefix+'sampleOrigin','pipette','为 来自 选取节点',sampling()?'on':'',13,
      'aria-pressed="'+sampling()+'"'),'mdModRef')
   }
   body+=wrap('repeatOffset',toggle('repeatOffset','偏移（m）',offset))
   if(offset===true)body+='<div class="mdXYZ">'+axes.map((axis,i)=>{
    const v=common(sets,r=>r.originOffset[i]),title='偏移'+axis.toUpperCase()
    return '<label data-md-scrub><b>'+axis.toUpperCase()+'</b>'+api.input(prefix+'repeatOffsetValue:'+i,v===mixed?'':short(v,4),title,
      'type="number" step="any" min="-1000000" max="1000000" placeholder="混合"')+'</label>'
   }).join('')+'</div>'
  }
  body+=axisButtons('mirror',data)+axisButtons('radialAxis',data)
  if(sets[0].radialAxis)body+=slider('radialCount',sets)+slider('radialSweep',sets)
  return fold('重复'+(detail?'<small class="mdModDetail">'+detail+'</small>':''),body,true,'repetition')
 }
 function settings(nodes,ns){
  if(!nodes.every(surface))return ''
  let body=''
  if(nodes.every(interior))body+=wrap('seeInside',toggle('seeInside','查看内部',common(nodes,n=>!!n.seeInside)))
  const disabled=nodes.every(n=>N.csgColliderDisabled(n,ns))
  const checked=common(nodes,n=>hasCollider(n)&&!N.csgColliderDisabled(n,ns))
  body+=wrap(disabled?'noCollider':'useCollider',toggle('useCollider','奔跑时碰撞',checked,disabled))
  return fold('设置',body,true,'surface')
 }
 function html(n){
  const ns=list(),nodes=selected()
  if(!n||!nodes.length)return ''
  return boolean(nodes,ns)+repetition(nodes,ns)+settings(nodes,ns)
 }
 function mutate(nodes,fn){
  const ids=nodes.map(n=>n.id)
  return ns=>{
   let changed=false
   for(const id of ids){
    const n=G.indexOf(ns,id)
    if(!n)throw Error('所选物体已变化')
    if(fn(n,ns)!==false)changed=true
   }
   if(!changed)return false
  }
 }
 function repeatEdit(nodes,delta){
  const first=repeatOf(nodes[0])||{}
  const next=N.normalizeRepeat({...first,...delta})
  return mutate(nodes,n=>{
   if(n.scatter&&next&&(next.mirror?.length||next.radialAxis))throw Error('请先清除散布，再设置对称。')
   if(!n.sym&&JSON.stringify(n.repeat)===JSON.stringify(next))return false
   delete n.sym
   if(next)n.repeat=structuredClone(next)
   else delete n.repeat
  })
 }
 function setRepeat(label,delta){
  const nodes=guard(selected())
  if(!nodes.every(canRepeat))return false
  return run(label,repeatEdit(nodes,delta),{activate:false})
 }
 function action(code,arg){
  if(!current())return false
  const nodes=guard(selected()),ns=list()
  if(code!=='sampleOrigin')pick=null
  if(code==='csg'){
   if(!Object.hasOwn(roles,arg)||!nodes.every(n=>N.canCsg(n,ns)))return true
   run('设置布尔角色',mutate(nodes,n=>{
    if((n.csg||'none')===arg)return false
    if(arg==='none')delete n.csg
    else n.csg=arg
   }),{activate:false})
   return true
  }
  if(code==='seeInside'){
   if(!nodes.every(interior))return true
   const on=!nodes.every(n=>n.seeInside===true)
   run('查看内部',mutate(nodes,n=>{
    if(!!n.seeInside===on)return false
    n.seeInside=on
    if(on&&n.params.thickness===0){
     const value=N.clampShape(n.shape,n.params,'thickness',N.defaultThickness)
     if(value>0)n.params.thickness=value
    }
   }),{activate:false})
   return true
  }
  if(code==='useCollider'){
   if(!nodes.every(surface))return true
   const allowed=nodes.filter(n=>!N.csgColliderDisabled(n,ns))
   if(!allowed.length)return true
   const on=!nodes.every(n=>hasCollider(n)&&!N.csgColliderDisabled(n,ns))
   run('奔跑时碰撞',mutate(allowed,n=>{
    if(hasCollider(n)===on)return false
    delete n.collider
    n.useCollider=on
   }),{activate:false})
   return true
  }
  if(!nodes.every(canRepeat))return false
  const data=info(nodes,ns),{mirror,radial,clip,active,origin,offset}=data
  if(code==='mirror'){
   if(arg!=='toggle'&&!axes.includes(arg))return true
   const next=arg==='toggle'?(mirror.length?[]:['x']):axes.filter(a=>mirror.includes(a)!==(a===arg))
   setRepeat('镜像',{mirror:next})
  }else if(code==='radialAxis'){
   if(arg!=='toggle'&&!axes.includes(arg))return true
   const axis=arg==='toggle'?(radial.length?undefined:'y'):(radial.includes(arg)?undefined:arg)
   setRepeat('径向',{radialAxis:axis})
  }else if(code==='mirrorClip'||code==='radialClip'){
   if(clip&&(code==='mirrorClip'?mirror.length:radial.length))setRepeat(clipTitles[code],{[code]:!data[code]})
  }else if(code==='repeatOrigin'){
   if(active&&Object.hasOwn(origins,arg))setRepeat('设置重复原点',{origin:arg})
  }else if(code==='repeatOffset'){
   if(active)setRepeat('偏移重复原点',{originOffset:offset===true?undefined:[0,0,0]})
  }else if(code==='clearOrigin'){
   if(origin==='node')setRepeat('清除重复原点',{origin:'parent',originNodeId:undefined})
  }else if(code==='sampleOrigin'){
   if(origin==='node'&&!cancel()){
    pick={scene:S(),models:list(),ids:chosen()}
    api.rightHTML()
    api.toastMsg('请在场景物体或视口中选择重复原点，Esc 取消')
   }
  }else return false
  return true
 }
 function input(code,arg,el,live){
  if(!Object.hasOwn(fields,code)&&code!=='repeatOffsetValue')return false
  if(!current())return true
  const nodes=guard(selected())
  if(!nodes.every(canRepeat))return true
  const v=el.valueAsNumber
  if(!Number.isFinite(v)){
   if(!live){ui.cancel();api.rightHTML()}
   return true
  }
  let label,delta
  if(code==='repeatOffsetValue'){
   if(!['0','1','2'].includes(arg)||!nodes.every(n=>repeatOf(n)?.originOffset))return true
   const vec=[...repeatOf(nodes[0]).originOffset]
   vec[+arg]=Math.min(1e6,Math.max(-1e6,v))
   delta={originOffset:vec};label='偏移重复原点'
  }else{
   if(!repeatOf(nodes[0])?.radialAxis)return true
   const f=fields[code],value=inRange(v,f)
   const container=el.closest('.mdModSlider')
   if(container){
    const track=container.querySelector('input[type=range]')
    const number=container.querySelector('input[type=number]')
    track.style.setProperty('--pct',pct(value,f))
    if(el!==track)track.value=value
    if(el!==number||!live)number.value=value
   }
   delta={[code]:value};label='径向'+f.title
  }
  const edit=repeatEdit(nodes,delta)
  if(live)ui.preview(el,label,edit)
  else ui.commit(el,label,edit)
  return true
 }
 return {html,action,input,sampling,sample,cancel}
}
