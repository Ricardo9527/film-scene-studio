import {web,atlas,depsRoot} from '../work/paths.mjs'
import {tmpdir} from 'node:os'
import {readFileSync,writeFileSync,mkdtempSync} from 'node:fs'
import {resolve,dirname} from 'node:path'
import {fileURLToPath} from 'node:url'
import {execFileSync} from 'node:child_process'
const here=dirname(fileURLToPath(import.meta.url)),td=process.argv[3]||mkdtempSync(resolve(tmpdir(),'fs-ply-'))
const es=await import(resolve(process.argv[2]||depsRoot,'node_modules/esbuild/lib/main.js'))
const file=resolve(atlas,'35.spz')
const out=resolve(td,'libply.mjs')
await es.build({entryPoints:[resolve(here,'../work/splats.js')],bundle:true,format:'esm',platform:'node',alias:{'@film':web},outfile:out})
const {Splats}=await import(out)
const ply=await Splats.prototype.ply({spz:new Uint8Array(readFileSync(file))})
const target=resolve(td,'35-source.ply')
writeFileSync(target,new Uint8Array(await ply.arrayBuffer()))
execFileSync(process.execPath,[resolve(here,'splat-check.mjs'),target,file],{stdio:'inherit'})
