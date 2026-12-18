/* Persistent library, search results and an editable document pane. */
(function () {
  const el = Zen.el;
  const icons = Zen.icons;
  const svg = path => Zen.svg('<path d="' + path + '"/>');
  icons.import = () => svg('M12 15V3m-5 5 5-5 5 5M3 14v5a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-5');
  icons.grid = () => Zen.svg('<rect x="3" y="3" width="7" height="7" rx="1"/><rect x="14" y="3" width="7" height="7" rx="1"/><rect x="3" y="14" width="7" height="7" rx="1"/><rect x="14" y="14" width="7" height="7" rx="1"/>');
  icons.search = () => Zen.svg('<circle cx="10.5" cy="10.5" r="7"/><path d="m16 16 5 5"/>');
  icons.folder = () => svg('M3 5a1 1 0 0 1 1-1h5l3 3h8a1 1 0 0 1 1 1v10a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z M3 10h18');
  icons.book = () => svg('M5 19V5a2 2 0 0 1 2-2h12v14H7a2 2 0 1 0 0 4h12v-4M9 3v14');
  icons.tag = () => Zen.svg('<path d="M3 4h9l9 9-8 8-10-10z"/><circle cx="8" cy="9" r="1"/>');
  icons.migrate = () => svg('M3 7V5a1 1 0 0 1 1-1h5l3 3h7a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2H4a1 1 0 0 1-1-1v-2M2 13h12m-4-4 4 4-4 4');
  icons.extension = () => svg('M3 5h5a3 3 0 1 1 6 0h5v5a3 3 0 1 1 0 6v5h-5a3 3 0 1 0-6 0H3v-5a3 3 0 1 0 0-6Z');
  icons.star = () => svg('m12 2 3 6.3 7 .9-5 4.9 1.2 7L12 18l-6.2 3.1 1.2-7-5-4.9 7-.9Z');
  icons.all = () => svg('M7 2h9l5 5v11H7z M16 2v5h5M3 6v16h14');
  icons.panel = () => svg('M3 4h18v16H3zM9 4v16');
  icons.sort = () => svg('M3 6h12M3 11h9M3 16h6M18 7v13m-4-4 4 4 4-4');
  icons.box = () => el('img', { class: 'box-mark', src: document.querySelector('link[rel="icon"]').href, alt: '' });
  const types = { doc: '文档', sheet: '表格', slides: '演示', pdf: 'PDF' };
  const labels = { all: '全部文件', recent: '最近打开', note: '笔记', star: '我的收藏', migrate: '已导入', ...types };
  const pathOf = doc => typeof doc.importSource?.path === 'string' ? doc.importSource.path : '';
  const folderOf = doc => pathOf(doc).split('/').slice(0, -1).join('/');
  const isStar = doc => doc.favorite === true;
  const state = { filter: 'all', query: '', sort: 'default', reading: false, focus: false };
  const byName = new Intl.Collator('zh-CN', { numeric: true });
  const ydFolded = new Set();
  function youdaoTree(ws, tree, view) {
    if (!Array.isArray(ws.youdaoFolders)) return;
    const nodes = new Map(), root = [];
    for (const f of ws.youdaoFolders) {
      if (!f || typeof f.name !== 'string' || typeof f.id !== 'string' || !f.id) continue;
      nodes.set(f.id, { ...f, children: [], count: 0 });
    }
    for (const node of nodes.values()) (nodes.get(node.parentId)?.children || root).push(node);
    for (const doc of ws.docs) {
      const path = doc.note?.youdao?.parents;
      if (Array.isArray(path)) for (const id of path) if (nodes.has(id)) nodes.get(id).count++;
    }
    const render = (list, target, depth) => {
      if (depth > 100) return;
      for (const { id, name, children, count } of list.sort((a, b) => byName.compare(a.name, b.name))) {
        const row = el('div', { class: 'notion-node', style: { paddingLeft: Math.min(depth, 6) * 12 + 'px' } });
        const btn = view('yd:' + id, 'folder', count, name);
        btn.setAttribute('aria-label', name);
        target.append(row);
        if (children.length) {
          const branch = el('div');
          const toggle = el('button', { class: 'notion-fold' }, svg('M9 6l6 6-6 6'));
          const draw = () => {
            branch.hidden = ydFolded.has(id);
            toggle.setAttribute('aria-expanded', String(!branch.hidden));
            toggle.setAttribute('aria-label', (branch.hidden ? '展开 ' : '收起 ') + name);
          };
          toggle.onclick = () => { branch.hidden ? ydFolded.delete(id) : ydFolded.add(id); draw(); };
          draw();
          row.append(toggle);
          target.append(branch);
          render(children, branch, depth + 1);
        } else row.append(el('span', { class: 'notion-fold' }));
        row.append(btn);
      }
    };
    const nav = el('div', { class: 'yd-tree', 'aria-label': '有道文件夹' });
    if (root.length) tree.append(el('h3', null, '有道云笔记'), nav);
    render(root, nav, 0);
    if (state.filter.startsWith('yd:')) return nodes.get(state.filter.slice(3))?.name;
  }
  // Search model text only. Never decode attachments, PDF bytes or image data.
  function* fields(doc) {
    yield doc.name;
    yield pathOf(doc);
    const n = doc.note;
    if (n) {
      yield n.notebook;
      if (n.notion) yield Zen.notion.path(n.notion);
      yield Zen.notes.providers[n.provider];
      for (const t of n.tags) yield '#' + t;
      for (const a of n.attachments) yield a.name;
    }
    if (doc.type === 'doc') for (const b of doc.blocks || []) {
      yield b.text || b.caption;
      if (b.kind === 'table') for (const row of b.rows || []) yield* row;
    }
    if (doc.type === 'sheet') for (const tab of doc.sheets || []) {
      yield tab.name;
      for (const k in tab.cells) {
        const c = tab.cells[k];
        if (c?.notionLabel) yield c.notionLabel;
        yield c?.v;
      }
    }
    if (doc.type === 'slides') for (const slide of doc.slides || []) {
      yield slide.notes;
      for (const e of slide.elements || []) {
        yield e.text || e.title;
        if (e.kind === 'table' && Array.isArray(e.rows)) for (const row of e.rows) if (Array.isArray(row)) yield* row;
      }
    }
    if (doc.type === 'pdf') for (const a of doc.annotations || []) yield a.text;
  }
  const hits = new Map();
  function matches(doc) {
    const f = state.filter;
    if (!(f === 'all' || f === doc.type || (f === 'note' && doc.note) || (f === 'recent' && Zen.library.recent.includes(doc.id)) || (f === 'star' && isStar(doc)) ||
      (doc.note?.notion && (f === 'notion' || f === 'tree:' + doc.note.notion.key ||
        doc.note.notion.parents.some(p => f === 'tree:' + p.key))) ||
      (f.startsWith('book:') && doc.note?.notebook === f.slice(5)) ||
      (f.startsWith('yd:') && Array.isArray(doc.note?.youdao?.parents) && doc.note.youdao.parents.includes(f.slice(3))) ||
      (f.startsWith('tag:') && doc.note?.tags.includes(f.slice(4))) ||
      (f === 'migrate' && pathOf(doc)) || (f.startsWith('folder:') && folderOf(doc) === f.slice(7)))) return false;
    const q = state.query.trim().toLowerCase();
    if (!q) return true;
    for (const value of fields(doc)) {
      const text = String(value ?? ''), index = text.toLowerCase().indexOf(q);
      if (index === -1) continue;
      hits.set(doc, { text, index, length: q.length });
      return true;
    }
    return false;
  }
  function filtered() {
    hits.clear();
    const docs = Zen.state.ws.docs.filter(matches);
    if (state.filter === 'recent' && state.sort === 'default')
      docs.sort((a, b) => Zen.library.recent.indexOf(a.id) - Zen.library.recent.indexOf(b.id));
    if (state.sort === 'name') docs.sort((a, b) => byName.compare(a.name, b.name));
    if (state.sort === 'type') docs.sort((a, b) => a.type.localeCompare(b.type) || byName.compare(a.name, b.name));
    return docs;
  }
  function select(filter, id, keepSearch = false) {
    if (Zen.mobile.active && state.reading) Zen.mobile.leave();
    if (filter === 'recent') state.sort = 'default';
    state.filter = filter;
    if (!keepSearch) state.query = '';
    state.focus = state.reading = false;
    Zen.state.view = id ? { name: 'doc', id } : { name: 'home' };
    Zen.render();
    Zen.saveSession();
  }
  function excerpt(doc) {
    const hit = hits.get(doc);
    if (!hit || hit.text === doc.name) return snippet(doc);
    const { text, index, length } = hit;
    const before = (index > 10 ? '…' : '') + text.slice(Math.max(0, index - 10), index);
    return [before, el('mark', null, text.slice(index, index + length)), text.slice(index + length, index + length + 85)];
  }
  function snippet(doc) {
    if (doc.note?.notion) return Zen.notion.path(doc.note.notion) || 'Notion · 顶层页面';
    if (doc.note) return [doc.note.notebook, ...doc.note.tags.map(t => '#' + t)].join(' · ');
    const folder = folderOf(doc);
    if (folder) return folder;
    switch (doc.type) {
      case 'doc': return doc.blocks.find(b => b.kind === 'p' && b.text)?.text || doc.blocks.find(b => b.text)?.text || '空白文档';
      case 'sheet': {
        const sample = [], sheet = doc.sheets[0];
        for (const key in sheet.cells) {
          sample.push(sheet.cells[key]?.v);
          if (sample.length === 6) break;
        }
        return sample.join(' · ') || sheet.name;
      }
      case 'slides': return doc.slides[0].elements.filter(e => e.kind === 'text').map(e => e.text).join(' · ') || '空白幻灯片';
      default: return pathOf(doc) || 'PDF 阅读与批注';
    }
  }
  const description = d => d.note?.notion ? Zen.notion.description(d) : (d.note ? '笔记' : types[d.type]) + ' · ' + meta(d);
  function meta(doc) {
    if (doc.note) return Zen.notes.providers[doc.note.provider] + (doc.note.attachments.length ? ' · ' + doc.note.attachments.length + ' 个附件' : '');
    if (doc.type === 'doc') return doc.blocks.length + ' 个内容块';
    if (doc.type === 'sheet') return doc.sheets.length + ' 个工作表';
    if (doc.type === 'slides') return doc.slides.length + ' 张幻灯片';
    return Math.ceil(doc.data.length * 3 / 4096) + ' KB';
  }
  function toggleStar(doc) {
    if (isStar(doc)) delete doc.favorite;
    else doc.favorite = true;
    Zen.markDirty();
    Zen.render();
  }
  Zen.library = {
    select, recent: [],
    get reading() { return state.reading; },
    refresh() {},
    scroll() { return {}; },
    reset() { Object.assign(state, { filter: 'all', query: '', reading: false, focus: false }); },
    reveal(id) {
      const doc = Zen.state.ws.docs.find(d => d.id === id);
      if (doc) this.recent = [id, ...this.recent.filter(x => x !== id)].slice(0, 20);
      if (doc && !(state.reading && Zen.mobile.active) && !matches(doc)) this.reset();
      state.reading = true;
    },
    toggleFocus() {
      state.focus = !state.focus;
      document.getElementById('app').classList.toggle('focused', state.focus);
      const btn = document.querySelector('.focus-toggle');
      btn.title = state.focus ? '展开文件列表' : '专注编辑';
      btn.setAttribute('aria-pressed', state.focus);
      btn.setAttribute('aria-label', btn.title);
    },
    toggleStar,
    showList(fromHistory = false) {
      document.activeElement?.blur();
      Zen.history.flushPending();
      state.focus = state.reading = false;
      Zen.mobile.leave(fromHistory === true);
      Zen.render();
      Zen.saveSession();
    },
  };
  function actions(ws, doc, button) {
    Zen.showMenu(button, [
      { label: isStar(doc) ? '取消收藏' : '加入收藏', icon: 'star', onclick: () => toggleStar(doc) },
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


  function chooseNew(anchor) {
    Zen.showMenu(anchor, [
      { icon: 'doc', label: '新建文档', onclick: () => Zen.createDoc('doc') },
      { icon: 'sheet', label: '新建表格', onclick: () => Zen.createDoc('sheet') },
      { icon: 'slides', label: '新建演示', onclick: () => Zen.createDoc('slides') },
      { icon: 'pdf', label: '打开 PDF', onclick: () => Zen.importDialog('.pdf') }, 'sep',
      { icon: 'grid', label: '从模板新建', onclick: Zen.templateGallery },
    ], { left: true, title: '新建' });
  }
  const newButton = () => el('button', { class: 'btn primary create', 'data-menu-btn': '1', onclick: e => chooseNew(e.currentTarget) },
    icons.plus(), '新建', icons.down());

  Zen.renderLibrary = function (app, previous) {
    const ws = Zen.state.ws;
    let current = Zen.currentDoc();
    // A phone shows one pane. Do not construct a hidden tree and thousands
    // of rows on each undo, note change or trip through the reader.
    if (Zen.mobile.active && state.reading && current) {
      app.className = 'workspace reading';
      const editor = el('section', { class: 'editor-pane' });
      app.append(editor);
      hits.clear();
      Zen.library.scroll = () => previous;
      Zen.library.refresh = () => {};
      return editor;
    }
    const docs = filtered();
    if (!current || !matches(current)) current = docs[0];
    Zen.state.view = current ? { name: 'doc', id: current.id } : { name: 'home' };
    if (!current) state.reading = state.focus = false;
    app.className = 'workspace' + (state.reading ? ' reading' : '') + (state.focus ? ' focused' : '');
    const nav = el('nav', { class: 'library-nav', 'aria-label': '工作区' });
    const library = el('section', { class: 'library-list', 'aria-label': '文件列表' });
    const editor = el('section', { class: 'editor-pane' });
    const dismiss = () => app.classList.remove('nav-open');
    app.append(nav, el('button', { class: 'nav-dim', 'aria-label': '收起导航', onclick: dismiss }), library, editor);
    const title = el('div', {
      class: 'workspace-name', contenteditable: 'plaintext-only', title: '点击修改工作区名称',
      onblur: () => {
        const name = title.textContent.trim() || ws.title;
        if (name !== ws.title) { ws.title = name; Zen.markDirty(); }
        title.textContent = name;
      },
      onkeydown: e => { if (e.key === 'Enter') { e.preventDefault(); title.blur(); } },
    }, ws.title || '我的工作区');
    const badge = Zen.preview && el('small', {
      title: Zen.preview.fallback ? '暂时无法连接代码仓库，当前显示内置版本' : '仅检查应用版本，不上传工作区',
    }, Zen.preview.fallback ? '备用版' : '预览');
    nav.append(el('button', { class: 'logo', onclick: Zen.goHome }, icons.box(), '小木箱', badge),
      el('div', { class: 'create-row' },
        el('span', { class: 'menu-wrap' }, newButton()),
        el('button', { class: 'btn quick-import', title: '导入文件', 'aria-label': '导入文件',
          onclick: () => { dismiss(); Zen.importDialog(); } }, icons.import())));
    const tree = el('div', { class: 'nav-tree' });
    const item = (label, icon, onclick, active = false, count) => el('button', {
      class: 'nav-item' + (active ? ' selected' : ''), title: label,
      onclick: () => { dismiss(); onclick(); },
    }, icons[icon](), el('span', null, label), count == null ? null : el('small', null, count));
    const view = (filter, icon, count, label = labels[filter]) => item(label, icon, () => select(filter), state.filter === filter, count);
    const count = fn => ws.docs.filter(fn).length;
    const migrate = item('批量迁移', 'migrate', () => Zen.openMigration());
    migrate.classList.add('move-in');
    migrate.append(svg('m9 6 6 6-6 6'));
    nav.append(migrate, item('从网页迁移', 'extension', () => Zen.openWebMigration()));
    tree.append(view('all', 'all', ws.docs.length), view('star', 'star', count(isStar)),
      item('模板库', 'grid', Zen.templateGallery));
    const notionDocs = ws.docs.filter(d => d.note?.notion);
    if (notionDocs.length) Zen.notion.tree(tree, notionDocs, current, state.filter, dismiss);
    const ydHeading = youdaoTree(ws, tree, view);
    const notebooks = new Map(), tags = new Map();
    for (const { note } of ws.docs) if (note) {
      if (!note.notion && !note.youdao) notebooks.set(note.notebook, (notebooks.get(note.notebook) || 0) + 1);
      for (const t of note.tags) tags.set(t, (tags.get(t) || 0) + 1);
    }
    for (const [items, label, icon] of [[notebooks, '笔记本', 'book'], [tags, '标签', 'tag']]) {
      if (!items.size) continue;
      tree.append(el('h3', null, label));
      for (const [name, n] of [...items].sort((a, b) => byName.compare(a[0], b[0])))
        tree.append(view(icon + ':' + name, icon, n, name));
    }
    tree.append(el('h3', null, '文件类型'));
    for (const type in types) tree.append(view(type, type, count(d => d.type === type)));
    tree.append(el('h3', null, '导入与存储'), view('migrate', 'folder', count(pathOf)),
      item('S3 对象存储', 'cloud', Zen.openS3));
    if (!Zen.inbox) tree.append(item('浏览器扩展', 'extension', () => Zen.openExtensions()));
    if (Zen.preview) {
      tree.append(el('a', { class: 'nav-item download-app', href: '/download', download: '小木箱.html',
        title: '下载含示例的离线版。如需保留当前资料，请点「保存」。', onclick: dismiss },
        svg('M12 3v12m-5-5 5 5 5-5M3 14v5a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-5'),
        el('span', null, '下载离线版')));
    }
    const folders = new Map();
    for (const d of ws.docs) {
      if (d.note?.notion || d.note?.youdao) continue;
      const folder = folderOf(d);
      if (folder) folders.set(folder, (folders.get(folder) || 0) + 1);
    }
    if (folders.size) {
      tree.append(el('h3', null, '来源文件夹'));
      for (const [path, n] of folders) tree.append(view('folder:' + path, 'folder', n, path));
    }
    const theme = el('button', { class: 'btn subtle', title: '切换外观', 'aria-label': '切换外观', 'data-act': 'theme',
      onclick: Zen.toggleTheme }, Zen.currentTheme() === 'dark' ? '☀' : '☾');
    nav.append(tree, el('div', { class: 'nav-foot' },
      item('版本历史', 'history', Zen.showVersions),
      el('div', { class: 'profile' }, el('span', { class: 'profile-icon' }, icons.local()),
        el('div', null, title, el('small', null, Zen.inbox ? '扩展本地收件箱' : '本地工作区')), theme)));

    const countLabel = el('span', { class: 'file-count' });
    const list = el('div', { class: 'doc-list' });
    const searchLabel = Zen.mobile.active ? '搜索文件名、正文或附件' : notionDocs.length ? '搜索页面、记录或附件' : notebooks.size || ws.youdaoFolders?.length ? '搜索文件、笔记、标签或附件' : '搜索文件名、正文或路径';
    const query = el('input', { type: 'search', enterkeyhint: 'search', onkeydown: e => {
        if (e.key === 'Enter' && !e.isComposing) query.blur();
      }, placeholder: searchLabel, value: state.query, 'aria-label': searchLabel,
      oninput: () => { state.query = query.value; list.scrollTop = 0; draw(); } });
    const sort = el('button', { class: 'btn subtle', 'data-menu-btn': '1', title: '排序', 'aria-label': '排序' }, icons.sort());
    sort.onclick = () => Zen.showMenu(sort, [['default', '工作区顺序'], ['name', '按名称'], ['type', '按类型']].map(([id, label]) => ({
      label: label + (state.sort === id ? ' ✓' : ''), onclick: () => { state.sort = id; draw(); },
    })));
    const heading = labels[state.filter] || ydHeading || Zen.notion.heading(state.filter, notionDocs) || state.filter.slice(state.filter.indexOf(':') + 1);
    library.append(el('header', null,
      el('button', { class: 'btn nav-toggle', 'aria-label': '展开导航', onclick: () => app.classList.add('nav-open') }, icons.box(), icons.panel()),
      el('h1', { title: heading }, heading), countLabel,
      el('span', { class: 'menu-wrap' }, sort), el('span', { class: 'mobile-new menu-wrap' }, newButton())),
      el('label', { class: 'home-search' }, icons.search(), query));
    if (ws.__loadError) library.append(el('p', { class: 'notice' }, '内嵌数据读取失败，请勿覆盖原文件。', ws.__loadError));
    if (ws.__autosave) library.append(el('div', { class: 'notice' },
      el('p', null, '浏览器备份与文件不同 · ' + new Date(ws.__autosave.t).toLocaleString()),
      el('button', { class: 'btn primary', onclick: () => {
        const auto = ws.__autosave.ws;
        delete ws.__autosave;
        Zen.replaceWorkspace(auto);
      } }, '恢复备份'),
      el('button', { class: 'btn', onclick: () => {
        try { localStorage.removeItem(Zen.draftKey(ws)); } catch {}
        delete ws.__autosave;
        Zen.render();
      } }, '忽略')));
    if (Zen.mobile.active) Zen.mobile.library(library, state.filter, chooseNew, ws.docs.some(d => d.note), select);
    library.append(list);
    function draw(results = filtered()) {
      countLabel.textContent = results.length;
      const scroll = list.scrollTop;
      list.replaceChildren();
      if (!results.length) list.append(el('p', { class: 'empty-note' }, state.query ? '没有匹配的文件' : state.filter === 'recent' ? '打开过的文件会显示在这里' : state.filter === 'star' ? '点文件旁的「更多」即可收藏' : '这里还没有文件'));
      for (const doc of results) {
        const more = el('button', { class: 'btn subtle', 'data-menu-btn': '1', title: '更多操作', 'aria-label': doc.name + ' 更多操作',
          onclick: () => actions(ws, doc, more) }, icons.more());
        list.append(el('div', { class: 'doc-row' + (doc === current ? ' current' : '') },
          el('button', { class: 'file-name', title: pathOf(doc) || doc.name, onclick: () => Zen.open(doc.id) },
            el('span', { class: 'file-title' }, el('span', { class: 'ic ' + doc.type }, icons[doc.type]()),
              el('b', { class: 'nm' }, doc.name), isStar(doc) ? icons.star() : null,
              Zen.changedDocs?.has(doc.id) ? el('span', { class: 'change-dot', title: '文件有改动' }) : null),
            el('span', { class: 'snippet' }, excerpt(doc)),
            el('span', { class: 'meta' }, description(doc))),
          el('span', { class: 'menu-wrap' }, more)));
      }
      list.scrollTop = scroll;
    }
    draw(docs);
    const filter = state.filter;
    tree.scrollTop = previous.nav || 0;
    const same = previous.filter === filter && previous.query === state.query;
    if (same) list.scrollTop = previous.top;
    if (!Zen.mobile.active) list.querySelector('.current')?.scrollIntoView({ block: 'nearest' });
    Zen.library.scroll = () => ({ filter, query: query.value, nav: tree.scrollTop || previous.nav,
      top: same && !list.clientHeight ? previous.top : list.scrollTop });
    // Autosave often follows a single keystroke. Leave other rows and keyboard focus intact.
    Zen.library.refresh = () => {
      const row = list.querySelector('.current');
      if (!current || list.querySelector('.menu')) return;
      if (row && row.querySelector('.nm').textContent !== current.name) { draw(); return; }
      if (!row) { if (matches(current)) draw(); return; }
      if (state.query) { draw(); return; }
      row.querySelector('.snippet').textContent = snippet(current);
      row.querySelector('.meta').textContent = description(current);
    };
    return editor;
  };

  Zen.emptyLibrary = function (root) {
    if (Zen.inbox && !Zen.state.ws.docs.length) {
      root.append(el('div', { class: 'empty-editor' }, icons.box(),
        el('h2', null, '收件箱还是空的'),
        el('p', null, '有道云笔记可以一次迁移整个个人文件夹。也可以迁移已打开的笔记。'),
        el('button', { class: 'btn primary', onclick: () => Zen.openExtensions() }, '开始网页迁移')));
      return;
    }
    root.append(el('div', { class: 'empty-editor' }, icons.box(),
      el('h2', null, '选择或新建文件'), el('p', null, '也可以把文件夹拖到窗口中，批量迁移已有资料。'),
      el('button', { class: 'btn primary', onclick: () => Zen.openMigration() }, '批量迁移')));
  };
})();
