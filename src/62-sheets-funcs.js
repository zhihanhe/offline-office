/* Sheets: extended formula function library (Excel / Google Sheets parity for everyday use).
   Adds onto Zen.SheetFn.funcs from 60-sheets.js. */
(function () {
  const SF = Zen.SheetFn;
  const F = SF.funcs;
  const { ERR, isErr, isRange, toNum, toStr, flat, nums, matchCriteria, truthy } = SF;

  /* Functions that must receive raw (possibly-error) args: evalAst must consult this list
     instead of pre-propagating errors (wired by the engine, not here). */
  Zen.SheetLazyFuncs = ['IFNA', 'ISERROR', 'ISERR', 'ISNA', 'ISBLANK', 'ISNUMBER', 'ISTEXT', 'ISLOGICAL', 'IFS', 'SWITCH', 'CHOOSE'];

  /* ---------- shared helpers ---------- */
  const fix = x => (typeof x === 'number' && isFinite(x) ? +x.toPrecision(15) : x); // strip float noise
  const grid = v => isRange(v) ? v.cells : [[v]];
  const optN = (a, i, def) => a.length > i && a[i] !== '' && a[i] != null ? toNum(a[i]) : def;
  const firstErr = list => { for (const v of list) if (isErr(v)) return v; return null; };
  // n required numeric args -> array of numbers or error
  function reqN(a, n) {
    const out = [];
    for (let i = 0; i < n; i++) { const v = toNum(a[i]); if (isErr(v)) return v; out.push(v); }
    return out;
  }

  /* =============== math =============== */
  F.SUMPRODUCT = a => {
    const gs = a.map(grid);
    const R = gs[0].length, C = gs[0][0].length;
    for (const g of gs) if (g.length !== R || g[0].length !== C) return ERR('#VALUE!');
    let s = 0;
    for (let r = 0; r < R; r++) for (let c = 0; c < C; c++) {
      let p = 1;
      for (const g of gs) { const v = g[r][c]; if (isErr(v)) return v; p *= typeof v === 'number' ? v : 0; }
      s += p;
    }
    return fix(s);
  };
  F.SUMSQ = a => { const n = nums(a); return isErr(n) ? n : fix(n.reduce((x, y) => x + y * y, 0)); };
  F.PRODUCT = a => { const n = nums(a); return isErr(n) ? n : fix(n.reduce((x, y) => x * y, 1)); };
  F.QUOTIENT = a => { const v = reqN(a, 2); if (isErr(v)) return v; return v[1] === 0 ? ERR('#DIV/0!') : Math.trunc(v[0] / v[1]); };
  F.INT = a => { const n = toNum(a[0]); return isErr(n) ? n : Math.floor(n); };
  F.TRUNC = a => { const n = toNum(a[0]), d = optN(a, 1, 0); if (isErr(n)) return n; if (isErr(d)) return d; const k = Math.pow(10, Math.trunc(d)); return Math.trunc(fix(n * k)) / k; };
  F.SIGN = a => { const n = toNum(a[0]); return isErr(n) ? n : Math.sign(n); };
  F.EXP = a => { const n = toNum(a[0]); return isErr(n) ? n : Math.exp(n); };
  F.LN = a => { const n = toNum(a[0]); if (isErr(n)) return n; return n <= 0 ? ERR('#NUM!') : Math.log(n); };
  F.LOG = a => { const n = toNum(a[0]), b = optN(a, 1, 10); if (isErr(n)) return n; if (isErr(b)) return b; if (n <= 0 || b <= 0 || b === 1) return ERR('#NUM!'); return fix(Math.log(n) / Math.log(b)); };
  F.LOG10 = a => { const n = toNum(a[0]); if (isErr(n)) return n; return n <= 0 ? ERR('#NUM!') : fix(Math.log10(n)); };
  F.PI = () => Math.PI;
  F.RAND = () => Math.random();
  F.RANDBETWEEN = a => { const v = reqN(a, 2); if (isErr(v)) return v; const lo = Math.ceil(v[0]), hi = Math.floor(v[1]); return lo > hi ? ERR('#NUM!') : lo + Math.floor(Math.random() * (hi - lo + 1)); };
  F.CEILING = a => { // Excel CEILING.MATH-ish for the common cases; x>0 with sig<0 -> #NUM!
    const x = toNum(a[0]), s = optN(a, 1, 1);
    if (isErr(x)) return x; if (isErr(s)) return s;
    if (s === 0) return 0;
    if (x > 0 && s < 0) return ERR('#NUM!');
    return fix(Math.ceil(fix(x / s)) * s);
  };
  F.FLOOR = a => {
    const x = toNum(a[0]), s = optN(a, 1, 1);
    if (isErr(x)) return x; if (isErr(s)) return s;
    if (s === 0) return x === 0 ? 0 : ERR('#DIV/0!');
    if (x > 0 && s < 0) return ERR('#NUM!');
    return fix(Math.floor(fix(x / s)) * s);
  };
  F.ROUNDUP = a => { const n = toNum(a[0]), d = optN(a, 1, 0); if (isErr(n)) return n; if (isErr(d)) return d; const k = Math.pow(10, Math.trunc(d)); return Math.sign(n) * Math.ceil(fix(Math.abs(n) * k)) / k; };
  F.ROUNDDOWN = a => { const n = toNum(a[0]), d = optN(a, 1, 0); if (isErr(n)) return n; if (isErr(d)) return d; const k = Math.pow(10, Math.trunc(d)); return Math.sign(n) * Math.floor(fix(Math.abs(n) * k)) / k; };
  F.MROUND = a => { const v = reqN(a, 2); if (isErr(v)) return v; const [x, m] = v; if (m === 0) return 0; if (x * m < 0) return ERR('#NUM!'); return fix(Math.round(fix(x / m)) * m); };
  F.GCD = a => {
    const n = nums(a); if (isErr(n)) return n;
    if (n.some(x => x < 0)) return ERR('#NUM!');
    const g = (x, y) => y ? g(y, x % y) : x;
    return n.map(Math.trunc).reduce((x, y) => g(x, y), 0);
  };
  F.LCM = a => {
    const n = nums(a); if (isErr(n)) return n;
    if (n.some(x => x < 0)) return ERR('#NUM!');
    const g = (x, y) => y ? g(y, x % y) : x;
    return n.map(Math.trunc).reduce((x, y) => (x === 0 || y === 0) ? 0 : x / g(x, y) * y, 1);
  };
  // trig
  F.SIN = a => { const n = toNum(a[0]); return isErr(n) ? n : Math.sin(n); };
  F.COS = a => { const n = toNum(a[0]); return isErr(n) ? n : Math.cos(n); };
  F.TAN = a => { const n = toNum(a[0]); return isErr(n) ? n : Math.tan(n); };
  F.ASIN = a => { const n = toNum(a[0]); if (isErr(n)) return n; return Math.abs(n) > 1 ? ERR('#NUM!') : Math.asin(n); };
  F.ACOS = a => { const n = toNum(a[0]); if (isErr(n)) return n; return Math.abs(n) > 1 ? ERR('#NUM!') : Math.acos(n); };
  F.ATAN = a => { const n = toNum(a[0]); return isErr(n) ? n : Math.atan(n); };
  F.ATAN2 = a => { const v = reqN(a, 2); if (isErr(v)) return v; if (v[0] === 0 && v[1] === 0) return ERR('#DIV/0!'); return Math.atan2(v[1], v[0]); }; // Excel arg order (x, y)
  F.DEGREES = a => { const n = toNum(a[0]); return isErr(n) ? n : fix(n * 180 / Math.PI); };
  F.RADIANS = a => { const n = toNum(a[0]); return isErr(n) ? n : fix(n * Math.PI / 180); };

  /* ---- criteria families ---- */
  // pairs of (range, criteria) starting at a[start] -> boolean mask (or err); blank cells never match
  function ifsMask(a, start) {
    let len = null; const pairs = [];
    for (let i = start; i < a.length; i += 2) {
      if (!isRange(a[i]) || i + 1 >= a.length) return ERR('#VALUE!');
      const cells = flat(a[i]);
      if (len == null) len = cells.length; else if (cells.length !== len) return ERR('#VALUE!');
      const crit = toStr(a[i + 1]); if (isErr(crit)) return crit;
      pairs.push([cells, crit]);
    }
    if (len == null) return ERR('#VALUE!');
    const mask = Array(len).fill(true);
    for (const [cells, crit] of pairs)
      for (let i = 0; i < len; i++)
        if (mask[i]) { const v = cells[i]; mask[i] = v !== '' && v != null && !isErr(v) && matchCriteria(v, crit); }
    return mask;
  }
  function maskedNums(valRange, mask) {
    if (!isRange(valRange)) return ERR('#VALUE!');
    const vals = flat(valRange);
    if (vals.length !== mask.length) return ERR('#VALUE!');
    return vals.filter((v, i) => mask[i] && typeof v === 'number');
  }
  F.SUMIFS = a => { const m = ifsMask(a, 1); if (isErr(m)) return m; const n = maskedNums(a[0], m); return isErr(n) ? n : fix(n.reduce((x, y) => x + y, 0)); };
  F.COUNTIFS = a => { const m = ifsMask(a, 0); return isErr(m) ? m : m.filter(Boolean).length; };
  F.AVERAGEIF = a => {
    if (!isRange(a[0])) return ERR('#VALUE!');
    const crit = toStr(a[1]); if (isErr(crit)) return crit;
    const src = flat(a[0]);
    const avg = (a.length > 2 && isRange(a[2])) ? flat(a[2]) : src;
    const vals = [];
    src.forEach((v, i) => { if (v !== '' && v != null && !isErr(v) && matchCriteria(v, crit) && typeof avg[i] === 'number') vals.push(avg[i]); });
    return vals.length ? fix(vals.reduce((x, y) => x + y, 0) / vals.length) : ERR('#DIV/0!');
  };
  F.AVERAGEIFS = a => { const m = ifsMask(a, 1); if (isErr(m)) return m; const n = maskedNums(a[0], m); if (isErr(n)) return n; return n.length ? fix(n.reduce((x, y) => x + y, 0) / n.length) : ERR('#DIV/0!'); };
  F.MAXIFS = a => { const m = ifsMask(a, 1); if (isErr(m)) return m; const n = maskedNums(a[0], m); if (isErr(n)) return n; return n.length ? Math.max(...n) : 0; };
  F.MINIFS = a => { const m = ifsMask(a, 1); if (isErr(m)) return m; const n = maskedNums(a[0], m); if (isErr(n)) return n; return n.length ? Math.min(...n) : 0; };
  F.SUBTOTAL = a => { // no hidden-row awareness (deviation): 101-111 behave like 1-11
    const code = toNum(a[0]); if (isErr(code)) return code;
    const name = { 1: 'AVERAGE', 2: 'COUNT', 3: 'COUNTA', 4: 'MAX', 5: 'MIN', 6: 'PRODUCT', 7: 'STDEV', 8: 'STDEVP', 9: 'SUM', 10: 'VAR', 11: 'VARP' }[code > 100 ? code - 100 : code];
    return name ? F[name](a.slice(1)) : ERR('#VALUE!');
  };

  /* =============== statistical =============== */
  F.MEDIAN = a => {
    const n = nums(a); if (isErr(n)) return n;
    if (!n.length) return ERR('#NUM!');
    n.sort((x, y) => x - y);
    const m = n.length >> 1;
    return n.length % 2 ? n[m] : (n[m - 1] + n[m]) / 2;
  };
  F.MODE = a => {
    const n = nums(a); if (isErr(n)) return n;
    const count = new Map();
    let best = null, bc = 1;
    for (const v of n) { const c = (count.get(v) || 0) + 1; count.set(v, c); if (c > bc) { bc = c; best = v; } }
    return best == null ? ERR('#N/A') : best;
  };
  function variance(a, sample) {
    const n = nums(a); if (isErr(n)) return n;
    if (n.length < (sample ? 2 : 1)) return ERR('#DIV/0!');
    const m = n.reduce((x, y) => x + y, 0) / n.length;
    return n.reduce((x, y) => x + (y - m) * (y - m), 0) / (n.length - (sample ? 1 : 0));
  }
  F.VAR = a => fix(variance(a, true));
  F.VARP = a => fix(variance(a, false));
  F.STDEV = a => { const v = variance(a, true); return isErr(v) ? v : fix(Math.sqrt(v)); };
  F.STDEVP = a => { const v = variance(a, false); return isErr(v) ? v : fix(Math.sqrt(v)); };
  F.LARGE = a => { const n = nums([a[0]]); if (isErr(n)) return n; const k = toNum(a[1]); if (isErr(k)) return k; if (k < 1 || k > n.length) return ERR('#NUM!'); n.sort((x, y) => y - x); return n[k - 1]; };
  F.SMALL = a => { const n = nums([a[0]]); if (isErr(n)) return n; const k = toNum(a[1]); if (isErr(k)) return k; if (k < 1 || k > n.length) return ERR('#NUM!'); n.sort((x, y) => x - y); return n[k - 1]; };
  F.RANK = a => {
    const x = toNum(a[0]); if (isErr(x)) return x;
    const n = nums([a[1]]); if (isErr(n)) return n;
    const asc = a.length > 2 && truthy(a[2]);
    n.sort(asc ? (p, q) => p - q : (p, q) => q - p);
    const i = n.indexOf(x);
    return i < 0 ? ERR('#N/A') : i + 1;
  };
  F.PERCENTILE = a => { // PERCENTILE.INC (linear interpolation)
    const n = nums([a[0]]); if (isErr(n)) return n;
    const p = toNum(a[1]); if (isErr(p)) return p;
    if (!n.length || p < 0 || p > 1) return ERR('#NUM!');
    n.sort((x, y) => x - y);
    const k = p * (n.length - 1), f = Math.floor(k);
    return fix(k === f ? n[f] : n[f] + (n[f + 1] - n[f]) * (k - f));
  };
  F.QUARTILE = a => { const q = toNum(a[1]); if (isErr(q)) return q; if (q < 0 || q > 4) return ERR('#NUM!'); return F.PERCENTILE([a[0], q / 4]); };
  F.CORREL = a => {
    if (!isRange(a[0]) || !isRange(a[1])) return ERR('#VALUE!');
    const xs = flat(a[0]), ys = flat(a[1]);
    if (xs.length !== ys.length) return ERR('#N/A');
    const px = [], py = [];
    for (let i = 0; i < xs.length; i++) if (typeof xs[i] === 'number' && typeof ys[i] === 'number') { px.push(xs[i]); py.push(ys[i]); }
    if (px.length < 2) return ERR('#DIV/0!');
    const mx = px.reduce((x, y) => x + y, 0) / px.length, my = py.reduce((x, y) => x + y, 0) / py.length;
    let cov = 0, vx = 0, vy = 0;
    for (let i = 0; i < px.length; i++) { cov += (px[i] - mx) * (py[i] - my); vx += (px[i] - mx) ** 2; vy += (py[i] - my) ** 2; }
    return vx === 0 || vy === 0 ? ERR('#DIV/0!') : fix(cov / Math.sqrt(vx * vy));
  };
  F.COUNTBLANK = a => a.reduce((acc, x) => acc + flat(x).filter(v => v === '' || v == null).length, 0);
  F.AVERAGEA = a => { // text counts as 0, TRUE as 1; blanks skipped
    const vals = [];
    for (const x of a) for (const v of flat(x)) {
      if (isErr(v)) return v;
      if (v === '' || v == null) continue;
      vals.push(typeof v === 'number' ? v : typeof v === 'boolean' ? (v ? 1 : 0) : 0);
    }
    return vals.length ? fix(vals.reduce((x, y) => x + y, 0) / vals.length) : ERR('#DIV/0!');
  };

  /* =============== text =============== */
  F.VALUE = a => {
    let n = toNum(a[0]);
    if (!isErr(n)) return n;
    const s = String(a[0]).trim();
    n = toNum(s.replace(/[$,]/g, ''));
    if (!isErr(n)) return n;
    const d = toSerial(s); // ISO date text -> serial number (Excel semantics)
    if (!isErr(d)) return d;
    const m = /^(\d{1,2}):(\d{2})(?::(\d{2}))?$/.exec(s);
    if (m) return (+m[1] * 3600 + +m[2] * 60 + (+m[3] || 0)) / 86400;
    return ERR('#VALUE!');
  };
  F.FIND = a => { // case-sensitive, no wildcards
    const what = toStr(a[0]), where = toStr(a[1]); if (isErr(what)) return what; if (isErr(where)) return where;
    const st = optN(a, 2, 1); if (isErr(st)) return st;
    if (st < 1) return ERR('#VALUE!');
    const i = where.indexOf(what, st - 1);
    return i < 0 ? ERR('#VALUE!') : i + 1;
  };
  F.SEARCH = a => { // case-insensitive, ? and * wildcards, ~ escapes
    const what = toStr(a[0]), where = toStr(a[1]); if (isErr(what)) return what; if (isErr(where)) return where;
    const st = optN(a, 2, 1); if (isErr(st)) return st;
    if (st < 1) return ERR('#VALUE!');
    let re = '';
    for (let i = 0; i < what.length; i++) {
      const c = what[i];
      if (c === '~' && i + 1 < what.length) { re += what[++i].replace(/[.*+?^${}()|[\]\\]/g, '\\$&'); }
      else if (c === '*') re += '[\\s\\S]*';
      else if (c === '?') re += '[\\s\\S]';
      else re += c.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    }
    const i = where.slice(st - 1).search(new RegExp(re, 'i'));
    return i < 0 ? ERR('#VALUE!') : st + i;
  };
  F.SUBSTITUTE = a => {
    const s = toStr(a[0]), old = toStr(a[1]), rep = toStr(a[2]);
    const e = firstErr([s, old, rep]); if (e) return e;
    if (old === '') return s;
    if (a.length > 3) {
      const n = toNum(a[3]); if (isErr(n)) return n;
      if (n < 1) return ERR('#VALUE!');
      let i = -1;
      for (let k = 0; k < n; k++) { i = s.indexOf(old, i + 1); if (i < 0) return s; }
      return s.slice(0, i) + rep + s.slice(i + old.length);
    }
    return s.split(old).join(rep);
  };
  F.REPLACE = a => {
    const s = toStr(a[0]); if (isErr(s)) return s;
    const st = toNum(a[1]), n = toNum(a[2]); if (isErr(st)) return st; if (isErr(n)) return n;
    const rep = toStr(a[3]); if (isErr(rep)) return rep;
    if (st < 1 || n < 0) return ERR('#VALUE!');
    return s.slice(0, st - 1) + rep + s.slice(st - 1 + n);
  };
  F.REPT = a => { const s = toStr(a[0]); if (isErr(s)) return s; const n = toNum(a[1]); if (isErr(n)) return n; if (n < 0 || s.length * Math.trunc(n) > 32767) return ERR('#VALUE!'); return s.repeat(Math.trunc(n)); };
  F.PROPER = a => { const s = toStr(a[0]); return isErr(s) ? s : s.toLowerCase().replace(/(^|[^a-z])([a-z])/gi, (m, p, c) => p + c.toUpperCase()); };
  F.EXACT = a => { const x = toStr(a[0]), y = toStr(a[1]); if (isErr(x)) return x; if (isErr(y)) return y; return x === y; };
  F.TEXTJOIN = a => {
    const d = toStr(a[0]); if (isErr(d)) return d;
    if (isErr(a[1])) return a[1];
    const skip = truthy(a[1]);
    const parts = [];
    for (const x of a.slice(2)) for (const v of flat(x)) {
      if (isErr(v)) return v;
      const s = toStr(v);
      if (!(skip && s === '')) parts.push(s);
    }
    return parts.join(d);
  };
  F.SPLIT = a => { // returns a row range; only the top-left value displays until spilling exists
    const s = toStr(a[0]), d = toStr(a[1]); if (isErr(s)) return s; if (isErr(d)) return d;
    if (d === '') return ERR('#VALUE!');
    const each = a.length > 2 ? truthy(a[2]) : true; // GSheets default: split on each delimiter char
    const removeEmpty = a.length > 3 ? truthy(a[3]) : true;
    let parts;
    if (each) parts = s.split(new RegExp('[' + d.replace(/[.*+?^${}()|[\]\\\-]/g, '\\$&') + ']'));
    else parts = s.split(d);
    if (removeEmpty) parts = parts.filter(p => p !== '');
    if (!parts.length) parts = [''];
    return { cells: [parts.map(p => /^[-+]?(\d+\.?\d*|\.\d+)([eE][+-]?\d+)?$/.test(p.trim()) ? parseFloat(p) : p)] };
  };
  F.CHAR = a => { const n = toNum(a[0]); if (isErr(n)) return n; const k = Math.trunc(n); return k < 1 || k > 255 ? ERR('#VALUE!') : String.fromCharCode(k); };
  F.CODE = a => { const s = toStr(a[0]); if (isErr(s)) return s; return s ? s.charCodeAt(0) : ERR('#VALUE!'); };
  F.UNICHAR = a => { const n = toNum(a[0]); if (isErr(n)) return n; const k = Math.trunc(n); if (k < 1 || k > 0x10FFFF) return ERR('#VALUE!'); try { return String.fromCodePoint(k); } catch (e) { return ERR('#VALUE!'); } };
  F.UNICODE = a => { const s = toStr(a[0]); if (isErr(s)) return s; return s ? s.codePointAt(0) : ERR('#VALUE!'); };
  F.CLEAN = a => { const s = toStr(a[0]); return isErr(s) ? s : s.replace(/[\x00-\x1F\x7F]/g, ''); };
  F.T = a => typeof a[0] === 'string' ? a[0] : '';
  F.NUMBERVALUE = a => {
    let s = toStr(a[0]); if (isErr(s)) return s;
    if (s.trim() === '') return 0;
    const dec = a.length > 1 ? toStr(a[1]) : '.', grp = a.length > 2 ? toStr(a[2]) : ',';
    if (isErr(dec)) return dec; if (isErr(grp)) return grp;
    if (!dec) return ERR('#VALUE!');
    let pct = 0;
    s = s.replace(/\s+/g, '');
    while (s.endsWith('%')) { pct++; s = s.slice(0, -1); }
    s = s.split(grp[0]).join('').split(dec[0]).join('.');
    if (!/^[-+]?(\d+\.?\d*|\.\d+)([eE][+-]?\d+)?$/.test(s)) return ERR('#VALUE!');
    return fix(parseFloat(s) / Math.pow(100, pct));
  };
  F.TEXT = a => {
    const fmt = toStr(a[1]); if (isErr(fmt)) return fmt;
    if (isErr(a[0])) return a[0];
    // date pattern: y/m/d tokens, no digit placeholders
    if (/[ymd]/i.test(fmt) && !/[#0]/.test(fmt)) {
      const s = toSerial(a[0]); if (isErr(s)) return s;
      const d = serialDate(s);
      const MN = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
      const DN = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
      return fmt.toLowerCase().replace(/yyyy|yy|mmmm|mmm|mm|m|dddd|ddd|dd|d/g, t => {
        switch (t) {
          case 'yyyy': return String(d.getUTCFullYear());
          case 'yy': return String(d.getUTCFullYear() % 100).padStart(2, '0');
          case 'mmmm': return MN[d.getUTCMonth()];
          case 'mmm': return MN[d.getUTCMonth()].slice(0, 3);
          case 'mm': return String(d.getUTCMonth() + 1).padStart(2, '0');
          case 'm': return String(d.getUTCMonth() + 1);
          case 'dddd': return DN[d.getUTCDay()];
          case 'ddd': return DN[d.getUTCDay()].slice(0, 3);
          case 'dd': return String(d.getUTCDate()).padStart(2, '0');
          case 'd': return String(d.getUTCDate());
        }
        return t;
      });
    }
    // numeric pattern: supports 0 # , . % $ (subset of Excel masks)
    let n = toNum(a[0]); if (isErr(n)) return n;
    const maskM = fmt.match(/[#0][#0,]*(?:\.[#0]+)?|\.[#0]+/);
    if (!maskM) return ERR('#VALUE!');
    const mask = maskM[0];
    if (fmt.includes('%')) n *= 100;
    const dotI = mask.indexOf('.');
    const decMask = dotI < 0 ? '' : mask.slice(dotI + 1);
    const intMask = dotI < 0 ? mask : mask.slice(0, dotI);
    const minInt = (intMask.match(/0/g) || []).length;
    const neg = n < 0; n = Math.abs(n);
    let [ip, fp] = n.toFixed(decMask.length).split('.');
    while (ip.length < minInt) ip = '0' + ip;
    if (intMask.includes(',')) ip = ip.replace(/\B(?=(\d{3})+(?!\d))/g, ',');
    if (fp && decMask.includes('#')) { // trim optional trailing zeros
      const min = (decMask.match(/0/g) || []).length;
      while (fp.length > min && fp.endsWith('0')) fp = fp.slice(0, -1);
    }
    return (neg ? '-' : '') + fmt.replace(mask, fp ? ip + '.' + fp : ip);
  };

  /* =============== date/time ===============
     Cells hold dates as ISO strings ("2026-08-05"), but Excel-style serial numbers may also
     appear (e.g. from imports or VALUE()). All date functions therefore ACCEPT either form;
     date-PRODUCING functions return ISO strings (what the app renders), while numeric
     results (DATEVALUE, DAYS, TIME fractions...) stay numbers. Serial epoch is 1899-12-30
     (the common convention; the fictional 1900-02-29 of serials < 61 is not reproduced). */
  const DAY_MS = 86400000, EPOCH = Date.UTC(1899, 11, 30);
  const dserial = (y, mo, d) => Math.round((Date.UTC(y, mo - 1, d) - EPOCH) / DAY_MS);
  const serialDate = n => new Date(EPOCH + Math.floor(n) * DAY_MS);
  const iso = n => serialDate(n).toISOString().slice(0, 10);
  function toSerial(v) { // ISO string | serial number | m/d/yyyy -> serial (fractional part = time)
    if (typeof v === 'number') return v;
    if (typeof v !== 'string') return ERR('#VALUE!');
    const s = v.trim();
    let m = /^(\d{4})-(\d{1,2})-(\d{1,2})(?:[ T](\d{1,2}):(\d{1,2})(?::(\d{1,2}))?)?$/.exec(s);
    if (m) return dserial(+m[1], +m[2], +m[3]) + (m[4] ? (+m[4] * 3600 + +m[5] * 60 + (+m[6] || 0)) / 86400 : 0);
    m = /^(\d{1,2})\/(\d{1,2})\/(\d{4})$/.exec(s);
    if (m) return dserial(+m[3], +m[1], +m[2]);
    if (/^[-+]?\d+(\.\d+)?$/.test(s)) return parseFloat(s);
    return ERR('#VALUE!');
  }
  const dparts = n => { const d = serialDate(n); return { y: d.getUTCFullYear(), m: d.getUTCMonth() + 1, d: d.getUTCDate() }; };
  const daysInMonth = (y, m) => new Date(Date.UTC(y, m, 0)).getUTCDate();
  const addMonths = (y, m, d, k) => { const t = y * 12 + (m - 1) + k, ny = Math.floor(t / 12), nm = t - ny * 12 + 1; return dserial(ny, nm, Math.min(d, daysInMonth(ny, nm))); };
  function timeFrac(v) {
    if (typeof v === 'number') return v - Math.floor(v);
    const m = /(\d{1,2}):(\d{1,2})(?::(\d{1,2}))?/.exec(String(v));
    if (m) return ((+m[1] % 24) * 3600 + +m[2] * 60 + (+m[3] || 0)) / 86400;
    const s = toSerial(v);
    return isErr(s) ? s : s - Math.floor(s);
  }
  const timeParts = v => { const f = timeFrac(v); if (isErr(f)) return f; const secs = Math.round(f * 86400) % 86400; return { h: Math.floor(secs / 3600), m: Math.floor(secs / 60) % 60, s: secs % 60 }; };
  const datePart = (a, get) => { const s = toSerial(a[0]); return isErr(s) ? s : get(dparts(s)); };

  F.DATE = a => { const v = reqN(a, 3); if (isErr(v)) return v; let [y, m, d] = v.map(Math.trunc); if (y >= 0 && y < 1900) y += 1900; return iso(dserial(y, m, d)); };
  F.TIME = a => { const v = reqN(a, 3); if (isErr(v)) return v; const t = v[0] * 3600 + v[1] * 60 + v[2]; return t < 0 ? ERR('#NUM!') : fix((t / 86400) % 1); }; // fraction of a day (Excel semantics)
  F.YEAR = a => datePart(a, p => p.y);
  F.MONTH = a => datePart(a, p => p.m);
  F.DAY = a => datePart(a, p => p.d);
  F.HOUR = a => { const t = timeParts(a[0]); return isErr(t) ? t : t.h; };
  F.MINUTE = a => { const t = timeParts(a[0]); return isErr(t) ? t : t.m; };
  F.SECOND = a => { const t = timeParts(a[0]); return isErr(t) ? t : t.s; };
  F.WEEKDAY = a => {
    const s = toSerial(a[0]); if (isErr(s)) return s;
    const type = optN(a, 1, 1); if (isErr(type)) return type;
    const dow = serialDate(s).getUTCDay(); // Sun=0
    if (type === 1) return dow + 1;
    if (type === 2) return ((dow + 6) % 7) + 1;
    if (type === 3) return (dow + 6) % 7;
    return ERR('#NUM!');
  };
  F.WEEKNUM = a => {
    const s = toSerial(a[0]); if (isErr(s)) return s;
    const type = optN(a, 1, 1); if (isErr(type)) return type;
    const p = dparts(s), jan1 = dserial(p.y, 1, 1);
    const jd = serialDate(jan1).getUTCDay(); // Sun=0
    const start = type === 2 || type === 21 ? (jd + 6) % 7 : jd; // week starts Mon for type 2
    return Math.floor((Math.floor(s) - jan1 + start) / 7) + 1;
  };
  F.EOMONTH = a => { const s = toSerial(a[0]); if (isErr(s)) return s; const k = toNum(a[1]); if (isErr(k)) return k; const p = dparts(s); const t = addMonths(p.y, p.m, 1, Math.trunc(k) + 1); return iso(t - 1); };
  F.EDATE = a => { const s = toSerial(a[0]); if (isErr(s)) return s; const k = toNum(a[1]); if (isErr(k)) return k; const p = dparts(s); return iso(addMonths(p.y, p.m, p.d, Math.trunc(k))); };
  F.DAYS = a => { const e = toSerial(a[0]), s = toSerial(a[1]); if (isErr(e)) return e; if (isErr(s)) return s; return Math.floor(e) - Math.floor(s); };
  F.DATEVALUE = a => { const s = toSerial(toStr(a[0])); return isErr(s) ? s : Math.floor(s); }; // returns a serial number (Excel semantics)
  F.TIMEVALUE = a => { const f = timeFrac(toStr(a[0])); return isErr(f) ? f : fix(f); };
  F.DATEDIF = a => {
    const s1 = toSerial(a[0]), s2 = toSerial(a[1]);
    if (isErr(s1)) return s1; if (isErr(s2)) return s2;
    if (s1 > s2) return ERR('#NUM!');
    const u = toStr(a[2]); if (isErr(u)) return u;
    const p1 = dparts(s1), p2 = dparts(s2);
    let months = (p2.y - p1.y) * 12 + p2.m - p1.m;
    if (p2.d < p1.d) months--;
    const years = Math.floor(months / 12);
    switch (u.toUpperCase()) {
      case 'D': return Math.floor(s2) - Math.floor(s1);
      case 'M': return months;
      case 'Y': return years;
      case 'YM': return months - years * 12;
      case 'MD': return Math.floor(s2) - addMonths(p1.y, p1.m, p1.d, months);
      case 'YD': return Math.floor(s2) - addMonths(p1.y, p1.m, p1.d, years * 12);
    }
    return ERR('#NUM!');
  };
  function holidaySet(arg) {
    const set = new Set();
    if (arg !== undefined) for (const v of flat(arg)) { if (v === '' || v == null) continue; const s = toSerial(v); if (isErr(s)) return s; set.add(Math.floor(s)); }
    return set;
  }
  const isWorkday = (s, hol) => { const d = serialDate(s).getUTCDay(); return d !== 0 && d !== 6 && !hol.has(s); };
  F.NETWORKDAYS = a => {
    const s1 = toSerial(a[0]), s2 = toSerial(a[1]);
    if (isErr(s1)) return s1; if (isErr(s2)) return s2;
    const hol = holidaySet(a[2]); if (isErr(hol)) return hol;
    const lo = Math.floor(Math.min(s1, s2)), hi = Math.floor(Math.max(s1, s2));
    let c = 0;
    for (let d = lo; d <= hi; d++) if (isWorkday(d, hol)) c++;
    return s1 <= s2 ? c : -c;
  };
  F.WORKDAY = a => {
    const s = toSerial(a[0]); if (isErr(s)) return s;
    let d = toNum(a[1]); if (isErr(d)) return d;
    d = Math.trunc(d);
    const hol = holidaySet(a[2]); if (isErr(hol)) return hol;
    let cur = Math.floor(s);
    const step = d > 0 ? 1 : -1;
    while (d !== 0) { cur += step; if (isWorkday(cur, hol)) d -= step; }
    return iso(cur);
  };

  /* =============== lookup / reference =============== */
  F.INDEX = a => {
    if (!isRange(a[0])) return ERR('#VALUE!');
    const g = a[0].cells;
    let r = toNum(a[1]); if (isErr(r)) return r;
    let c = a.length > 2 ? toNum(a[2]) : null; if (isErr(c)) return c;
    if (c == null) { if (g.length === 1) { c = r; r = 1; } else c = 1; } // single-row range: one index = column
    r = Math.trunc(r); c = Math.trunc(c);
    if (r === 0) return { cells: g.map(row => [row[c - 1]]) };
    if (c === 0) return g[r - 1] ? { cells: [g[r - 1]] } : ERR('#REF!');
    const row = g[r - 1];
    return row && row[c - 1] !== undefined ? row[c - 1] : ERR('#REF!');
  };
  F.MATCH = a => {
    const key = a[0];
    if (!isRange(a[1])) return ERR('#VALUE!');
    const arr = flat(a[1]);
    const type = optN(a, 2, 1); if (isErr(type)) return type;
    const cmp = v => (typeof v === 'number' && typeof key === 'number') ? v - key : String(v).toLowerCase().localeCompare(String(key).toLowerCase());
    if (type === 0) {
      for (let i = 0; i < arr.length; i++) if (!isErr(arr[i]) && arr[i] !== '' && cmp(arr[i]) === 0) return i + 1;
      return ERR('#N/A');
    }
    let best = -1;
    for (let i = 0; i < arr.length; i++) {
      const v = arr[i];
      if (isErr(v) || v === '' || v == null) continue;
      const c = cmp(v);
      if (type > 0) { if (c <= 0) best = i; else break; }
      else { if (c >= 0) best = i; else break; }
    }
    return best < 0 ? ERR('#N/A') : best + 1;
  };
  F.XLOOKUP = a => {
    const key = a[0];
    if (!isRange(a[1]) || !isRange(a[2])) return ERR('#VALUE!');
    const look = flat(a[1]);
    const mode = optN(a, 4, 0); if (isErr(mode)) return mode;
    const cmp = v => (typeof v === 'number' && typeof key === 'number') ? v - key : String(v).toLowerCase().localeCompare(String(key).toLowerCase());
    let idx = -1, bestV = null;
    for (let i = 0; i < look.length; i++) {
      const v = look[i];
      if (isErr(v) || v === '' || v == null) continue;
      const c = cmp(v);
      if (c === 0) { idx = i; break; }
      if (mode === -1 && c < 0 && (bestV == null || cmp(bestV) < c)) { idx = i; bestV = v; }
      if (mode === 1 && c > 0 && (bestV == null || cmp(bestV) > c)) { idx = i; bestV = v; }
    }
    if (idx < 0) return a.length > 3 ? a[3] : ERR('#N/A');
    const rg = a[2].cells;
    if (rg.length === look.length) return rg[idx].length > 1 ? { cells: [rg[idx]] } : rg[idx][0]; // column-wise lookup
    const ret = flat(a[2]);
    return idx < ret.length ? ret[idx] : ERR('#REF!');
  };
  F.HLOOKUP = a => {
    const key = a[0]; if (isErr(key)) return key;
    if (!isRange(a[1])) return ERR('#VALUE!');
    const rowI = toNum(a[2]); if (isErr(rowI)) return rowI;
    const exact = a.length > 3 ? !truthy(a[3]) : false;
    const g = a[1].cells, top = g[0];
    let best = -1;
    for (let c = 0; c < top.length; c++) {
      const v = top[c];
      if (exact) {
        if ((typeof v === 'number' && typeof key === 'number') ? v === key : String(v).toLowerCase() === String(key).toLowerCase()) { best = c; break; }
      } else {
        const cmp = (typeof v === 'number' && typeof key === 'number') ? v - key : String(v).localeCompare(String(key));
        if (cmp <= 0) best = c; else break;
      }
    }
    if (best < 0) return ERR('#N/A');
    const row = g[rowI - 1];
    return row && row[best] !== undefined ? row[best] : ERR('#REF!');
  };
  F.CHOOSE = a => { // lazy: unchosen args may be errors
    const i = toNum(a[0]); if (isErr(i)) return i;
    const k = Math.trunc(i);
    return k < 1 || k >= a.length ? ERR('#VALUE!') : a[k];
  };
  F.OFFSET = a => { // limited: operates within the given range only; default 1x1 result
    if (!isRange(a[0])) return ERR('#VALUE!');
    const g = a[0].cells;
    const r0 = toNum(a[1]), c0 = toNum(a[2]); if (isErr(r0)) return r0; if (isErr(c0)) return c0;
    const h = optN(a, 3, 1), w = optN(a, 4, 1); if (isErr(h)) return h; if (isErr(w)) return w;
    if (h < 1 || w < 1 || r0 < 0 || c0 < 0 || r0 + h > g.length || c0 + w > g[0].length) return ERR('#REF!');
    const out = [];
    for (let r = 0; r < h; r++) out.push(g[r0 + r].slice(c0, c0 + w));
    return h === 1 && w === 1 ? out[0][0] : { cells: out };
  };
  F.TRANSPOSE = a => { const g = grid(a[0]); return { cells: g[0].map((_, c) => g.map(row => row[c])) }; };
  F.UNIQUE = a => { // unique rows
    if (!isRange(a[0])) return a[0];
    const seen = new Set(), out = [];
    for (const row of a[0].cells) { const k = JSON.stringify(row); if (!seen.has(k)) { seen.add(k); out.push(row); } }
    return { cells: out };
  };
  F.SORT = a => { // SORT(range, [sortColumn=1], [ascending=TRUE]); stable, numbers before text
    if (!isRange(a[0])) return a[0];
    const col = optN(a, 1, 1); if (isErr(col)) return col;
    const asc = a.length > 2 ? truthy(a[2]) : true;
    const c = Math.trunc(col) - 1;
    if (c < 0 || c >= a[0].cells[0].length) return ERR('#VALUE!');
    const rows = a[0].cells.map((row, i) => [row, i]);
    rows.sort((p, q) => {
      const x = p[0][c], y = q[0][c];
      let cmp;
      if (typeof x === 'number' && typeof y === 'number') cmp = x - y;
      else if (typeof x === 'number') cmp = -1;
      else if (typeof y === 'number') cmp = 1;
      else cmp = String(x).toLowerCase().localeCompare(String(y).toLowerCase());
      return (asc ? cmp : -cmp) || p[1] - q[1];
    });
    return { cells: rows.map(r => r[0]) };
  };
  F.FILTER = a => { // condition must be a precomputed range of booleans (engine has no array arithmetic)
    if (!isRange(a[0]) || !isRange(a[1])) return ERR('#VALUE!');
    const g = a[0].cells, cond = flat(a[1]);
    const e = firstErr(cond); if (e) return e;
    if (cond.length === g.length) {
      const out = g.filter((_, i) => truthy(cond[i]));
      return out.length ? { cells: out } : ERR('#N/A');
    }
    if (cond.length === g[0].length) {
      const keep = cond.map(truthy);
      if (!keep.some(Boolean)) return ERR('#N/A');
      return { cells: g.map(row => row.filter((_, c) => keep[c])) };
    }
    return ERR('#VALUE!');
  };
  /* ROW/COLUMN deviation: functions receive evaluated values, not references, so the absolute
     coordinates are unrecoverable. With a range arg these return 1-based RELATIVE indices;
     with no arg they return #VALUE!. */
  F.ROW = a => a.length && isRange(a[0]) ? { cells: a[0].cells.map((_, r) => [r + 1]) } : ERR('#VALUE!');
  F.COLUMN = a => a.length && isRange(a[0]) ? { cells: [a[0].cells[0].map((_, c) => c + 1)] } : ERR('#VALUE!');
  F.ROWS = a => grid(a[0]).length;
  F.COLUMNS = a => grid(a[0])[0].length;
  F.ARRAYFORMULA = a => a[0]; // pass-through
  F.FLATTEN = a => {
    const out = [];
    for (const x of a) for (const v of flat(x)) out.push([v]);
    return { cells: out.length ? out : [['']] };
  };

  /* =============== logical / info =============== */
  F.IFS = a => { // lazy list member: sees raw errors; error in a reached condition propagates
    for (let i = 0; i + 1 < a.length; i += 2) {
      if (isErr(a[i])) return a[i];
      if (truthy(a[i])) return a[i + 1];
    }
    return a.length % 2 ? ERR('#VALUE!') : ERR('#N/A');
  };
  F.SWITCH = a => { // lazy list member
    const x = a[0]; if (isErr(x)) return x;
    const eq = (p, q) => (typeof p === 'number' && typeof q === 'number') ? p === q : String(p).toLowerCase() === String(q).toLowerCase();
    let i = 1;
    for (; i + 1 < a.length; i += 2) {
      if (isErr(a[i])) return a[i];
      if (eq(x, a[i])) return a[i + 1];
    }
    return i < a.length ? a[i] : ERR('#N/A');
  };
  F.XOR = a => {
    let c = 0;
    for (const x of a) for (const v of flat(x)) { if (isErr(v)) return v; if (truthy(v)) c++; }
    return c % 2 === 1;
  };
  F.IFNA = a => isErr(a[0]) ? (a[0].err === '#N/A' ? (a.length > 1 ? a[1] : '') : a[0]) : a[0];
  F.ISERROR = a => !!isErr(a[0]);
  F.ISERR = a => !!isErr(a[0]) && a[0].err !== '#N/A';
  F.ISNA = a => !!isErr(a[0]) && a[0].err === '#N/A';
  F.ISBLANK = a => a[0] === '' || a[0] == null; // blank cells evaluate to ''
  F.ISNUMBER = a => typeof a[0] === 'number';
  F.ISTEXT = a => typeof a[0] === 'string' && a[0] !== ''; // '' means blank cell here, not empty text
  F.ISLOGICAL = a => typeof a[0] === 'boolean';
  F.ISEVEN = a => { const n = toNum(a[0]); return isErr(n) ? n : Math.trunc(n) % 2 === 0; };
  F.ISODD = a => { const n = toNum(a[0]); return isErr(n) ? n : Math.abs(Math.trunc(n)) % 2 === 1; };
  F.NA = () => ERR('#N/A');
  F.N = a => typeof a[0] === 'number' ? a[0] : a[0] === true ? 1 : 0;
  // NOTE: the parser turns bare TRUE/FALSE into literals BEFORE the call check, so
  // "=TRUE()" cannot parse; these entries exist only for completeness.
  F.TRUE = () => true;
  F.FALSE = () => false;

  /* =============== financial ===============
     Sign convention matches Excel: cash paid out is negative. */
  function fvOf(rate, nper, pmt, pv, type) { // future balance (negated FV)
    if (rate === 0) return pv + pmt * nper;
    const k = Math.pow(1 + rate, nper);
    return pv * k + pmt * (1 + rate * type) * (k - 1) / rate;
  }
  F.PMT = a => {
    const v = reqN(a, 3); if (isErr(v)) return v;
    const [r, n, pv] = v, fv = optN(a, 3, 0), type = optN(a, 4, 0);
    if (isErr(fv)) return fv; if (isErr(type)) return type;
    if (n === 0) return ERR('#NUM!');
    if (r === 0) return fix(-(pv + fv) / n);
    const k = Math.pow(1 + r, n);
    return fix(-(pv * k + fv) * r / ((k - 1) * (1 + r * type)));
  };
  F.FV = a => {
    const v = reqN(a, 3); if (isErr(v)) return v;
    const [r, n, pmt] = v, pv = optN(a, 3, 0), type = optN(a, 4, 0);
    if (isErr(pv)) return pv; if (isErr(type)) return type;
    return fix(-fvOf(r, n, pmt, pv, type));
  };
  F.PV = a => {
    const v = reqN(a, 3); if (isErr(v)) return v;
    const [r, n, pmt] = v, fv = optN(a, 3, 0), type = optN(a, 4, 0);
    if (isErr(fv)) return fv; if (isErr(type)) return type;
    if (r === 0) return fix(-(fv + pmt * n));
    const k = Math.pow(1 + r, n);
    return fix(-(fv + pmt * (1 + r * type) * (k - 1) / r) / k);
  };
  F.NPER = a => {
    const v = reqN(a, 3); if (isErr(v)) return v;
    const [r, pmt, pv] = v, fv = optN(a, 3, 0), type = optN(a, 4, 0);
    if (isErr(fv)) return fv; if (isErr(type)) return type;
    if (r === 0) return pmt === 0 ? ERR('#NUM!') : fix(-(pv + fv) / pmt);
    const x = pmt * (1 + r * type) / r;
    const num = (x - fv) / (pv + x);
    if (num <= 0 || pv + x === 0) return ERR('#NUM!');
    return fix(Math.log(num) / Math.log(1 + r));
  };
  F.RATE = a => { // Newton with numeric derivative, bounded iterations
    const v = reqN(a, 3); if (isErr(v)) return v;
    const [n, pmt, pv] = v, fv = optN(a, 3, 0), type = optN(a, 4, 0), guess = optN(a, 5, 0.1);
    if (isErr(fv)) return fv; if (isErr(type)) return type; if (isErr(guess)) return guess;
    const f = r => fvOf(r, n, pmt, pv, type) + fv;
    let r = guess;
    for (let i = 0; i < 100; i++) {
      const y = f(r);
      if (Math.abs(y) < 1e-8) return fix(r);
      const dy = (f(r + 1e-6) - y) / 1e-6;
      if (dy === 0 || !isFinite(dy)) return ERR('#NUM!');
      let r2 = r - y / dy;
      if (r2 <= -1) r2 = (r - 1) / 2; // stay above -100%
      if (Math.abs(r2 - r) < 1e-12) { r = r2; break; }
      r = r2;
    }
    return Math.abs(f(r)) < 1e-6 ? fix(r) : ERR('#NUM!');
  };
  F.NPV = a => {
    const r = toNum(a[0]); if (isErr(r)) return r;
    if (r <= -1) return ERR('#NUM!');
    const vals = nums(a.slice(1)); if (isErr(vals)) return vals;
    return fix(vals.reduce((s, v, i) => s + v / Math.pow(1 + r, i + 1), 0));
  };
  F.IRR = a => { // Newton then bisection fallback, bounded; #NUM! if no sign change / no convergence
    const cf = nums([a[0]]); if (isErr(cf)) return cf;
    if (!cf.some(v => v > 0) || !cf.some(v => v < 0)) return ERR('#NUM!');
    const f = r => cf.reduce((s, v, i) => s + v / Math.pow(1 + r, i), 0);
    let r = optN(a, 1, 0.1); if (isErr(r)) return r;
    for (let i = 0; i < 100; i++) {
      const y = f(r);
      if (Math.abs(y) < 1e-8) return fix(r);
      const dy = (f(r + 1e-7) - y) / 1e-7;
      if (dy === 0 || !isFinite(dy)) break;
      const r2 = r - y / dy;
      if (r2 <= -1 || !isFinite(r2)) break;
      r = r2;
    }
    if (Math.abs(f(r)) < 1e-8) return fix(r);
    // bisection: scan (-0.9999, 10] for a sign change
    let lo = -0.9999, flo = f(lo), hi = null;
    for (let x = lo + 0.05; x <= 10.0001; x += 0.05) {
      const fx = f(x);
      if (isFinite(fx) && flo * fx <= 0) { hi = x; break; }
      lo = x; flo = fx;
    }
    if (hi == null) return ERR('#NUM!');
    for (let i = 0; i < 200; i++) {
      const mid = (lo + hi) / 2, fm = f(mid);
      if (Math.abs(fm) < 1e-10) return fix(mid);
      if (flo * fm <= 0) hi = mid; else { lo = mid; flo = fm; }
    }
    return fix((lo + hi) / 2);
  };
})();
