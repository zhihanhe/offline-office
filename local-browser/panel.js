Zen.localPanel = function (browsers, api, save) {
  const el = Zen.el;
  const names = { chrome: 'Chrome', edge: 'Edge', safari: 'Safari' };
  const providers = Zen.notes.providers;
  const button = (text, onclick, style = 'bordered') => el('button', { class: 'btn ' + style, type: 'button', onclick }, text);
  const heading = (n, text) => el('h3', null, el('span', null, n), text);
  const first = browsers.existing.length ? 'existing' : 'fresh';
  let mode = first, browser = browsers[mode][0], last = 'youdao';

  Zen.openExtensions = () => Zen.openWebMigration();
  Zen.openWebMigration = source => {
    if (document.querySelector('dialog[open]')) return;
    if (Zen.sync?.active || Zen.live?.running) {
      Zen.toast('请先停止实时同步，避免笔记传到其他位置。'); return;
    }
    let provider = Object.hasOwn(providers, source) ? source : last;
    let tabs = [], scanned = false, busy = false, stop = false, scope = 'all';
    let scanOnReturn = false;
    const chosen = new Set(), dlg = Zen.extensionPanel('从浏览器迁移', '小木箱本地版 · 保存到这台电脑');
    dlg.classList.add('local-panel');
    const close = dlg.querySelector('header button');
    const content = el('div', { class: 'local-body' });
    const feedback = el('div', { role: 'status', 'aria-live': 'polite', class: 'local-feedback' });
    const actions = el('div', { class: 'local-actions' });
    const bottom = el('div', { class: 'local-bottom' }, feedback, actions);
    dlg.append(content, bottom);
    dlg.addEventListener('cancel', e => { if (busy) e.preventDefault(); });
    function returned() {
      if (scanOnReturn && dlg.open && !busy && mode === 'fresh') connect('list');
    }
    window.addEventListener('focus', returned);
    dlg.addEventListener('close', () => {
      window.removeEventListener('focus', returned);
      api({ op: 'release' }).catch(() => {});
    });
    function lock(value) {
      busy = close.disabled = content.inert = value;
      content.setAttribute('aria-busy', String(value));
    }
    function hint(text = '', problem = false) {
      feedback.textContent = text;
      feedback.classList.toggle('problem', problem);
    }
    function reset() {
      scanOnReturn = false; tabs = []; scanned = false; chosen.clear(); hint(); render();
    }
    function setMode(next) {
      mode = next;
      if (!browsers[mode].includes(browser)) browser = browsers[mode][0];
      reset();
    }
    function offerWindow() {
      if (!browsers.fresh.length) return;
      actions.prepend(button('改用独立窗口', () => { setMode('fresh'); connect('open'); }, 'bordered'));
    }
    function op(action) { return api({ op: action, provider, browser, mode }); }
    function permission() {
      const safari = browser === 'safari';
      return el('details', { class: 'local-help' },
        el('summary', null, 'Mac 首次连接需要什么权限？'),
        el('p', null, '在「系统设置 → 隐私与安全性 → 自动化」中，允许启动小木箱的终端控制 ' + names[browser] + '。'),
        el('p', null, safari ? '在 Safari 的「设置 → 高级」显示开发菜单，在「开发」菜单或开发者设置中允许来自 Apple 事件的 JavaScript。' :
          '在浏览器顶部菜单「显示（或视图）→ 开发者」中，勾选「允许来自 Apple 事件的 JavaScript」。'),
        el('p', null, '这项授权范围较广，建议迁完关闭。也可以改用独立窗口，无需这项授权。'));
    }
    function switcher(options, active, pick, label, cls = 'extension-tabs') {
      const group = el('div', { class: cls, role: 'group', 'aria-label': label });
      for (const [key, text] of options) group.append(el('button', { type: 'button', 'aria-pressed': String(active === key),
        onclick: () => { if (key !== active) pick(key); } }, text));
      return group;
    }
    function render() {
      content.replaceChildren(heading('1', '选择来源'),
        switcher(['youdao','evernote','notion'].map(id => [id, providers[id]]), provider, id => {
          provider = last = id; scope = 'all'; reset();
        }, '来源'));
      const yd = provider === 'youdao';
      if (yd) {
        content.append(switcher([['all', '整个个人文件夹'], ['tabs', '指定笔记']], scope, id => {
          scope = id; chosen.clear(); if (tabs.length === 1) chosen.add(tabs[0].handle); hint(); render();
        }, '迁移范围', 'local-scope'));
      }
      const all = yd && scope === 'all';
      content.append(el('p', { class: 'local-note' }, all ? '保留个人文件夹层级、可读取的附件和白板。已删除、加密和分享区内容会单独统计。' :
        '可多选已打开的笔记。请先展开正文、滚动加载图片，未能保存的内容会列在结果中。'));
      const chooser = el('select', { 'aria-label': '选择浏览器', onchange: e => { browser = e.target.value; reset(); } },
        browsers[mode].map(id => el('option', { value: id, selected: browser === id }, names[id])));
      content.append(el('div', { class: 'local-row' }, heading('2', '连接浏览器'), browser && chooser));
      if (browsers.existing.length) {
        content.append(switcher([
          ['existing', [el('b', null, '使用已登录的标签页'), el('small', null, '无需重复登录')]],
          ['fresh', [el('b', null, '打开独立窗口'), el('small', null, '临时登录，关闭后清理')]],
        ], mode, setMode, '连接方式', 'local-modes'));
      }
      if (!browser) {
        hint('未找到可用的浏览器。请安装桌面版 Chrome 或 Edge 后重启小木箱。', true);
        actions.replaceChildren();
        return;
      }
      const opened = browsers.opened.includes(browser);
      if (mode === 'existing') {
        if (!scanned) content.append(el('p', { class: 'local-note' }, '先在 ' + names[browser] + ' 打开' + providers[provider] + '并登录。下一步只列出该平台的标签页。'));
        content.append(permission());
      } else {
        const lead = opened ? '登录后回到这里，会自动查找标签页。' :
          '小木箱会打开一个临时的 ' + names[browser] + ' 窗口。请直接在' + providers[provider] + '登录，完成后回到这里。';
        const help = el('div', { class: 'local-window' },
          el('span', null, scanned && tabs.length ? '已找到 ' + tabs.length + ' 个标签页' : scanned ? '请在独立窗口中打开笔记后刷新列表。' : lead));
        if (opened) help.append(el('div', { class: 'local-tools' },
          button('打开' + providers[provider], () => connect('open'), 'subtle'),
          button('关闭独立窗口', () => connect('close'), 'subtle')));
        content.append(help);
      }
      if (scanned && !tabs.length) hint('没找到' + providers[provider] + '标签页。请打开具体笔记并等待加载后刷新。', true);
      if (tabs.length) {
        const row = el('div', { class: 'local-row' }, heading('3', all ? '选择一个已登录的页面' : '选择笔记'));
        const list = el('div', { class: 'local-list' });
        if (!all && tabs.length > 1) row.append(button(chosen.size === tabs.length ? '取消全选' : '全选 ' + tabs.length + ' 篇', () => {
          if (chosen.size === tabs.length) chosen.clear(); else tabs.forEach(t => chosen.add(t.handle));
          render();
        }, 'subtle'));
        for (const tab of tabs) {
          const input = el('input', { type: all ? 'radio' : 'checkbox', name: 'local-tab', checked: chosen.has(tab.handle),
            onchange: () => {
              if (all) chosen.clear();
              if (input.checked) chosen.add(tab.handle); else chosen.delete(tab.handle);
              updateActions();
            } });
          const show = button('定位', async () => {
            if (busy) return;
            lock(true);
            try { await api({ op: 'show', handle: tab.handle }); }
            catch (e) { hint(e.message, true); }
            finally { lock(false); }
          }, 'subtle');
          show.title = '切到浏览器中的这个标签页';
          list.append(el('div', { class: 'local-tab' }, el('label', null, input, el('span', null, el('b', null, tab.title),
            el('small', null, (tab.board ? '白板 · ' : '') + tab.host))), show));
        }
        content.append(row, list);
        if (all) content.append(el('p', { class: 'local-note' }, '将迁移此页面当前账号下的「我的文件夹」。请保持页面打开，迁移时不要切换账号。'));
      }
      updateActions();
    }
    function updateActions() {
      const all = provider === 'youdao' && scope === 'all';
      const needWindow = mode === 'fresh' && !browsers.opened.includes(browser);
      actions.replaceChildren();
      if (needWindow) actions.append(button('打开' + providers[provider] + '登录', () => connect('open'), 'primary'));
      else actions.append(button(scanned ? '刷新列表' : mode === 'fresh' ? '我已登录，查找标签页' : '查找已打开的标签页',
        () => connect('list'), tabs.length ? 'bordered' : 'primary'));
      if (tabs.length) {
        const start = button(all ? '一键迁移有道全库' : '迁移所选' + (chosen.size ? ' ' + chosen.size + ' 篇' : ''), () => run(all), 'primary');
        start.disabled = !chosen.size;
        actions.append(start);
      }
    }
    async function connect(action) {
      if (busy) return;
      scanOnReturn = false;
      lock(true); actions.replaceChildren(); hint(action === 'list' ? '正在查找标签页…' : '正在处理独立窗口…');
      try {
        const result = await op(action);
        chosen.clear();
        tabs = result.tabs || [];
        scanned = !!result.tabs;
        scanOnReturn = action === 'open';
        if (action === 'open') browsers.opened = [...new Set([...browsers.opened, browser])];
        if (action === 'close') browsers.opened = browsers.opened.filter(id => id !== browser);
        if (tabs.length === 1) chosen.add(tabs[0].handle);
        hint(); render();
        if (tabs.length) content.querySelector('.local-list')?.scrollIntoView({ block: 'nearest' });
      } catch (e) {
        if (e.code === 'closed') browsers.opened = browsers.opened.filter(id => id !== browser);
        reset(); hint(e.message, true);
        if (mode === 'existing' && (e.code === 'permission' || e.code === 'notRunning')) offerWindow();
        if (e.code === 'permission' && content.querySelector('details')) content.querySelector('details').open = true;
      } finally { lock(false); }
    }
    async function run(all) {
      if (busy || !chosen.size) return;
      const selected = tabs.filter(t => chosen.has(t.handle));
      Zen.history.flushPending();
      lock(true);
      stop = false;
      hint(); dlg.scrollTop = 0;
      const title = el('h3', { role: 'status' }, '准备迁移');
      const path = el('p', { class: 'local-note' });
      const bar = el('progress', { 'aria-label': '迁移进度' });
      const stats = el('div', { class: 'local-stats' });
      const secondary = el('p', { class: 'local-note' });
      const issues = el('div', { class: 'local-issues' });
      const result = el('section', { class: 'local-result' }, title, path, bar, stats, secondary, issues);
      content.replaceChildren(result);
      const cancel = button('停止迁移', () => {
        stop = true; cancel.disabled = true; hint('正在完成当前步骤，已保存的资料会保留。');
      });
      actions.replaceChildren(cancel);
      let report, transportError, failed = false;
      function update(r, label, current, done) {
        report = r;
        title.textContent = label.replace('请先在同一窗口登录有道云笔记网页版', '请在刚选择的标签页登录有道云笔记后重试');
        path.textContent = current;
        if (r.found && !label.includes('目录')) {
          bar.max = r.found;
          bar.value = Math.min(r.found, done ? r.found - r.unprocessed :
            Math.max(r.added + r.duplicates + r.failed + r.skipped, r.items.findIndex(i => i.path === current)));
        }
        bar.hidden = !!done;
        stats.replaceChildren(...[['发现', r.found], ['新增', r.added], ['已存在', r.duplicates], ['附件', r.attachments]]
          .map(([text, n]) => el('div', null, el('b', null, n), text)));
        secondary.textContent = [['文件夹', r.folders], ['可编辑白板', r.boards], ['仅存原件', r.originals], ['需核对', r.review],
          ['失败', r.failed], ['跳过', r.skipped], ['已排除', r.excluded], ['未处理', r.unprocessed]]
          .filter(([, n]) => n).map(([text, n]) => text + ' ' + n).join(' · ');
      }
      try {
        await save();
        if (all) {
          const handle = selected[0].handle;
          await Zen.importYoudao({ stopped: () => stop, update, save, reader: async request => {
            try { return await api({ op: 'youdao', handle, request }); }
            catch (e) { if (request.op !== 'end') transportError = e; return { error: 'page' }; }
          } });
        } else await importTabs(selected, update);
      } catch (e) {
        failed = true;
        if (e.code === 'permission') transportError = e;
        title.textContent = '迁移暂停';
        path.textContent = e.message;
        bar.hidden = true;
      } finally {
        await api({ op: 'release' }).catch(() => {});
        lock(false);
      }
      hint();
      if (transportError) { title.textContent = '连接已中断'; hint(transportError.message, true); }
      if (report?.issues.length) {
        issues.append(el('h4', null, '需要核对'), report.issues.length > 30 ? el('small', null, '前 30 项，完整明细见报告') : '',
          ...report.issues.slice(0, 30).map(row => el('p', null, el('b', null, row.path), el('span', null, row.reason))));
      }
      if (transportError?.code === 'permission' && mode === 'existing') {
        const help = permission(); help.open = true; result.append(help);
      }
      if (mode === 'fresh' && browsers.opened.includes(browser)) {
        const end = button('关闭独立窗口', async () => {
          end.disabled = true;
          try {
            await op('close'); browsers.opened = browsers.opened.filter(id => id !== browser); end.textContent = '独立窗口已关闭';
          } catch (e) { end.disabled = false; hint(e.message, true); }
        }, 'subtle');
        result.append(el('div', { class: 'local-row local-finish' }, el('small', null, '完成后可清理本次临时登录'), end));
      }
      actions.replaceChildren(button('继续迁移', reset, 'subtle'));
      if (mode === 'existing' && transportError?.code === 'permission') offerWindow();
      if (report) actions.append(button('下载报告', () => Zen.download(providers[provider] + '迁移报告.json',
        new Blob([JSON.stringify({ status: title.textContent, ...report }, null, 2)], { type: 'application/json' }))));
      if (failed || report?.added) actions.append(button('备份 HTML', () => Zen.saveFile()));
      actions.append(button('查看资料库', () => dlg.close(), 'primary'));
      dlg.scrollTop = 0;
    }

    async function importTabs(selected, update) {
      const items = selected.map(t => ({ path: t.title, status: '未处理' }));
      const r = { items, found: items.length, added: 0, duplicates: 0, attachments: 0, boards: 0, review: 0,
        skipped: 0, failed: 0, unprocessed: items.length, issues: [] };
      let first;
      try {
        for (let i = 0; i < items.length && !stop; i++) {
          const item = items[i];
          update(r, '正在迁移 ' + (i + 1) + ' / ' + items.length, item.path);
          let row;
          try {
            const clip = await api({ op: 'clip', handle: selected[i].handle });
            if (clip.error) throw Error(clip.error);
            row = await Zen.convertClip(clip);
            Zen.validateWorkspace({ docs: [row.doc] });
          } catch (e) {
            r.failed++; item.status = '失败'; item.reason = e.message;
            r.issues.push({ path: item.path, reason: e.message });
            if (e.code === 'permission') throw e;
            continue;
          }
          Zen.migration.plan([row], Zen.state.ws.docs, true);
          const doc = Zen.migration.commit([row])[0];
          if (doc) {
            await save();
            first ||= doc.id;
            item.status = '新增'; r.added++;
            r.attachments += doc.note.attachments.length;
            if (doc.note.clip.board) r.boards++;
          } else {
            item.status = '已存在'; r.duplicates++;
          }
          const info = row.doc.note.clip;
          const reason = [info.missing && info.missing + ' 项图片、附件或嵌入内容未保存',
            info.whiteboard && '只保存了白板预览，请尝试有道全库迁移', info.selection && '只保存了选中文字'].filter(Boolean).join('，');
          if (reason) {
            item.review = reason;
            r.review++; r.issues.push({ path: item.path, reason });
          }
        }
      } finally {
        r.unprocessed = items.filter(i => i.status === '未处理').length;
        update(r, stop ? '已停止，已完成的资料已保留' :
          r.review || r.failed ? '迁移结束，请核对结果' : '迁移完成', '', true);
        if (first) Zen.open(first); else Zen.render();
      }
    }
    render();
  };
};
