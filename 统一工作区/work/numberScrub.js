import {lengthField,setLength} from './cameraReadout.js'
// Delegate numeric edits once, including controls rendered after a scene
// change or in an open dialog. The owning module still validates and commits
// its own values. Preview uses input, release emits exactly one change.
import {lensMM,clamp} from './core.js'
import {set} from './space.js'

const number='input:is([type=number],[inputmode=decimal],[inputmode=numeric],[data-input="mo:keytime"],[data-input="mo:progress"],[data-input="mo:radius"],[data-input="mo:tilt"],[data-input="mo:eye"],[data-input="mo:speed"],[data-input="mo:hold"])'
const excluded='.mpNumber,.nsExact,button:not([data-a^="mo:"]),[data-noscrub]'
const codeOf=el=>el.dataset.input||el.dataset.range||el.id
const maxSeed=9223372036854775807n
const clean=x=>String(+x.toFixed(8))
const valueAt=(el,prop,fallback)=>el.getAttribute(prop)!=null&&el[prop]!==''&&Number.isFinite(+el[prop])?+el[prop]:fallback
const quantize=(n,step,min)=>step>0?min+Math.round((n-min)/step)*step:n
const nearest=(list,v)=>list.reduce((a,b)=>Math.abs(v-b)<Math.abs(v-a)?b:a)
const usable=el=>el?.isConnected&&!el.matches(':disabled,[readonly]')&&!el.closest('[inert],[hidden]')
const emit=(el,type,extra={})=>el.dispatchEvent(Object.assign(new Event(type,{bubbles:true}),{scrub:true},extra))
const take=e=>{if(e.cancelable)e.preventDefault();e.stopImmediatePropagation()}
function numericText(text){
 const s=String(text).trim().replace(/(?:\s*(?:[%°×]|mm|px|m\/s|fps|秒|米|帧|m|s))$/i,'').trim()
 return s?Number(s):NaN
}

function resolveControl(target){
 if(!target?.closest||target.closest(excluded)||target.matches('input[type=range],select,textarea,[contenteditable],input:not([type=number],[inputmode=decimal],[inputmode=numeric])[type]'))return
 const time=target.closest('button.mo-time,button.mo-length,.mo-inspector button[data-a="mo:timing"],.mo-timing button[data-a="mo:fps"],#mo-frame,#fnum')
 if(time)return {host:time,clock:true}
 if(target.closest('button'))return
 const out=target.closest('output,#movieNow,#replayLabel')
 if(out){
   const range=out.matches('output')?out.previousElementSibling:out.nextElementSibling
   if(range?.matches('input[type=range]'))return {host:out,el:range,out}
   return
 }
 let el=target.matches(number)?target:null
 const label=target.closest('label,.mdModLabel,.mo-field,.row,.ma-slider,.textRow,.regionRow')
 if(!el&&label){
   const candidates=label.querySelectorAll(number)
   if(candidates.length===1)el=candidates[0]
   else if(candidates.length===0){
     const sliders=label.querySelectorAll('input[type=range]')
     if(sliders.length===1&&sliders[0].nextElementSibling?.tagName==='OUTPUT')
       return {host:label,el:sliders[0],out:sliders[0].nextElementSibling}
   }
 }
 if(!el||el.closest('.mpNumber,.nsExact'))return
 const paired=el.closest('.ma-slider')?.querySelector('input[type=range]')
 const host=el.closest('label,.mdModLabel')||el
 return {host,el:paired||el,display:el}
}
function bounds(el,code,api){
 // The creation dialog and the inspector express the same physical values.
 // Keep scrub sensitivity independent of the input's DOM id and range.
 if(code==='moRadius')code='mo:radius'
 if(code==='moTilt')code='mo:tilt'
 const isRange=el.type==='range'
 let min=valueAt(el,'min',isRange?0:-Infinity),max=valueAt(el,'max',isRange?100:Infinity)
 let step=valueAt(el,'step',el.type==='number'&&!el.hasAttribute('step')?1:0)
 const label=el.getAttribute('aria-label')||el.parentElement?.textContent||''
 const large=/^(job:seed|ma:ed:seed)$/.test(code)
 const count=code==='mo:count'||code==='howMany'||/数量|种子|副本数|排数|列数|个数|段数|层数|边数/.test(label)
 if(large||count){step=1;if(large)min=0}
 const key=code.split(':').at(-1)
 const isPose=/^(?:st:pose:|mo:shot:)/.test(code)||code==='lens'||code==='roll'
 if(isPose){
   if(key==='lens'){min=lensMM(0);max=lensMM(Infinity)}
   if(key==='smooth'){min=0;max=2}
   if(key==='lookAt'){min=0;max=100}
   if(key==='pitch'){max=code.startsWith('mo:')?89.9:89.99;min=-max}
   if(key==='yaw'||key==='roll'){min=-180;max=180}
 }
 if(['mo:progress','mo:hold','mo:eye','mo:speed','mo:keytime','moTime','mo:radius'].includes(code)){
   min=['mo:radius','mo:eye','mo:speed'].includes(code) ? .1 : 0
   if(code==='mo:radius'){max=1000;step=0}
   if(code==='mo:progress')max=100
   if(code==='mo:hold')max=30
   if(code==='mo:eye')max=120
   if(code==='mo:speed')max=40
   if(code==='mo:keytime'||code==='moTime'){
     const p=api.path?.();if(p){max=p.end/p.fps;step=1/p.fps}
   }
 }
 if(code==='mo:tilt'){min=-89;max=89;step=0}
 const angle=/^moX-(yaw|pitch|roll)$/.test(code)||/°|角度|旋转|水平角|俯仰/.test(label)||/:(yaw|roll|pitch|tilt)$|^roll$|^mdPoser/.test(code)
 const speed=Number(el.dataset.scrubStep)||(
   large||count ? .25 :
   step>0&&Number.isFinite(min)&&Number.isFinite(max)&&max>min?Math.max(step/7,(max-min)/240):
   key==='lens'||angle ? .1 : key==='lookAt' ? .5 : key==='smooth' ? .01 :
   code==='mo:sec' ? .02 : step>0 ? step/3 : .01)
 return {min,max,step,speed,large}
}

// Inputs with a displayed value in another unit use an explicit inverse.
// Opacity 0..1, output 0..100, and the sixteen depth levels are different.
function presentation(api,el,out,code){
 const raw=n=>n
 if(!out)return {shown:raw,value:raw}
 if(code==='job:fidelity')return {shown:n=>n*100/15,value:n=>n*15/100}
 if(code==='pr:fill'||out.dataset.unit==='%')return {shown:n=>n*100,value:n=>n/100}
 if(code==='pr:replay')return {shown:n=>n+1,value:n=>n-1}
 if(code==='md:pref:rung'&&api.U.modelTools&&api.model.controls?.step){
   const t=api.U.modelTools,before=t.rung,points=new Map()
   try{for(let i=+el.min;i<=+el.max;i++){t.rung=i;points.set(i,api.model.controls.step())}}
   finally{t.rung=before}
   return {shown:n=>points.get(n),value:n=>Array.from(points.keys()).find(i=>points.get(i)===nearest([...points.values()],n))}
 }
 if(/^ma:crop:[xy]$/.test(code)){
   const img=api.$('.ma-crop-photo img'),rect=api.$('.ma-crop-rect'),wide=code.endsWith('x')
   const full=wide?img?.naturalWidth:img?.naturalHeight
   const fraction=parseFloat(rect?.style[wide?'width':'height'])/100
   const travel=full*(1-fraction)
   if(travel>0)return {shown:n=>Math.round(n/1000*travel),value:n=>n/travel*1000}
 }
 return {shown:raw,value:raw}
}

function numericGesture(api,control){
 const {el,out}=control
 if(!usable(el)||control.display&&!usable(control.display))return
 const code=codeOf(el),limits=bounds(el,code,api),old=el.value
 const {large,min,max,speed,step}=limits
 if(large&&!/^\d{1,19}$/.test(old)||old&&!Number.isFinite(+old))return
 const start=large?BigInt(old):+old
 const display=presentation(api,el,out,code)
 const clampValue=value=>clean(clamp(quantize(value,step,Number.isFinite(min)?min:0),min,max))
 const percentAuto=code==='vw:percent'&&api.U.percent==null
 const originalOut=out?.textContent
 const extra={fromValue:old}
 let previous=null,optical=null
 const render=value=>{
   if(previous===value||value===old&&previous===null)return
   previous=value
   el.value=value
   if(!optical)optical=liveProjection(api,code)
   optical?.preview(+value)
   emit(el,'input',extra)
   if(control.display&&control.display!==el)control.display.value=el.value
 }
 const restore=(external=false)=>{
   if(previous===null&&!external)return
   optical?.restore()
   el.value=old
   if(control.display)control.display.value=old
   if(control.display?.matches('.ma-val')&&api.media?.cancelScrub?.())return
   if(code.startsWith('st:pose:')){api.studio?.cancelPose?.();return}
   if(code.startsWith('md:mod:')){api.model?.inspect?.properties?.abort(true);return}
   if(el.isConnected)emit(el,'input',{...extra,scrubCancelled:true})
   if(percentAuto){api.U.percent=null;api.saveView?.();api.redraw?.()}
   if(out&&out.matches('output'))out.textContent=originalOut
 }
 return {...control,code,old,values:limits,restore,
   current:()=>large?old:clean(display.shown(start)),
   typed:text=>{
     const s=String(text).trim()
     if(!s||!Number.isFinite(numericText(s)))return false
     const value=display.value(numericText(s))
     if(!Number.isFinite(value))return false
     render(clampValue(value));return true
   },
   move:delta=>{
     const amount=speed*delta
     if(large){
       const value=start+BigInt(Math.trunc(amount))
       render(String(value<0n?0n:value>maxSeed?maxSeed:value))
     }else render(clampValue(start+amount))
   },
   finish:commit=>{
     if(previous===null)return
     if(!commit||!usable(el)||el.value===old)return restore()
     const value=el.value
     optical?.restore()
     el.value=value
     emit(el,'change',extra)
   }
 }
}
function liveProjection(api,code){
 if(code==='st:pose:scale'){
   const cs=api.S.selectionSet?.map(id=>api.cam(id)).filter(Boolean)||[]
   const eye=api.eye?.()
   const order=[...cs.filter(c=>c!==eye),...(eye?[eye]:[])]
   return {preview:v=>api.stage?.previewScale?.(order,v),restore:()=>api.stage?.previewScale?.(null)}
 }
 if(!(code==='lens'||code==='roll'||lengthField(code)||code.startsWith('mo:shot:')))return null
 if(!api.rig||!api.physical||!api.nowCam||api.play&&!(api.outside?.()&&code==='lens'))return null
 api.finishMove?.()
 const key=code.split(':').at(-1),p=api.S.movie&&api.path(),outside=api.outside()
 const inspect=outside&&code==='lens'
 const camera=api.nowCam(),initial=inspect?camera:api.physical(),draft=p?.draft,original=api.S.photoPose
 const pivot=api.rig.orbitPivot.clone()
 return {
   preview(v){
     const next=lengthField(code)?setLength(initial,code,v,api.U.unit):{...initial,[key]:key==='lookAt'?v/100:v}
     if(!inspect){
       if(p)p.draft=api.motion?.constrain?.(next)||next
       else api.S.photoPose=next
     }
     if(!outside||inspect)set(api.rig,p&&!inspect?p.draft:next)
     api.redraw()
   },
   restore(){
     if(p)p.draft=draft
     else api.S.photoPose=original
     set(api.rig,camera);api.rig.orbitPivot.copy(pivot)
     api.redraw()
   }
 }
}

function clockGesture(api,{host}){
 const p=api.path?.()
 if(!p||!api.S?.movie||!usable(host)||api.play)return
 const seek=host.matches('.mo-time,#mo-frame,#fnum')
 const fps=host.matches('[data-a="mo:fps"]')
 if(!seek&&(p.locked||p.kind==='json'||p.kind==='fbx'&&!fps))return
 const target=host.querySelector('[data-mo-value="duration"]')||host
 const duration=host.querySelector('i')?.textContent==='s'||host.closest('.mo-inspector')
 const rates=[...new Set([8,12,24,25,30,48,50,60,p.fps])].sort((a,b)=>a-b)
 const t=p.t,draft=p.draft
 const initial=seek?t:fps?rates.indexOf(p.fps):p.end+1
 const label=target.firstChild?.nodeType===3?target.firstChild:null,before=label?.nodeValue
 let current=initial,pose=null
 const previewTime=t=>{
   if(!pose){api.finishMove?.();pose=api.nowCam?.()}
   p.t=t;p.draft=null
   if(api.rig&&!api.outside())set(api.rig,api.sample(p,t))
   api.redraw()
 }
 return {host,clock:true,code:seek?'playhead':fps?'fps':'duration',
   current:()=>String(t),
   typed:value=>{if(!Number.isFinite(+value)||!value.trim())return false;current=clamp(Math.round(+value),0,p.end);return true},
   move(delta){
     current=seek?clamp(Math.round(t+delta*.5),0,p.end):fps?clamp(Math.round(initial+delta/12),0,rates.length-1):Math.max(2,Math.round(initial+delta*.5))
     if(seek)previewTime(current)
     else if(label)label.nodeValue=fps?rates[current]+' fps':duration?clean(+((current-(p.kind==='orbit'?0:1))/p.fps).toFixed(3))+(target===host?' s · '+current+' 帧 ':''):String(current)
   },
   finish(accept){
     if(label&&!seek)label.nodeValue=before
     if(api.path()!==p)return
     if(seek&&pose){
       p.t=t;p.draft=draft
       if(api.rig&&!api.outside())set(api.rig,pose)
       api.redraw()
     }
     if(!accept||current===initial)return
     if(seek)api.motion.seek(current)
     else api.motion.action(fps?'mo:rate:'+rates[current]:'mo:end:'+(current-1),host,{})
   }
 }
}

const installed=new WeakMap()
export function installScrub(api){
 if(installed.has(document))return installed.get(document)
 let drag=null,edit=null,suppressed=null,hovered=null,typing=null,native=null,rollback=null
 const controller=new window.AbortController()
 const on=(node,event,fn)=>node.addEventListener(event,fn,{capture:true,signal:controller.signal})
 const create=target=>{
   const control=resolveControl(target)
   if(control)return control.clock?clockGesture(api,control):numericGesture(api,control)
 }
 const mark=el=>{
   if(hovered===el)return
   hovered?.removeAttribute('data-ns-hot');hovered=el
   hovered?.setAttribute('data-ns-hot','')
 }
 const exactFinish=accept=>{
   const active=edit;if(!active)return
   if(accept&&(!active.input.value.trim()||!active.value.typed(active.input.value))){
     active.input.setAttribute('aria-invalid','true');active.input.select();return
   }
   edit=null;active.input.remove()
   active.value.finish(accept)
   if(active.refocus&&usable(active.value.host))active.value.host.focus({preventScroll:true})
 }
 const exact=(value,refocus=false)=>{
   if(!value.out&&!value.clock)return
   const host=value.out||value.host
   const input=document.createElement('input')
   input.type='text';input.inputMode='decimal';input.className='nsExact'
   input.setAttribute('aria-label',(value.el?.getAttribute('aria-label')||'当前帧')+'数值')
   input.value=value.current()
   const r=host.getBoundingClientRect(),w=Math.max(66,r.width)
   Object.assign(input.style,{width:w+'px',left:clamp(r.right-w,4,window.innerWidth-w-4)+'px',top:clamp(r.top+(r.height-26)/2,4,window.innerHeight-30)+'px'})
   ;(host.closest('dialog[open]')||document.body).append(input)
   edit={input,value,refocus};input.focus({preventScroll:true});input.select()
   input.addEventListener('blur',()=>{if(edit?.input===input)exactFinish(false)})
 }
 const finish=accept=>{
   const d=drag;if(!d)return
   drag=null
   if(d.captor.hasPointerCapture?.(d.id))d.captor.releasePointerCapture(d.id)
   document.documentElement.removeAttribute('data-ns-drag')
   for(const node of new Set([d.value.host,d.value.display,d.value.el]))node?.removeAttribute('data-scrubbing')
   if(d.moved){
     suppressed=d
     setTimeout(()=>{if(suppressed===d)suppressed=null},0)
     d.value.finish(accept);return
   }
   if(!accept||!d.value.host.isConnected)return
   if(d.value.clock&&d.value.host.tagName==='BUTTON')return
   suppressed=d;setTimeout(()=>{if(suppressed===d)suppressed=null},0)
   if(d.value.out||d.value.clock)exact(d.value)
   else{
     const input=d.value.display||d.value.el
     input.focus({preventScroll:true});input.select()
     if(typing?.el===input){
       typing.editing=true
       input.setAttribute('data-ns-typing','')
     }
   }
 }
 const move=e=>{
   const d=drag
   if(!d||e.pointerId!==d.id)return
   if(!d.value.host.isConnected||d.owner!==api.S){finish(false);return}
   const dx=e.clientX-d.x
   if(!dx)return
   if(!d.moved&&Math.abs(dx)<3)return
   d.moved=true;d.x=e.clientX
   d.offset+=dx*(e.altKey ? .1 : e.shiftKey ? 10 : 1)
   document.documentElement.setAttribute('data-ns-drag','')
   for(const node of new Set([d.value.host,d.value.display,d.value.el]))node?.setAttribute('data-scrubbing','')
   d.value.move(d.offset)
 }
 function cancelTyping(){
   const session=typing;typing=null
   if(!session?.el.isConnected)return
   rollback=session.el
   if(session.dirty){
     session.el.value=session.old
     if(session.code.startsWith('st:pose:'))api.studio?.cancelPose?.()
     else if(session.code.startsWith('md:mod:'))api.model?.inspect?.properties?.abort(true)
     else emit(session.el,'input',{scrubCancelled:true,fromValue:session.old})
   }
   session.el.blur()
   rollback=null
 }
 function cancelNative(){
   if(!native||native.cancelled)return
   native.cancelled=true
   if(native.dirty)native.control.restore(true)
 }
 on(window,'focusin',e=>{
   if(!e.target.matches?.(number)||e.target.closest(excluded)||!usable(e.target))return
   // A dialog focuses and selects its first input programmatically. Until
   // an explicit click or text edit, that field must still accept a drag.
   typing={el:e.target,old:e.target.value,code:codeOf(e.target),dirty:false,editing:false}
 })
 on(window,'focusout',e=>{
   e.target.removeAttribute?.('data-ns-typing')
   if(typing?.el===e.target)typing=null
 })
 for(const type of ['input','change'])on(window,type,e=>{
   if(e.scrub){
     if(type==='change'&&typing?.el===e.target){typing.old=e.target.value;typing.dirty=false}
     return
   }
   if(rollback===e.target){take(e);return}
   if(native?.el===e.target){
     if(native.cancelled){e.target.value=native.control.old;take(e);return}
     native.dirty=true
     if(type==='change')native=null
   }
   if(typing?.el===e.target){
     if(type==='change'){typing.old=e.target.value;typing.dirty=false}
     else{
       typing.dirty=true;typing.editing=true
       e.target.setAttribute('data-ns-typing','')
     }
   }
 })
 on(window,'pointerdown',e=>{
   if(edit){
     if(e.target===edit.input){e.stopImmediatePropagation();return}
     exactFinish(false)
   }
   suppressed=null
   if(drag||e.button!==0||e.defaultPrevented)return
   native=null
   if(e.target.matches?.('input[type=range]')&&!e.target.closest('.mpSlider')){
      const el=e.target,display=el.closest('.ma-slider')?.querySelector('.ma-val')
      const out=el.nextElementSibling?.tagName==='OUTPUT'?el.nextElementSibling:null
      const control=numericGesture(api,{host:el,el,display,out})
      if(control)native={el,id:e.pointerId,control,dirty:false,cancelled:false}
      return
   }
   const value=create(e.target)
   if(!value||typing?.el===e.target&&typing.editing&&e.target===document.activeElement)return
   if(typing&&typing.el!==e.target)typing.el.blur()
   // Keep each control's native click action for time/fps buttons.
   if(value.clock&&value.host.tagName==='BUTTON')e.stopImmediatePropagation()
   else take(e)
   if(api.pop&&!api.pop.hidden&&!api.pop.contains(e.target))api.hidePop?.()
   api.hideTip?.()
   const captor=value.host
   if(!captor.isConnected)return
   drag={id:e.pointerId,x:e.clientX,offset:0,moved:false,value,captor,owner:api.S}
   try{captor.setPointerCapture?.(e.pointerId)}catch{}
 })
 on(window,'pointermove',e=>{
   if(!drag||e.pointerId!==drag.id)return
   take(e);move(e)
 })
 on(window,'pointerover',e=>{
   if(drag||edit)return
   const c=resolveControl(e.target)
   mark(c&&(c.clock?clockGesture(api,c):usable(c.el)&&(!c.display||usable(c.display)))?c.host:null)
 })
 on(window,'pointerout',e=>{if(hovered&&!hovered.contains(e.relatedTarget))mark(null)})
 for(const type of ['pointerup','pointercancel','lostpointercapture'])on(window,type,e=>{
   if(native?.id===e.pointerId){
     if(type==='pointercancel')cancelNative()
     const active=native
     setTimeout(()=>{if(native===active)native=null},0)
   }
   if(!drag||drag.id!==e.pointerId)return
   if(type==='pointerup')move(e)
   if(!drag)return
   if(drag.moved||!drag.value.clock)take(e)
   finish(type==='pointerup')
 })
 on(window,'click',e=>{
   if(suppressed&&e.detail!==0){take(e);suppressed=null;return}
   if(e.detail===0&&e.target.matches?.('output,#movieNow,#replayLabel,#mo-frame,#fnum')){
     const value=create(e.target)
     if(value){take(e);exact(value,true)}
   }
 })
 on(window,'keydown',e=>{
   if(edit){
     if(e.code==='Escape'||e.key==='Escape'){take(e);exactFinish(false)}
     else if((e.key==='Enter'||e.code==='Enter'||e.code==='NumpadEnter')&&!e.isComposing){take(e);exactFinish(true)}
     else if(e.key==='Tab'){exactFinish(true)}
     else e.stopPropagation()
     return
   }
   if(drag){
     if(e.key==='Escape'||e.code==='Escape'){take(e);finish(false)}
     else e.stopPropagation()
     return
   }
   if(e.key==='Escape'||e.code==='Escape'){
     if(native){take(e);cancelNative();return}
     if(typing?.el===e.target){
       // An untouched autofocus field must not eat the dialog's Escape.
       if(!typing.dirty&&!typing.editing&&e.target.closest('dialog[open]'))return
       take(e);cancelTyping();return
     }
   }
   if(e.target.matches?.('output,#movieNow,#replayLabel,#mo-frame,#fnum')&&(e.key==='Enter'||e.key===' ')){
     const value=create(e.target)
     if(value){take(e);exact(value,true)}
   }
 })
 on(window,'blur',e=>{if(e.target===window){finish(false);cancelNative();cancelTyping();exactFinish(false);mark(null)}})
 const initOutput=out=>{
   const c=resolveControl(out)
   if(!c||!c.out&&!c.clock)return
   const disabled=!!c.el?.matches(':disabled,[readonly]')
   out.dataset.nsOutput='';out.tabIndex=disabled?-1:0;out.setAttribute('role','button')
   out.setAttribute('aria-disabled',String(disabled))
   out.setAttribute('aria-label',(c.el?.getAttribute('aria-label')||'当前帧')+(disabled?'':'，拖动调整或输入'))
 }
 const mount=node=>{
   if(node.nodeType!==1)return
   const names='output,#movieNow,#mo-frame,#fnum,#replayLabel'
   if(node.matches(names))initOutput(node)
   node.querySelectorAll(names).forEach(initOutput)
 }
 mount(document.body)
 const observer=new MutationObserver(records=>{
   if(edit&&!edit.value.host.isConnected)exactFinish(false)
   if(drag&&!drag.value.host.isConnected)finish(false)
   for(const record of records){
     if(record.type==='attributes'){
       const el=record.target
       if(el.matches('input[type=range]')&&el.nextElementSibling?.tagName==='OUTPUT')initOutput(el.nextElementSibling)
       if(hovered?.contains(el)&&el.matches(':disabled,[readonly]'))mark(null)
     }else for(const node of record.addedNodes)mount(node)
   }
 })
 observer.observe(document.body,{subtree:true,childList:true,attributes:true,attributeFilter:['disabled','readonly']})
 const kit={cancel(){finish(false);cancelNative();cancelTyping();exactFinish(false)},get active(){return !!(drag||edit)},
   dispose(){this.cancel();controller.abort();observer.disconnect();mark(null);installed.delete(document)}}
 installed.set(document,kit)
 return kit
}
