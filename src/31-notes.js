/* Offline note import. Drafts live only in the review dialog until commit.
   An image block points into the note's attachment list, so editing the block
   cannot delete the original file and saving does not duplicate its bytes. */
(function () {
  const N = Zen.notes = {};
  N.providers = { evernote: 'Evernote', youdao: '有道云笔记', notion: 'Notion' };
  // The picker, drag-and-drop and the general file importer share these rules.
  N.formats = { evernote: ['.enex'], youdao: ['.note', '.excalidraw'], notion: ['.zip', '.md', '.csv', '.html'] };
  N.accepts = (provider, path) => N.formats[provider].some(ext => path.toLowerCase().endsWith(ext));
  N.native = path => N.accepts('evernote', path) || N.accepts('youdao', path) || /\.zip$/i.test(path);
  N.base = path => path.split('/').pop().replace(/\.[^.]+$/, '');
  N.dir = path => path.split('/').slice(0, -1).join('/');
  N.child = (el, tag) => Zen.xKids(el, tag)[0];
  N.value = (el, tag) => N.child(el, tag)?.textContent.trim() || '';
  N.hex = bytes => Array.from(bytes, b => b.toString(16).padStart(2, '0')).join('');
  N.xml = text => {
    if (/<!ENTITY\b|<!DOCTYPE[^>]*\[/i.test(text)) throw new Error('不支持带自定义实体的 XML。');
    const doc = new DOMParser().parseFromString(text.replace(/<!DOCTYPE[^>]*>/i, ''), 'application/xml');
    if (doc.querySelector('parsererror')) throw new Error('XML 不完整或格式有误，请检查导出文件。');
    return doc.documentElement;
  };
  const images = /^image\/(png|jpe?g|gif|webp|bmp|avif)$/i;
  const mimeTypes = { png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', gif: 'image/gif',
    webp: 'image/webp', bmp: 'image/bmp', avif: 'image/avif', pdf: 'application/pdf', txt: 'text/plain',
    mp3: 'audio/mpeg', mp4: 'video/mp4', wav: 'audio/wav', zip: 'application/zip' };
  N.filename = name => String(name).split(/[/\\]/).pop().replace(/[\x00-\x1f<>:"|?*\u202a-\u202e\u2066-\u2069]/g, '_')
    .replace(/[. ]+$/, '').trim();
  N.draft = (provider, path, notebook) => ({
    path, name: '', note: { provider, notebook, tags: [], attachments: [] },
    blocks: [], warnings: new Set(), aliases: new Map(),
  });
  N.attach = (d, bytes, name, mime = '') => {
    const index = d.note.attachments.length;
    mime = mime.toLowerCase().trim();
    if (!mime || mime === 'application/octet-stream') {
      mime = mimeTypes[String(name).split('.').pop().toLowerCase()] || 'application/octet-stream';
      if (bytes[0] === 137 && bytes[1] === 80 && bytes[2] === 78 && bytes[3] === 71) mime = 'image/png';
      if (bytes[0] === 255 && bytes[1] === 216 && bytes[2] === 255) mime = 'image/jpeg';
    }
    const ext = Object.keys(mimeTypes).find(t => mimeTypes[t] === mime) || 'bin';
    name = N.filename(name || '') || '附件-' + (index + 1) + '.' + ext;
    d.note.attachments.push({ name, mime, size: bytes.length, data: Zen.bytesToB64(bytes) });
    if (!bytes.length) d.warnings.add('空附件「' + name + '」');
    return index;
  };
  N.valid = note => note && Object.hasOwn(N.providers, note.provider) &&
    typeof note.notebook === 'string' && Array.isArray(note.tags) && note.tags.every(t => typeof t === 'string') &&
    (note.provider === 'notion' ? Zen.notion.valid(note.notion) : note.notion == null) &&
    Array.isArray(note.attachments) && note.attachments.every(a => a && typeof a.name === 'string' &&
      typeof a.mime === 'string' && typeof a.data === 'string' && Number.isSafeInteger(a.size));
  N.imageSource = (doc, block) => {
    const a = doc.note?.attachments?.[block.attachment];
    return a && images.test(a.mime) ? 'data:' + a.mime + ';base64,' + a.data : block.src || '';
  };
  N.block = (d, kind, data) => d.blocks.push({ id: Zen.uid('b'), kind, ...data });
  N.text = (d, kind, runs, extra) => {
    const text = runs.map(r => r.text).join('');
    if (!text.trim() && kind !== 'todo') return;
    N.block(d, kind, { text, ...(runs.some(r => Object.keys(r).length > 1) ? { runs } : {}), ...extra });
  };
  N.media = async (d, ref, label = '', inline = true) => {
    if (d.cleanRef) ref = d.cleanRef(ref);
    let index = d.aliases.get(ref);
    if (index == null) {
      try {
        const data = /^data:([^;,]+);base64,([\s\S]+)$/i.exec(ref);
        if (data) index = N.attach(d, Zen.b64ToBytes(data[2]), /\.\w+$/.test(label) ? label : '', data[1]);
        else if (d.resolve) index = await d.resolve(ref, label);
        if (index != null) d.aliases.set(ref, index);
      } catch { d.warnings.add('无法解码或读取附件'); }
    }
    const a = d.note.attachments[index];
    if (!a) {
      const remote = /^(?:https?:)?\/\//i.test(ref);
      const what = label || (d.cleanRef && remote ? new URL(ref).hostname : ref.split(/[?#]/)[0].split('/').pop()?.slice(0, 70)) || '未命名';
      const why = d.resourceErrors?.get(ref) || (remote ? '未下载联网资源' : '未找到本地附件');
      d.warnings.add(why + '「' + what + '」');
      const run = { text: '〔' + why + ' · ' + what + '〕' };
      if (/^https?:\/\//i.test(ref)) run.link = ref;
      N.text(d, 'p', [run]);
    } else if (inline && images.test(a.mime)) {
      N.block(d, 'image', { attachment: index, caption: label === a.name ? '' : label });
    } else N.text(d, 'p', [{ text: '附件 · ' + a.name }]);
  };
  N.failure = (path, error, size = 0) => ({ path, error: error.message || error, size, notes: [], selected: false });
  N.finish = async (d, size, displayPath = d.path) => {
    const { note, blocks } = d;
    note.tags = [...new Set(note.tags.filter(t => typeof t === 'string').map(t => t.trim()).filter(Boolean))];
    note.notebook = note.notebook?.trim() || N.providers[note.provider];
    const name = d.name.trim() || N.base(d.path) || '未命名笔记';
    if (!d.sheets && !blocks.length && !note.attachments.length) throw new Error('未找到可读取的笔记正文或附件，请检查格式或加密状态。');
    if (!d.sheets && !blocks.some(b => b.text != null)) N.block(d, 'p', { text: '' });
    // Include metadata and the decoded resources in the identity. Generated IDs change on every scan.
    let sha256 = null;
    if (globalThis.crypto?.subtle) {
      const data = JSON.stringify({ name, note, [d.sheets ? 'sheets' : 'blocks']: (d.sheets || blocks).map(({ id, ...b }) => b) });
      sha256 = N.hex(new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(data))));
    } else d.warnings.add('此浏览器无法计算文件指纹，请手动检查重复项。');
    const doc = { name, note, importSource: { path: d.path, sha256 },
      ...(d.sheets ? { type: 'sheet', sheets: d.sheets } : { type: 'doc', blocks }) };
    Zen.validateWorkspace({ docs: [doc] });
    return { path: displayPath, size, selected: false, doc, notes: [...d.warnings] };
  };

  // Never silently switch providers on a provider-specific tab.
  N.scan = async function* (items, mode, notebook, cancelled) {
    const other = [];
    for await (const item of items) {
      if (cancelled()) return;
      const { path, file } = item;
      if (!file || /(^|\/)(~\$|\.)/.test(path)) { yield await Zen.migration.inspect(item); continue; }
      if (mode === 'files' || mode === 'evernote') {
        if (N.accepts('evernote', path)) {
          try { yield* N.enex(item, notebook, cancelled); }
          catch (e) { yield N.failure(path, e, file.size); }
          continue;
        }
        if (mode === 'evernote') {
          yield N.failure(path, 'Evernote 仅接收 .enex 文件。其他文档请在「本地文件」中导入。', file.size);
          continue;
        }
      }
      other.push(item);
    }
    if (mode === 'notion' || (mode === 'files' && Zen.notion.detect(other) && other.some(f => f.path.includes('/')))) {
      yield* Zen.notion.scan(other, cancelled);
    } else if (mode === 'youdao' || other.some(f => N.accepts('youdao', f.path))) {
      yield* N.youdaoFiles(other, mode, notebook, cancelled);
    } else yield* N.localFiles(other, cancelled);
  };
  N.localFiles = async function* (items, cancelled) {
    const archives = [];
    for (const item of items) {
      if (cancelled()) return;
      if (/\.zip$/i.test(item.path)) archives.push(item);
      else yield await Zen.migration.inspect(item);
    }
    if (archives.length) yield* Zen.notion.scan(archives, cancelled);
  };
})();
