/* Sheets depth: range parsing, charts from ranges, conditional formatting,
   sort/filter, autofill series, row/column ops, named ranges. */
(function () {
  const colNum = s => { let n = 0; for (const ch of s.toUpperCase()) n = n * 26 + (ch.charCodeAt(0) - 64); return n - 1; };

  /* "Sheet2!A1:D5" or "A1:D5" -> {tabIndex, r1, c1, r2, c2} */
  Zen.parseRange = function (doc, ref, defaultTab) {
    const m = /^(?:'([^']+)'|([A-Za-z0-9_ ]+))?!?\s*\$?([A-Za-z]{1,3})\$?(\d+)(?::\$?([A-Za-z]{1,3})\$?(\d+))?$/.exec(String(ref || '').trim());
    if (!m) throw new Error('Could not read the range “' + ref + '” — use something like A1:D5');
    const name = m[1] || m[2];
    let ti = defaultTab || 0;
    if (name) {
      const i = (doc.sheets || []).findIndex(t => (t.name || '').toLowerCase() === name.trim().toLowerCase());
      if (i < 0) throw new Error('No sheet named “' + name.trim() + '”');
      ti = i;
    }
    const r1 = +m[4] - 1, c1 = colNum(m[3]);
    const r2 = m[6] ? +m[6] - 1 : r1, c2 = m[5] ? colNum(m[5]) : c1;
    return { tabIndex: ti, r1: Math.min(r1, r2), c1: Math.min(c1, c2), r2: Math.max(r1, r2), c2: Math.max(c1, c2) };
  };

  /* Range -> chart element data. First row = series names, first column = labels. */
  Zen.chartFromRange = function (doc, ref) {
    const r = Zen.parseRange(doc, ref, 0);
    const values = Zen.evalSheetDoc(doc);
    const tab = doc.sheets[r.tabIndex];
    const raw = (row, col) => {
      const v = values.get(r.tabIndex + ':' + row + ',' + col);
      if (v == null || v === '') return '';
      if (v && typeof v === 'object' && v.err) return '';
      return v;
    };
    if (!tab) throw new Error('sheet not found');
    if (r.c2 - r.c1 < 1 || r.r2 - r.r1 < 1) throw new Error('Select at least a 2×2 range (labels + one data series)');
    const labels = [];
    for (let row = r.r1 + 1; row <= r.r2; row++) labels.push(String(raw(row, r.c1)));
    const palette = ['#4f46e5', '#22c55e', '#f59e0b', '#ef4444', '#06b6d4', '#a855f7'];
    const series = [];
    for (let col = r.c1 + 1, si = 0; col <= r.c2; col++, si++) {
      const data = [];
      for (let row = r.r1 + 1; row <= r.r2; row++) {
        const v = raw(row, col);
        data.push(typeof v === 'number' ? v : (parseFloat(v) || 0));
      }
      series.push({ name: String(raw(r.r1, col) || ('Series ' + (si + 1))), color: palette[si % palette.length], data });
    }
    return { labels, series, title: '' };
  };

  /* ---------- conditional formatting ----------
     tab.rules = [{ range:'A1:D20', when:'gt|lt|eq|between|contains|empty|notEmpty|top|bottom', v1, v2, bg, color, bold }]
     Evaluated at render time; never rewrites cell styles. */
  Zen.condFormat = function (doc, tabIndex, r, c, value) {
    const tab = doc.sheets[tabIndex];
    if (!tab || !Array.isArray(tab.rules)) return null;
    let out = null;
    for (const rule of tab.rules) {
      let box;
      try { box = Zen.parseRange(doc, rule.range, tabIndex); } catch (e) { continue; }
      if (box.tabIndex !== tabIndex || r < box.r1 || r > box.r2 || c < box.c1 || c > box.c2) continue;
      const num = typeof value === 'number' ? value : parseFloat(value);
      const str = value == null ? '' : String(value);
      let hit = false;
      switch (rule.when) {
        case 'gt': hit = isFinite(num) && num > Number(rule.v1); break;
        case 'lt': hit = isFinite(num) && num < Number(rule.v1); break;
        case 'eq': hit = str === String(rule.v1) || (isFinite(num) && num === Number(rule.v1)); break;
        case 'between': hit = isFinite(num) && num >= Number(rule.v1) && num <= Number(rule.v2); break;
        case 'contains': hit = str.toLowerCase().includes(String(rule.v1).toLowerCase()); break;
        case 'empty': hit = str === ''; break;
        case 'notEmpty': hit = str !== ''; break;
      }
      if (hit) out = Object.assign({}, out, { bg: rule.bg, color: rule.color, bold: rule.bold });
    }
    return out;
  };

  /* ---------- sort / filter ---------- */
  Zen.sortRange = function (doc, tabIndex, range, byCol, desc, hasHeader) {
    const r = Zen.parseRange(doc, range, tabIndex);
    const tab = doc.sheets[r.tabIndex];
    const startRow = r.r1 + (hasHeader ? 1 : 0);
    const rows = [];
    for (let row = startRow; row <= r.r2; row++) {
      const cells = [];
      for (let col = r.c1; col <= r.c2; col++) cells.push(tab.cells[row + ',' + col] || null);
      rows.push(cells);
    }
    const idx = byCol - r.c1;
    const keyOf = cells => {
      const cell = cells[idx];
      const v = cell ? cell.v : '';
      const n = parseFloat(v);
      return (isFinite(n) && String(v).trim() !== '' && !String(v).startsWith('=')) ? n : String(v ?? '').toLowerCase();
    };
    rows.sort((a, b) => {
      const ka = keyOf(a), kb = keyOf(b);
      if (typeof ka === 'number' && typeof kb === 'number') return desc ? kb - ka : ka - kb;
      return desc ? String(kb).localeCompare(String(ka)) : String(ka).localeCompare(String(kb));
    });
    rows.forEach((cells, i) => {
      const row = startRow + i;
      cells.forEach((cell, j) => {
        const key = row + ',' + (r.c1 + j);
        if (cell) tab.cells[key] = cell; else delete tab.cells[key];
      });
    });
    Zen.markDirty();
  };

  /* tab.hiddenRows = [n,...] — filtering hides rows rather than deleting anything. */
  Zen.applyFilter = function (doc, tabIndex, range, col, test) {
    const r = Zen.parseRange(doc, range, tabIndex);
    const tab = doc.sheets[r.tabIndex];
    const values = Zen.evalSheetDoc(doc);
    const hidden = [];
    for (let row = r.r1 + 1; row <= r.r2; row++) {
      const v = values.get(r.tabIndex + ':' + row + ',' + col);
      if (!test(v == null ? '' : v)) hidden.push(row);
    }
    tab.hiddenRows = hidden;
    Zen.markDirty();
  };

  /* ---------- autofill ---------- */
  /* Detect a series from the source values and extend it. Handles numeric steps,
     dates, weekday/month names, and "Item 1"-style trailing numbers; otherwise repeats. */
  Zen.fillSeries = function (vals, count) {
    const out = [];
    // whole-string numeric only: "2026-01-01" must not be read as the number 2026
    const NUMERIC = /^[-+]?(\d+\.?\d*|\.\d+)([eE][+-]?\d+)?$/;
    const nums = vals.map(v => parseFloat(v));
    const allNum = vals.length && vals.every(v => NUMERIC.test(String(v).trim())) && nums.every(n => isFinite(n));
    if (allNum) {
      const step = nums.length > 1 ? nums[nums.length - 1] - nums[nums.length - 2] : 1;
      let last = nums[nums.length - 1];
      for (let i = 0; i < count; i++) { last += step; out.push(String(Math.round(last * 1e9) / 1e9)); }
      return out;
    }
    const isoDate = /^\d{4}-\d{2}-\d{2}$/;
    if (vals.length && vals.every(v => isoDate.test(String(v).trim()))) {
      const ds = vals.map(v => new Date(String(v) + 'T00:00:00Z').getTime());
      const step = ds.length > 1 ? ds[ds.length - 1] - ds[ds.length - 2] : 86400000;
      let last = ds[ds.length - 1];
      for (let i = 0; i < count; i++) { last += step; out.push(new Date(last).toISOString().slice(0, 10)); }
      return out;
    }
    const LISTS = [
      ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'],
      ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'],
      ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'],
      ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'],
      ['Q1', 'Q2', 'Q3', 'Q4'],
    ];
    for (const list of LISTS) {
      const low = list.map(s => s.toLowerCase());
      const i = low.indexOf(String(vals[vals.length - 1]).trim().toLowerCase());
      if (i >= 0) {
        for (let k = 1; k <= count; k++) out.push(list[(i + k) % list.length]);
        return out;
      }
    }
    const m = /^(.*?)(\d+)$/.exec(String(vals[vals.length - 1] ?? ''));
    if (m) {
      let n = parseInt(m[2]);
      const prev = vals.length > 1 ? /^(.*?)(\d+)$/.exec(String(vals[vals.length - 2])) : null;
      const step = prev && prev[1] === m[1] ? n - parseInt(prev[2]) : 1;
      for (let i = 0; i < count; i++) { n += step; out.push(m[1] + n); }
      return out;
    }
    for (let i = 0; i < count; i++) out.push(vals[i % vals.length]);
    return out;
  };

  /* Shift a formula's relative references by (dr, dc). */
  Zen.shiftFormula = function (f, dr, dc) {
    return String(f).replace(/(\$?)([A-Za-z]{1,3})(\$?)(\d+)/g, (m0, ad, colS, ar, rowS) => {
      let c = colNum(colS), r = parseInt(rowS) - 1;
      if (!ad) c += dc;
      if (!ar) r += dr;
      if (c < 0 || r < 0) return '#REF!';
      return ad + Zen.colName(c) + ar + (r + 1);
    });
  };

  /* ---------- row / column structural ops ---------- */
  function remapCells(tab, fn) {
    const next = {};
    for (const key of Object.keys(tab.cells || {})) {
      const [r, c] = key.split(',').map(Number);
      const to = fn(r, c);
      if (to) next[to[0] + ',' + to[1]] = tab.cells[key];
    }
    tab.cells = next;
  }
  Zen.insertRows = function (tab, at, n) {
    remapCells(tab, (r, c) => [r >= at ? r + n : r, c]);
    tab.rows = (tab.rows || 100) + n;
    Zen.markDirty();
  };
  Zen.deleteRows = function (tab, at, n) {
    remapCells(tab, (r, c) => (r >= at && r < at + n) ? null : [r >= at + n ? r - n : r, c]);
    tab.rows = Math.max(10, (tab.rows || 100) - n);
    Zen.markDirty();
  };
  Zen.insertCols = function (tab, at, n) {
    remapCells(tab, (r, c) => [r, c >= at ? c + n : c]);
    tab.cols = (tab.cols || 26) + n;
    const w = {};
    for (const k of Object.keys(tab.colWidths || {})) { const c = +k; w[(c >= at ? c + n : c)] = tab.colWidths[k]; }
    tab.colWidths = w;
    Zen.markDirty();
  };
  Zen.deleteCols = function (tab, at, n) {
    remapCells(tab, (r, c) => (c >= at && c < at + n) ? null : [r, c >= at + n ? c - n : c]);
    tab.cols = Math.max(5, (tab.cols || 26) - n);
    const w = {};
    for (const k of Object.keys(tab.colWidths || {})) { const c = +k; if (c < at || c >= at + n) w[(c >= at + n ? c - n : c)] = tab.colWidths[k]; }
    tab.colWidths = w;
    Zen.markDirty();
  };

  /* ---------- commands ---------- */
  const isSheet = () => { const d = Zen.currentDoc(); return !!d && d.type === 'sheet'; };
  Zen.command({ id: 'sheet-chart', title: 'Create chart from selection', group: 'Sheet', when: isSheet,
    run: () => Zen.sheetsApi && Zen.sheetsApi.chartFromSelection() });
  Zen.command({ id: 'sheet-sort', title: 'Sort range', group: 'Sheet', when: isSheet,
    run: () => Zen.sheetsApi && Zen.sheetsApi.sortDialog() });
  Zen.command({ id: 'sheet-filter', title: 'Filter rows', group: 'Sheet', when: isSheet,
    run: () => Zen.sheetsApi && Zen.sheetsApi.filterDialog() });
  Zen.command({ id: 'sheet-cf', title: 'Conditional formatting', group: 'Sheet', when: isSheet,
    run: () => Zen.sheetsApi && Zen.sheetsApi.condFormatDialog() });
  Zen.command({ id: 'sheet-freeze', title: 'Freeze rows/columns', group: 'Sheet', when: isSheet,
    run: () => Zen.sheetsApi && Zen.sheetsApi.freezeDialog() });
  Zen.command({ id: 'sheet-insert-row', title: 'Insert row', group: 'Sheet', when: isSheet,
    run: () => Zen.sheetsApi && Zen.sheetsApi.insertRow() });
  Zen.command({ id: 'sheet-insert-col', title: 'Insert column', group: 'Sheet', when: isSheet,
    run: () => Zen.sheetsApi && Zen.sheetsApi.insertCol() });
  Zen.command({ id: 'sheet-delete-row', title: 'Delete row', group: 'Sheet', when: isSheet,
    run: () => Zen.sheetsApi && Zen.sheetsApi.deleteRow() });
  Zen.command({ id: 'sheet-delete-col', title: 'Delete column', group: 'Sheet', when: isSheet,
    run: () => Zen.sheetsApi && Zen.sheetsApi.deleteCol() });
})();
