// Local shell operations use exactly the callbacks available to the user.
// Only the allowlisted action + validated arguments leave this module.
import {controlActions,controlSections,validateControl} from './editor-control-schema.mjs';
import {constructionCatalog} from './construction-actions.mjs';
import {applyBlockout} from './blockout-actions.mjs';
import {requireGroupedModel,validateGroupName} from './agent-groups.mjs';
import {shapeDraft,describeShape} from './native-shape-actions.mjs';
import {shapeSpecs} from './native-shape-schema.mjs';
import {describeLook,setLook} from './look-controls.mjs';
import {chiselActions} from './chisel-mcp-schema.mjs';

function requireValue(test,message='参数与当前控件不匹配。') { if (!test) throw Error(message); }
function numeric(value,min,max) {
  requireValue(Number.isFinite(value) && !(value<min || value>max),'数值超出控件范围。');
  return value;
}
function toggle(value){ requireValue(typeof value==='boolean'); return value; }
function choice(value,values){ requireValue(values.includes(value)); return value; }
const safeData=value=>JSON.parse(JSON.stringify(value, (key,v)=>
  typeof v==='string' && /^(data:|blob:|https?:)/i.test(v) ? undefined : v));
function lookup(nodes,id) {
  const n=nodes.find(n=>n.id===id);
  requireValue(n,'未找到指定节点。');
  return n;
}
function canEdit(state, ids) {
  for(const id of ids) {
    let node=lookup(state.nodes,id);
    const seen=new Set();
    while(node) {
      requireValue(!node.locked && !seen.has(node.id),'物体或其父级已锁定，或层级无效。');
      seen.add(node.id);
      node=node.parentId?lookup(state.nodes,node.parentId):null;
    }
  }
}
const viewOptions={
  'blueprint.line':['setBlueprintLineOpacity',0,1], 'blueprint.hidden':['setBlueprintHiddenLineOpacity',0,1],
  'blueprint.colors':['setBlueprintColors'], 'geometry.etching':['setGeometryLook',0,1,'etching'],
  'geometry.brightness':['setGeometryLook',0,1,'brightness'], 'geometry.rimContrast':['setGeometryLook',0,1,'rimContrast'],
  'geometry.visible':['setGeometryLines',0,1,'visible'],'geometry.hidden':['setGeometryLines',0,1,'hidden'],
  'geometry.lineTaper':['setLineTaper'],'geometry.depthFade':['setDepthFade',0,1],
  'geometry.outerWidth':['setLineWidths',.5,4,'outer'],'geometry.innerWidth':['setLineWidths',.5,4,'inner'],
  'geometry.hiddenWidth':['setLineWidths',.5,4,'hidden'],'geometry.extend':['setLineExtend',null,null,'on'],
  'geometry.extendOutline':['setLineExtend',null,null,'outlineOnly'],'geometry.extendLength':['setLineExtend',2,400,'distance'],
  'geometry.minLength':['setLineExtend',0,200,'minLength'],
  'splat.opacity':['setSplatOpacity',0,1],ground:['setGroundSurface'],framing:['setPictureViewfinder'],
  collisions:['setWalkCollisions'],handleSize:['setCameraUiScale',.25,2],
  fillHover:['setFillHover'],hoverIntensity:['setFillHoverIntensity',0,2],curveDetail:['setCurveDetail',.5,2],hoverOutline:['setHoverOutline'],
  outlineThroughObjects:['setOutlineThroughObjects'],alphaCutouts:['setAlphaCutouts'],
  flySpeed:['nav',.5,40],walkSpeed:['nav',.5,20],walkHeight:['nav',.5,3],walkJumpHeight:['nav',.1,5],
  fov:['areaE',20,160],warpStrength:['areaE',.01,1],turn:['areaE',-1,1],gridFixed:['areaE',.000001,100000],
  gridRung:['areaE',0,6],roll:['roll',-180,180],pipScale:['setPipRenderScale',.5,1],
};
for(const type of ['mesh','splat','blueprint'])for(const field of ['grid','contour']) {
  if(type==='splat'&&field==='contour')continue;
  viewOptions[type+'.'+field]=['layer',0,1,field];
}
const nativeSettings=s=>s.settings.filter(x=>/^setting\.(gizmo|viewMode|navigation|viewport)\./.test(x.id));
function modeling() {
  const shapes={};
  for(const shape of shapeSpecs.addShape.properties.shape.enum) {
    const item=shapeDraft({shape,position:[0,0,0]});
    const {shapeParameters,shapePresets}=describeShape(item,[item]);
    shapes[shape]={parameters:shapeParameters,presets:shapePresets};
  }
  return {shapes,...constructionCatalog};
}
function snapshotFor(section,state,s) {
  switch(section) {
    case 'summary':return {sections:controlSections,controlActions,chiselActions,cameras:s.cameras,
      currentIteration:s.render?.iterationId,path:state.flythroughPathId,source:s.source,readout:window.filmSceneShell.readout()};
    case 'modeling':return modeling();
    case 'properties':return {properties:s.props,custom:s.custom};
    case 'viewport':{
      const {look,...viewport}=s.viewport;
      return {viewport,settings:nativeSettings(s),navigation:s.navigation,projection:s.projection,
        source:s.source,blueprint:s.blueprint,pipOpen:s.pipOpen,pose:window.filmSceneShell.run('currentAgentView'),readout:window.filmSceneShell.readout(),
        controls:Object.fromEntries(Object.entries(viewOptions).map(([key,[,min,max]])=>[key,min==null?'boolean':{min,max}]))};
    }
    case 'scene':return {scene:s.scene,add:s.add,editing:s.editing};
    case 'picture':return {render:s.render,cameras:s.cameras,iterations:s.iterations,
      inspectingResult:s.inspectingResult,snapshot:state.snapshotPrefs,results:s.output,options:s.areaH};
    case 'video':return {video:s.video,path:s.path,details:s.videoJ};
    case 'look':return describeLook(s);
    default:throw Error('未知检查区。');
  }
}
export function describeControls(section,state) {
  const s=window.filmSceneShell.snapshot();
  requireValue(s.ready,'请等待工作区就绪。');
  return safeData({mode:s.mode,selection:state.selectedIds,section,...snapshotFor(section,state,s)});
}
async function property(op,s,state,run,hooks) {
  const {ids,key,value,axis,operation='value',index}=op;
  requireValue(JSON.stringify(ids)===JSON.stringify(state.selectedIds),'选区已改变，请重新读取属性。');
  canEdit(state,ids);
  function fields(rows) {
    return (rows??[]).flatMap(row=>row.dimmed?[]:[...row.fields,...fields(row.sections)]);
  }
  const f=fields(s.props?.sections).find(item=>item.key===key);
  requireValue(f&&!f.disabled && f.kind!=='readonly','当前选区没有此可写字段。');
  if (['mirror','radialAxis','pathArray','radialCount','pathCount','pathSpacing','pathMode','pathSkinRows'].includes(f.id)
      && operation!=='clear' && value!==false && !(Array.isArray(value)&&!value.length)) {
    for (const id of ids) requireGroupedModel(state.nodes,lookup(state.nodes,id));
  }
  if (f.id==='name' && ids.some(id=>lookup(state.nodes,id).kind==='group')) validateGroupName(value);
  if(op.action==='customField') {
    const spec=s.custom?.[key];
    requireValue(spec && f.kind==='custom');
    const send=(...args)=>run('customField',key,operation,...args);
    if (spec.type==='projection'&&operation==='projection') return send(choice(value,spec.options.map(x=>x.value)));
    if (spec.type==='inset'&&operation==='inset') return send(toggle(value));
    if (spec.type==='scale'&&operation==='step') return send(choice(value,[-1,1]));
    if (spec.type==='offset'&&operation==='offset') return send(numeric(value));
    if (spec.type==='inset'&&operation==='depth'&&spec.on&&spec.depth) {
      numeric(value,spec.depth.min,spec.depth.max);send(value,false);return send(value,true);
    }
    if (spec.type==='curve'&&operation==='curve') {
      requireValue(Array.isArray(value)&&value.length>=2);
      value.forEach(({x,y},i)=>{numeric(x,0,1);numeric(y,0,1);if(i)requireValue(x>value[i-1].x)});
      send(value,false);return send(value,true);
    }
    if(spec.type==='radiusRows'&&['radius','position'].includes(operation)){
      const field=spec.rows.find(row=>row.index===index)?.[operation];
      requireValue(field);numeric(value,field.min,field.max);send(index,value,false);return send(index,value,true);
    }
    throw Error('该自定义属性需使用对应的建模动作。');
  }
  const send=(method,...args)=>run('prop',key,method,...args);
  if(operation!=='value'){
    if(operation==='clear'){requireValue(f.clearable||f.kind==='nodeRef'); return send('clear')}
    requireValue(({clip:f.clip,enabled:f.enabled!=null,alt:f.toggle,toggle:f.kind==='optionalText'})[operation]);
    return send(operation,toggle(value));
  }
  const args=[value];
  switch(f.kind) {
    case 'number':case 'slider':numeric(value,f.min,f.max);break;
    case 'vector':
      requireValue(Number.isInteger(axis)&&axis<f.value.length);
      numeric(value,f.min,f.max);args.unshift(axis);break;
    case 'range':case 'numberPair':
      requireValue(Array.isArray(value)&&value.length===2);
      value.forEach(v=>numeric(v,f.min,f.max)); if(f.kind==='range')requireValue(value[0]<=value[1]);break;
    case 'select':case 'segmented':choice(value,f.options.map(o=>o.value));break;
    case 'axisRow':case 'toggles':
      requireValue(Array.isArray(value)&&new Set(value).size===value.length);
      if(f.kind==='axisRow'&&!f.multiple)requireValue(value.length<=1);
      value.forEach(v=>choice(v,f.options.map(o=>o.value)));break;
    case 'toggle':toggle(value);break;
    case 'text':case 'optionalText':requireValue(typeof value==='string');break;
    default:throw Error('请使用对应的专用操作。');
  }
  if(f.kind!=='optionalText')send('change',...args);
  if(f.hasCommit) {
    // Original sliders queue their preview. Commit after the same intervening
    // render as the native property inspector, otherwise it sees the old value.
    hooks.edits?.settleLiveEdit?.();
    await new Promise(r=>setTimeout(r,0));
    requireValue(JSON.stringify(window.filmSceneShell.snapshot().selection)===JSON.stringify(ids),'选区已变化。');
    send('commit',...args);
  }
}
function viewport(op,s,run) {
  const {key,value}=op;
  requireValue(Object.hasOwn(viewOptions,key),'该视口设置未开放。');
  const [name,min,max,field]=viewOptions[key];
  if(min==null)toggle(value);else numeric(value,min,max);
  if(key==='pipScale')choice(value,[.5,.75,1]);
  if(key==='gridRung')requireValue(Number.isInteger(value)&&value<s.viewport.gridSize.rungs.length);
  if(key==='turn')requireValue(s.viewport.isometric.on&&Math.abs(value)===1);
  if(key==='warpStrength')choice(s.projection,['panini','fisheye']);
  if(name==='layer')return run('set','setViewLayer',key.split('.')[0],{[field]:value});
  if(name==='nav')return run('navSetting',key,value);
  if(name==='areaE')return run('areaE',key,value);
  if(name==='roll')return run('cameraRoll',value);
  return run('set',name,field?{[field]:value}:value);
}

async function timeline(op,s,state,run) {
  const {key,value:v,rowID,frames}=op, t=s.video;
  requireValue(t && t.pathId===op.pathID && t.frames,'请先打开对应的视频路径。');
  if(!['mode','loop','frame','step','endpoint','keyJump','selectKeys','selectAll','clearSelection','selectRange','graph','frameCamera','selectTarget','copyKeys'].includes(key)){
    canEdit(state,[t.pathId]);
    requireValue(!t.playing&&!t.pathLocked,'请先暂停播放并解除路径锁定。');
  }
  const row=()=>{requireValue(t.rows.some(r=>r.id===rowID),'轨道 ID 已失效。');return rowID};
  const frame=f=>{requireValue(Number.isInteger(f));return numeric(f,0,t.frames-1)};
  switch(key){
    case 'mode':return run('vMode',choice(v,['editPath','pointOfView']));
    case 'loop':return run('vRepeat',toggle(v));
    case 'autoKey':return run('vAutoKey',toggle(v));
    case 'frame':return run('vFrame',frame(v));
    case 'step':requireValue(Number.isSafeInteger(v));return run('vStep',v);
    case 'endpoint':return run('vEndpoint',choice(v,[-1,1]));
    case 'keyJump':return run('vKeyJump',choice(v,[-1,1]));
    case 'composition':return run('vComposition',choice(v,['center','left','right']));
    case 'lens':return run('vLens',numeric(v,.1));
    case 'recordAll':case 'recordChanges':return run(key);
    case 'keyFromView':return run('vKeyFromView',frame(v));
    case 'frameCamera':return run('vFrameCamera');
    case 'selectTarget':requireValue(t.hasTarget);return run('vSelectTarget');
    case 'graph':return run('vGraph',v===false?null:choice(v,Object.keys(t.units)));
    case 'keyAt':return run('vKeyAt',row(),frame(v),false);
    case 'trackEnabled':return run('vEnabled',row(),toggle(v));
    case 'selectKeys':requireValue(frames);return run('vSelect',row(),frames.map(frame),false);
    case 'selectRange':requireValue(frames?.length===2);return run('vBox',[row()],frame(frames[0]),frame(frames[1]),false);
    case 'selectAll':return run('vSelectAll',rowID?row():null);
    case 'clearSelection':return run('vClearSelection');
    case 'pasteKeys':requireValue(t.copied);return run('vPaste');
    default:requireValue(t.selection.length>0,'请先选中关键帧。');
  }
  switch(key){
    case 'copyKeys':return run('vCopy');
    case 'reverseKeys':return run('vReverse');
    case 'ease':return run('vEase',choice(v,t.eases));
    case 'moveKeys':{
      requireValue(Number.isInteger(v)&&v!==0);
      const range=run('vDragStart');
      requireValue(range,'没有可移动的关键帧。');
      try{numeric(v,range.min,range.max);run('vDrag',v);return run('vDragEnd',true)}
      catch(e){run('vDragEnd',false);throw e}
    }
    default:throw Error('未知时间线操作。');
  }
}

async function perform(op,s,state,run,hooks) {
  const {action,id,value,key}=op;
  const camera=id=>{requireValue(lookup(state.nodes,id).kind==='camera','请选择相机。');return id};
  const iteration=id=>{requireValue(state.iterations.some(it=>it.id===id),'未找到版本。');return id};
  const requireCurrent=()=>requireValue(op.iterationID===s.render.iterationId && !s.render.running,'版本已改变或正在渲染。');
  switch(action){
    case 'select':op.ids.forEach(x=>lookup(state.nodes,x));return run('treeSelect',op.ids,op.ids.at(-1));
    case 'selectAll':case 'resetView':case 'togglePip':return run(action);
    case 'frameSelection':requireValue(state.selectedIds.length>0,'请先选中物体。');return run(action);
    case 'mode':return run('mode',value);
    case 'source':requireValue(value!=='splat'||s.hasSplat,'尚无可用 Splat。');return run('command','setting.viewMode.'+value);
    case 'viewSetting':{
      const setting=nativeSettings(s).find(x=>x.id===key);
      requireValue(setting,'请选择当前可用的视图设置。');
      if(typeof setting.on==='boolean'){if(setting.on===toggle(op.on))return}
      else requireValue(op.on===undefined);
      return run('command',key);
    }
    case 'axisView':return run('numpad',value,op.opposite);
    case 'projection':return run('projection',value);
    case 'geometryPreset':return run('areaE','geometryPreset',value);
    case 'resetGeometry':return run('areaE','geometryReset');
    case 'viewport':return viewport(op,s,run);
    case 'property':case 'customField':return property(op,s,state,run,hooks);
    case 'recallCamera':case 'previewCamera':return run(action,camera(id));
    case 'leaveCamera':return run('leaveStandIn');
    case 'captureCamera':return run('addCamera');
    case 'restoreCameraPose':canEdit(state,[camera(id)]);return run('viewRestorePose',id);
    case 'selectIteration':return run('selectIteration',iteration(id));
    case 'forkIteration':return run('outputFork',iteration(id));
    case 'newIteration':return run(action);
    case 'picture':{
      requireCurrent();
      switch(key) {
        case 'prompt': {
          const {compose,promptMax}=s.areaH;
          requireValue(typeof value==='string');
          requireValue(compose?.active || compose?.longOriginal || value.length<=promptMax,'普通提示词最多 800 字。');
          return run('promptText',value,op.iterationID);
        }
        case 'seed':requireValue(Number.isSafeInteger(value));return run('seedSet',numeric(value,0,2147483647));
        case 'adherence':return run('adherence',choice(value,s.render.adherenceSteps));
        case 'model':return run('model',choice(value,s.render.models.map(x=>x.value)));
      }
      break;
    }
    case 'snapshot':return run('snapshotPref',key,numeric(value,0,key==='blur'?20:100));
    case 'inspectResult':requireValue(s.mode==='picture' && run('inspectResult',iteration(op.iterationID),camera(op.cameraID)),'请先进入图片模式并选择有成图的机位。');return;
    case 'closeResult':return run('closeResultInspection');
    case 'look':return setLook(op,s,run);
    case 'openPath':
      requireValue(lookup(state.nodes,id).role==='flythroughPath','需要运镜路径。');
      if (s.inspectingResult) run('closeResultInspection');
      state.setFlythroughPlaying(false);
      if (!state.flythroughOpen) state.setWorkflowMode('video');
      return run('vPathOpen',id);
    case 'timeline':return timeline(op,s,state,run);
    case 'moveView':{
      requireValue(s.mode!=='video'&&!s.inspectingResult&&!s.isometric,'请先退出运镜、成图或等轴测模式。');
      const {target,position,roll=0,fov=s.viewport.fov}=op;
      numeric(roll,-180,180);numeric(fov,5,160);
      requireValue(Math.hypot(...target.map((x,i)=>x-position[i]))>1e-6,'目标点不能与机位重合。');
      return run('moveAgentView',position,target,fov,roll);
    }
    case 'scope':return run('scope',value);
    case 'addEmptyGroup': {
      const workspace=hooks.workspace?.();
      requireValue(workspace?.ready && workspace.commitAgent && hooks.edits?.mcpCommit &&
        !state.flythroughPlaying && !state.flythroughPreview && !state.flythroughKeyGhost,'请先结束当前编辑。');
      const added=[];
      const id=applyBlockout({...op,action:'createGroup'},{
        nodes:state.nodes,resolveID:value=>value,replace:n=>added.push(n),
      });
      await workspace.commitAgent([...state.nodes,...added],
        [{type:'addNodes',nodes:added,index:state.nodes.length}],hooks.edits.mcpCommit);
      run('treeSelect',[id],id);
      return id;
    }
    case 'cameraPlacement':{
      const actionID='add.camera.'+({auto:'autoPlace',hero:'autoHero',panosphere:'panosphere'})[value];
      requireValue(s.add.some(item=>item.id===actionID),'此模式没有相应的相机工具。');
      if(op.count!=null) {
        requireValue(value==='auto' && op.count>=1 && op.count<=s.scene.autoPlaceMax,'相机数量超出当前可放置范围。');
        run('autoPlaceCount',op.count);
      }
      return run('command',actionID);
    }
    case 'snapshotLayer':return run('snapshotLayer',key,value);
    case 'updateCameraFromView':
      requireValue(s.output?.lookingThrough?.id===camera(op.cameraID),'请先关联目标相机取景。');
      canEdit(state,[op.cameraID]);return run('updateLocation');
    case 'clearStyleImage':requireCurrent();return run('clearStyleRef');
    case 'styleImage':case 'importLUT':{
      if(action==='styleImage')requireCurrent();
      const file=op.path;
      if(action==='importLUT')return run('areaE','look.lutImport',file.name,file.data);
      return run('styleRef',file.data,file.name,file.type);
    }
    case 'resultOptions':{
      requireCurrent();
      switch(key){
        case 'filter':return run('set','setIterationOutputFilter',choice(value,['all','views','flythrough','splat']));
        case 'newestFirst':return run('set','setIterationsNewestFirst',toggle(value));
        case 'thumbnail':requireValue(!value||s.output?.ran,'此版本没有可用图片。');return run('outputThumbnail',toggle(value));
        case 'splatVersion':return run('splatVersion',choice(value,s.output.splat.versions.map(v=>v.at)));
        case 'depthToggle':requireValue(value===true);return run('depthToggle',camera(op.cameraID));
        case 'thumbnailSource':return run('viewThumbSource',camera(op.cameraID),choice(value,['result','depth']));
      }
      break;
    }
    case 'pathPoint':{
      const point=lookup(state.nodes,op.id);
      requireValue(s.video?.pathId===op.pathID&&point.kind==='curvePoint'&&point.parentId===op.pathID,'请选择当前路径的控制点。');
      if(op.operation!=='select')canEdit(state,[point.id]);
      return run('jPoint',op.operation,point.id);
    }
    case 'exportView':return run('viewDownload',iteration(op.iterationID),camera(op.cameraID),op.kind);
    case 'export':
      if(op.kind==='allImages'||op.kind==='splat')return run('outputAction',op.kind==='splat'?'downloadSplat':'downloadAllImages');
      return run(({scene:'exportScene',glb:'downloadGlb',images:'exportImages',video:'exportVideo'})[op.kind]);
    case 'prepareImageRender':{
      requireCurrent();
      requireValue(s.mode==='picture' && state.confirmPaidRuns && !s.render.confirming && !s.render.blocked,
        '需进入图片模式，开启费用确认并确保没有阻塞或待确认任务。');
      // Never call a second press, even if a countdown expired between reading and writing.
      return run('prepareImageReview',op.target,op.target==='camera'?camera(op.cameraID):null);
    }
    case 'cancelPreparation':requireValue(['render','renderEmpty','renderCamera'].includes(s.render.confirmKind));return run('cancelPaid');
  }
  throw Error('未支持的编辑器动作。');
}

export async function runControl(op,state,hooks,store) {
  if (op.action==='styleImage'||op.action==='importLUT') {
    requireValue(typeof op.path?.name==='string'&&typeof op.path.data==='string','请使用本地适配器读取素材。');
    validateControl({...op,path:op.path.name});
  } else validateControl(op);
  const shell=window.filmSceneShell, before=shell.snapshot();
  requireValue(before.ready && !shell.readout()?.modalOpen && !state.nodeAdd && !state.pathAdd &&
    !state.placing && !state.windowAdd && !state.flythroughDraw && !state.flythroughWalk && !state.flythroughCapture,
    '请先结束当前编辑或关闭弹窗。');
  const reply=await perform(op,before,state,(...args)=>shell.run(...args),hooks);
  // Allow the React descriptor, native controls and any queued commit to observe the same selection.
  await new Promise(resolve=>setTimeout(resolve,0));
  const after=shell.snapshot();
  return safeData({action:op.action,mode:after.mode,selection:store.getState().selectedIds,
    ...(typeof reply==='string'||typeof reply==='number'||typeof reply==='boolean'?{result:reply}:{}),
    ...(op.action==='prepareImageRender'?{awaitingNativeConfirmation:true,quote:after.render.price}:{}),
    ...(after.render?.iterationId?{iterationID:after.render.iterationId}:{})});
}
