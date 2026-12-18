/* Sources supply files and relative paths. Parsing, planning and committing
   are separate so cancelling a scan can never leave a partial workspace. */
(function () {
  const supported = /\.(docx|xlsx|pptx|pdf|csv|tsv|md|markdown|txt|html?|json|png|jpe?g|gif|webp|bmp|svg)$/i;
  const relative = path => path.replace(/\\/g, '/').split('/').filter(p => p && p !== '.' && p !== '..').join('/');
  const key = s => s.normalize('NFC').trim().toLowerCase();
  const fingerprint = doc => doc.importSource?.sha256;
  const digestKey = doc => fingerprint(doc) && doc.type + '/' + fingerprint(doc);
  Zen.importNote = function (note) {
    return note
      .replace(/(\d+) charts?(?: was| were) not imported/, '$1 个图表未导入')
      .replace(/(\d+) images?(?: was| were) not imported/, '$1 张图片未导入')
      .replace(/(\d+) pivot tables?(?: was| were) not imported/, '$1 个透视表未导入')
      .replace(/(\d+) charts\/tables were not imported/, '$1 个图表或表格未导入')
      .replace(/(\d+) images could not be imported .*/, '$1 张图片缺失或格式不支持')
      .replace(/(\d+) image\(s\) skipped .*/, '$1 张图片缺失或格式不支持')
      .replace('nested list levels flattened to one level', '多级列表已转为单级列表')
      .replace(/(\d+) shapes with unsupported geometry were imported as rectangles/, '$1 个形状已转成矩形')
      .replace(/(\d+) placeholders without a position were given a default box/, '$1 个占位符使用了默认位置')
      .replace(/deck was (\d+)x(\d+)px .*/, '幻灯片已从 $1 × $2 缩放为 1280 × 720，请核对比例。')
      .replace('Converted a JSON array into a sheet.', '已将 JSON 数组转为表格。')
      .replace('The JSON was not a ZenOffice workspace, so it was placed in a code block.', '已将 JSON 放入代码块。')
      .replace(/An image linked to an external URL.*/, '已跳过外部图片链接');
  };

  function fileItems(files) {
    return Array.from(files, file => ({ file, path: relative(file.webkitRelativePath || file.name) }));
  }

  // Capture the dropped entries synchronously, while the drag data store is readable.
  function dropped(transfer) {
    const entries = Array.from(transfer.items || []).filter(i => i.kind === 'file').map(i => i.webkitGetAsEntry?.());
    if (!entries.every(Boolean) || !entries.some(entry => entry.isDirectory))
      return { folder: false, items: fileItems(transfer.files) };
    async function* walk(entry, path) {
      const name = path + entry.name;
      if (entry.isDirectory && entry.name.startsWith('.')) return;
      try {
        if (entry.isFile) {
          const file = await new Promise((resolve, reject) => entry.file(resolve, reject));
          yield { file, path: name };
        } else {
          const reader = entry.createReader();
          while (true) {
            const group = await new Promise((resolve, reject) => reader.readEntries(resolve, reject));
            if (!group.length) break;
            for (const child of group) yield* walk(child, name + '/');
          }
        }
      } catch { yield { path: name, error: '无法读取，请检查文件权限。' }; }
    }
    async function* all() { for (const entry of entries) yield* walk(entry, ''); }
    return { folder: true, items: all() };
  }

  async function inspect({ file, path, error }) {
    const row = { path, size: file?.size || 0, notes: [], selected: false };
    if (error) return { ...row, error };
    if (/(^|\/)(~\$|\.)/.test(path)) return { ...row, skip: '临时文件或隐藏文件' };
    if (/\.(doc|xls|ppt)$/i.test(path)) return { ...row, skip: '请先用原软件另存为 DOCX、XLSX 或 PPTX。' };
    if (!supported.test(path)) return { ...row, skip: '暂不支持这种文件格式。' };
    if (!file.size) return { ...row, error: '文件为空。' };
    try {
      const result = await Zen.parseFile(file, path);
      if (result.workspace) {
        const format = /\.json$/i.test(path) ? 'JSON' : 'HTML';
        return { ...row, skip: '工作区 ' + format + ' 需单独导入，避免整库替换。' };
      }
      const notes = Array.from(new Set((result.report?.notes || []).map(Zen.importNote)));
      const doc = result.doc;
      if (doc.type === 'pdf') {
        try { await Zen.PDF.parse(Zen.b64ToBytes(doc.data), ''); }
        catch (err) {
          if (!err.needsPassword) throw new Error('无法读取 PDF 结构，请确认原件能正常打开。');
          notes.push('已保留加密内容，打开时需输入密码。');
        }
      }
      if (!fingerprint(doc)) notes.push('此浏览器无法计算文件指纹，请手动检查重复项。');
      return { ...row, doc, notes };
    } catch (err) {
      const error = /\.(docx|xlsx|pptx)$/i.test(path)
        ? '无法解析 Office 文件，请检查格式、加密状态或文件完整性。' : err.message || '读取失败';
      return { ...row, error: error
        .replace(/not valid JSON:.*/, '无法解析 JSON 文件。')
        .replace('no readable content found in the HTML file', '未发现可读取的 HTML 内容。') };
    }
  }

  function plan(rows, docs, initialize = false) {
    const names = new Set(docs.map(d => key(d.name)));
    const seen = new Map(), suffix = new Map();
    for (const doc of docs) if (digestKey(doc)) seen.set(digestKey(doc), doc.name);
    for (const row of rows) {
      if (!row.doc) continue;
      const hash = digestKey(row.doc);
      const base = row.doc.name;
      row.duplicate = hash && seen.get(hash);
      if (initialize) row.selected = !row.duplicate;
      let name = base, n = suffix.get(key(base)) || 2;
      while (names.has(key(name))) name = base + ' (' + n++ + ')';
      row.target = name;
      if (row.selected) {
        names.add(key(name));
        suffix.set(key(base), n);
        if (hash && !row.duplicate) seen.set(hash, name);
      }
    }
  }

  function commit(rows) {
    const docs = Zen.state.ws.docs;
    const chosen = rows.filter(row => row.doc && row.selected);
    if (!chosen.length) return [];
    const expected = chosen.map(r => [r.target, r.duplicate]);
    plan(rows, docs);
    if (chosen.some((row, i) => row.target !== expected[i][0] || row.duplicate !== expected[i][1]))
      throw new Error('工作区已更改，请核对更新后的名称和重复项，再次确认。');
    const ids = new Set(docs.map(d => d.id));
    const additions = chosen.map(row => {
      let id = Zen.uid('d');
      while (ids.has(id)) id = Zen.uid('d');
      ids.add(id);
      return { ...row.doc, id, name: row.target };
    });
    Zen.history.flushPending();
    Zen.history.commit();
    Zen.state.ws.docs = additions.concat(docs);
    Zen.markDirty();
    Zen.history.commit();
    return additions;
  }

  Zen.migration = { fileItems, dropped, inspect, plan, commit };
})();
