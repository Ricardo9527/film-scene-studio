import {originalEdit, originalFunction, placeGroupedKit} from './chisel-original-groups.mjs';
import {createInteraction} from './chisel-original-interaction.mjs';
import {localBlobURL} from './archive-assets.mjs';

const failure = text => ({isError: true, content: [{type: 'text', text}]});
function unavailable() {
  throw new Error('Film Scene 本地脚本不能访问网络或提交付费任务。');
}

// The workspace re-renders on edits. Keep the connection (including errands,
// guide state and capture accounting) but always dispatch to the latest mS.
export function useOriginalChisel(react, id, scene, sceneFile, upstream) {
  const current = react.useRef({scene, sceneFile});
  react.useLayoutEffect(() => { current.current = {scene, sceneFile}; });
  const host = react.useMemo(() => createHost(id, current, upstream), [id]);
  react.useLayoutEffect(() => {
    host.mounted = true;
    const close = () => host.close();
    window.addEventListener('pagehide', close);
    return () => {
      window.removeEventListener('pagehide', close);
      close();
    };
  }, [host]);
  return host;
}

function createHost(id, current, upstream) {
  const interaction=createInteraction(check);
  let blockoutReady, connection, entries = [], file, journalSequence;
  const host = {id, mounted: false, call, close, check,
    tools: upstream.tools.map(tool => tool.name), scripts: upstream.scripts.map(tool => tool.name)};
  function close() {
    host.mounted = false;
    interaction.close();
    connection?.close();
    connection = undefined;
    entries = [];
    file = undefined;
  }
  function check() {
    if (!host.mounted) throw Error('STALE_REVISION Chisel 工程已关闭。');
    const edits = current.current.scene.editJournal();
    for (let i = edits.length - 1; i >= 0 && edits[i].seq > journalSequence; i--) {
      if (edits[i].by !== 'agent') throw Error('STALE_REVISION 用户已修改布景，请重新读取。');
    }
  }
  function open(project) {
    const scene = Object.fromEntries(Object.keys(current.current.scene).map(key => [key, (...args) => {
      if (key !== 'hold') check();
      else if (!host.mounted) return;
      return originalEdit(blockoutReady, () => current.current.scene[key](...args));
    }]));
    Object.assign(scene, {
      ...interaction.callbacks,
      forOriginalFunction: (proxy,name,args) => originalFunction(proxy,name,args,blockoutReady),
      placeGroupedKit: (piece,poses,parentId) => placeGroupedKit(scene,piece,poses,parentId),
      download: unavailable, processIteration: unavailable, startFlythrough: unavailable,
      renderCameraPath: unavailable, generateReference: unavailable, referenceDepth: unavailable,
      styleReferencePrompt: unavailable, addSite: unavailable,
      setSite(options) {
        check();
        if (['body','location','radiusMetres','widthMetres','depthMetres'].some(k => options[k] !== undefined)) unavailable();
        return current.current.scene.setSite(options);
      },
      fetchImage(ref, ...args) {
        check();
        const url = localBlobURL(ref);
        if (!url) unavailable();
        return current.current.scene.fetchImage(url, ...args);
      },
    });
    return upstream.open({
      scene,
      exportChat: limit => upstream.chat(entries, {
        sceneId: id, sceneName: project.name, agent: 'codex', bridgeVersion: 'film-scene-local',
      }, limit),
      async download(args, signal) {
        check();
        if (args.transfer !== undefined) return {failed: true, content: '本地导出不接受外部传输地址。'};
        const item = await upstream.download(args, current.current.sceneFile, scene.uploads);
        if (typeof item === 'string') return {failed: true, content: item};
        const blob = await upstream.base64(item.blob);
        signal.throwIfAborted();
        check();
        const filename = 'Chisel.' + item.extension;
        file = {type: 'resource', resource: {
          uri: 'chisel://local/' + encodeURIComponent(id) + '/' + encodeURIComponent(filename),
          mimeType: item.blob.type || 'application/octet-stream', blob,
        }};
        return {content: '已返回文件内容 ' + filename + ' (' + item.blob.size + ' bytes)。', failed: false};
      },
    });
  }

  async function call(payload, project) {
    const {name, arguments: args = {}} = payload ?? {};
    if (!host.tools.includes(name)) return failure('未知 Chisel 工具。');
    if (!args || typeof args !== 'object' || Array.isArray(args)) return failure('工具参数必须是对象。');
    if (!host.mounted || project?.id !== id) throw Error('STALE_REVISION Chisel 工程已切换。');
    blockoutReady = payload.blockoutReady === true;
    journalSequence = current.current.scene.editJournal().at(-1)?.seq ?? 0;
    connection ??= open(project);
    const callID = crypto.randomUUID();
    if (name !== 'export_chat') entries = upstream.log(entries, {type: 'call', tool: name, id: callID, args});
    file = undefined;
    interaction.reset();
    let result = await connection.call(name, args);
    if (!result.isError && interaction.response()) {
      result = {...result, content: [{type:'text', text:JSON.stringify(interaction.response())}]};
    }
    check();
    if (name === 'set_plan' && !result.isError && Array.isArray(args.steps)) {
      // The original UI's approval panel isn't mounted in Film Scene.
      for (const part of result.content) if (part.type === 'text') {
        part.text = part.text.replace(upstream.planNotice, '计划已更新到当前场景。请在 Codex 中向用户确认。');
      }
    }
    if (file && !result.isError) result = {...result, content: [...result.content, file]};
    file = undefined;
    if (name !== 'export_chat') {
      entries = upstream.log(entries, {type: 'result', id: callID, result});
      // Keep only the count of returned images for the original chat exporter.
      const entry = entries.at(-1);
      if (entry?.images) entry.images = Array(entry.images.length);
    }
    return result;
  }
  return host;
}
