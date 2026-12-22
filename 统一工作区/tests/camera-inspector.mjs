// Run the workspace selection, sidebar, focus mode and scaling paths without
// starting the renderer. The capture footer stays visible outside the sidebar.
import assert from 'node:assert/strict'
import {test} from 'node:test'
import {createRequire} from 'node:module'
import {readFileSync} from 'node:fs'
import vm from 'node:vm'
import {bundle} from './model-run.mjs'

const {JSDOM}=createRequire(import.meta.url)(process.env.JSDOM||'jsdom')
const {createStudio,canScaleReferences,scaleReferences,Vector3}=await bundle(`
 export {default as createStudio} from './studio.js'
 export {canScaleReferences,scaleReferences} from './cameraHandles.js'
 export {Vector3} from '@film/vendor/three.module.js'`)
const app=readFileSync(new URL('../work/app.js',import.meta.url),'utf8')
const script=['replacePanel','rightHTML','render','doAction','focusMode','recall','leaveMotion'].map(name=>{
 const index=app.indexOf('function '+name+'(')
 assert.ok(index>=0,name)
 return app.slice(index,app.indexOf('\n}',index)+2)
}).join('\n')

function fixture(t){
 const {window}=new JSDOM('<nav id="rightTabs"></nav><div id="rightBody"></div><div id="settingsAux"></div><div id="rightBottom"></div>'+
   '<div id="strip"><div data-tile="01"><button></button></div><div data-tile="02"><button></button></div></div>')
 t.after(()=>window.close())
 const noop=()=>'',document=window.document,$=selector=>document.querySelector(selector)
 window.Element.prototype.scrollIntoView=noop
 const cams=['01','02'].map((id,i)=>({id,identity:'id-'+id,name:'机位'+id,asset:'a'+id,scale:1,enabled:true,
   pose:{x:i,y:1,z:1,yaw:0,pitch:0,roll:0,lens:30,depth:8}}))
 const S={id:'A',cams,refs:true,selection:{type:'free'},selectionSet:[],movie:false}
 const U={layer:'cloud',right:'props',rHide:true,lHide:true,fold:false,modelTools:{anchor:'origin'}}
 const cam=id=>cams.find(c=>c.id===id),eye=()=>cam(S.selection.id)
 const depths=new Map(cams.map(c=>[c,new Float32Array([1,0,3,4])]))
 let coverageCalls=0
 const host={$,S,U,cam,copy:structuredClone,allowed:c=>c.enabled,currentRight:'',scrolls:{},tab:noop,channel:noop,
   small:{matches:false},phone:{matches:false},viewerKit:{validate:noop,followCamera:noop},
   hidePop:noop,hideTip:noop,files:{},sideState:noop,showTop:noop,validateLayer:noop,computeRefs:noop,leftHTML:noop,
   transition:noop,closeSheet:noop,showModes:noop,lensBar:noop,dockHTML:noop,redraw:noop,
   pipeline:{footer:()=> '拍摄 '+S.selection.id,settingsAux:()=> '辅助 '+S.selection.id,settings:()=> '渲染设置'},
   model:{inspector:()=> '白模属性'},motion:{inspector:()=> '运镜属性'}}
 const api=host.api={$,S,U,eye,cam,all:sel=>document.querySelectorAll(sel),redraw:noop,dockHTML:noop,allowed:host.allowed,
   asset:id=>({id,url:'blob:'+id,exr:'',width:2,height:2,depthURL:'blob:depth'+id}),
   frameFor:c=>({d:depths.get(c)}),active:()=>{coverageCalls++;return []},
   rig:{camera:{position:new Vector3(1,2,3)}},remember:noop,changes:{finish:noop},
   stage:{canScaleReferences:cs=>canScaleReferences(api,cs),scaleReferences:(cs,value)=>scaleReferences(api,cs,value)},
   btn:(a,v)=>'<button data-a="'+a+'">'+v+'</button>',h:String,icon:noop,short:String,tick:noop,gap:'',
   input:(key,value)=>'<input data-input="'+key+'" value="'+value+'">',row:(title,html)=>title+html,
   leaveMotion:()=>host.leaveMotion(),recall:id=>host.recall(id),rightHTML:()=>host.rightHTML(),refreshScene:()=>host.render()}
 const studio=host.studio=createStudio(api)
 vm.runInNewContext(script,host)
 return {host,studio,cam,depths,$,calls:()=>coverageCalls,scale:()=>$('[data-input="st:pose:scale"]')}
}

test('折叠时切换点云机位跳过深度统计与覆盖率，拍摄和选中状态保持同步',t=>{
 const {host,studio,$,calls,scale,cam,depths}=fixture(t)
 studio.action('st:tile:01')
 studio.action('st:tile:02')
 assert.equal(host.S.last,'02')
 assert.equal($('[data-tile="02"] button').getAttribute('aria-pressed'),'true')
 assert.equal($('#rightBody').childElementCount,0)
 assert.equal($('#rightBottom').textContent,'拍摄 02')
 assert.equal($('#settingsAux').textContent,'辅助 02')
 assert.equal(calls(),0)
 depths.set(cam('02'),new Float32Array([1,0,0,1]))
 host.doAction('toggleRight')
 assert.equal(calls(),1)
 assert.match($('#rightBody').textContent,/机位02/)
 assert.match($('#rightBody').textContent,/50%/)
 assert.equal(scale().value,'1')
 scale().value='2'
 studio.input(scale(),{type:'change'})
 assert.equal(cam('02').scale,2)
 assert.equal(scale().value,'2')
 assert.equal(calls(),2)
})

test('全屏后切换机位，退出时恢复当前属性；多选保留等比缩放',t=>{
 const {host,studio,$,calls,scale,cam}=fixture(t)
 studio.action('st:tile:01')
 host.doAction('toggleRight')
 assert.equal(calls(),1)
 host.doAction('full')
 assert.equal(scale(),null)
 studio.action('st:pin:02')
 cam('02').scale=3
 assert.equal(calls(),1)
 host.doAction('full')
 assert.equal(scale().value,'3')
 assert.match($('#rightBody').textContent,/机位02/)
 host.doAction('toggleRight')
 studio.action('st:select:01',null,{metaKey:true})
 host.doAction('toggleRight')
 assert.match($('#rightBody').textContent,/已选 2 个机位/)
 assert.equal(scale().value,'1')
 assert.equal(calls(),2)
})

test('渲染设置、白模和运镜检查器不受点云相机优化影响',t=>{
 const {host,studio,$,calls}=fixture(t)
 studio.action('st:tile:01')
 host.doAction('right:render')
 assert.equal($('#rightBody').textContent,'渲染设置')
 host.S.selection={type:'model',id:'m'}
 host.doAction('right:props')
 assert.equal($('#rightBody').textContent,'白模属性')
 host.S.selection={type:'path',id:'p'}
 host.rightHTML()
 assert.equal($('#rightBody').textContent,'运镜属性')
 host.U.layer='geo'
 studio.action('st:select:02')
 assert.match($('#rightBody').textContent,/机位02/)
 assert.equal(calls(),1)
})
