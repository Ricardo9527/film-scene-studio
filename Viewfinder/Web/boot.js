const status = document.querySelector('#status');
try {
  const {start} = await import('./viewport.js');
  status.dataset.stage = '打开场景';
  await start();
  status.remove();
} catch (error) {
  status.textContent = (status.dataset.stage ?? '载入取景组件') + ' · ' + error.message;
  window.webkit?.messageHandlers.viewport?.postMessage({error: status.textContent});
  console.error(error);
}
