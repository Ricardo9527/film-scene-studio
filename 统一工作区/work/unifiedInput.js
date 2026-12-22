// Read native sessions without writing back to the source. All views, editing,
// snapshots, asset history and exports use V5's regular in-memory data model.
import * as T from '@film/vendor/three.module.js'
import {gunzipSync} from '@film/vendor/libs/fflate.module.js'
import {sequence} from '@film/video-path.js'
import {ViewfinderCamera} from '@film/camera.js'
import {applyChiselTransform,effectivelyVisible,syncChiselHierarchy} from '@film/chisel-object-transforms.js'
import {parametricGeometry} from '@film/chisel-parametric.js'
import {importChiselGeometry} from '@film/chisel-import.js'
import {angles,labels,pad,copy,nearestFormat,outputOf,qOf,fields,put} from './core.js'
import {withLens} from './cameraLens.js'
import {id,toBytes,base64,encodeZ,decodeZ,poseFrom,imageOf,refFor} from './resources.js'
import {readModelFile} from './modelIO.js'
import {canon,registerMesh,construct,visibleNodes} from './modelGeometry.js'
import {makePath,readPath,resetOffsets,getPose,touch} from './motion-path.js'

function addCamera(s,pose,name='',more={}){
 const c={id:pad(s.next++),identity:id('cam'),name,pose:copy(pose),asset:null,src:null,history:[],locked:false,enabled:true,...more}
 s.cams.push(c)
 return c
}
function readCameraState(state,selected){
 const pose=ViewfinderCamera.decodePose(state)
 if(!pose)return null
 const {eye:{x,y,z},orientation,depth}=pose
 const profile=state.interpolatedLens
 let lens=selected?.pose.K
 if(profile?.length===4&&profile.every(Number.isFinite)&&profile[0]>0&&profile[1]>0){
   const [aspect,ratio,u,v]=profile
   lens={width:aspect,height:1,fx:ratio,fy:1,cx:u*aspect,cy:v}
 }
 return withLens({x,y,z,...angles(orientation.normalize()),depth,lens:state.focal>0?state.focal:selected?.pose.lens||32},lens)
}

// Native scene scale is in camera-local space. As in AppStore's scaleRaw
// migration, XY anisotropy goes into focal pixels, Z into metric depth. V5
// keeps Z as a placement scale so the original EXR stays byte-identical.
function calibration(f){
 const src=f.camera
 const [x,y,z]=f.sceneScale||[1,1,1]
 if(![x,y,z].every(v=>Number.isFinite(v)&&v>0))throw Error('无效的空间缩放')
 const k=src.intrinsics
 const intrinsics={...k,fx:x===z?k.fx:k.fx*z/x,fy:y===z?k.fy:k.fy*z/y}
 const pose=poseFrom({...src,intrinsics})
 if(f.focusDistance>0)pose.depth=f.focusDistance*z
 return {K:intrinsics,pose,placementScale:z}
}
function depth(f,k){
 if(f.exr)return {exr:f.exr,d:decodeZ(f.exr,k),depthSource:'工程 EXR'}
 if(!f.f32)return {}
 const raw=toBytes(f.f32)
 const data=f.gzip?gunzipSync(raw):raw
 if(data.byteLength!==k.width*k.height*4)throw Error('深度采样数与标定不一致')
 const d=new Float32Array(data.buffer.slice(data.byteOffset,data.byteOffset+data.byteLength))
 for(let i=0;i<d.length;i++)if(!(d[i]>0&&Number.isFinite(d[i])))d[i]=0
 if(!d.some(v=>v>0))throw Error('深度没有有效样本')
 return {d,exr:base64(encodeZ(d,k.width,k.height)),depthSource:'工程线性深度'}
}
async function photo(f,s,c,add,warn){
 if(!/^data:image\/[a-z0-9.+-]+;base64,/i.test(f.image||''))throw Error('没有可用的本地照片')
 const ext=f.image.slice(11,f.image.indexOf(';')).toLowerCase().replace(/^jpeg$/,'jpg')
 const a={kind:'photo',name:f.label||c?.name||'照片',source:f.source==='generated'?'工程生成结果':'工程照片',
   ext,url:f.image,prompt:f.prompt??s.prompt,seed:f.seed??null,spatialSource:f.source||'imported',
   identity:c?.identity,camID:c?.id,nativeIndex:f.nativeIndex,nativeIntakeID:f.intakeID}
 const img=await imageOf(a)
 a.width=img.naturalWidth;a.height=img.naturalHeight
 if(f.camera){
   Object.assign(a,calibration(f))
   try{
     Object.assign(a,depth(f,a.K))
     if(a.exr){
       if(f.confidence)a.confidence=f.confidence
       refFor(a)
     }
   }catch(err){
     delete a.d;delete a.exr;delete a.confidence;delete a.depthSource
     warn(a.name+' · 仅导入原图，'+err.message)
   }
 }
 return add(a)
}
async function frame(source,i,s,add,warn){
 const nativeIndex=source.nativeIndex??i,first=calibration(source)
 const c=addCamera(s,first.pose,source.label,{nativeIndex,nativeSceneID:source.sceneID,
   locked:!!source.locked,enabled:source.enabled!==false,scale:first.placementScale})
 if(source.identity)c.nativeIdentity=source.identity
 for(const version of [...(source.history||[]),source]){
   try{
     const a=await photo(version,s,c,add,warn)
     c.history.push(a.id)
     if(version===source)c.asset=c.src=a.id
   }catch(err){warn((source.label||c.id)+' · '+err.message)}
 }
 // A missing original must not silently become a new paid shot.
 if(!c.asset)c.enabled=false
 return c
}

function nativeTasks(record){
 const done=[],gen=record.generation||{}
 function push(name,job){
   if(!job)return
   const status=job.done||job.results?.length?'已完成':job.failure?'失败':job.terminal?'已结束':job.operation?'处理中':'待处理'
   done.push({name,status,id:job.id||job.operation||''})
 }
 push('场景描述',gen.caption);push('照片',gen.batch)
 push('单图估深',record.pendingPhoto);push('多图重建',record.pendingMultiPhoto)
 for(const job of gen.queued||[])push('照片',job)
 for(const job of record.splatJobs||[])push('高斯重建',job)
 for(const p of record.videoPaths||[])for(const job of p.takes||[])push('视频 · '+p.name,job)
 return done
}

function matchesSequence(p,cameras,format){
 return cameras.every((camera,t)=>{
   const pose=getPose(p,t,null,format),e=camera.extrinsics
   return e.position.every((v,i)=>Math.abs(v-[pose.x,pose.y,pose.z][i])<1e-7)&&
     Math.abs(qOf(pose).dot(new T.Quaternion(...e.quaternion)))>1-1e-9
 })
}
// Sampling the original path first lets us preserve non-uniform parent
// transforms, hidden inputs, per-frame recordings and calibrated orbits.
// Keep editable V5 keys when they give the same frames as the native sampler.
async function importPath(v,s,warn){
 const format=outputOf(s)
 if(!(Number.isInteger(v.count)&&v.count>=2&&Number.isFinite(v.fps)&&v.fps>0&&v.fps<=60))throw Error('无效帧数或帧率')
 const seq=sequence(v,format.width,format.height)
 if(!seq.keys.length&&!seq.baked)throw Error('没有可见的相机关键帧')
 const cameras=seq.frames(),base=poseFrom(cameras[0])
 const pid=s.seq++,name=v.name||'运镜 '+pad(pid)
 let p
 if(seq.proceduralOrbit&&!v.parent){
   const root=poseFrom({...cameras[0],extrinsics:{...v.root,coordinateSystem:'rub'}})
   p=makePath(pid,name,root,(v.count-1)/v.fps,v.fps,'orbit')
   Object.assign(p,{radius:v.radius,tilt:v.tilt||0,closed:true});resetOffsets(p)
 }else if(!v.recorded&&!seq.baked&&!v.radius&&seq.keys.length<=v.count){
   p=makePath(pid,name,base,(v.count-1)/v.fps,v.fps)
   p.closed=!!v.closed
   const intervals=p.closed&&seq.keys.length>=3?seq.keys.length:Math.max(1,seq.keys.length-1)
   seq.keys.forEach((e,i)=>{
     const pose=poseFrom({...cameras[0],extrinsics:{...e,coordinateSystem:'rub'}})
     put(p,pose,fields,Math.round(i*seq.intervals/intervals))
   })
   for(const key of fields)for(const k of p.keys[key])k.ease='linear'
   touch(p)
 }
 if(!p||!matchesSequence(p,cameras,format)){
   if(!v.recorded&&!seq.baked)warn(name+' · 原路径以逐帧相机保留，支持整轨变换')
   p=await readPath({name:name+'.json',text:()=>JSON.stringify({fps:v.fps,cameras})},pid,base)
 }
 Object.assign(p,{nativePathID:v.id,locked:!!v.sceneParentLocked||!!v.sceneLockedKeys?.length,hidden:!!v.hidden,submitted:!!v.takes?.length})
 if(v.duration>0)p.duration=v.duration
 s.paths.push(p)
}

async function oldBlocks(record,s,warn,register){
 const blocks=record.chisel?.objects||[]
 const entries=new Map()
 for(const block of blocks){
   const group=new T.Group()
   applyChiselTransform(group,block)
   entries.set(block.id,{block,group})
 }
 syncChiselHierarchy(new T.Group(),entries)
 for(const {block:b,group:g} of entries.values()){
   try{
     const pos=g.position.toArray()
     const common={id:b.id,parentId:b.parentID,rotation:g.rotation.toArray().slice(0,3),scale:g.scale.toArray(),hidden:!!b.hidden}
     if(b.kind==='camera'){
       const eye=g.getWorldPosition(new T.Vector3())
       const lens=outputOf(s).sensor*.5/Math.tan((b.camera?.fov||43)*Math.PI/360)
       addCamera(s,{x:eye.x,y:eye.y,z:eye.z,...angles(g.getWorldQuaternion(new T.Quaternion()).normalize()),depth:b.camera?.distance||6,lens},b.name,{enabled:effectivelyVisible(g)})
       continue
     }
     if(b.kind==='group'){
       s.models.push({...canon('group',b.name,pos),...common})
       if(!g.matrixAutoUpdate)warn(b.name+' · 分组剪切只在原版保留')
       continue
     }
     if(b.kind==='box'&&g.matrixAutoUpdate){
       const n=construct('box',pos)[0]
       const {x:width,y:height,z:depth}=b.size
       Object.assign(n.params,{width,height,depth})
       // Old block anchors are bottom-centred, V5 boxes are centre-origin.
       n.position=new T.Vector3(0,height/2,0).applyMatrix4(g.matrix).toArray()
       s.models.push({...n,...common,name:b.name})
       continue
     }
     let mesh
     if(b.kind==='imported'){
       const bytes=toBytes(record.modelAssets?.[b.assetPath]||record.modelAssets?.[b.id])
       if(!bytes)throw Error('缺少内嵌 GLB')
       mesh=await importChiselGeometry(bytes.buffer.slice(bytes.byteOffset,bytes.byteOffset+bytes.byteLength))
     }else if(b.kind==='box')mesh=new T.BoxGeometry(b.size.x,b.size.y,b.size.z).translate(0,b.size.y/2,0)
     else mesh=parametricGeometry(b)
     if(!g.matrixAutoUpdate){
       const {x,y,z}=b.shear
       mesh.applyMatrix4(new T.Matrix4().set(1,x,y,0,0,1,z,0,0,0,1,0,0,0,0,1))
     }
     s.models.push({...canon('import',b.name,pos),...common,asset:register(mesh),unitScale:1,fileName:b.name})
   }catch(err){warn(b.name+' · '+err.message)}
 }
}
async function models(record,s,warn,register){
 s.models=[]
 if(record.chiselZip){
   const rows=await readModelFile(new File([toBytes(record.chiselZip)],s.name+'.chisel'),[0,0,0],register)
   s.models.push(...rows);s.modelKit=rows.kits
   for(const c of rows.cameras)addCamera(s,c.pose,c.name,c)
   for(const p of rows.paths){p.id=s.seq++;s.paths.push(p)}
   rows.warnings.forEach(warn)
 }else await oldBlocks(record,s,warn,register)
}

export async function importNative(payload,api,register=registerMesh){
 const project={id:payload.id||id('pr'),name:payload.name||'未命名工程',current:payload.current,
   scenes:{},files:[],favorites:[],hidden:[],options:{},importWarnings:[...(payload.warnings||[])]}
 for(const record of payload.sessions||[]){
   const s=api.makeScene('native',record.name,true)
   const sessionID=record.id
   if(!sessionID||sessionID in project.scenes)throw Error('工程会话标识无效')
   s.id=s.nativeSessionID=sessionID
   project.scenes[s.id]=s
   const warn=msg=>project.importWarnings.push(s.name+' · '+msg)
   const add=a=>{
     const asset=api.store.add({...a,scene:s.id,sceneName:s.name})
     project.files.push(asset.id);return asset
   }
   const gen=record.generation||{}
   s.seed=gen.seed??42;s.locked=!!gen.locked;s.enhance=gen.enhance!==false
   s.prompt=s.original=record.viewfinderMedia?.importedPrompt??record.viewfinderStart?.prompt??record.prompt??''
   s.nativeTasks=nativeTasks(record)
   s.ground=record.chisel?.groundSurface!==false
   const frames=record.frames||[],k=frames[0]?.camera?.intrinsics
   const format=labels.indexOf(record.workFormat)
   s.format=format>=0?format:k?nearestFormat(k.width,k.height):0
   const cameras=new Map()
   for(const [i,f] of frames.entries()){
     try{
       const c=await frame(f,i,s,add,warn)
       cameras.set(c.nativeIndex,c)
     }catch(err){warn('机位 '+pad(i+1)+' · '+err.message)}
   }
   for(const item of record.photos||[]){
     try{await photo(item,s,null,add,warn)}catch(err){warn(item.label+' · '+err.message)}
   }
   for(const t of record.staged||gen.staged||[]){
     try{
       addCamera(s,poseFrom(t.camera),t.label||t.name||'',{nativeTargetID:t.id,locked:!!t.locked,enabled:t.enabled!==false})
     }catch(err){warn('待拍 · '+err.message)}
   }
   for(const item of record.splats||[]){
     const a=add({kind:'splat',name:item.name||'Splat',spz:item.bytes,ext:'spz',inputs:[],
       url:item.preview||api.store.get(s.cams.find(c=>c.asset)?.asset)?.url||'',source:'工程 SPZ'})
     if(item.selected||!s.splat)s.splat=a.id
   }
   for(const p of record.videoPaths||[]){
     try{await importPath(p,s,warn)}catch(err){warn(p.name+' · '+err.message)}
   }
   try{await models(record,s,warn,register)}catch(err){warn('白模 · '+err.message)}
   s.geo=visibleNodes(s.models)
   s.layer=s.splat&&record.showSplat?'splat':s.cams.some(c=>api.store.get(c.asset)?.exr)?'cloud':s.geo?'geo':s.splat?'splat':'geo'
   s.pid=(s.paths.find(p=>p.nativePathID===record.videoSelection)||s.paths[0])?.id??null
   const state=record.cameraState
   const selected=(state?.selectedFrames||[]).map(i=>cameras.get(i)).filter(Boolean)
   const lensFrame=cameras.get(state?.frameIndex)
   const chosen=s.cams.find(c=>state?.renderTargetID&&c.nativeTargetID===state.renderTargetID)||
      selected.at(-1)||lensFrame||(!state?s.cams.find(c=>c.enabled)||s.cams[0]:null)
   s.photoPose=readCameraState(state,lensFrame)||copy(chosen?.pose||s.photoPose)
   if(chosen){
     s.last=s.preview=chosen.id;s.selection={type:'cam',id:chosen.id}
     s.selectionSet=selected.includes(chosen)?selected.map(c=>c.id):[chosen.id]
   }
 }
 if(!Object.keys(project.scenes).length){
   const scene=api.makeScene('native','场景 01',true)
   project.scenes[scene.id]=scene
 }
 if(!Object.hasOwn(project.scenes,project.current))project.current=Object.keys(project.scenes)[0]
 return project
}
