/* Docs editor: block-based rich text over JSON blocks/runs. */
(function () {
  const TEXT_KINDS = ['p', 'h1', 'h2', 'h3', 'quote', 'code', 'bullet', 'number', 'todo'];

  /* runs -> safe HTML */
  Zen.runsToHtml = function (block) {
    const runs = Array.isArray(block.runs) && block.runs.length ? block.runs : [{ text: block.text || '' }];
    let html = '';
    for (const r of runs) {
      let t = Zen.esc(r.text || '');
      if (!t) continue;
      if (r.code) t = '<code>' + t + '</code>';
      if (r.bold) t = '<b>' + t + '</b>';
      if (r.italic) t = '<i>' + t + '</i>';
      if (r.underline) t = '<u>' + t + '</u>';
      if (r.strike) t = '<s>' + t + '</s>';
      if (r.color) t = '<span style="color:' + Zen.esc(r.color) + '">' + t + '</span>';
      if (/^(https?:\/\/|mailto:)/i.test(r.link || '')) t = '<a href="' + Zen.esc(r.link) + '" target="_blank" rel="noopener noreferrer">' + t + '</a>';
      if (/^notion-page:[a-z0-9%._~-]+$/i.test(r.link || '')) t = '<a class="notion-link" href="#' + Zen.esc(r.link) + '">' + t + '</a>';
      html += t;
    }
    return html;
  };

  /* DOM -> runs */
  function domToRuns(node) {
    const runs = [];
    const walk = (n, ctx) => {
      if (n.nodeType === 3) {
        const text = n.nodeValue;
        if (text) runs.push(Object.assign({ text }, ctx));
        return;
      }
      if (n.nodeType !== 1) return;
      if (n.tagName === 'BR') { runs.push(Object.assign({ text: '\n' }, ctx)); return; }
      const c = Object.assign({}, ctx);
      const tag = n.tagName;
      if (tag === 'B' || tag === 'STRONG') c.bold = true;
      if (tag === 'I' || tag === 'EM') c.italic = true;
      if (tag === 'U') c.underline = true;
      if (tag === 'S' || tag === 'STRIKE' || tag === 'DEL') c.strike = true;
      if (tag === 'CODE') c.code = true;
      if (tag === 'A' && n.getAttribute('href')) c.link = n.getAttribute('href');
      if (tag === 'A' && c.link?.startsWith('#notion-page:')) c.link = c.link.slice(1);
      if (n.style && n.style.color) c.color = n.style.color;
      if (tag === 'FONT' && n.getAttribute('color')) c.color = n.getAttribute('color');
      if (n.style && n.style.fontWeight && parseInt(n.style.fontWeight) >= 600) c.bold = true;
      if (n.style && n.style.fontStyle === 'italic') c.italic = true;
      if ((tag === 'DIV' || tag === 'P') && runs.length && runs[runs.length - 1].text !== '\n') runs.push(Object.assign({ text: '\n' }, ctx));
      for (const ch of n.childNodes) walk(ch, c);
    };
    for (const ch of node.childNodes) walk(ch, {});
    // merge adjacent runs with identical style
    const merged = [];
    for (const r of runs) {
      const prev = merged[merged.length - 1];
      const keyOf = o => JSON.stringify([o.bold, o.italic, o.underline, o.strike, o.code, o.color, o.link]);
      if (prev && keyOf(prev) === keyOf(r)) prev.text += r.text;
      else merged.push(r);
    }
    return merged;
  }

  function syncBlockFromDom(block, txtEl) {
    const runs = domToRuns(txtEl);
    block.text = runs.map(r => r.text).join('');
    const plainOnly = runs.every(r => !r.bold && !r.italic && !r.underline && !r.strike && !r.code && !r.color && !r.link);
    if (plainOnly) delete block.runs; else block.runs = runs;
  }

  Zen.editors.doc = function (root, doc) {
    if (!Array.isArray(doc.blocks) || !doc.blocks.length) doc.blocks = [{ id: Zen.uid('b'), kind: 'p', text: '' }];
    let focusReq = null; // {id, at: 'start'|'end'}

    const toolbar = Zen.el('div', { class: 'fmt-toolbar' });
    const scroll = Zen.el('div', { class: 'doc-scroll' });
    scroll.addEventListener('scroll', () => Zen.rememberUi(doc.id, { scroll: scroll.scrollTop }));
    setTimeout(() => { const st = Zen.recallUi(doc.id).scroll; if (st) scroll.scrollTop = st; }, 0);
    const page = Zen.el('div', { class: 'doc-page' });
    scroll.append(page);
    root.append(toolbar, scroll);

    const blocks = () => doc.blocks;
    const idx = id => blocks().findIndex(b => b.id === id);
    let activeId = null;

    /* ---------- caret helpers ---------- */
    function caretAtStart(elm) {
      const s = getSelection();
      if (!s.rangeCount) return false;
      const r = s.getRangeAt(0).cloneRange();
      r.setStart(elm, 0);
      return r.toString() === '' && s.isCollapsed;
    }
    function caretAtEnd(elm) {
      const s = getSelection();
      if (!s.rangeCount) return false;
      const r = s.getRangeAt(0).cloneRange();
      r.setEnd(elm, elm.childNodes.length);
      return r.toString() === '' && s.isCollapsed;
    }
    function placeCaret(elm, at) {
      const r = document.createRange();
      r.selectNodeContents(elm);
      r.collapse(at === 'start');
      const s = getSelection();
      s.removeAllRanges();
      s.addRange(r);
    }
    /* text after / before the caret (for Enter split) */
    function splitAtCaret(elm) {
      const s = getSelection();
      const r = s.getRangeAt(0);
      const after = document.createRange();
      after.selectNodeContents(elm);
      after.setStart(r.endContainer, r.endOffset);
      const frag = after.extractContents();
      const tmp = document.createElement('div');
      tmp.append(frag);
      return tmp;
    }

    /* ---------- structure ops ---------- */
    function renderAndFocus(id, at) {
      focusReq = id ? { id, at: at || 'end' } : null;
      renderPage();
    }
    function insertBlockAfter(afterId, block) {
      block.id = block.id || Zen.uid('b');
      blocks().splice(idx(afterId) + 1, 0, block);
      Zen.markDirty();
      renderAndFocus(block.id, 'start');
    }
    function removeBlock(id, focusPrevEnd) {
      const i = idx(id);
      if (i < 0) return;
      blocks().splice(i, 1);
      if (!blocks().length) blocks().push({ id: Zen.uid('b'), kind: 'p', text: '' });
      Zen.markDirty();
      const target = blocks()[Math.max(0, i - (focusPrevEnd ? 1 : 0))];
      renderAndFocus(target && target.id, 'end');
    }

    /* ---------- markdown shortcuts ---------- */
    const MD = [
      [/^#\s$/, 'h1'], [/^##\s$/, 'h2'], [/^###\s$/, 'h3'],
      [/^[-*]\s$/, 'bullet'], [/^1[.)]\s$/, 'number'], [/^>\s$/, 'quote'],
      [/^```$/, 'code'], [/^\[\]\s$/, 'todo'], [/^\[ \]\s$/, 'todo'], [/^---$/, 'divider'],
    ];

    /* ---------- render ---------- */
    function renderPage() {
      page.textContent = '';
      if (doc.note) page.append(Zen.notes.header(doc));
      let numCounter = 0;
      for (const b of blocks()) {
        if (b.kind !== 'number') numCounter = 0;
        const wrap = Zen.el('div', { class: 'dblock k-' + b.kind + (b.kind === 'todo' && b.checked ? ' done' : ''), dataset: { id: b.id } });
        if (b.kind === 'divider') {
          wrap.append(Zen.el('hr'));
          wrap.addEventListener('click', () => { activeId = b.id; });
          page.append(wrap); continue;
        }
        if (b.kind === 'image') {
          const cap = Zen.el('div', { class: 'cap', contenteditable: 'plaintext-only', 'data-ph': '图片说明' }, b.caption || '');
          cap.addEventListener('input', () => { b.caption = cap.textContent; Zen.markDirty(); });
          wrap.append(Zen.el('img', { src: Zen.notes.imageSource(doc, b) }), cap);
          page.append(wrap); continue;
        }
        if (b.kind === 'table') {
          wrap.append(buildTable(b));
          page.append(wrap); continue;
        }
        if (b.kind === 'pagebreak') {
          wrap.append(Zen.el('div', { style: { borderTop: '2px dashed var(--line)', textAlign: 'center', margin: '22px 0', position: 'relative' } },
            Zen.el('span', { style: { position: 'relative', top: '-11px', background: 'var(--panel)', padding: '0 10px', fontSize: '11px', color: 'var(--ink-2)' } }, '分页符')));
          wrap.addEventListener('click', () => { activeId = b.id; refreshToolbar(); });
          page.append(wrap); continue;
        }
        if (b.kind === 'toc') {
          const list = Zen.el('div', { style: { border: '1px solid var(--line)', borderRadius: '10px', padding: '14px 18px', margin: '10px 0' } },
            Zen.el('div', { style: { fontWeight: '700', marginBottom: '6px' } }, b.title || '目录'));
          for (const h of Zen.buildToc(doc)) {
            list.append(Zen.el('div', { style: { paddingLeft: ((h.level - 1) * 18) + 'px', fontSize: '14px', lineHeight: '1.8', cursor: 'pointer', color: 'var(--accent)' },
              onclick: () => {
                const node = page.querySelector('[data-id="' + h.id + '"]');
                if (node) node.scrollIntoView({ behavior: 'smooth', block: 'center' });
              } }, h.text));
          }
          if (!Zen.buildToc(doc).length) list.append(Zen.el('div', { style: { color: 'var(--ink-2)', fontSize: '13px' } }, 'Add headings and they will appear here.'));
          wrap.append(list);
          wrap.addEventListener('click', () => { activeId = b.id; refreshToolbar(); });
          page.append(wrap); continue;
        }
        // text-ish blocks
        if (b.indent) wrap.style.marginLeft = (b.indent * 26) + 'px';
        if (b.kind === 'callout') {
          Object.assign(wrap.style, {
            display: 'flex', gap: '10px', alignItems: 'flex-start', background: 'var(--sel)',
            border: '1px solid var(--line)', borderRadius: '10px', padding: '12px 14px', margin: '10px 0',
          });
          const ic = Zen.el('span', { style: { fontSize: '18px', cursor: 'pointer', userSelect: 'none' }, title: 'Change icon' }, b.icon || '💡');
          ic.addEventListener('click', () => {
            if (Zen.mobile?.reading) return;
            const icons = ['💡', '⚠️', '✅', '📌', '🔥', 'ℹ️', '🚧', '❓'];
            b.icon = icons[(icons.indexOf(b.icon || '💡') + 1) % icons.length];
            ic.textContent = b.icon;
            Zen.markDirty();
          });
          wrap.append(ic);
        }
        if (b.kind === 'bullet') wrap.append(Zen.el('span', { class: 'marker' }, ['•', '◦', '▪'][(b.indent || 0) % 3]));
        if (b.kind === 'number') wrap.append(Zen.el('span', { class: 'marker' }, (++numCounter) + '.'));
        if (b.kind === 'todo') {
          const cb = Zen.el('input', { type: 'checkbox' });
          cb.checked = !!b.checked;
          cb.addEventListener('change', () => { b.checked = cb.checked; wrap.classList.toggle('done', cb.checked); Zen.markDirty(); });
          wrap.append(Zen.el('span', { class: 'marker' }, cb));
        }
        const txt = Zen.el('div', { class: 'txt', 'data-ph': b.kind === 'p' ? "输入正文，或用 # 加空格创建标题、- 加空格创建列表…" : '' });
        if (b.kind === 'code') {
          txt.contentEditable = 'plaintext-only';
          txt.textContent = b.text || '';
          // highlight only while not focused, so typing never fights the caret
          const paint = () => { if (document.activeElement !== txt) txt.innerHTML = Zen.highlight(b.text || '', b.lang); };
          paint();
          txt.addEventListener('focus', () => { txt.textContent = b.text || ''; });
          txt.addEventListener('blur', paint);
        } else { txt.contentEditable = 'true'; txt.innerHTML = Zen.runsToHtml(b); }
        txt.addEventListener('focus', () => { activeId = b.id; refreshToolbar(); });
        txt.addEventListener('input', () => {
          if (b.kind === 'code') { b.text = txt.textContent; delete b.runs; }
          else syncBlockFromDom(b, txt);
          Zen.markDirty();
          // markdown triggers
          if (b.kind === 'p') {
            for (const [re, kind] of MD) {
              if (re.test(b.text)) {
                b.kind = kind; b.text = ''; delete b.runs;
                if (kind === 'todo') b.checked = false;
                renderAndFocus(b.id, 'start');
                return;
              }
            }
          }
        });
        txt.addEventListener('keydown', e => onTextKeydown(e, b, txt));
        txt.addEventListener('paste', e => {
          e.preventDefault();
          const t = e.clipboardData.getData('text/plain');
          document.execCommand('insertText', false, b.kind === 'code' ? t : t.replace(/\r/g, ''));
        });
        wrap.append(txt);
        page.append(wrap);
      }
      if (Zen.mobile?.reading) Zen.mobile.protect(page, true);
      if (focusReq) {
        const el = page.querySelector('[data-id="' + focusReq.id + '"] .txt') || page.querySelector('[data-id="' + focusReq.id + '"] [contenteditable]');
        if (el) { el.focus(); placeCaret(el, focusReq.at); }
        focusReq = null;
      }
    }

    function onTextKeydown(e, b, txt) {
      if (e.isComposing || e.keyCode === 229) return;
      if (e.key === 'Tab') {
        e.preventDefault();
        if (['bullet', 'number', 'todo'].includes(b.kind)) {
          b.indent = Zen.clamp((b.indent || 0) + (e.shiftKey ? -1 : 1), 0, 5);
          if (!b.indent) delete b.indent;
          Zen.markDirty();
          renderAndFocus(b.id, 'end');
        } else if (b.kind === 'code') {
          document.execCommand('insertText', false, '  ');
        } else {
          b.indent = Zen.clamp((b.indent || 0) + (e.shiftKey ? -1 : 1), 0, 5);
          if (!b.indent) delete b.indent;
          Zen.markDirty();
          renderAndFocus(b.id, 'end');
        }
        return;
      }
      if (e.key === 'Enter' && !e.shiftKey && b.kind !== 'code') {
        e.preventDefault();
        const tail = splitAtCaret(txt);
        syncBlockFromDom(b, txt);
        const nb = { id: Zen.uid('b'), kind: ['bullet', 'number', 'todo'].includes(b.kind) && b.text !== '' ? b.kind : (['h1', 'h2', 'h3', 'quote'].includes(b.kind) ? 'p' : (b.kind === 'todo' ? 'todo' : b.kind === 'p' ? 'p' : b.kind)) };
        if (['bullet', 'number', 'todo'].includes(b.kind) && b.text === '' && !tail.textContent) { b.kind = 'p'; Zen.markDirty(); renderAndFocus(b.id, 'start'); return; }
        if (nb.kind === 'todo') nb.checked = false;
        const tailRuns = domToRuns(tail);
        nb.text = tailRuns.map(r => r.text).join('');
        if (tailRuns.some(r => r.bold || r.italic || r.underline || r.strike || r.code || r.color || r.link)) nb.runs = tailRuns;
        Zen.markDirty();
        insertBlockAfter(b.id, nb);
      } else if (e.key === 'Enter' && b.kind === 'code' && e.shiftKey) {
        // Shift+Enter leaves the code block
        e.preventDefault();
        insertBlockAfter(b.id, { kind: 'p', text: '' });
      } else if (e.key === 'Backspace' && caretAtStart(txt)) {
        e.preventDefault();
        if (b.kind !== 'p') { b.kind = 'p'; delete b.checked; Zen.markDirty(); renderAndFocus(b.id, 'start'); return; }
        const i = idx(b.id);
        if (i === 0) return;
        const prev = blocks()[i - 1];
        if (!TEXT_KINDS.includes(prev.kind)) { removeBlock(prev.id); return; }
        // merge into previous
        const at = (prev.text || '').length;
        prev.text = (prev.text || '') + (b.text || '');
        if (prev.runs || b.runs) {
          const pr = prev.runs || [{ text: prev.text.slice(0, at) }];
          const br = b.runs || [{ text: b.text || '' }];
          prev.runs = pr.concat(br).filter(r => r.text);
        }
        blocks().splice(i, 1);
        Zen.markDirty();
        focusReq = null;
        renderPage();
        const el = page.querySelector('[data-id="' + prev.id + '"] .txt');
        if (el) { // caret at merge point
          el.focus();
          const r = document.createRange();
          let remaining = at, done = false;
          (function walk(n) {
            if (done) return;
            if (n.nodeType === 3) {
              if (n.nodeValue.length >= remaining) { r.setStart(n, remaining); r.collapse(true); done = true; }
              else remaining -= n.nodeValue.length;
            } else for (const c of n.childNodes) walk(c);
          })(el);
          if (!done) { r.selectNodeContents(el); r.collapse(false); }
          const s = getSelection(); s.removeAllRanges(); s.addRange(r);
        }
      } else if (e.key === 'ArrowDown' && caretAtEnd(txt)) {
        const i = idx(b.id);
        if (i === blocks().length - 1) return;
        e.preventDefault();
        renderFocusNear(i + 1, 'start');
      } else if (e.key === 'ArrowUp' && caretAtStart(txt)) {
        const i = idx(b.id);
        if (i === 0) return;
        e.preventDefault();
        renderFocusNear(i - 1, 'end');
      }
    }
    function renderFocusNear(i, at) {
      // focus nearest focusable block at or beyond i (direction implied by at)
      const dir = at === 'start' ? 1 : -1;
      for (let j = i; j >= 0 && j < blocks().length; j += dir) {
        const el = page.querySelector('[data-id="' + blocks()[j].id + '"] .txt');
        if (el) { el.focus(); placeCaret(el, at); return; }
      }
    }

    /* ---------- tables ---------- */
    function buildTable(b) {
      if (!Array.isArray(b.rows) || !b.rows.length) b.rows = [['', ''], ['', '']];
      const t = Zen.el('table');
      b.rows.forEach((row, ri) => {
        const tr = Zen.el('tr');
        row.forEach((cell, ci) => {
          const tag = (b.header && ri === 0) ? 'th' : 'td';
          const td = Zen.el(tag, { contenteditable: 'plaintext-only' }, cell);
          td.addEventListener('input', () => { b.rows[ri][ci] = td.textContent; Zen.markDirty(); });
          td.addEventListener('focus', () => { activeId = b.id; refreshToolbar(); });
          tr.append(td);
        });
        t.append(tr);
      });
      return t;
    }

    /* ---------- toolbar ---------- */
    function grp(...kids) { return Zen.el('span', { class: 'grp' }, ...kids); }
    function fmtBtn(label, title, cmd, arg) {
      const btn = Zen.el('button', { class: 'tb', title }, label);
      btn.addEventListener('pointerdown', e => e.preventDefault()); // keep selection
      btn.addEventListener('click', () => {
        document.execCommand(cmd, false, arg);
        const b = blocks().find(x => x.id === activeId);
        const el = activeId && page.querySelector('[data-id="' + activeId + '"] .txt');
        if (b && el && b.kind !== 'code') { syncBlockFromDom(b, el); Zen.markDirty(); }
      });
      return btn;
    }

    function refreshToolbar() {
      toolbar.textContent = '';
      const b = blocks().find(x => x.id === activeId) || blocks()[0];
      const typeSel = Zen.el('select', { class: 'tb-sel', title: '段落类型' },
        [['p', '正文'], ['h1', '标题 1'], ['h2', '标题 2'], ['h3', '标题 3'], ['bullet', '项目符号'], ['number', '编号列表'], ['todo', '待办事项'], ['quote', '引用'], ['code', '代码']]
          .map(([v, l]) => Zen.el('option', { value: v, selected: b && b.kind === v }, l)));
      typeSel.addEventListener('change', () => {
        if (!b) return;
        b.kind = typeSel.value;
        if (b.kind === 'todo' && b.checked == null) b.checked = false;
        if (b.kind === 'code') delete b.runs;
        Zen.markDirty();
        renderAndFocus(b.id, 'end');
      });
      const colorInp = Zen.el('input', { type: 'color', value: '#111827', title: '文字颜色' });
      colorInp.addEventListener('pointerdown', e => e.stopPropagation());
      colorInp.addEventListener('input', () => {
        document.execCommand('foreColor', false, colorInp.value);
        const el = activeId && page.querySelector('[data-id="' + activeId + '"] .txt');
        if (b && el && b.kind !== 'code') { syncBlockFromDom(b, el); Zen.markDirty(); }
      });
      toolbar.append(
        grp(typeSel),
        grp(
          fmtBtn('B', 'Bold (Cmd/Ctrl+B)', 'bold'),
          fmtBtn('I', 'Italic (Cmd/Ctrl+I)', 'italic'),
          fmtBtn('U', 'Underline (Cmd/Ctrl+U)', 'underline'),
          fmtBtn('S̶', '删除线', 'strikeThrough'),
          Zen.el('label', { class: 'tb' }, colorInp),
          (() => {
            const btn = Zen.el('button', { class: 'tb', title: '链接' }, '🔗');
            btn.addEventListener('pointerdown', e => e.preventDefault());
            btn.addEventListener('click', () => {
              const sel = getSelection();
              if (!sel.rangeCount || sel.isCollapsed) { Zen.toast('请先选中文字'); return; }
              const range = sel.getRangeAt(0).cloneRange();
              const inp = Zen.el('input', { placeholder: 'https://…', style: { width: '100%', padding: '8px 10px', border: '1px solid var(--line)', borderRadius: '8px' } });
              Zen.dialog({ title: '添加链接', body: inp, actions: [
                { label: '取消' },
                { label: '添加链接', primary: true, onclick: close => {
                  const s2 = getSelection(); s2.removeAllRanges(); s2.addRange(range);
                  document.execCommand('createLink', false, inp.value);
                  const el = activeId && page.querySelector('[data-id="' + activeId + '"] .txt');
                  const bb = blocks().find(x => x.id === activeId);
                  if (bb && el) { syncBlockFromDom(bb, el); Zen.markDirty(); }
                  close();
                } },
              ] });
              setTimeout(() => inp.focus(), 50);
            });
            return btn;
          })(),
        ),
        grp(
          Zen.el('button', { class: 'tb', title: '插入表格', onclick: () => {
            insertBlockAfter((b || blocks()[blocks().length - 1]).id, { kind: 'table', header: true, rows: [['列', '列'], ['', '']] });
          } }, '⊞ 表格'),
          Zen.el('button', { class: 'tb', title: '插入图片', onclick: async () => {
            const f = await Zen.pickFile('image/*');
            if (!f) return;
            insertBlockAfter((b || blocks()[blocks().length - 1]).id, { kind: 'image', src: await Zen.readAsDataURL(f), caption: '' });
          } }, '图片'),
          Zen.el('button', { class: 'tb', title: '插入分隔线', onclick: () => {
            insertBlockAfter((b || blocks()[blocks().length - 1]).id, { kind: 'divider' });
          } }, '分隔线'),
          Zen.el('button', { class: 'tb', title: '插入提示块', onclick: () => {
            insertBlockAfter((b || blocks()[blocks().length - 1]).id, { kind: 'callout', icon: '💡', text: '' });
          } }, '提示块'),
          Zen.el('button', { class: 'tb', title: '目录', onclick: () => Zen.docsApi.insertToc() }, '目录'),
          Zen.el('button', { class: 'tb', title: 'Page break (affects PDF/Word export)', onclick: () => {
            insertBlockAfter((b || blocks()[blocks().length - 1]).id, { kind: 'pagebreak' });
          } }, '分页'),
        ),
        grp(
          Zen.el('button', { class: 'tb', title: '大纲和字数', onclick: () => Zen.docsApi.toggleOutline() }, '大纲'),
          Zen.el('button', { class: 'tb', title: '批注', onclick: () => Zen.docsApi.toggleComments() }, '批注' + ((doc.comments || []).filter(c => !c.resolved).length ? ' (' + doc.comments.filter(c => !c.resolved).length + ')' : '')),
          Zen.el('button', { class: 'tb', title: 'Comment on this block (' + Zen.keyLabel('mod+shift+m') + ')', onclick: () => Zen.docsApi.commentOnActive() }, '+ 批注'),
        ));
      if (b && b.kind === 'table') {
        toolbar.append(grp(
          Zen.el('button', { class: 'tb', onclick: () => { b.rows.push(b.rows[0].map(() => '')); Zen.markDirty(); renderPage(); } }, '+ Row'),
          Zen.el('button', { class: 'tb', onclick: () => { b.rows.forEach(r => r.push('')); Zen.markDirty(); renderPage(); } }, '+ Col'),
          Zen.el('button', { class: 'tb', onclick: () => { if (b.rows.length > 1) { b.rows.pop(); Zen.markDirty(); renderPage(); } } }, '− Row'),
          Zen.el('button', { class: 'tb', onclick: () => { if (b.rows[0].length > 1) { b.rows.forEach(r => r.pop()); Zen.markDirty(); renderPage(); } } }, '− Col'),
        ));
      }
      if (b && !TEXT_KINDS.includes(b.kind)) {
        toolbar.append(grp(Zen.el('button', { class: 'tb', title: '删除段落', onclick: () => removeBlock(b.id, true) }, '✕ 删除段落')));
      }
    }

    page.addEventListener('click', e => {
      const local = e.target.closest('a.notion-link');
      if (local) {
        e.preventDefault();
        Zen.notion.open(local.getAttribute('href').slice('#notion-page:'.length));
        return;
      }
      // click below last block → append a paragraph
      if (e.target === page && !Zen.mobile?.reading) {
        if (page.lastElementChild && e.clientY < page.lastElementChild.getBoundingClientRect().bottom) return;
        const last = blocks()[blocks().length - 1];
        if (last && TEXT_KINDS.includes(last.kind) && !last.text) { renderAndFocus(last.id, 'end'); return; }
        insertBlockAfter(last?.id, { kind: 'p', text: '' });
      }
    });

    /* ---------- outline + comments side panels ---------- */
    let panel = null, panelMode = null;
    function closePanel() { if (panel) { panel.remove(); panel = null; panelMode = null; } }
    function openPanel(mode) {
      if (panelMode === mode) { closePanel(); return; }
      closePanel();
      panelMode = mode;
      panel = Zen.el('div', { class: 'side-panel' });
      const body = Zen.el('div', { class: 'body' });
      panel.append(Zen.el('header', null, mode === 'outline' ? '大纲' : '批注',
        Zen.el('span', { style: { flex: 1 } }),
        Zen.el('button', { class: 'btn subtle', onclick: closePanel }, '✕')), body);
      root.parentElement.append(panel);
      drawPanel(body);
    }
    function drawPanel(body) {
      body.textContent = '';
      if (panelMode === 'outline') {
        const toc = Zen.buildToc(doc);
        if (!toc.length) body.append(Zen.el('p', { style: { color: 'var(--ink-2)' } }, '暂无标题'));
        for (const h of toc) {
          body.append(Zen.el('div', {
            style: { padding: (Zen.mobile.active ? '13px 0' : '5px 0') + ' 5px ' + ((h.level - 1) * 14) + 'px', cursor: 'pointer', fontSize: Zen.mobile.active ? '16px' : h.level === 1 ? '14px' : '13px', fontWeight: h.level === 1 ? '600' : '400' },
            onclick: () => {
              const node = page.querySelector('[data-id="' + h.id + '"]');
              if (Zen.mobile.active) closePanel();
              if (node) {
                node.scrollIntoView({ behavior: 'smooth', block: 'center' });
                if (!Zen.mobile.active) node.querySelector('.txt')?.focus();
              }
            },
          }, h.text));
        }
        const s = Zen.docStats(doc);
        body.append(Zen.el('div', { style: { marginTop: '18px', paddingTop: '12px', borderTop: '1px solid var(--line)', fontSize: '12px', color: 'var(--ink-2)' } },
          s.words + ' words · ' + s.chars + ' characters · ≈' + s.minutes + ' min read'));
      } else {
        const list = (doc.comments || []);
        if (!list.length) body.append(Zen.el('p', { style: { color: 'var(--ink-2)' } }, 'No comments. Put the caret in a block and press ' + Zen.keyLabel('mod+shift+m') + '.'));
        for (const cm of list) {
          const target = (doc.blocks || []).find(x => x.id === cm.blockId);
          const card = Zen.el('div', { style: { border: '1px solid var(--line)', borderRadius: '8px', padding: '10px', marginBottom: '10px', opacity: cm.resolved ? '.55' : '1' } },
            Zen.el('div', { style: { fontSize: '11px', color: 'var(--ink-2)', marginBottom: '4px' } }, cm.author + ' · ' + new Date(cm.t).toLocaleString()),
            Zen.el('div', { style: { marginBottom: '6px' } }, cm.text),
            target ? Zen.el('div', { style: { fontSize: '11.5px', color: 'var(--ink-2)', borderLeft: '2px solid var(--line)', paddingLeft: '7px', cursor: 'pointer' },
              onclick: () => { const n = page.querySelector('[data-id="' + cm.blockId + '"]'); if (n) n.scrollIntoView({ behavior: 'smooth', block: 'center' }); } },
              '“' + (target.text || '').slice(0, 60) + '”') : null,
            Zen.el('div', { style: { display: 'flex', gap: '6px', marginTop: '8px' } },
              Zen.el('button', { class: 'btn subtle', onclick: () => { cm.resolved = !cm.resolved; Zen.markDirty(); drawPanel(body); } }, cm.resolved ? '重新打开' : '解决'),
              Zen.el('button', { class: 'btn subtle', onclick: () => { doc.comments = doc.comments.filter(x => x !== cm); Zen.markDirty(); drawPanel(body); } }, 'Delete')));
          body.append(card);
        }
      }
    }

    Zen.docsApi = {
      insertToc() {
        const at = blocks().findIndex(x => x.id === activeId);
        const blk = { id: Zen.uid('b'), kind: 'toc', title: '目录' };
        blocks().splice(at < 0 ? 0 : at + 1, 0, blk);
        Zen.markDirty(); renderPage();
      },
      insertBlock(spec) {
        const at = blocks().findIndex(x => x.id === activeId);
        const blk = Object.assign({ id: Zen.uid('b') }, spec);
        blocks().splice(at < 0 ? blocks().length : at + 1, 0, blk);
        Zen.markDirty(); renderAndFocus(blk.id, 'end');
      },
      toggleOutline: () => openPanel('outline'),
      toggleComments: () => openPanel('comments'),
      commentOnActive() {
        const b = blocks().find(x => x.id === activeId) || blocks()[0];
        if (!b) return;
        const ta = Zen.el('textarea', { placeholder: '输入批注…', style: { minHeight: '100px' } });
        Zen.dialog({
          title: '批注',
          body: Zen.el('div', null,
            Zen.el('p', { style: { color: 'var(--ink-2)', fontSize: '12.5px', marginBottom: '8px' } }, 'On: “' + (b.text || '').slice(0, 70) + '”'),
            ta),
          actions: [{ label: '取消' }, { label: '批注', primary: true, onclick: close => {
            if (ta.value.trim()) { Zen.addComment(doc, b.id, ta.value.trim()); openPanel('comments'); if (panelMode === 'comments') drawPanel(panel.querySelector('.body')); }
            close();
          } }],
        });
        setTimeout(() => ta.focus(), 40);
      },
    };

    refreshToolbar();
    renderPage();
  };
})();
