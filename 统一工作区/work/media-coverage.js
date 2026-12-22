import {depthSummary,frameCoverage} from '@film/frame-inspection.js'
import {qOf,vec,location} from './core.js'
import {calibration} from './resources.js'
const percent=v=>v==null?'—':(v*100).toFixed(1)+'%'
export default function createCoverage(api){
 const {h,btn,icon,gap,row,range}=api
 let state=null
 function report(id){
   const c=api.cam(id),a=api.asset(c?.asset)
   if(!a?.url||!c?.pose)return null
   const f=api.frameFor(c),others=api.active().filter(v=>v.no!==id&&v.ref)
   const target={id,position:vec(location(c.pose)),rotation:qOf(c.pose),intrinsics:f?.K||a.K||calibration(c.pose).intrinsics}
   const cov=frameCoverage(others.map(v=>v.ref),target)
   const depth=f?.d?depthSummary(f.d,f.K,360):null
   const options=others.map(ref=>{
    const source=cov.sources.find(v=>v.index===ref.no)
    return {id:ref.no,mask:source?.maskPNG,value:source?.overlap??(cov.measuredSourceIndices.includes(ref.no)?0:null),cam:api.cam(ref.no),asset:api.asset(ref.asset)}
   }).filter(v=>v.asset?.url).sort((u,v)=>(v.value??-1)-(u.value??-1))
   return {id,c,a,cov,depth,options}
 }
 function body(){
   const {c,a,cov,depth,options,key,power,view}=state
   const showing=options.find(v=>v.id===key),img=view==='depth'?a.depthURL||depth?.depthPNG:view==='other'&&showing?showing.asset.url:a.url
   const mask=view==='mask'&&showing?.mask
   const chip=(x,t,off=false)=>btn('ma:cov:view:'+x,t,'',view===x?'on':'',off?'disabled':'')
   return '<div class="ma-cov"><div class="ma-cov-board"><div class="ma-cov-head"><span>'+h(c.id+'　'+c.name)+'</span>'+gap+
     '<div class="ma-tabs">'+chip('raw','原片')+chip('mask','覆盖',!showing?.mask)+chip('other','参考',!showing)+chip('depth','深度',!a.depthURL&&!depth?.depthPNG)+'</div></div>'+
     '<div class="ma-cov-frame"><div style="--aspect:'+(a.width/a.height)+'"><img alt="机位画面" src="'+h(img)+'">'+
     (mask?'<img id="ma-cov-mask" alt="来源机位覆盖" src="'+h(mask)+'" style="opacity:'+power/100+'">':'')+'</div></div>'+
     '<div class="ma-cov-note">'+(view==='mask'&&mask?'蓝色为 '+h(key)+' 号对目标的覆盖区域':view==='other'?'参考机位　'+h(showing?.cam?.name):view==='depth'?h(a.depthSource||'线性深度 · 近亮远暗'):'目标机位原片')+'</div></div>'+
     '<aside class="ma-cov-side">'+row('其他机位合计','<b>'+percent(cov.overlap)+'</b>')+row('有效深度像素','<b>'+percent(depth?.validFraction)+'</b>')+
     row('遮罩强度',range('ma:cov:strength',power,0,100,1,'遮罩强度')+'<output>'+power+'%</output>')+'<hr>'+
     (options.length?options.map(o=>btn('ma:cov:pick:'+o.id,'<img src="'+h(o.asset.url)+'" alt=""><span class="trim">'+h(o.id+'　'+o.cam.name)+'</span>'+gap+'<small>'+percent(o.value)+'</small>',o.mask?'查看 '+o.id+' 覆盖区域':'查看 '+o.id+' 参考原片','ma-cov-source '+(key===o.id?'isActive':''))).join(''):
       '<p class="note">没有其他已启用的 RGBD 照片。</p>')+
     '<p class="note">排除当前照片。多个来源可能覆盖同一块区域，合计会去重。点击机位查看估算范围，再次点击可隐藏。</p></aside></div>'
 }
 function coverage(id){
   const data=report(id)
   if(!data)return api.toastMsg('请选择已拍照片')
   api.viewer?.finish()
   const key=data.options.find(v=>v.mask)?.id||null
   state={...data,key,power:100,view:key?'mask':'raw'}
   api.showDialog('ma-coverage','机位覆盖',body(),'','ma-cover-dialog')
 }
 function refresh(){
   const box=api.dlg.querySelector('.dlgBody')
   const top=box.querySelector('.ma-cov-side')?.scrollTop||0
   box.innerHTML=body()
   box.querySelector('.ma-cov-side').scrollTop=top
 }
 function action(code){
   if(!state||!api.dlg.open)return
   const [,,a,k]=code.split(':')
   if(a==='pick'){
     const ob=state.options.find(v=>v.id===k)
     state.view=state.key===k&&state.view!=='raw'?'raw':ob.mask?'mask':'other'
     state.key=k
   }else state.view=k
   refresh()
 }
 function input(el){
   if(!state)return
   state.power=Number(el.value)
   const mask=api.dlg.querySelector('#ma-cov-mask')
   if(mask)mask.style.opacity=String(state.power/100)
   el.nextElementSibling.textContent=state.power+'%'
 }
 function keyboard(e){
  if(!state||!api.dlg.open||!api.dlg.querySelector('.ma-cov')||e.target.matches('select,input,textarea'))return false
  if(e.code==='Space'&&state.key&&!e.target.matches('button')){
    if(!e.repeat){const opt=state.options.find(v=>v.id===state.key);state.view=state.view==='other'?(opt.mask?'mask':'raw'):'other';refresh()}
    return true
  }
  return false
 }
 return {coverage,action,input,keyboard,dialogClosing(k){if(k==='ma-coverage')state=null}}
}
