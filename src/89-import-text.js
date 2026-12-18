/* Importers for plain formats: csv/tsv -> sheet, md/txt -> doc, html -> doc, json -> workspace merge.
   Plus csv/md exporters (the cheap interop everyone actually uses). */
(function () {
  Zen.importers = Zen.importers || {};
  Zen.importExt = Zen.importExt || {};
  const dec = new TextDecoder();

  /* ---------- CSV ---------- */
  function parseDelimited(text, delim, strict = false) {
    const rows = [];
    let row = [], field = '', q = false;
    for (let i = 0; i < text.length; i++) {
      const c = text[i];
      if (q) {
        if (c === '"') {
          if (text[i + 1] === '"') { field += '"'; i++; }
          else q = false;
        } else field += c;
      } else if (c === '"') q = true;
      else if (c === delim) { row.push(field); field = ''; }
      else if (c === '\n') { row.push(field); rows.push(row); row = []; field = ''; }
      else if (c === '\r') { /* handled by \n */ }
      else field += c;
    }
    if (strict && q) throw new Error('CSV 的引号未闭合，请检查导出文件是否完整。');
    if (field !== '' || row.length) { row.push(field); rows.push(row); }
    return rows;
  }
  function sniffDelim(text) {
    const line = text.split('\n')[0] || '';
    const counts = { ',': 0, ';': 0, '\t': 0, '|': 0 };
    let q = false;
    for (const c of line) {
      if (c === '"') q = !q;
      else if (!q && counts[c] !== undefined) counts[c]++;
    }
    return Object.entries(counts).sort((a, b) => b[1] - a[1])[0][1] ? Object.entries(counts).sort((a, b) => b[1] - a[1])[0][0] : ',';
  }

  function rowsToSheet(rows, name) {
    const cells = {};
    let maxC = 0;
    rows.forEach((row, r) => {
      row.forEach((v, c) => {
        if (v === '') return;
        cells[r + ',' + c] = { v };
        if (c > maxC) maxC = c;
      });
    });
    // bold the header row when it looks like labels over data
    const looksHeader = rows.length > 1 && rows[0].every(v => v !== '' && !/^[-+]?[\d.,]+$/.test(v.trim()));
    if (looksHeader) rows[0].forEach((v, c) => { if (cells['0,' + c]) cells['0,' + c].style = { bold: true }; });
    return { id: Zen.uid('d'), type: 'sheet', name,
      sheets: [{ id: Zen.uid('t'), name: 'Sheet1', rows: Math.max(100, rows.length + 20), cols: Math.max(26, maxC + 5), colWidths: {}, cells }] };
  }

  Zen.csv = { parse: parseDelimited, rowsToSheet };
  Zen.importers.csv = async function (bytes, fileName) {
    const text = dec.decode(bytes);
    const rows = parseDelimited(text, sniffDelim(text));
    if (!rows.length) throw new Error('the CSV file is empty');
    return { doc: rowsToSheet(rows, fileName.replace(/\.[^.]+$/, '')), report: { ok: true, notes: [] } };
  };
  Zen.importers.tsv = async function (bytes, fileName) {
    const rows = parseDelimited(dec.decode(bytes), '\t');
    if (!rows.length) throw new Error('the TSV file is empty');
    return { doc: rowsToSheet(rows, fileName.replace(/\.[^.]+$/, '')), report: { ok: true, notes: [] } };
  };

  /* ---------- Markdown ---------- */
  function inlineRuns(s) {
    const runs = [];
    const re = /(\*\*\*|___)(.+?)\1|(\*\*|__)(.+?)\3|(\*|_)(.+?)\5|`([^`]+)`|~~(.+?)~~|\[([^\]]+)\]\(([^)]+)\)/g;
    let last = 0, m;
    while ((m = re.exec(s))) {
      if (m.index > last) runs.push({ text: s.slice(last, m.index) });
      if (m[2] != null) runs.push({ text: m[2], bold: true, italic: true });
      else if (m[4] != null) runs.push({ text: m[4], bold: true });
      else if (m[6] != null) runs.push({ text: m[6], italic: true });
      else if (m[7] != null) runs.push({ text: m[7], code: true });
      else if (m[8] != null) runs.push({ text: m[8], strike: true });
      else if (m[9] != null) runs.push({ text: m[9], link: m[10] });
      last = re.lastIndex;
    }
    if (last < s.length) runs.push({ text: s.slice(last) });
    const plain = runs.every(r => !r.bold && !r.italic && !r.code && !r.strike && !r.link);
    const text = runs.map(r => r.text).join('');
    return plain ? { text } : { text, runs };
  }

  Zen.mdToBlocks = function (md) {
    const blocks = [];
    const lines = md.replace(/\r/g, '').split('\n');
    let i = 0;
    const push = (kind, body, extra) => blocks.push(Object.assign({ id: Zen.uid('b'), kind }, body, extra || {}));
    while (i < lines.length) {
      const line = lines[i];
      if (/^```/.test(line)) {
        const lang = line.slice(3).trim();
        const buf = [];
        i++;
        while (i < lines.length && !/^```/.test(lines[i])) buf.push(lines[i++]);
        i++;
        push('code', { text: buf.join('\n') }, lang ? { lang } : {});
        continue;
      }
      if (/^\s*$/.test(line)) { i++; continue; }
      let m;
      if ((m = /^(#{1,6})\s+(.*)$/.exec(line))) {
        push('h' + Math.min(3, m[1].length), inlineRuns(m[2].trim()));
        i++; continue;
      }
      if (/^\s*(-{3,}|\*{3,}|_{3,})\s*$/.test(line)) { push('divider', {}); i++; continue; }
      if ((m = /^\s*[-*+]\s+\[( |x|X)\]\s+(.*)$/.exec(line))) {
        push('todo', inlineRuns(m[2]), { checked: m[1].toLowerCase() === 'x' });
        i++; continue;
      }
      if ((m = /^\s*[-*+]\s+(.*)$/.exec(line))) { push('bullet', inlineRuns(m[1])); i++; continue; }
      if ((m = /^\s*\d+[.)]\s+(.*)$/.exec(line))) { push('number', inlineRuns(m[1])); i++; continue; }
      if ((m = /^\s*>\s?(.*)$/.exec(line))) { push('quote', inlineRuns(m[1])); i++; continue; }
      if (/^\s*\|.*\|\s*$/.test(line) && /^\s*\|[\s:|-]+\|\s*$/.test(lines[i + 1] || '')) {
        const cells = l => l.trim().replace(/^\||\|$/g, '').split('|').map(s => s.trim());
        const rows = [cells(line)];
        i += 2;
        while (i < lines.length && /^\s*\|.*\|\s*$/.test(lines[i])) rows.push(cells(lines[i++]));
        push('table', { rows, header: true });
        continue;
      }
      if ((m = /^!\[([^\]]*)\]\(([^)]+)\)\s*$/.exec(line))) { push('image', { src: m[2], caption: m[1] }); i++; continue; }
      // paragraph: join soft-wrapped lines
      const buf = [line];
      i++;
      while (i < lines.length && !/^\s*$/.test(lines[i]) && !/^(#{1,6}\s|```|\s*[-*+]\s|\s*\d+[.)]\s|\s*>|\s*\|)/.test(lines[i])) buf.push(lines[i++]);
      push('p', inlineRuns(buf.join(' ')));
    }
    if (!blocks.length) blocks.push({ id: Zen.uid('b'), kind: 'p', text: '' });
    return blocks;
  };

  Zen.importers.md = async function (bytes, fileName) {
    const blocks = Zen.mdToBlocks(dec.decode(bytes));
    return { doc: { id: Zen.uid('d'), type: 'doc', name: fileName.replace(/\.[^.]+$/, ''), blocks }, report: { ok: true, notes: [] } };
  };
  Zen.importers.markdown = Zen.importers.md;

  Zen.importers.txt = async function (bytes, fileName) {
    const blocks = dec.decode(bytes).replace(/\r/g, '').split(/\n{2,}/).filter(p => p.trim())
      .map(p => ({ id: Zen.uid('b'), kind: 'p', text: p.replace(/\n/g, ' ').trim() }));
    if (!blocks.length) blocks.push({ id: Zen.uid('b'), kind: 'p', text: '' });
    return { doc: { id: Zen.uid('d'), type: 'doc', name: fileName.replace(/\.[^.]+$/, ''), blocks }, report: { ok: true, notes: [] } };
  };

  /* ---------- HTML ---------- */
  Zen.importers.html = async function (bytes, fileName) {
    const dom = new DOMParser().parseFromString(dec.decode(bytes), 'text/html');
    // Saved workspaces carry their own copy of the application. Read only their JSON
    // from the inert document and let parseFile validate it before offering a merge.
    const embedded = dom.querySelector('script#zenoffice-data[type="application/json"]');
    if (embedded) {
      let workspace;
      try { workspace = JSON.parse(embedded.textContent); }
      catch { throw new Error('无法解析内嵌的工作区数据，请检查 HTML 文件是否完整。'); }
      if (!Array.isArray(workspace?.docs)) throw new Error('工作区中缺少文档列表。');
      return { workspace };
    }
    const blocks = [];
    const notes = [];
    const runsOf = el => {
      const runs = [];
      const walk = (n, ctx) => {
        if (n.nodeType === 3) { if (n.nodeValue) runs.push(Object.assign({ text: n.nodeValue.replace(/\s+/g, ' ') }, ctx)); return; }
        if (n.nodeType !== 1) return;
        const c = Object.assign({}, ctx);
        const t = n.tagName;
        if (t === 'B' || t === 'STRONG') c.bold = true;
        if (t === 'I' || t === 'EM') c.italic = true;
        if (t === 'U') c.underline = true;
        if (t === 'S' || t === 'DEL' || t === 'STRIKE') c.strike = true;
        if (t === 'CODE') c.code = true;
        if (t === 'A' && n.getAttribute('href')) c.link = n.getAttribute('href');
        if (n.style && n.style.color) c.color = n.style.color;
        if (t === 'BR') { runs.push(Object.assign({ text: '\n' }, ctx)); return; }
        for (const ch of n.childNodes) walk(ch, c);
      };
      walk(el, {});
      const text = runs.map(r => r.text).join('');
      const plain = runs.every(r => !r.bold && !r.italic && !r.underline && !r.strike && !r.code && !r.link && !r.color);
      return plain ? { text } : { text, runs };
    };
    const visit = el => {
      for (const n of el.children) {
        const t = n.tagName;
        if (/^H[1-6]$/.test(t)) blocks.push(Object.assign({ id: Zen.uid('b'), kind: 'h' + Math.min(3, +t[1]) }, runsOf(n)));
        else if (t === 'P' || (['ARTICLE', 'SECTION', 'DIV', 'MAIN'].includes(t) &&
          n.textContent.trim() && !n.querySelector('article,section,div,main,h1,h2,h3,h4,h5,h6,p,ul,ol,blockquote,pre,hr,table,img,script,style,nav,footer'))) {
          blocks.push(Object.assign({ id: Zen.uid('b'), kind: 'p' }, runsOf(n)));
        }
        else if (t === 'UL' || t === 'OL') {
          for (const li of n.children) if (li.tagName === 'LI')
            blocks.push(Object.assign({ id: Zen.uid('b'), kind: t === 'UL' ? 'bullet' : 'number' }, runsOf(li)));
        } else if (t === 'BLOCKQUOTE') blocks.push(Object.assign({ id: Zen.uid('b'), kind: 'quote' }, runsOf(n)));
        else if (t === 'PRE') blocks.push({ id: Zen.uid('b'), kind: 'code', text: n.textContent });
        else if (t === 'HR') blocks.push({ id: Zen.uid('b'), kind: 'divider' });
        else if (t === 'TABLE') {
          const rows = [];
          for (const tr of n.querySelectorAll('tr')) rows.push([...tr.children].map(td => td.textContent.trim()));
          if (rows.length) blocks.push({ id: Zen.uid('b'), kind: 'table', rows, header: !!n.querySelector('th') });
        } else if (t === 'IMG') {
          const src = n.getAttribute('src') || '';
          if (src.startsWith('data:')) blocks.push({ id: Zen.uid('b'), kind: 'image', src, caption: n.getAttribute('alt') || '' });
          else notes.push('An image linked to an external URL was skipped (only embedded images can be imported).');
        } else if (['SCRIPT', 'STYLE', 'HEAD', 'NAV', 'FOOTER'].includes(t)) continue;
        else visit(n);
      }
    };
    visit(dom.body || dom.documentElement);
    if (!blocks.length) throw new Error('no readable content found in the HTML file');
    return { doc: { id: Zen.uid('d'), type: 'doc', name: (dom.title || fileName.replace(/\.[^.]+$/, '')).trim(), blocks }, report: { ok: true, notes } };
  };
  Zen.importers.htm = Zen.importers.html;

  /* ---------- ZenOffice JSON (merge documents from another workspace) ---------- */
  Zen.importers.json = async function (bytes, fileName) {
    let data;
    try { data = JSON.parse(dec.decode(bytes)); } catch (e) { throw new Error('not valid JSON: ' + e.message); }
    if (data && Array.isArray(data.docs)) return { workspace: data };
    if (data && data.type && (data.slides || data.blocks || data.sheets || data.type === "pdf")) return { doc: data, report: { ok: true, notes: [] } };
    // arbitrary JSON: show it as a sheet if it's an array of flat objects, else a code block
    if (Array.isArray(data) && data.length && typeof data[0] === 'object' && !Array.isArray(data[0])) {
      const cols = [...new Set(data.flatMap(o => Object.keys(o)))];
      const rows = [cols].concat(data.map(o => cols.map(c => o[c] == null ? '' : (typeof o[c] === 'object' ? JSON.stringify(o[c]) : String(o[c])))));
      return { doc: rowsToSheet(rows, fileName.replace(/\.[^.]+$/, '')), report: { ok: true, notes: ['Converted a JSON array into a sheet.'] } };
    }
    return {
      doc: { id: Zen.uid('d'), type: 'doc', name: fileName.replace(/\.[^.]+$/, ''),
        blocks: [{ id: Zen.uid('b'), kind: 'code', text: JSON.stringify(data, null, 2), lang: 'json' }] },
      report: { ok: true, notes: ['The JSON was not a ZenOffice workspace, so it was placed in a code block.'] },
    };
  };

  /* ---------- lightweight exporters ---------- */
  Zen.exporters.csv = async function (doc) {
    const tab = (doc.sheets || [])[0];
    if (!tab) throw new Error('nothing to export');
    const values = Zen.evalSheetDoc(doc);
    let maxR = -1, maxC = -1;
    for (const k of Object.keys(tab.cells || {})) {
      const [r, c] = k.split(',').map(Number);
      if (r > maxR) maxR = r;
      if (c > maxC) maxC = c;
    }
    const esc = s => /[",\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s;
    const lines = [];
    for (let r = 0; r <= maxR; r++) {
      const row = [];
      for (let c = 0; c <= maxC; c++) {
        const cell = (tab.cells || {})[r + ',' + c];
        row.push(esc(cell ? Zen.formatCellValue(values.get('0:' + r + ',' + c), cell.style) : ''));
      }
      lines.push(row.join(','));
    }
    return { name: doc.name + '.csv', blob: new Blob([lines.join('\n')], { type: 'text/csv' }) };
  };

  Zen.blocksToMd = function (blocks) {
    const out = [];
    let n = 0;
    const inline = b => {
      if (!b.runs) return b.text || '';
      return b.runs.map(r => {
        let t = r.text;
        if (r.code) t = '`' + t + '`';
        if (r.bold && r.italic) t = '***' + t + '***';
        else if (r.bold) t = '**' + t + '**';
        else if (r.italic) t = '*' + t + '*';
        if (r.strike) t = '~~' + t + '~~';
        if (r.link) t = '[' + t + '](' + r.link + ')';
        return t;
      }).join('');
    };
    for (const b of blocks || []) {
      if (b.kind !== 'number') n = 0;
      switch (b.kind) {
        case 'h1': out.push('# ' + inline(b)); break;
        case 'h2': out.push('## ' + inline(b)); break;
        case 'h3': out.push('### ' + inline(b)); break;
        case 'bullet': out.push('- ' + inline(b)); break;
        case 'number': out.push((++n) + '. ' + inline(b)); break;
        case 'todo': out.push('- [' + (b.checked ? 'x' : ' ') + '] ' + inline(b)); break;
        case 'quote': out.push('> ' + inline(b)); break;
        case 'code': out.push('```' + (b.lang || '') + '\n' + (b.text || '') + '\n```'); break;
        case 'divider': out.push('---'); break;
        case 'image': out.push('![' + (b.caption || '') + '](' + (b.src || '').slice(0, 64) + (b.src && b.src.length > 64 ? '…' : '') + ')'); break;
        case 'table': {
          const rows = b.rows || [];
          if (!rows.length) break;
          out.push('| ' + rows[0].join(' | ') + ' |');
          out.push('|' + rows[0].map(() => ' --- ').join('|') + '|');
          for (const r of rows.slice(1)) out.push('| ' + r.join(' | ') + ' |');
          break;
        }
        default: out.push(inline(b));
      }
      out.push('');
    }
    return out.join('\n');
  };

  Zen.exporters.md = async function (doc) {
    let md;
    if (doc.type === 'doc') {
      const blocks = doc.note ? doc.blocks.map(b => b.kind === 'image' && Number.isInteger(b.attachment)
        ? { ...b, src: doc.note.attachments[b.attachment]?.name } : b) : doc.blocks;
      md = Zen.blocksToMd(blocks);
    }
    else if (doc.type === 'slides') {
      md = (doc.slides || []).map((s, i) => {
        const texts = (s.elements || []).filter(e => e.kind === 'text').map(e => e.text);
        return '## Slide ' + (i + 1) + '\n\n' + texts.join('\n\n') + (s.notes ? '\n\n> Notes: ' + s.notes : '');
      }).join('\n\n---\n\n');
    } else throw new Error('Markdown export supports docs and slides');
    return { name: doc.name + '.md', blob: new Blob([md], { type: 'text/markdown' }) };
  };

  Zen.exportTargets.slides = ['pptx', 'pdf', 'md'];
  Zen.exportTargets.doc = ['docx', 'pdf', 'md'];
  Zen.exportTargets.sheet = ['xlsx', 'pdf', 'csv'];
  Zen.exportLabel.csv = 'CSV (.csv)';
  Zen.exportLabel.md = 'Markdown (.md)';
})();
