// Extract the shipped descriptor builders, including their own callbacks. Never run the host or its boot code.
// Retain only pure data and maths. JSX custom fields are handled by the workspace separately.
import {web} from '../work/paths.mjs'
import {readFileSync,writeFileSync} from 'node:fs'
import {resolve,dirname,basename} from 'node:path'
import {fileURLToPath} from 'node:url'
import {mappedCore,mappedMain} from '../work/three-shared.mjs'
const root=resolve(dirname(fileURLToPath(import.meta.url)),'..')
const assets=resolve(web,'ChiselOriginal/assets')
const deps=resolve(process.argv[2]||root,'node_modules')
const {build}=await import(resolve(deps,'esbuild/lib/main.js'))
const {parse}=await import(process.env.ACORN_MODULE||resolve(deps,'acorn/dist/acorn.mjs'))
const {analyze}=await import(resolve(deps,'eslint-scope/lib/index.js'))
const session='_session-BhueT7XE.js'
const exportsWanted='u4 as shape,C4 as tree,j6e as label,C3e as transform,e6e as wall,$3e as walls,L3e as opening,C6e as openings,v6e as curve,_6e as curves,k6e as point,z4e as terrainDetails,$4e as terrainStamps,N3e as blending,ZQe as alignedEdits'
const {zh}=await import(resolve(assets,'zh-Dyu4xC8G.js'))
const dictionary=Object.fromEntries(Object.entries(zh).filter(([k])=>/^(props\.|panels\.label\.|shapes\.|common\.|shared\.properties\.|properties\.|chrome\.treePreset\.|chrome\.terrainPreset\.|chrome\.domePreset\.|head\.|lattice\.|chrome\.point\.|chrome\.add\.|chrome\.snap\.|chrome\.csgRole\.|chrome\.axis\.|chrome\.tools\.|chrome\.object\.)/.test(k)))
const i18n='const _filmDictionary='+JSON.stringify(dictionary)+';function q(key,p={}) {return (_filmDictionary[key]??key).replace(/\\{(\\w+)\\}/g,(m,k)=>p[k]??m)};'
import {extractBindings} from './extract-bindings.mjs'
const closure=s=>extractBindings(s,exportsWanted,parse,analyze)
const result=await build({stdin:{contents:'export {'+exportsWanted+'} from "./'+session+'"',resolveDir:assets,sourcefile:'properties.js'},
 metafile:true,write:false,bundle:true,format:'esm',minify:true,treeShaking:true,target:'safari16',loader:{'.wasm':'binary','.cube':'text'},logLevel:'silent',
 plugins:[{name:'fields',setup(b){
  b.onResolve({filter:/.*/},a=>{
    if(process.env.FIELD_DEBUG&&a.path!=='./'+session)return {path:a.path,external:true,sideEffects:false}
    if(['/workspace-host.mjs','./film-scene-viewfinder-camera.js','./film-space-navigation.js'].includes(a.path))return {path:a.path,external:true,sideEffects:false}
    if(a.path.startsWith('@film/'))return {path:a.path,external:true}
    if(a.kind==='dynamic-import')return {path:'no-host',namespace:'empty'}
    if(a.path.startsWith('.'))return {path:resolve(a.resolveDir,a.path),sideEffects:false}
  })
  b.onLoad({filter:/.*/,namespace:'empty'},()=>({contents:'throw Error("此操作需要原宿主")'}))
  b.onLoad({filter:/\.m?js$/},({path})=>{
   if(/three\.(core|module)-/.test(path))return {contents:path.includes('three.core-')?mappedCore:mappedMain,loader:'js'}
   const main=basename(path)===session
   let s=readFileSync(path,'utf8')
   if(main) {
     s=s.replace(/\bl as q,(?=[^;]+i18n-Coh4YJrO)/,'')+'\n'+i18n+'\nexport {'+exportsWanted.replace(/ as \w+/g,'')+'}'
     s=s.replace(/\(0,\w+\.jsxs?\)\(/g,'nullJSX(')
   }
   const ast=parse(s,{ecmaVersion:'latest',sourceType:'module',allowHashBang:true})
   const edits=[]
   function prune(n) {
    if(!n||typeof n!=='object')return
    if(n.type==='CallExpression'&&n.callee.name==='nullJSX'||n.type==='Property'&&n.key.name==='render'&&n.value.type==='ArrowFunctionExpression'){
      edits.push([n.start,n.end,n.type==='Property'?'render:null':'null']);return
    }
    for(const child of Object.values(n))if(child&&typeof child==='object')prune(child)
   }
   for(const n of ast.body){
    if(n.type==='ExpressionStatement'){edits.push([n.start,n.end,';']);continue}
    if(n.type==='VariableDeclaration')for(const d of n.declarations){
      if(!d.init||d.id.type!=='Identifier')continue
      const x=d.init
      if(['CallExpression','NewExpression','ConditionalExpression','SequenceExpression','LogicalExpression','MemberExpression','ObjectExpression','ArrayExpression'].includes(x.type)){
       edits.push([x.start,x.start,'/* @__PURE__ */(()=>('],[x.end,x.end,'))()'])
      }
    }
    if(main)prune(n)
   }
   let out='',pos=0
   for(const [i,j,t] of edits.sort(([a],[b])=>a-b)){out+=s.slice(pos,i)+t;pos=j}
   const pruned=out+s.slice(pos); return {contents:main?closure(pruned):pruned,loader:'js'}
  })
 }}]})
const code=result.outputFiles[0].text
if(process.env.FIELD_DEBUG){writeFileSync(process.env.FIELD_DEBUG,code); process.exit(0)}
console.log(Object.entries(Object.values(result.metafile.outputs)[0].inputs).map(([k,v])=>[basename(k),v.bytesInOutput]).sort((a,b)=>b[1]-a[1]).slice(0,15))
console.log('Descriptor module',code.length, 'browser APIs',code.match(/\b(?:fetch|window|document|indexedDB|localStorage|Worker|XMLHttpRequest)\b/g)?.length)
writeFileSync(resolve(root,'work/nativeFields.js'),'// From Film Scene ChiselOriginal. Regenerate with tests/extract-fields.mjs.\n'+code)
