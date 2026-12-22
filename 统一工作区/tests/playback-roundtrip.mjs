import {readFileSync} from 'node:fs'
import assert from 'node:assert/strict'
import {bundle} from './model-run.mjs'
const {qOf,getPose,readPath,outputOf,readyPath,unzipSync,exportPath,stamp}=await bundle("export * from './core.js';export * from './motion-path.js';export {unzipSync} from '@film/vendor/libs/fflate.module.js'")
const read=file=>readFileSync(new URL('./fixtures/playback/'+file,import.meta.url))
const files=unzipSync(read('存读/夜景双轨.fsdemo'))
const s=JSON.parse(new TextDecoder().decode(files['manifest.json'])).project.scenes.night
const release={paths: JSON.parse(readFileSync(new URL('../work/samplePaths.json',import.meta.url)))}
const hot=JSON.parse(read('连续播放/热区.json'))
assert(hot.every(a=>a.play==='暂停'))
assert(hot.slice(1).every((a,i)=>a.pip>hot[i].pip))
assert.deepEqual(release.paths.map(r=>r.t),[72,5])
const format=outputOf(s)
assert.equal(s.paths.length,2)
for(const p of s.paths){
 readyPath(p)
 const orbit=p.kind==='orbit',tag=orbit?'环绕':'手动'
 const raw=read('存读/竹林茶楼_夜景_'+p.name+'.json')
 assert(raw.equals(read('存读/竹林茶楼 副本_夜景_'+p.name+'.json')))
 // Browser outputs above must match byte for byte. Node and WebKit can
 // differ at the final ULP of sin/cos. Compare calibrated values numerically.
 const simulated=JSON.parse(exportPath(p,'夜景',getPose,format))
 const closeTo=(a,b)=>{
  if(typeof a==='number')return assert(Math.abs(a-b)<1e-9,String(a)+' differs from '+b)
  if(a===null||typeof a!=='object')return assert.equal(a,b)
  assert.deepEqual(Object.keys(a),Object.keys(b))
  for(const k of Object.keys(a))closeTo(a[k],b[k])
 }
 closeTo(simulated,JSON.parse(raw))
 closeTo(JSON.parse(exportPath(readyPath(release.paths.find(q=>p.name===q.name)),'夜景',getPose,format)),simulated)
 const {cameras,fps}=JSON.parse(raw)
 const rebuilt=await readPath({name:'read.json',text:()=>raw.toString()},27,p.base)
 assert.equal(cameras.length,orbit?120:145)
 assert.equal(p.t,orbit?78:31);assert.equal(p.outside.lens,30)
 let max=0
 for(const [i,frame] of cameras.entries()){
  const q=getPose(rebuilt,i,null,format),b=getPose(p,i,null,format)
  for(const a of ['x','y','z','lens'])max=Math.max(max,Math.abs(b[a]-q[a]))
  assert(Math.abs(qOf(q).dot(qOf(b)))>1-1e-9)
  assert.equal(frame.intrinsics.width,1280);assert.equal(frame.intrinsics.height,720)
 }
 assert(max<1e-7)
 if(orbit)assert.equal(new Set(cameras.map(f=>f.extrinsics.position.join(','))).size,120)
 else assert.deepEqual(p.keys.x.map(k=>k.t),[0,72,144])
 const samples=JSON.parse(read('连续播放/'+tag+'.json'))
 let prev=-1
 for(const r of samples){
   assert.equal(r.play,'暂停')
   assert.equal(r.pip,stamp(+r.frame,fps))
   assert.notEqual(+r.frame,prev)
   prev=+r.frame
   const shot=getPose(p,+r.frame,null,format)
   const fields=['x','y','z','yaw','pitch','roll','lens']
   fields.forEach((name,i)=>assert(Math.abs(shot[name]-Number(r.camera[i]))<.000501,name))
   assert.match(r.file,/\.jpg$/)
 }
 console.log('PASS',p.name,cameras.length,'帧，实包存读、再次导出字节一致，位置与焦距最大数值差',max,'。连续播放采样',samples.length,'次，时间码、七项相机值一致')
}
