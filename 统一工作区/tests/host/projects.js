(async()=>{
 const wait=t=>new Promise(r=>setTimeout(r,t)),q=s=>document.querySelector(s),click=a=>q('[data-a="'+a+'"]').click()
 const check=(v,key)=>{if(!v)throw Error(key)}
 const action=async(code,value)=>{
   click(code==='rename'?'pr:menu:scene':'pr:menu:project')
   click('pr:'+code);q('#projectValue').value=value;q('[data-a^="pr:named:"]').click()
   await wait(400)
 }
 try{
   await wait(750)
   q('dialog[open] [data-a=close]')?.click()
   const a=q('.project .trim').innerText.trim(),ws=filmWorkspace
   await action('rename','A1')
   await action('projectNew','B')
   check(ws.pending().length===2,'pending A and B')
   await window.webkit.messageHandlers.workspace.postMessage({op:'cancelNext'})
   check(!(await ws.save()),'cancellation')
   check(ws.pending().length===2,'cancel does not clear')
   const saved=await Promise.all([ws.save(),ws.save()])
   check(saved[0]&&!saved[1],'concurrent save')
   await action('rename','B2')
   check(await ws.save(),'B again')
   click('pr:menu:project')
   const item=[...document.querySelectorAll('#pop [data-a^="pr:project:"]')].find(b=>b.textContent.includes(a))
   item.click();await wait(550);q('dialog[open] [data-a=close]')?.click()
   check(q('.sceneName .trim').innerText.trim()==='A1','return to A: '+q('.sceneName').innerText)
   check(ws.pending().length===1,'B falsely dirty: '+JSON.stringify(ws.pending()))
   check(await ws.save(),'A saved')
   check(!ws.pending().length,'all saved')
   // A clean A -> B -> A switch must not manufacture unsaved edits.
   for(const title of ['B',a]){
     click('pr:menu:project')
     const b=[...document.querySelectorAll('#pop [data-a^="pr:project:"]')].find(b=>b.querySelector('span')?.innerText.trim()===title)
     b.click();await wait(650);q('dialog[open] [data-a=close]')?.click()
     check(!ws.pending().length,'falsely dirty: '+JSON.stringify(ws.pending()))
   }
   const exportAction=q('[data-a^="lib:quick:"]')
   if(exportAction){exportAction.click();await wait(1750)}
   await filmQAShot('projects')
   await filmQAEnd({ok:true,a,exported:!!exportAction,saved})
 }catch(e){await filmQAShot('failure');await filmQAEnd({ok:false,failure:e.message+' '+e.stack})}
})()
