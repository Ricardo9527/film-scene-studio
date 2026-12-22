'use strict'
const {check,extension,positive}=require('./cloud-protocol.cjs')
const {PNG}=require('pngjs')

// Same single-channel float scanlines as work/resources.js encodeZ.
function encodeZ(values,width,height) {
  const str=t=>Buffer.from(t+'\0')
  const ints=(...ns)=>Buffer.from(new Int32Array(ns).buffer)
  const attr=(name,type,data)=>Buffer.concat([str(name),str(type),ints(data.length),data])
  const box=ints(0,0,width-1,height-1),one=ints(0x3f800000)
  const header=Buffer.concat([ints(20000630,2),
    attr('channels','chlist',Buffer.concat([str('Y'),ints(2,0,1,1),Buffer.alloc(1)])),
    attr('compression','compression',Buffer.alloc(1)),attr('dataWindow','box2i',box),attr('displayWindow','box2i',box),
    attr('lineOrder','lineOrder',Buffer.alloc(1)),attr('pixelAspectRatio','float',one),
    attr('screenWindowCenter','v2f',ints(0,0)),attr('screenWindowWidth','float',one),Buffer.alloc(1)])
  const stride=width*4,raw=Buffer.from(values.buffer)
  const out=Buffer.alloc(header.length+height*(stride+16))
  header.copy(out)
  for (let y=0;y<height;y++) {
    const pos=header.length+8*height+y*(stride+8)
    out.writeBigUInt64LE(BigInt(pos),header.length+8*y)
    out.writeInt32LE(y,pos)
    out.writeInt32LE(stride,pos+4)
    raw.copy(out,pos+8,y*stride,(y+1)*stride)
  }
  return out
}
function linearDepth(buffer,{lens:{width,height},low,high}) {
  check(extension(buffer)==='png' && buffer.readUInt32BE(16)===width && buffer.readUInt32BE(20)===height &&
    [8,16].includes(buffer[24]) && buffer[25]===0,'对数深度需要与相机同尺寸的灰度 PNG。')
  const {data,depth}=PNG.sync.read(buffer,{skipRescale:true})
  const white=2**depth-1
  const samples=new Float32Array(width*height)
  for (let i=0;i<samples.length;i++) {
    const value=data[i*4]
    if (value) samples[i]=low*(high/low)**(1-value/white)
  }
  check(samples.some(n=>n>0 && Number.isFinite(n)),'深度图没有有效采样。')
  return encodeZ(samples,width,height)
}
function exrHeader(buffer,lens) {
  const error='EXR 文件不完整或与当前深度网格不匹配。'
  check(extension(buffer)==='exr',error)
  let i=8,matched=false
  function word() {
    const end=buffer.indexOf(0,i)
    check(end>=0,error)
    const value=buffer.toString('ascii',i,end)
    i=end+1
    return value
  }
  for (;;) {
    const name=word()
    if (!name) break
    const type=word(),size=buffer.readUInt32LE(i)
    i+=4
    check(i+size<=buffer.length,error)
    if (name==='dataWindow') {
      check(!matched && type==='box2i' && size===16,error)
      const width=buffer.readInt32LE(i+8)-buffer.readInt32LE(i)+1,height=buffer.readInt32LE(i+12)-buffer.readInt32LE(i+4)+1
      check(positive(width) && positive(height) && (!lens || width===lens.width && height===lens.height),error)
      matched=true
    }
    i+=size
  }
  check(matched && buffer.length-i>8,error)
}
async function verifyDepth(buffer,lens) {
  exrHeader(buffer,lens)
  const {decodeDepth}=await import('./exr.mjs')
  const {data,width,height,header}=decodeDepth(buffer)
  check(header.channels.length===1 && data.length===width*height &&
    data.some(n=>n>0 && Number.isFinite(n)),'Atlas 深度图没有有效采样。')
}
async function photo(buffer,imageSize,sizes,formats=['png','jpg','webp']) {
  const ext=extension(buffer)
  check(formats.includes(ext),'图片格式无效。')
  const {width,height}=await imageSize(buffer)
  check(positive(width) && positive(height) && (!sizes || sizes.some(([w,h])=>width===w && height===h)),'图片不完整或尺寸与机位不一致。')
  return ext
}
module.exports={linearDepth,verifyDepth,photo,exrHeader}
