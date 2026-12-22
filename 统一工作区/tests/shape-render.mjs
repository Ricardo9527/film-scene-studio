// Generate a local WebGL2 qualification page. It exercises only the actual
// prototype renderer, no source workspace, network or test-only app actions.
import {web} from '../work/paths.mjs'
import {resolve,dirname} from 'node:path'
import {fileURLToPath} from 'node:url'
import {writeFileSync} from 'node:fs'
import {mappedCore,mappedMain} from '../work/three-shared.mjs'
const tests=dirname(fileURLToPath(import.meta.url)),root=resolve(tests,'..')
const {build}=await import(resolve(process.env.FS_DEPS||root,'node_modules/esbuild/lib/main.js'))
const js=await build({entryPoints:[resolve(tests,'shape-render.js')],bundle:true,minify:true,
 alias:{'@film':web,three:resolve(web,'vendor/three.module.js')},format:'iife',define:{'import.meta.resolve':'undefined'},write:false,target:'safari16',
 loader:{'.wasm':'binary'},plugins:[{name:'single-three',setup(b){
  b.onLoad({filter:/three\.(core|module)-[a-zA-Z0-9_-]+\.js$/},a=>({contents:a.path.includes('three.core-')?mappedCore:mappedMain,loader:'js'}))
 }}]})
const output=process.argv[2]||resolve(root,'inspect/shape-render.html')
writeFileSync(output,`<!doctype html><meta charset="utf-8"><title>白模 · 像素与深度实测</title>
<style>
*{box-sizing:border-box}body{margin:0;background:#191a1d;color:#dde0e5;font:14px system-ui,sans-serif}
main{max-width:1230px;margin:auto;padding:17px}header{display:flex;align-items:center;border-bottom:1px solid #3c3e43;padding:0 0 18px;gap:20px}
h1{font-size:20px;margin:0}section{display:grid;gap:13px;grid-template-columns:repeat(3,minmax(0,1fr));padding:12px 0}
figure{margin:0}figure canvas{width:100%;height:auto;display:block;border-radius:4px;background:#121214}
figcaption{display:flex;justify-content:space-between;align-items:center;padding-top:9px}code{color:#a4a9b3;font:12px ui-monospace,monospace}
output{margin-left:auto;font-size:14px;color:#f3c26b}footer{font-size:13px;color:#aeb4bf;display:grid;gap:6px}pre{white-space:pre-wrap}
</style><main><header><h1>白模 · 像素与深度实测</h1><code>Film Scene / WebGL 2</code><output>采集中…</output></header><section></section><footer></footer></main>
<script>${js.outputFiles[0].text.replace(/<\/script/gi,'<\\/script')}</script>`)
console.log(output)
