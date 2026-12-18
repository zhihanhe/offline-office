/* Decode backups inside the extension's local inbox, never on the public site.
   The numeric fields are the compressed block representation used by Bulb. */
(function () {
  const N = Zen.notes;
  const string = v => typeof v === 'string' ? v : '';
  const valid = id => typeof id === 'string' && /^[\w-]{1,160}$/.test(id);
  const list = v => Array.isArray(v) ? v : [];
  const namePart = s => s.replace(/[\\/]/g, '／');
  const safeLink = ref => {
    try {
      const u = new URL(ref);
      return /^https?:$/.test(u.protocol) && !u.username && !u.password ? u.origin + u.pathname : '';
    } catch { return ''; }
  };

  // Recognize only file references. Never send arbitrary note URLs or their
  // query strings to the reader, even when they point to Youdao itself.
  function resource(ref) {
    try {
      const u = new URL(ref, 'https://note.youdao.com/');
      if (!['https://note.youdao.com', 'http://note.youdao.com'].includes(u.origin) || u.username || u.password) return;
      const direct = /^\/yws\/res\/(\d+)\/([\w-]+)\/?$/.exec(u.pathname);
      if (direct && valid(direct[2])) return { version: Number(direct[1]), id: direct[2] };
      const file = /^\/yws\/api\/personal\/resource\/([\w-]+)$/.exec(u.pathname);
      if (file && valid(file[1]) && u.searchParams.get('method') === 'getResource') return { id: file[1] };
    } catch {}
  }

  function bindResources(d, meta, read) {
    const files = new Map(), used = new Map();
    d.resourceErrors = new Map();
    for (const item of meta) {
      if (valid(item.id)) files.set(item.id, item);
      else d.warnings.add('附件标识无效');
    }
    d.isResource = ref => !!resource(ref);
    d.cleanRef = ref => {
      if (/^data:/i.test(ref)) return ref;
      const parsed = resource(ref);
      if (parsed) {
        files.set(parsed.id, { ...files.get(parsed.id), ...parsed });
        return parsed.id;
      }
      return files.has(ref) ? ref : safeLink(ref) || '不可读取的资源';
    };
    d.resolve = async (id, label) => {
      const item = files.get(id);
      if (!item) return;
      if (used.has(id)) return used.get(id);
      used.set(id, undefined);
      const name = string(item.name) || label || '';
      const result = await read({ op: 'resource', id, version: Number(item.version) });
      if (result.error) {
        d.resourceErrors.set(id, result.error);
        return;
      }
      const idx = N.attach(d, Zen.b64ToBytes(result.data), name, result.mime);
      used.set(id, idx);
      return idx;
    };
    // Some attachments are listed in the file metadata only.
    return async () => {
      for (const [id, item] of files) {
        if (!used.has(id)) await N.media(d, id, string(item.name), false);
      }
    };
  }

  async function blocks(d, body) {
    const marks = { b: 'bold', i: 'italic', u: 'underline', s: 'strike', d: 'strike', code: 'code' };
    const children = node => list(node?.[5]);
    const props = node => node?.[4] || {};
    const type = node => node?.[6];
    function runs(node, depth = 0) {
      if (depth > 80) throw Error('笔记嵌套过深');
      const out = [];
      for (const span of list(node?.[7])) {
        if (!string(span?.[8])) continue;
        const part = { text: span[8] };
        for (const mark of list(span[9])) if (Object.hasOwn(marks, mark?.[2])) part[marks[mark[2]]] = true;
        out.push(part);
      }
      for (const child of children(node)) out.push(...runs(child, depth + 1));
      const link = type(node) === 'li' && safeLink(props(node).hf);
      if (link) for (const r of out) r.link = link;
      return out;
    }
    const text = node => runs(node).map(r => r.text).join('');
    async function assets(node, depth = 0) {
      if (depth > 80) throw Error('笔记嵌套过深');
      const p = props(node);
      if (type(node) === 'im') await N.media(d, string(p.u), string(p.fn), true);
      else if (type(node) === 'a') await N.media(d, string(p.re), string(p.fn), false);
      for (const child of children(node)) await assets(child, depth + 1);
    }
    for (const node of children(body)) {
      const kind = type(node), p = props(node);
      if (kind === 'hr') N.block(d, 'divider');
      else if (kind === 't') {
        const rows = children(node).map(r => children(r).map(text)).filter(r => r.length);
        if (rows.length) N.block(d, 'table', { rows, header: true });
        else d.warnings.add('表格未还原');
      } else if (kind === 'cd') N.text(d, 'code', [{ text: children(node).map(text).join('\n') }]);
      else if (kind === 'q') {
        for (const child of children(node)) N.text(d, 'quote', runs(child));
      } else if (kind !== 'im' && kind !== 'a') {
        let style = 'p';
        if (kind === 'h') style = 'h' + Math.min(3, Number(/^h([1-6])$/.exec(p.l)?.[1]) || 1);
        else if (kind === 'l') style = p.lt === 'ordered' ? 'number' : 'bullet';
        else if (kind && kind !== 'p') d.warnings.add('特殊内容需核对');
        N.text(d, style, runs(node));
      }
      await assets(node);
    }
  }

  Zen.youdaoRow = async (file, parents, read) => {
    const folders = parents.map(p => p.name);
    const path = ['有道云笔记', ...folders, file.name].map(namePart).join('/');
    const d = N.draft('youdao', path, folders.join(' / '));
    const markdown = /\.md$/i.test(file.name);
    const note = !markdown && (file.domain === 0 || /\.(note|clip)$/i.test(file.name) || !file.name.includes('.'));
    const result = await read({ op: 'file', id: file.id, version: file.version, convert: note });
    if (result.error) throw Error(result.error);
    const bytes = Zen.b64ToBytes(result.data);
    d.name = file.name.replace(/\.(?:note|clip|md)$/i, '') || file.name;
    d.note.youdao = { id: file.id, version: file.version, parents: parents.map(p => p.id) };
    d.note.tags = file.tags;
    if (note || markdown) d.note.sourceUrl = 'https://note.youdao.com/web/#/file/recent/' +
      (markdown ? 'markdown' : 'note') + '/' + file.id + '/';
    N.metadata(d, { created: file.created, updated: file.updated });
    const remaining = bindResources(d, file.resources, read);
    if (note || markdown) {
      const raw = new TextDecoder('utf-8', { fatal: true }).decode(bytes);
      if (markdown) await N.markdown(d, raw);
      else if (raw.trimStart().startsWith('<')) await N.youdaoXML(d, N.xml(raw));
      else {
        let body;
        try { body = JSON.parse(raw); } catch {}
        if (body?.[2] !== '1' || !Array.isArray(body[5])) throw Error('无法识别笔记内容，请单篇迁移');
        await blocks(d, body);
      }
      // Keep complex content as a recoverable original if conversion was lossy.
      if (d.warnings.size && !markdown && !d.blocks.length) {
        N.attach(d, bytes, file.name, result.mime);
        d.note.youdao.original = true;
      }
    } else {
      // Never turn a binary file or a whiteboard into guessed editable text.
      const attachment = N.attach(d, bytes, file.name, result.mime);
      d.note.youdao.original = true;
      if (/^image\/(png|jpeg|webp|gif|bmp|avif)$/i.test(d.note.attachments[attachment].mime))
        N.block(d, 'image', { attachment });
    }
    await remaining();
    if (!d.blocks.length) N.block(d, 'p', { text: '' });
    d.note.youdao.issues = [...d.warnings];
    return N.finish(d, result.size);
  };
})();
