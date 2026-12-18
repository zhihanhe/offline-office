/* Command registry + palette (Cmd/Ctrl+K) + global keyboard shortcuts.
   Menus, the palette and shortcuts all read from this one registry. */
(function () {
  const CMDS = Zen.commands = [];
  /* {id, title, group, keys?: 'mod+k', when?: () => bool, run: () => void} */
  Zen.command = function (c) { CMDS.push(c); return c; };
  Zen.runCommand = function (id) {
    const c = CMDS.find(x => x.id === id);
    if (!c) { Zen.toast('Unknown command: ' + id); return; }
    if (c.when && !c.when()) { Zen.toast('Not available here'); return; }
    c.run();
  };

  const isMac = /Mac|iPhone|iPad/.test(navigator.platform || navigator.userAgent);
  Zen.keyLabel = keys => keys
    .replace('mod', isMac ? '⌘' : 'Ctrl')
    .replace('shift', isMac ? '⇧' : 'Shift')
    .replace('alt', isMac ? '⌥' : 'Alt')
    .replace(/\+/g, isMac ? '' : '+')
    .toUpperCase();

  function matches(keys, e) {
    const parts = keys.toLowerCase().split('+');
    const key = parts[parts.length - 1];
    const needMod = parts.includes('mod'), needShift = parts.includes('shift'), needAlt = parts.includes('alt');
    const mod = !!(isMac ? e.metaKey : e.ctrlKey);
    if (needMod !== mod) return false;
    if (needShift !== e.shiftKey) return false;
    if (needAlt !== e.altKey) return false;
    const k = (e.key || '').toLowerCase();
    return k === key || (key === 'plus' && (k === '+' || k === '=')) || (key === 'minus' && k === '-');
  }

  const inTextField = e => {
    const t = e.target;
    return t && (t.isContentEditable || ['input', 'textarea', 'select'].includes((t.tagName || '').toLowerCase()));
  };

  document.addEventListener('keydown', e => {
    if (document.querySelector('dialog[open]')) { if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 's') e.preventDefault(); return; }
    if (document.querySelector('.palette')) return; // palette handles its own keys
    for (const c of CMDS) {
      if (!c.keys || !matches(c.keys, e)) continue;
      if (c.textSafe === false && inTextField(e)) continue;
      if (c.when && !c.when()) continue;
      e.preventDefault();
      c.run();
      return;
    }
  }, true);

  /* ---------- palette ---------- */
  function score(q, text) { // subsequence fuzzy match; lower is better, -1 = no match
    q = q.toLowerCase(); text = text.toLowerCase();
    if (!q) return 0;
    let ti = 0, gaps = 0, first = -1;
    for (const ch of q) {
      const at = text.indexOf(ch, ti);
      if (at < 0) return -1;
      if (first < 0) first = at;
      gaps += at - ti;
      ti = at + 1;
    }
    return gaps + first;
  }

  Zen.openPalette = function (prefill) {
    if (document.querySelector('dialog[open]')) { if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 's') e.preventDefault(); return; }
    if (document.querySelector('.palette')) return;
    const overlay = Zen.el('div', { class: 'overlay palette-overlay' });
    const input = Zen.el('input', { class: 'palette-input', placeholder: '搜索命令…', spellcheck: 'false' });
    const list = Zen.el('div', { class: 'palette-list' });
    const box = Zen.el('div', { class: 'palette' }, input, list);
    overlay.append(box);
    document.body.append(overlay);
    let items = [], sel = 0;

    function refresh() {
      const q = input.value.trim();
      items = CMDS
        .filter(c => !c.hidden && (!c.when || c.when()))
        .map(c => ({ c, s: Math.max(score(q, c.title), score(q, (c.group || '') + ' ' + c.title)) }))
        .filter(x => x.s >= 0)
        .sort((a, b) => a.s - b.s || a.c.title.localeCompare(b.c.title))
        .slice(0, 40)
        .map(x => x.c);
      sel = 0;
      draw();
    }
    function draw() {
      list.textContent = '';
      if (!items.length) list.append(Zen.el('div', { class: 'palette-empty' }, '没有匹配命令'));
      items.forEach((c, i) => {
        const row = Zen.el('div', { class: 'palette-row' + (i === sel ? ' sel' : ''), onclick: () => choose(i) },
          Zen.el('span', { class: 'g' }, c.group || ''),
          Zen.el('span', { class: 't' }, c.title),
          c.keys ? Zen.el('span', { class: 'k' }, Zen.keyLabel(c.keys)) : null);
        row.addEventListener('pointerenter', () => { sel = i; draw(); });
        list.append(row);
      });
      const selRow = list.children[sel];
      if (selRow && selRow.scrollIntoView) selRow.scrollIntoView({ block: 'nearest' });
    }
    function choose(i) {
      const c = items[i];
      close();
      if (c) setTimeout(() => c.run(), 0);
    }
    function close() { overlay.remove(); }

    input.addEventListener('input', refresh);
    input.addEventListener('keydown', e => {
      if (e.key === 'ArrowDown') { sel = Math.min(sel + 1, items.length - 1); draw(); e.preventDefault(); }
      else if (e.key === 'ArrowUp') { sel = Math.max(sel - 1, 0); draw(); e.preventDefault(); }
      else if (e.key === 'Enter') { choose(sel); e.preventDefault(); }
      else if (e.key === 'Escape') { close(); e.preventDefault(); }
      e.stopPropagation();
    });
    overlay.addEventListener('pointerdown', e => { if (e.target === overlay) close(); });
    input.value = prefill || '';
    refresh();
    setTimeout(() => input.focus(), 10);
  };

  /* ---------- theme ---------- */
  Zen.setTheme = function (t) {
    document.documentElement.dataset.theme = t;
    try { localStorage.setItem('zenoffice-theme', t); } catch (e) {}
    const b = document.querySelector('[data-act="theme"]');
    if (b) b.textContent = t === 'dark' ? '☀' : '☾';
  };
  Zen.currentTheme = function () {
    let t = null;
    try { t = localStorage.getItem('zenoffice-theme'); } catch (e) {}
    if (t) return t;
    return matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
  };
  Zen.toggleTheme = () => Zen.setTheme(Zen.currentTheme() === 'dark' ? 'light' : 'dark');

  /* ---------- base commands (editors add their own) ---------- */
  const hasDoc = () => !!Zen.currentDoc();
  const isType = t => () => { const d = Zen.currentDoc(); return !!d && d.type === t; };

  Zen.command({ id: 'palette', title: '命令面板', group: '应用', keys: 'mod+k', hidden: true, run: () => Zen.openPalette() });
  Zen.command({ id: 'save', title: '保存文件', group: '文件', keys: 'mod+s', run: () => Zen.saveFile() });
  Zen.command({ id: 'undo', title: '撤销', group: '编辑', keys: 'mod+z', textSafe: false, run: () => Zen.undo() });
  Zen.command({ id: 'redo', title: '重做', group: '编辑', keys: 'mod+shift+z', textSafe: false, run: () => Zen.redo() });
  Zen.command({ id: 'find', title: '查找和替换', group: '编辑', keys: 'mod+f', run: () => Zen.openFind() });
  Zen.command({ id: 'home', title: '返回工作区', group: '前往', keys: 'mod+shift+h', run: () => Zen.goHome() });
  Zen.command({ id: 'theme', title: '切换深色模式', group: '应用', keys: 'mod+shift+d', run: () => Zen.toggleTheme() });
  Zen.command({ id: 'versions', title: '版本历史', group: '文件', run: () => Zen.showVersions() });
  Zen.command({ id: 'saveversion', title: '保存版本快照', group: '文件', run: () => Zen.saveVersion() });
  Zen.command({ id: 'new-slides', title: '新建演示', group: '文件', run: () => Zen.createDoc('slides') });
  Zen.command({ id: 'new-doc', title: '新建文档', group: '文件', run: () => Zen.createDoc('doc') });
  Zen.command({ id: 'new-sheet', title: '新建表格', group: '文件', run: () => Zen.createDoc('sheet') });
  Zen.command({ id: 'import', title: '导入文件（PPTX、DOCX、XLSX、PDF、CSV、MD、图片）', group: '文件', keys: 'mod+o', run: () => Zen.importDialog() });
  Zen.command({ id: 'copyjson', title: '复制工作区 JSON', group: 'AI', run: () => Zen.copyJson() });
  Zen.command({ id: 'pastejson', title: '粘贴工作区 JSON', group: 'AI', run: () => Zen.pasteJson() });
  Zen.command({ id: 'aihelp', title: '本地 AI 使用说明', group: 'AI', run: () => Zen.showVibeGuide() });
  Zen.command({ id: 'print', title: '打印', group: '文件', keys: 'mod+p', when: hasDoc, run: () => window.print() });
  Zen.command({ id: 'export-pptx', title: '导出 PowerPoint (.pptx)', group: '导出', when: isType('slides'), run: () => Zen.exportDoc(Zen.currentDoc(), 'pptx') });
  Zen.command({ id: 'export-docx', title: '导出 Word (.docx)', group: '导出', when: isType('doc'), run: () => Zen.exportDoc(Zen.currentDoc(), 'docx') });
  Zen.command({ id: 'export-xlsx', title: '导出 Excel (.xlsx)', group: '导出', when: isType('sheet'), run: () => Zen.exportDoc(Zen.currentDoc(), 'xlsx') });
  Zen.command({ id: 'export-pdf', title: '导出 PDF', group: '导出', when: hasDoc, run: () => Zen.exportDoc(Zen.currentDoc(), Zen.currentDoc().type === 'pdf' ? 'pdf-file' : 'pdf') });
})();
