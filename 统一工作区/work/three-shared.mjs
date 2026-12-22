import {resolve} from 'node:path'
import {pathToFileURL} from 'node:url'
import {web} from './paths.mjs'
const assets=resolve(web,'ChiselOriginal/assets')
const local=(root,name)=>import(pathToFileURL(resolve(root,name)).href)
const original=await local(assets,'three.module--siJ5jIJ.js')
const origCore=await local(assets,'three.core-DPcSYvwZ.js')
const runtime=resolve(web,'vendor')
const vendor=await local(runtime,'three.module.js')
const core=await local(runtime,'three.core.js')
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
export const mappedCore=exportsFor(origCore),mappedMain=exportsFor(original)
