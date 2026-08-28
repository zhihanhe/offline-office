/* Docs depth: comments, table of contents, nested lists, code highlighting,
   word count, callouts, page breaks, outline navigation. */
(function () {
  /* ---------- tiny syntax highlighter (no dependencies) ---------- */
  const KEYWORDS = {
    js: 'const let var function return if else for while class new await async import export from typeof instanceof try catch throw switch case break continue default extends super this null undefined true false delete in of do yield static get set',
    json: 'true false null',
    html: 'DOCTYPE html head body div span script style link meta title a p ul li table tr td th form input button',
    css: 'color background margin padding border display flex grid position font width height top left right bottom',
    python: 'def class return if elif else for while import from as try except finally with lambda None True False and or not in is pass raise yield global async await',
    shell: 'echo cd ls cat grep sed awk if then fi for do done while export set local function return sudo curl git npm node',
    sql: 'select from where join left right inner outer group by order having insert update delete create table alter drop values into set as on and or not null limit',
  };
  KEYWORDS.ts = KEYWORDS.js; KEYWORDS.jsx = KEYWORDS.js; KEYWORDS.tsx = KEYWORDS.js;
  KEYWORDS.bash = KEYWORDS.shell; KEYWORDS.sh = KEYWORDS.shell; KEYWORDS.py = KEYWORDS.python;

  const COLORS = { key: '#7c3aed', str: '#059669', num: '#d97706', com: '#94a3b8', tag: '#2563eb' };

  Zen.highlight = function (code, lang) {
    const kw = KEYWORDS[(lang || '').toLowerCase()];
    const esc = Zen.esc;
    if (!kw) return esc(code);
    const kws = new Set(kw.split(' '));
    let out = '', i = 0;
    const isWord = c => /[A-Za-z0-9_$]/.test(c);
    while (i < code.length) {
      const c = code[i];
      const two = code.slice(i, i + 2);
      if (two === '//' || (c === '#' && /shell|python|bash|sh|py/.test(lang || ''))) {
        let j = code.indexOf('\n', i);
        if (j < 0) j = code.length;
        out += '<span style="color:' + COLORS.com + '">' + esc(code.slice(i, j)) + '</span>';
        i = j;
      } else if (two === '/*') {
        let j = code.indexOf('*/', i);
        j = j < 0 ? code.length : j + 2;
        out += '<span style="color:' + COLORS.com + '">' + esc(code.slice(i, j)) + '</span>';
        i = j;
      } else if (c === '"' || c === "'" || c === '`') {
        let j = i + 1;
        while (j < code.length && code[j] !== c) { if (code[j] === '\\') j++; j++; }
        out += '<span style="color:' + COLORS.str + '">' + esc(code.slice(i, j + 1)) + '</span>';
        i = j + 1;
      } else if (/[0-9]/.test(c) && !isWord(code[i - 1] || '')) {
        let j = i;
        while (j < code.length && /[0-9a-fA-Fx.]/.test(code[j])) j++;
        out += '<span style="color:' + COLORS.num + '">' + esc(code.slice(i, j)) + '</span>';
        i = j;
      } else if (isWord(c)) {
        let j = i;
        while (j < code.length && isWord(code[j])) j++;
        const word = code.slice(i, j);
        out += kws.has(word) ? '<span style="color:' + COLORS.key + ';font-weight:600">' + esc(word) + '</span>' : esc(word);
        i = j;
      } else { out += esc(c); i++; }
    }
    return out;
  };

  /* ---------- word count ---------- */
  Zen.docStats = function (doc) {
    let words = 0, chars = 0, blocks = 0;
    for (const b of doc.blocks || []) {
      blocks++;
      const txt = b.kind === 'table' ? (b.rows || []).flat().join(' ') : (b.text || '');
      chars += txt.length;
      words += (txt.match(/[\p{L}\p{N}'’-]+/gu) || []).length;
    }
    return { words, chars, blocks, minutes: Math.max(1, Math.round(words / 220)) };
  };

  /* ---------- table of contents ---------- */
  Zen.buildToc = function (doc) {
    return (doc.blocks || [])
      .map((b, i) => ({ b, i }))
      .filter(x => ['h1', 'h2', 'h3'].includes(x.b.kind) && (x.b.text || '').trim())
      .map(x => ({ id: x.b.id, level: +x.b.kind[1], text: x.b.text, index: x.i }));
  };

  /* ---------- comments ---------- */
  Zen.addComment = function (doc, blockId, text) {
    doc.comments = doc.comments || [];
    doc.comments.push({
      id: Zen.uid('cm'), blockId, text,
      author: (Zen.sync && Zen.sync.myName) || 'Me',
      t: Date.now(), resolved: false, replies: [],
    });
    Zen.markDirty();
  };

  /* ---------- commands ---------- */
  const isDoc = () => { const d = Zen.currentDoc(); return !!d && d.type === 'doc'; };
  Zen.command({ id: 'doc-toc', title: 'Insert table of contents', group: 'Doc', when: isDoc,
    run: () => Zen.docsApi && Zen.docsApi.insertToc() });
  Zen.command({ id: 'doc-outline', title: 'Toggle outline sidebar', group: 'Doc', when: isDoc,
    run: () => Zen.docsApi && Zen.docsApi.toggleOutline() });
  Zen.command({ id: 'doc-comment', title: 'Comment on this block', group: 'Doc', keys: 'mod+shift+m', when: isDoc,
    run: () => Zen.docsApi && Zen.docsApi.commentOnActive() });
  Zen.command({ id: 'doc-comments', title: 'Show comments', group: 'Doc', when: isDoc,
    run: () => Zen.docsApi && Zen.docsApi.toggleComments() });
  Zen.command({ id: 'doc-stats', title: 'Word count', group: 'Doc', when: isDoc, run: () => {
    const s = Zen.docStats(Zen.currentDoc());
    Zen.dialog({ title: 'Word count', body: Zen.el('div', { style: { lineHeight: '1.9' } },
      Zen.el('div', null, Zen.el('b', null, s.words), ' words'),
      Zen.el('div', null, Zen.el('b', null, s.chars), ' characters'),
      Zen.el('div', null, Zen.el('b', null, s.blocks), ' blocks'),
      Zen.el('div', { style: { color: 'var(--ink-2)' } }, '≈ ' + s.minutes + ' min read')) });
  } });
  Zen.command({ id: 'doc-pagebreak', title: 'Insert page break', group: 'Doc', when: isDoc,
    run: () => Zen.docsApi && Zen.docsApi.insertBlock({ kind: 'pagebreak' }) });
  Zen.command({ id: 'doc-callout', title: 'Insert callout', group: 'Doc', when: isDoc,
    run: () => Zen.docsApi && Zen.docsApi.insertBlock({ kind: 'callout', text: 'Something worth noticing', icon: '💡' }) });
})();
