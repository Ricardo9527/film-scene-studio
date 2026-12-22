import {recipe} from './forma-archive.mjs';
export {readForma} from './forma-archive.mjs';

let idleWorker;

// Concurrent edits get separate workers. A caller can abort obsolete work even during a synchronous WASM call.
export async function evaluateForma(input, {signal} = {}) {
  const model = recipe(input);
  signal?.throwIfAborted();
  const worker = idleWorker ?? new Worker(new URL('./forma-worker.mjs', import.meta.url), {type:'module', name:'Film Scene Forma'});
  idleWorker = undefined;
  return new Promise((resolve,reject) => {
    const finish = reuse => {
      signal?.removeEventListener('abort', abort);
      worker.onmessage = worker.onerror = worker.onmessageerror = null;
      if (reuse && !idleWorker) idleWorker = worker;
      else worker.terminate();
    };
    const fail = error => { finish(false); reject(error); };
    const abort = () => fail(signal.reason ?? new DOMException('建模已取消。','AbortError'));
    worker.onerror = event => fail(new Error(event.message || 'Forma Worker 加载失败。'));
    worker.onmessageerror = () => fail(new Error('无法读取 Forma Worker 的结果。'));
    worker.onmessage = ({data}) => {
      if (data.error) { fail(new Error(data.error)); return; }
      try {
        const file = new File([data.bytes], 'forma-'+data.hash+'.glb', {type:'model/gltf-binary',lastModified:0});
        finish(true);
        resolve({file,metadata:data.metadata,bounds:data.metadata.bounds});
      } catch (err) { fail(err); }
    };
    signal?.addEventListener('abort',abort,{once:true});
    try { worker.postMessage(model); } catch (err) { fail(err); }
  });
}
