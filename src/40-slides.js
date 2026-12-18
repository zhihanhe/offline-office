/* Slides editor: 1280x720 stage, elements (text/shape/image/chart), present mode. */
(function () {
  const STAGE_W = 1280, STAGE_H = 720;
  const FONTS = { sans: 'Helvetica, Arial, sans-serif', serif: 'Georgia, "Times New Roman", serif', mono: 'Menlo, Consolas, monospace' };

  /* ---------- shared chart renderer (also used by exporters) ---------- */
  Zen.drawChart = function (ctx, w, h, el) {
    const labels = el.labels || [];
    const series = (el.series || []).filter(s => Array.isArray(s.data));
    const colors = ['#4f46e5', '#22c55e', '#f59e0b', '#ef4444', '#06b6d4', '#a855f7'];
    series.forEach((s, i) => { if (!s.color) s.color = colors[i % colors.length]; });
    ctx.save();
    ctx.clearRect(0, 0, w, h);
    ctx.font = '600 14px Helvetica, Arial';
    ctx.fillStyle = '#111827';
    ctx.textAlign = 'center';
    let top = 8;
    if (el.title) { ctx.fillText(el.title, w / 2, 20); top = 34; }
    const legendH = series.length > 1 || (series[0] && series[0].name) ? 22 : 0;
    const plot = { x: 46, y: top, w: w - 58, h: h - top - 26 - legendH };
    if (legendH) { // legend row at bottom
      ctx.font = '12px Helvetica, Arial';
      let lw = series.reduce((a, s) => a + 16 + ctx.measureText(s.name || '').width + 14, 0);
      let lx = (w - lw) / 2;
      const ly = h - 12;
      for (const s of series) {
        ctx.fillStyle = s.color;
        ctx.fillRect(lx, ly - 8, 10, 10);
        ctx.fillStyle = '#374151';
        ctx.textAlign = 'left';
        ctx.fillText(s.name || '', lx + 14, ly + 1);
        lx += 16 + ctx.measureText(s.name || '').width + 14;
      }
    }
    if (el.chart === 'pie') {
      const data = (series[0] ? series[0].data : []).map(Number);
      const total = data.reduce((a, b) => a + (b > 0 ? b : 0), 0) || 1;
      const cx = w / 2, cy = top + (h - top - legendH - 30) / 2 + 6;
      const r = Math.max(10, Math.min(w / 2 - 60, (h - top - legendH - 40) / 2));
      let ang = -Math.PI / 2;
      data.forEach((v, i) => {
        if (v <= 0) return;
        const a2 = ang + (v / total) * Math.PI * 2;
        ctx.beginPath(); ctx.moveTo(cx, cy); ctx.arc(cx, cy, r, ang, a2); ctx.closePath();
        ctx.fillStyle = colors[i % colors.length]; ctx.fill();
        const mid = (ang + a2) / 2;
        ctx.fillStyle = '#374151'; ctx.font = '12px Helvetica, Arial'; ctx.textAlign = 'center';
        ctx.fillText((labels[i] || '') + ' ' + Math.round(v / total * 100) + '%', cx + Math.cos(mid) * (r + 24), cy + Math.sin(mid) * (r + 24) + 4);
        ang = a2;
      });
      ctx.restore(); return;
    }
    if (el.chart === 'scatter') {
      const pts = series.map(s => s.data.map(Number));
      const xs = (el.labels || []).map(Number);
      const allY = pts.flat().filter(n => isFinite(n));
      const maxY = Math.max(0, ...allY), minY = Math.min(0, ...allY);
      const maxX = Math.max(1, ...xs.filter(n => isFinite(n))), minX = Math.min(0, ...xs.filter(n => isFinite(n)));
      const plot2 = { x: 46, y: top, w: w - 58, h: h - top - 26 - legendH };
      ctx.strokeStyle = '#e5e7eb'; ctx.fillStyle = '#6b7280'; ctx.font = '11px Helvetica, Arial';
      for (let i = 0; i <= 4; i++) {
        const y = plot2.y + plot2.h - (i / 4) * plot2.h;
        ctx.beginPath(); ctx.moveTo(plot2.x, y); ctx.lineTo(plot2.x + plot2.w, y); ctx.stroke();
        ctx.textAlign = 'right';
        ctx.fillText(Math.round((minY + (maxY - minY) * i / 4) * 100) / 100 + '', plot2.x - 6, y + 4);
      }
      series.forEach((s, si) => {
        ctx.fillStyle = s.color;
        s.data.forEach((v, i) => {
          const xv = isFinite(xs[i]) ? xs[i] : i;
          const x = plot2.x + ((xv - minX) / (maxX - minX || 1)) * plot2.w;
          const y = plot2.y + plot2.h - ((Number(v) - minY) / (maxY - minY || 1)) * plot2.h;
          ctx.beginPath(); ctx.arc(x, y, 4.5, 0, 7); ctx.fill();
        });
      });
      ctx.restore(); return;
    }
    // bar / line / area: axes
    const all = series.flatMap(s => s.data.map(Number)).filter(n => isFinite(n));
    let max = Math.max(0, ...all), min = Math.min(0, ...all);
    if (max === min) max = min + 1;
    const nice = (max - min) / 4;
    ctx.strokeStyle = '#e5e7eb'; ctx.fillStyle = '#6b7280'; ctx.font = '11px Helvetica, Arial'; ctx.lineWidth = 1;
    for (let i = 0; i <= 4; i++) {
      const v = min + nice * i;
      const y = plot.y + plot.h - ((v - min) / (max - min)) * plot.h;
      ctx.beginPath(); ctx.moveTo(plot.x, y); ctx.lineTo(plot.x + plot.w, y); ctx.stroke();
      ctx.textAlign = 'right'; ctx.fillText(Math.round(v * 100) / 100 + '', plot.x - 6, y + 4);
    }
    const n = Math.max(labels.length, ...series.map(s => s.data.length));
    const slot = plot.w / Math.max(1, n);
    ctx.textAlign = 'center';
    labels.forEach((lb, i) => ctx.fillText(String(lb), plot.x + slot * i + slot / 2, plot.y + plot.h + 16));
    const y0 = plot.y + plot.h - ((0 - min) / (max - min)) * plot.h;
    if (el.chart === 'area') {
      series.forEach(s => {
        const pts = s.data.map((v, i) => [plot.x + slot * i + slot / 2, plot.y + plot.h - ((Number(v) - min) / (max - min)) * plot.h]);
        if (!pts.length) return;
        ctx.beginPath();
        ctx.moveTo(pts[0][0], y0);
        pts.forEach(p => ctx.lineTo(p[0], p[1]));
        ctx.lineTo(pts[pts.length - 1][0], y0);
        ctx.closePath();
        ctx.globalAlpha = 0.35; ctx.fillStyle = s.color; ctx.fill(); ctx.globalAlpha = 1;
        ctx.strokeStyle = s.color; ctx.lineWidth = 2.5;
        ctx.beginPath();
        pts.forEach((p, i) => i ? ctx.lineTo(p[0], p[1]) : ctx.moveTo(p[0], p[1]));
        ctx.stroke();
      });
    } else if (el.chart === 'line') {
      series.forEach(s => {
        ctx.strokeStyle = s.color; ctx.lineWidth = 2.5; ctx.beginPath();
        s.data.forEach((v, i) => {
          const x = plot.x + slot * i + slot / 2;
          const y = plot.y + plot.h - ((Number(v) - min) / (max - min)) * plot.h;
          i ? ctx.lineTo(x, y) : ctx.moveTo(x, y);
        });
        ctx.stroke();
        ctx.fillStyle = s.color;
        s.data.forEach((v, i) => {
          const x = plot.x + slot * i + slot / 2;
          const y = plot.y + plot.h - ((Number(v) - min) / (max - min)) * plot.h;
          ctx.beginPath(); ctx.arc(x, y, 3.5, 0, 7); ctx.fill();
        });
      });
    } else {
      const bw = slot / (series.length + 1);
      series.forEach((s, si) => {
        ctx.fillStyle = s.color;
        s.data.forEach((v, i) => {
          const x = plot.x + slot * i + bw * (si + 0.5);
          const y = plot.y + plot.h - ((Number(v) - min) / (max - min)) * plot.h;
          ctx.fillRect(x, Math.min(y, y0), bw * 0.9, Math.abs(y0 - y));
        });
      });
    }
    ctx.restore();
  };

  /* ---------- canvas rendering of a whole slide (thumbs + PDF/PPTX raster) ---------- */
  const imgCache = new Map();
  function loadImg(src) {
    if (imgCache.has(src)) return imgCache.get(src);
    const p = new Promise(res => {
      const im = new Image();
      im.onload = () => res(im);
      im.onerror = () => res(null);
      im.src = src;
    });
    imgCache.set(src, p);
    return p;
  }

  function wrapLines(ctx, text, maxW) {
    const out = [];
    for (const para of String(text ?? '').split('\n')) {
      const words = para.split(/(\s+)/);
      let line = '';
      for (const wd of words) {
        if (line && ctx.measureText(line + wd).width > maxW) { out.push(line.trimEnd()); line = wd.trimStart(); }
        else line += wd;
      }
      out.push(line.trimEnd());
    }
    return out;
  }

  Zen.renderSlideToCanvas = async function (slide, canvas, scale) {
    canvas.width = Math.round(STAGE_W * scale);
    canvas.height = Math.round(STAGE_H * scale);
    const ctx = canvas.getContext('2d');
    ctx.save();
    ctx.scale(scale, scale);
    ctx.fillStyle = Zen.paintCanvas(ctx, slide.background, 0, 0, STAGE_W, STAGE_H, '#ffffff');
    ctx.fillRect(0, 0, STAGE_W, STAGE_H);
    for (const el of slide.elements || []) {
      ctx.save();
      if (el.rotate) {
        ctx.translate(el.x + el.w / 2, el.y + el.h / 2);
        ctx.rotate(el.rotate * Math.PI / 180);
        ctx.translate(-(el.x + el.w / 2), -(el.y + el.h / 2));
      }
      if (el.opacity != null) ctx.globalAlpha = el.opacity;
      if (el.glow) { ctx.shadowColor = el.glow; ctx.shadowBlur = (el.glowSize || 30); }
      if (el.kind === 'shape') {
        ctx.fillStyle = Zen.paintCanvas(ctx, el.fill, el.x, el.y, el.w, el.h, '#4f46e5');
        ctx.strokeStyle = Zen.paintSolid(el.stroke, 'transparent');
        ctx.lineWidth = el.strokeWidth || 0;
        if (el.shape === 'ellipse') {
          ctx.beginPath(); ctx.ellipse(el.x + el.w / 2, el.y + el.h / 2, el.w / 2, el.h / 2, 0, 0, 7); ctx.fill();
          if (el.strokeWidth) ctx.stroke();
        } else if (el.shape === 'line' || el.shape === 'arrow') {
          ctx.strokeStyle = Zen.paintSolid(el.fill, '#111827');
          ctx.lineWidth = el.strokeWidth || 3;
          ctx.beginPath(); ctx.moveTo(el.x, el.y + el.h / 2); ctx.lineTo(el.x + el.w, el.y + el.h / 2); ctx.stroke();
          if (el.shape === 'arrow') {
            const s = Math.max(8, (el.strokeWidth || 3) * 3);
            ctx.beginPath();
            ctx.moveTo(el.x + el.w, el.y + el.h / 2);
            ctx.lineTo(el.x + el.w - s, el.y + el.h / 2 - s / 1.8);
            ctx.lineTo(el.x + el.w - s, el.y + el.h / 2 + s / 1.8);
            ctx.closePath(); ctx.fillStyle = Zen.paintSolid(el.fill, '#111827'); ctx.fill();
          }
        } else if (['triangle', 'diamond', 'star', 'hexagon'].includes(el.shape)) {
          ctx.fillStyle = Zen.paintCanvas(ctx, el.fill, el.x, el.y, el.w, el.h, '#4f46e5');
          const pts = {
            triangle: [[50, 3], [97, 97], [3, 97]],
            diamond: [[50, 2], [98, 50], [50, 98], [2, 50]],
            hexagon: [[25, 5], [75, 5], [98, 50], [75, 95], [25, 95], [2, 50]],
            star: [[50, 2], [61, 38], [98, 38], [68, 60], [79, 96], [50, 74], [21, 96], [32, 60], [2, 38], [39, 38]],
          }[el.shape];
          ctx.beginPath();
          pts.forEach((p, i) => {
            const x = el.x + p[0] / 100 * el.w, y = el.y + p[1] / 100 * el.h;
            i ? ctx.lineTo(x, y) : ctx.moveTo(x, y);
          });
          ctx.closePath();
          ctx.fill();
          if (el.strokeWidth) ctx.stroke();
        } else {
          const r = Math.min(el.radius || 0, el.w / 2, el.h / 2);
          ctx.beginPath();
          ctx.roundRect ? ctx.roundRect(el.x, el.y, el.w, el.h, r) : ctx.rect(el.x, el.y, el.w, el.h);
          ctx.fill();
          if (el.strokeWidth) ctx.stroke();
        }
      } else if (el.kind === 'text') {
        const fs = el.fontSize || 28;
        ctx.font = (el.italic ? 'italic ' : '') + (el.bold ? '700 ' : '400 ') + fs + 'px ' + (FONTS[el.font] || FONTS.sans);
        ctx.fillStyle = Zen.paintCanvas(ctx, el.color, el.x, el.y, el.w, el.h, '#111827');
        ctx.textBaseline = 'alphabetic';
        const lines = wrapLines(ctx, el.text, el.w);
        const lh = fs * 1.3;
        lines.forEach((ln, i) => {
          let x = el.x;
          ctx.textAlign = 'left';
          if (el.align === 'center') { ctx.textAlign = 'center'; x = el.x + el.w / 2; }
          if (el.align === 'right') { ctx.textAlign = 'right'; x = el.x + el.w; }
          ctx.fillText(ln, x, el.y + fs * 0.9 + i * lh + fs * 0.15);
        });
      } else if (el.kind === 'image' && el.src) {
        const im = await loadImg(el.src);
        if (im) {
          const rIm = im.width / im.height, rBox = el.w / el.h;
          let dw = el.w, dh = el.h;
          if (rIm > rBox) dh = el.w / rIm; else dw = el.h * rIm;
          ctx.drawImage(im, el.x + (el.w - dw) / 2, el.y + (el.h - dh) / 2, dw, dh);
        }
      } else if (el.kind === 'table') {
        const rows = el.rows || [];
        const nc = Math.max(1, ...rows.map(r => r.length));
        const nr = Math.max(1, rows.length);
        const rh = el.h / nr, cw = el.w / nc;
        const rad = Math.min(el.radius || 0, el.w / 2, el.h / 2);
        const fs = el.fontSize || 20;
        ctx.save();
        if (rad) { // clip so fills and zebra follow the rounded outline
          ctx.beginPath();
          ctx.roundRect ? ctx.roundRect(el.x, el.y, el.w, el.h, rad) : ctx.rect(el.x, el.y, el.w, el.h);
          ctx.clip();
        }
        if (el.fill) {
          ctx.fillStyle = Zen.paintCanvas(ctx, el.fill, el.x, el.y, el.w, el.h, 'transparent');
          ctx.fillRect(el.x, el.y, el.w, el.h);
        }
        ctx.textBaseline = 'middle';
        rows.forEach((row, ri) => {
          const y = el.y + ri * rh;
          const isHead = el.header && ri === 0;
          if (isHead) {
            ctx.fillStyle = Zen.paintCanvas(ctx, el.headerFill, el.x, y, el.w, rh, 'rgba(0,0,0,.06)');
            ctx.fillRect(el.x, y, el.w, rh);
          } else if (el.zebra && (ri - (el.header ? 1 : 0)) % 2 === 1) {
            ctx.fillStyle = Zen.paintCanvas(ctx, el.zebra, el.x, y, el.w, rh, 'rgba(0,0,0,.03)');
            ctx.fillRect(el.x, y, el.w, rh);
          }
          for (let ci = 0; ci < nc; ci++) {
            const x = el.x + ci * cw;
            if (el.gridColor !== 'none') {
              ctx.strokeStyle = Zen.paintSolid(el.stroke, '#cbd5e1');
              ctx.lineWidth = 1;
              // inner grid only: no double line on the outer edge
              ctx.beginPath();
              if (ci > 0) { ctx.moveTo(x, y); ctx.lineTo(x, y + rh); }
              if (ri > 0) { ctx.moveTo(x, y); ctx.lineTo(x + cw, y); }
              ctx.stroke();
            }
            const perCol = Array.isArray(el.colColors) ? el.colColors[ci] : null;
            ctx.fillStyle = isHead ? (perCol || el.headerColor || el.color || '#111827')
              : (ci === 0 && el.firstColColor ? el.firstColColor : (el.color || '#111827'));
            ctx.font = ((isHead || (ci === 0 && el.firstColBold)) ? '700 ' : '') + fs + 'px ' + FONTS.sans;
            ctx.textAlign = 'left';
            let s = String(row[ci] ?? '');
            while (s && ctx.measureText(s).width > cw - 20) s = s.slice(0, -1);
            ctx.fillText(s, x + 12, y + rh / 2);
          }
        });
        if (el.strokeWidth) { // outer frame
          ctx.strokeStyle = Zen.paintSolid(el.stroke, '#cbd5e1');
          ctx.lineWidth = el.strokeWidth;
          ctx.beginPath();
          ctx.roundRect ? ctx.roundRect(el.x, el.y, el.w, el.h, rad) : ctx.rect(el.x, el.y, el.w, el.h);
          ctx.stroke();
        }
        ctx.restore();
        ctx.textBaseline = 'alphabetic';
      } else if (el.kind === 'chart') {
        const sub = document.createElement('canvas');
        sub.width = el.w * 2; sub.height = el.h * 2;
        const sctx = sub.getContext('2d');
        sctx.scale(2, 2);
        Zen.drawChart(sctx, el.w, el.h, el);
        ctx.drawImage(sub, el.x, el.y, el.w, el.h);
      }
      ctx.restore();
    }
    ctx.restore();
  };


  /* ---------- editor ---------- */
  Zen.editors.slides = function (root, doc) {
    if (!Array.isArray(doc.slides) || !doc.slides.length) doc.slides = [Zen.newSlideFrom('title', 'light')];
    const remembered = Zen.recallUi(doc.id);
    const S = { cur: Math.min(remembered.cur || 0, Math.max(0, doc.slides.length - 1)),
                sel: new Set(), editingId: null, scale: 1, guides: [] };
    const setCur = i => { S.cur = i; Zen.rememberUi(doc.id, { cur: i }); };

    const toolbar = Zen.el('div', { class: 'slides-toolbar' });
    const main = Zen.el('div', { class: 'slides-main' });
    const rail = Zen.el('div', { class: 'slide-rail' });
    const stageWrap = Zen.el('div', { class: 'stage-wrap' });
    const stage = Zen.el('div', { class: 'stage no-anim' });
    const guideLayer = Zen.el('div', { style: { position: 'absolute', inset: '0', pointerEvents: 'none', zIndex: '50' } });
    stage.append(guideLayer);
    stageWrap.append(stage);
    main.append(rail, stageWrap);
    root.append(toolbar, main);

    const slide = () => doc.slides[S.cur];
    const els = () => slide().elements || (slide().elements = []);
    const selEls = () => els().filter(e => S.sel.has(e.id));
    const oneSel = () => (S.sel.size === 1 ? selEls()[0] : null);
    const commit = () => { Zen.markDirty(); renderRail(); };
    const mobile = Zen.mobile.active;
    let transcript, number, prev, next;
    function step(delta) {
      const i = Zen.clamp(S.cur + delta, 0, doc.slides.length - 1);
      if (i !== S.cur) { setCur(i); S.sel.clear(); renderAll(); }
    }
    function swipe(node, go) {
      let start;
      node.addEventListener('pointerdown', e => {
        start = e.isPrimary && e.pointerType === 'touch' && !e.target.closest('button') ? e : null;
      });
      node.addEventListener('pointercancel', () => { start = null; });
      // A native fling after a horizontal page turn otherwise swallows the next tap.
      node.addEventListener('touchmove', e => {
        if (!start || e.touches.length !== 1 || !e.cancelable) return;
        const finger = e.touches[0];
        if (Math.abs(finger.clientX - start.clientX) > Math.abs(finger.clientY - start.clientY)) e.preventDefault();
      }, { passive: false });
      node.addEventListener('pointerup', e => {
        if (e.pointerId !== start?.pointerId) return;
        const dx = e.clientX - start.clientX, dy = e.clientY - start.clientY;
        start = null;
        if (Math.abs(dx) > Math.max(44, 1.5 * Math.abs(dy))) go(dx > 0 ? -1 : 1);
      });
    }
    function changeText(item) {
      if (Zen.mobile.reading || Zen.isLocked(doc.id, slide().id)) return;
      const text = Zen.el('textarea', { 'aria-label': '幻灯片文字' });
      text.value = item.text || '';
      Zen.dialog({ title: '编辑幻灯片文字', body: text, actions: [{ label: '取消' }, {
        label: '应用', primary: true, onclick: close => {
          if (item.text !== text.value) { item.text = text.value; commit(); renderStage(); }
          close();
        },
      }] });
      text.focus(); text.select();
    }
    if (mobile) {
      const nav = (delta, label) => Zen.el('button', { 'aria-label': label, onclick: () => step(delta) },
        Zen.svg('<path d="' + (delta < 0 ? 'm15 6-6 6 6 6' : 'm9 6 6 6-6 6') + '"/>'));
      prev = nav(-1, '上一张');
      next = nav(1, '下一张');
      number = Zen.el('span', { class: 'slide-number', 'aria-live': 'polite' });
      transcript = Zen.el('section', { class: 'slide-transcript', 'aria-label': '本页文字' });
      main.append(transcript);
      root.mobileControls = [prev, number, next, Zen.el('button', { onclick: present }, Zen.icons.play(), '放映')];
      root.onMobileRead = () => {
        if (S.sel.size) { S.sel.clear(); renderStage(); renderToolbar(); }
      };
      swipe(stageWrap, delta => { if (Zen.mobile.reading) step(delta); });
    }

    function fit() {
      const r = stageWrap.getBoundingClientRect();
      const pad = mobile ? 16 : 48;
      S.scale = Math.max(0.05, Math.min((r.width - pad) / STAGE_W, (r.height - pad) / STAGE_H));
      stage.style.transform = 'scale(' + S.scale + ')';
    }
    let exitPresentation;
    const observer = new ResizeObserver(fit);
    observer.observe(stageWrap);
    Zen.editorCleanup = () => {
      observer.disconnect();
      exitPresentation?.();
      document.removeEventListener('keydown', onKey);
    };

    /* ----- rail ----- */
    function renderRail() {
      rail.textContent = '';
      doc.slides.forEach((sl, i) => {
        const cv = document.createElement('canvas');
        const locked = Zen.isLocked(doc.id, sl.id);
        const changed = Zen.changedSlides && Zen.changedSlides.has(sl.id);
        const th = Zen.el('div', { class: 'slide-thumb' + (i === S.cur ? ' active' : '') + (locked ? ' ai-locked' : '') + (changed ? ' changed' : ''), draggable: 'true' },
          Zen.el('span', { class: 'num' }, String(i + 1)), cv);
        if (mobile) {
          th.draggable = false;
          th.setAttribute('role', 'button');
          th.setAttribute('aria-label', '第 ' + (i + 1) + ' 张幻灯片');
          th.setAttribute('aria-pressed', String(i === S.cur));
          th.tabIndex = 0;
          th.onkeydown = e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); th.click(); } };
        }
        if (sl.notes) th.append(Zen.el('span', { style: { position: 'absolute', right: '4px', bottom: '4px', fontSize: '10px', opacity: '.6' }, title: 'Has speaker notes' }, '📝'));
        th.addEventListener('click', () => { setCur(i); S.sel.clear(); renderAll(); });
        th.addEventListener('dragstart', e => { e.dataTransfer.setData('text/zen-slide', String(i)); e.dataTransfer.effectAllowed = 'move'; });
        th.addEventListener('dragover', e => {
          if (!e.dataTransfer.types.includes('text/zen-slide')) return;
          e.preventDefault();
          const r = th.getBoundingClientRect();
          th.classList.toggle('dragover-before', e.clientY < r.top + r.height / 2);
          th.classList.toggle('dragover-after', e.clientY >= r.top + r.height / 2);
        });
        th.addEventListener('dragleave', () => th.classList.remove('dragover-before', 'dragover-after'));
        th.addEventListener('drop', e => {
          e.preventDefault();
          const from = Number(e.dataTransfer.getData('text/zen-slide'));
          const r = th.getBoundingClientRect();
          let to = i + (e.clientY >= r.top + r.height / 2 ? 1 : 0);
          th.classList.remove('dragover-before', 'dragover-after');
          if (from < to) to--;
          if (from === to) return;
          const [moved] = doc.slides.splice(from, 1);
          doc.slides.splice(to, 0, moved);
          setCur(to);
          Zen.markDirty();
          renderAll();
        });
        rail.append(th);
        Zen.renderSlideToCanvas(sl, cv, 148 / STAGE_W);
      });
      rail.append(Zen.el('button', { class: 'rail-add', onclick: () => addSlide() }, '+ 新建幻灯片'));
      if (mobile) {
        number.textContent = (S.cur + 1) + ' / ' + doc.slides.length;
        prev.disabled = S.cur === 0;
        next.disabled = S.cur === doc.slides.length - 1;
        const active = rail.querySelector('.active');
        if (active) rail.scrollLeft = active.offsetLeft - (rail.clientWidth - active.clientWidth) / 2;
      }
    }

    function addSlide(layout) {
      const theme = slide().theme || 'light';
      const sl = Zen.newSlideFrom(layout || 'titleBody', theme);
      doc.slides.splice(S.cur + 1, 0, sl);
      setCur(S.cur + 1);
      S.sel.clear();
      Zen.markDirty();
      renderAll();
    }

    /* ----- stage ----- */
    function renderStage() {
      stage.textContent = '';
      stage.append(guideLayer);
      guideLayer.textContent = '';
      stage.style.background = Zen.paintCss(slide().background, '#ffffff');
      const lock = Zen.live && Zen.live.lock;
      const lockedHere = Zen.isLocked(doc.id, slide().id);
      stage.classList.toggle('ai-locked', lockedHere);
      stage.classList.toggle('changed', !!(Zen.changedSlides && Zen.changedSlides.has(slide().id)));
      if (lockedHere) stage.dataset.lockLabel = (lock.by || 'AI') + ' is writing this slide…';
      else stage.removeAttribute('data-lock-label');
      for (const el of els()) stage.append(buildEl(el));
      if (mobile) {
        const text = els().filter(e => e.kind === 'text' && e.text).sort((a, b) => a.y - b.y || a.x - b.x);
        transcript.replaceChildren();
        if (text.length) transcript.append(Zen.el('h3', null, '本页文字'));
        for (const item of text) transcript.append(Zen.el('p', null, item.text),
          Zen.el('button', { onclick: () => changeText(item) }, Zen.icons.pencil(), item.text));
        if (slide().notes) transcript.append(Zen.el('h3', null, '演讲备注'), Zen.el('div', null, slide().notes));
        transcript.scrollTop = 0;
      }
      if (S.sel.size > 1) {
        const b = Zen.slideGeom.bbox(selEls());
        const box = Zen.el('div', { class: 'sel-outline', style: { left: b.x + 'px', top: b.y + 'px', width: b.w + 'px', height: b.h + 'px', borderStyle: 'dashed' } });
        stage.append(box);
      }
      fit();
    }

    function drawGuides(list) {
      guideLayer.textContent = '';
      for (const g of list) {
        const d = Zen.el('div', { style: {
          position: 'absolute', background: '#ef4444', pointerEvents: 'none',
          left: g.v != null ? g.v + 'px' : '0', top: g.h != null ? g.h + 'px' : '0',
          width: g.v != null ? '1px' : '100%', height: g.h != null ? '1px' : '100%',
        } });
        guideLayer.append(d);
      }
    }

    function buildEl(el) {
      const d = Zen.el('div', { class: 'zel', dataset: { id: el.id } });
      Object.assign(d.style, { left: el.x + 'px', top: el.y + 'px', width: el.w + 'px', height: el.h + 'px' });
      if (el.rotate) d.style.transform = 'rotate(' + el.rotate + 'deg)';
      if (el.opacity != null && el.opacity < 1) d.style.opacity = el.opacity;
      if (el.shadow) d.style.filter = 'drop-shadow(0 6px 14px rgba(0,0,0,.25))';
      if (el.glow) d.style.filter = (d.style.filter ? d.style.filter + ' ' : '') + 'drop-shadow(0 0 ' + (el.glowSize || 24) + 'px ' + el.glow + ')';
      if (el.kind === 'text') {
        const t = Zen.el('div', { class: 'el-text' });
        Object.assign(t.style, {
          fontSize: (el.fontSize || 28) + 'px', lineHeight: el.lineHeight || '1.3',
          fontWeight: el.bold ? '700' : '400', fontStyle: el.italic ? 'italic' : 'normal',
          textDecoration: el.underline ? 'underline' : 'none',
          color: Zen.isGradient(el.color) ? 'transparent' : (el.color || '#111827'),
          textAlign: el.align || 'left',
          fontFamily: FONTS[el.font] || FONTS.sans,
        });
        if (Zen.isGradient(el.color)) {
          t.style.backgroundImage = Zen.paintCss(el.color);
          t.style.webkitBackgroundClip = 'text';
          t.style.backgroundClip = 'text';
        }
        t.textContent = el.text || '';
        d.append(t);
        d.addEventListener('dblclick', () => {
          if (mobile) return;
          S.editingId = el.id;
          d.classList.add('editing');
          t.contentEditable = 'plaintext-only';
          t.focus();
          document.execCommand && document.execCommand('selectAll', false, null);
          t.addEventListener('blur', () => {
            el.text = t.innerText.replace(/\n$/, '');
            S.editingId = null;
            d.classList.remove('editing');
            t.contentEditable = 'false';
            commit();
          }, { once: true });
        });
      } else if (el.kind === 'shape') {
        if (el.shape === 'line' || el.shape === 'arrow') {
          const sw = Number(el.strokeWidth) || 3, color = Zen.esc(Zen.paintSolid(el.fill, '#111827'));
          const s = Zen.svg('');
          s.setAttribute('viewBox', '0 0 ' + el.w + ' ' + el.h);
          s.setAttribute('preserveAspectRatio', 'none');
          s.style.width = '100%'; s.style.height = '100%';
          const head = Math.max(8, sw * 3);
          s.innerHTML = '<line x1="0" y1="' + el.h / 2 + '" x2="' + (el.w - (el.shape === 'arrow' ? head : 0)) + '" y2="' + el.h / 2 + '" stroke="' + color + '" stroke-width="' + sw + '"/>' +
            (el.shape === 'arrow' ? '<path d="M' + Number(el.w) + ' ' + el.h / 2 + ' L' + (el.w - head) + ' ' + (el.h / 2 - head / 1.8) + ' L' + (el.w - head) + ' ' + (el.h / 2 + head / 1.8) + ' Z" fill="' + color + '" stroke="none"/>' : '');
          d.append(s);
        } else if (el.shape === 'triangle' || el.shape === 'diamond' || el.shape === 'star' || el.shape === 'hexagon') {
          const s = Zen.svg('');
          s.setAttribute('viewBox', '0 0 100 100');
          s.setAttribute('preserveAspectRatio', 'none');
          s.style.width = '100%'; s.style.height = '100%';
          const pts = {
            triangle: '50,3 97,97 3,97',
            diamond: '50,2 98,50 50,98 2,50',
            hexagon: '25,5 75,5 98,50 75,95 25,95 2,50',
            star: '50,2 61,38 98,38 68,60 79,96 50,74 21,96 32,60 2,38 39,38',
          }[el.shape];
          s.innerHTML = '<polygon points="' + pts + '" fill="' + Zen.esc(Zen.paintSolid(el.fill, '#4f46e5')) + '"' +
            (el.strokeWidth ? ' stroke="' + Zen.esc(el.stroke || '#111827') + '" stroke-width="' + Number(el.strokeWidth) + '"' : '') + '/>';
          d.append(s);
        } else {
          Object.assign(d.style, {
            background: Zen.paintCss(el.fill, '#4f46e5'),
            borderRadius: el.shape === 'ellipse' ? '50%' : (el.radius || 0) + 'px',
            border: el.strokeWidth ? el.strokeWidth + 'px solid ' + (el.stroke || '#111827') : 'none',
          });
        }
      } else if (el.kind === 'image') {
        const im = Zen.el('img', { src: el.src || '', draggable: 'false' });
        if (el.fitMode === 'cover') im.style.objectFit = 'cover';
        d.append(im);
      } else if (el.kind === 'table') {
        const grid = Zen.paintSolid(el.stroke, '#cbd5e1');
        const wrapT = Zen.el('div', { style: {
          width: '100%', height: '100%', overflow: 'hidden',
          borderRadius: (el.radius || 0) + 'px',
          background: Zen.paintCss(el.fill, 'transparent'),
          border: el.strokeWidth ? el.strokeWidth + 'px solid ' + grid : 'none',
        } });
        const t = Zen.el('table', { style: {
          width: '100%', height: '100%', borderCollapse: 'collapse',
          fontSize: (el.fontSize || 20) + 'px', color: el.color || '#111827', tableLayout: 'fixed',
        } });
        (el.rows || []).forEach((row, ri) => {
          const isHead = el.header && ri === 0;
          const tr = Zen.el('tr', { style: {
            background: isHead ? Zen.paintCss(el.headerFill, 'rgba(0,0,0,.06)')
              : (el.zebra && (ri - (el.header ? 1 : 0)) % 2 === 1 ? Zen.paintCss(el.zebra, 'transparent') : 'transparent'),
          } });
          row.forEach((cell, ci) => tr.append(Zen.el('td', { style: {
            borderLeft: ci ? '1px solid ' + grid : 'none',
            borderTop: ri ? '1px solid ' + grid : 'none',
            padding: '7px 12px',
            color: isHead ? ((Array.isArray(el.colColors) && el.colColors[ci]) || el.headerColor || el.color || '#111827')
              : (ci === 0 && el.firstColColor ? el.firstColColor : 'inherit'),
            fontWeight: (isHead || (ci === 0 && el.firstColBold)) ? '700' : '400',
          } }, cell)));
          t.append(tr);
        });
        wrapT.append(t);
        d.append(wrapT);
      } else if (el.kind === 'chart') {
        const cv = document.createElement('canvas');
        cv.width = Math.max(1, el.w * 2); cv.height = Math.max(1, el.h * 2);
        const ctx = cv.getContext('2d');
        ctx.scale(2, 2);
        Zen.drawChart(ctx, el.w, el.h, el);
        d.append(cv);
      }
      if (S.sel.has(el.id)) {
        d.style.outline = '1.5px solid var(--accent)';
        if (S.sel.size === 1) {
          for (const h of ['nw', 'n', 'ne', 'e', 'se', 's', 'sw', 'w']) {
            const hd = Zen.el('div', { class: 'handle', dataset: { h } });
            const pos = {
              nw: ['-5px', '-5px'], n: ['-5px', 'calc(50% - 5px)'], ne: ['-5px', 'calc(100% - 5px)'],
              e: ['calc(50% - 5px)', 'calc(100% - 5px)'], se: ['calc(100% - 5px)', 'calc(100% - 5px)'],
              s: ['calc(100% - 5px)', 'calc(50% - 5px)'], sw: ['calc(100% - 5px)', '-5px'], w: ['calc(50% - 5px)', '-5px'],
            }[h];
            hd.style.top = pos[0]; hd.style.left = pos[1];
            hd.style.cursor = h + '-resize';
            hd.addEventListener('pointerdown', e => startDrag(e, el, h));
            d.append(hd);
          }
          const rot = Zen.el('div', { class: 'handle', title: '旋转', style: { top: '-26px', left: 'calc(50% - 5px)', borderRadius: '50%', cursor: 'grab' } });
          rot.addEventListener('pointerdown', e => startRotate(e, el));
          d.append(rot);
        }
      }
      d.addEventListener('pointerdown', e => {
        if (Zen.mobile.reading || !e.isPrimary) return;
        if (S.editingId === el.id || e.target.classList.contains('handle')) return;
        const groupMates = el.group ? els().filter(x => x.group === el.group) : [el];
        if (e.shiftKey || e.metaKey || e.ctrlKey) {
          if (S.sel.has(el.id)) groupMates.forEach(g => S.sel.delete(g.id));
          else groupMates.forEach(g => S.sel.add(g.id));
          renderStage(); renderToolbar();
          return;
        }
        if (!S.sel.has(el.id)) {
          S.sel.clear();
          groupMates.forEach(g => S.sel.add(g.id));
          renderStage(); renderToolbar();
          if (mobile) toolbar.scrollLeft = 0;
        }
        startDrag(e, el, 'move');
      });
      return d;
    }

    function startRotate(e, el) {
      e.preventDefault(); e.stopPropagation();
      const rect = stage.getBoundingClientRect();
      const cx = rect.left + (el.x + el.w / 2) * S.scale, cy = rect.top + (el.y + el.h / 2) * S.scale;
      const onMove = ev => {
        let deg = Math.atan2(ev.clientY - cy, ev.clientX - cx) * 180 / Math.PI + 90;
        if (ev.shiftKey) deg = Math.round(deg / 15) * 15;
        el.rotate = Math.round(deg);
        const node = stage.querySelector('[data-id="' + el.id + '"]');
        if (node) node.style.transform = 'rotate(' + el.rotate + 'deg)';
      };
      const onUp = ev => {
        if (ev.pointerId !== e.pointerId) return;
        window.removeEventListener('pointercancel', onUp);
        window.removeEventListener('pointermove', onMove);
        window.removeEventListener('pointerup', onUp);
        commit(); renderToolbar();
      };
      window.addEventListener('pointermove', onMove);
      if (mobile) window.addEventListener('pointercancel', onUp);
      window.addEventListener('pointerup', onUp);
    }

    function startDrag(e, el, mode) {
      if (Zen.isLocked(doc.id, slide().id)) { Zen.toast('That slide is being written — click Stop to take over'); return; }
      e.preventDefault();
      e.stopPropagation();
      const sx = e.clientX, sy = e.clientY;
      const moving = mode === 'move' ? selEls() : [el];
      const orig = moving.map(m => ({ el: m, x: m.x, y: m.y, w: m.w, h: m.h }));
      const others = els().filter(x => !moving.includes(x));
      let moved = false;
      const onMove = ev => {
        if (ev.pointerId !== e.pointerId) return;
        if (!moved && ev.pointerType === 'touch' && Math.hypot(ev.clientX - sx, ev.clientY - sy) < 5) return;
        let dx = (ev.clientX - sx) / S.scale, dy = (ev.clientY - sy) / S.scale;
        if (Math.abs(dx) + Math.abs(dy) > 1) moved = true;
        if (mode === 'move') {
          if (ev.shiftKey) { if (Math.abs(dx) > Math.abs(dy)) dy = 0; else dx = 0; }
          const box = Zen.slideGeom.bbox(orig.map(o => ({ x: o.x + dx, y: o.y + dy, w: o.w, h: o.h })));
          let guides = [];
          if (!ev.altKey) {
            const sn = Zen.slideGeom.snap(box, others, 6);
            dx += sn.dx; dy += sn.dy;
            guides = sn.guides;
          }
          drawGuides(guides);
          for (const o of orig) {
            o.el.x = Math.round(o.x + dx);
            o.el.y = Math.round(o.y + dy);
            const node = stage.querySelector('[data-id="' + o.el.id + '"]');
            if (node) { node.style.left = o.el.x + 'px'; node.style.top = o.el.y + 'px'; }
          }
        } else {
          const o = orig[0];
          const keepRatio = ev.shiftKey && (el.kind === 'image' || el.kind === 'chart');
          if (mode.includes('e')) el.w = Math.max(20, Math.round(o.w + dx));
          if (mode.includes('s')) el.h = Math.max(14, Math.round(o.h + dy));
          if (mode.includes('w')) { el.w = Math.max(20, Math.round(o.w - dx)); el.x = Math.round(o.x + o.w - el.w); }
          if (mode.includes('n')) { el.h = Math.max(14, Math.round(o.h - dy)); el.y = Math.round(o.y + o.h - el.h); }
          if (keepRatio) el.h = Math.round(el.w * o.h / o.w);
          const node = stage.querySelector('[data-id="' + el.id + '"]');
          if (node) Object.assign(node.style, { left: el.x + 'px', top: el.y + 'px', width: el.w + 'px', height: el.h + 'px' });
        }
      };
      const onUp = ev => {
        if (ev.pointerId !== e.pointerId) return;
        window.removeEventListener('pointercancel', onUp);
        window.removeEventListener('pointermove', onMove);
        window.removeEventListener('pointerup', onUp);
        guideLayer.textContent = '';
        if (moved) { commit(); renderStage(); renderToolbar(); }
      };
      window.addEventListener('pointermove', onMove);
      if (mobile) window.addEventListener('pointercancel', onUp);
      window.addEventListener('pointerup', onUp);
    }

    /* marquee select on empty stage */
    stage.addEventListener('pointerdown', e => {
      if (Zen.mobile.reading || e.target !== stage && e.target !== guideLayer) return;
      if (mobile) { S.sel.clear(); renderStage(); renderToolbar(); return; }
      const rect = stage.getBoundingClientRect();
      const x0 = (e.clientX - rect.left) / S.scale, y0 = (e.clientY - rect.top) / S.scale;
      const box = Zen.el('div', { style: { position: 'absolute', border: '1px solid var(--accent)', background: 'rgba(79,70,229,.08)', pointerEvents: 'none', zIndex: '40' } });
      stage.append(box);
      if (!e.shiftKey) { S.sel.clear(); renderStage(); stage.append(box); }
      let dragged = false;
      const onMove = ev => {
        dragged = true;
        const x1 = (ev.clientX - rect.left) / S.scale, y1 = (ev.clientY - rect.top) / S.scale;
        Object.assign(box.style, {
          left: Math.min(x0, x1) + 'px', top: Math.min(y0, y1) + 'px',
          width: Math.abs(x1 - x0) + 'px', height: Math.abs(y1 - y0) + 'px',
        });
      };
      const onUp = ev => {
        window.removeEventListener('pointermove', onMove);
        window.removeEventListener('pointerup', onUp);
        const x1 = (ev.clientX - rect.left) / S.scale, y1 = (ev.clientY - rect.top) / S.scale;
        const r = { x: Math.min(x0, x1), y: Math.min(y0, y1), w: Math.abs(x1 - x0), h: Math.abs(y1 - y0) };
        box.remove();
        if (dragged && r.w > 4 && r.h > 4) {
          for (const el of els()) {
            if (el.x < r.x + r.w && el.x + el.w > r.x && el.y < r.y + r.h && el.y + el.h > r.y) S.sel.add(el.id);
          }
        }
        renderStage(); renderToolbar();
      };
      window.addEventListener('pointermove', onMove);
      window.addEventListener('pointerup', onUp);
    });

    /* ----- clipboard + keyboard ----- */
    let clipboard = null;
    function onKey(e) {
      if (Zen.mobile.reading || Zen.currentDoc() !== doc || e.target.closest?.('.library-nav, .library-list, .topbar, dialog')) return;
      const tag = (e.target.tagName || '').toLowerCase();
      if (e.target.isContentEditable || tag === 'input' || tag === 'textarea' || tag === 'select') return;
      if (document.querySelector('.palette') || document.querySelector('.overlay')) return;
      const mod = e.metaKey || e.ctrlKey;
      const sel = selEls();
      if ((e.key === 'Delete' || e.key === 'Backspace') && sel.length) {
        slide().elements = els().filter(x => !S.sel.has(x.id));
        S.sel.clear(); commit(); renderStage(); renderToolbar(); e.preventDefault();
      } else if (e.key.startsWith('Arrow') && sel.length) {
        const st = e.shiftKey ? 10 : 1;
        for (const el of sel) {
          if (e.key === 'ArrowLeft') el.x -= st;
          if (e.key === 'ArrowRight') el.x += st;
          if (e.key === 'ArrowUp') el.y -= st;
          if (e.key === 'ArrowDown') el.y += st;
        }
        commit(); renderStage(); e.preventDefault();
      } else if (mod && e.key.toLowerCase() === 'd' && sel.length) {
        duplicateSel(); e.preventDefault();
      } else if (mod && e.key.toLowerCase() === 'c' && sel.length) {
        clipboard = JSON.parse(JSON.stringify(sel)); Zen.toast('Copied ' + sel.length + ' element(s)'); e.preventDefault();
      } else if (mod && e.key.toLowerCase() === 'x' && sel.length) {
        clipboard = JSON.parse(JSON.stringify(sel));
        slide().elements = els().filter(x => !S.sel.has(x.id));
        S.sel.clear(); commit(); renderStage(); renderToolbar(); e.preventDefault();
      } else if (mod && e.key.toLowerCase() === 'v' && clipboard) {
        S.sel.clear();
        for (const c of clipboard) {
          const copy = JSON.parse(JSON.stringify(c));
          copy.id = Zen.uid('e'); copy.x += 20; copy.y += 20;
          delete copy.group;
          els().push(copy); S.sel.add(copy.id);
        }
        commit(); renderStage(); renderToolbar(); e.preventDefault();
      } else if (mod && e.key.toLowerCase() === 'g' && sel.length > 1) {
        const gid = Zen.uid('g');
        sel.forEach(el => el.group = gid);
        commit(); renderToolbar(); e.preventDefault();
      } else if (mod && e.shiftKey && e.key.toLowerCase() === 'g') {
        sel.forEach(el => delete el.group);
        commit(); renderToolbar(); e.preventDefault();
      } else if (e.key === 'Escape') { S.sel.clear(); renderStage(); renderToolbar(); }
      else if (e.key === 'Tab') {
        const list = els();
        if (!list.length) return;
        const i = list.findIndex(x => S.sel.has(x.id));
        const next = list[(i + (e.shiftKey ? -1 : 1) + list.length) % list.length];
        S.sel.clear(); S.sel.add(next.id);
        renderStage(); renderToolbar(); e.preventDefault();
      } else if (e.key === 'PageDown' && S.cur < doc.slides.length - 1) { S.cur++; S.sel.clear(); renderAll(); e.preventDefault(); }
      else if (e.key === 'PageUp' && S.cur > 0) { S.cur--; S.sel.clear(); renderAll(); e.preventDefault(); }
    }
    document.addEventListener('keydown', onKey);

    function duplicateSel() {
      const sel = selEls();
      S.sel.clear();
      for (const el of sel) {
        const copy = JSON.parse(JSON.stringify(el));
        copy.id = Zen.uid('e'); copy.x += 24; copy.y += 24;
        els().push(copy); S.sel.add(copy.id);
      }
      commit(); renderStage(); renderToolbar();
    }

    /* ----- element creation ----- */
    function addEl(el) {
      el.id = Zen.uid('e');
      els().push(el);
      S.sel.clear(); S.sel.add(el.id);
      commit(); renderStage(); renderToolbar();
      return el;
    }
    const themeOf = () => Zen.slideThemes[slide().theme] || Zen.slideThemes.light;

    async function insertImage(file) {
      const f = file || await Zen.pickFile('image/*');
      if (!f) return;
      const src = await Zen.readAsDataURL(f);
      const dims = await new Promise(res => {
        const im = new Image();
        im.onload = () => res({ w: im.width, h: im.height });
        im.onerror = () => res({ w: 600, h: 400 });
        im.src = src;
      });
      const scale = Math.min(700 / dims.w, 520 / dims.h, 1);
      const w = Math.round(dims.w * scale), h = Math.round(dims.h * scale);
      addEl({ kind: 'image', x: Math.round((STAGE_W - w) / 2), y: Math.round((STAGE_H - h) / 2), w, h, src });
    }
    /* paste an image straight onto the slide */
    stageWrap.addEventListener('paste', async e => {
      if (Zen.mobile.reading) return;
      const item = [...(e.clipboardData ? e.clipboardData.items : [])].find(i => i.type.startsWith('image/'));
      if (!item) return;
      e.preventDefault();
      insertImage(item.getAsFile());
    });

    function chartDataDialog(el) {
      const ta = Zen.el('textarea', { spellcheck: 'false' });
      ta.value = JSON.stringify({ title: el.title || '', labels: el.labels || [], series: el.series || [] }, null, 2);
      const fromSheet = Zen.el('button', { class: 'btn', onclick: () => {
        const sheets = Zen.state.ws.docs.filter(d => d.type === 'sheet');
        if (!sheets.length) { Zen.toast('No spreadsheets in this workspace'); return; }
        const sel = Zen.el('select', { class: 'tb-sel' }, sheets.map(s => Zen.el('option', { value: s.id }, s.name)));
        const range = Zen.el('input', { placeholder: 'A1:D5', style: { padding: '6px 9px', border: '1px solid var(--line)', borderRadius: '7px', marginLeft: '8px' } });
        Zen.dialog({
          title: '从表格区域创建图表',
          body: Zen.el('div', null, Zen.el('p', { style: { marginBottom: '10px' } }, 'First row = series names, first column = category labels.'), sel, range),
          actions: [{ label: '取消' }, { label: '使用区域', primary: true, onclick: close => {
            try {
              const data = Zen.chartFromRange(sheets.find(s => s.id === sel.value), range.value);
              Object.assign(el, data);
              commit(); renderStage(); close();
            } catch (err) { Zen.toast(err.message); }
          } }],
        });
      } }, '来自表格…');
      Zen.dialog({
        title: '图表数据',
        body: Zen.el('div', null, ta, Zen.el('div', { style: { marginTop: '8px' } }, fromSheet)),
        actions: [
          { label: '取消' },
          { label: '应用', primary: true, onclick: close => {
            try {
              const d = JSON.parse(ta.value);
              el.title = d.title; el.labels = d.labels || []; el.series = d.series || [];
              commit(); renderStage(); close();
            } catch (err) { Zen.toast('Invalid JSON: ' + err.message); }
          } },
        ],
      });
    }

    /* ----- dialogs exposed as API ----- */
    function editNotes() {
      const ta = Zen.el('textarea', { placeholder: 'Speaker notes for slide ' + (S.cur + 1) + '…', style: { minHeight: '180px' } });
      ta.value = slide().notes || '';
      Zen.dialog({
        title: '幻灯片备注 · ' + (S.cur + 1),
        body: ta,
        actions: [{ label: '取消' }, { label: '保存', primary: true, onclick: close => {
          const v = ta.value.trim();
          if (v) slide().notes = v; else delete slide().notes;
          commit(); close();
        } }],
      });
      setTimeout(() => ta.focus(), 40);
    }

    function themeDialog() {
      const grid = Zen.el('div', { class: 'tmpl-grid' });
      for (const [name, t] of Object.entries(Zen.slideThemes)) {
        const card = Zen.el('button', { class: 'tmpl-card', style: { background: t.bg, borderColor: t.accent }, onclick: () => {
          Zen.applyThemeToDeck(doc, name);
          document.querySelectorAll('.overlay').forEach(o => o.remove());
          renderAll();
          Zen.toast('Theme: ' + name);
        } },
          Zen.el('b', { style: { color: t.ink } }, name),
          Zen.el('span', { style: { color: t.muted } }, 'Aa · body text'),
          Zen.el('div', { style: { marginTop: '8px', height: '4px', width: '46px', background: t.accent, borderRadius: '2px' } }));
        grid.append(card);
      }
      Zen.dialog({ title: '演示主题', body: grid });
    }

    function layoutDialog() {
      const grid = Zen.el('div', { class: 'tmpl-grid' });
      const labels = { title: '封面', titleBody: '标题和正文', twoCol: '两栏', section: '章节', quote: '引用', chart: '图表', blank: '空白页' };
      for (const key of Object.keys(Zen.slideLayouts)) {
        grid.append(Zen.el('button', { class: 'tmpl-card', onclick: () => {
          document.querySelectorAll('.overlay').forEach(o => o.remove());
          addSlide(key);
        } }, Zen.el('b', null, labels[key] || key), Zen.el('span', null, 'Insert after slide ' + (S.cur + 1))));
      }
      Zen.dialog({ title: '添加幻灯片', body: grid });
    }

    Zen.slidesApi = {
      present: () => present(),
      presenter: () => Zen.presenterView(doc, S.cur, (sl, cv, k) => Zen.renderSlideToCanvas(sl, cv, k)),
      editNotes, themeDialog, layoutDialog,
      selectAll: () => { S.sel.clear(); els().forEach(e => S.sel.add(e.id)); renderStage(); renderToolbar(); },
    };

    /* ----- toolbar ----- */
    function tbBtn(label, title, onclick, on) {
      return Zen.el('button', { class: 'tb' + (on ? ' on' : ''), title, onclick }, label);
    }
    function colorBtn(title, value, onchange) {
      const inp = Zen.el('input', { type: 'color', value: /^#[0-9a-f]{6}$/i.test(value || '') ? value : '#111827' });
      inp.addEventListener('input', () => onchange(inp.value));
      return Zen.el('label', { class: 'tb', title }, inp);
    }
    const grp = (...kids) => Zen.el('span', { class: 'grp', style: { display: 'flex', gap: '2px', alignItems: 'center', paddingRight: '8px', marginRight: '4px', borderRight: '1px solid var(--line)' } }, ...kids);

    function renderToolbar() {
      toolbar.textContent = '';
      const t = themeOf();
      toolbar.append(grp(
        tbBtn('+ 文本', '添加文本框', () => addEl({ kind: 'text', x: 340, y: 300, w: 600, h: 80, text: '新文本', fontSize: 28, color: t.ink, align: 'left' })),
        (() => {
          const b = Zen.el('button', { class: 'tb', title: '添加形状', 'data-menu-btn': '1' }, '+ 形状');
          b.addEventListener('click', () => Zen.showMenu(b, [
            { label: '矩形', onclick: () => addEl({ kind: 'shape', shape: 'rect', x: 490, y: 260, w: 300, h: 200, fill: t.accent, radius: 8 }) },
            { label: '椭圆', onclick: () => addEl({ kind: 'shape', shape: 'ellipse', x: 520, y: 240, w: 240, h: 240, fill: t.accent }) },
            { label: '三角形', onclick: () => addEl({ kind: 'shape', shape: 'triangle', x: 520, y: 240, w: 240, h: 220, fill: t.accent }) },
            { label: '菱形', onclick: () => addEl({ kind: 'shape', shape: 'diamond', x: 520, y: 240, w: 240, h: 240, fill: t.accent }) },
            { label: '六边形', onclick: () => addEl({ kind: 'shape', shape: 'hexagon', x: 500, y: 250, w: 280, h: 240, fill: t.accent }) },
            { label: '星形', onclick: () => addEl({ kind: 'shape', shape: 'star', x: 520, y: 240, w: 240, h: 240, fill: t.accent }) },
            { label: '直线', onclick: () => addEl({ kind: 'shape', shape: 'line', x: 440, y: 350, w: 400, h: 20, fill: t.ink, strokeWidth: 3 }) },
            { label: '箭头', onclick: () => addEl({ kind: 'shape', shape: 'arrow', x: 440, y: 350, w: 400, h: 24, fill: t.ink, strokeWidth: 3 }) },
          ], { left: true }));
          return b;
        })(),
        tbBtn('+ 图片', '添加图片', () => insertImage()),
        tbBtn('+ 表格', '添加表格', () => addEl({ kind: 'table', x: 240, y: 220, w: 800, h: 280, header: true, fontSize: 20, color: t.ink,
          rows: [['列', '列', '列'], ['', '', ''], ['', '', '']] })),
        tbBtn('+ 图表', '添加图表', () => addEl({
          kind: 'chart', chart: 'bar', x: 390, y: 180, w: 500, h: 360, title: '图表',
          labels: ['A', 'B', 'C'], series: [{ name: 'Series 1', color: t.accent, data: [4, 7, 5] }],
        })),
      ));

      const bgInp = Zen.el('input', { type: 'color', value: /^#([0-9a-f]{6})$/i.test(slide().background || '') ? slide().background : '#ffffff' });
      bgInp.addEventListener('input', () => { slide().background = bgInp.value; commit(); renderStage(); });
      toolbar.append(grp(
        Zen.el('label', { class: 'tb', title: '幻灯片背景' }, '背景 ', bgInp),
        tbBtn('版式…', 'Add a slide from a layout', layoutDialog),
        tbBtn('主题…', 'Apply a theme to the whole deck', themeDialog),
        tbBtn('备注' + (slide().notes ? ' •' : ''), '演讲者备注', editNotes),
        (() => {
          const sel = Zen.el('select', { class: 'tb-sel', title: '切换效果' },
            ['fade', 'slideL', 'slideR', 'zoom', 'none'].map(k =>
              Zen.el('option', { value: k, selected: (slide().transition || 'fade') === k }, ({ fade: '淡入', slideL: '左移', slideR: '右移', zoom: '缩放', none: '无' })[k] || k)));
          sel.addEventListener('change', () => { slide().transition = sel.value; commit(); });
          return sel;
        })(),
        tbBtn('▶ 动画', 'Preview this slide\u2019s animations', previewAnims),
        (() => {
          const b = Zen.el('button', { class: 'tb', title: '幻灯片操作', 'data-menu-btn': '1' }, '幻灯片 ▾');
          b.addEventListener('click', () => Zen.showMenu(b, [
            { label: '复制幻灯片', onclick: () => {
              const copy = JSON.parse(JSON.stringify(slide()));
              copy.id = Zen.uid('s');
              copy.elements.forEach(el => el.id = Zen.uid('e'));
              doc.slides.splice(S.cur + 1, 0, copy);
              setCur(S.cur + 1); commit(); renderAll();
            } },
            { label: '上移幻灯片', onclick: () => { if (S.cur > 0) { const [m] = doc.slides.splice(S.cur, 1); setCur(S.cur - 1); doc.slides.splice(S.cur, 0, m); commit(); renderAll(); } } },
            { label: '下移幻灯片', onclick: () => { if (S.cur < doc.slides.length - 1) { const [m] = doc.slides.splice(S.cur, 1); setCur(S.cur + 1); doc.slides.splice(S.cur, 0, m); commit(); renderAll(); } } },
            'sep',
            { label: '删除幻灯片', danger: true, onclick: () => {
              if (doc.slides.length <= 1) { Zen.toast('A deck needs at least one slide'); return; }
              doc.slides.splice(S.cur, 1);
              setCur(Math.min(S.cur, doc.slides.length - 1));
              S.sel.clear(); commit(); renderAll();
            } },
          ], { left: true }));
          return b;
        })(),
      ));

      const sel = selEls();
      if (sel.length === 1) {
        const el = sel[0];
        const kids = [];
        if (el.kind === 'text' || el.kind === 'table') {
          const size = Zen.el('input', { class: 'tb-num', type: 'number', min: 8, max: 300, value: el.fontSize || 28, title: '字号' });
          size.addEventListener('change', () => { el.fontSize = Number(size.value) || 28; commit(); renderStage(); });
          kids.push(size);
        }
        if (el.kind === 'text') {
          const fontSel = Zen.el('select', { class: 'tb-sel', title: '字体' },
            ['sans', 'serif', 'mono'].map(f => Zen.el('option', { value: f, selected: (el.font || 'sans') === f }, f)));
          fontSel.addEventListener('change', () => { el.font = fontSel.value; commit(); renderStage(); });
          kids.push(fontSel,
            tbBtn('B', '粗体', () => { el.bold = !el.bold; commit(); renderStage(); renderToolbar(); }, el.bold),
            tbBtn('I', '斜体', () => { el.italic = !el.italic; commit(); renderStage(); renderToolbar(); }, el.italic),
            tbBtn('U', '下划线', () => { el.underline = !el.underline; commit(); renderStage(); renderToolbar(); }, el.underline),
            colorBtn('文字颜色', el.color, v => { el.color = v; commit(); renderStage(); }),
            tbBtn('⇤', 'Align left', () => { el.align = 'left'; commit(); renderStage(); renderToolbar(); }, (el.align || 'left') === 'left'),
            tbBtn('↔', 'Align center', () => { el.align = 'center'; commit(); renderStage(); renderToolbar(); }, el.align === 'center'),
            tbBtn('⇥', 'Align right', () => { el.align = 'right'; commit(); renderStage(); renderToolbar(); }, el.align === 'right'));
        }
        if (el.kind === 'shape') {
          kids.push(colorBtn('填充', el.fill, v => { el.fill = v; commit(); renderStage(); }));
          if (el.shape === 'rect') {
            const rad = Zen.el('input', { class: 'tb-num', type: 'number', min: 0, max: 200, value: el.radius || 0, title: 'Corner radius' });
            rad.addEventListener('change', () => { el.radius = Number(rad.value) || 0; commit(); renderStage(); });
            kids.push(rad);
          }
          if (el.shape === 'line' || el.shape === 'arrow') {
            const swInp = Zen.el('input', { class: 'tb-num', type: 'number', min: 1, max: 40, value: el.strokeWidth || 3, title: '线宽' });
            swInp.addEventListener('change', () => { el.strokeWidth = Number(swInp.value) || 3; commit(); renderStage(); });
            kids.push(swInp);
          }
        }
        if (el.kind === 'table') {
          kids.push(
            tbBtn('+行', '插入行', () => { el.rows.push(el.rows[0].map(() => '')); commit(); renderStage(); }),
            tbBtn('+列', '插入列', () => { el.rows.forEach(r => r.push('')); commit(); renderStage(); }),
            tbBtn('−行', '删除行', () => { if (el.rows.length > 1) { el.rows.pop(); commit(); renderStage(); } }),
            tbBtn('−列', '删除列', () => { if (el.rows[0].length > 1) { el.rows.forEach(r => r.pop()); commit(); renderStage(); } }),
            tbBtn('编辑…', 'Edit table contents', () => {
              const ta = Zen.el('textarea', { spellcheck: 'false', style: { minHeight: '200px' } });
              ta.value = el.rows.map(r => r.join('\t')).join('\n');
              Zen.dialog({ title: 'Table contents (tab-separated)', body: ta, actions: [
                { label: '取消' },
                { label: '应用', primary: true, onclick: close => {
                  el.rows = ta.value.split('\n').map(l => l.split('\t'));
                  commit(); renderStage(); close();
                } }] });
            }));
        }
        if (el.kind === 'chart') {
          const typeSel = Zen.el('select', { class: 'tb-sel', title: '图表类型' },
            ['bar', 'line', 'pie', 'area', 'scatter'].map(x => Zen.el('option', { value: x, selected: el.chart === x }, x)));
          typeSel.addEventListener('change', () => { el.chart = typeSel.value; commit(); renderStage(); });
          kids.push(typeSel, tbBtn('编辑数据…', 'Edit chart data', () => chartDataDialog(el)));
        }
        if (el.kind === 'image') {
          kids.push(tbBtn('替换…', 'Replace image', async () => {
            const f = await Zen.pickFile('image/*');
            if (!f) return;
            el.src = await Zen.readAsDataURL(f);
            commit(); renderStage();
          }), tbBtn(el.fitMode === 'cover' ? '适应' : '填充', 'Toggle fit/fill', () => {
            el.fitMode = el.fitMode === 'cover' ? 'contain' : 'cover';
            commit(); renderStage(); renderToolbar();
          }));
        }
        const animSel = Zen.el('select', { class: 'tb-sel', title: 'Entrance animation' },
          Object.keys(Zen.animTypes).map(k => Zen.el('option', { value: k, selected: (el.anim && el.anim.type || 'none') === k }, ({ fade: '淡入', slideL: '左移', slideR: '右移', zoom: '缩放', none: '无' })[k] || k)));
        animSel.addEventListener('change', () => {
          if (animSel.value === 'none') delete el.anim;
          else el.anim = Object.assign({ delay: 0 }, el.anim, { type: animSel.value });
          commit(); renderToolbar();
        });
        const animDelay = Zen.el('input', { class: 'tb-num', type: 'number', min: 0, max: 10000, step: 100,
          value: (el.anim && el.anim.delay) || 0, title: 'Animation delay (ms)' });
        animDelay.addEventListener('change', () => {
          if (!el.anim) el.anim = { type: 'fadeUp' };
          el.anim.delay = Number(animDelay.value) || 0;
          commit();
        });
        kids.push(animSel, animDelay);
        const op = Zen.el('input', { type: 'range', min: '10', max: '100', value: String(Math.round((el.opacity == null ? 1 : el.opacity) * 100)), title: 'Opacity', style: { width: '70px' } });
        op.addEventListener('input', () => { el.opacity = Number(op.value) / 100; commit(); renderStage(); });
        kids.push(op, tbBtn('◨', 'Drop shadow', () => { el.shadow = !el.shadow; commit(); renderStage(); renderToolbar(); }, el.shadow));
        if (mobile && el.kind === 'text') kids.unshift(tbBtn('改文字', '编辑幻灯片文字', () => changeText(el)));
        if (mobile) toolbar.prepend(grp(...kids));
        else toolbar.append(grp(...kids));
      }

      if (sel.length) {
        const arrange = [
          tbBtn('▲', 'Bring forward', () => { const a = els(); for (const el of sel) { const i = a.indexOf(el); if (i < a.length - 1) { a.splice(i, 1); a.splice(i + 1, 0, el); } } commit(); renderStage(); }),
          tbBtn('▼', 'Send backward', () => { const a = els(); for (const el of sel) { const i = a.indexOf(el); if (i > 0) { a.splice(i, 1); a.splice(i - 1, 0, el); } } commit(); renderStage(); }),
          tbBtn('⇧', 'Bring to front', () => { const a = els(); for (const el of sel) { a.splice(a.indexOf(el), 1); a.push(el); } commit(); renderStage(); }),
          tbBtn('⇩', 'Send to back', () => { const a = els(); for (const el of sel.slice().reverse()) { a.splice(a.indexOf(el), 1); a.unshift(el); } commit(); renderStage(); }),
          tbBtn('⧉', 'Duplicate', duplicateSel),
          tbBtn('✕', 'Delete', () => {
            slide().elements = els().filter(x => !S.sel.has(x.id));
            S.sel.clear(); commit(); renderStage(); renderToolbar();
          }),
        ];
        toolbar.append(grp(...arrange));
      }
      if (sel.length > 1) {
        const doAlign = how => { Zen.slideGeom.align(sel, how); commit(); renderStage(); };
        toolbar.append(grp(
          tbBtn('⭰', 'Align left', () => doAlign('left')),
          tbBtn('⭤', 'Align centers', () => doAlign('hcenter')),
          tbBtn('⭲', 'Align right', () => doAlign('right')),
          tbBtn('⭱', 'Align top', () => doAlign('top')),
          tbBtn('⭥', 'Align middles', () => doAlign('vcenter')),
          tbBtn('⭳', 'Align bottom', () => doAlign('bottom')),
          tbBtn('⇹', 'Distribute horizontally', () => { Zen.slideGeom.distribute(sel, 'h'); commit(); renderStage(); }),
          tbBtn('⇳', 'Distribute vertically', () => { Zen.slideGeom.distribute(sel, 'v'); commit(); renderStage(); }),
          tbBtn('组合', 'Group (' + Zen.keyLabel('mod+g') + ')', () => { const g = Zen.uid('g'); sel.forEach(el => el.group = g); commit(); renderToolbar(); }),
        ));
      } else if (sel.length === 1) {
        toolbar.append(grp(
          tbBtn('⬄', 'Center on slide horizontally', () => { Zen.slideGeom.align(sel, 'slide-h'); commit(); renderStage(); }),
          tbBtn('⬍', 'Center on slide vertically', () => { Zen.slideGeom.align(sel, 'slide-v'); commit(); renderStage(); }),
        ));
      }

      toolbar.append(Zen.el('span', { style: { flex: 1 } }));
      toolbar.append(Zen.el('button', { class: 'btn subtle', title: 'Presenter view with notes and timer', onclick: () => Zen.slidesApi.presenter() }, '演讲者视图'));
      toolbar.append(Zen.el('button', { class: 'btn primary', onclick: present }, Zen.icons.play(), '放映'));
    }

    function previewAnims() {
      stage.classList.remove('no-anim');
      Zen.applyTransition(stage, slide());
      for (const el of els()) {
        const node = stage.querySelector('[data-id="' + el.id + '"]');
        if (!node) continue;
        node.style.animation = '';
        void node.offsetWidth; // restart the animation
        Zen.applyAnim(node, el);
      }
      const total = Zen.slideAnimLength(slide()) + 600;
      setTimeout(() => {
        stage.classList.add('no-anim');
        stage.style.animation = '';
        els().forEach(el => {
          const n = stage.querySelector('[data-id="' + el.id + '"]');
          if (n) n.style.animation = '';
        });
      }, total);
    }

    /* ----- present mode ----- */
    function present() {
      let idx = S.cur;
      const wrap = Zen.el('div', { class: 'present' });
      const pStage = Zen.el('div', { class: 'stage' });
      const hud = Zen.el('div', { class: 'present-hud' });
      wrap.append(pStage, hud);
      document.body.append(wrap);
      const pFit = () => {
        const k = Math.min(innerWidth / STAGE_W, innerHeight / STAGE_H);
        pStage.style.transform = 'scale(' + k + ')';
      };
      const show = () => {
        const sl = doc.slides[idx];
        pStage.textContent = '';
        pStage.style.background = Zen.paintCss(sl.background, '#fff');
        Zen.applyTransition(pStage, sl);
        const keepSel = new Set(S.sel);
        S.sel.clear();
        for (const el of sl.elements || []) {
          const node = buildEl(el);
          node.style.cursor = 'default';
          const clone = node.cloneNode(true);
          Zen.applyAnim(clone, el);
          pStage.append(clone);
        }
        keepSel.forEach(id => S.sel.add(id));
        hud.textContent = (idx + 1) + ' / ' + doc.slides.length;
        pFit();
      };
      const nav = d => { idx = Zen.clamp(idx + d, 0, doc.slides.length - 1); show(); };
      const onKeyP = e => {
        if (e.key === 'ArrowRight' || e.key === ' ' || e.key === 'PageDown' || e.key === 'ArrowDown') { nav(1); e.preventDefault(); }
        else if (e.key === 'ArrowLeft' || e.key === 'PageUp' || e.key === 'ArrowUp') { nav(-1); e.preventDefault(); }
        else if (e.key === 'Home') { idx = 0; show(); }
        else if (e.key === 'End') { idx = doc.slides.length - 1; show(); }
        else if (e.key === 'Escape') close();
        else if (e.key === 'b' || e.key === '.') pStage.style.visibility = pStage.style.visibility === 'hidden' ? 'visible' : 'hidden';
        e.stopPropagation();
      };
      const close = () => {
        exitPresentation = null;
        document.removeEventListener('keydown', onKeyP, true);
        window.removeEventListener('resize', pFit);
        if (document.fullscreenElement) document.exitFullscreen().catch(() => {});
        wrap.remove();
        setCur(idx);
        renderAll();
      };
      if (mobile) {
        const controls = Zen.el('div', { class: 'slide-hud' },
          Zen.el('button', { onclick: () => nav(-1) }, '上一张'),
          Zen.el('button', { onclick: () => nav(1) }, '下一张'),
          Zen.el('button', { onclick: close }, '退出放映'));
        wrap.append(controls);
        swipe(wrap, nav);
        wrap.addEventListener('click', e => { if (!e.target.closest('.slide-hud')) nav(e.clientX < innerWidth / 3 ? -1 : 1); });
      } else wrap.addEventListener('click', () => nav(1));
      wrap.addEventListener('contextmenu', e => { e.preventDefault(); nav(-1); });
      exitPresentation = close;
      document.addEventListener('keydown', onKeyP, true);
      window.addEventListener('resize', pFit);
      wrap.requestFullscreen && wrap.requestFullscreen().catch(() => {});
      show();
    }

    function renderAll() { renderRail(); renderStage(); renderToolbar(); }
    renderAll();
  };
})();
