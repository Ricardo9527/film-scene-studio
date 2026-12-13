import {evaluateCoverage} from './coverage.js';

function png(width,height,paint) {
  const canvas=document.createElement('canvas');
  canvas.width=width; canvas.height=height;
  const ctx=canvas.getContext('2d'), image=ctx.createImageData(width,height);
  paint(image.data);
  ctx.putImageData(image,0,0);
  return canvas.toDataURL('image/png');
}

export function depthSummary(data,k,maxSide=Infinity) {
  if (!data || data.length!==k.width*k.height) return {validFraction:null,depthPNG:null};
  let valid=0;
  // Sample across the entire depth grid for contrast; count valid pixels at full resolution.
  const samples=[], stride=Math.max(1,Math.floor(data.length/4096));
  for (let i=0;i<data.length;i++) {
    if (!(data[i]>0 && Number.isFinite(data[i]))) continue;
    valid++;
    if (i%stride===0) samples.push(data[i]);
  }
  if (!valid) return {validFraction:0,depthPNG:null};
  samples.sort((a,b)=>a-b);
  const near=samples[Math.floor(samples.length*.02)]??0,far=samples[Math.floor(samples.length*.98)]??near;
  const scale=Math.min(1,maxSide/Math.max(k.width,k.height));
  const width=Math.max(1,Math.round(k.width*scale)),height=Math.max(1,Math.round(k.height*scale));
  const depthPNG=png(width,height,bytes=>{
    for (let y=0;y<height;y++) {
      const top=Math.floor(y*k.height/height), bottom=Math.floor((y+1)*k.height/height);
      for (let x=0;x<width;x++) {
        const left=Math.floor(x*k.width/width), right=Math.floor((x+1)*k.width/width);
        let brightness=0;
        for (let row=top;row<bottom;row++) {
          for (let column=left;column<right;column++) {
            const z=data[row*k.width+column];
            if(z>0 && Number.isFinite(z)) brightness+=38+210*(1-Math.max(0,Math.min(1,(z-near)/(far-near||1))));
          }
        }
        const value=brightness/((right-left)*(bottom-top));
        const i=4*(y*width+x);
        bytes[i]=bytes[i+1]=bytes[i+2]=value;
        bytes[i+3]=255;
      }
    }
  });
  return {validFraction:valid/data.length,depthPNG};
}

export function frameCoverage(views,target) {
  const other=views.filter(view=>view.id!==target.id);
  const measuredSourceIndices=other.filter(v=>v.samples?.triangles.length).map(v=>v.id);
  const scene={views:other,measuredViews:measuredSourceIndices.length};
  const report=evaluateCoverage(scene,target,true);
  return {overlap:report.overlap,measuredSourceIndices,sources:(report.contributions??[]).map(c=>({
    index:c.id,overlap:c.overlap,maskPNG:png(64,64,bytes=>{
      for (let i=0;i<c.mask.length;i++) {
        const w=c.mask[i], offset=i*4;
        bytes[offset]=w?91:8; bytes[offset+1]=w?202:9; bytes[offset+2]=w?245:12;
        bytes[offset+3]=w?112*w:52;
      }
    })
  }))};
}
