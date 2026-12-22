import {randomBytes} from 'node:crypto';
import {lstat, mkdtemp, readFile, rm, writeFile} from 'node:fs/promises';
import {endianness, tmpdir} from 'node:os';
import {isAbsolute, join} from 'node:path';
import {promisify} from 'node:util';
import {gunzip} from 'node:zlib';
import {solveAlignment, createUnprojector} from './alignment.mjs';

const decompress=promisify(gunzip);

async function asset(path,frameNumber,kind,signal) {
  try {
    if(typeof path!=='string' || !isAbsolute(path) || !(await lstat(path)).isFile()) throw Error();
    return await readFile(path,{signal});
  } catch {
    signal.throwIfAborted();
    // The storage path is private even when an asset has disappeared.
    throw Error(`无法读取照片 ${frameNumber} 的${kind}，请重新读取工程。`);
  }
}

async function photo({imagePath,imageData,frameNumber},signal) {
  const bytes=imageData?Buffer.from(imageData,'base64'):await asset(imagePath,frameNumber,'原图',signal);
  const mimeType=bytes.subarray(0,3).toString('hex')==='ffd8ff'?'image/jpeg':
    bytes.subarray(0,8).toString('hex')==='89504e470d0a1a0a'?'image/png':
    bytes.toString('latin1',0,4)==='RIFF' && bytes.toString('latin1',8,12)==='WEBP'?'image/webp':null;
  if(!mimeType) throw Error(`照片 ${frameNumber} 需要 JPEG、PNG 或 WebP 格式。`);
  return {type:'image',mimeType,data:bytes.toString('base64')};
}

async function sources({revision,frameNumbers},desktop,signal) {
  const result=await desktop('get_film_scene_alignment_sources',{revision,frameNumbers},signal);
  if(result.revision!==revision) throw Error('STALE_REVISION');
  const {frames}=result;
  if(!Array.isArray(frames) || frames.length!==frameNumbers.length ||
     frames.some((f,i)=>f.frameNumber!==frameNumbers[i] ||
       ![f.camera?.intrinsics?.width,f.camera?.intrinsics?.height].every(v=>Number.isSafeInteger(v)&&v>0)))
    throw Error('参考照片与相机数据不完整，请重新读取工程。');
  return frames;
}

export async function alignmentSources(args,desktop,signal) {
  const frames=await sources(args,desktop,signal);
  const images=await Promise.all(frames.map(f=>photo(f,signal)));
  const info={revision:args.revision,frames:frames.map(({frameNumber,name,camera},i)=>({
    frameNumber,name,camera,width:camera.intrinsics.width,height:camera.intrinsics.height,mimeType:images[i].mimeType
  }))};
  return {structuredContent:info,content:[{type:'text',text:JSON.stringify(info)},...images]};
}

async function withDepth({frameNumber,name,camera,depthPath,depthF32},signal) {
  let bytes=depthF32?Buffer.from(depthF32,'base64'):await asset(depthPath,frameNumber,'深度图',signal);
  const {width,height}=camera.intrinsics;
  if(!depthF32&&!depthPath.endsWith('.f32')) {
    try { bytes=await decompress(bytes,{maxOutputLength:width*height*4}); }
    catch { throw Error(`照片 ${frameNumber} 的压缩深度图无效。`); }
  }
  if(bytes.length!==width*height*4) throw Error(`照片 ${frameNumber} 的深度图与原图尺寸不一致。`);
  if(endianness()==='BE') bytes.swap32();
  if(bytes.byteOffset%4) bytes=Uint8Array.from(bytes);
  return {frameNumber,name,camera,depth:new Float32Array(bytes.buffer,bytes.byteOffset,width*height)};
}

export async function previewAlignment(args,desktop,signal) {
  const {revision,moving,fixed,mode,groundBounds}=args;
  const frameNumbers=[...moving,...fixed];
  if(new Set(frameNumbers).size!==frameNumbers.length) throw Error('移动组与固定组不能包含同一张照片。');
  if(mode==='ground'&&!groundBounds) throw Error('ground 模式需要 groundBounds。');
  const frames=await sources({revision,frameNumbers},desktop,signal);
  const data=await Promise.all(frames.map(f=>withDepth(f,signal)));
  const solution=solveAlignment(data,args);
  const images=await Promise.all(frames.map(f=>photo(f,signal)));
  const html=report(data,images,args,solution);
  const directory=await mkdtemp(join(tmpdir(),'film-scene-alignment-'));
  try {
    const reportPath=join(directory,'alignment.html');
    await writeFile(reportPath,html,{mode:0o600,signal});
    // Stage only after a reviewable report exists. Recheck the original revision in the app.
    const staged=await desktop('stage_film_scene_alignment',{revision,poses:solution.poses},signal);
    if(staged.revision!==revision || !staged.previewID) throw Error('预览已失效，请重新读取工程。');
    return {revision,previewID:staged.previewID,reportPath,...solution};
  } catch(error) {
    await rm(directory,{recursive:true,force:true});
    throw error;
  }
}

// The report is a self-contained snapshot. Only the illustration samples depth.
// Keep the same pixel grid and world scale on both sides of the comparison.
function cloud(camera,depth) {
  const {width,height,cx,cy}=camera.intrinsics;
  const point=createUnprojector(camera);
  const step=Math.max(1,Math.round(Math.max(width,height)/256));
  const xyz=new Float32Array(Math.ceil(width/step)*Math.ceil(height/step)*3);
  let i=0;
  for(let y=0;y<height;y+=step) for(let x=0;x<width;x+=step) {
    const d=depth[y*width+x];
    if(d>0 && Number.isFinite(d)) {
      xyz.set(point(x,y,d),i);
      i+=3;
    }
  }
  const bytes=Buffer.from(xyz.buffer,0,i*4);
  if(endianness()==='BE') bytes.swap32();
  return {position:camera.extrinsics.position,forward:point(cx-.5,cy-.5,1),xyz:bytes.toString('base64')};
}

function report(data,images,{landmarks},solution) {
  const frames=data.map(({frameNumber,name,camera,depth},i)=>{
    const pose=solution.poses.find(p=>p.frameNumber===frameNumber);
    const {width,height}=camera.intrinsics;
    const image='data:'+images[i].mimeType+';base64,'+images[i].data;
    const before=cloud(camera,depth);
    const after=pose && cloud({...camera,extrinsics:{...camera.extrinsics,...pose}},depth);
    return {frameNumber,name,width,height,image,before,after};
  });
  // Never interpolate a label, file name or solver warning into markup.
  const json=JSON.stringify({frames,landmarks,...solution}).replaceAll('<','\\u003c');
  const nonce=randomBytes(18).toString('base64');
  return `<!doctype html><html lang="zh-CN"><head>
<meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; img-src data:; style-src 'nonce-${nonce}'; script-src 'nonce-${nonce}'; base-uri 'none'; form-action 'none'">
<title>Film Scene · 多图配准预览</title>
<style nonce="${nonce}">
*{box-sizing:border-box}body{margin:auto;padding:24px 3vw;max-width:1600px;background:#0e1217;color:#eef5f8;font:15px/1.55 system-ui;overflow-wrap:anywhere}
h1,h2,p{margin:0}h1{font-size:25px}h2{font-size:17px}small,p{color:#adbbc7;font-size:13px}
header,nav,.row{display:flex;gap:8px;align-items:center;flex-wrap:wrap}header,.row{justify-content:space-between;margin-bottom:14px}
button,select{background:#1b252e;color:#e3e9ef;border:1px solid #344652;font:inherit;padding:5px 12px;border-radius:7px;cursor:pointer;max-width:100%}
button:hover,select:hover{border-color:#90a9b7}button[aria-pressed=true]{background:#adf0e5;color:#0a272b;border-color:transparent}
main{display:grid;grid-template-columns:1fr 1.12fr;gap:16px;align-items:start}
section,details{background:#171e25;border:1px solid #2b3741;border-radius:12px;padding:16px;min-width:0}
canvas,svg{display:block;width:100%;background:#080e13;border-radius:7px}canvas{touch-action:none;cursor:grab}canvas:active{cursor:grabbing}
b{color:#68efda}strong,#warning{color:#ffbc75}p,details{margin-top:12px}#warning:empty,#ground:empty{display:none}#warning{margin:0 0 12px}
summary{cursor:pointer}table{font-size:14px;font-variant-numeric:tabular-nums;text-align:right;border-collapse:collapse;width:100%;margin-top:10px}
td,th{padding:7px 6px;border-bottom:1px solid #293740}td:first-child,th:first-child{text-align:left}th{font-weight:500;color:#aebbc5}
@media(max-width:930px){main{grid-template-columns:1fr}body{padding:16px}section,details{padding:12px}td,th{padding:6px 3px;font-size:12px}}
</style></head><body>
<header><div><small>FILM SCENE　/　VIEWFINDER　·　离线预览</small><h1 id="title"></h1></div>
<nav><button id="before">配准前</button><button id="after">配准后</button></nav></header>
<p id="warning"></p>
<main><section><div class="row"><h2>空间位置</h2><nav><button id="top">俯视</button><button id="side">侧视</button><button id="reset">复位</button></nav></div>
<canvas width="1100" height="900" aria-label="参考照片的深度点云"></canvas>
<p id="groups"></p><p>箭头表示机位朝向，白色表示两组采样点在当前视角重叠。拖动旋转，滚轮缩放，双击复位。</p></section>
<section><div class="row"><h2>照片与对应点</h2><select id="photos" aria-label="照片"></select><select id="kind" aria-label="对应点类型"><option value="holdout">验收点</option><option value="training">求解点</option><option value="all">全部</option></select></div>
<svg xmlns="http://www.w3.org/2000/svg" aria-label="对应点标注与投影"><image/><g id="marks"></g></svg>
<p id="legend"></p>
<table><thead><tr><th>像素偏差</th><th>观测数</th><th>中位数</th><th>最大值</th></tr></thead><tbody id="summary"></tbody></table>
<p>误差按移动组全部照片统计，数值依次为配准前 → 配准后。验收点未参与求解。破折号表示缺少有效数据。</p><p id="ground"></p></section></main>
<details><summary>逐点检查 · 像素偏差与三维距离</summary>
<table><thead><tr><th>对应点</th><th>照片</th><th>像素偏差</th><th>三维距离</th></tr></thead><tbody id="measurements"></tbody></table>
<p>三维距离和地面高差使用工程坐标单位。空间图由深度抽样绘制。切换前后仅改变此页显示。</p></details>
<script nonce="${nonce}">(${viewer.toString()})(${json})</script></body></html>`;
}

function viewer({frames,landmarks,mode,diagnostics,projections,warnings,ground}) {
  const el=id=>document.getElementById(id);
  const fmt=(value,n=1)=>Number.isFinite(value)?value.toFixed(n):'—';
  const pair=(d,key,n)=>fmt(d.before[key],n)+' → '+fmt(d.after[key],n);
  const row=(table,cells)=>{
    const tr=el(table).insertRow();
    for(const value of cells) tr.insertCell().textContent=value;
  };
  el('title').textContent='多图配准 · '+({group:'整组校正',individual:'分机位校正',ground:'地面联合校正'})[mode];
  el('warning').textContent=warnings.join('　');
  for(const moving of [true,false]){
    const label=document.createElement(moving?'b':'strong');
    label.textContent=(moving?'● 移动组 ':'　● 固定组 ')+frames.filter(f=>!!f.after===moving).map(f=>f.frameNumber).join('、');
    el('groups').append(label);
  }
  for(const f of frames) el('photos').add(new Option(f.frameNumber+' · '+f.name,f.frameNumber));
  for(const [label,d] of [['验收点',diagnostics.holdout],['求解点',diagnostics.training]]) {
    row('summary',[label,d.observations,pair(d,'medianPx'),pair(d,'maxPx')]);
  }
  if(ground) el('ground').textContent='地面独立比较区域 '+ground.comparedCells+' 格。高差中位数从分机位校正的 '+
    fmt(ground.beforeMedianHeightError,3)+' 变为 '+fmt(ground.afterMedianHeightError,3)+'。';
  for(const p of projections) {
    row('measurements',[(p.holdout?'验收 · ':'求解 · ')+p.label,p.frameNumber,pair(p,'pixelError'),pair(p,'distance3D',3)]);
  }
  let stage='after';
  if(!diagnostics.holdout.observations) el('kind').value='training';
  function overlay() {
    const f=frames[el('photos').selectedIndex], svg=document.querySelector('svg');
    svg.setAttribute('viewBox','0 0 '+f.width+' '+f.height);
    const image=svg.querySelector('image');
    image.setAttribute('width',f.width);
    image.setAttribute('height',f.height);
    image.setAttribute('href',f.image);
    const marks=el('marks');
    marks.replaceChildren();
    function shape(tag,attrs) {
      const node=document.createElementNS(svg.namespaceURI,tag);
      for(const [key,value] of Object.entries(attrs)) node.setAttribute(key,value);
      marks.append(node);
      return node;
    }
    const kind=el('kind').value, unit=f.width/1280;
    const labels=[];
    let count=0,worst=null;
    for(const l of landmarks) {
      if(kind!=='all' && !!l.holdout!==(kind==='holdout')) continue;
      const p=l.points.find(p=>p.frameNumber===f.frameNumber);
      if(!p) continue;
      count++;
      const x=p.x+.5,y=p.y+.5;
      const projection=projections.find(q=>q.frameNumber===f.frameNumber && q.label===l.label)?.[stage];
      if(projection?.pixelError!=null) {
        const u=projection.x+.5,v=projection.y+.5;
        if(!worst||worst.error<projection.pixelError) worst={label:l.label,error:projection.pixelError};
        shape('line',{x1:x,y1:y,x2:u,y2:v,stroke:'#ffbc75','stroke-width':3*unit});
        shape('circle',{cx:u,cy:v,r:6*unit,fill:'#ffbc75',stroke:'#18212a','stroke-width':2*unit});
      }
      shape('circle',{cx:x,cy:y,r:10*unit,fill:'none',stroke:'#68efda','stroke-width':4*unit});
      const text=shape('text',{
        fill:'#fff',stroke:'#10171b','paint-order':'stroke','stroke-width':5*unit,
        'font-size':24*unit});
      text.textContent=l.label;
      const width=text.getComputedTextLength();
      placement: for(const dy of [-13,31,-42,60]) {
        for(const dir of [1,-1]) {
          const left=x+dir*14*unit-(dir<0?width:0), bottom=y+dy*unit;
          const right=left+width,top=bottom-25*unit;
          if(left<0||right>f.width||top<0||bottom>f.height) continue;
          text.setAttribute('x',left);
          text.setAttribute('y',bottom);
          if(labels.some(r=>r.right>left&&r.left<right&&r.top<bottom&&r.bottom>top)) continue;
          labels.push({left,right,top,bottom});
          break placement;
        }
      }
    }
    el('legend').textContent=!count?'本照片没有这类标记。':!f.after?'○ 固定组标注位置 · '+count+' 个点':
      '○ 标注位置　● 固定组投影'+(worst?'　最大偏差 '+worst.label+' '+fmt(worst.error)+' px':'　无可用投影');
  }
  el('photos').onchange=el('kind').onchange=overlay;

  const canvas=document.querySelector('canvas'), ctx=canvas.getContext('2d');
  const {width:w,height:h}=canvas;
  // Fit both states to the camera positions and central scene. Keep far
  // depths available when zooming out without letting them shrink the subject.
  const lo=[Infinity,Infinity,Infinity], hi=lo.map(v=>-v);
  for(const frame of frames) for(const cloud of [frame.before,frame.after]) {
    if(!cloud) continue;
    const bytes=Uint8Array.from(atob(cloud.xyz),c=>c.charCodeAt(0));
    cloud.xyz=new Float32Array(bytes.buffer);
    for(let axis=0;axis<3;axis++) {
      const a=cloud.xyz.filter((_,i)=>i%3===axis).sort();
      const c=cloud.position[axis];
      lo[axis]=Math.min(lo[axis],c,a[Math.floor(.25*a.length)]??c);
      hi[axis]=Math.max(hi[axis],c,a[Math.floor(.75*a.length)]??c);
    }
  }
  const center=lo.map((v,i)=>(v+hi[i])/2);
  const span=Math.max(.001,...hi.map((v,i)=>v-lo[i]));
  let yaw=0,tilt=Math.PI/2,zoom=1;
  function plot() {
    const a=Math.cos(yaw),b=Math.sin(yaw),s=Math.sin(tilt),t=Math.cos(tilt);
    const scale=zoom*h*.81/span;
    const project=(x,y,z)=>{
      x-=center[0];y-=center[1];z-=center[2];
      return [w/2+scale*(a*x-b*z),h/2+scale*(s*(b*x+a*z)-t*y)];
    };
    ctx.fillStyle='#080e13';
    ctx.fillRect(0,0,w,h);
    const image=ctx.getImageData(0,0,w,h), pixels=image.data;
    const cameras=[];
    for(const f of frames) {
      const {position,forward,xyz}=f[stage]??f.before;
      cameras.push({id:f.frameNumber,origin:project(...position),direction:project(...forward),moving:!!f.after});
      for(let i=0;i<xyz.length;i+=3) {
        const [u,v]=project(xyz[i],xyz[i+1],xyz[i+2]), x=Math.round(u),y=Math.round(v);
        if(x<0||x>=w-1||y<0||y>=h-1) continue;
        const start=(y*w+x)*4;
        for(const k of [start,start+4,start+4*w,start+4*w+4]) {
          if(f.after) {
            pixels[k]=Math.max(pixels[k],63);pixels[k+1]=225;pixels[k+2]=207;
          } else {
            pixels[k]=239;pixels[k+1]=Math.max(pixels[k+1],165);pixels[k+2]=Math.max(pixels[k+2],76);
          }
        }
      }
    }
    ctx.putImageData(image,0,0);
    for(const {id,origin:[x,y],direction:[u,v],moving} of cameras) {
      ctx.fillStyle=moving?'#68efda':'#ffbc75';
      ctx.strokeStyle='#081015';
      ctx.lineWidth=5;
      ctx.save();
      ctx.translate(x,y);
      ctx.rotate(Math.atan2(v-y,u-x));
      ctx.beginPath();
      if(Math.hypot(v-y,u-x)<1e-6) ctx.arc(0,0,9,0,2*Math.PI);
      else {ctx.moveTo(35,0);ctx.lineTo(-10,14);ctx.lineTo(-3,0);ctx.lineTo(-10,-14);ctx.closePath()}
      ctx.stroke();ctx.fill();ctx.restore();
      ctx.font='bold 29px system-ui';
      ctx.strokeText(id,x+12,y-15);ctx.fillText(id,x+12,y-15);
    }
  }
  let last;
  canvas.onpointerdown=e=>{
    canvas.setPointerCapture(e.pointerId);
    last=[e.clientX,e.clientY];
  };
  canvas.onpointermove=e=>{
    if(!last) return;
    yaw+=(e.clientX-last[0])*.008;
    tilt=Math.max(-Math.PI/2,Math.min(Math.PI/2,tilt+(e.clientY-last[1])*.008));
    last=[e.clientX,e.clientY];
    plot();
  };
  canvas.onlostpointercapture=()=>{last=null};
  canvas.onwheel=e=>{
    e.preventDefault();
    zoom=Math.max(.01,Math.min(100,zoom*Math.exp(-e.deltaY*.0015)));
    plot();
  };
  el('top').onclick=()=>{yaw=0;tilt=Math.PI/2;plot()};
  el('side').onclick=()=>{yaw=Math.PI/2;tilt=0;plot()};
  el('reset').onclick=canvas.ondblclick=()=>{zoom=1;el('top').click()};
  function render(value) {
    stage=value;
    for(const id of ['before','after']) el(id).setAttribute('aria-pressed',String(id===stage));
    plot(); overlay();
  }
  el('before').onclick=()=>render('before');
  el('after').onclick=()=>render('after');
  render(stage);
}
