import {readFile,lstat,mkdtemp,writeFile} from 'node:fs/promises'
import {tmpdir} from 'node:os'
import {join,basename,extname} from 'node:path'

export function configureStudio(tools,string,number){
 const tool=name=>tools.find(t=>t.name===name)
 const review=tool('review_film_scene_blockout')
 review.description=review.description.replace('each label exactly once','each primary photo region label exactly once')
 review.description+=' Studio checks every region and camera at check. Plan relations per region and use objects for additional off-camera groups without pixel boxes. Read modelingGuidance for new categories before building. Inspect gate.issues before accepting. Only use userChoice for explicit user decisions, confirmed locally in Studio.'
 const fields=review.inputSchema.properties
 fields.regions.items.properties.relations={type:'array',description:'Each pair uses stable IDs or unique names. Use [] only for an independent object. Missing declarations keep the plan in draft.',items:{
  type:'object',additionalProperties:false,required:['id','with','kind'],properties:{
   id:string,with:string,kind:{type:'string',enum:['contact','clearance']},minMeters:{type:'number',minimum:0},maxMeters:{type:'number',minimum:0}
  }
 }}
 fields.objects={type:'array',description:'plan only. Additional objects outside the primary photo or visible only from supporting views. Replaced with the rest of the plan. Give unique labels across regions and objects.',items:{
  type:'object',additionalProperties:false,required:['label','group','relations'],properties:{
   label:string,group:string,relations:fields.regions.items.properties.relations
  }
 }}
 fields.userChoice={type:'object',additionalProperties:false,required:['reason','issueIDs'],properties:{
  reason:string,issueIDs:{type:'array',minItems:1,items:string,uniqueItems:true}
 }}
 tool('get_film_scene_chisel').description=tool('get_film_scene_chisel').description.replace('after populating all planned groups','when any group or subgroup first contains geometry')
 tool('get_film_scene_alignment_sources').description='View supporting reference photographs even before modeling. Use the top-level revision and frameNumbers from active.cameras[].frameNumber, not camera IDs. Returns calibrated images in order. Does not change the plan or cameras.'
 const prep=tool('prepare_film_scene_blockout')
 prep.description='Use the Studio cameraID or assetID to reuse the active photo, EXR, placement and calibration. Optional cameraIDs for supporting views and samples for pixel probes. Check ready, then review source and plan. Studio reuses local data only. If missing, show the quote and use Studio import or re-estimation after approval. Use text/style only for non-photo work.'
 Object.assign(prep.inputSchema.properties,{cameraID:string,assetID:string,
   cameraIDs:{type:'array',items:string,uniqueItems:true},
   samples:{type:'array',items:{type:'array',minItems:2,maxItems:2,items:{type:'integer',minimum:0}}}})
 tool('get_film_scene_project').description='Read the live Studio workspace, scene, saved and observer cameras, model, photos, enabled flags and revision. An absolute path reads the saved snapshot only.'
 tool('open_film_scene_session').description='Switch to a Studio scene by sessionID from the live project.'
 tool('create_film_scene_chisel').description='Create a new blank Studio scene. For an existing set edit the current scene directly.'
 tool('capture_film_scene_camera_layers').description='Model inspection after geometry exists. For source photos use get_film_scene_alignment_sources. Defaults to the photo calibration grid or scene format. iterationID selects an assetID from this camera history. Capture RGB, camera Z, mask and object IDs without moving the observer.'
 tool('move_film_scene_camera').inputSchema.properties.lensMM={type:'number',exclusiveMinimum:0}
 tool('add_film_scene_photo').description='Import a local photo through the Studio import flow. Reuse exact matches, otherwise confirm crop and estimate in the application. Does not silently submit.'
 tool('control_film_scene_job').inputSchema.properties.action.enum.push('cancel')
 tool('control_film_scene_chisel').inputSchema.properties.operation.oneOf.find(o=>o.properties.action.enum.includes('source')).properties.value.enum.push('cloud')
 tool('control_film_scene_chisel').description='Operate one of the 45 native controls. Read current iterationID, scope, selection and pathPoint before edits. Look and snapshot changes use the active scene. prepareImageRender only quotes.'
 for(const t of tools)t.description=t.description.replaceAll('Viewfinder','Studio').replaceAll('original Chisel workspace','Studio workspace')
}
export async function studioFile(name,args){
 if(!args.path||!['import_film_scene_chisel_glb','import_film_scene_zip','prepare_film_scene_blockout','add_film_scene_photo','return_film_scene_edit'].includes(name))return args
 const path=args.path
 if(path.startsWith('//')||!(await lstat(path)).isFile())throw Error('请选择本地常规文件')
 const ext=extname(path).toLowerCase()
 const expected=name.endsWith('glb')?['.glb']:name.endsWith('zip')?['.zip']:['.png','.jpg','.jpeg','.webp']
 if(!expected.includes(ext))throw Error('格式应为 '+expected.join(' / '))
 const data=await readFile(path)
 return {...args,fileName:basename(path),[name==='prepare_film_scene_blockout'?'imageData':'data']:data.toString('base64')}
}
export async function saveStudioAsset(r){
 const ext=({'image/png':'png','image/jpeg':'jpg','image/webp':'webp','image/x-exr':'exr'})[r.assetMimeType]||({linear:'exr',raw:'f32'})[r.asset]||'bin'
 const path=join(await mkdtemp(join(tmpdir(),'film-scene-reference-')),'reference.'+ext)
 await writeFile(path,Buffer.from(r.assetData,'base64'),{mode:0o600,flag:'wx'})
 delete r.assetData
 r.assetPath=path
}
