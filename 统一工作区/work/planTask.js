// The normal build embeds the worker once inside the local HTML. No fetch,
// CDN, network URL or permanent background task is needed.
export function runPlanner(packet,signal,progress){
 if(typeof __FS_PLANNER__!=='string')throw Error('未打包机位规划器')
 const src=__FS_PLANNER__
 const url=URL.createObjectURL(new Blob([src],{type:'text/javascript'}))
 return new Promise((resolve,reject)=>{
   let worker,settled=false
   const finish=(fn,value)=>{
     if(settled)return
     settled=true
     worker?.terminate()
     signal.removeEventListener('abort',cancel)
     URL.revokeObjectURL(url)
     fn(value)
   }
   const cancel=()=>finish(reject,new DOMException('已取消','AbortError'))
   if(signal.aborted)return cancel()
   signal.addEventListener('abort',cancel,{once:true})
   try{
     worker=new Worker(url,{name:'Film Scene · 自动布置'})
     worker.onmessage=({data})=>{
       if(data.phase)return progress(data.phase)
       if(data.failure)return finish(reject,new Error(data.failure))
       finish(resolve,data.result)
     }
     worker.onerror=e=>{e.preventDefault();finish(reject,new Error(e.message||'机位规划器未启动'))}
     worker.onmessageerror=()=>finish(reject,new Error('无法读取场景'))
     worker.postMessage(packet)
   }catch(error){finish(reject,error)}
 })
}
