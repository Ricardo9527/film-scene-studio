// References use the same per-camera switch as the strip. Visibility of an
// ancestor or Solo can suspend a checked shot without forgetting its choice.
function referenceStatus(api,c,active){
 const {S}=api,a=api.asset(c.asset)
 const effective=active.has(c.id)
 let issue='',restriction=''
 if(!a?.url)issue='照片不可用'
 else if(!a.exr)issue='缺少深度'
 else if(!a.pose||!c.pose)issue='缺少相机标定'
 else if(!S.refs)restriction='参考组已隐藏'
 else if(S.modelSolo?.length)restriction='正在独显白模'
 else if(S.solo&&S.solo!==c.id)restriction='仅显示机位 '+S.solo
 else if(S.closed?.includes(c.batch))restriction='所属批次已隐藏'
 else if(c.enabled&&!effective)issue='当前深度不可用'
 const checked=!!c.enabled&&!issue
 const label=issue||(restriction?(checked?'已勾选':'已停用')+' · '+restriction:effective?'':'已停用')
 return {c,a,checked,effective,disabled:!!(issue||restriction),label}
}
export function createReferenceList(api){
 const {btn,h,icon}=api
 const sessions=new WeakMap()
 let revision=0
 function rows(){
  const active=new Set(api.active().map(f=>f.no))
  return api.S.cams.filter(c=>c.asset).map(c=>referenceStatus(api,c,active))
 }
 const summary=({c,label})=>c.id+'　'+(c.name||'未命名机位')+'　'+(label||'已启用')+(c.locked?'　机位已锁定':'')
 function row(item){
   const {c,a,checked,effective,disabled,label}=item
   const name=c.name||'未命名机位'
   const lock=c.locked?'<span class="refLock" title="机位已锁定，仍可切换参考">'+icon('lock',12)+'</span>':''
   const photo=a?.url?'<img src="'+h(a.url)+'" draggable="false" alt="">':icon('image-off',18)
   return btn('job:toggleRef:'+c.id,
     '<span class="refThumb">'+photo+'</span><span class="refDetails">'+
     '<span class="refTitle"><span class="idx">'+h(c.id)+'</span><span class="trim" title="'+h(name)+'">'+h(name)+'</span>'+lock+'</span>'+
     '<small'+(label?'':' hidden')+'>'+h(label)+'</small></span><i aria-hidden="true" class="switch"></i>',
     '','referenceRow','role="switch" aria-label="'+h(summary(item))+'" aria-checked="'+checked+'" data-ref="'+h(c.id)+'" data-effective="'+effective+'"'+(disabled?' disabled':''))
 }
 function open(){
   const s=api.S,dlg=api.dlg,items=rows()
   const current=dlg.open&&api.dialogKind==='references'&&dlg.querySelector('.referenceList')
   const memo=sessions.get(s)||{scroll:0,focus:null}
   const title='空间参考 · 已启用 '+items.filter(v=>v.effective).length+' / '+items.length
   const note=!items.length?'导入带深度和标定的照片后，可在这里选择参考。':
    !s.refs?'请先在场景物体中显示「空间参考」组。原有勾选已保留。':
    '拍摄、视频和 Splat 共用启用的参考。重拍时会排除目标机位的旧照片。'
   const content=()=>items.map(row).join('')
   if(current){
     const selected=document.activeElement?.dataset.ref
     if(selected)memo.focus=selected
     memo.scroll=current.parentElement.scrollTop
     dlg.querySelector('#dlgTitle').textContent=title
     const buttons=current.querySelectorAll('[data-ref]')
     if(buttons.length===items.length&&items.every(({c,a},i)=>buttons[i].dataset.ref===c.id&&buttons[i].querySelector('.trim').textContent===(c.name||'未命名机位')&&!!buttons[i].querySelector('.refLock')===!!c.locked&&buttons[i].querySelector('img')?.getAttribute('src')===a?.url)){
       // Keep the original button and image in place while the count updates.
       items.forEach((v,i)=>{
        const el=buttons[i],status=el.querySelector('small')
        el.setAttribute('aria-checked',String(v.checked))
        el.setAttribute('aria-label',summary(v))
        el.dataset.effective=String(v.effective)
        el.disabled=v.disabled
        status.hidden=!v.label
        status.textContent=v.label
       })
     }else current.innerHTML=content()
     dlg.querySelector('.referenceNote').textContent=note
   }else{
     api.showDialog('references',title,'<div class="referenceList" role="group" aria-label="场景照片">'+content()+'</div>'+
       '<p class="note referenceNote">'+h(note)+'</p>',btn('pr:import','导入…'),'referenceDialog')
     dlg.querySelector('#dlgTitle').setAttribute('aria-live','polite')
     const body=dlg.querySelector('.dlgBody')
     body.addEventListener('scroll',()=>memo.scroll=body.scrollTop,{passive:true})
     body.addEventListener('focusin',e=>{if(e.target.dataset.ref)memo.focus=e.target.dataset.ref})
     sessions.set(s,memo)
   }
   const focus=Array.from(dlg.querySelectorAll('[data-ref]')).find(b=>b.dataset.ref===memo.focus)
   if(focus&&!focus.disabled)focus.focus({preventScroll:true})
   dlg.querySelector('.dlgBody').scrollTop=memo.scroll
   revision++
 }
 function toggle(id){
   if(api.dialogKind!=='references'||!api.dlg.open)return
   const item=rows().find(v=>v.c.id===id)
   if(!item||item.disabled)return
   const memo=sessions.get(api.S)
   if(memo)memo.focus=id
   const prev=revision
   api.studio.action('st:eye:'+id)
   if(prev===revision&&api.dialogKind==='references')open()
 }
 return {open,toggle}
}
