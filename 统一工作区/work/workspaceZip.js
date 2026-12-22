import {zipSync} from '@film/vendor/libs/fflate.module.js'
import {bytes} from './base64.js'

// Shared by the embedded worker and hosts without Worker support. The v2
// manifest retains photo EXRs and splats. Take frames remain separate files.
export function workspaceZip(){
 const files={}
 let manifest
 return packet=>{
   if(packet.manifest)manifest={...packet.manifest,photos:[]}
   else if(packet.photo)manifest.photos.push(packet.photo)
   else if(packet.path){
     const v=packet.content
     files[packet.path]=typeof v==='string'?bytes(v.replace(/^data:[^,]*,/,'')):v
   }else if(packet.finish){
     files['manifest.json']=new TextEncoder().encode(JSON.stringify(manifest))
     return zipSync(files,{level:0})
   }
 }
}
