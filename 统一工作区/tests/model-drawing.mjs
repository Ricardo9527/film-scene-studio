import {createRequire} from 'node:module'
import assert from 'node:assert/strict'
import {bundle} from './model-run.mjs'
const {JSDOM}=createRequire(import.meta.url)(process.env.JSDOM||'jsdom')
const win=new JSDOM('').window
Object.assign(globalThis,{DOMParser:win.DOMParser,document:win.document})
const {N,G,readModelFile,exportCurves,drawingCurves}=await bundle("export *as N from './modelNative.js';export *as G from './modelGeometry.js';export * from './modelDrawing.js';export * from './modelIO.js'")
const close=(a,b)=>assert.ok(Math.abs(a-b)<.00002,'coordinate '+a+' expected '+b)
try{
 const parent=G.canon('group','图纸组',[4,1.5,-3])
 parent.rotation[1]=.35;parent.scale.fill(1.2)
 const line=G.construct('curve',[-3,1,.2],null,[[-3,0,1],[0,1,-.5],[2,.5,1]])
 line[0].parentId=parent.id
 const room=G.construct('curve',[2,2,3],null,[[-1,0,-1],[2,0,-1],[2,0,1],[-1,0,1]])
 room[0].closed=true
 for(const p of room.slice(1))p.corner='both'
 const hidden=G.construct('curve',[0,0,0]);hidden[0].hidden=true
 const scene={models:[parent,...line,...room,...hidden]}
 assert.equal(drawingCurves(scene).length,2)
 assert.equal(drawingCurves(scene,[parent.id]).length,1)
 assert.equal(drawingCurves({...scene,modelSolo:[room[0].id]}).length,1)
 assert.throws(()=>exportCurves(scene,'svg',[hidden[0].id]),/控制点/)
 const original=drawingCurves(scene).map(c=>N.curvePath(c,scene.models))
 for(const kind of ['svg','dxf']){
  const out=exportCurves(scene,kind)
  assert.equal(out.count,2)
  if(kind==='svg'){
    assert.ok(out.flattened>0)
    const d=new DOMParser().parseFromString(out.text,'image/svg+xml')
    assert.equal(d.querySelectorAll('path').length,2)
    assert.match(d.querySelector('path').getAttribute('d'),/ C /)
    assert.match(d.querySelectorAll('path')[1].getAttribute('d'),/ Z$/)
    assert.ok(d.documentElement.getAttribute('width').endsWith('mm'))
  }else{
    const cad=N.parseDXF(out.text)
    assert.equal(cad.paths.length,2);assert.equal(cad.unitScale,1)
    assert.deepEqual(cad.paths.map(p=>p.closed),[false,true])
    assert.equal(out.text.match(/SPLINE/g).length,2)
  }
  const back=await readModelFile(new File([out.text],'roundtrip.'+kind),[60,60,60])
  const parsed=drawingCurves({models:back}).map(c=>N.curvePath(c,back))
  assert.equal(parsed.length,2)
  for(let i=0;i<parsed.length;i++){
    const a=original[i],b=parsed[i]
    assert.equal(b.closed,a.closed)
    assert.equal(b.segments.length,a.segments.length)
    a.segments.forEach((s,k)=>{
      for(const key of ['p0','p1','p2','p3']){
        const p=s[key],q=b.segments[k][key]
        close(q.x,p.x);close(q.y,kind==='svg'?0:p.y);close(q.z,p.z)
      }
    })
  }
  assert.equal(new G.ModelCache().get({models:back}).geo.size,2)
  console.log('PASS',kind,'world transformed cubic controls, line, open/closed, visibility, mesh',out.text.length)
 }
 const flat=G.construct('curve',[0,0,0],null,[[0,0,0],[0,1,0]])
 assert.throws(()=>exportCurves({models:flat},'svg'),/单点/)
 assert.equal(exportCurves({models:flat},'dxf').count,1)
 const dxf='0\nSECTION\n2\nHEADER\n9\n$INSUNITS\n70\n4\n0\nENDSEC\n0\nSECTION\n2\nENTITIES\n0\nLINE\n10\n1000\n20\n500\n30\n200\n11\n3000\n21\n1300\n31\n500\n0\nENDSEC\n0\nEOF'
 const mm=await readModelFile(new File([dxf],'mm.dxf'),[40,40,40])
 const path=N.curvePath(mm[1],mm)
 close(path.segments[0].p0.x,1);close(path.segments[0].p0.y,.2);close(path.segments[0].p0.z,-.5)
 assert.equal(path.closed,false)
 await assert.rejects(readModelFile(new File(['<svg/>'],'blank.svg'),[0,0,0]),/轮廓/)
 console.log('PASS 外部毫米图纸、纯竖直曲线和空文件')
}catch(e){console.error(e.message,e.stack?.split('\n').slice(1,5).map(v=>v.slice(-110)));process.exitCode=1}
