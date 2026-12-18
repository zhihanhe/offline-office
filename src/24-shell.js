/* Local files and S3 use the same non-mutating parser and import UI. */
(function () {
  const el = Zen.el;
  Zen.createDoc = function (type) {
    const doc = Zen.newDoc(type);
    Zen.state.ws.docs.push(doc);
    Zen.markDirty();
    Zen.open(doc.id, true);
    return doc;
  };

  const EXT_ACCEPT = '.enex,.note,.excalidraw,.zip,.pptx,.docx,.xlsx,.pdf,.csv,.tsv,.md,.markdown,.txt,.json,.html,.htm,image/*';
  const record = v => v && typeof v === 'object' && !Array.isArray(v);
  const blockValid = b => record(b) &&
    (b.runs == null || (Array.isArray(b.runs) && b.runs.every(record))) &&
    (b.kind !== 'table' || (Array.isArray(b.rows) && b.rows.every(Array.isArray)));
  Zen.validateWorkspace = function (ws) {
    if (!record(ws) || !Array.isArray(ws.docs)) throw new Error('工作区缺少 docs 数组。');
    if (ws.title != null && typeof ws.title !== 'string') throw new Error('工作区标题无效。');
    if (ws.versions != null && (!Array.isArray(ws.versions) ||
        !ws.versions.every(v => record(v) && typeof v.json === 'string' && typeof v.label === 'string')))
      throw new Error('版本信息无效。');
    delete ws.__autosave;
    delete ws.__loadError;
    const ids = new Set();
    for (const d of ws.docs) {
      if (!record(d) || !(
        (d.type === 'doc' && Array.isArray(d.blocks) && d.blocks.every(blockValid)) ||
        (d.type === 'slides' && Array.isArray(d.slides) && d.slides.length &&
          d.slides.every(s => record(s) && Array.isArray(s.elements) && s.elements.every(record))) ||
        (d.type === 'sheet' && Array.isArray(d.sheets) && d.sheets.length &&
          d.sheets.every(t => record(t) && record(t.cells))) ||
        (d.type === 'pdf' && typeof d.data === 'string' && d.data.length &&
          (!d.annotations || (Array.isArray(d.annotations) && d.annotations.every(record))))
      )) throw new Error('文档类型或内容无效，未导入。');
      if (d.note != null && (!(d.type === 'doc' || (d.type === 'sheet' && d.note.provider === 'notion')) || !Zen.notes.valid(d.note))) throw new Error('笔记元数据或附件无效。');
      if (!d.id) d.id = Zen.uid('d');
      if (typeof d.id !== 'string' || ids.has(d.id)) throw new Error('文档 ID 无效或重复。');
      ids.add(d.id);
      if (typeof d.name !== 'string' || !d.name) d.name = '未命名' + Zen.docTypeLabel[d.type];
    }
    return ws;
  };

  Zen.parseFile = async function (file, sourcePath = file.name) {
    if (Zen.notes.native(file.name)) return { noteFile: file };
    const ext = file.name.split('.').pop().toLowerCase();
    const bytes = new Uint8Array(await file.arrayBuffer());
    const name = file.name.replace(/\.[^.]+$/, '');
    let doc, report;
    if (ext === 'pdf') {
      if (!new TextDecoder().decode(bytes.subarray(0, 1024)).includes('%PDF-')) throw new Error('文件缺少 PDF 标识。');
      doc = { type: 'pdf', name, data: Zen.bytesToB64(bytes) };
    } else if (/^(png|jpg|jpeg|gif|webp|bmp|svg)$/.test(ext) || (file.type || '').startsWith('image/')) {
      const mime = ext === 'svg' ? 'svg+xml' : ext === 'jpg' ? 'jpeg' : ext;
      const src = await Zen.readAsDataURL(file.type ? file : new Blob([bytes], { type: 'image/' + mime }));
      const im = new Image();
      im.src = src;
      await im.decode();
      const scale = Math.min(1100 / im.width, 600 / im.height, 1);
      const w = Math.round(im.width * scale), h = Math.round(im.height * scale);
      doc = { type: 'slides', name, slides: [{ id: Zen.uid('s'), background: '#ffffff',
        elements: [{ id: Zen.uid('e'), kind: 'image', x: Math.round((1280 - w) / 2), y: Math.round((720 - h) / 2), w, h, src }] }] };
    } else if (Object.hasOwn(Zen.importers, ext)) {
      const res = await Zen.importers[ext](bytes, file.name);
      if (res.workspace) return { workspace: Zen.validateWorkspace(res.workspace) };
      ({ doc, report } = res);
    } else throw new Error('暂不支持 .' + ext + ' 文件。');
    Zen.validateWorkspace({ docs: [doc] });
    doc.id = Zen.uid('d');
    const sha256 = globalThis.crypto?.subtle
      ? Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', bytes)), b => b.toString(16).padStart(2, '0')).join('')
      : null;
    doc.importSource = { path: sourcePath, sha256 };
    return { doc, report };
  };

  Zen.replaceWorkspace = function (ws) {
    Zen.history.flushPending();
    Zen.history.commit();
    Zen.state.ws = { ...ws, id: Zen.state.ws.id, title: ws.title || '我的工作区' };
    Zen.goHome();
    Zen.markDirty();
    Zen.history.commit();
    Zen.toast('已恢复工作区，可撤销。请保存本地 HTML 文件。');
  };

  Zen.acceptImport = function ({ workspace, doc, report, noteFile }) {
    if (noteFile) return Zen.openMigration([noteFile]);
    if (workspace) {
      const count = workspace.docs.length;
      const actions = [{ label: '取消' }, { label: '替换工作区', onclick: close => {
        close();
        Zen.confirmDlg('确认替换', '当前文档和版本会被替换，操作可撤销。继续吗？', () => Zen.replaceWorkspace(workspace));
      } }];
      if (count) actions.push({ label: '追加文档', primary: true, onclick: close => {
        if (Array.isArray(workspace.youdaoFolders)) {
          const dirs = Zen.state.ws.youdaoFolders ||= [];
          const known = new Set(dirs.map(f => f.id));
          for (const f of workspace.youdaoFolders) if (f?.id && !known.has(f.id)) {
            dirs.push(f);
            known.add(f.id);
          }
        }
        for (const d of workspace.docs) {
          d.id = Zen.uid('d');
          Zen.state.ws.docs.push(d);
        }
        close();
        Zen.markDirty();
        Zen.goHome();
        Zen.toast('已追加 ' + count + ' 份文档');
      } });
      Zen.dialog({ title: '导入工作区', body: el('div', { style: { lineHeight: '1.8' } },
        el('b', null, workspace.title || '未命名工作区'),
        el('p', null, count + ' 份文档 · ' + (workspace.versions || []).length + ' 个历史版本'),
        el('p', null, '追加只导入文档。替换会一并恢复工作区标题和历史版本。')), actions });
      return;
    }
    Zen.state.ws.docs.push(doc);
    Zen.markDirty();
    Zen.open(doc.id);
    if (report?.notes?.length) {
      Zen.dialog({ title: '已导入「' + doc.name + '」', body: el('div', null,
        el('p', null, '以下内容可能与原文件有差异：'),
        el('ul', { style: { paddingLeft: '20px', lineHeight: '1.7' } }, report.notes.map(n => el('li', null, Zen.importNote(n))))) });
    } else Zen.toast('已导入 ' + doc.name);
  };

  Zen.importFile = async function (file) {
    Zen.setStatus('正在导入 ' + file.name + '…');
    try {
      const data = await Zen.parseFile(file);
      Zen.acceptImport(data);
      return data;
    } catch (e) {
      Zen.dialog({ title: '导入失败', body: el('p', null, e.message) });
    } finally { Zen.setStatus(''); }
  };
  Zen.importDialog = async function (accept = EXT_ACCEPT) {
    const files = await Zen.pickFiles({ accept, multiple: accept === EXT_ACCEPT });
    if (files.length === 1) await Zen.importFile(files[0]);
    if (files.length > 1) Zen.openMigration(files);
  };

  Zen.icons.cloud = () => Zen.svg('<path d="M7 19h10a5 5 0 0 0 .5-10A7 7 0 0 0 4 10a4.5 4.5 0 0 0 3 9Z"/>');
  Zen.icons.history = () => Zen.svg('<path d="M3 12a9 9 0 1 0 2-6L3 8m0-5v5h5M12 7v5l3 2"/>');
  Zen.icons.local = () => Zen.svg('<path d="M12 2 4 5v6c0 5 4 9 8 11 4-2 8-6 8-11V5z"/><path d="m8.6 11.5 2.2 2.3 4.9-5"/>');
  Zen.renderTopbar = function (root) {
    const doc = Zen.currentDoc();
    const bar = el('div', { class: 'topbar' + (doc ? ' editing' : '') });
    const btn = (title, fn, ...children) => el('button', { class: 'btn subtle', title, 'aria-label': title, onclick: fn }, ...children);
    const focus = btn('专注编辑', Zen.library.toggleFocus, Zen.svg('<path d="M4 9V4h5m6 0h5v5m0 6v5h-5m-6 0H4v-5"/>'));
    focus.classList.add('focus-toggle');
    const focused = document.getElementById('app').classList.contains('focused');
    focus.setAttribute('aria-pressed', focused);
    if (focused) {
      focus.title = '展开文件列表';
      focus.setAttribute('aria-label', focus.title);
    }
    const back = btn('返回列表', Zen.library.showList, Zen.icons.back());
    back.classList.add('back-list');
    bar.append(back, focus);
    if (doc) {
      const nm = el('span', {
        class: 'doc-name', contenteditable: 'plaintext-only', spellcheck: 'false',
        onblur: () => {
          const name = nm.textContent.trim() || doc.name;
          if (name !== doc.name) {
            doc.name = name;
            const heading = document.querySelector('.note-heading');
            if (heading) heading.textContent = name;
            Zen.markDirty();
          }
          nm.textContent = name;
        },
        onkeydown: e => { if (e.key === 'Enter') { e.preventDefault(); nm.blur(); } },
      }, doc.name);
      const favorite = btn(doc.favorite ? '取消收藏' : '加入收藏', () => Zen.library.toggleStar(doc), Zen.icons.star());
      favorite.classList.add('favorite');
      favorite.setAttribute('aria-pressed', !!doc.favorite);
      bar.append(nm, favorite);
    } else {
      bar.append(el('span', { class: 'local-label', title: '编辑和保存只在本机完成' }, Zen.icons.local(), '本地工作区'));
    }
    if (Zen.sync?.active) bar.append(btn("本机协作", Zen.collabDialog, "协作中"));
    const undo = btn('撤销', Zen.undo, Zen.svg('<path d="M9 5 3 11l6 6M3 11h11q7 0 7 8"/>'));
    const redo = btn('重做', Zen.redo, Zen.svg('<path d="m15 5 6 6-6 6m6-6H10q-7 0-7 8"/>'));
    undo.dataset.act = 'undo'; redo.dataset.act = 'redo';
    undo.disabled = !Zen.canUndo(); redo.disabled = !Zen.canRedo();
    bar.append(el('span', { class: 'spacer' }), el('span', { class: 'status', title: Zen.state.saveStatus }, Zen.state.saveStatus),
      el('span', { class: 'view-actions' }), undo, redo,
      btn('命令面板 (' + Zen.keyLabel('mod+k') + ')', () => Zen.openPalette(), Zen.svg('<path d="m4 5 7 7-7 7m9-1h7"/>')));
    const menu = (label, items) => {
      const anchor = el('button', { class: 'btn', 'data-menu-btn': '1' }, label, Zen.icons.down());
      anchor.onclick = () => Zen.showMenu(anchor, items);
      bar.append(el('span', { class: 'menu-wrap' }, anchor));
    };
    if (doc) menu('导出', Zen.exportTargets[doc.type].map(t => ({ label: Zen.exportLabel[t], onclick: () => Zen.exportDoc(doc, t) })));
    const tools = [
      { label: '批量迁移', icon: 'migrate', onclick: () => Zen.openMigration() },
      { label: '从网页迁移', icon: 'extension', onclick: () => Zen.openWebMigration() },
      { label: '查找和替换', hint: Zen.keyLabel('mod+f'), onclick: Zen.openFind },
      { label: '版本历史', icon: 'history', onclick: Zen.showVersions },
      { label: '保存版本快照', onclick: () => Zen.saveVersion() },
      { label: '本机协作', onclick: Zen.collabDialog }, 'sep',
      { label: '本地 AI', hint: Zen.keyLabel('mod+j'), icon: 'spark', onclick: Zen.openAiPanel },
      { label: '复制工作区 JSON', icon: 'copy', onclick: Zen.copyJson },
      { label: '粘贴工作区 JSON', onclick: Zen.pasteJson },
      { label: '导出工作区 JSON', onclick: () => Zen.download('workspace.json', new Blob([Zen.serialize()], { type: 'application/json' })) },
      { label: '导入文件', hint: Zen.keyLabel('mod+o'), onclick: () => Zen.importDialog() },
    ];
    menu('工具', tools);
    if (doc && Zen.mobile?.active) Zen.mobile.more(bar, doc, tools);
    bar.append(el('button', { class: 'btn bordered', title: 'S3 对象存储', onclick: Zen.openS3 }, Zen.icons.cloud(), 'S3'),
      el('button', { class: 'btn primary save', title: '保存整个工作区到本地 HTML', onclick: Zen.saveFile }, Zen.icons.save(), '保存'));
    root.append(bar);
  };
})();
