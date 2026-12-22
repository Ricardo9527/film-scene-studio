// The web bridge normally relays answers through a chat pane. Desktop returns
// the actual choice on the same call. No user chat is injected into the scene.
import {E as store} from './chisel-store-VdnWkLku.js';

function element(parent, tag, text, style) {
  const child=document.createElement(tag);
  if (text!=null) child.textContent=text;
  if (style) Object.assign(child.style,style);
  parent.append(child);
  return child;
}
export function createInteraction(check) {
  const answers=[];
  let active, result;
  function close() {
    active?.close();
    answers.length=0;
    result=undefined;
  }
  function prompt(title,message,choices,multiple,submitText) {
    check();
    const dialog=element(document.body,'dialog',null,{
      width:'min(440px,92vw)',maxHeight:'86vh',overflow:'auto',border:'1px solid #505054',margin:'auto',
      padding:'21px',borderRadius:'13px',color:'#f5f5f5',background:'#27272a',
      font:'14px/1.5 -apple-system, sans-serif',boxShadow:'0 14px 70px #0009',overflowWrap:'anywhere'
    });
    active=dialog;
    dialog.dataset.chiselInteraction='true';
    dialog.setAttribute('aria-label',title);
    element(dialog,'h3',title,{fontSize:'16px',fontWeight:'600'});
    element(dialog,'div',message,{margin:'12px 0',whiteSpace:'pre-wrap'});
    const inputs=choices.map(value=>{
      const row=element(dialog,'label',null,{display:'flex',gap:'10px',padding:'8px 0',alignItems:'center'});
      const input=element(row,'input',null,{appearance:'auto',accentColor:'#fbce60'});
      input.type=multiple?'checkbox':'radio';input.name='chisel-choice';input.value=value;
      element(row,'span',value);
      return input;
    });
    const buttons=element(dialog,'div',null,{display:'flex',justifyContent:'end',gap:'10px',marginTop:'17px'});
    const button={cursor:'pointer',padding:'6px 16px',background:'#424247',borderRadius:'7px'};
    const cancel=element(buttons,'button','取消',button);
    const accept=element(buttons,'button',submitText,{...button,color:'#141414',background:'#f1eee6'});
    const update=()=>{accept.disabled=inputs.length>0&&!inputs.some(i=>i.checked);accept.style.opacity=accept.disabled?'.4':'1'};
    dialog.addEventListener('change',update);update();
    return new Promise((resolve,reject)=>{
      cancel.onclick=()=>dialog.close();
      accept.onclick=()=>dialog.close('accepted');
      dialog.addEventListener('close',()=>{
        if(active===dialog)active=undefined;
        dialog.remove();
        if(dialog.returnValue!=='accepted')return resolve(null);
        try {check();resolve(inputs.filter(i=>i.checked).map(i=>i.value))}
        catch(e){reject(e)}
      },{once:true});
      dialog.showModal();cancel.focus();
    });
  }
  const callbacks={
    userSaid:()=>[...store.getState().agentEntries.filter(e=>e.role==='user'&&!e.automatic).map(e=>e.content),...answers],
    async ask({question,choices,multiple}) {
      const picked=await prompt(multiple?'搭景选择 · 可多选':'搭景选择',question,choices,multiple,'提交');
      if(!picked) throw Error('用户已取消选择。');
      answers.push(...picked);
      result={answers:picked,timedOut:false};
      return result;
    },
    async proposeMemory(note,quote,scope){
      // Chisel checks that quote occurs in an actual user reply before this callback.
      const choice=await prompt(scope==='global'?'保存到全局搭景规则':'保存到当前布景规则',
        '用户原话\n'+quote+'\n\n拟保存的规则\n'+note,[],false,'保存规则');
      if(!choice){result={accepted:false};return result}
      const s=store.getState(),item={id:crypto.randomUUID(),at:new Date().toISOString(),note,quote};
      if(scope==='global')s.setAgentMemory([...s.agentMemory,item]);
      else s.setProjectNotes([...s.projectNotes,item]);
      result={accepted:true,scope,note};return result;
    }
  };
  return {callbacks,close,reset(){result=undefined},response(){return result}};
}
