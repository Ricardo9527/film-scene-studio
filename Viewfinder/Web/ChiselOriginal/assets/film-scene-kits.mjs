// The source archive never becomes the open document. Read only scene.json
// and the model members we need. In particular, don't register foreign outputs,
// restore prompts, switch sessions, or run a Forma program while browsing.
import {r as member} from './zip-container-KMQXb49p.js';
import {dt as decode, mt as encode} from './chisel-store-VdnWkLku.js';
import {Ct as uniqueName} from './semantic-class-C55zVBzP.js';
import {glbJSON, readForma, packGLB} from './forma-archive.mjs';

const text = new TextDecoder('utf-8', {fatal:true});
const vector = v => Array.isArray(v) && v.length === 3 && v.every(Number.isFinite);
const label = s => typeof s === 'string' && s.replace(/[\x00-\x1f]/gu,' ').trim();
const changed = () => Error('来源布景已变化或无法读取，请重新查询套件。');
const nativeKey = 'filmSceneKitNodes';
const nativeKinds = new Set(['shape','group','wall','window','curve','roof','tree']);
const templates = new WeakMap();

async function readDocument(blob) {
  const data = await member(blob,'scene.json');
  if (!data) throw changed();
  return JSON.parse(text.decode(data));
}

async function fileFor(blob, entry) {
  const {asset,name} = entry.file ?? {};
  if (typeof name !== 'string' || !/^assets\/[^/\\]+$/u.test(asset)) throw changed();
  const data = await member(blob,asset);
  if (!data) throw changed();
  return new File([data],name.split(/[\\/]/u).at(-1),{lastModified:0});
}

async function modelInfo(file, format) {
  if (format === 'obj') {
    // A bare OBJ contains only geometry. Avoid external material libraries.
    if (/^\s*(?:mtllib|maplib|call|csh)\b/imu.test(await file.text())) throw changed();
    return {};
  }
  if (format !== 'gltf') throw changed();
  const doc = await glbJSON(file) ?? JSON.parse(await file.text());
  if (doc.asset?.version !== '2.0' || !doc.meshes?.length ||
      !Array.isArray(doc.buffers) || !doc.buffers.length ||
      [...doc.buffers,...doc.images ?? []].some(item =>
        item.uri !== undefined && !(typeof item.uri === 'string' && /^data:[^,]*,/iu.test(item.uri)))) {
    throw Error('构件必须是自包含的模型。');
  }
  const forma = await readForma(file,doc);
  const native = doc.asset.extras?.[nativeKey];
  if (native) templates.set(file,decodeTemplate(native));
  return {forma,native};
}

// Import a closed subtree only. Decode with Chisel's typed node codec to
// discard unknown fields before retaining the nodes in the GLB. No scripts,
// linked instances or references to nodes outside the piece travel with it.
function decodeTemplate({version, minReader, nodes}) {
  if (!Array.isArray(nodes) || !nodes.length || nodes.some(n =>
      !nativeKinds.has(n.kind) || n.kit || n.wfc || n.dress || n.geo || n.repeat ||
      n.lookAtOf || n.loft || n.tube?.section || n.tube?.sectionEnd || n.sourceId)) throw changed();
  const [root,...rest] = nodes;
  const ids = new Set([root.id]);
  if (!root.id || root.parentId) throw changed();
  for (const node of rest) {
    if (!node.id || ids.has(node.id) || !ids.has(node.parentId)) throw changed();
    ids.add(node.id);
  }
  const scene = decode({version,minReader,nodes});
  if (scene.nodes.length !== nodes.length) throw changed();
  return scene.nodes;
}

function subtree(doc, id) {
  const root = doc.nodes.find(n=>n.id===id);
  if (!root) throw changed();
  const children = new Map();
  for (const n of doc.nodes) if (n.parentId) {
    if (!children.has(n.parentId)) children.set(n.parentId,[]);
    children.get(n.parentId).push(n);
  }
  const nodes=[{...root,parentId:undefined,position:[0,0,0],hidden:false}];
  const seen=new Set();
  for (const n of nodes) {
    if (seen.has(n.id)) throw changed();
    seen.add(n.id);
    nodes.push(...children.get(n.id) ?? []);
  }
  return decodeTemplate({version:doc.version,minReader:doc.minReader,nodes});
}

async function nativeFile(nodes, exportMesh) {
  // A regular, usable GLB is retained for the original kit UI and older
  // readers. Film Scene can also restore the editable hierarchy on placement.
  const {document} = encode(nodes,'');
  const file = await exportMesh(nodes);
  const doc = await glbJSON(file);
  if (!doc?.meshes?.length) throw Error('套件节点缺少可绘制的几何。');
  doc.asset.extras = {...doc.asset.extras,[nativeKey]:{
    version:document.version,minReader:document.minReader,nodes:document.nodes
  }};
  const bytes = new Uint8Array(await file.arrayBuffer());
  const tail = bytes.subarray(20 + new DataView(bytes.buffer).getUint32(12,true));
  const result = new File([packGLB(doc,tail)],'kit.glb',{type:'model/gltf-binary'});
  templates.set(result,nodes);
  return result;
}

export async function placeNative(piece, poses, commit) {
  if (!templates.has(piece.file)) await modelInfo(piece.file,piece.format);
  const template = templates.get(piece.file);
  if (!template) throw changed();
  const roots = [], added = [];
  for (const pose of poses) {
    const ids = new Map(template.map(n=>[n.id,crypto.randomUUID()]));
    for (const n of structuredClone(template)) {
      n.id = ids.get(n.id);
      n.locked = false;
      if (n.parentId) n.parentId = ids.get(n.parentId);
      else {
        roots.push(n.id);
        n.name = piece.name;
        n.position = pose.position;
        n.rotation = pose.rotation ?? n.rotation;
        n.scale = n.scale.map((s,i)=>s*pose.scale[i]*piece.unitScale);
      }
      added.push(n);
    }
  }
  commit(added);
  return roots;
}

async function describe(blob,doc) {
  const rows=[], names=new Set();
  const add = (entry,kit,name,size) => {
    if (!label(name) || !vector(size)) return;
    name=uniqueName(label(name),names);
    names.add(name);
    rows.push({...entry,kitName:label(kit)||'Kit',name,size});
  };
  const models = Array.isArray(doc.kit) ? doc.kit : [];
  const nodes = Array.isArray(doc.nodes) ? doc.nodes : [];
  const inspected = new Map();
  const inspect = async item => {
    if (!item?.file || item.kind || item.sourcePath) return;
    const key=JSON.stringify([item.file.asset,item.format]);
    if (!inspected.has(key)) {
      // Many independent placements share one immutable asset.
      inspected.set(key,fileFor(blob,item).then(file=>modelInfo(file,item.format)).catch(()=>undefined));
    }
    return inspected.get(key);
  };
  const [files,recipes]=await Promise.all([
    Promise.all(models.map(inspect)),
    Promise.all(nodes.map(n=>n?.format==='gltf' && /^forma-[0-9a-f]{64}\.glb$/iu.test(n.file?.name) ? inspect(n) : undefined))
  ]);
  models.forEach((m,i)=>{ if (files[i]) add({model:i},m.kitName,m.name,m.size); });
  nodes.forEach((n,i)=>{
    const forma=recipes[i]?.forma;
    if (!forma) return;
    const {min,max}=forma.bounds;
    add({forma:i},'Forma',n.name,max.map((x,k)=>(x-min[k])*(n.unitScale||1)));
  });
  for (const group of nodes) {
    if (group?.kind!=='group' || !Array.isArray(group.kit?.pieces)) continue;
    for (const p of group.kit.pieces) {
      if (!p?.name) continue;
      if (p.model) {
        const index=models.findIndex(m=>m?.name===p.model || m?.id===p.model);
        if (files[index]) add({model:index},group.name,p.name,models[index].size);
      } else if (p.node) {
        try {
          subtree(doc,p.node);
          const cell=group.kit.wfc.cell;
          const size=vector(p.footprint) ? p.footprint.map((v,i)=>v*cell[i]) : cell;
          add({node:p.node},group.name,p.name,size);
        } catch { /* Skip non-portable dependencies, never import just part of a group. */ }
      }
    }
  }
  return rows;
}

async function materialize(blob,entry,exportMesh) {
  const doc=await readDocument(blob);
  const {name,kitName,size}=entry;
  let file,format='gltf',unitScale=1,offset;
  if (entry.node) file=await nativeFile(subtree(doc,entry.node),exportMesh);
  else {
    const item=entry.model!==undefined ? doc.kit[entry.model] : doc.nodes[entry.forma];
    file=await fileFor(blob,item);
    format=item.format;
    const {forma}=await modelInfo(file,format);
    if (entry.forma!==undefined && !forma) throw changed();
    if (Number.isFinite(item.unitScale) && item.unitScale>0) unitScale=item.unitScale;
    if (vector(item.offset)) offset=item.offset;
  }
  const id=(templates.has(file)?'fs-native-':'fs-model-')+crypto.randomUUID();
  return {id,file,format,name,kitName,size:[...size],unitScale,...offset?{offset}:{}};
}

export function kitLibrary(headers,exportMesh) {
  // Cache only names, dimensions and selectors, scoped to this workspace and
  // revision. Always fetch the selected revision again at import time.
  const index=new Map();
  let previous;
  const request=extra=>({headers:{...headers,...extra},cache:'no-store',mode:'same-origin',redirect:'error'});
  const load=async ({id,revision})=>{
    const response=await fetch('/_film_scene/kit-source',request({
      'X-Film-Scene-Source':id,'X-Film-Scene-Revision':revision
    }));
    if (!response.ok) throw changed();
    return response.blob();
  };
  return {
    async kits(forImport=false) {
      // Import against the last catalog the caller actually saw. A fresh
      // listing here could silently resolve an old name to a changed model.
      if (forImport && previous) return previous;
      previous=undefined;
      const response=await fetch('/_film_scene/kit-sources',request());
      if (response.status===404) return [];
      if (!response.ok) throw changed();
      const {sources}=await response.json();
      const results=await Promise.all(sources.map(async source=>{
        const {id,revision}=source;
        let record=index.get(id);
        if (!record || record.revision!==revision) {
          try {
            const blob=await load(source);
            const entries=await describe(blob,await readDocument(blob));
            record={id,revision,entries};
          } catch { return; }
        }
        const pieces=record.entries.map(({name,kitName,size},i)=>({id:String(i),name,kitName,size}));
        const scene={id,name:label(source.projectName)+' / '+label(source.name)};
        return {record,scene,pieces};
      }));
      index.clear();
      for (const item of results) if (item) index.set(item.scene.id,item.record);
      previous=results.flatMap(item=>item?.pieces.length ? [{scene:item.scene,pieces:item.pieces}] : []);
      return previous;
    },
    async kitPiece(scene,id) {
      const record=index.get(scene);
      const entry=record?.entries[id];
      if (!entry) throw changed();
      return materialize(await load(record),entry,exportMesh);
    }
  };
}
