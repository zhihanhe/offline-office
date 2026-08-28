/* Import .docx -> doc model (counterpart to 82-export-docx.js). */
(function () {
  const uid = () => Zen.uid('b');
  /* colors our exporter/Word use as pure link presentation */
  const LINK_COLORS = { '#4f46e5': 1, '#0563c1': 1, '#0000ff': 1, '#0000ee': 1 };

  /* toggle property in rPr: present and not explicitly turned off */
  function on(rPr, local) {
    if (!rPr) return false;
    const el = Zen.xFirst(rPr, local);
    if (!el) return false;
    const v = Zen.xAttr(el, 'val');
    return v == null || !/^(0|false|none)$/i.test(v);
  }

  /* style id/name -> block kind (Heading1/Title -> h1, ...) */
  function kindFromStyleName(s) {
    const n = String(s || '').toLowerCase().replace(/[\s_-]+/g, '');
    if (n === 'title' || n === 'heading1') return 'h1';
    if (n === 'heading2') return 'h2';
    if (/^heading[3-9]$/.test(n)) return 'h3';
    if (n === 'quote' || n === 'intensequote' || n === 'blockquote') return 'quote';
    if (n.includes('code')) return 'code';
    return null;
  }

  /* word/styles.xml -> Map(styleId -> kind) */
  function styleMap(files, dir) {
    const m = new Map();
    let x = null;
    try { x = Zen.zipXml(files, dir + 'styles.xml'); } catch (e) { return m; }
    if (!x) return m;
    for (const s of Zen.xTag(x, 'style')) {
      const id = Zen.xAttr(s, 'styleId');
      if (!id) continue;
      const name = Zen.xAttr(Zen.xFirst(s, 'name'), 'val') || '';
      const k = kindFromStyleName(id) || kindFromStyleName(name);
      if (k) m.set(id, k);
    }
    return m;
  }

  /* word/numbering.xml -> Map(numId -> Map(ilvl -> numFmt)) */
  function numMap(files, dir) {
    const m = new Map();
    let x = null;
    try { x = Zen.zipXml(files, dir + 'numbering.xml'); } catch (e) { return m; }
    if (!x) return m;
    const abs = new Map();
    for (const a of Zen.xTag(x, 'abstractNum')) {
      const lv = new Map();
      for (const l of Zen.xKids(a, 'lvl'))
        lv.set(Zen.xAttr(l, 'ilvl') || '0', Zen.xAttr(Zen.xFirst(l, 'numFmt'), 'val') || 'decimal');
      abs.set(Zen.xAttr(a, 'abstractNumId'), lv);
    }
    for (const n of Zen.xTag(x, 'num')) {
      const nid = Zen.xAttr(n, 'numId');
      const aid = Zen.xAttr(Zen.xFirst(n, 'abstractNumId'), 'val');
      if (nid != null && abs.has(aid)) m.set(nid, abs.get(aid));
    }
    return m;
  }

  /* w:drawing / w:pict -> data URL, false = present but unusable, null = none */
  function imageSrc(node, ctx) {
    const blip = Zen.xFirst(node, 'blip');
    let rid = blip && (Zen.xAttr(blip, 'embed') || Zen.xAttr(blip, 'link'));
    if (!rid) { const im = Zen.xFirst(node, 'imagedata'); rid = im && Zen.xAttr(im, 'id'); }
    if (!rid) return null;
    const rel = ctx.rels.get(rid);
    if (!rel || !rel.target || rel.mode === 'External') return false;
    const bytes = ctx.files.get(Zen.resolvePart(ctx.mainPart, rel.target));
    if (!bytes) return false;
    return Zen.bytesToDataUrl(bytes, rel.target) || false; // null for EMF/WMF
  }

  /* one w:r -> pushes {text,...,_sz} runs and {img} markers onto out */
  function parseRun(r, link, out, ctx) {
    const rPr = Zen.xKids(r, 'rPr')[0];
    const st = {};
    if (on(rPr, 'b')) st.bold = true;
    if (on(rPr, 'i')) st.italic = true;
    if (on(rPr, 'u')) st.underline = true;
    if (on(rPr, 'strike')) st.strike = true;
    const col = rPr && Zen.xAttr(Zen.xFirst(rPr, 'color'), 'val');
    if (col && /^[0-9a-f]{6}$/i.test(col)) st.color = '#' + col.toLowerCase();
    const fonts = rPr && Zen.xFirst(rPr, 'rFonts');
    if (fonts && /courier|consolas|mono|menlo/i.test(
      (Zen.xAttr(fonts, 'ascii') || '') + ' ' + (Zen.xAttr(fonts, 'hAnsi') || '') + ' ' + (Zen.xAttr(fonts, 'cs') || ''))) st.code = true;
    if (link) st.link = link;
    const sz = rPr && Zen.xAttr(Zen.xFirst(rPr, 'sz'), 'val');
    let text = '';
    for (const ch of r.children) {
      const ln = ch.localName;
      if (ln === 't') text += ch.textContent;
      else if (ln === 'br' || ln === 'cr') text += '\n';
      else if (ln === 'tab') text += '\t';
      else if (ln === 'drawing' || ln === 'pict' || ln === 'object' || ln === 'AlternateContent') {
        const src = imageSrc(ch, ctx);
        if (src) out.push({ img: src });
        else if (src === false) { ctx.skippedImages++; out.push({ img: null }); } // marker: paragraph had an image
      }
    }
    if (text) out.push(Object.assign({ text, _sz: sz ? +sz : 0 }, st));
  }

  /* walk paragraph content, following hyperlinks / sdt / ins wrappers */
  function collect(node, link, out, ctx) {
    for (const ch of node.children) {
      const ln = ch.localName;
      if (ln === 'pPr' || ln === 'del' || ln === 'sectPr') continue;
      if (ln === 'r') { parseRun(ch, link, out, ctx); continue; }
      if (ln === 'hyperlink') {
        let url = null;
        const rid = Zen.xAttr(ch, 'id');
        if (rid) { const rel = ctx.rels.get(rid); if (rel && rel.target) url = rel.target; }
        collect(ch, url, out, ctx); // w:anchor internal links: keep text, drop link
        continue;
      }
      if (ln === 'sdt') { const c = Zen.xKids(ch, 'sdtContent')[0]; if (c) collect(c, link, out, ctx); continue; }
      if (ln === 'ins' || ln === 'smartTag' || ln === 'fldSimple' || ln === 'dir' || ln === 'bdo') collect(ch, link, out, ctx);
    }
  }

  function mergeRuns(runs) {
    const out = [];
    const key = r => [r.bold, r.italic, r.underline, r.strike, r.code, r.color, r.link].join('|');
    for (const r of runs) {
      if (!r.text) continue;
      const prev = out[out.length - 1];
      if (prev && key(prev) === key(r)) prev.text += r.text;
      else out.push(r);
    }
    return out;
  }
  function cleanRun(r) {
    const o = { text: r.text };
    for (const k of ['bold', 'italic', 'underline', 'strike', 'code']) if (r[k]) o[k] = true;
    if (r.color) o.color = r.color;
    if (r.link) o.link = r.link;
    return o;
  }

  /* one w:p -> zero or more blocks pushed onto out */
  function paraBlocks(p, out, ctx) {
    const pPr = Zen.xKids(p, 'pPr')[0];
    const items = [];
    collect(p, null, items, ctx);
    let runs = [];
    for (const it of items) {
      if (it.img !== undefined) { if (it.img) out.push({ id: uid(), kind: 'image', text: '', src: it.img, caption: '' }); }
      else runs.push(it);
    }
    const hadImage = items.some(it => it.img !== undefined);
    const text0 = runs.map(r => r.text).join('');
    if (hadImage && !text0.trim()) return;

    let kind = null;
    const styleVal = pPr && Zen.xAttr(Zen.xFirst(pPr, 'pStyle'), 'val');
    if (styleVal) kind = ctx.styles.get(styleVal) || kindFromStyleName(styleVal) || null;
    if (!kind && pPr) {
      const ol = Zen.xAttr(Zen.xFirst(pPr, 'outlineLvl'), 'val');
      if (ol != null && ol !== '') kind = +ol <= 0 ? 'h1' : (+ol === 1 ? 'h2' : 'h3');
    }
    if (!kind && pPr) {
      const numPr = Zen.xFirst(pPr, 'numPr');
      const numId = numPr && Zen.xAttr(Zen.xFirst(numPr, 'numId'), 'val');
      if (numId && numId !== '0') {
        const ilvl = Zen.xAttr(Zen.xFirst(numPr, 'ilvl'), 'val') || '0';
        const lv = ctx.nums.get(numId);
        const fmt = lv ? (lv.get(ilvl) || lv.get('0') || 'decimal') : 'bullet';
        kind = fmt === 'bullet' ? 'bullet' : 'number';
        if (+ilvl > 0) ctx.flattened = true; // model has no list nesting
      }
    }
    const pBdr = pPr && Zen.xFirst(pPr, 'pBdr');
    if (!kind && pBdr) {
      const has = l => Zen.xKids(pBdr, l).length > 0;
      if (has('bottom') && !has('top') && !has('left') && !has('right') && !text0.trim()) {
        out.push({ id: uid(), kind: 'divider', text: '' });
        return;
      }
      if (has('left')) kind = 'quote';
    }
    // our exporter writes headings without a pStyle: all-bold with a large size
    if (!kind && runs.length && text0.trim()) {
      const sz = runs[0]._sz || 0;
      if (sz >= 30 && runs.every(r => r.bold && (r._sz || 0) === sz))
        kind = sz >= 48 ? 'h1' : sz >= 38 ? 'h2' : 'h3';
    }
    if (!kind && runs.length && text0.trim() && runs.every(r => r.code)) kind = 'code';
    if (!kind) kind = 'p';

    let checked;
    if (kind === 'p' || kind === 'bullet' || kind === 'number') {
      const m = /^(☐|☑|☒|\[[xX ]?\])[ \t]?/.exec(text0);
      if (m) {
        kind = 'todo';
        checked = /[☑☒xX]/.test(m[1]);
        let strip = m[0].length;
        while (strip > 0 && runs.length) {
          if (runs[0].text.length <= strip) strip -= runs.shift().text.length;
          else { runs[0].text = runs[0].text.slice(strip); strip = 0; }
        }
        if (checked) for (const r of runs) { delete r.strike; if (r.color === '#6b7280') delete r.color; }
      }
    }
    // strip styling our exporter adds as pure presentation of the block kind
    if ((kind === 'h1' || kind === 'h2' || kind === 'h3') && runs.length && runs.every(r => r.bold))
      for (const r of runs) delete r.bold;
    if (kind === 'quote') {
      if (runs.length && runs.every(r => r.italic)) for (const r of runs) delete r.italic;
      for (const r of runs) if (r.color === '#6b7280') delete r.color;
    }
    for (const r of runs) if (r.link) { delete r.underline; if (LINK_COLORS[r.color]) delete r.color; }

    runs = mergeRuns(runs).map(cleanRun);
    const text = runs.map(r => r.text).join('');
    const block = { id: uid(), kind, text };
    const plain = runs.every(r => !r.bold && !r.italic && !r.underline && !r.strike && !r.code && !r.color && !r.link);
    if (kind !== 'code' && !plain) block.runs = runs; // code blocks carry plain text only
    if (kind === 'todo') block.checked = !!checked;
    out.push(block);
  }

  /* text content of any element (w:t / w:br / w:tab) */
  function plainText(el) {
    let t = '';
    for (const n of el.getElementsByTagName('*')) {
      if (n.localName === 't') t += n.textContent;
      else if (n.localName === 'br' || n.localName === 'cr') t += '\n';
      else if (n.localName === 'tab') t += '\t';
    }
    return t;
  }

  function tableBlock(tbl, ctx) {
    const rows = [];
    let header = false;
    Zen.xKids(tbl, 'tr').forEach((tr, ri) => {
      const row = [];
      for (const tc of Zen.xKids(tr, 'tc')) {
        row.push(Zen.xKids(tc, 'p').map(plainText).join('\n').replace(/\n+$/, ''));
        if (ri === 0) {
          const shd = Zen.xFirst(Zen.xKids(tc, 'tcPr')[0], 'shd');
          if (shd && (Zen.xAttr(shd, 'fill') || 'auto') !== 'auto') header = true;
        }
      }
      if (ri === 0) {
        const trPr = Zen.xKids(tr, 'trPr')[0];
        if (trPr && Zen.xFirst(trPr, 'tblHeader')) header = true;
      }
      if (row.length) rows.push(row);
    });
    return { id: uid(), kind: 'table', text: '', rows, header };
  }

  function walkBody(node, out, ctx) {
    for (const ch of node.children) {
      const ln = ch.localName;
      if (ln === 'p') paraBlocks(ch, out, ctx);
      else if (ln === 'tbl') out.push(tableBlock(ch, ctx));
      else if (ln === 'sdt') { const c = Zen.xKids(ch, 'sdtContent')[0]; if (c) walkBody(c, out, ctx); }
    }
  }

  Zen.importers = Zen.importers || {};
  Zen.importers.docx = async function (bytes, fileName) {
    let files;
    try { files = await Zen.unzip(bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes)); }
    catch (e) { throw new Error('Not a readable .docx file: ' + e.message); }
    let mainPart = 'word/document.xml';
    for (const [, r] of Zen.relTargets(files, '_rels/.rels'))
      if (/\/officeDocument$/.test(r.type)) mainPart = Zen.resolvePart('', r.target);
    const xml = Zen.zipXml(files, mainPart);
    if (!xml) throw new Error('Not a .docx file (missing ' + mainPart + ')');
    const body = Zen.xFirst(xml, 'body');
    if (!body) throw new Error(mainPart + ' has no document body');

    const dir = mainPart.includes('/') ? mainPart.slice(0, mainPart.lastIndexOf('/') + 1) : '';
    const ctx = {
      files, mainPart,
      rels: Zen.relTargets(files, dir + '_rels/' + mainPart.slice(dir.length) + '.rels'),
      styles: styleMap(files, dir),
      nums: numMap(files, dir),
      skippedImages: 0, flattened: false,
    };

    const raw = [];
    walkBody(body, raw, ctx);
    // drop the spacer paragraph after tables, and empty trailing paragraphs
    const blocks = [];
    const emptyP = b => b.kind === 'p' && !b.text && !b.runs;
    for (const b of raw) {
      const prev = blocks[blocks.length - 1];
      if (emptyP(b) && prev && prev.kind === 'table') continue;
      blocks.push(b);
    }
    while (blocks.length && emptyP(blocks[blocks.length - 1])) blocks.pop();
    if (!blocks.length) blocks.push({ id: uid(), kind: 'p', text: '' });

    const notes = [];
    if (ctx.skippedImages) notes.push(ctx.skippedImages + ' image(s) skipped (EMF/WMF or unresolvable)');
    if (ctx.flattened) notes.push('nested list levels flattened to one level');
    const name = (fileName ? String(fileName).replace(/\.[^.\/]+$/, '') : '') || 'Imported document';
    return { doc: { id: Zen.uid('d'), type: 'doc', name, blocks }, report: { ok: true, notes } };
  };
  Zen.importExt = Zen.importExt || {};
  Zen.importExt.docx = 'docx';
})();
