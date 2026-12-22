import {copy,clamp} from './core.js'
import {fieldsOf,groupsOf,tracks,fixed,hasKey,timesFor,touch,authorProgress} from './motion-path.js'

export const ref=(group,t)=>group+'@'+t
export const unref=token=>{const [group,t]=token.split('@');return {group,t:+t}}
export function expanded(p,group,t){
 return (group==='master'?groupsOf(p):[group]).filter(g=>hasKey(p,g,t)).map(g=>ref(g,t))
}
export function everything(p,group='master'){
 return new Set(timesFor(p,group).flatMap(t=>expanded(p,group,t)))
}
export function selectedAt(p,set,group,t){
 const all=expanded(p,group,t)
 return all.length>0&&all.every(x=>set.has(x))
}
export function mapKeys(p,selected,fn){
 let changed=false
 for(const token of selected){
   const {group,t}=unref(token)
   for(const k of fieldsOf(p,group)){
    const item=p.keys[k].find(a=>a.t===t)
    if(item)changed=fn(item,k,group)||changed
   }
 }
 if(changed){if([...selected].some(token=>unref(token).group==='progress'))authorProgress(p);touch(p)}
 return changed
}
export function copyKeys(p,selected){
 const list=[]
 mapKeys(p,selected,(item,k,group)=>{list.push({k,group,item:copy(item)});return false})
 return list
}
export function pasteKeys(p,items){
 if(!items?.length)return new Set()
 const result=new Set(),start=Math.min(...items.map(({item})=>item.t))
 for(const {k,group,item} of items){
  const at=item.t-start+p.t
  if(at>p.end||!p.keys[k]||group==='progress'&&(at===0||at===p.end))continue
  p.keys[k]=p.keys[k].filter(n=>n.t!==at)
  p.keys[k].push({...copy(item),t:at});p.keys[k].sort((a,b)=>a.t-b.t)
  result.add(ref(group,at))
 }
 if(result.size){if(items.some(item=>item.group==='progress'))authorProgress(p);touch(p)}
 return result
}
export function eraseKeys(p,tokens){
 let dirty=false
 for(const token of tokens){
  const {group,t}=unref(token)
  if(fixed(p,group,t))continue
  for(const k of tracks[group]){
   const arr=p.keys[k],i=arr.findIndex(o=>o.t===t)
   if(i>=0){arr.splice(i,1);dirty=true}
  }
 }
 if(dirty){if([...tokens].some(token=>unref(token).group==='progress'))authorProgress(p);touch(p)}
 return dirty
}
export function shiftKeys(p,tokens,requested,reverse=false){
 const keys=[...tokens].map(unref),pinned=new Set(keys.filter(a=>fixed(p,a.group,a.t)).map(a=>a.t))
 const free=keys.filter(k=>!pinned.has(k.t))
 if(!free.length)return null
 const byTime=free.map(o=>o.t),lo=Math.min(...byTime),hi=Math.max(...byTime)
 if(reverse&&hi===lo)return null
 let left=-lo,right=p.end-hi
 for(const item of free){
   const f=timesFor(p,item.group).filter(t=>!tokens.has(ref(item.group,t)))
   const prev=f.filter(t=>t<item.t).at(-1),next=f.find(t=>t>item.t)
   if(prev!=null)left=Math.max(left,prev+1-item.t)
   if(next!=null)right=Math.min(right,next-1-item.t)
 }
 const dx=reverse?0:clamp(Math.round(requested),left,right)
 if(!reverse&&!dx)return null
 const mapping=new Map(),next=new Set()
 for(const {group,t} of keys){
   const at=pinned.has(t)?t:reverse?lo+hi-t:t+dx
   if(t!==at&&hasKey(p,group,at)&&!tokens.has(ref(group,at)))return null
   mapping.set(ref(group,t),at);next.add(ref(group,at))
 }
 let n=0
 for(const [group,ks] of Object.entries(tracks))for(const k of ks){
   for(const item of p.keys[k]){
     const at=mapping.get(ref(group,item.t))
     if(at!=null&&item.t!==at){item.t=at;if(reverse&&item.tangent!=null)item.tangent=-item.tangent;n++}
   }
   p.keys[k].sort((a,b)=>a.t-b.t)
 }
 if(!n)return null
 if(keys.some(key=>key.group==='progress'))authorProgress(p)
 touch(p);return {next,dx}
}
export function restorePosition(p,previous,tokens){
 for(const token of tokens){
  const {group,t}=unref(token)
  for(const k of tracks[group]){
    let at=previous.keys[k].find(x=>x.t===t)
    if(!at)p.keys[k]=p.keys[k].filter(x=>x.t!==t)
  }
 }
 touch(p)
}
export function duplicate(p,id,name,reset=true){
 const result=copy(p)
 result.id=id;result.name=name
 result.takes=[];result.selected=null;result.submitted=false;result.takeover=false
 result.locked=false;result.hidden=false
 if(reset){result.draft=null;result.t=0;result.view='shot';result.outside=null}
 return result
}
