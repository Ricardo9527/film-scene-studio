import {isModelNode, requireGroupedModel, requireModelGroup, validateGroupName} from './agent-groups.mjs';
import {reparentKeepingWorld} from './blockout-actions.mjs';
import {placeNative} from './film-scene-kits.mjs';

const setup = () => Error('BLOCKOUT_SETUP_REQUIRED: 先调用 prepare_film_scene_blockout 指定 photo/text/style。照片深度已就绪时请先用 review_film_scene_blockout 的 plan 登记原图体块。');
const groupHint = '请先用 chisel.create_group({name:"大堂柱廊"}) 建组，再用 parentId 指定该组。';

// Only the synchronous parts of original MCP scene calls enter this scope.
// Waiting for QuickJS, workers, file reads or user input never wraps a UI edit.
// Async tools re-enter through the scene methods when committing their result.
let active;
export function originalEdit(ready, run) {
  const previous = active;
  active = {ready};
  try { return run(); }
  finally { active = previous; }
}

function grouped(check) {
  try { return check(); }
  catch (error) {
    throw Error(error.message.includes('createGroup') ? groupHint : error.message);
  }
}

const structural = new Set(['addShape','addMeshes','addNodes','addGroup','groupSelection',
  'moveNodes','reparentNode','ungroupGroup','replaceNode','replaceSubtree','renameNode','setNodeRepeat']);
const affectsTree = step => step.type === 'batch' ? step.steps.some(affectsTree) : structural.has(step.type);

// Called before the editor records a forward command. Preview only structural
// edits with the editor's reducer. Never allocate or revoke object URLs here.
export function checkOriginalCommand(command, nodes, reduce) {
  if (!active || !affectsTree(command)) return;
  if (command.type === 'renameNode' && nodes.find(n=>n.id===command.id)?.kind !== 'group') return;
  const candidate = reduce(nodes,command,'forward',{create:()=>'',release(){}});
  const before = new Map(nodes.map(node=>[node.id,node]));
  const after = new Map(candidate.map(node=>[node.id,node]));
  for (const node of candidate) {
    const old = before.get(node.id);
    if (node === old) continue;
    if (node.repeat !== old?.repeat && (node.repeat?.path || node.repeat?.mirror?.length || node.repeat?.radialAxis)) {
      if (!active.ready) throw setup();
      grouped(()=>requireGroupedModel(after,node));
    }
    if (node.kind === 'group') {
      if (!old && command.type !== 'groupSelection' && !active.ready) throw setup();
      if (!old || old.name !== node.name) validateGroupName(node.name);
    } else if (isModelNode(node)) {
      const created = !old || old.kind !== node.kind;
      if (created && !active.ready) throw setup();
      if (created || node.parentId !== old.parentId) grouped(()=>requireGroupedModel(after,node));
    }
  }
}

const scopes = new Set(['place_kit','wfc_layout','street_layout','build_volume','dress_layout']);
export function originalFunction(scene, name, args, ready) {
  if (name === 'read_reference_depth') throw Error('请用 prepare_film_scene_blockout 的 photo 模式估深。');
  if (['import_kit_piece','place_kit','create_node'].includes(name) && !ready) throw setup();
  if (name === 'create_node' || (name === 'create_group' && args.parentId)) {
    grouped(()=>requireModelGroup(scene.nodes(),args.parentId));
  }
  if (name === 'create_group' || name === 'group_nodes') validateGroupName(args.name);
  if (!scopes.has(name)) return scene;
  if (!args.parentId && name !== 'place_kit') return scene;
  grouped(()=>requireModelGroup(scene.nodes(),args.parentId));
  return {...scene,scopeId:()=>args.parentId};
}

// "at" stays in world space. Attach only roots of native subtrees, before a
// single history command is recorded. Re-read the group after decoding a GLB.
export async function placeGroupedKit(scene, piece, poses, parentId) {
  function commit(added) {
    const nodes = scene.nodes();
    const byID = new Map(nodes.map(n=>[n.id,n]));
    const parent = grouped(()=>requireModelGroup(byID,parentId));
    scene.commitKit(added.map(n=>n.parentId ? n : reparentKeepingWorld(n,parent,nodes,byID)));
  }
  if (piece.id.startsWith('fs-native-')) return placeNative(piece,poses,commit);
  const placed = scene.makeKitModels(piece,poses);
  commit(placed);
  return placed.map(n=>n.id);
}
