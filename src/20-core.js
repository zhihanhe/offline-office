'use strict';
/* ZenOffice core: state, utils, persistence, router, shell chrome. */
const Zen = window.Zen = {
  state: {
    ws: null,            // workspace object (parsed from the JSON block)
    view: { name: 'home' },
    fileHandle: null,    // File System Access handle after first save
    dirty: false,
    saveStatus: '',      // text shown in topbar
  },
  editors: {},           // type -> mount(contentEl, doc)
  exporters: {},         // 'pptx'|'docx'|'xlsx'|'pdf' -> async (doc) => {name, blob}
};

/* ---------- small utils ---------- */
Zen.uid = p => (p || 'id') + '-' + Math.random().toString(36).slice(2, 9);
Zen.esc = s => String(s ?? '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
Zen.clamp = (v, a, b) => Math.max(a, Math.min(b, v));

Zen.el = function (tag, attrs, ...children) {
  const n = document.createElement(tag);
  if (attrs) for (const [k, v] of Object.entries(attrs)) {
    if (v == null || v === false) continue;
    if (k === 'class') n.className = v;
    else if (k === 'style' && typeof v === 'object') Object.assign(n.style, v);
    else if (k.startsWith('on') && typeof v === 'function') n.addEventListener(k.slice(2), v);
    else if (k === 'dataset') Object.assign(n.dataset, v);
    else if (v === true) n.setAttribute(k, '');
    else n.setAttribute(k, v);
  }
  for (const c of children.flat(20)) {
    if (c == null || c === false) continue;
    n.append(c.nodeType ? c : document.createTextNode(c));
  }
  return n;
};

Zen.svg = d => {
  const s = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  s.setAttribute('viewBox', '0 0 24 24');
  s.setAttribute('fill', 'none');
  s.setAttribute('stroke', 'currentColor');
  s.setAttribute('stroke-width', '2');
  s.setAttribute('stroke-linecap', 'round');
  s.setAttribute('stroke-linejoin', 'round');
  s.innerHTML = d;
  return s;
};
Zen.icons = {
  slides: () => Zen.svg('<rect x="2" y="4" width="20" height="14" rx="2"/><path d="M12 18v3M8 21h8"/>'),
  doc: () => Zen.svg('<path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><path d="M14 2v6h6M8 13h8M8 17h5"/>'),
  sheet: () => Zen.svg('<rect x="3" y="3" width="18" height="18" rx="2"/><path d="M3 9h18M3 15h18M9 3v18M15 3v18"/>'),
  pdf: () => Zen.svg('<path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><path d="M14 2v6h6M9 15h1.5a1.5 1.5 0 0 0 0-3H9v6"/>'),
  save: () => Zen.svg('<path d="M19 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h11l5 5v11a2 2 0 0 1-2 2z"/><path d="M17 21v-8H7v8M7 3v5h8"/>'),
  down: () => Zen.svg('<path d="M6 9l6 6 6-6"/>'),
  export: () => Zen.svg('<path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><path d="M7 10l5 5 5-5M12 15V3"/>'),
  spark: () => Zen.svg('<path d="M12 3l1.9 5.1L19 10l-5.1 1.9L12 17l-1.9-5.1L5 10l5.1-1.9zM19 17l.9 2.1L22 20l-2.1.9L19 23l-.9-2.1L16 20l2.1-.9z"/>'),
  plus: () => Zen.svg('<path d="M12 5v14M5 12h14"/>'),
  trash: () => Zen.svg('<path d="M3 6h18M8 6V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2m3 0v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6"/>'),
  copy: () => Zen.svg('<rect x="9" y="9" width="13" height="13" rx="2"/><path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"/>'),
  play: () => Zen.svg('<path d="M6 4l14 8-14 8z"/>'),
  more: () => Zen.svg('<circle cx="12" cy="5" r="1.6" fill="currentColor" stroke="none"/><circle cx="12" cy="12" r="1.6" fill="currentColor" stroke="none"/><circle cx="12" cy="19" r="1.6" fill="currentColor" stroke="none"/>'),
  back: () => Zen.svg('<path d="M19 12H5M12 19l-7-7 7-7"/>'),
};

Zen.download = function (name, blob) {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = name;
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 4000);
};

Zen.pickFiles = function ({ accept, multiple = false, folder = false } = {}) {
  return new Promise(resolve => {
    const input = Zen.el('input', { type: 'file', accept, multiple, webkitdirectory: folder, hidden: true });
    const done = () => { resolve(Array.from(input.files)); input.remove(); };
    input.onchange = input.oncancel = done;
    document.body.append(input);
    input.click();
  });
};
Zen.pickFile = async accept => (await Zen.pickFiles({ accept }))[0] || null;

Zen.readAsDataURL = file => new Promise((res, rej) => {
  const r = new FileReader();
  r.onload = () => res(r.result);
  r.onerror = () => rej(r.error);
  r.readAsDataURL(file);
});

Zen.bytesToB64 = function (bytes) {
  let s = '';
  const CH = 0x8000;
  for (let i = 0; i < bytes.length; i += CH) s += String.fromCharCode.apply(null, bytes.subarray(i, i + CH));
  return btoa(s);
};
Zen.b64ToBytes = function (b64) {
  const s = atob(b64.replace(/\s+/g, ''));
  const out = new Uint8Array(s.length);
  for (let i = 0; i < s.length; i++) out[i] = s.charCodeAt(i);
  return out;
};

/* ---------- workspace load / validate ---------- */
Zen.defaultWs = () => ({ zenoffice: 1, id: Zen.uid('ws'), title: '我的工作区', docs: [] });

// Keep the original root draft key while separating other hosted workspaces.
Zen.workspacePath = (() => {
  if (!/^https?:$/.test(globalThis.location?.protocol)) return '';
  const url = new URL(location.href);
  url.searchParams.delete('extensions');
  return url.pathname === '/' && !url.search ? '' : url.pathname + url.search;
})();
Zen.draftKey = ws => 'zenoffice-auto-' + ws.id + (Zen.workspacePath ? ':' + Zen.workspacePath : '');
Zen.loadWorkspace = function () {
  const node = document.getElementById('zenoffice-data');
  let ws = null, err = null;
  try {
    ws = JSON.parse(node.textContent);
    if (!ws || typeof ws !== 'object' || !Array.isArray(ws.docs)) throw new Error('missing "docs" array');
  } catch (e) { err = e; ws = null; }
  if (!ws) {
    console.error('小木箱无法读取内嵌工作区', err);
    ws = Zen.defaultWs();
    ws.__loadError = String(err && err.message || err);
  }
  if (!ws.id) ws.id = Zen.uid('ws');
  for (const d of ws.docs) { if (!d.id) d.id = Zen.uid('d'); }
  // localStorage autosave newer than the file? offer restore.
  try {
    const raw = localStorage.getItem(Zen.draftKey(ws));
    if (raw) {
      const auto = JSON.parse(raw);
      if (auto && auto.ws && JSON.stringify(auto.ws) !== JSON.stringify(ws)) ws.__autosave = auto;
    }
  } catch (e) { /* private mode etc. */ }
  Zen.state.ws = ws;
};

/* ---------- persistence ---------- */
Zen.serialize = function () {
  const ws = JSON.parse(JSON.stringify(Zen.state.ws));
  delete ws.__autosave; delete ws.__loadError;
  return JSON.stringify(ws, null, 2).replace(/</g, '\\u003c');
};

Zen.buildFileString = function () {
  const src = window.__ZEN_SRC__;
  const openTag = '<scr' + 'ipt type="application/json" id="zenoffice-data">'; // split so this literal appears once in the built file
  const a = src.indexOf(openTag);
  const b = src.indexOf('<\/script>', a);
  if (a < 0 || b < 0) throw new Error('data block not found in source snapshot');
  return src.slice(0, a + openTag.length) + '\n' + Zen.serialize() + '\n' + src.slice(b);
};

Zen.saveFile = async function () {
  // A keyboard save must also commit the active slide textbox or document title.
  if (document.activeElement?.isContentEditable || document.activeElement?.closest('.formula-bar,.grid')) document.activeElement.blur();
  Zen.history.flushPending();
  let html;
  try { html = Zen.buildFileString(); }
  catch (e) { Zen.toast('保存失败 · ' + e.message); return; }
  const setSaved = () => {
    if (Zen.buildFileString() !== html) { Zen.setStatus("保存期间有新修改，请再次保存"); return; }
    Zen.state.dirty = false;
    if (Zen.mobile?.active) Zen.toast('已生成工作区文件，请在本机确认保存');
    Zen.setStatus('已保存 ' + new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }));
  };
  if (window.showSaveFilePicker) {
    try {
      if (!Zen.state.fileHandle) {
        Zen.state.fileHandle = await window.showSaveFilePicker({
          suggestedName: '小木箱.html',
          types: [{ description: '小木箱工作区（HTML）', accept: { 'text/html': ['.html'] } }],
        });
      }
      const w = await Zen.state.fileHandle.createWritable();
      await w.write(html);
      await w.close();
      setSaved();
      return;
    } catch (e) {
      if (e && e.name === 'AbortError') return; // user cancelled the picker
      Zen.state.fileHandle = null;              // stale handle → fall through to download
      console.warn('FS Access save failed, falling back to download', e);
    }
  }
  Zen.download('小木箱.html', new Blob([html], { type: 'text/html' }));
  setSaved();
};

let autosaveTimer = null;
Zen.autosaveNow = function () {
  try {
    const ws = JSON.parse(JSON.stringify(Zen.state.ws));
    delete ws.__autosave; delete ws.__loadError;
    localStorage.setItem(Zen.draftKey(ws), JSON.stringify({ t: Date.now(), ws }));
    Zen.setStatus('已备份到浏览器 · ' + (/Mac/.test(navigator.platform) ? '⌘S' : 'Ctrl+S') + ' 保存文件');
  } catch (e) { Zen.setStatus("浏览器备份失败，请保存 HTML"); }
};
Zen.markDirty = function () {
  Zen.state.dirty = true;
  Zen.setStatus('已编辑');
  clearTimeout(autosaveTimer);
  autosaveTimer = setTimeout(() => {
    autosaveTimer = null;
    if (Zen.history) Zen.history.commit();
    Zen.autosaveNow();
    Zen.library?.refresh();
    if (Zen.sync && Zen.sync.active) Zen.sync.push();
  }, 500);
};
/* Force the pending debounce to run now (before undo/redo or save). */
Zen.history = Zen.history || {};
Zen.history.flushPending = function () {
  if (autosaveTimer) {
    clearTimeout(autosaveTimer);
    autosaveTimer = null;
    if (Zen.history.commit) Zen.history.commit();
    Zen.autosaveNow();
    Zen.library?.refresh();
    if (Zen.sync && Zen.sync.active) Zen.sync.push();
  }
};

Zen.setStatus = function (txt) {
  Zen.state.saveStatus = txt;
  document.getElementById('app')?.classList.toggle('has-changes', Zen.state.dirty);
  if (Zen.mobile?.active && /失败|再次保存/.test(txt)) Zen.toast(txt);
  const n = document.querySelector('.topbar .status');
  if (n) { n.textContent = txt; n.title = txt; }
};

/* ---------- document factory ---------- */
Zen.docTypeLabel = { slides: '演示', doc: '文档', sheet: '表格', pdf: 'PDF' };
Zen.newDoc = function (type) {
  const id = Zen.uid('d');
  if (type === 'slides') return {
    id, type, name: '未命名演示',
    slides: [{ id: Zen.uid('s'), background: '#ffffff', elements: [
      { id: Zen.uid('e'), kind: 'text', x: 80, y: 260, w: 1120, h: 110, text: '双击添加标题', fontSize: 60, bold: true, color: '#111827', align: 'center' },
      { id: Zen.uid('e'), kind: 'text', x: 240, y: 400, w: 800, h: 60, text: '双击添加副标题', fontSize: 26, color: '#6b7280', align: 'center' },
    ] }],
  };
  if (type === 'doc') return { id, type, name: '未命名文档', blocks: [{ id: Zen.uid('b'), kind: 'p', text: '' }] };
  if (type === 'sheet') return { id, type, name: '未命名表格', sheets: [{ id: Zen.uid('t'), name: 'Sheet1', rows: 100, cols: 26, colWidths: {}, cells: {} }] };
  throw new Error('unknown type ' + type);
};

/* ---------- router / shell ---------- */
Zen.open = function (docId, edit = false) { Zen.mobile?.open(docId, edit); Zen.library.reveal(docId); Zen.state.view = { name: 'doc', id: docId }; Zen.render(); };
Zen.goHome = function () { Zen.library.reset(); Zen.state.view = { name: 'home' }; Zen.render(); };
Zen.currentDoc = function () {
  return Zen.state.view.name === 'doc' ? Zen.state.ws.docs.find(d => d.id === Zen.state.view.id) : null;
};

Zen.closeMenus = function () { Zen.mobile?.closeSheet(); document.querySelectorAll('.menu').forEach(m => m.remove()); };
document.addEventListener('pointerdown', e => { if (!e.target.closest('.menu,.mobile-sheet') && !e.target.closest('[data-menu-btn]')) Zen.closeMenus(); });

/* items: [{label, hint, icon, danger, onclick}] or 'sep' */
Zen.showMenu = function (anchorBtn, items, opts) {
  const existing = anchorBtn.parentElement.querySelector('.menu');
  Zen.closeMenus();
  if (existing) return;
  if (Zen.mobile?.active) return Zen.mobile.sheet(anchorBtn, items, opts?.title);
  const menu = Zen.el('div', { class: 'menu' + ((opts && opts.left) ? ' left' : '') });
  for (const it of items) {
    if (it === 'sep') { menu.append(Zen.el('div', { class: 'sep' })); continue; }
    const b = Zen.el('button', { onclick: () => { Zen.closeMenus(); it.onclick(); } },
      it.icon ? Zen.icons[it.icon]() : null, it.label,
      it.hint ? Zen.el('span', { class: 'hint' }, it.hint) : null);
    if (it.danger) b.style.color = 'var(--danger)';
    menu.append(b);
  }
  if (getComputedStyle(anchorBtn.parentElement).position === 'static')
    anchorBtn.parentElement.style.position = 'relative';
  anchorBtn.parentElement.append(menu);
};

Zen.toast = function (msg, ms) {
  let t = document.querySelector('.toast');
  if (!t) { t = Zen.el('div', { class: 'toast' }); document.body.append(t); }
  t.textContent = msg;
  requestAnimationFrame(() => t.classList.add('show'));
  clearTimeout(t.__timer);
  t.__timer = setTimeout(() => t.classList.remove('show'), ms || 2600);
};

/* Zen.dialog({title, body: Node, actions: [{label, primary, onclick(close)}]}) */
Zen.dialog = function (cfg) {
  const overlay = Zen.el('div', { class: 'overlay' });
  const close = () => overlay.remove();
  const dlg = Zen.el('div', { class: 'dialog' },
    Zen.el('header', null, cfg.title),
    Zen.el('div', { class: 'body' }, cfg.body),
    Zen.el('footer', null, (cfg.actions || [{ label: '关闭' }]).map(a =>
      Zen.el('button', { class: 'btn' + (a.primary ? ' primary' : ''), onclick: () => a.onclick ? a.onclick(close) : close() }, a.label))));
  overlay.append(dlg);
  overlay.addEventListener('pointerdown', e => { if (e.target === overlay) close(); });
  document.body.append(overlay);
  return close;
};

Zen.confirmDlg = function (title, msg, onYes) {
  Zen.dialog({
    title, body: Zen.el('p', null, msg),
    actions: [
      { label: '取消' },
      { label: title, primary: true, onclick: close => { close(); onYes(); } },
    ],
  });
};

/* ---------- AI round-trip ---------- */
Zen.copyJson = async function () {
  const json = JSON.stringify((() => { const w = JSON.parse(JSON.stringify(Zen.state.ws)); delete w.__autosave; delete w.__loadError; return w; })(), null, 2);
  try { await navigator.clipboard.writeText(json); Zen.toast('工作区 JSON 已复制'); }
  catch (e) {
    const ta = Zen.el('textarea', null, json);
    Zen.dialog({ title: 'Workspace JSON', body: ta, actions: [{ label: '关闭' }] });
    ta.select();
  }
};

Zen.pasteJson = function () {
  const ta = Zen.el('textarea', { placeholder: '粘贴来自可信来源的工作区 JSON…' });
  Zen.dialog({
    title: '粘贴工作区 JSON', body: ta,
    actions: [{ label: '取消' }, { label: '下一步', primary: true, onclick: close => {
      try {
        const workspace = Zen.validateWorkspace(JSON.parse(ta.value));
        close();
        Zen.acceptImport({ workspace });
      } catch (e) { Zen.toast(e.message, 4000); }
    } }],
  });
  ta.focus();
};

/* ---------- export plumbing ---------- */
Zen.exportTargets = { slides: ['pptx', 'pdf'], doc: ['docx', 'pdf'], sheet: ['xlsx', 'pdf'], pdf: ['pdf-file'] };
Zen.exportLabel = { pptx: 'PowerPoint (.pptx)', docx: 'Word (.docx)', xlsx: 'Excel (.xlsx)', pdf: 'PDF (.pdf)', 'pdf-file': 'PDF file (.pdf)' };

Zen.exportFile = async function (doc, target) {
  if (target === 'pdf-file') {
    const bytes = doc.annotations?.length ? await Zen.annotatedPdf(doc) : Zen.b64ToBytes(doc.data);
    return { name: doc.name + '.pdf', blob: new Blob([bytes], { type: 'application/pdf' }) };
  }
  if (!Zen.exporters[target]) throw new Error('不支持的格式 ' + target);
  const result = await Zen.exporters[target](doc);
  const mime = {
    docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    pptx: 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
  }[target];
  if (mime) result.blob = result.blob.slice(0, result.blob.size, mime);
  return result;
};

Zen.exportDoc = async function (doc, target) {
  try {
    Zen.setStatus('正在导出…');
    const { name, blob } = await Zen.exportFile(doc, target);
    Zen.download(name, blob);
    Zen.toast('已导出 ' + Zen.exportLabel[target]);
  } catch (e) {
    Zen.toast('导出失败 · ' + e.message, 5000);
  } finally { Zen.setStatus(''); }
};

/* ---------- render root ---------- */
Zen.render = function () {
  Zen.closeMenus();
  const app = document.getElementById('app');
  if (Zen.editorCleanup) { Zen.editorCleanup(); Zen.editorCleanup = null; }
  const previous = Zen.library.scroll();
  app.textContent = '';
  const editor = Zen.renderLibrary(app, previous);
  app.classList.toggle('has-changes', Zen.state.dirty);
  if (Zen.mobile?.active && !app.classList.contains('reading')) return;
  Zen.renderTopbar(editor);
  const content = Zen.el('div', { class: 'main' }, Zen.el('div', { class: 'content' }));
  editor.append(content);
  const contentEl = content.firstChild;
  const doc = Zen.currentDoc();
  if (Zen.state.view.name === 'doc' && doc && Zen.editors[doc.type]) Zen.editors[doc.type](contentEl, doc);
  else Zen.emptyLibrary(contentEl);
  if (doc && Zen.mobile?.active) Zen.mobile.mount(editor, doc);
};

window.addEventListener('beforeunload', e => {
  if (Zen.state.dirty) { e.preventDefault(); e.returnValue = ''; }
});
