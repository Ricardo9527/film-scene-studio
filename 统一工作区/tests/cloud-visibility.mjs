import test from 'node:test'
import assert from 'node:assert/strict'
import {Matrix4,PerspectiveCamera,OrthographicCamera,Quaternion,Vector3,Euler} from '../../Viewfinder/Web/vendor/three.module.js'
import {buildCloudBounds,cloudDrawRange,cloudDrawRect} from '../work/cloudVisibility.js'

const identity=new Matrix4(),f=Math.fround
const K={width:40,height:25,fx:23,fy:24,cx:18.1,cy:13.7}
const full=new Float32Array(K.width*K.height).fill(4)
const perspective=()=>new PerspectiveCamera(55,16/9,.035,220)
const ortho=()=>new OrthographicCamera(-2,2,1,-1,.01,3000)

// Independent, point-by-point float32 reference for space.js. Include even
// sprites touching an edge and use uncapped sizes (the largest possible pass).
function transformed(m,x,y,z,row){
 return f(f(f(f(m[row]*x)+f(m[4+row]*y))+f(m[8+row]*z))+m[12+row])
}
function compare(raw,k,model,camera,scale,points,w,h){
 camera.updateMatrixWorld()
 const bounds=buildCloudBounds(raw,k)
 const {start,count}=cloudDrawRange(bounds,model,camera,scale,points,w,h)
 const rect=new Vector3(),draw=cloudDrawRect(bounds,model,camera,scale,points,w,h,{},rect)
 assert.ok(draw.start===0&&draw.count<=count&&draw.count>=0)
 assert.ok(rect.x>=0&&rect.y>=0&&rect.z>0&&rect.x+rect.z<=k.width)
 assert.equal(draw.count%rect.z,0)
 let previous=-1
 for(let vertex=0;vertex<draw.count;vertex++){
   const id=(rect.y+Math.floor(vertex/rect.z))*k.width+rect.x+vertex%rect.z
   assert.ok(id>previous&&id>=start&&id<start+count)
   previous=id
 }
 assert.ok(start>=0&&count>=0&&start+count<=raw.length)
 assert.equal(start%k.width,0)
 assert.equal(count%k.width,0)
 const eye=new Matrix4().multiplyMatrices(camera.matrixWorldInverse,model).elements.map(f)
 const proj=camera.projectionMatrix.elements.map(f)
 const fx=f(k.fx),fy=f(k.fy),cx=f(k.cx),cy=f(k.cy),focal=f(h*camera.projectionMatrix.elements[5]*.5)
 let visible=0
 for(let i=0;i<raw.length;i++){
   const depth=f(raw[i]*f(scale))
   if(!(depth>0))continue
   const x=f(f(f(i%k.width+.5-cx)/fx)*depth)
   const y=f(f(f(cy-Math.floor(i/k.width)-.5)/fy)*depth)
   const X=transformed(eye,x,y,-depth,0),Y=transformed(eye,x,y,-depth,1),Z=transformed(eye,x,y,-depth,2)
   if(-Z<=f(.05))continue
   const W=transformed(proj,X,Y,Z,3)
   if(Math.abs(transformed(proj,X,Y,Z,2))>W)continue
   const size=Math.max(1,f(f(f(f(points)*focal)*depth)/f(fy*(camera.isOrthographicCamera?1:-Z))))
   if(Math.abs(transformed(proj,X,Y,Z,0))>W*(1+(size+2)/w)||
      Math.abs(transformed(proj,X,Y,Z,1))>W*(1+(size+2)/h))continue
   visible++
   const u=i%k.width,v=Math.floor(i/k.width)
   assert.ok(u>=rect.x&&u<rect.x+rect.z&&v>=rect.y&&v<rect.y+draw.count/rect.z,
     `rectangle lost original sample ${u},${v}`)
   assert.ok(i>=start&&i<start+count,`visible source pixel ${i} outside [${start},${start+count})`)
 }
 return {visible,start,count}
}

test('raw optical-axis samples build one range and the original external-view surface mask',()=>{
 const raw=Float32Array.from(full,(_,i)=>i%17?1+(i%37)*.004:0)
 const expected=new Uint8Array(raw.length),actual=expected.slice().fill(1),w=K.width
 for(let i=w;i<raw.length-w;i++){
   const t=.009*raw[i]
   expected[i]=+(Math.min(Math.abs(raw[i-1]-raw[i]),Math.abs(raw[i+1]-raw[i]))<t&&
     Math.min(Math.abs(raw[i-w]-raw[i]),Math.abs(raw[i+w]-raw[i]))<t)
 }
 const bounds=buildCloudBounds(raw,K,actual)
 assert.deepEqual(actual,expected)
 assert.equal(bounds.far,Math.max(...raw))
 assert.equal(bounds.positive,raw.filter(z=>Number.isFinite(z)&&z>0).length)
 const irregular=raw.slice();irregular.set([NaN,Infinity,-Infinity,-1,0])
 assert.equal(buildCloudBounds(irregular,K).positive,irregular.filter(z=>Number.isFinite(z)&&z>0).length)
 assert.deepEqual(buildCloudBounds(raw,K),bounds)
 const out={start:999,count:17},camera=perspective()
 assert.equal(cloudDrawRange(bounds,identity,camera,1,1.45,3456,1716,out),out)
 const allHidden=buildCloudBounds(new Float32Array(raw.length),K)
 assert.deepEqual(cloudDrawRange(allHidden,identity,camera,1,1.45,3456,1716,out),{start:0,count:0})
})

test('narrow view trims row edges, preserves the interior and resets the same range after a camera change',()=>{
 const c=perspective(),bounds=buildCloudBounds(full,K),out={}
 c.fov=12;c.updateProjectionMatrix()
 const crop=compare(full,K,identity,c,1,1.45,3456,1716)
 assert.ok(crop.visible>0&&crop.start>0&&crop.count<full.length*.4)
 const behind=new Matrix4().makeRotationY(Math.PI)
 assert.equal(cloudDrawRange(bounds,behind,c,1,1.45,3456,1716,out).count,0)
 c.fov=100;c.updateProjectionMatrix()
 assert.deepEqual(cloudDrawRange(bounds,identity,c,1,1.45,3456,1716,out),{start:0,count:full.length})
 const holes=new Float32Array(full.length)
 holes[3*K.width+10]=4;holes[22*K.width+31]=4
 assert.deepEqual(cloudDrawRange(buildCloudBounds(holes,K),identity,c,1,1.45,3456,1716,out),
   {start:3*K.width,count:20*K.width})
})

test('placement preview changes depth before translation, orthographic and offset projections keep huge edge sprites',()=>{
 const k={width:1,height:1,fx:100,fy:100,cx:.5,cy:.5},raw=Float32Array.of(1)
 for(const camera of [perspective(),ortho()]){
   const moved=new Matrix4().makeTranslation(0,0,1.5)
   assert.equal(compare(raw,k,moved,camera,1,1,1920,1080).count,0)
   assert.equal(compare(raw,k,moved,camera,2,1,1920,1080).visible,1)
   const side=new Matrix4().makeTranslation(3,0,0)
   assert.equal(compare(raw,k,side,camera,1,1,1920,1080).count,0)
   assert.equal(compare(raw,k,side,camera,1,1200,1920,1080).visible,1)
   camera.setViewOffset(2048,1024,310,117,1024,720)
   assert.ok(compare(full,K,identity,camera,.8,1.45,1024,720).visible>0)
 }
})

test('float32 boundary cases, near and far planes, extreme principal points and large cancelling transforms',()=>{
 const k={width:9,height:7,fx:4.5,fy:3.5,cx:4.5,cy:3.5},d=new Float32Array(63)
 for(const camera of [new PerspectiveCamera(90,1,.035,220),ortho()]){
   for(const z of [.04999999,.05,.05000001,.1,1,219.99,220,220.01,3000,3500]){
     d.fill(z)
     compare(d,k,identity,camera,1,1.45,4096,4096)
     const shift=1e7
     camera.position.set(shift,-shift,shift)
     const model=new Matrix4().makeTranslation(shift+z,-shift,shift)
     compare(d,{...k,cx:13.49,cy:3.9},model,camera,1,1.45,4096,2160)
     camera.position.set(0,0,0)
   }
 }
})

test('deterministic animated poses and intrinsics never omit a potentially visible float32 point',()=>{
 let seed=414019
 const rand=()=>((seed=(Math.imul(1664525,seed)+1013904223)>>>0)/4294967296)
 const range=(a,b)=>a+rand()*(b-a)
 const pose=()=>new Quaternion().setFromEuler(new Euler(range(-1,1),range(-Math.PI,Math.PI),range(-1,1),'YXZ'))
 let visible=0,submitted=0
 for(let frame=0;frame<640;frame++){
   const k={...K,fx:range(11,120),fy:range(9,110),cx:range(-13,55),cy:range(-14,40)}
   const raw=Float32Array.from(full,()=>rand()<.08?0:10**range(-1,2))
   const w=Math.floor(range(37,4097)),h=Math.floor(range(31,2161))
   const camera=frame%3?new PerspectiveCamera(range(9,150),w/h,.035,220):ortho()
   camera.position.set(range(-4,4),range(-4,4),range(-4,4))
   camera.quaternion.copy(pose())
   if(frame%4===1)camera.setViewOffset(2*w,2*h,w*rand(),h*rand(),w,h)
   const position=new Vector3(range(-4,4),range(-4,4),range(-4,4))
   const model=new Matrix4().compose(position,pose(),new Vector3(1,1,1))
   const result=compare(raw,k,model,camera,10**range(-2,2),frame%11?1.45:2e4,w,h)
   visible+=result.visible;submitted+=result.count
 }
 assert.ok(visible>20000&&submitted<640*full.length)
})

test('invalid values fall back to the full draw without reusing a prior crop',()=>{
 const bounds=buildCloudBounds(full,K),out={start:17,count:4},camera=perspective()
 const invalid=full.slice()
 invalid[4]=NaN
 const defaults=[bounds,identity,camera,1,1.45,3456,1716,out]
 const check=(index,value)=>{
   const args=defaults.slice();args[index]=value
   assert.deepEqual(cloudDrawRange(...args),{start:0,count:full.length})
   const rect=new Vector3(4,8,1)
   assert.deepEqual(cloudDrawRect(...args,rect),{start:0,count:full.length})
   assert.deepEqual(rect.toArray(),[0,0,args[0].w])
 }
 check(0,buildCloudBounds(invalid,K))
 check(0,buildCloudBounds(full,{...K,fx:0}))
 check(0,buildCloudBounds(full,{...K,cy:Infinity}))
 check(0,buildCloudBounds(full,{...K,width:K.width+1}))
 check(1,new Matrix4().makeTranslation(NaN,0,0))
 check(2,null);check(3,0);check(3,Infinity);check(3,1e38)
 check(4,NaN);check(4,1e38);check(5,0);check(6,-1)
 camera.projectionMatrix.elements[15]=.5
 check(2,camera)
})

test('the same raw frame accepts a 3 to 9 scale preview, parallax, off-axis calibration and dynamic output sizes',()=>{
 const k={...K,fx:31.8,fy:15.45,cx:-4.75,cy:26.9}
 const raw=Float32Array.from(full,(_,i)=>i%2?.6+.01*(i%7):1.25+.04*Math.floor(i/k.width))
 const bounds=buildCloudBounds(raw,k),out={},camera=perspective()
 const poses=[new Matrix4().makeTranslation(-2,-1,2),new Matrix4().makeTranslation(-6,-3,6)]
 const seen=[]
 for(const scale of [3,9,3]){
   const model=poses[scale===3?0:1]
   camera.position.set(1.5,.9,2.1)
   camera.rotation.set(.1,-.23,.042)
   camera.updateMatrixWorld()
   for(const [w,h] of [[3456,1716],[1728,858],[864,429],[117,77],[4096,2160],[1111,2000]]){
     camera.aspect=w/h;camera.updateProjectionMatrix()
     camera.projectionMatrix.elements[8]+=.21
     camera.projectionMatrix.elements[9]-=.17
     const expected=compare(raw,k,model,camera,scale,1.45,w,h)
     const result=cloudDrawRange(bounds,model,camera,scale,1.45,w,h,out)
     assert.deepEqual(result,{start:expected.start,count:expected.count})
     seen.push(expected.visible)
   }
 }
 assert.deepEqual(seen.slice(0,6),seen.slice(-6))
 assert.ok(seen.some(v=>v>0)&&seen[0]!==seen[6])
})

test('the shader near threshold still admits oversized points just outside the viewport',()=>{
 const k={width:1,height:1,fx:600,fy:600,cx:.5,cy:.5},raw=Float32Array.of(3)
 const c=new PerspectiveCamera(65,16/9,.035,220)
 const edge=new Matrix4().makeTranslation(.082,0,3-.050001)
 assert.equal(compare(raw,k,edge,c,1,.1,3456,1716).count,0)
 for(const size of [16,1000,40000]){
   for(const [w,h] of [[3456,1716],[1024,512],[40,20]]){
     assert.equal(compare(raw,k,edge,c,1,size,w,h).visible,1)
   }
 }
})

test('horizontal clipping follows the principal point and resets stride, origin and count on reuse',()=>{
 const k={width:80,height:45,fx:40,fy:38,cx:20,cy:22.5}
 const raw=new Float32Array(k.width*k.height).fill(2)
 const c=new PerspectiveCamera(28,1,.035,220),rect=new Vector3(),out={}
 const region=()=>{
   const bounds=buildCloudBounds(raw,k)
   const rows=cloudDrawRange(bounds,identity,c,1,1.45,800,800)
   cloudDrawRect(bounds,identity,c,1,1.45,800,800,out,rect)
   assert.equal(out.start,0)
   assert.ok(out.count>0&&out.count<rows.count*.4)
   return rect.x
 }
 const x=region()
 k.cx+=40
 assert.equal(region()-x,40)
 c.fov=150;c.updateProjectionMatrix()
 cloudDrawRect(buildCloudBounds(raw,k),identity,c,1,1.45,800,800,out,rect)
 assert.deepEqual(rect.toArray(),[0,0,k.width])
 assert.deepEqual(out,{start:0,count:raw.length})
})

test('sparse positive depths, negative holes and invalid values keep the external row path safe',()=>{
 const k={width:73,height:37,fx:47,fy:61,cx:31.35,cy:21.17}
 const raw=Float32Array.from({length:k.width*k.height},(_,i)=>i%9===0?-3:i%5===2?0:i%23===0?1e3:3.1+(i%4)*.0008)
 const mask=new Uint8Array(raw.length),bounds=buildCloudBounds(raw,k,mask)
 const camera=perspective(),model=new Matrix4().makeRotationY(.26)
 for(const c of [camera,ortho()])for(const scale of [3,9,.12]){
   const {start,count}=compare(raw,k,model,c,scale,1.45,3456,1716)
   const rows=cloudDrawRange(bounds,model,c,scale,1.45,3456,1716)
   assert.deepEqual(rows,{start,count})
   for(let id=start;id<start+count;id++){
     const x=id%k.width,y=Math.floor(id/k.width)
     assert.equal(y*k.width+x,id)
     if(mask[id])assert.ok(raw[id]>0&&y>0&&y<k.height-1)
   }
 }
 const rect=new Vector3(1,1,1),out={}
 const draw=data=>cloudDrawRect(buildCloudBounds(data,k),identity,camera,3,1.45,3456,1716,out,rect)
 assert.equal(draw(raw.slice().fill(-3)).count,0)
 for(const value of [NaN,Infinity,-Infinity]){
   const bad=raw.slice()
   bad[15]=value
   assert.deepEqual(draw(bad),{start:0,count:bad.length})
   assert.deepEqual(rect.toArray(),[0,0,k.width])
 }
 assert.deepEqual(draw(raw.slice(0,-3)),{start:0,count:raw.length-3})
 assert.deepEqual(rect.toArray(),[0,0,k.width])
})
