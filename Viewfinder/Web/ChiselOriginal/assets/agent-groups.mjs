// Shared by the Agent entry points only. Manual editor actions may still add
// objects at the scene root, and edits to older scenes remain possible.
export function validateGroupName(name) {
  const text = typeof name === 'string' ? name.trim() : '';
  const key = text.normalize('NFKC').replace(/[\s\p{P}\p{Cf}]/gu, '');
  if (!/\p{L}/u.test(key) || /^(?:(?:new|empty|untitled)?group|untitled|(?:新建|空|未命名)?(?:组|分组|群组)|未命名)\d*$/iu.test(key)) {
    throw Error('请按区域、功能或物件为分组命名，例如「大堂柱廊」。');
  }
  return text;
}

export function isModelNode(node) {
  return !['group','camera','lookAtTarget','curvePoint','window','bone'].includes(node.kind) &&
    !['flythroughPath','lookAtPath'].includes(node.role);
}

const missingGroup = () => Error('请先用 createGroup 创建有意义的分组，再以 parentID 指定该组的 ID 或同批前序 @ref。');

// Explicit destinations must be ordinary groups. Existing items can inherit
// their nearest group through a structural host (e.g. a scatter curve).
function findGroup(nodes, id, direct, checkLocks) {
  const byID = nodes instanceof Map ? nodes : new Map(nodes.map(n => [n.id,n]));
  const seen = new Set();
  let group;
  while (id) {
    const entry = byID.get(id);
    if (!entry || seen.has(id)) throw missingGroup();
    seen.add(id);
    if (checkLocks && entry.locked) throw Error('分组或其父级已锁定。');
    if (!group && entry.kind === 'group' && entry.importSource === undefined) {
      validateGroupName(entry.name);
      group = entry;
    }
    if (direct && !group) throw missingGroup();
    id = entry.parentId;
  }
  if (!group) throw missingGroup();
  return group;
}

export const requireModelGroup = (nodes, parentID) => findGroup(nodes, parentID, true, true);
export const requireGroupedModel = (nodes, node, checkLocks = true) => findGroup(nodes, node.parentId, false, checkLocks);
