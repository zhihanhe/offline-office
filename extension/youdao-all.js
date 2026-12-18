/* User-initiated personal library import. One request at a time, no page
   navigation, write operations on Youdao, or background synchronization. */
(function () {
  const errors = {
    page: '有道标签页已关闭或刷新，请重新开始', login: '请先在同一窗口登录有道云笔记网页版',
    browser: '请升级浏览器后重试，当前版本不支持网页校验', denied: '没有读取权限', missing: '文件不存在',
    rate: '有道限制了请求频率，请稍后再试', server: '有道未返回文件，请检查登录或访问权限',
    network: '连接失败或下载被重定向', format: '无法识别有道目录，请检查登录状态或网页版本',
    empty: '未返回文件内容', large: '单个文件超过 24 MiB', timeout: '请求超时',
    save: '本机保存失败，请立即点「保存」备份 HTML 并检查浏览器空间',
  };
  const fatal = new Set(['login', 'page', 'browser', 'rate', 'save']);
  const folderPath = path => path.map(p => p.name).join(' / ');
  Zen.importYoudao = async ({ tab, stopped, update, save }) => {
    const job = Zen.uid('yd');
    const report = { folders: 0, found: 0, added: 0, duplicates: 0, attachments: 0, originals: 0, excluded: 0,
      failed: 0, skipped: 0, review: 0, issues: [] };
    const ws = Zen.state.ws, pending = [], folders = new Map((ws.youdaoFolders || []).map(f => [f.id, f]));
    const existing = new Map();
    // Include unchanged notes encountered in THIS run, but no unrelated
    // documents or folders from earlier imports or another provider.
    const selected = new Set(), visited = new Set();
    for (const doc of ws.docs) {
      const yd = doc.note?.youdao;
      if (yd && !yd.issues?.length && yd.version > 0) existing.set(yd.id, doc);
    }
    let dirty = false, bytes = 0, failure = '', first, previous = 0;
    const call = async request => {
      try {
        const [frame] = await webext.scripting.executeScript({
          target: { tabId: tab.id }, func: readYoudao, args: [{ ...request, job }],
        });
        return frame?.result || { error: 'page' };
      } catch { return { error: 'page' }; }
    };
    const cancelled = () => stopped() || failure || ws !== Zen.state.ws;
    async function read(request) {
      if (!cancelled()) {
        const delay = 120 - (performance.now() - previous);
        if (delay > 0) await new Promise(resolve => setTimeout(resolve, delay));
      }
      if (cancelled()) throw Error('已停止');
      previous = performance.now();
      const data = await call(request);
      if (fatal.has(data.error)) failure = errors[data.error];
      if (cancelled()) throw Error(failure || '已停止');
      if (data.error) return { error: errors[data.error] || errors.server };
      return data;
    }
    function issue(path, reason, kind = 'failed') {
      report[kind]++;
      report.issues.push({ path, reason });
    }
    // Flush completed files in groups. Re-running uses source versions as
    // well as the regular content fingerprint, preserving local edits.
    async function flush() {
      if (!dirty && !pending.length) return;
      if (ws !== Zen.state.ws) throw Error('工作区已切换');
      if (dirty) {
        Zen.history.flushPending();
        Zen.history.commit();
        ws.youdaoFolders = Array.from(folders.values());
        Zen.markDirty();
      }
      Zen.migration.plan(pending, ws.docs, true);
      const added = Zen.migration.commit(pending);
      const hashes = new Set(pending.map(row => row.doc.importSource.sha256).filter(Boolean));
      for (const doc of added) selected.add(doc.id);
      for (const doc of ws.docs) if (hashes.has(doc.importSource?.sha256)) selected.add(doc.id);
      if (dirty) Zen.history.commit();
      const count = pending.length;
      pending.length = 0;
      bytes = 0; dirty = false;
      try { await save(); }
      catch { failure = errors.save; throw Error(failure); }
      report.added += added.length;
      report.duplicates += count - added.length;
      for (const doc of added) {
        first ||= doc.id;
        report.attachments += doc.note.attachments.length;
        if (doc.note.youdao.original) report.originals++;
      }
    }
    async function file(entry, parents) {
      const path = folderPath(parents) + ' / ' + entry.name;
      report.found++;
      update(report, '正在迁移', path);
      if (entry.locked) return issue(path, '已加密，请在有道解锁后重试', 'skipped');
      const past = existing.get(entry.id);
      if (past && past.note.youdao.version === entry.version &&
          past.note.notebook === folderPath(parents) && past.importSource?.path?.endsWith('/' + entry.name)) {
        report.duplicates++;
        first ||= past.id;
        selected.add(past.id);
        return;
      }
      try {
        const row = await Zen.youdaoRow(entry, parents, read);
        if (cancelled()) return;
        if (row.notes.length) issue(path, row.notes.join('，'), 'review');
        pending.push(row);
        bytes += row.size + row.doc.note.attachments.reduce((n, a) => n + a.size, 0);
      } catch (e) {
        if (cancelled()) return;
        issue(path, e.message || '读取失败');
      }
      if (pending.length >= 25 || bytes >= 8 * 1024 * 1024) await flush();
    }
    try {
      const root = await read({ op: 'root' });
      if (root.error) throw Error(root.error);
      const queue = [[{ id: root.id, parentId: '', name: '我的文件夹' }]];
      const seen = new Set([root.id]);
      for (const parents of queue) {
        if (cancelled()) break;
        const folder = parents.at(-1), path = folderPath(parents);
        visited.add(folder.id);
        const old = folders.get(folder.id);
        if (!old || old.name !== folder.name || old.parentId !== folder.parentId) {
          folders.set(folder.id, folder); dirty = true;
        }
        report.folders++;
        const cursors = new Set(), received = new Set();
        let last = '';
        while (!cancelled()) {
          update(report, '正在读取目录', path);
          const page = await read({ op: 'list', id: folder.id, last });
          if (page.error) { issue(path, page.error); break; }
          let distinct = 0;
          for (const entry of page.entries) {
            if (cancelled()) break;
            if (!entry) { issue(path, '遇到无法识别的目录条目'); continue; }
            received.add(entry.id);
            if (seen.has(entry.id)) continue;
            seen.add(entry.id);
            distinct++;
            if (entry.ignore) { report.excluded++; continue; }
            if (!entry.dir) await file(entry, parents);
            else if (entry.locked || parents.length >= 100) {
              issue(path + ' / ' + entry.name, entry.locked ? '文件夹已加密' : '文件夹层级过深', 'skipped');
            } else queue.push([...parents, { id: entry.id, parentId: folder.id, name: entry.name }]);
          }
          if (page.count != null ? received.size >= page.count : page.entries.length < 100) break;
          last = page.entries.at(-1)?.id;
          if (!last || !distinct || cursors.has(last)) { issue(path, '分页中断，请核对该目录'); break; }
          cursors.add(last);
        }
      }
    } catch (e) { if (!stopped()) failure ||= e.message || errors.server; }
    finally {
      await call({ op: 'end' });
      try { await flush(); } catch (e) { failure = e.message || errors.save; }
    }
    const status = failure || (stopped() ? '已停止，已完成的资料已保留' :
      report.failed || report.review || report.skipped ? '迁移结束，请核对结果' :
      !report.found ? '个人文件夹中没有可迁移的文件，请核对有道账号' : '迁移完成');
    update(report, status, '', true);
    if (first) Zen.open(first);
    else Zen.render();
    if (!failure && !stopped() && ws === Zen.state.ws) return {
      docs: ws.docs.filter(d => selected.has(d.id)),
      folders: [...visited].map(id => folders.get(id)),
    };
  };
})();
