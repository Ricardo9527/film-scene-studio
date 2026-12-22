import {workspaceZip} from './workspaceZip.js'

const write=workspaceZip()
self.onmessage=({data})=>{
 try{
   const archive=write(data)
   if(archive)self.postMessage({archive},[archive.buffer])
   else self.postMessage({next:true})
 }catch(error){self.postMessage({failure:error.message})}
}
self.onmessageerror=()=>self.postMessage({failure:'无法接收工程素材'})
