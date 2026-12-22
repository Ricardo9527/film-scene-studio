// Standalone offline check. No app, user projects or external requests.
import {depsRoot} from '../work/paths.mjs'
import assert from 'node:assert/strict'
import {createRequire} from 'node:module'
import {resolve} from 'node:path'
import {fileURLToPath} from 'node:url'
const require=createRequire(import.meta.url)
const web=fileURLToPath(new URL('../../Viewfinder/Web/',import.meta.url))
const work=fileURLToPath(new URL('../work/',import.meta.url))
const deps=process.argv[2]||resolve(depsRoot,'node_modules')
const {build}=require(resolve(deps,'esbuild'))
const {webkit}=require(process.env.PLAYWRIGHT_MODULE||'playwright')
const bundle=await build({stdin:{resolveDir:work,contents:`
 export {syncViews} from './local-sync.js'
 export {encodeZ,decodeZ,base64,imageOf,makeStore} from './resources.js'
 export {canvas,copyPixels} from './media-grade.js'`},
 bundle:true,format:'iife',globalName:'localTest',write:false,alias:{'@film':web,'three':resolve(web,'vendor/three.module.js')},
 loader:{'.cube':'text','.wasm':'binary'}})
const browser=await webkit.launch({headless:true})
try{
 const page=await browser.newPage()
 const network=[]
 await page.route(/^https?:/,route=>{
   if(route.request().url()==='http://localhost/test')return route.fulfill({contentType:'text/html',body:'<!doctype html>'})
   network.push(route.request().url());return route.abort()
 })
 await page.goto('http://localhost/test')
 await page.addScriptTag({content:bundle.outputFiles[0].text})
 const checks=await page.evaluate(async()=>{
   const {syncViews,encodeZ,decodeZ,base64,imageOf,canvas,copyPixels,makeStore}=localTest
   const completed=[]
   const test=(flag,label)=>{if(!flag)throw Error(label);completed.push(label)}
   const w=1280,h=720,size=w*h
   function fill(color,width=w,height=h){
     const c=canvas(width,height),ctx=c.getContext('2d')
     ctx.fillStyle=color;ctx.fillRect(0,0,width,height);return c.toDataURL()
   }
   const data=url=>url.split(',')[1]
   const asImage=s=>'data:image/png;base64,'+s
   async function red(url,x=0,y=0){
     const img=await imageOf({url})
     return copyPixels(img).getContext('2d').getImageData(x,y,1,1).data[0]
   }
   const depth=z=>base64(encodeZ(new Float32Array(size).fill(z),w,h))
   const source=depth(5),next=depth(14)
   const store=makeStore([],[]),scene={id:'s',cams:[]}
   function item(id,x,scale=1){
     const pose={x,y:0,z:0,yaw:.3,pitch:.1,roll:.2,lens:28}
     const K={width:w,height:h,cx:631.5,cy:364.2,fx:901.6,fy:897.4}
     const cam={id,asset:'asset-'+id,identity:'cam-'+id,pose,scale}
     const asset=store.add({id:cam.asset,url:fill('#110000',w*2,h*2),confidence:data(fill('#343434')),
       width:w*2,height:h*2,pose,K,exr:source,name:id})
     scene.cams.push(cam)
     const mask=new Uint8Array(size);mask[0]=mask[1]=255
     return {id,w,h,cam,asset,mask,depthMask:new Uint8Array(size).fill(255),frame:store.frameFor(cam)}
   }
   const main=item('02',1),i=item('01',0,2),j=item('05',2)
   const edited={url:fill('#ab0000',w*2,h*2),ext:'png'}
   const options={main,items:[i,j],edited,depth:true,prompt:'同步石星',seed:'9223372036854775807'}
   let submits=0,releases=0,request,fail=true,packet
   const damaged=new Set(),invalidated=[]
   const api={project:{},S:scene,cam:id=>scene.cams.find(c=>c.id===id),image:imageOf,atlas:async msg=>{
     if(msg.action==='submit'){request=msg;submits++;return {id:'original'}}
     if(msg.action==='release'){releases++;return {}}
     if(msg.operation!=='original')throw Error('unexpected task')
     if(msg.action==='invalidateOutput'){
       invalidated.push(msg.asset+'@'+msg.checkpoint)
       damaged.delete(msg.asset)
       return {}
     }
     if(msg.action==='wait'){
       const frames=request.body.targetFrames.map(({camera},n)=>({camera:structuredClone(camera),imageAsset:{assetId:'rgb'+n},
        depth:{depthAsset:{assetId:'depth'+n},confidenceAsset:{assetId:'conf'+n}}}))
       if(fail)frames[1].camera.intrinsics.cx+=10
       return {id:'original',done:true,response:{frames}}
     }
     if(msg.asset==='rgb2')throw Error('主图不得下载返回的有损 RGB')
     const bytes=damaged.has(msg.asset)?'iVBORw0KGgo=':msg.asset.startsWith('depth')?next:data(fill(msg.asset.startsWith('conf')?'#cccccc':'#ee0000'))
     return {mime:'image/png',bytes,checkpoint:'cache-'+msg.asset}
   },seedream:{generate:async body=>{
     packet=body
     return body.jobs.map(({camera,resume})=>camera==='05'&&!resume?{camera,task:'old05',error:'下载中断'}:
       {camera,task:resume||'old01',mime:'image/png',bytes:data(fill('#ff0000'))})
   }}}
   let rows=await syncViews(api,options)
   test(submits===1,'首次提交 '+JSON.stringify(rows.map(r=>r.error)))
   const {body,files}=request
   const frames=body.targetFrames
   test(request.task==='atlasChisel'&&body.returnDepth&&!body.enhancePrompt&&body.modelParameters.seed===options.seed,'Atlas 任务及 64 位种子')
   test(frames.map(r=>r.camera.extrinsics.position[0]).join(',')==='0,2,1'&&frames.every(r=>!r.depth&&r.camera.intrinsics.cx===631.5),'机位顺序、偏心内参、无输入深度')
   test(frames.every(frame=>{const s=atob(files[frame.maskAsset.assetId].bytes);return s.charCodeAt(24)===8&&s.charCodeAt(25)===0}),'所有机位均使用 8 位单通道灰度 PNG')
   test(frames.every(frame=>atob(files[frame.imageAsset.assetId].bytes).charCodeAt(25)===2),'每张原图均为 RGB 三通道')
   const mask=n=>asImage(files[frames[n].maskAsset.assetId].bytes)
   test(await red(mask(0))===0&&await red(mask(0),2)===255&&await red(mask(2))===255,'编辑区黑、区外及主图白')
   test(await red(asImage(files[frames[2].imageAsset.assetId].bytes))===171,'Atlas 主图为外部确认图')
   test(rows[1].error&&rows[1].operation==='original'&&!rows.release&&!releases,'单个相机错位时不释放原批')
   test(rows[0].asset&&rows[2].asset,'其余成功 '+JSON.stringify(rows.map(r=>r.error)))
   test(rows[2].asset.d[0]===14&&rows[2].asset.d[2]===5&&await red(rows[2].asset.url)===171,'主图 RGB 与局部深度')
   const a=rows[0].asset
   const d=decodeZ(a.exr,a.K)
   test(d[0]===7&&d[2]===5&&a.placementScale===2&&i.frame.d[0]===10,'按校正比例合成 EXR、原始深度不变')
   test(await red(asImage(a.confidence))===204&&await red(asImage(a.confidence),2)===52,'置信度按同一选区回贴')
   test(await red(a.url)===238&&await red(a.url,3)===238&&await red(a.url,4)===17,'全分辨率回贴，不使用旧独立深度选区')
   fail=false
   damaged.add('depth0');damaged.add('rgb1');damaged.add('conf2')
   rows=await syncViews(api,{...options,resume:'original'})
   test(!rows.release&&rows.every(r=>r.error&&r.operation==='original'),'坏深度、图片和置信图均留在原批次')
   test(invalidated.sort().join(',')==='conf2@cache-conf2,depth0@cache-depth0,rgb1@cache-rgb1','只淘汰解码失败项对应的缓存')
   rows=await syncViews(api,{...options,resume:'original'})
   test(submits===1&&rows.every(r=>r.asset)&&!releases,'只续查原任务')
   await rows.release()
   test(releases===1,'落盘后手动释放')
   const color={...options,depth:false,site:{revision:'rev1',model:'Seedream'}}
   rows=await syncViews(api,color)
   test(packet.phase==='B'&&packet.jobs.length===2&&packet.jobs[0].refs.join(',')==='hero,depth01,rgb01'&&packet.inputs.hero===data(edited.url)&&packet.inputs.rgb01===data(i.asset.url),'三图顺序及内容')
   test(rows.length===2&&rows[0].asset.exr===source&&rows[0].asset.confidence===i.asset.confidence&&await red(rows[0].asset.url,4)===17&&await red(rows[0].asset.url)===255,'外观原深度原置信度和选区外像素')
   test(rows[1].operation==='old05'&&rows[1].error,'外观保留失败任务号')
   rows=await syncViews(api,{...color,items:[j],resume:{'05':'old05'}})
   test(rows[0].asset.operation==='old05'&&packet.jobs[0].resume==='old05','外观只续查失败项')
   packet=null
   rows=await syncViews(api,{...color,resume:{'05':'old05'}})
   test(!packet&&rows.every(r=>r.error),'缺失部分任务号禁止转为付费提交')
   rows=await syncViews(api,{...options,items:[main]})
   test(rows.every(r=>r.error)&&submits===1,'主图重复时未提交')
   rows=await syncViews(api,{...options,items:[{...j,mask:new Uint8Array(size)}]})
   test(rows.every(r=>r.error)&&submits===1,'空选区未提交')
   const switched=syncViews(api,color)
   api.S={id:'another'}
   rows=await switched
   test(!packet&&rows.every(r=>r.error?.includes('切换')),'提交前切换场景未提交')
   api.S=scene
   const changed=syncViews(api,options)
   scene.cams[1]={...i.cam,asset:'replaced'}
   rows=await changed
   test(submits===1&&rows.every(r=>r.error?.includes('已变化')),'提交前原片改变未提交')
   return completed
 })
 assert.deepEqual(network,[])
 console.log(checks.join('\n'),'\nPASS',checks.length,'offline checks')
}finally{await browser.close()}
