import {scatterFrames} from './modelScatter.js'
import {cropCopies} from './modelClip.js'
import {registerWalkScene} from './modelCollision.js'
import * as T from '@film/vendor/three.module.js'
import {base64,toBytes} from './resources.js'
import * as N from './modelNative.js'

export const csgNoBase=ns=>N.noBase(ns)
export const repeatClip=(n,ns)=>N.clipPlanes(n,ns)

export const ids=()=>crypto.randomUUID()
export const shapeTitles={splatCamera:'全景球',box:'长方体',capsule:'胶囊体',cylinder:'圆柱体',dome:'穹顶',spheroid:'椭球体',torus:'圆环体',blob:'团块',tree:'树木',terrain:'地形',curve:'曲线',wall:'墙体',room:'房间',roof:'屋顶',window:'窗',door:'门',group:'空组',instance:'实例',import:'导入网格',curvePoint:'控制点'}
export const treeTitles='橡树|冬季橡树|枫树|幼枫|山杨|柳树|云杉|积雪松|扭叶松|亚洲松|黄山松|意大利柏|绿篱|灌木|主景橡树|巨人柱|桶形仙人掌|龙舌兰|芦荟|石莲花|管风琴仙人掌|苏铁|丝兰|约书亚树|椰子树|扇叶棕榈|酒瓶椰|埃及姜果棕|海枣|大王椰|风车棕榈|桫椤|地被蕨|团块橡树|团块分叉橡树|团块枫树|团块伞形树|团块树丛|团块圆树|团块松树|团块柏树|团块灌木|团块盆景|团块棕榈|团块沙漠棕榈|团块分枝棕榈'.split('|')
export const terrainTitles='丘陵|沙丘|低地|山谷|高原|火山口|穹顶山|尖顶山|古老山峰|古老山脉|冰川山脉|山谷山脉'.split('|')
export const domeTitles='半球|碟形|鼓座|尖顶|洋葱顶|六分尖拱|回廊穹顶|金字塔|圆锥|卵形'.split('|')
export const roofTitles='庑殿|攒尖|双坡|硬山|悬山|半歇山|歇山|复折双坡|孟莎式|钟形|塔顶|庑殿式|悬山式|歇山式|圆锥|凹圆锥|凸圆锥|凸双坡|合掌|卷棚|盝顶|单坡|蝶形|筒拱|交叉拱'.split('|')
export const typeOf=n=>n.kind==='shape'?n.shape:n.kind==='wall'?(n.capOnly?'roof':n.closed?'room':'wall'):n.kind==='window'&&n.door?'door':n.kind
export const canon=(kind,name,position=[0,0,0])=>({id:ids(),name,kind,position,rotation:[0,0,0],scale:[1,1,1],hidden:false,locked:false})
export const v3=v=>new T.Vector3(...v)
export const q3=a=>new T.Quaternion().setFromEuler(new T.Euler(...a))
export const matrixOf=n=>new T.Matrix4().compose(v3(n.position),q3(n.rotation),v3(n.scale))
export const children=(ns,id)=>ns.filter(n=>(n.parentId??null)===(id??null))
export const indexOf=(ns,id)=>ns.find(n=>n.id===id)
export function chain(ns,n){
 const parents=[],seen=new Set([n?.id])
 while(n?.parentId){n=indexOf(ns,n.parentId);if(!n||seen.has(n.id))break;parents.push(n);seen.add(n.id)}
 return parents
}
export const locked=(ns,n)=>n?.locked||chain(ns,n).some(p=>p.locked)
export const protectedTree=(ns,n)=>locked(ns,n)||ns.some(x=>x.locked&&chain(ns,x).includes(n))
export const under=(ns,id)=>ns.filter(n=>n.id===id||chain(ns,n).some(p=>p.id===id))
export const roots=(ns,sel)=>ns.filter(n=>sel.includes(n.id)&&!chain(ns,n).some(p=>sel.includes(p.id)))
export const world=(ns,n)=>chain(ns,n).reduce((m,p)=>m.premultiply(matrixOf(p)),matrixOf(n))
export function applyLocal(n,m){
 const p=new T.Vector3(),q=new T.Quaternion(),s=new T.Vector3()
 m.decompose(p,q,s)
 const reconstructed=new T.Matrix4().compose(p,q,s)
 if(!m.elements.every((a,i)=>Number.isFinite(a)&&Number.isFinite(reconstructed.elements[i])&&Math.abs(a-reconstructed.elements[i])<1e-5*Math.max(1,Math.abs(a)))||Math.abs(s.x*s.y*s.z)<1e-10)
   throw Error('此变换会产生剪切，请先调匀父级缩放。')
 n.position=p.toArray();n.rotation=new T.Euler().setFromQuaternion(q).toArray().slice(0,3);n.scale=s.toArray()
}
export function applyWorld(ns,n,m){
 const parent=indexOf(ns,n.parentId)
 applyLocal(n,parent?world(ns,parent).invert().multiply(m):m)
}
export function reparent(ns,n,parent){
 if(parent&&(parent.kind!=='group'||parent===n||chain(ns,parent).includes(n)))throw Error('请选择不在对象内部的普通组')
 const m=world(ns,n)
 n.parentId=parent?.id;applyWorld(ns,n,m)
}
export function duplicates(ns,selection,offset=[0,0,0],preserveName=false){
 const tops=roots(ns,selection)
 const subtree=tops.flatMap(n=>under(ns,n.id))
 const remap=new Map(subtree.map(n=>[n.id,ids()]))
 const copies=structuredClone(subtree)
 const remapValue=id=>remap.get(id)??id
 for(let n of copies){
   let top=tops.some(t=>t.id===n.id)
   n.id=remapValue(n.id)
   if(top){
     if(!preserveName)n.name+=' 副本'
     n.position=n.position.map((v,i)=>v+offset[i])
     n.locked=false
   }
   if(n.parentId)n.parentId=remapValue(n.parentId)
   if(n.sourceId)n.sourceId=remapValue(n.sourceId)
   if(n.repeat?.originNodeId)n.repeat.originNodeId=remapValue(n.repeat.originNodeId)
   if(n.scatter?.curve)n.scatter.curve=remapValue(n.scatter.curve)
   if(n.scatter?.surfaceId)n.scatter.surfaceId=remapValue(n.scatter.surfaceId)
   if(n.tube?.section)n.tube.section=remapValue(n.tube.section)
   if(n.tube?.sectionEnd)n.tube.sectionEnd=remapValue(n.tube.sectionEnd)
   if(n.loft?.through)n.loft.through=n.loft.through.map(remapValue)
 }
 return {copies,roots:tops.map(n=>remap.get(n.id))}
}
export function names(ns,label){
 let i=1,s=label
 while(ns.some(n=>n.name===s))s=label+' '+String(++i).padStart(2,'0')
 return s
}
export const UNIT_PLAN=[[-3,0,-2],[3,0,-2],[3,0,2],[-3,0,2]]
export function construct(kind,position,choice,plan){
 const type=kind==='door'?'window':kind
 let label=shapeTitles[type]??'模型'
 if(type==='group'||type==='splatCamera')return [canon(type,label,position)]
 if(['wall','room','roof','curve'].includes(kind)){
   // An explicitly drawn plan overrides the native defaults. Supplied examples keep their own dimensions.
   const p=plan||undefined
   const result=kind==='wall'?N.wall(undefined,position,p):kind==='curve'?N.curve(undefined,position,p):N[kind](undefined,position,p?{plan:p}:{})
   const n=result.wall||result.curve
   n.name=label
   if(kind==='room'&&plan==null){
     // The host makes standard door and window stations along the room outline.
     return [n,...result.points.map((v,i)=>({...v,name:'点 '+(i+1)})),...result.windows.map(v=>({...v,name:v.door?'门':'窗'}))]
   }
   return[n,...result.points.map((v,i)=>({...v,name:'点 '+(i+1)}))]
 }
 const preset=type==='terrain'?N.landscapes[choice]:type==='tree'?N.plants[choice]:type==='dome'?N.domePresets[choice]:null
 if(preset){
   if(type==='tree')label=treeTitles[choice]
   if(type==='terrain')label=terrainTitles[choice]
 }
 const args={shape:type,position}
 if(preset)args.preset=preset.label||preset[0]
 const n=N.shapeDraft(args)
 n.name=label;n.presetIndex=preset?Number(choice):null
 return [n]
}
function context(ns){
 return {nodes:ns,resolveID:id=>id,replace(v){const i=ns.findIndex(a=>a.id===v.id);if(i===-1)ns.push(v);else ns[i]=v},
   remove(id){const i=ns.findIndex(a=>a.id===id);if(i<0)throw Error('节点不存在');ns.splice(i,1)},
   insertBefore(v,id){let i=ns.findIndex(n=>n.id===id);if(i<0)throw Error('控制点已经移除');ns.splice(i,0,v)}}
}
export function changeShape(ns,n,op){return N.applyShape({...op,id:n.id},context(ns))}
export function changeBuild(ns,n,op){return N.applyConstruction({...op,id:n.id},context(ns))}
export function wallPosition(ns,n,hit){
 const profile=N.outline(n,ns)
 if(!profile?.arc?.samples||!hit)return null
 const local=hit.clone().applyMatrix4(world(ns,n).invert()),a=profile.arc.samples
 let best=Infinity,result=0,arc=0
 for(let i=3;i<a.length;i+=3){
   const x=a[i-3],z=a[i-1],dx=a[i]-x,dz=a[i+2]-z
   const len=Math.hypot(dx,dz)
   if(!len)continue
   const t=T.MathUtils.clamp(((local.x-x)*dx+(local.z-z)*dz)/(len*len),0,1)
   const err=Math.hypot(local.x-x-t*dx,local.z-z-t*dz)
   if(err<best){best=err;result=arc+t*len}
   arc+=len
 }
 return {along:profile.fromArc(result),height:local.y,distance:best}
}
export function makeOpening(ns,n,door,position=null){
 if(n.kind!=='wall'||n.capOnly)throw Error('请先选择墙体或房间')
 const length=N.outline(n,ns)?.length
 if(!(length>.2)||!(n.height>.2))throw Error('墙体过小，不能开洞')
 const w=Math.min(door?.95:1.25,length*.48),h=Math.min(n.height*.8,door?2.12:1.25)
 let offsets=[.5,.25,.75,.125,.875,.375,.625,.0625,.9375]
 const taken=children(ns,n.id).filter(i=>i.kind==='window')
 const along=position?T.MathUtils.clamp(position.along,w/2,length-w/2):offsets.map(k=>length*k).find(v=>v>=w/2&&v<=length-w/2&&taken.every(q=>Math.abs(q.station-v)>(w+q.width)/2+.04))
 if(along==null)throw Error('此墙可用空间不足，请先移动或缩小已有开口')
 if(position&&taken.some(q=>Math.abs(q.station-along)<(q.width+w)*.5))throw Error('此处与已有开口重叠，请改选墙面')
 if(position&&position.distance>Math.max(.3,n.thickness||0))throw Error('请点击墙面放置开口')
 const piece={...N.opening(n,{along,height:door?0:1.4}),name:names(ns,door?'门':'窗'),width:w,height:h,sill:door?0:T.MathUtils.clamp(position&&position.height>0?position.height-h*.5:.9,0,n.height-h),absolute:true,door}
 ns.push(piece);return piece
}
// Local-space position for both model curves and authored camera paths.
export function insertionPosition(pts,index,closed){
 if(pts.length<2)throw Error('至少需要两个控制点。')
 const first=pts[index-1],last=pts[index]
 if(first&&last)return v3(first.position).lerp(v3(last.position),.5)
 if(closed)return v3(pts.at(-1).position).lerp(v3(pts[0].position),.5)
 return v3((first||last).position).lerp(v3((first?pts.at(-2):pts[1]).position),-.5)
}
export function points(ns,n){return children(ns,n.id).filter(c=>c.kind==='curvePoint')}
function validateGeometry(g){
 if(!g?.attributes?.position?.count)throw Error('当前组合未形成可见几何，请调整尺寸或位置')
 if(!g.attributes.normal)g.computeVertexNormals()
 if(g.attributes.position.array.some(v=>!Number.isFinite(v)))throw Error('形体中出现了无效坐标')
 g.computeBoundingBox();g.computeBoundingSphere();return g
}
// Chisel evaluates explicit unions at their parent and applies a later
// cutter to each eligible earlier sibling, even if the sibling has no role.
// Empty clipping and empty intersections are valid intermediate edits.
const hasFaces=g=>!!(g?.attributes?.position?.count&&(g.index?.count??3)>=3)
const inside=(n,ns,hasCSG)=>hasCSG?N.showInterior(n,ns,false):!!n.seeInside
function finishedMesh(g,showInside,allowEmpty=false){
 if(!g)return null
 if(!hasFaces(g)&&allowEmpty){g.dispose();return null}
 if(showInside)N.revealShell(g)
 return validateGeometry(g)
}
export function solid(n,ns,hasCSG=N.needsCSG(n,ns)){
 let g
 const clip=repeatClip(n,ns)
 if(hasCSG)g=N.csg(n,ns)
 else if(n.kind==='shape'){
  // A cutter/intersection still remembers its shell thickness for the
  // return to None/Union, but always uses its full volume in the operation.
  const params=n.csg==='cut'||n.csg==='intersect'?{...n.params,thickness:0}:N.terrainWithRoads(n,ns).params
  g=N.shapeMesh({shape:n.shape,params},n,ns)
 }else if(n.kind==='tree')g=N.foliage(n.params,n.pose??[], 'full')
 else if(n.kind==='wall')g=N.clippedWall(n,ns,false,false)
 else if(n.kind==='curve')g=N.clippedCurve(n,ns)
 g=finishedMesh(g,inside(n,ns,hasCSG),hasCSG||!!clip)
 // Only pre-v3 prototypes store copies under sym. A native repeat already
 // has the exact clipped and closed seed mesh, including inherited planes.
 return g&&n.sym&&!n.repeat?cropCopies(g,n.sym,matrixOf(n)):g
}
export function shapeInfo(node,ns){
 return N.describeShape(node,ns)?.shapeParameters?.filter(p=>p.visible&&!['majorAxisFillet','minorAxisFillet'].includes(p.key))||[]
}
export const presets={tree:treeTitles,terrain:terrainTitles,dome:domeTitles,roof:roofTitles}
export function presetName(type,i){
 if(type==='dome')return N.domePresets[i]?.[0]
 const list=type==='tree'?N.plants:type==='terrain'?N.landscapes:N.roofPresets
 return list[i]?.label
}
export const windowProfiles=N.profiles.map(x=>x.key)
export const lattices=N.lattice.map(x=>x.key)
export function cloudBounds(group){
 group.updateWorldMatrix(true,true)
 const b=new T.Box3()
 group.traverseVisible(o=>{
  if(!o.isMesh)return
  if(!o.geometry.boundingBox)o.geometry.computeBoundingBox()
  b.union(o.geometry.boundingBox.clone().applyMatrix4(o.matrixWorld))
 })
 // An operand can be focused from the outliner although only the evaluated
 // mesh is drawn and exported. Keep its bounds available to the handles.
 if(b.isEmpty()&&group.userData.operand)group.traverse(o=>{
   if(o.isMesh&&o.userData.operand)b.union(o.geometry.boundingBox.clone().applyMatrix4(o.matrixWorld))
 })
 return b
}
export const visibleNodes=ns=>ns.some(n=>n.kind!=='group'&&!['window','curvePoint','splatCamera'].includes(n.kind))
export const editingVisible=(ns,n,solo)=>n&&!n.hidden&&!chain(ns,n).some(p=>p.hidden)&&(!solo?.length||solo.includes(n.id)||chain(ns,n).some(p=>solo.includes(p.id))||solo.some(id=>chain(ns,indexOf(ns,id)).includes(n)))
export function scatterTransforms(ns,n,context){
 const guide=indexOf(ns,n.scatter?.curve)
 return guide?scatterFrames(ns,n,guide,world(ns,n),world(ns,guide),context):[]
}
export function symmetry(ns,n){
 if(n.repeat){
  // Native repeat elements are left-multiplied in parent space. Children
  // of the render group need the corresponding local-space transform.
  const node=n.kind==='import'?{...n,kind:'group'}:n
  const local=matrixOf(n),inverse=local.clone().invert()
  return N.repeatElements(node,ns).map(({element})=>inverse.clone().multiply(element).multiply(local))
 }
 let copies=[new T.Matrix4()],p=world(ns,n),base=n.parentId?world(ns,indexOf(ns,n.parentId)):new T.Matrix4()
 const origin=v3(n.sym?.origin||[0,0,0])
 const offset=new T.Matrix4().makeTranslation(origin.x,origin.y,origin.z)
 const center=base.multiply(offset),into=p.clone().invert().multiply(center),back=into.clone().invert()
 for(const axis of n.sym?.mirror||[]){
  const factors=[1,1,1];factors[axis]=-1
  const m=into.clone().multiply(new T.Matrix4().makeScale(...factors)).multiply(back)
  copies=copies.concat(copies.map(x=>m.clone().multiply(x)))
 }
 const s=n.sym
 if(s?.axis!=null){
  const orig=copies.slice(),axis=new T.Vector3().setComponent(s.axis,1),step=T.MathUtils.degToRad(s.degrees||360)/Math.max(s.count-(s.degrees===360?0:1),1)
  for(let i=1;i<s.count;i++){
   const m=into.clone().multiply(new T.Matrix4().makeRotationAxis(axis,step*i)).multiply(back)
   copies.push(...orig.map(x=>m.clone().multiply(x)))
  }
 }
 return copies
}


const material=new T.MeshBasicMaterial({color:0xd0ccc2,side:T.DoubleSide})
const interior=material.clone();interior.side=T.BackSide
const rootBoolean=Symbol('root csg')
const collides=n=>n.useCollider===undefined?n.collider!==false:N.hasCollider(n)
let assets=new Map()
// Neither the clipboard nor an instance link should keep a closed document
// alive. Project, scene and asset IDs can all recur after a document switch.
export function meshScope(project){
 const source=new WeakSet([project,assets])
 return current=>source.has(current)&&source.has(assets)
}
// Decode a replacement off to the side. Two documents may legitimately use
// the same mesh ID for different data. Undo in the current document keeps its
// registry until the new document has been installed successfully.
export function meshBatch(){
 const previous=assets,staged=new Map()
 function release(list){
   for(const mesh of new Set(list.values()))mesh.dispose()
   list.clear()
 }
 return {
   register:(mesh,id)=>registerMesh(mesh,id,staged),
   get:id=>staged.get(id)??meshFor(id),
   activate(){assets=staged},
   commit(){release(previous)},
   discard(){if(assets===staged)assets=previous;release(staged)},
   append(){
     if(assets!==previous||[...staged.keys()].some(key=>assets.has(key)))throw Error('模型目标已改变，请重新导入')
     for(const [key,mesh] of staged)assets.set(key,mesh)
     staged.clear()
   }
 }
}
// Only the alpha channel and effective UVs are needed by the white model.
// Keep the GPU texture out of the document and out of Three's clone data.
export const maskFor=g=>g.userData.alphaCutout
export function attachMask(g,{width,height,alpha,uv,cutout,threshold,wrapS,wrapT}){
 const count=g.attributes.position.count
 const pixels=typeof alpha==='string'?toBytes(alpha):alpha
 const wraps=[T.RepeatWrapping,T.ClampToEdgeWrapping,T.MirroredRepeatWrapping]
 if(!(pixels instanceof Uint8Array)||!Number.isSafeInteger(width)||!Number.isSafeInteger(height)||width<=0||height<=0||
   width*height!==pixels.length||!Number.isFinite(threshold)||threshold<0||threshold>1||
   !wraps.includes(wrapS)||!wraps.includes(wrapT)||uv?.length!==count*2||!uv.every(Number.isFinite)||
   cutout?.length!==count||!cutout.every(x=>x===0||x===1))throw Error('导入网格的透明蒙版无效')
 const map=new T.DataTexture(pixels,width,height,T.RedFormat)
 Object.assign(map,{wrapS,wrapT,magFilter:T.LinearFilter,minFilter:T.LinearMipmapLinearFilter,generateMipmaps:true,needsUpdate:true})
 g.setAttribute('uv',new T.Float32BufferAttribute(uv,2))
 g.setAttribute('cutout',new T.Uint8BufferAttribute(cutout,1))
 Object.defineProperty(g.userData,'alphaCutout',{value:{map,channel:new T.Vector4(1,0,0,0),threshold}})
 g.addEventListener('dispose',()=>map.dispose())
}
function maskData(g){
 const mask=maskFor(g)
 if(!mask)return
 const {map:{image,wrapS,wrapT},threshold}=mask
 return {width:image.width,height:image.height,wrapS,wrapT,threshold,alpha:base64(image.data),
   uv:Array.from(g.attributes.uv.array),cutout:Array.from(g.attributes.cutout.array)}
}
export function registerMesh(g,id=ids(),registry=assets){
 if(typeof id!=='string'||!id||/[\x00- <>"]/u.test(id))throw Error('网格身份无效')
 validateGeometry(g)
 const old=registry.get(id)
 if(old){
   function same(a,b){return a===b||!!(a&&b&&a.length===b.length&&a.every((v,i)=>v===b[i]))}
   const a=maskFor(old),b=maskFor(g)
   const sameMask=a===b||a&&b&&a.threshold===b.threshold&&a.map.wrapS===b.map.wrapS&&a.map.wrapT===b.map.wrapT&&
     a.map.image.width===b.map.image.width&&a.map.image.height===b.map.image.height&&same(a.map.image.data,b.map.image.data)&&
     same(old.attributes.uv.array,g.attributes.uv.array)&&same(old.attributes.cutout.array,g.attributes.cutout.array)
   if(!sameMask||!same(old.attributes.position.array,g.attributes.position.array)||!same(old.attributes.normal.array,g.attributes.normal.array)||!same(old.index?.array,g.index?.array))throw Error('导入网格与已打开工程中的同一标识不符，保留原模型。')
   if(g!==old)g.dispose()
 }else registry.set(id,g)
 return id
}
export const meshFor=id=>assets.get(id)
export const assetData=id=>{
 const g=meshFor(id)
 if(!g)return null
 return {id,...(maskFor(g)?{mask:maskData(g)}:{}),position:Array.from(g.attributes.position.array),normal:Array.from(g.attributes.normal.array),index:g.index&&Array.from(g.index.array)}
}
export function restoreAsset({id,position,normal,index,mask},register=registerMesh){
 const g=new T.BufferGeometry()
 if(!Array.isArray(position)||position.length%3||!position.length||!position.every(Number.isFinite)||!Array.isArray(normal)||!normal.every(Number.isFinite)||normal.length!==position.length)throw Error('导入网格顶点无效')
 g.setAttribute('position',new T.Float32BufferAttribute(position,3));g.setAttribute('normal',new T.Float32BufferAttribute(normal,3))
 if(index){
   if(!Array.isArray(index)||index.length%3||index.some(i=>!Number.isSafeInteger(i)||i<0||i>=position.length/3))throw Error('模型索引超出顶点范围')
   g.setIndex(index)
 }
 if(mask)attachMask(g,mask)
 try{register(g,id)}catch(error){g.dispose();throw error}
}
function descriptor(n,ns,hasCSG){
 if(n.kind==='import')return n.asset
 if(hasCSG)return 'csg:'+N.csgKey(n,ns)
 const cut=n.sym&&!n.repeat&&(n.sym.mirrorClip||n.sym.radialClip)?[n.position,n.rotation,n.scale,n.sym]:
   repeatClip(n,ns)?.planes.map(p=>[...p.normal.toArray(),p.constant])
 if(n.kind==='shape'||n.kind==='tree')return JSON.stringify([n.shape,n.params,n.pose,n.terrainFeatures,n.stamps,n.seeInside,n.csg,n.volume,n.partitionHoles,cut])
 if(n.kind==='wall'||n.kind==='curve'){
   const {name,position,rotation,scale,hidden,locked,parentId,...source}=n
   const attached=under(ns,n.id).filter(o=>o!==n)
   for(const id of [n.tube?.section,n.tube?.sectionEnd,...(n.loft?.through||[])])
    if(id)attached.push(...under(ns,id))
   return JSON.stringify([source,attached,cut])
 }
 return null
}
function renderNodes(s,list){
 const solo=s.modelSolo?.length?s.modelSolo:null
 if(!solo&&!list.some(n=>n.parentId===null))return list
 return list.map(n=>{
   const base=n.parentId===null?{...n,parentId:undefined}:n
   if(!solo)return base
   if(!editingVisible(list,n,solo))return {...base,hidden:true}
   // Soloing an operand exposes the editable shape, not a phantom cutter.
   return solo.includes(n.id)||solo.some(id=>chain(list,indexOf(list,id)).includes(n))?{...base,csg:undefined}:base
 })
}
export class ModelCache {
 constructor(detail=()=>1){this.scenes=new WeakMap();this.detail=detail}
 build(s,list=s.models||[],prior=this.scenes.get(s),lookup=meshFor){
  // Use the engine's scoped sampler for shapes, walls, curves and CSG.
  // It restores the original settings even if an intermediate edit fails.
  const detail=this.detail()
  return N.withCurveDetail({economy:true,detail},()=>this.buildSampled(s,list,prior,detail,lookup))
 }
 buildSampled(s,list,prior,detail,lookup){
  const root=new T.Group(),objects=new Map(),geo=new Map(),source=new Map(list.map(n=>[n.id,n]))
  root.name='布景'
  for(const n of list){
   if(typeof n.id!=='string'||!/^[a-zA-Z0-9_][a-zA-Z0-9_.-]*$/.test(n.id)||objects.has(n.id))throw Error('物体身份无效或重复')
   if(![n.position,n.rotation,n.scale].every(v=>Array.isArray(v)&&v.length===3&&v.every(Number.isFinite))||n.scale.some(v=>Math.abs(v)<1e-8))throw Error('物体变换数据无效')
   if(n.parentId&&!source.has(n.parentId))throw Error('找不到物体父级')
   const parents=chain(list,n)
   if(n.parentId===n.id||parents.some(c=>c.parentId===n.id))throw Error('分组循环')
   const o=new T.Group();o.name=n.name;o.userData={id:n.id,name:n.name,kind:n.kind,collider:n.kind!=='tree'&&collides(n)&&parents.every(collides)}
   o.position.fromArray(n.position);o.rotation.set(...n.rotation);o.scale.fromArray(n.scale)
   o.visible=!!editingVisible(list,n,s.modelSolo)
   objects.set(n.id,o)
  }
  const nodes=N.nodesWithRoads(renderNodes(s,list)),boolean=nodes.some(n=>n.csg!=null||n.blendRadius>0)
  const cached=(key,tag,build)=>{
    if(!tag)return null
    const old=prior?.geo.get(key)
    const g=old?.tag===tag&&(prior.detail===detail||assets.has(tag))?old.g:build()
    if(g)geo.set(key,{g,tag})
    return g
  }
  const rootOperands=[]
  for(const n of nodes){
   const o=objects.get(n.id),a=objects.get(n.parentId)||root
   a.add(o)
   if(n.kind==='instance'||n.kind==='curvePoint'||n.kind==='window'||n.kind==='splatCamera')continue
   const hasCSG=boolean&&N.needsCSG(n,nodes)
   const operand=boolean&&N.csgColliderDisabled(n,nodes)
   if(operand&&!n.parentId)rootOperands.push(n)
   const g=cached(n.id,descriptor(n,nodes,hasCSG),()=>n.kind==='import'?lookup(n.asset):solid(n,nodes,hasCSG))
   if(!g&&n.kind==='import')throw Error('导入网格不可用，请重新选择原模型。')
   if(!g)continue
   const seeInside=inside(n,nodes,hasCSG)
   const mesh=new T.Mesh(g,seeInside?interior:material);mesh.name=n.name
   o.userData.operand=operand
   mesh.userData={...o.userData,seeInside,collider:!operand&&o.userData.collider}
   // The selected operand is previewed separately in white.js. Never let
   // the uncut source into exports, camera passes, picking or collisions.
   mesh.visible=!operand
   o.add(mesh)
  }
  if(rootOperands.length&&N.hasRootCSG(nodes)){
   const base=rootOperands.find(n=>n.csg==='union')||rootOperands[0]
   const seeInside=N.showInterior(undefined,nodes,false)
   const key=JSON.stringify([seeInside,...rootOperands.map(n=>N.csgKey(n,nodes))])
   const g=cached(rootBoolean,key,()=>finishedMesh(N.rootCSG(nodes),seeInside,true))
   if(g){
    const result=new T.Mesh(g,seeInside?interior:material)
    result.name='布尔结果'
    result.userData={id:base.id,name:base.name,kind:'group',collider:true,seeInside,rootCSG:true}
    root.add(result)
   }
  }
  for(const n of nodes){
   if(n.kind!=='instance')continue
   const from=objects.get(n.sourceId)
   if(!from||from===objects.get(n.id)||source.get(n.sourceId)?.kind==='instance'||chain(list,n).some(c=>c.id===n.sourceId)||chain(list,source.get(n.sourceId)).some(c=>c.id===n.id))throw Error('实例来源丢失或递归')
   const o=objects.get(n.id)
   for(const c of from.children){
    const piece=c.clone(true)
    piece.traverse(m=>{
      const direct=m.userData.id===n.sourceId
      if(direct&&m.userData.operand)m.visible=true
      m.userData={...m.userData,id:n.id,name:n.name,source:n.sourceId,operand:!direct&&m.userData.operand,
        collider:o.userData.collider&&(direct?from.userData.collider:m.userData.collider!==false)}
    })
    o.add(piece)
   }
  }
  const repeated=nodes.filter(n=>n.scatter||n.repeat||n.sym).sort((a,b)=>Number(!!a.scatter)-Number(!!b.scatter)||chain(nodes,b).length-chain(nodes,a).length)
  const context={root,objects,source,ground:s.ground}
  let prepared=false
  for(const n of repeated){
   if(n.scatter&&!prepared){root.updateMatrixWorld(true);prepared=true}
   const o=objects.get(n.id),plain=o.children.slice()
   const repeats=n.scatter?scatterTransforms(nodes,n,context):symmetry(nodes,n).slice(1)
   if(n.scatter){o.clear();o.userData.placed=repeats.length}
   for(const mx of repeats){
    const clone=new T.Group();clone.matrixAutoUpdate=false;clone.matrix.copy(mx)
    clone.userData={id:n.id,name:n.name}
    for(const piece of plain)clone.add(piece.clone(true))
    o.add(clone)
   }
  }
  root.traverse(m=>{if(m.isMesh){for(let p=m.parent;p;p=p.parent)if(!p.visible){m.visible=false;break}}})
  root.updateMatrixWorld(true)
  registerWalkScene(root,nodes)
  return {root,objects,geo,list,solo:s.modelSolo,ground:s.ground,detail}
 }
 get(scene){
  const old=this.scenes.get(scene)
  if(old&&old.detail===this.detail()&&old.list===(scene.models||empty)&&old.solo===scene.modelSolo&&old.ground===scene.ground)return old
  return this.install(scene,this.build(scene,scene.models||empty,old))
 }
 install(s,current){
  const old=this.scenes.get(s)
  if(old)for(const [id,item] of old.geo){
   if(current.geo.get(id)?.g!==item.g&&!assets.has(item.tag))item.g.dispose()
  }
  this.scenes.set(s,current)
  return current
 }
}
const empty=[]
