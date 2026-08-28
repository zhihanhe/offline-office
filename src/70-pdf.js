/* PDF: viewing via the browser's native viewer + page-level editing
   (reorder / rotate / delete / merge) with a minimal pure-JS PDF parser+writer.
   Content-level editing is out of scope; on any parse failure we keep the
   original bytes untouched and say so. */
(function () {
  const latin1 = bytes => {
    let s = '';
    const CH = 0x8000;
    for (let i = 0; i < bytes.length; i += CH) s += String.fromCharCode.apply(null, bytes.subarray(i, i + CH));
    return s;
  };
  const enc = s => {
    const out = new Uint8Array(s.length);
    for (let i = 0; i < s.length; i++) out[i] = s.charCodeAt(i) & 0xff;
    return out;
  };
  async function inflate(bytes) {
    for (const fmt of ['deflate', 'deflate-raw']) {
      try {
        const ds = new DecompressionStream(fmt);
        const resp = new Response(new Blob([bytes]).stream().pipeThrough(ds));
        return new Uint8Array(await resp.arrayBuffer());
      } catch (e) { /* try next */ }
    }
    throw new Error('inflate failed');
  }

  /* ---------- object model ----------
     JS value | {name} | {ref:[n,g]} | {dict} | {stream:{dict,bytes}} | {str:latin1String} */
  const Name = n => ({ name: n });
  const isName = (v, n) => v && v.name !== undefined && (n === undefined || v.name === n);

  function makeParser(str, bytes) {
    let p = 0;
    const ws = c => c === ' ' || c === '\n' || c === '\r' || c === '\t' || c === '\f' || c === '\0';
    const delim = c => '()<>[]{}/%'.includes(c);
    function skipWs() {
      for (;;) {
        while (p < str.length && ws(str[p])) p++;
        if (str[p] === '%') { while (p < str.length && str[p] !== '\n' && str[p] !== '\r') p++; }
        else return;
      }
    }
    function parseName() {
      p++; // '/'
      let s = '';
      while (p < str.length && !ws(str[p]) && !delim(str[p])) {
        if (str[p] === '#' && /[0-9a-fA-F]{2}/.test(str.slice(p + 1, p + 3))) {
          s += String.fromCharCode(parseInt(str.slice(p + 1, p + 3), 16));
          p += 3;
        } else s += str[p++];
      }
      return Name(s);
    }
    function parseLiteralString() {
      p++; // '('
      let depth = 1, s = '';
      while (p < str.length && depth > 0) {
        const c = str[p];
        if (c === '\\') {
          const n = str[p + 1];
          if (n === 'n') s += '\n'; else if (n === 'r') s += '\r'; else if (n === 't') s += '\t';
          else if (n === 'b') s += '\b'; else if (n === 'f') s += '\f';
          else if (n >= '0' && n <= '7') {
            const m = /^[0-7]{1,3}/.exec(str.slice(p + 1))[0];
            s += String.fromCharCode(parseInt(m, 8) & 0xff);
            p += m.length - 1;
          } else if (n === '\n') { /* line continuation */ }
          else s += n;
          p += 2;
        } else if (c === '(') { depth++; s += c; p++; }
        else if (c === ')') { depth--; if (depth > 0) s += c; p++; }
        else { s += c; p++; }
      }
      return { str: s };
    }
    function parseHexString() {
      p++; // '<'
      let hex = '';
      while (p < str.length && str[p] !== '>') { if (/[0-9a-fA-F]/.test(str[p])) hex += str[p]; p++; }
      p++;
      if (hex.length % 2) hex += '0';
      let s = '';
      for (let i = 0; i < hex.length; i += 2) s += String.fromCharCode(parseInt(hex.slice(i, i + 2), 16));
      return { str: s };
    }
    function parseNumberOrRef() {
      const m = /^[+-]?(\d+\.?\d*|\.\d+)/.exec(str.slice(p, p + 32));
      p += m[0].length;
      const num = parseFloat(m[0]);
      if (Number.isInteger(num) && num >= 0) {
        const save = p;
        skipWs();
        const m2 = /^(\d+)\s+R(?![a-zA-Z0-9])/.exec(str.slice(p, p + 24));
        if (m2) { p += m2[0].length; return { ref: [num, parseInt(m2[1])] }; }
        p = save;
      }
      return num;
    }
    function parseDictOrStream() {
      p += 2; // '<<'
      const dict = {};
      for (;;) {
        skipWs();
        if (str.slice(p, p + 2) === '>>') { p += 2; break; }
        if (str[p] !== '/') { p++; if (p >= str.length) break; continue; }
        const key = parseName().name;
        skipWs();
        dict[key] = parseValue();
      }
      const save = p;
      skipWs();
      if (str.slice(p, p + 6) === 'stream') {
        p += 6;
        if (str[p] === '\r') p++;
        if (str[p] === '\n') p++;
        const start = p;
        let len = dict.Length;
        if (len && len.ref) len = null; // indirect Length: locate endstream by search
        let end;
        if (typeof len === 'number') {
          end = start + len;
          // sanity: endstream should follow
          if (!/^\s*endstream/.test(str.slice(end, end + 20))) end = null;
        }
        if (end == null) {
          end = str.indexOf('endstream', start);
          if (end < 0) end = str.length;
          while (end > start && (str[end - 1] === '\n' || str[end - 1] === '\r')) end--;
        }
        p = str.indexOf('endstream', end);
        p = p < 0 ? str.length : p + 9;
        return { stream: { dict, bytes: bytes.subarray(start, end) } };
      }
      p = save;
      return { dict };
    }
    function parseValue() {
      skipWs();
      const c = str[p];
      if (c === '/') return parseName();
      if (c === '(') return parseLiteralString();
      if (str.slice(p, p + 2) === '<<') return parseDictOrStream();
      if (c === '<') return parseHexString();
      if (c === '[') {
        p++;
        const arr = [];
        for (;;) {
          skipWs();
          if (str[p] === ']') { p++; break; }
          if (p >= str.length) break;
          arr.push(parseValue());
        }
        return arr;
      }
      if (str.slice(p, p + 4) === 'true') { p += 4; return true; }
      if (str.slice(p, p + 5) === 'false') { p += 5; return false; }
      if (str.slice(p, p + 4) === 'null') { p += 4; return null; }
      if (/[0-9+\-.]/.test(c)) return parseNumberOrRef();
      p++; // unknown byte: skip
      return null;
    }
    return { parseValue, seek: pos => { p = pos; }, pos: () => p, skipWs };
  }

  async function parsePdf(bytes, password) {
    const str = latin1(bytes);
    if (!str.startsWith('%PDF')) throw new Error('not a PDF file');
    const objects = new Map(); // "n" -> value (latest revision wins; gen ignored in practice)
    const parser = makeParser(str, bytes);
    const re = /(\d+)\s+(\d+)\s+obj\b/g;
    let m;
    while ((m = re.exec(str))) {
      // guard: "12 0 obj" must not be tail of a bigger token
      if (m.index > 0 && /[0-9a-zA-Z.]/.test(str[m.index - 1])) continue;
      parser.seek(m.index + m[0].length);
      try { objects.set(Number(m[1]), parser.parseValue()); }
      catch (e) { /* skip broken object */ }
      re.lastIndex = parser.pos();
    }
    const resolve = v => (v && v.ref) ? resolve(objects.get(v.ref[0])) : v;

    /* Encrypted? Decrypt top-level objects BEFORE expanding object streams —
       strings inside an ObjStm are covered by the container's encryption. */
    let crypt = null, encObjNum = -1;
    const encRe = /\/Encrypt\s+(\d+)\s+\d+\s+R/g;
    let em;
    while ((em = encRe.exec(str))) encObjNum = Number(em[1]);
    if (encObjNum >= 0 && Zen.PdfCrypto) {
      const encDict = objects.get(encObjNum);
      // /ID's first element, needed for the key derivation of V<5
      let idStr = null;
      const idHex = /\/ID\s*\[\s*<([0-9A-Fa-f\s]*)>/.exec(str);
      if (idHex) {
        const h = idHex[1].replace(/\s+/g, '');
        idStr = '';
        for (let i = 0; i + 1 < h.length; i += 2) idStr += String.fromCharCode(parseInt(h.slice(i, i + 2), 16));
      } else {
        const idLit = /\/ID\s*\[\s*\(((?:[^()\\]|\\.)*)\)/.exec(str);
        if (idLit) idStr = idLit[1].replace(/\\([nrtbf()\\])/g, (m0, c) => ({ n: '\n', r: '\r', t: '\t', b: '\b', f: '\f' }[c] || c));
      }
      const res = await Zen.PdfCrypto.open(encDict, idStr, password || '', resolve);
      if (res && !res.ok) {
        const err = new Error(res.needsPassword ? 'This PDF is password-protected' : (res.reason || 'unsupported encryption'));
        err.needsPassword = !!res.needsPassword;
        err.pdfReason = res.reason;
        throw err;
      }
      if (res && res.ok) {
        crypt = res;
        for (const [num, val] of [...objects]) {
          if (num === encObjNum) continue; // the /Encrypt dictionary is never encrypted
          try { objects.set(num, await res.decryptValue(val, num, 0)); }
          catch (e) { /* leave this object as-is; downstream will report if it matters */ }
        }
      }
    } else if (encObjNum >= 0 || /\/Encrypt\s*<</.test(str)) {
      throw new Error('PDF is encrypted and the decryption module is unavailable');
    }
    // expand object streams
    for (const [num, val] of [...objects]) {
      if (val && val.stream && isName(val.stream.dict.Type, 'ObjStm')) {
        try {
          const inflated = await inflate(val.stream.bytes);
          const s2 = latin1(inflated);
          const n = resolve(val.stream.dict.N), first = resolve(val.stream.dict.First);
          const header = s2.slice(0, first).trim().split(/\s+/).map(Number);
          const sub = makeParser(s2, inflated);
          for (let i = 0; i < n; i++) {
            const objNum = header[i * 2], off = header[i * 2 + 1];
            sub.seek(first + off);
            const v = sub.parseValue();
            if (!objects.has(objNum)) objects.set(objNum, v);
          }
        } catch (e) { /* objects in this stream stay unavailable */ }
      }
    }
    // find catalog
    let rootRef = null;
    const trailerRe = /\/Root\s+(\d+)\s+(\d+)\s+R/g;
    let tm;
    while ((tm = trailerRe.exec(str))) rootRef = Number(tm[1]);
    let catalog = rootRef != null ? resolve(objects.get(rootRef)) : null;
    if (!catalog || !catalog.dict || !isName(catalog.dict.Type, 'Catalog')) {
      catalog = null;
      for (const v of objects.values()) {
        const d = v && v.dict ? v : (v && v.stream ? null : null);
        if (d && isName(d.dict.Type, 'Catalog')) { catalog = d; break; }
      }
    }
    if (!catalog) throw new Error('no document catalog found');
    // flatten page tree with inheritance
    const pages = [];
    const walk = (node, inh, refNum) => {
      const d = node && node.dict;
      if (!d) return;
      const inherited = Object.assign({}, inh);
      for (const k of ['Resources', 'MediaBox', 'CropBox', 'Rotate']) if (d[k] !== undefined) inherited[k] = d[k];
      if (isName(d.Type, 'Page')) {
        const merged = Object.assign({}, d);
        for (const k of ['Resources', 'MediaBox', 'CropBox', 'Rotate']) if (merged[k] === undefined && inherited[k] !== undefined) merged[k] = inherited[k];
        pages.push({ dict: merged, refNum });
        return;
      }
      const kids = resolve(d.Kids);
      if (Array.isArray(kids)) for (const kid of kids) {
        if (kid && kid.ref) walk(resolve(kid), inherited, kid.ref[0]);
        else walk(kid, inherited, null);
      }
    };
    walk(catalog.dict.Pages ? resolve(catalog.dict.Pages) : null, {}, catalog.dict.Pages && catalog.dict.Pages.ref ? catalog.dict.Pages.ref[0] : null);
    if (!pages.length) throw new Error('no pages found');
    return { objects, pages, resolve, crypt, bytes };
  }

  /* Build a new single PDF from page specs: [{src: parsedDoc, page: pageEntry, rotateDelta}] */
  function buildPdf(specs) {
    const out = []; // 1-based objects; out[i] = value
    const alloc = v => { out.push(v); return out.length; };
    const pagesNum = alloc(null);   // placeholder for Pages
    const catalogNum = alloc({ dict: { Type: Name('Catalog'), Pages: { ref: [pagesNum, 0] } } });
    const kidRefs = [];

    for (const spec of specs) {
      const map = new Map(); // srcKey -> new num
      const srcId = spec.src.__id || (spec.src.__id = Math.random().toString(36).slice(2));
      const copyVal = v => {
        if (v === null || typeof v !== 'object') return v;
        if (v.ref) {
          const key = srcId + ':' + v.ref[0];
          if (map.has(key)) return { ref: [map.get(key), 0] };
          const target = spec.src.objects.get(v.ref[0]);
          if (target === undefined) return null;
          const num = alloc(null);
          map.set(key, num);
          out[num - 1] = copyVal(target);
          return { ref: [num, 0] };
        }
        if (v.name !== undefined) return v;
        if (v.str !== undefined) return v;
        if (Array.isArray(v)) return v.map(copyVal);
        if (v.stream) {
          const d = {};
          for (const [k, val] of Object.entries(v.stream.dict)) d[k] = copyVal(val);
          return { stream: { dict: d, bytes: v.stream.bytes } };
        }
        if (v.dict) {
          const d = {};
          for (const [k, val] of Object.entries(v.dict)) d[k] = copyVal(val);
          return { dict: d };
        }
        return null;
      };
      const pageNum = alloc(null);
      if (spec.page.refNum != null) map.set(srcId + ':' + spec.page.refNum, pageNum);
      const d = {};
      for (const [k, val] of Object.entries(spec.page.dict)) {
        if (k === 'Parent') continue;
        d[k] = copyVal(val);
      }
      d.Parent = { ref: [pagesNum, 0] };
      /* Extra annotation dictionaries (already in PDF value form) appended by
         the annotation layer, so Acrobat/Preview see real annotations. */
      if (spec.annots && spec.annots.length) {
        const existing = Array.isArray(d.Annots) ? d.Annots : [];
        const refs = existing.slice();
        for (const a of spec.annots) {
          // an appearance stream travels alongside the dict; many viewers draw
          // nothing without one, so allocate it and wire up /AP /N
          if (a.ap) {
            const apNum = alloc(a.ap);
            a.dict.AP = { dict: { N: { ref: [apNum, 0] } } };
          }
          const n = alloc({ dict: a.dict });
          refs.push({ ref: [n, 0] });
        }
        d.Annots = refs;
      }
      const baseRot = typeof spec.src.resolve(spec.page.dict.Rotate) === 'number' ? spec.src.resolve(spec.page.dict.Rotate) : 0;
      const rot = ((baseRot + (spec.rotateDelta || 0)) % 360 + 360) % 360;
      if (rot) d.Rotate = rot; else delete d.Rotate;
      out[pageNum - 1] = { dict: d };
      kidRefs.push({ ref: [pageNum, 0] });
    }
    out[pagesNum - 1] = { dict: { Type: Name('Pages'), Kids: kidRefs, Count: kidRefs.length } };

    /* serialize */
    const chunks = [];
    let pos = 0;
    const push = s => { const b = typeof s === 'string' ? enc(s) : s; chunks.push(b); pos += b.length; };
    const serName = n => '/' + n.replace(/[\s()<>\[\]{}\/%#]/g, ch => '#' + ch.charCodeAt(0).toString(16).padStart(2, '0'));
    const ser = v => {
      if (v === null || v === undefined) return 'null';
      if (typeof v === 'boolean') return v ? 'true' : 'false';
      if (typeof v === 'number') return Number.isInteger(v) ? String(v) : String(Math.round(v * 1e5) / 1e5);
      if (v.ref) return v.ref[0] + ' 0 R';
      if (v.name !== undefined) return serName(v.name);
      if (v.str !== undefined) {
        let hex = '';
        for (let i = 0; i < v.str.length; i++) hex += (v.str.charCodeAt(i) & 0xff).toString(16).padStart(2, '0');
        return '<' + hex + '>';
      }
      if (Array.isArray(v)) return '[' + v.map(ser).join(' ') + ']';
      if (v.dict) return serDict(v.dict);
      return 'null';
    };
    const serDict = d => '<<' + Object.entries(d).map(([k, v]) => serName(k) + ' ' + ser(v)).join(' ') + '>>';

    push('%PDF-1.7\n%\xE2\xE3\xCF\xD3\n');
    const offsets = [];
    out.forEach((v, i) => {
      offsets[i] = pos;
      push((i + 1) + ' 0 obj\n');
      if (v && v.stream) {
        const d = Object.assign({}, v.stream.dict, { Length: v.stream.bytes.length });
        push(serDict(d) + '\nstream\n');
        push(v.stream.bytes);
        push('\nendstream');
      } else push(ser(v));
      push('\nendobj\n');
    });
    const xrefPos = pos;
    push('xref\n0 ' + (out.length + 1) + '\n');
    push('0000000000 65535 f \n');
    for (const off of offsets) push(String(off).padStart(10, '0') + ' 00000 n \n');
    push('trailer\n' + serDict({ Size: out.length + 1, Root: { ref: [catalogNum, 0] } }) + '\nstartxref\n' + xrefPos + '\n%%EOF\n');

    const total = chunks.reduce((a, c) => a + c.length, 0);
    const result = new Uint8Array(total);
    let o = 0;
    for (const c of chunks) { result.set(c, o); o += c.length; }
    return result;
  }

  Zen.PDF = { parse: parsePdf, build: buildPdf };

  /* ---------- editor / viewer ---------- */
  Zen.editors.pdf = function (root, doc) {
    const view = Zen.el('div', { class: 'pdf-view' });
    const note = Zen.el('div', { class: 'pdf-note' });
    const pagesBar = Zen.el('div', { class: 'pdf-pages' });
    const frame = Zen.el('iframe', { title: doc.name });
    view.append(note, pagesBar, frame);
    root.append(view);

    let parsed = null;       // parsed current doc.data
    let order = [];          // [{idx, rotateDelta}] working page order
    let blobUrl = null;

    function refreshFrame() {
      if (blobUrl) URL.revokeObjectURL(blobUrl);
      blobUrl = URL.createObjectURL(new Blob([Zen.b64ToBytes(doc.data)], { type: 'application/pdf' }));
      frame.src = blobUrl;
    }

    function applyAndSave() {
      try {
        const bytes = Zen.PDF.build(order.map(o => ({ src: parsed, page: parsed.pages[o.idx], rotateDelta: o.rotateDelta })));
        doc.data = Zen.bytesToB64(bytes);
        Zen.markDirty();
        reload(); // reparse the rebuilt file so further ops stack cleanly
      } catch (e) {
        console.error(e);
        Zen.toast('Page edit failed — original kept: ' + e.message, 5000);
        reload();
      }
    }

    function renderPages() {
      pagesBar.textContent = '';
      if (!parsed) return;
      order.forEach((o, i) => {
        const card = Zen.el('div', { class: 'pdf-pgcard', draggable: 'true' },
          Zen.el('b', null, 'Page ' + (i + 1)),
          Zen.el('span', { class: 'ops' },
            Zen.el('button', { title: 'Rotate 90° clockwise', onclick: () => { o.rotateDelta = (o.rotateDelta + 90) % 360; applyAndSave(); } }, '⟳'),
            Zen.el('button', { title: 'Delete page', onclick: () => {
              if (order.length <= 1) { Zen.toast('A PDF needs at least one page'); return; }
              order.splice(i, 1);
              applyAndSave();
            } }, '✕')));
        card.addEventListener('dragstart', e => { e.dataTransfer.setData('text/zen-pdfpage', String(i)); });
        card.addEventListener('dragover', e => {
          if (!e.dataTransfer.types.includes('text/zen-pdfpage')) return;
          e.preventDefault();
          const r = card.getBoundingClientRect();
          card.classList.toggle('dragover-before', e.clientX < r.left + r.width / 2);
          card.classList.toggle('dragover-after', e.clientX >= r.left + r.width / 2);
        });
        card.addEventListener('dragleave', () => card.classList.remove('dragover-before', 'dragover-after'));
        card.addEventListener('drop', e => {
          e.preventDefault();
          card.classList.remove('dragover-before', 'dragover-after');
          const from = Number(e.dataTransfer.getData('text/zen-pdfpage'));
          const r = card.getBoundingClientRect();
          let to = i + (e.clientX >= r.left + r.width / 2 ? 1 : 0);
          if (from < to) to--;
          if (from === to) return;
          const [moved] = order.splice(from, 1);
          order.splice(to, 0, moved);
          applyAndSave();
        });
        pagesBar.append(card);
      });
      pagesBar.append(Zen.el('button', { class: 'btn', onclick: mergePdf }, '+ Merge PDF…'));
    }

    async function mergePdf() {
      const f = await Zen.pickFile('application/pdf,.pdf');
      if (!f) return;
      try {
        const other = await Zen.PDF.parse(new Uint8Array(await f.arrayBuffer()));
        const specs = order.map(o => ({ src: parsed, page: parsed.pages[o.idx], rotateDelta: o.rotateDelta }))
          .concat(other.pages.map(pg => ({ src: other, page: pg, rotateDelta: 0 })));
        doc.data = Zen.bytesToB64(Zen.PDF.build(specs));
        Zen.markDirty();
        Zen.toast('Merged ' + other.pages.length + ' pages from ' + f.name);
        reload();
      } catch (e) {
        Zen.toast('Merge failed: ' + e.message, 5000);
      }
    }

    async function reload(password) {
      refreshFrame();
      note.textContent = 'Loading page list…';
      try {
        parsed = await Zen.PDF.parse(Zen.b64ToBytes(doc.data), password || doc.__pw || '');
        if (password) doc.__pw = password; // kept in memory only; never serialized
        order = parsed.pages.map((_, i) => ({ idx: i, rotateDelta: 0 }));
        note.textContent = '';
        note.append(parsed.pages.length + ' pages — drag cards to reorder, ⟳ to rotate, ✕ to delete, or merge another PDF.');
        if (parsed.crypt) {
          const p = parsed.crypt.perms || {};
          const restricted = Object.keys(p).filter(k => p[k] === false);
          note.append(Zen.el('span', { class: 'chip', style: { marginLeft: '8px' } },
            '🔓 decrypted' + (restricted.length ? ' · restricted: ' + restricted.join(', ') : '')));
          note.append(Zen.el('button', { class: 'btn subtle', style: { marginLeft: '6px' }, onclick: saveUnprotected },
            'Save an unrestricted copy'));
        }
        renderPages();
      } catch (e) {
        parsed = null;
        order = [];
        pagesBar.textContent = '';
        if (e.needsPassword) {
          note.textContent = 'This PDF is password-protected.';
          const inp = Zen.el('input', { type: 'password', placeholder: 'Password', style: { padding: '6px 9px', border: '1px solid var(--line)', borderRadius: '7px', marginLeft: '8px' } });
          const go = () => { if (inp.value) reload(inp.value); };
          inp.addEventListener('keydown', ev => { if (ev.key === 'Enter') go(); });
          note.append(inp, Zen.el('button', { class: 'btn', onclick: go }, 'Unlock'));
          setTimeout(() => inp.focus(), 60);
        } else {
          note.textContent = 'Viewing only — page editing is unavailable for this PDF (' + e.message + ').';
        }
      }
    }

    /* Rebuild from the decrypted object graph: the writer emits plaintext, so the
       copy carries no /Encrypt dictionary and no permission restrictions. */
    function saveUnprotected() {
      if (!parsed) return;
      try {
        const bytes = Zen.PDF.build(order.map(o => ({ src: parsed, page: parsed.pages[o.idx], rotateDelta: o.rotateDelta })));
        Zen.download(doc.name + ' (unprotected).pdf', new Blob([bytes], { type: 'application/pdf' }));
        Zen.toast('Saved a decrypted copy without restrictions');
      } catch (e) { Zen.toast('Could not write the copy: ' + e.message, 5000); }
    }
    reload();
  };
})();
