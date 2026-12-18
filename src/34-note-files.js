/* Virtual file trees for exported folders and ZIP-based Youdao YNT backups. */
(function () {
  const N = Zen.notes;
  const limit = 128 * 1024 * 1024;
  const legacy = /(?:^|\/)Notes\/[^/]+\/Content$/i;
  const resource = /(?:^|\/)(?:attachments?|assets|resources?|images?|附件|图片|[^/]+[_ .-](?:files|resources))\//i;
  const hidden = /(?:^|\/)(?:\.|~\$|__MACOSX\/)/;
  const utf16 = new TextDecoder('utf-16le');
  const key = path => path.normalize('NFC').toLowerCase();
  const leaf = path => path.split('/').pop();
  const bytesOf = async file => new Uint8Array(await file.arrayBuffer());
  const isZip = b => b[0] === 0x50 && b[1] === 0x4b && b[2] === 3 && b[3] === 4;
  function decode(bytes) {
    if (bytes[0] === 255 && bytes[1] === 254) return utf16.decode(bytes);
    try { return new TextDecoder('utf-8', { fatal: true }).decode(bytes); }
    catch { return new TextDecoder('gb18030').decode(bytes); }
  }
  async function infoText(item) {
    if (!item) return '';
    const bytes = await bytesOf(item.file);
    return utf16.decode(bytes.subarray(4)).replace(/\ufffd/g, '');
  }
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
      const internal = remote || /^(?:ynote|note|youdao|resource):/i.test(path);
      const target = internal ? '' : childPath(dir, path);
      let entry = target && index.get(target);
      if (!entry && (internal || !path.includes('/'))) {
        entry = index.unique(name);
        if (!entry && internal && /^[\w-]{12,}$/.test(name)) entry = index.byId(name);
        if (!entry && label && internal) entry = index.unique(label);
      }
      if (!entry || entry === item || hidden.test(entry.path)) return;
      if (!attached.has(entry)) {
        const title = internal && /\.\w{1,12}$/.test(label) ? label : leaf(entry.path);
        const idx = N.attach(d, await bytesOf(entry.file), title, entry.file.type);
        attached.set(entry, idx);
        used.add(entry);
      }
      return attached.get(entry);
    };
  }
  async function legacyData(d, item, index, resources, used, bytes) {
    const parent = N.dir(item.path);
    const info = index.get(parent + '/Info');
    if (info) {
      const raw = await infoText(info);
      d.name = raw.split(/\.note\b|[\x00-\x1f]/i)[0].trim();
      used.add(info);
    }
    for (const entry of resources || []) {
      const resourceDir = N.dir(entry.path), id = leaf(resourceDir);
      const meta = index.get(resourceDir + '/Info');
      const raw = await infoText(meta);
      const hash = raw.slice(0, 32).replace(/[\x00-\x1f]/g, '').trim();
      const fields = raw.slice(32).split(/[\x00-\x1f/\\]+/).map(s => s.trim()).filter(Boolean);
      const filename = fields.find(f => /\.[\w]{1,12}$/.test(f)) || fields[0] || id;
      const idx = N.attach(d, await bytesOf(entry.file), filename);
      for (const alias of [id, hash, filename].filter(Boolean)) {
        d.aliases.set(alias, idx);
        d.aliases.set(key(alias), idx);
      }
      used.add(entry);
      if (meta) used.add(meta);
    }
    if (bytes.length < 5) throw new Error('备份中的 Content 文件为空或损坏。');
    const raw = utf16.decode(bytes.subarray(4)).split('\0')[0].trim();
    if (!/^[<{]/.test(raw)) throw new Error('无法识别此版本的有道备份，请导出 HTML 或 Markdown 文件夹。');
    return raw;
  }
  async function parseNote(d, item, index, assets, used) {
    const path = item.path;
    const sidecar = index.get(path + '.json') || index.get(path.replace(/\.[^/.]+$/, '.meta.json'));
    if (sidecar && sidecar !== item) {
      try { N.metadata(d, JSON.parse(await sidecar.file.text())); used.add(sidecar); }
      catch { d.warnings.add('元数据文件无法读取'); }
    }
    d.resolve = resolver(d, item, index, used);
    let bytes = await bytesOf(item.file);
    if (bytes[0] === 31 && bytes[1] === 139) bytes = await Zen.inflate(bytes, 'gzip', limit);
    const old = legacy.test(path);
    const text = old ? await legacyData(d, item, index, assets, used, bytes) : decode(bytes).trim();
    if (!text || text.includes('\0')) throw new Error('正文为空或使用了不支持的编码。');
    if (/\.(md|markdown)$/i.test(path)) await N.markdown(d, text);
    else if (text.startsWith('{')) {
      const obj = JSON.parse(text);
      if (Array.isArray(obj.docs)) throw new Error('工作区 JSON 请使用「导入文件」单独导入。');
      N.metadata(d, obj);
      if (typeof obj.content === 'string') {
        if (/^\s*</.test(obj.content)) await N.html(d, obj.content);
        else await N.markdown(d, obj.content);
      } else await N.youdaoJSON(d, obj);
    } else if (/^(?:<\?xml[^>]*>\s*)?(?:<!doctype note[^>]*>\s*)?<note(?:\s|>)/i.test(text)) await N.youdaoXML(d, N.xml(text));
    else if (text.startsWith('<') && !/\.xml$/i.test(path)) {
      if (text.includes('id="zenoffice-data"')) throw new Error('工作区 HTML 请使用「导入文件」单独导入。');
      await N.html(d, text);
    } else throw new Error('无法识别此笔记，请选择有道导出的笔记、HTML 或 Markdown 文件。');
    if (old && !d.name) d.name = leaf(N.dir(path));
  }
  N.folder = async function* (items, mode, notebook, archive, cancelled) {
    const show = path => archive ? archive + '/' + path : path;
    const index = indexFiles(items), used = new Set(), legacyAssets = new Map();
    const candidates = [];
    const exported = mode !== 'files' || !!archive;
    for (const item of items) {
      const path = item.path;
      if (hidden.test(path)) continue;
      const res = /^(.*(?:^|\/)Notes\/[^/]+)\/Resources\/[^/]+\/Content$/i.exec(path);
      if (res) {
        const k = key(res[1]);
        if (!legacyAssets.has(k)) legacyAssets.set(k, []);
        legacyAssets.get(k).push(item);
      } else if (legacy.test(path) || /\.(note|ynote)$/i.test(path) ||
          (exported && (mode === 'evernote' ? /\.html?$/i : /\.(html?|md|markdown|json|xml)$/i).test(path) && !resource.test(path) &&
            !/\.(?:note|ynote|html?|md|markdown|meta)\.json$/i.test(path))) candidates.push(item);
    }
    for (const item of candidates) {
      if (cancelled()) return;
      const { path, file } = item, old = legacy.test(path);
      const provider = mode === 'evernote' && /\.html?$/i.test(path) ? 'evernote' : 'youdao';
      const d = N.draft(provider, show(path), notebook);
      try {
        if (!archive && /\.(note|ynote)$/i.test(path) && isZip(await bytesOf(file.slice(0, 4)))) {
          yield* N.archive(item, 'youdao', notebook, cancelled);
        } else {
          await parseNote(d, item, index, legacyAssets.get(key(N.dir(path))), used);
          const parent = old ? N.dir(N.dir(N.dir(path))) : N.dir(path);
          if (old && !d.note.notebook) d.warnings.add('备份未注明笔记本，已按目录或备份名归类');
          d.note.notebook ||= parent || N.base(archive) || N.providers[provider];
          yield await N.finish(d, file.size, old ? show(path) + ' · ' + d.name : show(path));
        }
      } catch (e) { yield N.failure(show(path), e, file.size); }
      used.add(item);
    }
    for (const item of items) {
      if (cancelled()) return;
      if (used.has(item) || hidden.test(item.path)) continue;
      // A ZIP referenced by a note is itself an attachment. Open only standalone
      // archives after references have been resolved, and never nest extraction.
      if (!archive && /\.(zip|ynt)$/i.test(item.path) && !resource.test(item.path)) {
        try { yield* N.archive(item, mode, notebook, cancelled); }
        catch (e) { yield N.failure(item.path, e, item.file.size); }
      } else if (exported) yield { path: show(item.path), size: item.file.size, notes: [], selected: false,
        skip: '未关联到笔记，未导入。请检查附件路径或用「本地文件」导入。' };
      else yield await Zen.migration.inspect(item);
    }
  };
  N.archive = async function* ({ file, path }, mode, notebook, cancelled) {
    if (file.size > limit) throw new Error('备份包超过 128 MB，请先解压并分批选择文件夹。');
    const bytes = await bytesOf(file);
    if (!isZip(bytes)) throw new Error('无法识别此备份格式。请先解压，或从有道导出 HTML、Markdown 和附件。');
    const entries = await Zen.unzip(bytes, { bytes: limit, entries: 10000, cancelled });
    const other = [];
    let hasENEX = false;
    for (const [name, data] of entries) {
      if (cancelled()) return;
      if (hidden.test(name)) continue;
      const entry = new File([data], leaf(name));
      if (/\.enex$/i.test(name)) {
        hasENEX = true;
        try { yield* N.enex({ file: entry, path: path + '/' + name }, notebook, cancelled); }
        catch (e) { yield N.failure(path + '/' + name, e, entry.size); }
      } else other.push({ path: name, file: entry });
    }
    if (!hasENEX && mode === 'files' && /\.zip$/i.test(path) && Zen.notion.detect(other)) {
      yield* Zen.notion.archive(other, path, cancelled);
      return;
    }
    if (mode === 'files' && /\.(ynt|ynote|note)$/i.test(path)) mode = 'youdao';
    if (hasENEX && mode === 'files') mode = 'evernote';
    if (other.length && mode === 'files' && !other.some(i => legacy.test(i.path) || /\.(note|ynote)$/i.test(i.path)))
      throw new Error('未识别到原生笔记。请在「批量迁移」中选择 Notion 或对应的笔记应用后再导入。');
    if (!hasENEX && !other.length) throw new Error('备份包里没有可读取的笔记。');
    yield* N.folder(other, mode, notebook, path, cancelled);
  };
})();
