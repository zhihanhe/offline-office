/* Home view: workspace overview, create / import / manage documents. */
Zen.renderHome = function (root) {
  const ws = Zen.state.ws;
  const home = Zen.el('div', { class: 'home' });

  if (ws.__loadError) {
    home.append(Zen.el('div', { style: { background: '#fef2f2', border: '1px solid #fecaca', color: '#991b1b', borderRadius: '10px', padding: '12px 16px', marginBottom: '20px', fontSize: '13.5px' } },
      'The embedded JSON could not be read (', ws.__loadError, '). Started with an empty workspace — the file on disk is untouched until you save.'));
  }
  if (ws.__autosave) {
    const bar = Zen.el('div', { style: { background: '#eef2ff', border: '1px solid #c7d2fe', borderRadius: '10px', padding: '12px 16px', marginBottom: '20px', fontSize: '13.5px', display: 'flex', alignItems: 'center', gap: '10px', flexWrap: 'wrap' } },
      Zen.el('span', null, 'This browser has newer unsaved edits from ' + new Date(ws.__autosave.t).toLocaleString() + '.'),
      Zen.el('span', { class: 'spacer', style: { flex: 1 } }),
      Zen.el('button', { class: 'btn primary', onclick: () => {
        const auto = ws.__autosave.ws;
        Zen.state.ws = auto;
        Zen.markDirty();
        Zen.render();
        Zen.toast('Restored browser backup');
      } }, 'Restore'),
      Zen.el('button', { class: 'btn', onclick: () => {
        try { localStorage.removeItem('zenoffice-auto-' + ws.id); } catch (e) {}
        delete ws.__autosave;
        Zen.render();
      } }, 'Discard'));
    home.append(bar);
  }

  const title = Zen.el('span', {
    contenteditable: 'plaintext-only', spellcheck: 'false',
    onblur: () => { ws.title = title.textContent.trim() || ws.title; title.textContent = ws.title; Zen.markDirty(); },
    onkeydown: e => { if (e.key === 'Enter') { e.preventDefault(); title.blur(); } },
  }, ws.title || 'My Workspace');
  home.append(Zen.el('h1', null, title));
  home.append(Zen.el('p', { class: 'sub' }, 'One file. Slides, docs, sheets and PDFs — editable by you and by AI.'));

  const mk = (type, label, desc, onclick) => {
    const c = Zen.el('button', { class: 'new-card', onclick },
      Zen.el('span', { class: 'ic ' + type }, Zen.icons[type]()),
      Zen.el('b', null, label), Zen.el('span', null, desc));
    return c;
  };
  const create = type => {
    const doc = Zen.newDoc(type);
    ws.docs.push(doc);
    Zen.markDirty();
    Zen.open(doc.id);
  };
  home.append(Zen.el('div', { class: 'new-row' },
    mk('slides', 'Slides', 'Presentation', () => create('slides')),
    mk('doc', 'Doc', 'Rich text', () => create('doc')),
    mk('sheet', 'Sheet', 'Spreadsheet', () => create('sheet')),
    mk('pdf', 'PDF', 'Import a .pdf', async () => {
      const f = await Zen.pickFile('application/pdf,.pdf');
      if (!f) return;
      const bytes = new Uint8Array(await f.arrayBuffer());
      const doc = { id: Zen.uid('d'), type: 'pdf', name: f.name.replace(/\.pdf$/i, ''), data: Zen.bytesToB64(bytes) };
      ws.docs.push(doc);
      Zen.markDirty();
      Zen.open(doc.id);
    }),
  ));

  home.append(Zen.el('div', { style: { display: 'flex', gap: '8px', flexWrap: 'wrap', marginBottom: '30px', marginTop: '-16px' } },
    Zen.el('button', { class: 'btn', onclick: () => Zen.templateGallery() }, '✦ Templates'),
    Zen.el('button', { class: 'btn', onclick: () => Zen.importDialog() }, '↥ Import a file'),
    Zen.el('button', { class: 'btn', onclick: () => Zen.openAiPanel() }, Zen.icons.spark(), 'Ask AI to make it'),
    Zen.el('button', { class: 'btn', onclick: () => Zen.collabDialog() }, '👥 Collaborate'),
    Zen.el('button', { class: 'btn subtle', onclick: () => Zen.showVibeGuide() }, 'How to vibe-slide'),
  ));

  const list = Zen.el('div', { class: 'doc-list' });
  if (!ws.docs.length) list.append(Zen.el('div', { class: 'empty-note' }, 'No documents yet — create one above, or ask an AI assistant to fill this file.'));
  for (const doc of ws.docs) {
    const meta =
      doc.type === 'slides' ? (doc.slides || []).length + ' slides' :
      doc.type === 'doc' ? (doc.blocks || []).length + ' blocks' :
      doc.type === 'sheet' ? (doc.sheets || []).length + ' sheets' :
      Math.round((doc.data || '').length * 3 / 4 / 1024) + ' KB';
    const changed = Zen.changedDocs && Zen.changedDocs.has(doc.id);
    const row = Zen.el('div', { class: 'doc-row' + (changed ? ' changed' : ''), onclick: () => Zen.open(doc.id) },
      Zen.el('span', { class: 'ic ' + doc.type }, Zen.icons[doc.type] ? Zen.icons[doc.type]() : Zen.icons.doc()),
      Zen.el('span', { class: 'grow' },
        Zen.el('div', { class: 'nm' }, doc.name || 'Untitled',
          changed ? Zen.el('span', { class: 'change-dot', title: 'Changed since you last opened this file' }) : null),
        Zen.el('div', { class: 'meta' }, Zen.docTypeLabel[doc.type] || doc.type, ' · ', meta)));
    const menuWrap = Zen.el('span', { class: 'menu-wrap', onclick: e => e.stopPropagation() });
    const menuBtn = Zen.el('button', { class: 'btn subtle', 'data-menu-btn': '1' }, Zen.icons.more());
    menuBtn.addEventListener('click', () => Zen.showMenu(menuBtn, [
      { label: 'Rename…', onclick: () => {
        const inp = Zen.el('input', { value: doc.name, style: { width: '100%', padding: '8px 10px', border: '1px solid var(--line)', borderRadius: '8px' } });
        Zen.dialog({ title: 'Rename', body: inp, actions: [
          { label: 'Cancel' },
          { label: 'Rename', primary: true, onclick: close => { doc.name = inp.value.trim() || doc.name; Zen.markDirty(); close(); Zen.render(); } },
        ] });
        setTimeout(() => { inp.focus(); inp.select(); }, 50);
      } },
      { label: 'Duplicate', onclick: () => {
        const copy = JSON.parse(JSON.stringify(doc));
        copy.id = Zen.uid('d');
        copy.name = doc.name + ' copy';
        ws.docs.splice(ws.docs.indexOf(doc) + 1, 0, copy);
        Zen.markDirty();
        Zen.render();
      } },
      'sep',
      ...(Zen.exportTargets[doc.type] || []).map(t => ({ label: 'Export ' + Zen.exportLabel[t], onclick: () => Zen.exportDoc(doc, t) })),
      'sep',
      { label: 'Delete', danger: true, icon: 'trash', onclick: () => Zen.confirmDlg('Delete', 'Delete “' + doc.name + '”? This cannot be undone after saving.', () => {
        ws.docs.splice(ws.docs.indexOf(doc), 1);
        Zen.markDirty();
        Zen.render();
      }) },
    ]));
    menuWrap.append(menuBtn);
    row.append(menuWrap);
    list.append(row);
  }
  home.append(list);
  root.append(home);
};
