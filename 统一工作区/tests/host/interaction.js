(async () => {
  // Only load in a disposable QA window. Drive the public DOM, with no app state hooks.
  const result={ok:false,viewport:[innerWidth,innerHeight,devicePixelRatio],checks:[],shots:{},errors:[]}
  const $=q=>document.querySelector(q)
  const wait=ms=>new Promise(r=>setTimeout(r,ms))
  const frame=()=>new Promise(r=>requestAnimationFrame(r))
  const settle=async(ms=580)=>{await wait(ms);await frame();await frame()}
  const visible=e=>!!(e?.getClientRects().length&&!e.hidden)
  const button=a=>[...document.querySelectorAll('button[data-a="'+a+'"]')].find(visible)
  const click=a=>{
    const b=button(a)
    if(!b||b.disabled)throw new Error('Missing or unavailable action '+a)
    b.click()
  }
  const check=(name,ok,detail)=>{
    result.checks.push({name,ok:!!ok,detail})
    if(!ok)throw new Error(name+' failed')
  }
  const error=e=>result.errors.push(String(e.message||e.reason))
  const num=()=>Number($('#fnum')?.textContent)
  const timeline=()=>visible($('.mo-grid'))
  const label=()=>$('#action [data-a="job:shoot"]')?.innerText?.trim()
  const snapshot=()=>{
    const r=$('#world').getBoundingClientRect()
    return {time:num(),pip:visible($('#pip'))?$('#pipLabel')?.textContent:null,action:label(),
      timeline:timeline(),handles:visible($('#motionGizmo')),canvas:[r.x,r.y,r.width,r.height,$('#world').width,$('#world').height],
      selected:$('#strip .tile.current')?.dataset.tile,observer:$('#bar-lens')?.value,
      pose:[...document.querySelectorAll('[data-mo-shot]')].map(el=>el.value)}
  }
  const shot=async name=>{
    await settle(80)
    result.shots[name]=snapshot()
    await window.filmQAShot(name)
  }
  const key=(code,metaKey=false)=>{
    const stage=$('#stage')
    stage.focus({preventScroll:true})
    for(const type of ['keydown','keyup'])stage.dispatchEvent(new KeyboardEvent(type,{code,key:code==='KeyZ'?'z':code,metaKey,bubbles:true,cancelable:true}))
  }
  // Synthetic events have no OS pointer ID. Ignore only that ID in setPointerCapture;
  // the actual handler, hit tests, preview, release and undo remain the shipped code.
  async function drag(x,y,x2,y2,cancel=false,mid){
    const target=document.elementFromPoint(x,y)
    const saved=[]
    const pointerId=947
    for(const el of [$('#view'),$('#world')]){
      const fn=el.setPointerCapture
      saved.push(()=>delete el.setPointerCapture)
      el.setPointerCapture=function(id){if(id!==pointerId)fn.call(this,id)}
    }
    const send=(type,x,y)=>target.dispatchEvent(new PointerEvent(type,{pointerId,pointerType:'mouse',isPrimary:true,
      clientX:x,clientY:y,button:0,buttons:type==='pointerup'?0:1,cancelable:true,bubbles:true}))
    try{
      send('pointerdown',x,y)
      for(let i=1;i<=6;i++){send('pointermove',x+(x2-x)*i/6,y+(y2-y)*i/6);await frame()}
      await settle(115)
      if(mid)await mid()
      if(cancel)key('Escape')
      send('pointerup',x2,y2)
      await settle(190)
    }finally{saved.forEach(f=>f())}
  }
  function greenAxis(){
    // Find the uppermost Y arrow from the visible 2D handle layer. No internal model access.
    const c=$('#motionGizmo'),r=c.getBoundingClientRect(),w=c.width,h=c.height
    const a=c.getContext('2d').getImageData(0,0,w,h).data
    for(let i=0;i<a.length;i+=4)if(a[i+3]>160&&a[i+1]>200&&a[i+1]-a[i]>95&&a[i+2]>130&&a[i+2]<235){
      return [r.left+(i/4%w)*r.width/w,r.top+Math.floor(i/4/w)*r.height/h+10]
    }
    throw Error('Y handle is absent')
  }
  window.addEventListener('error',error)
  window.addEventListener('unhandledrejection',error)
  try{
    const start=Date.now()
    while(!$('#splash')?.hidden&&Date.now()-start<35000)await wait(80)
    await settle(800)
    check('loaded',$('#splash')?.hidden,$('#splash')?.innerText)
    check('viewport',innerWidth===1450&&innerHeight===860,result.viewport)
    const cams=[...document.querySelectorAll('#strip [data-tile]')].map(n=>n.dataset.tile)
    check('fixture',cams.join(',')==='01,02,03,04,05',cams)
    if($('#desk.lHide'))click('toggleLeft')
    if($('#desk.rHide'))click('toggleRight')
    click('left:cam')
    const addVisible=()=>[...document.querySelectorAll('[data-a="add"]')].filter(visible)
    check('single add in strip',addVisible().length===1&&addVisible()[0].closest('#dockBody')!==null)
    click('collapse')
    check('single add in camera list when folded',addVisible().length===1&&addVisible()[0].closest('#leftBody')!==null)
    click('collapse')
    click('left:paths')
    const manual=$('.mo-listrow .mo-name')?.dataset.a
    check('manual available',!!manual,manual)
    click(manual);await settle()
    click('mo:options')
    const menu=[...document.querySelectorAll('#pop button')].map(b=>b.dataset.a)
    check('wide menu',menu.join(',')==='mo:record:all,mo:aimPath',menu)
    await shot('timeline-menu')
    key('Escape')
    const pathID=manual.slice('mo:path:'.length)
    click('mo:transform:'+pathID)
    check('transform from inspector',visible($('#moX-yaw')))
    click('close')
    click('job:showDepth')
    check('video depth link',visible(button('job:option:withDepth'))&&document.activeElement===button('job:option:withDepth'))
    click('right:props')
    click('mo:view:outside');await settle()
    click('mo:point:144');await settle()
    check('frame 144',num()===144&&visible($('#motionGizmo'))&&$('#pipLabel').textContent==='00:06:00',snapshot())
    await shot('manual144')
    const createEntry=()=>$('#rightBottom [data-a="moNew"]')
    const pathCount=()=>document.querySelectorAll('.mo-listrow').length
    const existingPaths=pathCount()
    check('timeline new path button',visible(createEntry())&&createEntry().innerText.trim()==='新建路径')
    createEntry().click()
    check('reuse motion dialog',visible($('#moName'))&&visible($('[data-input="mo:kind"]')))
    click('close')
    check('cancel keeps path and frame',pathCount()===existingPaths&&num()===144&&timeline(),snapshot())
    click('left:cam')
    check('browse camera list',timeline()&&num()===144)
    click('st:select:02')
    check('single click 02',!timeline()&&$('#strip .tile.current')?.dataset.tile==='02'&&label()?.includes('拍摄当前取景'),snapshot())
    await settle()
    check('photo mode',!visible($('#motionGizmo'))&&!visible($('#pip')),snapshot())
    await shot('camera02')
    check('photo keeps original motion entry',!createEntry()&&visible(button('moNew')))
    click('left:paths');click(manual);await settle()
    check('resume 144',timeline()&&num()===144&&visible($('#pip'))&&label()?.includes('渲染视频'),snapshot())
    click('mo:point:144');await settle(250)
    const y=()=>Number($('[data-input="mo:shot:y"]')?.value)
    const original=y()
    for(const cancel of [true,false]){
      const [x,top]=greenAxis()
      let live
      await drag(x,top,x,top-44,cancel,()=>{live=y()})
      check(cancel?'cancel drag':'commit drag',Number.isFinite(original)&&Math.abs(live-original)>.001&&(cancel?y()===original:y()!==original),{x,top,original,live,after:y()})
    }
    key('KeyZ',true);await settle()
    check('one undo',y()===original&&num()===144,snapshot())
    await shot('after-undo')
    check('left new motion entry',visible(button('mo:new')))
    createEntry().click();await settle(90)
    const kind=$('[data-input="mo:kind"]')
    kind.value='orbit';kind.dispatchEvent(new Event('change',{bubbles:true}));await settle(120)
    const config=[$('#moSec').value,$('#moCount').value,$('#moRadius').value,$('[data-input="mo:fps"]').value]
    check('orbit defaults',config.join(',')==='4,120,3,30',config)
    const orbitName=$('#moName').value
    click('mo:create');await settle()
    check('create and select a new path',pathCount()===existingPaths+1&&$('.mo-path')?.innerText.includes(orbitName)&&visible(button(manual)),snapshot())
    click('mo:view:outside');await settle()
    for(let i=0;i<5;i++)key('Period')
    await settle(80)
    check('step forward with period',num()===5,num())
    key('Comma')
    await settle(80)
    check('step back with comma',num()===4,num())
    click('mo:step:1')
    await settle()
    check('orbit 05',num()===5&&visible($('#motionGizmo'))&&$('#pipLabel').textContent==='00:00:05',snapshot())
    await shot('orbit05')
    click(manual);await settle()
    check('return to manual',num()===144,snapshot())
    if(button('mo:auto').getAttribute('aria-pressed')!=='true')click('mo:auto')
    click('right:render');await settle(200)
    click('play');await settle(185)
    const samples=[]
    let active=true
    function sample(){
      if(!active)return
      const pip=$('#pipLabel').textContent, [m,s,f]=pip.split(':').map(Number)
      samples.push({frame:num(),pip,playing:button('play')?.getAttribute('aria-label')==='暂停',match:(m*60+s)*24+f===num(),handle:visible($('#motionGizmo'))})
      requestAnimationFrame(sample)
    }
    sample()
    try{
      await drag(509,445,546,457,false,()=>shot('hot-drag'))
      await drag(397,516,430,512)
    }finally{active=false}
    result.play=samples
    check('play hot zone',new Set(samples.map(x=>x.frame)).size>2&&samples.every(x=>x.playing&&x.match&&!x.handle),[samples.length,samples[0],samples.at(-1)])
    click('play');await settle(210)
    check('pause restores handles',visible($('#motionGizmo'))&&document.querySelectorAll('[data-mo-pointrow]').length===3,snapshot())
    await shot('paused')
    check('window errors',!result.errors.length,result.errors)
    result.ok=true
  }catch(err){
    result.failure=String(err.message||err)
    try{await shot('failure')}catch{}
  }finally{
    window.removeEventListener('error',error)
    window.removeEventListener('unhandledrejection',error)
    await window.filmQAEnd(result)
  }
})()
