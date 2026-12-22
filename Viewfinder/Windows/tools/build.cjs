'use strict'
const path=require('node:path')
const fs=require('node:fs')
const {createHash}=require('node:crypto')
const {execFileSync}=require('node:child_process')

const root=path.resolve(__dirname,'..'), viewfinder=path.dirname(root), repo=path.dirname(viewfinder)
const workspace=path.join(repo,'统一工作区')
const dist=path.join(root,'dist'), unified=path.join(dist,'Unified')
const deps=path.resolve(process.env.FS_DEPS||workspace,'node_modules')
const withoutExample=process.argv.includes('--without-example')
const copy=(from,to)=>{
  const file=path.join(dist,to)
  fs.mkdirSync(path.dirname(file),{recursive:true})
  fs.cpSync(from,file,{recursive:true,filter:name=>!['.DS_Store','__pycache__'].includes(path.basename(name))})
}
const digest=file=>createHash('sha256').update(fs.readFileSync(file)).digest('hex')

// The optional example can be extracted from either release ZIP.
if (!fs.existsSync(path.join(deps,'esbuild/package.json'))) throw Error('请先在统一工作区运行 npm ci')
const compiler=require(path.join(deps,'esbuild'))
compiler.buildSync({entryPoints:[path.join(root,'src/exr.mjs')],outfile:path.join(dist,'native/exr.mjs'),
  platform:'node',target:'node24',bundle:true,format:'esm',legalComments:'inline'})
execFileSync(process.execPath,[path.join(workspace,'work/build.mjs'),path.dirname(deps),...(withoutExample?['--without-example']:[])],{
  cwd:workspace,stdio:'inherit',env:{...process.env,
    ...(process.env.FILM_SCENE_EXAMPLE?{FILM_SCENE_EXAMPLE:path.resolve(process.env.FILM_SCENE_EXAMPLE)}:{}),
    FILM_SCENE_VARIANT:'studio',FILM_SCENE_WORKSPACE_OUT:unified}
})
// Distribute exactly the modules used by the Mac Studio adapter.
const mcp=path.join(viewfinder,'MCP'), schemas=path.join(viewfinder,'Web/ChiselOriginal/assets')
for(const name of ['server','alignment','alignment-preview','blockout-review','blockout-guidance',
  'blockout-metrics','blockout-visual','blockout-png','studio','studio-reuse'])
  copy(path.join(mcp,name+'.mjs'),'MCP/'+name+'.mjs')
for(const name of ['chisel-original.json','skills'])copy(path.join(mcp,name),'MCP/'+name)
for(const name of fs.readdirSync(schemas).filter(x=>x==='agent-groups.mjs'||x.endsWith('-schema.mjs')))
  copy(path.join(schemas,name),'Web/ChiselOriginal/assets/'+name)
for(const name of ['three.core.js','LICENSE']) copy(path.join(viewfinder,'Web/vendor',name),'Web/vendor/'+name)
fs.writeFileSync(path.join(dist,'MCP/variant'),'studio\n')
compiler.buildSync({entryPoints:['storage','storage-worker'].map(n=>path.join(root,'src',n+'.cjs')),
  outdir:path.join(dist,'MCP'),outExtension:{'.js':'.cjs'},bundle:true,platform:'node',format:'cjs',target:'node24',legalComments:'inline'})
for(const name of ['mediabunny','lucide-static','gifenc','h264-mp4-encoder'])
  copy(path.join(deps,name,['gifenc','h264-mp4-encoder'].includes(name)?'LICENSE.md':'LICENSE'),'Licenses/'+name+'.txt')
for(const name of ['pngjs','three','yauzl','pend']) copy(path.join(root,'node_modules',name,'LICENSE'),'Licenses/'+name+'.txt')
copy(path.join(workspace,'work/Codec-notices.md'),'Licenses/Codec-notices.md')
const loader=fs.readFileSync(path.join(root,'node_modules/three/examples/jsm/loaders/EXRLoader.js'),'utf8')
fs.writeFileSync(path.join(dist,'Licenses/OpenEXR.txt'),loader.slice(0,loader.indexOf('class EXRLoader')))
copy(path.join(viewfinder,'Web/vendor/libs/fflate.LICENSE'),'Licenses/fflate.txt')
const hasExample=fs.existsSync(path.join(unified,'TeaHouse.json'))
const hashes={}
for (const name of ['Workspace.html',...(hasExample?['TeaHouse.json']:[])]) {
  hashes[name]=digest(path.join(unified,name))
}
const info={version:require('../package.json').version,macBaseline:'0.3.13',platform:'win32-x64',
  electron:require('electron/package.json').version,example:hasExample,hashes}
fs.writeFileSync(path.join(dist,'build.json'),JSON.stringify(info,null,2)+'\n')
console.log(info)
