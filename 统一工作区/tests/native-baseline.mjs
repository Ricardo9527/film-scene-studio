// The fixtures are the flattened property descriptors written by the original
// Viewfinder/Tests/chisel-props.test.swift, independent of this prototype.
import {readFileSync} from 'node:fs'
import assert from 'node:assert/strict'
import {bundle} from './model-run.mjs'
const {P,G}=await bundle("export * as P from './modelProperties.js';export * as G from './modelGeometry.js'")
const translation={'properties.position':'位置','properties.rotation':'旋转','properties.scale':'缩放'}
const shared=new Set(['boolean','repetition','surface'])
const changes=[]
let count=0
const flat=(sections,prefix='')=>sections.flatMap(s=>{
 const branch=prefix+s.id
 return s.fields.map(f=>({key:branch+'/'+f.id,section:s.title||'',kind:f.kind,label:translation[f.labelKey]||f.label||f.id,
  value:JSON.stringify(f.value??null),options:(f.options||[]).map(o=>String(o.value)).join('|'),min:f.min??null,max:f.max??null,unit:f.unit??null,disabled:!!f.disabled}))
  .concat(flat(s.sections||[],branch+'.'))
})
for(const kind of ['box','wall','roof','room','curve','tree','multi']){
 const orig=JSON.parse(readFileSync(new URL('fixtures/original-'+kind+'.json',import.meta.url)))
 const position=JSON.parse(orig.fields.find(x=>x.key==='transform/position').value)
 const ns=G.construct(kind==='multi'?'room':kind,position,0),one=ns[0],ids=[one.id]
 one.name=orig.title
 // The native Oak creator samples a fresh seed on each insertion.
 if(kind==='tree'){
   assert(Number.isSafeInteger(one.params.seed))
   one.params.seed=JSON.parse(orig.fields.find(f=>f.key.endsWith('/seed')).value)
 }
 if(kind==='multi'){
  ns.push(...G.construct('box',[0,0,0]))
  ids.unshift(ns.at(-1).id) // The native fixture selects [box, room].
 }
 const read=flat(P.sectionsFor(ns,ids,{})),ref=orig.fields.filter(f=>!shared.has(f.key.split('/')[0]))
 const before=changes.length
 const remaining=new Map(read.map(f=>[f.key,f]))
 for(const f of ref){
   const got=remaining.get(f.key)
   if(!got)changes.push([kind,f.key,'field missing'])
   else for(const k in f)if(f[k]!==got[k])changes.push([kind,f.key,k,String(f[k]).slice(0,60),String(got[k]).slice(0,60)])
   remaining.delete(f.key)
 }
 for(const [key] of remaining)changes.push([kind,key,'added'])
 count+=ref.length
 console.log(kind,ref.length,'fields',changes.length-before,'differences')
}
if(changes.length)console.log(changes)
assert.equal(changes.length,0)
console.log('PASS '+count+' original fields compared. Shared modifiers are covered in modifiers.mjs.')
