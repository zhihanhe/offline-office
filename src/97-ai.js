/* In-file AI panel: bring-your-own-key or a local model. The key lives in this
   browser's localStorage only — never in the file, never anywhere but the
   endpoint you choose. Every change is previewed as a diff and applied as one
   undo step. */
(function () {
  const LS_KEY = 'zenoffice-ai-config';
  const DEFAULTS = {
    provider: 'anthropic',
    model: 'claude-sonnet-5',
    endpoint: '',
    key: '',
  };
  const PROVIDERS = {
    anthropic: { label: 'Claude (Anthropic API)', url: 'https://api.anthropic.com/v1/messages', models: ['claude-sonnet-5', 'claude-opus-5', 'claude-haiku-4-5-20251001'], needsKey: true },
    openai: { label: 'OpenAI API', url: 'https://api.openai.com/v1/chat/completions', models: ['gpt-5.2', 'gpt-5-mini'], needsKey: true },
    ollama: { label: 'Ollama (local)', url: 'http://localhost:11434/v1/chat/completions', models: ['llama3.2', 'qwen2.5-coder', 'mistral'], needsKey: false },
    lmstudio: { label: 'LM Studio (local)', url: 'http://localhost:1234/v1/chat/completions', models: ['local-model'], needsKey: false },
  };

  function cfg() {
    try { return Object.assign({}, DEFAULTS, JSON.parse(localStorage.getItem(LS_KEY) || '{}')); }
    catch (e) { return Object.assign({}, DEFAULTS); }
  }
  function saveCfg(c) {
    try { localStorage.setItem(LS_KEY, JSON.stringify(c)); } catch (e) { Zen.toast('Could not store settings in this browser'); }
  }

  const SYSTEM = [
    'You edit ZenOffice workspaces. A workspace is JSON:',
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

  async function callModel(c, messages, onToken) {
    const p = PROVIDERS[c.provider];
    const url = c.endpoint || p.url;
    if (p.needsKey && !c.key) throw new Error('Add an API key in AI settings first');
    let res;
    const body = c.provider === 'anthropic'
      ? { model: c.model, max_tokens: 8000, system: SYSTEM, messages: messages.map(m => ({ role: m.role, content: m.content })) }
      : { model: c.model, messages: [{ role: 'system', content: SYSTEM }].concat(messages), max_tokens: 8000 };
    const headers = { 'content-type': 'application/json' };
    if (c.provider === 'anthropic') {
      headers['x-api-key'] = c.key;
      headers['anthropic-version'] = '2023-06-01';
      headers['anthropic-dangerous-direct-browser-access'] = 'true';
    } else if (c.key) headers.authorization = 'Bearer ' + c.key;
    try {
      res = await fetch(url, { method: 'POST', headers, body: JSON.stringify(body) });
    } catch (e) {
      throw new Error('Could not reach ' + url + '. For local models make sure the server allows this page (CORS).');
    }
    if (!res.ok) {
      const t = await res.text().catch(() => '');
      throw new Error('The model returned ' + res.status + ': ' + t.slice(0, 300));
    }
    const data = await res.json();
    if (c.provider === 'anthropic') return (data.content || []).filter(x => x.type === 'text').map(x => x.text).join('');
    return ((data.choices || [])[0] || {}).message ? data.choices[0].message.content : '';
  }

  function extractJson(text) {
    let t = String(text || '').trim();
    const fence = /```(?:json)?\s*([\s\S]*?)```/.exec(t);
    if (fence) t = fence[1].trim();
    const a = t.indexOf('{');
    const b = t.lastIndexOf('}');
    if (a < 0 || b < 0) throw new Error('the model did not return JSON');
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

  Zen.openAiPanel = function () {
    const existing = document.querySelector('.side-panel[data-ai]');
    if (existing) { existing.remove(); return; }
    const panel = Zen.el('div', { class: 'side-panel', 'data-ai': '1' });
    const body = Zen.el('div', { class: 'body' });
    const input = Zen.el('textarea', { placeholder: 'Ask for a deck, a doc, a budget… e.g. “make a 10-slide Series A pitch, dark theme, with a traction chart”' });
    const sendBtn = Zen.el('button', { class: 'btn primary', onclick: () => send() }, 'Send');
    const foot = Zen.el('div', { class: 'foot' }, input,
      Zen.el('div', { style: { display: 'flex', gap: '6px', marginTop: '8px', alignItems: 'center' } },
        Zen.el('span', { class: 'chip' }, cfg().provider + ' · ' + cfg().model),
        Zen.el('span', { style: { flex: 1 } }),
        Zen.el('button', { class: 'btn subtle', onclick: settings }, 'Settings'), sendBtn));
    panel.append(Zen.el('header', null, Zen.icons.spark(), 'AI',
      Zen.el('span', { style: { flex: 1 } }),
      Zen.el('button', { class: 'btn subtle', title: 'How to vibe-slide', onclick: () => Zen.showVibeGuide() }, '?'),
      Zen.el('button', { class: 'btn subtle', onclick: () => panel.remove() }, '✕')), body, foot);
    document.querySelector('.main').append(panel);
    setTimeout(() => input.focus(), 30);

    const history = [];
    function bubble(who, text, cls) {
      const b = Zen.el('div', { class: 'chat-msg ' + (cls || '') },
        Zen.el('div', { class: 'who' }, who),
        Zen.el('div', { class: 'txt' }, text));
      body.append(b);
      body.scrollTop = body.scrollHeight;
      return b;
    }
    if (!body.children.length) {
      bubble('ZenOffice', 'Describe what you want and I will write it straight into this file. You will see exactly what changes before anything is applied.\n\nTry: “add a 12-slide pitch deck for a coffee subscription startup, midnight theme, with a revenue chart”.');
    }

    async function send() {
      const prompt = input.value.trim();
      if (!prompt) return;
      input.value = '';
      bubble('You', prompt, 'me');
      sendBtn.disabled = true;
      const thinking = bubble('AI', 'Thinking…');
      try {
        const c = cfg();
        const cur = JSON.parse(JSON.stringify(Zen.state.ws));
        delete cur.__autosave; delete cur.__loadError; delete cur.versions;
        const focus = Zen.currentDoc();
        history.push({ role: 'user', content:
          'Current workspace:\n' + JSON.stringify({ title: cur.title, docs: cur.docs }) +
          (focus ? '\n\nThe user is currently viewing the document with id "' + focus.id + '".' : '') +
          '\n\nRequest: ' + prompt });
        const raw = await callModel(c, history);
        history.push({ role: 'assistant', content: raw });
        const parsed = extractJson(raw);
        if (!Array.isArray(parsed.docs)) throw new Error('the reply had no "docs" array');
        thinking.remove();
        const rows = summarizeDiff(Zen.state.ws.docs, parsed.docs);
        const card = Zen.el('div', { class: 'chat-msg' },
          Zen.el('div', { class: 'who' }, 'AI'),
          Zen.el('div', { class: 'txt' }, parsed.summary || 'Proposed changes'),
          Zen.el('div', { class: 'diff-box', style: { marginTop: '8px' } },
            rows.length ? rows.map(r => Zen.el('div', { class: r.kind === 'add' ? 'diff-add' : r.kind === 'del' ? 'diff-del' : '' }, (r.kind === 'add' ? '+ ' : r.kind === 'del' ? '− ' : '~ ') + r.text)) : 'No changes'),
          Zen.el('div', { style: { display: 'flex', gap: '6px', marginTop: '8px' } },
            Zen.el('button', { class: 'btn primary', onclick: async () => {
              Zen.saveVersion('before AI: ' + prompt.slice(0, 40));
              for (const d of parsed.docs) if (!d.id) d.id = Zen.uid('d');
              card.remove();
              // applied the way a collaborator would: in place, step by step,
              // and interruptible - you keep your position the whole time
              const res = await Zen.applyDocsLive(parsed.docs, { by: 'Claude', pace: 380 });
              Zen.openAiPanel();
              Zen.toast(res.aborted
                ? 'Stopped after ' + res.applied + ' of ' + res.total + ' changes'
                : 'Applied ' + res.applied + ' change' + (res.applied === 1 ? '' : 's') + ' - ' + Zen.keyLabel('mod+z') + ' to undo');
            } }, 'Apply live'),
            Zen.el('button', { class: 'btn', onclick: async () => {
              Zen.saveVersion('before AI: ' + prompt.slice(0, 40));
              for (const d of parsed.docs) if (!d.id) d.id = Zen.uid('d');
              card.remove();
              await Zen.applyDocsLive(parsed.docs, { by: 'Claude', pace: 0 });
              Zen.openAiPanel();
            } }, 'Apply instantly'),
            Zen.el('button', { class: 'btn', onclick: () => {
              const ta = Zen.el('textarea', { style: { minHeight: '300px' } });
              ta.value = JSON.stringify(parsed.docs, null, 2);
              Zen.dialog({ title: 'Proposed JSON', body: ta });
            } }, 'View JSON'),
            Zen.el('button', { class: 'btn subtle', onclick: () => card.remove() }, 'Discard')));
        body.append(card);
        body.scrollTop = body.scrollHeight;
      } catch (e) {
        thinking.remove();
        bubble('AI', 'That did not work: ' + e.message);
      } finally { sendBtn.disabled = false; }
    }
    input.addEventListener('keydown', e => {
      if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) { send(); e.preventDefault(); }
      e.stopPropagation();
    });

    function settings() {
      const c = cfg();
      const provSel = Zen.el('select', { class: 'tb-sel', style: { width: '100%' } },
        Object.entries(PROVIDERS).map(([k, p]) => Zen.el('option', { value: k, selected: c.provider === k }, p.label)));
      const modelInp = Zen.el('input', { value: c.model, style: inpStyle });
      const keyInp = Zen.el('input', { type: 'password', value: c.key, placeholder: 'sk-…', style: inpStyle });
      const epInp = Zen.el('input', { value: c.endpoint, placeholder: PROVIDERS[c.provider].url, style: inpStyle });
      provSel.addEventListener('change', () => {
        modelInp.value = PROVIDERS[provSel.value].models[0];
        epInp.placeholder = PROVIDERS[provSel.value].url;
      });
      Zen.dialog({
        title: 'AI settings',
        body: Zen.el('div', { style: { display: 'grid', gap: '12px' } },
          fld('Provider', provSel),
          fld('Model', modelInp),
          fld('API key (stored in this browser only, never in the file)', keyInp),
          fld('Custom endpoint (optional)', epInp),
          Zen.el('p', { style: { fontSize: '12px', color: 'var(--ink-2)', lineHeight: '1.5' } },
            'Local models keep everything on your machine. Ollama: run ',
            Zen.el('code', null, 'OLLAMA_ORIGINS="*" ollama serve'),
            ' so this page may talk to it.')),
        actions: [{ label: 'Cancel' }, { label: 'Save', primary: true, onclick: close => {
          saveCfg({ provider: provSel.value, model: modelInp.value.trim(), key: keyInp.value.trim(), endpoint: epInp.value.trim() });
          close();
          panel.remove();
          Zen.openAiPanel();
        } }],
      });
    }
    const inpStyle = { padding: '8px 10px', border: '1px solid var(--line)', borderRadius: '8px', width: '100%', background: 'var(--bg)' };
    function fld(label, node) {
      return Zen.el('label', { style: { display: 'grid', gap: '5px', fontSize: '12.5px', color: 'var(--ink-2)' } }, label, node);
    }
  };

  Zen.command({ id: 'ai-panel', title: 'Ask AI', group: 'AI', keys: 'mod+j', run: () => Zen.openAiPanel() });
})();
