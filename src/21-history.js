/* Undo/redo. Workspace-level snapshots, captured when an edit settles, so
   editors need no changes: they keep calling Zen.markDirty(). */
(function () {
  const MAX_DEPTH = 80;
  const MAX_BYTES = 48 * 1024 * 1024; // stop growing before we eat the tab's memory
  // 20-core.js already put flushPending on Zen.history — extend, don't replace.
  const H = Object.assign(Zen.history, { undo: [], redo: [], base: null, bytes: 0, applying: false });

  const clone = ws => {
    const c = JSON.parse(JSON.stringify(ws));
    delete c.__autosave; delete c.__loadError;
    return c;
  };
  const sizeOf = snap => snap.json.length;

  function snapshot() {
    const json = JSON.stringify(clone(Zen.state.ws));
    return { json, view: JSON.parse(JSON.stringify(Zen.state.view)) };
  }
  function trim() {
    while ((H.undo.length > MAX_DEPTH || H.bytes > MAX_BYTES) && H.undo.length > 1) {
      H.bytes -= sizeOf(H.undo.shift());
    }
  }

  /* Called once at boot. */
  H.reset = function () {
    H.base = snapshot();
    H.undo.length = 0;
    H.redo.length = 0;
    H.bytes = 0;
  };

  /* Called when an edit settles (from markDirty's debounce): the state BEFORE
     this edit becomes an undo point. */
  H.commit = function () {
    if (H.applying) return;
    const now = snapshot();
    if (!H.base) { H.base = now; return; }
    if (H.base.json === now.json) return;
    H.undo.push(H.base);
    H.bytes += sizeOf(H.base);
    H.redo.length = 0;
    H.base = now;
    trim();
    Zen.updateHistoryButtons();
  };

  function apply(snap) {
    H.applying = true;
    try {
      Zen.state.ws = JSON.parse(snap.json);
      const v = snap.view;
      // only restore the view if its document still exists
      Zen.state.view = (v.name === 'doc' && !Zen.state.ws.docs.some(d => d.id === v.id)) ? { name: 'home' } : v;
      Zen.state.dirty = true;
      Zen.autosaveNow();
      Zen.render();
    } finally { H.applying = false; }
    Zen.updateHistoryButtons();
  }

  Zen.undo = function () {
    Zen.history.flushPending();
    if (!H.undo.length) { Zen.toast('Nothing to undo'); return; }
    const prev = H.undo.pop();
    H.bytes -= sizeOf(prev);
    H.redo.push(H.base);
    H.base = prev;
    apply(prev);
    Zen.toast('Undo');
  };

  Zen.redo = function () {
    Zen.history.flushPending();
    if (!H.redo.length) { Zen.toast('Nothing to redo'); return; }
    const next = H.redo.pop();
    H.undo.push(H.base);
    H.bytes += sizeOf(H.base);
    H.base = next;
    apply(next);
    Zen.toast('Redo');
  };

  Zen.canUndo = () => H.undo.length > 0;
  Zen.canRedo = () => H.redo.length > 0;

  Zen.updateHistoryButtons = function () {
    const u = document.querySelector('[data-act="undo"]');
    const r = document.querySelector('[data-act="redo"]');
    if (u) u.disabled = !Zen.canUndo();
    if (r) r.disabled = !Zen.canRedo();
  };

  /* ---------- named version snapshots kept inside the file ---------- */
  const MAX_VERSIONS = 20;
  const VERSION_BUDGET = 6 * 1024 * 1024;

  Zen.saveVersion = function (label) {
    const ws = Zen.state.ws;
    if (!Array.isArray(ws.versions)) ws.versions = [];
    const payload = JSON.stringify((() => { const c = clone(ws); delete c.versions; return c; })());
    ws.versions.push({ id: Zen.uid('v'), t: Date.now(), label: label || new Date().toLocaleString(), json: payload });
    while (ws.versions.length > MAX_VERSIONS || ws.versions.reduce((a, v) => a + v.json.length, 0) > VERSION_BUDGET) {
      if (ws.versions.length <= 1) break;
      ws.versions.shift();
    }
    Zen.markDirty();
    Zen.toast('Version saved');
  };

  Zen.showVersions = function () {
    const ws = Zen.state.ws;
    const list = Zen.el('div');
    if (!ws.versions || !ws.versions.length) {
      list.append(Zen.el('p', { style: { color: 'var(--ink-2)' } }, 'No versions saved yet. “Save version” keeps a restorable snapshot inside this file.'));
    }
    for (const v of (ws.versions || []).slice().reverse()) {
      list.append(Zen.el('div', { style: { display: 'flex', alignItems: 'center', gap: '10px', padding: '8px 0', borderBottom: '1px solid var(--line)' } },
        Zen.el('span', { style: { flex: 1 } },
          Zen.el('div', { style: { fontWeight: '600' } }, v.label),
          Zen.el('div', { style: { fontSize: '12px', color: 'var(--ink-2)' } }, new Date(v.t).toLocaleString() + ' · ' + Math.round(v.json.length / 1024) + ' KB')),
        Zen.el('button', { class: 'btn', onclick: () => {
          Zen.confirmDlg('Restore', 'Replace the current workspace with “' + v.label + '”? The current state stays in undo history.', () => {
            const restored = JSON.parse(v.json);
            restored.versions = ws.versions;
            Zen.state.ws = restored;
            Zen.state.view = { name: 'home' };
            Zen.markDirty();
            Zen.render();
            Zen.toast('Restored “' + v.label + '”');
          });
        } }, 'Restore'),
        Zen.el('button', { class: 'btn subtle', onclick: () => {
          ws.versions.splice(ws.versions.indexOf(v), 1);
          Zen.markDirty();
          Zen.showVersions();
        } }, '✕')));
    }
    Zen.closeMenus();
    document.querySelectorAll('.overlay').forEach(o => o.remove());
    Zen.dialog({
      title: 'Version history',
      body: list,
      actions: [
        { label: 'Save version now', onclick: close => { close(); Zen.saveVersion(); } },
        { label: 'Close', primary: true },
      ],
    });
  };
})();
