// Bundle only local Chisel commands and the QuickJS guest. Keep this copy in a
// separate namespace so its headless store never replaces Studio's geometry.
import {readFileSync} from 'node:fs'
import {createRequire} from 'node:module'
import {dirname,resolve,basename} from 'node:path'
import {fileURLToPath,pathToFileURL} from 'node:url'
import {web} from './paths.mjs'
import {mappedCore,mappedMain} from './three-shared.mjs'
const here=dirname(fileURLToPath(import.meta.url)), assets=resolve(web,'ChiselOriginal/assets')
const session='_session-BhueT7XE.js'
const read=file=>readFileSync(file,'utf8')
const between=(s,left,right)=>{
 const start=s.indexOf(left),end=s.indexOf(right,start+left.length)
 if(start<0||end<0)throw Error('Chisel 源码接口变化 '+left)
 return s.slice(start,end)
}
function editor(src){
 // Reuse the command reducer, author journal and the exact scene callbacks.
 // Only bind the non-visual fields. No mounting, hotkeys, uploads or autosave.
 const bindings=between(src,'{setHistoryAuthor:Wo,historyAuthor:Go','}=filmSceneEdits(L$e(')+'}'
 const fields=between(src,'pS=(0,Q.useMemo)(()=>({batchEdits:', '}),[es,ts,ns,cs').split('()=>({')[1]
 const original=between(src,'function L$e(','function z0(')
 const prelude=between(original,'let a=X(e=>e.nodes)','u=C$e,d=')
 const hooks=original.slice(original.indexOf('f=(0,Q.useRef)(a$e()).current'))
 if(!hooks.startsWith('f='))throw Error('Chisel 编辑器接口变化')
 const selected=[
  between(fields,'batchEdits:','setTreeParams:'),
  between(fields,'setWallParams:','buildSolid:'),
  between(fields,'addMesh:','hold:he'),
  between(fields,'setLocked:','setEditorOption:'),
  between(fields,'setCurveClosed:','select:he'),
  between(fields,'setCameraLens:','...zd?'),
  between(fields,'setCsgRole:','worldBoxes:'),
  between(fields,'duplicateNodes:','kitOnly:'),
  between(fields,'makeKitModels:','addIteration:'),
  between(fields,'putCameraPath:','planCameraPath:'),
  between(fields,'putAutoCameras:','renderCameraPath:'),
  fields.slice(fields.lastIndexOf('setTerrainPreset:')),
 ].join('')
 return src.replace(original,()=>`
 function L$e({onCommit:e,onRefuse:t,readOnly:n,selectedMeshId:r,setSelectedMeshId:i}){
 const Q={useRef:current=>({current}),useCallback:f=>f,useEffect:()=>{},useReducer:()=>[0,()=>{}],useSyncExternalStore:(_,get)=>get()}
 ${prelude}u={create:()=>'',release(){}},d={prune(){}},${hooks.replace('v=qh()','v=new Set()')}
 `)+`
 export {fsModelingSteps,WI as worldBoxes,Hve as triangles}
 export function originalChecks(scene){
   const dispatch=Wx(scene,{generating:false,semanticTags:Po.mcp,web:false})
   return (name,args)=>dispatch(name,args,undefined,true)
 }
 export function sightlines(nodes,root){
   return nodes.filter(n=>$y(n)).map(n=>rce(n,nodes,root))
 }
 export const upstream={open:$he,tools:QP,scripts:PP,log:_ge,chat:Phe,base64:Jme,planNotice:KP[UP]}
 export function sceneCommands(){
 const studioEditor=L$e({setSelectedMeshId(){},onRefuse(message){throw Error(message)}})
 const ${bindings}=studioEditor
 const uS=${between(src,'uS=(0,Q.useCallback)(e=>{let t=X.getState().nodes;Ic(',',[Ic]),dS=').split('useCallback)(')[1]}
 const sp=()=>{}
 Wo('agent')
 return {replace:(before,after)=>{const step={type:'replaceNode',before,after}; studioEditor.mcpCommit([step])},${selected}}
 }`
}
export const modelPlugin={name:'studio-chisel',async setup(b){
 const parser=process.env.ACORN_MODULE||createRequire(import.meta.url).resolve('acorn',{paths:[...(b.initialOptions.nodePaths||[]),here]})
 const {parse}=await import(pathToFileURL(parser).href)
 b.onResolve({filter:/^studio-chisel\//},a=>({path:resolve(assets,a.path.slice(14)),namespace:'model-tools'}))
 b.onResolve({filter:/.*/,namespace:'model-tools'},a=>{
  if(a.path==='studio-kit')return {path:resolve(here,'modelChiselAssets.js')}
  if(a.path.startsWith('@film/'))return {path:resolve(assets,'../..',a.path.slice(6))}
  if(a.path.endsWith('.wasm'))return {path:resolve(assets,a.path)}
  if(/film-scene-viewfinder-camera|film-space-navigation|module-asyncify/.test(a.path)||a.path.startsWith('/')||a.path.startsWith('..')||a.kind==='dynamic-import'&&!/^(?:\.\/)(?:dist-|module-|ffi-|emscripten-|design-notes-)/.test(a.path))return {path:a.path,namespace:'no-host',sideEffects:false}
  return {path:resolve(assets,a.path),namespace:'model-tools',sideEffects:false}
 })
 b.onLoad({filter:/.*/,namespace:'no-host'},({path})=>{
  const names={
   '/workspace-host.mjs':['filmSceneEdits','observeFilmSceneFirstFrame','openFilmSceneBridge','postToFilmScene','registerFilmSceneAreaH','registerFilmSceneOutput','registerFilmSceneShell'],
   './film-space-navigation.js':['normalizedWheelDelta'],
   './film-scene-viewfinder-camera.js':['ViewfinderCamera','navigationKeys','viewAngles']
  }[path]
  const deny='throw Error("此动作需要原版宿主。")'
  return {contents:names?names.map(name=>'export function '+name+'(){'+deny+'}').join('\n'):deny}
 })
 b.onLoad({filter:/.*/,namespace:'model-tools'},({path})=>{
  const name=basename(path)
  if(/^three\.(core|module)-/.test(name))return {contents:name.includes('three.core-')?mappedCore:mappedMain}
  if(name.startsWith('preload-helper-'))return {contents:'export const t=load=>load()'}
  // Exclude registration-only imports and the upstream protobuf optional
  // Node require probe. The browser guest never needs a system module.
  let s=read(path).replace(/\bimport"\.\/[-\w.]+\.js";/g,'')
  if(name==='src-fOowJmjG.js')s=s.replace('eval(`quire`.replace(/^/,`re`))(moduleName)','undefined')
  if(name.startsWith('chisel-store-'))s=s.replace('mm as E,','fsStore as E,')+`
   const fsStore=select=>select(state)
   let state
   fsStore.getState=()=>state
   fsStore.use=value=>{state=value}
  `
  // Original references are archive IDs. This bridge provides scene-checked
  // Studio IDs instead and resolves the data only inside studioPictures.
  if(name==='archive-assets.mjs')s=s.replace('return findAsset(reference)?.url;','return reference;').replace('return findAsset(reference)?.id;','return reference;')
  if(name==='chisel-original-groups.mjs')s="import {placeStudioKit} from 'studio-kit';\n"+s.replace("if (piece.id.startsWith('fs-native-'))","if(piece.item)return placeStudioKit(scene,piece,poses,parentId); if (piece.id.startsWith('fs-native-'))")
  if(name==='editor-controls.mjs')s+='\nexport {modeling}'
  if(name==='chisel-mcp.mjs')s+='\nexport {describeNode,describePath}'
  if(name==='chisel-original-bridge.mjs')s+='\nexport {createHost}'
  if(name.startsWith('emscripten-module.browser-'))s="import bytes from './emscripten-module-uFzwHH0Y.wasm';"+s.replace('async function e(e={}){','async function e(e={}){e.wasmBinary=bytes;e.locateFile=()=>"";')
  // Chisel computes all findings, then applies q=12 to its chat output.
  // Compile a second entry for Studio review with the same full-scene kernel.
  // Do not change the asset, the public script, or any detection tolerance.
  if(name==='tool-input-B7NnBwfe.js'){
   const layout=between(s,'async function Wr(e){','function Gr(e,t){')
   if(!layout.includes('omitted:o')||layout.match(/\.slice\(0,q\)/g)?.length!==4)throw Error('Chisel 布局报告接口变化')
   // Keep the exact other object's ID before Chisel reduces it to a label.
   const identified=layout.replace('within:e.within.name','within:e.within.name,withinID:e.within.id')
   if(identified===layout)throw Error('Chisel 布局对象接口变化')
   s+='\nexport const fullLayout=(()=>{const q=Infinity;return '+identified+'})()'
  }
  // Keep the original measurement kernel's unrounded gap as well as the
  // centimetre-rounded display values from the normal script dispatcher.
  if(name==='curve-file-YIqJdDMZ.js')s+=`
   export async function exactGap(scene,id,to){
    const pair=await YD(scene,[id,to])
    if(!pair.ok)throw Error(pair.error)
    return tl(...pair.value.map(v=>v.solids))?.distance
   }
  `
  if(name===session)s=editor(s)
  if(name==='procedural-node.mjs')s=s.replace('if (node.kind ||','if(node.kind==="import"&&node.fsRecipe)return node.fsRecipe; if (node.kind ||')
  if([session,'chisel-store-VdnWkLku.js','curve-file-YIqJdDMZ.js','semantic-class-C55zVBzP.js','scene-node-Dbbxq1Ut.js','scene-camera-iHP7Wznx.js'].includes(name)){
   // As in tests/model-native.mjs, eliminate editor registration on import.
   const changes=[]
   for(const n of parse(s,{ecmaVersion:'latest',sourceType:'module'}).body){
    if(n.type==='ExpressionStatement'&&n.expression.type!=='AssignmentExpression')changes.push([n.start,n.end,';'])
    if(n.type==='VariableDeclaration')for(const d of n.declarations){
     const x=d.init
     if(name.startsWith('chisel-store-')&&d.id.name==='mm'){changes.push([x.start,x.end,'undefined']);continue}
     if(x&&d.id.type==='Identifier'&&/^(Call|New|Conditional|Sequence|Logical|Member|Object|Array)Expression$/.test(x.type))changes.push([x.start,x.end,'/* @__PURE__ */(()=>('+s.slice(x.start,x.end)+'))()'])
    }
   }
   let out='',pos=0
   for(const [i,j,value] of changes){out+=s.slice(pos,i)+value;pos=j}
   s=out+s.slice(pos)
  }
  return {contents:s.replaceAll('import.meta.url','""'),loader:'js'}
 })
}}
