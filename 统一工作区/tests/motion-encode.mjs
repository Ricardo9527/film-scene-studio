// Run the actual, browser-targeted bundle with a deterministic RGBA canvas fixture.
// No browser, real project files, telemetry, or generation services are involved.
import {depsRoot} from '../work/paths.mjs'
import {resolve,dirname} from 'node:path'
import {fileURLToPath} from 'node:url'
import {execFileSync} from 'node:child_process'
import {readFileSync,writeFileSync} from 'node:fs'
import {createRequire} from 'node:module'
import assert from 'node:assert/strict'
import vm from 'node:vm'
const home=dirname(fileURLToPath(import.meta.url)),require=createRequire(import.meta.url)
const deps=process.argv[2]||resolve(depsRoot,'node_modules')
const {build}=require(resolve(deps,'esbuild'))
const b=await build({entryPoints:[resolve(home,'../work/motion-export.js')],nodePaths:[deps],bundle:true,minify:true,platform:'browser',format:'iife',target:'safari16',globalName:'FilmSceneEncoder',write:false,plugins:[{name:'browser-wasm',setup(build){
 build.onLoad({filter:/h264-mp4-encoder\.web\.js$/},a=>({contents:readFileSync(a.path,'utf8')+'\nexport default HME;',loader:'js'}))
}}]})
class RGBACanvas{
 constructor(width=0,height=0){this.width=width;this.height=height}
 getContext(){let frame
  return{drawImage:(canvas)=>{frame=canvas},getImageData:()=>({data:frame.buffer})}
 }
}
const context={setTimeout,clearTimeout,performance,crypto,AbortController,AbortSignal,DOMException,console,TextDecoder,TextEncoder,Blob,URL,Uint8Array,Uint8ClampedArray,Uint16Array,Uint32Array,Int32Array,Int8Array,Uint32Array,Float32Array,Float64Array,DataView,ArrayBuffer,WebAssembly,structuredClone,atob,btoa,ReadableStream,WritableStream,TransformStream,Headers,Response,HTMLCanvasElement:RGBACanvas,OffscreenCanvas:RGBACanvas,document:{createElement:()=>new RGBACanvas(),currentScript:null},navigator:{userAgent:'Test',platform:'MacIntel',hardwareConcurrency:8},location:{href:'http://localhost/'},MessageChannel,queueMicrotask}
context.self=context;context.window=context
vm.createContext(context)
try{
vm.runInContext(b.outputFiles[0].text,context,{filename:'motion-encode.bundle.js'})
const {encodeFrames}=context.FilmSceneEncoder
const width=Number(process.env.FS_W)||320,height=Number(process.env.FS_H)||180,count=12
const getFrame=async i=>{
 const c=new RGBACanvas(width,height)
 c.buffer=new Uint8ClampedArray(width*height*4)
 for(let y=0;y<height;y++)for(let x=0;x<width;x++){
   const idx=4*(y*width+x),hilite=x>i*20&&x<i*20+35&&y>40&&y<130
   c.buffer[idx]=hilite?252:Math.round(x*100/width)
   c.buffer[idx+1]=hilite?177:Math.round(y*180/height)
   c.buffer[idx+2]=hilite?74:72
   c.buffer[idx+3]=255
 }
 return c
}
const spec={width,height,count,quality:.8,getFrame}
for(const [kind,fps] of [['gif',12],['mp4',24],['mp4',30000/1001]]){
 const progress=[]
 const out=await encodeFrames({...spec,kind,fps,onProgress:(n,total)=>{assert.equal(total,count);progress.push(n)}})
 assert.deepEqual(progress,Array.from({length:count},(_,i)=>i+1))
 assert.equal(out.type,kind==='mp4'?'video/mp4':'image/gif')
 const input=Buffer.from(await out.arrayBuffer())
 const name=resolve(home,'motion-test-'+width+'-'+Math.round(fps)+'.'+kind);writeFileSync(name,input)
 const raw=execFileSync('ffprobe',['-v','error','-count_frames','-show_entries','stream=width,height,codec_name,nb_read_frames,duration,avg_frame_rate','-of','json',name],{encoding:'utf8'})
 const info=JSON.parse(raw).streams[0]

 assert.equal(info.width,width);assert.equal(info.height,height);assert.equal(+info.nb_read_frames,count)
 assert.equal(info.codec_name,kind==='gif'?'gif':'h264')
 if(info.duration)assert.ok(Math.abs(+info.duration-count/fps)<.011)
 const decode=execFileSync('ffmpeg',['-v','error','-i',name,'-fps_mode','passthrough','-pix_fmt','rgb24','-f','rawvideo','pipe:1'],{maxBuffer:width*height*count*4})
 assert.equal(decode.length,width*height*count*3)
 const red=(i,x)=>decode[(i*height*width+80*width+x)*3]
 assert.ok(red(0,12)>160&&red(0,232)<150&&red(11,12)<150&&red(11,232)>160)
 console.log(kind,Math.round(fps*1e5)/1e5,info,input.length+' bytes, first and last frames verified')
}
await assert.rejects(encodeFrames({...spec,kind:'mp4',width:319,fps:24}),/偶数/)
await assert.rejects(encodeFrames({...spec,kind:'gif',getFrame:()=>null,fps:24}),/第 1 帧/)
console.log('OK invalid size and missing frame')
}catch(e){console.error(String(e.message).slice(0,180),e.stack?.split('\n').map(l=>l.slice(0,150)).slice(-9).join('\n'));process.exit(1)}
