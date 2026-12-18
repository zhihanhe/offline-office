/* Public installation guide. No remote request until the visitor follows a link. */
(function () {
  const el = Zen.el;
  const version = '1.2.0';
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
    dlg.append(el('section', { class: 'box-destination' },
      el('h3', null, '导入到当前工作区'),
      el('p', null, '安装或更新到 v' + version + ' 后，留在此页，点击浏览器工具栏里的小木箱图标。核对目标地址，点「导入收件箱已有笔记」即可取回已迁入的资料。'),
      el('small', null, '笔记保存在当前浏览器。请用「保存」备份 HTML，清除网站数据会丢失本机资料。')),
      el('section', { class: 'yd-bulk' }, el('h3', null, '有道整库迁移 · 试用'),
        el('p', null, '在同一窗口登录有道网页版，再回到本页点工具栏里的小木箱，选择「一键迁移有道全库」。迁移后请核对个人文件夹、笔记和附件。')),
      tabs, guide,
      el('footer', null, el('b', null, '搬迁范围'), '　普通网页迁移只读取已打开的标签页。有道整库迁移需单独启动。文件导入请看「批量迁移」。',
        el('p', null, '打开笔记后直接点扩展图标会存入收件箱。要指定目标，请先在小木箱页面点扩展图标，选择「接收下一篇笔记」。白板只保存可见区域的 PNG 图片。 ',
          link('https://github.com/zhihanhe/offline-office/blob/main/docs/extensions.md', '使用说明与源码 ↗'))));
  };
})();
