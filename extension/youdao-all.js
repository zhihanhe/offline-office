/* User-initiated personal library import. One request at a time, no page
   navigation, write operations on Youdao, or background synchronization. */
(function () {
  const errors = {
    page: '有道标签页已关闭或刷新，请重新开始', login: '请先在同一窗口登录有道云笔记网页版',
    browser: '请升级浏览器后重试，当前版本不支持网页校验', denied: '没有读取权限', missing: '文件不存在',
    rate: '有道限制了请求频率，请稍后再试', server: '有道未返回文件，请检查登录或访问权限',
    network: '连接失败或下载被重定向', format: '无法识别有道目录，请检查登录状态或网页版本',
    empty: '未返回文件内容', large: '单个文件超过 24 MiB', timeout: '请求超时',
    html: '此项返回网页，未取得可核对的文件内容', unauthorized: '此项未获读取授权，账号仍在线',
    save: '本机保存失败，请立即点「保存」备份 HTML 并检查浏览器空间',
  };
  const fatal = new Set(['login', 'page', 'browser', 'rate', 'save']);
  const folderPath = path => path.map(p => p.name).join(' / ');
  Zen.importYoudao = async ({ tab, stopped, update, save, reader }) => {
    const job = Zen.uid('yd');
    const report = { folders: 0, found: 0, added: 0, duplicates: 0, attachments: 0, originals: 0, boards: 0, excluded: 0,
      failed: 0, skipped: 0, review: 0, unprocessed: 0, issues: [], items: [] };
    const ws = Zen.state.ws, pending = [], folders = new Map((ws.youdaoFolders || []).map(f => [f.id, f]));
    const existing = new Map();
    // Include unchanged notes encountered in THIS run, but no unrelated
    // documents or folders from earlier imports or another provider.
    const selected = new Set(), visited = new Set(), inventory = [];
    let rootId;
    for (const doc of ws.docs) {
      const yd = doc.note?.youdao;
      if (yd && !yd.issues?.length && yd.version > 0) existing.set(yd.id, doc);
    }
    let dirty = false, bytes = 0, failure = '', first, previous = 0;
    const call = async request => {
      try {
        if (reader) return await reader({ ...request, job });
        const [frame] = await webext.scripting.executeScript({
          target: { tabId: tab.id }, func: readYoudao, args: [{ ...request, job }],
        });
        return frame?.result || { error: 'page' };
      } catch { return { error: 'page' }; }
    };
    const cancelled = () => stopped() || failure || ws !== Zen.state.ws;
    async function fetchOne(request) {
      if (!cancelled()) {
        const delay = 120 - (performance.now() - previous);
        if (delay > 0) await new Promise(resolve => setTimeout(resolve, delay));
      }
      if (cancelled()) throw Error('已停止');
      previous = performance.now();
      return call(request);
    }
    async function read(request) {
      let data = await fetchOne(request);
      if (!cancelled() && rootId && (data.error === 'login' || data.error === 'html')) {
        // A failed item is not proof of a global logout. Only recheck the
        // original personal root, never retry a denied file or switch accounts.
        const check = await fetchOne({ op: 'verify', id: rootId });
        if (check.id !== rootId) {
          failure = check.error === 'login' ? '登录已失效，请在同一窗口重新登录有道后重试' :
            check.error ? '无法确认有道登录状态，已暂停。' + (errors[check.error] || errors.server) :
            '当前有道账号已切换，已停止迁移';
        } else if (data.error === 'login') data = { error: 'unauthorized' };
      }
      if (fatal.has(data.error)) failure ||= errors[data.error];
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
      const batch = pending.slice(), count = pending.length;
      pending.length = 0;
      bytes = 0; dirty = false;
      try { await save(); }
      catch { failure = errors.save; throw Error(failure); }
      for (const row of batch) {
        row.item.status = row.selected ? '新增' : '已存在';
        if (row.board) {
          row.item.board = true;
          if (row.selected) report.boards++;
        } else if (row.doc.note.youdao.original) {
          row.item.original = true;
          if (row.selected) report.originals++;
        }
        if (row.notes.length) row.item.review = row.notes;
      }
      report.added += added.length;
      report.duplicates += count - added.length;
      for (const doc of added) {
        first ||= doc.id;
        report.attachments += doc.note.attachments.length;
      }
    }
    async function file({ entry, parents, item }) {
      const { path } = item;
      update(report, '正在迁移', path);
      if (entry.locked) {
        item.status = '跳过';
        item.reason = '已加密，请在有道解锁后重试';
        return issue(path, item.reason, 'skipped');
      }
      const past = existing.get(entry.id);
      if (past && past.note.youdao.version === entry.version &&
          past.note.notebook === folderPath(parents) && past.importSource?.path?.endsWith('/' + entry.name)) {
        report.duplicates++;
        item.status = '已存在';
        if (past.note.youdao.original) item.original = true;
        const board = past.note.attachments.find(Zen.board.isBoard);
        if (board) {
          try {
            const scene = Zen.board.parse(Zen.b64ToBytes(board.data));
            if (scene.elements.some(Zen.board.drawable) || !scene.elements.length) {
              item.board = true;
              delete item.original;
            }
          } catch { /* Preserve the original attachment label. */ }
        }
        first ||= past.id;
        selected.add(past.id);
        return;
      }
      try {
        const row = await Zen.youdaoRow(entry, parents, read);
        // Attachment handling can recover from individual resource errors.
        // A session change or another job-wide failure still stops this file.
        if (failure) throw Error(failure);
        if (cancelled()) return;
        if (row.notes.length) issue(path, row.notes.join('，'), 'review');
        row.item = item;
        pending.push(row);
        bytes += row.size + row.doc.note.attachments.reduce((n, a) => n + a.size, 0);
      } catch (e) {
        if (stopped() || ws !== Zen.state.ws) return;
        item.status = '失败';
        item.reason = failure || e.message || '读取失败';
        issue(path, item.reason);
      }
      if (pending.length >= 25 || bytes >= 8 * 1024 * 1024) await flush();
    }

    // Count before downloading. A failure on file one must not make a
    // three-file folder look like a one-file library.
    async function listFolder(folder, path, totals) {
      const entries = new Map(), cursors = new Set();
      let last = '', count = null, invalid = 0, incomplete = false;
      function remember(entry) {
        if (!entry) { invalid++; return; }
        const known = entries.get(entry.id);
        if (!known) entries.set(entry.id, entry);
        else { // Never relax a restriction in a second directory response.
          known.locked ||= entry.locked;
          known.ignore ||= entry.ignore;
        }
      }
      while (!cancelled()) {
        update(report, '正在核对目录', path);
        const page = await read({ op: 'list', id: folder.id, last });
        if (page.error) { issue(path, page.error); return entries; }
        const before = entries.size;
        for (const entry of page.entries) remember(entry);
        if (page.count != null) count = Math.max(count || 0, page.count);
        if (count != null ? entries.size >= count : page.entries.length < 100) break;
        last = page.entries.at(-1)?.id;
        if (!last || entries.size === before || cursors.has(last)) { incomplete = true; break; }
        cursors.add(last);
      }
      const missing = () => {
        let files = 0, dirs = 0;
        for (const entry of entries.values()) if (entry.dir) dirs++; else files++;
        return files < (totals.fileNum || 0) || dirs < (totals.dirNum || 0) || entries.size < (count || 0);
      };
      if (!cancelled() && (incomplete || invalid || missing() ||
          (folder.id === rootId && entries.size <= 1 && totals.fileNum == null))) {
        const check = await read({ op: 'children', id: folder.id });
        if (check.error) issue(path, '目录复核未完成，' + check.error, 'review');
        else {
          const unknown = invalid;
          invalid = 0;
          for (const entry of check.entries) remember(entry);
          if (unknown && missing()) invalid ||= unknown;
          incomplete = false;
        }
      }
      if (incomplete || invalid || missing()) issue(path, '目录数量未能核对，请检查有道中的此文件夹');
      return entries;
    }
    try {
      const root = await read({ op: 'root' });
      if (root.error) throw Error(root.error);
      rootId = root.id;
      const queue = [{ parents: [{ id: root.id, parentId: '', name: '我的文件夹' }], totals: root }];
      const seen = new Set([root.id]);
      for (const { parents, totals } of queue) {
        if (cancelled()) break;
        const folder = parents.at(-1), path = folderPath(parents);
        visited.add(folder.id);
        const old = folders.get(folder.id);
        if (!old || old.name !== folder.name || old.parentId !== folder.parentId) {
          folders.set(folder.id, folder); dirty = true;
        }
        report.folders++;
        const entries = await listFolder(folder, path, totals);
        for (const entry of entries.values()) {
          if (seen.has(entry.id)) continue;
          seen.add(entry.id);
          if (entry.ignore) {
            report.excluded++;
            report.issues.push({ path, reason: '排除' + entry.ignore });
            continue;
          }
          if (entry.dir) {
            if (entry.locked || parents.length >= 100) {
              issue(path + ' / ' + entry.name, entry.locked ? '文件夹已加密' : '文件夹层级过深', 'skipped');
            } else queue.push({ parents: [...parents, { id: entry.id, parentId: folder.id, name: entry.name }], totals: entry });
            continue;
          }
          const item = { path: path + ' / ' + entry.name, status: '未处理' };
          report.found++;
          report.items.push(item);
          inventory.push({ entry, parents, item });
        }
      }
      for (const item of inventory) {
        if (cancelled()) break;
        await file(item);
      }
    } catch (e) { if (!stopped()) failure ||= e.message || errors.server; }
    finally {
      await call({ op: 'end' });
      try { await flush(); } catch (e) { failure = e.message || errors.save; }
    }
    report.unprocessed = report.items.filter(item => item.status === '未处理').length;
    const status = failure || (stopped() ? '已停止，已完成的资料已保留' :
      report.failed || report.review || report.skipped || report.unprocessed ? '迁移结束，请核对结果' :
      !report.found ? '个人文件夹中没有可迁移的文件，请核对有道账号' : '迁移完成');
    update(report, status, '', true);
    if (first) Zen.open(first);
    else Zen.render();
    if (!failure && !stopped() && ws === Zen.state.ws) return {
      docs: ws.docs.filter(d => selected.has(d.id)),
      folders: [...visited].map(id => folders.get(id)),
      partial: !!(report.failed || report.skipped || report.unprocessed),
    };
  };
})();
