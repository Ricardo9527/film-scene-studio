(async()=>{
 const $=q=>document.querySelector(q),wait=t=>new Promise(resolve=>setTimeout(resolve,t))
 const btn=k=>$('[data-a="'+k+'"]'),checks=[]
 const click=k=>{if(!btn(k)||btn(k).disabled)throw Error(k+' 不可点击');btn(k).click()}
 const ed=k=>click('ma:ed:'+k)
 async function until(label,pass){
  for(let i=0;i<260;i++){
   if(await pass()){checks.push(label);return}
   await wait(80)
  }
  throw Error(label+' '+$('#editStatus')?.textContent+' '+$('#toast')?.textContent)
 }
 async function shot(name){await wait(360);await filmQAShot(name)}
 try{
   await wait(720)
   if(!btn('st:select:02')?.clientWidth)click('toggleLeft')
   click('st:select:02');await wait(620)
   if(!btn('ma:edit:02')?.clientWidth)click('toggleRight')
   click('ma:edit:02')
   await until('单一入口',()=>btn('ma:ed:handoff')&&$('#ma-img')?.width>350)
   if(/本地换色|导出修改包|只换外观|形状与遮挡|多机位同步|预览修改/.test($('.ma-editor-body').innerText))throw Error('出现旧分支')
   await shot('entry')
   ed('full');ed('handoff');await until('模拟草稿',()=>btn('ma:ed:stopWait'))
   ed('stopWait');await until('回到原图',()=>$('#ma-img').width>350)
   const frame=$('#ma-img'),copy=document.createElement('canvas')
   copy.width=frame.width;copy.height=frame.height
   const ctx=copy.getContext('2d');ctx.drawImage(frame,0,0);ctx.fillStyle='#fc0';ctx.fillRect(100,90,50,50)
   const file=new File([await new Promise(r=>copy.toBlob(r))],'已改.png',{type:'image/png'})
   const dt=new DataTransfer();dt.items.add(file)
   $('#ma-photoFile').files=dt.files;$('#ma-photoFile').dispatchEvent(new Event('change',{bubbles:true}))
   await until('导回后选择范围',()=>btn('ma:ed:scope:multi'))
   const panel=$('.ma-ed-right').innerText
   if(panel.indexOf('选区')>panel.indexOf('应用范围')||!btn('ma:ed:compose'))throw Error('选区顺序或当前机位增强')
   await shot('received')
   ed('updateDepth');await until('辅助机位',()=>$('[data-input="ma:ed:reference"]')&&!btn('ma:ed:channel:depth'))
   ed('updateDepth');ed('scope:multi')
   await until('自动投影',()=>$('.ma-list-card .checked'))
   if(!btn('ma:ed:compose'))throw Error('缺少同步增强')
   const other=$('.ma-list-card .checked').dataset.a.split(':').pop()
   ed('item:'+other)
   await until('其他机位直接显示可改的原片遮罩',()=>!$('#ma-mask').hidden&&$('#ma-mask').width===1280&&!btn('ma:ed:view:compare')&&!btn('ma:ed:view:after'))
   await shot('auto-mask')
   ed('full');ed('item:02')
   if(!$('#ma-frame').classList.contains('splitNow'))throw Error('主图未恢复对比')
   ed('regionShrink')
   ed('item:'+other)
   if(!$('#ma-area').textContent.includes('100')||!$('.ma-ed-right').innerText.includes('手动修正'))throw Error('主图更新覆盖手工遮罩')
   ed('include:'+other);ed('item:02');ed('regionShrink')
   if(btn('ma:ed:include:'+other).classList.contains('checked'))throw Error('排除的机位重新加入')
   await shot('project');ed('scope:single')
   ed('applyLocal');await until('直接回工作区',()=>!$('.ma-editor-body'))
   if(!await filmWorkspace.save())throw Error('保存失败')
   await filmQAEnd({ok:true,checks})
 }catch(e){await filmQAShot('failure');await filmQAEnd({ok:false,failure:String(e)+' '+e.stack,checks})}
})()
