// Studio's existing gate uses a 52% surround and a one-third white grid.
// Keep its DOM untouched until the snapshot controls are used.
const layers={thirds:'third',reticle:'center',focalTicker:'focalTicker',dataStrip:'dataStrip',horizon:'horizon',frameCorners:'corner'}
const defaults={opacity:100,gridOpacity:33,blockerOpacity:52,blur:0}
export function snapshotState({U}){
 return {...defaults,...U.snapshotPrefs,layers:Object.fromEntries(Object.entries(layers).map(([k,f])=>[k,!!U[f]]))}
}
export function setSnapshot(api,{action,key,value}){
 const {U}=api
 if(action==='snapshotLayer'){
   if(!Object.hasOwn(layers,key)||typeof value!=='boolean')throw Error('快照辅助层无效')
   U[layers[key]]=value
   U.snapshotPrefs??={}
 }else{
   if(!Object.hasOwn(defaults,key)||!Number.isFinite(value)||value<0||value>(key==='blur'?20:100))throw Error('快照参数无效')
   U.snapshotPrefs={...U.snapshotPrefs,[key]:value}
 }
}

// Draw once for both on-screen viewing and the viewport PNG. Never bake
// overlays into camera layers, generated reference inputs or depth captures.
export function viewportCanvas(stage,src,graded,pose){
 const {api,gate}=stage,{U}=api,overlay=!!U.snapshotPrefs&&U.frame&&!gate.hidden
 if(stage.customGate!==overlay){
   stage.customGate=overlay
   gate.style.boxShadow=overlay?'none':''
   gate.querySelector('#guides').style.visibility=overlay?'hidden':''
 }
 if(!graded&&!overlay){
   if(stage.lookCanvas)stage.lookCanvas.hidden=true
   return
 }
 let out=stage.lookCanvas
 if(!out){
   out=stage.lookCanvas=document.createElement('canvas')
   out.style.cssText='position:absolute;inset:0;width:100%;height:100%;pointer-events:none'
   src.after(out)
 }
 const w=src.width,h=src.height
 if(out.width!==w)out.width=w
 if(out.height!==h)out.height=h
 out.hidden=false
 const ctx=out.getContext('2d'),frame=graded||src
 ctx.clearRect(0,0,w,h)
 ctx.drawImage(frame,0,0)
 if(!overlay)return
 const {opacity,gridOpacity,blockerOpacity,blur,layers:l}=snapshotState(api)
 const {gw,gh}=stage,x=(stage.w-gw)/2,y=(stage.h-gh)/2
 const inset=U.mask&&U.mask!=='0'?Math.max(0,(gh-gw/Number(U.mask))/2):0
 ctx.save()
 ctx.scale(w/stage.w,h/stage.h)
 ctx.translate(x,y)
 ctx.save()
 ctx.beginPath();ctx.rect(-x,-y,stage.w,stage.h);ctx.rect(0,0,gw,gh);ctx.clip('evenodd')
 if(blur&&!U.black){
   if('filter' in ctx){
     ctx.filter='blur('+blur*w/stage.w+'px)'
     ctx.drawImage(frame,-x,-y,stage.w,stage.h)
     ctx.filter='none'
   }else{
     const small=stage.blurCanvas??=document.createElement('canvas')
     small.width=Math.max(1,Math.round(stage.w/blur));small.height=Math.max(1,Math.round(stage.h/blur))
     small.getContext('2d').drawImage(frame,0,0,small.width,small.height)
     ctx.drawImage(small,-x,-y,stage.w,stage.h)
   }
 }
 ctx.fillStyle=U.black?'#101113':'rgba(8,9,10,'+blockerOpacity/100+')'
 ctx.fillRect(-x,-y,stage.w,stage.h)
 ctx.restore()
 ctx.globalAlpha=opacity/100
 ctx.strokeStyle='#ffffff20';ctx.strokeRect(0,0,gw,gh)
 if(inset){
   ctx.fillStyle=U.black?'#000':'#0009';ctx.fillRect(0,0,gw,inset);ctx.fillRect(0,gh-inset,gw,inset)
 }
 const line=(x1,y1,x2,y2)=>{ctx.beginPath();ctx.moveTo(x1,y1);ctx.lineTo(x2,y2);ctx.stroke()}
 if(l.thirds){
   ctx.strokeStyle='rgba(255,255,255,'+gridOpacity/100+')'
   for(const f of [1/3,2/3]){
     const v=inset+(gh-2*inset)*f
     line(gw*f,inset,gw*f,gh-inset);line(0,v,gw,v)
   }
 }
 ctx.strokeStyle='#fffd'
 if(l.frameCorners)for(const a of [0,gw])for(const b of [0,gh]){
   line(a,b,a+(a?-16:16),b);line(a,b,a,b+(b?-16:16))
 }
 ctx.font='12px monospace';ctx.fillStyle='#fffd'
 if(l.dataStrip)ctx.fillText('X '+pose.x.toFixed(2)+'   Y '+pose.y.toFixed(2)+'   Z '+pose.z.toFixed(2)+'   '+pose.roll.toFixed(1)+'°',12,gh-12)
 if(l.focalTicker){
   ctx.textAlign='center';ctx.fillText(pose.lens.toFixed(1)+' mm',gw/2,20)
   for(let i=-5;i<=5;i++)line(gw/2+i*8,0,gw/2+i*8,i?4:8)
 }
 ctx.translate(gw/2,gh/2)
 if(l.reticle){line(-11,0,11,0);line(0,-11,0,11)}
 if(l.horizon){ctx.rotate(-pose.roll*Math.PI/180);ctx.strokeStyle='#f4c457';line(-55,0,55,0)}
 ctx.restore()
}
