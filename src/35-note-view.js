/* Local note metadata and attachment downloads. No automatic link previews. */
(function () {
  const N = Zen.notes, el = Zen.el;
  const size = n => n < 1024 ? n + ' B' : n < 1048576 ? Math.ceil(n / 1024) + ' KB' : (n / 1048576).toFixed(1) + ' MB';
  const date = s => {
    const d = new Date(/^\d{10,13}$/.test(s) ? Number(s) * (s.length === 10 ? 1000 : 1) : s);
    return Number.isNaN(d.getTime()) ? '' : d.toLocaleDateString('zh-CN');
  };
  N.download = file => {
    try {
      const bytes = Zen.b64ToBytes(file.data);
      if (bytes.length !== file.size) throw Error();
      Zen.download(N.filename(file.name) || '附件', new Blob([bytes], { type: 'application/octet-stream' }));
    } catch { Zen.toast('附件数据损坏，无法下载。'); }
  };
  N.header = doc => {
    const n = doc.note;
    const header = el('section', { class: 'note-header', 'aria-label': '原笔记信息' });
    const ydFolder = Array.isArray(n.youdao?.parents) && n.youdao.parents.at(-1);
    const source = el('div', { class: 'note-source' }, el('button', {
      title: ydFolder ? '查看来源文件夹' : '查看笔记本', onclick: () => Zen.library.select(ydFolder ? 'yd:' + ydFolder : 'book:' + n.notebook, doc.id),
    }, Zen.icons.book(), n.notebook), el('span', null, N.providers[n.provider]));
    if (n.updated || n.created) {
      const dates = [n.created && '创建于 ' + date(n.created), n.updated && '更新于 ' + date(n.updated)].filter(Boolean);
      source.append(el('time', { title: dates.join(' · ') }, dates.at(-1)));
    }
    if (typeof n.author === 'string' && n.author) source.append(el('span', null, n.author));
    if (typeof n.sourceUrl === 'string' && /^https?:\/\//i.test(n.sourceUrl)) source.append(
      el('a', { href: n.sourceUrl, target: '_blank', rel: 'noopener noreferrer', title: n.sourceUrl }, '原文 ↗'));
    if (n.notion) Zen.notion.header(header, doc);
    else header.append(source, el('h1', { class: 'note-heading' }, doc.name));
    const boards = n.attachments.filter(Zen.board.isBoard);
    for (const file of boards) header.append(Zen.board.preview(file));
    if (ydFolder && (n.youdao.original && !boards.length || n.youdao.issues?.length)) {
      header.append(el('div', { class: 'note-clip-info warning' },
        n.youdao.original ? '已将文件保存在下方附件中。' : '',
        n.youdao.issues?.length ? '部分内容需要核对，请保留有道原件。' : ''));
    }
    if (n.clip && typeof n.clip === 'object') {
      const missing = Number.isSafeInteger(n.clip.missing) && n.clip.missing > 0 ? n.clip.missing : 0;
      header.append(el('div', { class: 'note-clip-info' + (missing ? ' warning' : '') },
        n.clip.board ? '有道白板 · 编辑仅保存在小木箱，原件可在下方下载' :
        n.clip.whiteboard ? '有道白板快照 · 只有 PNG 图片。要编辑图形，请用最新扩展重新迁移源白板。' :
        n.clip.selection ? '网页迁移 · 仅所选文字' : '网页迁移 · 仅含已加载内容',
        missing ? ' · ' + missing + ' 项资源未保存，请回原页面核对' : '',
        n.notion && typeof n.sourceUrl === 'string' && /^https:\/\//i.test(n.sourceUrl) ?
          el('a', { href: n.sourceUrl, target: '_blank', rel: 'noopener noreferrer' }, '　原文 ↗') : null));
    }
    if (n.tags.length) header.append(el('div', { class: 'note-tags' }, n.tags.map(tag =>
      el('button', { title: '按标签筛选', onclick: () => Zen.library.select('tag:' + tag, doc.id) }, '#' + tag))));
    if (n.attachments.length) {
      const files = el('details', { class: 'note-files', open: doc.type !== 'sheet' && n.attachments.length <= 3 },
        el('summary', null, (boards.length ? '原始附件 · ' : '附件 · ') + n.attachments.length));
      const list = el('div');
      for (const file of n.attachments) {
        list.append(el('button', { title: file.name, 'aria-label': '下载附件 ' + file.name, onclick: () => N.download(file) },
          Zen.svg('<path d="M12 3v12m-4-4 4 4 4-4M4 16v4h16v-4"/>'),
          el('span', null, file.name), el('small', null, size(file.size))));
      }
      files.append(list);
      header.append(files);
    }
    return header;
  };
})();
