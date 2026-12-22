import {workspaceZip} from './workspaceZip.js'

export const urlProps=['lineURL','url','depthURL','inputDepthURL','idURL','voxelURL','movieURL','posterURL']

// Snapshot already owns the project and serialized mesh arrays. Photo metadata
// can still share mutable poses, review snapshots and frames with the editor.
// Copy their containers while retaining immutable base64 strings and blobs.
function photoFields(value){
 if(value===null||typeof value!=='object'||value instanceof Blob)return value
 if(ArrayBuffer.isView(value))return value.slice()
 if(Array.isArray(value))return value.map(photoFields)
 const result={...value}
 for(const key of Object.keys(result))result[key]=photoFields(result[key])
 return result
}
function capture(snap){
 const {modelData,...metadata}=snap
 const packets=[{manifest:{...metadata,photos:[],modelData}}],reads=new Map(),pending=[]
 // Start reading every object URL before the editor can release the sources.
 // Keep the blobs alive for the entire write, including a worker fallback.
 function add(a,key,path){
   const content=a[key],part={path,content}
   if(typeof content==='string'&&content.startsWith('blob:')){
     if(!reads.has(content))reads.set(content,fetch(content).then(response=>{
       if(!response.ok)throw Error('本地媒体已失效')
       return response.blob()
     }))
     pending.push(reads.get(content).then(blob=>{part.content=blob}))
   }
   packets.push(part);a[key]='internal/'+path
 }
 for(const source of snap.photos){
   const photo=photoFields(source)
   packets.push({photo})
   if(photo.builtIn)continue
   for(const [i,frame] of (photo.atlasFrames||[]).entries())for(const key of ['rgb','exr','confidence','mask']){
     if(frame[key])add(frame,key,'media/'+photo.id+'/frames/'+i+'/'+key)
   }
   for(const key of urlProps)if(photo[key] instanceof Blob||/^(blob:|data:)/.test(photo[key])){
     add(photo,key,'media/'+photo.id+'/'+key)
   }
 }
 packets.push({finish:true})
 return {packets,ready:Promise.all(pending)}
}

// A file:// WKWebView and its blob: worker may have different opaque origins.
// Resolve blobs in the page and transfer only disposable buffers. Keep the
// original Blob for retries. Use the same read size as the native bridge.
const blockSize=768*1024
async function localBytes(blob){
 if(blob.size<=blockSize)return new Uint8Array(await blob.arrayBuffer())
 const result=new Uint8Array(blob.size)
 for(let i=0;i<blob.size;i+=blockSize){
   result.set(new Uint8Array(await blob.slice(i,i+blockSize).arrayBuffer()),i)
 }
 return result
}

// One archive per worker. Each reply requests the next photo or media file,
// so serialization of a movie or large EXR collection never runs in one task.
function background(packets){
 return new Promise(resolve=>{
   let worker,url,at=0,done=false
   function finish(bytes){
     if(done)return
     done=true
     worker?.terminate()
     if(url)URL.revokeObjectURL(url)
     resolve(bytes)
   }
   async function send(){
     try{
       const packet=packets[at++]
       if(packet.content instanceof Blob){
         const content=await localBytes(packet.content)
         if(!done)worker.postMessage({...packet,content},[content.buffer])
       }else worker.postMessage(packet)
     }catch{finish(null)}
   }
   try{
     url=URL.createObjectURL(new Blob([__FS_ARCHIVER__],{type:'text/javascript'}))
     worker=new Worker(url,{name:'Film Scene · 保存工程'})
     worker.onerror=e=>{e.preventDefault();finish(null)}
     worker.onmessageerror=()=>finish(null)
     worker.onmessage=({data})=>{
       if(data?.next&&at<packets.length)send()
       else finish(at===packets.length&&data?.archive instanceof Uint8Array?data.archive:null)
     }
     send()
   }catch{finish(null)}
 })
}
async function localArchive(packets){
 const write=workspaceZip()
 for(const packet of packets){
   const archive=write(packet.content instanceof Blob?{...packet,content:await localBytes(packet.content)}:packet)
   if(archive)return archive
 }
}
export async function packWorkspace(snap,{asBytes=false}={}){
 const {packets,ready}=capture(snap)
 await ready
 const threaded=typeof __FS_ARCHIVER__==='string'&&typeof Worker==='function'
 const bytes=(threaded&&await background(packets))||await localArchive(packets)
 return asBytes?bytes:new Blob([bytes],{type:'application/zip'})
}
