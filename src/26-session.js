/* Session persistence: survive a reload on the same document, the same slide,
   the same cell — and show what changed in the file while you were away.

   Two independent carriers so this works everywhere:
     • the URL hash  (#d=<docId>&s=<slide>)  — survives reload, is shareable,
       and works even when localStorage is blocked
     • localStorage — carries the finer state (cell cursor, scroll) plus a
       content fingerprint of what you last saw, which is how we can tell you
       what an agent changed behind your back. */
(function () {
  const KEY = ws => 'zenoffice-session-' + (ws && ws.id ? ws.id : 'default') + (Zen.workspacePath ? ':' + Zen.workspacePath : '');

  /* Cheap, stable content hash (djb2). We only need "did this change". */
  function hash(str) {
    let h = 5381;
    for (let i = 0; i < str.length; i++) h = ((h << 5) + h + str.charCodeAt(i)) | 0;
    return h.toString(36);
  }

  /* Fingerprint every doc, and every slide inside a slides doc. */
  function fingerprint(ws) {
    const out = {};
    for (const d of (ws.docs || [])) {
      const entry = { all: hash(JSON.stringify(d)), parts: {} };
      if (d.type === 'slides') for (const s of (d.slides || [])) entry.parts[s.id] = hash(JSON.stringify(s));
      out[d.id] = entry;
    }
    return out;
  }

  /* What differs between the fingerprint we stored and the file as loaded. */
  function diff(prev, now) {
    const changed = { docs: [], slides: {}, addedDocs: [], removedDocs: [] };
    if (!prev) return null;
    for (const id of Object.keys(now)) {
      if (!prev[id]) { changed.addedDocs.push(id); changed.docs.push(id); continue; }
      if (prev[id].all === now[id].all) continue;
      changed.docs.push(id);
      const ids = [];
      for (const sid of Object.keys(now[id].parts)) {
        if (prev[id].parts[sid] !== now[id].parts[sid]) ids.push(sid);
      }
      if (ids.length) changed.slides[id] = ids;
    }
    for (const id of Object.keys(prev)) if (!now[id]) changed.removedDocs.push(id);
    return changed;
  }

  /* Slides an agent touched since you last looked — the rail badges these. */
  Zen.changedSlides = new Set();
  Zen.changedDocs = new Set();
  Zen.clearChangeMarks = function () {
    if (!Zen.changedSlides.size && !Zen.changedDocs.size) return;
    Zen.changedSlides.clear();
    Zen.changedDocs.clear();
    Zen.saveSession();
    Zen.render();
  };

  /* ---------- write ---------- */
  let saveTimer = null;
  Zen.saveSession = function (immediate) {
    clearTimeout(saveTimer);
    const write = () => {
      const ws = Zen.state.ws;
      if (!ws) return;
      const v = Zen.state.view;
      // hash: the part that must survive even without localStorage
      const h = v.name === 'doc' && !(Zen.mobile?.active && !Zen.library.reading)
        ? '#d=' + encodeURIComponent(v.id) + (Zen.recallUi(v.id).cur ? '&s=' + (Zen.recallUi(v.id).cur + 1) : '')
        : '';
      if (location.hash !== h) {
        let ok = false;
        try { history.replaceState(history.state, '', location.pathname + location.search + h); ok = true; }
        catch (e) { /* Safari refuses replaceState on file:// */ }
        // Fall back to assigning the hash directly. It adds a history entry,
        // but it is the only carrier that always survives a reload.
        if (!ok) { try { location.hash = h; } catch (e2) {} }
      }
      try {
        localStorage.setItem(KEY(ws), JSON.stringify({
          t: Date.now(),
          view: v,
          ui: Zen.uiState,
          recent: Zen.library.recent,
          fp: fingerprint(ws),
        }));
      } catch (e) { /* private mode / quota */ }
    };
    if (immediate) write(); else saveTimer = setTimeout(write, 250);
  };

  /* ---------- read ---------- */
  Zen.restoreSession = function () {
    const ws = Zen.state.ws;
    let saved = null;
    try { saved = JSON.parse(localStorage.getItem(KEY(ws)) || 'null'); } catch (e) {}

    if (saved && saved.ui) Zen.uiState = Object.assign({}, saved.ui, Zen.uiState);

    // the hash wins over localStorage: it is the explicit, shareable pointer
    const m = /[#&]d=([^&]+)/.exec(location.hash || '');
    const sm = /[#&]s=(\d+)/.exec(location.hash || '');
    let target = null;
    if (m) {
      const id = decodeURIComponent(m[1]);
      if ((ws.docs || []).some(d => d.id === id)) {
        target = { name: 'doc', id };
        if (sm) Zen.rememberUi(id, { cur: Math.max(0, parseInt(sm[1], 10) - 1) });
      }
    } else if (saved && saved.view && saved.view.name === 'doc') {
      if ((ws.docs || []).some(d => d.id === saved.view.id)) target = saved.view;
    }
    if (Array.isArray(saved?.recent)) Zen.library.recent = saved.recent.filter(x => typeof x === 'string').slice(0, 20);
    if (target) Zen.state.view = target;
    // Keep the recovery choice visible before an edit can overwrite a local draft.
    if (m && target && Zen.mobile?.active && !ws.__autosave) Zen.library.reveal(target.id);

    // what changed in the file since we last saw it
    const now = fingerprint(ws);
    const d = saved ? diff(saved.fp, now) : null;
    if (d) {
      for (const id of d.docs) Zen.changedDocs.add(id);
      for (const docId of Object.keys(d.slides)) for (const sid of d.slides[docId]) Zen.changedSlides.add(sid);
    }
    return d;
  };

  /* Announce agent changes and offer to jump straight to the first one. */
  Zen.announceChanges = function (d) {
    if (!d) return;
    const nSlides = Zen.changedSlides.size;
    const nDocs = d.docs.length;
    if (!nDocs && !d.removedDocs.length) return;

    // jump to the first changed slide of the document we are already in
    const cur = Zen.currentDoc();
    let jumped = false;
    if (cur && cur.type === 'slides' && d.slides[cur.id] && d.slides[cur.id].length) {
      const first = (cur.slides || []).findIndex(s => s.id === d.slides[cur.id][0]);
      if (first >= 0 && first !== Zen.recallUi(cur.id).cur) {
        Zen.rememberUi(cur.id, { cur: first });
        Zen.render();          // the jump has to be visible, not just recorded
        jumped = true;
      }
    }

    const parts = [];
    if (nSlides) parts.push(nSlides + ' slide' + (nSlides === 1 ? '' : 's'));
    const otherDocs = d.docs.filter(id => !d.slides[id]).length;
    if (otherDocs) parts.push(otherDocs + ' document' + (otherDocs === 1 ? '' : 's'));
    if (d.addedDocs.length) parts.push(d.addedDocs.length + ' new');
    if (d.removedDocs.length) parts.push(d.removedDocs.length + ' removed');
    if (!parts.length) return;

    const bar = Zen.el('div', { class: 'change-bar' },
      Zen.el('span', { class: 'live-dot' }),
      Zen.el('b', null, '检测到文件更新'),
      Zen.el('span', { class: 'live-label' }, parts.join(' · ')),
      jumped ? Zen.el('span', { class: 'live-hint' }, 'jumped to the first change') : null);

    // let the user step through the changes
    const marked = [...Zen.changedSlides];
    if (marked.length > 1 && cur && cur.type === 'slides') {
      let i = 0;
      bar.append(Zen.el('button', { class: 'btn', onclick: () => {
        const doc = Zen.currentDoc();
        if (!doc || doc.type !== 'slides') return;
        const idxs = (doc.slides || []).map((s, k) => Zen.changedSlides.has(s.id) ? k : -1).filter(k => k >= 0);
        if (!idxs.length) return;
        i = (i + 1) % idxs.length;
        Zen.rememberUi(doc.id, { cur: idxs[i] });
        Zen.render();
      } }, '下一处变更'));
    }
    bar.append(Zen.el('button', { class: 'btn primary', onclick: () => { bar.remove(); Zen.clearChangeMarks(); } }, '知道了'));
    document.body.append(bar);
    setTimeout(() => { if (bar.isConnected) bar.classList.add('dim'); }, 12000);
  };

  /* Keep the session current as you move around. */
  const wrap = (name, fn) => {
    const orig = Zen[name];
    Zen[name] = function () {
      const r = orig.apply(this, arguments);
      fn.apply(this, arguments);
      return r;
    };
  };
  wrap('open', () => Zen.saveSession());
  wrap('goHome', () => Zen.saveSession());
  wrap('rememberUi', () => Zen.saveSession());

  window.addEventListener('beforeunload', () => Zen.saveSession(true));
  document.addEventListener('visibilitychange', () => { if (document.hidden) Zen.saveSession(true); });

  Zen.command({ id: 'clear-marks', title: '清除变更标记', group: 'AI', when: () => Zen.changedSlides.size > 0, run: () => Zen.clearChangeMarks() });
})();
