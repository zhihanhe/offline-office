/* PDF page renderer: interprets content streams onto a canvas, plus text
   extraction. Written from scratch — no pdf.js. Complex constructs (exotic
   shadings, patterns, blend modes) degrade to flat approximations rather than
   failing, and a page that cannot be interpreted at all reports instead of
   silently rendering blank. */
(function () {
  const latin1 = bytes => {
    let s = '';
    const CH = 0x8000;
    for (let i = 0; i < bytes.length; i += CH) s += String.fromCharCode.apply(null, bytes.subarray(i, i + CH));
    return s;
  };
  async function inflate(bytes) {
    for (const fmt of ['deflate', 'deflate-raw']) {
      try {
        const ds = new DecompressionStream(fmt);
        return new Uint8Array(await new Response(new Blob([bytes]).stream().pipeThrough(ds)).arrayBuffer());
      } catch (e) { /* next */ }
    }
    throw new Error('inflate failed');
  }

  /* ---------- stream filters ---------- */
  function applyPredictor(data, parms, resolve) {
    const pred = num(resolve(parms.Predictor), 1);
    if (pred < 2) return data;
    const colors = num(resolve(parms.Colors), 1);
    const bpc = num(resolve(parms.BitsPerComponent), 8);
    const columns = num(resolve(parms.Columns), 1);
    const bpp = Math.ceil(colors * bpc / 8);
    const rowLen = Math.ceil(colors * bpc * columns / 8);
    if (pred === 2) { // TIFF
      if (bpc !== 8) return data;
      for (let r = 0; r + rowLen <= data.length; r += rowLen)
        for (let i = bpp; i < rowLen; i++) data[r + i] = (data[r + i] + data[r + i - bpp]) & 255;
      return data;
    }
    // PNG predictors: each row prefixed with a filter byte
    const rows = Math.floor(data.length / (rowLen + 1));
    const out = new Uint8Array(rows * rowLen);
    let prev = new Uint8Array(rowLen);
    for (let r = 0; r < rows; r++) {
      const ft = data[r * (rowLen + 1)];
      const src = data.subarray(r * (rowLen + 1) + 1, r * (rowLen + 1) + 1 + rowLen);
      const cur = out.subarray(r * rowLen, (r + 1) * rowLen);
      cur.set(src);
      for (let i = 0; i < rowLen; i++) {
        const a = i >= bpp ? cur[i - bpp] : 0, b = prev[i], c = i >= bpp ? prev[i - bpp] : 0;
        if (ft === 1) cur[i] = (cur[i] + a) & 255;
        else if (ft === 2) cur[i] = (cur[i] + b) & 255;
        else if (ft === 3) cur[i] = (cur[i] + ((a + b) >> 1)) & 255;
        else if (ft === 4) {
          const p = a + b - c, pa = Math.abs(p - a), pb = Math.abs(p - b), pc = Math.abs(p - c);
          cur[i] = (cur[i] + (pa <= pb && pa <= pc ? a : pb <= pc ? b : c)) & 255;
        }
      }
      prev = cur;
    }
    return out;
  }

  function ascii85(str) {
    const out = [];
    let tuple = 0, count = 0;
    for (let i = 0; i < str.length; i++) {
      const c = str[i];
      if (c === '~') break;
      if (/\s/.test(c)) continue;
      if (c === 'z' && count === 0) { out.push(0, 0, 0, 0); continue; }
      tuple = tuple * 85 + (c.charCodeAt(0) - 33);
      if (++count === 5) {
        out.push((tuple >>> 24) & 255, (tuple >>> 16) & 255, (tuple >>> 8) & 255, tuple & 255);
        tuple = 0; count = 0;
      }
    }
    if (count) {
      for (let i = count; i < 5; i++) tuple = tuple * 85 + 84;
      const b = [(tuple >>> 24) & 255, (tuple >>> 16) & 255, (tuple >>> 8) & 255, tuple & 255];
      out.push(...b.slice(0, count - 1));
    }
    return new Uint8Array(out);
  }
  function asciiHex(str) {
    const hex = str.replace(/[^0-9a-fA-F>]/g, '');
    const end = hex.indexOf('>');
    let h = end >= 0 ? hex.slice(0, end) : hex;
    if (h.length % 2) h += '0';
    const out = new Uint8Array(h.length / 2);
    for (let i = 0; i < out.length; i++) out[i] = parseInt(h.substr(i * 2, 2), 16);
    return out;
  }
  function runLength(bytes) {
    const out = [];
    let i = 0;
    while (i < bytes.length) {
      const n = bytes[i++];
      if (n === 128) break;
      if (n < 128) { for (let k = 0; k <= n; k++) out.push(bytes[i++]); }
      else { const b = bytes[i++]; for (let k = 0; k < 257 - n; k++) out.push(b); }
    }
    return new Uint8Array(out);
  }
  function lzw(bytes, early) {
    const out = [];
    let dict = [], bitBuf = 0, bitLen = 0, codeLen = 9, prev = null;
    const reset = () => { dict = []; for (let i = 0; i < 256; i++) dict[i] = [i]; dict[256] = null; dict[257] = null; codeLen = 9; prev = null; };
    reset();
    for (let i = 0; i < bytes.length; i++) {
      bitBuf = (bitBuf << 8) | bytes[i];
      bitLen += 8;
      while (bitLen >= codeLen) {
        const code = (bitBuf >> (bitLen - codeLen)) & ((1 << codeLen) - 1);
        bitLen -= codeLen;
        if (code === 256) { reset(); continue; }
        if (code === 257) { bitLen = 0; i = bytes.length; break; }
        let entry;
        if (dict[code]) entry = dict[code];
        else if (prev) entry = prev.concat(prev[0]);
        else continue;
        out.push(...entry);
        if (prev) dict.push(prev.concat(entry[0]));
        prev = entry;
        const limit = dict.length + (early === 0 ? 0 : 1);
        codeLen = limit >= 2048 ? 12 : limit >= 1024 ? 11 : limit >= 512 ? 10 : 9;
      }
    }
    return new Uint8Array(out);
  }

  const num = (v, d) => (typeof v === 'number' && isFinite(v)) ? v : (d === undefined ? 0 : d);
  const isName = (v, n) => v && v.name !== undefined && (n === undefined || v.name === n);

  /* Decode a stream's bytes through its /Filter chain. Image-only filters
     (DCT/JPX/CCITT/JBIG2) are left encoded and reported via `imageFilter`. */
  async function decodeStream(st, resolve) {
    let data = st.bytes;
    let filters = resolve(st.dict.Filter);
    if (!filters) return { data, imageFilter: null };
    if (!Array.isArray(filters)) filters = [filters];
    let parms = resolve(st.dict.DecodeParms) || resolve(st.dict.DP);
    if (!Array.isArray(parms)) parms = [parms];
    for (let i = 0; i < filters.length; i++) {
      const f = resolve(filters[i]);
      const p = resolve(parms[i]);
      const pd = p && p.dict ? p.dict : {};
      const name = f && f.name;
      if (name === 'FlateDecode' || name === 'Fl') {
        data = await inflate(data);
        if (pd.Predictor) data = applyPredictor(data, pd, resolve);
      } else if (name === 'LZWDecode' || name === 'LZW') {
        data = lzw(data, num(resolve(pd.EarlyChange), 1));
        if (pd.Predictor) data = applyPredictor(data, pd, resolve);
      } else if (name === 'ASCII85Decode' || name === 'A85') data = ascii85(latin1(data));
      else if (name === 'ASCIIHexDecode' || name === 'AHx') data = asciiHex(latin1(data));
      else if (name === 'RunLengthDecode' || name === 'RL') data = runLength(data);
      else if (name === 'DCTDecode' || name === 'JPXDecode' || name === 'JBIG2Decode' || name === 'CCITTFaxDecode') {
        return { data, imageFilter: name, parms: pd };
      }
    }
    return { data, imageFilter: null };
  }

  /* ---------- content stream lexer ---------- */
  function lex(str) {
    const toks = [];
    let i = 0;
    const isDelim = c => '()<>[]{}/%'.includes(c);
    const isWs = c => c === ' ' || c === '\n' || c === '\r' || c === '\t' || c === '\f' || c === '\0';
    while (i < str.length) {
      const c = str[i];
      if (isWs(c)) { i++; continue; }
      if (c === '%') { while (i < str.length && str[i] !== '\n') i++; continue; }
      if (c === '/') {
        let j = i + 1;
        while (j < str.length && !isWs(str[j]) && !isDelim(str[j])) j++;
        toks.push({ t: 'name', v: str.slice(i + 1, j).replace(/#([0-9a-fA-F]{2})/g, (m, h) => String.fromCharCode(parseInt(h, 16))) });
        i = j; continue;
      }
      if (c === '(') {
        let j = i + 1, depth = 1, s = '';
        while (j < str.length && depth) {
          const ch = str[j];
          if (ch === '\\') {
            const n = str[j + 1];
            if (n >= '0' && n <= '7') {
              const m = /^[0-7]{1,3}/.exec(str.slice(j + 1))[0];
              s += String.fromCharCode(parseInt(m, 8) & 255);
              j += 1 + m.length; continue;
            }
            s += ({ n: '\n', r: '\r', t: '\t', b: '\b', f: '\f' }[n] || (n === '\n' ? '' : n));
            j += 2; continue;
          }
          if (ch === '(') depth++;
          else if (ch === ')') { depth--; if (!depth) { j++; break; } }
          s += ch; j++;
        }
        toks.push({ t: 'str', v: s });
        i = j; continue;
      }
      if (c === '<' && str[i + 1] === '<') { toks.push({ t: 'op', v: '<<' }); i += 2; continue; }
      if (c === '>' && str[i + 1] === '>') { toks.push({ t: 'op', v: '>>' }); i += 2; continue; }
      if (c === '<') {
        const end = str.indexOf('>', i);
        let h = str.slice(i + 1, end < 0 ? str.length : end).replace(/[^0-9a-fA-F]/g, '');
        if (h.length % 2) h += '0';
        let s = '';
        for (let k = 0; k < h.length; k += 2) s += String.fromCharCode(parseInt(h.substr(k, 2), 16));
        toks.push({ t: 'str', v: s });
        i = (end < 0 ? str.length : end + 1); continue;
      }
      if (c === '[' || c === ']' || c === '{' || c === '}') { toks.push({ t: 'op', v: c }); i++; continue; }
      if (/[-+.0-9]/.test(c)) {
        const m = /^[-+]?(\d+\.?\d*|\.\d+|\d+\.)/.exec(str.slice(i));
        if (m) { toks.push({ t: 'num', v: parseFloat(m[0]) }); i += m[0].length; continue; }
        i++; continue;
      }
      let j = i;
      while (j < str.length && !isWs(str[j]) && !isDelim(str[j])) j++;
      if (j === i) { i++; continue; }
      toks.push({ t: 'op', v: str.slice(i, j) });
      i = j;
    }
    return toks;
  }

  /* ---------- font handling ---------- */
  const STD_WIDTH_HELV = { ' ': 278, '!': 278, '"': 355, '#': 556, '$': 556, '%': 889, '&': 667, "'": 191, '(': 333, ')': 333, '*': 389, '+': 584, ',': 278, '-': 333, '.': 278, '/': 278, '0': 556, '1': 556, '2': 556, '3': 556, '4': 556, '5': 556, '6': 556, '7': 556, '8': 556, '9': 556, ':': 278, ';': 278, '<': 584, '=': 584, '>': 584, '?': 556, '@': 1015, A: 667, B: 667, C: 722, D: 722, E: 667, F: 611, G: 778, H: 722, I: 278, J: 500, K: 667, L: 556, M: 833, N: 722, O: 778, P: 667, Q: 778, R: 722, S: 667, T: 611, U: 722, V: 667, W: 944, X: 667, Y: 667, Z: 611, '[': 278, '\\': 278, ']': 278, '^': 469, _: 556, '`': 333, a: 556, b: 556, c: 500, d: 556, e: 556, f: 278, g: 556, h: 556, i: 222, j: 222, k: 500, l: 222, m: 833, n: 556, o: 556, p: 556, q: 556, r: 333, s: 500, t: 278, u: 556, v: 500, w: 722, x: 500, y: 500, z: 500 };
  const STD_WIDTH_TIMES = { ' ': 250, A: 722, B: 667, C: 667, D: 722, E: 611, F: 556, G: 722, H: 722, I: 333, J: 389, K: 722, L: 611, M: 889, N: 722, O: 722, P: 556, Q: 722, R: 667, S: 556, T: 611, U: 722, V: 722, W: 944, X: 722, Y: 722, Z: 611, a: 444, b: 500, c: 444, d: 500, e: 444, f: 333, g: 500, h: 500, i: 278, j: 278, k: 500, l: 278, m: 778, n: 500, o: 500, p: 500, q: 500, r: 333, s: 389, t: 278, u: 500, v: 500, w: 722, x: 500, y: 500, z: 444, '.': 250, ',': 250, '0': 500, '1': 500, '2': 500, '3': 500, '4': 500, '5': 500, '6': 500, '7': 500, '8': 500, '9': 500 };

  const WINANSI_EXTRA = { 128: 0x20AC, 130: 0x201A, 131: 0x0192, 132: 0x201E, 133: 0x2026, 134: 0x2020, 135: 0x2021, 136: 0x02C6, 137: 0x2030, 138: 0x0160, 139: 0x2039, 140: 0x0152, 142: 0x017D, 145: 0x2018, 146: 0x2019, 147: 0x201C, 148: 0x201D, 149: 0x2022, 150: 0x2013, 151: 0x2014, 152: 0x02DC, 153: 0x2122, 154: 0x0161, 155: 0x203A, 156: 0x0153, 158: 0x017E, 159: 0x0178 };

  function parseCMapRanges(text) {
    const map = new Map();
    const hex = h => parseInt(h, 16);
    const toStr = h => {
      let s = '';
      for (let i = 0; i + 3 < h.length + 1; i += 4) s += String.fromCharCode(parseInt(h.substr(i, 4), 16));
      return s;
    };
    const charRe = /beginbfchar([\s\S]*?)endbfchar/g;
    let m;
    while ((m = charRe.exec(text))) {
      const pairs = m[1].match(/<([0-9A-Fa-f]+)>\s*<([0-9A-Fa-f]+)>/g) || [];
      for (const p of pairs) {
        const pm = /<([0-9A-Fa-f]+)>\s*<([0-9A-Fa-f]+)>/.exec(p);
        map.set(hex(pm[1]), toStr(pm[2]));
      }
    }
    const rangeRe = /beginbfrange([\s\S]*?)endbfrange/g;
    while ((m = rangeRe.exec(text))) {
      const body = m[1];
      const simple = /<([0-9A-Fa-f]+)>\s*<([0-9A-Fa-f]+)>\s*<([0-9A-Fa-f]+)>/g;
      let r;
      while ((r = simple.exec(body))) {
        const lo = hex(r[1]), hi = hex(r[2]);
        const base = hex(r[3]);
        for (let c = lo; c <= hi && c - lo < 65536; c++) map.set(c, String.fromCharCode(base + (c - lo)));
      }
    }
    return map;
  }

  async function loadFont(fdict, resolve) {
    const d = fdict && fdict.dict ? fdict.dict : {};
    const subtype = (resolve(d.Subtype) || {}).name || '';
    const baseFont = (resolve(d.BaseFont) || {}).name || 'Helvetica';
    const font = { widths: null, firstChar: 0, defaultWidth: 500, cid: false, twoByte: false, toUnicode: null, family: 'Helvetica', bold: /Bold|Black|Heavy/i.test(baseFont), italic: /Italic|Oblique/i.test(baseFont) };
    if (/Times|Serif|Roman|Georgia|Garamond|Book/i.test(baseFont)) font.family = 'Times';
    else if (/Courier|Mono/i.test(baseFont)) font.family = 'Courier';
    else if (/Symbol|ZapfD/i.test(baseFont)) font.family = 'Symbol';
    font.std = font.family === 'Times' ? STD_WIDTH_TIMES : STD_WIDTH_HELV;
    if (font.family === 'Courier') font.fixed = 600;

    const tu = resolve(d.ToUnicode);
    if (tu && tu.stream) {
      try {
        const { data } = await decodeStream(tu.stream, resolve);
        font.toUnicode = parseCMapRanges(latin1(data));
      } catch (e) { /* fall back to encoding */ }
    }
    // encoding differences
    const enc = resolve(d.Encoding);
    font.diffs = null;
    if (enc && enc.dict) {
      const diffs = resolve(enc.dict.Differences);
      if (Array.isArray(diffs)) {
        font.diffs = new Map();
        let code = 0;
        for (const it of diffs) {
          const v = resolve(it);
          if (typeof v === 'number') code = v;
          else if (v && v.name !== undefined) font.diffs.set(code++, v.name);
        }
      }
    }
    if (subtype === 'Type0') {
      font.cid = true;
      font.twoByte = true;
      const desc = resolve(d.DescendantFonts);
      const df = Array.isArray(desc) ? resolve(desc[0]) : null;
      if (df && df.dict) {
        font.defaultWidth = num(resolve(df.dict.DW), 1000);
        const W = resolve(df.dict.W);
        if (Array.isArray(W)) {
          font.cidWidths = new Map();
          for (let i = 0; i < W.length;) {
            const a = num(resolve(W[i]));
            const next = resolve(W[i + 1]);
            if (Array.isArray(next)) {
              next.forEach((w, k) => font.cidWidths.set(a + k, num(resolve(w))));
              i += 2;
            } else {
              const b = num(next), w = num(resolve(W[i + 2]));
              for (let c = a; c <= b && c - a < 65536; c++) font.cidWidths.set(c, w);
              i += 3;
            }
          }
        }
      }
    } else {
      font.firstChar = num(resolve(d.FirstChar), 0);
      const w = resolve(d.Widths);
      if (Array.isArray(w) && w.length) font.widths = w.map(x => num(resolve(x)));
      const fd = resolve(d.FontDescriptor);
      if (fd && fd.dict) {
        font.defaultWidth = num(resolve(fd.dict.MissingWidth), font.widths ? 0 : 500);
        const flags = num(resolve(fd.dict.Flags), 0);
        if (flags & 1) font.fixed = font.fixed || 600;
        if (flags & 0x40000) font.bold = true;
        if (flags & 64 && !(flags & 32)) { /* italic flag is bit 7 */ }
        if (num(resolve(fd.dict.ItalicAngle), 0) !== 0) font.italic = true;
      }
    }
    return font;
  }

  function glyphWidth(font, code) {
    if (font.cid) {
      if (font.cidWidths && font.cidWidths.has(code)) return font.cidWidths.get(code) / 1000;
      return font.defaultWidth / 1000;
    }
    if (font.widths) {
      const i = code - font.firstChar;
      if (i >= 0 && i < font.widths.length && font.widths[i] != null) return font.widths[i] / 1000;
    }
    if (font.fixed) return font.fixed / 1000;
    const ch = String.fromCharCode(code);
    const w = font.std[ch];
    return (w != null ? w : font.defaultWidth || 500) / 1000;
  }

  function decodeChar(font, code) {
    if (font.toUnicode && font.toUnicode.has(code)) return font.toUnicode.get(code);
    if (font.diffs && font.diffs.has(code)) {
      const n = font.diffs.get(code);
      const m = /^uni([0-9A-Fa-f]{4})$/.exec(n);
      if (m) return String.fromCharCode(parseInt(m[1], 16));
      const NAMES = { space: ' ', quotesingle: "'", quotedbl: '"', hyphen: '-', period: '.', comma: ',', bullet: '•', endash: '–', emdash: '—', quoteleft: '‘', quoteright: '’', quotedblleft: '“', quotedblright: '”', fi: 'fi', fl: 'fl' };
      if (NAMES[n]) return NAMES[n];
      if (n.length === 1) return n;
      return '';
    }
    if (font.cid) return String.fromCharCode(code);
    if (WINANSI_EXTRA[code]) return String.fromCharCode(WINANSI_EXTRA[code]);
    return String.fromCharCode(code);
  }

  /* ---------- colour ---------- */
  function csComponents(cs, resolve) {
    const n = cs && cs.name;
    if (n === 'DeviceGray' || n === 'CalGray' || n === 'G') return { kind: 'gray', n: 1 };
    if (n === 'DeviceRGB' || n === 'CalRGB' || n === 'RGB') return { kind: 'rgb', n: 3 };
    if (n === 'DeviceCMYK' || n === 'CMYK') return { kind: 'cmyk', n: 4 };
    if (n === 'Pattern') return { kind: 'pattern', n: 1 };
    if (Array.isArray(cs)) {
      const head = resolve(cs[0]);
      const hn = head && head.name;
      if (hn === 'ICCBased') {
        const st = resolve(cs[1]);
        const nc = st && st.stream ? num(resolve(st.stream.dict.N), 3) : 3;
        return { kind: nc === 1 ? 'gray' : nc === 4 ? 'cmyk' : 'rgb', n: nc };
      }
      if (hn === 'Indexed') {
        const base = csComponents(resolve(cs[1]), resolve);
        let lookup = resolve(cs[3]);
        let table = null;
        if (lookup && lookup.str !== undefined) table = lookup.str;
        return { kind: 'indexed', n: 1, base, table };
      }
      if (hn === 'Separation' || hn === 'DeviceN') return { kind: 'sep', n: hn === 'Separation' ? 1 : (Array.isArray(resolve(cs[1])) ? resolve(cs[1]).length : 1) };
      if (hn === 'CalRGB' || hn === 'Lab') return { kind: 'rgb', n: 3 };
      if (hn === 'CalGray') return { kind: 'gray', n: 1 };
      if (hn === 'Pattern') return { kind: 'pattern', n: 1 };
    }
    return { kind: 'gray', n: 1 };
  }
  function toCss(space, comps) {
    const cl = v => Math.max(0, Math.min(255, Math.round(v)));
    switch (space.kind) {
      case 'gray': { const g = cl((comps[0] || 0) * 255); return 'rgb(' + g + ',' + g + ',' + g + ')'; }
      case 'rgb': return 'rgb(' + cl(comps[0] * 255) + ',' + cl(comps[1] * 255) + ',' + cl(comps[2] * 255) + ')';
      case 'cmyk': {
        const [c, m, y, k] = comps.map(v => v || 0);
        return 'rgb(' + cl(255 * (1 - Math.min(1, c + k))) + ',' + cl(255 * (1 - Math.min(1, m + k))) + ',' + cl(255 * (1 - Math.min(1, y + k))) + ')';
      }
      case 'indexed': {
        const idx = Math.round(comps[0] || 0);
        const bn = space.base ? space.base.n : 3;
        if (space.table) {
          const off = idx * bn;
          const vals = [];
          for (let i = 0; i < bn; i++) vals.push((space.table.charCodeAt(off + i) || 0) / 255);
          return toCss(space.base || { kind: 'rgb', n: 3 }, vals);
        }
        return '#000';
      }
      case 'sep': { const t = 1 - (comps[0] || 0); const g = cl(t * 255); return 'rgb(' + g + ',' + g + ',' + g + ')'; }
      default: return '#808080';
    }
  }

  /* ---------- renderer ---------- */
  function mul(a, b) { // a then b
    return [
      a[0] * b[0] + a[1] * b[2], a[0] * b[1] + a[1] * b[3],
      a[2] * b[0] + a[3] * b[2], a[2] * b[1] + a[3] * b[3],
      a[4] * b[0] + a[5] * b[2] + b[4], a[4] * b[1] + a[5] * b[3] + b[5],
    ];
  }

  async function contentOf(pageDict, resolve) {
    let c = resolve(pageDict.Contents);
    const parts = [];
    const list = Array.isArray(c) ? c : [c];
    for (const item of list) {
      const st = resolve(item);
      if (st && st.stream) {
        try {
          const { data } = await decodeStream(st.stream, resolve);
          parts.push(latin1(data));
        } catch (e) { /* skip unreadable part */ }
      }
    }
    return parts.join('\n');
  }

  function pageBox(pageDict, resolve) {
    let mb = resolve(pageDict.MediaBox) || resolve(pageDict.CropBox);
    if (!Array.isArray(mb) || mb.length < 4) mb = [0, 0, 612, 792];
    const v = mb.map(x => num(resolve(x)));
    return { x0: Math.min(v[0], v[2]), y0: Math.min(v[1], v[3]), x1: Math.max(v[0], v[2]), y1: Math.max(v[1], v[3]) };
  }

  Zen.PdfRender = {
    pageSize(parsed, i) {
      const p = parsed.pages[i];
      if (!p) throw new Error('no such page');
      const box = pageBox(p.dict, parsed.resolve);
      const w = box.x1 - box.x0, h = box.y1 - box.y0;
      const rot = ((num(parsed.resolve(p.dict.Rotate), 0) % 360) + 360) % 360;
      return (rot === 90 || rot === 270) ? { width: h, height: w, rotate: rot } : { width: w, height: h, rotate: rot };
    },

    async renderPage(parsed, pageIndex, canvas, scale) {
      const resolve = parsed.resolve;
      const page = parsed.pages[pageIndex];
      if (!page) throw new Error('no such page');
      scale = scale || 1;
      const size = Zen.PdfRender.pageSize(parsed, pageIndex);
      const box = pageBox(page.dict, resolve);
      canvas.width = Math.max(1, Math.round(size.width * scale));
      canvas.height = Math.max(1, Math.round(size.height * scale));
      const ctx = canvas.getContext('2d');
      ctx.save();
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(0, 0, canvas.width, canvas.height);
      ctx.scale(scale, scale);
      // page rotation, then flip PDF's bottom-left origin to canvas top-left
      const rot = size.rotate;
      if (rot === 90) { ctx.translate(size.width, 0); ctx.rotate(Math.PI / 2); }
      else if (rot === 180) { ctx.translate(size.width, size.height); ctx.rotate(Math.PI); }
      else if (rot === 270) { ctx.translate(0, size.height); ctx.rotate(-Math.PI / 2); }
      const pw = box.x1 - box.x0, ph = box.y1 - box.y0;
      ctx.transform(1, 0, 0, -1, -box.x0, ph + box.y0);

      const content = await contentOf(page.dict, resolve);
      if (!content.trim()) {
        ctx.restore();
        return { width: size.width, height: size.height, scale, empty: true };
      }
      const res = resolve(page.dict.Resources);
      const stats = { ops: 0, text: 0, images: 0, warnings: [] };
      await execute(ctx, lex(content), res && res.dict ? res.dict : {}, resolve, 0, stats, null);
      ctx.restore();
      return { width: size.width, height: size.height, scale, stats };
    },

    async extractText(parsed, pageIndex) {
      const resolve = parsed.resolve;
      const page = parsed.pages[pageIndex];
      if (!page) throw new Error('no such page');
      const size = Zen.PdfRender.pageSize(parsed, pageIndex);
      const content = await contentOf(page.dict, resolve);
      const res = resolve(page.dict.Resources);
      const out = [];
      await execute(null, lex(content), res && res.dict ? res.dict : {}, resolve, 0, { ops: 0, text: 0, images: 0, warnings: [] }, out);
      // group into lines by baseline, then order left-to-right
      out.sort((a, b) => (Math.abs(a.y - b.y) > 2 ? a.y - b.y : a.x - b.x));
      return out.map(t => Object.assign({}, t, { y: t.y }));
    },
  };

  async function execute(ctx, toks, resources, resolve, depth, stats, collect) {
    if (depth > 12) return;
    const stack = [];
    let gs = {
      ctm: [1, 0, 0, 1, 0, 0], fill: '#000', stroke: '#000', lineWidth: 1,
      fillSpace: { kind: 'gray', n: 1 }, strokeSpace: { kind: 'gray', n: 1 },
      font: null, fontSize: 12, charSpace: 0, wordSpace: 0, hscale: 1, leading: 0, rise: 0, render: 0,
      alpha: 1, strokeAlpha: 1,
    };
    const gsStack = [];
    let tm = null, tlm = null;
    let pendingClip = null;
    const fontCache = new Map();

    const setCtxState = () => {
      if (!ctx) return;
      ctx.fillStyle = gs.fill;
      ctx.strokeStyle = gs.stroke;
      ctx.globalAlpha = gs.alpha;
      ctx.lineWidth = Math.max(gs.lineWidth, 0.1);
    };
    const applyCtm = () => {
      if (!ctx) return;
      ctx.setTransform(1, 0, 0, 1, 0, 0);
    };

    const getRes = (cat, name) => {
      const c = resolve(resources[cat]);
      if (!c || !c.dict) return null;
      return resolve(c.dict[name]);
    };

    /* Path construction happens in user space; we transform points ourselves so
       the CTM never fights the canvas transform we set for the page. */
    let path = [];
    const pt = (x, y) => {
      const m = gs.ctm;
      return [m[0] * x + m[2] * y + m[4], m[1] * x + m[3] * y + m[5]];
    };
    const buildPath = () => {
      if (!ctx) return;
      ctx.beginPath();
      for (const seg of path) {
        if (seg.op === 'm') ctx.moveTo(seg.p[0], seg.p[1]);
        else if (seg.op === 'l') ctx.lineTo(seg.p[0], seg.p[1]);
        else if (seg.op === 'c') ctx.bezierCurveTo(seg.p[0], seg.p[1], seg.p[2], seg.p[3], seg.p[4], seg.p[5]);
        else if (seg.op === 'h') ctx.closePath();
      }
    };
    const endPath = (fillRule, doFill, doStroke) => {
      if (ctx && path.length) {
        buildPath();
        setCtxState();
        if (doFill) ctx.fill(fillRule || 'nonzero');
        if (doStroke) {
          // stroke width is in user space: approximate with the CTM scale
          const m = gs.ctm;
          const sc = Math.sqrt(Math.abs(m[0] * m[3] - m[1] * m[2])) || 1;
          ctx.lineWidth = Math.max(gs.lineWidth * sc, 0.35);
          ctx.globalAlpha = gs.strokeAlpha;
          ctx.stroke();
          ctx.globalAlpha = gs.alpha;
        }
        if (pendingClip) { ctx.clip(pendingClip); pendingClip = null; }
      } else if (pendingClip && ctx && path.length === 0) pendingClip = null;
      path = [];
    };

    let i = 0;
    const operands = [];
    const popN = n => operands.splice(Math.max(0, operands.length - n), n);
    const nums = n => popN(n).map(v => (typeof v === 'number' ? v : 0));

    while (i < toks.length) {
      const tk = toks[i++];
      if (tk.t === 'num') { operands.push(tk.v); continue; }
      if (tk.t === 'str') { operands.push({ str: tk.v }); continue; }
      if (tk.t === 'name') { operands.push({ name: tk.v }); continue; }
      if (tk.v === '[') {
        const arr = [];
        while (i < toks.length && !(toks[i].t === 'op' && toks[i].v === ']')) {
          const t2 = toks[i++];
          arr.push(t2.t === 'num' ? t2.v : t2.t === 'str' ? { str: t2.v } : t2.t === 'name' ? { name: t2.v } : null);
        }
        i++;
        operands.push(arr);
        continue;
      }
      if (tk.v === '<<') {
        const d = {};
        let key = null;
        while (i < toks.length && !(toks[i].t === 'op' && toks[i].v === '>>')) {
          const t2 = toks[i++];
          if (key === null && t2.t === 'name') { key = t2.v; }
          else if (key !== null) { d[key] = t2.t === 'num' ? t2.v : t2.t === 'str' ? { str: t2.v } : t2.t === 'name' ? { name: t2.v } : null; key = null; }
        }
        i++;
        operands.push({ dict: d });
        continue;
      }
      const op = tk.v;
      stats.ops++;
      try {
        switch (op) {
          case 'q': gsStack.push(Object.assign({}, gs)); if (ctx) ctx.save(); break;
          case 'Q': if (gsStack.length) gs = gsStack.pop(); if (ctx) ctx.restore(); setCtxState(); break;
          case 'cm': { const a = nums(6); gs.ctm = mul(a, gs.ctm); break; }
          case 'w': gs.lineWidth = nums(1)[0]; break;
          case 'J': case 'j': case 'M': case 'd': case 'ri': case 'i': operands.length = 0; break;
          case 'gs': {
            const nm = popN(1)[0];
            const eg = nm && nm.name ? getRes('ExtGState', nm.name) : null;
            if (eg && eg.dict) {
              const ca = resolve(eg.dict.ca), CA = resolve(eg.dict.CA), lw = resolve(eg.dict.LW);
              if (typeof ca === 'number') gs.alpha = ca;
              if (typeof CA === 'number') gs.strokeAlpha = CA;
              if (typeof lw === 'number') gs.lineWidth = lw;
            }
            setCtxState();
            break;
          }
          /* path */
          case 'm': { const a = nums(2); path.push({ op: 'm', p: pt(a[0], a[1]) }); break; }
          case 'l': { const a = nums(2); path.push({ op: 'l', p: pt(a[0], a[1]) }); break; }
          case 'c': { const a = nums(6); path.push({ op: 'c', p: [...pt(a[0], a[1]), ...pt(a[2], a[3]), ...pt(a[4], a[5])] }); break; }
          case 'v': {
            const a = nums(4);
            const cur = path.length ? path[path.length - 1] : null;
            const start = cur ? (cur.op === 'c' ? [cur.p[4], cur.p[5]] : cur.p) : [0, 0];
            path.push({ op: 'c', p: [start[0], start[1], ...pt(a[0], a[1]), ...pt(a[2], a[3])] });
            break;
          }
          case 'y': { const a = nums(4); const p1 = pt(a[0], a[1]), p3 = pt(a[2], a[3]); path.push({ op: 'c', p: [p1[0], p1[1], p3[0], p3[1], p3[0], p3[1]] }); break; }
          case 'h': path.push({ op: 'h' }); break;
          case 're': {
            const a = nums(4);
            const [x, y, w, h] = a;
            path.push({ op: 'm', p: pt(x, y) }, { op: 'l', p: pt(x + w, y) }, { op: 'l', p: pt(x + w, y + h) }, { op: 'l', p: pt(x, y + h) }, { op: 'h' });
            break;
          }
          case 'n': endPath(null, false, false); break;
          case 'f': case 'F': endPath('nonzero', true, false); break;
          case 'f*': endPath('evenodd', true, false); break;
          case 'S': endPath(null, false, true); break;
          case 's': path.push({ op: 'h' }); endPath(null, false, true); break;
          case 'B': endPath('nonzero', true, true); break;
          case 'B*': endPath('evenodd', true, true); break;
          case 'b': path.push({ op: 'h' }); endPath('nonzero', true, true); break;
          case 'b*': path.push({ op: 'h' }); endPath('evenodd', true, true); break;
          case 'W': pendingClip = 'nonzero'; break;
          case 'W*': pendingClip = 'evenodd'; break;
          /* colour */
          case 'g': { const a = nums(1); gs.fillSpace = { kind: 'gray', n: 1 }; gs.fill = toCss(gs.fillSpace, a); break; }
          case 'G': { const a = nums(1); gs.strokeSpace = { kind: 'gray', n: 1 }; gs.stroke = toCss(gs.strokeSpace, a); break; }
          case 'rg': { const a = nums(3); gs.fillSpace = { kind: 'rgb', n: 3 }; gs.fill = toCss(gs.fillSpace, a); break; }
          case 'RG': { const a = nums(3); gs.strokeSpace = { kind: 'rgb', n: 3 }; gs.stroke = toCss(gs.strokeSpace, a); break; }
          case 'k': { const a = nums(4); gs.fillSpace = { kind: 'cmyk', n: 4 }; gs.fill = toCss(gs.fillSpace, a); break; }
          case 'K': { const a = nums(4); gs.strokeSpace = { kind: 'cmyk', n: 4 }; gs.stroke = toCss(gs.strokeSpace, a); break; }
          case 'cs': case 'CS': {
            const nm = popN(1)[0];
            let space = { kind: 'gray', n: 1 };
            if (nm && nm.name) {
              const direct = ['DeviceGray', 'DeviceRGB', 'DeviceCMYK', 'Pattern'].includes(nm.name) ? { name: nm.name } : getRes('ColorSpace', nm.name);
              space = csComponents(direct || { name: nm.name }, resolve);
            }
            if (op === 'cs') { gs.fillSpace = space; gs.fill = toCss(space, [0, 0, 0, 1]); }
            else { gs.strokeSpace = space; gs.stroke = toCss(space, [0, 0, 0, 1]); }
            break;
          }
          case 'sc': case 'scn': case 'SC': case 'SCN': {
            const isFill = op === 'sc' || op === 'scn';
            const space = isFill ? gs.fillSpace : gs.strokeSpace;
            const comps = operands.filter(v => typeof v === 'number');
            operands.length = 0;
            const css = space.kind === 'pattern' ? '#9ca3af' : toCss(space, comps.length ? comps : [0]);
            if (isFill) gs.fill = css; else gs.stroke = css;
            break;
          }
          /* text */
          case 'BT': tm = [1, 0, 0, 1, 0, 0]; tlm = tm.slice(); break;
          case 'ET': tm = tlm = null; break;
          case 'Tf': {
            const sz = operands.pop();
            const nm = operands.pop();
            gs.fontSize = typeof sz === 'number' ? sz : 12;
            if (nm && nm.name) {
              if (!fontCache.has(nm.name)) {
                const fd = getRes('Font', nm.name);
                fontCache.set(nm.name, fd ? await loadFont(fd, resolve) : await loadFont(null, resolve));
              }
              gs.font = fontCache.get(nm.name);
            }
            break;
          }
          case 'Td': { const a = nums(2); tlm = mul([1, 0, 0, 1, a[0], a[1]], tlm || [1, 0, 0, 1, 0, 0]); tm = tlm.slice(); break; }
          case 'TD': { const a = nums(2); gs.leading = -a[1]; tlm = mul([1, 0, 0, 1, a[0], a[1]], tlm || [1, 0, 0, 1, 0, 0]); tm = tlm.slice(); break; }
          case 'Tm': { const a = nums(6); tlm = a; tm = a.slice(); break; }
          case 'T*': { tlm = mul([1, 0, 0, 1, 0, -gs.leading], tlm || [1, 0, 0, 1, 0, 0]); tm = tlm.slice(); break; }
          case 'TL': gs.leading = nums(1)[0]; break;
          case 'Tc': gs.charSpace = nums(1)[0]; break;
          case 'Tw': gs.wordSpace = nums(1)[0]; break;
          case 'Tz': gs.hscale = nums(1)[0] / 100; break;
          case 'Ts': gs.rise = nums(1)[0]; break;
          case 'Tr': gs.render = nums(1)[0]; break;
          case 'Tj': case "'": case '"': {
            if (op === '"') { const a = popN(3); gs.wordSpace = typeof a[0] === 'number' ? a[0] : gs.wordSpace; gs.charSpace = typeof a[1] === 'number' ? a[1] : gs.charSpace; operands.push(a[2]); }
            if (op === "'" || op === '"') { tlm = mul([1, 0, 0, 1, 0, -gs.leading], tlm || [1, 0, 0, 1, 0, 0]); tm = tlm.slice(); }
            const s = operands.pop();
            if (s && s.str !== undefined) drawText(s.str);
            break;
          }
          case 'TJ': {
            const arr = operands.pop();
            if (Array.isArray(arr)) {
              for (const item of arr) {
                if (typeof item === 'number') {
                  const shift = -item / 1000 * gs.fontSize * gs.hscale;
                  tm = mul([1, 0, 0, 1, shift, 0], tm || [1, 0, 0, 1, 0, 0]);
                } else if (item && item.str !== undefined) drawText(item.str);
              }
            }
            break;
          }
          /* xobjects */
          case 'Do': {
            const nm = popN(1)[0];
            if (!nm || !nm.name) break;
            const xo = getRes('XObject', nm.name);
            if (!xo || !xo.stream) break;
            const sub = resolve(xo.stream.dict.Subtype);
            if (isName(sub, 'Form')) {
              const saved = { gs: Object.assign({}, gs), path };
              const mtx = resolve(xo.stream.dict.Matrix);
              if (Array.isArray(mtx) && mtx.length === 6) gs.ctm = mul(mtx.map(v => num(resolve(v))), gs.ctm);
              const fres = resolve(xo.stream.dict.Resources);
              const { data } = await decodeStream(xo.stream, resolve);
              if (ctx) ctx.save();
              await execute(ctx, lex(latin1(data)), fres && fres.dict ? fres.dict : resources, resolve, depth + 1, stats, collect);
              if (ctx) ctx.restore();
              gs = saved.gs; path = saved.path;
              setCtxState();
            } else if (isName(sub, 'Image') && ctx) {
              await drawImage(xo.stream);
            }
            break;
          }
          case 'BI': {
            // inline image: dict tokens until ID, then raw bytes until EI
            const d = {};
            let key = null;
            while (i < toks.length && !(toks[i].t === 'op' && toks[i].v === 'ID')) {
              const t2 = toks[i++];
              if (key === null && t2.t === 'name') key = t2.v;
              else if (key !== null) { d[key] = t2.t === 'num' ? t2.v : t2.t === 'name' ? { name: t2.v } : t2.v; key = null; }
            }
            i++; // ID
            while (i < toks.length && !(toks[i].t === 'op' && toks[i].v === 'EI')) i++;
            i++;
            stats.warnings.push('inline image skipped');
            break;
          }
          case 'sh': {
            const nm = popN(1)[0];
            if (ctx && nm && nm.name) {
              const shd = getRes('Shading', nm.name);
              paintShading(shd);
            }
            break;
          }
          case 'BX': case 'EX': case 'MP': case 'BMC': operands.length = 0; break;
          case 'DP': case 'BDC': operands.length = 0; break;
          case 'EMC': break;
          case 'd0': case 'd1': operands.length = 0; break;
          default: operands.length = 0; break;
        }
      } catch (e) {
        stats.warnings.push(op + ': ' + e.message);
        operands.length = 0;
      }
    }

    function drawText(bytes) {
      if (!tm) tm = tlm = [1, 0, 0, 1, 0, 0];
      const font = gs.font || { std: STD_WIDTH_HELV, family: 'Helvetica', defaultWidth: 500, widths: null, firstChar: 0 };
      const codes = [];
      if (font.twoByte) {
        for (let k = 0; k + 1 < bytes.length; k += 2) codes.push((bytes.charCodeAt(k) << 8) | bytes.charCodeAt(k + 1));
        if (bytes.length % 2) codes.push(bytes.charCodeAt(bytes.length - 1));
      } else {
        for (let k = 0; k < bytes.length; k++) codes.push(bytes.charCodeAt(k));
      }
      const invisible = gs.render === 3 || gs.render === 7;
      for (const code of codes) {
        const ch = decodeChar(font, code);
        const w0 = glyphWidth(font, code);
        const trm = mul(mul([gs.fontSize * gs.hscale, 0, 0, gs.fontSize, 0, gs.rise], tm), gs.ctm);
        if (ch && ch !== '\x00') {
          if (ctx && !invisible) {
            ctx.save();
            ctx.transform(trm[0], trm[1], trm[2], trm[3], trm[4], trm[5]);
            ctx.transform(1, 0, 0, -1, 0, 0); // undo the page flip so glyphs are upright
            ctx.fillStyle = gs.render === 1 || gs.render === 5 ? gs.stroke : gs.fill;
            ctx.globalAlpha = gs.alpha;
            const fam = font.family === 'Times' ? 'Times, "Times New Roman", serif'
              : font.family === 'Courier' ? 'Courier, "Courier New", monospace'
              : 'Helvetica, Arial, sans-serif';
            ctx.font = (font.italic ? 'italic ' : '') + (font.bold ? '700 ' : '') + '1px ' + fam;
            // squeeze the glyph into the width the PDF expects, so lines don't drift
            const measured = ctx.measureText(ch).width || w0 || 0.5;
            if (measured > 0 && w0 > 0) ctx.scale(w0 / measured, 1);
            ctx.fillText(ch, 0, 0);
            ctx.restore();
          }
          if (collect) {
            collect.push({
              str: ch, x: trm[4], y: trm[5], w: w0 * gs.fontSize * gs.hscale,
              h: gs.fontSize, fontSize: Math.abs(gs.fontSize * (trm[3] || 1)),
            });
          }
          stats.text++;
        }
        let adv = (w0 * gs.fontSize + gs.charSpace + ((!font.twoByte && code === 32) ? gs.wordSpace : 0)) * gs.hscale;
        tm = mul([1, 0, 0, 1, adv, 0], tm);
      }
    }

    async function drawImage(st) {
      try {
        const d = st.dict;
        const w = num(resolve(d.Width) || resolve(d.W), 0);
        const h = num(resolve(d.Height) || resolve(d.H), 0);
        if (!w || !h) return;
        const { data, imageFilter } = await decodeStream(st, resolve);
        const m = gs.ctm;
        let bitmap = null;
        if (imageFilter === 'DCTDecode') {
          bitmap = await createImageBitmap(new Blob([data], { type: 'image/jpeg' })).catch(() => null);
        } else if (imageFilter) {
          stats.warnings.push(imageFilter + ' image not decodable');
        } else {
          const bpc = num(resolve(d.BitsPerComponent) || resolve(d.BPC), 8);
          const mask = resolve(d.ImageMask) === true || resolve(d.IM) === true;
          const space = mask ? null : csComponents(resolve(d.ColorSpace) || resolve(d.CS) || { name: 'DeviceGray' }, resolve);
          const img = new ImageData(w, h);
          const px = img.data;
          if (mask) {
            const fill = ctx ? hexOf(gs.fill) : [0, 0, 0];
            const decode = resolve(d.Decode) || resolve(d.D);
            const inv = Array.isArray(decode) && num(resolve(decode[0])) === 1;
            const rowBytes = Math.ceil(w / 8);
            for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
              const byte = data[y * rowBytes + (x >> 3)] || 0;
              let bit = (byte >> (7 - (x & 7))) & 1;
              if (inv) bit ^= 1;
              const o = (y * w + x) * 4;
              px[o] = fill[0]; px[o + 1] = fill[1]; px[o + 2] = fill[2];
              px[o + 3] = bit ? 0 : 255; // 0 bits paint
            }
          } else {
            const nc = space.n;
            const maxV = (1 << bpc) - 1;
            const rowBits = w * nc * bpc;
            const rowBytes = Math.ceil(rowBits / 8);
            const readComp = (y, x, c) => {
              const bitPos = (x * nc + c) * bpc;
              const byteIdx = y * rowBytes + (bitPos >> 3);
              if (bpc === 8) return data[byteIdx] || 0;
              if (bpc === 16) return data[byteIdx] || 0;
              const shift = 8 - bpc - (bitPos & 7);
              return ((data[byteIdx] || 0) >> shift) & maxV;
            };
            for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
              const comps = [];
              for (let c = 0; c < nc; c++) {
                const raw = readComp(y, x, c);
                comps.push(space.kind === 'indexed' ? raw : raw / maxV);
              }
              const css = toCss(space, comps);
              const rgb = hexOf(css);
              const o = (y * w + x) * 4;
              px[o] = rgb[0]; px[o + 1] = rgb[1]; px[o + 2] = rgb[2]; px[o + 3] = 255;
            }
          }
          const tmp = document.createElement('canvas');
          tmp.width = w; tmp.height = h;
          tmp.getContext('2d').putImageData(img, 0, 0);
          bitmap = tmp;
        }
        if (!bitmap || !ctx) return;
        ctx.save();
        ctx.globalAlpha = gs.alpha;
        // unit square maps to the image; flip vertically because PDF images start top-left
        ctx.transform(m[0], m[1], m[2], m[3], m[4], m[5]);
        ctx.transform(1 / w, 0, 0, -1 / h, 0, 1);
        ctx.drawImage(bitmap, 0, 0, w, h);
        ctx.restore();
        stats.images++;
      } catch (e) {
        stats.warnings.push('image: ' + e.message);
      }
    }

    function hexOf(css) {
      const m = /rgb\((\d+),(\d+),(\d+)\)/.exec(String(css).replace(/\s/g, ''));
      if (m) return [+m[1], +m[2], +m[3]];
      if (/^#[0-9a-f]{6}$/i.test(css)) return [parseInt(css.substr(1, 2), 16), parseInt(css.substr(3, 2), 16), parseInt(css.substr(5, 2), 16)];
      return [0, 0, 0];
    }

    function paintShading(shd) {
      const sd = shd && (shd.dict || (shd.stream && shd.stream.dict));
      if (!sd || !ctx) return;
      const type = num(resolve(sd.ShadingType), 0);
      const space = csComponents(resolve(sd.ColorSpace), resolve);
      const coords = (resolve(sd.Coords) || []).map(v => num(resolve(v)));
      const m = gs.ctm;
      const tp = (x, y) => [m[0] * x + m[2] * y + m[4], m[1] * x + m[3] * y + m[5]];
      let grad = null;
      if (type === 2 && coords.length >= 4) {
        const a = tp(coords[0], coords[1]), b = tp(coords[2], coords[3]);
        grad = ctx.createLinearGradient(a[0], a[1], b[0], b[1]);
      } else if (type === 3 && coords.length >= 6) {
        const a = tp(coords[0], coords[1]), b = tp(coords[3], coords[4]);
        const sc = Math.sqrt(Math.abs(m[0] * m[3] - m[1] * m[2])) || 1;
        grad = ctx.createRadialGradient(a[0], a[1], coords[2] * sc, b[0], b[1], coords[5] * sc);
      }
      const mid = toCss(space, space.n === 4 ? [0, 0, 0, 0.35] : space.n === 3 ? [0.6, 0.6, 0.6] : [0.6]);
      if (grad) {
        grad.addColorStop(0, toCss(space, space.n === 3 ? [0.85, 0.85, 0.85] : [0.85]));
        grad.addColorStop(1, mid);
        ctx.fillStyle = grad;
      } else {
        ctx.fillStyle = mid;
        stats.warnings.push('shading type ' + type + ' approximated');
      }
      ctx.save();
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      ctx.fillRect(0, 0, ctx.canvas.width, ctx.canvas.height);
      ctx.restore();
    }
  }
})();
