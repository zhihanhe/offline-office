/* The extension can only append note documents. The public server never
   handles this data. #d=... is editor state, not a separate library. */
Zen.prepareInbox = function () {
  if (window !== top || !globalThis.isSecureContext || !/^(https?|file):$/.test(location.protocol)) return;
  const local = location.protocol === 'file:';
  const key = Zen.workspacePath + '\n' + Zen.state.ws.id;
  const originalBackup = Zen.autosaveNow;
  const ids = new WeakMap();
  let revision = 0, active = false, loading = false, applying = false;
  const storageError = '目标页未能保存，请在目标页保存 HTML 备份并检查浏览器空间。收件箱中的资料仍然保留。';
  const conflict = '另一个标签页已保存更新。请先备份本页资料，再重新打开目标页并连接。';
  function workspace() {
    const ws = Zen.state.ws;
    if (!ids.has(ws)) ids.set(ws, crypto.randomUUID());
    return ids.get(ws);
  }
  function unavailable() {
    const ws = Zen.state.ws;
    if (loading || ws.__loadError) return '目标页未就绪，请先检查工作区。';
    if (ws.__autosave) return '请先在目标页核对并恢复或忽略浏览器备份，再点扩展图标。';
    if (Zen.sync?.active || Zen.live?.running) return '请先在目标页停止实时同步，以免笔记被同步到其他位置。';
    if (document.querySelector('dialog[open]:not(.extensions),.overlay')) return '请先处理目标页上打开的对话框。';
    return '';
  }

  // A read and the conditional write share one transaction. Two tabs on the
  // same URL may never silently overwrite one another's copy of the library.
  function access(write, apply) {
    return new Promise((resolve, reject) => {
      const request = indexedDB.open('woodbox-page-library', 1);
      request.onupgradeneeded = () => request.result.createObjectStore('pages');
      request.onerror = request.onblocked = () => reject(Error(storageError));
      request.onsuccess = () => {
        const db = request.result;
        const tx = db.transaction('pages', write ? 'readwrite' : 'readonly');
        db.close();
        const store = tx.objectStore('pages');
        const read = store.get(key);
        let result, failure;
        tx.onabort = () => reject(failure || Error(storageError));
        tx.oncomplete = () => {
          if (write) { revision++; active = true; }
          resolve(result);
        };
        read.onsuccess = () => {
          try {
            if (!write) { result = read.result; return; }
            if ((read.result?.revision || 0) !== revision) throw Error(conflict);
            result = apply?.();
            const { __autosave, __loadError, ...ws } = Zen.state.ws;
            store.put({ revision: revision + 1, ws }, key);
          } catch (e) { failure = e; tx.abort(); }
        };
      };
    });
  }
  if (!local) Zen.autosaveNow = () => {
    if (applying) return; // The current transaction already saves these changes.
    if (!active) return originalBackup();
    return access(true).then(() => Zen.setStatus('已存到本浏览器 · 请保存 HTML 备份'),
      err => { Zen.setStatus(err.message); Zen.toast(err.message); });
  };

  function append(payload) {
    const ws = Zen.state.ws;
    const { docs, folders } = payload;
    if (!Array.isArray(docs) || docs.length > 25 || !docs.every(d => d?.note) ||
        !Array.isArray(folders) || !folders.every(f => f && typeof f.id === 'string' && f.id &&
          typeof f.name === 'string' && typeof f.parentId === 'string')) throw Error('笔记或文件夹数据无效。');
    Zen.validateWorkspace({ docs });
    const dirs = new Map((ws.youdaoFolders || []).map(f => [f.id, f]));
    const before = dirs.size;
    for (const { id, name, parentId } of folders) if (!dirs.has(id)) dirs.set(id, { id, name, parentId });
    const rows = docs.map(doc => ({ doc }));
    Zen.migration.plan(rows, ws.docs, true);
    const added = Zen.migration.commit(rows);
    if (dirs.size !== before) {
      ws.youdaoFolders = [...dirs.values()];
      Zen.markDirty();
      Zen.history.commit();
    }
    if (added.length || dirs.size !== before) {
      Zen.library.reset();
      Zen.render();
    }
    return { ok: true, added: added.length, duplicates: docs.length - added.length, folders: dirs.size - before };
  }

  async function receive(info, json) {
    if (info.op === 'probe') {
      if (Zen.preview) Zen.preview.linked = true;
      const error = unavailable();
      const hint = document.querySelector('dialog.web-migration[open] .web-probe');
      if (hint) hint.textContent = error || '扩展已找到本页。请在扩展中核对地址并选择迁移方式。';
      return { workspace: workspace(), error };
    }
    if (info.op !== 'append' || info.workspace !== workspace()) return {};
    const error = unavailable();
    if (error) return { error };
    const payload = JSON.parse(json);
    document.querySelector('dialog.extensions[open]')?.close();
    if (document.activeElement instanceof HTMLElement) document.activeElement.blur();
    Zen.history.flushPending();
    const apply = () => {
      if (info.workspace !== workspace() || unavailable()) throw Error('目标工作区已变更，请重新选择。');
      applying = true;
      try {
        const changes = append(payload);
        if (!local) Zen.history.flushPending();
        return changes;
      } finally { applying = false; }
    };
    const result = local ? apply() : await access(true, apply);
    const hint = local ? '请保存 HTML 文件' : '已存入本浏览器，请保存 HTML 备份';
    if (payload.last) {
      const total = name => result[name] + (Number.isSafeInteger(payload.previous?.[name]) ? payload.previous[name] : 0);
      Zen.toast('已从扩展导入 · 新增 ' + total('added') + ' 篇 · 重复 ' + total('duplicates') + ' 篇 · ' + hint, 4800);
    }
    Zen.setStatus(hint);
    return result;
  }
  document.addEventListener('woodbox-inbox-v1', async event => {
    if (event.target !== document || typeof event.detail !== 'string') return;
    const end = event.detail.indexOf('\n');
    if (end < 0 || end > 1024) return;
    let info;
    try { info = JSON.parse(event.detail.slice(0, end)); } catch { return; }
    if (!/^woodbox-response-[a-f0-9-]{36}$/.test(info?.reply)) return;
    let answer;
    try { answer = await receive(info, event.detail.slice(end + 1)); }
    catch (e) { answer = { error: e.message === conflict ? conflict : storageError }; }
    document.dispatchEvent(new CustomEvent(info.reply, { detail: JSON.stringify(answer) }));
  });

  if (local) return;
  loading = true;
  return access(false).then(saved => {
    if (!saved) return;
    Zen.state.ws = Zen.validateWorkspace(saved.ws);
    revision = saved.revision;
    active = true;
  }).catch(() => { Zen.toast('无法读取本页的本机资料，请检查浏览器存储权限。'); })
    .finally(() => { loading = false; });
};
