// Extract only the geometry and field descriptors already shipped with Film Scene.
// This is a development-time step. The prototype loads no external editor or remote scripts.
import {web,depsRoot} from '../work/paths.mjs'
import {readFileSync as read,writeFileSync as write} from 'node:fs'
import {resolve,dirname} from 'node:path'
import {fileURLToPath} from 'node:url'
const v=resolve(dirname(fileURLToPath(import.meta.url)),'..')
const assets=resolve(web,'ChiselOriginal/assets')
const {build}=await import(resolve(process.argv[2]||depsRoot,'node_modules/esbuild/lib/main.js'))
const {parse}=await import(process.env.ACORN_MODULE||resolve(process.argv[2]||depsRoot,'node_modules/acorn/dist/acorn.mjs'))
const original=await import(resolve(assets,'three.module--siJ5jIJ.js'))
const origCore=await import(resolve(assets,'three.core-DPcSYvwZ.js'))
const runtime=resolve(web,'vendor')
const vendor=await import(resolve(runtime,'three.module.js'))
const core=await import(resolve(runtime,'three.core.js'))
if(parseInt(vendor.REVISION)!==parseInt(original.s.REVISION))throw Error('Three revision mismatch')
const shared='@film/vendor/'
const other={Do:'mergeUniforms',Jr:'RAD2DEG',Ki:'ReversedDepthFuncs',Mo:'yieldToMain',Na:'Source',Oo:'probeAsync',So:'getByteLength',To:'isTypedArray',bo:'createElementNS',vo:'cloneUniforms',wo:'getUnlitUniformColorSpace'}
function exportsFor(source){
 const output=[]
 for(const [k,obj] of Object.entries(source)){
  if(obj===original.s)output.push("import * as _all from '@film/vendor/three.module.js';export {_all as s}")
  else {
    const symbol=Object.keys(original.s).find(t=>original.s[t]===obj&&vendor[t]!==undefined)||other[k]
    if(!symbol){
      if(k==='Vi')output.push('export const Vi='+JSON.stringify(obj))
      else if(k==='kn')output.push("import {DirectionalLight} from '@film/vendor/three.module.js';export const kn=/* @__PURE__ */(()=>Object.getPrototypeOf(new DirectionalLight().shadow.constructor.prototype).constructor)()")
      else throw Error('Missing Three symbol '+k)
    }
    else output.push('export { '+symbol+' as '+k+' } from "'+shared+(vendor[symbol]===undefined?'three.core.js':'three.module.js')+'"')
  }
 }
 return output.join('\n')
}
const entry=[
 "export {R as combineCircuits,z as offsetCircuit} from './curve-file-YIqJdDMZ.js'",
 "export {Vo as clampInset,xo as allowAddPoint,ii as roofProfile} from './scene-camera-iHP7Wznx.js'",
 "export {W as radiusStops,X as withRadiusStops,c as maxTubeRadius,s as minTubeRadius} from './scene-curve-deGnkerw.js'",
 "export {c as profileSamples} from './color-curve-B1IShffD.js'",
 "export {i as createWalkCollider} from './backface-cull-DvBExgKm.js'",
 "export {separateCapsule,settleGround,walkRadius} from './camera-controls-DTBmQydB.js'",
 "export {G as canClipRepeat,H as canCsg,W as canRepeat,V as nodeRepeat,vt as normalizeRepeat,tt as hasCollider,Ft as defaultThickness} from './scene-node-Dbbxq1Ut.js'",
 "export {prepareTerrain,ar as openingBarriers,Tn as csgColliderDisabled,na as radialClipped,_n as noBase,Cn as rootCSG,mn as hasRootCSG,ta as repeatElements,Xi as clipPlanes,Zi as shapeMesh,vn as csgKey,kn as showInterior,wn as csgRepeated,ki as clippedCurve,Nn as clippedWall,Cs as tubeProfile2D,Os as terrainWithRoads,Es as nodesWithRoads,ks as roadKey} from './scene-camera-iHP7Wznx.js'",
 "export {rn as withCurveDetail,Xt as revealShell,Pt as clampShape,N as closeTube,_ as cornerPeers,d as clampPointRadius,f as clampPointTension} from './scene-curve-deGnkerw.js'",
 "export {mt as encodeDoc,dt as decodeDoc} from './chisel-store-VdnWkLku.js'",
 "export {Uo as resolveCamera,cr as tracks,Zn as pathOf,Cr as samplePath,Dr as orientation,Wr as frameCount,Ur as frameRate} from './semantic-class-C55zVBzP.js'",
 "export {_ as makeCamera} from './scene-camera-iHP7Wznx.js'",
 "export {rawPlacement,groundFilter,groundRetries,terrainProbe,Yt as mesh,Sn as csg,xn as needsCSG,Si as foliage,ro as wall,no as room,to as roof,Go as opening,Mr as roofPresets,ds as profiles,rs as lattice,ur as outline} from './scene-camera-iHP7Wznx.js'",
 "export {y as curve,v as point} from './scene-curve-deGnkerw.js'",
 "export {applyConstruction} from './construction-actions.mjs'",
 "export {shapeDraft,applyShape,describeShape,domePresets} from './native-shape-actions.mjs'",
 "export {dt as plants,mt as landscapes,s as curvePath,o as drawingNodes,writeSVG,writeDXF,parseDXF,convertDrawingPath,convertDrawingSegment} from './curve-file-YIqJdDMZ.js'",
].join('\n')
const result=await build({stdin:{contents:entry,resolveDir:assets,sourcefile:'scene-geometry-entry.mjs'},
  bundle:true,minify:true,treeShaking:true,write:false,format:'esm',target:'safari16',define:{Worker:'undefined'},legalComments:'inline',logLevel:'silent',
  loader:{'.wasm':'binary','.cube':'text'},plugins:[{name:'local-geometry',setup(b){
    b.onResolve({filter:/.*/},args=>{
      if(args.path.startsWith(shared))return {external:true,path:args.path}
      if(args.kind==='dynamic-import')return {path:'not-a-geometry-operation',namespace:'skip'}
      if(args.path.startsWith('.'))return {path:resolve(args.resolveDir,args.path),sideEffects:false}
    })
    b.onLoad({filter:/.*/,namespace:'skip'},()=>({contents:'throw Error("此动作需要原版宿主")'}))
    b.onLoad({filter:/\.m?js$/},({path})=>{
      let s=read(path,'utf8')
      if(path.endsWith('camera-controls-DTBmQydB.js'))s+='\nexport {Tt as separateCapsule, Dt as settleGround, s as walkRadius}'
      if(path.endsWith('scene-camera-iHP7Wznx.js')){
        // Use exactly the packaged Manifold bytes, in memory, in browsers
        // and the Node tests. The upstream Node shim otherwise attempts to
        // load a Vite browser external and access a file that isn't present.
        const nodeCheck='globalThis.process?.versions?.node&&globalThis.process?.type!=`renderer`'
        if(!s.includes(nodeCheck)||!s.includes('async function Tc(')||!s.includes('Dc=e,vt(e)'))throw Error('Manifold loader changed')
        s=s.replace(nodeCheck,'false')+'\n'+[
          "import _terrainWasm from './manifold-BE4c7gO-.wasm'",
          "export {wm as rawPlacement, Lm as groundFilter, Yp as groundRetries, Im as terrainProbe}",
          // Only the landform evaluator needs the manifold instance. The
          // prototype's other CSG operations already have their own engine.
          "let _terrainReady",
          "export function prepareTerrain(){return _terrainReady??=Tc({wasmBinary:_terrainWasm,locateFile:()=>''}).then(m=>{m.setup();vt(m);return true}).catch(e=>{_terrainReady=undefined;throw e})}"
        ].join('\n')
      }
      if(path.endsWith('curve-file-YIqJdDMZ.js'))s+='\nexport {PW as writeSVG, SW as writeDXF, CW as parseDXF, zW as convertDrawingPath, VW as convertDrawingSegment}'
      if(/three\.(core|module)-/.test(path))return {contents:exportsFor(path.includes('three.core-')?origCore:original),loader:'js'}
      const ast=parse(s,{ecmaVersion:'latest',sourceType:'module',allowHashBang:true})
      // The editor registers application-level actions on import. Exclude these
      // unrelated side effects and allow esbuild to discard unused lookup tables.
      const changes=[]
      for(let n of ast.body){
        if(n.type==='ExpressionStatement'&&/(?:semantic-class-|curve-file-|scene-node-)/.test(path)&&n.expression.type!=='AssignmentExpression')changes.push([n.start,n.end,';'])
        if(n.type==='VariableDeclaration')for(const d of n.declarations){
          if(!d.init||d.id.type!=='Identifier')continue
          const x=d.init
          if(['CallExpression','NewExpression','ConditionalExpression','SequenceExpression','LogicalExpression','MemberExpression','ObjectExpression','ArrayExpression'].includes(x.type))changes.push([x.start,x.end,'/* @__PURE__ */(()=>('+s.slice(x.start,x.end)+'))()'])
        }
      }
      let out='',pos=0
      for(const [i,j,value] of changes){out+=s.slice(pos,i)+value;pos=j}
      return {contents:out+s.slice(pos),loader:'js'}
    })
  }}]})
let code=result.outputFiles[0].text.replaceAll('import.meta.url','""')
console.log('native core',code.length,'browser references',code.match(/\b(?:document|window|fetch|localStorage|indexedDB|XMLHttpRequest)\b/g)?.length)
console.log('browser samples',[...code.matchAll(/\b(?:document|window|fetch|localStorage|indexedDB|XMLHttpRequest)\b/g)].filter((v,i)=>i%21===0).map(m=>code.slice(m.index-40,m.index+54)))
try{
 const n=await import('data:text/javascript;base64,'+Buffer.from(code.replaceAll(shared,'file://'+runtime+'/')).toString('base64'))
 for(const shape of ['box','cylinder','dome','tree','terrain']){
  const a=n.shapeDraft({shape,position:[0,0,0]})
  const g=shape==='tree'?n.foliage(a.params,a.pose):n.mesh(a,[a])
  if(!Number.isFinite(g.attributes.position.count)||g.attributes.position.count===0)throw Error('Missing '+shape)
  console.log(shape,g.attributes.position.count,n.describeShape(a,[a]).shapeParameters.length)
 }
 const room=n.room(null,[0,0,0],{plan:[[-2,0,-2],[2,0,-2],[2,0,2],[-2,0,2]]})
 console.log('room',n.mesh(room.wall,[room.wall,...room.points,...room.windows]).attributes.position.count)
 const encoded=n.encodeDoc([room.wall,...room.points,...room.windows],'').document
 if(n.decodeDoc(encoded).nodes.length!==encoded.nodes.length)throw Error('Stored node codec lost hierarchy')
 const s='// Derived offline geometry only. Regenerate from Viewfinder using tests/model-native.mjs.\n'+code
 write(resolve(v,'work/modelNative.js'),s)
}catch(e){console.error(e.message,e.stack?.split('\n').slice(1,6).map(t=>t.slice(-55)));process.exitCode=1}
