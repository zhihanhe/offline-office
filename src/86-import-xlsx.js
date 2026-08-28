/* Import .xlsx -> sheet document (counterpart to 83-export-xlsx.js). */
(function () {
  /* Office default theme + legacy indexed palette. */
  const THEME = ['#ffffff', '#000000', '#e7e6e6', '#44546a', '#4472c4', '#ed7d31',
    '#a5a5a5', '#ffc000', '#5b9bd5', '#70ad47', '#0563c1', '#954f72'];
  const INDEXED = ('000000 ffffff ff0000 00ff00 0000ff ffff00 ff00ff 00ffff 000000 ffffff ' +
    'ff0000 00ff00 0000ff ffff00 ff00ff 00ffff 800000 008000 000080 808000 ' +
    '800080 008080 c0c0c0 808080 9999ff 993366 ffffcc ccffff 660066 ff8080 ' +
    '0066cc ccccff 000080 ff00ff ffff00 00ffff 800080 800000 008080 0000ff ' +
    '00ccff ccffff ccffcc ffff99 99ccff ff99cc cc99ff ffcc99 3366ff 33cccc ' +
    '99cc00 ffcc00 ff9900 ff6600 666699 969696 003366 339966 003300 333300 ' +
    '993300 993366 333399 333333').split(' ');

  const nameToCol = s => { let n = 0; for (const ch of s.toUpperCase()) n = n * 26 + (ch.charCodeAt(0) - 64); return n - 1; };

  function colorOf(el) {
    if (!el) return null;
    const rgb = Zen.xAttr(el, 'rgb');
    if (rgb) return '#' + rgb.slice(-6).toLowerCase();
    const theme = Zen.xAttr(el, 'theme');
    if (theme != null) return THEME[+theme] || null;
    const idx = Zen.xAttr(el, 'indexed');
    if (idx != null) return INDEXED[+idx] ? '#' + INDEXED[+idx] : null;
    return null;
  }

  /* numFmt id/code -> auto|number|percent|currency|date */
  function fmtClass(id, code) {
    if (code == null) {
      if (id === 9 || id === 10) return 'percent';
      if ((id >= 5 && id <= 8) || id === 42 || id === 44) return 'currency';
      if ((id >= 14 && id <= 22) || (id >= 27 && id <= 36) || (id >= 45 && id <= 47) || (id >= 50 && id <= 58)) return 'date';
      if ((id >= 2 && id <= 4) || (id >= 37 && id <= 41) || id === 43 || id === 48) return 'number';
      return 'auto';
    }
    if (code.includes('%')) return 'percent';
    const noLoc = code.replace(/\[\$-[^\]]*\]/g, ''); // [$-409] is a locale prefix, not currency
    if (/[$€£¥]/.test(noLoc)) return 'currency';
    const bare = noLoc.replace(/"[^"]*"/g, '').replace(/\\./g, '').replace(/\[[^\]]*\]/g, '');
    if (/[dmyhs]/i.test(bare)) return 'date';
    if (/[0#]/.test(bare) && /[.,]/.test(bare)) return 'number';
    return 'auto';
  }

  /* cellXfs -> [{style: {...}|null, date: bool}] */
  function parseStyles(doc) {
    if (!doc) return [];
    const fonts = Zen.xKids(Zen.xFirst(doc, 'fonts'), 'font').map(f => {
      const flag = n => { const e = Zen.xFirst(f, n); return !!e && !['0', 'false'].includes(Zen.xAttr(e, 'val')); };
      return { bold: flag('b'), italic: flag('i'), color: colorOf(Zen.xFirst(f, 'color')) };
    });
    const fills = Zen.xKids(Zen.xFirst(doc, 'fills'), 'fill').map(f => {
      const p = Zen.xFirst(f, 'patternFill');
      const pt = p && Zen.xAttr(p, 'patternType');
      if (!pt || pt === 'none') return null;
      return colorOf(Zen.xFirst(p, 'fgColor')) || colorOf(Zen.xFirst(p, 'bgColor'));
    });
    const numFmts = {};
    for (const nf of Zen.xTag(doc, 'numFmt')) numFmts[Zen.xAttr(nf, 'numFmtId')] = Zen.xAttr(nf, 'formatCode');
    return Zen.xKids(Zen.xFirst(doc, 'cellXfs'), 'xf').map(xf => {
      const fo = fonts[+(Zen.xAttr(xf, 'fontId') || 0)] || {};
      const nid = +(Zen.xAttr(xf, 'numFmtId') || 0);
      const fmt = fmtClass(nid, numFmts[nid] != null ? numFmts[nid] : null);
      const st = {};
      if (fo.bold) st.bold = true;
      if (fo.italic) st.italic = true;
      if (fo.color && fo.color !== '#000000') st.color = fo.color;
      const bg = fills[+(Zen.xAttr(xf, 'fillId') || 0)];
      if (bg && bg !== '#ffffff') st.bg = bg;
      const al = Zen.xFirst(xf, 'alignment');
      const hz = al && Zen.xAttr(al, 'horizontal');
      if (hz === 'center' || hz === 'right') st.align = hz;
      if (fmt !== 'auto') st.format = fmt;
      return { style: Object.keys(st).length ? st : null, date: fmt === 'date' };
    });
  }

  /* <si>/<is> content: plain <t> plus rich-text runs (skips phonetic rPh). */
  function richText(el) {
    let s = '';
    for (const k of el.children) {
      if (k.localName === 't') s += k.textContent;
      else if (k.localName === 'r') { const t = Zen.xFirst(k, 't'); if (t) s += t.textContent; }
    }
    return s;
  }

  function serialToISO(n, date1904) {
    const base = date1904 ? Date.UTC(1904, 0, 1) : Date.UTC(1899, 11, 30);
    return new Date(base + Math.floor(n) * 86400000).toISOString().slice(0, 10);
  }

  /* Translate a shared-formula master by (dr,dc); null when a ref falls off the grid. */
  function shiftFormula(src, dr, dc) {
    let out = '', i = 0;
    while (i < src.length) {
      const ch = src[i];
      if (ch === '"') { // string literal ("" escapes a quote)
        let j = i + 1;
        while (j < src.length) {
          if (src[j] === '"') { if (src[j + 1] === '"') j += 2; else { j++; break; } }
          else j++;
        }
        out += src.slice(i, j); i = j; continue;
      }
      if (ch === "'") { // quoted sheet name
        let j = i + 1;
        while (j < src.length && src[j] !== "'") j++;
        out += src.slice(i, j + 1); i = j + 1; continue;
      }
      const m = /^(\$?)([A-Za-z]{1,3})(\$?)(\d{1,7})/.exec(src.slice(i, i + 14));
      if (m && !/[A-Za-z0-9_.$]/.test(src[i - 1] || '') && !/[A-Za-z0-9_(]/.test(src[i + m[0].length] || '')) {
        let col = nameToCol(m[2]);
        let row = parseInt(m[4], 10) - 1;
        if (!m[1]) col += dc;
        if (!m[3]) row += dr;
        if (col < 0 || row < 0 || col > 16383 || row > 1048575) return null;
        out += (m[1] || '') + Zen.colName(col) + (m[3] || '') + (row + 1);
        i += m[0].length; continue;
      }
      out += ch; i++;
    }
    return out;
  }

  function parseSheet(wsDoc, name, xfs, sst, date1904) {
    const cells = {};
    const colWidths = {};
    let maxR = -1, maxC = -1;
    const root = wsDoc.documentElement;

    for (const col of Zen.xTag(root, 'col')) {
      const w = parseFloat(Zen.xAttr(col, 'width'));
      if (!isFinite(w) || !['1', 'true'].includes(Zen.xAttr(col, 'customWidth'))) continue;
      const min = (parseInt(Zen.xAttr(col, 'min'), 10) || 1) - 1;
      let max = (parseInt(Zen.xAttr(col, 'max'), 10) || min + 1) - 1;
      if (max - min > 512) max = min + 512; // guard against whole-grid spans
      for (let c = min; c <= max; c++) colWidths[c] = Math.round(w * 7);
    }

    const shared = new Map(); // si -> {f, r, c} master formula
    let rIdx = -1;
    for (const rowEl of Zen.xKids(Zen.xFirst(root, 'sheetData'), 'row')) {
      rIdx = (parseInt(Zen.xAttr(rowEl, 'r'), 10) || rIdx + 2) - 1;
      let cIdx = -1;
      for (const cEl of Zen.xKids(rowEl, 'c')) {
        const ref = Zen.xAttr(cEl, 'r');
        const rm = ref && /^([A-Za-z]+)(\d+)$/.exec(ref);
        const r = rm ? parseInt(rm[2], 10) - 1 : rIdx;
        const c = rm ? nameToCol(rm[1]) : cIdx + 1;
        cIdx = c;
        const t = Zen.xAttr(cEl, 't') || 'n';
        const xf = xfs[+(Zen.xAttr(cEl, 's') || 0)] || { style: null, date: false };
        let style = xf.style;
        const vEl = Zen.xFirst(cEl, 'v');
        const vTxt = vEl ? vEl.textContent : '';

        // cached / literal value
        let raw = '';
        if (t === 's') {
          const i = parseInt(vTxt, 10);
          if (!(i >= 0 && i < sst.length)) throw new Error('bad shared-string index in ' + name + '!' + (ref || 'R' + (r + 1)));
          raw = sst[i];
        } else if (t === 'inlineStr') raw = richText(Zen.xFirst(cEl, 'is') || cEl);
        else if (t === 'str' || t === 'e') raw = vTxt;
        else if (t === 'b') raw = (vTxt === '1' || vTxt === 'true') ? 'TRUE' : 'FALSE';
        else if (t === 'd') { raw = vTxt.slice(0, 10); style = Object.assign({}, style, { format: 'date' }); }
        else if (vTxt !== '') raw = xf.date && isFinite(parseFloat(vTxt)) ? serialToISO(parseFloat(vTxt), date1904) : vTxt;

        // a readable formula wins over the cached value
        const fEl = Zen.xFirst(cEl, 'f');
        if (fEl) {
          const ft = Zen.xAttr(fEl, 't');
          let src = fEl.textContent;
          if (ft === 'shared') {
            const si = Zen.xAttr(fEl, 'si');
            if (src) shared.set(si, { f: src, r, c });
            else {
              const ms = shared.get(si);
              src = ms ? shiftFormula(ms.f, r - ms.r, c - ms.c) : null; // else keep cached value
            }
          } else if (ft === 'dataTable') src = null;
          if (src) raw = '=' + src;
        }

        if (raw === '' && !style) continue;
        cells[r + ',' + c] = style ? { v: raw, style: Object.assign({}, style) } : { v: raw };
        if (r > maxR) maxR = r;
        if (c > maxC) maxC = c;
      }
    }
    for (const c of Object.keys(colWidths)) if (+c > maxC) maxC = +c;
    return { id: Zen.uid('t'), name, rows: Math.max(100, maxR + 1), cols: Math.max(26, maxC + 1), colWidths, cells };
  }

  Zen.importers = Zen.importers || {};
  Zen.importExt = Zen.importExt || {};
  Zen.importExt.xlsx = 'xlsx';

  Zen.importers.xlsx = async function (bytes, fileName) {
    let files;
    try { files = await Zen.unzip(bytes); }
    catch (e) { throw new Error('"' + (fileName || 'file') + '" is not a readable .xlsx: ' + e.message); }
    const wb = Zen.zipXml(files, 'xl/workbook.xml');
    if (!wb) throw new Error('not a valid .xlsx workbook (missing xl/workbook.xml)');
    const rels = Zen.relTargets(files, 'xl/_rels/workbook.xml.rels');
    const wbPr = Zen.xFirst(wb, 'workbookPr');
    const date1904 = !!wbPr && ['1', 'true'].includes(Zen.xAttr(wbPr, 'date1904'));

    let sstPath = 'xl/sharedStrings.xml', styPath = 'xl/styles.xml';
    for (const rel of rels.values()) {
      if (rel.type.endsWith('/sharedStrings')) sstPath = Zen.resolvePart('xl/workbook.xml', rel.target);
      else if (rel.type.endsWith('/styles')) styPath = Zen.resolvePart('xl/workbook.xml', rel.target);
    }
    const sst = [];
    const sstDoc = Zen.zipXml(files, sstPath);
    if (sstDoc) for (const si of Zen.xKids(sstDoc.documentElement, 'si')) sst.push(richText(si));
    const xfs = parseStyles(Zen.zipXml(files, styPath));

    const tabs = [];
    for (const sheetEl of Zen.xKids(Zen.xFirst(wb, 'sheets'), 'sheet')) {
      const name = Zen.xAttr(sheetEl, 'name') || 'Sheet' + (tabs.length + 1);
      const rel = rels.get(Zen.xAttr(sheetEl, 'id'));
      if (!rel) throw new Error('worksheet "' + name + '" has no relationship entry');
      if (!rel.type.endsWith('/worksheet')) continue; // chartsheet etc. — counted below
      const part = Zen.resolvePart('xl/workbook.xml', rel.target);
      const wsDoc = Zen.zipXml(files, part);
      if (!wsDoc) throw new Error('worksheet part "' + part + '" is missing from the archive');
      tabs.push(parseSheet(wsDoc, name, xfs, sst, date1904));
    }
    if (!tabs.length) throw new Error('workbook contains no importable worksheets');

    let charts = 0, images = 0, pivots = 0;
    for (const part of files.keys()) {
      if (/^xl\/charts\/chart\d+\.xml$/.test(part)) charts++;
      else if (/^xl\/media\//.test(part)) images++;
      else if (/^xl\/pivotTables\/pivotTable\d+\.xml$/.test(part)) pivots++;
    }
    const notes = [];
    const skipped = (n, one, many) => n === 1 ? '1 ' + one + ' was not imported' : n + ' ' + many + ' were not imported';
    if (charts) notes.push(skipped(charts, 'chart', 'charts'));
    if (images) notes.push(skipped(images, 'image', 'images'));
    if (pivots) notes.push(skipped(pivots, 'pivot table', 'pivot tables'));

    const doc = {
      id: Zen.uid('d'), type: 'sheet',
      name: String(fileName || '').replace(/\.[^./\\]+$/, '') || 'Imported sheet',
      sheets: tabs,
    };
    return { doc, report: { ok: true, notes } };
  };
})();
