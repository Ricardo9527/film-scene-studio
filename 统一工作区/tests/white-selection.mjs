// Exercise the actual geometry, overlay and line-pass draw paths. Three.js
// skips a group only for visible === false, not for null or undefined.
import assert from 'node:assert/strict'
import {bundle} from './model-run.mjs'
const {T,SolidScene,viewOptions}=await bundle(`
 export * as T from '@film/vendor/three.module.js'
 export {SolidScene,viewOptions} from './white.js'
`)
globalThis.document={createElement:()=>({getContext:()=>({
 fillRect(){},getImageData:()=>({data:[84,125,106,255]})
})})}
globalThis.matchMedia=()=>({matches:true})
const root=new T.Group(),stack=new T.Group()
stack.userData.id='stack'
root.add(stack)
function box(parent,id){
 const mesh=new T.Mesh(new T.BoxGeometry(1,1,1))
 mesh.userData.id=id
 parent.add(mesh)
}
box(stack,'shelf')
box(stack,'books')
box(root,'door')
const camera=new T.PerspectiveCamera(50,16/9,.01,100)
camera.position.z=6
camera.updateMatrixWorld()
const solid=new SolidScene(()=>{})
const gl={getPixelRatio:()=>1,getDrawingBufferSize:v=>v.set(1280,720),clearDepth(){},render(){}}
const s={ground:true}
function check(label,config,edges=[],fills=[]){
 const {sel=null,layer='geo',ui=true,pass='rgb',...opt}=config
 solid.refresh(root,s,sel)
 solid.draw(gl,camera,s,layer,{...viewOptions(),through:true,hoverOutline:true,hoverFill:true,fillAmount:.12,...opt},pass,1280,720,ui)
 for(const part of solid.parts.values()){
   const high=part.lines.group.children.at(-1)
   assert.equal(high.visible,edges.includes(part.id),label+' / '+part.id+' outline')
   assert.equal(part.highlight.visible,fills.includes(part.id),label+' / '+part.id+' fill')
 }
 assert.equal(solid.parts.size,3)
}
check('camera only, pointer has never moved',{})
check('empty space',{hoverID:null})
check('hover',{hoverID:'door'},['door'],['door'])
check('leave viewport',{hoverID:null})
check('one selected',{sel:'shelf'},['shelf'])
check('parent selected',{sel:'stack',hoverID:null},['shelf','books'])
check('hover another',{sel:'shelf',hoverID:'door'},['shelf','door'],['door'])
check('disable hover outline',{sel:'shelf',hoverID:'door',hoverOutline:false},['shelf'],['door'])
check('clear and switch scenes',{sel:null,hoverID:null})
for(const layer of ['plan','cloud','splat'])check(layer,{layer,hoverID:null})
for(const pass of ['rgb','lines','depth','white','id'])check(pass,{pass,ui:false,sel:'stack',hoverID:'door'})
console.log('PASS geometry, hover, pointer leave, object and group selection, overlays and capture')
