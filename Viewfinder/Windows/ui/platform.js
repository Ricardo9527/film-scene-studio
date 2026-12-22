// Injected only in the Windows shell, before the shared workspace boots.
(() => {
  if (!window.filmWindows) return
  const commands = new Map([
    ['⌘N', ['KeyN', 'newProject']],
    ['⌘O', ['KeyO', 'openProject']],
    ['⌘S', ['KeyS', 'saveProject']],
    ['⇧⌘S', ['KeyS', 'saveCopy']],
    ['⌘,', ['Comma', 'preferences']]
  ])
  const labels = new Map()
  const actions = new Map()
  for (const [mac, [code, action]] of commands) {
    const shift = mac.includes('⇧')
    actions.set((shift ? 'Shift+' : '') + code, action)
    labels.set(mac, (shift ? 'Ctrl+Shift+' : 'Ctrl+') + mac.at(-1))
  }
  window.filmWindowsUI = {
    label(text) {
      // Only format shortcut strings supplied by Studio. Never rewrite user content.
      return text.replaceAll('⇧ / Ctrl 加逗号句号', 'Shift / Ctrl+Shift 加逗号句号')
        .replaceAll('⌫', 'Delete')
        .replace(/([⌘⇧⌥](?: *[⌘⇧⌥])*)(?: *([A-Z0-9.,`]))?/g, (_, mods, key) => {
          const keys = []
          if (mods.includes('⌘')) keys.push('Ctrl')
          if (mods.includes('⇧')) keys.push('Shift')
          if (mods.includes('⌥')) keys.push('Alt')
          if (key) keys.push(key)
          return labels.get(mods.replaceAll(' ', '') + (key || '')) || keys.join('+')
        })
    }
  }

  // Leave native text editing and the browser's IME composition lifecycle intact.
  // A Ctrl+Alt key can represent a printable AltGr character on Windows.
  let composing = false, ctrl = false
  window.addEventListener('compositionstart', () => { composing = true }, true)
  window.addEventListener('compositionend', () => { composing = false }, true)
  window.addEventListener('keyup', event => { ctrl = event.ctrlKey }, true)
  window.addEventListener('keydown', event => {
    ctrl = event.ctrlKey
    if (composing || event.isComposing || event.keyCode === 229 || event.getModifierState('AltGraph')) {
      event.stopImmediatePropagation()
      return
    }
    if (event.defaultPrevented || !ctrl) return
    if (event.altKey || event.metaKey || (event.shiftKey && ['KeyN','KeyO','KeyI'].includes(event.code))) {
      if (['KeyN','KeyO','KeyS','KeyI','Comma'].includes(event.code)) event.stopImmediatePropagation()
      return
    }
    if (event.target.closest?.('textarea,input,select,[contenteditable]')) {
      if (event.code === 'KeyZ') {
        // Reuse the text edit history used by the native Studio menu. This
        // also prevents Ctrl+Z from being handled twice by the editor.
        event.preventDefault()
        event.stopImmediatePropagation()
        document.execCommand(event.shiftKey ? 'redo' : 'undo')
      }
      return
    }
    const code = actions.get((event.shiftKey ? 'Shift+' : '') + event.code)
    if (!code || document.querySelector('dialog[open],#pop:not([hidden]),.studio-launching,.loadingProject')) return
    event.preventDefault()
    event.stopImmediatePropagation()
    if (!event.repeat) window.filmWindows.request('command', {code}).catch(error => {
      const toast = document.getElementById('toast')
      if (!toast) return
      toast.textContent = error.message
      toast.hidden = false
      setTimeout(() => { if (toast.textContent === error.message) toast.hidden = true }, 2800)
    })
  }, true)

  // Chromium delivers precision touchpad pinches as Ctrl+wheel without a
  // physical Ctrl press. Restore the relative scale for Studio's magnify
  // handler, retaining its hit tests, gesture ownership and camera transition.
  // Physical Ctrl+wheel and ordinary wheels keep the shared wheel math.
  let pinching = false, endTimer
  function finish(phase) {
    clearTimeout(endTimer)
    if (pinching) window.filmStudioMagnify?.(0, lastX, lastY, phase)
    pinching = false
  }
  let lastX, lastY
  window.addEventListener('wheel', event => {
    if (!event.ctrlKey || ctrl || event.deltaMode !== 0 || !window.filmStudioMagnify) return
    if (!pinching && event.target.closest?.('dialog, .viSpace')) return
    event.preventDefault()
    event.stopImmediatePropagation()
    lastX = event.clientX
    lastY = event.clientY
    window.filmStudioMagnify(Math.expm1(-event.deltaY / 100), lastX, lastY, pinching ? 'changed' : 'began')
    pinching = true
    clearTimeout(endTimer)
    endTimer = setTimeout(() => finish('ended'), 160)
  }, {capture: true, passive: false})
  window.addEventListener('blur', () => {
    composing = ctrl = false
    finish('cancelled')
  })
})()
