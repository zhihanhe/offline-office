/* Import .pptx -> slides doc (counterpart to 81-export-pptx.js). */
(function () {
  const EMU = Zen.EMU;
  const F = Zen.xFirst, A = Zen.xAttr, ALL = Zen.xTag;
  const kid = (el, n) => Zen.xKids(el, n)[0] || null; // first DIRECT child only

  /* r:id — plain id and r:id share localName "id", so match on namespace. */
  function relId(el) {
    for (const a of el.attributes) if (a.localName === 'id' && /relationships/i.test(a.namespaceURI || '')) return a.value;
    return el.getAttribute('r:id');
  }
  const relsPathOf = part => {
    const i = part.lastIndexOf('/');
    return part.slice(0, i + 1) + '_rels/' + part.slice(i + 1) + '.rels';
  };
  function relOfType(rels, suffix) {
    for (const r of rels.values()) if (r.type.endsWith(suffix)) return r;
    return null;
  }
  function xmlOrNull(files, path) {
    try { return path ? Zen.zipXml(files, path) : null; } catch (e) { return null; }
  }

  /* Node containing a:srgbClr / a:sysClr / a:schemeClr -> '#rrggbb' or null. */
  function color(node, theme) {
    if (!node) return null;
    const srgb = F(node, 'srgbClr');
    if (srgb) return '#' + String(A(srgb, 'val') || '000000').slice(0, 6).toLowerCase();
    const sys = F(node, 'sysClr');
    if (sys) return '#' + String(A(sys, 'lastClr') || 'ffffff').toLowerCase();
    const sch = F(node, 'schemeClr');
    if (sch && theme) {
      const v = A(sch, 'val');
      return theme[{ tx1: 'dk1', bg1: 'lt1', tx2: 'dk2', bg2: 'lt2' }[v] || v] || null;
    }
    return null;
  }
  function loadTheme(files, path) {
    const doc = xmlOrNull(files, path);
    const out = {};
    const scheme = doc && F(doc, 'clrScheme');
    if (scheme) for (const c of scheme.children) {
      const v = color(c, null);
      if (v) out[c.localName] = v; // dk1/lt1/dk2/lt2/accent1..6/hlink/folHlink
    }
    return out;
  }

  /* a:xfrm of an spPr -> EMU rect {x,y,cx,cy,rot°} or null. */
  function rawXfrm(spPr) {
    const xf = kid(spPr, 'xfrm');
    const off = kid(xf, 'off'), ext = kid(xf, 'ext');
    if (!off || !ext) return null;
    return { x: +A(off, 'x') || 0, y: +A(off, 'y') || 0, cx: +A(ext, 'cx') || 0, cy: +A(ext, 'cy') || 0,
      rot: (+A(xf, 'rot') || 0) / 60000 };
  }
  /* EMU rect through the group transform g into stage px. */
  function toPx(r, g, env) {
    return {
      x: Math.round((g.ox + r.x * g.kx) / EMU * env.sx),
      y: Math.round((g.oy + r.y * g.ky) / EMU * env.sy),
      w: Math.round(r.cx * g.kx / EMU * env.sx),
      h: Math.round(r.cy * g.ky / EMU * env.sy),
      rot: Math.round(r.rot * 100) / 100,
    };
  }

  /* Placeholder position: match idx (then type) in the layout, then master. */
  const TITLE = { title: 1, ctrTitle: 1 };
  function phRect(ph, env) {
    const idx = A(ph, 'idx'), type = A(ph, 'type');
    for (const part of [env.layoutDoc, env.masterDoc]) {
      if (!part) continue;
      let byType = null;
      for (const cand of ALL(part, 'sp')) {
        const cph = F(cand, 'ph');
        if (!cph) continue;
        const r = rawXfrm(kid(cand, 'spPr'));
        if (!r) continue;
        if (idx != null && A(cph, 'idx') === idx) return r;
        const ct = A(cph, 'type');
        if (!byType && (ct === type || (TITLE[ct] && TITLE[type]))) byType = r;
      }
      if (byType) return byType;
    }
    return null;
  }

  function paraText(p) {
    let t = '';
    for (const c of p.children) {
      if (c.localName === 'r' || c.localName === 'fld') { const tn = F(c, 't'); if (tn) t += tn.textContent; }
      else if (c.localName === 'br') t += '\n';
    }
    const pPr = kid(p, 'pPr');
    const bullet = !!(pPr && !F(pPr, 'buNone') && (F(pPr, 'buChar') || F(pPr, 'buAutoNum')));
    return { t, bullet };
  }
  const FONT_OF = tf => /courier|consolas|menlo|monaco|mono(?!type)/i.test(tf) ? 'mono'
    : /sans/i.test(tf) ? 'sans'
    : /times|georgia|serif|cambria|garamond|palatino|book antiqua/i.test(tf) ? 'serif' : 'sans';

  /* txBody -> text/style fields. Whole box styled from the first run (defRPr fallback). */
  function parseTx(tx, env) {
    const lines = [];
    let rPr = null, defRPr = null, algn = null;
    for (const p of Zen.xKids(tx, 'p')) {
      const { t, bullet } = paraText(p);
      lines.push(bullet && t ? '• ' + t : t);
      const pPr = kid(p, 'pPr');
      if (algn == null && pPr) algn = A(pPr, 'algn');
      if (!rPr) {
        rPr = kid(kid(p, 'r'), 'rPr');
        if (!defRPr) defRPr = kid(pPr, 'defRPr');
      }
    }
    const prop = n => { const v = rPr ? A(rPr, n) : null; return v != null ? v : (defRPr ? A(defRPr, n) : null); };
    const node = n => kid(rPr, n) || kid(defRPr, n);
    const sz = +prop('sz'); // hundredths of a point -> px = sz/100/0.75
    const latin = node('latin');
    const out = {
      text: lines.join('\n'),
      fontSize: sz ? Math.round(sz / 75 * env.k * 10) / 10 : 28,
      color: color(node('solidFill'), env.theme) || '#111827',
      align: algn === 'ctr' ? 'center' : algn === 'r' ? 'right' : 'left',
      font: FONT_OF((latin && A(latin, 'typeface')) || ''),
    };
    if (prop('b') === '1') out.bold = true;
    if (prop('i') === '1') out.italic = true;
    return out;
  }

  const ARROW_END = t => !!t && ['triangle', 'arrow', 'stealth'].indexOf(A(t, 'type')) >= 0;
  /* a:ln w is EMU: /12700 = pt, pt/0.75 = px, i.e. /9525. */
  const lnPx = (ln, dflt) => { const w = ln && +A(ln, 'w'); return w ? Math.round(w / 9525 * 100) / 100 : dflt; };

  function lineElement(spPr, box, env) {
    const ln = kid(spPr, 'ln');
    const arrow = ARROW_END(kid(ln, 'tailEnd')) || ARROW_END(kid(ln, 'headEnd'));
    const h = Math.max(box.h, arrow ? 24 : 20); // exporter writes cy=0; keep the centre line put
    const el = { id: Zen.uid('e'), kind: 'shape', shape: arrow ? 'arrow' : 'line',
      x: box.x, y: Math.round(box.y + box.h / 2 - h / 2), w: Math.max(1, box.w), h,
      fill: color(kid(ln, 'solidFill'), env.theme) || '#111827', strokeWidth: lnPx(ln, 3) };
    if (box.rot) el.rotate = box.rot;
    return el;
  }

  function spElement(sp, env, g) {
    const spPr = kid(sp, 'spPr');
    const nv = kid(sp, 'nvSpPr');
    const ph = nv && F(nv, 'ph');
    const cNv = kid(nv, 'cNvSpPr');
    const txBox = !!cNv && A(cNv, 'txBox') === '1';
    const phType = (ph && A(ph, 'type')) || '';
    const tx = F(sp, 'txBody');
    let r = rawXfrm(spPr);

    const parsed = tx ? parseTx(tx, env) : null;
    if (parsed && (parsed.text.trim() !== '' || txBox || ['title', 'ctrTitle', 'subTitle', 'body'].indexOf(phType) >= 0)) {
      if (!r && ph) r = phRect(ph, env);
      let box;
      if (r) box = toPx(r, g, env);
      else { box = { x: 80, y: 80, w: 1120, h: 120, rot: 0 }; env.n.ph++; }
      const el = { id: Zen.uid('e'), kind: 'text', x: box.x, y: box.y, w: box.w, h: box.h, ...parsed };
      if (box.rot) el.rotate = box.rot;
      return el;
    }

    const geom = spPr && (kid(spPr, 'prstGeom') || kid(spPr, 'custGeom'));
    if (!geom) return null; // nothing renderable
    let box;
    if (!r && ph) r = phRect(ph, env);
    if (r) box = toPx(r, g, env);
    else { box = { x: 490, y: 260, w: 300, h: 200, rot: 0 }; env.n.ph++; }

    const prst = geom.localName === 'custGeom' ? 'custom' : (A(geom, 'prst') || 'rect');
    if (prst === 'line' || /Connector/.test(prst)) return lineElement(spPr, box, env);

    let shape;
    if (/arrow/i.test(prst)) shape = 'arrow';
    else if (prst === 'ellipse' || prst === 'circle') shape = 'ellipse';
    else if (prst === 'rect' || prst === 'roundRect') shape = 'rect';
    else { shape = 'rect'; env.n.geo++; }

    const noFill = !!kid(spPr, 'noFill');
    let fill = color(kid(spPr, 'solidFill'), env.theme);
    if (!fill && !noFill) fill = color(kid(kid(sp, 'style'), 'fillRef'), env.theme); // p:style theme fill
    const ln = kid(spPr, 'ln');
    const lnColor = ln && !kid(ln, 'noFill') ? color(kid(ln, 'solidFill'), env.theme) : null;

    const el = { id: Zen.uid('e'), kind: 'shape', shape, x: box.x, y: box.y, w: box.w, h: box.h,
      fill: fill || (noFill ? '#00000000' : '#4f46e5') };
    if (shape === 'arrow') { el.fill = fill || lnColor || '#111827'; el.strokeWidth = lnPx(ln, 3); }
    else if (lnColor) { el.stroke = lnColor; el.strokeWidth = lnPx(ln, 1.33); }
    if (prst === 'roundRect') {
      const gd = F(geom, 'gd');
      const m = gd && /val (\d+)/.exec(A(gd, 'fmla') || '');
      el.radius = m ? Math.round(+m[1] / 100000 * Math.min(box.w, box.h)) : 8;
    }
    if (box.rot) el.rotate = box.rot;
    return el;
  }

  function cxnElement(cxn, env, g) {
    const spPr = kid(cxn, 'spPr');
    const r = rawXfrm(spPr);
    if (!r) return null;
    return lineElement(spPr, toPx(r, g, env), env);
  }

  function picElement(pic, env, g) {
    const blip = F(pic, 'blip');
    const rel = blip ? env.rels.get(A(blip, 'embed')) : null;
    const path = rel && Zen.resolvePart(env.slidePath, rel.target);
    const bytes = path && env.files.get(path);
    const src = bytes ? Zen.bytesToDataUrl(bytes, path) : null;
    if (!src) { env.n.img++; return null; } // EMF/WMF or missing part
    const r = rawXfrm(kid(pic, 'spPr'));
    const box = r ? toPx(r, g, env) : { x: 340, y: 160, w: 600, h: 400, rot: 0 };
    const el = { id: Zen.uid('e'), kind: 'image', x: box.x, y: box.y, w: box.w, h: box.h, src };
    if (box.rot) el.rotate = box.rot;
    return el;
  }

  /* Walk an spTree; g is the accumulated group transform (EMU-space, per axis). */
  function walk(tree, env, out, g) {
    for (const node of tree.children) {
      const ln = node.localName;
      let el = null;
      if (ln === 'sp') el = spElement(node, env, g);
      else if (ln === 'cxnSp') el = cxnElement(node, env, g);
      else if (ln === 'pic') el = picElement(node, env, g);
      else if (ln === 'graphicFrame') env.n.frames++; // tables/charts: not modelled
      else if (ln === 'grpSp') {
        const xf = kid(kid(node, 'grpSpPr'), 'xfrm');
        let g2 = g;
        if (xf) {
          const off = kid(xf, 'off'), ext = kid(xf, 'ext'), chOff = kid(xf, 'chOff'), chExt = kid(xf, 'chExt');
          const kx = +A(chExt, 'cx') ? (+A(ext, 'cx') || 0) / +A(chExt, 'cx') : 1;
          const ky = +A(chExt, 'cy') ? (+A(ext, 'cy') || 0) / +A(chExt, 'cy') : 1;
          const ox = (+A(off, 'x') || 0) - (+A(chOff, 'x') || 0) * kx;
          const oy = (+A(off, 'y') || 0) - (+A(chOff, 'y') || 0) * ky;
          g2 = { ox: g.ox + ox * g.kx, oy: g.oy + oy * g.ky, kx: g.kx * kx, ky: g.ky * ky };
        }
        walk(node, env, out, g2);
      }
      if (el) out.push(el);
    }
  }

  function slideBg(docs, theme) {
    for (const d of docs) { // slide, then layout, then master
      const bg = d && F(d, 'bg');
      if (!bg) continue;
      const c = color(F(bg, 'bgPr'), theme) || color(F(bg, 'bgRef'), theme);
      if (c) return c;
    }
    return '#ffffff';
  }

  function notesText(files, slidePath, rels) {
    const rel = relOfType(rels, '/notesSlide');
    const d = rel && xmlOrNull(files, Zen.resolvePart(slidePath, rel.target));
    if (!d) return null;
    const lines = [];
    for (const sp of ALL(d, 'sp')) {
      const ph = F(sp, 'ph');
      if (!ph || A(ph, 'type') !== 'body') continue;
      const tx = F(sp, 'txBody');
      if (tx) for (const p of Zen.xKids(tx, 'p')) lines.push(paraText(p).t);
    }
    const txt = lines.join('\n').replace(/^\n+|\n+$/g, '');
    return txt || null;
  }

  Zen.importers = Zen.importers || {};
  Zen.importExt = Zen.importExt || {};
  Zen.importExt.pptx = 'pptx';

  Zen.importers.pptx = async function (bytes, fileName) {
    if (!(bytes instanceof Uint8Array)) bytes = new Uint8Array(bytes);
    const files = await Zen.unzip(bytes);
    const pres = Zen.zipXml(files, 'ppt/presentation.xml');
    if (!pres) throw new Error('not a PowerPoint file (ppt/presentation.xml is missing)');
    const presRels = Zen.relTargets(files, 'ppt/_rels/presentation.xml.rels');
    const sz = F(pres, 'sldSz');
    const cxEmu = (sz && +A(sz, 'cx')) || 12192000;
    const cyEmu = (sz && +A(sz, 'cy')) || 6858000;
    // Each axis scales independently so any deck size fills the 1280x720 stage
    // (a 4:3 deck stretches ~1.33x horizontally); fonts use the smaller factor
    // so text still fits its box.
    const sx = 1280 / (cxEmu / EMU), sy = 720 / (cyEmu / EMU);
    const k = Math.min(sx, sy);

    const slidePaths = [];
    for (const sid of ALL(pres, 'sldId')) {
      const rel = presRels.get(relId(sid));
      if (rel) slidePaths.push(Zen.resolvePart('ppt/presentation.xml', rel.target));
    }
    if (!slidePaths.length) { // no usable sldIdLst: fall back to part names
      for (const name of files.keys()) if (/^ppt\/slides\/slide\d+\.xml$/.test(name)) slidePaths.push(name);
      slidePaths.sort((a, b) => +/slide(\d+)\.xml$/.exec(a)[1] - +/slide(\d+)\.xml$/.exec(b)[1]);
    }
    if (!slidePaths.length) throw new Error('presentation contains no slides');

    const themes = new Map();
    const n = { frames: 0, img: 0, geo: 0, ph: 0 };
    const slides = [];
    for (const slidePath of slidePaths) {
      const slideDoc = xmlOrNull(files, slidePath);
      if (!slideDoc) throw new Error('slide part missing or malformed: ' + slidePath);
      const rels = Zen.relTargets(files, relsPathOf(slidePath));
      const layoutRel = relOfType(rels, '/slideLayout');
      const layoutPath = layoutRel && Zen.resolvePart(slidePath, layoutRel.target);
      const layoutDoc = xmlOrNull(files, layoutPath);
      const layoutRels = layoutPath ? Zen.relTargets(files, relsPathOf(layoutPath)) : new Map();
      const masterRel = relOfType(layoutRels, '/slideMaster');
      const masterPath = masterRel && Zen.resolvePart(layoutPath, masterRel.target);
      const masterDoc = xmlOrNull(files, masterPath);
      const masterRels = masterPath ? Zen.relTargets(files, relsPathOf(masterPath)) : new Map();
      const themeRel = relOfType(masterRels, '/theme');
      const themePath = (themeRel && Zen.resolvePart(masterPath, themeRel.target)) || 'ppt/theme/theme1.xml';
      if (!themes.has(themePath)) themes.set(themePath, loadTheme(files, themePath));

      const env = { files, slidePath, rels, sx, sy, k, theme: themes.get(themePath), layoutDoc, masterDoc, n };
      const elements = [];
      const tree = F(slideDoc, 'spTree');
      if (tree) walk(tree, env, elements, { ox: 0, oy: 0, kx: 1, ky: 1 });
      const slide = { id: Zen.uid('s'), background: slideBg([slideDoc, layoutDoc, masterDoc], env.theme), elements };
      const spk = notesText(files, slidePath, rels);
      if (spk) slide.notes = spk;
      slides.push(slide);
    }

    const report = { ok: true, notes: [] };
    if (n.frames) report.notes.push(n.frames + ' charts/tables were not imported');
    if (n.img) report.notes.push(n.img + ' images could not be imported (missing or EMF/WMF)');
    if (n.geo) report.notes.push(n.geo + ' shapes with unsupported geometry were imported as rectangles');
    if (n.ph) report.notes.push(n.ph + ' placeholders without a position were given a default box');
    if (Math.abs(sx / sy - 1) > 0.01) {
      report.notes.push('deck was ' + Math.round(cxEmu / EMU) + 'x' + Math.round(cyEmu / EMU) + 'px — axes scaled independently to fit 1280x720');
    }
    const name = String(fileName || '').replace(/\.pptx$/i, '') || 'Imported deck';
    return { doc: { id: Zen.uid('d'), type: 'slides', name, slides }, report };
  };
})();
