import { contextBridge, ipcRenderer } from 'electron';
import type { Desktop } from './contracts';

const listen = (name: string, callback: (token: string, p: unknown) => void) => {
  const listener = (_: Electron.IpcRendererEvent, token: string, p: unknown) => callback(token, p);
  ipcRenderer.on(name, listener);
  return () => {
    ipcRenderer.off(name, listener);
  };
};
const desktop: Desktop = {
  handoff: (...args) => ipcRenderer.invoke('handoff', ...args),
  library: (...args) => ipcRenderer.invoke('library', ...args),
  manage: (...args) => ipcRenderer.invoke('manage', ...args),
  source: () => ipcRenderer.invoke('key-source'),
  intake: (files) => ipcRenderer.invoke('intake', files),
  preview: (id) => ipcRenderer.invoke('preview', id),
  finish: (...args) => ipcRenderer.invoke('finish', ...args),
  importAsset: (...args) => ipcRenderer.invoke('import-asset', ...args),
  dropped: (...args) => ipcRenderer.invoke('dropped', ...args),
  scene: (...args) => ipcRenderer.invoke('scene', ...args),
  onScene: (callback) => listen('scene-progress', callback),
  video: (...args) => ipcRenderer.invoke('video', ...args),
  onVideo: (callback) => listen('video-progress', callback),
  replace: (...args) => ipcRenderer.invoke('replace', ...args),
  onReplace: (callback) => listen('replace-progress', callback),
  renderBatch: (...args) => ipcRenderer.invoke('renderBatch', ...args),
  onRender: (callback) => listen('render-progress', callback),
  usage: (...args) => ipcRenderer.invoke('usage', ...args),
  onUsage: (callback) => listen('usage-progress', callback),
  references: (...args) => ipcRenderer.invoke('references', ...args),
  splats: (...args) => ipcRenderer.invoke('splats', ...args),
  createFromAsset: (...args) => ipcRenderer.invoke('create-asset', ...args),
  onSplat: (callback) => {
    const listener = (_: Electron.IpcRendererEvent, token: string, p: unknown) => callback(token, p);
    ipcRenderer.on('splat-progress', listener);
    return () => {
      ipcRenderer.off('splat-progress', listener);
    };
  },
  onOpen: (callback) => {
    const listener = (_: Electron.IpcRendererEvent, path: string) => callback(path);
    ipcRenderer.on('system-open', listener);
    return () => {
      ipcRenderer.off('system-open', listener);
    };
  },
  takeOpen: () => ipcRenderer.invoke('take-open'),
  openSystem: (path) => ipcRenderer.invoke('open-system', path),
  choosePhotos: () => ipcRenderer.invoke('choose-photos'),
  stageCrop: (...args) => ipcRenderer.invoke('stage-crop', ...args),
  createMulti: (...args) => ipcRenderer.invoke('create-multi', ...args),
  createText: (...args) => ipcRenderer.invoke('create-text', ...args),
  text: (...args) => ipcRenderer.invoke('text-images', ...args),
  selectText: (...args) => ipcRenderer.invoke('select-text', ...args),
  acceptText: (...args) => ipcRenderer.invoke('accept-text', ...args),
  key: (action, key) => ipcRenderer.invoke('atlas-key', action, key),
  choosePhoto: () => ipcRenderer.invoke('choose-photo'),
  create: (...args) => ipcRenderer.invoke('create', ...args),
  work: (drafts) => ipcRenderer.invoke('work', drafts),
  render: (...args) => ipcRenderer.invoke('render', ...args),
  task: (...args) => ipcRenderer.invoke('task', ...args),
  adopt: (...args) => ipcRenderer.invoke('adopt', ...args),
  edit: (...args) => ipcRenderer.invoke('edit', ...args),
  onProgress: (callback) => {
    const listener = (_: Electron.IpcRendererEvent, ...args: Parameters<typeof callback>) =>
      callback(...args);
    ipcRenderer.on('progress', listener);
    return () => {
      ipcRenderer.off('progress', listener);
    };
  },
  recent: () => ipcRenderer.invoke('recent'),
  open: (path) => ipcRenderer.invoke('open', path),
  session: (id) => ipcRenderer.invoke('session', id),
  save: (drafts) => ipcRenderer.invoke('save', drafts),
  exportImage: (token, path) => ipcRenderer.invoke('export-image', token, path),
};
if (process.isMainFrame) contextBridge.exposeInMainWorld('desktop', desktop);
