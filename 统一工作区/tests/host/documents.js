// Production renderer. Only the native checkout, test file picker and
// unsaved-change decisions are isolated by --verify-unified --documents.
(async()=>{
 const q=s=>document.querySelector(s),act=(id)=>q('[data-a="'+id+'"]')?.click()
 const wait=t=>new Promise(done=>setTimeout(done,t)),checks=[]
 const step=(action,body={})=>window.webkit.messageHandlers.workspace.postMessage({op:'documentTest',action,...body})
 const verify=(name,v)=>{if(!v)throw Error(name+' · '+q('#toast').textContent);checks.push(name)}
 const until=async(name,predicate)=>{
   for(let i=0;i<180;i++){if(await predicate()){checks.push(name);return}await wait(70)}
   verify(name,false)
 }
 const desk=q('#desk'),canvas=q('#world'),components=()=>q('#world')===canvas&&q('#desk')===desk
 const capture=async name=>{await wait(280);await filmQAShot(name)}
 const screen=async()=>{
   const res=await step('state')
   verify('one active renderer',res.count===1&&res.same&&components())
 }
 const start=()=>!q('#studioStart').hidden
 const idle=async()=>{await wait(150);await until('window ready',async()=>(await step('state')).ready)}
 const menu=async(title,choice)=>{
   verify(title,await step('menu',{title,choice}))
   await idle()
 }
 const group=()=>q('#desk').classList.contains('lHide')&&q('#desk').classList.contains('rHide')
 const tileCount=()=>document.querySelectorAll('#strip [data-tile]').length
 try{
  await wait(400)
  verify('startup',q('#startTitle').textContent==='新建场景'&&start()&&!q('#top .brand')&&document.querySelectorAll('button[data-start]').length===4)
  await screen()
  await capture('start')
  q('#startName').value='初始构图'
  q('[data-start="model"]').click()
  verify('direct geometry',!start()&&q('#modes [data-a="vw:layer:geo"]').getAttribute('aria-pressed')==='true'&&!q('#dlg').open&&q('#pop').hidden)
  verify('collapsed by default',group())
  await step('auto',{enabled:false});await wait(180)
  await menu('打开竹林茶楼示例','cancel')
  verify('cancel keeps edits',group()&&!start()&&q('#top .sceneName').innerText.includes('初始构图'))
  await step('cancelSave')
  await menu('打开竹林茶楼示例','save')
  verify('cancel save keeps edits',group()&&!start()&&q('#top .sceneName').innerText.includes('初始构图'))
  await step('auto',{enabled:true});await wait(180)
  await menu('打开竹林茶楼示例')
  await screen()
  verify('tea replaces content',tileCount()===5&&group()&&q('#top .project').innerText.includes('竹林茶楼'))
  await wait(650);await capture('tea')
  await menu('打开竹林茶楼示例')
  await screen()
  verify('reused sample',tileCount()===5)
  await step('reopen')
  await idle();await screen()
  verify('saved scene reopens',!start()&&group()&&q('#top .sceneName').innerText.includes('初始构图')&&tileCount()===0)
  await capture('reopened')
  await window.filmWorkspace.command('pr:rename')
  q('#projectValue').value='自动保存校验'
  q('[data-a^="pr:named:rename:"]').click()
  await until('idle autosave',()=>window.filmWorkspace.pending()?.length===0)
  const source=await step('backupState')
  verify('file menu',source.folder==='pr:backupFolder'&&source.menu.includes('在访达中显示工程')&&!source.menu.some(n=>/保存工程|另存工程副本|备份与恢复/.test(n)))
  verify('ten-minute backup',await window.qaBackupTick())
  await until('disk backup',async()=>(await step('state')).backup)
  verify('skip unchanged',!await window.qaBackupTick())
  await menu('新建工程')
  await step('reopen');await idle()
  verify('idle save durable',q('#top .sceneName').innerText.includes('自动保存校验'))
  if(window.qaBackupOnly){
    await step('recover');await idle()
    const first=await step('backupState')
    verify('recovered into independent project',first.name.includes('恢复副本')&&first.id!==source.id&&q('#top .sceneName').innerText.includes('自动保存校验'))
    await window.filmWorkspace.command('pr:rename')
    q('#projectValue').value='恢复后的编辑'
    q('[data-a^="pr:named:rename:"]').click()
    await until('save recovered copy',()=>window.filmWorkspace.pending()?.length===0)
    await step('recover');await idle()
    const second=await step('backupState')
    verify('no overwrite',second.name!==first.name&&second.id!==first.id&&q('#top .sceneName').innerText.includes('自动保存校验'))
    await filmQAEnd({ok:true,checks,source,first,second})
    return
  }
  await menu('新建工程','discard')
  await screen()
  verify('new project in place',start()&&q('#startName').value==='场景 01')
  await menu('打开竹林茶楼示例','discard')
  await screen()
  verify('clean reload',tileCount()===5&&group())
  act('toggleLeft');act('toggleRight')
  await menu('新建场景…')
  verify('next scene',start()&&q('#startName').value==='场景 03')
  q('[data-start="model"]').click()
  await menu('打开竹林茶楼示例','discard')
  await menu('新建工程','discard')
  await until('blank again',start)
  await step('fixture')
  await menu('导入照片或空间参考…')
  await until('direct crop',()=>q('[data-pose-count="1"]'))
  await capture('crop')
  const nativeClick=async css=>{
    await step('activate')
    await wait(500)
    const b=q(css),r=b.getBoundingClientRect()
    verify('button target '+css,b.contains(document.elementFromPoint(r.left+r.width/2,r.top+r.height/2)))
    await step('click',{x:r.left+r.width/2,y:r.top+r.height/2})
  }
  await nativeClick('[data-pose-count="1"]')
  await until('direct pose',async()=> (await step('state')).quotes.length===1)
  const photo=(await step('state')).quotes[0]
  verify('one 2-credit pose action',photo.direct&&photo.price===2)
  await wait(800)
  await step('replaceSample');await idle()
  await until('five source frames',()=>tileCount()===5)
  await wait(700)
  await nativeClick('[data-a="job:shoot"]')
  verify('single shot skips countdown',!q('[data-a="job:stopCountdown"]'))
  await capture('single')
  await until('single exposure dispatched',async()=>(await step('state')).quotes.length===2)
  const final=await step('state')
  verify('single render direct',final.quotes[1].direct&&final.quotes[1].frames===1)
  await screen()
  await filmQAEnd({ok:true,checks,quotes:final.quotes})
 }catch(e){
   await capture('failure')
   await filmQAEnd({ok:false,checks,failure:String(e)+' '+e.stack,state:await step('state')})
 }
})()
