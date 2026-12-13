import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {sequence,orbitKeys,importFBX,repairFbxIndentation} from '../Web/video-path.js';
const fixture=JSON.parse(fs.readFileSync(new URL('./video-samples.json',import.meta.url)));
for(const c of fixture.cases)test(c.name,()=>{
 const seq=sequence({keys:c.keys.map(pose=>({pose})),count:c.frameCount,fov:50,closed:c.closed},1280,720);
 const frames=seq.frames();
 assert.equal(frames.length,c.frameCount);
 for(const v of c.samples) {
  const p=frames[v.frame].extrinsics;
  assert.ok(Math.hypot(...p.position.map((x,i)=>x-v.position[i]))<1e-10);
  assert.ok(Math.abs(1-Math.abs(p.quaternion.reduce((a,x,i)=>a+x*v.quaternion[i],0)))<1e-10);
 }
});
test('Orbit',()=>{
 const path={root:{position:[0,1,3],quaternion:[0,0,0,1]},radius:3,tilt:30,count:120,fov:50};
 const keys=orbitKeys(path),seq=sequence(path,1280,720);
 assert.equal(seq.intervals,120);
 assert.ok(Math.abs(keys[30].position[0]-3)<1e-10);
 assert.ok(Math.abs(keys[0].quaternion[0]+Math.sin(Math.PI/12))<1e-10);
 seq.frames().forEach((f,i)=>assert.ok(Math.hypot(...f.extrinsics.position.map((x,j)=>x-keys[i].position[j]))<1e-9));
});
test('hidden keys and two-key loop stay open',()=>{
 const [a,b]=fixture.cases[0].keys;
 const seq=sequence({keys:[{pose:a},{pose:b,hidden:true},{pose:b}],count:5,fov:60,closed:true},960,720);
 assert.equal(seq.intervals,4);
 assert.equal(seq.keys.length,2);
 assert.equal(seq.frames()[4].extrinsics.coordinateSystem,'rub');
 assert.ok(Math.abs(seq.frames()[0].intrinsics.fy-360*Math.sqrt(3))<1e-8);
});
test('recorded paths preserve original poses and order',()=>{
 const keys=fixture.cases[1].keys;
 const seq=sequence({keys:keys.map(pose=>({pose})),count:keys.length,fov:45,recorded:true},960,720);
 assert.deepEqual(seq.frames().map(c=>c.extrinsics.position),keys.map(k=>k.position));
});

test('FBX only realigns standalone closing braces, preserving CRLF and trailing whitespace',()=>{
 const encode = text => new TextEncoder().encode(text).buffer;
 const original = 'Objects: {\r\n\tModel: 1 {\r\n\t\tLabel: "}"\r\n\t} \t\r\n}\r\n';
 const broken = original.replace('\t} ', '} ').replace('\n}\r', '\n\t\t}\r');
 assert.deepEqual(repairFbxIndentation(encode(broken)),encode(original));
 for (const text of [original,'','\t}\n','; {\n\t}\n','Objects: {\n\t} ; comment\n','Objects: {\n    }\n']) {
   const input=encode(text);
   assert.equal(repairFbxIndentation(input),input);
 }
 const binary=encode('Kaydara FBX Binary  \0\x1a\0\nObjects: {\n\t}\n');
 assert.equal(repairFbxIndentation(binary),binary);
});

test('ASCII FBX with too many and too few tabs reproduces every baked camera sample',async t=>{
 const clean=fs.readFileSync(new URL('./fixtures/camera-ascii.fbx',import.meta.url),'utf8');
 const broken=clean.replace('\n\t}\n\tModel:', '\n\t\t}\n\tModel:')
                   .replace('\n\t\t}\n\t\tKeyValueFloat:', '\n}\n\t\tKeyValueFloat:');
 assert.notEqual(clean,broken);
 assert.equal(new TextDecoder().decode(repairFbxIndentation(new TextEncoder().encode(broken).buffer)),clean);
 const previous=globalThis.window;
 globalThis.window={innerWidth:1280,innerHeight:720};
 t.after(()=>{ if(previous===undefined)delete globalThis.window; else globalThis.window=previous; });
 async function read(text) {
   const clip=JSON.parse(await importFBX(Buffer.from(text).toString('base64')));
   assert.equal(clip.duration,2);
   assert.equal(clip.fps,30);
   assert.equal(clip.count,60);
   return sequence({...clip,recorded:true,keys:[]},1280,720).frames();
 }
 const expected=await read(clean);
 assert.deepEqual(await read(broken),expected);
 assert.deepEqual(await read(broken.replaceAll('\n','\r\n')),expected);
 assert.deepEqual(expected[0].extrinsics.position,[1,3,-2]);
 assert.ok(Math.abs(expected.at(-1).extrinsics.position[0]-(1+4*59/60))<1e-6);
});

import {frustum,trajectory} from '../Web/video-helpers.js';
test('Viewfinder wire and hit geometry share all four projected corners',()=>{
 const k={width:960,height:720,fx:800,fy:800,cx:480,cy:360};
 const {wires,hull}=frustum(k,2);
 assert.equal(wires.length,16);
 assert.equal(hull.index.count,18);
 for(let i=0;i<4;i++){
   assert.equal(wires[i*4+1].z,-.8);
   assert.ok(Math.abs(Math.abs(wires[i*4+1].x)-.48)<1e-8);
   assert.ok(Math.abs(Math.abs(wires[i*4+1].y)-.36)<1e-8);
 }
 hull.dispose();
});
test('One closed orbit trajectory with 128 display segments and 119 output cameras',()=>{
 const p={count:119,fov:52.4,root:{position:[0,0,3],quaternion:[0,0,0,1]},radius:4.1,tilt:4};
 const seq=sequence(p,960,720), t=trajectory(p,seq,true);
 assert.equal(seq.keys.length,119);
 assert.equal(seq.frames().length,119);
 assert.equal(t.positions.length,128*6);
 assert.deepEqual(t.positions.slice(0,3),t.positions.slice(-3));
 assert.equal(t.colors[0]*4,t.colors.at(-3));
 const dim=trajectory(p,seq,false);
 assert.ok(dim.colors[3*127]<1e-9);
});

import {pathOrigin,pathMapping} from '../Web/video-path.js';
import {Vector3,Quaternion} from '../Web/vendor/three.module.js';
test('parent transforms all 119 poses and survives procedural orbit regeneration',()=>{
 const path={keys:[],root:{position:[1,2,5],quaternion:[0,0,0,1]},count:119,radius:4.1,fov:52.4,tilt:4};
 const origin=pathOrigin(path);
 assert.deepEqual(origin.position,[1,2,2]);
 const q=new Quaternion().setFromAxisAngle(new Vector3(1,0,0),Math.PI/6);
 const parent={position:[4,7,9],quaternion:q.toArray(),scale:[1.5,1.5,1.5]};
 for(const variant of [path,{...path,radius:6,count:120,tilt:-20}]){
   const before=sequence(variant,960,720).frames();
   const after=sequence({...variant,parent},960,720).frames();
   for(let i=0;i<before.length;i++){
     const b=before[i].extrinsics,a=after[i].extrinsics;
     const expected=new Vector3(...b.position).sub(new Vector3(...origin.position))
       .multiplyScalar(1.5).applyQuaternion(q).add(new Vector3(...parent.position));
     assert.ok(expected.distanceTo(new Vector3(...a.position))<1e-9);
     assert.ok(Math.abs(1-Math.abs(q.clone().multiply(new Quaternion(...b.quaternion)).dot(new Quaternion(...a.quaternion))))<1e-10);
   }
 }
});
test('manual and recorded paths: world capture roundtrip, anisotropic scaling and hidden keys',()=>{
 const keys=fixture.cases[1].keys.map(pose=>({pose}));
 const parent={position:[7,1,4],quaternion:[.5,.5,.5,.5],scale:[1,2,1]};
 const path={keys:[keys[0],{...keys[1],hidden:true},keys.at(-1)],root:keys[0].pose,count:12,fov:50,parent};
 const transform=pathMapping(path);
 const seq=sequence(path,960,720);
 assert.equal(seq.keys.length,2);
 assert.deepEqual(seq.keys[0].position,parent.position);
 const recorded=sequence({keys,recorded:true,count:keys.length,fov:50,parent},960,720);
 recorded.frames().forEach(({extrinsics},i)=>{
   const back=pathMapping({parent}).local(extrinsics);
   assert.ok(Math.hypot(...back.position.map((n,j)=>n-keys[i].pose.position[j]))<1e-9);
 });
 const restored=transform.world(transform.local(keys[1].pose));
 assert.ok(Math.hypot(...restored.position.map((n,j)=>n-keys[1].pose.position[j]))<1e-9);
 assert.ok(Math.abs(1-Math.abs(restored.quaternion.reduce((s,x,i)=>s+x*keys[1].pose.quaternion[i],0)))<1e-10);
});

test('a legacy orbit retains edited samples across radius, tilt and output frame count changes',()=>{
  const root={position:[0,0,0],quaternion:[0,0,0,1]};
  const path={root,radius:3,tilt:0,count:8,fov:50,closed:true};
  const keys=orbitKeys(path).map(pose=>({pose}));
  keys[0].pose.position[0]=1.5;
  keys[3].hidden=true;
  const original=sequence({...path,keys},1280,720);
  assert.equal(original.keys.length,7);
  assert.deepEqual(original.frames()[0].extrinsics.position,[1.5,0,0]);
  const adjusted=sequence({...path,keys,radius:6,tilt:12,count:120,orbitCalibration:{radius:3,tilt:0}},1280,720);
  assert.equal(adjusted.frames().length,120);
  assert.deepEqual(adjusted.frames()[0].extrinsics.position,[3,0,3]);
  assert.notDeepEqual(adjusted.frames()[0].extrinsics.quaternion,original.frames()[0].extrinsics.quaternion);
  assert.deepEqual(keys[0].pose.position,[1.5,0,0]);

  const sparse={...path,count:2};
  const outline=trajectory(sparse,sequence(sparse,1280,720),true);
  assert.equal(outline.positions.length,128*6);
  assert.deepEqual(outline.positions.slice(0,3),outline.positions.slice(-3));
});
