/* The browser serializes only this function into the isolated world. It can
   read rendered note elements. It never contacts a server or reads storage. */
async function captureNote(provider, hosts, imageKey) {
  if (location.protocol !== 'https:' || !hosts.some(h => location.hostname === h || location.hostname.endsWith('.' + h))) {
    return { error: '页面已切换，请重新点击小木箱。' };
  }
  const adapters = {
    evernote: {
      title: '[data-testid="note-title"], [data-testid="noteTitle"], #qa-NOTE_EDITOR_TITLE, #qa-NOTE_TITLE, .note-title, [placeholder="Title"], [placeholder="标题"]',
      body: ['en-note, #en-note, .en-note, #tinymce, .en-note-content', '[data-testid="note-content"], #note-content, .note-content, .ProseMirror, .ql-editor', '[data-testid="note-editor"], .note-editor, .note-body'],
      book: '#qa-NOTEBOOK_NAME, #qa-NOTE_EDITOR_NOTEBOOK, [data-testid="notebook-name"], [data-testid="note-notebook"], .notebook-name',
      tags: '[data-testid="note-tag"], [data-testid="tag-pill"], .note-tags .tag, [id^="qa-TAG_PILL"], .tag-pill',
    },
    youdao: {
      title: '#note-title, .note-title, .title-input, .editor-title, .file-title input, [placeholder="请输入标题"], [placeholder="无标题笔记"]',
      body: ['.ProseMirror, [data-slate-editor="true"], .ql-editor, #tinymce, .markdown-body, .markdown-preview, .cm-content, .CodeMirror-code, .yn-editor, .y-note-content',
        '#note-content, #noteContent, .note-content, .note-body, #editor-content, .editor-content, .editor-body, .note-detail-content, .rich-text-editor, #editor'],
      book: '.note-folder-name, .folder-name.current, .note-breadcrumb, .notebook-name, [data-testid="folder-name"]',
      tags: '.note-tags .tag, .note-tag, .tag-list .tag-item, [data-testid="note-tag"]',
    },
    notion: {
      title: '.notion-page-block [contenteditable], .notion-page-block [data-content-editable-leaf], .notion-page-block h1, h1.page-title, .notion-page-title, [data-testid="page-title"]',
      body: ['.notion-peek-renderer .notion-page-content', '.notion-page-content, .notion-page-body, article.page',
        '.notion-collection_view_page-block, .notion-table-view, .notion-collection-view-body, .notion-scroller.vertical .whenContentEditable'],
      tags: '.notion-property-multi_select .notion-token, .notion-property-multi_select [data-token-index], .notion-property-select .notion-token, [data-testid="page-tag"]',
    },
  };
  const config = adapters[provider];
  const docs = [document];
  const ignore = 'aside, [role="toolbar"], [role="menu"], [hidden], [aria-hidden="true"], [inert], .notion-sidebar, .sidebar, .toolbar, .editor-toolbar, .note-list';
  function visible(el) {
    if (!el || el.closest(ignore)) return false;
    if (el.checkVisibility) return el.checkVisibility({ checkOpacity: true, checkVisibilityCSS: true });
    const css = el.ownerDocument.defaultView.getComputedStyle(el);
    return css.visibility !== 'hidden' && css.display !== 'none' && (el.getClientRects().length || css.display === 'contents');
  }
  const esc = s => String(s || '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  function cleanURL(url) {
    try {
      const u = new URL(url, location.href);
      if (!/^https?:$/.test(u.protocol) || u.username || u.password) return '';
      // Preserve only known routing identifiers, never signed query strings.
      let anchor = '';
      if (u.origin === location.origin) {
        if (provider === 'evernote') anchor = u.hash.match(/^#\/?notes?\/[a-f0-9-]{32,36}(?=[/?&]|$)/i)?.[0] || '';
        if (provider === 'youdao') anchor = u.hash.match(/^#\/(?:file|note|folder)(?:\/[a-z0-9_-]+){1,4}\/?(?=[?&]|$)/i)?.[0] || '';
      }
      return u.origin + u.pathname + anchor;
    } catch { return ''; }
  }

  const onScreen = el => {
    if (!visible(el)) return false;
    const r = el.getBoundingClientRect(), w = el.ownerDocument.defaultView;
    return r.width > 0 && r.height > 0 && r.right > 0 && r.bottom > 0 && r.left < w.innerWidth && r.top < w.innerHeight;
  };
  // Youdao keeps regular and Markdown editors mounted behind the active
  // whiteboard. A board route must never fall through to their text or title.
  if (provider === 'youdao' && /(?:^#|\/)excalidraw\//i.test(location.hash.split('?')[0])) {
    const canvases = [];
    for (const frame of document.querySelectorAll('iframe')) {
      if (!onScreen(frame)) continue;
      try {
        const doc = frame.contentDocument;
        if (doc?.location.origin !== location.origin || !/^\/excalidraw\/(?:index\.html)?$/i.test(doc.location.pathname)) continue;
        for (const canvas of doc.querySelectorAll('canvas.excalidraw__canvas')) {
          if (onScreen(canvas) && canvas.width && canvas.height) canvases.push(canvas);
        }
      } catch { /* Sandboxed or cross-origin frames are not readable. */ }
    }
    if (canvases.length !== 1) return { error: '未找到可读取的有道白板。请等白板加载完成，确认画布可见后重试。' };
    const canvas = canvases[0];
    const input = [...document.querySelectorAll('input[type=text],input:not([type])')]
      .find(el => onScreen(el) && /\.excalidraw$/i.test(el.value.trim()));
    const name = input?.value.trim().replace(/\.excalidraw$/i, '').trim().slice(0, 250) || '有道白板';
    try {
      // Copy only the drawing buffer. Never capture the full browser tab, toolbars or account UI.
      const scale = Math.min(1, Math.sqrt(12000000 / (canvas.width * canvas.height)), 8192 / Math.max(canvas.width, canvas.height));
      const copy = document.createElement('canvas');
      copy.width = Math.max(1, Math.round(canvas.width * scale));
      copy.height = Math.max(1, Math.round(canvas.height * scale));
      const ctx = copy.getContext('2d');
      ctx.drawImage(canvas, 0, 0, copy.width, copy.height);
      const pixels = new Uint32Array(ctx.getImageData(0, 0, copy.width, copy.height).data.buffer);
      if (!pixels.some(value => value !== pixels[0]))
        return { boardCanvas: true, title: name, error: '当前白板没有可见图形。请等待加载，或缩放、移动画布后重试。' };
      const png = copy.toDataURL('image/png');
      if (!png.startsWith('data:image/png;base64,') || png.length > 12 * 1024 * 1024)
        return { boardCanvas: true, title: name, error: '白板图片过大。请缩小浏览器窗口，将内容调整到画布内再试。' };
      return {
        provider, url: cleanURL(location.href), title: name, notebook: '', parents: [], tags: [],
        whiteboard: true, missing: 0, selection: false,
        html: '<img alt="' + esc(name + '.png') + '" src="' + png + '">',
      };
    } catch {
      return { boardCanvas: true, title: name, error: '浏览器无法读取这块画布，可能含受限制的图片。没有迁入其他笔记。' };
    }
  }
  // Both generations of Youdao's Bulb editor render their own blocks without
  // contenteditable. Only the active frame owns the current note. Sibling
  // editors can still hold a previous note, even when this one is empty.
  const startUrl = location.href;
  const bulb = provider === 'youdao' && /(?:^#|\/)note\/[^/]+/i.test(location.hash.split('?')[0]);
  const switched = { error: '读取时切换了有道笔记。请停留在要迁入的笔记上，重新点击小木箱。' };
  function activeBulb() {
    const current = document.querySelectorAll('iframe#bulb-editor');
    const candidates = current.length ? current : document.querySelectorAll('iframe');
    let found;
    for (const frame of candidates) {
      if (!onScreen(frame) || getComputedStyle(frame).opacity === '0') continue;
      if (frame.matches('.cache-bulb-editor-v0, .cache-bulb-editor-v1') && !frame.matches('.cache-editor-show')) continue;
      const doc = frame.contentDocument;
      if (doc?.location.origin !== location.origin || !/^\/newEditor(?:V1)?\/bulb\.html$/i.test(doc.location.pathname)) continue;
      if (found) return;
      found = doc;
    }
    if (!found || visible(found.querySelector('#loading'))) return;
    const roots = [...found.querySelectorAll('.bulb-editor-inner')].filter(visible);
    if (roots.length === 1) return roots[0];
  }
  let root, titleNode;
  if (bulb) {
    const until = performance.now() + 3000;
    for (;;) {
      if (location.href !== startUrl) return switched;
      root = activeBulb();
      if (root && (root.innerText.trim() || root.querySelector('img, [download]'))) break;
      if (performance.now() >= until) return { error: root ?
        '当前有道笔记没有可读取的正文。请确认正文已加载或已解锁，再点工具栏的小木箱。' :
        '未找到当前有道笔记的编辑器。请刷新有道网页，等正文显示后再点工具栏的小木箱。' };
      await new Promise(resolve => setTimeout(resolve, 150));
    }
    docs[0] = root.ownerDocument;
    titleNode = [...docs[0].querySelectorAll('.title-widget input[type=text], .title-widget textarea'),
      ...document.querySelectorAll('top-title input.top-input[type=text]')].find(visible);
  } else {
    // Editors in same-origin frames (including TinyMCE) are part of the page.
    // Never request permissions for cross-origin embeds.
    for (const d of docs) {
      for (const f of d.querySelectorAll('iframe')) {
        if (docs.length >= 12) break;
        try { if (visible(f) && f.contentDocument?.body) docs.push(f.contentDocument); } catch {}
      }
    }
  }
  const all = (selector, includeNav = false) => docs.flatMap(d => [...d.querySelectorAll(selector)])
    .filter(el => (includeNav || !el.closest('nav, [role="navigation"]')) && visible(el));
  const text = el => (el?.innerText || '').trim().replace(/\s+/g, ' ').slice(0, 300);
  if (!bulb) titleNode = all(config.title)[0] || all('main h1, article h1, h1')[0];
  const title = (titleNode?.matches('input[type="text"],input:not([type]),textarea') ? titleNode.value : text(titleNode)) ||
    (bulb ? '无标题笔记' : document.title.replace(/\s*[-–—|·]\s*(?:Evernote|Notion|有道云笔记).*$/i, '').trim());
  const usable = el => el !== titleNode && !el.matches('input,textarea,form') &&
    !el.querySelector('input[type="password"]') && (el.innerText?.trim() || el.querySelector('img, [download]'));
  if (!root) {
    for (const selector of config.body.concat(['[contenteditable="true"][role="textbox"], body[contenteditable="true"], .mce-content-body', 'main article, article'])) {
      root = all(selector).find(usable);
      if (root) break;
    }
  }
  if (!root) {
    const candidates = all('div[contenteditable="true"]').filter(usable);
    if (candidates.length === 1 && !candidates[0].matches('[aria-label*="search" i], [role=searchbox]')) root = candidates[0];
  }
  const url = cleanURL(location.href);
  const parents = [];
  if (provider === 'notion') {
    for (const a of all('.notion-topbar-breadcrumb a[href], .notion-breadcrumb a[href], [data-testid="breadcrumbs"] a[href]', true)) {
      const href = cleanURL(a.href), name = text(a);
      if (href && name && href !== url && !parents.some(p => p.url === href) && parents.length < 32) parents.push({ name, url: href });
    }
  }
  const note = {
    provider, url, title: title.trim().slice(0, 300), parents,
    notebook: config.book ? text(all(config.book)[0]) : '',
    tags: [...new Set(all(config.tags).map(text).filter(Boolean))].slice(0, 128),
    html: '', missing: 0, selection: false,
  };
  if (!root) {
    for (const d of docs) {
      const sel = d.getSelection();
      // Form controls and invisible selections must never become notes.
      if (!sel?.isCollapsed && sel?.rangeCount && !d.activeElement?.matches('input,textarea,select') &&
          visible(sel.anchorNode?.parentElement) && sel.toString().trim()) {
        if (sel.toString().length > 1000000) return { error: '选中的文字过长，请分段选择或使用导出文件迁移。' };
        note.html = '<p>' + esc(sel.toString()).replace(/\r?\n/g, '<br>') + '</p>';
        note.selection = true;
        return note;
      }
    }
    return { error: '没找到笔记正文。请打开具体笔记，等待加载完成，或选中正文后重试。' };
  }

  // Use the already decoded pixels or in-memory file. No remote fetches,
  // no credentials, and no reloading images that fail the canvas origin check.
  let allowance = 12 * 1024 * 1024;
  function budget(data) {
    if (!data || data.length > allowance) throw Error();
    allowance -= data.length;
    return data;
  }
  function image(el) {
    const src = el.currentSrc || el.src;
    if (/^data:image\/(?:png|jpeg|gif|webp|bmp|avif);base64,/i.test(src)) return budget(src);
    const w = el.naturalWidth, h = el.naturalHeight;
    if (!el.complete || !w || !h || w * h > 12000000 || allowance < 1024) throw Error();
    const canvas = document.createElement('canvas');
    canvas.width = w; canvas.height = h;
    canvas.getContext('2d').drawImage(el, 0, 0);
    const data = canvas.toDataURL('image/png');
    if (!data.startsWith('data:image/png;')) throw Error();
    return budget(data);
  }
  async function fileData(href) {
    if (/^data:[\w.+-]+\/[\w.+-]+;base64,/i.test(href)) return budget(href);
    if (!href.startsWith('blob:' + location.origin + '/')) throw Error();
    const file = await (await fetch(href, { credentials: 'omit' })).blob();
    if (!file.size || file.size * 4 / 3 > allowance) throw Error();
    const data = await new Promise((resolve, reject) => {
      const r = new FileReader();
      r.onload = () => resolve(r.result);
      r.onerror = reject;
      r.readAsDataURL(file);
    });
    return budget(data);
  }
  const skip = ignore + ',nav,[role="navigation"],script,style,template,noscript,svg,math,button,select,textarea,form,head,link,meta,base,.notion-page-icon,.notion-selectable-hover,.notion-block-handle,.note-tags,.note-title';
  let nodes = 0, chars = 0;
  const tooLarge = '笔记内容过长，请使用原平台的导出文件迁移。';
  async function walk(n, depth) {
    if (++nodes > 65000 || depth > 100 || chars > 2000000) throw Error(tooLarge);
    if (n.nodeType === 3) { chars += n.length; return esc(n.data); }
    if (n.nodeType !== 1 || n === titleNode || n.matches(skip)) return '';
    const style = n.ownerDocument.defaultView.getComputedStyle(n);
    if (style.display === 'none' || style.visibility === 'hidden' || style.opacity === '0') return '';
    const tag = n.localName;
    if (tag === 'br' || tag === 'hr') return '<' + tag + '>';
    if ((tag === 'input' && n.type === 'checkbox') || n.getAttribute('role') === 'checkbox') {
      const checked = n.checked || n.getAttribute('aria-checked') === 'true';
      return '<en-todo checked="' + checked + '"></en-todo>' + (tag === 'input' ? '' : esc(text(n)));
    }
    if (/^(?:object|embed|iframe|video|audio)$/.test(tag)) {
      note.missing++;
      return '〔嵌入内容未保存 · ' + esc(n.title || tag) + '〕';
    }
    if (tag === 'input') return '';
    if (tag === 'img') {
      const label = esc(n.alt.slice(0, 180) || '图片');
      try { return '<img src="' + esc(image(n)) + '" alt="' + label + '">'; }
      catch {
        note.missing++;
        // Only the dedicated local window can match rendered images to its
        // own in-memory resources. Never include these URLs in normal clips.
        const src = n.currentSrc || n.src;
        if (imageKey && n.complete && n.naturalWidth && src.startsWith('https://') && (note.imageSlots?.length || 0) < 40) {
          const slots = note.imageSlots ||= [];
          const slot = 'woodbox-' + imageKey + '-' + slots.length;
          slots.push({ src, slot, label });
          return '<img src="' + slot + '" alt="' + label + '">';
        }
        return '〔图片未保存 · ' + label + '〕';
      }
    }
    let kind = /^(?:p|div|h[1-6]|strong|b|em|i|s|del|strike|u|code|pre|ul|ol|li|blockquote|table|thead|tbody|tr|td|th)$/.test(tag) ? tag : '';
    let attrs = '';
    if (tag === 'a' && n.hasAttribute('href')) {
      const href = n.href || '', label = esc(n.download || text(n) || '附件');
      if (/^(?:data|blob):/.test(href)) {
        try { return '<a href="' + esc(await fileData(href)) + '">' + label + '</a>'; }
        catch { note.missing++; return '〔附件未保存 · ' + label + '〕'; }
      }
      const path = cleanURL(href);
      if (n.hasAttribute('download') || /\.(?:zip|pdf|docx?|pptx?|xlsx?|mp3|mp4|csv|rar|7z)$/i.test(path) || n.closest('.notion-file-block')) note.missing++;
      if (path) { kind = 'a'; attrs = ' href="' + esc(path) + '"'; }
    }
    const role = n.getAttribute('role');
    const grid = { table: 'table', grid: 'table', row: 'tr', cell: 'td', gridcell: 'td', columnheader: 'th', rowheader: 'th' };
    if (Object.hasOwn(grid, role)) kind = grid[role];
    if (provider === 'notion') {
      const cls = n.classList;
      if (cls.contains('notion-header-block')) kind = 'h1';
      if (cls.contains('notion-sub_header-block')) kind = 'h2';
      if (cls.contains('notion-sub_sub_header-block')) kind = 'h3';
      if (cls.contains('notion-quote-block')) kind = 'blockquote';
      if (cls.contains('notion-code-block')) kind = 'pre';
      if (cls.contains('notion-bulleted_list-block') || cls.contains('notion-numbered_list-block')) kind = 'li';
      if (cls.contains('notion-table-view')) kind = 'table';
      if (cls.contains('notion-table-view-row')) kind = 'tr';
      if (cls.contains('notion-table-view-cell')) kind = 'td';
    }
    let content = '';
    for (const child of n.childNodes) content += await walk(child, depth + 1);
    if (!content) return '';
    if (kind === 'li' && n.classList.contains('notion-numbered_list-block')) return '<ol><li>' + content + '</li></ol>';
    if (kind === 'div' && n.parentElement?.closest('.notion-to_do-block, .notion-bulleted_list-block, .notion-numbered_list-block')) kind = '';
    if (!kind || kind === 'a') {
      if (/bold|[6-9]00/.test(n.style?.fontWeight)) content = '<strong>' + content + '</strong>';
      if (n.style?.fontStyle === 'italic') content = '<em>' + content + '</em>';
      if (n.style?.textDecoration.includes('line-through')) content = '<s>' + content + '</s>';
    }
    return kind ? '<' + kind + attrs + '>' + content + '</' + kind + '>' : content;
  }
  try { note.html = await walk(root, 0); }
  catch (err) { return { error: err.message === tooLarge ? tooLarge : '正文已发生变化，请等待页面稳定后重试。' }; }
  if (bulb && (location.href !== startUrl || root !== activeBulb())) return switched;
  if (!note.html || note.html.length > 16 * 1024 * 1024) return { error: note.html ? tooLarge : '正文为空，请检查笔记是否加载完成。' };
  return note;
}
