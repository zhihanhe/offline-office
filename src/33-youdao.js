/* Youdao document formats. Convert only recognized text and resource fields.
   The numeric keys are the on-disk aliases used by compressed node trees. */
(function () {
  const N = Zen.notes, value = N.value;
  const string = v => typeof v === 'string' ? v.trim() : '';
  const unquote = s => s.trim().replace(/^(['"])(.*)\1$/, '$2');
  const checked = x => /^(true|1|checked|done)$/i.test(x);
  const heading = level => 'h' + Math.min(3, Math.max(1, parseInt(String(level).replace(/^h/, '')) || 1));
  N.metadata = (d, meta) => {
    if (!meta || typeof meta !== 'object') return;
    d.name ||= string(meta.title) || string(meta.fileName).replace(/\.(note|ynote|md|html?)$/i, '');
    d.note.notebook ||= string(meta.notebook?.name) || string(meta.notebook) || string(meta.notebookName) || string(meta.folder);
    const tags = meta.tags || meta.tagNames || meta.tag;
    if (Array.isArray(tags)) d.note.tags.push(...tags.map(t => string(t?.name) || string(t)));
    else if (typeof tags === 'string') d.note.tags.push(...tags.replace(/^\[|\]$/g, '').split(/[,，;；]/).map(unquote));
    for (const [key, v] of Object.entries({ created: meta.created || meta.createTime, updated: meta.updated || meta.modifyTime,
      sourceUrl: meta.sourceUrl || meta['source-url'], author: meta.author })) {
      if (string(v) || typeof v === 'number') d.note[key] ||= String(v);
    }
  };
  const marks = { b: 'bold', bold: 'bold', i: 'italic', italic: 'italic', u: 'underline', underline: 'underline',
    d: 'strike', s: 'strike', delete: 'strike', strike: 'strike', strikethrough: 'strike', code: 'code' };
  function styleFor(key, href) {
    if (Object.hasOwn(marks, key)) return { [marks[key]]: true };
    if (/^(hyperlink|link|href|hf|li)$/.test(key) && /^(https?:\/\/|mailto:)/i.test(href)) return { link: href };
    return {};
  }
  function xmlRuns(node) {
    const text = N.child(node, 'text')?.textContent || '';
    const changes = new Map([[0, {}], [text.length, {}]]);
    for (const range of N.child(node, 'inline-styles')?.children || []) {
      const from = +value(range, 'from'), to = +value(range, 'to');
      const val = value(range, 'value');
      if (!(from >= 0 && to > from && to <= text.length) || val === 'false') continue;
      const style = styleFor(range.localName, val);
      for (const prop of Object.keys(style)) {
        changes.set(from, { ...changes.get(from), [prop]: style[prop] });
        changes.set(to, { ...changes.get(to), [prop]: null });
      }
    }
    const runs = [], style = {};
    let last = 0;
    for (const i of [...changes.keys()].sort((a, b) => a - b)) {
      if (i > last) runs.push({ text: text.slice(last, i), ...style });
      for (const [key, v] of Object.entries(changes.get(i))) v == null ? delete style[key] : style[key] = v;
      last = i;
    }
    return runs;
  }
  const xmlRef = node => value(node, 'source') || value(node, 'url') || value(node, 'href') ||
    value(node, 'resource-id') || node.getAttribute('src') || node.getAttribute('resource-id') || '';
  N.youdaoXML = async (d, root) => {
    const head = N.child(root, 'head'), body = N.child(root, 'body');
    if (root.localName !== 'note' || !body) throw new Error('无法识别有道笔记 XML 结构。');
    for (const el of [root, head].filter(Boolean)) {
      const tags = [...Zen.xKids(el, 'tag'), ...Zen.xKids(N.child(el, 'tags'), 'tag')].map(n => n.textContent);
      const field = key => value(el, key) || el.getAttribute(key);
      N.metadata(d, { title: field('title'), notebook: field('notebook') || field('notebook-name'),
        tags: tags.length ? tags : field('tags'), created: field('created'), updated: field('updated'), author: field('author') });
    }
    const lists = new Map(Zen.xKids(head, 'list').map(n => [n.getAttribute('id'), n.getAttribute('type')]));
    for (const el of body.children) {
      const tag = el.localName;
      if (tag === 'horizontal-line') { N.block(d, 'divider'); continue; }
      if (/^(image|attachment|file|audio|video|resource)$/.test(tag)) {
        const label = value(el, 'file-name') || value(el, 'name') || value(el, 'text');
        await N.media(d, xmlRef(el) || label, label, tag === 'image');
        continue;
      }
      if (tag === 'table') {
        try {
          const table = JSON.parse(value(el, 'content'));
          const cols = table.widths?.length || table.cols;
          if (!Number.isSafeInteger(cols) || cols <= 0 || !Array.isArray(table.cells) || !table.cells.length) throw Error();
          const rows = [];
          for (let i = 0; i < table.cells.length; i += cols)
            rows.push(table.cells.slice(i, i + cols).map(c => String(c?.value ?? '')));
          N.block(d, 'table', { rows, header: true });
        } catch {
          N.text(d, 'code', [{ text: value(el, 'content') }]);
          d.warnings.add('表格无法完整还原，请核对原件');
        }
        continue;
      }
      const extra = {};
      let kind = 'p';
      if (tag === 'heading') kind = heading(el.getAttribute('level'));
      else if (tag === 'list-item') {
        kind = lists.get(el.getAttribute('list-id')) === 'ordered' ? 'number' : 'bullet';
        extra.indent = Math.min(8, Math.max(0, +el.getAttribute('level') - 1 || 0));
      } else if (tag === 'quote' || tag === 'code') kind = tag;
      else if (tag === 'todo' || tag === 'checklist') {
        kind = 'todo'; extra.checked = checked(el.getAttribute('checked') || value(el, 'checked'));
      } else if (tag !== 'para') d.warnings.add('部分特殊内容可能未还原');
      N.text(d, kind, xmlRuns(el), extra);
      for (const a of el.querySelectorAll('attachment,image')) await N.media(d, xmlRef(a), value(a, 'file-name'));
    }
  };

  const kids = node => node[5] || node.nodes || [];
  const props = node => node[4] || node.data || {};
  const type = node => node[6] || node.name || node.type || '';
  const reference = p => p.u || p.url || p.hf || p.href || p.ri || p.resourceId || p.sr || p.source || '';
  const media = /^(im|image|a|at|attachment|file|audio|video|hw|handwriting)$/;
  function runsOf(node, style = {}) {
    const href = reference(props(node));
    if (href) style = { ...style, ...styleFor(type(node), href) };
    const leaves = node[7] || node.leaves || (node.text != null || node[8] != null ? [node] : []);
    const runs = leaves.map(leaf => {
      const run = { text: String(leaf[8] ?? leaf.text ?? ''), ...style };
      for (const mark of leaf[9] || leaf.marks || []) Object.assign(run, styleFor(mark[2] || mark.type, reference(props(mark))));
      return run;
    });
    for (const child of kids(node)) if (!media.test(type(child))) runs.push(...runsOf(child, style));
    return runs;
  }
  const plain = node => runsOf(node).map(r => r.text).join('');
  async function jsonMedia(d, node) {
    const p = props(node), name = string(p.fn || p.fileName || p.name);
    const resource = p.re || p.resource || {};
    const ref = string(reference(p)) || string(reference(resource)) || string(resource) || name;
    await N.media(d, ref, name || plain(node), /^(im|image|hw|handwriting)$/.test(type(node)));
  }
  async function nestedMedia(d, node) {
    for (const child of kids(node)) {
      if (media.test(type(child))) await jsonMedia(d, child);
      else await nestedMedia(d, child);
    }
  }
  N.youdaoJSON = async (d, obj) => {
    const root = obj.document || obj.value?.document || obj;
    N.metadata(d, obj); N.metadata(d, props(root));
    if (!Array.isArray(root[5] || root.nodes)) throw new Error('无法识别有道笔记 JSON 结构。');
    if (typeof root[3] === 'string' || typeof root.id === 'string') d.note.guid = root[3] || root.id;
    for (const node of kids(root)) {
      const tag = type(node), p = props(node), extra = {};
      if (media.test(tag)) { await jsonMedia(d, node); continue; }
      if (tag === 'hr' || tag === 'horizontal-line') { N.block(d, 'divider'); continue; }
      if (tag === 't' || tag === 'table') {
        const rows = kids(node).map(r => kids(r).map(plain)).filter(r => r.length);
        if (rows.length) N.block(d, 'table', { rows, header: true });
        else d.warnings.add('表格无法完整还原，请核对原件');
      } else if (tag === 'cd' || tag === 'code') {
        N.text(d, 'code', [{ text: kids(node).map(plain).join('\n') || plain(node) }], { lang: string(p.la || p.language) });
      } else {
        let kind = 'p';
        if (/^(h|heading)$/.test(tag)) kind = heading(p.l || p.level);
        else if (/^(q|quote)$/.test(tag)) kind = 'quote';
        else if (/^(td|todo)$/.test(tag) || p.lt === 'todo') { kind = 'todo'; extra.checked = checked(p.c ?? p.checked); }
        else if (/^(l|ul|ol|list-item|ordered-list|unordered-list)$/.test(tag)) {
          kind = p.lt === 'ordered' || tag === 'ol' || tag === 'ordered-list' ? 'number' : 'bullet';
          extra.indent = Math.min(8, Math.max(0, Number(p.ll || p.level) - 1 || 0));
        } else if (tag && !/^(p|paragraph|block|text|0)$/.test(tag)) d.warnings.add('部分特殊内容可能未还原');
        N.text(d, kind, runsOf(node), extra);
      }
      await nestedMedia(d, node);
    }
  };

  N.markdown = async (d, text) => {
    // Handle simple export front matter without evaluating YAML types or tags.
    const front = /^---\r?\n([\s\S]*?)\r?\n---(?:\r?\n|$)/.exec(text);
    if (front) {
      const meta = Object.create(null);
      let key;
      for (const line of front[1].split(/\r?\n/)) {
        const kv = /^([\w-]+):\s*(.*)$/.exec(line);
        if (kv) { key = kv[1]; meta[key] = unquote(kv[2]); }
        else if (key === 'tags' && /^\s*-\s+/.test(line)) {
          if (!Array.isArray(meta.tags)) meta.tags = [];
          meta.tags.push(unquote(line.replace(/^\s*-\s+/, '')));
        }
      }
      N.metadata(d, meta);
      text = text.slice(front[0].length);
    }
    // Preserve fenced code verbatim. Inline file links and images become
    // references to selected files, never external image URLs.
    const buffer = [];
    function flush() {
      if (buffer.join('').trim()) for (const block of Zen.mdToBlocks(buffer.join('\n'))) {
        if (block.kind !== 'image') d.blocks.push(block);
        else d.warnings.add('图片路径无法识别，请核对原件');
      }
      buffer.length = 0;
    }
    let fence = false;
    for (const line of text.split(/\r?\n/)) {
      if (/^```/.test(line)) { fence = !fence; buffer.push(line); continue; }
      if (fence) { buffer.push(line); continue; }
      let last = 0, inline = '';
      for (const m of line.matchAll(/(!?)\[([^\]]*)\]\(((?:[^()]|\([^()]*\))+)\)|<img\b[^>]*\bsrc=["']([^"']+)["'][^>]*>/gi)) {
        const ref = (m[3] || m[4]).trim().replace(/\s+"[^"]*"$/, '').replace(/^<|>$/g, '');
        if (!m[1] && !m[4]) {
          const target = d.pageLink?.(ref);
          if (target != null) {
            const label = m[2] || target.name;
            const link = target.key ? '[' + label + '](notion-page:' + target.key + ')' : label;
            inline += line.slice(last, m.index) + link;
            last = m.index + m[0].length;
            continue;
          }
          if (/^(https?:|mailto:|#)/i.test(ref)) continue;
        }
        buffer.push(inline + line.slice(last, m.index)); inline = ''; flush();
        await N.media(d, ref, m[2] || '', !!(m[1] || m[4]));
        last = m.index + m[0].length;
      }
      buffer.push(inline + line.slice(last));
    }
    flush();
  };
})();
