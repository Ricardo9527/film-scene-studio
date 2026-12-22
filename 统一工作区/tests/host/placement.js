// Supplemental harness for --projects on a separate copy of the signed host.
// The release workspaces, workers and executable are unchanged.
(async()=>{
 const q=s=>document.querySelector(s), wait=ms=>new Promise(resolve=>setTimeout(resolve,ms))
 const click=a=>q('[data-a="'+a+'"]').click(), count=()=>document.querySelectorAll('#strip [data-tile]').length
 const close=()=>q('dialog[open] [data-a=close]')?.click()
 const checks=[]
 const test=(name,ok,detail)=>{checks.push({name,ok,detail});if(!ok)throw Error(name)}
 try{
  await wait(480);close()
  if(q('#desk.rHide'))click('toggleRight')
  if(q('#desk.lHide'))click('toggleLeft')
  if(q('#top .project').innerText==='竹林茶楼'){
   click('pr:menu:scene');click('pr:switch:day');await wait(800);click('st:select:05');await wait(550)
   const photo=q('[data-a="ma:edit:05"]').getBoundingClientRect(),preview=q('#rightBody .propPhoto').getBoundingClientRect()
   test('edit placement',photo.width>=preview.width*.95&&photo.top>=preview.bottom&&photo.height>=30)
   click('ma:edit:05');await wait(280);test('edit opened',!!q('dialog[open]'));close()
   click('toggleRight');click('collapse');await wait(350)
   const action=q('#rightBottom #action [data-a="job:shoot"]')
   test('visible on collapse',action.clientWidth>70&&action.innerText.includes('拍摄当前取景'))
   await filmQAShot('closed')
   click('collapse');click('toggleRight');click('right:render');click('job:refs')
   const ref=()=>q('#dlg [data-ref="03"]')
   for(const [selector,n] of [['.refTitle',4],['.switch',5],['img',4]]){
    ref().querySelector(selector).click()
    test(selector,ref().dataset.effective===String(n===5)&&q('#dlgTitle').innerText.includes(n+' / 5')&&q('[data-tile="03"]').classList.contains('muted')===(n===4))
   }
   close();click('job:refs');test('ref reopened',ref().dataset.effective==='false');await filmQAShot('ref')
   ref().querySelector('img').click();close()
  }
  const old=count()
  click('st:auto');click('st:plan');close();await wait(200)
  test('cancel',count()===old)
  click('st:auto');click('st:plan');click('st:plan')
  for(let tries=0;q('dialog[open]')&&tries<500;tries++){
    if(q('[data-a="st:plan"]')?.disabled===false)break
    await wait(100)
  }
  test('one batch',count()>old&&count()<=old+6,[old,count(),q('#planStatus')?.innerText])
  await filmQAShot('placed')
  const stage=q('#stage');stage.focus();stage.dispatchEvent(new KeyboardEvent('keydown',{code:'KeyZ',key:'z',metaKey:true,bubbles:true,cancelable:true}))
  await wait(400);test('undo',count()===old,count())
  await filmQAEnd({ok:true,checks})
 }catch(e){await filmQAShot('failure');await filmQAEnd({ok:false,checks,failure:e.message+' '+e.stack})}
})()
