// Shared Web views post the same structured events as WKScriptMessageHandler.
const send = (data) => parent.postMessage({ token: location.pathname.split('/')[2], data }, location.origin);
window.webkit = { messageHandlers: { viewport: { postMessage: send }, homePreview: { postMessage: send } } };
window.addEventListener(
  'keydown',
  (e) => {
    if (e.isComposing || e.repeat || e.target?.closest?.('input,textarea,[contenteditable]')) return;
    const mod = e.ctrlKey || e.metaKey;
    const code = e.code;
    if (
      (mod && ['KeyZ', 'KeyY', 'KeyC', 'KeyV', 'KeyD', 'KeyG', 'KeyK', 'KeyS', 'Digit0'].includes(code)) ||
      (!mod &&
        (code === 'Backquote' ||
          code === 'KeyK' ||
          (e.shiftKey && ['KeyF', 'KeyR', 'Slash'].includes(code)) ||
          (e.altKey && ['KeyF', 'KeyR'].includes(code))))
    ) {
      if (code !== 'KeyV') e.preventDefault();
      send({
        shortcut: code,
        shiftKey: e.shiftKey,
        altKey: e.altKey,
        ctrlKey: e.ctrlKey,
        metaKey: e.metaKey,
      });
    }
  },
  true,
);
window.addEventListener('pointerdown', () => send({ hideMenu: true }));
window.addEventListener('dragover', (e) => e.preventDefault());
for (const name of ['drop', 'paste'])
  window.addEventListener(name, (e) => {
    const files = Array.from((e.dataTransfer ?? e.clipboardData)?.files ?? []);
    if (files.length) {
      e.preventDefault();
      send({ files });
    }
  });
