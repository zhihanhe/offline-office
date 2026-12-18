/* Export any doc type -> .pdf via a minimal hand-built PDF writer.
   Slides are rasterized (pixel-perfect); docs and sheets are laid out as text. */
(function () {
  const measureCtx = document.createElement('canvas').getContext('2d');
  function textW(s, font, size) {
    measureCtx.font = (font.italic ? 'italic ' : '') + (font.bold ? '700 ' : '400 ') + size + 'px ' + (font.mono ? 'Courier, monospace' : 'Helvetica, Arial');
    return measureCtx.measureText(s).width;
  }
  const FKEY = f => f.mono ? 'F5' : f.bold && f.italic ? 'F4' : f.bold ? 'F2' : f.italic ? 'F3' : 'F1';

  const rgb = hex6 => {
    const n = parseInt(hex6, 16);
    return [((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255].map(v => Math.round(v * 1000) / 1000).join(' ');
  };

  /* Embed only the non-ASCII glyphs used by this document. Type 3 masks
     come from local canvas fonts. ToUnicode keeps the text searchable.
     No system font files or external font service are required. */
  function glyphFonts() {
    const fonts = [], seen = new Map();
    const hex = (n, width = 2) => n.toString(16).padStart(width, '0');
    function glyph(ch, opt) {
      const id = FKEY(opt) + ch;
      if (seen.has(id)) return seen.get(id);
      if (!fonts.length || fonts.at(-1).length === 100) fonts.push([]);
      const font = fonts.at(-1);
      const entry = { ch, opt, code: hex(font.length + 1), font: 'U' + fonts.length };
      font.push(entry);
      seen.set(id, entry);
      return entry;
    }
    function commands(s, opt, size) {
      const parts = [];
      for (const ch of String(s)) {
        const { code, font } = ch.charCodeAt(0) < 128 || !measureCtx.getImageData
          ? { code: hex(ch.charCodeAt(0) & 255), font: FKEY(opt) } : glyph(ch, opt);
        if (parts.at(-1)?.font === font) parts.at(-1).codes += code;
        else parts.push({ font, codes: code });
      }
      return parts.map(p => '/' + p.font + ' ' + size + ' Tf <' + p.codes + '> Tj').join(' ');
    }

    function embed(alloc, numbers) {
      if (!fonts.length) return;
      const stream = text => {
        const bytes = new TextEncoder().encode(text);
        return alloc({ stream: { head: '<< /Length ' + bytes.length + ' >>', bytes } });
      };
      const cv = document.createElement('canvas');
      cv.width = cv.height = 96;
      const ctx = cv.getContext('2d', { willReadFrequently: true });
      for (const font of fonts) {
        const widths = [], names = [], procs = [], map = [];
        for (const { ch, opt, code } of font) {
          const width = Math.round(textW(ch, opt, 64) * 1000 / 64);
          ctx.clearRect(0, 0, 96, 96);
          ctx.font = measureCtx.font;
          ctx.fillText(ch, 8, 64);
          const data = ctx.getImageData(0, 0, 96, 96).data;
          let mask = '';
          for (let i = 3; i < data.length; i += 32) {
            let byte = 0;
            for (let k = 0; k < 8; k++) byte = byte * 2 + (data[i + 4 * k] >= 100 ? 1 : 0);
            mask += hex(byte);
          }
          const proc = stream(width + ' 0 -125 -500 1375 1000 d1\nq 1500 0 0 1500 -125 -500 cm\n' +
            'BI /W 96 /H 96 /IM true /BPC 1 /D [1 0] /F /AHx ID\n' + mask + '>\nEI Q');
          widths.push(width);
          names.push('/g' + code);
          procs.push('/g' + code + ' ' + proc + ' 0 R');
          map.push('<' + code + '> <' + ch.split('').map(c => hex(c.charCodeAt(0), 4)).join('') + '>');
        }
        const cmap = stream('/CIDInit /ProcSet findresource begin\n12 dict begin\nbegincmap\n' +
          '/CIDSystemInfo << /Registry (Adobe) /Ordering (UCS) /Supplement 0 >> def\n' +
          '/CMapName /Offline-UCS def\n/CMapType 2 def\n1 begincodespacerange\n<00> <FF>\nendcodespacerange\n' +
          map.length + ' beginbfchar\n' + map.join('\n') + '\nendbfchar\nendcmap\nCMapName currentdict /CMap defineresource pop\nend end');
        numbers[font[0].font] = alloc('<< /Type /Font /Subtype /Type3 /FontBBox [-125 -500 1375 1000] ' +
          '/FontMatrix [0.001 0 0 0.001 0 0] /Resources << >> /FirstChar 1 /LastChar ' + font.length +
          ' /Widths [' + widths.join(' ') + '] /Encoding << /Type /Encoding /Differences [1 ' + names.join(' ') +
          '] >> /CharProcs << ' + procs.join(' ') + ' >> /ToUnicode ' + cmap + ' 0 R >>');
      }
    }
    return { commands, embed };
  }

  function PdfWriter() {
    const unicode = glyphFonts();
    const pages = []; // {w, h, ops: [], images: {name: objNum}}
    const imageObjs = []; // {bytes, w, h}
    return {
      addPage(w, h) {
        const pg = { w, h, ops: [], images: {} };
        pages.push(pg);
        const Y = y => h - y; // top-based coords in, PDF coords out
        return {
          text(x, y, s, opt) { // opt: {size, bold, italic, mono, color}
            const size = opt.size || 12;
            pg.ops.push('BT ' + rgb(opt.color || '111827') + ' rg 1 0 0 1 ' +
              (Math.round(x * 100) / 100) + ' ' + (Math.round((Y(y) - size * 0.8) * 100) / 100) + ' Tm ' + unicode.commands(s, opt, size) + ' ET');
          },
          rect(x, y, w2, h2, colorHex) {
            pg.ops.push(rgb(colorHex) + ' rg ' + x + ' ' + (Y(y) - h2) + ' ' + w2 + ' ' + h2 + ' re f');
          },
          line(x1, y1, x2, y2, colorHex, width) {
            pg.ops.push(rgb(colorHex) + ' RG ' + (width || 0.5) + ' w ' + x1 + ' ' + Y(y1) + ' m ' + x2 + ' ' + Y(y2) + ' l S');
          },
          jpeg(bytes, iw, ih, x, y, w2, h2) {
            const name = 'Im' + (imageObjs.length + 1);
            imageObjs.push({ bytes, w: iw, h: ih });
            pg.images[name] = imageObjs.length; // 1-based index into imageObjs
            pg.ops.push('q ' + w2 + ' 0 0 ' + h2 + ' ' + x + ' ' + (Y(y) - h2) + ' cm /' + name + ' Do Q');
          },
        };
      },
      build() {
        const objs = []; // strings or {stream: {head, bytes}}
        const alloc = v => { objs.push(v); return objs.length; };
        const fontNums = {};
        for (const [key, base] of [['F1', 'Helvetica'], ['F2', 'Helvetica-Bold'], ['F3', 'Helvetica-Oblique'], ['F4', 'Helvetica-BoldOblique'], ['F5', 'Courier']])
          fontNums[key] = alloc('<< /Type /Font /Subtype /Type1 /BaseFont /' + base + ' /Encoding /WinAnsiEncoding >>');
        unicode.embed(alloc, fontNums);
        const imgNums = imageObjs.map(im => alloc({ stream: {
          head: '<< /Type /XObject /Subtype /Image /Width ' + im.w + ' /Height ' + im.h + ' /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ' + im.bytes.length + ' >>',
          bytes: im.bytes,
        } }));
        const pageNums = [];
        const te = new TextEncoder();
        for (const pg of pages) {
          const content = pg.ops.join('\n');
          const cBytes = te.encode(content);
          const cNum = alloc({ stream: { head: '<< /Length ' + cBytes.length + ' >>', bytes: cBytes } });
          const xobj = Object.entries(pg.images).map(([nm, idx]) => '/' + nm + ' ' + imgNums[idx - 1] + ' 0 R').join(' ');
          const fonts = Object.entries(fontNums).map(([k, n]) => '/' + k + ' ' + n + ' 0 R').join(' ');
          const pNum = alloc('<< /Type /Page /Parent PAGES_REF /MediaBox [0 0 ' + pg.w + ' ' + pg.h + '] /Contents ' + cNum + ' 0 R ' +
            '/Resources << /Font << ' + fonts + ' >>' + (xobj ? ' /XObject << ' + xobj + ' >>' : '') + ' >> >>');
          pageNums.push(pNum);
        }
        const realPagesNum = alloc('<< /Type /Pages /Kids [' + pageNums.map(n => n + ' 0 R').join(' ') + '] /Count ' + pageNums.length + ' >>');
        const catNum = alloc('<< /Type /Catalog /Pages ' + realPagesNum + ' 0 R >>');
        // fix parent refs
        for (const n of pageNums) objs[n - 1] = objs[n - 1].replace('PAGES_REF', realPagesNum + ' 0 R');

        const chunks = [];
        let pos = 0;
        const push = b => { const bytes = typeof b === 'string' ? te.encode(b) : b; chunks.push(bytes); pos += bytes.length; };
        push('%PDF-1.4\n%\xE2\xE3\xCF\xD3\n');
        const offsets = [];
        objs.forEach((o, i) => {
          offsets[i] = pos;
          push((i + 1) + ' 0 obj\n');
          if (o && o.stream) { push(o.stream.head + '\nstream\n'); push(o.stream.bytes); push('\nendstream'); }
          else push(o);
          push('\nendobj\n');
        });
        const xref = pos;
        push('xref\n0 ' + (objs.length + 1) + '\n0000000000 65535 f \n');
        for (const off of offsets) push(String(off).padStart(10, '0') + ' 00000 n \n');
        push('trailer\n<< /Size ' + (objs.length + 1) + ' /Root ' + catNum + ' 0 R >>\nstartxref\n' + xref + '\n%%EOF\n');
        const total = chunks.reduce((a, c) => a + c.length, 0);
        const out = new Uint8Array(total);
        let o = 0;
        for (const c of chunks) { out.set(c, o); o += c.length; }
        return out;
      },
    };
  }
  Zen.PdfWriter = PdfWriter;

  async function toJpeg(drawFn, w, h, scale) {
    const cv = document.createElement('canvas');
    cv.width = Math.round(w * scale); cv.height = Math.round(h * scale);
    const ctx = cv.getContext('2d');
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, cv.width, cv.height);
    await drawFn(cv, ctx);
    const info = Zen.dataUrlBytes(cv.toDataURL('image/jpeg', 0.92));
    return { bytes: info.bytes, w: cv.width, h: cv.height };
  }

  /* ---------- slides -> pdf (rasterized pages) ---------- */
  async function slidesToPdf(doc) {
    const w = PdfWriter();
    for (const slide of doc.slides || []) {
      const im = await toJpeg(async cv => { await Zen.renderSlideToCanvas(slide, cv, cv.width / 1280); }, 1280, 720, 1.5);
      const pg = w.addPage(720, 405);
      pg.jpeg(im.bytes, im.w, im.h, 0, 0, 720, 405);
    }
    return w.build();
  }

  /* ---------- doc -> pdf (text layout) ---------- */
  const PAGE = { w: 612, h: 792, m: 72 };
  function docToPdfLayout(w, doc) {
    let pg = w.addPage(PAGE.w, PAGE.h);
    let y = PAGE.m;
    const maxW = PAGE.w - PAGE.m * 2;
    const ensure = need => {
      if (y + need > PAGE.h - PAGE.m) { pg = w.addPage(PAGE.w, PAGE.h); y = PAGE.m; }
    };
    const kindStyle = {
      h1: { size: 22, bold: true, before: 14, after: 6 }, h2: { size: 17, bold: true, before: 11, after: 5 },
      h3: { size: 14, bold: true, before: 8, after: 4 }, p: { size: 11, before: 0, after: 6 },
      quote: { size: 11, italic: true, color: '6B7280', before: 4, after: 6, indent: 14 },
      code: { size: 9.5, mono: true, before: 4, after: 8, indent: 10 },
      bullet: { size: 11, before: 0, after: 3, indent: 16, marker: '•' },
      number: { size: 11, before: 0, after: 3, indent: 16 },
      todo: { size: 11, before: 0, after: 3, indent: 16 },
    };
    let numCounter = 0;
    for (const b of doc.blocks || []) {
      if (b.kind !== 'number') numCounter = 0;
      if (b.kind === 'divider') { ensure(16); pg.line(PAGE.m, y + 8, PAGE.w - PAGE.m, y + 8, 'D1D5DB', 0.75); y += 16; continue; }
      if (b.kind === 'pagebreak') { pg = w.addPage(PAGE.w, PAGE.h); y = PAGE.m; continue; }
      if (b.kind === 'toc') {
        ensure(30);
        pg.text(PAGE.m, y, b.title || 'Contents', { size: 16, bold: true });
        y += 26;
        for (const h of (doc.blocks || []).filter(x => ['h1', 'h2', 'h3'].includes(x.kind) && (x.text || '').trim())) {
          ensure(16);
          const lvl = +h.kind[1];
          pg.text(PAGE.m + (lvl - 1) * 16, y, h.text, { size: 11 });
          y += 16;
        }
        y += 10;
        continue;
      }
      if (b.kind === 'callout') {
        const lines = String(b.text || '').split('\n');
        const need = lines.length * 16 + 16;
        ensure(need);
        pg.rect(PAGE.m, y, maxW, need, 'EEF2FF');
        pg.rect(PAGE.m, y, 3, need, '4F46E5');
        pg.text(PAGE.m + 12, y + 8, (b.icon || '') + ' ' + lines[0], { size: 11 });
        lines.slice(1).forEach((ln, i) => pg.text(PAGE.m + 12, y + 8 + (i + 1) * 16, ln, { size: 11 }));
        y += need + 8;
        continue;
      }
      if (b.kind === 'table') {
        const rows = b.rows || [];
        const nc = Math.max(1, ...rows.map(r => r.length));
        const cw = maxW / nc, rh = 20;
        for (let ri = 0; ri < rows.length; ri++) {
          ensure(rh + 2);
          if (b.header && ri === 0) pg.rect(PAGE.m, y, maxW, rh, 'F3F4F6');
          for (let ci = 0; ci < nc; ci++) {
            pg.line(PAGE.m + ci * cw, y, PAGE.m + ci * cw, y + rh, 'D1D5DB', 0.5);
            let s = String(rows[ri][ci] ?? '');
            while (s && textW(s, {}, 10) > cw - 10) s = s.slice(0, -1);
            pg.text(PAGE.m + ci * cw + 5, y + 5, s, { size: 10, bold: b.header && ri === 0 });
          }
          pg.line(PAGE.m + maxW, y, PAGE.m + maxW, y + rh, 'D1D5DB', 0.5);
          pg.line(PAGE.m, y, PAGE.m + maxW, y, 'D1D5DB', 0.5);
          y += rh;
        }
        pg.line(PAGE.m, y, PAGE.m + maxW, y, 'D1D5DB', 0.5);
        y += 10;
        continue;
      }
      if (b.kind === 'image' && b.src) continue; // images handled poorly in text flow; skipped (noted in docs)
      const st = kindStyle[b.kind] || kindStyle.p;
      y += st.before || 0;
      const indent = st.indent || 0;
      let prefix = '';
      if (b.kind === 'bullet') prefix = '•  ';
      if (b.kind === 'number') prefix = (++numCounter) + '.  ';
      if (b.kind === 'todo') prefix = (b.checked ? '[x]  ' : '[ ]  ');
      // inline run layout with wrapping
      const runs = (Array.isArray(b.runs) && b.runs.length) ? b.runs : [{ text: b.text || '' }];
      const lineH = st.size * 1.45;
      let x = PAGE.m + indent;
      ensure(lineH);
      if (b.kind === 'code') {
        const lines = String(b.text || '').split('\n');
        for (const ln of lines) {
          ensure(lineH);
          pg.rect(PAGE.m, y - 1, maxW, lineH + 2, 'F3F4F6');
          pg.text(PAGE.m + indent, y + 2, ln, { size: st.size, mono: true, color: '111827' });
          y += lineH;
        }
        y += st.after;
        continue;
      }
      if (b.kind === 'quote') pg.line(PAGE.m + 2, y, PAGE.m + 2, y + lineH, '4F46E5', 2);
      if (prefix) { pg.text(PAGE.m, y + 2, prefix, { size: st.size, color: '6B7280' }); }
      for (const r of runs) {
        const f = { size: st.size, bold: st.bold || r.bold, italic: st.italic || r.italic, mono: r.code,
          color: r.color ? Zen.hex6(r.color) : (st.color || '111827') };
        const words = String(r.text || '').split(/(\s+|[\u3000-\u9fff\uff00-\uffef])/u);
        for (const wd of words) {
          if (!wd) continue;
          const ww = textW(wd, f, st.size);
          if (x + ww > PAGE.m + maxW && x > PAGE.m + indent) {
            y += lineH; x = PAGE.m + indent;
            ensure(lineH);
            if (b.kind === 'quote') pg.line(PAGE.m + 2, y, PAGE.m + 2, y + lineH, '4F46E5', 2);
          }
          if (!/^\s+$/.test(wd) || x > PAGE.m + indent) {
            pg.text(x, y + 2, wd, f);
            x += ww;
          }
        }
      }
      y += lineH + (st.after || 4);
    }
  }
  async function docToPdf(doc) {
    const w = PdfWriter();
    docToPdfLayout(w, doc);
    return w.build();
  }

  /* ---------- sheet -> pdf (grid) ---------- */
  async function sheetToPdf(doc) {
    const w = PdfWriter();
    const values = Zen.evalSheetDoc(doc);
    const PW = 792, PH = 612, M = 36, RH = 16;
    (doc.sheets || []).forEach((tab, ti) => {
      let maxR = -1, maxC = -1;
      for (const key of Object.keys(tab.cells || {})) {
        const cl = tab.cells[key];
        if (!cl || cl.v == null || cl.v === '') continue;
        const [r, c] = key.split(',').map(Number);
        if (r > maxR) maxR = r;
        if (c > maxC) maxC = c;
      }
      if (maxR < 0) return;
      const colW = c => Math.min(200, ((tab.colWidths || {})[c] || 92) * 0.75);
      // split columns into page-width chunks
      const chunks = [];
      let cur = [], acc = 0;
      for (let c = 0; c <= maxC; c++) {
        const cw = colW(c);
        if (acc + cw > PW - M * 2 && cur.length) { chunks.push(cur); cur = []; acc = 0; }
        cur.push(c); acc += cw;
      }
      if (cur.length) chunks.push(cur);
      const rowsPerPage = Math.floor((PH - M * 2 - 24) / RH);
      for (const colChunk of chunks) {
        for (let r0 = 0; r0 <= maxR; r0 += rowsPerPage) {
          const pg = w.addPage(PW, PH);
          let y = M;
          pg.text(M, y, (doc.name || 'Sheet') + ' — ' + (tab.name || 'Sheet' + (ti + 1)), { size: 11, bold: true });
          y += 24;
          const rEnd = Math.min(maxR, r0 + rowsPerPage - 1);
          for (let r = r0; r <= rEnd; r++) {
            let x = M;
            for (const c of colChunk) {
              const cw = colW(c);
              const cl = (tab.cells || {})[r + ',' + c];
              if (cl && cl.v !== '' && cl.v != null) {
                const v = values.get(ti + ':' + r + ',' + c);
                let s = Zen.formatCellValue(v, cl.style);
                const st = cl.style || {};
                const f = { size: 9, bold: st.bold, italic: st.italic, color: st.color ? Zen.hex6(st.color) : '111827' };
                while (s && textW(s, f, 9) > cw - 8) s = s.slice(0, -1);
                const align = st.align || (typeof v === 'number' ? 'right' : 'left');
                const tw = textW(s, f, 9);
                const tx = align === 'right' ? x + cw - 4 - tw : align === 'center' ? x + (cw - tw) / 2 : x + 4;
                if (st.bg) pg.rect(x, y, cw, RH, Zen.hex6(st.bg));
                pg.text(tx, y + 3, s, f);
              }
              pg.line(x, y, x, y + RH, 'E5E7EB', 0.4);
              x += cw;
            }
            pg.line(x, y, x, y + RH, 'E5E7EB', 0.4);
            pg.line(M, y, x, y, 'E5E7EB', 0.4);
            y += RH;
          }
          pg.line(M, y, M + colChunk.reduce((a, c) => a + colW(c), 0), y, 'E5E7EB', 0.4);
        }
      }
    });
    return w.build();
  }

  Zen.exporters.pdf = async function (doc) {
    let bytes;
    if (doc.type === 'slides') bytes = await slidesToPdf(doc);
    else if (doc.type === 'doc') bytes = await docToPdf(doc);
    else if (doc.type === 'sheet') bytes = await sheetToPdf(doc);
    else throw new Error('unsupported type for PDF export');
    return { name: doc.name + '.pdf', blob: new Blob([bytes], { type: 'application/pdf' }) };
  };
})();
