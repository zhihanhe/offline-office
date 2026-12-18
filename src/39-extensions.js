/* Public installation guide. No remote request until the visitor follows a link. */
(function () {
  const el = Zen.el;
  const version = '1.3.0';
  const downloads = 'https://raw.githubusercontent.com/zhihanhe/offline-office/main/downloads/';
  const link = (href, label, cls) => el('a', {
    href, class: cls, target: '_blank', rel: 'noopener noreferrer',
  }, label);
  Zen.extensionPanel = (title, subtitle) => {
    const dlg = el('dialog', { class: 'extensions', 'aria-labelledby': 'extension-heading' });
    const close = el('button', { class: 'btn subtle', 'aria-label': '关闭', onclick: () => dlg.close() }, '✕');
    dlg.append(el('header', null, Zen.icons.box(), el('div', null,
      el('h2', { id: 'extension-heading' }, title), el('p', null, subtitle)), close));
    dlg.onclose = () => dlg.remove();
    dlg.onkeydown = e => e.stopPropagation();
    document.body.append(dlg);
    dlg.showModal();
    dlg.scrollTop = 0;
    return dlg;
  };

  // The actual collecting action needs an activeTab gesture in the browser.
  // This page guides installed users without asking for new host permissions.
  Zen.openWebMigration = source => {
    if (Zen.inbox) return Zen.openExtensions();
    if (document.querySelector('dialog[open]')) return;
    const dlg = Zen.extensionPanel('从网页迁移', '导入到当前工作区 · 笔记保存在本机');
    dlg.classList.add('web-migration');
    const choices = el('div', { class: 'extension-tabs', role: 'group', 'aria-label': '网页来源' });
    const steps = el('section', { class: 'web-steps' });
    function choose(id) {
      for (const tab of choices.children) tab.setAttribute('aria-pressed', String(tab.dataset.key === id));
      const youdao = id === 'youdao';
      const name = Zen.notes.providers[id];
      const toolbar = el('li', null, '回到这个小木箱页面，点击浏览器右上角的',
        el('b', { class: 'web-toolbar' }, Zen.icons.box(), '小木箱搬家助手'), '。');
      steps.replaceChildren(
        el('h3', null, youdao ? '一键迁移有道全库' : '迁移已打开的 ' + name + ' 笔记'),
        el('ol', null,
          el('li', null, youdao ? ['在同一窗口', link('https://note.youdao.com/web/', '登录有道网页版 ↗'), '，保留一个有道标签页。'] :
            '在同一窗口登录 ' + name + '，把要迁移的笔记分别打开。'),
          toolbar,
          el('li', null, '在扩展里核对目标地址，点', el('b', null, '「' + (youdao ? '一键迁移有道全库' : name) + '」'), '并按提示授权。')),
        el('p', { class: 'web-probe', role: 'status' }),
        el('small', null, youdao ? '迁移「我的文件夹」中的可读笔记、目录和附件。若旧版提示登录或漏掉笔记，请先将扩展更新到 ' + version + '，无需卸载。' :
          '只读取已打开的标签页。请核对正文和附件。'));
    }
    for (const id of ['youdao', 'evernote', 'notion']) {
      choices.append(el('button', { dataset: { key: id }, onclick: () => choose(id) }, Zen.notes.providers[id]));
    }
    choose(['evernote', 'notion'].includes(source) ? source : 'youdao');
    dlg.append(choices, steps);
    if (Zen.state.ws.__autosave) dlg.append(el('p', { class: 'extension-warning' },
      '这个工作区有浏览器备份。请先关闭此窗口，核对并恢复或忽略备份，再开始迁移。'));
    const help = el('details', { class: 'extension-upgrade' },
      el('summary', null, '找不到图标，或刚重新安装？'),
      el('p', null, '点浏览器工具栏的扩展菜单，找到「小木箱搬家助手」并固定。请在小木箱页面点图标，在笔记页直接点只会采集当前笔记。'),
      el('p', null, '重装后收件箱可能为空，仍可迁移有道全库。之前已导入网页的资料可在原浏览器、原网址查看。已备份的 HTML 可以直接打开。'));
    if (location.protocol === 'file:') help.append(el('p', null, '本地 HTML 需要浏览器允许扩展访问文件网址。导入后请保存文件。'));
    dlg.append(help, el('footer', null,
      el('button', { class: 'btn bordered', onclick: () => { dlg.close(); Zen.openExtensions(); } }, '安装或管理浏览器扩展'),
      link('https://github.com/zhihanhe/offline-office/blob/main/docs/screenshots/empty-inbox.png', '查看扩展界面 ↗')));
  };

  Zen.openExtensions = () => {
    if (document.querySelector('dialog[open]')) return;
    const dlg = Zen.extensionPanel('小木箱搬家助手', '网页迁移试用版 · 未在真实登录账号下验证');
    const ua = navigator.userAgent;
    const tabs = el('div', { class: 'extension-tabs', role: 'group', 'aria-label': '选择浏览器' });
    const guide = el('section', { class: 'extension-guide' });
    function show(browser) {
      for (const tab of tabs.children) tab.setAttribute('aria-pressed', String(tab.textContent === browser));
      const apple = browser === 'Safari';
      const file = 'xiaomuxiang-' + (apple ? 'safari' : 'chromium') + '-' + version + '.zip';
      const download = link(downloads + file, [Zen.icons.export(), '下载 ' + browser + ' 扩展'], 'btn primary');
      download.download = file;
      const row = el('div', { class: 'extension-download' }, download,
        el('small', null, 'v' + version + ' · ZIP · ' + (apple ? 'macOS 临时安装' : '桌面版手动安装')));
      const steps = el('ol');
      guide.replaceChildren(row, steps);
      if (apple) {
        steps.append(el('li', null, '在 Mac 上打开 Safari 设置，在「高级」里开启「显示网页开发者功能」。'),
          el('li', null, '在「开发者」里选「添加临时扩展」，选择下载的 ZIP 或解压后的文件夹，按提示确认。'),
          el('li', null, '在「扩展」中启用小木箱。打开笔记，点击工具栏图标并允许访问当前页面。'));
        guide.append(el('p', { class: 'extension-warning' },
          '退出 Safari 或满 24 小时后，临时扩展会移除。请先点「保存」备份 HTML。长期安装和 iPhone、iPad 需要签名应用，当前未上架。 ',
          link('https://developer.apple.com/documentation/safariservices/running-your-safari-web-extension', 'Apple 说明 ↗')));
      } else {
        const url = browser.toLowerCase() + '://extensions';
        const copy = el('button', { class: 'btn subtle', onclick: async () => {
          try { await navigator.clipboard.writeText(url); copy.textContent = '已复制'; }
          catch { copy.textContent = '请手动复制'; }
        } }, '复制地址');
        steps.append(el('li', null, '解压 ZIP，保留整个文件夹。复制下方地址，在 ' + browser + ' 地址栏打开。',
          el('div', { class: 'extension-address' }, el('code', null, url), copy)),
        el('li', null, '开启「开发者模式」，点「加载已解压的扩展程序」，选择含 manifest.json 的文件夹。'),
        el('li', null, '在工具栏的扩展菜单里固定小木箱。打开笔记，点击小木箱图标。'));
        guide.append(el('details', { class: 'extension-upgrade' },
          el('summary', null, '已经装过旧版？查看更新步骤'),
          el('p', null, '先在旧收件箱点「保存」备份 HTML，关闭收件箱。将新版解压到原扩展文件夹并覆盖同名文件，再到上面的地址点小木箱的「重新加载」。刷新笔记网页后再试。请勿先卸载旧版。')));
      }
    }
    for (const name of ['Chrome', 'Edge', 'Safari']) {
      tabs.append(el('button', { onclick: () => show(name) }, name));
    }
    show(/Edg\//.test(ua) ? 'Edge' : /Safari\//.test(ua) && !/Chrome|Chromium|CriOS/.test(ua) ? 'Safari' : 'Chrome');
    dlg.append(el('section', { class: 'yd-bulk' }, el('h3', null, '已经安装了扩展？'),
      el('p', null, '可直接迁移有道全库、已打开的笔记，或在本页点工具栏里的小木箱，导入收件箱已有笔记。'),
      el('button', { class: 'btn primary', onclick: () => { dlg.close(); Zen.openWebMigration(); } }, '从网页迁移')),
      tabs, guide,
      el('footer', null, el('b', null, '搬迁范围'), '　普通网页迁移只读取已打开的标签页。有道整库迁移需单独启动。文件导入请看「批量迁移」。',
        el('p', null, '打开笔记后直接点扩展图标会存入收件箱。要指定目标，请先在小木箱页面点扩展图标，选择「接收下一篇笔记」。有道白板可编辑原件中的常见图形。单篇采集未读到图形时，仅保存可见区域的 PNG 快照。 ',
          link('https://github.com/zhihanhe/offline-office/blob/main/docs/extensions.md', '使用说明与源码 ↗'))));
  };
})();
