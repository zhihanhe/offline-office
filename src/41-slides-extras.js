/* Slides depth: multi-select, align/distribute, snapping, group, speaker notes,
   presenter view, layouts and theme palettes. Extends the editor in 40-slides.js
   through the Zen.slidesApi hook it publishes. */
(function () {
  const STAGE_W = 1280, STAGE_H = 720;

  /* ---------- themes & layouts (used by templates and the AI) ---------- */
  Zen.slideThemes = {
    light: { bg: '#ffffff', ink: '#111827', muted: '#6b7280', accent: '#4f46e5' },
    midnight: { bg: '#0f172a', ink: '#f8fafc', muted: '#94a3b8', accent: '#818cf8' },
    paper: { bg: '#faf7f2', ink: '#1c1917', muted: '#78716c', accent: '#b45309' },
    forest: { bg: '#052e2b', ink: '#ecfdf5', muted: '#6ee7b7', accent: '#34d399' },
    berry: { bg: '#3b0764', ink: '#faf5ff', muted: '#d8b4fe', accent: '#e879f9' },
    slate: { bg: '#f8fafc', ink: '#0f172a', muted: '#64748b', accent: '#0ea5e9' },
  };

  Zen.slideLayouts = {
    title: t => [
      { kind: 'text', x: 110, y: 250, w: 1060, h: 130, text: 'Title', fontSize: 68, bold: true, color: t.ink, align: 'center' },
      { kind: 'text', x: 240, y: 400, w: 800, h: 60, text: 'Subtitle', fontSize: 28, color: t.muted, align: 'center' },
      { kind: 'shape', shape: 'rect', x: 590, y: 500, w: 100, h: 5, fill: t.accent, radius: 3 },
    ],
    titleBody: t => [
      { kind: 'text', x: 90, y: 70, w: 1100, h: 80, text: 'Section title', fontSize: 46, bold: true, color: t.ink },
      { kind: 'text', x: 90, y: 190, w: 1100, h: 440, text: '• First point\n• Second point\n• Third point', fontSize: 26, color: t.muted },
    ],
    twoCol: t => [
      { kind: 'text', x: 90, y: 70, w: 1100, h: 80, text: 'Two columns', fontSize: 46, bold: true, color: t.ink },
      { kind: 'text', x: 90, y: 190, w: 520, h: 430, text: 'Left column', fontSize: 24, color: t.muted },
      { kind: 'text', x: 670, y: 190, w: 520, h: 430, text: 'Right column', fontSize: 24, color: t.muted },
    ],
    section: t => [
      { kind: 'shape', shape: 'rect', x: 0, y: 300, w: 1280, h: 120, fill: t.accent },
      { kind: 'text', x: 90, y: 325, w: 1100, h: 70, text: 'Section', fontSize: 48, bold: true, color: '#ffffff', align: 'center' },
    ],
    quote: t => [
      { kind: 'text', x: 150, y: 250, w: 980, h: 200, text: '“A memorable sentence.”', fontSize: 44, italic: true, color: t.ink, align: 'center' },
      { kind: 'text', x: 150, y: 470, w: 980, h: 50, text: '— Attribution', fontSize: 22, color: t.muted, align: 'center' },
    ],
    chart: t => [
      { kind: 'text', x: 90, y: 60, w: 1100, h: 70, text: 'Numbers', fontSize: 42, bold: true, color: t.ink },
      { kind: 'chart', chart: 'bar', x: 200, y: 170, w: 880, h: 460, title: '', labels: ['Q1', 'Q2', 'Q3', 'Q4'],
        series: [{ name: 'Revenue', color: t.accent, data: [12, 19, 26, 34] }] },
    ],
    blank: () => [],
  };

  Zen.newSlideFrom = function (layoutName, themeName) {
    const t = Zen.slideThemes[themeName] || Zen.slideThemes.light;
    const els = (Zen.slideLayouts[layoutName] || Zen.slideLayouts.blank)(t);
    return { id: Zen.uid('s'), background: t.bg, layout: layoutName, theme: themeName || 'light',
      elements: els.map(e => Object.assign({ id: Zen.uid('e') }, e)) };
  };

  Zen.applyThemeToDeck = function (doc, themeName) {
    const t = Zen.slideThemes[themeName];
    if (!t) return;
    const prev = doc.slides.map(s => Zen.slideThemes[s.theme] || Zen.slideThemes.light);
    doc.slides.forEach((s, i) => {
      const old = prev[i];
      s.background = s.background === old.bg || !s.background ? t.bg : t.bg;
      s.theme = themeName;
      for (const el of s.elements || []) {
        if (el.kind === 'text') {
          el.color = (el.color === old.muted) ? t.muted : t.ink;
        } else if (el.kind === 'shape' && (el.fill === old.accent || !el.fill)) el.fill = t.accent;
        else if (el.kind === 'chart') (el.series || []).forEach((s2, j) => { if (j === 0) s2.color = t.accent; });
      }
    });
    Zen.markDirty();
  };

  /* ---------- geometry helpers shared with the editor ---------- */
  Zen.slideGeom = {
    bbox(els) {
      const x1 = Math.min(...els.map(e => e.x)), y1 = Math.min(...els.map(e => e.y));
      const x2 = Math.max(...els.map(e => e.x + e.w)), y2 = Math.max(...els.map(e => e.y + e.h));
      return { x: x1, y: y1, w: x2 - x1, h: y2 - y1 };
    },
    /* Nudge a moving box onto slide edges/centre or onto another element's
       edges/centre. Returns the offset to apply plus the lines to draw. */
    snap(box, others, tol) {
      tol = tol || 6;
      let dx = 0, dy = 0, bestX = tol + 1, bestY = tol + 1, lineX = null, lineY = null;
      const vT = [0, STAGE_W / 2, STAGE_W];
      const hT = [0, STAGE_H / 2, STAGE_H];
      for (const o of others) {
        vT.push(o.x, o.x + o.w / 2, o.x + o.w);
        hT.push(o.y, o.y + o.h / 2, o.y + o.h);
      }
      const mineX = [box.x, box.x + box.w / 2, box.x + box.w];
      const mineY = [box.y, box.y + box.h / 2, box.y + box.h];
      for (const t of vT) for (const m of mineX) {
        const d = t - m;
        if (Math.abs(d) < Math.abs(bestX)) { bestX = d; lineX = t; }
      }
      for (const t of hT) for (const m of mineY) {
        const d = t - m;
        if (Math.abs(d) < Math.abs(bestY)) { bestY = d; lineY = t; }
      }
      const guides = [];
      if (Math.abs(bestX) <= tol) { dx = bestX; guides.push({ v: lineX }); }
      if (Math.abs(bestY) <= tol) { dy = bestY; guides.push({ h: lineY }); }
      return { dx, dy, guides };
    },
    align(els, how) {
      const b = Zen.slideGeom.bbox(els);
      for (const e of els) {
        if (how === 'left') e.x = b.x;
        else if (how === 'right') e.x = b.x + b.w - e.w;
        else if (how === 'hcenter') e.x = Math.round(b.x + (b.w - e.w) / 2);
        else if (how === 'top') e.y = b.y;
        else if (how === 'bottom') e.y = b.y + b.h - e.h;
        else if (how === 'vcenter') e.y = Math.round(b.y + (b.h - e.h) / 2);
        else if (how === 'slide-h') e.x = Math.round((STAGE_W - e.w) / 2);
        else if (how === 'slide-v') e.y = Math.round((STAGE_H - e.h) / 2);
      }
    },
    distribute(els, axis) {
      if (els.length < 3) return;
      const key = axis === 'h' ? 'x' : 'y';
      const size = axis === 'h' ? 'w' : 'h';
      const sorted = els.slice().sort((a, b) => a[key] - b[key]);
      const first = sorted[0], last = sorted[sorted.length - 1];
      const span = (last[key] + last[size]) - first[key];
      const total = sorted.reduce((a, e) => a + e[size], 0);
      const gap = (span - total) / (sorted.length - 1);
      let pos = first[key];
      for (const e of sorted) { e[key] = Math.round(pos); pos += e[size] + gap; }
    },
  };

  /* ---------- presenter view ---------- */
  Zen.presenterView = function (doc, startIdx, renderSlideTo) {
    let idx = startIdx || 0;
    let started = Date.now(), paused = false, pausedAt = 0;
    const wrap = Zen.el('div', { class: 'presenter' });
    const nowBox = Zen.el('div', { class: 'now' });
    const nextBox = Zen.el('div', { class: 'next' });
    const notes = Zen.el('div', { class: 'notes' });
    const timer = Zen.el('span', { class: 'timer' }, '00:00');
    const bar = Zen.el('div', { style: { gridColumn: '1 / -1', display: 'flex', alignItems: 'center', gap: '14px', color: '#9aa1ae', fontSize: '13px' } });
    const nowCv = document.createElement('canvas');
    const nextCv = document.createElement('canvas');
    nowCv.style.maxWidth = '100%'; nowCv.style.maxHeight = '100%';
    nextCv.style.maxWidth = '100%'; nextCv.style.maxHeight = '100%';
    nowBox.append(nowCv, Zen.el('span', { class: 'hud' }, 'Current'));
    nextBox.append(nextCv, Zen.el('span', { class: 'hud' }, 'Next'));

    const counter = Zen.el('span');
    bar.append(timer,
      Zen.el('button', { class: 'btn', onclick: () => { paused = !paused; if (paused) pausedAt = Date.now(); else started += Date.now() - pausedAt; } }, 'Pause/resume'),
      Zen.el('button', { class: 'btn', onclick: () => { started = Date.now(); paused = false; } }, 'Reset timer'),
      Zen.el('span', { style: { flex: 1 } }), counter,
      Zen.el('button', { class: 'btn', onclick: () => nav(-1) }, '← Prev'),
      Zen.el('button', { class: 'btn primary', onclick: () => nav(1) }, 'Next →'),
      Zen.el('button', { class: 'btn', onclick: () => close() }, 'End (Esc)'));
    wrap.append(nowBox, nextBox, notes, bar);
    document.body.append(wrap);

    const audience = window.open('', 'zenoffice-present', 'width=1280,height=720');
    if (audience) {
      audience.document.write('<!DOCTYPE html><meta charset="utf-8"><title>' + Zen.esc(doc.name) + '</title>' +
        '<style>html,body{margin:0;height:100%;background:#000;display:grid;place-items:center;overflow:hidden}canvas{max-width:100vw;max-height:100vh}</style><canvas id="c"></canvas>');
      audience.document.close();
    }

    async function show() {
      const sl = doc.slides[idx];
      await renderSlideTo(sl, nowCv, 1);
      const nx = doc.slides[idx + 1];
      if (nx) await renderSlideTo(nx, nextCv, 0.6);
      else { nextCv.width = 16; nextCv.height = 9; }
      notes.textContent = sl.notes || 'No speaker notes for this slide. Add them in the editor with the Notes button.';
      counter.textContent = 'Slide ' + (idx + 1) + ' of ' + doc.slides.length;
      if (audience && !audience.closed) {
        const c = audience.document.getElementById('c');
        if (c) await renderSlideTo(sl, c, 1.5);
      }
    }
    function nav(d) { idx = Zen.clamp(idx + d, 0, doc.slides.length - 1); show(); }
    const onKey = e => {
      if (e.key === 'ArrowRight' || e.key === ' ' || e.key === 'PageDown') { nav(1); e.preventDefault(); }
      else if (e.key === 'ArrowLeft' || e.key === 'PageUp') { nav(-1); e.preventDefault(); }
      else if (e.key === 'Escape') close();
      e.stopPropagation();
    };
    const tick = setInterval(() => {
      const ms = (paused ? pausedAt : Date.now()) - started;
      const s = Math.floor(ms / 1000);
      timer.textContent = String(Math.floor(s / 60)).padStart(2, '0') + ':' + String(s % 60).padStart(2, '0');
    }, 500);
    function close() {
      clearInterval(tick);
      document.removeEventListener('keydown', onKey, true);
      if (audience && !audience.closed) audience.close();
      wrap.remove();
    }
    document.addEventListener('keydown', onKey, true);
    show();
  };

  /* ---------- commands ---------- */
  const isSlides = () => { const d = Zen.currentDoc(); return !!d && d.type === 'slides'; };
  Zen.command({ id: 'slides-present', title: 'Present', group: 'Slides', keys: 'mod+shift+p', when: isSlides,
    run: () => Zen.slidesApi && Zen.slidesApi.present() });
  Zen.command({ id: 'slides-presenter', title: 'Presenter view (notes + timer)', group: 'Slides', when: isSlides,
    run: () => Zen.slidesApi && Zen.slidesApi.presenter() });
  Zen.command({ id: 'slides-notes', title: 'Edit speaker notes for this slide', group: 'Slides', when: isSlides,
    run: () => Zen.slidesApi && Zen.slidesApi.editNotes() });
  Zen.command({ id: 'slides-theme', title: 'Change deck theme', group: 'Slides', when: isSlides,
    run: () => Zen.slidesApi && Zen.slidesApi.themeDialog() });
  Zen.command({ id: 'slides-layout', title: 'Add slide from layout', group: 'Slides', when: isSlides,
    run: () => Zen.slidesApi && Zen.slidesApi.layoutDialog() });
  Zen.command({ id: 'slides-selectall', title: 'Select all elements on slide', group: 'Slides', keys: 'mod+a', textSafe: false, when: isSlides,
    run: () => Zen.slidesApi && Zen.slidesApi.selectAll() });
})();
