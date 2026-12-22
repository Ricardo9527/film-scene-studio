// --verify-unified --documents --viewport (AppKit needs a key window for left clicks)
// Isolated Studio only. Use the normal model bridge for setup and verification.
// Only AppKit drives the actual gestures.
(async()=>{
 const $=s=>document.querySelector(s),wait=ms=>new Promise(r=>setTimeout(r,ms))
 const checks=[],events=[],check=(name,ok)=>{if(!ok)throw Error(name);checks.push(name)}
 const project=()=>filmSceneMCP('get_film_scene_project')
 const write=async(name,options)=>filmSceneMCP(name,{...options,revision:(await project()).sceneRevision})
 const scene=()=>filmSceneMCP('get_film_scene_chisel')
 const menu=()=>!$('#pop').hidden
 try{
  await wait(500)
  $('[data-start="model"]').click()
  await wait(350)
  await write('prepare_film_scene_blockout',{mode:'text'})
  await write('edit_film_scene_chisel',{operations:[
   {action:'createGroup',name:'楼板',ref:'g'},
   {action:'addPrimitive',name:'地板',shape:'box',size:[14,.15,14],position:[0,-.075,0],parentID:'@g'}]})
  await write('move_film_scene_camera',{action:'lookAt',position:[0,1.6,6],target:[0,1.6,0],lensMM:30})
  await wait(550)
  const rect=$('#view').getBoundingClientRect()
  const x=Math.round(rect.left+rect.width*.69),y=Math.round(rect.top+rect.height*.8)
  check('test point in viewport',document.elementFromPoint(x,y).closest('#view'))
  for(const type of ['pointerdown','pointermove','pointerup','pointercancel','contextmenu']){
   document.addEventListener(type,e=>events.push([type,e.button,e.clientX,e.clientY,e.isTrusted]),true)
  }
  const send=async(type,dx=0,dy=0)=>{
   if(!await window.webkit.messageHandlers.workspace.postMessage({op:'documentTest',action:'viewportMouse',type,x:x+dx,y:y+dy}))throw Error(type+' could not be sent')
   await wait(120)
  }
  const pose=async()=>JSON.stringify((await project()).active.observer)
  const state=async()=>{const s=await scene();return JSON.stringify([s.nodes.map(n=>n.worldMatrix),s.selection])}
  const floor=(await scene()).nodes.find(n=>n.name==='地板')
  check('floor exists with transform',floor?.worldMatrix?.length===16)
  const start=await pose(),models=await state()
  await send('rightDown')
  check('right down reaches WKWebView',events.some(([kind,b,,,native])=>kind==='pointerdown'&&b===2&&native))
  check('no menu on press',!menu())
  await send('rightDrag',48,9)
  check('pan without menu',!menu()&&await pose()!==start)
  await send('rightDrag')
  await send('rightUp')
  check('drag back never opens menu',!menu()&&await state()===models)
  // A secondary click can reach an inactive window. Give the isolated
  // test window key status before testing primary-button delivery.
  await window.webkit.messageHandlers.workspace.postMessage({op:'documentTest',action:'activate'})
  await wait(120)
  for(let i=0;i<20&&!document.hasFocus();i++)await wait(50)
  check('test window has focus',document.hasFocus())
  // Look down -Z. A relative pinch of +25% should divide the distance
  // by 1.25 exactly once. A -20% pinch then restores the starting pose.
  const pinch=async(delta,px=x,py=y)=>{
   const ok=await window.webkit.messageHandlers.workspace.postMessage({op:'documentTest',action:'viewportPinch',delta,x:px,y:py})
   if(!ok)throw Error('could not dispatch pinch')
   await wait(120)
   return (await project()).active.observer
  }
  const near=(a,b)=>Math.abs(a-b)<1e-5
  const far=(await project()).active.observer,close=await pinch(.25)
  check('pinch pushes along optical axis once',near(close.depth,far.depth/1.25)&&near(close.z,far.z-far.depth*.2)&&near(close.x,far.x)&&near(close.y,far.y))
  check('pinch keeps lens and angle',['lens','yaw','pitch','roll'].every(k=>near(close[k],far[k])))
  const back=await pinch(-.2)
  check('reverse pinch restores camera',['depth','x','y','z','lens'].every(k=>near(back[k],far[k])))
  const saved=await pose()
  await pinch(.25,5,5)
  check('pinch outside viewport ignored',await pose()===saved&&await state()===models)
  const before=await pose()
  await send('leftDown')
  await send('leftDrag',35,20)
  await send('leftUp',35,20)
  check('left drag reaches WKWebView',events.some(([kind,b,,,native])=>kind==='pointerdown'&&b===0&&native))
  check('orbit without moving or selecting floor',await pose()!==before&&await state()===models)
  await send('rightDown')
  check('second press stays closed',!menu())
  await send('rightUp')
  check('object menu on release',menu()&&!$('#pop .mdShapeGrid'))
  await filmQAEnd({ok:true,checks,events})
 }catch(e){await filmQAEnd({ok:false,checks,events,failure:e.message+' '+e.stack})}
})()
