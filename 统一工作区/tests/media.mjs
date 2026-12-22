// Isolated module checks. No user browser, network, app data or project writes.
import {web,teaRoot as root,depsRoot} from '../work/paths.mjs'
import assert from 'node:assert/strict'
import {test} from 'node:test'
import {readFileSync as read} from 'node:fs'
import {fileURLToPath} from 'node:url'
import {dirname,resolve} from 'node:path'
import {createRequire} from 'node:module'
const require=createRequire(import.meta.url)
const here=dirname(fileURLToPath(import.meta.url))
const work=resolve(here,'../work')
const deps=process.argv[2]||resolve(depsRoot,'node_modules')
const {build}=require(resolve(deps,'esbuild'))
const {JSDOM}=require(process.env.JSDOM||'jsdom')
const sharp=require(process.env.SHARP||'sharp')
const bundle=await build({
 stdin:{contents:`export {default as library} from './library.js';export {default as pipeline} from './pipeline.js';export {default as viewer} from './viewer.js';export {default as projects} from './projects.js';export {default as media} from './media.js';export {createHistory} from './history.js';export * from './media-grade.js';export * from './media-projection.js';export {cropBounds,nearestFormat,workFormats} from './media-crop.js';export * from './media-edit.js';export * from './media-look.js';export * from './core.js';export * from './resources.js';export {unzipSync,zipSync} from '@film/vendor/libs/fflate.module.js'`,resolveDir:work},
 write:false,bundle:true,format:'cjs',target:'node22',alias:{'@film':web,'three':resolve(web,'vendor/three.module.js')},loader:{'.cube':'text','.wasm':'binary'},logLevel:'silent'})
const exportsObj={exports:{}}
new Function('module','exports',bundle.outputFiles[0].text)(exportsObj,exportsObj.exports)
const {media,projectMask,rectMask,maskedDepth,prepare,makeStore,depthFor,sameCenter,grow,line,calibrated,countMask,lutTable,presets,hasEffect,newProfile,gradeLUT,blendRGB,decodeZ,hueFor,insertPoint,sampleCurve,unzipSync}=exportsObj.exports
const {window}=new JSDOM('<body><dialog id="dlg"></dialog><div id="pop"></div></body>',{pretendToBeVisual:true})
const {document}=window
Object.assign(globalThis,{window,document,devicePixelRatio:window.devicePixelRatio,requestAnimationFrame:window.requestAnimationFrame.bind(window)})
const $=x=>document.querySelector(x)
window.HTMLElement.prototype.scrollIntoView=function(){}
const dim=el=>({width:el.naturalWidth||el.width,height:el.naturalHeight||el.height})
// Simulate only the Canvas2D subset used for local editing. Feed real decoded samples.
function ctxOf(el){
 if(el._ctx?.width===el.width&&el._ctx?.height===el.height)return el._ctx
 const width=el.width,height=el.height,pixels=new Uint8ClampedArray(width*height*4)
 return el._ctx={width,height,pixels,
 createImageData:(w,h)=>({data:new Uint8ClampedArray(w*h*4),width:w,height:h}),
 getImageData:(x,y,w,h)=>({data:pixels.slice(),width:w,height:h}),
 putImageData:im=>pixels.set(im.data),
 drawImage(src,x=0,y=0,w=width,h=height,...dest){
   const {width:sw,height:sh}=dim(src)
   const input=src.pixels||ctxOf(src).pixels
   if(dest.length===4){
     const [ox,oy,ow,oh]=dest
     for(let j=0;j<oh;j++)for(let i=0;i<ow;i++){
       const a=Math.min(sw-1,Math.floor(x+(i+.5)*w/ow)),b=Math.min(sh-1,Math.floor(y+(j+.5)*h/oh))
       const si=4*(a+sw*b),di=4*((j+oy)*width+i+ox)
       for(let k=0;k<4;k++)pixels[di+k]=input[si+k]
     }
     return
   }
   if(w===sw&&h===sh&&x===0&&y===0){pixels.set(input);return}
   for(let j=0;j<h;j++)for(let i=0;i<w;i++){
    const si=(Math.floor(sw*i/w)+sw*Math.floor(sh*j/h))*4,di=((j+y)*width+i+x)*4
    for(let k=0;k<4;k++)pixels[di+k]=input[si+k]
   }
 }}
}
window.HTMLCanvasElement.prototype.getContext=function(){return ctxOf(this)}
window.HTMLCanvasElement.prototype.toDataURL=function(){return 'data:image/png;base64,preview'}
window.HTMLCanvasElement.prototype.toBlob=function(cb){
 const pixels=Buffer.from(ctxOf(this).pixels)
 sharp(pixels,{raw:{width:this.width,height:this.height,channels:4}}).png().toBuffer().then(b=>cb(new Blob([b],{type:'image/png'})))
}
const cams=JSON.parse(read(resolve(root,'cameras.json')))
const zs=JSON.parse(read(resolve(work,'depths.json')))
const b64=p=>read(resolve(root,p)).toString('base64')
const frames=cams.map((c,i)=>{
 const no=String(i+1).padStart(2,'0')
 return prepare({c,no,raw:zs[i],day:b64('inputs/'+no+'.jpg'),night:b64(i===4?'inputs/05-night.png':'B/'+no+'.png'),vis:b64('inputs/'+no+'-depth.png'),exr:b64('inputs/'+no+'.exr')})
})
const cache=new Map()
async function image(a){
 if(!cache.has(a.url))cache.set(a.url,(async()=>{
  assert.match(a.url,/^(blob:|data:)/)
  const raw=Buffer.from(await (await fetch(a.url)).arrayBuffer())
  const {data,info}=await sharp(raw).ensureAlpha().raw().toBuffer({resolveWithObject:true})
  return {pixels:data,naturalWidth:info.width,naturalHeight:info.height,width:info.width,height:info.height}
 })())
 return cache.get(a.url)
}
function env(){
 const store=makeStore(frames,[])
 const scenes={}
 for(const id of ['day','night']){
  const s={...exportsObj.exports.scene(id,frames),name:id,light:id}
  store.init(s);scenes[id]=s
 }
 const dlg=$('#dlg'),btn=(c,v,t='',cl='',extra='')=>'<button data-a="'+c+'" class="'+cl+'" '+extra+'>'+v+'</button>'
 const logs=[],notices=[],downloads=[]
 const api={S:scenes.day,scenes,project:{id:'tea'},dlg,btn,icon:t=>'<i>'+t+'</i>',ib:(a,i,t,cl='',n=15,extra='')=>btn(a,i,t,cl,extra),
 h:s=>String(s??'').replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('"','&quot;'),gap:'<i></i>',
 row:(a,b)=>'<div class="row"><span>'+a+'</span>'+b+'</div>',
 range:(nm,v,l,b,s)=>'<input type="range" data-range="'+nm+'" value="'+v+'" min="'+l+'" max="'+b+'" step="'+s+'">',
 tick:(nm,l,v)=>btn(nm,l,'','toggle','aria-checked="'+v+'"'),
 sel:(nm,l,items,k)=>'<select data-input="'+nm+'">'+items.map(([id,n])=>'<option value="'+id+'" '+(k==id?'selected':'')+'>'+n+'</option>').join('')+'</select>',
 stop(){},hidePop(){},remember(){},refreshScene(){},refreshLook(){},pipeline:{log:(s,r)=>logs.push([s,r])},
 showDialog(k,t,body){dlg.open=true;dlg.innerHTML='<div class="dlgBody">'+body+'</div>'},
 closeDialog(){dlg.open=false;dlg.innerHTML=''},saveAs(blob,name,ext){downloads.push({blob,name,ext})},
 toastMsg:m=>notices.push(m),image,asset:store.get,assets:store.all,frameFor:store.frameFor,byId:n=>frames.find(f=>f.no===n),allowed:c=>c.enabled,
 cam:id=>api.S.cams.find(c=>c.id===id),saveVersion(id,data,opt){let s=scenes[opt.scene];return store.save(s,s.cams.find(c=>c.id===id),data,opt)},
 cloneScene(name,base){return scenes.copy={...structuredClone(base),name,id:'copy'}},switchScene(id){api.S=scenes[id]}
 }
 const m=media(api),action=key=>m.action('ma:ed:'+key)
 return {api,m,action,store,scenes,logs,notices,downloads,dlg}
}
test('五机位深度与相机，05 主图双向投影，剔除遮挡、无效深度',()=>{
 assert.equal(frames.length,5);assert.ok(frames.every(calibrated))
 const f=frames[4],mask=rectMask(1280,720,[[.36,.37,.72,.74]])
 const test=projectMask(f,f,mask)
 assert.equal(test.pixels,countMask(mask))
 let hit=0,behind=0
 for(const other of frames.slice(0,4)){const res=projectMask(f,other,mask);hit+=res.pixels;behind+=res.occluded}
 assert.ok(hit>0&&behind>0);console.log('五机位测试',countMask(mask),hit,behind)
 const closer={...f,d:f.d.map(z=>z*.25)},missing={...f,d:new Float32Array(f.d.length)}
 assert.equal(projectMask(f,closer,mask).pixels,0)
 assert.equal(projectMask(f,missing,mask).pixels,0)
 assert.equal(sameCenter(f.pose,frames[1].pose),false)
 assert.throws(()=>projectMask(f,null,mask))
})
test('矩形、涂抹、擦除与扩张收缩，原始深度不可变',()=>{
 const d=Float32Array.from({length:100},(_,i)=>i+5)
 const m=rectMask(10,10,[[.3,.3,.7,.7]])
 assert.equal(countMask(m),16);assert.equal(countMask(grow(m,10,10,1)),36)
 assert.equal(countMask(grow(m,10,10,-1)),4)
 const changed=maskedDepth(d,m);assert.equal(changed[33],0);assert.equal(changed[11],16);assert.equal(d[33],38)
 line(m,10,10,0,0,2,2,1,true);assert.equal(m[11],255)
 line(m,10,10,0,0,2,2,1,false);assert.equal(m[11],0)
})
test('局部亮度调整严格限于选区，形状释放局部深度，EXR 可回读',async()=>{
 const {api}=env(),asset=api.asset('day-05'),frame=frames[4],item={asset,frame}
 const mask=rectMask(1280,720,[[.43,.21,.61,.45]]),im=await image(asset)
 const out=blendRGB(im,null,mask,1280,720,{enabled:true,strength:37,hex:'#f5ae77',exposure:.4})
 let touched=0
 const pixels=ctxOf(out).pixels
 for(let i=0;i<mask.length;i++){
  if(pixels[4*i]!==im.pixels[4*i]){assert.equal(mask[i],255);touched++}
 }
 assert.ok(touched>0)
 const rgb=depthFor(item,false,mask)
 assert.equal(rgb.exr,asset.exr);assert.equal(rgb.depthURL,asset.depthURL)
 const edited=depthFor(item,true,mask),depth=decodeZ(edited.exr,frame.K)
 assert.ok(depth.every((d,i)=>mask[i]?d===0:d===frame.d[i]))
 const manual=depthFor({...item,receivedDepth:frame.d.map(v=>v+.5)},true,mask)
 assert.ok(manual.d.every((d,i)=>mask[i]?d===frame.d[i]+.5:d===frame.d[i]))
})
test('16 个本机 LUT 可解析和采样，曲线节点和色相测量',()=>{
 const unique=new Set()
 for(const [id] of presets){
  let t=lutTable(id);assert.equal(t.size,17)
  const input=new Uint8ClampedArray([41,97,187,255,120,82,61,255])
  const result=gradeLUT(input,t)
  assert.equal(result[3],255);unique.add(result.join(','))
 }
 assert.equal(unique.size,16);assert.equal(hasEffect(newProfile(),new Map()),false)
 assert.equal(hueFor([255,0,0]),0);assert.equal(hueFor([0,255,0]),120)
 assert.equal(hueFor([20,20,20]),null)
 const pts=[{x:0,y:0},{x:1,y:1}]
 assert.equal(insertPoint(pts,.5,.7),1);assert.equal(sampleCurve(pts,.5),.7)
})
test('调色、独立版本、预设网格、开关和套用整场',async()=>{
 const {api,m,dlg}=env(),a=api.asset('day-05'),b=api.asset('day-01')
 dlg.open=true;dlg.innerHTML=m.lookPanel(a)
 assert.equal(m.hasLook(a),false)
 m.action('ma:pickLut');assert.equal(dlg.querySelectorAll('[data-ma-lut]').length,16)
 m.action('ma:lut:warm');assert.equal(m.hasLook(a),true);assert.equal(m.hasLook(b),false)
 m.action('ma:bypass');assert.equal(m.hasLook(a),false);m.action('ma:bypass')
 m.action('ma:applyAll');assert.equal(m.hasLook(b),true)
 m.action('ma:tab:effects')
 for(const id of ['vignette','bloom','lensFlare','chromaticAberration','depthOfField','depthFog','pixelArt','crt','grain']){
  m.action('ma:open:'+id);assert.ok(dlg.querySelector('[data-ma-group="'+id+'"] .ma-inner'))
 }
 m.action('ma:tab:color')
 for(const id of ['curves','global','selective','toneMap'])m.action('ma:open:'+id)
 m.action('ma:curveAdd:curves:master');assert.equal(dlg.querySelectorAll('[data-ma-curve="curves:master"] circle').length,3)
 assert.equal(dlg.querySelectorAll('[data-ma-divider]').length,7)
 m.action('ma:bandRemove:1');assert.equal(dlg.querySelectorAll('[data-ma-divider]').length,6)
 m.action('ma:bandAdd');assert.equal(dlg.querySelectorAll('[data-ma-divider]').length,7)
 m.action('ma:scope:asset')
 const inp=dlg.querySelector('[data-range="ma:grade:exposure"]');inp.value='1'
 m.input(inp,{type:'change'});const im=await image(a),out=m.color(im,a);assert.equal(out.width,1280);assert.notEqual(ctxOf(out).pixels[0],im.pixels[0])
})
test('整场日景转夜景，到采用时才按快照新建场景',async()=>{
 const {api,m,dlg,action,scenes,logs,notices}=env()
 m.edit('05','world');assert.equal(dlg.querySelectorAll('.ma-list-card').length,5)
 await action('confirm');await action('build')
 assert.equal(scenes.copy,undefined);assert.equal(scenes.day.cams[4].asset,'day-05')
 assert.equal(dlg.querySelectorAll('.ma-list-card').length,5,notices.join(','))
 await action('all');await action('item:02');await action('pick:no')
 api.S.cams.push({id:'06',name:'待拍',asset:null})
 await action('finish')
 assert.equal(api.S.id,'copy',notices.join(','));assert.equal(api.S.cams.length,5)
 assert.equal(api.S.cams[1].asset,null)
 assert.equal(scenes.day.cams.length,6)
 for(const i of [0,2,3,4]){
   const a=api.asset(api.S.cams[i].asset),before=api.asset(scenes.day.cams[i].asset)
   assert.equal(a.url,frames[i].src.night);assert.equal(a.exr,before.exr)
   assert.deepEqual(a.K,before.K);assert.deepEqual(a.pose,before.pose)
 }
 assert.equal(logs.at(-1)[1].state,'已完成')
})
test('局部修改包包含实际选区和原始深度，取消时不改场景',async()=>{
 const {api,m,action,downloads,notices}=env()
 m.edit('05');await action('kind:shape');await action('full')
 await action('package')
 assert.equal(downloads.length,1,notices.join(','))
 const entries=unzipSync(new Uint8Array(await downloads[0].blob.arrayBuffer()))
 assert.ok(entries['Camera-05-original.exr']);assert.ok(entries['Camera-05-depth-open.exr'])
 assert.ok(entries['Camera-05-rgb-keep.png']);assert.ok(entries['Camera-05-depth-keep.png'])
 await action('exit');assert.equal(api.S.cams[4].asset,'day-05')
})


test('导入前空场景、无照片机位与缺失素材安全返回',()=>{
 const {api,m,dlg,notices}=env()
 dlg.open=false;dlg.innerHTML=''
 api.S.cams=[{id:'01',asset:null},{id:'02',asset:'not-found'}]
 m.edit('01');m.edit('02');m.edit();m.edit('05')
 assert.equal(notices.filter(x=>x.includes('已拍照片')).length,4)
 assert.equal(dlg.open,false)
 assert.equal(m.lookPanel(null),'')
 assert.equal(m.hasLook(null),false)
})
test('空白场景仅读取不会创建调色状态，跨场景共用素材时各自独立',async()=>{
 const {api,m,dlg}=env(),source=api.asset('day-05')
 assert.equal(m.hasLook(source),false);assert.ok(!api.S.maLook)
 const orig=api.S;api.S=api.cloneScene('另一场景',orig)
 dlg.open=true;dlg.innerHTML=m.lookPanel(source)
 m.action('ma:lut:filmic');m.action('ma:applyAll')
 assert.ok(m.hasLook(source));assert.ok(!orig.maLook)
 api.S=orig;dlg.innerHTML=m.lookPanel(source)
 assert.equal(m.hasLook(source),false)
 assert.deepEqual(api.asset('day-05').exr,frames[4].exr)
})
test('仅 RGB 机位可手动改色，不得捏造深度或夜景样张',async()=>{
 const {api,m,dlg,action,notices}=env()
 const body=api.asset('day-05')
 const a=api.saveVersion('05',{width:body.width,height:body.height,url:body.url,ext:'jpg',name:'无深度手动素材'},{adopt:true,scene:'day'})
 assert.equal(api.frameFor(api.cam('05')),null)
 m.edit('05','world')
 assert.match(dlg.textContent,/待导回/)
 await action('mode:single')
 await action('full');await action('tint');await action('confirm');await action('build')
 assert.match(dlg.textContent,/采用当前版本/,notices.join(','))
 await action('finish')
 const next=api.asset(api.cam('05').asset)
 assert.notEqual(next.id,a.id);assert.ok(!next.exr&&!next.depthURL)
 assert.equal(api.frameFor(api.cam('05')),null)
})
test('跨机位遮罩转移可人工排除、重做，多个局部候选采用不改变原始机位参数',async()=>{
 const {api,m,dlg,action,notices}=env()
 const p=structuredClone(api.S.cams)
 m.edit('05','multi')
 await action('full');await action('project')
 assert.match(dlg.textContent,/有重叠/)
 await action('item:02');await action('clear')
 assert.match(dlg.textContent,/0.0%/)
 await action('undo')
 await action('include:02')
 await action('item:05');await action('tint')
 await action('confirm');await action('build')
 assert.equal(dlg.querySelectorAll('.ma-list-card').length,4,notices.join(','))
 assert.equal(api.cam('05').asset,'day-05')
 await action('all');await action('finish')
 assert.equal(api.cam('02').asset,'day-02')
 for(const id of ['01','03','04','05']){
  const c=api.cam(id),a=api.asset(c.asset),old=api.asset('day-'+id)
  assert.notEqual(a.id,old.id);assert.equal(a.exr,old.exr);assert.deepEqual(c.pose,p.find(v=>v.id===id).pose)
 }
})
test('整场候选待选择时按 Esc 不直接关闭，全部放弃时不创建副本',async()=>{
 const {api,m,dlg,action,scenes}=env()
 m.edit('05','world');await action('confirm');await action('build')
 m.keyboard({key:'Escape',target:dlg,preventDefault(){}})
 assert.equal(dlg.open,true)
 assert.match(dlg.textContent,/待选择/)
 await action('keep');await action('none');await action('finish')
 assert.equal(dlg.open,false);assert.equal(scenes.copy,undefined)
 assert.equal(api.cam('05').asset,'day-05')
})
test('覆盖当前场景时，机位变更后拒绝对错图采用',async()=>{
 const {api,m,action,notices,scenes}=env()
 m.edit('05','world');await action('confirm');await action('dest:replace');await action('build')
 api.cam('05').pose.x+=1
 await action('all');await action('finish')
 assert.equal(scenes.copy,undefined);assert.ok(notices.some(n=>n.includes('已变化')))
 await action('exit')
})
test('没有任何匹配样例时不能伪造整场图片',async()=>{
 const {api,m,action,notices,scenes}=env()
 for(const c of api.S.cams)api.asset(c.asset).originalNo=undefined
 m.edit('05','world');await action('confirm');await action('build')
 assert.ok(notices.some(n=>n.includes('至少一张有对应图片')))
 assert.equal(scenes.copy,undefined);await action('exit')
})


test('跨多个 input 事件调整一次曝光，只产生一次撤销，撤销保留后来添加的机位',async()=>{
 const {api,m,dlg,scenes}=env()
 api.project.scenes=scenes
 const history=exportsObj.exports.createHistory(()=>api.project)
 api.rememberScene=(label,s)=>history.remember(label,s)
 const a=api.asset('day-05')
 dlg.open=true;dlg.innerHTML=m.lookPanel(a)
 const field=$('[data-range="ma:grade:exposure"]')
 for(const v of [.1,.25,.42,.95]){field.value=String(v);m.input(field,{type:'input'});await Promise.resolve()}
 m.input(field,{type:'change'});await Promise.resolve()
 assert.equal(m.hasLook(a),true)
 api.S.cams.push({id:'06',asset:null})
 const before=history.step(true,api.S)
 assert.equal(before.data.cams.at(-1).id,'06')
 assert.equal(before.data.maLook.specific[a.id],undefined)
 assert.equal(history.can(true,api.S),false)
 const after=history.step(false,before.data)
 assert.equal(after.data.maLook.specific[a.id].items[0].grade.exposure,.95)
})
test('投影后重画主图时必须再次投影，不允许沿用旧遮罩',async()=>{
 const {api,m,action,notices,dlg}=env()
 m.edit('05','multi')
 await action('full');await action('project');await action('regionShrink')
 await action('tint');await action('confirm')
 assert.ok(notices.some(s=>s.includes('已变化')),notices.join(','))
 assert.ok(!dlg.querySelector('[data-a="ma:ed:build"]'))
 await action('project');await action('confirm')
 assert.ok(dlg.querySelector('[data-a="ma:ed:build"]'))
 await action('exit')
})
test('选区外逐字节不变，画面与几何深度区域保持独立',async()=>{
 const {api,m,action,downloads,notices}=env()
 m.edit('05');await action('kind:shape')
 await action('full');await action('channel:depth')
 await action('regionShrink')
 await action('package')
 assert.equal(downloads.length,1,notices.join(','))
 const entries=unzipSync(new Uint8Array(await downloads[0].blob.arrayBuffer()))
 const a=entries['Camera-05-rgb-keep.png'],b=entries['Camera-05-depth-keep.png']
 assert.ok(a&&b)
 const imageMask=(await sharp(a).ensureAlpha().raw().toBuffer())
 const depthMask=(await sharp(b).ensureAlpha().raw().toBuffer())
 const report=JSON.parse(new TextDecoder().decode(entries['edit.json']))
 assert.notDeepEqual(a,b)
 assert.equal(report.frames[0].modifiedPixels,1280*720)
 assert.equal(report.frames[0].changedDepthPixels,(1280-16)*(720-16))
 assert.equal(imageMask[0],0);assert.equal(depthMask[0],255)
 const d=decodeZ(entries['Camera-05-depth-open.exr'],frames[4].K)
 assert.ok(d.every((v,i)=>(depthMask[i*4]===0?v===0:v===frames[4].d[i])))
 await action('exit')
})
test('主图缺深度时不进行错误投影',async()=>{
 const {api,m,action,notices}=env(),origin=api.asset('day-05')
 api.saveVersion('05',{url:origin.url,width:1280,height:720,kind:'photo',ext:'jpg'},{adopt:true,scene:'day'})
 m.edit('05','multi');await action('full');await action('project')
 assert.ok(notices.some(n=>n.includes('缺少可用的深度')),notices.join(','))
 await action('exit')
})


test('改图候选返回调整后可以恢复上版，导出只使用确认过的辅助机位',async()=>{
 const {api,m,action,dlg,downloads,notices}=env()
 m.edit('05')
 await action('kind:shape');await action('full');await action('allRefs')
 const choose=dlg.querySelector('[data-input="ma:ed:reference"]')
 assert.ok(choose)
 choose.value='02';m.input(choose,{type:'change'})
 assert.match(dlg.textContent,/选择该机位/)
 await action('package');assert.equal(downloads.length,0)
 assert.ok(notices.some(n=>n.includes('请先确认辅助机位')))
 await action('refSet');await action('package')
 const zip=unzipSync(new Uint8Array(await downloads[0].blob.arrayBuffer()))
 const data=JSON.parse(new TextDecoder().decode(zip['edit.json']))
 assert.equal(data.reference,'02')
 assert.ok(zip['Reference-02-depth.exr'])
 await action('kind:color');await action('tint');await action('confirm');await action('build')
 const candidateID=api.cam('05').history.at(-1)
 assert.notEqual(candidateID,'day-05')
 await action('back');assert.match(dlg.textContent,/取消调整/)
 await action('cancelAdjust');await action('finish');assert.equal(api.cam('05').asset,candidateID)
})
test('界面鼠标框选、拖动角点、删除和撤销作用在同一机位',async()=>{
 const {m,action,dlg}=env()
 m.init()
 m.edit('05')
 const mouse=(kind,el,x,y)=>{
  const e=new window.MouseEvent(kind,{bubbles:true,clientX:x,clientY:y,button:0})
  Object.defineProperty(e,'pointerId',{value:1});el.dispatchEvent(e)
 }
 const drag=(x,y,X,Y)=>{
  const el=document.querySelector('#ma-frame')
  el.setPointerCapture=()=>{}
  el.getBoundingClientRect=()=>({left:0,top:0,width:1280,height:720})
  mouse('pointerdown',el,x,y);mouse('pointermove',el,X,Y);mouse('pointerup',el,X,Y)
 }
 drag(320,180,640,360)
 const first=$('#ma-area').textContent
 assert.equal(first,'6.3%')
 drag(640,360,960,540);assert.equal($('#ma-area').textContent,'25.0%')
 await action('rectDelete');assert.equal($('#ma-area').textContent,'0.0%')
 await action('undo');assert.equal($('#ma-area').textContent,'25.0%')
 await action('exit')
})


test('稍后选片，切场景后恢复原批次。已提交的构图和逐张选择保留',async()=>{
 const {api,m,action,dlg,scenes}=env()
 api.project.scenes=scenes
 api.projects=new Map([[api.project.id,api.project]])
 const p0=structuredClone(api.cam('05').pose)
 m.edit('05','world');await action('confirm');await action('build')
 await action('all');await action('item:03');await action('pick:no')
 await action('later');assert.equal(dlg.open,false)
 const [entry]=m.pendingReviews()
 assert.ok(entry.reviewID);assert.equal(entry.state,'待选择')
 const candidate=api.asset(api.cam('03').history.at(-1))
 assert.ok(m.reviewReferences(candidate,scenes.day))
 api.cam('05').pose.x+=2
 api.S.cams.push({id:'06',asset:null})
 api.S=scenes.night
 await m.resumeReview(entry)
 assert.equal(dlg.open,true);assert.equal(api.S.id,'day')
 assert.match(dlg.textContent,/采用 4/)
 await action('finish')
 assert.equal(api.S.id,'copy')
 assert.equal(api.S.cams.length,5)
 assert.deepEqual(api.cam('05').pose,p0)
 assert.equal(api.cam('03').asset,null)
 assert.equal(scenes.day.cams[4].pose.x,p0.x+2)
 assert.equal(m.pendingReviews().length,0)
 assert.equal(m.reviewReferences(candidate,scenes.day),false)
})
test('稍后选片后另存副本与 ID 重映射，局部遮罩和原始来源都能恢复',async()=>{
 const {api,m,action,dlg,scenes,store,notices}=env()
 api.project.scenes=scenes;api.projects=new Map([[api.project.id,api.project]])
 m.edit('05');await action('full');await action('regionShrink');await action('tint')
 await action('confirm');await action('build');await action('later')
 assert.equal(m.pendingReviews().length,1)
 const copyScene=JSON.parse(JSON.stringify(scenes.day)),remap=new Map()
 copyScene.id='remapped';copyScene.name='新的工程副本'
 const incoming=api.assets().filter(a=>a.scene==='day').map(a=>{
   const id='new-'+a.id;remap.set(a.id,id)
   return store.add({...a,id,baseID:a.builtIn?a.id:undefined,scene:copyScene.id})
 })
 for(const c of copyScene.cams){c.asset=remap.get(c.asset);c.history=c.history.map(k=>remap.get(k))}
 api.S=copyScene;api.scenes={remapped:copyScene};api.project={id:'restore',name:'工程副本',scenes:api.scenes}
 api.projects=new Map([['restore',api.project]]);api.assets=()=>incoming
 await m.resumeReview(m.pendingReviews()[0])
 assert.equal(dlg.open,true,notices.join(','))
 assert.equal(dlg.querySelector('#ma-img')!=null,true)
 await action('back');assert.match(dlg.textContent,/96.6%/)
 await action('cancelAdjust');await action('finish')
 assert.equal(m.pendingReviews().length,0);assert.match(api.cam('05').asset,/^new-photo/)
})
test('逐帧调色仅在真实成片深度可用时读取对应相机，缓存当前帧',async()=>{
 const {api,m,dlg}=env()
 const s=api.S,p=s.cams[4].pose,poses=[p,{...p,x:p.x+.8}]
 const a={id:'take-test',kind:'video',scene:'day',layer:'cloud',returnDepth:true,poses,fps:24,width:4,height:2,snapshot:s}
 const raw=document.createElement('canvas');raw.width=4;raw.height=2
 const seen=[];api.active=s=>s.cams
 api.capture=(pose,opts)=>{assert.equal(opts.pass,'depth');assert.equal(opts.scene,s);seen.push(pose.x);return {depth:Float32Array.from({length:8},()=>8)}}
 dlg.open=true;dlg.innerHTML=m.lookPanel(a)
 await m.prepareLook(a)
 m.action('ma:tab:effects');m.action('ma:toggle:depthFog:enabled')
 m.color(raw,a,0);m.color(raw,a,1/24);m.color(raw,a,1/24)
 assert.deepEqual(seen,[p.x,p.x+.8])
 a.returnDepth=false;m.color(raw,a,0);assert.equal(seen.length,2)
})


// The following cases drive all four integrated modules. Native clipboard/OS dialogs and WebGL
// drawing are outside this harness. Only local Blob URL decoding and canvas pixel IO use sharp.
const noop=()=>{}
globalThis.innerWidth=1280
globalThis.ResizeObserver=class {observe(){}disconnect(){}}
globalThis.Image=class {
 async decode(){Object.assign(this,await image({url:this.src}))}
}
function integrated(){
 const {api,m,notices,downloads,store,dlg,action}=env()
 const $=s=>document.querySelector(s),all=s=>Array.from(document.querySelectorAll(s))
 if(!$('#stage'))document.body.insertAdjacentHTML('beforeend','<div id="stage"></div><span id="jobCount"></span>')
 Object.assign(api.project,{name:'茶楼隔离测试',scenes:api.scenes,files:store.all().map(a=>a.id),hidden:[],favorites:[],options:{},current:'day'})
 const changes=exportsObj.exports.createHistory(()=>api.project)
 let sequence=100
 Object.assign(api,{media:m,pop:$('#pop'),projects:new Map([[api.project.id,api.project]]),$,all,changes,dialogKind:'',
  U:{right:'render',layer:'cloud'},model:{hasMesh:()=>false,serialize:()=>({})},motion:{sample:exportsObj.exports.sample},
  stage:{gl:true,warm:async()=>{}},viewbar:{available:x=>x!=='splat'},player:{mini:()=>''},
  remember:(l,s=api.S)=>changes.remember(l,s),rememberLibrary:(l,f)=>changes.remember(l,api.S,f),rememberScene:changes.remember,
  redraw:noop,rightHTML:noop,render:noop,finishMove:noop,refreshScene:noop,showModes:noop,
  handleError:e=>notices.push(e.message),recall:n=>api.S.last=n,eye:()=>api.cam(api.S.last),staged:()=>api.S.cams.filter(c=>!c.asset&&c.enabled),
  nowCam:()=>api.S.photoPose,physical:()=>api.S.photoPose,path:()=>api.S.paths[0],
  active:(s=api.S)=>s.cams.filter(c=>c.asset&&c.enabled&&s.refs).map(store.frameFor).filter(Boolean),
  studio:{selected:c=>api.S.selectionSet?.includes(c.id),addPose:(pose,s,name)=>{const id=exportsObj.exports.pad(s.next++),c={id,pose,identity:'new'+sequence++,asset:null,enabled:true,name,history:[]};s.cams.push(c);return c}},
  short:exportsObj.exports.short||((v,n=2)=>String(+v.toFixed(n))),pad:exportsObj.exports.pad,
  formInput:(id,n,v)=>'<input id="'+id+'" value="'+v+'">',input:(k,v)=>'<input data-input="'+k+'" value="'+v+'">',
  tab:(k,t)=>api.btn(k,t),option:(c,n)=>api.btn(c,n),sep:'',chevron:'',ok:(c,v)=>api.btn(c,v,'','primary'),
  addAsset:(v,p=api.project)=>{const a=store.add(v);if(!p.files.includes(a.id))p.files.push(a.id);return a},
  assets:()=>api.project.files.filter(k=>!api.project.hidden.includes(k)).map(store.get).filter(Boolean),
  showDialog(k,title,content,footer='',cls=''){
    dlg.open=true;api.dialogKind=k;dlg.className=cls
    dlg.innerHTML='<div class="dlgHead">'+title+'</div><div class="dlgBody">'+content+'</div><div class="dlgFoot">'+footer+'</div>'
  },
  closeDialog(){
    const kind=api.dialogKind
    if(!kind)return
    api.dialogKind='';api.media.dialogClosing(kind);api.viewer?.dialogClosing(kind);api.pipeline?.dialogClosing(kind)
    dlg.open=false;dlg.innerHTML=''
  },
  popup:(name,b,html)=>{$('#pop').innerHTML=html},confirm:(t,n,cb)=>{api.confirmNext=cb},
  saveVersion:(k,v,o)=>{const s=api.scenes[o.scene],c=s.cams.find(z=>z.id===k),a=store.save(s,c,v,o);api.project.files.push(a.id);return a},
  selectProject:p=>{api.project=p;api.scenes=p.scenes;api.S=p.scenes[p.current]},switchScene:k=>{api.S=api.scenes[k];api.project.current=k}
 })
 api.files=exportsObj.exports.projects(api);api.library=exportsObj.exports.library(api)
 api.pipeline=exportsObj.exports.pipeline(api);api.viewer=exportsObj.exports.viewer(api)
 return {api,m,notices,downloads,store,dlg,action}
}
test('联查：图库跨筛选保留选择、导出指定两版照片原图，深度下载是灰度 PNG',async()=>{
 const {api,downloads}=integrated()
 const lib=api.library
 lib.open()
 assert.equal(document.querySelectorAll('.assetCard').length,10)
 lib.action('lib:sel:day-05',null,{})
 const sceneSelect=$('[data-input="lib:scene"]');sceneSelect.value='night'
 lib.input(sceneSelect,{type:'change'})
 lib.action('lib:sel:night-05',null,{metaKey:true})
 assert.equal(lib.selected().length,2)
 lib.action('lib:export')
 assert.equal(api.dialogKind,'export')
 const raw=$('[data-input="pr:export:raw"]');raw.checked=true
 $('[data-input="pr:export:rgb"]').checked=false
 await api.files.action('pr:runExport')
 const entries=unzipSync(new Uint8Array(await downloads.at(-1).blob.arrayBuffer()))
 assert.equal(Object.keys(entries).length,2)
 assert.ok(Object.keys(entries).some(k=>k.endsWith('.jpg')))
 assert.ok(Object.keys(entries).some(k=>k.endsWith('.png')))
 await lib.savePhoto(api.asset('night-05'),'depth')
 assert.equal(downloads.at(-1).ext,'png')
 assert.deepEqual(Buffer.from(await downloads.at(-1).blob.arrayBuffer()),read(resolve(root,'inputs/05-depth.png')))
})
test('查看器保留当前图层快存，下载菜单不切图，调色只有一个开关',async()=>{
 const {api,downloads}=integrated(),a=api.asset('day-05'),viewer=api.viewer
 const invoke=k=>viewer.action('vi:'+k,$('[data-a="vi:'+k+'"]'))
 await image(a)
 viewer.show(a)
 assert.equal($('[data-a="vi:downloads"]').disabled,true)
 await new Promise(resolve=>setImmediate(resolve))
 assert.equal(viewer.pendingImage,false)
 invoke('layers')
 assert.ok($('#pop [data-a="vi:layer:depth"]'))
 assert.equal($('#pop [data-a^="vi:download:"]'),null)
 invoke('downloads')
 assert.ok($('#pop [data-a="vi:download:depth"]'))
 assert.equal($('#pop [data-a^="vi:layer:"]'),null)
 await invoke('download:depth')
 assert.deepEqual(Buffer.from(await downloads.at(-1).blob.arrayBuffer()),read(resolve(root,'inputs/05-depth.png')))
 assert.equal(viewer.depthAsset,null)
 await invoke('save')
 assert.deepEqual(Buffer.from(await downloads.at(-1).blob.arrayBuffer()),read(resolve(root,'inputs/05.jpg')))
 invoke('look')
 assert.equal(api.all('[data-a="vi:look"]').length,1)
 assert.equal($('[data-a="vi:look"]').getAttribute('aria-pressed'),'true')
 invoke('finish')
})
test('Studio 外部改图保留交接和导回，更多菜单导出原始文件',async()=>{
 const {api,downloads}=integrated()
 api.editTransfer={}
 const editor=api.media=media(api)
 editor.edit('05')
 assert.ok($('[data-a="ma:ed:handoff"]')&&$('[data-a="ma:ed:import"]'))
 assert.equal($('#dlg [data-a="ma:ed:export"]'),null)
 await editor.action('ma:ed:more')
 assert.ok($('#pop [data-a="ma:ed:export"]'))
 await editor.action('ma:ed:export')
 assert.deepEqual(Buffer.from(await downloads.at(-1).blob.arrayBuffer()),read(resolve(root,'inputs/05.jpg')))
 api.closeDialog()
})
test('联查：图库→照片→另一机位→版本翻页→返回图库，切换后保持正确的机位身份',async()=>{
 const {api,dlg}=integrated()
 const lib=api.library,viewer=api.viewer
 const copy=api.saveVersion('02',{...api.asset('day-02'),name:'第二版'},{adopt:false,scene:'day'})
 lib.open();lib.action('lib:sel:day-05',null,{})
 lib.action('lib:open:day-05')
 assert.equal(api.dialogKind,'viewer')
 viewer.action('vi:select:day-02')
 assert.equal($('.viBase').dataset.maTarget,'day-02')
 assert.ok(!$('.viTools').textContent.includes('0/2')); viewer.action('vi:version:1');assert.equal($('.viBase').dataset.maTarget,copy.id)
 viewer.action('vi:look')
 assert.ok($('.viLookBody .ma-look'))
 viewer.action('vi:finish')
 assert.equal(api.dialogKind,'library')
 assert.equal(lib.selected()[0].id,'day-05')
 api.closeDialog()
})
test('联查：修改及稍后选片→任务中心→继续选片→采用→保留历史',async()=>{
 const {api,m,action,dlg,notices}=integrated()
 m.edit('05','world')
 await action('confirm');await action('dest:replace');await action('build')
 await action('all');await action('item:02');await action('pick:no');await action('later')
 const pending=m.pendingReviews()[0]
 assert.ok(pending);assert.equal(api.library.refs(api.asset(api.cam('05').history.at(-1))).length,1)
 api.pipeline.jobs()
 const resume=$('[data-a^="job:review:"]');assert.ok(resume);await api.pipeline.action(resume.dataset.a)
 assert.equal(api.dialogKind,'ma-edit');assert.match(dlg.textContent,/采用 4/)
 await action('finish')
 assert.equal(m.pendingReviews().length,0,notices.join(','))
 assert.equal(api.cam('02').asset,'day-02')
 assert.notEqual(api.cam('05').asset,'day-05')
 api.library.action('lib:history:05')
 assert.equal(document.querySelectorAll('.assetCard').length,2)
 api.library.action('lib:adopt:day-05')
 assert.equal(api.cam('05').asset,'day-05')
})
test('联查：空间参考包按本批回读，关闭导入仍入库，再加入时不改原 05 的位姿',async()=>{
 const {api,dlg}=integrated(),initial=structuredClone(api.cam('05').pose)
 const payload=await exportsObj.exports.bundle(api.active().slice(0,2),api.asset,'镜头测例')
 const z=exportsObj.exports.zipSync(payload,{level:0})
 await api.files.ingest([new File([z],'参考.zip',{type:'application/zip'})])
 assert.equal(api.dialogKind,'place');api.closeDialog()
 assert.equal(api.assets().length,12)
 assert.equal(api.S.cams.length,5)
 api.files.place(api.assets().slice(-2))
 api.files.action('pr:placeOriginal')
 assert.equal(api.S.cams.length,7)
 assert.equal(api.cam('06').batch,api.cam('07').batch)
 assert.deepEqual(api.cam('05').pose,initial)
})
test('联查：原型副本落盘格式 round-trip，局部候选和调色在新资源 ID 上恢复',async()=>{
 const {api,m,action,dlg,downloads}=integrated()
 const originalID=api.S.id
 dlg.open=true;dlg.innerHTML=m.lookPanel(api.asset('day-01'))
 m.action('ma:lut:filmic')
 m.edit('05');await action('full');await action('tint');await action('confirm');await action('build');await action('later')
 assert.equal(m.pendingReviews().length,1)
 await api.files.save()
 const snap=downloads.at(-1)
 assert.equal(snap.ext,'fsdemo')
 await api.files.ingest([new File([snap.blob],'茶楼备份.fsdemo')])
 assert.notEqual(api.S.id,originalID)
 const record=m.pendingReviews().find(v=>v.project===api.project.id)
 assert.ok(record);assert.ok(m.hasLook(api.asset(api.cam('01').asset)))
 await m.resumeReview(record)
 assert.equal(api.dialogKind,'ma-edit')
 const prev=api.cam('05').asset
 await action('finish');assert.notEqual(api.cam('05').asset,prev)
 assert.equal(m.pendingReviews().filter(v=>v.project===api.project.id).length,0)
 assert.equal(m.pendingReviews().length,1)
})


test('四种工作网格按比例匹配，裁片边界不会越出原图',()=>{
 const {cropBounds,workFormats,nearestFormat}=exportsObj.exports
 for(const f of workFormats){
   assert.equal(nearestFormat(f.w*2,f.h*2).id,f.id)
   for(const [w,h] of [[1280,720],[960,720],[528,704],[720,1280],[4096,2160],[1179,2556],[27,31]]){
    for(const u of [0,.25,1])for(const v of [0,.75,1])for(const extent of [.01,.41,1]){
      const a=cropBounds(w,h,f,{u,v,extent})
      assert.ok(a.x>=-1e-6&&a.y>=-1e-6&&a.x+a.width<=w+1e-6&&a.y+a.height<=h+1e-6)
      assert.ok(Math.abs(a.width/a.height-f.w/f.h)<1e-6)
    }
   }
 }
 assert.equal(nearestFormat(4032,3024).id,'4:3')
 assert.equal(nearestFormat(3024,4032).id,'3:4')
})
test('Studio 多图直接显示同步构图，单图没有整批操作，参考匹配与入库仍走更多',async()=>{
 const {api,m}=integrated(),a=api.asset('day-05'),b=api.asset('day-04')
 const original=window.filmStudio
 window.filmStudio=true
 api.atlas={}
 try{
   await m.crop([a],null,{extras:true})
   assert.equal($('#dlg [data-a="ma:crop:sync"]'),null)
   await m.action('ma:crop:more')
   assert.ok($('#pop [data-a="ma:crop:lock"]')&&$('#pop [data-a="close"]')&&$('#pop [data-a="pr:style"]'))
   api.closeDialog()
   api.active=()=>[]
   await m.crop([a,b])
   assert.equal($('#dlg [data-a="ma:crop:more"]'),null)
   assert.match($('#dlg [data-a="ma:crop:sync"]').textContent,/同步构图到整批/)
   const rect=()=>$('.ma-crop-rect')
   const zoom=()=>m.keyboard({code:'Equal',target:rect(),preventDefault(){}})
   zoom()
   const first=rect().style.width
   await m.action('ma:crop:sync');await m.action('ma:crop:applySync')
   await m.action('ma:crop:next')
   assert.equal(rect().style.width,first)
   zoom()
   const adjusted=rect().style.width
   assert.notEqual(adjusted,first)
   await m.action('ma:crop:undoSync')
   assert.equal(rect().style.width,adjusted)
 }finally{window.filmStudio=original;api.closeDialog()}
})
test('多图逐张裁切出两张 960×720 PNG，导出原尺寸裁片不改变 2560×1440 夜景原图',async()=>{
 const {api,m,dlg,downloads}=integrated(),a=api.asset('day-05'),b=api.asset('night-05')
 const before=[a.exr,b.exr,a.url,b.url,api.S.cams.length]
 let result
 await m.crop([a,b],rows=>result=rows)
 assert.equal(api.dialogKind,'ma-crop')
 const cmd=k=>m.action('ma:crop:'+k)
 assert.equal($('[data-a="ma:crop:ratio:4-3"]').disabled,true)
 await cmd('lock');await cmd('ratio:4-3')
 const move=v=>{const slider=$('[data-range="ma:crop:x"]');slider.value=v;m.input(slider,{type:'input'})}
 move(0);await cmd('next');move(1000)
 await cmd('full')
 const raw=await sharp(Buffer.from(await downloads.at(-1).blob.arrayBuffer())).metadata()
 assert.deepEqual([raw.width,raw.height],[1920,1440])
 await cmd('prev');assert.equal($('[data-range="ma:crop:x"]').value,'0')
 await cmd('next');assert.equal($('[data-range="ma:crop:x"]').value,'1000')
 await cmd('sync')
 assert.match($('#pop').textContent,/第 2 张.*其余 1 张/)
 await cmd('cancelSync');await cmd('prev')
 assert.equal($('[data-range="ma:crop:x"]').value,'0')
 await cmd('sync');await cmd('applySync');await cmd('next')
 assert.equal($('[data-range="ma:crop:x"]').value,'0')
 await cmd('undoSync')
 assert.equal($('[data-range="ma:crop:x"]').value,'1000')
 await cmd('done')
 assert.equal(result.length,2)
 assert.equal(result[0].crop.x,0);assert.equal(result[1].crop.x,640)
 assert.deepEqual(result.map(x=>x.cropSourceID),[a.id,b.id])
 for(const item of result){
  assert.equal(item.ext,'png');assert.equal(item.crop.format,'4:3')
  assert.equal(item.pose,undefined);assert.equal(item.exr,undefined);assert.equal(item.K,undefined)
  const image=await sharp(Buffer.from(await (await fetch(item.url)).arrayBuffer())).metadata()
  assert.deepEqual([image.width,image.height],[960,720])
 }
 assert.deepEqual([a.exr,b.exr,a.url,b.url,api.S.cams.length],before)
 assert.equal(dlg.open,false)
})
test('另一批照片的裁切取消不会改写已有参考或上一次裁切构图',async()=>{
 const {api,m,dlg}=integrated(),a=api.asset('day-05')
 let called=false
 await m.crop([a],()=>called=true)
 const field=$('[data-range="ma:crop:extent"]');field.value=37;m.input(field,{type:'input'})
 await m.action('ma:crop:back')
 assert.equal(called,false)
 assert.equal(api.dialogKind,'place')
 api.closeDialog()
 await m.crop([a],()=>called=true)
 assert.equal($('[data-range="ma:crop:extent"]').value,'100')
 api.closeDialog();assert.equal(called,false)
})


test('联查：四档裁切均得到对应 PNG 工作网格，批次 JSON 只包含裁后输入',async()=>{
 const {api,m,dlg,downloads}=integrated(),src=api.asset('night-05')
 for(const f of exportsObj.exports.workFormats){
  api.files.place([src])
  await api.files.action('pr:crop')
  assert.equal(api.dialogKind,'ma-crop')
  await m.action('ma:crop:lock')
  await m.action('ma:crop:ratio:'+f.id.replace(':','-'))
  await m.action('ma:crop:done')
  assert.equal(api.dialogKind,'place')
  await api.files.action('pr:estimate')
  const packed=unzipSync(new Uint8Array(await downloads.at(-1).blob.arrayBuffer()))
  const json=JSON.parse(new TextDecoder().decode(packed['批次.json']))
  assert.deepEqual(json.images,['01.png'])
  assert.equal(json.crops[0].format,f.id)
  const metadata=await sharp(packed['01.png']).metadata()
  assert.deepEqual([metadata.width,metadata.height],[f.w,f.h])
  const last=api.assets().at(-1)
  assert.ok(!last.pose&&!last.exr&&!last.K)
  assert.equal(last.cropSourceID,src.id)
 }
 assert.equal(api.active().length,5);assert.equal(api.S.cams.length,5)
})
test('四种不同网格两两混合，光心居中投影留在中心，遮挡及深度尺寸检查不依赖 16:9',()=>{
 const {calibration,workFormats,poseFrom}=exportsObj.exports
 const pose={x:0,y:0,z:0,roll:0,yaw:0,pitch:0,depth:10,lens:36}
 const refs=workFormats.map(({w,h})=>{
   const c=calibration(pose,w,h)
   assert.ok(Math.abs(poseFrom(c).lens-36)<1e-8)
   return {K:c.intrinsics,d:new Float32Array(w*h).fill(10),pose}
 })
 for(const a of refs)for(const b of refs){
   const mask=rectMask(a.K.width,a.K.height,[[.4,.4,.6,.6]])
   const out=projectMask(a,b,mask)
   const center=b.K.width*(b.K.height/2)+b.K.width/2
   assert.equal(out.mask.length,b.d.length);assert.equal(out.mask[center],255);assert.equal(out.mask[0],0)
   const foreground={...b,d:b.d.slice()};foreground.d[center]=2
   assert.equal(projectMask(a,foreground,mask).mask[center],0)
 }
})
test('照片属性覆盖只列其他已启用来源，遮罩、原片、深度和空态可切换',async()=>{
 const {api,m,dlg}=integrated()
 api.cam('03').enabled=false
 m.action('ma:coverage:05')
 assert.equal(api.dialogKind,'ma-coverage')
 assert.equal(dlg.querySelectorAll('.ma-cov-source').length,3)
 assert.ok(!dlg.querySelector('[data-a="ma:cov:pick:05"]'))
 assert.ok(!dlg.querySelector('[data-a="ma:cov:pick:03"]'))
 assert.match(dlg.textContent,/有效深度像素100.0%/)
 assert.ok(dlg.querySelector('#ma-cov-mask'))
 m.action('ma:cov:view:depth');assert.equal($('.ma-cov-frame img').src,api.asset('day-05').depthURL)
 m.action('ma:cov:view:raw');assert.equal($('.ma-cov-frame img').src,api.asset('day-05').url)
 m.action('ma:cov:pick:01');m.action('ma:cov:view:other')
 assert.equal($('.ma-cov-frame img').src,api.asset('day-01').url)
 api.closeDialog()
 api.S.cams.forEach(c=>c.enabled=c.id==='05')
 m.coverage('05')
 assert.match(dlg.textContent,/没有其他已启用/)
 assert.ok(!dlg.querySelector('#ma-cov-mask'))
 api.closeDialog()
})


test('联查：一包同时含 4:3 与 9:16 标定，分别保留网格；可比较覆盖，混合提交 Splat 要求先统一',async()=>{
 const {api,dlg,m,notices}=integrated()
 const {calibration,encodeZ,workFormats,base64,zipSync}=exportsObj.exports
 const entries=[],payload={}
 for(const [index,format] of [workFormats[1],workFormats[3]].entries()){
   const {w,h}=format,pose={...api.cam('05').pose,x:api.cam('05').pose.x+index}
   const c=calibration(pose,w,h)
   const img='p'+index+'.png',exr='p'+index+'.exr'
   const source=await image(api.asset('day-05'))
   const cc=exportsObj.exports.copyPixels(source,w,h)
   payload[img]=new Uint8Array(await new Promise(resolve=>cc.toBlob(async b=>resolve(await b.arrayBuffer()))))
   payload[exr]=encodeZ(new Float32Array(w*h).fill(22),w,h)
   entries.push({camera:c,imageAsset:{url:img},depth:{depthAsset:{url:exr}}})
 }
 payload['scene.json']=new TextEncoder().encode(JSON.stringify({version:1,frames:entries}))
 const prior=structuredClone(api.cam('05').pose)
 await api.files.ingest([new File([zipSync(payload,{level:0})],'不同网格.zip')])
 api.files.action('pr:placeOriginal')
 const a=api.frameFor(api.cam('06')),b=api.frameFor(api.cam('07'))
 assert.deepEqual([a.K.width,a.K.height,b.K.width,b.K.height],[960,720,720,1280])
 assert.deepEqual(api.cam('05').pose,prior)
 m.coverage('06');assert.ok(dlg.querySelector('[data-a="ma:cov:pick:07"]'));api.closeDialog()
 api.pipeline.prepare('splat')
 assert.ok(notices.some(n=>n.includes('网格尺寸不一致')),notices.join(','))
})
test('联查：重拍单张只用其余参考；生成时增强不重复计费；原词和增强词可分开恢复',()=>{
 const {api,dlg}=integrated()
 api.S.seed='431';api.S.locked=true
 api.S.selectionSet=['05']
 api.pipeline.prepare('photo','05')
 assert.equal(api.dialogKind,'prepare')
 assert.match(dlg.textContent,/4 张/)
 assert.match(dlg.textContent,/约 50 积分/)
 api.closeDialog()
 api.pipeline.reuse({...api.asset('day-01'),prompt:'原文一',enhanced:'增强一',seed:'9'})
 assert.equal(api.S.prompt,'原文一');assert.equal(api.S.enhanced,'增强一');assert.equal(api.S.seed,'431');assert.equal(api.S.locked,true)
 const draft=document.createElement('textarea');draft.dataset.input='job:text';draft.dataset.promptTab='enhanced'
 for(const v of ['', '新的增强']){draft.value=v;api.pipeline.input(draft,{type:'input'})}
 assert.equal(api.S.prompt,'原文一');assert.equal(api.S.enhanced,'新的增强')
})
test('联查：单一位置 Chisel 限制说明、取消、停用最后有效参考',()=>{
 const {api,dlg,notices}=integrated()
 api.S.geo=true;api.model.hasMesh=()=>true
 api.pipeline.prepare('photo','05')
 assert.match(dlg.textContent,/只返回 RGB/)
 assert.ok(dlg.querySelector('[data-a="job:more"]'))
 assert.match(dlg.textContent,/约 40 积分/)
 api.closeDialog();api.S.geo=false;api.S.cams.forEach(c=>c.enabled=c.id==='05')
 api.pipeline.prepare('photo','05')
 assert.ok(notices.some(v=>v.includes('没有其他有效 RGBD')),notices.join(','))
 assert.equal(api.dialogKind,'')
})


// Source EXRs and placed depths are different after a scene calibration.
// Check the bytes of the exported files and import them back through the app.
test('校正后的机位 EXR 和空间包各缩放一次，库中源文件不变',async()=>{
 const {api,downloads}=integrated()
 const c=api.cam('05'),a=api.asset(c.asset),raw=read(resolve(root,'inputs/05.exr'))
 const source=a.frame.d.slice(),oldPose=structuredClone(a.pose)
 c.scale=1.5;c.pose.x+=2.125;c.pose.depth*=c.scale
 const frame=api.frameFor(c),placed=api.library.placement(a,c)
 assert.deepEqual(placed.pose,c.pose);assert.deepEqual(a.pose,oldPose)
 const expected=source.map(z=>z*c.scale)
 assert.deepEqual(frame.d,expected)
 const fromLibrary=await api.library.output(a,'exr')
 assert.deepEqual(Buffer.from(await fromLibrary.blob.arrayBuffer()),raw)
 const fromShot=await api.library.output(placed,'exr')
 assert.deepEqual(decodeZ(new Uint8Array(await fromShot.blob.arrayBuffer()),frame.K),expected)
 const second=api.library.placement(a,{...c,id:'06',identity:'copy/06',scale:.25})
 const secondShot=await api.library.output(second,'exr')
 assert.deepEqual(decodeZ(new Uint8Array(await secondShot.blob.arrayBuffer()),frame.K),source.map(z=>z*.25))
 api.files.exportBox()
 $('[data-input="pr:export:rgb"]').checked=false
 $('[data-input="pr:export:exr"]').checked=true
 await api.files.action('pr:runExport')
 const files=unzipSync(new Uint8Array(await downloads.at(-1).blob.arrayBuffer()))
 const key=Object.keys(files).find(v=>v.endsWith('.exr'))
 assert.ok(key?.includes('_05_'));assert.deepEqual(decodeZ(files[key],frame.K),expected)
 const pack=await exportsObj.exports.bundle([frame],api.asset,'缩放回读')
 const zip=exportsObj.exports.zipSync(pack,{level:0})
 await api.files.ingest([new File([zip],'参考.zip',{type:'application/zip'})])
 api.files.action('pr:placeOriginal')
 const imported=api.cam('06'),again=api.frameFor(imported)
 assert.equal(imported.scale||1,1);assert.deepEqual(again.d,expected)
 assert.equal(again.pose.x,frame.pose.x)
 assert.deepEqual(again.K,frame.K)
 assert.deepEqual(a.frame.d,source);assert.equal(a.exr,raw.toString('base64'))
})
test('修改包主图、辅助、释放区与白模均用场景米，导回仅换罩内深度',async()=>{
 const {api,m,action,downloads,dlg,notices}=integrated()
 const c=api.cam('05'),a=api.asset(c.asset),f=api.cam('02')
 const original=a.frame.d.slice()
 c.scale=2;f.scale=.5
 const frame=api.frameFor(c),other=api.frameFor(f)
 api.model.hasMesh=()=>true
 const measured=new Float32Array(original.length).fill(8.125)
 api.capture=(pose,{pass,width,height})=>{
  if(pass==='depth')return {depth:measured}
  const el=document.createElement('canvas');el.width=width;el.height=height;return el
 }
 m.edit('05')
 for(const key of ['kind:shape','full','channel:depth','regionShrink','white','allRefs'])await action(key)
 const choose=dlg.querySelector('[data-input="ma:ed:reference"]');choose.value='02';m.input(choose,{type:'change'})
 await action('refSet');await action('package')
 assert.equal(downloads.length,1,notices.join(','))
 const zip=unzipSync(new Uint8Array(await downloads.at(-1).blob.arrayBuffer()))
 const meta=JSON.parse(new TextDecoder().decode(zip['edit.json']))
 const main=meta.frames[0]
 assert.equal(main.depthSpace,'scene');assert.equal(main.placementScaleApplied,true)
 assert.deepEqual(decodeZ(zip[main.depth],frame.K),frame.d)
 assert.deepEqual(decodeZ(zip[meta.auxiliary.depth],other.K),other.d)
 assert.deepEqual(decodeZ(zip[main.white],frame.K),measured)
 const open=decodeZ(zip[main.released],frame.K)
 const {width:w,height:h}=frame.K
 const mask=rectMask(w,h,[[8/w,8/h,(w-8)/w,(h-8)/h]])
 assert.ok(open.every((v,i)=>v===(mask[i]?0:frame.d[i])))
 const changed=depthFor({asset:a,frame,cam:c,receivedDepth:measured},true,mask)
 assert.equal(changed.placementScale,2)
 const edit=api.saveVersion(c.id,{...changed,url:a.url,width:a.width,height:a.height,pose:c.pose},{scene:api.S.id,adopt:true})
 assert.equal(c.scale,2)
 assert.ok(api.frameFor(c).d.every((z,i)=>z===(mask[i]?measured[i]:frame.d[i])))
 assert.ok(decodeZ(edit.exr,frame.K).every((z,i)=>z===(mask[i]?measured[i]/2:original[i])))
 assert.deepEqual(a.frame.d,original)
 await action('exit')
})
test('同构图换色和历史在不同校正比例间独立恢复，复制工程后继续生效',async()=>{
 const {api,m,action,downloads,notices}=integrated()
 const c=api.cam('05'),src=api.asset(c.asset),samples=src.frame.d.slice()
 c.scale=2;c.pose.x+=3;c.pose.depth*=2
 const old=structuredClone(c.pose)
 m.edit('05');await action('full');await action('tint');await action('confirm');await action('build');await action('finish')
 assert.notEqual(c.asset,src.id,notices.join(','))
 const changed=api.asset(c.asset)
 assert.equal(changed.placementScale,2)
 assert.equal(changed.exr,src.exr)
 assert.deepEqual(api.frameFor(c).d,samples.map(v=>v*2))
 c.scale=.75;c.pose.x-=1.5
 const edited=structuredClone(c.pose)
 const revert=(key)=>{api.library.action('lib:history:05');api.library.action('lib:adopt:'+key)}
 revert(src.id)
 assert.deepEqual(c.pose,old);assert.equal(c.scale,2)
 const hidden=api.library.placement(changed,c)
 assert.deepEqual(hidden.pose,edited)
 const historic=await api.library.output(hidden,'exr')
 assert.deepEqual(decodeZ(new Uint8Array(await historic.blob.arrayBuffer()),src.frame.K),samples.map(v=>v*.75))
 await api.files.save()
 await api.files.ingest([new File([downloads.at(-1).blob],'比例.fsdemo')])
 const copy=api.cam('05'),version=copy.history.at(-1)
 assert.notEqual(version,changed.id)
 revert(version)
 assert.equal(copy.scale,.75);assert.deepEqual(copy.pose,edited)
 assert.deepEqual(api.frameFor(copy).d,samples.map(v=>v*.75))
 assert.equal(c.scale,2);assert.deepEqual(c.pose,old)
})
test('稍后选片期间仅比例改变也保护当前机位',async()=>{
 const {api,m,action}=integrated()
 const c=api.cam('05');c.scale=1.25
 m.edit('05');await action('full');await action('tint');await action('confirm');await action('build');await action('later')
 const [pending]=m.pendingReviews()
 c.scale=3
 await m.resumeReview(pending);await action('finish')
 assert.equal(api.S.id,'copy')
 assert.equal(api.cam('05').scale,1.25)
 assert.equal(c.scale,3);assert.equal(c.asset,'day-05')
})
test('Look 横拖取消保持初值和历史，后续提交单独撤销',()=>{
 const {api,m,dlg}=integrated(),a=api.asset('day-05')
 dlg.open=true;dlg.innerHTML=m.lookPanel(a)
 const change=(value,type='input')=>{
   const field=$('[data-range="ma:grade:exposure"]')
   field.value=String(value)
   m.input(field,{type})
 }
 const before=structuredClone(api.S.maLook)
 change(.25);change(.5);change(.75)
 assert.equal(api.S.maLook.specific[a.id].items[0].grade.exposure,.75)
 assert.equal(m.cancelScrub(),true)
 assert.deepEqual(api.S.maLook,before)
 assert.equal(m.cancelScrub(),false)
 assert.equal(api.changes.can(true,api.S),false)
 delete api.S.maLook
 change(.3);m.cancelScrub()
 assert.equal(Object.hasOwn(api.S,'maLook'),false)
 change(.2);change(.6,'change')
 assert.equal(api.changes.can(true,api.S),true)
 const undo=api.changes.step(true,api.S)
 assert.equal(Object.hasOwn(undo.data,'maLook'),false)
 assert.equal(api.changes.can(true,api.S),false)
})
test('未命名只输出编号。历史自动名称、原地副本、改名及快捷/全局名称一致',async()=>{
 const {api,downloads,store}=integrated()
 api.S=api.scenes.night;api.project.name='竹林茶楼';api.S.name='夜景'
 const c=api.studio.addPose(api.cam('05').pose,api.S,'')
 const a=api.asset(api.cam('05').asset)
 c.asset=a.id;api.S.last=c.id;api.S.selectionSet=[c.id]
 assert.equal(c.id,'06')
 assert.equal(api.library.name(a),'竹林茶楼_夜景_05_茶楼全貌')
 for(const title of ['','未命名','待拍 06','本地预演','当前取景','待拍 06 · 预演','未命名 副本']){
  c.name=title
  const row=api.library.placement(a,c)
  assert.equal(api.library.name(row),'竹林茶楼_夜景_06')
  assert.equal(api.library.name({...a,camID:'06',name:title}),'竹林茶楼_夜景_06')
 }
 for(const [name,expected] of [['','竹林茶楼_夜景_06'],['门外反打','竹林茶楼_夜景_06_门外反打']]){
   c.name=name;c.explicitName=!!name
   await api.library.action('lib:quick:'+a.id+':'+c.id)
   const saved=downloads.at(-1)
   assert.equal(saved.name,expected);assert.equal(saved.ext,'png')
   const placed=api.library.placement(a,c)
   assert.equal(api.library.dragOutput(placed).name,expected+'.png')
   api.files.exportBox()
   await api.files.action('pr:runExport')
   const zip=unzipSync(new Uint8Array(await downloads.at(-1).blob.arrayBuffer()))
   assert.deepEqual(Object.keys(zip),[expected+'.png'])
   assert.deepEqual(Buffer.from(zip[expected+'.png']),Buffer.from(await saved.blob.arrayBuffer()))
 }
 const next={...c,id:'07',name:'未命名',explicitName:true}
 assert.equal(api.library.name(api.library.placement(a,next)),'竹林茶楼_夜景_07_未命名')
 assert.equal(api.library.name(a),'竹林茶楼_夜景_05_茶楼全貌')
})

// Reuse the same camera, EXR, decoded-image and dialog fixtures for Atlas transport tests.
const {testAtlasInput}=await import('./atlas-input-cases.mjs')
testAtlasInput({integrated,frames,decodeZ,window,$,image,build,work,web})
