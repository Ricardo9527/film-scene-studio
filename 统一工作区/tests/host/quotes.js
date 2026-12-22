// Only runs against UnifiedCheck. Its client factory always throws and every
// native confirmation is declined after the real validator computes a quote.
(async()=>{
 const q=s=>document.querySelector(s), sleep=ms=>new Promise(r=>setTimeout(r,ms))
 const click=a=>{
    const b=q('[data-a="'+a+'"]')
    if(!b||b.disabled)throw Error(a+' unavailable · '+q('#toast').textContent)
    b.click()
 }
 const rows=[],check=(ok,what)=>{if(!ok)throw Error(what)}
 async function quote(task,name,action='job:shoot'){
    q('#toast').textContent=''
    if(action==='job:goSplat'){
       const b=q('[data-a="job:goSplat"][data-render-action]')
       check(b&&b.textContent.includes(name==='draft'?'500 积分':'5,000 积分'),'missing price '+name)
    }
    click(action)
    if(name==='white-one'){
       check(q('#dlg.rgbConfirm').open&&q('#dlgTitle').textContent==='本次拍摄不生成空间深度','missing Chisel confirmation')
       check(q('#dlg .dlgBody').textContent==='Chisel · 1 张 · RGB · 40 积分','confirmation quote')
       check(!q('[data-pending-shot],#rightBottom [data-job-time]'),'premature reservation')
       await filmQAShot('confirm-chisel')
       click('job:confirmRGB')
    }
    if(action==='job:shoot'||action==='job:goSplat'){
       check(!q('#dlg').open,'unexpected capture dialog')
       const delayed=q('[data-a="job:sendNow"]')
       if(name==='photo')check(!delayed&&q('#strip [data-pending-shot] [data-job-time]'),'single shot delayed')
       if(name==='white')check(document.querySelectorAll('[data-shot-status]:not([hidden])').length===6,'six pending cameras')
       if(delayed){
          check(q('[data-a="job:stopCountdown"]')&&!q('#rightBottom [data-job-time]'),'countdown controls')
          await filmQAShot(name)
          if(delayed.isConnected)click('job:sendNow')
       }else await filmQAShot(name)
    }else if(action==='ma:depth:start'){
       check(q('#dlg.depthPanel [data-job-time]'),'missing depth timer')
    }else if(action!=='job:saveText'){
       check(q('#dlg').open&&q('#dlg').textContent.includes('预计费用'),'missing '+task+' '+q('#toast').textContent)
       check(q('#dlg .dlgFoot').querySelectorAll('[data-a="close"]').length===1,'duplicate cancel')
       await sleep(350)
       await filmQAShot(name)
       click('job:begin')
    }
    for(let i=0;i<600;i++){
       const list=await window.webkit.messageHandlers.workspace.postMessage({op:'quotes'})
       if(list.length>rows.length&&filmWorkspace.pending()!==null&&q('#toast').textContent.includes('已取消')){
          const row=list.at(-1)
          check(row.task===task&&row.price>0,JSON.stringify(row))
          rows.push(row);return
       }
       if(q('#toast').textContent&&!q('#toast').textContent.includes('已取消')&&i>15)throw Error(name+' '+q('#toast').textContent)
       await sleep(100)
    }
    throw Error('no reply for '+task+' '+q('#toast').textContent)
 }
 try{
   await sleep(650)
   check(q('#top').offsetHeight===46,'header')
   check(q('#top .project').getBoundingClientRect().left>=76,'traffic lights')
   check(q('#top .local').textContent==='Atlas','Atlas header')
   if(q('#studioStart:not([hidden])')){
     await filmQAShot('empty')
     q('#studioStart [data-start="text"]').click();q('#concept').value='天窗下的光廊'
     await quote('atlasTextToImage','text','job:saveText')
     await window.filmWorkspace.command('pr:example')
     await sleep(1000)
     check(q('#modes').offsetHeight===32,'toolbar')
     click('right:render')
     q('#prompt').value='天窗下的光廊'
     q('#prompt').dispatchEvent(new Event('input',{bubbles:true}))
     await sleep(300)
     await filmQAShot('hall')
     await quote('atlasChisel','white')
     check(rows.at(-1).frames===6&&rows.at(-1).price===100,'six Chisel RGBD')
     for(let i=2;i<=6;i++)q('#strip [data-a="st:eye:0'+i+'"]').click()
     check(q('#rightBottom .photoLabel')?.textContent==='Chisel · 1 张 · RGB'&&q('#rightBottom .photoWarning')?.textContent==='本次不生成空间深度','Chisel RGB warning')
     await filmQAShot('white-one-ready')
     click('job:shoot')
     q('#dlg .dlgFoot [data-a="close"]').click()
     check(!q('#dlg').open&&!q('[data-pending-shot],#rightBottom [data-job-time]'),'cancelled Chisel shot')
     check((await window.webkit.messageHandlers.workspace.postMessage({op:'quotes'})).length===rows.length,'request on cancel')
     await quote('atlasChisel','white-one')
     check(rows.at(-1).frames===1&&rows.at(-1).price===40,'one Chisel RGB')
   }else{
     check(q('#modes').offsetHeight===32,'toolbar')
     click('right:render')
     await quote('atlasGenerate','photo')
     // Start two distinct pending cameras in the same run loop, before
     // either reaches the native refusal. Both quotes must be for one shot.
     const start=rows.length
     for(const id of ['02','03']){
       click('st:tile:'+id)
       click('add')
       const shoot=q('#rightBottom [data-a="job:shoot"]')
       check(shoot&&!shoot.disabled&&shoot.textContent.includes('1 张待拍'),'wrong target count '+id)
       click('job:shoot')
     }
     check(new Set([...document.querySelectorAll('#strip [data-job-time]')].map(e=>e.dataset.jobTime)).size===2,'missing parallel timers')
     check(q('#rightBottom [data-a="job:shoot"]')&&q('#rightBottom [data-a="job:jobs"]'),'missing photo controls')
     await filmQAShot('parallel-photos')
     for(let i=0;i<600;i++){
       const list=await window.webkit.messageHandlers.workspace.postMessage({op:'quotes'})
       if(list.length===start+2&&!q('#strip [data-job-time]')&&filmWorkspace.pending()!==null){
         const added=list.slice(start)
         check(added.every(r=>r.task==='atlasGenerate'&&r.frames===1&&r.price===50),'bad concurrent quote')
         rows.push(...added)
         break
       }
       await sleep(100)
     }
     check(rows.length===start+2,'missing native replies')
     click('st:tile:01')
     click('ma:depth:open:01')
     check(q('#depthCount').textContent==='4 / 4','depth references')
     click('ma:depth:ref:05')
     check(q('#depthNote').hidden&&!q('#depthNote').textContent,'unexpected depth note')
     check(q('[data-a="ma:depth:start"]').textContent==='重新生成 · 50 积分','depth button')
     await filmQAShot('depth-refs')
     await quote('atlasGenerate','depth','ma:depth:start')
     const depth=rows.at(-1)
     check(depth.frames===1&&depth.files===8&&depth.price===50,'depth quote '+JSON.stringify(depth))
     for(let i=0;i<100&&q('#dlg').open;i++)await sleep(50)
     check(!q('#dlg').open,'depth cancelled')
     click('right:render')
     await quote('atlasComposePrompt','prompt','job:compose')
     click('job:splat');click('job:quality:draft')
     await quote('posedImages2Splats','draft','job:goSplat')
     click('job:splat');click('job:quality:refine')
     await quote('posedImages2Splats','refine','job:goSplat')
     click('left:paths');q('.mo-listrow .mo-name').click();await sleep(740)
     await quote('atlasGenerate','video')
   }
   click('job:jobs')
   check(!q('#dlg').textContent.includes('继续原任务')&&!q('#dlg').textContent.includes('重新确认提交'),'cancelled jobs')
   await filmQAEnd({ok:true,rows})
 }catch(e){await filmQAShot('failure');await filmQAEnd({ok:false,rows,failure:String(e)})}
})()
