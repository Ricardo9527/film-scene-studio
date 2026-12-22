// Camera layers and ImageIO exports are ordinary, non-interlaced PNGs. Work
// directly on samples (especially the ID pass), without ICC/gamma conversion.
import * as zlib from 'node:zlib';

const signature=Buffer.from('89504e470d0a1a0a','hex');

// Node versions prior to 20.15 do not expose zlib.crc32.
const crc32=zlib.crc32 ?? (bytes=>{
  let crc=-1;
  for (const byte of bytes) {
    crc^=byte;
    for (let bit=0;bit<8;bit++) crc=(crc>>>1)^((crc&1)?0xedb88320:0);
  }
  return ~crc>>>0;
});

function chunk(type,data) {
  const bytes=Buffer.allocUnsafe(data.length+12);
  bytes.writeUInt32BE(data.length);
  bytes.write(type,4,4,'ascii');
  bytes.set(data,8);
  bytes.writeUInt32BE(crc32(bytes.subarray(4,-4)),bytes.length-4);
  return bytes;
}

function checkSize(width,height) {
  if (![width,height].every(n=>Number.isInteger(n)&&n>0&&n<=0x7fffffff) ||
      !Number.isSafeInteger(width*height*3)) throw Error('PNG 尺寸无效。');
}

export function encodePNG(width,height,rgb) {
  checkSize(width,height);
  if (!(rgb instanceof Uint8Array) || rgb.length!==width*height*3) throw Error('PNG RGB 长度与尺寸不符。');
  const header=Buffer.alloc(13);
  header.writeUInt32BE(width); header.writeUInt32BE(height,4);
  header[8]=8; header[9]=2;
  const row=width*3, raw=Buffer.allocUnsafe((row+1)*height);
  for (let y=0;y<height;y++) {
    const start=y*(row+1);
    raw[start]=0;
    raw.set(rgb.subarray(y*row,y*row+row),start+1);
  }
  return Buffer.concat([signature,chunk('IHDR',header),chunk('IDAT',zlib.deflateSync(raw)),chunk('IEND',Buffer.alloc(0))]);
}

function paeth(left,above,corner) {
  const a=Math.abs(above-corner),b=Math.abs(left-corner),c=Math.abs(left+above-2*corner);
  return a<=b&&a<=c?left:b<=c?above:corner;
}

function unfilter(raw,row,stride,height) {
  for (let y=0;y<height;y++) {
    const start=y*(row+1)+1,filter=raw[start-1];
    if (!filter) continue;
    if (filter>4) throw Error('PNG 行过滤无效。');
    for (let i=start;i<start+row;i++) {
      const left=i-start>=stride?raw[i-stride]:0;
      const above=y?raw[i-row-1]:0;
      const corner=y&&i-start>=stride?raw[i-row-1-stride]:0;
      raw[i]+=filter===1?left:filter===2?above:filter===3?(left+above)>>1:paeth(left,above,corner);
    }
  }
}

export function decodePNG(bytes) {
  if (!Buffer.isBuffer(bytes)||!bytes.subarray(0,8).equals(signature)) throw Error('需要 PNG 图片。');
  const compressed=[];
  let header,palette,transparent,end=false;
  for (let p=8;p+12<=bytes.length;) {
    const size=bytes.readUInt32BE(p), type=bytes.toString('latin1',p+4,p+8);
    if (p+12+size>bytes.length||size>0x7fffffff||(!header&&type!=='IHDR')) throw Error('PNG 数据块无效。');
    const data=bytes.subarray(p+8,p+8+size);
    if (crc32(bytes.subarray(p+4,p+8+size))!==bytes.readUInt32BE(p+8+size)) throw Error('PNG 校验失败。');
    p+=size+12;
    if (type==='IHDR') {
      if (header||size!==13) throw Error('PNG 文件头无效。');
      header=data;
    } else if (type==='PLTE') palette=data;
    else if (type==='tRNS') transparent=data;
    else if (type==='IDAT') compressed.push(data);
    else if (type==='IEND') { end=size===0&&p===bytes.length; break; }
    else if (/^[A-Z]/.test(type)) throw Error('PNG 包含不支持的数据块。');
  }
  if (!end||!compressed.length) throw Error('PNG 数据不完整。');
  const width=header.readUInt32BE(),height=header.readUInt32BE(4),bits=header[8],type=header[9];
  checkSize(width,height);
  const channels=[1,0,3,1,2,0,4][type];
  if (!channels||![1,2,4,8,16].includes(bits)||(channels>1&&bits<8)||(type===3&&bits===16)||
      header[10]||header[11]||header[12]) throw Error('需要非交错的标准 PNG 图片。');
  if (type===3&&(!palette?.length||palette.length%3||palette.length>768)) throw Error('PNG 调色板无效。');
  if (transparent&&(type===3?transparent.length>palette.length/3:transparent.length!==({0:2,2:6})[type]))
    throw Error('PNG 透明通道无效。');
  const stride=Math.ceil(channels*bits/8),row=Math.ceil(width*channels*bits/8),length=(row+1)*height;
  // Inflate only the exact scanline budget. Never allocate RGB from unverified IHDR dimensions.
  const raw=zlib.inflateSync(Buffer.concat(compressed),{maxOutputLength:length});
  if (raw.length!==length) throw Error('PNG 数据与尺寸不符。');
  unfilter(raw,row,stride,height);
  const rgb=new Uint8Array(width*height*3),max=(1<<bits)-1;
  let out=0;
  for (let y=0;y<height;y++) {
    const start=y*(row+1)+1;
    if (type===2&&bits===8&&!transparent) {
      rgb.set(raw.subarray(start,start+row),out); out+=row;
      continue;
    }
    for (let x=0;x<width;x++) {
      const p=start+Math.floor(x*channels*bits/8);
      let r,g,b,a=max;
      if (bits<8) r=(raw[p]>>(8-bits-x*bits%8))&max;
      else r=bits===8?raw[p]:raw.readUInt16BE(p);
      if (type===3) {
        if (r*3>=palette.length) throw Error('PNG 调色板索引越界。');
        const alpha=transparent?.[r]??255;
        for (let i=0;i<3;i++) rgb[out++]=Math.round(palette[r*3+i]*alpha/255);
        continue;
      }
      if (type===0||type===4) {
        g=b=r;
        if (transparent&&transparent.readUInt16BE()===r) a=0;
      } else {
        g=bits===8?raw[p+1]:raw.readUInt16BE(p+2);
        b=bits===8?raw[p+2]:raw.readUInt16BE(p+4);
        if (transparent&&transparent.readUInt16BE()===r&&transparent.readUInt16BE(2)===g&&transparent.readUInt16BE(4)===b) a=0;
      }
      if (type===4||type===6) a=bits===8?raw[p+stride-1]:raw.readUInt16BE(p+stride-2);
      // Black matte preserves zero as the ID background.
      if (a!==255||bits!==8) {
        const scale=a*255/(max*max);
        r=Math.round(r*scale); g=Math.round(g*scale); b=Math.round(b*scale);
      }
      rgb[out++]=r; rgb[out++]=g; rgb[out++]=b;
    }
  }
  return {width,height,rgb};
}
