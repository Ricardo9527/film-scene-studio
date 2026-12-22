import {web,depsRoot} from '../work/paths.mjs'
import {mappedCore,mappedMain} from '../work/three-shared.mjs'
import {resolve,dirname} from 'node:path'
import {fileURLToPath} from 'node:url'
import {createHash} from 'node:crypto'
const root=resolve(dirname(fileURLToPath(import.meta.url)),'..')
const engine=await import(resolve(depsRoot,'node_modules/esbuild/lib/main.js'))
export async function bundle(contents,resolveDir=resolve(root,'work')){
 const b=await engine.build({stdin:{resolveDir,contents},nodePaths:[resolve(depsRoot,'node_modules')],bundle:true,format:'esm',target:'es2022',platform:'node',plugins:[{name:'shared-three',setup(b){
   b.onLoad({filter:/three\.(core|module)-[a-zA-Z0-9_-]+\.js$/},a=>({contents:a.path.includes('three.core-')?mappedCore:mappedMain,loader:'js'}))
 }}],loader:{'.wasm':'binary'},write:false,alias:{'@film':web,'@trial':web,'three':resolve(web,'vendor/three.module.js')},logLevel:'silent'})
 let script=b.outputFiles[0].text
 try{return await import('data:text/javascript;base64,'+Buffer.from(script).toString('base64'))}
 catch(e){let msg=e.stack?.split('\n').slice(-12).map(a=>a.slice(-110));throw Error(e.message+'\n'+msg.join('\n'))}
}
export function checksum(g){return createHash('sha256').update(g.attributes.position.array).digest('hex').slice(0,12)}
