// Pointer gestures only create the actual parametric object when the last step is accepted.
import * as T from '@film/vendor/three.module.js'
const up=new T.Vector3(0,1,0)
const ROUND=['spheroid','cylinder','capsule','torus','dome']
export function buildSteps(api,hooks){
 const {pos,snap,ray,pixel,project,line,make,reset,active,normalClick}=hooks
 const view=()=>api.$('#view')
 const a=()=>active(),redraw=api.redraw
 const room=n=>n.kind==='room'&&!n.freeform
 const solid=n=>['box','blob',...ROUND].includes(n.kind)
 const horizontal=(n,x,y)=>{
  const r=ray(x,y)
  const level=n.build.base.y
  const p=r.intersectPlane(new T.Plane(up,-level),new T.Vector3())
  if(p&&p.distanceTo(r.origin)<Math.max(600,n.build.base.distanceTo(r.origin)*8))return p
  const delta=new T.Vector3(x-n.build.startX,0,y-n.build.startY).multiplyScalar(pixel(n.build.base))
  return n.build.base.clone().add(delta)
 }
 function begin(n,e,x,y){
  const base=pos(x,y,e.shiftKey)
  n.cursor=base
  n.build={phase:'extent',base,last:base.clone(),startX:x,startY:y,refY:y,held:e.pointerId,dragged:false}
  if(e.pointerId!=null)view().setPointerCapture?.(e.pointerId)
  redraw()
 }
 function measure(n){
   const {base,last,height,roof}=n.build
   const x0=Math.min(base.x,last.x),x1=Math.max(base.x,last.x),z0=Math.min(base.z,last.z),z1=Math.max(base.z,last.z)
   const w=x1-x0,d=z1-z0
   const center=new T.Vector3((x0+x1)/2,base.y,(z0+z1)/2)
   return {w,d,center,h:height??0,roof:roof??0,rect:[[x0,z0],[x1,z0],[x1,z1],[x0,z1]].map(([x,z])=>new T.Vector3(x,base.y,z))}
 }
 function advance(){
  const n=a(),d=n?.build
  if(!d)return
  const m=measure(n)
  if(d.phase==='extent'){
    if(!(m.w>.014&&m.d>.014))return api.toastMsg('请斜向拖出有宽度和进深的底面')
    d.phase='height';d.refY=d.y??d.startY;d.initial=room(n)?3:Math.min(m.w,m.d);d.height=d.initial
  }else if(d.phase==='height'&&room(n)){
    d.phase='roof';d.refY=d.y;d.roof=0
  }else{
    const plan=room(n)?m.rect.map(p=>p.clone().sub(m.center).toArray()):null
    make(n.kind,n.choice,m.center,plan,m)
    reset();return
  }
  redraw()
 }
 function move(e,x,y){
  const n=a(),d=n?.build
  if(!d||d.held!=null&&d.held!==e.pointerId)return false
  d.y=y
  if(d.phase==='extent'){
    if(Math.hypot(x-d.startX,y-d.startY)>4)d.dragged=true
    d.last=snap(horizontal(n,x,y),e.shiftKey,d.base)
    d.last.y=d.base.y
  }else{
   const y0=d.refY??y,dy=(y0-y)*pixel(d.base),height=d.phase==='height'
   const raw=height?d.initial+dy:dy
   const min=height?.05:0
   const next=Math.max(min,snap(new T.Vector3(0,raw,0),e.shiftKey).y)
   if(height)d.height=next
   else d.roof=next
  }
  redraw();return true
 }
 function upEvent(e){
  const n=a(),d=n?.build
  if(!d||d.held==null||d.held!==e.pointerId)return
  d.held=null
  if(e.type==='pointercancel'){n.build=null;redraw();return}
  if(d.dragged)advance()
  else if(!room(n)){n.cursor=d.base;n.build=null;normalClick()}
 }
 function down(e,x,y){
  const n=a()
  if(!n||e.button!==0||n.camera)return false
  if(n.build){move(e,x,y);advance();return true}
  if(!solid(n)&&!room(n))return false
  begin(n,e,x,y);return true
 }
 function back(){
  const n=a(),d=n?.build
  if(!d)return false
  if(d.phase==='roof'){d.phase='height';d.initial=d.height;d.refY=d.y;delete d.roof}
  else if(d.phase==='height'&&room(n)){d.phase='extent';delete d.height;d.held=null}
  else n.build=null
  redraw();return true
 }
 function render(){
  const n=a(),d=n?.build
  if(!d)return null
  const m=measure(n),t=room(n)
  const top=m.rect.map(p=>p.clone().addScaledVector(up,m.h))
  const traces=[]
  const loop=points=>line([...points,points[0]].map(project))
  traces.push(loop(m.rect))
  if(m.h){
   traces.push(loop(top))
   top.forEach((p,i)=>traces.push(line([project(p),project(m.rect[i])])))
   if(t&&m.roof>0){
    const ridge=[top[0].clone().lerp(top[3],.5),top[1].clone().lerp(top[2],.5)].map(p=>p.addScaledVector(up,m.roof))
    traces.push(line(ridge.map(project)))
    top.forEach((p,i)=>traces.push(line([project(p),project(ridge[+(i===1||i===2)])])))
   }
  }
  if(ROUND.includes(n.kind)){
    for(const y of [0,m.h]){
      const pts=Array.from({length:49},(_,i)=>{const phi=i*Math.PI/24;return project(m.center.clone().add(new T.Vector3(Math.cos(phi)*m.w/2,y,Math.sin(phi)*m.d/2)))})
      traces.push(line(pts))
    }
  }
  const hints={extent:'确定底面',height:t?'拉起墙体':'调整高度',roof:'上移起脊 · 零高为平顶'}
  return {svg:'<path d="'+traces.join('')+'" stroke="#efc263" stroke-width="1.4" fill="none"/>',label:hints[d.phase],note:'底面 '+m.w.toFixed(2)+' × '+m.d.toFixed(2)+' m'+(m.h?'　高 '+m.h.toFixed(2)+' m':'')+(d.phase==='roof'?'　脊高 '+m.roof.toFixed(2)+' m':'')}
 }
 return {down,move,upEvent,advance,back,render}
}
