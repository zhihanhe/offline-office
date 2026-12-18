/* Notion navigation is derived from the saved page keys, never local file URLs.
   A missing parent remains visible as a folder when importing a subset. */
(function () {
  const T = Zen.notion, el = Zen.el;
  const folded = new Map();
  const byKey = key => Zen.state.ws.docs.find(d => d.note?.notion?.key === key);
  const isDB = doc => doc?.type === 'sheet';
  const icon = doc => isDB(doc) ? Zen.icons.grid() : doc ? Zen.icons.doc() : Zen.icons.folder();
  const of = d => d.note.notion;
  T.open = key => {
    const doc = byKey(key);
    if (doc) Zen.open(doc.id);
    else Zen.toast('此页面尚未导入或已移除。');
  };
  T.description = doc => {
    const n = of(doc), count = doc.note.attachments.length;
    const type = isDB(doc) ? '数据库 · ' + n.rows + ' 条记录' : '页面';
    return type + (count ? ' · ' + count + ' 个附件' : '');
  };
  T.review = doc => el('small', { class: 'book-preview', title: doc.importSource.path },
    ['Notion', T.path(of(doc)), T.description(doc)].filter(Boolean).join(' · '));
  T.heading = (filter, docs) => {
    if (filter === 'notion') return 'Notion';
    if (!filter.startsWith('tree:')) return '';
    const key = filter.slice(5);
    return byKey(key)?.name || docs.find(d => of(d).parents.some(p => p.key === key))?.note.notion.parents.find(p => p.key === key)?.name || 'Notion';
  };

  T.tree = (nav, docs, current, filter, dismiss) => {
    const tree = el('div', { class: 'notion-tree', 'aria-label': 'Notion 页面层级' });
    const nodes = new Map();
    const go = (f, id) => { dismiss(); Zen.library.select(f, id); };
    const all = el('button', { class: 'nav-item' + (filter === 'notion' ? ' selected' : ''),
      onclick: () => go('notion') }, Zen.icons.book(), el('span', null, '全部页面'), el('small', null, docs.length));
    nav.append(el('h3', null, 'Notion'), all, tree);
    for (const doc of docs) {
      let level = nodes;
      for (const p of [...of(doc).parents, { key: of(doc).key, name: doc.name, doc }]) {
        if (!level.has(p.key)) level.set(p.key, { ...p, children: new Map() });
        const node = level.get(p.key);
        if (p.doc && !node.doc) { node.doc = p.doc; node.name = p.name; }
        level = node.children;
      }
    }
    function render(parent, node, depth) {
      const { name, key, doc, children } = node;
      const row = el('div', { class: 'notion-node', style: { paddingLeft: Math.min(6, depth) * 12 + 'px' } });
      const branch = el('div', { class: 'notion-branch' });
      if (children.size) {
        const arrow = el('button', { class: 'notion-fold' }, Zen.svg('<path d="m9 6 6 6-6 6"/>'));
        const update = () => {
          branch.hidden = folded.get(key) ?? (children.size > 10 && !current?.note?.notion?.parents.some(p => p.key === key));
          arrow.setAttribute('aria-expanded', String(!branch.hidden));
          arrow.setAttribute('aria-label', (branch.hidden ? '展开 ' : '收起 ') + name);
        };
        arrow.onclick = () => { folded.set(key, !branch.hidden); update(); };
        update();
        row.append(arrow);
      } else row.append(el('span', { class: 'notion-fold' }));
      const active = filter === 'tree:' + key || (doc && doc === current && !filter.startsWith('tree:'));
      row.append(el('button', { class: 'nav-item' + (active ? ' selected' : ''), title: name, 'aria-label': name,
        onclick: () => go('tree:' + key, doc?.id) }, icon(doc), el('span', null, name)));
      parent.append(row);
      if (children.size) {
        parent.append(branch);
        for (const child of children.values()) render(branch, child, depth + 1);
      }
    }
    for (const node of nodes.values()) render(tree, node, 0);
  };

  T.header = (header, doc) => {
    const meta = of(doc);
    header.classList.add('notion-header');
    const source = el('div', { class: 'note-source notion-crumbs' },
      el('button', { 'aria-label': '查看所有 Notion 页面', onclick: () => Zen.library.select('notion', doc.id) }, Zen.icons.book(), 'Notion'));
    for (const p of meta.parents) {
      const parent = byKey(p.key);
      source.append(el('span', { class: 'notion-divider' }, '›'), parent ?
        el('button', { title: '返回上级页面', onclick: () => T.open(p.key) }, parent.name) : el('span', null, p.name));
    }
    header.append(source);
    if (isDB(doc)) {
      header.classList.add('notion-db');
      source.append(el('span', { class: 'notion-db-count' }, '导入 ' + meta.rows + ' 条记录 · ' + meta.columns + ' 列'));
      return;
    }
    header.append(el('h1', { class: 'note-heading' }, doc.name));
    const children = Zen.state.ws.docs.filter(d => d.note?.notion?.parents.at(-1)?.key === meta.key);
    if (children.length) {
      const links = el('div', { class: 'notion-children', 'aria-label': '下级页面与数据库' });
      for (const child of children) links.append(el('button', { title: child.name, onclick: () => Zen.open(child.id) },
        icon(child), el('span', null, child.name), isDB(child) ? el('small', null, of(child).rows + ' 条') : null));
      header.append(links);
    }
  };
  T.cell = (td, cell, doc) => {
    function action(name, mark, run) {
      const btn = el('button', { class: 'notion-cell', title: name, 'aria-label': name, onclick: run,
        onpointerdown: e => e.stopPropagation(), onkeydown: e => e.stopPropagation() }, mark);
      td.prepend(btn);
    }
    if (Array.isArray(cell.notionFiles)) for (const i of [...cell.notionFiles].reverse()) {
      const file = doc.note.attachments[i];
      if (file) action('下载 ' + file.name, Zen.svg('<path d="M12 3v12m-4-4 4 4 4-4M4 16v4h16v-4"/>'), () => Zen.notes.download(file));
    }
    if (cell.notionPage) action('打开详情 ' + cell.v, Zen.svg('<path d="M9 5h10v10m0-10L6 18"/>'), () => T.open(cell.notionPage));
  };
})();
