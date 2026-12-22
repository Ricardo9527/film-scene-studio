import {editorControl,controlSections,validateControl} from '../Web/ChiselOriginal/assets/editor-control-schema.mjs';
// Same stdio / per-call service discovery split as Film Space Desktop.
import * as studioAdapter from './studio.mjs';
import {onSceneRead,reviewBlockout,reviewFields,reviewDescription} from './blockout-review.mjs';
import { alignmentSources, previewAlignment } from './alignment-preview.mjs';
import { createInterface } from 'node:readline';
import { connect } from 'node:net';
import { homedir, tmpdir } from 'node:os';
import { join, resolve, basename } from 'node:path';
import { fileURLToPath } from 'node:url';
import { readFile, lstat, mkdtemp, writeFile, rm } from 'node:fs/promises';
import { execFile, spawn } from 'node:child_process';
import { promisify } from 'node:util';
import {chiselEdits, chiselActions, chiselPreview, checkChiselEdits, checkChiselPreview}
  from '../Web/ChiselOriginal/assets/chisel-mcp-schema.mjs';
const run = promisify(execFile);
const app = fileURLToPath(new URL('../../../',import.meta.url));
const variant = 'studio';
const adapterVersion = '1.12.0';
const windows = process.platform==='win32';
const descriptor = process.env.FILM_SCENE_SERVICE_FILE || (windows
  ? join(process.env.APPDATA || join(homedir(),'AppData','Roaming'),'Film Scene Studio','MCP','studio-service.json')
  : join(homedir(),'Library/Application Support/Film Scene/MCP/studio-service.json'));
const localPath = file => typeof file==='string' && !file.includes('\0') &&
  (windows ? /^[a-z]:[\\/][^:]*$/i.test(file) : file.startsWith('/')&&!file.startsWith('//'));
const string = {type:'string',minLength:1}, bool = {type:'boolean'}, number = {type:'number'};
const index = {type:'integer',minimum:0}, vector = {type:'array',items:number,minItems:3,maxItems:3};
const indices = {type:'array',items:index,minItems:1,uniqueItems:true};
const enumOf = (...values) => ({type:'string',enum:values});
const revision = {type:'string',description:'Fresh top-level revision from get_film_scene_project. Bound to the active app, project and session.'};
const edit = {revision};
const paid = { ...edit,confirmPaid:{type:'boolean',enum:[true],description:'Quote estimatedCredits from get_film_scene_project before asking for explicit approval.'}};
const positiveNumber = {type:'number',exclusiveMinimum:0,maximum:1};
const rectangle = {
  type:'object',additionalProperties:false,required:['x','y','width','height'],
  properties:{x:{type:'number',minimum:0,maximum:1},y:{type:'number',minimum:0,maximum:1},width:positiveNumber,height:positiveNumber}
};
const skill = new URL('./skills/film-scene/',import.meta.url);
const localEditSkill = new URL('local-edit.md',skill);
async function editGuide() {
  const markdown = await readFile(localEditSkill,'utf8');
  return markdown.replace(/^---\r?\n[\s\S]*?\r?\n---\r?\n/, '').trim();
}
const tools = [];
function tool(name,description,properties={},required=[],readOnly=false,destructive=false,cloud=false) {
  tools.push({name,description,inputSchema:{type:'object',properties,required,additionalProperties:false},
    annotations:{readOnlyHint:readOnly,destructiveHint:destructive,openWorldHint:cloud}});
}
tool('get_film_scene_service_status','Check the local desktop service, app variant and adapter capabilities without opening a window.',{},[],true);
tool('open_film_scene','Explicitly open or focus Film Scene. Optional absolute .filmscene path when launching.',{path:string});
tool('get_film_scene_project','Read the current project, sessions and revision. A live Chisel session reports active.workspace="original", saved archive availability, and, after the first frame, the current scene revision, dirty flag and undo/redo state. For Viewfinder, read references, cameras, coverage, caption and jobs. An absolute .filmscene path reads saved metadata offline.',{path:string},[],true);
tool('open_film_scene_session','Open an existing Chisel or Viewfinder session from the project home screen, or pass sessionID="home" to return home. Saves the active scene or camera before leaving.',{...edit,sessionID:string},['revision','sessionID']);
tool('create_film_scene_chisel','Create and open an empty Chisel scene in the original editor from the current project home. Uses local storage.',{...edit,name:string},['revision','name']);
tool('prepare_film_scene_blockout','Before creating any scene geometry, explicitly select photo (match a reference), text (no photo constraints), or style (appearance only). Photo: send path first to quote or reuse project depth. Show estimatedCredits. Only after explicit approval repeat the same path and returned referenceID with confirmPaid:true and latest revision. A ready response includes calibration, samples and the Reference camera ID. Use referenceID to reopen cached data. For a ready photo, call review_film_scene_blockout source then plan before adding geometry. Do not reinterpret failed photo work as text or style. Create named groups before geometry.',{
  ...edit,mode:enumOf('photo','text','style'),path:string,referenceID:string,
  asset:enumOf('original','crop','linear','raw','depth'),
  confirmPaid:{type:'boolean',description:'Explicit user approval for the matching quoted photograph only.'},
  confirmModeChange:{type:'boolean',description:'Only when the user explicitly switches an existing photo task to text or style.'},
},['revision','mode'],false,false,true);
tool('review_film_scene_blockout',reviewDescription,{...edit,...reviewFields},['revision','action']);
tool('get_film_scene_chisel','Read the live editable Chisel nodes, world positions, camera targets, path points, timing channels, keyed values and preview pose. On photo blockouts a full read after populating all planned groups includes a one-time layoutReview. Set review:true to check even when groups are missing. Use selectedOnly or nodeIDs to read a subset. Returns the fresh top-level revision for edits.',{selectedOnly:bool,review:{type:'boolean',description:'Include trial counters for this live Chisel binding and repeat Forma candidates at final review.'},nodeIDs:{type:'array',items:string,uniqueItems:true}},[],true);
tool('get_film_scene_chisel_controls','Discover active Chisel controls, actual values, ranges and options. Use properties for current selection, modeling for shape and architectural presets, viewport, look, picture, scene or video.',{section:enumOf(...controlSections)},[],true);
tool('control_film_scene_chisel','Operate one validated Chisel control from the matching section. Use selected node IDs for properties. prepareImageRender only opens a native confirmation countdown. No payment approval or arbitrary script execution.',{...edit,operation:editorControl},['revision','operation']);
tool('edit_film_scene_chisel','Call prepare_film_scene_blockout before creating geometry. Create a named createGroup first, then set parentID on each model to its ID or @ref in the same undoable batch. Use setShapeParameters with native keys from shapeParameters, or edit construction, curves, symmetry, instances, booleans, terrain and vegetation. Create, arrange, group or transform objects, build walls and openings, edit cameras and animation. Positions use world XYZ metres, Y up, angles in degrees. Use ref and @ref within a batch. createProcedural builds a named Forma-Pipe model (Z up). updateProcedural retains the node ID and placement; set convertPrimitive:true and supply source to refine a primitive. Submit undo, redo or confirmed removeObject alone.',{...edit,operations:chiselEdits},['revision','operations']);
const dimension={type:'integer',minimum:1};
tool('capture_film_scene_camera_layers','Capture without moving the viewport. Returns a local manifest, geometry RGB, linear camera-Z float32 metres, validity mask, ID PNG and object mapping. Use iterationID to align to a saved render pose and include the local reference image. Supply both dimensions or omit both for 1280×720.',{...edit,cameraID:string,iterationID:string,width:dimension,height:dimension},['revision','cameraID'],true);
tool('import_film_scene_chisel_glb','Import one self-contained .glb from an absolute path into a prepared scene. Supply the parentID of a named group. Optional world XYZ position in meters. The file is embedded in the project and supports native undo; no cloud services.',{...edit,path:string,position:vector,parentID:string},['revision','path','parentID']);
tool('preview_film_scene_chisel','Seek, play or pause one Chisel camera path in the live local viewport. Seek to a zero-based frame and optionally set capture:true for a PNG. This is local playback.',{...edit,...chiselPreview.properties},['revision',...chiselPreview.required]);
tool('capture_film_scene_chisel','Return a PNG from the current original Chisel workspace with its project, session and scene revision. Wait for ready and for any pending save to settle.',{},[],true);
tool('capture_film_scene_view','Return the live viewport PNG and current camera/coverage. Requires open Viewfinder.',{},[],true);
tool('move_film_scene_camera','Smoothly move the live camera. Set position and/or look-at target in world coordinates, vertical FOV in degrees and roll in radians. Or recall a reference by index, or show all.',{...edit,action:enumOf('lookAt','recall','showAll'),position:vector,target:vector,roll:number,fov:{...number,minimum:10,maximum:120},index},['revision','action']);
tool('edit_film_scene_frames','Show, hide or delete selected reference indices, or move one reference using RUB position and xyzw quaternion. Delete requires confirmDelete. Undo/redo use the app history.',{...edit,action:enumOf('show','hide','delete','pose','undo','redo'),indices,position:vector,quaternion:{...vector,minItems:4,maxItems:4},confirmDelete:bool},['revision','action'],false,true);
const alignmentModes=['group','individual','ground'];
const frameNumbers={type:'array',items:dimension,minItems:1,uniqueItems:true};
const landmarkPoint={type:'object',additionalProperties:false,required:['frameNumber','x','y'],
  properties:{frameNumber:dimension,x:{...number,minimum:0},y:{...number,minimum:0}}};
const landmark={type:'object',additionalProperties:false,required:['label','points'],
  properties:{label:string,holdout:{...bool,description:'Reserve this point for independent evaluation only.'},
    points:{type:'array',items:landmarkPoint,minItems:2}}};
const alignmentRevision={...revision,minLength:1};
tool('get_film_scene_alignment_sources','Inspect original Viewfinder reference photos in requested order, with camera parameters and pixel dimensions. Use one-based frameNumbers. Identify the same physical landmarks across moving and fixed photos for preview_film_scene_alignment.',
  {revision:alignmentRevision,frameNumbers},['revision','frameNumbers'],true);
tool('preview_film_scene_alignment','Preview a local Viewfinder camera alignment without editing. Use disjoint one-based moving/fixed lists and uniquely labeled landmarks. Each landmark needs moving and fixed observations in full-size pixel coordinates (top left 0,0, x right, y down). Supply at least 3 distinct training landmarks with valid depths and reserve separate holdouts. group moves cameras together. individual and ground require at least 2 training landmarks per moving camera. ground also requires groundBounds. Review the offline report, errors and warnings with the user before applying.',
  {revision:alignmentRevision,moving:frameNumbers,fixed:frameNumbers,mode:enumOf(...alignmentModes),
   landmarks:{type:'array',items:landmark,minItems:3},
   groundBounds:{type:'array',items:number,minItems:4,maxItems:4,description:'World [xmin,xmax,zmin,zmax] for the shared ground patch.'}},
  ['revision','moving','fixed','mode','landmarks'],true);
tool('apply_film_scene_alignment','Apply exactly one reviewed Viewfinder preview as a single undoable edit. Only set confirmApply=true after explicit user approval of that preview. Changes to the project require a fresh preview.',
  {revision:alignmentRevision,previewID:string,confirmApply:{type:'boolean',enum:[true]}},['revision','previewID','confirmApply']);
tool('import_film_scene_zip','Append a local Viewfinder ZIP to the active session. No Atlas call.',{...edit,path:string},['revision','path']);
tool('set_film_scene_settings','Set prompt, seed, lock or enhancement. Changing a captioned prompt requires clearCaption=true.',{...edit,prompt:{type:'string'},clearCaption:bool,seed:index,locked:bool,enhance:bool},['revision'],false,true);
tool('generate_film_scene_caption','Paid Atlas scene caption or regeneration. Uses enabled images. Never infer permission.',paid,['revision','confirmPaid'],false,false,true);
tool('render_film_scene_view','Paid Atlas RGBD render of the current camera. Each submission adds one target. Read queue before retrying.',paid,['revision','confirmPaid'],false,false,true);
tool('control_film_scene_job','Remove a target by targetID or discard caption. Resume requires confirmPaid because a new submission may be needed.',{...edit,action:enumOf('removeTarget','discardCaption','resumeCaption','resumeRender'),targetID:string,confirmPaid:bool},['revision','action'],false,true,true);
tool('add_film_scene_photo','Paid Atlas photo positioning. Append a local photo to a calibrated Viewfinder session using its current heading and locked format. Normalized crop origin defaults to center.',{...paid,path:string,cropX:{...number,minimum:0,maximum:1},cropY:{...number,minimum:0,maximum:1}},['revision','confirmPaid','path'],false,false,true);

tool('get_film_scene_edit_source','Start or retrieve a local image edit in the active Viewfinder session. For “edit the third photo” use frameNumber:3 (one-based); use frameName for an exact label, taskID for a handoff, or omit selectors for the selected photo. Returns its full-resolution original, task binding, and the shared editing and handback workflow.',{
  taskID:string,frameNumber:{type:'integer',minimum:1},frameName:string
},[]);
tool('return_film_scene_edit','Load the user-confirmed edited image into the bound photo card’s local edit draft. Optionally supply depth-change rectangles in normalized top-left coordinates. Omitting rectangles leaves manual selection to the user. No Atlas generation or version adoption.',{
  ...edit,taskID:string,path:string,rects:{type:'array',items:rectangle},confirmed:{type:'boolean',enum:[true]}
},['revision','taskID','path','confirmed']);


// Mirror the browser's external bridge. Its script functions stay discoverable
// through chisel_guide instead of adding 98 more top-level tools to the client.
const original = JSON.parse(await readFile(new URL('./chisel-original.json', import.meta.url), 'utf8'));
const originalNames = new Set(original.tools.map(t=>t.name));
const originalWrites = new Set(['run_script','set_plan','answer_errand','ask_user','propose_memory']);
for (const {name,description,inputSchema} of original.tools) {
  const required = [...(inputSchema.required ?? [])];
  if (originalWrites.has(name)) required.push('revision');
  tool(name,description,{...inputSchema.properties,revision},required,
       !originalWrites.has(name),name==='run_script');
}

studioAdapter.configureStudio(tools,string,number);
tools.find(t=>t.name==='prepare_film_scene_blockout').inputSchema.properties.subjects={
  type:'array',items:string,uniqueItems:true,description:'Text or style only. List target objects to get kit and construction suggestions once at planning time.'};
async function originalTool(name,args,signal) {
  if (name==='download' && Object.hasOwn(args,'transfer')) throw Error('No external file transfer in Film Scene.');
  const result=await desktop(name,args,signal);
  const {original:reply,...state}=result;
  if (!Array.isArray(reply?.content)) throw Error('Invalid reply from Chisel.');
  const content=[];
  for(const part of reply.content) {
    if (part.type!=='resource' || !part.resource?.blob) { content.push(part); continue; }
    if (name!=='download') throw Error('Unexpected Chisel resource.');
    const dir=await mkdtemp(join(tmpdir(),'film-scene-export-'));
    const ext=/[.](\w{1,10})$/.exec(part.resource.uri)?.[1] ?? 'bin';
    const file=join(dir,'Chisel.'+ext);
    try {await writeFile(file,Buffer.from(part.resource.blob,'base64'),{mode:0o600,flag:'wx'})}
    catch(error){await rm(dir,{recursive:true,force:true});throw error}
    state.file=file;
    state.mimeType=part.resource.mimeType;
  }
  // Preserve upstream text, errors and PNGs. Include the activation-bound
  // revision in text too, for clients that don't surface structuredContent.
  content.push({type:'text',text:JSON.stringify(state)});
  const resultText=content.find(c=>c.type==='text')?.text;
  return {content,structuredContent:{...state,...resultText?{text:resultText}:{}},...(reply.isError?{isError:true}:{})};
}

function validate(schema,value,key='arguments') {
  if (schema === editorControl) return validateControl(value);
  if (schema === chiselEdits) return checkChiselEdits(value);
  const fail=()=>{throw Error('Invalid '+key)};
  if(schema.anyOf){
    for(const alternative of schema.anyOf) {
      try {validate(alternative,value,key);return} catch {}
    }
    fail();
  }
  if(schema.enum && !schema.enum.includes(value)) fail();
  if(schema.type==='object'){
    if(!value || typeof value!=='object'||Array.isArray(value)) fail();
    for(const k of schema.required??[]) if(!Object.hasOwn(value,k)) throw Error('Missing '+k);
    for(const [k,v] of Object.entries(value)){
      if(!Object.hasOwn(schema.properties??{},k)){
        if(schema.additionalProperties===false) throw Error('Unknown argument '+k);
        continue;
      }
      validate(schema.properties[k],v,k);
    }
  } else if(schema.type==='array'){
    if(!Array.isArray(value)||value.length<schema.minItems||value.length>schema.maxItems||
       (schema.uniqueItems && new Set(value).size!==value.length)) fail();
    value.forEach(v=>validate(schema.items,v,key));
  } else if(schema.type==='integer'||schema.type==='number'){
    if(!Number.isFinite(value)||value<schema.minimum||value>schema.maximum||value<=schema.exclusiveMinimum||
       (schema.type==='integer'&&!Number.isSafeInteger(value))) fail();
  } else if(typeof value!==schema.type||value.length<schema.minLength||value.length>schema.maxLength) fail();
}

async function desktop(name,args,signal) {
  const file=await lstat(descriptor);
  if(!file.isFile() || (!windows && (file.uid!==process.getuid() || (file.mode&0o077)))) throw Error('Unsafe Film Scene service descriptor');
  const d=JSON.parse(await readFile(descriptor,'utf8'));
  if(d.service!=='film-scene-v1'||d.variant!==variant||!Number.isInteger(d.port)||d.port<1||d.port>65535||
     !Number.isInteger(d.pid)||d.pid<1||!d.token||!d.instance) throw Error('Invalid Film Scene service descriptor');
  process.kill(d.pid,0);
  return new Promise((done,fail)=>{
    const socket=connect({host:'127.0.0.1',port:d.port,signal});
    let hello='',verified=false;
    const chunks=[];
    socket.on('error',fail);
    socket.on('data',chunk=>{
      if(verified){chunks.push(chunk);return}
      hello+=chunk.toString('ascii');
      if(! (d.instance+'\n').startsWith(hello)){socket.destroy(Error('Wrong Film Scene instance'));return}
      if(hello.endsWith('\n')){
        verified=true;
        socket.write(d.token+'\n'+JSON.stringify({name,args})+'\n');
      }
    });
    socket.on('end',()=>{
      try{
        const result=JSON.parse(Buffer.concat(chunks).toString());
        if(result.error) throw Error(result.error);
        done(result);
      }catch(error){fail(error)}
    });
  });
}

// Keep large binary layers out of the model context. Every capture gets a private directory.
async function saveLayers(result) {
  const files={rgbPNG:'rgb.png',depthF32:'depth.f32',maskPNG:'valid.png',idPNG:'id.png'};
  const directory=await mkdtemp(join(tmpdir(),'film-scene-layers-'));
  try {
    const info={...result,files};
    if (result.referenceData) {
      const extension = {'image/jpeg':'jpg','image/webp':'webp','image/png':'png'}[result.referenceType];
      if (!extension) throw Error('Unsupported archived reference image');
      files.reference='reference.'+extension;
      await writeFile(join(directory,files.reference),Buffer.from(result.referenceData,'base64'));
      delete info.referenceData;
    }
    for (const [key,file] of Object.entries(files)) {
      if (key==='reference') continue;
      const data=Buffer.from(result[key],'base64');
      if (key==='depthF32' ? data.length!==result.width*result.height*4 :
          data.length<24 || data.readUInt32BE(0)!==0x89504e47 ||
          data.readUInt32BE(16)!==result.width || data.readUInt32BE(20)!==result.height) {
        throw Error('Invalid camera layer '+key);
      }
      await writeFile(join(directory,file),data);
      delete info[key];
    }
    const manifest=join(directory,'manifest.json');
    await writeFile(manifest,JSON.stringify(info,null,2));
    return {...info,directory,manifest};
  } catch(error) {
    await rm(directory,{recursive:true,force:true});
    throw error;
  }
}

async function call(name,args,signal) {
  const spec=tools.find(t=>t.name===name);
  if(!spec) throw Error('Unknown Film Scene tool');
  validate(spec.inputSchema,args);
  if(originalNames.has(name)&&!['capture','check_view'].includes(name)) return originalTool(name,args,signal);
  if(name==='prepare_film_scene_blockout'){
    if(args.mode!=='photo' && (args.confirmPaid || args.path || args.referenceID || args.asset)) throw Error('Only photo mode accepts reference arguments.');
    if(args.confirmPaid && (!args.path || !args.referenceID)) throw Error('QUOTE_REQUIRED: pass the same photo path and referenceID after explicit approval.');
  }
  if (name==='capture_film_scene_camera_layers' && ('width' in args)!==('height' in args))
    throw Error('Specify both width and height.');
  if(name==='preview_film_scene_chisel'){
    const {revision: _revision,...options}=args;
    checkChiselPreview(options);
  }
  if(args.path && !localPath(args.path)) throw Error('Use an absolute local file path.');
  if(name==='get_film_scene_edit_source' && ['taskID','frameNumber','frameName'].filter(key=>key in args).length>1)
    throw Error('Use only one frame selector or taskID.');
  if(name==='return_film_scene_edit' && args.rects?.some(r=>r.x+r.width>1+1e-12 || r.y+r.height>1+1e-12))
    throw Error('Rectangles must fit inside the image.');
  if(name==='control_film_scene_chisel' && ['styleImage','importLUT'].includes(args.operation.action)){
    const path=args.operation.path;
    if(!localPath(path) || !(await lstat(path)).isFile())throw Error('请使用本地常规文件的绝对路径。');
    const name=basename(path);
    const bytes=await readFile(path);
    let file;
    if(args.operation.action==='importLUT'){
      if(!/\.cube$/i.test(name))throw Error('请选择 .cube 调色文件。');
      file={name,data:new TextDecoder('utf-8',{fatal:true}).decode(bytes)};
    }else{
      const type=bytes.subarray(0,8).toString('hex')==='89504e470d0a1a0a'?'image/png':
        bytes.subarray(0,3).toString('hex')==='ffd8ff'?'image/jpeg':
        bytes.toString('ascii',0,4)==='RIFF'&&bytes.toString('ascii',8,12)==='WEBP'?'image/webp':null;
      if(!type)throw Error('风格图需要 PNG、JPEG 或 WebP。');
      file={name,data:bytes.toString('base64'),type};
    }
    args={...args,operation:{...args.operation,path:file}};
  }
  let subjects;
  if(name==='prepare_film_scene_blockout'&&args.subjects){
    if(args.mode==='photo')throw Error('照片任务在 plan 的 regions 和 objects 登记物件。');
    ({subjects,...args}=args);
  }
  args=await studioAdapter.studioFile(name,args);
  let result;
  if(name==='open_film_scene'||(name==='get_film_scene_project'&&args.path)){
    if(args.path&&!args.path.toLowerCase().endsWith('.filmscene')) throw Error('Expected .filmscene');
    if(name==='open_film_scene'){
      if(windows){
        const executable=fileURLToPath(new URL('../../Film Scene Studio.exe',import.meta.url));
        const child=spawn(executable,args.path?[args.path]:[],{stdio:'ignore',detached:true,windowsHide:true});
        await new Promise((ok,fail)=>child.once('spawn',ok).once('error',fail));
        child.unref();
      } else await run('/usr/bin/open',['-a',app,...(args.path?[args.path]:[])],{signal});
      result={launched:true};
    } else if(windows){
      const {default:storage}=await import('./storage.cjs');
      const reader=storage.createStorage();
      try { result=await reader.inspect(args.path) }
      finally { await reader.close() }
    } else {
      const {stdout}=await run(resolve(app,'Contents/MacOS/FilmScene'),['--mcp-inspect',args.path],{signal,maxBuffer:Infinity});
      result=JSON.parse(stdout);
      if(result.error) throw Error(result.error);
    }
  } else {
    try {
      if(name==='review_film_scene_blockout') return await reviewBlockout(args,desktop,signal,true);
      if(name==='get_film_scene_alignment_sources') return await alignmentSources(args,desktop,signal);
      if(name==='preview_film_scene_alignment') result=await previewAlignment(args,desktop,signal);
      else result=await desktop(name,args,signal);
    }
    catch(e){
      if(['ENOENT','ESRCH','ECONNREFUSED'].includes(e.code)){
        if(name==='get_film_scene_service_status') result={running:false};
        else throw Error('Film Scene is offline. Open it first, or read a saved project by path.');
      } else throw e;
    }
  }
  if(name==='get_film_scene_service_status'){
    result.adapter={version:adapterVersion,variant,toolCount:tools.length,blockoutReview:reviewFields.action.enum,alignmentModes,chiselActions,controlActions:editorControl.oneOf.map(o=>o.properties.action.enum[0]),controlSections,
      originalChisel:{tools:[...originalNames],functionCount:original.functions.length,notes:'read_design_note',guide:'chisel_guide'},
      handbook:fileURLToPath(new URL('manual/Chisel原版搭景手册.html',skill)),
      skill:fileURLToPath(new URL('SKILL.md',skill)),localEditWorkflow:fileURLToPath(localEditSkill),
      workflow:fileURLToPath(new URL('blockout.md',skill))};
    if(result.running && (result.variant!==variant || result.expectedAdapter!==adapterVersion))
      result.compatibilityWarning='应用与 MCP 适配器版本或分支不同，请从对应安装包重新连接后核对工具列表。';
  }
  if(name==='prepare_film_scene_blockout'&&result.ready){
    if(subjects?.length)result.modelingGuidance=(await import('./blockout-guidance.mjs')).modelingGuidance(subjects);
    result.next=args.mode==='photo'?'主图用 review_film_scene_blockout 只传 action=source 和最新 revision。辅助照片直接调 get_film_scene_alignment_sources，按 active.cameras[].frameNumber 填 frameNumbers。首次存档可能更新 revision，过期时重读当前工程。':'先查已有资产，按语义建组。验证一个无材质样件的轮廓、结构与接触，再复制。';
  }
  if(result.assetData)await studioAdapter.saveStudioAsset(result);
  if(name==='capture_film_scene_camera_layers') result=await saveLayers(result);
  if(name==='get_film_scene_chisel' && args.review && result.review){
    // Repeated source is an observation, not an automatic promotion. Skip
    // anonymous meshes and linked instances. Never send source in the summary.
    const groups=new Map();
    for (const node of result.nodes){
      const recipe=node.procedural;
      if (!recipe?.source || node.sourceId) continue;
      const key=JSON.stringify([recipe.engineVersion,recipe.source]);
      if (!groups.has(key)) groups.set(key,{nodeIDs:[],variants:new Set()});
      const group=groups.get(key);
      group.nodeIDs.push(node.id);
      group.variants.add(JSON.stringify(Object.entries(recipe.parameters??{}).sort(([a],[b])=>a.localeCompare(b))));
    }
    result.review.reuseCandidates=(await import('./studio-reuse.mjs')).repeatedGroups(result.nodes);
    result.review.formaCandidates=[...groups.values()].filter(g=>g.nodeIDs.length>1)
      .map(g=>({nodeIDs:g.nodeIDs,parameterVariants:g.variants.size}));
  }
  if(name==='get_film_scene_chisel'&&(args.selectedOnly||args.nodeIDs)) {
    const chosen=new Set(args.selectedOnly?result.selection:args.nodeIDs);
    result.nodes=result.nodes.filter(n=>chosen.has(n.id));
    result.paths=result.paths.filter(n=>chosen.has(n.id));
    result.filtered=true;
  }
  if(name==='get_film_scene_edit_source'){
    const {data,...info}=result;
    if(!data || !info.mimeType || !info.taskID) throw Error('Incomplete local edit source.');
    info.editingInstructions=await editGuide();
    info.skillPath=fileURLToPath(localEditSkill);
    return {structuredContent:info,content:[
      {type:'text',text:JSON.stringify(info)}, {type:'image',mimeType:info.mimeType,data}
    ]};
  }
  const extra=name==='get_film_scene_chisel' && await onSceneRead(result,args,desktop,signal,true);
  const {png,pngs,...info}=result;
  const content=[{type:'text',text:JSON.stringify(info)}];
  if(extra) content.push(...extra);
  for(const data of pngs||[])content.push({type:"image",mimeType:"image/png",data});
  if(png) content.push({type:'image',mimeType:'image/png',data:png});
  return {content,structuredContent:info};
}

const requests=new Map();
const send=message=>process.stdout.write(JSON.stringify({jsonrpc:'2.0',...message})+'\n');
const input=createInterface({input:process.stdin,crlfDelay:Infinity});
input.on('close',()=>{for(const c of requests.values()) c.abort()});
input.on('line',async line=>{
  if(!line.trim()) return;
  let msg;
  try{msg=JSON.parse(line)}catch{send({id:null,error:{code:-32700,message:'Parse error'}});return}
  if(!msg||msg.jsonrpc!=='2.0'||typeof msg.method!=='string'){send({id:null,error:{code:-32600,message:'Invalid request'}});return}
  const {id,method,params={}}=msg;
  if(method==='notifications/cancelled'){requests.get(params.requestId)?.abort();return}
  if(!Object.hasOwn(msg,'id')) return;
  const controller=new AbortController();
  requests.set(id,controller);
  try{
    let result;
    if(method==='initialize'){
      const versions=['2025-11-25','2025-06-18','2025-03-26','2024-11-05'];
      result={protocolVersion:versions.includes(params.protocolVersion)?params.protocolVersion:versions[0],
        capabilities:{tools:{listChanged:false}},serverInfo:{name:'film_scene',version:adapterVersion},
        instructions:'Film Scene Studio. Use film_scene for the current project. Check get_film_scene_service_status and get_film_scene_project first. Use the active scene and fresh top-level revision for writes. On a version warning reconnect and read status again. ' +
          'Before modeling read adapter.workflow and call prepare_film_scene_blockout. Reuse calibrated cameraID and EXR for photos. Require ready depth and camera, inspect source and plan before creating groups, then create editable children. Use modelingGuidance and verify a prototype before copying. Plan supporting objects, check gate.inventory and review geometry at each stage before acceptance. ' +
          'For image edits use get_film_scene_edit_source and its workflow. Return only approved drafts. Preview alignment before requesting explicit permission to apply. Quote estimatedCredits before requesting approval for paid actions. Never retry an uncertain submission without checking the queue.'};
    } else if(method==='ping') result={};
    else if(method==='tools/list') result={tools};
    else if(method==='tools/call') result=await call(params.name,params.arguments??{},controller.signal);
    else {send({id,error:{code:-32601,message:'Method not found'}});return}
    if(!controller.signal.aborted) send({id,result});
  }catch(e){if(!controller.signal.aborted) send({id,result:{isError:true,content:[{type:'text',text:String(e.message)}]}})}
  finally{requests.delete(id)}
});
