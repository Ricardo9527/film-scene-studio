// Real descriptor -> real offline setter -> geometry / native archive.
// This test stays independent of the inspector markup so it can exercise
// conditional controls across many combinations of a room and its openings.
import assert from 'node:assert/strict'
import {bundle,checksum} from './model-run.mjs'
const {G,N,P,C,A}=await bundle("export * as G from './modelGeometry.js';export * as N from './modelNative.js';export * as P from './modelProperties.js';export * as C from './constructionFields.js';export * as A from './modelArchive.js'")
const copy=structuredClone
let ns,ids,ctx={},coverage=new Set()
const item=()=>G.indexOf(ns,ids[0])
const fields=(nodes=ns)=>P.sectionsFor(nodes,ids,ctx).flatMap(function each(s){return [...s.fields,...(s.sections||[]).flatMap(each)]})
const read=(key,nodes=ns)=>fields(nodes).find(x=>x.id===key)
const value=key=>read(key)?.value
function setup(kind){
 ns=G.construct(['window','curvePoint'].includes(kind)?'room':kind,[0,0,0])
 ids=[(ns.find(row=>row.kind===kind)||ns[0]).id]
}
function write(key,v,operation='change'){
 // A drag previews on its own immutable copy. Commit calls the original
 // change and commit pair on a separate draft, as in the integrated page.
 const before=ns,preview=copy(before)
 const f=read(key,preview)
 assert.ok(f,'missing '+key)
 assert.ok(!f.disabled,'disabled '+key)
 if(operation==='change')f.onChange?.(v)
 ns=copy(before)
 const committed=read(key)
 if(operation==='clear')committed.onClear()
 else if(operation==='alt')committed.toggle.onChange(v)
 else{
  committed.onChange?.(v)
  committed.onCommit?.(v)
  if(key==='curveRoadWidth'||key==='landform.0.height')assert.deepEqual(preview,before,key+' 原生字段仅在提交时写入')
  else if(f.onChange&&f.onCommit)assert.deepEqual(JSON.parse(JSON.stringify(ns)),JSON.parse(JSON.stringify(preview)),key+' preview vs commit')
 }
 coverage.add(key)
 return before
}
const signature=(root=ns[0])=>{
 const geo=G.solid(root,ns)
 if(!geo)return [null,0]
 assert.ok(geo.attributes.position.array.every(Number.isFinite))
 return [checksum(geo),geo.attributes.position.count]
}
function changes(key,v){
 const before=signature()
 write(key,v)
 const after=signature()
 assert.notEqual(before[0],after[0],key+' had no geometric effect')
 return after[1]
}
async function roundtrip(){
 const payload=await A.writeChisel({models:ns})
 return A.readChisel(payload,'构造回读')
}
try {
 const fetch=globalThis.fetch
 globalThis.fetch=()=>{throw Error('离线地貌不应发起网络请求')}
 try{assert.equal(await N.prepareTerrain(),true)}finally{globalThis.fetch=fetch}
 setup('room')
 changes('wallHeight',4.1)
 assert.equal(item().height,4.1)
 changes('wallThickness',.5)
 assert.equal(item().thickness,.5)
 changes('wallTopWidth',64);assert.equal(item().topWidth,.64)
 changes('wallBulge',-25);assert.equal(item().bulge,-.25)
 changes('wallBulgeHeight',38);assert.equal(item().bulgeHeight,.38)
 write('wallBulgeCurve','arc');assert.equal(item().bulgeCurve,'arc')
 write('wallHeightMode','world');assert.equal(read('wallHeight').min,-100)
 write('wallHeightMode','relative');assert.ok(read('wallHeight').min>=0)
 write('wallAlign','inside');write('wallTaperSide','outside')
 assert.equal(item().align,'inside');assert.equal(item().taperSide,'outside')
 write('wallGrounded',true);assert.ok(item().grounded)
 write('aligned',false);assert.equal(item().aligned,false)
 setup('room')
 changes('wall-parapet-style','square')
 assert.ok(read('wall-parapet-merlonHeight'))
 changes('wall-parapet-height',1.35);assert.equal(item().parapet.height,1.35)
 write('wall-parapet-style','plain');assert.equal(read('wall-parapet-merlonHeight'),undefined)
 write('wall-parapet-style','none');assert.ok(!item().parapet)
 changes('room-floor',false);assert.equal(item().floor,undefined);assert.ok(!read('room-floor-thickness'))
 changes('room-floor',true);changes('room-floor-thickness',.45)
 assert.equal(item().floor.thickness,.45)
 changes('room-floor-trim','molding')
 changes('room-floor-trim-height',.24)
 assert.equal(item().floorTrim.kind,'molding')
 write('room-floor-trim','none');assert.equal(item().floorTrim,undefined)
 changes('room-ceiling-trim','chamfer');assert.equal(item().ceilingTrim.kind,'chamfer')
 changes('room-ceiling',false);assert.equal(item().ceiling,undefined)
 write('closed',false);assert.ok(!read('room-floor'));write('closed',true)
 assert.equal(item().floor.thickness,.45)
 console.log('PASS 墙体形变、围合、地板、顶板、交接处与城垛')
 setup('room')
 changes('room-cap-overhang',1.2);assert.equal(item().cap.overhangEave,1.2)
 changes('room-cap-pitch',1.15);assert.equal(item().cap.pitch,1.15)
 changes('room-cap-ridge-angle',90);assert.equal(item().cap.ridgeAngle,90)
 changes('room-cap-end-kind','half')
 changes('room-cap-edge','fillet');write('room-cap-edge-size',.05)
 write('room-cap-slope-kind','custom');assert.ok(read('room-cap-slope-curve'))
 changes('room-cap-preset','Shed')
 assert.equal(item().cap.form,'shed')
 write('room-cap',false);assert.ok(!read('room-cap-pitch'))
 write('room-cap',true);assert.ok(read('room-cap-pitch'))
 setup('roof')
 assert.ok(!read('wallHeight'));assert.ok(read('room-cap-height'))
 changes('room-cap-height',2);assert.ok(Math.abs(value('room-cap-height')-2)<1e-8)
 setup('room')
 const tileStats=[signature()[1]]
 tileStats.push(changes('room-cap-tiles','barrel'))
 tileStats.push(changes('room-cap-tiles-detail','final'))
 tileStats.push(changes('room-cap-tiles-detail','pieces'))
 assert.equal(new Set(tileStats).size,4)
 assert.equal((await roundtrip()).find(n=>n.kind==='wall').cap.tiles.detail,'pieces')
 console.log('PASS 屋顶形体、坡面与屋瓦 · 无瓦、草稿、精细、逐片顶点',tileStats.join('/'))
 setup('window')
 const initial=signature()
 write('windowDoor',false);assert.equal(item().door,false)
 changes('windowStation',1.2);assert.equal(item().station,1.2)
 changes('windowWidth',1.24);changes('windowHeight',1.38);changes('windowSill',.72)
 assert.equal(item().absolute,true);assert.equal(item().sill,.72)
 changes('windowCorner','fillet');assert.ok(read('windowCornerSize'))
 write('windowCornerUnits','absolute');assert.equal(item().rect.sizeMode,'absolute')
 changes('windowType','roundedArch')
 assert.equal(item().type,'roundedArch');assert.ok(read('windowArch_rise')&&read('windowCorner'))
 changes('windowFrame',true);changes('windowFrameWidth',.14);changes('windowFrameDepth',.2)
 write('windowFrameSide','inner');assert.equal(item().frame.side,'inner')
 changes('windowLattice',true);changes('windowLatticeStyle','diamond')
 assert.equal(item().lattice.style,'diamond')
 changes('windowRepeat',true);changes('windowRepeatCount',5);assert.equal(item().array.count,5)
 changes('windowRepeatRange',[10,80]);assert.deepEqual(item().array.range,[.1,.8])
 write('windowRepeatMode','spacing');assert.ok(read('windowRepeatSpacing'));assert.ok(!read('windowRepeatCount'))
 changes('windowRepeatSpacing',1.8)
 const saved=(await roundtrip()).find(n=>n.kind==='window'&&n.lattice?.style==='diamond')
 assert.ok(saved);assert.equal(saved.frame.side,'inner');assert.equal(saved.array.spacing,1.8)
 assert.notEqual(signature()[0],initial[0])
 console.log('PASS 门窗开口、转角、窗框、格栅、数量与间距、归档')
 setup('curve')
 changes('tubeRadius',.2);assert.equal(item().tube.radius,.2)
 changes('tubeSegments',12);assert.equal(item().tube.radialSegments,12)
 changes('tubeWall',.05);assert.equal(item().tube.thickness,.05)
 changes('tubeLeaves',6);assert.equal(item().tube.leaves,6)
 changes('tubeLeafSize',.34);changes('tubeLeafSpread',.6);changes('tubeLeafSide',45)
 changes('tubeCapStart','filled');assert.equal(value('tubeCapStart'),'filled')
 write('tubeLeaves',0);assert.ok(!read('tubeLeafSize'))
 write('tubeWall',0);assert.ok(!read('tubeCapStart'))
 changes('tubeTwist',[0,90]);assert.deepEqual(value('tubeTwist'),[0,90])
 assert.ok(!read('tubeWall'));assert.ok(!read('tubeLeaves'))
 changes('tubeAcross',[1,2]);changes('tubeUp',[1,1.5])
 write('curveGrounded',true);assert.ok(item().grounded)
 write('curveRoad','road');assert.equal(item().road.kind,'road')
 write('curveRoadWidth',4);write('curveRoadConform','grade')
 assert.deepEqual(item().road,{kind:'road',conform:'grade',width:4})
 write('curveRoad','off');assert.equal(item().road,undefined)
 changes('revolve',true);assert.ok(read('revolveSides'));assert.ok(!read('tubeRadius'))
 changes('revolveSides',7);assert.equal(item().revolve.sides,7)
 write('revolve',false)
 assert.deepEqual(value('tubeTwist'),[0,90])
 const after=(await roundtrip()).find(n=>n.kind==='curve')
 assert.equal(after.tube.twist[1].degrees,90);assert.equal(after.tube.aspect[1].across,2)
 console.log('PASS 管壁和叶片实际几何、端口、扭转与截面参数、旋转成型、恢复旧值')
 setup('curve')
 item().tube.width=[{x:0,y:.65},{x:.5,y:1},{x:1,y:.75}]
 write('closed',true);assert.deepEqual(item().tube.width,[{x:0,y:.65},{x:.5,y:1}])
 const guide=G.construct('curve',[0,0,0]);guide[0].closed=true
 ns.push(...guide)
 const sampling={purpose:'tubeSection',nodeIds:ids}
 assert.throws(()=>C.sampleTubeSection(ns,sampling,ids[0]),/闭合曲线/)
 assert.ok(C.sampleTubeSection(ns,sampling,guide[0].id))
 assert.equal(item().tube.section,guide[0].id)
 assert.ok(!read('tubeRadius'))
 write('tubeSection',null,'clear');assert.equal(item().tube.section,undefined)
 assert.ok(read('tubeRadius'))
 C.sampleTubeSection(ns,{...sampling,purpose:'tubeSectionEnd'},guide[0].id)
 assert.equal(item().tube.sectionEnd,guide[0].id)
 write('tubeSectionEnd',null,'clear');assert.ok(!item().tube.sectionEnd)
 ctx={setTubeWidthEditor(mode){ctx.tubeWidthEditor=mode}}
 write('tubeWidthBy','curve')
 assert.equal(value('tubeWidthBy'),'curve');assert.ok(read('tubeWidthCurve'))
 write('tubeWidthBy','stops');assert.ok(read('radiusControlRows'))
 ctx={}
 setup('curvePoint')
 changes('cornerRadius',.3)
 assert.equal(ns.filter(n=>n.kind==='curvePoint'&&n.radius===.3).length,4)
 write('cornerRadius',true,'alt')
 assert.equal(ns.filter(n=>n.kind==='curvePoint'&&n.chamfer===true).length,4)
 write('pointKind','point');assert.ok(!read('cornerRadius'));assert.ok(read('tension'))
 changes('tension',.83);assert.equal(item().tension,.83)
 write('corner','out');assert.equal(item().corner,'out')
 console.log('PASS 闭合点去重、截面采样与清除、编辑器切换、等半径联动和控制点张力')
 setup('room')
 const second=G.construct('room',[8,0,0]);second[0].height=5
 ns.push(...second);ids.push(second[0].id)
 assert.equal(value('wallHeight'),'mixed')
 write('wallThickness',.36)
 assert.equal(item().height,3);assert.equal(G.indexOf(ns,ids[1]).height,5)
 assert.ok(ids.every(id=>G.indexOf(ns,id).thickness===.36))
 ids=ns.filter(n=>n.kind==='window').map(n=>n.id)
 write('windowWidth',1.28)
 assert.ok(ids.every(id=>G.indexOf(ns,id).width===1.28))
 console.log('PASS 跨房间多选保持未编辑属性')
 // Follow each original select callback and read the resulting shape, not just its labels.
 let presets=0
 for(const [k,count] of [['tree',46],['terrain',12],['dome',10]]){
  ns=G.construct(k,[0,0,0],0);ids=[ns[0].id]
  const key=k+'Preset'
  const options=read(key).options.filter(o=>o.value!=='custom')
  assert.equal(options.length,count)
  for(const opt of options){
   write(key,opt.value)
   assert.equal(value(key),opt.value)
   for(const f of fields())for(const label of [f.label,f.description,...(f.options||[]).map(o=>o.label)]){
    if(typeof label==='string')assert.doesNotMatch(label,/^(?:props|chrome|shapes|lattice|shared|head)\./)
   }
   presets++
  }
 }
 assert.equal(presets,68)
 ns=G.construct('tree',[0,0,0],10);ids=[ns[0].id]
 const pine=signature()
 write('treePreset','Coconut palm')
 assert.notEqual(signature()[0],pine[0]);assert.equal(value('treePreset'),'Coconut palm')
 changes('height',7);assert.equal(item().params.height,7)
 console.log('PASS 树木、地形与穹顶共 68 项预设读写及中文词典，树参数更新几何')
 ns=G.construct('terrain',[0,0,0],0);ids=[ns[0].id]
 const base=signature()
 G.changeShape(ns,item(),{action:'setTerrainFeatures',features:[{id:'ridge',kind:'mesa',at:[0,0],radius:1.4,height:1.8,sides:8,shading:'soft',rubble:{amount:.08}}]})
 const detailed=signature()
 assert.notEqual(detailed[0],base[0])
 const tall=changes('landform.0.height',2.5)
 assert.equal(item().terrainFeatures.features[0].height,2.5)
 G.changeShape(ns,item(),{action:'setTerrainStamps',stamps:[{kind:'terrace',at:[-1.1,0],radius:.9,height:.6,falloff:.3,steps:4}]})
 changes('stamp-0-height',1.3)
 write('stamp-0-kind','raise')
 assert.equal(item().stamps[0].kind,'raise')
 const restore=(await roundtrip()).find(n=>n.kind==='shape')
 assert.equal(restore.terrainFeatures.features[0].height,2.5)
 assert.equal(restore.stamps[0].kind,'raise')
 console.log('PASS 原生地貌 WASM 完全离线执行、印章、读回 · 基础/增加平顶山/调高顶点',base[1],detailed[1],tall)
 ns=[...G.construct('terrain',[0,0,0],0),...G.construct('curve',[0,0,0],null,[[-8,0,-6],[0,0,0],[7,0,6]])]
 ids=[ns[1].id]
 const beforeRoad=signature()
 changes('curveRoad','road');changes('curveRoadWidth',2)
 assert.equal(ns[0].params.roadBeds,undefined)
 changes('curveRoadConform','follow')
 assert.deepEqual(signature(),beforeRoad)
 const grp=G.canon('group','测试融合')
 ns=[grp,...[0,.5].map(x=>({...G.construct('box',[x,0,0])[0],parentId:grp.id}))]
 ids=[grp.id]
 assert.equal(N.needsCSG(grp,ns),false)
 write('blendRadius',.2);assert.equal(item().blendRadius,.2)
 assert.equal(N.needsCSG(item(),ns),true);assert.ok(signature()[1]>0)
 write('blendRadius',0);assert.equal(N.needsCSG(item(),ns),false)
 console.log('PASS 道路影响当地地形及融合组启停 · 共验证 '+coverage.size+' 个可写字段')
}catch(e){console.error(e.message,e.stack?.split('\n').slice(0,8).map(l=>l.slice(-150)));process.exitCode=1}
