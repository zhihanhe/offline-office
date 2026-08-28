/* Find & replace across slides, docs and sheets — current document or the whole workspace. */
(function () {
  /* Collect matches as {docId, path, label, get(), set(v)} accessors over the model. */
  function targets(doc) {
    const out = [];
    if (doc.type === 'slides') {
      (doc.slides || []).forEach((s, si) => (s.elements || []).forEach(el => {
        if (el.kind === 'text') out.push({
          label: 'Slide ' + (si + 1),
          get: () => el.text || '',
          set: v => { el.text = v; },
        });
        if (el.kind === 'chart' && el.title) out.push({
          label: 'Slide ' + (si + 1) + ' chart',
          get: () => el.title || '', set: v => { el.title = v; },
        });
      }));
    } else if (doc.type === 'doc') {
      (doc.blocks || []).forEach((b, bi) => {
        if (b.kind === 'table') {
          (b.rows || []).forEach((row, ri) => row.forEach((c, ci) => out.push({
            label: 'Table row ' + (ri + 1),
            get: () => row[ci] || '', set: v => { row[ci] = v; },
          })));
        } else if (typeof b.text === 'string') {
          out.push({
            label: 'Block ' + (bi + 1),
            get: () => b.text || '',
            set: v => {
              b.text = v;
              // styled runs can't survive an arbitrary replace: collapse to one plain run
              if (b.runs) delete b.runs;
            },
          });
        }
      });
    } else if (doc.type === 'sheet') {
      (doc.sheets || []).forEach((t, ti) => {
        for (const key of Object.keys(t.cells || {})) {
          const cell = t.cells[key];
          const [r, c] = key.split(',').map(Number);
          out.push({
            label: (t.name || 'Sheet' + (ti + 1)) + '!' + Zen.colName(c) + (r + 1),
            get: () => String(cell.v ?? ''), set: v => { cell.v = v; },
          });
        }
      });
    }
    return out;
  }

  function buildRe(q, opts) {
    let src = opts.regex ? q : q.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    if (opts.whole && !opts.regex) src = '\\b' + src + '\\b';
    return new RegExp(src, opts.caseSensitive ? 'g' : 'gi');
  }

  Zen.openFind = function () {
    if (document.querySelector('.findbar')) { document.querySelector('.findbar input').select(); return; }
    const opts = { caseSensitive: false, whole: false, regex: false, allDocs: false };
    const bar = Zen.el('div', { class: 'findbar' });
    const q = Zen.el('input', { placeholder: 'Find', spellcheck: 'false' });
    const rep = Zen.el('input', { placeholder: 'Replace with', spellcheck: 'false' });
    const count = Zen.el('span', { class: 'count' }, '');
    const close = () => { bar.remove(); };

    function scope() {
      const cur = Zen.currentDoc();
      return opts.allDocs || !cur ? Zen.state.ws.docs : [cur];
    }
    function findAll() {
      const text = q.value;
      if (!text) { count.textContent = ''; return []; }
      let re;
      try { re = buildRe(text, opts); } catch (e) { count.textContent = 'bad regex'; return []; }
      const hits = [];
      for (const doc of scope()) {
        for (const t of targets(doc)) {
          const s = t.get();
          re.lastIndex = 0;
          if (re.test(s)) hits.push({ doc, t });
        }
      }
      count.textContent = hits.length ? hits.length + ' match' + (hits.length === 1 ? '' : 'es') : 'no matches';
      return hits;
    }
    let hits = [], cursor = -1;
    function jump(delta) {
      hits = findAll();
      if (!hits.length) return;
      cursor = (cursor + delta + hits.length) % hits.length;
      const h = hits[cursor];
      if (Zen.currentDoc() !== h.doc) Zen.open(h.doc.id);
      count.textContent = (cursor + 1) + ' of ' + hits.length + ' · ' + h.t.label;
    }
    function replaceAll() {
      const text = q.value;
      if (!text) return;
      let re;
      try { re = buildRe(text, opts); } catch (e) { Zen.toast('Invalid regular expression'); return; }
      let n = 0;
      for (const doc of scope()) {
        for (const t of targets(doc)) {
          const s = t.get();
          re.lastIndex = 0;
          if (!re.test(s)) continue;
          re.lastIndex = 0;
          const next = s.replace(re, rep.value);
          if (next !== s) { t.set(next); n += (s.match(re) || []).length; }
        }
      }
      if (n) { Zen.markDirty(); Zen.render(); Zen.toast('Replaced ' + n + ' occurrence' + (n === 1 ? '' : 's')); Zen.openFind(); }
      else Zen.toast('Nothing to replace');
    }

    const chk = (label, key) => {
      const c = Zen.el('input', { type: 'checkbox' });
      c.addEventListener('change', () => { opts[key] = c.checked; findAll(); });
      return Zen.el('label', { class: 'findopt' }, c, label);
    };
    bar.append(q, rep, count,
      Zen.el('button', { class: 'btn subtle', title: 'Previous', onclick: () => jump(-1) }, '↑'),
      Zen.el('button', { class: 'btn subtle', title: 'Next', onclick: () => jump(1) }, '↓'),
      Zen.el('button', { class: 'btn', onclick: replaceAll }, 'Replace all'),
      chk('Aa', 'caseSensitive'), chk('Word', 'whole'), chk('.*', 'regex'), chk('All docs', 'allDocs'),
      Zen.el('button', { class: 'btn subtle', onclick: close }, '✕'));
    document.body.append(bar);
    q.addEventListener('input', findAll);
    q.addEventListener('keydown', e => {
      if (e.key === 'Enter') { jump(e.shiftKey ? -1 : 1); e.preventDefault(); }
      if (e.key === 'Escape') { close(); e.preventDefault(); }
      e.stopPropagation();
    });
    rep.addEventListener('keydown', e => {
      if (e.key === 'Enter') { replaceAll(); e.preventDefault(); }
      if (e.key === 'Escape') { close(); e.preventDefault(); }
      e.stopPropagation();
    });
    setTimeout(() => q.focus(), 10);
  };
})();
