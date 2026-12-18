/* Sheets: formula engine + grid editor. */
(function () {
  /* ---------- refs ---------- */
  const colName = i => { let s = ''; i++; while (i > 0) { const m = (i - 1) % 26; s = String.fromCharCode(65 + m) + s; i = (i - 1 - m) / 26; } return s; };
  const nameToCol = s => { let n = 0; for (const ch of s.toUpperCase()) n = n * 26 + (ch.charCodeAt(0) - 64); return n - 1; };
  Zen.colName = colName;

  const ERR = e => ({ err: e });
  const isErr = v => v && typeof v === 'object' && v.err;
  const isRange = v => v && typeof v === 'object' && v.cells;

  /* ---------- tokenizer ---------- */
  function tokenize(src) {
    const toks = [];
    let i = 0;
    const push = (t, v) => toks.push({ t, v });
    while (i < src.length) {
      const c = src[i];
      if (c === ' ' || c === '\t') { i++; continue; }
      if (c >= '0' && c <= '9' || (c === '.' && src[i + 1] >= '0' && src[i + 1] <= '9')) {
        let j = i;
        while (j < src.length && /[0-9.eE]/.test(src[j]) && !(/[eE]/.test(src[j]) && !/[0-9.+\-]/.test(src[j + 1] || ''))) j++;
        // simple: consume digits, dot, exponent
        const m = src.slice(i).match(/^\d*\.?\d+(?:[eE][+-]?\d+)?/);
        push('num', parseFloat(m[0])); i += m[0].length; continue;
      }
      if (c === '"') {
        let j = i + 1, s = '';
        while (j < src.length) {
          if (src[j] === '"' && src[j + 1] === '"') { s += '"'; j += 2; }
          else if (src[j] === '"') { j++; break; }
          else s += src[j++];
        }
        push('str', s); i = j; continue;
      }
      if (c === "'") { // quoted sheet name 'My Sheet'!A1
        let j = i + 1, s = '';
        while (j < src.length && src[j] !== "'") s += src[j++];
        j++; // closing quote
        if (src[j] === '!') { push('sheet', s); i = j + 1; continue; }
        return null;
      }
      const two = src.slice(i, i + 2);
      if (two === '<=' || two === '>=' || two === '<>') { push('op', two); i += 2; continue; }
      if ('+-*/^&%(),=<>:'.includes(c)) { push(c === '(' || c === ')' || c === ',' || c === ':' ? c : 'op', c); i++; continue; }
      if (/[A-Za-z_$]/.test(c)) {
        let j = i;
        while (j < src.length && /[A-Za-z0-9_.$]/.test(src[j])) j++;
        const word = src.slice(i, j);
        if (src[j] === '!') { push('sheet', word); i = j + 1; continue; }
        push('id', word); i = j; continue;
      }
      return null; // unknown char
    }
    return toks;
  }

  /* ---------- parser ---------- */
  function parseFormula(src) {
    const toks = tokenize(src);
    if (!toks) return null;
    let p = 0;
    const peek = () => toks[p];
    const next = () => toks[p++];
    const expect = t => { const k = next(); if (!k || k.t !== t) throw 0; return k; };

    function parseCellId(word) {
      const m = /^(\$?)([A-Za-z]{1,3})(\$?)(\d+)$/.exec(word);
      if (!m) return null;
      return { r: parseInt(m[4]) - 1, c: nameToCol(m[2]) };
    }
    function primary() {
      const k = next();
      if (!k) throw 0;
      if (k.t === 'num') return { t: 'num', v: k.v };
      if (k.t === 'str') return { t: 'str', v: k.v };
      if (k.t === '(') { const e = expr(); expect(')'); return e; }
      if (k.t === 'op' && (k.v === '-' || k.v === '+')) return { t: 'un', op: k.v, a: primary() };
      if (k.t === 'sheet') {
        const idTok = expect('id');
        return refOrRange(k.v, idTok.v);
      }
      if (k.t === 'id') {
        const up = k.v.toUpperCase();
        if (up === 'TRUE') return { t: 'bool', v: true };
        if (up === 'FALSE') return { t: 'bool', v: false };
        if (peek() && peek().t === '(') { // function
          next();
          const args = [];
          if (peek() && peek().t !== ')') {
            args.push(expr());
            while (peek() && peek().t === ',') { next(); args.push(expr()); }
          }
          expect(')');
          return { t: 'call', name: up, args };
        }
        return refOrRange(null, k.v);
      }
      throw 0;
    }
    function refOrRange(sheet, word) {
      const a = parseCellId(word);
      if (!a) return { t: 'name', v: word };
      if (peek() && peek().t === ':') {
        next();
        let sheet2 = sheet;
        let k2 = next();
        if (k2 && k2.t === 'sheet') { sheet2 = k2.v; k2 = next(); }
        if (!k2 || k2.t !== 'id') throw 0;
        const b = parseCellId(k2.v);
        if (!b) throw 0;
        return { t: 'range', sheet, r1: Math.min(a.r, b.r), c1: Math.min(a.c, b.c), r2: Math.max(a.r, b.r), c2: Math.max(a.c, b.c) };
      }
      return { t: 'ref', sheet, r: a.r, c: a.c };
    }
    function pct() {
      let e = primary();
      while (peek() && peek().t === 'op' && peek().v === '%') { next(); e = { t: 'pct', a: e }; }
      return e;
    }
    function power() {
      const a = pct();
      if (peek() && peek().t === 'op' && peek().v === '^') { next(); return { t: 'bin', op: '^', a, b: power() }; }
      return a;
    }
    function mul() {
      let a = power();
      while (peek() && peek().t === 'op' && (peek().v === '*' || peek().v === '/')) { const op = next().v; a = { t: 'bin', op, a, b: power() }; }
      return a;
    }
    function add() {
      let a = mul();
      while (peek() && peek().t === 'op' && (peek().v === '+' || peek().v === '-')) { const op = next().v; a = { t: 'bin', op, a, b: mul() }; }
      return a;
    }
    function concat() {
      let a = add();
      while (peek() && peek().t === 'op' && peek().v === '&') { next(); a = { t: 'bin', op: '&', a, b: add() }; }
      return a;
    }
    function expr() {
      let a = concat();
      while (peek() && peek().t === 'op' && ['=', '<>', '<', '>', '<=', '>='].includes(peek().v)) { const op = next().v; a = { t: 'bin', op, a, b: concat() }; }
      return a;
    }
    try {
      const ast = expr();
      if (p !== toks.length) return null;
      return ast;
    } catch (e) { return null; }
  }

  /* ---------- evaluation ---------- */
  function toNum(v) {
    if (isErr(v)) return v;
    if (typeof v === 'number') return v;
    if (typeof v === 'boolean') return v ? 1 : 0;
    if (v == null || v === '') return 0;
    const n = parseFloat(v);
    if (isFinite(n) && String(v).trim() !== '' && /^[-+]?(\d+\.?\d*|\.\d+)([eE][+-]?\d+)?%?$/.test(String(v).trim()))
      return String(v).trim().endsWith('%') ? n / 100 : n;
    return ERR('#VALUE!');
  }
  function toStr(v) {
    if (isErr(v)) return v;
    if (v == null) return '';
    if (typeof v === 'boolean') return v ? 'TRUE' : 'FALSE';
    return String(v);
  }
  function flat(v) {
    if (isRange(v)) return v.cells.flat();
    return [v];
  }
  function nums(args) { // flatten args to numbers, skipping empty/text in ranges (Excel-ish)
    const out = [];
    for (const a of args) {
      if (isRange(a)) {
        for (const v of a.cells.flat()) {
          if (isErr(v)) return v;
          if (typeof v === 'number') out.push(v);
        }
      } else {
        if (isErr(a)) return a;
        const n = toNum(a);
        if (isErr(n)) return n;
        out.push(n);
      }
    }
    return out;
  }
  function matchCriteria(v, crit) {
    const c = String(crit);
    const m = /^(<=|>=|<>|=|<|>)(.*)$/.exec(c);
    if (m) {
      const rhsRaw = m[2];
      const rhsNum = parseFloat(rhsRaw);
      const both = isFinite(rhsNum) && typeof v === 'number';
      const cmp = both ? v - rhsNum : String(v ?? '').toLowerCase().localeCompare(String(rhsRaw).toLowerCase());
      switch (m[1]) {
        case '=': return both ? cmp === 0 : String(v ?? '').toLowerCase() === rhsRaw.toLowerCase();
        case '<>': return both ? cmp !== 0 : String(v ?? '').toLowerCase() !== rhsRaw.toLowerCase();
        case '<': return cmp < 0; case '>': return cmp > 0;
        case '<=': return cmp <= 0; case '>=': return cmp >= 0;
      }
    }
    const n = parseFloat(c);
    if (isFinite(n) && typeof v === 'number') return v === n;
    return String(v ?? '').toLowerCase() === c.toLowerCase();
  }

  const FUNCS = {
    SUM: a => { const n = nums(a); return isErr(n) ? n : n.reduce((x, y) => x + y, 0); },
    AVERAGE: a => { const n = nums(a); if (isErr(n)) return n; return n.length ? n.reduce((x, y) => x + y, 0) / n.length : ERR('#DIV/0!'); },
    MIN: a => { const n = nums(a); if (isErr(n)) return n; return n.length ? Math.min(...n) : 0; },
    MAX: a => { const n = nums(a); if (isErr(n)) return n; return n.length ? Math.max(...n) : 0; },
    COUNT: a => { const n = nums(a); return isErr(n) ? n : n.length; },
    COUNTA: a => a.reduce((acc, x) => { const vs = flat(x); return acc + vs.filter(v => v !== '' && v != null).length; }, 0),
    IF: (a, ev) => {
      const c = a[0];
      if (isErr(c)) return c;
      return (typeof c === 'string' ? c.toLowerCase() === 'true' : !!toNumOr(c)) ? (a.length > 1 ? a[1] : true) : (a.length > 2 ? a[2] : false);
    },
    AND: a => { for (const x of a) { for (const v of flat(x)) { if (isErr(v)) return v; if (!truthy(v)) return false; } } return true; },
    OR: a => { for (const x of a) { for (const v of flat(x)) { if (isErr(v)) return v; if (truthy(v)) return true; } } return false; },
    NOT: a => { if (isErr(a[0])) return a[0]; return !truthy(a[0]); },
    ROUND: a => { const n = toNum(a[0]), d = a.length > 1 ? toNum(a[1]) : 0; if (isErr(n)) return n; if (isErr(d)) return d; const k = Math.pow(10, d); return Math.round(n * k) / k; },
    ABS: a => { const n = toNum(a[0]); return isErr(n) ? n : Math.abs(n); },
    SQRT: a => { const n = toNum(a[0]); if (isErr(n)) return n; return n < 0 ? ERR('#NUM!') : Math.sqrt(n); },
    POWER: a => { const x = toNum(a[0]), y = toNum(a[1]); if (isErr(x)) return x; if (isErr(y)) return y; return Math.pow(x, y); },
    MOD: a => { const x = toNum(a[0]), y = toNum(a[1]); if (isErr(x)) return x; if (isErr(y)) return y; if (y === 0) return ERR('#DIV/0!'); return ((x % y) + y) % y; },
    CONCAT: a => a.map(x => flat(x).map(v => isErr(v) ? v : toStr(v)).join('')).join(''),
    LEN: a => { const s = toStr(a[0]); return isErr(s) ? s : s.length; },
    UPPER: a => { const s = toStr(a[0]); return isErr(s) ? s : s.toUpperCase(); },
    LOWER: a => { const s = toStr(a[0]); return isErr(s) ? s : s.toLowerCase(); },
    TRIM: a => { const s = toStr(a[0]); return isErr(s) ? s : s.trim().replace(/\s+/g, ' '); },
    LEFT: a => { const s = toStr(a[0]); if (isErr(s)) return s; const n = a.length > 1 ? toNum(a[1]) : 1; return isErr(n) ? n : s.slice(0, n); },
    RIGHT: a => { const s = toStr(a[0]); if (isErr(s)) return s; const n = a.length > 1 ? toNum(a[1]) : 1; return isErr(n) ? n : n <= 0 ? '' : s.slice(-n); },
    MID: a => { const s = toStr(a[0]); if (isErr(s)) return s; const st = toNum(a[1]), n = toNum(a[2]); if (isErr(st)) return st; if (isErr(n)) return n; return s.substr(Math.max(0, st - 1), n); },
    TODAY: () => new Date().toISOString().slice(0, 10),
    NOW: () => { const d = new Date(); return d.toISOString().slice(0, 10) + ' ' + d.toTimeString().slice(0, 5); },
    IFERROR: a => isErr(a[0]) ? (a.length > 1 ? a[1] : '') : a[0],
    COUNTIF: a => {
      if (!isRange(a[0])) return ERR('#VALUE!');
      const crit = isErr(a[1]) ? a[1] : toStr(a[1]);
      if (isErr(crit)) return crit;
      return a[0].cells.flat().filter(v => !isErr(v) && v !== '' && v != null && matchCriteria(v, crit)).length;
    },
    SUMIF: a => {
      if (!isRange(a[0])) return ERR('#VALUE!');
      const crit = toStr(a[1]);
      const src = a[0].cells.flat();
      const sumSrc = (a.length > 2 && isRange(a[2])) ? a[2].cells.flat() : src;
      let s = 0;
      src.forEach((v, i) => {
        if (v !== '' && v != null && !isErr(v) && matchCriteria(v, crit)) {
          const sv = sumSrc[i];
          if (typeof sv === 'number') s += sv;
        }
      });
      return s;
    },
    VLOOKUP: a => {
      const key = a[0];
      if (isErr(key)) return key;
      if (!isRange(a[1])) return ERR('#VALUE!');
      const col = toNum(a[2]);
      if (isErr(col)) return col;
      const exact = a.length > 3 ? !truthy(a[3]) : false;
      const rows = a[1].cells;
      let best = null;
      for (const row of rows) {
        const v = row[0];
        if (exact) {
          if ((typeof v === 'number' && typeof key === 'number') ? v === key : String(v).toLowerCase() === String(key).toLowerCase()) { best = row; break; }
        } else {
          const cmp = (typeof v === 'number' && typeof key === 'number') ? v - key : String(v).localeCompare(String(key));
          if (cmp <= 0) best = row; else break;
        }
      }
      if (!best) return ERR('#N/A');
      return best[col - 1] !== undefined ? best[col - 1] : ERR('#REF!');
    },
  };
  FUNCS.CONCATENATE = FUNCS.CONCAT;
  /* Exposed so other modules can add functions and reuse the coercion helpers.
     Values are: number | string | boolean | {err} | {cells:[[...]]} (a range). */
  Zen.SheetFn = { funcs: FUNCS, ERR, isErr, isRange, toNum, toStr, flat, nums, matchCriteria, truthy };
  function truthy(v) {
    if (typeof v === 'boolean') return v;
    if (typeof v === 'number') return v !== 0;
    if (typeof v === 'string') return v.toLowerCase() === 'true' ? true : v !== '' && parseFloat(v) !== 0 && v.toLowerCase() !== 'false';
    return false;
  }
  function toNumOr(v) { const n = toNum(v); return isErr(n) ? truthy(v) : n; }

  /* Evaluate every cell of every tab in a sheet doc.
     Returns Map "tabIdx:r,c" -> computed value (number | string | boolean | {err}). */
  Zen.evalSheetDoc = function (doc) {
    const tabs = doc.sheets || [];
    const byName = {};
    tabs.forEach((t, i) => byName[(t.name || '').toLowerCase()] = i);
    const memo = new Map();
    const visiting = new Set();

    function cellValue(ti, r, c) {
      const key = ti + ':' + r + ',' + c;
      if (memo.has(key)) return memo.get(key);
      const tab = tabs[ti];
      if (!tab) return ERR('#REF!');
      const cell = (tab.cells || {})[r + ',' + c];
      const raw = cell ? cell.v : '';
      let out;
      if (raw == null || raw === '') out = '';
      else if (cell.literal) out = String(raw);
      else if (typeof raw === 'number') out = raw;
      else if (String(raw)[0] === '=') {
        if (visiting.has(key)) return ERR('#CYCLE!');
        visiting.add(key);
        const ast = parseFormula(String(raw).slice(1));
        out = ast ? evalAst(ast, ti) : ERR('#ERROR!');
        if (isRange(out)) out = out.cells[0] ? (out.cells[0][0] !== undefined ? out.cells[0][0] : ERR('#VALUE!')) : ERR('#VALUE!');
        visiting.delete(key);
      } else {
        const s = String(raw).trim();
        if (/^[-+]?(\d+\.?\d*|\.\d+)([eE][+-]?\d+)?$/.test(s)) out = parseFloat(s);
        else if (/^true$/i.test(s)) out = true;
        else if (/^false$/i.test(s)) out = false;
        else out = String(raw);
      }
      memo.set(key, out);
      return out;
    }

    function resolveTab(sheetName, ti) {
      if (sheetName == null) return ti;
      const i = byName[sheetName.toLowerCase()];
      return i === undefined ? -1 : i;
    }

    function evalAst(n, ti) {
      switch (n.t) {
        case 'num': return n.v;
        case 'str': return n.v;
        case 'bool': return n.v;
        case 'name': return ERR('#NAME?');
        case 'ref': {
          const t = resolveTab(n.sheet, ti);
          return t < 0 ? ERR('#REF!') : cellValue(t, n.r, n.c);
        }
        case 'range': {
          const t = resolveTab(n.sheet, ti);
          if (t < 0) return ERR('#REF!');
          const cells = [];
          for (let r = n.r1; r <= n.r2; r++) {
            const row = [];
            for (let c = n.c1; c <= n.c2; c++) row.push(cellValue(t, r, c));
            cells.push(row);
          }
          return { cells };
        }
        case 'un': {
          const v = toNum(evalAst(n.a, ti));
          return isErr(v) ? v : (n.op === '-' ? -v : v);
        }
        case 'pct': {
          const v = toNum(evalAst(n.a, ti));
          return isErr(v) ? v : v / 100;
        }
        case 'bin': {
          const a = evalAst(n.a, ti);
          const b = evalAst(n.b, ti);
          if (n.op === '&') { const x = toStr(a), y = toStr(b); if (isErr(x)) return x; if (isErr(y)) return y; return x + y; }
          if (['=', '<>', '<', '>', '<=', '>='].includes(n.op)) {
            if (isErr(a)) return a; if (isErr(b)) return b;
            let cmp;
            if (typeof a === 'number' && typeof b === 'number') cmp = a - b;
            else cmp = String(a ?? '').toLowerCase().localeCompare(String(b ?? '').toLowerCase());
            switch (n.op) {
              case '=': return cmp === 0; case '<>': return cmp !== 0;
              case '<': return cmp < 0; case '>': return cmp > 0;
              case '<=': return cmp <= 0; case '>=': return cmp >= 0;
            }
          }
          const x = toNum(a), y = toNum(b);
          if (isErr(x)) return x; if (isErr(y)) return y;
          switch (n.op) {
            case '+': return x + y; case '-': return x - y;
            case '*': return x * y;
            case '/': return y === 0 ? ERR('#DIV/0!') : x / y;
            case '^': return Math.pow(x, y);
          }
          return ERR('#ERROR!');
        }
        case 'call': {
          const fn = FUNCS[n.name];
          if (!fn) return ERR('#NAME?');
          if (n.name === 'IF') { // lazy-ish is unnecessary; evaluate all
            const args = n.args.map(a => evalAst(a, ti));
            return FUNCS.IF(args);
          }
          const args = n.args.map(a => evalAst(a, ti));
          // functions that inspect or swallow errors must receive them raw
          const lazy = ['IFERROR', 'COUNTIF', 'SUMIF', 'COUNTA', 'AND', 'OR'].concat(Zen.SheetLazyFuncs || []);
          if (!lazy.includes(n.name)) {
            for (const a of args) if (isErr(a)) return a;
          }
          return fn(args);
        }
      }
      return ERR('#ERROR!');
    }

    const out = new Map();
    tabs.forEach((tab, ti) => {
      for (const key of Object.keys(tab.cells || {})) {
        const [r, c] = key.split(',').map(Number);
        out.set(ti + ':' + key, cellValue(ti, r, c));
      }
    });
    return out;
  };

  Zen.formatCellValue = function (v, style) {
    if (v == null || v === '') return '';
    if (isErr(v)) return v.err;
    if (typeof v === 'boolean') return v ? 'TRUE' : 'FALSE';
    const fmt = style && style.format || 'auto';
    if (typeof v === 'number') {
      if (fmt === 'percent') return (Math.round(v * 10000) / 100) + '%';
      if (fmt === 'currency') return '$' + v.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
      if (fmt === 'number') return v.toLocaleString('en-US', { maximumFractionDigits: 2 });
      const r = Math.round(v * 1e6) / 1e6;
      return String(r);
    }
    return String(v);
  };


  /* ---------- grid editor ---------- */
  Zen.editors.sheet = function (root, doc) {
    if (!Array.isArray(doc.sheets) || !doc.sheets.length) doc.sheets = [{ id: Zen.uid('t'), name: 'Sheet1', rows: 100, cols: 26, colWidths: {}, cells: {} }];
    const _ui = Zen.recallUi(doc.id);
    const S = { ti: Math.min(_ui.ti || 0, doc.sheets.length - 1), r: _ui.r || 0, c: _ui.c || 0,
                r2: _ui.r || 0, c2: _ui.c || 0, editing: false };
    let values = Zen.evalSheetDoc(doc);

    const toolbar = Zen.el('div', { class: 'fmt-toolbar' });
    const fbar = Zen.el('div', { class: 'formula-bar' });
    const fref = Zen.el('span', { class: 'cellref' });
    const finput = Zen.el('input', { spellcheck: 'false', placeholder: '输入值或 =公式' });
    const fhint = Zen.el('span', { style: { fontSize: '11.5px', color: 'var(--ink-2)', fontFamily: 'var(--mono)', whiteSpace: 'nowrap', maxWidth: '40%', overflow: 'hidden' } });
    fbar.append(fref, finput, fhint);
    const mobile = Zen.mobile.active;
    let extendRange = false;
    if (mobile) {
      finput.setAttribute('aria-label', '编辑单元格或公式');
      finput.setAttribute('enterkeyhint', 'done');
      const range = Zen.el('button', { class: 'cell-range', 'aria-pressed': 'false', onclick: () => {
        extendRange = !extendRange;
        range.setAttribute('aria-pressed', String(extendRange));
        if (extendRange) Zen.toast('点另一个单元格，选中两格之间的区域');
      } }, '选区');
      fbar.append(range);
      root.onMobileRead = () => { extendRange = false; range.setAttribute('aria-pressed', 'false'); };
    }
    const area = Zen.el('div', { class: 'sheet-area' });
    const scrollEl = Zen.el('div', { class: 'grid-scroll', tabindex: '0' });
    const chartLayer = Zen.el('div', { style: { position: 'absolute', top: '0', left: '0', pointerEvents: 'none' } });
    const tabsBar = Zen.el('div', { class: 'sheet-tabs' });
    area.append(scrollEl, tabsBar);
    if (doc.note?.notion) root.append(Zen.notes.header(doc));
    root.append(toolbar, fbar, area);

    const tab = () => doc.sheets[S.ti];
    const cellKey = (r, c) => r + ',' + c;
    const getCell = (r, c) => (tab().cells || {})[cellKey(r, c)];
    const raw = (r, c) => { const cl = getCell(r, c); return cl ? String(cl.v ?? '') : ''; };
    const setRaw = (r, c, v) => {
      if (!tab().cells) tab().cells = {};
      const k = cellKey(r, c);
      if (v === '' || v == null) {
        const cl = tab().cells[k];
        if (cl?.style) {
          cl.v = '';
          delete cl.literal;
          delete cl.notionPage;
          delete cl.notionFiles;
          delete cl.notionLabel;
        } else if (cl) delete tab().cells[k];
      } else {
        const cl = tab().cells[k] || (tab().cells[k] = {});
        if (cl.v !== v) {
          delete cl.literal;
          delete cl.notionLabel;
          delete cl.notionFiles;
        }
        cl.v = v;
      }
    };
    const recalc = () => { values = Zen.evalSheetDoc(doc); };
    const valAt = (r, c) => values.get(S.ti + ':' + cellKey(r, c));
    const selBounds = () => ({
      r1: Math.min(S.r, S.r2), r2: Math.max(S.r, S.r2),
      c1: Math.min(S.c, S.c2), c2: Math.max(S.c, S.c2),
    });
    const rangeRef = () => {
      const b = selBounds();
      return colName(b.c1) + (b.r1 + 1) + (b.r1 === b.r2 && b.c1 === b.c2 ? '' : ':' + colName(b.c2) + (b.r2 + 1));
    };
    const hidden = () => new Set(tab().hiddenRows || []);

    /* ----- grid render ----- */
    let tableEl = null;
    function renderGrid() {
      const t = tab();
      const hid = hidden();
      const frozenR = t.frozenRows || 0, frozenC = t.frozenCols || 0;
      const table = Zen.el('table', { class: 'grid' });
      const thead = Zen.el('thead');
      const hr = Zen.el('tr', null, Zen.el('th', { class: 'corner' }));
      let leftAcc = 44;
      for (let c = 0; c < t.cols; c++) {
        const w = (t.colWidths || {})[c] || 92;
        const th = Zen.el('th', { style: { width: w + 'px', minWidth: w + 'px' }, dataset: { col: c } }, colName(c));
        if (c < frozenC) { th.style.position = 'sticky'; th.style.left = leftAcc + 'px'; th.style.zIndex = '4'; leftAcc += w; }
        th.style.cursor = 'col-resize';
        th.addEventListener('pointerdown', e => {
          if (mobile || e.pointerType === 'touch') return;
          const rect = th.getBoundingClientRect();
          if (rect.right - e.clientX > 6) { // select whole column
            S.c = S.c2 = c; S.r = 0; S.r2 = t.rows - 1;
            renderGrid(); refreshToolbar();
            return;
          }
          e.preventDefault();
          const startX = e.clientX, startW = w;
          const mv = ev => {
            if (!t.colWidths) t.colWidths = {};
            t.colWidths[c] = Math.max(36, startW + ev.clientX - startX);
            th.style.width = th.style.minWidth = t.colWidths[c] + 'px';
          };
          const up = () => { window.removeEventListener('pointermove', mv); window.removeEventListener('pointerup', up); Zen.markDirty(); renderGrid(); };
          window.addEventListener('pointermove', mv);
          window.addEventListener('pointerup', up);
        });
        th.addEventListener('contextmenu', e => {
          e.preventDefault();
          if (!Zen.mobile.reading) colMenu(th, c);
        });
        hr.append(th);
      }
      thead.append(hr);

      const tbody = Zen.el('tbody');
      const b = selBounds();
      const rowHeight = mobile ? 38 : 26;
      let topAcc = rowHeight;
      for (let r = 0; r < t.rows; r++) {
        if (hid.has(r)) continue;
        const rowHead = Zen.el('th', { dataset: { row: r } }, String(r + 1));
        rowHead.addEventListener('pointerdown', e => { if (mobile || e.pointerType === 'touch') return; S.r = S.r2 = r; S.c = 0; S.c2 = t.cols - 1; renderGrid(); refreshToolbar(); });
        rowHead.addEventListener('contextmenu', e => { e.preventDefault(); if (!Zen.mobile.reading) rowMenu(rowHead, r); });
        const tr = Zen.el('tr', null, rowHead);
        if (r < frozenR) { tr.style.position = 'sticky'; tr.style.top = topAcc + 'px'; tr.style.zIndex = '3'; topAcc += rowHeight; }
        let leftAcc2 = 44;
        for (let c = 0; c < t.cols; c++) {
          const cl = getCell(r, c);
          const v = valAt(r, c);
          const disp = cl ? Zen.formatCellValue(v, cl.style) : '';
          const label = doc.note?.notion && typeof cl?.notionLabel === 'string' ? cl.notionLabel : disp;
          const td = Zen.el('td', { dataset: { r, c } }, label);
          if (doc.note?.notion && (cl?.notionPage || cl?.notionFiles)) Zen.notion.cell(td, cl, doc);
          const st = (cl && cl.style) || {};
          const cf = Zen.condFormat(doc, S.ti, r, c, v);
          if (typeof v === 'number') td.classList.add('num');
          if (v && typeof v === 'object' && v.err) td.classList.add('err');
          const eff = Object.assign({}, st, cf || {});
          if (eff.bold) td.style.fontWeight = '700';
          if (eff.italic) td.style.fontStyle = 'italic';
          if (eff.color) td.style.color = eff.color;
          if (eff.bg) td.style.background = eff.bg;
          if (eff.align) td.style.textAlign = eff.align;
          if (c < frozenC) { td.style.position = 'sticky'; td.style.left = leftAcc2 + 'px'; td.style.zIndex = '1'; leftAcc2 += ((t.colWidths || {})[c] || 92); }
          if (r === S.r && c === S.c) td.classList.add('sel');
          else if (r >= b.r1 && r <= b.r2 && c >= b.c1 && c <= b.c2) td.classList.add('in-range');
          if (!mobile && r === b.r2 && c === b.c2) {
            const fh = Zen.el('div', { style: {
              position: 'absolute', right: '-3px', bottom: '-3px', width: '7px', height: '7px',
              background: 'var(--accent)', cursor: 'crosshair', zIndex: '5',
            }, title: 'Drag to fill' });
            fh.addEventListener('pointerdown', startFill);
            td.append(fh);
          }
          tr.append(td);
        }
        tbody.append(tr);
      }
      table.append(thead, tbody);
      const prev = { l: scrollEl.scrollLeft, t: scrollEl.scrollTop };
      scrollEl.textContent = '';
      scrollEl.append(table, chartLayer);
      scrollEl.scrollLeft = prev.l;
      scrollEl.scrollTop = prev.t;
      tableEl = table;
      renderCharts();
      updateFormulaBar();
    }

    /* ----- floating charts ----- */
    function renderCharts() {
      chartLayer.textContent = '';
      chartLayer.style.pointerEvents = 'none';
      for (const ch of tab().charts || []) {
        const box = Zen.el('div', { style: {
          position: 'absolute', left: (ch.x || 60) + 'px', top: (ch.y || 60) + 'px',
          width: (ch.w || 420) + 'px', height: (ch.h || 280) + 'px',
          background: 'var(--panel)', border: '1px solid var(--line)', borderRadius: '10px',
          boxShadow: 'var(--shadow)', pointerEvents: 'auto', cursor: 'move', padding: '6px',
        } });
        const cv = document.createElement('canvas');
        cv.width = (ch.w || 420) * 2; cv.height = (ch.h || 280) * 2;
        cv.style.width = '100%'; cv.style.height = '100%';
        const ctx = cv.getContext('2d');
        ctx.scale(2, 2);
        let data = { labels: ch.labels, series: ch.series, title: ch.title, chart: ch.chart };
        if (ch.range) {
          try { Object.assign(data, Zen.chartFromRange(doc, ch.range), { chart: ch.chart, title: ch.title }); }
          catch (e) { /* keep the last good data */ }
        }
        Zen.drawChart(ctx, (ch.w || 420) - 12, (ch.h || 280) - 12, data);
        box.append(cv);
        const tools = Zen.el('div', { style: { position: 'absolute', top: '4px', right: '6px', display: 'flex', gap: '2px' } },
          Zen.el('button', { class: 'tb', title: '图表类型', onclick: e => {
            e.stopPropagation();
            const order = ['bar', 'line', 'pie', 'area', 'scatter'];
            ch.chart = order[(order.indexOf(ch.chart) + 1) % order.length];
            Zen.markDirty(); renderCharts();
          } }, '↻'),
          Zen.el('button', { class: 'tb', title: 'Delete chart', onclick: e => {
            e.stopPropagation();
            tab().charts = (tab().charts || []).filter(x => x !== ch);
            Zen.markDirty(); renderCharts();
          } }, '✕'));
        tools.classList.add('sheet-chart-tools');
        box.append(tools);
        box.addEventListener('pointerdown', e => {
          if (e.target.closest('button') || Zen.mobile.reading || e.pointerType === 'touch') return;
          e.preventDefault();
          const sx = e.clientX, sy = e.clientY, ox = ch.x || 60, oy = ch.y || 60;
          const mv = ev => {
            ch.x = Math.max(0, ox + ev.clientX - sx);
            ch.y = Math.max(0, oy + ev.clientY - sy);
            box.style.left = ch.x + 'px'; box.style.top = ch.y + 'px';
          };
          const up = () => { window.removeEventListener('pointermove', mv); window.removeEventListener('pointerup', up); Zen.markDirty(); };
          window.addEventListener('pointermove', mv);
          window.addEventListener('pointerup', up);
        });
        chartLayer.append(box);
      }
    }

    /* ----- autofill ----- */
    function startFill(e) {
      e.preventDefault();
      e.stopPropagation();
      const b = selBounds();
      const startY = e.clientY, startX = e.clientX;
      let fillTo = null;
      const ghost = Zen.el('div', { style: { position: 'fixed', border: '1.5px dashed var(--accent)', pointerEvents: 'none', zIndex: '99' } });
      document.body.append(ghost);
      const anchor = tableEl.querySelector('td[data-r="' + b.r2 + '"][data-c="' + b.c2 + '"]').getBoundingClientRect();
      const mv = ev => {
        const dy = ev.clientY - startY, dx = ev.clientX - startX;
        const vertical = Math.abs(dy) >= Math.abs(dx);
        const el = document.elementFromPoint(ev.clientX, ev.clientY);
        const td = el && el.closest && el.closest('td');
        if (!td || td.dataset.r === undefined) return;
        fillTo = { r: Number(td.dataset.r), c: Number(td.dataset.c), vertical };
        const rect = td.getBoundingClientRect();
        Object.assign(ghost.style, {
          left: Math.min(anchor.left, rect.left) + 'px', top: Math.min(anchor.top, rect.top) + 'px',
          width: (Math.max(anchor.right, rect.right) - Math.min(anchor.left, rect.left)) + 'px',
          height: (Math.max(anchor.bottom, rect.bottom) - Math.min(anchor.top, rect.top)) + 'px',
        });
      };
      const up = () => {
        window.removeEventListener('pointermove', mv);
        window.removeEventListener('pointerup', up);
        ghost.remove();
        if (!fillTo) return;
        if (fillTo.vertical && fillTo.r > b.r2) {
          const n = fillTo.r - b.r2;
          for (let c = b.c1; c <= b.c2; c++) {
            const src = [];
            for (let r = b.r1; r <= b.r2; r++) src.push(raw(r, c));
            const isFormula = src[src.length - 1].startsWith('=');
            if (isFormula) {
              for (let i = 1; i <= n; i++) setRaw(b.r2 + i, c, Zen.shiftFormula(src[src.length - 1], i, 0));
            } else {
              const gen = Zen.fillSeries(src, n);
              gen.forEach((v, i) => setRaw(b.r2 + 1 + i, c, v));
            }
            // carry styles down
            const styleSrc = getCell(b.r2, c);
            if (styleSrc && styleSrc.style) for (let i = 1; i <= n; i++) {
              const k = cellKey(b.r2 + i, c);
              tab().cells[k] = tab().cells[k] || { v: '' };
              tab().cells[k].style = JSON.parse(JSON.stringify(styleSrc.style));
            }
          }
          S.r2 = fillTo.r;
        } else if (!fillTo.vertical && fillTo.c > b.c2) {
          const n = fillTo.c - b.c2;
          for (let r = b.r1; r <= b.r2; r++) {
            const src = [];
            for (let c = b.c1; c <= b.c2; c++) src.push(raw(r, c));
            const isFormula = src[src.length - 1].startsWith('=');
            if (isFormula) {
              for (let i = 1; i <= n; i++) setRaw(r, b.c2 + i, Zen.shiftFormula(src[src.length - 1], 0, i));
            } else {
              const gen = Zen.fillSeries(src, n);
              gen.forEach((v, i) => setRaw(r, b.c2 + 1 + i, v));
            }
          }
          S.c2 = fillTo.c;
        }
        Zen.markDirty(); recalc(); renderGrid();
      };
      window.addEventListener('pointermove', mv);
      window.addEventListener('pointerup', up);
    }

    function updateFormulaBar() {
      fref.textContent = rangeRef();
      if (document.activeElement !== finput) finput.value = raw(S.r, S.c);
      // live sum/average for numeric selections
      const b = selBounds();
      let n = 0, sum = 0;
      for (let r = b.r1; r <= b.r2; r++) for (let c = b.c1; c <= b.c2; c++) {
        const v = valAt(r, c);
        if (typeof v === 'number') { n++; sum += v; }
      }
      fhint.textContent = n > 1 ? 'Sum ' + (Math.round(sum * 1e6) / 1e6) + ' · Avg ' + (Math.round(sum / n * 1e6) / 1e6) + ' · Count ' + n : '';
    }

    /* ----- selection & editing ----- */
    function select(r, c, extend) {
      const t = tab();
      const hid = hidden();
      r = Zen.clamp(r, 0, t.rows - 1);
      while (hid.has(r) && r < t.rows - 1) r++;
      S.r = r;
      S.c = Zen.clamp(c, 0, t.cols - 1);
      if (!extend) { S.r2 = S.r; S.c2 = S.c; }
      Zen.rememberUi(doc.id, { ti: S.ti, r: S.r, c: S.c });
      renderGrid();
      refreshToolbar();
      const td = tableEl && tableEl.querySelector('td[data-r="' + S.r + '"][data-c="' + S.c + '"]');
      if (td) td.scrollIntoView({ block: 'nearest', inline: 'nearest' });
    }

    const FUNC_NAMES = Object.keys(Zen.SheetFn ? Zen.SheetFn.funcs : {}).sort();
    function startEdit(initial) {
      if (S.editing) return;
      const td = tableEl.querySelector('td[data-r="' + S.r + '"][data-c="' + S.c + '"]');
      if (!td) return;
      S.editing = true;
      const inp = Zen.el('input', { value: initial !== undefined ? initial : raw(S.r, S.c), spellcheck: 'false' });
      td.textContent = '';
      td.append(inp);
      inp.focus();
      if (initial === undefined) inp.select();
      else inp.setSelectionRange(inp.value.length, inp.value.length);
      const ac = Zen.el('div', { class: 'menu', style: { top: '100%', left: '0', minWidth: '220px', maxHeight: '210px', overflowY: 'auto', display: 'none' } });
      td.append(ac);
      let acItems = [], acSel = 0;
      const drawAc = () => {
        ac.textContent = '';
        ac.style.display = acItems.length ? 'block' : 'none';
        acItems.forEach((f, i) => {
          const b = Zen.el('button', { style: i === acSel ? { background: 'var(--sel)' } : {}, onclick: () => pick(f) },
            Zen.el('span', { style: { fontFamily: 'var(--mono)' } }, f));
          ac.append(b);
        });
      };
      const pick = f => {
        const m = /^(.*?)([A-Za-z_][A-Za-z0-9_.]*)$/.exec(inp.value);
        inp.value = (m ? m[1] : inp.value) + f + '(';
        acItems = []; drawAc(); inp.focus();
      };
      const updateAc = () => {
        const v = inp.value;
        if (!v.startsWith('=')) { acItems = []; drawAc(); return; }
        const m = /([A-Za-z_][A-Za-z0-9_]*)$/.exec(v);
        acItems = m ? FUNC_NAMES.filter(f => f.startsWith(m[1].toUpperCase())).slice(0, 12) : [];
        acSel = 0;
        drawAc();
      };
      inp.addEventListener('input', updateAc);
      const commit = move => {
        if (!S.editing) return;
        S.editing = false;
        setRaw(S.r, S.c, inp.value);
        Zen.markDirty();
        recalc();
        if (move === 'down') S.r = Math.min(S.r + 1, tab().rows - 1);
        if (move === 'up') S.r = Math.max(S.r - 1, 0);
        if (move === 'right') S.c = Math.min(S.c + 1, tab().cols - 1);
        if (move === 'left') S.c = Math.max(S.c - 1, 0);
        S.r2 = S.r; S.c2 = S.c;
        renderGrid();
        refreshToolbar();
        scrollEl.focus();
      };
      inp.addEventListener('keydown', e => {
        e.stopPropagation();
        if (acItems.length && (e.key === 'ArrowDown' || e.key === 'ArrowUp')) {
          acSel = Zen.clamp(acSel + (e.key === 'ArrowDown' ? 1 : -1), 0, acItems.length - 1);
          drawAc(); e.preventDefault(); return;
        }
        if (acItems.length && e.key === 'Tab') { pick(acItems[acSel]); e.preventDefault(); return; }
        if (e.key === 'Enter') { if (acItems.length) { pick(acItems[acSel]); } else commit(e.shiftKey ? 'up' : 'down'); e.preventDefault(); }
        else if (e.key === 'Tab') { commit(e.shiftKey ? 'left' : 'right'); e.preventDefault(); }
        else if (e.key === 'Escape') { S.editing = false; renderGrid(); scrollEl.focus(); }
      });
      inp.addEventListener('blur', () => setTimeout(() => commit(null), 120));
    }

    // A touch scroll must not rebuild the grid, select a range or capture future moves.
    scrollEl.addEventListener('pointerup', e => {
      if ((!mobile && e.pointerType !== 'touch') || !e.isPrimary || e.button !== 0 || S.editing || e.target.closest('button,input,a,.notion-cell')) return;
      const cell = e.target.closest('th,td');
      if (!cell) return;
      finput.blur();
      const { r, c, row, col } = cell.dataset;
      if (r != null) {
        select(+r, +c, extendRange);
        if (extendRange) root.onMobileRead();
      } else if (row != null || col != null) {
        S.r = S.r2 = Number(row || 0); S.c = S.c2 = Number(col || 0);
        if (row != null) S.c2 = tab().cols - 1;
        else S.r2 = tab().rows - 1;
        renderGrid(); refreshToolbar();
      }
    });
    scrollEl.addEventListener('pointerdown', e => {
      if (mobile || e.pointerType === 'touch') return;
      const td = e.target.closest('td');
      if (!td || td.dataset.r === undefined) return;
      const r = Number(td.dataset.r), c = Number(td.dataset.c);
      if (S.editing) return;
      if (e.shiftKey) { S.r = r; S.c = c; renderGrid(); return; }
      select(r, c, false);
      const mv = ev => {
        const el2 = document.elementFromPoint(ev.clientX, ev.clientY);
        const cell = el2 && el2.closest && el2.closest('td');
        if (cell && cell.dataset.r !== undefined) {
          const nr = Number(cell.dataset.r), nc = Number(cell.dataset.c);
          if (nr !== S.r2 || nc !== S.c2) { S.r2 = nr; S.c2 = nc; renderGrid(); }
        }
      };
      const up = () => { window.removeEventListener('pointermove', mv); window.removeEventListener('pointerup', up); };
      window.addEventListener('pointermove', mv);
      window.addEventListener('pointerup', up);
    });
    scrollEl.addEventListener('dblclick', e => { if (e.target.closest('td') && !mobile) startEdit(); });

    scrollEl.addEventListener('keydown', e => {
      if (S.editing) return;
      const mod = e.metaKey || e.ctrlKey;
      if (e.key === 'ArrowDown') { e.preventDefault(); mod ? jumpEdge(1, 0) : moveSel(1, 0, e.shiftKey); }
      else if (e.key === 'ArrowUp') { e.preventDefault(); mod ? jumpEdge(-1, 0) : moveSel(-1, 0, e.shiftKey); }
      else if (e.key === 'ArrowLeft') { e.preventDefault(); mod ? jumpEdge(0, -1) : moveSel(0, -1, e.shiftKey); }
      else if (e.key === 'ArrowRight') { e.preventDefault(); mod ? jumpEdge(0, 1) : moveSel(0, 1, e.shiftKey); }
      else if (e.key === 'Tab') { e.preventDefault(); moveSel(0, e.shiftKey ? -1 : 1, false); }
      else if (e.key === 'Enter' || e.key === 'F2') { e.preventDefault(); startEdit(); }
      else if (e.key === 'Home') { e.preventDefault(); select(S.r, 0, e.shiftKey); }
      else if (e.key === 'End') { e.preventDefault(); select(S.r, tab().cols - 1, e.shiftKey); }
      else if (e.key === 'PageDown') { e.preventDefault(); select(S.r + 20, S.c, e.shiftKey); }
      else if (e.key === 'PageUp') { e.preventDefault(); select(S.r - 20, S.c, e.shiftKey); }
      else if (e.key === 'Delete' || e.key === 'Backspace') {
        e.preventDefault();
        const b = selBounds();
        for (let r = b.r1; r <= b.r2; r++) for (let c = b.c1; c <= b.c2; c++) setRaw(r, c, '');
        Zen.markDirty(); recalc(); renderGrid();
      }
      else if (mod && e.key.toLowerCase() === 'a') { e.preventDefault(); S.r = 0; S.c = 0; S.r2 = tab().rows - 1; S.c2 = tab().cols - 1; renderGrid(); }
      else if (mod && e.key.toLowerCase() === 'c') { e.preventDefault(); copySel(); }
      else if (mod && e.key.toLowerCase() === 'x') { e.preventDefault(); copySel(true); }
      else if (mod && e.key.toLowerCase() === 'b') { e.preventDefault(); applyStyle({ bold: !curStyle().bold }); }
      else if (mod && e.key.toLowerCase() === 'i') { e.preventDefault(); applyStyle({ italic: !curStyle().italic }); }
      else if (e.key.length === 1 && !mod && !e.altKey) { startEdit(e.key); e.preventDefault(); }
    });
    function moveSel(dr, dc, extend) {
      if (extend) {
        S.r2 = Zen.clamp(S.r2 + dr, 0, tab().rows - 1);
        S.c2 = Zen.clamp(S.c2 + dc, 0, tab().cols - 1);
        renderGrid();
        refreshToolbar();
      } else select(S.r + dr, S.c + dc, false);
    }
    /* Cmd+Arrow: jump to the edge of the contiguous data block, like Excel. */
    function jumpEdge(dr, dc) {
      let r = S.r, c = S.c;
      const has = (rr, cc) => raw(rr, cc) !== '';
      const t = tab();
      let steps = 0;
      while (steps++ < 5000) {
        const nr = r + dr, nc = c + dc;
        if (nr < 0 || nc < 0 || nr >= t.rows || nc >= t.cols) break;
        if (has(r, c) && !has(nr, nc)) { break; }
        r = nr; c = nc;
        if (has(r, c) && !has(r + dr, c + dc)) break;
      }
      select(r, c, false);
    }

    async function copySel(cut) {
      const b = selBounds();
      const lines = [];
      for (let r = b.r1; r <= b.r2; r++) {
        const row = [];
        for (let c = b.c1; c <= b.c2; c++) {
          const rv = raw(r, c);
          row.push(rv.startsWith('=') ? Zen.formatCellValue(valAt(r, c), null) : rv);
          if (cut) setRaw(r, c, '');
        }
        lines.push(row.join('\t'));
      }
      try { await navigator.clipboard.writeText(lines.join('\n')); } catch (e) {}
      if (cut) { Zen.markDirty(); recalc(); renderGrid(); }
      Zen.toast((cut ? 'Cut ' : 'Copied ') + ((b.r2 - b.r1 + 1) * (b.c2 - b.c1 + 1)) + ' cells');
    }
    scrollEl.addEventListener('paste', e => {
      if (S.editing) return;
      e.preventDefault();
      const text = e.clipboardData.getData('text/plain');
      if (!text) return;
      const rows = text.replace(/\r/g, '').split('\n');
      if (rows[rows.length - 1] === '') rows.pop();
      let maxR = S.r, maxC = S.c;
      rows.forEach((line, dr) => {
        line.split('\t').forEach((v, dc) => {
          const r = S.r + dr, c = S.c + dc;
          if (r >= tab().rows) tab().rows = r + 10;
          if (c >= tab().cols) tab().cols = c + 3;
          setRaw(r, c, v);
          maxR = Math.max(maxR, r); maxC = Math.max(maxC, c);
        });
      });
      S.r2 = maxR; S.c2 = maxC;
      Zen.markDirty(); recalc(); renderGrid();
    });

    finput.addEventListener('keydown', e => {
      if (e.isComposing || e.keyCode === 229) return;
      if (mobile && e.key === 'Enter') { e.preventDefault(); finput.blur(); return; }
      if (e.key === 'Enter') {
        e.preventDefault();
        setRaw(S.r, S.c, finput.value);
        Zen.markDirty(); recalc();
        select(S.r + 1, S.c, false);
        scrollEl.focus();
      } else if (e.key === 'Escape') { finput.value = raw(S.r, S.c); scrollEl.focus(); }
      e.stopPropagation();
    });
    finput.addEventListener('blur', () => {
      if (finput.value !== raw(S.r, S.c)) {
        setRaw(S.r, S.c, finput.value);
        Zen.markDirty(); recalc(); renderGrid();
      }
    });

    /* ----- styles ----- */
    function applyStyle(patch) {
      const b = selBounds();
      if (!tab().cells) tab().cells = {};
      for (let r = b.r1; r <= b.r2; r++) for (let c = b.c1; c <= b.c2; c++) {
        const k = cellKey(r, c);
        const cl = tab().cells[k] || (tab().cells[k] = { v: '' });
        cl.style = Object.assign({}, cl.style, patch);
        for (const key of Object.keys(cl.style)) if (cl.style[key] === false || cl.style[key] == null) delete cl.style[key];
        if (!Object.keys(cl.style).length) delete cl.style;
        if (!cl.style && (cl.v === '' || cl.v == null)) delete tab().cells[k];
      }
      Zen.markDirty();
      renderGrid();
      refreshToolbar();
    }
    function curStyle() { const cl = getCell(S.r, S.c); return (cl && cl.style) || {}; }

    /* ----- row/col menus ----- */
    function rowMenu(anchor, r) {
      Zen.showMenu(anchor, [
        { label: '在上方插入行', onclick: () => { Zen.insertRows(tab(), r, 1); recalc(); renderGrid(); } },
        { label: '在下方插入行', onclick: () => { Zen.insertRows(tab(), r + 1, 1); recalc(); renderGrid(); } },
        { label: '删除行', danger: true, onclick: () => { Zen.deleteRows(tab(), r, 1); recalc(); renderGrid(); } },
        'sep',
        { label: '隐藏行', onclick: () => { tab().hiddenRows = (tab().hiddenRows || []).concat(r); Zen.markDirty(); renderGrid(); } },
        { label: '显示所有行', onclick: () => { delete tab().hiddenRows; Zen.markDirty(); renderGrid(); } },
        { label: '冻结至此行', onclick: () => { tab().frozenRows = r + 1; Zen.markDirty(); renderGrid(); } },
      ], { left: true });
    }
    function colMenu(anchor, c) {
      Zen.showMenu(anchor, [
        { label: '在左侧插入列', onclick: () => { Zen.insertCols(tab(), c, 1); recalc(); renderGrid(); } },
        { label: '在右侧插入列', onclick: () => { Zen.insertCols(tab(), c + 1, 1); recalc(); renderGrid(); } },
        { label: '删除列', danger: true, onclick: () => { Zen.deleteCols(tab(), c, 1); recalc(); renderGrid(); } },
        'sep',
        { label: '按此列升序', onclick: () => { Zen.sortRange(doc, S.ti, usedRangeRef(), c, false, true); recalc(); renderGrid(); } },
        { label: '按此列降序', onclick: () => { Zen.sortRange(doc, S.ti, usedRangeRef(), c, true, true); recalc(); renderGrid(); } },
        { label: '冻结至此列', onclick: () => { tab().frozenCols = c + 1; Zen.markDirty(); renderGrid(); } },
      ], { left: true });
    }
    function usedRangeRef() {
      let maxR = 0, maxC = 0;
      for (const k of Object.keys(tab().cells || {})) {
        const [r, c] = k.split(',').map(Number);
        if (r > maxR) maxR = r;
        if (c > maxC) maxC = c;
      }
      return 'A1:' + colName(maxC) + (maxR + 1);
    }

    /* ----- api used by commands ----- */
    Zen.sheetsApi = {
      chartFromSelection() {
        const ref = rangeRef();
        try {
          const data = Zen.chartFromRange(doc, ref);
          tab().charts = tab().charts || [];
          tab().charts.push(Object.assign({ id: Zen.uid('ch'), chart: 'bar', x: 80, y: 60, w: 460, h: 300, range: ref }, data));
          Zen.markDirty();
          renderGrid();
          Zen.toast('Chart created from ' + ref);
        } catch (e) { Zen.toast(e.message, 4000); }
      },
      sortDialog() {
        const rangeInp = Zen.el('input', { value: usedRangeRef(), style: inpStyle });
        const colInp = Zen.el('input', { value: colName(S.c), style: inpStyle });
        const desc = Zen.el('input', { type: 'checkbox' });
        const hdr = Zen.el('input', { type: 'checkbox' });
        hdr.checked = true;
        Zen.dialog({
          title: '区域排序',
          body: Zen.el('div', { style: { display: 'grid', gap: '10px' } },
            field('区域', rangeInp), field('排序列', colInp),
            Zen.el('label', null, desc, ' 降序'), Zen.el('label', null, hdr, ' 首行为标题')),
          actions: [{ label: '取消' }, { label: '排序', primary: true, onclick: close => {
            try {
              const c = Zen.parseRange(doc, colInp.value.trim() + '1', S.ti).c1;
              Zen.sortRange(doc, S.ti, rangeInp.value, c, desc.checked, hdr.checked);
              recalc(); renderGrid(); close();
            } catch (e) { Zen.toast(e.message, 4000); }
          } }],
        });
      },
      filterDialog() {
        const rangeInp = Zen.el('input', { value: usedRangeRef(), style: inpStyle });
        const colInp = Zen.el('input', { value: colName(S.c), style: inpStyle });
        const opSel = Zen.el('select', { class: 'tb-sel' },
          [['contains', '包含'], ['eq', '等于'], ['gt', '大于'], ['lt', '小于'], ['notEmpty', '非空']]
            .map(([v, l]) => Zen.el('option', { value: v }, l)));
        const valInp = Zen.el('input', { style: inpStyle, placeholder: 'value' });
        Zen.dialog({
          title: '筛选行',
          body: Zen.el('div', { style: { display: 'grid', gap: '10px' } },
            field('区域', rangeInp), field('列', colInp), field('条件', opSel), field('值', valInp)),
          actions: [
            { label: '清空筛选', onclick: close => { delete tab().hiddenRows; Zen.markDirty(); renderGrid(); close(); } },
            { label: '应用', primary: true, onclick: close => {
              try {
                const c = Zen.parseRange(doc, colInp.value.trim() + '1', S.ti).c1;
                const want = valInp.value;
                const test = v => {
                  const s = String(v ?? '').toLowerCase();
                  const n = typeof v === 'number' ? v : parseFloat(v);
                  switch (opSel.value) {
                    case 'contains': return s.includes(want.toLowerCase());
                    case 'eq': return s === want.toLowerCase();
                    case 'gt': return isFinite(n) && n > Number(want);
                    case 'lt': return isFinite(n) && n < Number(want);
                    case 'notEmpty': return s !== '';
                  }
                  return true;
                };
                Zen.applyFilter(doc, S.ti, rangeInp.value, c, test);
                renderGrid(); close();
              } catch (e) { Zen.toast(e.message, 4000); }
            } }],
        });
      },
      condFormatDialog() {
        const list = Zen.el('div', { style: { display: 'grid', gap: '8px', marginBottom: '12px' } });
        const draw = () => {
          list.textContent = '';
          for (const rule of tab().rules || []) {
            list.append(Zen.el('div', { style: { display: 'flex', gap: '8px', alignItems: 'center', fontSize: '13px' } },
              Zen.el('span', { style: { flex: 1 } }, rule.range + ' · ' + rule.when + ' ' + (rule.v1 ?? '')),
              Zen.el('span', { style: { width: '20px', height: '20px', borderRadius: '4px', background: rule.bg || 'transparent', border: '1px solid var(--line)' } }),
              Zen.el('button', { class: 'btn subtle', onclick: () => { tab().rules = tab().rules.filter(x => x !== rule); Zen.markDirty(); draw(); renderGrid(); } }, '✕')));
          }
          if (!(tab().rules || []).length) list.append(Zen.el('p', { style: { color: 'var(--ink-2)', fontSize: '13px' } }, 'No rules yet.'));
        };
        draw();
        const rangeInp = Zen.el('input', { value: rangeRef(), style: inpStyle });
        const whenSel = Zen.el('select', { class: 'tb-sel' },
          [['gt', '大于'], ['lt', '小于'], ['eq', '等于'], ['between', '介于'], ['contains', '包含'], ['empty', '为空'], ['notEmpty', '非空']]
            .map(([v, l]) => Zen.el('option', { value: v }, l)));
        const v1 = Zen.el('input', { style: inpStyle, placeholder: 'value' });
        const v2 = Zen.el('input', { style: inpStyle, placeholder: 'and' });
        const bg = Zen.el('input', { type: 'color', value: '#fef3c7' });
        const fg = Zen.el('input', { type: 'color', value: '#111827' });
        Zen.dialog({
          title: '条件格式',
          body: Zen.el('div', null, list,
            Zen.el('div', { style: { display: 'grid', gap: '10px' } },
              field('区域', rangeInp), field('单元格条件', whenSel), field('值', v1), field('上限', v2),
              Zen.el('div', { style: { display: 'flex', gap: '14px' } },
                Zen.el('label', null, 'Fill ', bg), Zen.el('label', null, 'Text ', fg)))),
          actions: [{ label: '关闭' }, { label: '添加规则', primary: true, onclick: close => {
            tab().rules = tab().rules || [];
            tab().rules.push({ range: rangeInp.value, when: whenSel.value, v1: v1.value, v2: v2.value, bg: bg.value, color: fg.value });
            Zen.markDirty(); renderGrid(); close();
          } }],
        });
      },
      freezeDialog() {
        const r = Zen.el('input', { type: 'number', min: '0', value: String(tab().frozenRows || 0), style: inpStyle });
        const c = Zen.el('input', { type: 'number', min: '0', value: String(tab().frozenCols || 0), style: inpStyle });
        Zen.dialog({
          title: '冻结窗格',
          body: Zen.el('div', { style: { display: 'grid', gap: '10px' } }, field('冻结行', r), field('冻结列', c)),
          actions: [{ label: '取消' }, { label: '应用', primary: true, onclick: close => {
            tab().frozenRows = Math.max(0, +r.value || 0);
            tab().frozenCols = Math.max(0, +c.value || 0);
            Zen.markDirty(); renderGrid(); close();
          } }],
        });
      },
      insertRow: () => { Zen.insertRows(tab(), S.r, 1); recalc(); renderGrid(); },
      insertCol: () => { Zen.insertCols(tab(), S.c, 1); recalc(); renderGrid(); },
      deleteRow: () => { Zen.deleteRows(tab(), S.r, 1); recalc(); renderGrid(); },
      deleteCol: () => { Zen.deleteCols(tab(), S.c, 1); recalc(); renderGrid(); },
    };
    const inpStyle = { padding: '7px 9px', border: '1px solid var(--line)', borderRadius: '7px', width: '100%', background: 'var(--bg)' };
    function field(label, node) {
      return Zen.el('label', { style: { display: 'grid', gap: '4px', fontSize: '12.5px', color: 'var(--ink-2)' } }, label, node);
    }

    /* ----- toolbar ----- */
    function refreshToolbar() {
      toolbar.textContent = '';
      const st = curStyle();
      const grp = (...kids) => Zen.el('span', { class: 'grp' }, ...kids);
      const tb = (label, title, onclick, on) => Zen.el('button', { class: 'tb' + (on ? ' on' : ''), title, onclick }, label);
      const colorInp = Zen.el('input', { type: 'color', value: st.color || '#111827', title: '文字颜色' });
      colorInp.addEventListener('input', () => applyStyle({ color: colorInp.value }));
      const bgInp = Zen.el('input', { type: 'color', value: st.bg || '#ffffff', title: '填充颜色' });
      bgInp.addEventListener('input', () => applyStyle({ bg: bgInp.value }));
      const fmtSel = Zen.el('select', { class: 'tb-sel', title: '数字格式' },
        [['auto', '自动'], ['number', '数字'], ['percent', '百分比'], ['currency', '货币'], ['date', '日期']]
          .map(([v, l]) => Zen.el('option', { value: v, selected: (st.format || 'auto') === v }, l)));
      fmtSel.addEventListener('change', () => applyStyle({ format: fmtSel.value === 'auto' ? null : fmtSel.value }));
      toolbar.append(
        grp(
          tb('B', '粗体', () => applyStyle({ bold: !st.bold }), st.bold),
          tb('I', '斜体', () => applyStyle({ italic: !st.italic }), st.italic),
          Zen.el('label', { class: 'tb' }, colorInp),
          Zen.el('label', { class: 'tb' }, bgInp),
        ),
        grp(
          tb('⇤', 'Align left', () => applyStyle({ align: null }), !st.align || st.align === 'left'),
          tb('↔', 'Align center', () => applyStyle({ align: 'center' }), st.align === 'center'),
          tb('⇥', 'Align right', () => applyStyle({ align: 'right' }), st.align === 'right'),
        ),
        grp(fmtSel),
        grp(
          tb('Σ', 'Sum the selection into the next cell', () => {
            const b = selBounds();
            const target = b.r2 + 1 < tab().rows ? [b.r2 + 1, b.c1] : [b.r2, b.c2 + 1];
            setRaw(target[0], target[1], '=SUM(' + colName(b.c1) + (b.r1 + 1) + ':' + colName(b.c1) + (b.r2 + 1) + ')');
            Zen.markDirty(); recalc(); renderGrid();
          }),
          tb('图表', '根据选区创建图表', () => Zen.sheetsApi.chartFromSelection()),
          tb('排序', '区域排序', () => Zen.sheetsApi.sortDialog()),
          tb('筛选', '筛选行', () => Zen.sheetsApi.filterDialog()),
          tb('条件格式', '条件格式', () => Zen.sheetsApi.condFormatDialog()),
          tb('冻结', '冻结窗格', () => Zen.sheetsApi.freezeDialog()),
        ),
        grp(
          tb('+行', '插入行', () => Zen.sheetsApi.insertRow()),
          tb('+列', '插入列', () => Zen.sheetsApi.insertCol()),
          tb('−行', '删除行', () => Zen.sheetsApi.deleteRow()),
          tb('−列', '删除列', () => Zen.sheetsApi.deleteCol()),
        ));
    }

    /* ----- tabs bar ----- */
    function renderTabs() {
      tabsBar.textContent = '';
      doc.sheets.forEach((t, i) => {
        const tabBtn = Zen.el('button', { class: 'tab' + (i === S.ti ? ' active' : '') }, t.name || 'Sheet' + (i + 1));
        tabBtn.addEventListener('click', () => { S.ti = i; S.r = S.c = S.r2 = S.c2 = 0; recalc(); renderGrid(); renderTabs(); refreshToolbar(); });
        tabBtn.addEventListener('dblclick', () => {
          const inp = Zen.el('input', { value: t.name, style: inpStyle });
          Zen.dialog({ title: '重命名工作表', body: inp, actions: [
            { label: '取消' },
            { label: '重命名', primary: true, onclick: close => { t.name = inp.value.trim() || t.name; Zen.markDirty(); recalc(); close(); renderTabs(); renderGrid(); } },
            { label: '删除工作表', onclick: close => {
              if (doc.sheets.length <= 1) { Zen.toast('A workbook needs at least one sheet'); return; }
              close();
              Zen.confirmDlg('Delete', 'Delete sheet “' + t.name + '”?', () => {
                doc.sheets.splice(i, 1);
                S.ti = Math.min(S.ti, doc.sheets.length - 1);
                Zen.markDirty(); recalc(); renderTabs(); renderGrid();
              });
            } },
          ] });
          setTimeout(() => { inp.focus(); inp.select(); }, 50);
        });
        tabsBar.append(tabBtn);
      });
      tabsBar.append(Zen.el('button', { class: 'tab', title: '添加工作表', onclick: () => {
        doc.sheets.push({ id: Zen.uid('t'), name: 'Sheet' + (doc.sheets.length + 1), rows: 100, cols: 26, colWidths: {}, cells: {} });
        S.ti = doc.sheets.length - 1;
        Zen.markDirty(); recalc(); renderTabs(); renderGrid();
      } }, '+'));
    }

    refreshToolbar();
    renderGrid();
    renderTabs();
    if (!mobile) scrollEl.focus();
    else if (_ui.r || _ui.c) requestAnimationFrame(() => tableEl.querySelector('td.sel')?.scrollIntoView({ block: 'nearest', inline: 'nearest' }));
  };
})();
