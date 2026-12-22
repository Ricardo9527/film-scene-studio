import * as T from '@film/vendor/three.module.js'
import {C as setCutout,b as cutoutUniforms,w as opaqueGeometry,
 _ as maskVertex,g as maskUV,h as maskFragment,m as maskDiscard} from '@film/vendor/atlas-chisel/shaders-9Sr_lcgJ.js'
import {createChiselMaterials} from '@film/chisel-materials.js'
import {createChiselOutlines} from '@film/chisel-outlines.js'
import {createChiselGrid} from '@film/chisel-grid.js'
import {i as presets,c as presetFor} from '@film/vendor/atlas-chisel/geometry-presets-DeCjX-jF.js'

export function geometryPreset(style='xray',ink='light'){
 const {look,layers}=presets[presetFor(style,ink)]
 return {style,ink,brightness:look.brightness,etching:look.etching,rimContrast:look.rimContrast,...look.lines,...layers,
   depthFade:.2,outerWidth:2.5,innerWidth:1,hiddenWidth:.5,back:false,
   lineExtend:{on:true,outlineOnly:true,distance:2,byLength:.53,minLength:96,fade:1}}
}
export const viewOptions=()=>({
 blueprint:{colors:true,grid:.32,contour:.2,visible:1,hidden:.35},
 geometry:geometryPreset(),cloud:{points:1,cap:false,cull:true,confidence:.1,edges:.55,hidden:.05},
 splat:{edges:0,hidden:.05},camSize:1,gizmoScale:1,projection:'normal',warp:.4,isoHeight:18,collision:true,showCams:true,overlay:false
})
export const depthCode=`
vec4 zColor(float z){
 uint v=floatBitsToUint(z);
 return vec4(uvec4(v,v>>8u,v>>16u,v>>24u)&uvec4(255u))/255.;
}`
const zMat=new T.ShaderMaterial({side:T.DoubleSide,vertexShader:`varying float z;void main(){vec4 eye=modelViewMatrix*vec4(position,1.);z=-eye.z;gl_Position=projectionMatrix*eye;}`,fragmentShader:`varying float z;${depthCode}void main(){gl_FragColor=zColor(z);}`})
const zInterior=zMat.clone()
zInterior.side=T.BackSide
// The orthographic near plane cuts the solids. For a closed volume its
// first remaining face is back-facing exactly where the cut crosses it.
const sectionMat=new T.ShaderMaterial({side:T.DoubleSide,
 vertexShader:'void main(){gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}',
 fragmentShader:`void main(){
   gl_FragColor=vec4(vec3(gl_FrontFacing?.78:.018),1.);
   #include <colorspace_fragment>
 }`})
const previewOperand=new T.MeshBasicMaterial({color:0xe9ac67,transparent:true,opacity:.16,side:T.DoubleSide,depthWrite:false})
// The original surface shader already supports cutouts. Use its exact
// discard test on auxiliary passes too, so depth and ID match the viewport.
function masked(source,mask,variants){
 if(!mask)return source
 if(!variants.has(source)){
   const m=source.clone()
   m.defines={...source.defines}
   m.uniforms={...source.uniforms,...cutoutUniforms()}
   setCutout(m,mask)
   if(!source.vertexShader?.includes('vCutoutUv')){
     const insert=(shader,head,body)=>head+shader.replace(/void main\s*\(\s*\)\s*\{/,match=>match+body)
     m.onBeforeCompile=shader=>{
       Object.assign(shader.uniforms,m.uniforms)
       shader.vertexShader=insert(shader.vertexShader,maskVertex,maskUV)
       shader.fragmentShader=insert(shader.fragmentShader,maskFragment,maskDiscard)
     }
   }
   variants.set(source,m)
 }
 return variants.get(source)
}
export class SolidScene{
 constructor(update){
   this.face=createChiselMaterials()
   // A shared face cannot alternate between BackSide and DoubleSide within
   // the same render. The interior variant follows all the original uniforms
   // except the explicit normal flip in Chisel's surface shader.
   this.interior=this.face.plain.clone()
   this.interior.side=T.BackSide
   this.interior.uniforms={...this.face.plain.uniforms,uFlipSided:{value:true}}
   this.innerEtches=new Map()
   this.edges=createChiselOutlines(update)
   this.grid=createChiselGrid()
   this.scene=new T.Scene();this.scene.add(this.grid.mesh)
   this.floor=new T.Mesh(new T.PlaneGeometry(5000,5000),zMat);this.floor.rotation.x=-Math.PI/2
   this.parts=new Map()
   this.scene.add(this.floor)
   this.signature=''
   this.scene.matrixWorldAutoUpdate=true
 }
 refresh(group,s,sel,alphaCutouts=true){
   const items=this.parts,alive=new Set()
   if(group) {
    group.updateWorldMatrix(true,true)
    group.traverse(m=>{
     if(!m.isMesh||!m.geometry?.attributes?.position||m.userData?.helper)return
     if(!m.visible&&!(m.userData.operand&&sel&&m.userData.id===sel))return
     let on=!!sel&&m.userData.id===sel
     for(let parent=m.parent;parent;parent=parent.parent){
       if(!parent.visible)return
       if(sel&&parent.userData.id===sel)on=true
     }
     alive.add(m)
     const mask=alphaCutouts&&m.geometry.userData.alphaCutout||null
     let part=items.get(m)
     if(part&&(part.mesh.geometry!==m.geometry||part.mask!==mask)){this.drop(m);part=null}
     if(!part){
       const obj=new T.Group();obj.matrixAutoUpdate=false
       const inside=!!m.userData.seeInside,side=inside?T.BackSide:T.DoubleSide
       const variants=mask?new Map():null
       const face=masked(inside?this.interior:this.face.plain,mask,variants)
       const mesh=new T.Mesh(m.geometry,face)
       mesh.onBeforeRender=(r,s,c,g,m)=>{if(m===face)this.face.prepareSurface(r,s,c,g,m)}
       const etch=this.face.createEtching(m.geometry)
       if(inside)for(const stroke of etch.children){
         const source=stroke.material
         if(!this.innerEtches.has(source)){
           const other=source.clone();other.side=T.BackSide;other.uniforms=source.uniforms
           this.innerEtches.set(source,other)
         }
         stroke.material=this.innerEtches.get(source)
       }
       if(mask)for(const stroke of etch.children)stroke.material=masked(stroke.material,mask,variants)
       const outline=mask?opaqueGeometry(mesh):m.geometry
       const lines=outline.index?.count===0?{group:new T.Group(),setSelected(){},dispose(){}}:this.edges.forGeometry(outline)
       const highlight=new T.Mesh(m.geometry,new T.MeshBasicMaterial({color:0xf8bd62,side:inside?T.BackSide:T.FrontSide,transparent:true,depthWrite:false,polygonOffset:true,polygonOffsetFactor:-1,polygonOffsetUnits:-2}))
       if(mask){
         const source=highlight.material
         highlight.material=masked(source,mask,variants)
         source.dispose()
       }
       highlight.visible=false;highlight.renderOrder=5
       obj.add(mesh,etch,lines.group,highlight)
       const flat=new T.MeshBasicMaterial({color:0xc3c2bb,side})
       let hash=2166136261
       for(const ch of String(m.userData.id||m.name||m.id))hash=Math.imul(hash^ch.charCodeAt(0),16777619)
       const idMat=new T.MeshBasicMaterial({color:new T.Color().setHSL((hash>>>0)/4294967295,.8,.52),side})
       this.scene.add(obj)
       part={obj,mesh,etch,lines,idMat,flat,highlight,inside,mask,variants,operand:!!m.userData.operand};items.set(m,part)
     }
     part.obj.matrix.copy(m.matrixWorld);part.obj.matrixWorldNeedsUpdate=true
     part.selected=on;part.id=m.userData?.id
    })
   }
   for(let m of items.keys())if(!alive.has(m))this.drop(m)
 }
 drop(m){
   const p=this.parts.get(m)
   p.lines.dispose();p.obj.removeFromParent();p.idMat.dispose();p.flat.dispose()
   if(p.variants)for(const v of p.variants.values())v.dispose()
   else p.highlight.material.dispose()
   this.parts.delete(m)
 }
 draw(gl,camera,s,layer,opt,pass,w,h,ui=true,drag=null){
   const rotating=drag?.moved&&!drag.second&&(drag.mode==='orbit'||drag.mode==='look')
   const hideSelection=rotating&&(opt.orbitOutline==='off'||opt.orbitOutline==='auto'&&(drag.touch||drag.slow))
   const plan=layer==='plan',blend=layer==='cloud'||layer==='splat',overlay=blend&&pass==='rgb',outline=pass==='lines'||overlay
   const special=pass==='id'||pass==='depth'||pass==='white'
   const p=opt[layer]||{},threshold=overlay?p.edges:1
   const geo={...(pass==='xray'?geometryPreset('xray'):opt.geometry),groundSurface:s.ground,grid:opt.geometry.grid,contour:plan?opt.blueprint.contour:opt.geometry.contour}
   if(pass==='section')Object.assign(geo,{ink:'dark',visible:1,hidden:0,etching:0})
   if(outline)Object.assign(geo,{ink:'light',visible:threshold,hidden:pass==='lines'?0:threshold*p.hidden,etching:0})
   if(pass==='lines')geo.lineExtend={...geo.lineExtend,on:false}
   const opts={view:plan?'blueprint':'geometry',geometry:geo,blueprint:opt.blueprint}
   const signature=JSON.stringify([opts,pass,ui])
   if(signature!==this.signature){
     this.signature=signature;this.face.setAppearance(opts);this.edges.setAppearance(opts);this.grid.setAppearance(opts)
   }
   const side=geo.back?T.FrontSide:T.DoubleSide
   if(this.face.plain.side!==side){this.face.plain.side=side;this.face.plain.needsUpdate=true}
   this.interior.colorWrite=this.face.plain.colorWrite=!outline&&!plan
   this.interior.polygonOffsetUnits=this.face.plain.polygonOffsetUnits
   for(const [source,variant] of this.innerEtches)variant.visible=source.visible
   this.face.setViewport(h,1,camera)
   this.face.setSceneExtent([...this.parts.values()].filter(p=>!p.operand).map(p=>p.mesh),new T.Color(0x191818))
   this.edges.setViewport(gl)
   this.grid.setViewport(camera,h,1,100)
   this.grid.mesh.visible=!!(s.ground&&ui&&!outline&&!special)
   this.floor.visible=!!(s.ground&&special&&!blend)
   if(this.floor.visible)this.floor.material=pass==='depth'?zMat:pass==='id'?this.groundID??=new T.MeshBasicMaterial({color:0x264b78}):this.groundWhite??=new T.MeshBasicMaterial({color:0x92918f})
   for(const p of this.parts.values()){
    // The editable Boolean source is an overlay only. Never put a
    // preview into the generated depth, object ID, outline or white pass.
    p.obj.visible=!p.operand||!!(ui&&p.selected&&!special&&!outline)
    if(!p.obj.visible)continue
    // Three.js skips a group only when visible === false. An unset hover
    // id must never reach the outline group as undefined or null.
    const hover=ui&&opt.hoverID!=null&&opt.hoverID===p.id
    p.lines.setSelected(Boolean(ui&&(p.selected?!hideSelection:hover&&opt.hoverOutline)))
    const high=p.lines.group.children.at(-1)
    if(high?.children?.[1])high.children[1].visible=opt.through
    p.highlight.visible=!!(hover&&opt.hoverFill)
    p.highlight.material.opacity=Math.min(1,opt.fillAmount/2)
    p.etch.visible=!p.operand&&!special&&!plan&&!outline&&geo.etching!==0
    p.lines.group.visible=!special&&(ui||pass==='lines'||pass==='xray'||pass==='section')
    p.mesh.visible=!(p.operand&&plan)
    p.mesh.material=p.operand?previewOperand:
      pass==='depth'?(p.inside?zInterior:zMat):pass==='id'?p.idMat:pass==='white'?p.flat:pass==='section'?sectionMat:
      p.inside?this.interior:this.face.plain
    if(p.mask){
      p.mesh.material=masked(p.mesh.material,p.mask,p.variants)
      for(const [source,variant] of p.variants){
        variant.visible=source.visible;variant.colorWrite=source.colorWrite
        variant.polygonOffsetUnits=source.polygonOffsetUnits
        if(variant.side!==source.side){variant.side=source.side;variant.needsUpdate=true}
      }
    }
   }
   if(outline)gl.clearDepth()
   gl.render(this.scene,camera)
 }
}
