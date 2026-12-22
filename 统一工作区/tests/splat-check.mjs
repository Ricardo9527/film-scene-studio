import {readFileSync} from 'node:fs'
import {gunzipSync} from 'node:zlib'
import {createHash} from 'node:crypto'
import assert from 'node:assert/strict'
const data=readFileSync(process.argv[2]),src=gunzipSync(readFileSync(process.argv[3]))
const mark=Buffer.from('end_header\n'),idx=data.indexOf(mark)+mark.length
const header=data.toString('ascii',0,idx)
const count=Number(header.match(/element vertex (\d+)/)?.[1]),n=(header.match(/property float /g)||[]).length
assert.equal(count,src.readUInt32LE(8));assert.equal(count,524288)
assert.equal(n,17);assert.equal(idx+count*n*4,data.byteLength)
let err=0,rms=0,qe=0
const factor=2**src[13]
for(let i=0;i<count;i++){
 const o=idx+4*i*n
 for(let j=0;j<n;j++)assert(Number.isFinite(data.readFloatLE(o+4*j)))
 let sum=0;for(let j=13;j<=16;j++)sum+=data.readFloatLE(o+4*j)**2
 qe=Math.max(qe,Math.abs(Math.sqrt(sum)-1))
 for(let j=0;j<3;j++){
   const d=data.readFloatLE(o+4*j)-src.readIntLE(16+i*9+j*3,3)/factor
   err=Math.max(err,Math.abs(d));rms+=d*d
 }
}
console.log({count,n,bytes:data.length,hash:createHash('sha256').update(data).digest('hex'),version:src.readUInt32LE(4),sh:src[12],err,rms:Math.sqrt(rms/count/3),qe})
assert.equal(err,0);assert(qe<1e-6)
