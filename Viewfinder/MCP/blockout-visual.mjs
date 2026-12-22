import {randomBytes} from 'node:crypto';
import {mkdir, writeFile} from 'node:fs/promises';
import {resolve} from 'node:path';
import {decodePNG, encodePNG} from './blockout-png.mjs';
export {decodePNG, encodePNG};

function checkedRGB(png,width,height) {
  const image=decodePNG(png);
  if (image.width!==width||image.height!==height) throw Error('校准图与机位尺寸不一致。');
  return image.rgb;
}

function checkBox(box,width,height) {
  if (!Array.isArray(box)||box.length!==4||!box.every(Number.isSafeInteger)||
      box[0]<0||box[1]<0||box[2]<1||box[3]<1||box[0]+box[2]>width||box[1]+box[3]>height)
    throw Error('校准区域需要像素范围内的 [x,y,宽,高]。');
}

export function cropComparison({photo,model,width,height,box}) {
  checkBox(box,width,height);
  const [x,y,w,h]=box;
  const left=checkedRGB(photo,width,height), right=checkedRGB(model,width,height);
  const result=new Uint8Array(w*h*6);
  for (let row=0;row<h;row++) {
    const p=((y+row)*width+x)*3;
    result.set(left.subarray(p,p+w*3),row*w*6);
    result.set(right.subarray(p,p+w*3),row*w*6+w*3);
  }
  return encodePNG(w*2,h,result);
}

// Tiny 3×5 bitmap labels keep the contact sheet independent of system fonts.
// Each digit in a glyph encodes one three-bit row.
const glyphs={
  0:'75557',1:'26227',2:'71747',3:'71717',4:'55711',5:'74717',6:'74757',7:'71111',8:'75757',9:'75717',
  A:'25755',B:'65656',D:'65556',E:'74647',F:'74644',H:'55755',I:'72227',L:'44447',M:'57755',
  N:'57775',O:'25552',P:'65644',R:'65655',T:'72222',' ':'00000'
};

function contactSheet(width,height,images,regions) {
  // This is a chat preview only. All measurements, crops and the HTML use native pixels.
  const scale=Math.min(768/width,640/height);
  const w=Math.max(1,Math.round(width*scale)),h=Math.max(1,Math.round(height*scale));
  const gap=8,small=Math.max(1,Math.floor((w-gap)/2)),short=Math.max(1,Math.round(h/2));
  const W=Math.max(w*2+gap,small*4+gap*3)+2*gap,H=h+short+64;
  const rgb=new Uint8Array(W*H*3).fill(18),ink=[10,14,20],orange=[255,186,91];
  function rect(x,y,rw,rh,color) {
    for (let v=Math.max(0,y);v<Math.min(y+rh,H);v++)
      for (let u=Math.max(0,x);u<Math.min(x+rw,W);u++) rgb.set(color,(v*W+u)*3);
  }
  function label(text,x,y,color) {
    for (const char of text) {
      for (let j=0;j<5;j++) for (let k=0;k<3;k++)
        if (Number(glyphs[char][j])&(4>>k)) rect(x+k*2,y+2*j,2,2,color);
      x+=8;
    }
  }
  const titles=['PHOTO','MODEL','DEPTH','ID','REF NORMAL','MODEL NORMAL'];
  images.forEach((source,i)=>{
    const main=i<2,pw=main?w:small,ph=main?h:short;
    const ox=gap+(main?i:i-2)*(pw+gap),oy=main?26:h+56;
    if (pw>=titles[i].length*8) label(titles[i],ox,oy-17,[165,222,215]);
    for (let y=0;y<ph;y++) {
      const start=Math.floor((y+.5)*height/ph)*width;
      for (let x=0;x<pw;x++) {
        const p=3*(start+Math.floor((x+.5)*width/pw)),q=3*((oy+y)*W+ox+x);
        rgb[q]=source[p]; rgb[q+1]=source[p+1]; rgb[q+2]=source[p+2];
      }
    }
    if (!main) return;
    regions.forEach(({box:[x,y,bw,bh]},j)=>{
      const left=ox+Math.floor(x*w/width),top=oy+Math.floor(y*h/height);
      const rw=Math.ceil((x+bw)*w/width)+ox-left,rh=Math.ceil((y+bh)*h/height)+oy-top;
      for (const d of [1,0]) {
        const color=d?ink:orange;
        rect(left-d,top-d,rw+2*d,1,color); rect(left-d,top+rh-1+d,rw+2*d,1,color);
        rect(left-d,top-d,1,rh+2*d,color); rect(left+rw-1+d,top-d,1,rh+2*d,color);
      }
      const number=String(j+1),size=number.length*8+6;
      const tx=Math.min(left,ox+w-size),ty=Math.min(top,oy+h-16);
      rect(tx,ty,size,16,orange); label(number,tx+4,ty+3,ink);
    });
  });
  return encodePNG(W,H,rgb);
}

export async function writeVisual({directory,width,height,photo,model,idImage,depthRGB,
    normalRGB,referenceNormalRGB,regions=[],summary={},idMap={}}) {
  const left=checkedRGB(photo,width,height),right=checkedRGB(model,width,height);
  const ids=checkedRGB(idImage,width,height);
  for (const {box} of [...regions,...(summary.suspectTiles??[])]) checkBox(box,width,height);
  const data=[photo,model,...[depthRGB,ids,referenceNormalRGB,normalRGB].map(rgb=>encodePNG(width,height,rgb))];
  const sheet=contactSheet(width,height,[left,right,depthRGB,ids,referenceNormalRGB,normalRGB],regions);
  const html=reportPage({width,height,regions,summary,idMap,images:data.map(png=>png.toString('base64'))});
  const report=resolve(directory,'report.html'),overview=resolve(directory,'overview.png');
  await mkdir(directory,{recursive:true,mode:0o700});
  const options={mode:0o600,flag:'wx'};
  await writeFile(overview,sheet,options);
  await writeFile(report,html,options);
  return {report,overview};
}

function reportPage(data) {
  const nonce=randomBytes(18).toString('base64');
  const json=JSON.stringify(data).replaceAll('<','\\u003c');
  return `<!doctype html><html lang="zh-CN"><head>
<meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; img-src data:; style-src 'nonce-${nonce}'; script-src 'nonce-${nonce}'; base-uri 'none'; form-action 'none'">
<title>Film Scene · 白模校准</title>
<style nonce="${nonce}">
*{box-sizing:border-box}body{margin:auto;padding:24px 3vw;max-width:1800px;background:#0e1217;color:#eef5f8;font:15px/1.55 system-ui;overflow-wrap:anywhere;font-variant-numeric:tabular-nums}
h1,h2,p,figure,dl,dd{margin:0}h1{font-size:25px}h2{font-size:17px}small,p,dt,figcaption,summary{color:#b7c6d0;font-size:14px}
header,nav,.row,.controls{display:flex;gap:8px;align-items:center;flex-wrap:wrap}header,.row{justify-content:space-between}.controls{min-width:0;max-width:100%}.controls button{white-space:normal;overflow-wrap:anywhere}header{margin-bottom:18px}
button,select,input{background:#1b252e;color:#e3e9ef;border:1px solid #40505e;font:inherit;padding:6px 12px;border-radius:7px;cursor:pointer;max-width:100%}
button:hover,select:hover{border-color:#a0bccc}button[aria-pressed=true]{background:#adf0e5;color:#0a272b;border-color:transparent}
:focus-visible{outline:3px solid #adf0e5;outline-offset:3px}input{accent-color:#adf0e5}input[type=number]{width:7em;cursor:text}
section,aside{background:#171e25;border:1px solid #2b3741;border-radius:12px;padding:16px;min-width:0}
#stage{display:grid;gap:12px;grid-auto-flow:column;grid-auto-columns:minmax(0,1fr);margin:14px 0}
figure{display:flex;flex-direction:column;align-items:center;min-width:0}figcaption{margin-bottom:6px}
.frame{position:relative;max-width:100%;background:#000}canvas{display:block;width:100%;height:auto}
.mark{position:absolute;padding:0;border:1px solid #ffba5b;box-shadow:0 0 0 1px #121820;border-radius:0;background:transparent}
.mark:hover{background:#ffba5b22}.mark span{position:absolute;top:0;left:0;padding:1px 4px;color:#111;background:#ffba5b;font:bold 13px/1.3 system-ui}
#legend{gap:8px 18px;color:#cbd9e2;font-size:14px}i{display:inline-block;width:12px;height:12px;box-shadow:0 0 0 1px #ffffff44;margin-right:7px;border-radius:2px}
#split{width:100%;padding:0}#warning{color:#ffc17f}#info{margin:8px 0}#readout{color:#adf0e5;user-select:all}
aside{margin-top:14px}dl{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,180px),1fr));gap:12px}
dd{font-size:19px}details{margin-top:14px;border-top:1px solid #34424d;padding-top:10px}summary{cursor:pointer}
#objects{max-height:40vh;overflow:auto}#objects div{margin-top:6px}#regions{margin-top:12px}#regions:empty,[hidden]{display:none}
@media(max-width:700px){body{padding:12px}section,aside{padding:12px}#stage{grid-auto-flow:row}button,select{font-size:14px;padding:6px 9px}dl{grid-template-columns:1fr 1fr}}
</style></head><body>
<header><div><small>FILM SCENE　/　CHISEL　·　离线报告</small><h1>白模校准</h1></div>
<nav id="modes" aria-label="对照方式"></nav></header>
<main><section aria-label="同机位对照">
<div class="row"><div class="controls"><button id="reset">查看全图</button><select id="area" aria-label="查看区域"></select></div>
<label id="toggle"><input type="checkbox" id="marks" checked> 标出区域</label></div>
<div id="stage"></div>
<label id="wipe" hidden>拖动分界线，左侧原图，右侧白模<input type="range" id="split" min="0" max="100" value="50"></label>
<div id="pick" class="controls" hidden><label>X <input id="px" type="number"></label><label>Y <input id="py" type="number"></label>
<button id="query">查询像素</button><output id="readout"></output></div>
<div id="legend" class="controls"></div><div id="regions" class="controls"></div>
</section><aside aria-labelledby="title"><div class="row"><h2 id="title"></h2><p id="coords"></p></div>
<p id="warning" role="status"></p><p id="info"></p><dl id="stats"></dl>
<details id="nodes"><summary id="total"></summary><div id="objects"></div></details>
<details><summary>指标口径</summary>
<p>覆盖率、漏面、过近、过远均按原图有效深度像素计。深差为（白模深度 − 原图深度）÷ 原图深度，负值表示白模偏近。原图中位深度取全部有效原图像素，白模中位深度和相对误差取两侧都有深度的像素。</p>
<p>法线偏差指有效法线对中夹角大于 25° 的占比。P90 表示第 90 百分位数。长横线表示没有可用样本。未标注区的网格统计排除已标注像素。</p>
</details></aside></main><script nonce="${nonce}"> (${viewer.toString()})(JSON.parse(${JSON.stringify(json)}))</script></body></html>`;
}


// Serialized into the self-contained report. Keep all project values out of HTML.
async function viewer({width,height,images,regions,summary,idMap}) {
  const el=id=>document.getElementById(id);
  const make=(tag,text)=>{
    const node=document.createElement(tag);
    node.textContent=text;
    return node;
  };
  const modes=['并排','滑动叠加','深度差异','法线比对','物件 ID'];
  const layers=['原图','白模','深度差异','物件 ID','原图法线','白模法线'];
  const warning={
    no_reference:'原图深度无效',missing:'漏面',too_near:'白模偏近',too_far:'白模偏远',
    normal_mismatch:'法线偏差',no_normals:'无有效法线对',missing_expected_ids:'指定物件缺失或不可见',
    surface_mismatch:'白模表面类型与预期不符',surface_unknown:'白模表面类型未知',
    reference_surface_mismatch:'原图表面类型与预期不符',group_missing:'找不到组',group_ambiguous:'组名重复',
    group_occluded:'区域内未看到组内物件'
  };
  const surfaces={vertical:'竖直',horizontal:'水平',slope:'斜面',mixed:'混合',any:'不限'};
  const hex=id=>typeof id==='number'?'#'+id.toString(16).padStart(6,'0'):id;
  const name=id=>idMap[hex(id)]??hex(id);
  const percent=v=>v==null?'—':(100*v).toFixed(1)+'%';
  const decimal=(v,unit)=>v==null?'—':v.toFixed(2)+unit;
  const tiles=summary.suspectTiles??[];
  const areas=[{...summary,box:[0,0,width,height],label:'全图'},...regions,...tiles];
  const titles=areas.map((item,i)=>i<=regions.length?
    (i?i+' · '+item.label:'全图'):'未标注区 '+(i-regions.length)+' · '+item.box.slice(0,2).join(', '));
  const sources=images.map(base64=>{
    const img=new Image();
    img.src='data:image/png;base64,'+base64;
    return img;
  });
  try { await Promise.all(sources.map(img=>img.decode())); }
  catch { el('warning').textContent='图像解码失败，请重新导出。'; return; }
  let mode=0,selected=0;
  const swatch=color=>{
    const node=make('i','');
    node.style.backgroundColor=color;
    return node;
  };
  function stats(area) {
    const [x,y,w,h]=area.box;
    el('title').textContent=titles[selected];
    el('coords').textContent='左上角 ('+x+', '+y+')　'+w+' × '+h+' px';
    const reasons=(area.reasons??[]).map(reason=>warning[reason]??reason);
    const missing=area.missingNodeIDs??area.missingExpectedIDs?.map(name);
    if (missing?.length) reasons.push(missing.join('、'));
    el('warning').textContent=reasons.join(' · ');
    const notes=[];
    if (selected>regions.length) notes.push('仅统计框内未标注的像素');
    if (area.group) notes.push('组 '+area.group);
    if (area.groupPixels!=null) notes.push('组内可见 '+area.groupPixels+' px');
    if (area.surface&&area.surface!=='any') notes.push('预期表面 '+(surfaces[area.surface]??area.surface));
    if (area.expectedIDs?.length) notes.push('指定物件 '+area.expectedIDs.map(name).join('、'));
    for (const [key,label] of [['referencePixels','有效深度'],['matchedPixels','共同有效'],['normalPixels','法线对']])
      if (area[key]!=null) notes.push(label+' '+area[key]+' px');
    el('info').textContent=notes.join('　');
    const rows=[
      ['白模覆盖率',percent(area.coverage)],['漏面',percent(area.missingFraction)],
      ['过近',percent(area.nearFraction)],['过远',percent(area.farFraction)],['法线偏差',percent(area.normalMismatchFraction)]
    ];
    if (selected<=regions.length) rows.push(
      ['原图有效深度占比',percent(area.referenceFraction)],
      ['原图中位深度',decimal(area.referenceMedianZ,' m')],['白模中位深度',decimal(area.modelMedianZ,' m')],
      ['相对深差中位数',percent(area.medianRelativeError)],['绝对相对误差中位数',percent(area.medianAbsRelativeError)],
      ['绝对相对误差 P90',percent(area.p90AbsRelativeError)],['法线夹角中位数',decimal(area.medianNormalDegrees,'°')],
      ['法线夹角 P90',decimal(area.p90NormalDegrees,'°')],
      ['原图 / 白模表面',(surfaces[area.referenceSurface]??'—')+' / '+(surfaces[area.modelSurface]??'—')]
    );
    el('stats').replaceChildren(...rows.map(([title,value])=>{
      const item=document.createElement('div');
      item.append(make('dt',title),make('dd',value));return item;
    }));
    const objects=area.visibleObjects??[];
    el('nodes').hidden=!objects.length;
    el('total').textContent='可见物件 · '+objects.length;
    el('objects').replaceChildren(...objects.map(({id,pixels})=>{
      const item=make('div',hex(id)+'　'+name(id)+'　'+pixels+' px');
      item.prepend(swatch(hex(id)));return item;
    }));
  }

  function draw(canvas,layer) {
    const box=areas[selected].box;
    const ctx=canvas.getContext('2d');
    const paint=i=>ctx.drawImage(sources[i],...box,0,0,box[2],box[3]);
    ctx.clearRect(0,0,canvas.width,canvas.height);
    paint(layer);
    if (mode===1) {
      const x=Math.round(canvas.width*Number(el('split').value)/100);
      ctx.save(); ctx.beginPath(); ctx.rect(0,0,x,canvas.height); ctx.clip();
      ctx.clearRect(0,0,x,canvas.height); paint(0); ctx.restore();
      if (x>0&&x<canvas.width) {ctx.fillStyle='#adf0e5'; ctx.fillRect(x,0,2,canvas.height);}
    }
  }
  function readPixel() {
    const [x,y,w,h]=areas[selected].box;
    const u=el('px').valueAsNumber,v=el('py').valueAsNumber;
    if (!Number.isInteger(u)||!Number.isInteger(v)||u<x||v<y||u>=x+w||v>=y+h) {
      el('readout').textContent='请输入当前画面内的整数坐标。'; return;
    }
    const pixel=el('stage').querySelector('canvas[data-layer="3"]').getContext('2d').getImageData(u-x,v-y,1,1).data;
    const color=hex((pixel[0]<<16)|(pixel[1]<<8)|pixel[2]);
    el('readout').textContent=color+'　'+(idMap[color]??(color==='#000000'?'背景':'未映射'));
  }
  function panel(layer) {
    const [x,y,w,h]=areas[selected].box;
    const frame=make('div',''),canvas=make('canvas',''),figure=make('figure','');
    const title=mode===1?'原图 / 白模':layers[layer];
    frame.className='frame';
    frame.style.width=68*w/h+'vh';
    canvas.width=w; canvas.height=h;canvas.dataset.layer=layer;
    canvas.setAttribute('aria-label',title);
    draw(canvas,layer); frame.append(canvas);
    if (mode===4) {
      canvas.style.cursor='crosshair';
      canvas.onclick=event=>{
        const rect=canvas.getBoundingClientRect();
        el('px').value=x+Math.floor(w*(event.clientX-rect.left)/rect.width);
        el('py').value=y+Math.floor(h*(event.clientY-rect.top)/rect.height);
        readPixel();
      };
    } else if (!selected&&el('marks').checked) regions.forEach(({box:[u,v,bw,bh]},i)=>{
      const mark=make('button','');
      mark.className='mark';mark.title=titles[i+1];mark.setAttribute('aria-label','放大 '+mark.title);
      mark.append(make('span',i+1));
      mark.style.left=100*u/width+'%'; mark.style.top=100*v/height+'%';
      mark.style.width=100*bw/width+'%'; mark.style.height=100*bh/height+'%';
      mark.onclick=()=>{ select(i+1); el('reset').focus({preventScroll:true}); };
      frame.append(mark);
    });
    figure.append(make('figcaption',title),frame);
    return figure;
  }

  function render() {
    [...el('modes').children].forEach((node,i)=>node.setAttribute('aria-pressed',i===mode));
    el('toggle').hidden=!!selected||!regions.length||mode===4;
    el('wipe').hidden=mode!==1; el('pick').hidden=mode!==4;
    el('stage').replaceChildren(...[[0,1],[1],[0,2],[4,5],[1,3]][mode].map(panel));
    const legend=el('legend');
    legend.replaceChildren();
    if (mode===2) {
      for (const [color,text] of [['#ff00b4','漏面'],['#ff4830','过近 > 10%'],['#3094ff','过远 > 10%'],
        ['#58626e','深差 ≤ 10%'],['#181820','原图无效']]) {
        const item=make('span',text); item.prepend(swatch(color)); legend.append(item);
      }
    } else if (mode===3) legend.textContent='红、绿、蓝通道分别表示向右、向上、朝向镜头的法线分量。黑色表示无法估计。';
    else if (mode===4) {
      legend.textContent='点击任一画面查询同坐标的物件。坐标从原图左上角 (0, 0) 起算。';
      const [x,y,w,h]=areas[selected].box;
      for (const [id,min,size] of [['px',x,w],['py',y,h]]) {
        el(id).min=min;el(id).max=min+size-1;el(id).value=min+Math.floor(size/2);
      }
      readPixel();
    }
  }
  function select(index) {
    selected=index;
    el('area').selectedIndex=index;
    [...el('regions').children].forEach((node,i)=>node.setAttribute('aria-pressed',index===i+1));
    render(); stats(areas[index]);
  }
  modes.forEach((text,i)=>{
    const button=make('button',text); button.onclick=()=>{mode=i;render();};el('modes').append(button);
  });
  titles.forEach((text,i)=>{
    el('area').append(make('option',text));
    if (i&&i<=regions.length) {
      const button=make('button',text);button.onclick=()=>select(i);el('regions').append(button);
    }
  });
  el('area').onchange=()=>select(el('area').selectedIndex);
  el('reset').onclick=()=>select(0);
  el('marks').onchange=render;
  el('split').oninput=()=>draw(el('stage').querySelector('canvas'),1);
  el('query').onclick=readPixel;
  select(0);
}
