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
      id: 'pitch', name: '融资演示', type: 'slides', desc: '10 页融资路演',
      build() {
        const t = T('midnight');
        const secs = [
          ['公司名称', '用一句话介绍你的产品和用户', '先介绍用户最关心的问题。'],
          ['用户痛点', '谁会遇到这个问题？出现频率和成本如何？', ''],
          ['解决方案', '产品如何帮助用户？', ''],
          ['产品原理', '用三个步骤讲清楚使用流程。', ''],
          ['市场时机', '今年发生了哪些有利于产品落地的变化？', ''],
          ['市场规模', '从用户数量、价格和使用频次估算市场规模', ''],
          ['商业模式', '客户是谁？每次支付多少钱？多久付一次？', ''],
          ['团队', '团队的相关经验和优势', ''],
          ['融资计划', '计划募集的资金、可用时长和三个关键目标', '说清楚融资金额，给听众留出思考时间。'],
        ];
        const slides = [slide(t.bg, [
          txt(110, 250, 1060, 130, '公司名称', { fontSize: 72, bold: true, color: t.ink, align: 'center' }),
          txt(240, 400, 800, 60, '用一句话介绍你的产品和用户', { fontSize: 28, color: t.muted, align: 'center' }),
          shp(590, 500, 100, 5, t.accent, { radius: 3 }),
        ], '介绍你自己和公司，用一句话概括产品。')];
        for (const [title, body, notes] of secs.slice(1)) {
          slides.push(slide(t.bg, [
            txt(90, 80, 1100, 80, title, { fontSize: 46, bold: true, color: t.ink }),
            txt(90, 200, 1100, 400, body, { fontSize: 28, color: t.muted }),
          ], notes));
        }
        slides.splice(5, 0, slide(t.bg, [
          txt(90, 70, 1100, 70, '业务进展', { fontSize: 46, bold: true, color: t.ink }),
          { id: Zen.uid('e'), kind: 'chart', chart: 'bar', x: 180, y: 170, w: 920, h: 460, title: '',
            labels: ['Q1', 'Q2', 'Q3', 'Q4'], series: [{ name: '营收', color: t.accent, data: [12, 26, 48, 91] }] },
        ], '简要说明增长趋势。'));
        return { id: Zen.uid('d'), type: 'slides', name: '融资演示', slides };
      },
    },
    {
      id: 'review', name: '季度复盘', type: 'slides', desc: '成果、风险和下季度计划',
      build() {
        const t = T('slate');
        return { id: Zen.uid('d'), type: 'slides', name: '季度复盘', slides: [
          slide(t.bg, [
            txt(110, 280, 1060, 110, '第三季度复盘', { fontSize: 64, bold: true, color: t.ink, align: 'center' }),
            txt(240, 410, 800, 50, '团队名称 · 日期', { fontSize: 24, color: t.muted, align: 'center' }),
          ]),
          slide(t.bg, [
            txt(90, 70, 1100, 70, '目标完成情况', { fontSize: 44, bold: true, color: t.ink }),
            { id: Zen.uid('e'), kind: 'table', x: 90, y: 180, w: 1100, h: 300, header: true, fontSize: 22, color: t.ink,
              rows: [['目标', '计划', '实际', '状态'], ['营收', '—', '—', '—'], ['留存', '—', '—', '—'], ['发布次数', '—', '—', '—']] },
          ], '先说明未达标的原因，再分享成功经验。'),
          slide(t.bg, [
            txt(90, 70, 1100, 70, '关键指标变化', { fontSize: 44, bold: true, color: t.ink }),
            { id: Zen.uid('e'), kind: 'chart', chart: 'line', x: 140, y: 170, w: 1000, h: 450, title: '',
              labels: ['7 月', '8 月', '9 月'], series: [{ name: '活跃用户', color: t.accent, data: [820, 960, 1240] }] },
          ]),
          slide(t.bg, [
            txt(90, 70, 1100, 70, '风险', { fontSize: 44, bold: true, color: t.ink }),
            txt(90, 190, 1100, 400, '• 风险一 · 负责人和应对措施\n\n• 风险二 · 负责人和应对措施', { fontSize: 26, color: t.muted }),
          ]),
          slide(t.bg, [
            txt(90, 70, 1100, 70, '下一季度', { fontSize: 44, bold: true, color: t.ink }),
            txt(90, 190, 1100, 400, '1. 需要改善的指标\n\n2. 计划停止的工作\n\n3. 值得尝试的新方向', { fontSize: 28, color: t.muted }),
          ]),
        ] };
      },
    },
    {
      id: 'report', name: '报告', type: 'doc', desc: '结构化报告',
      build: () => ({ id: Zen.uid('d'), type: 'doc', name: '报告', blocks: [
        blk('h1', '报告标题'),
        blk('p', '用一段话概括主要发现以及读者可以采取的行动。'),
        blk('callout', '在这里写出最重要的结论。', { icon: '💡' }),
        blk('toc', '', { title: '目录' }),
        blk('h2', '背景'),
        blk('p', '介绍报告的起因和已有信息。'),
        blk('h2', '主要发现'),
        blk('bullet', '第一项发现及相关数据'),
        blk('bullet', '第二项发现'),
        blk('bullet', '第三项发现'),
        blk('h2', '数据对比'),
        { id: Zen.uid('b'), kind: 'table', header: true, rows: [['指标', '之前', '之后'], ['', '', ''], ['', '', '']] },
        blk('h2', '建议'),
        blk('quote', '明确需要做出的决定和负责人。'),
        blk('h2', '后续行动'),
        blk('todo', '负责人 · 任务 · 截止日期', { checked: false }),
        blk('todo', '负责人 · 任务 · 截止日期', { checked: false }),
      ] }),
    },
    {
      id: 'meeting', name: '会议纪要', type: 'doc', desc: '议程、决议和待办事项',
      build: () => ({ id: Zen.uid('d'), type: 'doc', name: '会议纪要', blocks: [
        blk('h1', '会议主题 · 日期'),
        blk('p', '参会人员　'),
        blk('h2', '议程'),
        blk('number', '议题一'),
        blk('number', '议题二'),
        blk('h2', '会议决议'),
        blk('callout', '决议内容　', { icon: '✅' }),
        blk('h2', '待办事项'),
        blk('todo', '负责人 · 任务 · 截止日期', { checked: false }),
        blk('h2', '待讨论事项'),
        blk('bullet', ''),
      ] }),
    },
    {
      id: 'budget', name: '预算表', type: 'sheet', desc: '按类别和季度汇总',
      build() {
        const cells = {};
        const put = (r, c, v, style) => { cells[r + ',' + c] = style ? { v, style } : { v }; };
        const head = ['类别', 'Q1', 'Q2', 'Q3', 'Q4', '合计'];
        head.forEach((h, i) => put(0, i, h, { bold: true, bg: '#eef2ff', align: i ? 'right' : 'left' }));
        const rows = ['薪酬', '软件', '营销', '差旅', '办公'];
        rows.forEach((name, i) => {
          const r = i + 1;
          put(r, 0, name);
          for (let c = 1; c <= 4; c++) put(r, c, '0', { format: 'currency' });
          put(r, 5, '=SUM(B' + (r + 1) + ':E' + (r + 1) + ')', { format: 'currency', bold: true });
        });
        const tr = rows.length + 2;
        put(tr, 0, '合计', { bold: true });
        for (let c = 1; c <= 5; c++) put(tr, c, '=SUM(' + Zen.colName(c) + '2:' + Zen.colName(c) + (rows.length + 1) + ')', { bold: true, format: 'currency', bg: '#f1f5f9' });
        return { id: Zen.uid('d'), type: 'sheet', name: '预算表', sheets: [{ id: Zen.uid('t'), name: '预算表', rows: 100, cols: 26, colWidths: { 0: 170 }, cells }] };
      },
    },
    {
      id: 'invoice', name: '发票', type: 'sheet', desc: '含税明细',
      build() {
        const cells = {};
        const put = (r, c, v, style) => { cells[r + ',' + c] = style ? { v, style } : { v }; };
        put(0, 0, '发票明细', { bold: true, format: null });
        put(1, 0, '开票方'); put(1, 1, '开票方名称');
        put(2, 0, '收票方'); put(2, 1, '客户名称');
        put(3, 0, '日期'); put(3, 1, '=TODAY()');
        ['项目', '数量', '单价', '金额'].forEach((h, i) => put(5, i, h, { bold: true, bg: '#eef2ff', align: i ? 'right' : 'left' }));
        for (let i = 0; i < 5; i++) {
          const r = 6 + i;
          put(r, 3, '=B' + (r + 1) + '*C' + (r + 1), { format: 'currency' });
          put(r, 2, '', { format: 'currency' });
        }
        put(12, 2, '小计', { bold: true });
        put(12, 3, '=SUM(D7:D11)', { format: 'currency' });
        put(13, 2, '示例税率 19%');
        put(13, 3, '=D13*0.19', { format: 'currency' });
        put(14, 2, '应付合计', { bold: true });
        put(14, 3, '=D13+D14', { bold: true, format: 'currency', bg: '#f1f5f9' });
        return { id: Zen.uid('d'), type: 'sheet', name: '发票', sheets: [{ id: Zen.uid('t'), name: '发票', rows: 100, cols: 26, colWidths: { 0: 260, 2: 120, 3: 120 }, cells }] };
      },
    },
    {
      id: 'plan', name: '项目计划', type: 'sheet', desc: '任务、负责人和进度',
      build() {
        const cells = {};
        const put = (r, c, v, style) => { cells[r + ',' + c] = style ? { v, style } : { v }; };
        ['任务', '负责人', '开始日期', '截止日期', '状态', '已完成'].forEach((h, i) => put(0, i, h, { bold: true, bg: '#eef2ff' }));
        for (let i = 1; i <= 8; i++) {
          put(i, 4, '未开始');
          put(i, 5, '=IF(E' + (i + 1) + '="已完成",1,0)');
        }
        put(10, 0, '完成进度', { bold: true });
        // IFERROR so an empty plan reads 0% instead of #DIV/0!
        put(10, 1, '=IFERROR(ROUND(SUM(F2:F9)/COUNTA(A2:A9)*100,0),0)&"%"', { bold: true });
        return { id: Zen.uid('d'), type: 'sheet', name: '项目计划',
          sheets: [{ id: Zen.uid('t'), name: '计划', rows: 100, cols: 26, colWidths: { 0: 260, 4: 120 }, cells,
            rules: [{ range: 'E2:E9', when: 'contains', v1: '已完成', bg: '#dcfce7', color: '#065f46' }] }] };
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
        Zen.toast('已创建 · ' + t.name);
      } },
        Zen.el('span', { class: 'ic ' + t.type, style: { width: '26px', height: '26px', borderRadius: '7px', display: 'grid', placeItems: 'center', marginBottom: '8px' } }, Zen.icons[t.type]()),
        Zen.el('b', null, t.name),
        Zen.el('span', null, t.desc)));
    }
    Zen.dialog({
      title: '从模板新建',
      body: Zen.el('div', null, grid,
        Zen.el('p', { style: { marginTop: '16px', fontSize: '12.5px', color: 'var(--ink-2)' } },
          '也可按 ' + Zen.keyLabel('mod+j') + ' 打开本地 AI。')),
    });
  };

  Zen.command({ id: 'templates', title: '从模板新建', group: '文件', keys: 'mod+shift+n', run: () => Zen.templateGallery() });
})();
