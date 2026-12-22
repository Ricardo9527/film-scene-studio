// Only camera-layout and visibility maths from the same bundled Chisel version.
// No original editor, model service, or remote code is loaded at runtime.
import {web} from '../work/paths.mjs'
import {readFileSync as read,writeFileSync as save} from 'node:fs'
import {resolve,dirname,basename} from 'node:path'
import {fileURLToPath} from 'node:url'
import {extractBindings} from './extract-bindings.mjs'
import {mappedCore,mappedMain} from '../work/three-shared.mjs'
const root=resolve(dirname(fileURLToPath(import.meta.url)),'..')
const assets=resolve(web,'ChiselOriginal/assets')
const deps=resolve(process.argv[2]||root,'node_modules')
const {build}=await import(resolve(deps,'esbuild/lib/main.js'))
const {parse}=await import(process.env.ACORN_MODULE||resolve(deps,'acorn/dist/acorn.mjs'))
const {analyze}=await import(resolve(deps,'eslint-scope/lib/index.js'))
const reference=process.argv.includes('--reference')
const exportsWanted=reference?'freeHeroFill,heroChecks,stageBounds,enclosed,stageSurfaceCells,seenCells': 'stageSurfaceCells,candidateShots,layoutAt,enclosed,stageBounds,groundUnderStage,firstHit,measured,heroChecks'
const entry='export {'+exportsWanted+'} from "./src-fOowJmjG.js";'+(reference?'export {D as buildCaptureScene,G as capturableMeshes} from "./scene-camera-iHP7Wznx.js";':'')
const result=await build({stdin:{contents:entry,resolveDir:assets},bundle:true,write:false,format:'esm',minify:true,legalComments:'inline',target:'safari16',loader:{'.wasm':'binary','.cube':'text'},logLevel:'silent',define:{Worker:'undefined'},plugins:[{name:'offline',setup(b){
 b.onResolve({filter:/.*/},a=>{
  if(a.path.startsWith('@film/'))return {path:a.path,external:true}
  if(a.kind==='dynamic-import')return {path:'host',namespace:'no-host'}
  if(a.path.startsWith('.'))return {path:resolve(a.resolveDir,a.path),sideEffects:false}
 })
 b.onLoad({filter:/.*/,namespace:'no-host'},()=>({contents:'throw Error("requires original host")'}))
 b.onLoad({filter:/\.m?js$/},({path})=>{
  // The isolated planner never preloads routes. Keep the host's preload helper
  // (document, import.meta and network prefetch) out of the local worker.
  if(basename(path).startsWith('preload-helper-'))return {contents:'export const t=load=>load()',loader:'js'}
  if(/three\.(core|module)-/.test(path))return {contents:path.includes('three.core-')?mappedCore:mappedMain,loader:'js'}
  let s=read(path,'utf8')
  if(basename(path)==='src-fOowJmjG.js')s=extractBindings(s,exportsWanted,parse,analyze)
  const ast=parse(s,{ecmaVersion:'latest',sourceType:'module'})
  const edits=[]
  for(const n of ast.body){
    if(n.type==='ExpressionStatement'&&n.expression.type!=='AssignmentExpression')edits.push([n.start,n.end,';'])
    if(n.type==='VariableDeclaration')for(const d of n.declarations){
     if(!d.init||d.id.type!=='Identifier')continue
     const x=d.init
     if(['CallExpression','NewExpression','ConditionalExpression','SequenceExpression','LogicalExpression','MemberExpression','ObjectExpression','ArrayExpression'].includes(x.type))edits.push([x.start,x.end,'/* @__PURE__ */(()=>('+s.slice(x.start,x.end)+'))()'])
    }
  }
  let out='',pos=0
  for(const [i,j,value] of edits){out+=s.slice(pos,i)+value;pos=j}
  return {contents:out+s.slice(pos),loader:'js'}
 })
}}]})
const target=reference?process.argv[process.argv.indexOf('--reference')+1]:resolve(root,'work/surfaceNative.js')
const text=result.outputFiles[0].text
save(target,reference?text.replaceAll('@film/',web+'/'):text)
console.log('engine',result.outputFiles[0].text.length)
