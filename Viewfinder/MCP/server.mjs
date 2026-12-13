// Same stdio / per-call service discovery split as Film Space Desktop.
import { createInterface } from 'node:readline';
import { connect } from 'node:net';
import { homedir } from 'node:os';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { readFile, lstat } from 'node:fs/promises';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import {isAbsolute, dirname} from 'node:path';
import {spawn} from 'node:child_process';
const variant='windows',descriptor=process.env.FILM_SCENE_SERVICE_FILE||join(process.platform==='win32'?process.env.APPDATA:join(homedir(),'Library/Application Support'),'Film Scene Viewfinder','MCP','service.json');
import seedCodec from './seed.cjs';const {parseSeeds}=seedCodec;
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
const localEditSkill = new URL('./skills/film-scene-local-edit/SKILL.md',import.meta.url);
async function editGuide() {
  const markdown = await readFile(localEditSkill,'utf8');
  return markdown.replace(/^---\r?\n[\s\S]*?\r?\n---\r?\n/, '').trim();
}
const tools = [];
function tool(name,description,properties={},required=[],readOnly=false,destructive=false,cloud=false) {
  tools.push({name,description,inputSchema:{type:'object',properties,required,additionalProperties:false},
    annotations:{readOnlyHint:readOnly,destructiveHint:destructive,openWorldHint:cloud}});
}
tool('get_film_scene_service_status','Check the local desktop service without opening a window.',{},[],true);
tool('open_film_scene','Explicitly open or focus Film Scene. Optional absolute .filmscene path when launching.',{path:string});
tool('get_film_scene_project','Read the current project, sessions and revision. For Viewfinder, read references, cameras, coverage, caption and jobs. An absolute .filmscene path reads saved metadata offline.',{path:string},[],true);
tool('open_film_scene_session','Open an existing Viewfinder session from the project home screen, or pass sessionID="home" to return home. Saves the active scene or camera before leaving.',{...edit,sessionID:string},['revision','sessionID']);






tool('capture_film_scene_view','Return the live viewport PNG and current camera/coverage. Requires open Viewfinder.',{},[],true);
tool('move_film_scene_camera','Smoothly move the live camera. Set position and/or look-at target in world coordinates, vertical FOV in degrees and roll in radians. Or recall a reference by index, or show all.',{...edit,action:enumOf('lookAt','recall','showAll'),position:vector,target:vector,roll:number,fov:{...number,minimum:10,maximum:120},index},['revision','action']);
tool('edit_film_scene_frames','Show, hide or delete selected reference indices, or move one reference using RUB position and xyzw quaternion. Delete requires confirmDelete. Undo/redo use the app history.',{...edit,action:enumOf('show','hide','delete','pose','undo','redo'),indices,position:vector,quaternion:{...vector,minItems:4,maxItems:4},confirmDelete:bool},['revision','action'],false,true);
tool('import_film_scene_zip','Append a local Viewfinder ZIP to the active session. No Atlas call.',{...edit,path:string},['revision','path']);
tool('set_film_scene_settings','Set prompt, seed, lock or enhancement. Changing a captioned prompt requires clearCaption=true.',{...edit,prompt:{type:'string'},clearCaption:bool,seed:{anyOf:[index,{type:'string',pattern:'^[0-9]{1,19}$'}],description:'Use a decimal string above 9007199254740991.'},locked:bool,enhance:bool},['revision'],false,true);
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


function validate(schema,value,key='arguments') {

  const fail=()=>{throw Error('Invalid '+key)};
  if(key==='seed'&&schema.anyOf) {
    if(typeof value==='number'&&Number.isSafeInteger(value)&&value>=0)return;
    if(typeof value==='string'&&/^[0-9]{1,19}$/.test(value)&&BigInt(value)<=9223372036854775807n)return;
    fail();
  }
  if(schema.enum && !schema.enum.includes(value)) fail();
  if(schema.type==='object'){
    if(!value || typeof value!=='object'||Array.isArray(value)) fail();
    for(const k of schema.required) if(!Object.hasOwn(value,k)) throw Error('Missing '+k);
    for(const [k,v] of Object.entries(value)){
      if(!Object.hasOwn(schema.properties,k)) throw Error('Unknown argument '+k);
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
  if(!file.isFile() || process.platform!=='win32' && (file.uid!==process.getuid() || (file.mode&0o077))) throw Error('Unsafe Film Scene service descriptor');
  const d=JSON.parse(await readFile(descriptor,'utf8'));
  if(d.service!=='film-scene-v1'||!Number.isInteger(d.port)||d.port<1||d.port>65535||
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

async function call(name,args,signal) {
  const spec=tools.find(t=>t.name===name);
  if(!spec) throw Error('Unknown Film Scene tool');
  validate(spec.inputSchema,args);
  if(args.path && (!isAbsolute(args.path)||args.path.includes('\0'))) throw Error('Use an absolute local file path.');
  if(name==='get_film_scene_edit_source' && ['taskID','frameNumber','frameName'].filter(key=>key in args).length>1)
    throw Error('Use only one frame selector or taskID.');
  if(name==='return_film_scene_edit' && args.rects?.some(r=>r.x+r.width>1+1e-12 || r.y+r.height>1+1e-12))
    throw Error('Rectangles must fit inside the image.');
  let result;
  if((name==='open_film_scene'||name==='get_film_scene_project')&&args.path&&!args.path.toLowerCase().endsWith('.filmscene'))throw Error('Expected .filmscene');
  if(name==='open_film_scene'){
    if(!args.path){
      try{result=await desktop(name,args,signal)}
      catch(error){if(!['ENOENT','ESRCH','ECONNREFUSED'].includes(error.code))throw error}
    }
    if(!result){
    const folder=dirname(fileURLToPath(import.meta.url));
    const exe=process.env.FILM_SCENE_EXECUTABLE||resolve(folder,process.platform==='win32'?'../../Film Scene Viewfinder.exe':'../../MacOS/Film Scene Viewfinder');
    const env={...process.env};
    delete env.ELECTRON_RUN_AS_NODE;
    const child=spawn(exe,args.path?[args.path]:[],{env,detached:true,stdio:'ignore',windowsHide:false});
    await new Promise((ok,fail)=>{child.once('error',fail);child.once('spawn',ok)});
    child.unref();result={launched:true};
    }
  }else if(name==='get_film_scene_project'&&args.path){
    const {default:inspect}=await import('./inspect.cjs');
    result=inspect.offline(args.path);
  }else{
    try{result=await desktop(name,args,signal)}
    catch(e){
      if(!['ENOENT','ESRCH','ECONNREFUSED'].includes(e.code)) throw e;
      if(name!=='get_film_scene_service_status')throw Error('Open Film Scene Viewfinder first, or supply a project path for offline inspection.');
      result={running:false}
    }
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
  const {png,...info}=result;
  const content=[{type:'text',text:JSON.stringify(info)}];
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
  try{msg=parseSeeds(line)}catch{send({id:null,error:{code:-32700,message:'Parse error'}});return}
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
        capabilities:{tools:{listChanged:false}},serverInfo:{name:variant === 'ui' ? 'film-scene-ui' : 'film-scene',version:'1.2.0'},
        instructions:(variant === 'ui' ? 'This adapter targets the Film Scene UI trial. ' : 'This adapter targets Film Scene Viewfinder for Windows. ') +
          'Check get_film_scene_service_status for the running app version and variant before editing. For a local photo edit or a handoff taskID, use get_film_scene_edit_source to obtain the original and built-in workflow, then return_film_scene_edit for a confirmed draft. Read get_film_scene_project before mutations. Pass the fresh top-level revision on each mutation. A seek with capture=true returns a PNG. Wait for ready before Viewfinder camera operations. Use capture_film_scene_view after moving. Show estimatedCredits from the current session before seeking authorization. Only submit paid Atlas actions when explicitly authorized. Never retry an uncertain submission without reading the queue.'};
    } else if(method==='ping') result={};
    else if(method==='tools/list') result={tools};
    else if(method==='tools/call') result=await call(params.name,params.arguments??{},controller.signal);
    else {send({id,error:{code:-32601,message:'Method not found'}});return}
    if(!controller.signal.aborted) send({id,result});
  }catch(e){if(!controller.signal.aborted) send({id,result:{isError:true,content:[{type:'text',text:String(e.message)}]}})}
  finally{requests.delete(id)}
});
