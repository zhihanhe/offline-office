/* Starter templates — JSON seeds, also useful as examples for AI assistants. */
(function () {
  const T = name => Zen.slideThemes[name] || Zen.slideThemes.light;
  const txt = (x, y, w, h, text, o) => Object.assign({ id: Zen.uid('e'), kind: 'text', x, y, w, h, text, fontSize: 26, color: '#111827', align: 'left' }, o || {});
  const shp = (x, y, w, h, fill, o) => Object.assign({ id: Zen.uid('e'), kind: 'shape', shape: 'rect', x, y, w, h, fill, radius: 8 }, o || {});
  const slide = (bg, els, notes) => {
    const s = { id: Zen.uid('s'), background: bg, elements: els };
    if (notes) s.notes = notes;
    return s;
  };
  const blk = (kind, text, o) => Object.assign({ id: Zen.uid('b'), kind, text }, o || {});

  Zen.templates = [
    {
      id: 'pitch', name: 'Pitch deck', type: 'slides', desc: '10 slides, investor arc',
      build() {
        const t = T('midnight');
        const secs = [
          ['Company', 'One line that makes them lean in', 'Open with the sentence you want repeated back to you.'],
          ['The problem', 'Who hurts, how often, and what it costs them today', ''],
          ['The solution', 'What you built, in one sentence a stranger repeats correctly', ''],
          ['How it works', 'Three steps. No jargon.', ''],
          ['Why now', 'The shift that makes this possible this year and not before', ''],
          ['Market', 'Bottom-up: users × price × frequency', ''],
          ['Business model', 'Who pays, how much, how often', ''],
          ['Team', 'Why you specifically', ''],
          ['The ask', 'Amount, runway, and the three milestones it buys', 'Say the number out loud and then stop talking.'],
        ];
        const slides = [slide(t.bg, [
          txt(110, 250, 1060, 130, 'Company', { fontSize: 72, bold: true, color: t.ink, align: 'center' }),
          txt(240, 400, 800, 60, 'One line that makes them lean in', { fontSize: 28, color: t.muted, align: 'center' }),
          shp(590, 500, 100, 5, t.accent, { radius: 3 }),
        ], 'Say your name, the company, and the one-liner. Nothing else.')];
        for (const [title, body, notes] of secs.slice(1)) {
          slides.push(slide(t.bg, [
            txt(90, 80, 1100, 80, title, { fontSize: 46, bold: true, color: t.ink }),
            txt(90, 200, 1100, 400, body, { fontSize: 28, color: t.muted }),
          ], notes));
        }
        slides.splice(5, 0, slide(t.bg, [
          txt(90, 70, 1100, 70, 'Traction', { fontSize: 46, bold: true, color: t.ink }),
          { id: Zen.uid('e'), kind: 'chart', chart: 'bar', x: 180, y: 170, w: 920, h: 460, title: '',
            labels: ['Q1', 'Q2', 'Q3', 'Q4'], series: [{ name: 'Revenue', color: t.accent, data: [12, 26, 48, 91] }] },
        ], 'Point at the shape of the curve, not the numbers.'));
        return { id: Zen.uid('d'), type: 'slides', name: 'Pitch deck', slides };
      },
    },
    {
      id: 'review', name: 'Quarterly review', type: 'slides', desc: 'Results, risks, next quarter',
      build() {
        const t = T('slate');
        return { id: Zen.uid('d'), type: 'slides', name: 'Quarterly review', slides: [
          slide(t.bg, [
            txt(110, 280, 1060, 110, 'Q3 review', { fontSize: 64, bold: true, color: t.ink, align: 'center' }),
            txt(240, 410, 800, 50, 'Team · Date', { fontSize: 24, color: t.muted, align: 'center' }),
          ]),
          slide(t.bg, [
            txt(90, 70, 1100, 70, 'Where we landed', { fontSize: 44, bold: true, color: t.ink }),
            { id: Zen.uid('e'), kind: 'table', x: 90, y: 180, w: 1100, h: 300, header: true, fontSize: 22, color: t.ink,
              rows: [['Goal', 'Target', 'Actual', 'Status'], ['Revenue', '—', '—', '—'], ['Retention', '—', '—', '—'], ['Launches', '—', '—', '—']] },
          ], 'Lead with the miss, not the win. It buys credibility for everything after.'),
          slide(t.bg, [
            txt(90, 70, 1100, 70, 'What moved', { fontSize: 44, bold: true, color: t.ink }),
            { id: Zen.uid('e'), kind: 'chart', chart: 'line', x: 140, y: 170, w: 1000, h: 450, title: '',
              labels: ['Jul', 'Aug', 'Sep'], series: [{ name: 'Active users', color: t.accent, data: [820, 960, 1240] }] },
          ]),
          slide(t.bg, [
            txt(90, 70, 1100, 70, 'Risks', { fontSize: 44, bold: true, color: t.ink }),
            txt(90, 190, 1100, 400, '• Risk one — owner, mitigation\n\n• Risk two — owner, mitigation', { fontSize: 26, color: t.muted }),
          ]),
          slide(t.bg, [
            txt(90, 70, 1100, 70, 'Next quarter', { fontSize: 44, bold: true, color: t.ink }),
            txt(90, 190, 1100, 400, '1. One number we move\n\n2. One thing we stop doing\n\n3. One bet', { fontSize: 28, color: t.muted }),
          ]),
        ] };
      },
    },
    {
      id: 'report', name: 'Report', type: 'doc', desc: 'Structured write-up',
      build: () => ({ id: Zen.uid('d'), type: 'doc', name: 'Report', blocks: [
        blk('h1', 'Title of the report'),
        blk('p', 'One paragraph that answers the question the reader actually has. If they read nothing else, this is what they take away.'),
        blk('callout', 'The single most important finding goes here.', { icon: '💡' }),
        blk('toc', '', { title: 'Contents' }),
        blk('h2', 'Background'),
        blk('p', 'What prompted this and what was already known.'),
        blk('h2', 'What we found'),
        blk('bullet', 'Finding one, with the number that supports it'),
        blk('bullet', 'Finding two'),
        blk('bullet', 'Finding three'),
        blk('h2', 'Evidence'),
        { id: Zen.uid('b'), kind: 'table', header: true, rows: [['Metric', 'Before', 'After'], ['', '', ''], ['', '', '']] },
        blk('h2', 'Recommendation'),
        blk('quote', 'State the decision you want made, and by whom.'),
        blk('h2', 'Next steps'),
        blk('todo', 'Owner — action — date', { checked: false }),
        blk('todo', 'Owner — action — date', { checked: false }),
      ] }),
    },
    {
      id: 'meeting', name: 'Meeting notes', type: 'doc', desc: 'Agenda, decisions, actions',
      build: () => ({ id: Zen.uid('d'), type: 'doc', name: 'Meeting notes', blocks: [
        blk('h1', 'Meeting — date'),
        blk('p', 'Attendees: '),
        blk('h2', 'Agenda'),
        blk('number', 'Item one'),
        blk('number', 'Item two'),
        blk('h2', 'Decisions'),
        blk('callout', 'Decision: ', { icon: '✅' }),
        blk('h2', 'Actions'),
        blk('todo', 'Owner — what — by when', { checked: false }),
        blk('h2', 'Parked'),
        blk('bullet', ''),
      ] }),
    },
    {
      id: 'budget', name: 'Budget', type: 'sheet', desc: 'Categories, quarters, totals',
      build() {
        const cells = {};
        const put = (r, c, v, style) => { cells[r + ',' + c] = style ? { v, style } : { v }; };
        const head = ['Category', 'Q1', 'Q2', 'Q3', 'Q4', 'Total'];
        head.forEach((h, i) => put(0, i, h, { bold: true, bg: '#eef2ff', align: i ? 'right' : 'left' }));
        const rows = ['Salaries', 'Software', 'Marketing', 'Travel', 'Office'];
        rows.forEach((name, i) => {
          const r = i + 1;
          put(r, 0, name);
          for (let c = 1; c <= 4; c++) put(r, c, '0', { format: 'currency' });
          put(r, 5, '=SUM(B' + (r + 1) + ':E' + (r + 1) + ')', { format: 'currency', bold: true });
        });
        const tr = rows.length + 2;
        put(tr, 0, 'Total', { bold: true });
        for (let c = 1; c <= 5; c++) put(tr, c, '=SUM(' + Zen.colName(c) + '2:' + Zen.colName(c) + (rows.length + 1) + ')', { bold: true, format: 'currency', bg: '#f1f5f9' });
        return { id: Zen.uid('d'), type: 'sheet', name: 'Budget', sheets: [{ id: Zen.uid('t'), name: 'Budget', rows: 100, cols: 26, colWidths: { 0: 170 }, cells }] };
      },
    },
    {
      id: 'invoice', name: 'Invoice', type: 'sheet', desc: 'Line items with tax',
      build() {
        const cells = {};
        const put = (r, c, v, style) => { cells[r + ',' + c] = style ? { v, style } : { v }; };
        put(0, 0, 'INVOICE', { bold: true, format: null });
        put(1, 0, 'From:'); put(1, 1, 'Your name');
        put(2, 0, 'To:'); put(2, 1, 'Client');
        put(3, 0, 'Date:'); put(3, 1, '=TODAY()');
        ['Description', 'Qty', 'Unit price', 'Amount'].forEach((h, i) => put(5, i, h, { bold: true, bg: '#eef2ff', align: i ? 'right' : 'left' }));
        for (let i = 0; i < 5; i++) {
          const r = 6 + i;
          put(r, 3, '=B' + (r + 1) + '*C' + (r + 1), { format: 'currency' });
          put(r, 2, '', { format: 'currency' });
        }
        put(12, 2, 'Subtotal', { bold: true });
        put(12, 3, '=SUM(D7:D11)', { format: 'currency' });
        put(13, 2, 'VAT 19%');
        put(13, 3, '=D13*0.19', { format: 'currency' });
        put(14, 2, 'Total due', { bold: true });
        put(14, 3, '=D13+D14', { bold: true, format: 'currency', bg: '#f1f5f9' });
        return { id: Zen.uid('d'), type: 'sheet', name: 'Invoice', sheets: [{ id: Zen.uid('t'), name: 'Invoice', rows: 100, cols: 26, colWidths: { 0: 260, 2: 120, 3: 120 }, cells }] };
      },
    },
    {
      id: 'plan', name: 'Project plan', type: 'sheet', desc: 'Tasks, owners, status',
      build() {
        const cells = {};
        const put = (r, c, v, style) => { cells[r + ',' + c] = style ? { v, style } : { v }; };
        ['Task', 'Owner', 'Start', 'Due', 'Status', 'Done'].forEach((h, i) => put(0, i, h, { bold: true, bg: '#eef2ff' }));
        for (let i = 1; i <= 8; i++) {
          put(i, 4, 'Not started');
          put(i, 5, '=IF(E' + (i + 1) + '="Done",1,0)');
        }
        put(10, 0, 'Progress', { bold: true });
        // IFERROR so an empty plan reads 0% instead of #DIV/0!
        put(10, 1, '=IFERROR(ROUND(SUM(F2:F9)/COUNTA(A2:A9)*100,0),0)&"%"', { bold: true });
        return { id: Zen.uid('d'), type: 'sheet', name: 'Project plan',
          sheets: [{ id: Zen.uid('t'), name: 'Plan', rows: 100, cols: 26, colWidths: { 0: 260, 4: 120 }, cells,
            rules: [{ range: 'E2:E9', when: 'contains', v1: 'Done', bg: '#dcfce7', color: '#065f46' }] }] };
      },
    },
  ];

  Zen.templateGallery = function () {
    const grid = Zen.el('div', { class: 'tmpl-grid' });
    for (const t of Zen.templates) {
      grid.append(Zen.el('button', { class: 'tmpl-card', onclick: () => {
        document.querySelectorAll('.overlay').forEach(o => o.remove());
        const doc = t.build();
        Zen.state.ws.docs.push(doc);
        Zen.markDirty();
        Zen.open(doc.id);
        Zen.toast('Created from template: ' + t.name);
      } },
        Zen.el('span', { class: 'ic ' + t.type, style: { width: '26px', height: '26px', borderRadius: '7px', display: 'grid', placeItems: 'center', marginBottom: '8px' } }, Zen.icons[t.type]()),
        Zen.el('b', null, t.name),
        Zen.el('span', null, t.desc)));
    }
    Zen.dialog({
      title: 'Start from a template',
      body: Zen.el('div', null, grid,
        Zen.el('p', { style: { marginTop: '16px', fontSize: '12.5px', color: 'var(--ink-2)' } },
          'Or describe what you want to an AI — ' + Zen.keyLabel('mod+j') + ' opens the AI panel.')),
    });
  };

  Zen.command({ id: 'templates', title: 'New from template', group: 'File', keys: 'mod+shift+n', run: () => Zen.templateGallery() });
})();
