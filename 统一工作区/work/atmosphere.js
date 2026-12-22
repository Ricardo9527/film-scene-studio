// Two deliberately separate prompts. B never sees user or Atlas text.
import templateA from './seedream-A.txt'
import templateB from './seedream-B.txt'
import {copy} from './core.js'
import {grayDepth,base64,readURL,imageOf,id,fromBytes} from './resources.js'
import {ensureReview,reviewSnapshot} from './media-queue.js'

export function promptFor(phase,brief){
 if(phase==='B')return templateB.trim()
 if(phase!=='A'||!brief?.trim())throw Error('请先填写希望改变的氛围。')
 return templateA.replace('【氛围要求】',()=>brief.trim()).trim()
}
export function fingerprint(c){return JSON.stringify([c.identity,c.asset,c.pose,c.scale??1,c.enabled,c.locked])}
export function sourceStatus(api,c){
 const a=api.asset(c?.asset)
 if(!a?.url||a.kind!=='photo')return '待拍'
 if(!api.allowed(c))return '未启用'
 if(!a.exr||!a.K)return '缺少标定深度'
 if(!(a.K.width>0&&a.K.height>0&&a.width>0&&a.height>0)||Math.abs(a.width/a.height/(a.K.width/a.K.height)-1)>.005)return '画幅不符'
 return ''
}
export async function packet(api,state,phase,ids,revision){
 const inputs={},jobs=[],hero=api.asset(state.choice)
 if(phase==='B'&&(!hero||hero.parentAsset!==state.source))throw Error('请先确认本机位的氛围主图。')
 const prompt=promptFor(phase,state.brief)
 const put=async(k,url)=>{if(!inputs[k])inputs[k]=base64(await readURL(url));return k}
 for(const i of ids){
   const c=api.cam(i),a=api.asset(c?.asset)
   if(!c||sourceStatus(api,c)||state.sign[i]!==fingerprint(c))throw Error('机位 '+i+' 已变化，请重新选择。')
   if(phase==='B'&&i===state.main)throw Error('主图不应再次生成。')
   if(phase==='A'&&i!==state.main)throw Error('主图编号不一致。')
   const f=api.frameFor(c)
   if(!f?.d?.some(z=>z>0&&Number.isFinite(z)))throw Error('机位 '+i+' 没有有效的深度。')
   const rgb=await put('rgb'+i,a.url),depth='depth'+i
   if(!inputs[depth])await put(depth,grayDepth(f.d,f.K.width,f.K.height))
   const refs=phase==='A'?[rgb,depth]:[await put('hero',hero.url),depth,rgb]
   jobs.push({camera:i,refs,width:a.width,height:a.height,resume:phase==='B'?state.errors?.['B:'+i]?.task||null:null})
 }
 if(!jobs.length)throw Error('请选择目标机位。')
 return {phase,prompt,revision,resolution:state.resolution,jobs,inputs}
}
export function candidate(api,c,render,phase,prompt,site){
 const original=api.asset(c.asset)
 const {width,height}=render
 if(!width||!height||Math.abs(width/height/(original.width/original.height)-1)>.005)throw Error('返回画幅不同，不能沿用原标定。')
 return {kind:'photo',camID:c.id,identity:c.identity,scene:api.S.id,sceneName:api.S.name,
   pose:copy(c.pose),K:copy(original.K),exr:original.exr,confidence:original.confidence,
   depthURL:original.depthURL,depthSource:'沿用原机位 · '+c.id,placementScale:c.scale??1,
   width,height,url:render.url,ext:render.ext,name:c.name||c.id,
   parentAsset:c.asset,source:site.model+' · '+(phase==='A'?'氛围主图':'整场换景'),
   prompt,operation:render.task,seedreamPhase:phase}
}
const fresh=(api,main)=>({main:main.id,source:main.asset,brief:'',resolution:'2K',count:1,
  step:'edit',dest:'new',name:api.S.name+' · 换景',selected:[],sign:{[main.id]:fingerprint(main)},
  results:{},heroes:[],errors:{},choice:null,compare:50})
export default function createAtmosphere(api,ed){
 const {h,btn,sel,row,gap,asset,cam,toastMsg}=api
 const drafts=()=>api.project.atmosphere??={}
 let timed=null
 let state=null,site={},busy=false,message='',generation=0
 const live=()=>api.dialogKind==='atmosphere'&&state===drafts()[api.S.id]
 const action=(name,text,primary=false,off=false)=>btn('ma:sky:'+name,text,'',primary?'primary':'sub',busy||off?'disabled':'')
 const note=text=>'<p class="skyHint">'+h(text)+'</p>'
 const option=(key,label,items,value)=>sel('ma:sky:'+key,label,items,value).replace('<select','<select '+(busy?'disabled':''))
 const input=(key,label,value)=>'<input aria-label="'+label+'" data-input="ma:sky:'+key+'" value="'+h(value)+'" '+(busy?'disabled':'')+'>'
 const hero=()=>asset(state.choice)
 const photos=()=>api.S.cams.filter(c=>asset(c.asset)?.kind==='photo')
 const eligible=()=>photos().filter(c=>c.id!==state.main&&!sourceStatus(api,c))
 const remaining=()=>state.selected.filter(i=>!state.results[i])
 const errors=phase=>Object.entries(state.errors).filter(([k])=>k.startsWith(phase+':'))
 if(typeof window!=='undefined')window.filmSeedreamStatus=text=>{
   if(busy&&live()){
     const status=api.$('#skyStatus')
     if(status)status.textContent=text
   }else if(api.dialogKind==='ma-edit'){
     const status=api.$('#editStatus');if(status)status.textContent=text
   }
 }
 const feedback=text=>{message=text;const n=api.$('#skyStatus');if(n)n.textContent=message}
 const label=c=>c.id+'　'+(c.name||'')
 function display(){
   if(!live())return
   const s=state,source=asset(s.source),selected=hero(),batch=s.step==='batch',main=cam(s.main)
   const photo=(a,alt)=>a?.url?'<img src="'+h(a.url)+'" alt="'+h(alt)+'">':''
   const compare=photo(source,'机位原图')+(selected?'<div style="clip-path:inset(0 0 0 '+s.compare+'%)">'+photo(selected,'氛围候选')+'</div>':'')
   const preview='<div class="skyPreview"><div class="skyStage"><div class="skyPicture" style="aspect-ratio:'+source.width+'/'+source.height+'">'+compare+
     (selected?'<i style="left:'+s.compare+'%"></i><input aria-label="原图与候选分割位置" type="range" min="0" max="100" data-range="ma:sky:compare" value="'+s.compare+'">':'')+
     '</div></div><div class="skyCaption"><span>'+h(label(main))+'</span>'+gap+(selected?'左 · 原图　 /　 右 · 所选主图':'主图原片')+'</div>'+
     (s.heroes.length?'<div class="skyStrip">'+[s.source,...s.heroes].map((k,i)=>'<button class="'+((s.choice||s.source)===k?'on':'')+'" data-a="ma:sky:pick:'+i+'" '+(busy||batch?'disabled':'')+'>'+photo(asset(k),'')+'<span>'+(i?'候选 '+i:'原图')+'</span></button>').join('')+'</div>':'')+'</div>'
   const provider='<section class="skyProvider"><div><strong>'+h(site.name||'Seedream 5.5')+'</strong>'+note(site.model||'请配置服务地址、模型和密钥')+(site.endpoint?note(new URL(site.endpoint).host):'')+'</div>'+gap+action('settings','站点设置')+'</section>'
   let panel,foot
   if(!batch){
     panel='<h3>制作氛围主图</h3>'+row('主机位',option('main','主机位',photos().map(c=>[c.id,label(c)+(sourceStatus(api,c)?' · '+sourceStatus(api,c):'')]),s.main))+
       note(sourceStatus(api,main)||'保留此机位原始构图和深度，只改变光照、色彩与环境氛围。')+
       '<label class="skyLabel">氛围要求<textarea data-input="ma:sky:brief" placeholder="例如，入夜后的雨巷，灯笼倒映在石板路上" '+(busy?'disabled':'')+'>'+h(s.brief)+'</textarea></label>'+
       action('enhance','Atlas 增强提示词 · 20 积分',false,!api.atlas)+
       row('分辨率',option('resolution','分辨率',['1K','2K','3K','4K'].map(v=>[v,v]),s.resolution))+
       row('候选数量',option('count','候选数量',[1,2,4].map(v=>[v,v+' 张']),s.count))+
       note('点击生成会发送原图、灰度深度图和氛围要求。每张单独计费，由所选站点结算。')
     foot=action('manual','手动导回整场照片')+gap+action('generate',(s.heroes.length?'重新生成主图':'生成氛围主图')+' · '+s.count+' 张',!selected,!!sourceStatus(api,main))+
       (s.choice?action('confirm','确认主图',true):'')
   }else{
     const todo=remaining(),done=Object.keys(s.results).length,query=todo.filter(i=>s.errors['B:'+i]?.task).length
     panel='<h3>同步其他机位</h3>'+note('勾选要换景的机位。每个机位使用已选主图、自己的深度图和原片。')+
       '<div class="skyList">'+api.S.cams.map(c=>{
         const id=c.id,reason=sourceStatus(api,c),isMain=id===s.main,ok=s.results[id]
         const status=isMain?'主图':reason|| (ok?'已返回':s.errors['B:'+id]?.task?'待续查':s.errors['B:'+id]?'待处理':'')
         return '<label><input type="checkbox" aria-label="参与机位 '+id+'" data-input="ma:sky:cam:'+id+'" '+(isMain||s.selected.includes(id)?'checked ':'')+(reason||isMain||busy||ok?'disabled':'')+'>'+photo(asset(ok||c.asset),'')+'<span>'+h(label(c))+'</span><small>'+h(status)+'</small></label>'
       }).join('')+'</div>'+
       note('已返回 '+done+' 张，待处理 '+todo.length+' 张。'+s.resolution+' · 费用以所选站点为准。未勾选的机位保持原样。')
     foot=action('back','返回主图')+gap+
       (todo.length?action('sync',query===todo.length?'继续查询 '+query+' 张':query?'生成 '+(todo.length-query)+' 张，查询 '+query+' 张':'生成 '+todo.length+' 张',true):'')+
       (done||!todo.length?action('review',todo.length?'查看已完成图片':'查看结果',!todo.length):'')
   }
   const issues=errors(batch?'B':'A').map(([k,e])=>(batch?k.split(':')[1]:'主图')+' · '+e.text+(e.task?(batch?' · 继续查询原任务':' · 请先核对任务 '+e.task):'')).join('　')
   api.$('.skyContent').innerHTML='<div class="skyGrid">'+preview+'<aside>'+provider+panel+'</aside></div><div class="skyFoot">'+'<p id="skyStatus" role="status">'+h(message||issues||(timed?.elapsedMs!=null?'生成完成':''))+'</p>'+(api.jobClock?.html?.(timed)||'')+foot+'</div>'
 }
 function guard(){
   if(!live()||state.sign[state.main]!==fingerprint(cam(state.main)))throw Error('主机位已变化，请重新打开。')
 }
 async function refreshProfile(){
   if(!live()||busy)return
   const token=generation
   try{
     const info=await api.seedream.profile()
     if(live()&&token===generation&&site.revision!==info.revision&&!busy){
       site=info;message='';display()
     }
   }catch(err){if(live())feedback(err.message)}
 }
 if(typeof window!=='undefined'&&api.seedream)window.addEventListener('focus',refreshProfile)
 function pickMain(i){
   const c=cam(i)
   if(!asset(c?.asset))return
   state=drafts()[api.S.id]=fresh(api,c);message='';display()
 }
 async function open(i){
   const token=++generation,scene=api.S
   const c=cam(i)?.asset?cam(i):photos()[0]
   if(!c)return toastMsg('请先选择已拍照片。')
   let old=drafts()[scene.id]
   if(!old||!cam(old.main)||old.sign[old.main]!==fingerprint(cam(old.main))||!asset(old.source))old=drafts()[scene.id]=fresh(api,c)
   state=old;timed=null;site={};message='';busy=false
   if(state.step==='batch'){
     for(const i of state.selected){
       if(!cam(i)||sourceStatus(api,cam(i))||fingerprint(cam(i))!==state.sign[i]){
         state.step='edit'
         message='来源机位有变化，请重新确认主图。'
         break
       }
     }
   }
   api.showDialog('atmosphere','整场换景','<div class="skyContent"></div>','','skyDialog')
   display()
   try{
     const info=await api.seedream.profile()
     if(generation===token&&live()&&!busy){site=info;display()}
   }catch(err){if(live())feedback(err.message)}
 }
 async function enhance(){
   const s=state,a=asset(s.source)
   if(!s.brief.trim())throw Error('先填写需要增强的氛围要求。')
   if(!api.startReplacementPrompt)throw Error('当前环境未接入 Atlas。')
   let photo=a
   if(a.ext!=='png'){
     const img=await imageOf(a),canvas=document.createElement('canvas')
     canvas.width=a.width;canvas.height=a.height;canvas.getContext('2d').drawImage(img,0,0)
     const file=await new Promise(resolve=>canvas.toBlob(resolve,'image/png'))
     if(!file)throw Error('原片转换失败。')
     photo=api.addAsset({kind:'photo',ext:'png',name:a.name+' · 提示参考',scene:api.S.id,sceneName:api.S.name,url:URL.createObjectURL(file),width:a.width,height:a.height,source:'氛围提示参考',parentAsset:a.id})
   }
   guard();s.promptRequest=crypto.randomUUID()
   await api.startReplacementPrompt({purpose:'atmosphere',request:s.promptRequest,main:s.main,edited:photo.id,prompt:s.brief.trim()},job=>{timed=job;display()})
 }
 api.receiveAtmospherePrompt=({project,job})=>{
   const s=project.atmosphere?.[job.scene]
   if(s?.promptRequest===job.request&&s.brief.trim()===job.prompt){
     s.brief=job.text;delete s.promptRequest
     if(s===state&&live())display()
   }else toastMsg('增强结果已存入生成记录。')
 }
 function proceed(){
   guard()
   if(!hero())throw Error('请选择一张氛围候选。')
   const newHero=state.batchHero!==state.choice
   if(newHero){
      state.results={};state.errors={};delete state.resultsRevision
      state.batchHero=state.choice
   }
   state.confirmedBrief=hero().prompt
   state.resolution=hero().seedreamSize||state.resolution
   state.step='batch'
   const targets=eligible()
   state.selected=targets.filter(c=>newHero||state.selected.includes(c.id)).map(c=>c.id)
   for(const c of targets){
     if(state.sign[c.id]!==fingerprint(c)){
       delete state.results[c.id]
       delete state.errors['B:'+c.id]
     }
     state.sign[c.id]=fingerprint(c)
   }
 }
 async function run(phase){
   guard()
   const project=api.project,scene=api.S,s=state
   const ids=phase==='A'?Array(s.count).fill(s.main):remaining()
   if(phase==='A'&&!s.brief.trim())throw Error('请先填写希望改变的氛围。')
   if(!site.revision)throw Error('请先打开站点设置。')
   if(phase==='B'&&s.batchHero!==s.choice)throw Error('请先重新确认主图。')
   if(phase==='B'&&s.resultsRevision&&s.resultsRevision!==site.revision&&errors('B').some(([,err])=>err.task))throw Error('站点已改变，无法跨站查询原任务。请切回原站点或仅复核已完成的结果。')
   const fresh=phase==='A'?ids.length:ids.filter(i=>!s.errors['B:'+i]?.task).length
   const timer=timed=api.jobClock?.begin?.(phase==='A'?'生成氛围主图':fresh?'换景同步':'换景续查',ids.length+' 张')
   display()
   try{
   const approval=await api.seedream.authorize?.(phase,ids,site.revision,s.resolution,fresh)
   const body=await packet(api,s,phase,ids,site.revision)
   body.approval=approval
   guard()
   const response=await api.seedream.generate(body,project,scene)
   if(!live()||state!==s||api.project!==project||api.S!==scene)throw Error('场景已切换，已停止回填。')
   if(!response)return
   if(!Array.isArray(response)||response.length!==ids.length)throw Error('站点结果数量不符，请检查任务记录。')
   feedback('正在读取返回的图片…')
   const group=id('world')
   const issues=[]
   if(phase==='A')for(const k of Object.keys(s.errors))if(k.startsWith('A:'))delete s.errors[k]
   for(const [index,entry] of response.entries()){
     const i=ids[index],key=phase+':'+(phase==='A'?index:i)
     let url
     try{
       if(entry.camera!==i||entry.error||!entry.bytes)throw Error(entry.error||'站点响应与请求不匹配。')
       if(!cam(i)||project!==api.project||scene!==api.S||fingerprint(cam(i))!==s.sign[i])throw Error('机位已变化，停止回填。')
       url=fromBytes(entry.bytes,entry.mime)
       const img=await imageOf({url})
       const data=candidate(api,cam(i),{url,task:entry.task,width:img.naturalWidth,height:img.naturalHeight,ext:entry.mime==='image/jpeg'?'jpg':entry.mime.split('/')[1]},phase,s.brief,site)
       const added=api.addAsset({...data,seedreamSize:s.resolution,editGroup:group},project)
       delete s.errors[key]
       if(phase==='A'){s.heroes.push(added.id);s.choice=added.id}
       else s.results[i]=added.id
     }catch(err){
       if(url)URL.revokeObjectURL(url)
       const text=err.message
       s.errors[key]={task:entry.retryable?null:entry.task,text}
       issues.push(i+' · '+text)
     }
   }
   if(phase==='B')s.resultsRevision=site.revision
   api.jobClock?.end?.(timer,issues.length===ids.length?'失败':issues.length?'部分失败':'已完成')
   feedback('正在保存结果…')
   if(api.persistAtlas&&!await api.persistAtlas(project))issues.push('结果在内存中，请保存工程。')
   message=issues.join('　')
   }finally{api.jobClock?.end?.(timer,'未完成')}
 }
 async function review(){
   guard()
   const s=state,scene=api.S
   if(!s.name.trim())s.name=scene.name+' · 换景'
   const main=hero()
   if(!main)throw Error('主图已被移除。')
   const jobs=[s.main,...s.selected.filter(i=>s.results[i])].map(i=>{
     const c=cam(i),a=asset(i===s.main?s.choice:s.results[i])
     if(!c||s.sign[i]!==fingerprint(c)||!a?.url||a.parentAsset!==c.asset)throw Error('来源机位或候选发生变化。')
     return {item:{id:i,asset:asset(c.asset),pick:api.editTransfer?'yes':'pending'},candidate:a}
   })
   const record=ensureReview(api,{timed,main:s.main,id:s.main,label:'整场换景',mode:'world',kind:'color',light:scene.light,seed:scene.seed,
      locked:scene.locked,prompt:s.confirmedBrief||s.brief,dest:s.dest,destName:s.name.trim(),snapshot:reviewSnapshot(scene),candidates:jobs})
   delete drafts()[scene.id];busy=false;api.closeDialog()
   await ed.resumeReview({reviewID:record.reviewID,project:api.project.id,scene:scene.id})
 }
 async function dispatch(code){
   if(!live()||busy)return
   const [,,op,k]=code.split(':')
   message=''
   try{
     if(op==='pick'){
       state.choice=+k?state.heroes[+k-1]:null
       if(hero()){state.brief=hero().prompt;state.resolution=hero().seedreamSize||state.resolution}
     }
     if(op==='confirm')proceed()
     if(op==='back')state.step='edit'
     if(op==='manual'){const i=state.main;api.closeDialog();return ed.edit(i,'world')}
     if(op==='review')return await review()
     if(['settings','enhance','generate','sync'].includes(op)){
       if(op!=='settings')timed=null
       busy=true;message=op==='enhance'?'正在增强氛围要求…':op==='settings'?'正在配置站点…':'正在准备图片和保存工程…';display()
       if(op==='settings')site=await api.seedream.profile(true)
       else if(op==='enhance')await enhance()
       else {
         await run(op==='generate'?'A':'B')
         if(op==='sync'&&live()&&!remaining().length&&!message)return await review()
       }
       if(message.startsWith('正在'))message=''
     }
   }catch(err){message=err.message||'操作未完成。'}
   finally{busy=false;if(live())display()}
 }
 function onInput(el,e){
   if(!live()||busy)return
   const [,,k,i]=(el.dataset.input||el.dataset.range||'').split(':')
   if(k==='main'&&e.type==='change'){
     const prior=state.brief
     pickMain(el.value)
     state.brief=prior;display();return
   }
   if(k==='cam'){
     if(e.type!=='change')return
     state.selected=state.selected.filter(v=>v!==i);if(el.checked)state.selected.push(i)
     display();return
   }
   if(k==='compare'){
     state.compare=+el.value
     api.$('.skyPicture div').style.clipPath='inset(0 0 0 '+state.compare+'%)'
     api.$('.skyPicture i').style.left=state.compare+'%';return
   }
   if(['name','brief','count','dest','resolution'].includes(k)){
     state[k]=k==='count'?Number(el.value):el.value
     if(['dest','count'].includes(k)&&e.type==='change')display()
   }
 }
 return {open,action:dispatch,input:onInput,get busy(){return busy},closing(){generation++;state=null},references:(a,s)=>{
   const d=api.project.atmosphere?.[s.id]
   return !!d&&[d.source,...d.heroes,...Object.values(d.results)].includes(a.id)
 }}
}
