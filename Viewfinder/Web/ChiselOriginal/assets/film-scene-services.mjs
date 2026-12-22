import {registerLocalBlob, lookupLocalBlob, localBlobURL} from './archive-assets.mjs';

// Associate the native countdown with this specific run, including a deferred
// camera choice. Other jobs never inherit it, even if submitted concurrently.
export const imageApprovals = new WeakMap();
const publicTasks = ['atlasChisel', 'atlasGenerate', 'posedImages2Splats'];
const localId = () => 'asset_' + crypto.randomUUID().replaceAll('-', '');
function unavailable(name) {
  throw new Error(name + ' 仅在 Atlas Studio 提供。可在 Film Scene 使用公开的 Chisel 渲染、相机路径生成和 Splat 重建。');
}
function refKey(ref) { return typeof ref === 'string' ? ref : ref?.id ?? ref?.assetId ?? ref?.url; }
function readURL(ref) {
  const url = localBlobURL(refKey(ref));
  if (!url) throw new Error('当前工程缺少此资产。请导入包含输出资源的 .chisel 文件。');
  return url;
}

async function bytesOf(blob) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error('无法读取本地素材。'));
    reader.onload = () => resolve(reader.result.split(',')[1]);
    reader.readAsDataURL(blob);
  });
}

async function prepareInputs(request, signal) {
  const blobs = new Map();
  function visit(value) {
    if (Array.isArray(value)) return value.map(visit);
    if (!value || typeof value !== 'object') return value;
    if ('assetId' in value || 'url' in value || 'base64' in value) {
      const blob = lookupLocalBlob(refKey(value));
      if (!blob) throw new Error('此任务需要当前工程中可读取的图像或深度素材。');
      let id = blobs.get(blob);
      if (!id) { id = localId(); blobs.set(blob, id); }
      return {assetId: id};
    }
    return Object.fromEntries(Object.entries(value).map(([k,v]) => [k, visit(v)]));
  }
  const body = visit(request);
  delete body.base64Outputs;
  const files = Object.fromEntries(await Promise.all([...blobs].map(async ([blob,id]) =>
    [id, {mime: blob.type || 'application/octet-stream', bytes: await bytesOf(blob)}])));
  signal?.throwIfAborted();
  return {body, files};
}

export function workspaceServices(requestHost = message => {
  const bridge = globalThis.webkit?.messageHandlers?.filmSceneAtlas;
  if (!bridge) throw new Error('请在 Film Scene Mac 工作区确认并提交 Atlas 任务。');
  return bridge.postMessage(message);
}) {
  const assets = {
    async upload(scope, data, {mimeType, signal} = {}) {
      signal?.throwIfAborted();
      const blob = data instanceof Blob && (!mimeType || data.type === mimeType)
        ? data : new Blob([data], {type: mimeType || 'application/octet-stream'});
      if (!blob.size) throw new Error('文件为空。');
      const id = localId();
      registerLocalBlob(id, blob);
      return {id, state: 'READY', transient: true};
    },
    async createReadUrl(scope, id) { return {readUrl: readURL(id)}; },
    // Upstream releases temporary render inputs. Their blobs also back undo/history and are
    // owned by the workspace archive registry for the lifetime of this page.
    async delete() {}
  };
  const access = {
    urlFor: ref => localBlobURL(refKey(ref)),
    async fetch(ref, signal) { return fetch(readURL(ref), {signal}); },
    async refresh() {}, error: null
  };
  const tasks = Object.fromEntries(publicTasks.map(task => [task, async (scope, request, {signal} = {}) => {
    const inputs = await prepareInputs(request, signal);
    const approved = task === 'atlasChisel' && imageApprovals.get(signal);
    if (approved) imageApprovals.delete(signal);
    try {
      return await requestHost({action: 'submit', task, requestId: approved || crypto.randomUUID(), ...inputs});
    } catch (error) {
      if (task === 'atlasChisel' && (error?.message ?? error) === '已取消本次生成。')
        throw new DOMException('已取消本次生成。', 'FilmSceneImageCancelled');
      throw error;
    }
  }]));
  for (const [key, name] of Object.entries({atlasChiselDev:'实验检查点', chiselCaption:'场景标注',
    chiselCaptionUpdate:'场景标注更新', imageUpscale:'AI 放大', atlasEnhancePrompt:'Studio 提示词优化',
    chiselCheck:'Studio 深度检查'})) tasks[key] = async () => unavailable(name);

  const landed = new Map();
  async function outputAsset(operation, key) {
    const token = operation + '/' + key;
    if (landed.has(token)) return landed.get(token);
    const loading = (async () => {
      const {bytes,mime} = await requestHost({action:'output',operation,asset:key});
      let data;
      if (typeof Uint8Array.fromBase64 === 'function') data = Uint8Array.fromBase64(bytes);
      else {
        const binary = atob(bytes);
        data = new Uint8Array(binary.length);
        for (let i = 0; i < binary.length; ++i) data[i] = binary.charCodeAt(i);
      }
      const id = localId();
      return {assetId:id, url:registerLocalBlob(id,new Blob([data],{type:mime}))};
    })();
    landed.set(token, loading);
    try { return await loading; }
    catch (error) { landed.delete(token); throw error; }
  }
  async function get(id, signal, wait) {
    signal?.throwIfAborted();
    const op = await requestHost({action: wait ? 'wait' : 'get', operation: id});
    signal?.throwIfAborted();
    if (!op.done) return op;
    if (!op.response) {
      void requestHost({action:'release',operation:id}).catch(()=>{});
      return op;
    }
    async function materialize(value) {
      if (Array.isArray(value)) return Promise.all(value.map(materialize));
      if (!value || typeof value !== 'object') return value;
      if (typeof value.assetId === 'string') return outputAsset(id,value.assetId);
      return Object.fromEntries(await Promise.all(Object.entries(value).map(async ([k,v]) => [k, await materialize(v)])));
    }
    const response = await materialize(op.response);
    void requestHost({action:'release',operation:id}).catch(()=>{});
    return {...op,response};
  }
  const operations = {
    cancel:id => requestHost({action:"cancel",operation:id}),
    get:(scope,id,{signal} = {}) => get(id, signal, false),
    async wait(scope,{id},{signal} = {}) {
      while (true) {
        const op = await get(id,signal,true);
        if (op.done) return op;
      }
    }
  };
  return {assets,access,tasks,operations, events:{record:async () => {}}};
}
