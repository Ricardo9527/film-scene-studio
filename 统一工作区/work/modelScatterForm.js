import * as G from './modelGeometry.js'
export function createScatterForm(api,ops,form){
 const {$,btn,ib,icon,toastMsg:toast}=api
 const {pair,numField:num,selector:pick,value,fnum,fold,fx,act}=form
 const pct=n=>Number((100*n).toFixed(4))
 const percent='min="0" max="100"'
 const angle='min="0" max="90"'
 const pointRow=(x,density,scale)=>'<div class="mdSlopeRow">'+
   '<input data-slope="x" type="number" step="any" aria-label="坡度（度）" min="0" max="90" value="'+x+'">'+
   '<input data-slope="density" type="number" step="any" aria-label="保留率（百分比）" min="0" max="100" value="'+pct(density)+'">'+
   '<input data-slope="scale" type="number" step="any" aria-label="缩放（百分比）" min="0.1" max="1000" value="'+pct(scale)+'">'+
   ib('md:slopeRemove','x','移除坡度点','',13)+'</div>'
 function at(rows,x){
  if(!rows?.length)return 1
  const k=rows.findIndex(r=>r.x>=x)
  if(k<=0)return rows[k===0?0:rows.length-1].y
  const a=rows[k-1],b=rows[k]
  return a.y+(b.y-a.y)*(x-a.x)/(b.x-a.x)
 }
 function slopes(g){
  const d=g.densityBySlope,s=g.scaleBySlope
  const keys=Array.from(new Set([...(d||[]),...(s||[])].map(p=>p.x))).sort((a,b)=>a-b)
  if(!keys.length)keys.push(0,45,90)
  return '<div class="mdSlopeLabels"><span>坡度 °</span><span>保留 %</span><span>缩放 %</span><span></span></div>'+
   '<div id="mdSlopeRows">'+keys.map(x=>pointRow(x,at(d,x),at(s,x))).join('')+'</div>'+
   btn('md:slopeAdd',icon('plus',13)+'添加坡度点','','sub wide')+
   '<p class="note">相邻点之间线性插值。固定数量的区域散布会在可用位置补点。</p>'
 }
 function readSlopes(){
   const rows=[...document.querySelectorAll('#mdSlopeRows .mdSlopeRow')].map(r=>{
    const v={}
    for(const el of r.querySelectorAll('input')){
      if(!el.checkValidity()||!Number.isFinite(el.valueAsNumber))throw Error('请填写有效的坡度、保留率和缩放')
      v[el.dataset.slope]=el.valueAsNumber
    }
    return v
   }).sort((a,b)=>a.x-b.x)
   if(rows.some((v,i)=>i&&rows[i-1].x>=v.x))throw Error('坡度曲线中存在重复角度')
   return rows
 }
 function handle(a,e){
   if(a==='slopeRemove'){
     if(document.querySelectorAll('#mdSlopeRows .mdSlopeRow').length<3)toast('请至少保留两个坡度点')
     else e.target.closest('.mdSlopeRow')?.remove()
     return true
   }
   if(a!=='slopeAdd')return false
   const rows=readSlopes()
   let gap=-1,point
   for(let i=1;i<rows.length;i++){
    const p=rows[i-1],q=rows[i]
    if(q.x-p.x>gap){gap=q.x-p.x;point={x:(p.x+q.x)/2,density:(p.density+q.density)/2,scale:(p.scale+q.scale)/2}}
   }
   rows.push(point);rows.sort((a,b)=>a.x-b.x)
   $('#mdSlopeRows').innerHTML=rows.map(p=>pointRow(p.x,p.density/100,p.scale/100)).join('')
   return true
 }
 function open(ns,n){
   const available=ns.filter(o=>['curve','wall'].includes(o.kind)&&o!==n&&!o.camPath&&!G.chain(ns,o).includes(n))
   const s=n.scatter||{},g=s.ground||{}
   const targets=[...available.map(c=>[c.id,c.name]),['newLine','新建路径'],['newArea','新建区域']]
   const supports=ns.filter(o=>o!==n&&!['curvePoint','window','splatCamera'].includes(o.kind)&&!o.scatter&&!G.chain(ns,o).some(p=>p===n||p.scatter))
   const surfaces=[['off','不贴面'],['scene','可见物体与地面'],['meshes','仅可见物体'],['floor','仅地面'],...supports.map(o=>['obj/'+o.id,'物体 · '+o.name])]
   const anch=s.surfaceId?'obj/'+s.surfaceId:s.surface||'off'
   const show=s.area||s.range&&s.range.join(',')!=='0,1'||s.clump
   fx('scatter','散布「'+n.name+'」',pick('curve','路径或区域',targets,s.curve||targets[0][0])+
     pair(pick('area','位置',[['edge','沿路径'],['inside','闭合区域内']],s.area?'inside':'edge'),pick('mode','分布',[['count','固定数量'],['spacing','固定间距']],s.mode||'count'))+
     pair(num('count','数量',s.count??6,'min="1"'),num('spacing','间距（米）',s.spacing??1,'min="0.01"'))+
     pair(num('spread','水平偏移（米）',s.spread??0,'min="0"'),num('lift','高度偏移（米）',s.lift??0))+
     pair(num('spin','随机朝向（°）',s.spin??0,'min="0" max="180"'),num('variance','随机缩放（%）',pct(s.variance??0),'min="0" max="99"'))+
     pair(num('seed','种子',s.seed??42),pick('follow','朝向',[['yes','跟随切线 · 直立'],['full','跟随三维切线'],['no','保持原向']],s.follow===false?'no':s.full?'full':'yes'))+
     fold('范围与聚集',pair(num('start','起始（%）',pct(s.range?.[0]??0),percent),num('end','结束（%）',pct(s.range?.[1]??1),percent))+num('clump','聚集度（%）',pct(s.clump||0),percent),!!show)+
     pick('surface','贴面目标',surfaces,anch)+
     '<div id="mdSurfaceForm" class="mdSurfaceForm">'+
     pair(pick('contact','接触方式',[['snap','底部贴面'],['reach','向下延伸']],s.reach?'reach':'snap'),num('align','跟随法线（%）',pct(g.align||0),percent))+
     num('sink','下沉补偿半径（米）',g.sink||0,'min="0"')+
     fold('坡度、高程与朝向',
      pair(num('slopeMin','最小坡度（°）',g.slope?.min??0,angle),num('slopeMax','最大坡度（°）',g.slope?.max??90,angle))+
      pair(num('heightMin','最低高程（米）',g.height?.min??'','placeholder="不限"'),num('heightMax','最高高程（米）',g.height?.max??'','placeholder="不限"'))+
      pair(num('slopeEdge','坡度渐弱（°）',g.slope?.falloff??0,'min="0"'),num('heightEdge','高程渐弱（米）',g.height?.falloff??0,'min="0"'))+
      pair(num('bearing','坡面朝向（°）',g.facing?.toward??0,'min="0" max="359"'),num('strength','方向权重（%）',pct(g.facing?.strength??0),percent))+
      '<p class="note">北为 −Z，东为 +X。方向权重为 0 时保留所有朝向，100% 时排除背坡和水平面。</p>',!!(g.facing||g.slope||g.height))+
     fold('按坡度控制密度和缩放',slopes(g),false)+'</div>'+
     (n.scatter?act('clearRepeat:scatter','清除散布','x'):''))
   refresh()
 }
 function refresh(key){
   const surface=$('#mdSurfaceForm')
   if(!surface)return
   if(key==='curve'&&value('curve').startsWith('new'))$('[data-input="md:form:area"]').value=value('curve')==='newArea'?'inside':'edge'
   const inside=value('area')==='inside'||value('curve')==='newArea'
   $('[data-input="md:form:area"]').disabled=value('curve')==='newArea'
   for(const k of ['start','end'])$('#mdF'+k).disabled=inside
   $('[data-input="md:form:follow"]').disabled=inside
   $('#mdFcount').disabled=value('mode')!=='count'
   $('#mdFspacing').disabled=value('mode')==='count'
   surface.hidden=value('surface')==='off'
   for(const k of ['align','sink'])$('#mdF'+k).disabled=value('contact')==='reach'
 }
 function read(ns,dest){
   let id=value('curve')
   const closed=value('area')==='inside'||id==='newArea',s=dest.scatter||{}
   if(id==='newLine'||id==='newArea'){
    const origin=G.world(ns,dest).elements.slice(12,15)
    const [path,...ps]=G.construct('curve',origin,null,closed?G.UNIT_PLAN:[[-4,0,0],[0,0,0],[4,0,0]])
    path.closed=closed;path.name=G.names(ns,closed?'散布区域':'散布路径');path.tube.radius=.018;id=path.id
    ns.push(path,...ps)
   }
   const guide=G.indexOf(ns,id)
   if(!guide||closed&&!guide.closed)throw Error('区域散布需要闭合轮廓')
   if(dest.repeat?.radialAxis||dest.repeat?.mirror?.length||dest.sym?.axis!=null||dest.sym?.mirror?.length)throw Error('请先清除对称，再对整个对象散布。')
   const range=closed?[0,1]:[fnum('start')/100,fnum('end')/100]
   if(range[0]>range[1])throw Error('起始位置不能超过结束位置')
   const input=value('surface'),surfaceId=input.startsWith('obj/')?input.slice(4):undefined
   if(surfaceId===id)throw Error('贴面目标不能与散布路径相同')
   const surface=surfaceId?'pick':input,reach=value('contact')==='reach'
   let ground=s.ground
   if(surface!=='off'){
     const slope={min:fnum('slopeMin'),max:fnum('slopeMax'),falloff:fnum('slopeEdge')}
     if(slope.min>slope.max)throw Error('最小坡度不能大于最大坡度')
     const min=$('#mdFheightMin').value===''?null:fnum('heightMin')
     const max=$('#mdFheightMax').value===''?null:fnum('heightMax')
     if(min!==null&&max!==null&&min>max)throw Error('最低高程不能高于最高高程')
     const dots=readSlopes()
     ground={...s.ground,align:reach?0:fnum('align')/100,sink:reach?0:fnum('sink'),slope,
      height:min===null&&max===null?undefined:{min:min??-100000,max:max??100000,falloff:fnum('heightEdge')},
      facing:fnum('strength')?{toward:fnum('bearing'),strength:fnum('strength')/100}:undefined,
      densityBySlope:dots.map(p=>({x:p.x,y:p.density/100})),scaleBySlope:dots.map(p=>({x:p.x,y:p.scale/100}))}
   }
   const next={...s,curve:id,area:closed,range,clump:fnum('clump')/100,mode:value('mode'),count:value('mode')==='count'?Math.round(fnum('count')):s.count??6,
     spacing:value('mode')==='spacing'?fnum('spacing'):s.spacing??1,spread:fnum('spread'),spin:fnum('spin'),variance:fnum('variance')/100,
     seed:Math.round(fnum('seed')),lift:fnum('lift'),follow:value('follow')!=='no',full:value('follow')==='full',surface,surfaceId,ground,reach:surface!=='off'&&reach}
   for(const [k,original] of [['spread','offset'],['spin','rotate'],['variance','scale']])if(next[k]!==s[k])delete next[original]
   dest.scatter=next
 }
 return {open,handle,read,refresh}
}
