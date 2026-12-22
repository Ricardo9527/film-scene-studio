// A canvas always exposes RGBA. Encode the mask explicitly as PNG type 0
// so alpha and the browser colour profile cannot become extra channels.
import {zlibSync} from '@film/vendor/libs/fflate.module.js'
const crcTable=Uint32Array.from({length:256},(_,v)=>{
 for(let i=0;i<8;i++)v=(v>>>1)^((v&1)?0xedb88320:0)
 return v
})
export function maskPNG(mask,w,h,mode='edit'){
 if(!Number.isSafeInteger(w)||!Number.isSafeInteger(h)||w<1||h<1||mask?.length!==w*h||
   !['edit','keep','depth','anchor'].includes(mode))throw Error('遮罩尺寸与目标画幅不匹配。')
 const rows=new Uint8Array((w+1)*h)
 for(let y=0;y<h;y++)for(let x=0;x<w;x++){
   const v=mask[y*w+x]
   rows[y*(w+1)+1+x]=mode==='anchor'||(mode==='keep'?!v:mode==='depth'?v>0:v>=128)?255:0
 }
 return png(w,h,rows,0)
}
// Match the verified Chisel input pair: opaque RGB and single-plane L.
export function rgbPNG(canvas){
 const {width:w,height:h}=canvas
 const rgba=canvas.getContext('2d').getImageData(0,0,w,h).data
 const rows=new Uint8Array((3*w+1)*h)
 for(let y=0,i=0;y<h;y++){
   let dest=y*(3*w+1)+1
   for(let x=0;x<w;x++,i+=4){
     rows[dest++]=rgba[i];rows[dest++]=rgba[i+1];rows[dest++]=rgba[i+2]
   }
 }
 return png(w,h,rows,2)
}
function png(w,h,rows,type){
 const data=zlibSync(rows),out=new Uint8Array(57+data.length),view=new DataView(out.buffer)
 out.set([137,80,78,71,13,10,26,10])
 let p=8
 function chunk(name,bytes){
   view.setUint32(p,bytes.length);p+=4
   const start=p
   for(const c of name)out[p++]=c.charCodeAt(0)
   out.set(bytes,p);p+=bytes.length
   let crc=0xffffffff
   for(let i=start;i<p;i++)crc=(crc>>>8)^crcTable[(crc^out[i])&255]
   view.setUint32(p,~crc);p+=4
 }
 const hdr=new Uint8Array(13),hv=new DataView(hdr.buffer)
 hv.setUint32(0,w);hv.setUint32(4,h);hdr[8]=8;hdr[9]=type
 chunk('IHDR',hdr);chunk('IDAT',data);chunk('IEND',new Uint8Array())
 return out
}
