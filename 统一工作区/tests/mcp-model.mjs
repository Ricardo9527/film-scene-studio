// In-memory Studio project, no service, originals or external requests.
import {depsRoot} from '../work/paths.mjs'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {resolve,dirname} from 'node:path'
import {fileURLToPath} from 'node:url'
import {modelPlugin} from '../work/modelRuntime.mjs'
import {mappedCore,mappedMain} from '../work/three-shared.mjs'
const root=resolve(dirname(fileURLToPath(import.meta.url)),'..')
const web=resolve(root,'../Viewfinder/Web')
const engine=await import(resolve(depsRoot,'node_modules/esbuild/lib/main.js'))
const catalog=JSON.parse(readFileSync(resolve(root,'../Viewfinder/MCP/chisel-original.json'),'utf8'))
const build=await engine.build({stdin:{resolveDir:resolve(root,'work'),contents:`
 export * from './mcpModel.js'
 export * from './mcpGate.js'
 export {default as createModel} from './model.js'
 export {createHistory} from './history.js'
 export {upstream} from 'studio-chisel/_session-BhueT7XE.js'
`},bundle:true,format:'esm',target:'safari16',plugins:[modelPlugin,{name:'three',setup(b){
 b.onLoad({filter:/three\.(core|module)-[a-zA-Z0-9_-]+\.js$/},a=>({contents:a.path.includes('three.core-')?mappedCore:mappedMain}))
}}],alias:{'@film':web,'@trial':web,three:resolve(web,'vendor/three.module.js')},loader:{'.wasm':'binary','.cube':'text'},write:false,logLevel:'silent'})
assert.deepEqual(build.warnings,[])
async function test(){
 const {mcpModel,reviewGeometry,geometryChecks,newGate,modelCatalog,createHistory,createModel,upstream}=await import('data:text/javascript;base64,'+Buffer.from(build.outputFiles[0].text).toString('base64'))
 assert.deepEqual(upstream.tools.map(t=>t.name),catalog.tools.map(t=>t.name))
 assert.deepEqual(upstream.scripts.map(t=>t.name),catalog.functions)
 assert.ok(modelCatalog().shapes.box)
 const project={id:'test',scenes:{one:{id:'one',name:'客厅',selection:{type:'free'},models:[],cams:[],paths:[],seq:1,next:1}}}
 const changes=createHistory(()=>project)
 const api={project,changes,get S(){return project.scenes.one},U:{layer:'geo'},remember:label=>changes.remember(label,api.S),
   history:back=>project.scenes.one=changes.step(back,api.S).data,refreshScene(){},studio:{addPose(p,s,name){s.cams.push({id:String(s.next++),name,pose:p})}}}
 api.model=createModel(api)
 const run=(name,args)=>mcpModel(api,name,args)
 const edit=(...operations)=>run('edit_film_scene_chisel',{operations})
 const text=r=>r.original.content.map(e=>e.text).join('\n')
 const script=async code=>{const r=await run('run_script',{code});assert.ok(!r.original.isError,text(r));return text(r)}
 const read=async()=>JSON.parse(text(await run('get_scene')))
 assert.deepEqual((await read()).nodes,[])
 assert.match(text(await run('chisel_guide',{functions:['measure']})),/measure/)
 assert.match(text(await run('read_design_note',{section:'Output'})),/Output/)
 assert.match(await script('return '+JSON.stringify(catalog.functions)+'.filter(k=>typeof chisel[k]==="function").length'),/Returned: 98/)
 assert.match(await script('return [typeof document,typeof fetch,typeof window,typeof process]'),/\["undefined","undefined","undefined","undefined"\]/)
 assert.match(text(await run('run_script',{code:'await chisel.create_group({name:"沙发"})'})),/BLOCKOUT_SETUP_REQUIRED/)
 await assert.rejects(edit({action:'createGroup',name:'茶几'}),/BLOCKOUT_SETUP_REQUIRED/)
 api.S.mcpBlockout={mode:'text'}
 await assert.rejects(edit({action:'createGroup',name:'Group 1'}),/分组/)
 await assert.rejects(edit({action:'createGroup',name:'沙发'},{action:'addPrimitive',shape:'box',position:[0,0,0],parentID:'unknown'}))
 assert.equal(api.S.models.length,0)
 const built=await edit({action:'createGroup',name:'沙发',ref:'sofa',position:[2,0,0]},
  {action:'addPrimitive',shape:'box',ref:'seat',name:'坐垫',position:[2,.3,1],size:[2,.6,1],parentID:'@sofa'})
 const id=built.refs.sofa
 assert.equal(api.S.models.length,2)
 assert.equal(api.S.models[1].parentId,id)
 assert.deepEqual(api.S.models[1].position,[0,.3,1])
 const result=await script('const t=await chisel.create_group({name:"茶几"}); const m=await chisel.create_node({kind:"box",parentId:t.id,name:"桌面",position:[0,.5,0],params:{width:2,height:.2,depth:1}});return await chisel.measure({id:m.id})')
 assert.match(result,/"size":\[2,0.2,1\]/)
 assert.equal((await read()).nodes.length,4)
 assert.match(text(await run('check_edits')),/group/)
 const op={action:'updateNode',id,position:[4,0,0],rotation:[0,90,0],scale:[2,2,2]}
 await edit(op)
 const get=()=>run('get_film_scene_chisel')
 const pos=async()=> (await get()).nodes.find(n=>n.name==='坐垫').position.map(v=>Math.round(v*1000)/1000)
 assert.deepEqual(await pos(),[6,.6,0])
 await edit({action:'undo'})
 assert.deepEqual(await pos(),[2,.3,1])
 await edit({action:'redo'})
 assert.deepEqual(await pos(),[6,.6,0])
 project.scenes.one=JSON.parse(JSON.stringify(api.S))
 assert.deepEqual(await pos(),[6,.6,0])
 assert.equal((await read()).nodes[3].parentId,api.S.models[2].id)
 const chair=await edit({action:'createGroup',name:'椅子',ref:'chair'},
   {action:'addPrimitive',shape:'box',position:[0,.2,2],size:[1,.4,1],parentID:'@chair',ref:'base',name:'椅座'},
   {action:'addPrimitive',shape:'box',position:[0,.993,1.6],size:[1,1,.2],parentID:'@chair',ref:'back',name:'椅背'})
 const {base,back}=chair.refs
 const pair=async()=>{
  const gate=newGate()
  const nodes=api.S.models.map(n=>({...n,parentID:n.parentId}))
  await reviewGeometry(api,run=>geometryChecks(gate,nodes,[{label:'椅背',group:'椅子',relations:[{kind:'contact',id:'椅背',with:base}]}],run))
  return gate
 }
 const broken=await pair()
 assert.ok(Math.abs(broken.steps[0].relations[0].distanceMeters-.093)<1e-6)
 assert.ok(broken.issues.some(v=>v.code==='contact'&&v.id===back))
 assert.ok(broken.layout.floating.some(n=>n.id===back))
 await edit({action:'updateNode',id:back,position:[0,.9,1.6]})
 const fixed=await pair()
 assert.ok(fixed.steps[0].relations[0].passed)
 assert.equal(fixed.issues.some(v=>v.id===back),false)
 // Replay a layout false alarm against actual measured support surfaces.
 const verified=newGate()
 await reviewGeometry(api,run=>geometryChecks(verified,api.S.models.map(n=>({...n,parentID:n.parentId})),
   [{label:'靠背',group:'椅子',relations:[{kind:'contact',id:back,with:base}]}],async(name,args)=>{
    const out=await run(name,args)
    if(name==='check_layout')out.floating.push({id:back,by:.05})
    return out
   }))
 assert.equal(verified.verified[0].evidence.measure.distanceMeters,0)
 assert.ok(!verified.issues.some(v=>v.id===back))
 const missing=newGate()
 await reviewGeometry(api,run=>geometryChecks(missing,api.S.models.map(n=>({...n,parentID:n.parentId})),
   [{label:'靠背',group:'椅子',relations:[{kind:'contact',id:'不存在',with:base}]}],async(name,args)=>{
    if(name==='check_cameras')throw Error('no sightlines')
    return run(name,args)
   }))
 assert.equal(missing.complete,false)
 assert.ok(missing.issues.some(v=>v.error.includes('no sightlines')))
 assert.ok(missing.issues.some(v=>v.code==='invalid_relation'))
 await edit({action:'undo'})
 await edit({action:'undo'})
 api.S.ground=true
 const batch=await edit({action:'createGroup',name:'悬空试件',ref:'rack'},...Array.from({length:17},(_,i)=>({
  action:'addPrimitive',shape:'box',parentID:'@rack',position:[i*2,1,10],size:[.3,.3,.3],name:'悬空'+i,ref:'part'+i
 })))
 const originalLayout=await script('return await chisel.check_layout()')
 assert.match(originalLayout,/"omitted":/)
 const full=await reviewGeometry(api,run=>run('check_layout'))
 assert.equal(full.omitted,undefined)
 for(let i=0;i<17;i++)assert.ok(full.floating.some(v=>v.id===batch.refs['part'+i]))
 console.log('PASS complete layout',full.floating.length,'floating objects; script reports omitted')
 await edit({action:'undo'})
 const plan=await run('set_plan',{steps:['沙发','茶几']})
 assert.equal(plan.changed,true)
 assert.equal(api.S.mcpModelState.agentPlan.steps[1].step,'茶几')
 const partial=await run('run_script',{code:'await chisel.create_group({name:"书架"}); throw Error("stop")'})
 assert.ok(partial.changed&&partial.original.isError)
 assert.equal(api.S.models.at(-1).name,'书架')
 await edit({action:'undo'})
 assert.equal(api.S.models.length,4)
 const file=(await run('download',{what:'mesh'})).original.content.find(p=>p.resource)
 assert.ok(file)
 const imported=await run('import_film_scene_chisel_glb',{fileName:'decor.glb',data:file.resource.blob,parentID:id,position:[0,0,0]})
 assert.equal(api.S.models.find(n=>n.id===imported.id).parentId,id)
 const generated=await edit({action:'createProcedural',parentID:id,position:[2,0,0],ref:'leg',source:'body=box(1,1,H)',parameters:{H:3}})
 await edit({action:'updateProcedural',id:generated.refs.leg,parameters:{H:2}})
 assert.equal((await get()).nodes.find(n=>n.id===generated.refs.leg).procedural.parameters.H,2)
 const extra=await read()
 assert.equal(extra.nodes.find(n=>n.id===imported.id).parentId,id)
 const cam=await edit({action:'addCamera',position:[0,1,5],target:[0,1,0],ref:'main'})
 assert.equal(api.S.cams.length,1)
 assert.deepEqual((await get()).nodes.find(n=>n.id===cam.refs.main).target,[0,1,0])
 assert.match(await script('return await chisel.check_cameras()'),/"blocked":0/)
 await edit({action:'addPrimitive',shape:'box',position:[0,1,4],size:[2,2,.2],parentID:api.S.models[2].id,name:'镜头遮挡'})
 const blocked=await script('return await chisel.check_cameras()')
 assert.match(blocked,/"blocked":1/)
 assert.match(blocked,/镜头遮挡/)
 await edit({action:'undo'})
 assert.match(await script('return await chisel.check_cameras()'),/"blocked":0/)
 const photo={id:'asset-test',kind:'photo',name:'参考',scene:'one',url:'data:image/png;base64,AQID'}
 api.S.cams[0].asset=photo.id
 api.asset=id=>id===photo.id?photo:null
 api.assets=()=>[photo]
 assert.equal((await run('read_attachment',{id:photo.id})).original.content.find(p=>p.type==='image')?.data,'AQID')
 assert.match(await script('return await chisel.list_pictures({})'),/asset-test/)
 const ref=(await get()).references[0]
 await edit({action:'setReference',id,iterationID:ref.iterationID,cameraID:ref.cameraID})
 assert.equal((await get()).nodes.find(n=>n.id===id).reference.current,true)
 project.scenes.two={id:'two',name:'家具',modelKit:[{id:'sofa',name:'沙发组合',nodes:structuredClone(api.S.models.slice(0,2)),top:[id]}]}
 assert.match(await script('return await chisel.list_project_kits({})'),/沙发组合/)
 const priorCount=api.S.models.length
 await script('const kit=await chisel.import_kit_piece({scene:"two",name:"沙发组合"});return await chisel.place_kit({name:kit.name,parentId:"'+id+'",at:[[1,0,1]]})')
 assert.equal(api.S.models.length,priorCount+2)
 assert.equal(api.S.models.at(-2).parentId,id)
 assert.equal(api.S.models.at(-1).parentId,api.S.models.at(-2).id)
 assert.equal((await run('propose_memory',{note:'test',quote:'Never said'})).original.isError,true)
 assert.match(text(await run('export_chat')),/run_script/)
 const path=await edit({action:'addPath',target:[0,1,0],frames:24,ref:'move',waypoints:[{frame:0,position:[0,1,5]},{frame:23,position:[0,1,3]}]})
 assert.equal(api.S.paths[0].recording.length,24)
 await edit({action:'updatePath',id:path.refs.move,frames:12})
 assert.equal(api.S.paths[0].recording.length,12)
 console.log('OK',catalog.tools.length,'tools,',catalog.functions.length,'functions, sofa/table, transformations, history, GLB, Forma, camera and path')
}
test().catch(e=>{console.error(e.message,e.stack.split('\n').slice(1,8).map(t=>t.slice(-86)));process.exitCode=1})
