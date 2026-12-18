/* No remote providers. Never start a model download. */
(function () {
  const SYSTEM = [
    'You edit 小木箱 workspaces in the ZenOffice format. A workspace is JSON:',
    '{ "zenoffice":1, "id", "title", "docs":[ ... ] }',
    'Doc types:',
    'slides: { id, type:"slides", name, slides:[ { id, background:"#rrggbb", notes?, elements:[ ... ] } ] }',
    '  element kinds on a 1280x720 stage (px, origin top-left):',
    '  text  { id, kind:"text", x,y,w,h, text:"line\\nline", fontSize, bold, italic, color:"#rrggbb", align:"left|center|right", font:"sans|serif|mono" }',
    '  shape { id, kind:"shape", shape:"rect|ellipse|triangle|diamond|hexagon|star|line|arrow", x,y,w,h, fill, radius, strokeWidth }',
    '  image { id, kind:"image", x,y,w,h, src:"data:image/..." }',
    '  table { id, kind:"table", x,y,w,h, header:true, rows:[["a","b"],["c","d"]], fontSize }',
    '  chart { id, kind:"chart", chart:"bar|line|pie|area|scatter", x,y,w,h, title, labels:[...], series:[{name,color,data:[...]}] }',
    'doc: { id, type:"doc", name, blocks:[ { id, kind:"h1|h2|h3|p|quote|code|bullet|number|todo|divider|callout|table|image|toc|pagebreak", text, runs?:[{text,bold,italic,underline,strike,code,color,link}], checked?, rows?, header?, icon?, lang? } ] }',
    '  If "runs" is present its concatenated texts MUST equal "text".',
    'sheet: { id, type:"sheet", name, sheets:[ { id, name, rows, cols, colWidths:{}, cells:{ "row,col": { v:"raw or =FORMULA", style:{bold,italic,align,color,bg,format} } } } ] }  // keys are 0-based "row,col"',
    '',
    'Design guidance: titles 44-68px bold, body 22-28px, margins >= 60px, do not overlap elements,',
    'keep one idea per slide, prefer a chart over a wall of numbers.',
    '',
    'Reply with ONLY a JSON object, no markdown fence, no commentary:',
    '{ "summary": "one sentence describing the change", "docs": [ ...the COMPLETE new docs array... ] }',
    'Preserve documents you were not asked to change, including their ids.',
  ].join('\n');

  function extractJson(text) {
    let t = String(text || '').trim();
    const fence = /```(?:json)?\s*([\s\S]*?)```/.exec(t);
    if (fence) t = fence[1].trim();
    const a = t.indexOf('{');
    const b = t.lastIndexOf('}');
    if (a < 0 || b < 0) throw new Error('未找到 JSON 对象');
    return JSON.parse(t.slice(a, b + 1));
  }

  /* Compact diff of the docs array, by document. */
  function summarizeDiff(oldDocs, newDocs) {
    const byId = arr => new Map((arr || []).map(d => [d.id, d]));
    const o = byId(oldDocs), n = byId(newDocs);
    const rows = [];
    for (const [id, d] of n) {
      if (!o.has(id)) rows.push({ kind: 'add', text: 'New ' + (Zen.docTypeLabel[d.type] || d.type) + ': “' + d.name + '”' });
      else if (JSON.stringify(o.get(id)) !== JSON.stringify(d)) {
        const a = o.get(id);
        let detail = '';
        if (d.type === 'slides') detail = (a.slides || []).length + ' → ' + (d.slides || []).length + ' slides';
        else if (d.type === 'doc') detail = (a.blocks || []).length + ' → ' + (d.blocks || []).length + ' blocks';
        else if (d.type === 'sheet') detail = Object.keys((d.sheets || [{}])[0].cells || {}).length + ' cells';
        rows.push({ kind: 'mod', text: 'Changed “' + d.name + '”' + (detail ? ' (' + detail + ')' : '') });
      }
    }
    for (const [id, d] of o) if (!n.has(id)) rows.push({ kind: 'del', text: 'Removes “' + d.name + '”' });
    return rows;
  }

  Zen.showVibeGuide = function () {
    Zen.dialog({ title: '本地 AI', body: Zen.el('p', { style: { lineHeight: '1.8' } },
      '只有浏览器已经安装并支持 Prompt API 的设备可以直接运行模型。也可写下需求，复制含工作区文档的提示词到本地模型，将完整回复粘贴回来预览。注意不要将敏感信息粘贴到在线服务。') });
  };
  Zen.openAiPanel = function () {
    const el = Zen.el;
    const existing = document.querySelector('[data-ai]');
    if (existing) { existing.remove(); return; }
    const panel = el('div', { class: 'side-panel', 'data-ai': '1' });
    const body = el('div', { class: 'body' });
    const input = el('textarea', { placeholder: '输入需求，或粘贴本机模型生成的 JSON…' });
    const button = (text, onclick, primary) => el('button', { class: 'btn' + (primary ? ' primary' : ''), onclick }, text);
    const send = button('本机生成', generate, true);
    const status = el('p', { role: 'status' }, '仅使用已安装的浏览器离线模型。提示词包含工作区的全部文档。');
    const preview = el('div');
    body.append(status, preview);
    const actions = el('div', { style: { display: 'flex', flexWrap: 'wrap', gap: '3px' } },
      button('复制提示词', copy), button('预览 JSON', () => show(input.value)), send);
    panel.append(el('header', null, Zen.icons.spark(), '本地 AI', el('span', { style: { flex: 1 } }),
      button('?', Zen.showVibeGuide), button('✕', () => panel.remove())), body, el('div', { class: 'foot' }, input, actions));
    document.querySelector('.main').append(panel);
    input.focus();
    function request() {
      const focus = Zen.currentDoc();
      return 'Current workspace:\n' + JSON.stringify({ title: Zen.state.ws.title, docs: Zen.state.ws.docs }) +
        (focus ? '\nCurrent document id: ' + focus.id : '') + '\nRequest: ' + input.value;
    }
    async function copy() {
      const text = SYSTEM + '\n' + request();
      try { await navigator.clipboard.writeText(text); Zen.toast('已复制提示词和全部文档'); }
      catch { Zen.dialog({ title: '复制到本地模型', body: el('textarea', null, text) }); }
    }
    async function generate() {
      if (!input.value.trim()) return;
      const api = window.LanguageModel;
      let model;
      send.disabled = true;
      status.textContent = '处理中…';
      try {
        if (!api?.availability || await api.availability() !== 'available')
          throw new Error('浏览器没有可用的内置离线模型。可复制提示词交给本机模型，再粘贴返回的 JSON。');
        model = await api.create({ initialPrompts: [{ role: 'system', content: SYSTEM }] });
        show(await model.prompt(request()));
      } catch (e) { status.textContent = e.message; }
      finally { model?.destroy(); send.disabled = false; }
    }
    function show(text) {
      preview.replaceChildren();
      try {
        const parsed = Zen.validateWorkspace(extractJson(text));
        const before = JSON.stringify(Zen.state.ws.docs);
        const rows = summarizeDiff(Zen.state.ws.docs, parsed.docs);
        status.textContent = parsed.summary || '更改预览';
        const apply = pace => {
          if (before !== JSON.stringify(Zen.state.ws.docs)) { Zen.toast('文档已修改，请重新预览'); return; }
          Zen.saveVersion('本地 AI 修改前');
          panel.remove();
          Zen.applyDocsLive(parsed.docs, { by: '本地 AI', pace });
        };
        preview.append(el('div', { class: 'diff-box', style: { margin: '10px 0' } },
          rows.length ? rows.map(r => el('div', { class: 'diff-' + r.kind }, r.text)) : '没有变化'),
          button('查看 JSON', () => Zen.dialog({ title: '文档内容', body: el('textarea', null, JSON.stringify(parsed.docs, null, 2)) })));
        if (rows.length) preview.append(button('逐步应用', () => apply(380), true), button('立即应用', () => apply(0)));
      } catch (e) { status.textContent = e.message; }
    }
  };
  Zen.command({ id: 'ai-panel', title: '本地 AI', group: '工具', keys: 'mod+j', run: Zen.openAiPanel });
})();
