/* Only the hosted preview inserts this marker. Remove it before the HTML
   snapshot so a locally saved workspace can never inherit the updater. */
(function () {
  const marker = document.querySelector('meta[name="woodbox-preview"]');
  if (!marker) return;
  marker.remove();
  if (location.protocol !== 'https:' || !/^[a-f0-9]{64}$/.test(marker.content)) return;
  const current = marker.content;
  Zen.preview = { fallback: marker.dataset.fallback === 'true' };
  let touched = false, pending = false, notified = false, lastCheck = -Infinity;
  for (const event of ['pointerdown', 'keydown', 'input', 'drop', 'wheel']) {
    addEventListener(event, () => { touched = true; }, { capture: true, once: true, passive: true });
  }
  function offerUpdate() {
    notified = true;
    clearInterval(timer);
    // Never interrupt anyone who has interacted with the workspace, even if
    // a pending editor buffer has not yet set the workspace's dirty flag.
    if (!touched && !Zen.preview.linked && !Zen.state.dirty && !Zen.state.ws?.__autosave &&
        !Zen.sync?.active && !Zen.live?.running && !document.querySelector('dialog[open], .overlay')) {
      location.reload();
      return;
    }
    const note = Zen.el('div', { class: 'preview-update', role: 'status' },
      Zen.el('span', null, '小木箱有新版，当前内容会留在这个窗口。'),
      Zen.el('a', { href: '/', target: '_blank', rel: 'noopener noreferrer' }, '打开新版'),
      Zen.el('button', { 'aria-label': '关闭更新提示', onclick: () => note.remove() }, '✕'));
    document.body.append(note);
  }
  async function check() {
    if (pending || notified || document.hidden || performance.now() - lastCheck < 5000) return;
    pending = true;
    lastCheck = performance.now();
    try {
      // The version endpoint receives no document content, file name, query, or referrer.
      const reply = await fetch('/_version', {
        cache: 'no-store', mode: 'same-origin', redirect: 'error', referrerPolicy: 'no-referrer',
        signal: AbortSignal.timeout(10000),
      });
      if (!reply.ok || document.hidden) return;
      const result = await reply.json();
      if (/^[a-f0-9]{64}$/.test(result.version) && result.version !== current) offerUpdate();
    } catch { /* An unavailable update must not affect editing. */ }
    finally { pending = false; }
  }
  const timer = setInterval(check, 20000);
  document.addEventListener('visibilitychange', check);
})();
