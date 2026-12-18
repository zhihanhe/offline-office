/* Local-only collaboration. Same browser profile and origin, no network transport.
   A fresh unguessable channel name is the invitation. All replicas start with the
   same seed. Joining peers replay the host's CRDT log before exchanging changes. */
(function () {
  const el = Zen.el;
  const sync = Zen.sync = { active: false };
  let channel, replica, code, seed, hosting, timeout;
  const data = () => ({ docs: Zen.state.ws.docs, title: Zen.state.ws.title });
  function leave() {
    clearTimeout(timeout);
    if (hosting && channel) channel.postMessage({ type: 'end' });
    channel?.close();
    channel = replica = seed = code = null;
    sync.active = false;
    Zen.render();
  }
  sync.push = function () {
    if (!sync.active) return;
    const ops = Zen.CRDT.localChange(replica, data());
    if (ops.length) channel.postMessage({ type: 'ops', ops });
  };
  function connect(invite) {
    if (!window.BroadcastChannel) { Zen.toast('浏览器不支持本机协作'); return; }
    hosting = !invite;
    code = invite || crypto.randomUUID();
    channel = new BroadcastChannel('offline-office-' + code);
    replica = Zen.CRDT.create();
    if (hosting) {
      seed = structuredClone(data());
      Zen.CRDT.fromWorkspace(replica, seed);
      sync.active = true;
      Zen.render();
      Zen.collabDialog();
    } else {
      channel.postMessage({ type: 'join', site: replica.site });
      timeout = setTimeout(() => { leave(); Zen.toast('未找到会话，请检查邀请码和浏览器的本地文件隔离设置。'); }, 4500);
      Zen.toast('正在等待本机窗口响应…');
    }
    channel.onmessage = event => {
      const msg = event.data;
      if (msg.type === 'end') { leave(); Zen.toast('本机协作已结束'); return; }
      if (msg.type === 'join' && hosting) {
        sync.push();
        channel.postMessage({ type: 'init', site: msg.site, seed, ops: Zen.CRDT.opsSince(replica, {}) });
        return;
      }
      if (msg.type === 'init' && !sync.active && msg.site === replica.site) {
        clearTimeout(timeout);
        Zen.history.flushPending();
        Zen.CRDT.fromWorkspace(replica, msg.seed);
        sync.active = true;
      } else if (msg.type === 'ops' && sync.active) {
        sync.push(); // preserve pending keystrokes before applying the remote change
      } else return;
      Zen.CRDT.applyRemote(replica, msg.ops);
      const next = Zen.validateWorkspace(Zen.CRDT.toWorkspace(replica));
      Object.assign(Zen.state.ws, next);
      Zen.state.dirty = true;
      Zen.history.commit();
      Zen.autosaveNow();
      Zen.render();
    };
  }

  Zen.collabDialog = function () {
    if (channel) {
      const out = el('input', { class: 'rename', readonly: true, value: code });
      Zen.dialog({ title: '本机协作', body: el('div', null,
        el('p', { style: { marginBottom: '12px' } }, '在同一浏览器另一个窗口打开此文件，选择「工具 → 本机协作」，粘贴邀请码。持码窗口可读写全部文档，请勿对外分享。'),
        out), actions: [
        { label: '退出协作', onclick: close => { close(); leave(); } },
        { label: '关闭' },
        { label: '复制邀请码', primary: true, onclick: async () => {
          out.select();
          try { await navigator.clipboard.writeText(code); Zen.toast('已复制'); }
          catch { Zen.toast('请手动复制邀请码'); }
        } },
      ] });
      return;
    }
    const input = el('input', { class: 'rename', placeholder: '加入时填写本机邀请码' });
    Zen.dialog({ title: '本机协作', body: el('div', null,
      el('p', { style: { marginBottom: '12px' } }, '只在同一浏览器的本地窗口之间共享文档，不使用网络。加入后当前文档列表会被替换，请先保存本地副本。'),
      input), actions: [
      { label: '取消' },
      { label: '加入', onclick: close => {
        const invite = input.value.trim();
        if (!/^[a-f0-9-]{36}$/.test(invite)) { Zen.toast('请检查邀请码'); return; }
        close();
        connect(invite);
      } },
      { label: '创建会话', primary: true, onclick: close => { close(); connect(); } },
    ] });
  };
  window.addEventListener('pagehide', () => { if (channel) leave(); });
  Zen.command({ id: 'collab', title: '本机协作', group: '工具', run: Zen.collabDialog });
})();
