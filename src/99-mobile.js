/* Single-pane layout. Keep the desktop editors and the file format shared. */
(function () {
  const el = Zen.el, icons = Zen.icons;
  const media = matchMedia('(max-width: 810px), (pointer: coarse) and (max-width: 1030px) and (max-height: 540px)');
  const app = document.getElementById('app');
  const path = d => Zen.svg('<path d="' + d + '"/>');
  icons.pencil = () => path('m4 16-1 5 5-1L21 7l-4-4L4 16Zm10-10 4 4');
  icons.contents = () => path('M8 5h13M8 12h13M8 19h13M3 5h.5M3 12h.5M3 19h.5');
  icons.clock = () => Zen.svg('<circle cx="12" cy="12" r="9"/><path d="M12 6v6l4 2"/>');
  const button = (text, icon, onclick, cls = '') => el('button', { class: cls, onclick }, icon && icons[icon](), text);
  let editing, popup;
  const M = Zen.mobile = {
    get active() { return media.matches; },
    get reading() { return M.active && editing !== Zen.state.view.id; },
    open(id, edit) {
      editing = M.active && edit ? id : null;
      if (!M.active || Zen.library.reading || !Zen.state.ws.docs.some(d => d.id === id)) return;
      // One history entry per trip into the reader, even across file switches.
      try {
        const hash = '#d=' + encodeURIComponent(id);
        if (history.state?.woodboxReader) history.replaceState(history.state, '', hash);
        else {
          if (location.hash.startsWith('#d=')) history.replaceState(null, '', location.pathname + location.search);
          history.pushState({ woodboxReader: true }, '', hash);
        }
      } catch {} // Older file:// implementations only support the back button in the app.
    },
    leave(popped) {
      editing = null;
      document.querySelector('.findbar')?.remove();
      if (!popped && history.state?.woodboxReader) history.back();
    },
    closeSheet() {
      if (!popup) return;
      popup.close();
      popup.remove();
      popup = null;
    },
    sheet(anchor, items, title) {
      M.closeSheet();
      const label = title || anchor.getAttribute('aria-label') || anchor.title || anchor.textContent || '更多操作';
      const dlg = popup = el('dialog', { class: 'mobile-sheet', 'aria-label': label });
      const close = el('button', { 'aria-label': '关闭菜单', onclick: M.closeSheet }, path('M6 6l12 12M18 6 6 18'));
      const body = el('div', { class: 'sheet-actions' });
      dlg.append(el('header', null, el('strong', null, label), close), body);
      for (const it of items) {
        if (it === 'sep') { body.append(el('hr')); continue; }
        const b = button(el('span', null, it.label), it.icon, () => { M.closeSheet(); it.onclick(); });
        if (it.danger) b.className = 'danger';
        body.append(b);
      }
      dlg.onclick = e => { if (e.target === dlg) M.closeSheet(); };
      dlg.onclose = () => { if (popup === dlg) popup = null; dlg.remove(); };
      document.body.append(dlg);
      dlg.showModal();
    },
    library(library, filter, create, hasNotes, select) {
      const chips = el('div', { class: 'type-strip', role: 'group', 'aria-label': '按类型筛选' });
      const tabs = [['all', '全部'], ['doc', '文档'], ['sheet', '表格'], ['slides', '演示'], ['pdf', 'PDF']];
      if (hasNotes) tabs.splice(1, 0, ['note', '笔记']);
      if (tabs.some(([id]) => id === filter)) {
        for (const [id, name] of tabs) {
          const b = button(name, null, () => select(id, undefined, true));
          b.setAttribute('aria-pressed', String(filter === id));
          chips.append(b);
        }
        library.append(chips);
        requestAnimationFrame(() => {
          const b = chips.querySelector('[aria-pressed=true]');
          if (b?.offsetLeft + b?.offsetWidth > chips.clientWidth) chips.scrollLeft = b.offsetLeft - chips.clientWidth / 2;
        });
      }
      const open = (id, label, icon) => {
        const b = button(label, icon, () => select(id));
        if (id === filter || (id === 'all' && !['recent', 'star'].includes(filter))) b.setAttribute('aria-current', 'page');
        return b;
      };
      const add = button('新建', 'plus', () => create(add), 'create');
      const pick = button('导入', 'import', () => M.sheet(pick, [
        { label: '从本机选择文件', icon: 'import', onclick: () => Zen.importDialog() },
        { label: '批量迁移', icon: 'migrate', onclick: () => Zen.openMigration() },
        { label: '从网页迁移（电脑扩展）', icon: 'extension', onclick: () => Zen.openWebMigration() },
        { label: 'S3 对象存储', icon: 'cloud', onclick: Zen.openS3 },
      ], '导入资料'));
      library.append(el('nav', { class: 'mobile-dock', 'aria-label': '文件导航' },
        open('all', '文件', 'folder'), open('recent', '最近', 'clock'), add, open('star', '收藏', 'star'), pick));
      const save = button('保存', 'save', Zen.saveFile, 'library-save');
      save.title = '保存整个工作区到本地 HTML';
      library.querySelector('header').append(save);
    },
    more(bar, doc, tools) {
      const b = el('button', { class: 'btn mobile-more', 'aria-label': '文件操作', title: '文件操作' }, icons.more());
      b.onclick = () => M.sheet(b, [
        { label: '切换文件', icon: 'all', onclick: () => switchFile(b, doc) },
        { label: '重命名', icon: 'pencil', onclick: () => {
          const name = bar.querySelector('.doc-name');
          name.contentEditable = 'plaintext-only';
          name.onblur = () => name.contentEditable = 'false';
          name.focus();
          getSelection().selectAllChildren(name);
        } },
        { label: doc.favorite ? '取消收藏' : '加入收藏', icon: 'star', onclick: () => Zen.library.toggleStar(doc) },
        { label: '导出文件', icon: 'export', onclick: () => M.sheet(b,
          Zen.exportTargets[doc.type].map(t => ({ label: Zen.exportLabel[t], icon: doc.type, onclick: () => Zen.exportDoc(doc, t) })), '导出文件') },
        { label: '保存整个工作区为 HTML', icon: 'save', onclick: Zen.saveFile }, 'sep',
        { label: 'S3 对象存储', icon: 'cloud', onclick: Zen.openS3 },
        { label: '命令面板', icon: 'grid', onclick: () => Zen.openPalette() },
        { label: '更多工具', icon: 'more', onclick: () => M.sheet(b, tools, '工具') },
      ], doc.name);
      bar.append(b);
    },
    protect(page, locked) {
      for (const node of page.querySelectorAll('.dblock [contenteditable]')) {
        if (locked) {
          node.dataset.originalEdit ??= node.contentEditable;
          node.contentEditable = 'false';
        } else if (node.dataset.originalEdit) {
          node.contentEditable = node.dataset.originalEdit;
          delete node.dataset.originalEdit;
        }
      }
      for (const box of page.querySelectorAll('.dblock input[type=checkbox]')) box.disabled = locked;
    },
    mount(editor, doc) {
      const root = editor.querySelector('.content');
      const bar = editor.querySelector('.topbar');
      bar.querySelector('.doc-name').contentEditable = 'false';
      const toolbar = root.querySelector('.fmt-toolbar,.slides-toolbar');
      if (!toolbar) return;
      const mode = write => {
        editing = write ? doc.id : null;
        editor.classList.toggle('mobile-edit', write);
        const page = root.querySelector('.doc-page');
        if (page) M.protect(page, !write);
        if (!write) {
          document.activeElement?.blur();
          root.onMobileRead?.();
        }
      };
      const edit = button(doc.type === 'pdf' ? '批注' : '编辑', 'pencil', () => {
        mode(true);
        if (doc.type === 'sheet') {
          const input = root.querySelector('.formula-bar input');
          input.focus(); input.select();
        }
      }, 'mobile-mode');
      const done = button('完成', null, () => { mode(false); Zen.history.flushPending(); }, 'mobile-done');
      const tray = el('div', { class: 'mobile-tools' }, toolbar, done);
      root.append(tray);
      const read = el('div', { class: 'reader-tools', role: 'group', 'aria-label': '阅读工具' });
      if (doc.type === 'sheet') {
        const fbar = root.querySelector('.formula-bar');
        fbar.append(edit);
        fbar.querySelector('input').onfocus = () => mode(true);
      } else {
        if (doc.type === 'doc') {
          read.append(button('大纲', 'contents', Zen.docsApi.toggleOutline),
            button('查找', 'search', () => find(root)),
            button('切换', 'all', e => switchFile(e.currentTarget, doc)));
        } else if (root.mobileControls) read.append(...root.mobileControls);
        read.append(edit);
        root.append(read);
      }
      mode(!M.reading);
      if (!M.reading && doc.type === 'doc' && doc.blocks.length === 1 && !doc.blocks[0].text)
        root.querySelector('.dblock .txt')?.focus();
    },
  };

  function switchFile(anchor, current) {
    const docs = Zen.state.ws.docs, order = new Set(Zen.library.recent);
    const recent = [...order].map(id => docs.find(d => d.id === id)).filter(d => d && d !== current);
    const others = docs.filter(d => d !== current && !order.has(d.id));
    const choices = [...recent, ...others].slice(0, 12).map(d => ({
      label: d.name, icon: d.type, onclick: () => Zen.open(d.id),
    }));
    if (choices.length) choices.push('sep');
    choices.push({ label: '返回文件列表', icon: 'folder', onclick: () => Zen.library.showList() });
    M.sheet(anchor, choices, '切换文件');
  }

  // Navigate rendered blocks without modifying the rich text DOM or saved runs.
  function find(root) {
    const scroll = root.querySelector('.doc-scroll');
    const input = el('input', { type: 'search', placeholder: '查找正文', 'aria-label': '查找正文', enterkeyhint: 'next' });
    const count = el('small', { role: 'status' });
    let hits = [], index = 0;
    const clear = () => root.querySelector('.found-block')?.classList.remove('found-block');
    function jump(delta) {
      clear();
      count.textContent = input.value ? '0' : '';
      if (!hits.length) return;
      index = (index + delta + hits.length) % hits.length;
      count.textContent = (index + 1) + '/' + hits.length;
      hits[index].classList.add('found-block');
      hits[index].scrollIntoView({ block: 'center' });
    }
    const close = () => { clear(); row.remove(); };
    const row = el('div', { class: 'mobile-find' }, input, count,
      el('button', { 'aria-label': '上一处', onclick: () => jump(-1) }, path('m6 15 6-6 6 6')),
      el('button', { 'aria-label': '下一处', onclick: () => jump(1) }, icons.down()),
      el('button', { 'aria-label': '关闭查找', onclick: close }, path('M6 6l12 12M18 6 6 18')));
    root.querySelector('.mobile-find')?.remove();
    scroll.before(row);
    input.oninput = () => {
      const q = input.value.toLowerCase();
      hits = q ? [...root.querySelectorAll('.dblock')].filter(b => b.textContent.toLowerCase().includes(q)) : [];
      index = 0;
      jump(0);
    };
    input.onkeydown = e => {
      if (e.isComposing) return;
      if (e.key === 'Escape') close();
      if (e.key === 'Enter') { e.preventDefault(); jump(1); }
    };
    input.focus();
  }

  window.addEventListener('popstate', e => {
    if (!Zen.state.ws || !M.active) return;
    if (e.state?.woodboxReader) {
      const id = new URLSearchParams(location.hash.slice(1)).get('d');
      if (Zen.state.ws.docs.some(d => d.id === id)) {
        Zen.library.reveal(id);
        Zen.state.view = { name: 'doc', id };
        Zen.render();
      }
    } else if (Zen.library.reading && !location.hash) Zen.library.showList(true);
  });
  const viewport = window.visualViewport;
  function resize() {
    if (!viewport) return;
    const keyboard = M.active && Math.abs(viewport.scale - 1) < .03 && innerHeight - viewport.height > 100;
    const style = document.documentElement.style;
    if (keyboard) {
      style.setProperty('--screen-h', viewport.height + 'px');
      style.setProperty('--screen-y', viewport.offsetTop + 'px');
    } else {
      style.removeProperty('--screen-h');
      style.removeProperty('--screen-y');
    }
    app.classList.toggle('keyboard', keyboard);
  }
  viewport?.addEventListener('resize', () => {
    resize();
    if (!app.classList.contains('keyboard')) return;
    requestAnimationFrame(() => {
      const selection = getSelection();
      const scroller = document.activeElement?.closest('.doc-scroll');
      if (!scroller || !selection?.rangeCount || !selection.isCollapsed || !scroller.contains(selection.anchorNode)) return;
      const caret = selection.getRangeAt(0).getBoundingClientRect(), box = scroller.getBoundingClientRect();
      if (caret.height && caret.bottom > box.bottom - 18) scroller.scrollTop += caret.bottom - box.bottom + 18;
      else if (caret.height && caret.top < box.top) scroller.scrollTop -= box.top - caret.top + 12;
    });
  });
  viewport?.addEventListener('scroll', resize);
  media.addEventListener('change', () => {
    if (!Zen.state.ws) return;
    document.activeElement?.blur();
    editing = null;
    resize();
    Zen.render();
  });
})();
