import assert from 'node:assert/strict'
import {bundle} from './model-run.mjs'
const {G,N,T,writeChisel,readModelFile,modelGLB}=await bundle("export * as G from './modelGeometry.js';export * as N from './modelNative.js';export * as T from '@film/vendor/three.module.js';export {writeChisel} from './modelArchive.js';export {readModelFile,modelGLB} from './modelIO.js'")
const v=(...a)=>new T.Vector3(...a)
const close=(a,b,t=1e-5)=>assert.ok(Math.abs(a-b)<t,'got '+a+' wanted '+b)
const section=(min,max,falloff=0)=>({min,max,falloff})
const ramp=(a,b)=>[{x:0,y:a},{x:90,y:b}]
const cache=new G.ModelCache()
try{
 const [brick]=G.construct('box',[4,1,2])
 const [support]=G.construct('box',[0,2,0])
 const guide=G.construct('curve',[0,4,0],null,[[-1,0,0],[1,0,0]])
 const parent=G.canon('group','斜坡',[0,1,0])
 support.parentId=parent.id;support.scale=[6,1,6];support.rotation[2]=Math.PI/6
 const scene={models:[brick,parent,support,...guide],cams:[],ground:true}
 const scatter=brick.scatter={curve:guide[0].id,mode:'count',count:5,follow:false,surface:'pick',surfaceId:support.id,seed:19,ground:{align:1,slope:section(20,40),height:section(2,5)}}
 const build=()=>cache.get({...scene})
 const copies=()=>build().objects.get(brick.id).children
 const ground=scatter.ground
 let set=copies()
 assert.equal(set.length,5)
 for(let i=0;i<set.length;i++){
  const f=set[i].matrixWorld
  const foot=v(0,-.5,0).applyMatrix4(f)
  close(foot.x,-1+i*.5);close(foot.y,3+.5/Math.cos(Math.PI/6)+foot.x*Math.tan(Math.PI/6));close(foot.z,0)
  const up=v(0,1,0).transformDirection(f)
  close(up.x,-.5);close(up.y,Math.cos(Math.PI/6))
 }
 ground.facing={toward:270,strength:1}
 assert.equal(copies().length,5)
 ground.facing.toward=90
 assert.equal(copies().length,0)
 assert.equal(build().objects.get(brick.id).userData.placed,0)
 delete ground.facing
 ground.slope=section(40,70);assert.equal(copies().length,0)
 ground.slope=section(25,40);ground.height=section(10,20);assert.equal(copies().length,0)
 ground.height=section(2,5);ground.densityBySlope=ramp(0,0);assert.equal(copies().length,0)
 ground.densityBySlope=ramp(1,1);ground.scaleBySlope=ramp(1,.25)
 close(v().setFromMatrixScale(copies()[0].matrixWorld).x,.75)
 ground.align=0;ground.sink=.3
 const upright=copies()[0].matrixWorld
 close(v(0,1,0).transformDirection(upright).y,1)
 close(v(0,-.5,0).applyMatrix4(upright).y,3+.5/Math.cos(Math.PI/6)-1.3*Math.tan(Math.PI/6))
 console.log('PASS 30° 斜面法线、脚点、支撑组、高程、坡向、坡度、概率、尺寸、下沉及无匹配时隐藏全部副本')
 support.hidden=true;assert.equal(copies().length,0);support.hidden=false
 const dup=G.duplicates(scene.models,[brick.id,guide[0].id,parent.id])
 const copiedScatter=dup.copies.find(o=>o.scatter).scatter
 assert.equal(copiedScatter.surfaceId,dup.copies.find(o=>o.name===support.name&&o.parentId).id)
 assert.equal(copiedScatter.curve,dup.copies.find(o=>o.kind==='curve').id)
 delete scatter.surfaceId;scatter.surface='floor';scatter.ground={align:1}
 let cached=cache.get(scene);close(cached.objects.get(brick.id).children[0].matrixWorld.elements[13],.5)
 scene.ground=false
 assert.equal(cache.get(scene).objects.get(brick.id).children.length,0)
 scene.ground=true
 scatter.reach=true;const reach=copies()[0].matrixWorld
 close(v(0,-.5,0).applyMatrix4(reach).y,0);close(reach.elements[13],4)
 delete scatter.reach;scatter.range=[.25,.75]
 close(copies()[0].matrixWorld.elements[12],-.5);close(copies().at(-1).matrixWorld.elements[12],.5)
 scatter.mode='spacing';scatter.spacing=.5
 assert.equal(copies().length,3)
 assert.ok(modelGLB(build().root).byteLength>90)
 console.log('PASS 显隐、复制引用更新、地面开关与缓存、触地延伸、范围和间距、GLB 导出')
 const area=G.construct('curve',[0,3,0],null,[[-1,0,-1],[1,0,-1],[1,0,1],[-1,0,1]])
 area[0].closed=true
 for(let p of area.slice(1))p.corner='both'
 scene.models.push(...area)
 Object.assign(scatter,{curve:area[0].id,area:true,mode:'count',range:[0,1],count:18,clump:.35,surface:'scene',ground:{slope:section(10,65,5),height:section(1,10),align:.8,facing:{toward:270,strength:1},densityBySlope:ramp(.6,.8),scaleBySlope:ramp(1,.65)}})
 const positions=()=>copies().map(o=>o.matrixWorld.elements.slice(12,15))
 let expected=positions()
 assert.equal(expected.length,18)
 assert.deepEqual(positions(),expected)
 scatter.seed++;assert.notDeepEqual(positions(),expected);scatter.seed--
 scatter.mode='spacing';scatter.spacing=.25
 assert.ok(copies().length>0)
 scatter.mode='count'
 const save=await writeChisel(scene)
 const loaded=await readModelFile(new File([save],'surface.chisel'),[0,0,0])
 const restored=loaded.find(o=>o.scatter)
 assert.ok(restored)
 assert.equal(restored.scatter.ground.facing.toward,270)
 close(restored.scatter.ground.align,.8)
 close(restored.scatter.ground.densityBySlope[0].y,.6)
 assert.equal(restored.scatter.ground.slope.max,65)
 assert.equal(restored.scatter.count,18)
 assert.equal(restored.scatter.seed,19)
 assert.equal(cache.get({models:loaded,ground:true}).objects.get(restored.id).children.length,18)
 const bad=G.construct('curve',[0,0,0],null,[[0,0,0],[0,1,0],[0,2,0]])
 bad[0].closed=true;scene.models.push(...bad);scatter.curve=bad[0].id
 assert.throws(build,/有效面积/)
 console.log('PASS 闭合区域、固定数量重试与间距、随机种子、原生 .chisel 筛选参数回读、零面积拦截')
}catch(e){console.error(e.message,e.stack?.split('\n').slice(1,6).map(t=>t.slice(-135)));process.exitCode=1}
