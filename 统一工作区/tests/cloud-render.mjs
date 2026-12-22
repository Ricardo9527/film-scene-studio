import {test} from 'node:test'
import assert from 'node:assert/strict'
import {bundle} from './model-run.mjs'

const {Stage,set,makeStore,ViewfinderCamera,Scene}=await bundle(`
 export {Stage,set} from './space.js'
 export {makeStore} from './resources.js'
 export {ViewfinderCamera} from '@film/camera.js'
 export {Scene} from '@film/vendor/three.module.js'`)
const noop=()=>{}

// Record the submitted range at render time. The same geometry is reused
// by the inset, the main camera and captures, each with different bounds.
function fixture(t){
 const inset={hidden:false},calls=[],copies=[]
 const ctx={setTransform:noop,clearRect:noop,scale:noop,drawImage:src=>copies.push(src),
   createImageData:(w,h)=>({data:new Uint8ClampedArray(w*h*4)}),putImageData:noop}
 globalThis.document={querySelector:()=>inset,createElement:()=>({getContext:()=>ctx})}
 globalThis.ImageData=class{}
 t.after(()=>{delete globalThis.document;delete globalThis.ImageData})
 const pose={x:0,y:0,z:0,yaw:0,pitch:0,roll:0,lens:90,depth:3}
 const K={width:64,height:48,fx:48,fy:48,cx:32,cy:24},d=new Float32Array(K.width*K.height).fill(3)
 const store=makeStore([],[]),cam={id:'01',identity:'one',asset:'a',pose,scale:1}
 store.add({id:'a',pose,K,exr:'depth',url:'photo',frame:{K,d,ref:{samples:null}}})
 const f=store.frameFor(cam)
 const stage=Object.assign(Object.create(Stage.prototype),{
   api:{S:{last:cam.id},U:{cloud:{points:1,cull:true,confidence:.1,cap:false}},cam:()=>cam},
   rig:new ViewfinderCamera(),mini:new ViewfinderCamera(),offRig:new ViewfinderCamera(),cloud:new Scene(),
   ready:true,w:1280,h:720,dpr:1,size:noop,ground:{},plan:{},gate:{classList:{toggle:noop}},
   markers:{prepare:noop,render:noop},canvas:{width:1280,height:720},
   pip:{clientWidth:320,clientHeight:180,getContext:()=>ctx},
   gl:{setViewport:noop,setClearColor:noop,clear:noop,clearDepth:noop,
     getRenderTarget:()=>null,setRenderTarget:noop,readRenderTargetPixels:noop,
     render(scene,camera){
       if(scene!==stage.cloud||!f.pts.visible)return
       const u=f.pts.material.uniforms
       calls.push({camera,...f.pts.geometry.drawRange,rect:u.sourceRect.value.toArray(),
         external:u.externalView.value,depth:u.depthOnly.value,scale:u.referenceScale.value})
     }}
 })
 set(stage.rig,pose)
 f.pts=stage.pointCloud(f)
 stage.cloud.add(f.pts)
 const draw=(external=false)=>stage.draw({active:[f],pose,pip:{...pose},external,layer:'cloud'})
 return {stage,cam,f,pose,draw,inset,calls,copies}
}

test('主视口持续绘制，静态点云小窗复用，重新显示或退出成片时重绘',t=>{
 const {stage,pose,draw,inset,calls,copies}=fixture(t)
 for(let yaw=0;yaw<4;yaw++){set(stage.rig,{...pose,yaw});draw()}
 const count=rig=>calls.filter(c=>c.camera===rig.camera).length
 assert.equal(count(stage.rig),4)
 assert.equal(count(stage.mini),1)
 assert.equal(copies.length,1)
 inset.hidden=true;draw()
 inset.hidden=false;draw()
 assert.equal(count(stage.mini),2)
 const video={}
 stage.api.takeImage=()=>video;draw()
 assert.equal(copies.at(-1),video)
 stage.api.takeImage=()=>null;draw()
 assert.equal(count(stage.mini),3)
 assert.equal(copies.at(-1),stage.canvas)
})

test('内视角裁矩形，外视角保留原始行号，导出 RGB 和深度都恢复完整点集',t=>{
 const {stage,cam,f,pose,draw,calls}=fixture(t)
 const width=f.K.width,total=f.d.length
 assert.equal(f.pts.material.uniforms.zmap.value.image.data,f._samples)
 assert.equal(f.pts.geometry.getAttribute('position'),undefined)
 stage.scalePreview=new Map([[cam,{...pose,previewScale:2}]])
 for(const [external,pass] of [[false,'rgb'],[true,'depth']]){
   draw(external)
   const screen=calls.at(-1)
   assert.equal(screen.camera,stage.rig.camera)
   assert.equal(screen.external,external)
   assert.equal(screen.scale,2)
   assert.ok(screen.count>0&&screen.count<total)
   if(external){
     assert.deepEqual(screen.rect,[0,0,width])
     assert.ok(screen.start>0&&screen.start%width===0&&screen.count%width===0)
   }else{
     assert.equal(screen.start,0)
     assert.ok(screen.rect[0]>0&&screen.rect[1]>0&&screen.rect[2]<width)
   }
   stage.capture(pose,{refs:[f],layer:'cloud',pass,width:64,height:36})
   const output=calls.at(-1)
   assert.equal(output.camera,stage.offRig.camera)
   assert.deepEqual(output.rect,[0,0,width])
   assert.deepEqual([output.start,output.count,output.scale,output.depth],[0,total,1,pass==='depth'])
 }
})
