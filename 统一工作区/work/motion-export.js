// Same WebCodecs → software fallback and timeline retiming used in the Windows
// Viewfinder player. Dependencies are bundled at build time, never fetched.
import {
  BufferSource,BufferTarget,CanvasSource,EncodedPacketSink,EncodedVideoPacketSource,
  Input,MP4,Mp4OutputFormat,Output,QUALITY_VERY_HIGH,QUALITY_HIGH,QUALITY_MEDIUM,QUALITY_LOW,QUALITY_VERY_LOW,canEncodeVideo,
} from 'mediabunny'
import {GIFEncoder,quantize,applyPalette} from 'gifenc/dist/gifenc.esm.js'

const output=()=>new Output({format:new Mp4OutputFormat(),target:new BufferTarget()})
const mp4Quality=value=>[QUALITY_VERY_LOW,QUALITY_LOW,QUALITY_MEDIUM,QUALITY_HIGH,QUALITY_VERY_HIGH][Math.round(value*4)]
const tick=()=>globalThis.scheduler?.yield?.()||new Promise(r=>setTimeout(r,0))
const isVideo=bytes=>bytes.length>12&&String.fromCharCode(...bytes.subarray(4,8))==='ftyp'

async function packetTimes(bytes,fps,count){
  const source=new Input({formats:[MP4],source:new BufferSource(bytes)}),movie=output()
  try{
    const track=await source.getPrimaryVideoTrack()
    if(!track)throw Error('编码结果没有视频轨道')
    const decoderConfig=await track.getDecoderConfig()
    if(!decoderConfig)throw Error('无法读取 H.264 参数')
    const sink=new EncodedVideoPacketSource('avc')
    movie.addVideoTrack(sink)
    await movie.start()
    let n=0
    for await(const packet of new EncodedPacketSink(track).packets()){
      await sink.add(packet.clone({timestamp:n/fps,duration:1/fps}),n===0?{decoderConfig}:undefined)
      n++
    }
    if(n!==count)throw Error('编码结果帧数不一致')
    await movie.finalize()
    return new Uint8Array(movie.target.buffer)
  } finally {source.dispose()}
}
async function nativeEncoder(source,read,count,fps,quality,progress){
  const movie=output(),cam=new CanvasSource(source,{codec:'avc',quality})
  movie.addVideoTrack(cam)
  try{
    await movie.start()
    for(let i=0;i<count;i++){
      await read(i)
      await cam.add(i/fps,1/fps)
      await progress(i+1,count)
    }
    await movie.finalize()
    return new Uint8Array(movie.target.buffer)
  }catch(err){
    await movie.cancel().catch(()=>{})
    throw err
  }
}
async function softwareEncoder(src,read,count,fps,quality,progress){
  const {default:HME}=await import('h264-mp4-encoder/embuild/dist/h264-mp4-encoder.web.js')
  if(!HME?.createH264MP4Encoder)throw Error('本地 H.264 编码器未打包')
  const enc=await HME.createH264MP4Encoder()
  try{
    enc.outputFilename='film-scene-'+(globalThis.crypto?.randomUUID?.()||Math.random().toString(36).slice(2))+'.mp4'
    enc.width=src.width;enc.height=src.height
    // The WASM writer only accepts an integer rate. Remux the actual timebase below.
    enc.frameRate=30;enc.quantizationParameter=Math.round(32-16*quality)
    enc.initialize()
    for(let i=0;i<count;i++){
      const pixels=await read(i,true)
      enc.addFrameRgba(new Uint8Array(pixels.buffer,pixels.byteOffset,pixels.byteLength))
      await progress(i+1,count)
    }
    enc.finalize()
    const bytes=enc.FS.readFile(enc.outputFilename)
    return await packetTimes(bytes,fps,count)
  }finally{
    try{enc.FS.unlink(enc.outputFilename)}catch{}
    enc.delete()
  }
}
async function gifEncoder(src,read,count,fps,quality,progress,settings){
  const gif=GIFEncoder()
  const colors=[64,128,256].includes(+settings.colors)?+settings.colors:quality<.34?64:quality<.67?128:256
  const fmt=settings.grid||settings.format,format=fmt==='rgb444'?'rgb444':'rgb565'
  // The GIF format uses centiseconds. Round *cumulative* timestamps, leaving
  // fractional-frame error at the end of the whole clip below one tick.
  for(let i=0;i<count;i++){
    const pixels=await read(i,true)
    const palette=quantize(pixels,colors,{format}),indices=applyPalette(pixels,palette,format)
    const delay=(Math.round(100*(i+1)/fps)-Math.round(100*i/fps))*10
    gif.writeFrame(indices,src.width,src.height,{palette,delay,repeat:settings.loop===false?-1:0})
    await progress(i+1,count)
  }
  gif.finish()
  return gif.bytes()
}
export async function encodeFrames(opts){
  const {count,fps,width,height,kind,getFrame,onProgress,signal}=opts
  if(!['mp4','gif'].includes(kind))throw Error('请选择 MP4 或 GIF')
  if(!Number.isSafeInteger(count)||count<1||!Number.isFinite(fps)||fps<=0||![width,height].every(n=>Number.isSafeInteger(n)&&n>0)||typeof getFrame!=='function')throw Error('无效的视频尺寸、帧数或帧率')
  if(kind==='mp4'&&(width%2||height%2))throw Error('H.264 要求画面宽高均为偶数。请调整输出尺寸。')
  if(kind==='gif'&&(fps>100||width>65535||height>65535))throw Error('超出 GIF 的时间或尺寸范围')
  const q=Number.isFinite(opts.quality)?Math.min(1,Math.max(0,opts.quality)):.85
  const canvas=typeof document==='undefined'?new OffscreenCanvas(width,height):document.createElement('canvas')
  canvas.width=width;canvas.height=height
  const ctx=canvas.getContext('2d',{alpha:false,willReadFrequently:kind==='gif'||typeof VideoEncoder==='undefined'})
  if(!ctx)throw Error('无法建立视频导出画布')
  let prev=performance.now(),observerError=null,last=0
  const frame=async(i,rgba=false)=>{
    try{
      signal?.throwIfAborted()
      const el=await getFrame(i)
      if(!el||!el.width||!el.height)throw Error('第 '+(i+1)+' 帧没有可读取画面')
      ctx.drawImage(el,0,0,width,height)
      if(rgba)return ctx.getImageData(0,0,width,height).data
    }catch(e){observerError=e;throw e}
  }
  const report=async(done,total)=>{
    if(done>last){last=done;onProgress?.(done,total)}
    if(performance.now()-prev>16){await tick();prev=performance.now()}
  }
  try{
    if(kind==='gif'){
      const bytes=await gifEncoder(canvas,frame,count,fps,q,report,opts)
      if(String.fromCharCode(...bytes.slice(0,3))!=='GIF')throw Error('GIF 编码失败')
      return new Blob([bytes],{type:'image/gif'})
    }
    let bytes
    const level=mp4Quality(q)
    const supported=typeof VideoEncoder!=='undefined'&&await canEncodeVideo('avc',{width,height,quality:level,frameRate:fps}).catch(()=>false)
    if(supported){
      try{bytes=await nativeEncoder(canvas,frame,count,fps,level,report)}
      catch(e){if(observerError||signal?.aborted)throw e}
    }
    if(!bytes||!isVideo(bytes)){
       try{bytes=await softwareEncoder(canvas,frame,count,fps,q,report)}
       catch(e){
        if(observerError||signal?.aborted)throw e
        throw Error('此环境无法导出 H.264 MP4。'+(e?.message||'本地编码器不可用。'))
       }
    }
    if(!isVideo(bytes))throw Error('MP4 封装无效')
    return new Blob([bytes],{type:'video/mp4'})
  }finally{canvas.width=canvas.height=0}
}
