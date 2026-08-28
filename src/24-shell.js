/* Shell wiring for v2: import dispatcher, vibe guide, doc creation, topbar rebuild. */
(function () {
  Zen.createDoc = function (type) {
    const doc = Zen.newDoc(type);
    Zen.state.ws.docs.push(doc);
    Zen.markDirty();
    Zen.open(doc.id);
    return doc;
  };

  /* ---------- import ---------- */
  const EXT_ACCEPT = '.pptx,.docx,.xlsx,.pdf,.csv,.tsv,.md,.markdown,.txt,.json,.html,image/*';

  Zen.importFile = async function (file) {
    const ext = (file.name.split('.').pop() || '').toLowerCase();
    const bytes = new Uint8Array(await file.arrayBuffer());
    const baseName = file.name.replace(/\.[^.]+$/, '');
    let doc = null, report = null;

    if (ext === 'pdf') {
      doc = { id: Zen.uid('d'), type: 'pdf', name: baseName, data: Zen.bytesToB64(bytes) };
    } else if (/^(png|jpg|jpeg|gif|webp|bmp|svg)$/.test(ext) || (file.type || '').startsWith('image/')) {
      const src = await Zen.readAsDataURL(file);
      const dims = await new Promise(res => {
        const im = new Image();
        im.onload = () => res({ w: im.width, h: im.height });
        im.onerror = () => res({ w: 800, h: 600 });
        im.src = src;
      });
      const scale = Math.min(1100 / dims.w, 600 / dims.h, 1);
      const w = Math.round(dims.w * scale), h = Math.round(dims.h * scale);
      doc = { id: Zen.uid('d'), type: 'slides', name: baseName, slides: [{ id: Zen.uid('s'), background: '#ffffff',
        elements: [{ id: Zen.uid('e'), kind: 'image', x: Math.round((1280 - w) / 2), y: Math.round((720 - h) / 2), w, h, src }] }] };
    } else if (Zen.importers && Zen.importers[ext]) {
      const res = await Zen.importers[ext](bytes, file.name);
      doc = res.doc;
      report = res.report;
    } else {
      throw new Error('ZenOffice cannot import .' + ext + ' files yet');
    }
    if (!doc) throw new Error('import produced no document');
    doc.id = doc.id || Zen.uid('d');
    doc.name = doc.name || baseName;
    Zen.state.ws.docs.push(doc);
    Zen.markDirty();
    return { doc, report };
  };

  Zen.importDialog = async function () {
    const f = await Zen.pickFile(EXT_ACCEPT);
    if (!f) return;
    Zen.setStatus('Importing ' + f.name + '…');
    try {
      const { doc, report } = await Zen.importFile(f);
      Zen.setStatus('');
      Zen.open(doc.id);
      if (report && report.notes && report.notes.length) {
        Zen.dialog({
          title: 'Imported “' + doc.name + '”',
          body: Zen.el('div', null,
            Zen.el('p', { style: { marginBottom: '10px' } }, 'The file was imported. A few things could not be carried over exactly:'),
            Zen.el('ul', { style: { paddingLeft: '20px', lineHeight: '1.7' } }, report.notes.map(n => Zen.el('li', null, n)))),
        });
      } else Zen.toast('Imported ' + f.name);
    } catch (e) {
      console.error(e);
      Zen.setStatus('');
      Zen.dialog({ title: 'Import failed', body: Zen.el('p', null, e.message) });
    }
  };

  /* drag & drop anywhere */
  window.addEventListener('dragover', e => { if (e.dataTransfer && e.dataTransfer.types.includes('Files')) e.preventDefault(); });
  window.addEventListener('drop', async e => {
    if (!e.dataTransfer || !e.dataTransfer.files.length) return;
    e.preventDefault();
    for (const f of e.dataTransfer.files) {
      try {
        const { doc } = await Zen.importFile(f);
        Zen.toast('Imported ' + f.name);
        Zen.open(doc.id);
      } catch (err) { Zen.toast('Could not import ' + f.name + ': ' + err.message, 5000); }
    }
  });

  /* ---------- vibe guide ---------- */
  Zen.showVibeGuide = function () {
    const pre = s => Zen.el('pre', { style: { background: 'var(--hover)', padding: '10px 12px', borderRadius: '8px', fontSize: '12px', whiteSpace: 'pre-wrap', margin: '6px 0 14px', fontFamily: 'var(--mono)' } }, s);
    const h = t => Zen.el('div', { style: { fontWeight: '700', marginTop: '4px', marginBottom: '4px' } }, t);
    Zen.dialog({
      title: 'Vibe-sliding with AI',
      body: Zen.el('div', { style: { lineHeight: '1.6' } },
        Zen.el('p', { style: { marginBottom: '14px' } }, 'This whole suite is one HTML file, and your documents are plain JSON inside it. That means you can describe what you want and let an AI write it — then open the file and polish by hand.'),
        h('1 · With a coding agent (Claude Code, Codex, Cursor)'),
        Zen.el('p', null, 'Point the agent at this file and just talk to it:'),
        pre('claude "in zenoffice.html, add a 12-slide deck pitching\n  our Series A — problem, solution, market, traction\n  (bar chart), team, ask. Dark theme, bold titles."'),
        Zen.el('p', null, 'The agent edits the JSON block near the top of the file — there is a schema guide in a comment right above it, so it knows the exact format. Reload the file in your browser and the deck is there. Then iterate: “make slide 4 less wordy”, “switch the chart to a line chart”, “rewrite the ask slide for a European audience”.'),
        h('2 · With any chatbot (Claude, ChatGPT)'),
        Zen.el('p', null, 'Click ', Zen.el('b', null, 'AI → Copy workspace JSON'), ', paste it into the chat with your request, then paste the result back via ', Zen.el('b', null, 'AI → Paste JSON from AI'), '. Prompt that works well:'),
        pre('Here is my ZenOffice workspace JSON.\nAdd a slides document called "Q3 Review" with 8 slides.\nKeep the existing documents untouched.\nReturn ONLY the complete JSON, no commentary.'),
        h('3 · From inside the app'),
        Zen.el('p', null, 'Open the ', Zen.el('b', null, 'AI panel'), ' (⌘/Ctrl+J), add a key for Claude or a local model (Ollama / LM Studio), and ask right here. You get a diff preview before anything changes, and one undo step to reverse it.'),
        h('Tips that make the output good'),
        Zen.el('ul', { style: { paddingLeft: '20px' } },
          Zen.el('li', null, 'Say the slide count and the arc: “10 slides: hook, problem, 3 proof points, demo, pricing, team, ask”.'),
          Zen.el('li', null, 'Ask for charts explicitly — the model can emit real chart data, not screenshots.'),
          Zen.el('li', null, 'Name a look: “dark navy background, one bold sentence per slide, no bullet soup”.'),
          Zen.el('li', null, 'Iterate on one slide at a time once the skeleton exists — that is where it gets fun.'),
          Zen.el('li', null, 'Save a version (⌘K → “Save a version snapshot”) before a big AI rewrite, so you can always go back.'))),
      actions: [{ label: 'Copy workspace JSON', onclick: close => { close(); Zen.copyJson(); } }, { label: 'Got it', primary: true }],
    });
  };

  /* ---------- topbar (v2: history, palette, theme, import) ---------- */
  Zen.renderTopbar = function (root) {
    const doc = Zen.currentDoc();
    const bar = Zen.el('div', { class: 'topbar' });
    bar.append(Zen.el('span', { class: 'logo', onclick: Zen.goHome, title: 'All documents' }, 'Zen', Zen.el('span', { style: { color: 'var(--ink)' } }, 'Office')));
    if (doc) {
      bar.append(Zen.el('button', { class: 'btn subtle', title: 'All documents', onclick: Zen.goHome }, Zen.icons.back()));
      const nm = Zen.el('span', {
        class: 'doc-name', contenteditable: 'plaintext-only', spellcheck: 'false',
        onblur: () => { doc.name = nm.textContent.trim() || doc.name; nm.textContent = doc.name; Zen.markDirty(); },
        onkeydown: e => { if (e.key === 'Enter') { e.preventDefault(); nm.blur(); } },
      }, doc.name);
      bar.append(nm);
    }
    bar.append(Zen.el('button', { class: 'btn subtle', 'data-act': 'undo', title: 'Undo (' + Zen.keyLabel('mod+z') + ')', disabled: !Zen.canUndo(), onclick: () => Zen.undo() }, '↶'));
    bar.append(Zen.el('button', { class: 'btn subtle', 'data-act': 'redo', title: 'Redo', disabled: !Zen.canRedo(), onclick: () => Zen.redo() }, '↷'));
    bar.append(Zen.el('span', { class: 'spacer' }));
    bar.append(Zen.el('span', { class: 'status' }, Zen.state.saveStatus));
    bar.append(Zen.el('span', { class: 'view-actions', style: { display: 'flex', gap: '4px', alignItems: 'center' } }));
    bar.append(Zen.el('button', { class: 'btn subtle', title: 'Command palette (' + Zen.keyLabel('mod+k') + ')', onclick: () => Zen.openPalette() }, '⌘K'));
    bar.append(Zen.el('button', { class: 'btn subtle', 'data-act': 'theme', title: 'Toggle dark mode', onclick: () => Zen.toggleTheme() }, Zen.currentTheme() === 'dark' ? '☀' : '☾'));

    if (doc) {
      const wrap = Zen.el('span', { class: 'menu-wrap' });
      const btn = Zen.el('button', { class: 'btn', 'data-menu-btn': '1' }, Zen.icons.export(), 'Export', Zen.icons.down());
      btn.addEventListener('click', () => Zen.showMenu(btn, (Zen.exportTargets[doc.type] || []).map(t => ({
        label: Zen.exportLabel[t], onclick: () => Zen.exportDoc(doc, t),
      }))));
      wrap.append(btn);
      bar.append(wrap);
    }
    const aiWrap = Zen.el('span', { class: 'menu-wrap' });
    const aiBtn = Zen.el('button', { class: 'btn', 'data-menu-btn': '1' }, Zen.icons.spark(), 'AI', Zen.icons.down());
    aiBtn.addEventListener('click', () => Zen.showMenu(aiBtn, [
      { label: 'Ask AI…', hint: Zen.keyLabel('mod+j'), onclick: () => Zen.openAiPanel && Zen.openAiPanel() },
      'sep',
      { label: 'Copy workspace JSON', icon: 'copy', onclick: () => Zen.copyJson() },
      { label: 'Paste JSON from AI…', onclick: () => Zen.pasteJson() },
      'sep',
      { label: 'How to vibe-slide', onclick: () => Zen.showVibeGuide() },
    ]));
    aiWrap.append(aiBtn);
    bar.append(aiWrap);
    bar.append(Zen.el('button', { class: 'btn primary', onclick: () => Zen.saveFile() }, Zen.icons.save(), 'Save'));
    root.append(bar);
  };
})();
