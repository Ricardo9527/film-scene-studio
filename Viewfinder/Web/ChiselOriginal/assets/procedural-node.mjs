// The immutable File is the source of truth for a procedural asset. The placement
// and the persistent node ID belong to Chisel, never to the generated GLB.
import {evaluateForma, readForma} from './forma-model.mjs';
import {engineVersion} from './forma-archive.mjs';
import {t as GLTFLoader} from './GLTFLoader-sfoJNJFn.js';

const records = new WeakMap();
export function nodeRecipe(node) {
  if (node.kind || node.format !== 'gltf' || node.sourcePath || !(node.file instanceof Blob)) return null;
  if (!records.has(node.file)) records.set(node.file, readForma(node.file));
  return records.get(node.file);
}

export async function buildProceduralNode(op, previous, nodes, signal, evaluateModel = evaluateForma) {
  const old = previous && await nodeRecipe(previous);
  if (previous && !old) {
    if (previous.kind !== 'shape' || !op.convertPrimitive || !op.source ||
        !['box','capsule','cylinder','dome','spheroid','torus'].includes(previous.shape)) {
      throw new Error('只能更新已有 Forma 模型，或用 convertPrimitive 和完整建模源细化基本体。');
    }
    if (nodes.some(n => n.parentId === previous.id || n.sourceId === previous.id)) {
      throw new Error('请先移出附属物体或解除实例关联，再细化基本体。');
    }
  }
  if (old && old.engineVersion !== engineVersion) {
    throw new Error('建模引擎版本不同，保留原网格。请使用匹配版本修改。');
  }
  if (previous) {
    const shared = new Set(nodes.map(n=>n.sourceId).filter(Boolean));
    for (let n=previous; n; n=nodes.find(parent=>parent.id===n.parentId)) {
      if (shared.has(n.id)) throw new Error('此对象或父组仍被链接实例引用，请先解除关联。');
    }
  }
  if (old && !op.source) {
    const unknown=Object.keys(op.parameters).filter(key=>!Object.hasOwn(old.parameters,key));
    if (unknown.length) throw new Error('未找到建模参数：' + unknown.join('、'));
  }
  const source = op.source ?? old?.source;
  const parameters = op.source ? op.parameters : {...old?.parameters, ...op.parameters};
  const {file, metadata} = await evaluateModel({source, parameters}, {signal});
  const removed = old?.parts.filter(key => !metadata.parts.includes(key)) ?? [];
  if (removed.length && !op.allowPartRemoval) {
    throw new Error('以下部件将消失或改名，请核对后设置 allowPartRemoval：' + removed.join('、'));
  }
  // Decode with the viewport's actual loader before writing the archive. Never
  // let a failed candidate replace a working object or its undo history.
  const {scene} = await new GLTFLoader().parseAsync(await file.arrayBuffer(), '');
  let visible = false;
  scene.traverse(child => {
    if (child.isMesh && child.geometry?.getAttribute('position')?.count) visible = true;
    child.geometry?.dispose();
    for (const material of [child.material].flat()) material?.dispose();
  });
  if (!visible) throw new Error('Forma 模型没有可绘制的网格。');
  records.set(file, Promise.resolve(metadata));
  const base = previous ?? {id:crypto.randomUUID(), name:'Forma', position:[0,0,0],
    rotation:[0,0,0], scale:[1,1,1], hidden:false, locked:false};
  const {id, parentId, name, position, rotation, scale, hidden, locked} = base;
  const node = {...(old ? previous : {}), id, parentId, name, position, rotation, scale, hidden, locked,
    file, format:'gltf', unitScale:old ? previous.unitScale ?? 1 : 1};
  delete node.url; // The Chisel history command owns allocation and release of live URLs.
  for (const key of ['fsReference','semanticLabel','semanticLabelOff','semanticClass','repeat']) {
    if (Object.hasOwn(base,key)) node[key]=base[key];
  }
  return {node, metadata};
}
