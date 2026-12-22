import {drawScene,hints} from '@film/coverage-panel.js'
// Same Viewfinder map, but the reference set is dynamic and the live projection can be off-centre.
export function createCoverage(api){
 const panel=api.$('#coverage'),button=panel.querySelector('button'),figure=panel.querySelector('figure')
 const svg=figure.querySelector('svg'),value=panel.querySelector('.value'),bar=panel.querySelector('.fill')
 let lastScene,lastCamera,draw,open=false
 button.addEventListener('click',()=>{
  open=!open
  button.setAttribute('aria-expanded',String(open))
  lastCamera=null;api.redraw()
 })
 button.addEventListener('keydown',e=>{if(e.code==='Space')e.stopPropagation()})
 return (measure,pose)=>{
   panel.hidden=api.U.layer==='plan'||api.viewer.opened
   if(panel.hidden)return
   const signature=[pose.x,pose.y,pose.z,pose.yaw,pose.pitch,pose.roll,pose.lens,pose.K?.cx,pose.K?.cy,pose.K?.fx,pose.K?.fy].join(',')
   if(lastScene===measure.scene&&signature===lastCamera)return
   if(lastScene!==measure.scene){lastScene=measure.scene;draw=null}
   lastCamera=signature
   const {scene,camera,result}=measure.measure(pose)
   const percentage=result.overlap==null?null:Math.round(result.overlap*100)
   panel.dataset.status=result.status
   value.textContent=percentage==null?'—':percentage+'%'
   bar.style.width=(percentage??0)+'%'
   button.title=open?hints[result.status]:'展开取景覆盖率'
   button.setAttribute('aria-label',open?'收起取景覆盖率，'+value.textContent+'。'+button.title:button.title)
   figure.hidden=!open||!scene.views.length
   if(!figure.hidden){draw??=drawScene(svg,scene);draw(camera,result)}
 }
}
