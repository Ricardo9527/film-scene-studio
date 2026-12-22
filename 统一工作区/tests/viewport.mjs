import assert from 'node:assert/strict'
import {bundle} from './model-run.mjs'
const {T,viewOptions,SolidScene,createViewbar,Stage}=await bundle(`
  export * as T from '@film/vendor/three.module.js'
  export {viewOptions,SolidScene} from './white.js'
  export {Stage} from './space.js'
  export {default as createViewbar} from './viewbar.js'
`)
globalThis.document={createElement:()=>({getContext:()=>({
 fillRect(){},getImageData:()=>({data:[84,125,106,255]})
})})}
globalThis.matchMedia=()=>({matches:true})
const S={id:'empty',ground:true,cams:[],geo:false},U={...viewOptions(),layer:'plan'}
const files=new Map()
const stage={gpu:true,gl:{}}
const api=stage.api={S,U,stage,asset:k=>files.get(k),assets:()=>[...files.values()],
 model:{hasMesh:()=>!!S.mesh},active:()=>S.cams.filter(c=>c.enabled&&files.get(c.asset)?.exr)}
const view=createViewbar(api)
assert.equal(view.available('plan'),true)
assert.equal(view.available('geo'),true)
assert.equal(view.available('cloud'),false)
assert.equal(view.available('splat'),false)
for(const saved of [undefined,'geo','cloud','plan','splat']){
 assert.equal(view.best3d(saved),'geo')
}
const camera=new T.PerspectiveCamera(50,16/9,.01,100)
camera.position.set(6,4,9)
camera.lookAt(0,1,0)
camera.updateMatrixWorld()
const solid=new SolidScene(()=>{})
const gl={getPixelRatio:()=>1,getDrawingBufferSize:v=>v.set(1280,720),clearDepth(){},render(){}}
solid.refresh(new T.Group(),S,null)
solid.draw(gl,camera,S,'geo',U,'rgb',1280,720,true)
assert.equal(solid.parts.size,0)
assert.equal(solid.grid.mesh.visible,true)
assert.ok(solid.grid.mesh.material.uniforms.uOpacity.value>0)
assert.equal(S.geo,false)
for(const pass of ['rgb','white','id','depth','lines']){
 assert.equal(Stage.prototype.capture.call(stage,{},{layer:'geo',pass}),null,pass)
}
console.log('PASS empty geometry view, perspective grid, no synthetic capture')
files.set('f',{kind:'photo',url:'rgb',pose:{}})
S.cams.push({asset:'f',enabled:true})
assert.equal(view.best3d('plan'),'geo')
files.get('f').exr='depth'
assert.equal(view.available('cloud'),true)
assert.equal(view.best3d('geo'),'cloud')
S.mesh=true
assert.equal(view.best3d('plan'),'cloud')
assert.equal(view.best3d('geo'),'geo')
S.cams[0].enabled=false
assert.equal(view.best3d('cloud'),'geo')
S.mesh=false
S.splat='version'
files.set('version',{id:S.splat,kind:'splat',scene:S.id,spz:'saved'})
assert.equal(view.best3d('plan'),'splat')
S.cams[0].enabled=true
assert.equal(view.best3d('splat'),'splat')
assert.equal(view.best3d('plan'),'cloud')
files.delete('version')
assert.equal(view.best3d('splat'),'cloud')
stage.gpu=false
assert.equal(view.available('geo'),false)
assert.equal(view.best3d('geo'),'cloud')
console.log('PASS camera-only, RGBD, mixed, hidden references and Splat scenes')
