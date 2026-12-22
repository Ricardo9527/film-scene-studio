export const ORIGINAL_PROMPT_MAX = 800;

// Old versions sometimes contain only the displayed text. Keep it as-is without
// inferring an enhancement, and remember the exception across clear / undo / reload.
function draft(it) {
  const value = it.fsCompose ?? {original:it.prompt ?? '', enhanced:'', active:false, frames:[]};
  return value.original.length > ORIGINAL_PROMPT_MAX && !value.longOriginal
    ? {...value, longOriginal:true} : value;
}

// Called by the original iteration factory before the undoable append. Only
// completed, editable prompt data belongs to the new iteration.
export function forkPrompt(it) {
  if (!it.fsCompose) return {prompt:it.prompt};
  const {original, enhanced, active, frames, longOriginal} = draft(it);
  return {prompt:active ? enhanced : original, fsCompose:{
    original, enhanced, active, ...(longOriginal ? {longOriginal:true} : {}),
    frames:frames.map(({id, name, caption}) => ({id, name, caption})),
  }};
}

// A compose operation belongs to its originating iteration even if the artist switches tabs.
export function composePrompts(store, workspace, refresh, host = message =>
  globalThis.webkit.messageHandlers.filmSceneAtlas.postMessage(message)) {
  const running = new Map(), failures = new Map();
  const row = id => store.getState().iterations.find(it => it.id === id);
  function save(id, value) {
    if (!row(id)) return;
    if (value.active && !value.enhanced.trim()) value = {...value,active:false};
    const prompt = value.active ? value.enhanced : value.original;
    store.setState(state => ({
      iterations:state.iterations.map(it => it.id === id ? {...it, prompt, fsCompose:value} : it),
      ...(id === state.selectedIterationId ? {prompt} : {}),
      projectDirty:true,
    }));
    refresh();
  }
  function edit(text, id = store.getState().selectedIterationId, enhanced) {
    const it = row(id);
    if (!it) return;
    const value = draft(it);
    const editingEnhanced = enhanced ?? value.active;
    text = String(text ?? '');
    if (!editingEnhanced && !value.longOriginal && text.length > ORIGINAL_PROMPT_MAX) {
      text = text.slice(0, ORIGINAL_PROMPT_MAX).replace(/[\uD800-\uDBFF]$/, '');
    }
    if (!it.fsCompose && !value.longOriginal) {
      if (id === store.getState().selectedIterationId) return workspace()?.render.setPrompt(text);
      return store.getState().setIterationPrompt(id, text);
    }
    save(id, {...value, [editingEnhanced ? 'enhanced' : 'original']:text});
  }
  function select(id, active) {
    const it = row(id);
    if (!it?.fsCompose || typeof active !== 'boolean') return;
    save(id, {...draft(it), active});
  }
  function status(it) {
    if (!it) return null;
    const value = draft(it);
    return {active:value.active, available:!!value.enhanced.trim(), longOriginal:value.longOriginal === true,
      count:value.frames.length, operation:value.operation ?? null,
      stage:running.get(it.id) ?? null, error:failures.get(it.id) ?? null};
  }
  async function execute(id) {
    const it = row(id);
    if (!it || running.has(id)) return;
    const stage = text => { running.set(id, text); refresh(); };
    failures.delete(id);
    try {
      let {operation, pendingFrames} = draft(it);
      if (!operation) {
        const w = workspace();
        const cameras = w.cameras.list.filter(c => !c.hidden);
        if (!cameras.length || cameras.length > 32) throw Error('请启用 1–32 台相机。');
        pendingFrames = cameras.map(c => ({id:c.id, name:String(w.label(c) ?? c.name)}));
        const prompt = draft(it).original;
        stage('捕获白模图…');
        const files = {};
        const frames = await Promise.all(cameras.map(async (camera, index) => {
          const photo = await w.cameras.captureWhite(camera);
          if (!photo?.base64 || photo.mediaType !== 'image/png') throw Error('白模图捕获失败，请检查机位。');
          const key = 'asset_white_' + index;
          files[key] = {bytes:photo.base64, mime:photo.mediaType};
          return {imageAsset:{assetId:key}};
        }));
        if (!row(id) || store.getState().selectedIterationId !== id) return;
        stage('等待确认与提交…');
        const receipt = await host({action:'submit',task:'atlasComposePrompt',requestId:crypto.randomUUID(),
          body:{frames,...(prompt.trim() ? {prompt} : {})},files});
        operation = receipt.id;
        if (!operation) throw Error('没有收到 Atlas 任务编号。');
        if (row(id)) save(id, {...draft(row(id)), operation, pendingFrames});
      }
      stage('正在增强…');
      let op;
      do { op = await host({action:'wait', operation}); } while (!op.done);
      const latest = row(id);
      if (!latest || latest.fsCompose?.operation !== operation) return;
      const value = {...draft(latest)};
      delete value.operation;
      delete value.pendingFrames;
      const response = op.response;
      if (op.error || !response?.enhancedPrompt?.trim()) {
        save(id,value);
        await host({action:'release',operation}).catch(() => {});
        throw Error('增强未完成，已保留原文。请在消耗记录中查看任务状态。');
      }
      const frames = pendingFrames.map((camera,index) => ({...camera,
        caption:String(response.frames?.[index]?.caption ?? '')}));
      save(id,{...value, enhanced:response.enhancedPrompt, frames, active:true});
      await host({action:'release',operation}).catch(() => {});
    } catch (error) {
      failures.set(id,String(error?.message ?? error));
    } finally {
      running.delete(id);
      refresh();
    }
  }
  return {edit, select, status, frames:id => row(id)?.fsCompose?.frames ?? [],
    // The ordered Swift edit queue must not wait for a network operation.
    start:id => { void execute(id); }};
}
