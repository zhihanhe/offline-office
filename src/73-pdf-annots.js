/* PDF editor v2: canvas viewer built on the renderer, text layer for
   selection/search, annotation tools, and page operations. Annotations live in
   the workspace JSON (so they stay editable forever) and are also written as
   real PDF /Annot objects on export. */
(function () {
  const Name = n => ({ name: n });
  const TOOLS = [
    { id: 'select', label: '↖', title: '选择和阅读' },
    { id: 'highlight', label: '▨', title: '高亮文字' },
    { id: 'note', label: '📌', title: '便笺' },
    { id: 'text', label: 'T', title: '文本框' },
    { id: 'ink', label: '✎', title: '画笔' },
    { id: 'rect', label: '▭', title: '矩形' },
    { id: 'arrow', label: '↗', title: '箭头' },
    { id: 'erase', label: '⌫', title: '删除批注' },
  ];

  const enc = s => {
    const out = new Uint8Array(s.length);
    for (let i = 0; i < s.length; i++) out[i] = s.charCodeAt(i) & 0xff;
    return out;
  };
  const pdfStr = s => String(s).replace(/[\\()]/g, c => '\\' + c);

  /* Appearance stream so viewers that don't synthesise one still draw the
     annotation. BBox is in page space and the default identity Matrix applies,
     so the content stream uses the same coordinates as the annotation. */
  function appearance(a, rect, rgb) {
    const [r, g, b] = rgb;
    let ops = '';
    let res = { ExtGState: { dict: { GS: { dict: { Type: { name: 'ExtGState' }, ca: a.kind === 'highlight' ? 0.4 : 1, CA: 1, BM: { name: a.kind === 'highlight' ? 'Multiply' : 'Normal' } } } } } };
    if (a.kind === 'highlight') {
      ops += '/GS gs ' + r + ' ' + g + ' ' + b + ' rg\n';
      for (const q of a.rects || []) ops += [q.x, q.y, q.w, q.h].join(' ') + ' re f\n';
    } else if (a.kind === 'rect') {
      ops += (a.width || 2) + ' w ' + r + ' ' + g + ' ' + b + ' RG\n' + [a.x, a.y, a.w, a.h].join(' ') + ' re S\n';
    } else if (a.kind === 'ink') {
      ops += (a.width || 2) + ' w 1 J 1 j ' + r + ' ' + g + ' ' + b + ' RG\n';
      (a.points || []).forEach((p, i) => { ops += p.x + ' ' + p.y + (i ? ' l\n' : ' m\n'); });
      ops += 'S\n';
    } else if (a.kind === 'arrow') {
      const ang = Math.atan2(a.y2 - a.y, a.x2 - a.x), hl = 10;
      ops += (a.width || 2) + ' w 1 J ' + r + ' ' + g + ' ' + b + ' RG\n' +
        a.x + ' ' + a.y + ' m ' + a.x2 + ' ' + a.y2 + ' l S\n' +
        (a.x2 - hl * Math.cos(ang - 0.4)) + ' ' + (a.y2 - hl * Math.sin(ang - 0.4)) + ' m ' + a.x2 + ' ' + a.y2 + ' l ' +
        (a.x2 - hl * Math.cos(ang + 0.4)) + ' ' + (a.y2 - hl * Math.sin(ang + 0.4)) + ' l S\n';
    } else if (a.kind === 'note') {
      ops += r + ' ' + g + ' ' + b + ' rg\n' + [a.x, a.y, 20, 20].join(' ') + ' re f\n' +
        '0.1 0.1 0.1 RG 1 w ' + [a.x + 4, a.y + 13, a.x + 16, a.y + 13].join(' ').replace(/^(\S+ \S+) /, '$1 m ') + ' l S\n' +
        (a.x + 4) + ' ' + (a.y + 9) + ' m ' + (a.x + 13) + ' ' + (a.y + 9) + ' l S\n';
    } else if (a.kind === 'text') {
      const size = a.size || 12;
      res.Font = { dict: { Helv: { dict: { Type: { name: 'Font' }, Subtype: { name: 'Type1' }, BaseFont: { name: 'Helvetica' }, Encoding: { name: 'WinAnsiEncoding' } } } } };
      ops += 'BT /Helv ' + size + ' Tf ' + r + ' ' + g + ' ' + b + ' rg\n';
      String(a.text || '').split('\n').forEach((ln, i) => {
        ops += '1 0 0 1 ' + a.x + ' ' + (a.y + (a.h || 24) - size - i * size * 1.25) + ' Tm (' + pdfStr(ln) + ') Tj\n';
      });
      ops += 'ET\n';
    } else return null;
    const bytes = enc(ops);
    return { stream: { dict: {
      Type: { name: 'XObject' }, Subtype: { name: 'Form' },
      BBox: rect, Resources: { dict: res },
    }, bytes } };
  }

  /* Workspace annotation -> PDF /Annot dictionary (PDF user space). */
  function toPdfAnnot(a) {
    const rgb = hex => {
      const h = (hex || '#ffd400').replace('#', '');
      return [parseInt(h.substr(0, 2), 16) / 255, parseInt(h.substr(2, 2), 16) / 255, parseInt(h.substr(4, 2), 16) / 255]
        .map(v => Math.round(v * 1000) / 1000);
    };
    const base = { Type: Name('Annot'), F: 4, C: rgb(a.color), M: { str: 'D:' + new Date(a.t || Date.now()).toISOString().replace(/[-:T]/g, '').slice(0, 14) } };
    if (a.text) {
      // PDF text strings use a BOM and UTF-16BE for non-ASCII content.
      const text = String(a.text);
      const wide = c => String.fromCharCode(c.charCodeAt(0) >> 8, c.charCodeAt(0) & 255);
      base.Contents = { str: /[^\x00-\x7f]/.test(text) ? '\xfe\xff' + text.split('').map(wide).join('') : text };
    }
    const col = rgb(a.color);
    const pack = (dict, rect) => ({ dict: Object.assign(base, dict, { Rect: rect }), ap: appearance(a, rect, col) });

    if (a.kind === 'highlight') {
      const quads = [];
      for (const r of a.rects || []) quads.push(r.x, r.y + r.h, r.x + r.w, r.y + r.h, r.x, r.y, r.x + r.w, r.y);
      const xs = (a.rects || []).flatMap(r => [r.x, r.x + r.w]);
      const ys = (a.rects || []).flatMap(r => [r.y, r.y + r.h]);
      if (!xs.length) return null;
      return pack({ Subtype: Name('Highlight'), QuadPoints: quads, CA: 0.4 },
        [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)]);
    }
    if (a.kind === 'note') {
      return pack({ Subtype: Name('Text'), Name: Name('Comment'), Open: false }, [a.x, a.y, a.x + 20, a.y + 20]);
    }
    if (a.kind === 'text') {
      return pack({ Subtype: Name('FreeText'), DA: { str: '/Helv ' + (a.size || 12) + ' Tf ' + col.join(' ') + ' rg' } },
        [a.x, a.y, a.x + (a.w || 160), a.y + (a.h || 24)]);
    }
    if (a.kind === 'ink') {
      const flat = (a.points || []).map(p => [p.x, p.y]).flat();
      if (!flat.length) return null;
      const xs = (a.points || []).map(p => p.x), ys = (a.points || []).map(p => p.y);
      const w = a.width || 2;
      return pack({ Subtype: Name('Ink'), InkList: [flat], BS: { dict: { W: w } } },
        [Math.min(...xs) - w, Math.min(...ys) - w, Math.max(...xs) + w, Math.max(...ys) + w]);
    }
    if (a.kind === 'rect') {
      const w = a.width || 2;
      return pack({ Subtype: Name('Square'), BS: { dict: { W: w } } },
        [a.x - w, a.y - w, a.x + a.w + w, a.y + a.h + w]);
    }
    if (a.kind === 'arrow') {
      const w = a.width || 2;
      return pack({ Subtype: Name('Line'), L: [a.x, a.y, a.x2, a.y2], LE: [Name('None'), Name('OpenArrow')], BS: { dict: { W: w } } },
        [Math.min(a.x, a.x2) - 12, Math.min(a.y, a.y2) - 12, Math.max(a.x, a.x2) + 12, Math.max(a.y, a.y2) + 12]);
    }
    return null;
  }
  Zen.pdfAnnotToPdf = toPdfAnnot;

  Zen.editors.pdf = function (root, doc) {
    doc.annotations = doc.annotations || [];
    const S = { zoom: 1.2, tool: 'select', color: '#ffd400', page: 0, pages: 0, textLayers: new Map() };
    let parsed = null;

    const toolbar = Zen.el('div', { class: 'fmt-toolbar' });
    const note = Zen.el('div', { class: 'pdf-note' });
    const pagesBar = Zen.el('div', { class: 'pdf-pages' });
    const viewer = Zen.el('div', { style: { flex: '1', overflow: 'auto', background: '#52525b', padding: '18px 0', minHeight: '0' } });
    const wrap = Zen.el('div', { class: 'pdf-view' }, note, pagesBar, viewer);
    root.append(toolbar, wrap);

    const pageEls = [];
    const mobile = Zen.mobile.active;
    const percent = Zen.el('span', { class: 'zoom-percent', 'aria-live': 'polite' });
    let fit = mobile, pageWidth = 0, pageObserver, disposed = false;
    const jump = Zen.el('button', { class: 'page-jump', 'aria-label': '跳转到指定页', onclick: () => {
      if (!parsed) return;
      const input = Zen.el('input', { type: 'number', inputmode: 'numeric', class: 'rename',
        min: 1, max: S.pages, value: S.page + 1, 'aria-label': '页码' });
      const go = () => {
        const i = input.valueAsNumber - 1;
        if (!Number.isInteger(i) || !pageEls[i]) { input.select(); return; }
        close();
        viewer.scrollTop = pageEls[i].holder.offsetTop - 8;
      };
      const close = Zen.dialog({ title: '转到页面（共 ' + S.pages + ' 页）', body: input,
        actions: [{ label: '取消' }, { label: '跳转', primary: true, onclick: go }] });
      input.onkeydown = e => { if (e.key === 'Enter') go(); };
      input.focus(); input.select();
    } });
    function updatePage() {
      let lo = 0, hi = pageEls.length - 1;
      const y = viewer.scrollTop <= 1 ? 0 : viewer.scrollTop + viewer.clientHeight * .35;
      while (lo < hi) {
        const mid = Math.ceil((lo + hi) / 2);
        if (pageEls[mid].holder.offsetTop <= y) lo = mid;
        else hi = mid - 1;
      }
      S.page = lo;
      jump.textContent = (lo + 1) + '/' + S.pages;
    }
    function fitWidth() {
      return Zen.clamp((viewer.clientWidth - 16) / Math.max(1, pageWidth), .001, 4);
    }
    // The displayed width can change independently from the raster resolution.
    // Keep ink, text selection and pointer coordinates in the same PDF unit space.
    function sizePage(pe) {
      if (!pe.size) return;
      const w = pe.size.w, h = pe.size.h;
      pe.overlay.style.width = pe.holder.style.width = pe.cv.style.width = (w * S.zoom) + 'px';
      pe.overlay.style.height = pe.cv.style.height = (h * S.zoom) + 'px';
      if (mobile) Object.assign(pe.textLayer.style, {
        width: w + 'px', height: h + 'px', transformOrigin: '0 0', transform: 'scale(' + S.zoom + ')',
      });
    }
    function zoom(delta) {
      if (!parsed) return;
      const old = S.zoom;
      fit = !delta;
      S.zoom = fit ? fitWidth() : Zen.clamp(old + delta, mobile ? Math.min(.35, fitWidth()) : .4, 4);
      if (!mobile) {
        renderAll().then(() => { pageEls.forEach(bindPage); applyTool(); });
      } else {
        const x = (viewer.scrollLeft + viewer.clientWidth / 2) / old, y = viewer.scrollTop / old;
        pageEls.forEach(sizePage);
        viewer.scrollLeft = fit ? 0 : x * S.zoom - viewer.clientWidth / 2;
        viewer.scrollTop = y * S.zoom;
        updatePage();
      }
      renderToolbar();
    }
    function applyTool() {
      for (const pe of pageEls) {
        const select = S.tool === 'select' || S.tool === 'highlight';
        pe.textLayer.style.pointerEvents = select ? 'auto' : 'none';
        pe.hit.style.pointerEvents = select ? 'none' : 'auto';
        pe.hit.style.touchAction = select ? 'auto' : 'none';
        pe.hit.style.cursor = S.tool === 'erase' ? 'not-allowed' : 'crosshair';
      }
    }
    if (mobile) {
      viewer.className = 'pdf-scroll';
      viewer.addEventListener('scroll', updatePage, { passive: true });
      root.mobileControls = [
        Zen.el('button', { 'aria-label': '缩小', onclick: () => zoom(-.2) }, '−'), percent,
        Zen.el('button', { 'aria-label': '放大', onclick: () => zoom(.2) }, Zen.icons.plus()),
        Zen.el('button', { onclick: () => zoom(0) }, '适宽'), jump,
      ];
      root.onMobileRead = () => {
        if (S.tool !== 'select') { S.tool = 'select'; applyTool(); renderToolbar(); }
      };
      let lastWidth;
      const observer = new ResizeObserver(() => {
        if (lastWidth === viewer.clientWidth) return;
        lastWidth = viewer.clientWidth;
        if (fit && parsed && pageWidth && lastWidth) zoom(0);
      });
      observer.observe(viewer);
      Zen.editorCleanup = () => {
        disposed = true;
        observer.disconnect();
        pageObserver?.disconnect();
        S.textLayers.clear();
        viewer.replaceChildren();
        pageEls.length = 0;
      };
    }

    function refreshNote(extra) {
      note.textContent = '';
      note.append((S.pages || 0) + ' 页');
      if (extra) note.append(' — ' + extra);
      if (parsed && parsed.crypt) {
        const p = parsed.crypt.perms || {};
        const restricted = Object.keys(p).filter(k => p[k] === false);
        note.append(Zen.el('span', { class: 'chip', style: { marginLeft: '8px' } },
          '🔓 decrypted' + (restricted.length ? ' · was restricted: ' + restricted.join(', ') : '')));
        note.append(Zen.el('button', { class: 'btn subtle', onclick: () => saveCopy(true) }, '保存解锁副本'));
      }
    }

    /* ---------- rendering ---------- */
    async function renderAll() {
      if (disposed) return;
      pageObserver?.disconnect();
      S.textLayers.clear();
      viewer.textContent = '';
      pageEls.length = 0;
      for (let i = 0; i < S.pages; i++) {
        const holder = Zen.el('div', { style: { position: 'relative', margin: '0 auto 18px', boxShadow: '0 2px 12px rgba(0,0,0,.4)', background: '#fff', width: 'fit-content' } });
        const cv = document.createElement('canvas');
        const overlay = Zen.el('canvas', { style: { position: 'absolute', inset: '0', pointerEvents: 'none' } });
        const hit = Zen.el('div', { style: { position: 'absolute', inset: '0', cursor: 'crosshair' } });
        const textLayer = Zen.el('div', { style: { position: 'absolute', inset: '0', overflow: 'hidden', pointerEvents: 'none' } });
        holder.append(cv, textLayer, overlay, hit);
        viewer.append(holder);
        pageEls.push({ holder, cv, overlay, hit, textLayer, index: i, size: null });
      }
      if (!mobile || S.pages <= 4 || !window.IntersectionObserver) {
        for (const pe of pageEls) {
          if (disposed) break;
          await renderPage(pe);
        }
        return;
      }
      // Reserve page geometry, but keep only the visible pages and their
      // immediate neighbours rasterized. Fast scrolling can skip whole pages.
      const pending = new Set();
      let running = false;
      function release(pe) {
        pe.cv.width = pe.overlay.width = 0;
        pe.textLayer.replaceChildren();
        S.textLayers.delete(pe.index);
        pe.ready = false;
      }
      async function paintVisible() {
        if (running) return;
        running = true;
        try {
          for (const pe of pending) {
            pending.delete(pe);
            if (disposed || !pe.holder.isConnected) return;
            if (pe.ready || !pe.near) continue;
            pe.busy = true;
            await renderPage(pe);
            pe.busy = false;
            if (!pe.near) release(pe);
          }
        } finally { running = false; }
      }
      pageObserver = new IntersectionObserver(entries => {
        if (disposed) return;
        for (const entry of entries) {
          const pe = entry.target.page;
          pe.near = entry.isIntersecting;
          if (pe.near) pending.add(pe);
          else if (!pe.busy && pe.ready) release(pe);
        }
        paintVisible();
      }, { root: viewer, rootMargin: '480px 0px' });
      for (const pe of pageEls) {
        const { width, height } = Zen.PdfRender.pageSize(parsed, pe.index);
        pe.size = { w: width, h: height };
        pe.holder.page = pe;
        pe.cv.width = pe.overlay.width = 0;
        sizePage(pe);
        pageObserver.observe(pe.holder);
      }
    }

    async function renderPage(pe) {
      try {
        const box = Zen.PdfRender.pageSize(parsed, pe.index);
        pe.scale = mobile ? Math.min(2, Math.max(1.2, S.zoom * devicePixelRatio),
          Math.sqrt(3e6 / Math.max(1, box.width * box.height))) : S.zoom;
        const info = await Zen.PdfRender.renderPage(parsed, pe.index, pe.cv, pe.scale);
        pe.ready = true;
        pe.size = { w: info.width, h: info.height };
        pe.cv.style.display = 'block';
        pe.overlay.width = pe.cv.width;
        pe.overlay.height = pe.cv.height;
        sizePage(pe);
        drawAnnots(pe);
        if (mobile) await buildTextLayer(pe);
        else buildTextLayer(pe);
      } catch (e) {
        pe.cv.style.display = 'none';
        pe.holder.querySelector('.page-failure')?.remove();
        pe.holder.append(Zen.el('div', { class: 'page-failure', style: { padding: '30px', color: '#f87171', fontSize: '13px', width: mobile ? '100%' : '600px' } },
          'This page could not be rendered (' + e.message + '). The original file is unchanged; use “Open in browser viewer” to read it.'));
      }
    }

    async function buildTextLayer(pe) {
      try {
        const items = await Zen.PdfRender.extractText(parsed, pe.index);
        S.textLayers.set(pe.index, items);
        pe.textLayer.textContent = '';
        const unit = mobile ? 1 : S.zoom;
        for (const it of items) {
          if (!it.str.trim()) continue;
          const span = Zen.el('span', { style: {
            position: 'absolute',
            left: (it.x * unit) + 'px',
            top: ((pe.size.h - it.y - it.fontSize * 0.8) * unit) + 'px',
            fontSize: (it.fontSize * unit) + 'px',
            lineHeight: '1',
            color: 'transparent',
            whiteSpace: 'pre',
            pointerEvents: 'auto',
            userSelect: 'text',
            cursor: 'text',
          } }, it.str);
          span.dataset.x = it.x; span.dataset.y = it.y; span.dataset.w = it.w; span.dataset.h = it.fontSize;
          pe.textLayer.append(span);
        }
        pe.textLayer.style.pointerEvents = S.tool === 'select' || S.tool === 'highlight' ? 'auto' : 'none';
      } catch (e) { /* text layer is a bonus; rendering already succeeded */ }
    }

    function drawAnnots(pe) {
      if (!pe.ready) return;
      const ctx = pe.overlay.getContext('2d');
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      ctx.clearRect(0, 0, pe.overlay.width, pe.overlay.height);
      if (!pe.size) return;
      const k = pe.scale;
      const toCanvas = (x, y) => [x * k, (pe.size.h - y) * k];
      for (const a of doc.annotations) {
        if (a.page !== pe.index) continue;
        ctx.save();
        ctx.strokeStyle = a.color || '#ffd400';
        ctx.fillStyle = a.color || '#ffd400';
        ctx.lineWidth = (a.width || 2) * k;
        if (a.kind === 'highlight') {
          ctx.globalAlpha = 0.38;
          for (const r of a.rects || []) {
            const [x, y] = toCanvas(r.x, r.y + r.h);
            ctx.fillRect(x, y, r.w * k, r.h * k);
          }
        } else if (a.kind === 'rect') {
          const [x, y] = toCanvas(a.x, a.y + a.h);
          ctx.strokeRect(x, y, a.w * k, a.h * k);
        } else if (a.kind === 'ink') {
          ctx.beginPath();
          (a.points || []).forEach((p, i) => {
            const [x, y] = toCanvas(p.x, p.y);
            i ? ctx.lineTo(x, y) : ctx.moveTo(x, y);
          });
          ctx.lineCap = 'round'; ctx.lineJoin = 'round';
          ctx.stroke();
        } else if (a.kind === 'arrow') {
          const [x1, y1] = toCanvas(a.x, a.y), [x2, y2] = toCanvas(a.x2, a.y2);
          ctx.beginPath(); ctx.moveTo(x1, y1); ctx.lineTo(x2, y2); ctx.stroke();
          const ang = Math.atan2(y2 - y1, x2 - x1);
          const hl = 12 * k;
          ctx.beginPath();
          ctx.moveTo(x2, y2);
          ctx.lineTo(x2 - hl * Math.cos(ang - 0.4), y2 - hl * Math.sin(ang - 0.4));
          ctx.moveTo(x2, y2);
          ctx.lineTo(x2 - hl * Math.cos(ang + 0.4), y2 - hl * Math.sin(ang + 0.4));
          ctx.stroke();
        } else if (a.kind === 'note') {
          const [x, y] = toCanvas(a.x, a.y + 20);
          ctx.globalAlpha = 0.95;
          ctx.beginPath();
          ctx.roundRect ? ctx.roundRect(x, y, 22 * k, 22 * k, 4 * k) : ctx.rect(x, y, 22 * k, 22 * k);
          ctx.fill();
          ctx.fillStyle = '#111827';
          ctx.font = (14 * k) + 'px Helvetica';
          ctx.fillText('💬', x + 3 * k, y + 16 * k);
        } else if (a.kind === 'text') {
          const [x, y] = toCanvas(a.x, a.y + (a.h || 24));
          ctx.font = ((a.size || 12) * k) + 'px Helvetica, Arial';
          ctx.textBaseline = 'top';
          String(a.text || '').split('\n').forEach((ln, i) => ctx.fillText(ln, x, y + i * (a.size || 12) * 1.3 * k));
        }
        ctx.restore();
      }
    }
    const redraw = () => pageEls.forEach(drawAnnots);

    /* ---------- interaction ---------- */
    function bindPage(pe) {
      const toPdf = ev => {
        const r = pe.hit.getBoundingClientRect();
        return { x: (ev.clientX - r.left) / S.zoom, y: pe.size.h - (ev.clientY - r.top) / S.zoom };
      };
      pe.hit.addEventListener('pointerdown', ev => {
        if (!pe.ready) return;
        if (S.tool === 'select' || !ev.isPrimary) return;
        ev.preventDefault();
        const start = toPdf(ev);
        if (S.tool === 'erase') {
          const hitA = doc.annotations.filter(a => a.page === pe.index).reverse().find(a => nearAnnot(a, start));
          if (hitA) {
            doc.annotations = doc.annotations.filter(x => x !== hitA);
            Zen.markDirty(); redraw();
          }
          return;
        }
        if (S.tool === 'note' || S.tool === 'text') {
          const ta = Zen.el('textarea', { placeholder: S.tool === 'note' ? '输入便笺…' : '输入文字…', style: { minHeight: '110px' } });
          Zen.dialog({
            title: S.tool === 'note' ? '便笺' : '文本框',
            body: ta,
            actions: [{ label: '取消' }, { label: '添加', primary: true, onclick: close => {
              if (ta.value.trim()) {
                const a = { id: Zen.uid('an'), page: pe.index, kind: S.tool, x: start.x, y: start.y, color: S.color, text: ta.value.trim(), t: Date.now() };
                if (S.tool === 'text') { a.w = 220; a.h = 24; a.size = 13; a.color = '#111827'; }
                doc.annotations.push(a);
                Zen.markDirty(); redraw();
              }
              close();
            } }],
          });
          setTimeout(() => ta.focus(), 40);
          return;
        }
        if (S.tool === 'ink') {
          const a = { id: Zen.uid('an'), page: pe.index, kind: 'ink', color: S.color, width: 2, points: [start], t: Date.now() };
          doc.annotations.push(a);
          const mv = e2 => { if (e2.pointerId !== ev.pointerId) return; a.points.push(toPdf(e2)); drawAnnots(pe); };
          const up = end => {
            if (end.pointerId !== ev.pointerId) return;
            window.removeEventListener('pointercancel', up);
            window.removeEventListener('pointermove', mv);
            window.removeEventListener('pointerup', up);
            if (a.points.length < 2) doc.annotations = doc.annotations.filter(x => x !== a);
            Zen.markDirty(); redraw();
          };
          window.addEventListener('pointermove', mv);
          window.addEventListener('pointerup', up);
          window.addEventListener('pointercancel', up);
          return;
        }
        if (S.tool === 'rect' || S.tool === 'arrow') {
          const a = S.tool === 'rect'
            ? { id: Zen.uid('an'), page: pe.index, kind: 'rect', color: S.color, width: 2, x: start.x, y: start.y, w: 0, h: 0, t: Date.now() }
            : { id: Zen.uid('an'), page: pe.index, kind: 'arrow', color: S.color, width: 2, x: start.x, y: start.y, x2: start.x, y2: start.y, t: Date.now() };
          doc.annotations.push(a);
          const mv = e2 => {
            if (e2.pointerId !== ev.pointerId) return;
            const p = toPdf(e2);
            if (a.kind === 'rect') {
              a.x = Math.min(start.x, p.x); a.y = Math.min(start.y, p.y);
              a.w = Math.abs(p.x - start.x); a.h = Math.abs(p.y - start.y);
            } else { a.x2 = p.x; a.y2 = p.y; }
            drawAnnots(pe);
          };
          const up = end => {
            if (end.pointerId !== ev.pointerId) return;
            window.removeEventListener('pointercancel', up);
            window.removeEventListener('pointermove', mv);
            window.removeEventListener('pointerup', up);
            const tiny = a.kind === 'rect' ? (a.w < 3 || a.h < 3) : (Math.hypot(a.x2 - a.x, a.y2 - a.y) < 5);
            if (tiny) doc.annotations = doc.annotations.filter(x => x !== a);
            Zen.markDirty(); redraw();
          };
          window.addEventListener('pointermove', mv);
          window.addEventListener('pointerup', up);
          window.addEventListener('pointercancel', up);
        }
      });
    }
    function nearAnnot(a, p) {
      const pad = 6;
      if (a.kind === 'highlight') return (a.rects || []).some(r => p.x >= r.x - pad && p.x <= r.x + r.w + pad && p.y >= r.y - pad && p.y <= r.y + r.h + pad);
      if (a.kind === 'rect') return p.x >= a.x - pad && p.x <= a.x + a.w + pad && p.y >= a.y - pad && p.y <= a.y + a.h + pad;
      if (a.kind === 'ink') return (a.points || []).some(q => Math.hypot(q.x - p.x, q.y - p.y) < 10);
      if (a.kind === 'arrow') return Math.hypot(a.x - p.x, a.y - p.y) < 12 || Math.hypot(a.x2 - p.x, a.y2 - p.y) < 12;
      if (a.kind === 'note') return Math.abs(p.x - a.x) < 24 && Math.abs(p.y - a.y) < 24;
      if (a.kind === 'text') return p.x >= a.x - pad && p.x <= a.x + (a.w || 160) && p.y >= a.y - pad && p.y <= a.y + (a.h || 24) + pad;
      return false;
    }

    /* highlight whatever the user selected in the text layer */
    function highlightSelection() {
      const sel = getSelection();
      if (!sel || sel.isCollapsed || !sel.rangeCount) { Zen.toast('Select some text on the page first'); return; }
      const range = sel.getRangeAt(0);
      const pe = pageEls.find(p => p.textLayer.contains(range.commonAncestorContainer) || p.textLayer === range.commonAncestorContainer);
      if (!pe) { Zen.toast('Select text inside a page'); return; }
      const layerRect = pe.textLayer.getBoundingClientRect();
      const rects = [];
      for (const r of range.getClientRects()) {
        if (r.width < 1 || r.height < 1) continue;
        rects.push({
          x: (r.left - layerRect.left) / S.zoom,
          y: pe.size.h - (r.bottom - layerRect.top) / S.zoom,
          w: r.width / S.zoom,
          h: r.height / S.zoom,
        });
      }
      if (!rects.length) { Zen.toast('Could not place the highlight'); return; }
      doc.annotations.push({ id: Zen.uid('an'), page: pe.index, kind: 'highlight', color: S.color, rects, text: sel.toString().slice(0, 300), t: Date.now() });
      Zen.markDirty();
      sel.removeAllRanges();
      redraw();
      Zen.toast('Highlighted');
    }

    /* ---------- page operations ---------- */
    let order = [];
    function renderPagesBar() {
      pagesBar.textContent = '';
      if (!parsed) return;
      order.forEach((o, i) => {
        const card = Zen.el('div', { class: 'pdf-pgcard', draggable: 'true' },
          Zen.el('b', null, '页面 ' + (i + 1)),
          Zen.el('span', { class: 'ops' },
            Zen.el('button', { title: '旋转 90°', onclick: () => { o.rotateDelta = (o.rotateDelta + 90) % 360; applyPageOps(); } }, '⟳'),
            Zen.el('button', { title: '删除页面', onclick: () => {
              if (order.length <= 1) { Zen.toast('A PDF needs at least one page'); return; }
              order.splice(i, 1);
              applyPageOps();
            } }, '✕')));
        card.addEventListener('click', () => {
          const pe = pageEls[i];
          if (pe) pe.holder.scrollIntoView({ behavior: 'smooth', block: 'start' });
        });
        card.addEventListener('dragstart', e => e.dataTransfer.setData('text/zen-pdfpage', String(i)));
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
          const [m] = order.splice(from, 1);
          order.splice(to, 0, m);
          applyPageOps();
        });
        pagesBar.append(card);
      });
      pagesBar.append(Zen.el('button', { class: 'btn', onclick: mergePdf }, '+ 合并 PDF…'));
    }

    function buildSpecs(withAnnots) {
      return order.map((o, newIndex) => {
        const spec = { src: parsed, page: parsed.pages[o.idx], rotateDelta: o.rotateDelta };
        if (withAnnots) {
          spec.annots = doc.annotations.filter(a => a.page === o.idx).map(toPdfAnnot).filter(Boolean);
        }
        return spec;
      });
    }

    function applyPageOps() {
      try {
        const bytes = Zen.PDF.build(buildSpecs(false));
        // remap annotations to the new page order, then drop deleted pages'
        const remap = new Map();
        order.forEach((o, i) => remap.set(o.idx, i));
        doc.annotations = doc.annotations.filter(a => remap.has(a.page)).map(a => Object.assign({}, a, { page: remap.get(a.page) }));
        doc.data = Zen.bytesToB64(bytes);
        Zen.markDirty();
        load();
      } catch (e) {
        Zen.toast('Page edit failed — the original is unchanged: ' + e.message, 5000);
      }
    }

    async function mergePdf() {
      const f = await Zen.pickFile('application/pdf,.pdf');
      if (!f) return;
      try {
        const other = await Zen.PDF.parse(new Uint8Array(await f.arrayBuffer()), '');
        const specs = buildSpecs(false).concat(other.pages.map(pg => ({ src: other, page: pg, rotateDelta: 0 })));
        doc.data = Zen.bytesToB64(Zen.PDF.build(specs));
        Zen.markDirty();
        Zen.toast('Merged ' + other.pages.length + ' 页');
        load();
      } catch (e) { Zen.toast('Merge failed: ' + e.message, 5000); }
    }

    function saveCopy(unprotected) {
      try {
        const bytes = Zen.PDF.build(buildSpecs(true));
        Zen.download(doc.name + (unprotected ? ' (unprotected)' : ' (annotated)') + '.pdf', new Blob([bytes], { type: 'application/pdf' }));
        Zen.toast('已保存');
      } catch (e) { Zen.toast('Could not write the file: ' + e.message, 5000); }
    }
    // Keep decrypted state out of JSON, version history and S3 workspaces.
    currentPdf.set(doc, () => {
      if (!parsed || !order.length) throw new Error('请先打开并解锁 PDF。');
      return Zen.PDF.build(buildSpecs(true));
    });

    /* ---------- toolbar ---------- */
    function renderToolbar() {
      toolbar.textContent = '';
      percent.textContent = Math.round(S.zoom * 100) + '%';
      const grp = (...k) => Zen.el('span', { class: 'grp' }, ...k);
      const tb = (label, title, onclick, on) => Zen.el('button', { class: 'tb' + (on ? ' on' : ''), title, onclick }, label);
      toolbar.append(grp(...TOOLS.map(t => tb(t.label, t.title, () => {
        S.tool = t.id;
        applyTool();
        renderToolbar();
      }, S.tool === t.id))));
      const color = Zen.el('input', { type: 'color', value: S.color, title: 'Annotation colour' });
      color.addEventListener('input', () => { S.color = color.value; });
      toolbar.append(grp(Zen.el('label', { class: 'tb' }, color),
        tb('高亮选区', 'Highlight the text you selected', highlightSelection)));
      toolbar.append(grp(
        tb('−', '缩小', () => zoom(-.2)),
        Zen.el('span', { style: { fontSize: '12px', color: 'var(--ink-2)', padding: '0 4px' } }, Math.round(S.zoom * 100) + '%'),
        tb('+', '放大', () => zoom(.2))));
      toolbar.append(grp(
        tb('保存批注版 PDF', 'Write annotations into a real PDF', () => saveCopy(false)),
        tb('提取到文档', 'Turn this PDF into an editable document', extractToDoc),
        tb('浏览器查看', 'Open in the browser’s own PDF viewer', () => {
          const url = URL.createObjectURL(new Blob([Zen.b64ToBytes(doc.data)], { type: 'application/pdf' }));
          window.open(url, '_blank');
          setTimeout(() => URL.revokeObjectURL(url), 20000);
        })));
      const count = doc.annotations.length;
      if (count) toolbar.append(grp(Zen.el('span', { class: 'chip' }, count + ' 条批注'),
        tb('清除全部', 'Remove every annotation', () => Zen.confirmDlg('清除', 'Remove all ' + count + ' annotations?', () => {
          doc.annotations = [];
          Zen.markDirty(); redraw(); renderToolbar();
        }))));
    }

    async function extractToDoc() {
      try {
        const blocks = [];
        for (let i = 0; i < S.pages; i++) {
          const items = S.textLayers.get(i) || await Zen.PdfRender.extractText(parsed, i);
          // group glyphs into lines, then lines into paragraphs
          const lines = [];
          let cur = null;
          for (const it of items) {
            if (!cur || Math.abs(it.y - cur.y) > Math.max(2, it.fontSize * 0.4)) {
              cur = { y: it.y, size: it.fontSize, parts: [] };
              lines.push(cur);
            }
            cur.parts.push(it);
          }
          for (const ln of lines) {
            ln.parts.sort((a, b) => a.x - b.x);
            let text = '';
            let prev = null;
            for (const p of ln.parts) {
              if (prev && p.x - (prev.x + prev.w) > prev.w * 0.3) text += ' ';
              text += p.str;
              prev = p;
            }
            ln.text = text.trim();
          }
          const body = lines.filter(l => l.text);
          if (!body.length) continue;
          if (i > 0) blocks.push({ id: Zen.uid('b'), kind: 'pagebreak' });
          const sizes = body.map(l => l.size).sort((a, b) => a - b);
          const median = sizes[Math.floor(sizes.length / 2)] || 12;
          for (const l of body) {
            const kind = l.size > median * 1.5 ? 'h1' : l.size > median * 1.2 ? 'h2' : 'p';
            blocks.push({ id: Zen.uid('b'), kind, text: l.text });
          }
        }
        if (!blocks.length) { Zen.toast('No extractable text — this PDF is probably scanned images'); return; }
        const newDoc = { id: Zen.uid('d'), type: 'doc', name: doc.name + ' (text)', blocks };
        Zen.state.ws.docs.push(newDoc);
        Zen.markDirty();
        Zen.open(newDoc.id);
        Zen.toast('Extracted ' + blocks.length + ' blocks');
      } catch (e) { Zen.toast('Extraction failed: ' + e.message, 5000); }
    }

    /* ---------- load ---------- */
    async function load(password) {
      note.textContent = '正在打开…';
      try {
        parsed = await Zen.PDF.parse(Zen.b64ToBytes(doc.data), password || '');
        if (disposed) return;
        S.pages = parsed.pages.length;
        order = parsed.pages.map((_, i) => ({ idx: i, rotateDelta: 0 }));
        if (mobile) {
          pageWidth = order.reduce((n, o) => Math.max(n, Zen.PdfRender.pageSize(parsed, o.idx).width), 1);
          if (fit) S.zoom = fitWidth();
          wrap.classList.add('pdf-ready');
        }
        refreshNote(mobile ? '' : '拖动页面卡片排序 · 选择工具添加批注 · 可选择文字');
        renderPagesBar();
        renderToolbar();
        await renderAll();
        pageEls.forEach(bindPage);
        applyTool();
        if (mobile && !disposed) updatePage();
      } catch (e) {
        parsed = null;
        wrap.classList.remove('pdf-ready');
        pagesBar.textContent = '';
        viewer.textContent = '';
        if (e.needsPassword) {
          note.textContent = 'PDF 受密码保护。';
          const inp = Zen.el('input', { type: 'password', placeholder: '密码', style: { padding: '6px 9px', border: '1px solid var(--line)', borderRadius: '7px', marginLeft: '6px' } });
          const go = () => inp.value && load(inp.value);
          inp.addEventListener('keydown', ev => { if (ev.key === 'Enter') go(); });
          note.append(inp, Zen.el('button', { class: 'btn', onclick: go }, '解锁'));
          setTimeout(() => inp.focus(), 60);
        } else {
          note.textContent = 'Could not open this PDF (' + e.message + ').';
          note.append(Zen.el('button', { class: 'btn', onclick: () => {
            const url = URL.createObjectURL(new Blob([Zen.b64ToBytes(doc.data)], { type: 'application/pdf' }));
            const f = Zen.el('iframe', { src: url, style: { width: '100%', height: '100%', border: 'none' } });
            viewer.append(f);
          } }, 'Open in the browser viewer instead'));
        }
      }
    }
    load();
  };

  const currentPdf = new WeakMap();
  Zen.annotatedPdf = async function (doc) {
    if (currentPdf.has(doc)) return currentPdf.get(doc)();
    const parsed = await Zen.PDF.parse(Zen.b64ToBytes(doc.data), '');
    return Zen.PDF.build(parsed.pages.map((page, i) => ({
      src: parsed, page, rotateDelta: 0,
      annots: doc.annotations.filter(a => a.page === i).map(toPdfAnnot).filter(Boolean),
    })));
  };
})();
