import assert from 'node:assert/strict'
import {test} from 'node:test'
import {bundle} from './model-run.mjs'

const {drawCloudPip,clearCloudPip,Stage,set,ViewfinderCamera,makeStore,Scene,Texture}=await bundle(`
 export {drawCloudPip,clearCloudPip} from './cloudPip.js'
 export {Stage,set} from './space.js'
 export {makeStore} from './resources.js'
 export {ViewfinderCamera} from '@film/camera.js'
 export {Scene,Texture} from '@film/vendor/three.module.js'`)

function fixture(){
 const pose={x:0,y:1,z:2,pitch:0,yaw:0,roll:0,lens:35,depth:3}
 const S={last:'01',movie:false},cloud={points:1,cap:false,cull:true,confidence:.1}
 const stage=Object.assign(Object.create(Stage.prototype),{
   api:{S,U:{cloud}},canvas:{width:1440,height:900},pip:{width:320,height:180},
   gl:{},cloud:new Scene(),mini:new ViewfinderCamera(),rig:new ViewfinderCamera()
 })
 set(stage.mini,pose)
 const store=makeStore([],[])
 const K={width:8,height:6,fx:6,fy:6,cx:4,cy:3}
 store.add({id:'a',pose,K,exr:'depth',url:'photo',frame:{K,d:new Float32Array(48).fill(3),ref:{samples:null}}})
 const cameras=['01','02'].map(id=>({id,identity:id,asset:'a',pose:{...pose},scale:1}))
 const refs=cameras.map(store.frameFor)
 const warm=f=>{
   f.pts=stage.pointCloud(f)
   f.pts.material.uniforms.photo.value=new Texture()
   stage.cloud.add(f.pts)
 }
 warm(refs[0])
 let paints=0
 const draw=(expected=true)=>{
   const before=paints
   assert.equal(drawCloudPip(stage,[...refs],()=>paints++),expected)
   assert.equal(paints,before+Number(expected))
 }
 return {stage,pose,cloud,S,draw,refs,cameras,store,warm}
}

test('点云小窗只跟随小窗镜头、投影和实际像素尺寸',()=>{
 const {stage,pose,draw}=fixture()
 draw()
 set(stage.rig,{...pose,x:100,yaw:90})
 set(stage.mini,{...pose})
 draw(false)
 for(const change of [{x:1e-7},{yaw:.0001},{lens:42},{K:{width:8,height:6,fx:6,fy:6,cx:3,cy:3}}]){
   Object.assign(pose,change)
   set(stage.mini,pose)
   draw()
   draw(false)
 }
 for(const canvas of [stage.pip,stage.canvas])for(const field of ['width','height']){
   canvas[field]++
   draw()
 }
})

test('机位优先级、点云选项、异步载入和纹理更新都会重绘',()=>{
 const {stage,S,cloud,refs,draw,warm}=fixture()
 draw()
 for(const key of Object.keys(cloud)){
   cloud[key]=typeof cloud[key]==='number'?cloud[key]+.1:!cloud[key]
   draw()
 }
 S.last='02';draw()
 S.movie=true;draw()
 warm(refs[1]);draw()
 refs.reverse();draw()
 const pts=refs[0].pts,u=pts.material.uniforms
 u.photo.value.needsUpdate=true;draw()
 u.mask.value=new Texture();draw()
 pts.removeFromParent();draw()
 stage.cloud.add(pts);draw()
 refs.pop();draw()
 stage.api.S={...S};draw()
 draw(false)
})

test('共用点云的机位移动或缩放不会误用旧的小窗',()=>{
 const {refs,store,cameras,draw}=fixture()
 draw()
 const pts=refs[0].pts
 for(const change of [()=>cameras[0].pose.x++,()=>cameras[0].scale*=2]){
   change()
   refs[0]=store.frameFor(cameras[0])
   assert.equal(refs[0].pts,pts)
   draw()
   refs[0]=store.frameFor(cameras[0])
   draw(false)
 }
})

test('播放、切层和上下文恢复可清除缓存，绘制失败不会复用被覆盖的画面',()=>{
 const {stage,refs,draw}=fixture(),other=fixture()
 draw();other.draw()
 clearCloudPip(stage)
 draw();other.draw(false)
 assert.throws(()=>drawCloudPip(stage,[],()=>{throw Error('绘制中断')}),/绘制中断/)
 draw()
 refs.length=0
 draw();draw(false)
})
