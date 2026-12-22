import * as T from '@film/vendor/three.module.js'
import {GLTFLoader} from '@film/vendor/loaders/GLTFLoader.js'
import {drawings} from './modelDrawing.js'
import {FBXLoader} from '@film/vendor/loaders/FBXLoader.js'
import {mergeGeometries} from '@film/vendor/utils/BufferGeometryUtils.js'
import {importChiselGeometry} from '@film/chisel-import.js'
import {repairFbxIndentation} from '@film/video-path.js'
import {readChisel} from './modelArchive.js'
import {registerMesh,canon,attachMask} from './modelGeometry.js'
import {y as textureCutout} from '@film/vendor/atlas-chisel/shaders-9Sr_lcgJ.js'

const text=new TextDecoder(),encoder=new TextEncoder()
const finite=v=>Number.isFinite(v)
function objData(str){
 const p=[],i=[]
 for(let r of str.split(/\r?\n/)){
  const [kind,...fields]=r.split('#')[0].trim().split(/\s+/)
  if(kind==='v')p.push(...fields.slice(0,3).map(Number))
  if(kind==='f'){
    const a=fields.map(v=>{let j=Number(v.split('/')[0]);return j<0?p.length/3+j:j-1})
    if(a.some(j=>!Number.isInteger(j)||j<0||j>=p.length/3))throw Error('OBJ 引用了不存在的顶点')
    for(let k=2;k<a.length;k++)i.push(a[0],a[k-1],a[k])
  }
 }
 if(!p.length||!i.length||p.some(v=>!finite(v)))throw Error('OBJ 没有可用三角网格')
 const g=new T.BufferGeometry()
 g.setAttribute('position',new T.Float32BufferAttribute(p,3));g.setIndex(i);g.computeVertexNormals()
 return g
}
function meshFromScene(scene){
 scene.updateMatrixWorld(true)
 const parts=[]
 scene.traverseVisible(m=>{
  if(!m.isMesh||!m.geometry?.attributes?.position?.count)return
  if(m.isSkinnedMesh)m.skeleton.update()
  for(let j=0;j<(m.isInstancedMesh?m.count:1);j++){
   const pose=m.matrixWorld.clone()
   if(m.isInstancedMesh){const part=new T.Matrix4();m.getMatrixAt(j,part);pose.multiply(part)}
   const g=m.geometry.index?m.geometry.toNonIndexed():m.geometry.clone()
   for(const name in g.attributes)if(name!=='position')g.deleteAttribute(name)
   g.morphAttributes={}
   if(m.isSkinnedMesh){
    const p=new T.Vector3()
    for(let i=0;i<g.attributes.position.count;i++){
      m.getVertexPosition(m.geometry.index?.getX(i)??i,p)
      g.attributes.position.setXYZ(i,p.x,p.y,p.z)
    }
   }
   g.applyMatrix4(pose);g.computeVertexNormals();parts.push(g)
  }
 })
 if(!parts.length)throw Error('模型没有可用三角网格')
 const g=parts.length===1?parts[0]:mergeGeometries(parts)
 if(!g)throw Error('模型包含无法合并的顶点格式')
 if(parts.length>1)parts.forEach(o=>o.dispose())
 scene.traverse(m=>{m.geometry?.dispose();if(m.material)for(let v of [m.material].flat())v?.dispose()})
 return g
}
export async function readModelFile(file,anchor,register=registerMesh){
 const ext=file.name.split('.').at(-1).toLowerCase(),name=file.name.replace(/\.[^.]*$/,'')||'导入模型'
 const buf=await file.arrayBuffer()
 if(['svg','dxf'].includes(ext))return drawings(ext,text.decode(buf),anchor,name)
 if(ext==='chisel')return readChisel(buf,name,async f=>{
  const bytes=await f.arrayBuffer(),format=f.name.split('.').at(-1).toLowerCase()
  if(format==='obj')return objData(text.decode(bytes))
  if(!['glb','gltf','fbx'].includes(format))throw Error('归档中的模型格式暂不支持')
  return parseMesh(format,bytes,true)
 },register)
 const g=await parseMesh(ext,buf,false)
 g.computeBoundingBox()
 const c=g.boundingBox.getCenter(new T.Vector3())
 g.translate(-c.x,-g.boundingBox.min.y,-c.z)
 return [{...canon('import',name,anchor),asset:register(g),unitScale:1,fileName:file.name}]
}
// Keep the production GLB loader authoritative for positions and indices.
// For a self-contained, masked asset only, recover the first shared alpha
// map in that same traversal order, as Chisel's scene-camera importer does.
async function glbMask(buf,g,manager){
 const json=JSON.parse(text.decode(new Uint8Array(buf,20,new DataView(buf).getUint32(12,true))))
 if(!json.materials?.some(m=>['MASK','BLEND'].includes(m.alphaMode)&&m.pbrMetallicRoughness?.baseColorTexture))return
 if(json.images?.some(i=>i.uri&&!i.uri.startsWith('data:')))return
 const {scene}=await new GLTFLoader(manager).parseAsync(buf,'')
 const meshes=[],maps=new Set()
 try{
   scene.traverse(m=>{if(m.isMesh)meshes.push(m)})
   const masks=meshes.map(m=>textureCutout(m.material))
   const mask=masks.find(Boolean)
   if(!mask)return
   const {map,threshold}=mask,{width,height}=map.image
   const c=document.createElement('canvas');c.width=width;c.height=height
   const ctx=c.getContext('2d')
   ctx.drawImage(map.image,0,0)
   const rgba=ctx.getImageData(0,0,width,height).data,alpha=new Uint8Array(width*height)
   for(let i=0;i<alpha.length;i++)alpha[i]=rgba[i*4+3]
   if(map.matrixAutoUpdate)map.updateMatrix()
   const size=g.attributes.position.count,uv=new Float32Array(size*2),cutout=new Uint8Array(size)
   const v=new T.Vector2()
   let offset=0
   for(const [i,m] of meshes.entries()){
     const src=m.geometry.getAttribute(map.channel?'uv'+map.channel:'uv')
     const n=m.geometry.attributes.position.count
     for(let j=0;j<(m.isInstancedMesh?m.count:1);j++){
       if(src&&masks[i]?.map===map){
         for(let k=0;k<n;k++)v.fromBufferAttribute(src,k).applyMatrix3(map.matrix).toArray(uv,(offset+k)*2)
         cutout.fill(1,offset,offset+n)
       }
       offset+=n
     }
   }
   if(offset===size&&cutout.includes(1))attachMask(g,{width,height,alpha,uv,cutout,threshold,wrapS:map.wrapS,wrapT:map.wrapT})
 }finally{
   for(const m of meshes){
     m.geometry.dispose()
     for(const mat of [m.material].flat()){
       for(const value of Object.values(mat))if(value?.isTexture)maps.add(value)
       mat.dispose()
     }
   }
   for(const texture of maps){texture.dispose();texture.image?.close?.()}
 }
}
export async function parseMesh(ext,buf,archived){
 const manager=new T.LoadingManager()
 manager.setURLModifier(url=>{if(/^data:|^blob:/i.test(url))return url;throw Error('只导入内嵌数据的模型，未请求外部文件。')})
 let g
 if(ext==='obj')g=objData(text.decode(buf))
 else if(ext==='glb'){
   if(!archived){
    g=await importChiselGeometry(buf)
    if(globalThis.window?.filmStudio){
      try{await glbMask(buf,g,manager)}catch{console.warn('透明蒙版不可用，已保留白模几何体')}
    }
   }
   else{
    const dv=new DataView(buf),size=dv.getUint32(12,true)
    const json=JSON.parse(text.decode(new Uint8Array(buf,20,size)))
    if(json.buffers?.some(b=>b.uri)||json.images?.some(m=>m.uri&&!m.uri.startsWith('data:')))throw Error('归档需要自包含 GLB')
    g=meshFromScene((await new GLTFLoader(manager).parseAsync(buf,'')).scene)
   }
 }
 else if(ext==='gltf'){
   const f=JSON.parse(text.decode(buf))
   if(f.asset?.version!=='2.0'||!f.buffers?.length||f.buffers.some(b=>!/^data:/.test(b.uri)))throw Error('请选择自包含的 glTF 2.0 或 GLB')
   delete f.textures;delete f.images;delete f.materials;delete f.animations
   for(const m of f.meshes||[])for(const p of m.primitives||[])delete p.material
   g=meshFromScene((await new GLTFLoader(manager).parseAsync(JSON.stringify(f),'')).scene)
 }else if(ext==='fbx'){
   const pc=repairFbxIndentation(buf)
   g=meshFromScene(new FBXLoader(manager).parse(pc,''))
 }else throw Error('支持 GLB、内嵌 glTF、OBJ、FBX、SVG、DXF 和 Chisel 节点')
 return g
}
// Embedded GLB, including named hierarchy and repeated transforms. Positions stay in metres.
export function modelGLB(root){
 const json={asset:{version:'2.0',generator:'Film Scene · 本地布景'},scenes:[{nodes:[]}],scene:0,nodes:[],meshes:[],bufferViews:[],buffers:[{byteLength:0}],accessors:[]}
 const chunks=[],cache=new Map()
 const add=(typed,type,componentType,target,bounds)=>{
  const view=json.bufferViews.length,index=json.accessors.length,buf=json.buffers[0]
  json.bufferViews.push({buffer:0,byteOffset:buf.byteLength,byteLength:typed.byteLength,target})
  chunks.push(new Uint8Array(typed.buffer,typed.byteOffset,typed.byteLength));buf.byteLength+=typed.byteLength
  json.accessors.push({bufferView:view,componentType,count:typed.length/(type==='VEC3'?3:1),type,...bounds})
  return index
 }
 function mesh(g){
  if(cache.has(g))return cache.get(g)
  g.computeBoundingBox()
  const attr={POSITION:add(g.attributes.position.array,'VEC3',5126,34962,{min:g.boundingBox.min.toArray(),max:g.boundingBox.max.toArray()})}
  if(g.attributes.normal)attr.NORMAL=add(g.attributes.normal.array,'VEC3',5126,34962)
  const prim={attributes:attr}
  if(g.index)prim.indices=add(Uint32Array.from(g.index.array),'SCALAR',5125,34963)
  const key=json.meshes.length
  json.meshes.push({primitives:[prim]});cache.set(g,key);return key
 }
 function visit(o){
  if(!o.visible||o.userData?.helper)return null
  const children=o.children.map(visit).filter(k=>k!==null)
  if(!o.isMesh&&!children.length)return null
  if(o.matrixAutoUpdate)o.updateMatrix()
  const out={name:o.name||'组件',matrix:o.matrix.toArray()}
  if(o.isMesh)out.mesh=mesh(o.geometry)
  if(children.length)out.children=children
  const id=json.nodes.length;json.nodes.push(out);return id
 }
 root.children.forEach(o=>{const id=visit(o);if(id!=null)json.scenes[0].nodes.push(id)})
 if(!json.meshes.length)throw Error('没有可导出的可见白模')
 const meta=encoder.encode(JSON.stringify(json)),n=Math.ceil(meta.length/4)*4,m=json.buffers[0].byteLength
 const out=new Uint8Array(n+28+m),view=new DataView(out.buffer)
 for(const [i,v] of [[0,0x46546c67],[4,2],[8,out.length],[12,n],[16,0x4e4f534a],[n+20,m],[n+24,0x004e4942]])view.setUint32(i,v,true)
 out.fill(32,20,20+n);out.set(meta,20)
 let ptr=n+28;for(const chunk of chunks){out.set(chunk,ptr);ptr+=chunk.length}
 return out
}
