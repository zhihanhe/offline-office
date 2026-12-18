/* Notion exports are a set of linked files. Index the whole selection before
   reading links, including sibling export parts, to avoid order-dependent matches. */
(function () {
  const N = Zen.notes, T = Zen.notion = {};
  const limit = 128 * 1024 * 1024, maxFiles = 10000;
  const uuid = /([a-f0-9]{8}-?[a-f0-9]{4}-?[a-f0-9]{4}-?[a-f0-9]{4}-?[a-f0-9]{12})(?:_all)?$/i;
  const part = /(?:^|\/)Export(?:Block)?[-_ ].*?[-_ ]Part[-_ ]?\d+\.zip$/i;
  const hidden = /(?:^|\/)(?:\.|~\$|__MACOSX\/)/;
  const assetDir = /(?:^|\/)(?:assets|attachments?|images?|resources?|附件|[^/]+_files)\//i;
  const leaf = path => path.split('/').pop();
  const normalize = s => s.normalize('NFC').toLowerCase();
  const guid = s => s.match(uuid)?.[1].replaceAll('-', '').toLowerCase();
  const title = s => s.replace(uuid, '').replace(/[ _-]+$/, '').trim() || s;
  const token = s => encodeURIComponent(s.normalize('NFC')).replace(/[!'()*]/g, c => '%' + c.charCodeAt(0).toString(16));
  const source = s => /\.(md|html|csv)$/i.test(s) && !assetDir.test(s);
  const identified = path => source(path) && guid(N.base(path));
  const isURL = path => /^(?:[a-z][a-z0-9+.-]*:|\/\/)/i.test(path);
  const notionURL = /^(?:https?:)?\/\/(?:[\w-]+\.)*(?:notion\.so|notion\.site|notion\.com)\//i;
  T.detect = items => items.some(i => identified(i.path) || part.test(i.path));
  T.valid = n => !!n && typeof n.key === 'string' && Array.isArray(n.parents) &&
    n.parents.every(a => a && typeof a.key === 'string' && typeof a.name === 'string') &&
    (n.rows == null || (Number.isSafeInteger(n.rows) && n.rows >= 0 && Number.isSafeInteger(n.columns) && n.columns > 0));
  T.path = n => n.parents.map(p => p.name).join(' / ');
  T.label = (n, name) => [...n.parents.map(p => p.name), name].join(' / ');

  async function unpack(file, budget, cancelled) {
    if (file.size > limit) throw new Error('Notion 导出包超过 128 MiB，请先解压，分批选择文件夹。');
    const files = await Zen.unzip(new Uint8Array(await file.arrayBuffer()), {
      bytes: budget.bytes, entries: budget.entries, cancelled,
    });
    const entries = [];
    budget.entries -= files.size;
    for (const [path, data] of files) {
      budget.bytes -= data.length;
      if (!hidden.test(path)) entries.push({ path, file: new File([data], leaf(path)) });
    }
    return entries;
  }
  // Notion sometimes wraps ExportBlock-…-Part-N.zip files in another ZIP.
  // Only open one such wrapper, and never expand an arbitrary attachment.
  T.archive = async function* (items, name, cancelled) {
    const parts = items.filter(i => part.test(i.path));
    if (parts.length && !items.some(i => identified(i.path))) {
      const budget = { bytes: limit, entries: maxFiles };
      const contents = [], seen = new Set();
      for (const p of parts) {
        if (cancelled()) return;
        for (const entry of await unpack(p.file, budget, cancelled)) {
          if (seen.has(entry.path)) {
            if (/^index\.html$/i.test(entry.path)) continue;
            throw new Error('不同分卷里有同名文件，请分别解压后核对。');
          }
          seen.add(entry.path);
          contents.push(entry);
        }
      }
      items = contents;
    }
    yield* folder(items, name, cancelled);
  };
  T.scan = async function* (items, cancelled) {
    if (!items.length) return;
    if (items.some(i => source(i.path) && !/^index\.html$/i.test(leaf(i.path))) ||
        items.some(i => part.test(i.path))) {
      yield* T.archive(items, '', cancelled);
      return;
    }
    const loose = [];
    for (const item of items) {
      if (cancelled()) return;
      if (!/\.zip$/i.test(item.path)) { loose.push(item); continue; }
      try {
        const files = await unpack(item.file, { bytes: limit, entries: maxFiles }, cancelled);
        yield* T.archive(files, item.path, cancelled);
      } catch (e) {
        const msg = /not a ZIP|central-directory/.test(e.message) ? '无法读取 Notion ZIP，请确认已下载完整导出包。' : e;
        yield N.failure(item.path, msg, item.file.size);
      }
    }
    if (loose.length) yield* folder(loose, '', cancelled);
  };

  function relative(from, ref) {
    const path = ref.split(/[?#]/)[0];
    let decoded;
    try { decoded = decodeURIComponent(path); } catch { decoded = path; }
    if (!decoded || isURL(decoded)) return null;
    const base = decoded.startsWith('/') ? [] : from.split('/').slice(0, -1);
    for (const piece of decoded.replace(/\\/g, '/').split('/')) {
      if (!piece || piece === '.') continue;
      if (piece === '..') { if (!base.length) return null; base.pop(); }
      else base.push(piece);
    }
    return base.join('/');
  }
  // Only fall back to a case-insensitive path or a title if it is unambiguous.
  function unique(map, key, value) {
    if (key) map.set(key, map.has(key) && map.get(key) !== value ? null : value);
  }
  function index(items) {
    const files = new Map(), folded = new Map(), ids = new Map(), pages = new Map(), dirs = new Map();
    const aliases = new Map(), byKey = new Map(), pathOf = path => files.get(path) || folded.get(normalize(path));
    for (const file of items) {
      unique(files, file.path, file);
      unique(folded, normalize(file.path), file);
    }
    function add(entry) {
      const { key, id } = entry;
      byKey.set(key, entry);
      unique(ids, id, entry);
      for (const file of entry.files) {
        pages.set(file, entry);
        const stem = file.path.replace(/\.[^/.]+$/, '').replace(/_all$/i, '');
        // For a page and a database sharing a basename the record folder belongs to the database.
        if (entry.db || !dirs.has(stem)) dirs.set(stem, entry);
        for (const name of [title(leaf(stem)), entry.name]) {
          const alias = N.dir(stem) + '/' + name;
          unique(aliases, normalize(alias), entry);
        }
      }
    }
    const owner = dir => dirs.get(dir) || ids.get(guid(leaf(dir))) ||
      aliases.get(normalize(N.dir(dir) + '/' + title(leaf(dir))));
    const local = (from, ref) => {
      const path = relative(from, ref);
      return path && pathOf(path);
    };
    function target(from, ref) {
      if (ref.startsWith('notion-page:')) return byKey.get(ref.slice(12));
      if (isURL(ref) && !notionURL.test(ref)) return;
      const file = local(from, ref);
      if (file) return pages.get(file);
      const path = ref.split(/[?#]/)[0].replace(/\.(md|markdown|html?|csv)$/i, '');
      return ids.get(guid(path));
    }
    return { files, pages, byKey, add, owner, local, target };
  }
  function parents(entry, idx) {
    if (entry.parent) return [...entry.parent.parents, { key: entry.parent.key, name: entry.parent.name }];
    const result = [];
    let path = '';
    for (const segment of entry.path.split('/').slice(0, -1)) {
      path += (path ? '/' : '') + segment;
      const parent = idx.owner(path);
      if (parent && parent !== entry) result.push({ key: parent.key, name: parent.name });
      else if (!parent) result.push({ key: 'dir-' + token(path), name: title(segment) });
    }
    return result;
  }

  function linkFiles(d, entry, idx, used) {
    const attached = new Map();
    d.pageLink = ref => {
      const found = idx.target(entry.path, ref);
      if (found) return found;
      if ((!isURL(ref) && /\.(md|markdown|html?|csv)(?:[#?]|$)/i.test(ref) && !idx.local(entry.path, ref)) ||
          (notionURL.test(ref) && guid(ref.split(/[?#]/)[0]))) {
        const name = title(N.base(relative(entry.path, ref) || ref.split(/[?#]/)[0]));
        d.warnings.add('未找到链接的页面「' + name + '」');
        if (!isURL(ref)) return { name };
      }
    };
    d.addFile = async file => {
      if (attached.has(file)) return attached.get(file);
      const data = new Uint8Array(await file.file.arrayBuffer());
      const i = N.attach(d, data, leaf(file.path));
      d.note.attachments[i].path = file.path;
      used.add(file);
      attached.set(file, i);
      return i;
    };
    d.resolve = async ref => {
      const file = idx.local(entry.path, ref);
      if (file && !idx.pages.has(file)) return d.addFile(file);
    };
  }

  async function* folder(items, archive, cancelled) {
    // Selecting an unzipped export adds an outer directory to every browser
    // path. Keep it in the report but out of page identities and relative links.
    const root = items[0]?.path.split('/')[0];
    const wrapper = root && (/^Export(?:Block)?-[a-f0-9-]{32,36}$/i.test(root) ||
      (!guid(root) && (!archive || /^(?:Export|Notion)/i.test(root) || /_files$/i.test(root))));
    if (wrapper && items.every(item => item.path.startsWith(root + '/'))) {
      archive = archive ? archive + '/' + root : root;
      items = items.map(item => ({ ...item, path: item.path.slice(root.length + 1) }));
    }
    // Notion adds a workspace directory listing, not another user page.
    if (items.some(i => identified(i.path))) {
      const listing = items.find(i => i.path === 'index.html');
      if (listing && /<ul\b[^>]*\bid=["']id::/i.test(await listing.file.slice(0, 8192).text()))
        items = items.filter(i => i !== listing);
    }
    const show = path => archive ? archive + '/' + path : path;
    const idx = index(items), used = new Set(), entries = [], parts = new Map(), orphan = new Map();
    for (const item of items) {
      if (cancelled()) return;
      const { path } = item;
      if (!source(path)) continue;
      const db = /\.csv$/i.test(path);
      const stem = db ? path.replace(/(?:_all)?\.csv$/i, '') : path.replace(/\.[^/.]+$/, '');
      const id = guid(leaf(stem));
      if (db && parts.has(stem)) { parts.get(stem).files.push(item); continue; }
      const entry = { path, id, name: title(leaf(stem)), db, files: [item] };
      if (db) parts.set(stem, entry);
      else {
        try { await T.prepare(entry, item); }
        catch (e) { entry.error = e; }
      }
      entries.push(entry);
    }
    // A ZIP of arbitrary HTML/Markdown documents is not evidence of a Notion export.
    // An ID may also be present on an exported HTML article rather than its filename.
    if (!entries.some(entry => entry.id)) {
      yield N.failure(archive || items[0]?.path || 'Notion', '未识别到 Notion 页面或数据库 ID。请保留导出时的文件名和目录。普通文档请通过「本地文件」导入。');
      return;
    }
    for (const entry of entries) {
      if (entry.db) {
        entry.files.sort((a, b) => Number(/_all\.csv$/i.test(b.path)) - Number(/_all\.csv$/i.test(a.path)));
        entry.path = entry.files[0].path;
      }
      const prefix = entry.db ? 'db-' : 'p-';
      entry.key = prefix + (entry.id || token(entry.path.replace(/_all\.csv$/i, '.csv')));
      if (idx.byKey.has(entry.key)) entry.key += '-' + token(entry.path);
      idx.add(entry);
    }
    // Extract Notion's HTML collection tables into independent editable databases.
    for (const entry of [...entries]) if (entry.html) {
      for (const table of T.collections(entry)) {
        entries.push(table);
        idx.add(table);
      }
    }
    for (const entry of entries) entry.parents = parents(entry, idx);
    const children = new Map();
    for (const entry of entries) {
      const key = entry.parents.at(-1)?.key;
      if (key) {
        if (!children.has(key)) children.set(key, []);
        children.get(key).push(entry);
      }
    }
    // Wait for all references before filing any unreferenced assets.
    for (const entry of entries) {
      if (cancelled()) return;
      const d = entry.draft = N.draft('notion', show(entry.path), 'Notion');
      d.name = entry.name;
      d.note.notion = { key: entry.key, parents: entry.parents };
      linkFiles(d, entry, idx, used);
      try {
        if (entry.error) throw entry.error;
        if (entry.db) await T.database(d, entry, children.get(entry.key) || [], idx);
        else await T.page(d, entry);
      } catch (e) { entry.error = e; }
      delete entry.html;
      delete entry.text;
    }
    for (const item of items) {
      if (idx.pages.has(item) || used.has(item) || hidden.test(item.path)) continue;
      let dir = N.dir(item.path), owner;
      while (dir && !owner) { owner = idx.owner(dir); dir = N.dir(dir); }
      if (owner && !owner.error) {
        try { await owner.draft.addFile(item); owner.draft.warnings.add('有未直接引用的附件，已按原目录保留'); }
        catch { owner.draft.warnings.add('附件读取失败「' + leaf(item.path) + '」'); }
      } else orphan.set(item.path, item);
    }
    for (const entry of entries) {
      if (cancelled()) return;
      const size = entry.table ? new Blob([entry.table.outerHTML]).size : entry.files.reduce((n, f) => n + f.file.size, 0);
      const label = show(entry.path) + (entry.parent ? ' · ' + entry.name : '');
      try {
        if (entry.error) throw entry.error;
        yield await N.finish(entry.draft, size, label);
      } catch (e) { yield N.failure(label, e, size); }
    }
    for (const [path, item] of orphan) yield { path: show(path), size: item.file.size, selected: false,
      notes: [], skip: '无法确定附件所属页面，请核对导出目录。' };
  }
  Object.assign(T, { guid, title, leaf, normalize, isURL, notionURL });
})();
