/* Convert Notion's Markdown/HTML pages and tabular database snapshots. */
(function () {
  const N = Zen.notes, T = Zen.notion;
  const collection = 'table.collection-content, .collection-content table, table.collection, table.database';
  const labelOf = el => el?.textContent?.trim() || '';
  const htmlRef = el => el.getAttribute('href') || el.getAttribute('src') || '';
  const titleOf = text => text.replace(/^#+\s*/, '').replace(/\s+#+$/, '').trim();

  T.prepare = async (entry, file) => {
    const text = (await file.file.text()).replace(/^\uFEFF/, '').trim();
    if (text.includes('\0')) throw new Error('页面包含二进制内容或不支持的编码。');
    if (!/\.html?$/i.test(file.path)) {
      entry.text = text;
      const heading = /^#\s+(.+)$/m.exec(text);
      if (heading) entry.name = titleOf(heading[1]) || entry.name;
      return;
    }
    if (text.includes('id="zenoffice-data"')) throw new Error('工作区 HTML 请单独导入。');
    const html = document.createElement('template');
    html.innerHTML = text;
    const root = html.content;
    root.querySelectorAll('script,style,iframe,object,embed,svg,math,link,base,noscript,template').forEach(el => el.remove());
    const article = root.querySelector('article.page, article[id]');
    entry.id ||= T.guid(article?.id || '');
    const heading = root.querySelector('h1.page-title') || root.querySelector('h1');
    entry.name = labelOf(heading) || labelOf(root.querySelector('title')) || entry.name;
    heading?.remove();
    for (const checkbox of root.querySelectorAll('.checkbox-on, .checkbox-off')) {
      const todo = document.createElement('en-todo');
      todo.setAttribute('checked', String(checkbox.classList.contains('checkbox-on')));
      checkbox.replaceWith(todo);
    }
    const tables = root.querySelectorAll(collection);
    if (tables.length === 1) {
      // Some full-page databases have no corresponding CSV or page text.
      const clone = (article || root).cloneNode(true);
      clone.querySelectorAll(collection + ',title,header,footer').forEach(n => n.remove());
      if (!labelOf(clone) && !clone.querySelector('img,a[href],table.properties')) {
        entry.db = true;
        entry.table = tables[0];
        return;
      }
    }
    entry.html = html;
  };

  T.collections = entry => {
    const result = [];
    const tables = entry.html.content.querySelectorAll(collection);
    for (const table of tables) {
      const container = table.closest('figure,.collection') || table;
      const name = labelOf(container.querySelector('.collection-title,figcaption,caption')) ||
        table.getAttribute('aria-label') || entry.name + ' · 数据库 ' + (result.length + 1);
      const id = T.guid(table.id || container.id || '');
      const key = 'db-' + (id || entry.key + '-' + (result.length + 1));
      result.push({ key, id, name, db: true, parent: entry, path: entry.path, table, files: [] });
      const link = document.createElement('a');
      link.setAttribute('href', 'notion-page:' + key);
      link.textContent = name;
      if (container !== table) container.querySelector('.collection-title,figcaption')?.remove();
      table.replaceWith(link);
    }
    return result;
  };

  T.page = async (d, entry) => {
    if (entry.html) await N.html(d, entry.html.innerHTML);
    else {
      await N.markdown(d, entry.text);
      if (d.blocks[0]?.kind === 'h1' && titleOf(d.blocks[0].text) === d.name) d.blocks.shift();
    }
    // A title-only page can still be a parent of a complete subtree.
    if (!d.blocks.length) N.block(d, 'p', { text: '' });
  };

  function tableData(table) {
    const refs = new Map(), values = [];
    for (const row of table.rows) {
      if (!row.cells.length) continue;
      const cells = [];
      for (const td of row.cells) {
        const links = [...td.querySelectorAll('a[href],img[src],audio[src],video[src]')].map(htmlRef);
        const value = [...td.querySelectorAll('.selected-value')].map(labelOf).filter(Boolean).join(', ') ||
          labelOf(td) || td.querySelector('img')?.getAttribute('alt') ||
          (td.querySelector('en-todo') ? String(td.querySelector('en-todo').getAttribute('checked') === 'true') : '') ||
          links[0] || '';
        if (links.length) refs.set(values.length + ',' + cells.length, links);
        cells.push(value);
      }
      values.push(cells);
    }
    return { values, refs };
  }
  function cellRefs(value) {
    // File properties may be paths, Markdown links or "name (relative/path)".
    const refs = [];
    for (const part of value.split(/,\s+(?=[^\n]+?(?:[./]|\())|\r?\n/)) {
      const raw = part.trim();
      const pair = /^(?:\[.*?\]|\S.*?\s+)\((.+)\)$/.exec(raw);
      if (pair) refs.push(pair[1]);
      else if (/^(?:https?:\/\/|\.?\.?\/)|\.[a-z0-9]{1,10}(?:[?#].*)?$/i.test(raw)) refs.push(raw);
    }
    return refs;
  }
  const propertyFiles = /附件|文件|封面|照片|图片|资料|媒体|attach|files?|image|cover|media/i;
  const propertyTitle = /^(标题|名称|名字|任务名?|项目|页面|name|title|task|page)$/i;
  function childMap(children) {
    const unique = new Map();
    for (const child of children) {
      for (const text of [child.name, T.title(N.base(child.path))]) {
        const name = T.normalize(text.trim());
        if (unique.has(name) && unique.get(name) !== child) unique.set(name, null);
        else unique.set(name, child);
      }
    }
    return unique;
  }
  async function tab(d, entry, rows, refs, name, children, idx) {
    if (!rows.length || !rows[0].length) throw new Error('数据库中没有可读取的列。');
    const sheet = Zen.csv.rowsToSheet(rows, d.name).sheets[0];
    sheet.name = name;
    sheet.frozenRows = 1;
    let titleCol = rows[0].findIndex(v => propertyTitle.test(v.trim()));
    if (titleCol < 0) titleCol = 0;
    // CSV values are a snapshot. In particular, strings starting with '='
    // must never be evaluated as formulas, including on later XLSX export.
    for (let r = 0; r < rows.length; r++) {
      for (let c = 0; c < rows[r].length; c++) {
        const k = r + ',' + c, value = rows[r][c], cell = sheet.cells[k];
        if (r < 40) sheet.colWidths[c] = Math.max(sheet.colWidths[c] || (c === titleCol ? 188 : 112), Math.min(265, 46 + value.length * 13));
        if (!cell) continue;
        if (/^(?:=|[+-]?0\d|[+-]?\d{16}|[+-]?\d+e[+-]?\d+$)/i.test(value.trim())) cell.literal = true;
        if (!r) { cell.style = { bold: true }; continue; }
        const urls = refs.get(k) || cellRefs(value);
        const indexes = new Set();
        for (const ref of urls) {
          const target = idx.target(entry.path, ref);
          if (target) { cell.notionPage ||= target.key; continue; }
          if (T.isURL(ref)) {
            if (propertyFiles.test(rows[0][c])) d.warnings.add('第 ' + (r + 1) + ' 行有在线附件，仅保留链接');
            else if (T.notionURL.test(ref)) d.pageLink(ref);
            continue;
          }
          const index = await d.resolve(ref);
          if (index != null) indexes.add(index);
          else if (propertyFiles.test(rows[0][c]) || refs.has(k)) d.warnings.add('第 ' + (r + 1) + ' 行未找到附件或页面「' + T.leaf(ref) + '」');
        }
        if (indexes.size) {
          cell.notionFiles = [...indexes];
          if (propertyFiles.test(rows[0][c]) && !refs.has(k) && indexes.size === urls.length)
            cell.notionLabel = cell.notionFiles.map(i => d.note.attachments[i].name).join(', ');
        }
        if (c === titleCol && !cell.notionPage) {
          const title = T.normalize(value.trim());
          const child = children.get(title);
          if (child) cell.notionPage = child.key;
          else if (child === null) d.warnings.add('同名记录「' + value + '」对应多个页面，请从目录查看详情');
        }
      }
    }
    return sheet;
  }

  T.database = async (d, entry, children, idx) => {
    const records = childMap(children), info = d.note.notion;
    d.sheets = [];
    const views = entry.table ? [null] : entry.files;
    for (const file of views) {
      try {
        const { values, refs } = file ? { values: Zen.csv.parse((await file.file.text()).replace(/^\uFEFF/, ''), ',', true), refs: new Map() }
          : tableData(entry.table);
        const name = file && views.length > 1 && !/_all\.csv$/i.test(file.path) ? '导出视图' : '全部记录';
        const sheet = await tab(d, entry, values, refs, name, records, idx);
        if (!d.sheets.length) {
          info.rows = values.length - 1;
          info.columns = values[0].length;
        }
        d.sheets.push(sheet);
      } catch (error) {
        if (views.length === 1) throw error;
        d.warnings.add('未读入「' + T.leaf(file.path) + '」' + error.message);
      }
    }
    if (!d.sheets.length) throw new Error([...d.warnings].join(' · '));
    info.sources = entry.files.map(f => f.path);
  };
})();
