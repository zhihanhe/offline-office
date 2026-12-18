/* Evernote ENEX and the safe subset of HTML shared by exported notebooks. */
(function () {
  const N = Zen.notes, value = N.value;
  const meta = (root, key) => Array.from(root.querySelectorAll('meta[name]'))
    .find(n => n.getAttribute('name').toLowerCase() === key)?.getAttribute('content')?.trim();
  N.html = async (d, html) => {
    // A template's contents stay inert, including resource URLs. Only plain text,
    // known formatting flags and resolved local bytes reach the editable DOM.
    const template = document.createElement('template');
    template.innerHTML = html.replace(/<\?xml[^>]*>|<!doctype[^>]*>/gi, '')
      .replace(/<(en-media|en-todo|yad-attach|attachment)\b([^>]*?)\/\s*>/gi, '<$1$2></$1>');
    const root = template.content;
    root.querySelectorAll('script,style,iframe,object,embed,svg,math,noscript,template,link,base').forEach(n => n.remove());
    d.name ||= root.querySelector('title')?.textContent.trim() || '';
    d.note.notebook ||= meta(root, 'notebook') || meta(root, 'notebook-name');
    for (const key of ['tags', 'keywords', 'en-tags']) if (meta(root, key)) d.note.tags.push(...meta(root, key).split(/[,，;；]/));
    for (const [key, field] of [['created', 'created'], ['updated', 'updated'], ['author', 'author'], ['source-url', 'sourceUrl']]) {
      const v = meta(root, 'en-' + key) || meta(root, key);
      if (v) d.note[field] ||= date(v);
    }
    for (const node of root.querySelectorAll('title,meta')) node.remove();
    let runs = [], kind = 'p', extra = {};
    function flush() {
      N.text(d, kind, runs, extra);
      runs = [];
      if (kind === 'todo') { kind = 'p'; extra = {}; }
    }
    const media = n => {
      const ref = n.getAttribute('hash')?.toLowerCase() || n.getAttribute('src') || n.getAttribute('data-src') ||
        n.getAttribute('href') || n.getAttribute('resource-id') || '';
      return N.media(d, ref, n.getAttribute('alt') || n.getAttribute('title') || '');
    };
    async function visit(n, style) {
      if (n.nodeType === 3) {
        if (runs.length || n.data.trim()) runs.push({ text: n.data.replace(/[\n\r\t]+/g, ' '), ...style });
        return;
      }
      if (n.nodeType !== 1) return;
      const tag = n.localName;
      if (tag === 'br') { flush(); return; }
      if (tag === 'hr') { flush(); N.block(d, 'divider'); return; }
      if (tag === 'en-todo' || (tag === 'input' && n.type === 'checkbox')) {
        flush();
        kind = 'todo';
        extra = { checked: tag === 'input' ? n.checked : /^(true|1)$/i.test(n.getAttribute('checked')) };
        return;
      }
      if (tag === 'en-crypt') {
        flush();
        const raw = new XMLSerializer().serializeToString(n);
        N.attach(d, new TextEncoder().encode(raw), '加密片段-' + (d.note.attachments.length + 1) + '.xml', 'application/xml');
        N.text(d, 'p', [{ text: '〔加密片段，原密文见附件〕' }]);
        d.warnings.add('加密片段仅保留密文，请在原应用解密后重新导出');
        return;
      }
      if (/^(en-media|img|audio|video|source|attachment|yad-attach)$/.test(tag)) {
        flush();
        if (n.hasAttribute('src') || !n.querySelector('source')) await media(n);
        else for (const src of n.querySelectorAll('source')) await media(src);
        return;
      }
      if (tag === 'table') {
        flush();
        const rows = [...n.rows].map(row => [...row.cells].map(c => c.textContent.trim())).filter(row => row.length);
        if (rows.length) N.block(d, 'table', { rows, header: !!n.querySelector('th') });
        for (const child of n.querySelectorAll('en-media,img,en-crypt,attachment,a[href]')) await visit(child, {});
        return;
      }
      if (tag === 'pre') {
        flush(); N.text(d, 'code', [{ text: n.textContent }]); return;
      }
      if (tag === 'a') {
        const ref = n.getAttribute('href') || '';
        const target = d.pageLink?.(ref);
        if (target != null) {
          if (target.key) style = { ...style, link: 'notion-page:' + target.key };
          if (!n.textContent.trim()) runs.push({ text: target.name, ...style });
        } else if (/^(https?:\/\/|mailto:)/i.test(ref)) style = { ...style, link: ref };
        else if (/^(?:evernote|yinxiang):/i.test(ref)) d.warnings.add('已保留笔记链接文字，需手动重新关联');
        else if (ref && !ref.startsWith('#') && !/^(javascript|vbscript):/i.test(ref) && !n.querySelector('en-media')) {
          const img = n.querySelector('img');
          if (img && /\.(?:png|gif|jpe?g|webp|bmp|avif)(?:[#?]|$)/i.test(ref)) {
            flush(); await media(img); return;
          }
          flush();
          await N.media(d, ref, n.textContent.trim() || img?.getAttribute('alt') || '', false);
          return;
        }
      }
      const s = n.style;
      style = { ...style };
      if (tag === 'strong' || tag === 'b' || /bold|[6-9]00/.test(s?.fontWeight)) style.bold = true;
      if (tag === 'em' || tag === 'i' || s?.fontStyle === 'italic') style.italic = true;
      if (tag === 'u' || s?.textDecoration.includes('underline')) style.underline = true;
      if (/^(s|del|strike)$/.test(tag) || s?.textDecoration.includes('line-through')) style.strike = true;
      if (tag === 'code') style.code = true;
      const container = /^(h[1-6]|p|div|section|article|li|blockquote|ul|ol|address|header|footer)$/.test(tag);
      const prev = kind;
      if (container) {
        flush();
        if (/^h[1-6]$/.test(tag)) kind = 'h' + Math.min(3, +tag[1]);
        else if (tag === 'li' && (s.getPropertyValue('--en-checked') || n.parentElement?.style.getPropertyValue('--en-todo'))) {
          kind = 'todo'; extra = { checked: s.getPropertyValue('--en-checked').trim() === 'true' };
        } else if (tag === 'li') kind = n.parentElement?.localName === 'ol' ? 'number' : 'bullet';
        else if (tag === 'blockquote') kind = 'quote';
      }
      for (const child of n.childNodes) await visit(child, style);
      if (container) { flush(); kind = prev === 'todo' ? 'p' : prev; }
    }
    for (const child of root.childNodes) await visit(child, {});
    flush();
  };

  const date = str => str.replace(/^(\d{4})(\d\d)(\d\d)T(\d\d)(\d\d)(\d\d)Z$/, '$1-$2-$3T$4:$5:$6Z');
  N.enex = async function* ({ file, path }, notebook, cancelled) {
    const root = N.xml(await file.text());
    const notes = Zen.xKids(root, 'note');
    if (root.localName !== 'en-export' || !notes.length) throw new Error('没有找到 Evernote 笔记，请选择 ENEX 导出文件。');
    for (const [i, node] of notes.entries()) {
      if (cancelled()) return;
      const title = value(node, 'title') || '未命名笔记 ' + (i + 1);
      const label = path + ' · ' + (i + 1) + ' / ' + title;
      try {
        const attrs = N.child(node, 'note-attributes');
        const book = [node, attrs, root].map(x => value(x, 'notebook') || value(x, 'notebook-name') ||
          x?.getAttribute('notebook') || x?.getAttribute('notebook-name')).find(Boolean);
        const d = N.draft('evernote', path, notebook || book || N.base(path));
        d.name = title;
        d.note.tags = Zen.xKids(node, 'tag').map(tag => tag.textContent);
        d.note.created = date(value(node, 'created'));
        d.note.updated = date(value(node, 'updated'));
        d.note.author = value(attrs, 'author');
        d.note.sourceUrl = value(attrs, 'source-url');
        if (value(node, 'guid')) d.note.guid = value(node, 'guid');
        for (const resource of Zen.xKids(node, 'resource')) {
          const data = N.child(resource, 'data');
          const name = value(N.child(resource, 'resource-attributes'), 'file-name');
          if (!data || !data.textContent.trim() || !/^base64$/i.test(data.getAttribute('encoding') || 'base64')) {
            d.warnings.add('附件缺少可读取的数据「' + (name || '未命名') + '」');
            continue;
          }
          try {
            const bytes = Zen.b64ToBytes(data.textContent);
            const index = N.attach(d, bytes, name, value(resource, 'mime'));
            // ENML uses the MD5 digest of the binary as its media reference.
            const hash = N.hex(Zen.PdfCrypto._.md5(bytes));
            d.aliases.set(hash, index);
            const stated = data.getAttribute('hash') || value(resource, 'hash');
            if (stated && stated.toLowerCase() !== hash) d.warnings.add('附件校验值不匹配「' + d.note.attachments[index].name + '」');
          } catch { d.warnings.add('附件数据损坏「' + (name || '未命名') + '」'); }
        }
        const content = N.child(node, 'content');
        if (content) {
          const enml = content.children.length ? content.innerHTML : content.textContent;
          await N.html(d, enml);
          if (!d.blocks.length && !d.note.attachments.length && /<en-note\b/i.test(enml)) {
            N.block(d, 'p', { text: '' });
            d.warnings.add('未读到正文，已保留标题和笔记信息');
          }
        } else d.warnings.add('缺少笔记正文');
        const size = new Blob([new XMLSerializer().serializeToString(node)]).size;
        yield await N.finish(d, size, label);
      } catch (e) { yield N.failure(label, e); }
    }
  };
})();
