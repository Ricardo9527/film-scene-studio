import {createProperties} from './modelProperties.js'
import {createScatterForm} from './modelScatterForm.js'
import {curveEditor} from './modelCurve.js'
import * as T from '@film/vendor/three.module.js'
import * as G from './modelGeometry.js'
import {angles,qOf,location} from './core.js'
const cast=(v,source)=>typeof source==='number'?+v:typeof source==='boolean'?v==='true':v
const degree=T.MathUtils.radToDeg,rad=T.MathUtils.degToRad
const arr=xs=>xs.map((v,i)=>[i,v])
const options=o=>Object.entries(o)
function transformGroup(cams,values){
 const positions=cams.map(c=>new T.Vector3(...location(c.pose)))
 const center=positions.reduce((a,v)=>a.add(v),new T.Vector3()).divideScalar(positions.length)
 const mat=new T.Quaternion().setFromEuler(new T.Euler(...values.r.map(rad),'YXZ'))
 const offset=new T.Vector3(...values.p)
 return cams.map((c,i)=>{
  const p=positions[i].clone().sub(center).multiplyScalar(values.scale).applyQuaternion(mat).add(center).add(offset)
  const a=angles(mat.clone().multiply(qOf(c.pose)).normalize())
  return {pose:{...c.pose,...a,x:p.x,y:p.y,z:p.z,depth:c.pose.depth*values.scale},scale:(c.scale||1)*values.scale}
 })
}
export {transformGroup}
export function createModelInspector(api,ops){
 const {btn,ib,icon,sel,row,tick,input,range,short,h,gap,$,toastMsg:toast}=api
 const {S,U,node,current,chosen,guard,run,list,find,refGroups}=ops
 const curves=curveEditor(api,ops)
 const folded=new Map()
 const fold=(label,html,open=true,key=label)=>{
   const id=String(key).replace(/<[^>]+>/g,'')
   return '<details class="mdFoldGroup" data-fold="'+h(id)+'" '+((folded.get(id)??open)?'open':'')+'><summary><span>'+label+'</span>'+gap+icon('chevron-right',12)+'</summary><div class="mdFoldInner">'+html+'</div></details>'
 }
 const num=(id,name,v,attrs='')=>input('md:'+id,short(Number(v)||0,4),name,'type="number" step="any" '+attrs)
 const scalar=(id,title,v,unit='',attrs='')=>row(title,'<label class="mdScalar">'+num(id,title,v,attrs)+(unit?'<small>'+unit+'</small>':'')+'</label>')
 const pick=(id,title,items,value)=>row(title,sel('md:'+id,title,items,value))
 const xyz=(root,name,v,locked=false)=>'<div class="mdXYZ">'+['X','Y','Z'].map((k,i)=>'<label><b>'+k+'</b>'+num(root+':'+i,name+k,v[i],locked?'disabled':'')+'</label>').join('')+'</div>'
 const act=(a,title,i='')=>btn('md:'+a,icon(i,13)+title,'','sub wide')
 const title=(n,type,lock=false)=>'<div class="insTitle">'+icon(type,15)+'<b class="trim">'+h(n)+'</b>'+gap+(lock?icon('lock',13):'')+'</div>'
 function refCams(){
   const id=String(S().selection?.id||'')
   if(id!=='refs'&&!id.startsWith('batch-'))return []
   return id==='refs'?S().cams.filter(c=>c.asset):refGroups()[+id.replace('batch-','')]?.cams||[]
 }
 function referenceInspector(){
   const id=S().selection.id,s=S(),u=U(),batch=id.startsWith('batch-')?refGroups()[+id.split('-')[1]]:null
   if(id==='ground')return '<section class="ins mdProps">'+title('地面','grid-3x3')+tick('md:rootEye:ground','显示地面',s.ground)+row('位置','<b class="mono">Y = 0 m</b>')+
    row('网格不透明度',range('md:floor',Math.round((u.layer==='plan'?u.blueprint?.grid:u.geometry?.grid??u.grid)*100),0,100,1,'网格不透明度')+'<output>'+Math.round((u.layer==='plan'?u.blueprint?.grid:u.geometry?.grid??u.grid)*100)+'%</output>')+
    '<p class="note">隐藏地面会同时关闭地面和网格。线条透明度不影响地面深度。</p></section>'
   const cams=refCams(),disabled=!cams.length||cams.some(c=>c.locked)
   return '<section class="ins mdProps">'+title(batch?.name||'空间参考','layers')+tick('md:rootEye:'+id,'显示参考',batch?!s.closed.includes(batch.id):s.refs)+
     row('已启用','<b>'+cams.filter(c=>api.allowed(c)).length+' / '+cams.length+'</b>')+
     btn('md:groupPose',icon('move-3d',15)+'整体校正…','','sub wide',disabled?'disabled':'')+
     (cams.some(c=>c.locked)?'<p class="note">请先解锁组内机位。</p>':'')+
     cams.map(c=>btn('md:ref:'+c.id,'<span class="trim">'+h(c.id+'　'+c.name)+'</span>'+gap+icon('chevron-right',12),'','full')).join('')+'</section>'
 }
 function referenceDialog(){
   const cams=refCams()
   if(!cams.length||cams.some(c=>c.locked))return toast('请先解锁组内参考')
   const xyz=(k,title)=>'<div><span>'+title+'</span><div class="mdXYZ">'+['X','Y','Z'].map((axis,i)=>'<label>'+axis+'<input aria-label="'+title+axis+'" id="mdPose'+k+i+'" type="number" step="any" value="0"></label>').join('')+'</div></div>'
   api.showDialog('mdPose','校正空间参考',row('照片',h(cams.map(c=>c.id).join('、')))+xyz('p','平移（米）')+xyz('r','旋转（度）')+api.formInput('mdScale','等比缩放',1,'type="number" step="any" min="0.001"')+
    '<p class="note">以参考机位的平均位置为中心，整组修改照片、位姿和点云。保留拍摄时标定。</p>',api.ok('md:applyPose','应用校正'))
 }
 function applyReference(){
   if(!api.dlg.open)return
   const vals=k=>[0,1,2].map(i=>$('#mdPose'+k+i).valueAsNumber),values={p:vals('p'),r:vals('r'),scale:$('#mdScale').valueAsNumber},cams=refCams()
   if(![...values.p,...values.r,values.scale].every(Number.isFinite)||values.scale<=0)return toast('请填写有效的变换，比例必须大于零')
   if(cams.some(c=>c.locked))return toast('组内存在锁定机位')
   const next=transformGroup(cams,values)
   api.remember('校正空间参考组')
   cams.forEach((c,i)=>Object.assign(c,next[i]))
   api.closeDialog();api.refreshScene()
 }
 const properties=createProperties(api,ops,{num,fold,act})
 function extra(n,k){
   if(k==='splatCamera')return '<p class="note">全景球记录空间中的采集站位。</p>'
   if(k==='group')return row('直接子项','<b>'+G.children(list(),n.id).length+'</b>')+act('ungroup','解散分组','folder-open')
   if(k==='instance')return act('select:'+n.sourceId,'编辑来源 · '+h(node(n.sourceId)?.name),'link')
   if(k==='import')return scalar('unit','导入倍率',n.unitScale||1)+act('replaceFile','替换文件…','replace')
   if(k==='curvePoint')return act('point:after','在后面添加点','plus')+(node(n.parentId)?.kind==='curve'?act('branch','从此处分支','spline'):'')
   if(k==='curve')return !n.closed?act('offsetCurve','偏移复制…','copy'):''
   if(n.kind==='wall')return (n.capOnly?'':'<div class="mdPair">'+act('make:door','添加门','door-open')+act('make:window','添加窗','grid-2x2')+'</div>')
   if(k==='terrain')return act('terrain','塑造地表…','mountain')
   return ''
 }
 function html(){
   if(S().selection.type==='object')return referenceInspector()
   const n=current()
   if(!n)return '<p class="empty">选择场景物体</p>'
   const ns=list(),sel=chosen(),many=sel.length>1,locked=ops.selected().some(p=>!ops.editable(p))
   const geom=G.typeOf(n),sourceCount=ns.filter(x=>x.sourceId===n.id).length
   const nm=many?'已选 '+sel.length+' 项':h(n.name)
   const main='<section class="ins mdProps"><div class="insTitle">'+icon(n.kind==='group'?'folder':'box',15)+'<b class="trim">'+nm+'</b>'+gap+
    (!many?ib('md:rename:'+n.id,'pencil','重命名物体','',13):'')+ib('md:menu:'+n.id,'ellipsis','对象操作','',15)+'</div>'+
    '<div class="mdPair">'+btn('md:focus:'+n.id,icon('focus',14)+'聚焦','','sub')+btn('md:solo',icon('circle-dot',13)+(S().modelSolo?.includes(n.id)?'退出 Solo':'Solo'),'','sub')+'</div></section>'
   const props=properties.html(ns,sel)
   const multi=many?fold('多项编辑',
      act('join','将所选编组','folder-plus')+act('boolean','布尔组合…','blend')+act('arrange','排列物体…','grid-3x3')+act('link','链接到当前来源…','link')):''
   const linked=!many&&(n.sourceId||sourceCount)?fold('实例',row('已关联','<b>'+(1+ns.filter(q=>q.sourceId===(n.sourceId||n.id)).length)+' 个关联部分</b>')+
      (n.kind==='instance'?act('detach','分离此部件','link-2'):''),true,'instance'):''
   const tools=(!many?extra(n,geom):'')+(n.kind!=='window'?act('resetTransform','重置变换','rotate-ccw'):'')
   return '<div class="mdPanel">'+main+'<fieldset '+(locked?'disabled':'')+'>'+props+properties.modifiers.html(n)+linked+multi+
     (tools?fold('对象操作',tools,false,'extra'):'')+'</fieldset></div>'
 }

 function field(n,k,v){
  const setter=n.kind==='window'?'setOpeningParameters':n.kind==='curve'?'setCurveParameters':n.kind==='curvePoint'?'setCurvePoint':'setWallParameters'
  const a=typeof v==='boolean'?v:['align','profile','corner','trim','lattice','parapet'].includes(k)?v:+v
  if(['floor','ceiling'].includes(k))return {action:'setSlab',slab:k,enabled:v}
  if(k==='trim'||k==='trimTop')return {action:'setWallTrim',slab:k==='trim'?'floor':'ceiling',kind:v}
  if(k==='floorThickness'||k==='ceilingThickness')return {action:'setSlab',slab:k==='floorThickness'?'floor':'ceiling',enabled:true,thickness:+v}
  if(k==='parapet')return {action:'setWallParapet',...(v==='off'?{enabled:false}:{enabled:true,style:v})}
  if(k==='parapet.height')return {action:'setWallParapet',height:+v}
  if(k==='repeatMode')return {action:setter,repeat:{enabled:true,mode:v}}
  if(k==='cap')return {action:'setRoofParameters',enabled:v}
  if(k==='lattice')return {action:setter,lattice:v==='off'?{enabled:false}:{enabled:true,style:v}}
  if(['frame','repeat','revolve'].includes(k))return {action:setter,[k]:{enabled:v}}
  if(k.includes('.')){
    const [object,key]=k.split('.')
    return {action:setter,[object]:{[key]:a}}
  }
  return {action:setter,[k]:a}
 }
 function edit(kind,k,v,axis){
  const n=current();if(!n)return
  const roots=guard()
  if(kind==='xf'&&!Number.isFinite(+v))throw Error('请输入数字')
  run('编辑 '+n.name,ns=>{
    const dest=G.indexOf(ns,n.id)
    if(kind==='xf'){
      const i=+axis,value=k==='rotation'?rad(+v):+v
      if(k==='scale'&&Math.abs(value)<1e-5)throw Error('缩放不能为零')
      const change=value-n[k][i]
      for(const c of roots){
        const selected=G.indexOf(ns,c.id)
        if(selected.kind==='curvePoint'){
          if(k!=='position')continue
          const p=selected.position.slice();p[i]+=change
          G.changeBuild(ns,selected,{action:'setCurvePoint',position:p})
        }else{
          selected[k][i]+=change
          if(k==='scale'&&Math.abs(selected[k][i])<1e-5)throw Error('不能把任一轴缩放到零')
        }
      }
    }else if(kind==='unit'){
      if(!(Number(v)>0))throw Error('导入倍率需大于零')
      dest.scale=dest.scale.map(x=>x*(+v)/(dest.unitScale||1));dest.unitScale=+v
    }else if(kind==='param'){
      const f=G.shapeInfo(dest,ns).find(y=>y.key===k)
      if(!f)throw Error('该字段已不再适用')
      const val=typeof f.value==='number'?Number(v):cast(v,f.value)
      if(typeof val==='number'&&!Number.isFinite(val))throw Error('请输入有效数值')
      G.changeShape(ns,dest,{action:'setShapeParameters',parameters:{[k]:val}})
      G.indexOf(ns,n.id).presetIndex=null
    }else if(kind==='build'){
      G.changeBuild(ns,dest,field(dest,k,v))
    }else if(kind==='roof'){
      const op={action:'setRoofParameters'}
      if(k==='preset'){if(v==='')return false;op.preset=G.presetName('roof',+v)}
      else if(k==='tiles')op.tiles=v==='off'?{enabled:false}:{kind:v,enabled:true}
      else op[k]=k==='form'?v:+v
      G.changeBuild(ns,dest,op);G.indexOf(ns,n.id).roofPreset=k==='preset'?+v:null
    }else if(kind==='preset'){
      if(v==='')return false
      G.changeShape(ns,dest,{action:'setShapePreset',preset:G.presetName(G.typeOf(n),+v)})
      G.indexOf(ns,n.id).presetIndex=+v
    }else if(kind==='label')dest.semanticLabel=v.trim()
    else if(kind==='toggle')dest[k]=v
    else return false
  },{activate:false})
 }
 const numField=(id,label,v,attrs='')=>api.formInput('mdF'+id,label,v,'type="number" step="any" '+attrs)
 const fnum=k=>{
    const el=$('#mdF'+k)
    if(!el?.checkValidity()||!Number.isFinite(el.valueAsNumber)){el?.reportValidity();throw Error('请填写有效数字')}
    return el.valueAsNumber
 }
 const selector=(id,label,items,value)=>row(label,sel('md:form:'+id,label,items,value))
 const value=k=>$('[data-input="md:form:'+k+'"]').value
 const pair=(...rows)=>'<div class="mdFormPair">'+rows.join('')+'</div>'
 const fx=(k,title,body,txt='应用')=>api.showDialog('md'+k,title,body,api.ok('md:apply:'+k,txt),'mdDialog')
 const scatter=createScatterForm(api,ops,{pair,numField,selector,value,fnum,fold,fx,act})
 function dialog(k){
   const n=current();if(!n)return
   guard()
   const ns=list()
   if(k==='scatter')return scatter.open(ns,n)
   if(k==='boolean'){
     const roots=ops.selected(),g=G.indexOf(ns,n.parentId)
     if(roots.length>1)return fx(k,'布尔组合','<p class="note">以列表中第一个物件为主体，其他物件作为操作体。可解散组合，继续独立编辑。</p>'+selector('role','运算方式',options({union:'合并',cut:'切割',intersect:'相交'}),'cut'),'创建组合')
     if(n.boolean)return fx(k,'布尔组合',G.children(ns,n.id).map((v,i)=>selector('role'+i,h(v.name),options({none:'无',union:'合并',cut:'切割',intersect:'相交'}),v.csg||'none')).join('')+act('ungroup','解散布尔组','folder-open'))
     if(!g?.boolean)return api.rightHTML()
     return fx(k,'布尔角色',selector('role','运算方式',options({none:'无',union:'合并',cut:'切割',intersect:'相交'}),n.csg||'none'))
   }
   if(k==='arrange')return fx(k,'排列选中物体',selector('arrange','排列方式',options({line:'直线',grid:'网格',circle:'圆周',arc:'圆弧'}),'line')+
     pair(numField('step','间距或半径（米）',2,'min="0.01"'),numField('cols','网格列数',Math.ceil(Math.sqrt(chosen().length)),'min="1"'))+
     pair(numField('heading','方向（°）',0),numField('span','弧度范围（°）',180,'min="1" max="360"')))
   if(k==='link'){
      const others=ops.selected().filter(o=>o.id!==n.id)
      if(!others.length||n.kind==='instance'||others.some(o=>G.children(ns,o.id).length||ns.some(x=>x.sourceId===o.id)))return toast('请选择可独立替换的物件，最后选择一个原生来源。')
      return fx(k,'链接到「'+n.name+'」','<p>将用来源模型替换其余 '+others.length+' 个物件的几何，保留各自的变换。</p>','替换并链接')
   }
   if(k==='offsetCurve')return fx(k,'偏移复制',numField('distance','沿水平方向偏移（米）',.5)+'<p class="note">闭合曲线正值向外、负值向内；开放曲线按法向偏移。</p>')
   if(k==='curveWidth'||k==='roofCurve')return curves.open(k==='roofCurve')
   if(k==='terrain')return fx(k,'地形雕刻',selector('kind','笔刷',options({raise:'抬高',lower:'降低',flatten:'平整',terrace:'阶梯'}),'raise')+
    pair(numField('x','局部 X',0),numField('z','局部 Z',0))+
    pair(numField('radius','半径（米）',Math.max(1,(n.params.radiusBottom||1)/6),'min="0.001"'),numField('height','高度（米）',2))+
    (n.stamps?.length?act('clearStamps','清除全部雕刻','rotate-ccw'):''))
 }
 function apply(k){
  const n=current()
  if(!n)return
  const roots=guard()
  if(k==='boolean'&&roots.length>1){const role=value('role');ops.join(true,role);api.closeDialog();return}
  run('调整建模参数',ns=>{
   const dest=G.indexOf(ns,n.id)
   if(k==='boolean'){
     if(dest.boolean)G.children(ns,dest.id).forEach((c,i)=>{const v=value('role'+i);if(v==='none')delete c.csg;else c.csg=v})
     else {const role=value('role');if(role==='none')delete dest.csg;else dest.csg=role}
   }
   if(k==='scatter')scatter.read(ns,dest)
   if(k==='link'){
    for(const item of roots.filter(v=>v.id!==n.id)){
      const clone={...G.canon('instance',item.name,item.position),id:item.id,sourceId:n.id,rotation:item.rotation,scale:item.scale,parentId:item.parentId}
      ns[ns.findIndex(v=>v.id===item.id)]=clone
    }
   }
   if(k==='arrange'){
    const points=roots.map(r=>new T.Vector3().setFromMatrixPosition(G.world(ns,r)))
    const center=points.reduce((a,p)=>a.add(p),new T.Vector3()).divideScalar(points.length)
    const a=value('arrange'),cols=Math.round(fnum('cols')),d=fnum('step'),angle=rad(fnum('heading')),arc=rad(fnum('span'))
    for(const [i,it] of roots.entries()){
     let v=new T.Vector3(),n=G.indexOf(ns,it.id)
     if(a==='line')v.x=(i-(roots.length-1)/2)*d
     else if(a==='grid')v.set((i%cols-(Math.min(cols,roots.length)-1)/2)*d,0,(Math.floor(i/cols)-(Math.ceil(roots.length/cols)-1)/2)*d)
     else{let theta=a==='arc'?arc*(i/Math.max(1,roots.length-1)-.5):Math.PI*2*i/roots.length;v.set(d*Math.cos(theta),0,d*Math.sin(theta))}
     v.applyAxisAngle(new T.Vector3(0,1,0),angle).add(center)
     G.applyWorld(ns,n,G.world(ns,n).setPosition(v))
    }
   }
   if(k==='offsetCurve'){
    const d=fnum('distance');if(!d)throw Error('偏移量不能为零')
    const {copies,roots}=G.duplicates(ns,[n.id])
    const p=copies.filter(o=>o.kind==='curvePoint').map(o=>G.v3(o.position))
    const area=p.reduce((a,v,i)=>a+v.x*p[(i+1)%p.length].z-v.z*p[(i+1)%p.length].x,0)
    copies.filter(o=>o.kind==='curvePoint').forEach((o,i)=>{
      const a=p[i-1]||(n.closed?p.at(-1):p[i]),b=p[i+1]||(n.closed?p[0]:p[i])
      o.position=p[i].clone().addScaledVector(new T.Vector3(b.z-a.z,0,a.x-b.x).normalize(),d*(area<0?-1:1)).toArray()
    })
    ns.push(...copies);return roots
   }
   if(k==='terrain'){
    const stamp={kind:value('kind'),at:[fnum('x'),fnum('z')],radius:fnum('radius'),height:fnum('height')}
    if(stamp.kind==='terrace')stamp.steps=4
    G.changeShape(ns,dest,{action:'setTerrainStamps',stamps:[...(dest.stamps||[]),stamp]})
   }
  })
  api.closeDialog()
  if(k==='scatter'){
   const count=find(n.id)?.userData.placed??0
   toast(count?'已放置 '+count+' 件':'没有符合条件的落点，请检查贴面目标和筛选范围')
  }
 }
 function handle(a,b,c,e){
   if(properties.action(a,b,c,e)||scatter.handle(a,e))return true
   if(a==='graph')return curves.act(b,c,e),true
   if(a==='groupPose')return referenceDialog(),true
   if(a==='applyPose')return applyReference(),true
   if(a==='apply')return apply(b),true
   if(a==='collider'||a==='seeInside')return properties.modifiers.action(a==='collider'?'useCollider':a)
   if(a==='clearRepeat'){run('清除建模效果',ns=>{delete G.indexOf(ns,current().id)[b]});api.closeDialog();return true}
   if(a==='clearStamps'){run('清除地形雕刻',ns=>G.changeShape(ns,G.indexOf(ns,current().id),{action:'setTerrainStamps',stamps:[]}));api.closeDialog();return true}
   if(a==='buildBool'){
    const n=current()
    let v=b==='repeat'?!!n.array:b==='hole'?n.hole!==false:!!n[b]
    edit('build',b,!v);return true
   }
   if(['arrange','scatter','boolean','link','terrain','curveWidth','roofCurve','offsetCurve'].includes(a))return dialog(a),true
   return false
 }
 function inputEvent(el,e,kind,k,axis){
   if(properties.inputEvent(el,e,kind,k,axis))return true
   if(kind==='profile'){if(e.type==='change')curves.input(+k,axis,el.valueAsNumber);return true}
   if(kind==='form'){scatter.refresh(k);return true}
   if(kind==='floor'){
    const alpha=+el.value/100,u=U()
    if(u.layer==='plan')u.blueprint.grid=alpha
    else u.geometry.grid=u.grid=alpha
    el.nextElementSibling.textContent=el.value+'%';api.redraw();return true
   }
   if(e.type!=='change')return true
   if(el.type==='number'&&(!Number.isFinite(el.valueAsNumber)||!el.checkValidity())){api.rightHTML();toast('请输入有效数值');return true}
   if(['param','xf','build','unit','preset','roof','label'].includes(kind)){edit(kind,k,el.value,axis);return true}
   return false
 }
 function init(){
   curves.init();properties.init()
   document.addEventListener('toggle',e=>{if(e.target.dataset?.fold&&e.target.isConnected)folded.set(e.target.dataset.fold,e.target.open)},true)
 }
 return {html,handle,inputEvent,referenceInspector,refCams,edit,init,properties}
}
