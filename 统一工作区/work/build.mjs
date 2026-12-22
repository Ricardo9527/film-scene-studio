import {mappedCore,mappedMain} from './three-shared.mjs'
import fs from 'node:fs'
import {resolve,join,dirname} from 'node:path'
import {fileURLToPath,pathToFileURL} from 'node:url'
import {web,depsRoot} from './paths.mjs'
const here=dirname(fileURLToPath(import.meta.url)), target=resolve(here,'..')
const deps=resolve(process.argv[2]?.startsWith('--')?depsRoot:process.argv[2]||depsRoot,'node_modules'), iconDir=join(deps,'lucide-static')
for(const name of ['esbuild','lucide-static','mediabunny','h264-mp4-encoder','gifenc','acorn']){
 if(!fs.existsSync(join(deps,name,'package.json')))throw Error('缺少 '+name+'。请在 '+target+' 运行 npm ci 并检查 FS_DEPS。')
}
const esbuild=await import(pathToFileURL(join(deps,'esbuild/lib/main.js')).href)
const utf=path=>fs.readFileSync(path,'utf8'), file=name=>utf(join(here,name))
const hostDir=process.env.FILM_SCENE_WORKSPACE_OUT||join(target,'dist/Unified')
// Studio loads the example separately. A clean build machine can use an
// explicitly provided resource, or exercise the editor without private assets.
function example(){
 const path=process.env.FILM_SCENE_EXAMPLE || join(target,'.example/TeaHouse.json')
 if(process.argv.includes('--without-example') || (!process.env.FILM_SCENE_EXAMPLE&&!fs.existsSync(path)))return {data:[],splats:[]}
 const sample=JSON.parse(utf(path))
 if(!sample?.data?.length||!sample?.splats?.length)throw Error('无效的竹林茶楼示例')
 return sample
}
const {data,splats}=example()
const icons={},files=fs.readdirSync(here).filter(f=>hostDir||f!=='unifiedInput.js')
const list=new Set(['icons.txt',...files.filter(f=>f.endsWith('.icons'))].flatMap(f=>file(f).trim().split(/\s+/)))
for(const f of files.filter(x=>x.endsWith('.js')))for(const m of file(f).matchAll(/['"]([a-z][a-z0-9-]+)['"]/g))if(fs.existsSync(join(iconDir,'icons',m[1]+'.svg')))list.add(m[1])
if(hostDir)for(const name of ['text','images','image','box','info'])list.add(name)
for(const name of list){
 const path=join(iconDir,'icons',name+'.svg')
 if(!fs.existsSync(path)){console.error('unknown icon',name);continue}
 icons[name]=utf(path).split(/<svg[^>]*>/)[1].split('</svg>')[0].trim()
}
const extras=[join(here,'Codec-notices.md'),join(deps,'h264-mp4-encoder/LICENSE.md'),join(deps,'gifenc/LICENSE.md')]
const notice=[...extras,join(iconDir,'LICENSE'),...['LICENSE','libs/fflate.LICENSE','spark/LICENSE','forma/LICENSE','forma/NOTICE.md'].map(f=>join(web,'vendor',f))].map(utf).join('\n')
const plugins=[{name:'components',setup(build){
 // Use the Viewfinder SVG and status strings intact. The live camera is supplied by the common workspace.
 build.onLoad({filter:/[\\/]coverage-panel\.js$/},a=>({contents:utf(a.path)+'\nexport {drawScene,hints};',loader:'js'}))
 build.onLoad({filter:/[\\/]spark\.module\.js$/},a=>{
  const s=utf(a.path)
  // Use the project's current Three.Timer on Spark's no-custom-clock path.
  const source=s.replaceAll(': new THREE.Clock();',': filmTimer();')
  return {contents:source+'\nfunction filmTimer(){ const clock=new THREE.Timer(); return {getElapsedTime(){clock.update();return clock.getElapsed()}} }',loader:'js'}
 })
 build.onLoad({filter:/three\.(core|module)-[a-zA-Z0-9_-]+\.js$/},a=>({contents:a.path.includes('three.core-')?mappedCore:mappedMain,loader:'js'}))
 build.onLoad({filter:/[\\/]chisel-import\.js$/},a=>({contents:utf(a.path).replaceAll('import.meta.url','document.baseURI'),loader:'js'}))
 build.onLoad({filter:/h264-mp4-encoder\.web\.js$/},a=>({contents:utf(a.path)+'\nexport default HME;',loader:'js'}))
 build.onLoad({filter:/palette-presets-BE6KnwYX\.js$/},a=>({
  contents:utf(a.path).replace(/\/assets\/(film-scene-lens-(?:default|dust|grime|scratches)\.png)/g,(_,name)=>'data:image/png;base64,'+fs.readFileSync(join(dirname(a.path),name)).toString('base64')),loader:'js'
 }))
}}]
// A dedicated local worker keeps navigation and Cancel responsive while the
// same camera and coverage maths run on a detached snapshot.
const samplePaths=JSON.parse(file('samplePaths.json'))
const worker=entry=>esbuild.build({
 entryPoints:[join(here,entry)],alias:{'@film':web,'three':join(web,'vendor/three.module.js')},
 bundle:true,minify:true,write:false,format:'iife',target:'safari16',legalComments:'inline'
})
const [planner,archiver]=await Promise.all([worker('cameraPlanWorker.js'),worker('workspacePackWorker.js')])
if(hostDir)plugins.unshift((await import('./modelRuntime.mjs')).modelPlugin)
if(hostDir)plugins.unshift((await import('../host/seams.mjs')).hostPlugin)
const b=await esbuild.build({entryPoints:[join(here,'app.js')],alias:{'@film':web,'@trial':web,'three':join(web,'vendor/three.module.js')},bundle:true,minify:true,define:{'import.meta.resolve':'undefined',__FS_PLANNER__:JSON.stringify(planner.outputFiles[0].text),__FS_ARCHIVER__:JSON.stringify(archiver.outputFiles[0].text),__FS_SAMPLE_PATHS__:JSON.stringify(samplePaths)},nodePaths:[deps],write:false,format:'iife',target:'safari16',legalComments:'none',loader:{'.wasm':'binary','.cube':'text'},plugins})
const css=['style.css',...files.filter(f=>f.endsWith('.css')&&f!=='style.css'&&f!=='layout.css'),'layout.css'].filter(f=>files.includes(f)).map(f=>file(f)+(['media.css','motion.css'].includes(f)?'\n':'')).join('\n')
const html=file('shell.html').replace('/*style*/',()=>hostDir?css+'\n'+file('../host/chrome.css')+'\n'+file('../host/start.css'):css).replace('<!--assets-->',()=>'<script type="application/json" id="assets">'+JSON.stringify({icons,data,splats})+'</script>').replace('/*app*/',()=>b.outputFiles[0].text.replace(/<\/script/gi,'<\\/script'))+'\n<!--\n'+notice.replaceAll('-->','-- >')+'\n-->\n'
if(hostDir){
 fs.mkdirSync(hostDir,{recursive:true})
 if(data.length)fs.writeFileSync(join(hostDir,'TeaHouse.json'),JSON.stringify({data,splats}))
 else fs.rmSync(join(hostDir,'TeaHouse.json'),{force:true})
 const empty=html.replace('<body>',`<body>
<div id="studioOpening" role="status">正在打开工程…</div>
<script>if(window.studioLaunching)document.documentElement.classList.add('studio-launching')</script>`).replace(/<script type="application\/json" id="assets">[\s\S]*?<\/script>/,()=>'<script type="application/json" id="assets">'+JSON.stringify({icons,data:[],splats:[]})+'</script>').replaceAll('载入竹林茶楼','载入工程').replace('<title>竹林茶楼','<title>统一工作区')
 if(data.length&&empty.length>=html.length)throw Error('sample isolation failed')
 fs.writeFileSync(join(hostDir,'Workspace.html'),empty)
 process.exit(0)
}
