import {
  BoxGeometry, BufferAttribute, BufferGeometry, CapsuleGeometry, CatmullRomCurve3,
  CylinderGeometry, ExtrudeGeometry, Float32BufferAttribute, IcosahedronGeometry,
  Shape, SphereGeometry, TorusGeometry, TubeGeometry, Vector3
} from './vendor/three.module.js';
import {mergeGeometries} from './vendor/utils/BufferGeometryUtils.js';

const vector = p => new Vector3(p.x,p.y,p.z);
const point = (x,y) => [x,y];
const boxAt = (x,y,z,w,h,d) => new BoxGeometry(w,h,d).translate(x,y,z);
const wave = (x,z,seed) => Math.sin(x*5.31+z*3.3+seed) * Math.cos(z*6.1-x*4.13-seed);

function fit(geometry,size) {
  geometry.computeBoundingBox();
  const box = geometry.boundingBox;
  const center = box.getCenter(new Vector3());
  const extent = box.getSize(new Vector3());
  geometry.translate(-center.x,-box.min.y,-center.z);
  geometry.scale(size.x/extent.x,size.y/extent.y,size.z/extent.z);
  return geometry;
}

function merge(parts) {
  // The renderer shares materials across all surfaces and needs only positions
  // and normals. Three's merger handles index offsets for multi-part objects.
  const prepared = parts.map(source => {
    const geometry = source.index ? source.toNonIndexed() : source;
    if (geometry !== source) source.dispose();
    for (const attribute of Object.keys(geometry.attributes)) {
      if (attribute !== 'position' && attribute !== 'normal') geometry.deleteAttribute(attribute);
    }
    return geometry;
  });
  const output = mergeGeometries(prepared);
  for (const geometry of prepared) geometry.dispose();
  return output;
}

function extrude(profile,depth) {
  const shape = new Shape();
  profile.forEach(([x,y],i) => i ? shape.lineTo(x,y) : shape.moveTo(x,y));
  shape.closePath();
  return new ExtrudeGeometry(shape,{depth,bevelEnabled:false,steps:1});
}

function wall({size,points}) {
  const [start,end] = (points ?? [
    {x:-size.x/2,y:0,z:0}, {x:size.x/2,y:0,z:0}
  ]).map(vector);
  const dx = end.x-start.x, dz = end.z-start.z;
  const length = Math.hypot(dx,dz);
  const rise = end.y-start.y;
  const geometry = extrude([
    point(0,0),point(length,rise),point(length,rise+size.y),point(0,size.y)
  ],size.z);
  return geometry.translate(0,0,-size.z/2).rotateY(-Math.atan2(dz,dx)).translate(start.x,start.y,start.z);
}

function room({size:{x,y,z},parameters:{wallThickness,doorwayWidth,doorwayHeight} = {}}) {
  const thickness = Math.min(wallThickness ?? 0.18,x/6,z/6,y/4);
  const door = Math.min(doorwayWidth ?? 1.15,x-4*thickness);
  const doorHeight = Math.min(doorwayHeight ?? 2.08,y-thickness);
  const left = -x/2, right = x/2, floor = thickness;
  const front = extrude([
    point(left,0),point(-door/2,0),point(-door/2,doorHeight),point(door/2,doorHeight),
    point(door/2,0),point(right,0),point(right,y),point(left,y)
  ],thickness).translate(0,0,z/2-thickness);
  return merge([
    front,
    boxAt(0,y/2,-z/2+thickness/2,x,y,thickness),
    boxAt(-x/2+thickness/2,y/2,0,thickness,y,z-2*thickness),
    boxAt(x/2-thickness/2,y/2,0,thickness,y,z-2*thickness),
    boxAt(0,floor/2,0,x-2*thickness,floor,z-2*thickness)
  ]);
}

function roof({size:{x,y,z},parameters:{roofThickness} = {}}) {
  const thickness = Math.min(roofThickness ?? .18,y/2);
  const left = -x/2, right = x/2;
  return extrude([
    point(left,0),point(0,y-thickness),point(right,0),point(right,thickness),
    point(0,y),point(left,thickness)
  ],z).translate(0,0,-z/2);
}

function curve({size,points,parameters:{tubeRadius} = {}}) {
  const knots = (points ?? [
    {x:-size.x/2,y:0,z:0}, {x:0,y:size.y/2,z:-size.z/2}, {x:size.x/2,y:0,z:0}
  ]).map(vector);
  const path = new CatmullRomCurve3(knots);
  const radius = tubeRadius ?? .035;
  return new TubeGeometry(path,Math.max(16,(knots.length-1)*12),radius,8,false);
}

function terrain({size:{x,y,z},parameters:{terrainPreset,seed = 0,roughness = .42} = {}}) {
  const segments = 48;
  const stride = segments+1;
  const position = [];
  const index = [];
  const preset = terrainPreset ?? 'hill';
  function elevation(u,v) {
    const variation = wave(u,v,seed);
    let shape;
    switch (preset) {
      case 'dunes': shape = .38+.3*Math.sin(u*9+v*2+.48*Math.sin(v*6+seed)); break;
      case 'valley': shape = .18+.64*Math.abs(u+.32*Math.sin(v*4+seed)); break;
      case 'plateau': shape = Math.min(.83,1.85*(1-Math.max(Math.abs(u),Math.abs(v)))); break;
      default: shape = .14+.78*Math.exp(-3.4*((u-.12)**2+(v+.11)**2));
    }
    return y * Math.min(1,Math.max(.025,shape+roughness*.21*variation));
  }
  for (let row = 0;row <= segments;row++) {
    for (let col = 0;col <= segments;col++) {
      const u = 2*col/segments-1, v = 2*row/segments-1;
      position.push(x*u/2,elevation(u,v),z*v/2);
      if (row < segments && col < segments) {
        const a = row*stride+col, b = a+1, c = a+stride, d = c+1;
        index.push(a,c,b,b,c,d);
      }
    }
  }
  const terrainTopIndexCount = index.length;
  const outline = [
    ...Array.from({length:segments},(_,i) => i),
    ...Array.from({length:segments},(_,i) => i*stride+segments),
    ...Array.from({length:segments},(_,i) => segments*stride+segments-i),
    ...Array.from({length:segments},(_,i) => (segments-i)*stride)
  ];
  // Duplicate the rim so terrain normals follow the top, sides and floor.
  const top = position.length/3;
  for (const i of outline) position.push(...position.slice(3*i,3*i+3));
  const bottom = position.length/3;
  for (const i of outline) position.push(position[3*i],0,position[3*i+2]);
  const center = position.length/3;
  position.push(0,0,0);
  for (let i = 0;i < outline.length;i++) {
    const next = (i+1)%outline.length;
    index.push(top+i,top+next,bottom+i,top+next,bottom+next,bottom+i,center,bottom+i,bottom+next);
  }
  const geometry = new BufferGeometry();
  geometry.setAttribute('position',new Float32BufferAttribute(position,3));
  geometry.setIndex(new BufferAttribute(new Uint16Array(index),1));
  geometry.computeVertexNormals();
  geometry.userData.terrainTopIndexCount = terrainTopIndexCount;
  return geometry;
}

function tree({size:{x,y,z},parameters:{treePreset,seed = 0,trunkRadius} = {}}) {
  const width = Math.min(x,z);
  const radius = Math.min(trunkRadius ?? width*.061,width*.3);
  const preset = treePreset ?? 'oak';
  const parts = [new CylinderGeometry(radius*.57,radius,y*.75,10).translate(0,y*.375,0)];
  if (preset === 'spruce') {
    for (let tier = 0;tier < 4;tier++) {
      const widthRatio = .5-tier*.105;
      parts.push(new CylinderGeometry(.015,1,1,12)
        .scale(x*widthRatio,y*.38,z*widthRatio).translate(0,y*(.36+tier*.15),0));
    }
  } else {
    const birch = preset === 'birch';
    const crowns = birch ? 5 : 8;
    const crownWidth = birch ? .26 : .30;
    const crownHeight = birch ? .17 : .22;
    for (let i = 0;i < crowns;i++) {
      const theta = i*2.39996+seed;
      const offset = i ? (birch ? .19 : .24) : 0;
      const level = i ? (birch ? .58+.28*(i-1)/(crowns-2) : .65+.1*Math.sin(theta)) : .78;
      parts.push(new IcosahedronGeometry(1,2)
        .scale(x*crownWidth,y*crownHeight,z*crownWidth)
        .translate(x*offset*Math.cos(theta),y*level,z*offset*Math.sin(theta)));
    }
  }
  return fit(merge(parts),{x,y,z});
}

function cameraMarker({camera:{fov = 43} = {}}) {
  const lensLength = .19;
  const spread = lensLength*Math.tan(Math.min(140,fov)*Math.PI/360);
  const lens = new CylinderGeometry(Math.max(.065,spread),.045,lensLength,12)
    .rotateX(-Math.PI/2).translate(0,0,-.12);
  return merge([boxAt(0,0,0,.24,.16,.18),lens]);
}

export function parametricGeometry(block) {
  const {kind,size,parameters = {}} = block;
  switch (kind) {
    case 'capsule': {
      const radius = .5*Math.min(size.x,size.y,size.z);
      return fit(new CapsuleGeometry(radius,Math.max(0,size.y-2*radius),8,24),size);
    }
    case 'cylinder': return fit(new CylinderGeometry(1,1,1,32),size);
    case 'dome': return fit(merge([
      new SphereGeometry(1,32,16,0,Math.PI*2,0,Math.PI/2),
      new CylinderGeometry(1,1,.025,32).translate(0,-.0125,0)
    ]),size);
    case 'spheroid': return fit(new SphereGeometry(1,32,20),size);
    case 'torus': {
      const radius = Math.min(parameters.tubeRadius ?? .24,.48);
      return fit(new TorusGeometry(1-radius,radius,12,40).rotateX(-Math.PI/2),size);
    }
    case 'blob': {
      const geometry = new IcosahedronGeometry(1,5);
      const p = geometry.getAttribute('position');
      const seed = parameters.seed ?? 0, strength = parameters.roughness ?? .55;
      for (let i = 0;i < p.count;i++) {
        const x = p.getX(i), y = p.getY(i), z = p.getZ(i);
        const deform = 1+strength*(.28*wave(x,z,seed)+.14*Math.sin(5*y-3*x+seed));
        p.setXYZ(i,x*deform,y*deform,z*deform);
      }
      geometry.computeVertexNormals();
      return fit(geometry,size);
    }
    case 'curve': return curve(block);
    case 'wall': return wall(block);
    case 'room': return room(block);
    case 'roof': return roof(block);
    case 'terrain': return terrain(block);
    case 'tree': return tree(block);
    case 'camera': return cameraMarker(block);
    default: throw new Error('未知的白模物件类型：' + kind);
  }
}
