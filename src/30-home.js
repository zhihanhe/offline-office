/* Local workspace. All drawings are inline so this view also works on file://. */
(function () {
  const el = Zen.el;
  const icons = Zen.icons;
  icons.import = () => Zen.svg('<path d="M12 15V3m-5 5 5-5 5 5M3 14v5a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-5"/>');
  icons.grid = () => Zen.svg('<rect x="3" y="3" width="7" height="7" rx="1"/><rect x="14" y="3" width="7" height="7" rx="1"/><rect x="3" y="14" width="7" height="7" rx="1"/><rect x="14" y="14" width="7" height="7" rx="1"/>');
  icons.search = () => Zen.svg('<circle cx="10.5" cy="10.5" r="7"/><path d="m16 16 5 5"/>');
  const types = [
    ['doc', '新建文档', 'DOCX'], ['sheet', '新建表格', 'XLSX'],
    ['slides', '新建演示', 'PPTX'], ['pdf', '打开 PDF', 'PDF'],
  ];
  function art(type) {
    const graphic = {
      doc: '<path d="M42 32h17" stroke-width="6"/><path d="M41 45h32M41 54h32M41 63h22" stroke-width="3"/>',
      sheet: '<rect x="40" y="30" width="35" height="36" rx="2" stroke-width="2.5"/><path d="M41 35h33" stroke-width="9"/><path d="M40 48h35M40 57h35M51 40v26M63 40v26"/>',
      slides: '<path d="M59 31a17 17 0 1 0 17 17H59z" fill="currentColor" stroke="none"/><path d="M64 27a17 17 0 0 1 17 17H64z" fill="currentColor" opacity=".55" stroke="none"/>',
      pdf: '<path d="M49 72c6-7 13-24 13-34 0-13-11-10-6 4 5 13 16 22 22 19 7-4-3-9-17-6-14 3-24 11-21 15 2 3 6 5 9 2Z" stroke-width="3.5"/>',
    };
    const svg = Zen.svg('<g stroke="none" fill="currentColor">' +
      '<rect x="13" y="23" width="57" height="71" rx="8" opacity=".23" transform="rotate(-14 42 58)"/>' +
      '<rect x="21" y="16" width="57" height="71" rx="8" opacity=".5" transform="rotate(-5 49 51)"/></g>' +
      '<g transform="rotate(9 58 45)"><path fill="white" stroke="none" d="M30 78V16q0-7 7-7h32l17 17v52q0 7-7 7H37q-7 0-7-7Z"/>' +
      '<path d="M69 9v12q0 5 5 5h12z" stroke="none" fill="currentColor" opacity=".32"/>' + graphic[type] + '</g>');
    svg.setAttribute('viewBox', '0 0 100 100');
    svg.setAttribute('aria-hidden', 'true');
    return svg;
  }

  function actions(ws, doc, button) {
    Zen.showMenu(button, [
      { label: '重命名', onclick: () => {
        const inp = el('input', { class: 'rename', value: doc.name });
        Zen.dialog({ title: '重命名', body: inp, actions: [
          { label: '取消' },
          { label: '保存', primary: true, onclick: close => {
            doc.name = inp.value.trim() || doc.name;
            Zen.markDirty();
            close();
            Zen.render();
          } },
        ] });
        inp.select();
      } },
      { label: '创建副本', icon: 'copy', onclick: () => {
        const copy = JSON.parse(JSON.stringify(doc));
        copy.id = Zen.uid('d');
        copy.name = doc.name + ' 副本';
        ws.docs.splice(ws.docs.indexOf(doc) + 1, 0, copy);
        Zen.markDirty();
        Zen.render();
      } }, 'sep',
      ...Zen.exportTargets[doc.type].map(t => ({ label: '导出 ' + Zen.exportLabel[t], onclick: () => Zen.exportDoc(doc, t) })),
      'sep',
      { label: '删除', danger: true, icon: 'trash', onclick: () => Zen.confirmDlg('删除', '从本地工作区移除「' + doc.name + '」？', () => {
        ws.docs.splice(ws.docs.indexOf(doc), 1);
        Zen.markDirty();
        Zen.render();
      }) },
    ]);
    const menu = button.parentElement.querySelector('.menu');
    if (menu && menu.getBoundingClientRect().bottom > innerHeight - 10 && button.getBoundingClientRect().y > menu.offsetHeight)
      Object.assign(menu.style, { top: 'auto', bottom: '100%' });
  }

  Zen.renderHome = function (root) {
    const ws = Zen.state.ws;
    const home = el('div', { class: 'home' });
    if (ws.__loadError) home.append(el('p', { class: 'notice' }, '无法读取内嵌数据，已打开空工作区。请勿覆盖原文件。', ws.__loadError));
    if (ws.__autosave) home.append(el('div', { class: 'notice' },
      el('span', null, '发现不同的浏览器备份 · ' + new Date(ws.__autosave.t).toLocaleString()),
      el('button', { class: 'btn primary', onclick: () => {
        const auto = ws.__autosave.ws;
        delete ws.__autosave;
        Zen.replaceWorkspace(auto);
      } }, '恢复备份'),
      el('button', { class: 'btn', onclick: () => {
        try { localStorage.removeItem('zenoffice-auto-' + ws.id); } catch {}
        delete ws.__autosave;
        Zen.render();
      } }, '忽略')));
    const title = el('span', {
      contenteditable: 'plaintext-only', spellcheck: 'false', title: '点击修改工作区名称',
      onblur: () => {
        const name = title.textContent.trim() || ws.title;
        if (name !== ws.title) { ws.title = name; Zen.markDirty(); }
        title.textContent = name;
      },
      onkeydown: e => { if (e.key === 'Enter') { e.preventDefault(); title.blur(); } },
    }, ws.title || '我的工作区');
    home.append(el('div', { class: 'home-title' },
      el('h1', null, title),
      el('button', { class: 'btn bordered', onclick: Zen.templateGallery }, icons.grid(), '模板库'),
      el('button', { class: 'btn primary', onclick: () => Zen.importDialog() }, icons.import(), '导入文件')));
    home.append(el('div', { class: 'new-row' }, types.map(([type, label, ext]) =>
      el('button', { class: 'new-card ' + type, onclick: () => type === 'pdf' ? Zen.importDialog('.pdf') : Zen.createDoc(type) },
        el('b', null, label), el('span', null, ext), art(type), el('i', null, type === 'pdf' ? icons.import() : icons.plus())))));

    const list = el('div', { class: 'doc-list' });
    const query = el('input', { type: 'search', placeholder: '搜索文件名', 'aria-label': '搜索文件名', oninput: draw });
    const filter = el('select', { 'aria-label': '文件类型', onchange: draw },
      el('option', { value: '' }, '全部类型'), types.map(([type]) => el('option', { value: type }, Zen.docTypeLabel[type])));
    const count = el('span', { class: 'file-count' });
    home.append(el('div', { class: 'home-tools' }, el('h2', null, '我的文件', count),
      el('label', { class: 'home-search' }, icons.search(), query), filter));
    function draw() {
      const docs = ws.docs.filter(d => (!filter.value || d.type === filter.value) &&
        d.name.toLowerCase().includes(query.value.trim().toLowerCase()));
      count.textContent = docs.length;
      list.replaceChildren(el('div', { class: 'list-head' }, el('span', null, '文件名'), el('span', null, '类型'), el('span', null, '内容')));
      if (!docs.length) list.append(el('div', { class: 'empty-note' }, ws.docs.length ? '没有匹配的文件' : '新建文件，或将本地文件拖到这里'));
      for (const doc of docs) {
        const meta = doc.type === 'slides' ? doc.slides.length + ' 张幻灯片' :
          doc.type === 'doc' ? doc.blocks.length + ' 个段落' :
          doc.type === 'sheet' ? doc.sheets.length + ' 个工作表' :
          Math.ceil(doc.data.length * 3 / 4096) + ' KB';
        const more = el('button', { class: 'btn subtle', 'data-menu-btn': '1', title: '更多操作', onclick: e => {
          e.stopPropagation();
          actions(ws, doc, more);
        } }, icons.more());
        const open = () => Zen.open(doc.id);
        list.append(el('div', { class: 'doc-row', onclick: open },
          el('button', { class: 'file-name', title: doc.name },
            el('span', { class: 'ic ' + doc.type }, icons[doc.type]()),
            el('span', { class: 'nm' }, doc.name),
            Zen.changedDocs?.has(doc.id) ? el('span', { class: 'change-dot', title: '文件有改动' }) : null),
          el('span', { class: 'kind' }, Zen.docTypeLabel[doc.type]), el('span', { class: 'meta' }, meta),
          el('span', { class: 'menu-wrap', onclick: e => e.stopPropagation() }, more)));
      }
    }
    draw();
    home.append(list, el('div', { class: 'home-foot' },
      icons.local(), '文件保存在本机，使用 ' + Zen.keyLabel('mod+s') + ' 保存整个工作区。',
      el('button', { onclick: Zen.showVersions }, icons.history(), '版本历史')));
    root.append(home);
  };
})();
