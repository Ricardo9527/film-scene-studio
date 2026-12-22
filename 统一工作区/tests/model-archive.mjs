import {bundle} from './model-run.mjs'
import assert from 'node:assert/strict'
const M=await bundle("export * from './modelGeometry.js';export * from './modelIO.js';export * from './modelArchive.js';export {qOf} from './core.js';export {unzipSync,zipSync} from '@film/vendor/libs/fflate.module.js'")
try{
const seed=M.construct('box',[1,2,3]),camera={pose:{x:1,y:2,z:7,pitch:-12,yaw:32,roll:14,lens:56,depth:7},name:'带横滚',enabled:true}
const raw=await M.writeChisel({models:seed,cams:[camera],ground:true})
const parsed=await M.readModelFile(new File([raw],'pose.chisel'),[0,0,0])
assert.ok(M.qOf(parsed.cameras[0].pose).angleTo(M.qOf(camera.pose))<1e-6);assert.ok(Math.abs(parsed.cameras[0].pose.lens-56)<1e-6)
console.log('PASS 姿态和焦距')
}catch(e){console.error(e.message,e.stack?.split('\n').map(l=>l.slice(-108)).slice(0,7));process.exitCode=1}
