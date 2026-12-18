/* Resolve files referenced by a Youdao XML note within the selected tree. */
(function () {
  const N = Zen.notes;
  const hidden = /(?:^|\/)(?:\.|~\$|__MACOSX\/)/;
  const key = path => path.normalize('NFC').toLowerCase();
  const leaf = path => path.split('/').pop();
  const bytesOf = async file => new Uint8Array(await file.arrayBuffer());
  function childPath(dir, path) {
    const parts = path.startsWith('/') || !dir ? [] : dir.split('/');
    for (const part of path.split('/')) {
      if (!part || part === '.') continue;
      if (part === '..') { if (!parts.length) return null; parts.pop(); }
      else parts.push(part);
    }
    return parts.join('/');
  }
  // Avoid binding a resource to a same-named file in a different notebook.
  function indexFiles(items) {
    const exact = new Map(), names = new Map(), stems = new Map();
    for (const item of items) {
      for (const [index, id] of [[exact, key(item.path)], [names, key(leaf(item.path))], [stems, key(N.base(item.path))]])
        index.set(id, index.has(id) ? null : item);
    }
    return { get: path => exact.get(key(path)), unique: name => names.get(key(name)), byId: id => stems.get(key(id)) };
  }
  function resolver(d, item, index, used) {
    const dir = N.dir(item.path);
    const attached = new Map();
    return async (ref, label) => {
      let path = ref.split(/[?#]/)[0];
      try { path = decodeURIComponent(path); } catch {}
      path = path.replace(/\\/g, '/').trim();
      const name = leaf(path);
      if (!name || /^(?:javascript|file|blob|data):/i.test(path)) return;
      for (const alias of [path, name, key(name)]) if (d.aliases.has(alias)) return d.aliases.get(alias);
      const remote = /^(https?:)?\/\//i.test(path);
      if (remote && !/^(?:https?:)?\/\/(?:[\w-]+\.)*youdao\.com\//i.test(path)) return;
      const internal = remote || /^(?:note|youdao|resource):/i.test(path);
      const target = internal ? '' : childPath(dir, path);
      let entry = target && index.get(target);
      if (!entry && (internal || !path.includes('/'))) {
        entry = index.unique(name);
        if (!entry && internal && /^[\w-]{12,}$/.test(name)) entry = index.byId(name);
        if (!entry && label && internal) entry = index.unique(label);
      }
      if (!entry || entry === item || N.accepts('youdao', entry.path) || hidden.test(entry.path)) return;
      if (!attached.has(entry)) {
        const title = internal && /\.\w{1,12}$/.test(label) ? label : leaf(entry.path);
        const idx = N.attach(d, await bytesOf(entry.file), title, entry.file.type);
        attached.set(entry, idx);
        used.add(entry);
      }
      return attached.get(entry);
    };
  }
  N.youdaoFiles = async function* (items, mode, notebook, cancelled) {
    const index = indexFiles(items), used = new Set(), other = [];
    for (const item of items) {
      if (cancelled()) return;
      const { path, file } = item;
      if (!N.accepts('youdao', path)) { other.push(item); continue; }
      try {
        if (Zen.board.isBoard(file)) {
          if (file.size > 24 * 1024 * 1024) throw Error('单个白板超过 24 MiB。');
          const bytes = await bytesOf(file);
          const scene = Zen.board.parse(bytes);
          const draft = N.draft('youdao', path, notebook || N.dir(path) || '本地白板');
          draft.name = N.base(path);
          N.attach(draft, bytes, file.name, 'application/json');
          if (scene.elements.some(e => !e?.isDeleted && !Zen.board.drawable(e))) draft.warnings.add('部分元素未显示，请核对原件');
          yield await N.finish(draft, file.size);
          continue;
        }
        const text = (await file.text()).trim();
        if (!text.startsWith('<')) throw new Error('只验证过有道 XML 1.0.3 的 .note 文件，请核对原件。');
        const d = N.draft('youdao', path, notebook);
        const linked = new Set();
        d.resolve = resolver(d, item, index, linked);
        await N.youdaoXML(d, N.xml(text));
        d.note.notebook ||= N.dir(path) || N.providers.youdao;
        const row = await N.finish(d, file.size);
        for (const file of linked) used.add(file);
        yield row;
      } catch (e) { yield N.failure(path, e, file.size); }
    }
    const extra = other.filter(item => !used.has(item));
    if (mode === 'files') yield* N.localFiles(extra, cancelled);
    else for (const { path, file } of extra) yield {
      path, size: file.size, selected: false, notes: [],
      skip: '有道接收 .note 笔记、.excalidraw 白板及笔记引用的本地附件。通用文档请用「本地文件」。',
    };
  };
})();
