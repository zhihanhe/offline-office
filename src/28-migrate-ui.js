/* Manual offline migration. Only the confirm button writes to the workspace. */
(function () {
  const el = Zen.el, migration = Zen.migration;
  const button = (name, onclick, cls = 'bordered') => el('button', { class: 'btn ' + cls, onclick }, name);
  const fmt = n => n < 1024 ? n + ' B' : n < 1048576 ? Math.ceil(n / 1024) + ' KB' : (n / 1048576).toFixed(1) + ' MB';
  const details = (row, done) => row.error || row.skip || [
    row.duplicate ? '与「' + row.duplicate + '」来源内容相同' : '',
    row.selected && row.target !== row.doc.name ? (done ? '已命名为「' : '将命名为「') + row.target + '」' : '',
    ...row.notes,
  ].filter(Boolean).join(' · ');
  const outcome = (row, done) => row.error ? '失败' : row.skip ? '跳过' :
    !row.selected ? (row.duplicate ? '重复' : '跳过') : done ? '已迁移' :
    row.duplicate ? '保留副本' : row.notes.length ? '需核对' : '可迁移';

  Zen.openMigration = function (files, source) {
    if (document.querySelector('dialog[open]')) return;
    const dialog = el('dialog', { class: 'migration', 'aria-labelledby': 'migration-title' });
    const title = el('h2', { id: 'migration-title' }, '批量迁移');
    const summary = el('p', { role: 'status' });
    const body = el('div', { class: 'migration-body' });
    const foot = el('footer');
    const close = () => dialog.close();
    const x = button('✕', close, 'subtle');
    x.setAttribute('aria-label', '关闭迁移');
    dialog.append(el('header', null, title, x), summary, body, foot);
    dialog.onclose = () => dialog.remove();
    dialog.onkeydown = event => event.stopPropagation();
    document.body.append(dialog);
    dialog.showModal();
    let mode = 'files';
    const notebook = el('input', { type: 'text', 'aria-label': '统一指定笔记本', placeholder: '留空保留各自的笔记本', maxlength: 200 });
    let rows = [], scanning = false, done = false, filter = 'all';
    const choose = async folder => {
      const accept = folder ? undefined : Zen.notes.formats[mode]?.join(',');
      const picked = await Zen.pickFiles({ multiple: true, folder, accept });
      if (picked.length && dialog.open) scan(migration.fileItems(picked));
    };
    function start() {
      rows = [];
      title.textContent = '批量迁移';
      const sources = [
        ['files', '本地文件', '把电脑上的文件或从其他应用导出的资料搬进小木箱。整个过程都在本机完成。', '把文件或文件夹拖到这里', 'Word、Excel、PowerPoint、PDF、图片、笔记等'],
        ['evernote', 'Evernote', '在 Evernote 桌面端导出 ENEX，需要标签时勾选「标签」。缺少笔记本名时按文件名归类。', '把 .enex 文件拖到这里', '公开样本已核对正文、标签和内嵌附件。在线图片不会自动下载。'],
        ['notion', 'Notion', '在 Notion 选择「Markdown 和 CSV」或「HTML」导出。保留原文件名和目录，选择 ZIP 或解压后的文件夹。', '把 Notion 导出包或文件夹拖到这里', '公开样本已核对页面层级、CSV 表格和本地附件。请核对缺失的链接和资源。'],
        ['youdao', '有道云笔记', '支持 XML 1.0.3 版 .note 笔记和 .excalidraw 白板。白板编辑时保留原件。', '把 .note 或 .excalidraw 文件拖到这里', '如果已有 Markdown 或 HTML 文档，请从「本地文件」导入。'],
      ];
      const tabs = el('div', { class: 'migration-sources', role: 'group', 'aria-label': '迁移来源' });
      for (const [id, label] of sources) {
        const tab = button(label, () => {
          if (mode !== id) { mode = id; notebook.value = ''; start(); body.querySelector('[aria-pressed=true]').focus(); }
        }, 'subtle');
        tab.setAttribute('aria-pressed', String(mode === id));
        tabs.append(tab);
      }
      const [, , guide, drop, hint] = sources.find(s => s[0] === mode);
      summary.textContent = guide;
      const buttons = el('div', { class: 'pick-buttons' }, button('选择文件', () => choose(false), 'primary'));
      if ('webkitdirectory' in document.createElement('input')) buttons.append(button('选择文件夹', () => choose(true)));
      body.replaceChildren(tabs, el('div', { class: 'dropzone' }, Zen.icons.box(), el('b', null, drop),
        el('span', null, hint), buttons));
      if (mode !== 'files') {
        if (mode !== 'notion') body.append(el('label', { class: 'book-choice' }, '统一指定笔记本', notebook));
        body.append(el('p', { class: 'notion-tip' },
          mode === 'notion' ? '只保留导出的值，不重建公式或关联。 ' : '',
          el('a', { href: 'https://github.com/zhihanhe/offline-office/blob/main/docs/import-checks.md',
            target: '_blank', rel: 'noopener noreferrer' }, '查看样本来源与实测范围 ↗')));
      }
      foot.replaceChildren(el('small', null, '确认后才写入工作区，原文件不变。'),
        button(mode === 'youdao' ? '从网页迁移有道全库' : '从网页迁移', () => { close(); Zen.openWebMigration(mode); }));
    }
    async function scan(items) {
      if (scanning) return;
      scanning = true;
      filter = 'all';
      rows = [];
      title.textContent = '检查文件';
      const progress = el('progress');
      const current = el('span');
      body.replaceChildren(el('div', { class: 'dropzone' }, progress, current));
      foot.replaceChildren(button('取消检查', close));
      try {
        let tick = performance.now();
        summary.textContent = '正在本机读取文件和附件…';
        const scanned = Zen.notes.scan(items, mode, notebook.value.trim(), () => !dialog.open);
        for await (const item of scanned) {
          if (!dialog.open) return;
          current.textContent = item.path;
          summary.textContent = '已检查 ' + (rows.length + 1) + ' 项';
          if (performance.now() - tick > 32) {
            await new Promise(resolve => setTimeout(resolve, 0));
            if (!dialog.open) return;
            tick = performance.now();
          }
          rows.push(item);
        }
      } catch (err) {
        rows.push({ path: '读取目录', error: err.message, notes: [], selected: false });
      } finally { scanning = false; }
      if (!dialog.open) return;
      if (!rows.length) { start(); summary.textContent = '未发现可读取的文件，请重新选择。'; return; }
      // Directory enumeration order differs by OS. Pick the same default copies on every scan.
      const byPath = new Intl.Collator('zh-CN', { numeric: true });
      const sortPath = r => r.doc?.note?.notion ? Zen.notion.label(r.doc.note.notion, r.doc.name) : r.path;
      rows.sort((a, b) => byPath.compare(sortPath(a), sortPath(b)));
      migration.plan(rows, Zen.state.ws.docs, true);
      draw();
    }
    function report() {
      const records = rows.map(r => ({ source: r.path, bytes: r.size, result: outcome(r, done),
        target: r.selected ? r.target : null, sha256: r.doc?.importSource.sha256 || null,
        ...(r.doc?.note ? { provider: r.doc.note.provider, notebook: r.doc.note.notebook, tags: r.doc.note.tags,
          ...(r.doc.note.notion ? { notion: r.doc.note.notion } : {}),
          attachments: r.doc.note.attachments.map(({ name, size, mime, path }) => ({ name, size, mime, path })) } : {}),
        warnings: r.notes, detail: details(r, done) }));
      Zen.download('migration-report.json', new Blob([JSON.stringify({ completed: done, files: records }, null, 2)], { type: 'application/json' }));
    }
    function confirm() {
      if (done || scanning) return;
      let additions;
      try { additions = migration.commit(rows); }
      catch (err) { draw(); summary.textContent = err.message; return; }
      if (!additions.length) return;
      done = true;
      filter = 'all';
      Zen.library.reset();
      Zen.open(additions[0].id);
      draw();
    }
    function draw(resetScroll = false) {
      const selected = rows.filter(r => r.selected).length;
      const failed = rows.filter(r => r.error).length;
      const warnings = rows.filter(r => r.selected && r.notes.length).length;
      const skipped = rows.length - failed - selected;
      title.textContent = done ? '迁移完成' : '核对迁移内容';
      summary.textContent = '共 ' + rows.length + ' 份 · ' + (done ? '已迁移 ' : '已选 ') + selected +
        ' · 跳过 ' + skipped + ' · 失败 ' + failed + (warnings ? ' · 需核对 ' + warnings : '');
      const imported = rows.filter(r => r.selected && r.doc?.note).map(r => r.doc.note);
      if (imported.some(n => n.notion)) {
        const dbs = imported.filter(n => n.notion?.rows != null);
        summary.textContent += '　|　' + imported.filter(n => n.notion && n.notion.rows == null).length + ' 个页面 · ' +
          dbs.length + ' 个数据库 · ' + dbs.reduce((s, n) => s + n.notion.rows, 0) + ' 条记录 · ' +
          imported.reduce((s, n) => s + n.attachments.length, 0) + ' 个附件';
      } else if (imported.length) summary.textContent += '　|　' + new Set(imported.map(n => n.notebook)).size + ' 个笔记本 · ' +
        new Set(imported.flatMap(n => n.tags)).size + ' 个标签 · ' + imported.reduce((s, n) => s + n.attachments.length, 0) + ' 个附件';
      const controls = el('div', { class: 'review-tools' });
      if (done) controls.append(el('span', null, '请保存本地 HTML。关闭后可一次撤销整批迁移。'));
      else {
        const all = el('input', { type: 'checkbox', 'aria-label': '全选可读文件' });
        all.checked = selected > 0 && selected === rows.filter(r => r.doc).length;
        all.indeterminate = selected > 0 && !all.checked;
        all.onchange = () => {
          rows.forEach(r => { r.selected = !!r.doc && all.checked; });
          migration.plan(rows, Zen.state.ws.docs);
          draw();
        };
        controls.append(el('label', null, all, ' 全选可读文件'), el('span', null, '同名自动编号 · 重复内容默认跳过'),
          button('恢复默认', () => { migration.plan(rows, Zen.state.ws.docs, true); draw(); }, 'subtle'));
      }
      const filters = {
        all: ['全部文件', () => true], issues: ['需核对', r => r.notes.length],
        duplicates: ['重复内容', r => r.duplicate], skipped: ['已跳过', r => !r.selected && !r.error],
        failed: ['读取失败', r => r.error],
      };
      const picker = el('select', { 'aria-label': '筛选迁移结果', onchange: () => { filter = picker.value; draw(true); } });
      for (const [k, [label, test]] of Object.entries(filters)) {
        picker.append(el('option', { value: k, selected: filter === k }, label + ' (' + rows.filter(test).length + ')'));
      }
      controls.append(picker);
      const list = el('div', { class: 'migration-list' });
      const scroll = resetScroll ? 0 : body.querySelector('.migration-list')?.scrollTop || 0;
      for (const [index, row] of rows.entries()) {
        if (!filters[filter][1](row)) continue;
        const check = el('input', { type: 'checkbox', 'aria-label': row.path, disabled: !row.doc, 'data-row': index });
        check.checked = row.selected;
        check.onchange = () => {
          row.selected = check.checked;
          migration.plan(rows, Zen.state.ws.docs);
          draw();
          body.querySelector('[data-row="' + index + '"]')?.focus({ preventScroll: true });
        };
        const note = details(row, done);
        const info = row.doc?.note;
        list.append(el('label', { class: 'migration-row' }, done ? null : check,
          el('span', { class: 'migration-file' }, el('b', null, info ? row.doc.name : row.path),
            info?.notion ? Zen.notion.review(row.doc) : info ? el('small', { class: 'book-preview' }, [info.notebook,
              ...info.tags.map(t => '#' + t), info.attachments.length + ' 个附件'].join(' · ')) : null,
            info && !info.notion ? el('small', null, Zen.notes.providers[info.provider] + ' · ' + row.doc.importSource.path) : null,
            el('small', null, [fmt(row.size || 0), note].filter(Boolean).join(' · '))),
          el('span', { class: 'migration-flag ' + (row.error ? 'bad' : !row.selected ? 'skip' : row.notes.length ? 'warn' : '') }, outcome(row, done))));
      }
      if (!list.childElementCount) list.append(el('p', { class: 'empty-review' }, '该分类下没有文件。'));
      body.replaceChildren(controls, list);
      if (resetScroll) picker.focus();
      list.scrollTop = scroll;
      foot.replaceChildren(button('下载报告', report, 'subtle'), el('span', { class: 'spacer' }));
      if (done) foot.append(button('查看文件', close), button('保存工作区', () => { close(); Zen.saveFile(); }, 'primary'));
      else {
        const ok = button('迁移 ' + selected + ' 份文件', confirm, 'primary');
        ok.disabled = !selected;
        foot.append(button('重新选择', start), ok);
      }
    }

    dialog.ondrop = event => {
      event.preventDefault();
      event.stopPropagation();
      if (!done && !scanning && !rows.length) scan(migration.dropped(event.dataTransfer).items);
    };
    if (source || files?.length) scan(source || migration.fileItems(files));
    else start();
  };

  window.addEventListener('dragover', e => { if (e.dataTransfer?.types.includes('Files')) e.preventDefault(); });
  window.addEventListener('drop', e => {
    if (!e.dataTransfer?.types.includes('Files')) return;
    e.preventDefault();
    if (document.querySelector('dialog[open]')) return;
    const { items, folder } = migration.dropped(e.dataTransfer);
    if (!folder && items.length === 1 && items[0].file.size) Zen.importFile(items[0].file);
    else Zen.openMigration(null, items);
  });
  Zen.command({ id: 'migrate', title: '批量迁移文件或文件夹', group: '文件', run: () => Zen.openMigration() });
})();
