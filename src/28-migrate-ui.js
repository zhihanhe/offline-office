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
    let rows = [], scanning = false, done = false, filter = 'all';
    const choose = async folder => {
      const picked = await Zen.pickFiles({ multiple: true, folder });
      if (picked.length && dialog.open) scan(migration.fileItems(picked));
    };
    function start() {
      rows = [];
      title.textContent = '批量迁移';
      summary.textContent = '把电脑上的文件或从其他应用导出的资料搬进小木箱。整个过程都在本机完成。';
      const buttons = el('div', { class: 'pick-buttons' }, button('选择文件', () => choose(false), 'primary'));
      if ('webkitdirectory' in document.createElement('input')) buttons.append(button('选择文件夹', () => choose(true)));
      body.replaceChildren(el('div', { class: 'dropzone' },
        Zen.icons.box(), el('b', null, '把文件或文件夹拖到这里'),
        el('span', null, 'Word、Excel、PowerPoint、PDF、Markdown、CSV、图片等'), buttons));
      foot.replaceChildren(el('small', null, '确认后才写入工作区。保留来源相对路径，原文件不变。'));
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
        for await (const item of items) {
          if (!dialog.open) return;
          current.textContent = item.path;
          summary.textContent = '已检查 ' + rows.length + (items.length ? ' / ' + items.length : '') + ' 份文件';
          if (items.length) { progress.max = items.length; progress.value = rows.length; }
          if (performance.now() - tick > 32) {
            await new Promise(resolve => setTimeout(resolve, 0));
            if (!dialog.open) return;
            tick = performance.now();
          }
          rows.push(await migration.inspect(item));
        }
      } catch (err) {
        rows.push({ path: '读取目录', error: err.message, notes: [], selected: false });
      } finally { scanning = false; }
      if (!dialog.open) return;
      if (!rows.length) { start(); summary.textContent = '未发现可读取的文件，请重新选择。'; return; }
      // Directory enumeration order differs by OS. Pick the same default copies on every scan.
      const byPath = new Intl.Collator('zh-CN', { numeric: true });
      rows.sort((a, b) => byPath.compare(a.path, b.path));
      migration.plan(rows, Zen.state.ws.docs, true);
      draw();
    }
    function report() {
      const records = rows.map(r => ({ source: r.path, bytes: r.size, result: outcome(r, done),
        target: r.selected ? r.target : null, sha256: r.doc?.importSource.sha256 || null,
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
        list.append(el('label', { class: 'migration-row' }, done ? null : check,
          el('span', { class: 'migration-file' }, el('b', null, row.path),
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
