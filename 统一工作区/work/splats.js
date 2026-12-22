import * as T from '@film/vendor/three.module.js'
import {SparkRenderer,SplatMesh,SpzReader} from '@film/vendor/spark/spark.module.js'
import {toBytes} from './resources.js'
export class Splats {
 constructor(stage){this.stage=stage;this.scene=new T.Scene();this.pending=new Map()}
 async use(asset){
   if(!asset?.spz)throw Error('当前版本没有可读取的高斯数据')
   if(!this.stage.gl)throw Error('当前浏览器不支持 WebGL2 高斯预览')
   if(!this.renderer){this.renderer=new SparkRenderer({renderer:this.stage.gl,onDirty:()=>this.stage.refresh()});this.scene.add(this.renderer)}
   if(!this.pending.has(asset.id)){
     const mesh=new SplatMesh({fileBytes:toBytes(asset.spz),fileName:'scene.'+(asset.ext||'spz'),lod:false,raycastable:false})
     this.pending.set(asset.id,Promise.resolve(mesh.initialized).then(()=>{
       if(!(mesh.numSplats>0))throw Error('没有解码到高斯点')
       return mesh
     }).catch(e=>{this.pending.delete(asset.id);throw e}))
   }
   return this.pending.get(asset.id)
 }
 async select(a){
   this.request=a.id
   let m=await this.use(a)
   if(this.request!==a.id)return
   if(this.mesh)this.mesh.removeFromParent()
   this.mesh=m;this.current=a.id;this.scene.add(m)
   this.stage.refresh()
 }
 release(id){
   this.pending.get(id)?.then(m=>{m.removeFromParent();m.dispose()})
   this.pending.delete(id)
   if(id===this.current)this.current=null
 }
 async ply(asset){
   // Use unquantized source coordinates rather than the rendering cache's half floats.
   const spz=new SpzReader({fileBytes:toBytes(asset.spz)})
   await spz.parseHeader()
   const n=spz.numSplats,rest=(spz.shDegree+1)**2-1
   if(!n||spz.shDegree>3)throw Error('不支持的 SPZ 数据')
   const names=['x','y','z','nx','ny','nz','f_dc_0','f_dc_1','f_dc_2',
     ...Array.from({length:rest*3},(_,k)=>'f_rest_'+k),'opacity','scale_0','scale_1','scale_2','rot_0','rot_1','rot_2','rot_3']
   const header=['ply','format binary_little_endian 1.0','comment Film Scene Gaussian','element vertex '+n,...names.map(k=>'property float '+k),'end_header',''].join('\n')
   const stride=names.length,off=9+3*rest,buf=new Float32Array(n*stride)
   const sh=v=>(v-.5)/.28209479177387814,log=v=>Math.log(Math.max(v,1e-10))
   await spz.parseSplats(
    (i,x,y,z)=>{const n=i*stride;buf[n]=x;buf[n+1]=y;buf[n+2]=z},
    (i,a)=>{buf[i*stride+off]=log(a)-log(1-a)},
    (i,r,g,b)=>{const k=i*stride+6;buf[k]=sh(r);buf[k+1]=sh(g);buf[k+2]=sh(b)},
    (i,x,y,z)=>{const k=i*stride+off+1;buf[k]=log(x);buf[k+1]=log(y);buf[k+2]=log(z)},
    (i,x,y,z,w)=>{const k=i*stride+off+4,d=Math.hypot(x,y,z,w)||1;buf[k]=w/d;buf[k+1]=x/d;buf[k+2]=y/d;buf[k+3]=z/d},
    (i,s1,s2,s3)=>{
      let offset=0
      for(const part of [s1,s2,s3]){
        if(!part)break
        for(let j=0;j<part.length;j++)buf[i*stride+9+offset+Math.floor(j/3)+j%3*rest]=part[j]
        offset+=part.length/3
      }
    })
   return new Blob([header,buf],{type:'application/octet-stream'})
 }
}
