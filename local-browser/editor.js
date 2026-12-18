// The exported file uses the original offline editor template. No local
// transport, session key, temporary window or connection survives export.
(async function () {
  const el = Zen.el;
  const fragment = location.hash.match(/^#key=([a-f0-9]{64})$/);
  if (fragment) history.replaceState(null, '', '/');
  const key = fragment?.[1] || sessionStorage.getItem('woodbox-launch');
  async function post(path, data) {
    let response;
    try {
      response = await fetch('/' + path, { method: 'POST', credentials: 'omit', cache: 'no-store',
        redirect: 'error', headers: { 'Content-Type': 'application/json', 'X-Woodbox': key || '' },
        body: JSON.stringify(data) });
    } catch { throw Error('与本地版的连接已断开。请先保存 HTML，再重新启动小木箱。'); }
    const result = await response.json();
    if (!response.ok) throw Object.assign(Error(result.message || '本地连接失败，请重新启动。'), { code: result.code });
    return result;
  }
  Zen.setTheme(Zen.currentTheme());
  try {
    const initial = await post('start', {});
    sessionStorage.setItem('woodbox-launch', key);
    const ws = initial.ws || { ...Zen.defaultWs(), id: 'woodbox-local', title: '本地资料库' };
    Zen.validateWorkspace(ws);
    Zen.state.ws = ws;
    let revision = initial.revision, writing;
    let generation = 0, stored = 0;
    const dirty = Zen.markDirty;
    Zen.markDirty = () => { generation++; dirty(); };
    async function drain() {
      while (stored < generation) {
        const at = generation;
        const result = await post('save', { revision, ws: Zen.state.ws });
        revision = result.revision;
        stored = at;
      }
      Zen.state.dirty = false;
      Zen.setStatus('已保存到这台电脑');
    }
    function save() {
      writing ||= drain().finally(() => { writing = null; });
      return writing;
    }
    Zen.autosaveNow = () => {
      // Undo/redo and imported updates may swap the workspace without markDirty.
      if (Zen.state.dirty) generation++;
      return save().catch(e => {
        Zen.state.dirty = true;
        Zen.setStatus(e.message);
        Zen.toast(e.message);
      });
    };
    const empty = Zen.emptyLibrary;
    Zen.emptyLibrary = root => {
      if (Zen.state.ws.docs.length) return empty(root);
      root.append(el('div', { class: 'empty-editor' }, Zen.icons.box(),
        el('h2', null, '把笔记搬到这台电脑'),
        el('p', null, '从浏览器选择笔记，或把本地文件拖到这里。'),
        el('button', { class: 'btn primary', onclick: () => Zen.openWebMigration() }, '从浏览器迁移')));
    };
    Zen.localPanel(initial.browsers, data => post('source', data), save);
    Zen.history.reset();
    Zen.restoreSession();
    Zen.render();
    Zen.setStatus('本地版 · 仅保存在这台电脑');
    if (!ws.docs.length && fragment) Zen.openWebMigration();
  } catch (e) {
    document.body.replaceChildren(el('div', { class: 'empty-editor' }, Zen.icons.box(),
      el('h2', null, '无法打开本地资料库'), el('p', null, e.message), el('p', null, '请从小木箱启动窗口中复制完整链接打开。')));
  }
})();
