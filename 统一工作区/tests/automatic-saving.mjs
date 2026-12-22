import {test} from 'node:test'
import assert from 'node:assert/strict'
import {automaticSaving,projectSignature} from '../host/document-save.js'

test('selection and playback do not count as edits, real changes do',()=>{
 const scene={id:'a',name:'场景 01',cams:[],models:[],paths:[{t:0,keys:[0,4]}]}
 const p={id:'A',current:'a',scenes:{a:scene}}
 const original=projectSignature(p)
 Object.assign(scene,{selection:{type:'cam',id:'01'},last:'01',layer:'plan',selectionSet:['01'],hideStart:true})
 scene.paths[0].t=3
 assert.equal(projectSignature(p),original)
 for(const edit of [s=>s.cams.push({id:'03'}),s=>s.models.push({kind:'box'}),s=>s.paths[0].keys.push(12),s=>s.name='天台',s=>s.prompt='门口']){
   const next=structuredClone(p)
   edit(next.scenes.a)
   assert.notEqual(projectSignature(next),original)
 }
})

test('idle, drag, concurrent edits, failed write, close and manual mode',async t=>{
 globalThis.document=new EventTarget()
 globalThis.window=new EventTarget()
 t.mock.timers.enable({apis:['setTimeout','setInterval']})
 let draft=0,saved=0,writes=0,allow=true,active=false
 const alerts=[]
 const api={U:{autoSave:true},changes:{finish(){}},toastMsg:v=>alerts.push(v)}
 const saver=automaticSaving(api,{dirty:()=>draft!==saved,busy:()=>active,drain:async()=>{},
   write:async()=>{const atStart=draft;writes++;await Promise.resolve();if(allow)saved=atStart;return allow}})
 const step=async ms=>{t.mock.timers.tick(ms);await new Promise(resolve=>setImmediate(resolve))}
 const edit=()=>{draft++;document.dispatchEvent(new Event('input'))}
 saver.start()
 await step(12000)
 assert.equal(writes,0)
 document.dispatchEvent(new Event('pointerdown'));edit();edit()
 await step(1600)
 assert.equal(writes,0)
 window.dispatchEvent(new Event('pointerup'))
 t.mock.timers.tick(1000)
 edit()
 await step(0)
 assert.equal(saved,2)
 await step(1000)
 assert.equal(saved,3)
 edit()
 assert.equal(await saver.flush(),'saved')
 assert.equal(saved,4)
 allow=false;edit();await step(1000)
 assert.equal(alerts.length,1)
 assert.equal(await saver.flush(),'failed')
 assert.equal(saved,4)
 allow=true
 assert.equal(await saver.flush(),'saved')
 assert.equal(saved,5)
 api.U.autoSave=false;edit();await step(15000)
 assert.equal(saved,5)
 assert.equal(await saver.flush(),'manual')
 api.U.autoSave=true;active=true
 assert.equal(await saver.flush(),'busy')
 active=false
 assert.equal(await saver.flush(),'saved')
 assert.equal(await saver.flush(),'clean')
})
