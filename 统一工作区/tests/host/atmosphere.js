(async()=>{
 const $=q=>document.querySelector(q),wait=t=>new Promise(resolve=>setTimeout(resolve,t))
 const btn=k=>$('[data-a="'+k+'"]'),checks=[]
 const click=k=>{if(!btn(k)||btn(k).disabled)throw Error(k+' 不可点击');btn(k).click()}
 const sky=k=>click('ma:sky:'+k)
 async function until(label,pass){
  for(let i=0;i<600;i++){
   if(await pass()){checks.push(label);return}
   await wait(80)
  }
  throw Error(label+' '+$('#skyStatus')?.textContent)
 }
 async function shot(name){await wait(360);await filmQAShot(name)}
 try{
   await wait(760);click('pr:menu:scene');click('pr:switch:day');await wait(920)
   if(!btn('st:select:05')?.clientWidth)click('toggleLeft')
   click('st:select:05');await wait(540);click('pr:menu:scene');click('pr:world')
   await until('主图入口',()=>btn('ma:sky:generate')&&!btn('ma:sky:generate').disabled&&$('.skyProvider')?.innerText.includes('离线验证'))
   sky('generate');await until('要求非空',()=>$('#skyStatus').innerText.includes('填写'))
   const text=$('[data-input="ma:sky:brief"]')
   text.value='雨后试验，山谷入夜，灯笼亮起。';text.dispatchEvent(new Event('input',{bubbles:true}))
   await shot('brief');sky('generate')
   await until('生成计时',()=>$('.skyFoot [data-job-time]'))
   await until('主图收到',()=>btn('ma:sky:confirm')&&!btn('ma:sky:confirm').disabled);await shot('main')
   sky('confirm')
   await until('四张目标',()=>btn('ma:sky:sync')?.innerText.includes('4'));await shot('targets')
   sky('sync');await until('单张中断',()=>$('#skyStatus').innerText.includes('中断')&&!btn('ma:sky:sync').disabled);await shot('failed')
   sky('sync');await until('自动进入结果',()=>btn('ma:ed:regenerate')&&!btn('ma:ed:regenerate').disabled)
   const apply=n=>btn('ma:ed:finish')?.innerText.includes('应用 '+n+' 张')
   if(!$('.ma-ed-footer [data-job-time]'))throw Error('缺少同步用时')
   if(!apply(5)||$('.ma-ed-footer').querySelectorAll('button').length!==1)throw Error('结果操作不明确')
   click('ma:ed:select:01');click('ma:ed:item:01')
   if(!apply(4))throw Error('计数错误')
   await shot('choose')
   click('ma:ed:regenerate')
   await until('仅重做01',()=>apply(5)&&$('#editStatus')?.innerText.includes('生成完成'))
   if(!$('.ma-ed-footer [data-job-time]')||$('.ma-ed-footer').innerText.includes('换景重做'))throw Error('缺少重做用时')
   click('ma:ed:select:02')
   $('.ma-editor [data-a="close"]').click()
   await until('关闭保留',()=>!$('.ma-editor-body'))
   click('job:jobs')
   const resume=$('[data-a^="job:review:"]')
   if(!resume)throw Error('缺少恢复入口')
   resume.click()
   await until('恢复勾选',()=>apply(4))
   click('ma:ed:all')
   if(!apply(5))throw Error('全选')
   await shot('apply')
   click('ma:ed:finish')
   await until('新建场景',()=>$('.sceneName')?.textContent.includes('换景')&&document.querySelectorAll('#strip [data-tile]').length===5)
   await shot('result')
   if(!await filmWorkspace.save())throw Error('写入工程失败')
   checks.push('保存完成')
   await filmQAEnd({ok:true,checks})
 }catch(e){await filmQAShot('failure');await filmQAEnd({ok:false,failure:String(e)+' '+e.stack,checks})}
})()
