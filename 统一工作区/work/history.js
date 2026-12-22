const same=(a,b)=>a===b||JSON.stringify(a)===JSON.stringify(b)
const struct=v=>v!==null&&typeof v==='object'&&!Array.isArray(v)&&!ArrayBuffer.isView(v)
const clone=v=>structuredClone(v)
const keyFor=v=>v?.identity||v?.id
const keyed=rows=>rows.every(r=>struct(r)&&keyFor(r)!=null)&&rows.length===new Set(rows.map(keyFor)).size
// Apply only the fields an edit touched. A subsequently completed job may have added
// takes, versions and unrelated cameras, even if the user left the project.
export function mergeChange(from,to,live){
 if(same(from,to))return clone(live)
 if(same(live,from))return clone(to)
 if([from,to,live].every(Array.isArray)){
   if([from,to,live].every(keyed)){
    const src=new Map(from.map(a=>[keyFor(a),a])),end=new Map(to.map(a=>[keyFor(a),a])),now=new Map(live.map(a=>[keyFor(a),a]))
    const keys=to.map(keyFor)
    live.forEach((a,i)=>{const k=keyFor(a);if(!end.has(k)&&(!src.has(k)||!same(a,src.get(k))))keys.splice(i,0,k)})
    return keys.flatMap(k=>{
      if(!now.has(k))return src.has(k)?[]:[clone(end.get(k))]
      if(!end.has(k)||!src.has(k))return [clone(now.get(k))]
      return [mergeChange(src.get(k),end.get(k),now.get(k))]
    })
   }
   if([from,to,live].every(a=>a.every(el=>typeof el==='string'))){
    const add=to.filter(id=>!from.includes(id)),remove=from.filter(id=>!to.includes(id))
    return [...new Set([...live.filter(id=>!remove.includes(id)),...add])]
   }
 }
 if([from,to,live].every(struct)){
  const out=clone(live)
  for(const k of new Set([...Object.keys(from),...Object.keys(to)])){
   if(same(from[k],to[k]))continue
   if(!Object.hasOwn(to,k)&&same(live[k],from[k]))delete out[k]
   else out[k]=mergeChange(from[k],to[k],live[k])
  }
  return out
 }
 return clone(live)
}
export function createHistory(getProject){
 let undo=[],redo=[]
 const scope=(tx,s)=>tx.pid===getProject().id&&tx.sid===s.id
 function finish(){
   for(const tx of undo)if(!tx.after&&tx.pid===getProject().id){
    const current=getProject().scenes[tx.sid]
    tx.after=clone(current||tx.before)
    if(tx.field)tx.afterSet=getProject()[tx.field].slice()
   }
 }
 function remember(label,s,field=null){
  finish()
  let tx={label,pid:getProject().id,sid:s.id,before:clone(s),field}
  if(field)tx.beforeSet=getProject()[field].slice()
  undo.push(tx);queueMicrotask(()=>{if(!tx.after&&scope(tx,s))finish()});redo=redo.filter(e=>!scope(e,s))
 }
 function step(back,s){
  finish()
  let src=back?undo:redo,dest=back?redo:undo
  let ix=src.findLastIndex(t=>scope(t,s))
  if(ix<0)return null
  let [tx]=src.splice(ix,1);dest.push(tx)
  const a=back?'after':'before',b=back?'before':'after'
  const data=mergeChange(tx[a],tx[b],s)
  if(tx.field)getProject()[tx.field]=mergeChange(tx[a+'Set'],tx[b+'Set'],getProject()[tx.field])
  if(data.cams?.length)data.next=Math.max(data.next,...data.cams.map(c=>+c.id+1).filter(Number.isFinite))
  return {label:tx.label,data}
 }
 function record(label,before,after,pid=getProject().id) {
   if(!before||!after||before.id!==after.id||same(before,after))return
   finish()
   undo.push({label,pid,sid:before.id,before:clone(before),after:clone(after)})
   redo=redo.filter(e=>e.sid!==before.id||e.pid!==pid)
 }
 function snapshots(s){
   finish()
   const steps=undo.filter(tx=>scope(tx,s)&&tx.after&&!same(tx.before,tx.after))
   const result=[]
   for(const tx of steps){
    if(!same(tx.before.models,tx.after.models)||!same(tx.before.cams,tx.after.cams)||!same(tx.before.paths,tx.after.paths)||tx.before.ground!==tx.after.ground){
      if(!result.length)result.push({label:'编辑前',state:clone(tx.before)})
      result.push({label:tx.label,state:clone(tx.after)})
    }
   }
   return result
 }
 return {clear(){undo=[];redo=[]},finish,remember,step,record,snapshots,can:(back,s)=>(back?undo:redo).some(e=>scope(e,s))}
}
