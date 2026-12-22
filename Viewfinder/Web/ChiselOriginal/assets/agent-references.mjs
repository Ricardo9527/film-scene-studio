// Optional archive member. It only contains project-local asset identities,
// never a URL to fetch or an external path to reopen.
import {localAssetID,lookupLocalBlob} from './archive-assets.mjs';

const filename='filmscene/object-references.json';
export function readReferences(files) {
  const data=files.get(filename);
  const links=new Map();
  if (!data) return links;
  try {
    const {version,items}=JSON.parse(new TextDecoder().decode(data));
    if (version===1 && Array.isArray(items)) {
      for (const entry of items) {
        if (!entry || !['id','cameraID','iterationID','imageID'].every(k=>typeof entry[k]==='string')) continue;
        const {id,cameraID,iterationID,imageID,semanticType,note}=entry;
        links.set(id,{cameraID,iterationID,imageID,
          ...(typeof semanticType==='string'?{semanticType}:{}), ...(typeof note==='string'?{note}:{})});
      }
    }
  } catch { /* An unreadable optional attachment cannot block the scene. */ }
  return links;
}

export function packReferences(nodes, files) {
  const items=nodes.filter(n=>n.fsReference).map(n=>({...n.fsReference,id:n.id}));
  if (items.length) files.push({name:filename,data:new TextEncoder().encode(JSON.stringify({version:1,items}))});
}

export function referencesOf(state) {
  return state.iterations.flatMap(iteration=>Object.entries(iteration.views??{}).flatMap(([cameraID,view])=>{
    const imageID=localAssetID(view.imageUrl);
    return view.status==='ready' && imageID ?
      [{iterationID:iteration.id,cameraID,imageID,hasPose:!!iteration.poses?.[cameraID]}] : [];
  }));
}

export function resolveReference(state,{cameraID,iterationID,semanticType,note}) {
  const iteration=state.iterations.find(i=>i.id===iterationID);
  const view=iteration?.views?.[cameraID];
  const imageID=localAssetID(view?.imageUrl);
  if (view?.status!=='ready' || !imageID) throw Error('指定版本没有此机位的本地成图。');
  return {cameraID,iterationID,imageID,...(semanticType?{semanticType}:{}),...(note?{note}:{})};
}

export function imageForReference(ref) {
  const image=lookupLocalBlob(ref.imageID);
  if (!image || !['image/jpeg','image/png','image/webp'].includes(image.type))
    throw Error('无法读取此版本的本地成图。');
  return image;
}
