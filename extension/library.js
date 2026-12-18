/* The local editor is the recoverable staging area. A destination exists only
   in this window, after a toolbar action on a specific workspace. */
(function () {
  const el = Zen.el, N = Zen.notes;
  const storeError = '收件箱写入失败，请立即用「保存」备份 HTML，检查浏览器空间后再试。';
  const apple = location.protocol === 'safari-web-extension:';
  const limitWarning = '临时扩展会在退出 Safari 或满 24 小时后移除。请及时点「保存」导出 HTML。';
  const notionKey = url => 'p-' + (new URL(url).pathname.match(/([a-f0-9]{32})\/?$/i)?.[1].toLowerCase() || encodeURIComponent(url));

  async function convert(clip) {
    const provider = N.providers[clip.provider];
    const title = clip.title || provider + ' 网页笔记';
    const d = N.draft(clip.provider, provider + '/' + (N.filename(title) || '网页笔记') + '.html', clip.notebook || provider);
    d.name = title;
    d.note.tags = clip.tags;
    d.note.sourceUrl = clip.url;
    d.note.clip = { selection: clip.selection, missing: clip.missing };
    if (clip.board && clip.provider === 'youdao') {
      const bytes = new TextEncoder().encode(clip.board);
      Zen.board.parse(bytes);
      d.path = d.path.slice(0, -5) + '.excalidraw';
      N.attach(d, bytes, title + '.excalidraw', 'application/json');
      d.note.clip.board = true;
      return N.finish(d, bytes.length);
    }
    if (clip.whiteboard) d.note.clip.whiteboard = true;
    if (clip.provider === 'notion') {
      const key = notionKey(clip.url);
      d.note.notion = { key, parents: clip.parents.map(p => ({ key: notionKey(p.url), name: p.name })).filter(p => p.key !== key) };
    }
    await N.html(d, clip.html);
    d.note.clip.missing += d.warnings.size;
    if (d.note.notion && d.blocks.length === 1 && d.blocks[0].kind === 'table') {
      const { rows, header } = d.blocks[0];
      const sheet = Zen.csv.rowsToSheet(rows, d.name).sheets[0];
      for (const cell of Object.values(sheet.cells)) cell.literal = true;
      sheet.frozenRows = header ? 1 : 0;
      d.sheets = [sheet];
      d.note.notion.rows = rows.length - sheet.frozenRows;
      d.note.notion.columns = Math.max(...rows.map(row => row.length));
    }
    return N.finish(d, clip.html.length);
  }

  // Do not clear a dirty flag on behalf of changes made during an older write.
  let revision = 0;
  const mark = Zen.markDirty;
  Zen.markDirty = () => { revision++; mark(); };
  async function save(key) {
    const at = ++revision;
    await persistWorkspace(Zen.state.ws, key);
    if (at === revision) {
      Zen.state.dirty = false;
      Zen.setStatus(apple ? '临时扩展 · 退出前请保存 HTML' : '已存入本机收件箱');
    }
  }
  Zen.autosaveNow = () => save().catch(() => { Zen.setStatus(storeError); Zen.toast(storeError); });

  async function accept(clip, key) {
    let row;
    if (!clip.error) {
      try { row = await convert(clip); }
      catch { clip.error = '没有可迁移的正文，请展开笔记后重试，或使用导出文件。'; }
    }
    if (clip.error) {
      if (key != null) await save(key);
      return { error: clip.error };
    }
    if (document.activeElement?.isContentEditable) document.activeElement.blur();
    Zen.migration.plan([row], Zen.state.ws.docs, true);
    const doc = Zen.migration.commit([row])[0];
    const original = doc || Zen.state.ws.docs.find(d => d.importSource?.sha256 === row.doc.importSource.sha256);
    if (key != null || doc) await save(key);
    return { id: original?.id, duplicate: !doc, missing: row.doc.note.clip.missing };
  }

  let destination, single, pending = Promise.resolve();
  async function focusBox(box) {
    try {
      await checkBox(box);
      const tab = await webext.tabs.update(box.tabId, { active: true });
      if (tab.windowId != null && webext.windows?.update) await webext.windows.update(tab.windowId, { focused: true });
    } catch { Zen.toast(lostBox); }
  }
  function summary(result) {
    return '目标页新增 ' + result.added + ' 篇 · 重复 ' + result.duplicates + ' 篇 · 新增文件夹 ' + result.folders + ' 个';
  }
  function drain() {
    pending = pending.then(async () => {
      let item;
      while ((item = await nextNote())) {
        if (item.value.destination) {
          await transact(['pending'], 'readwrite', tx => tx.objectStore('pending').delete(item.key));
          if (running) { Zen.toast('请在本次迁移结束后再选择目标页。'); continue; }
          document.querySelector('dialog.extensions[open]')?.close();
          destination = single = null;
          const target = item.value.destination;
          try {
            if (Date.now() - target.at > 60000) throw Error(lostBox);
            const address = await checkBox(target);
            destination = { ...target, address };
            Zen.openExtensions();
          } catch (e) { Zen.openExtensions(e.message); }
          continue;
        }
        const result = await accept(item.value, item.key);
        // A toolbar retry can arrive while the old failure or batch report
        // is still open. Don't leave that report covering the new document.
        document.querySelector('dialog.extensions[open]:not([aria-busy="true"])')?.close();
        if (result.error) {
          if (!document.querySelector('dialog[open]')) Zen.openExtensions(result.error);
          else Zen.toast(result.error);
        } else {
          if (result.id) Zen.open(result.id);
          if (single && Date.now() - single.selectedAt > 15 * 60 * 1000) single = null;
          if (single && result.id && !running && item.value.sourceWindow === single.windowId) {
            const target = single;
            single = null;
            try {
              const doc = Zen.state.ws.docs.find(d => d.id === result.id);
              const sent = await sendToBox(target, [doc], []);
              Zen.toast(summary(sent));
              await focusBox(target);
            } catch (e) { destination = null; Zen.openExtensions(e.message); }
            continue;
          }
          Zen.toast(result.duplicate ? '这篇笔记已经迁入，已打开原文档' :
            item.value.board ? '已迁入白板，点「编辑白板」修改图形' :
            item.value.whiteboard ? '未读到白板原件，已保存当前视图 · PNG 图片' :
            '已迁入本机收件箱' + (result.missing ? ' · 部分附件需要核对' : ''));
        }
      }
    }).catch(() => { Zen.setStatus(storeError); Zen.toast(storeError); });
    return pending;
  }

  // Batch collection is optional. Request only the chosen provider's origins,
  // release new grants in finally, and avoid the unrestricted tabs permission.
  let running = false;
  Zen.openExtensions = (hint = '') => {
    if (running) return Zen.toast('正在结束上一次迁移，请稍候');
    if (document.querySelector('dialog[open]')) return;
    const dlg = Zen.extensionPanel('从网页迁移', '试用版 · 未在真实登录账号下验证');
    const intro = el('p', { class: hint && hint !== openNoteHint ? 'extension-warning' : 'extension-lead' }, hint || openNoteHint);
    intro.hidden = !hint || hint === openNoteHint;
    const buttons = el('div', { class: 'extension-download' });
    const status = el('p', { role: 'status', 'aria-live': 'polite' });
    const failures = el('ol');
    const previous = webext.permissions?.getAll?.().catch(() => null);
    let busy = false, halted = false, whole = false;
    const target = destination;
    // Opt in for this dialog only. Capturing other notes later must never
    // forward them silently to a site selected in a previous session.
    destination = single = null;
    const panel = el('section', { class: 'box-destination' });
    const message = el('p', { class: 'delivery-status', 'aria-live': 'polite' });
    const view = el('button', { class: 'btn subtle', onclick: () => focusBox(target) }, '查看目标页');
    view.hidden = true;
    const notes = () => Zen.state.ws.docs.filter(doc => doc.note);
    function lock(value) {
      busy = running = value;
      bulk.disabled = value;
      for (const btn of [...buttons.children, ...panel.querySelectorAll('button')]) btn.disabled = value;
      if (value) dlg.setAttribute('aria-busy', 'true');
      else dlg.removeAttribute('aria-busy');
    }
    async function deliver(docs, folders = [], partial = false) {
      if (!target || !dlg.open || (!docs.length && !folders.length)) return;
      message.textContent = '正在导入目标页…';
      try {
        const sent = await sendToBox(target, docs, folders, (n, total) => {
          message.textContent = '正在导入目标页 ' + n + ' / ' + total;
        });
        message.textContent = summary(sent) + (target.address.startsWith('file:') ? '。请在目标页保存 HTML。' : '。');
        view.hidden = false;
        if (dlg.open && !partial) await focusBox(target);
      } catch (e) {
        message.textContent = '未能全部送达。' + e.message;
        view.hidden = true;
      }
    }
    let updateTarget = () => {};
    if (target) {
      const existing = el('button', { class: 'btn primary', onclick: async () => {
        if (busy) return;
        lock(true);
        try { await deliver(notes(), Zen.state.ws.youdaoFolders || []); }
        finally { lock(false); }
      } }, '导入收件箱已有笔记');
      const count = el('small');
      updateTarget = () => {
        const n = notes().length;
        existing.hidden = !n && !Zen.state.ws.youdaoFolders?.length;
        count.textContent = '已有笔记 ' + n + ' 篇，含附件和目录。只向你信任的页面导入。';
      };
      updateTarget();
      panel.append(el('h3', null, '导入到这个小木箱'), el('code', { dir: 'ltr' }, target.address),
        el('p', null, '请核对地址。下面启动的迁移会追加到此页，跳过重复笔记。收件箱保留副本。'),
        el('div', { class: 'destination-actions' }, existing,
          el('button', { class: 'btn', onclick: () => {
            single = { ...target, selectedAt: Date.now() };
            dlg.close();
            Zen.toast('请在同一窗口内点笔记页的扩展图标，仅接收 15 分钟内的下一篇。');
          } }, '接收下一篇笔记'),
          el('button', { class: 'btn subtle', onclick: () => {
            destination = single = null;
            dlg.close();
            Zen.openExtensions();
          } }, '仅存收件箱')),
        count, message, view);
    } else {
      panel.append(el('h3', null, '当前保存到扩展收件箱'),
        el('p', null, '要导入网页，请在想接收笔记的小木箱页面上点浏览器工具栏里的小木箱图标。已有笔记也可以直接导入。'));
    }
    const stop = el('button', { class: 'btn subtle', onclick: () => {
      if (!whole) return dlg.close();
      halted = true;
      stop.disabled = true;
      status.textContent = '正在停止，等待当前请求结束并保存已迁入的资料…';
    }, 'aria-label': '停止采集' }, '停止');
    stop.hidden = true;
    const bulk = el('button', { class: 'btn primary', onclick: () => collect('youdao', true) }, '一键迁移有道全库');
    const locationLabel = el('div', { class: 'yd-path' });
    const counts = el('div', { class: 'yd-counts' });
    const details = el('details', { class: 'extension-upgrade yd-results' });
    details.hidden = true;
    const report = el('button', { class: 'btn subtle' }, '保存迁移报告');
    report.hidden = true;
    function update(stats, label, path, done) {
      status.textContent = label;
      locationLabel.textContent = path;
      counts.textContent = '文件夹 ' + stats.folders + ' · 发现 ' + stats.found + ' · 新增 ' + stats.added +
        ' · 重复 ' + stats.duplicates + ' · 附件 ' + stats.attachments + ' · 新增白板 ' + stats.boards + ' · 仅存原件 ' + stats.originals +
        ' · 需核对 ' + stats.review + ' · 跳过 ' + stats.skipped + ' · 失败 ' + stats.failed +
        (done ? ' · 未处理 ' + stats.unprocessed + ' · 排除 ' + stats.excluded : '');
      if (!done) return;
      if (stats.items.length) {
        const saved = stats.added + stats.duplicates;
        details.hidden = false;
        details.open = stats.items.length <= 10 && (saved < stats.found || stats.duplicates > 0);
        details.replaceChildren(el('summary', null, '收件箱已有 ' + saved + ' / ' + stats.found + ' 份 · 查看逐篇结果'),
          el('ol', null, stats.items.slice(0, 50).map(item => el('li', null,
            item.status + (item.board ? '（白板）' : item.original ? '（原件）' : '') + (item.review ? '（需核对）' : '') + ' · ' + item.path +
            (item.reason ? ' · ' + item.reason : '')))));
        if (stats.items.length > 50) details.append(el('small', null, '剩余项目请查看完整迁移报告。'));
      }
      report.hidden = false;
      report.onclick = () => Zen.download('有道迁移报告.json', new Blob([JSON.stringify({ status: label, ...stats }, null, 2)],
        { type: 'application/json' }));
      for (const item of stats.issues.slice(0, 50)) failures.append(el('li', null, item.path + ' · ' + item.reason));
      if (stats.issues.length > 50) failures.append(el('li', null, '其余项目请查看迁移报告。'));
    }
    async function collect(source, all = false) {
      if (busy) return;
      lock(true);
      message.textContent = '';
      view.hidden = true;
      whole = all;
      halted = false;
      stop.disabled = false;
      locationLabel.textContent = counts.textContent = '';
      report.hidden = details.hidden = true;
      intro.hidden = true;
      failures.replaceChildren();
      status.textContent = '等待浏览器授权…';
      const origins = all ? ['https://note.youdao.com/*'] : noteHosts[source].map(h => 'https://*.' + h + '/*');
      let grants = [], first, transfer;
      const captured = new Set();
      try {
        if (!await webext.permissions.request({ origins })) {
          status.textContent = '未获授权。仍可在一篇笔记上直接点击工具栏图标。';
          return;
        }
        const before = await previous;
        grants = origins.filter(o => !before?.origins?.includes(o) &&
          !(all && before?.origins?.includes('https://*.note.youdao.com/*')));
        if (!dlg.open) return;
        const scope = target?.windowId != null ? { windowId: target.windowId } : { currentWindow: true };
        if (all) {
          const [tab] = await webext.tabs.query({ ...scope, url: 'https://note.youdao.com/web/*' });
          if (!tab) {
            status.textContent = '请在同一个浏览器窗口中打开有道云笔记网页版，登录后再试。';
            return;
          }
          stop.hidden = false;
          transfer = await Zen.importYoudao({ tab, update, stopped: () => halted || !dlg.open, save });
          return;
        }
        const tabs = (await webext.tabs.query({ ...scope, url: origins }))
          .filter(t => sourceOf(t.url) === source);
        if (!tabs.length) {
          status.textContent = '没找到当前窗口中的 ' + N.providers[source] + ' 笔记，请先打开笔记网页。';
          return;
        }
        let added = 0, duplicates = 0, missing = 0;
        stop.hidden = false;
        for (const [i, tab] of tabs.entries()) {
          if (!dlg.open) break;
          status.textContent = '正在读取第 ' + (i + 1) + ' / ' + tabs.length + ' 个标签页…';
          const note = await readNoteTab(tab);
          if (!dlg.open) break;
          const result = await accept(note);
          if (result.error) failures.append(el('li', null, (tab.title || '标签页 ' + (i + 1)) + ' · ' + result.error));
          else {
            first ||= result.id;
            captured.add(result.id);
            if (result.duplicate) duplicates++;
            else added++;
            missing += result.missing;
          }
        }
        transfer = { docs: notes().filter(d => captured.has(d.id)) };
        if (!added && !duplicates && failures.childElementCount) {
          status.textContent = '找到 ' + tabs.length + ' 个' + N.providers[source] + '标签页，均未迁入。请查看下方原因。';
        } else if (duplicates === tabs.length) {
          status.textContent = duplicates + ' 篇笔记都已迁入过。关闭此窗口即可查看原文档。';
        } else {
          status.textContent = '新增 ' + added + ' 篇 · 重复 ' + duplicates + ' 篇 · 未迁入 ' + failures.childElementCount +
            ' 篇' + (missing ? ' · ' + missing + ' 项资源需核对' : '');
        }
      } catch {
        status.textContent = '未能完成批量迁移。请检查储存空间和网站权限，或在单篇笔记上点击扩展图标。';
      } finally {
        if (grants.length) {
          try { if (!await webext.permissions.remove({ origins: grants })) throw Error(); }
          catch { status.textContent += '　请在扩展设置中检查并收回本次网站权限。'; }
        }
        if (first) Zen.open(first);
        stop.hidden = true;
        updateTarget();
        if (target && transfer && !halted) await deliver(transfer.docs, transfer.folders, transfer.partial);
        lock(false);
      }
    }
    for (const [key, name] of Object.entries(N.providers)) {
      buttons.append(el('button', { class: 'btn primary', onclick: () => collect(key) }, name));
    }
    dlg.append(intro, panel, el('section', { class: 'yd-bulk' },
      el('h3', null, '有道云笔记 · 我的文件夹'),
      el('p', null, '在同一窗口', el('a', { href: 'https://note.youdao.com/web/', target: '_blank', rel: 'noopener noreferrer' }, '登录有道网页版'),
        '，保留一个有道标签页。按文件夹读取个人笔记和附件，相同版本会跳过。'),
      bulk, el('small', null, '使用有道网页的登录状态和防伪校验值。排除回收站、分享区和加密内容。单个文件上限 24 MiB。')),
      status, locationLabel, counts, stop, details, report, failures,
      el('h3', null, '只迁移已打开的标签页'),
      el('p', { class: 'extension-lead' }, '下方按钮只读取本窗口已打开的笔记。要迁移有道整个个人库，请用上方的「一键迁移有道全库」。结束时尝试收回本次新增的网站权限。'),
      buttons,
      el('footer', null, '按标签页采集时请等正文显示。有道白板优先读取图形，无法读取时只保存当前画面的 PNG 快照。',
        el('p', { class: apple ? 'extension-warning' : '' }, apple ?
          limitWarning :
          '资料保存在本机。导入目标页后，卸载扩展或换电脑前请点击「保存」备份 HTML。')));
  };

  async function start() {
    Zen.inbox = true;
    if (apple) {
      const original = N.header;
      N.header = doc => {
        const header = original(doc);
        header.prepend(el('p', { class: 'extension-warning' }, limitWarning));
        return header;
      };
    }
    Zen.setTheme(Zen.currentTheme());
    const tab = await webext.tabs.getCurrent();
    Zen.state.ws = Zen.validateWorkspace(await readWorkspace() || {
      zenoffice: 1, id: Zen.uid('inbox'), title: '浏览器收件箱', docs: [],
    });
    Zen.history.reset();
    Zen.restoreSession();
    Zen.render();
    webext.runtime.onMessage.addListener((msg, sender, respond) => {
      if (msg?.type !== 'open-inbox' || sender.id !== webext.runtime.id) return;
      respond(tab.id);
      if (msg.error) Zen.toast(msg.error);
      drain();
    });
    if (location.search === '?storage=failed') Zen.toast(storeError);
    await drain();
  }
  const unavailable = message => document.getElementById('app').replaceChildren(
    el('div', { class: 'empty-editor' }, el('h2', null, '浏览器收件箱'), el('p', null, message),
      el('button', { class: 'btn primary', onclick: () => location.reload() }, '重新打开')));
  // Avoid overwriting a workspace if the user duplicates the editor tab.
  navigator.locks.request('woodbox-writer', { ifAvailable: true }, async lock => {
    if (!lock) {
      await webext.runtime.sendMessage({ type: 'open-inbox' }).catch(() => {});
      unavailable('收件箱在另一个标签页中打开。请回到该标签页，或关闭它后重试。');
      return;
    }
    await start();
    await new Promise(resolve => addEventListener('pagehide', resolve, { once: true }));
  }).catch(() => unavailable('无法打开本机收件箱，请检查浏览器存储设置。'));
})();
