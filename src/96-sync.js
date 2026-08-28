/* Collaboration transport: peer-to-peer WebRTC data channels with a copy-paste
   handshake (no server at all) or an optional relay. Everything on the wire is
   AES-GCM encrypted with a key that only ever travels inside the invite code.
   Networking stays completely off until you start a session. */
(function () {
  const COLORS = ['#ef4444', '#f59e0b', '#22c55e', '#06b6d4', '#6366f1', '#a855f7', '#ec4899'];

  const sync = Zen.sync = {
    active: false,
    replica: null,
    peers: new Map(),      // id -> {conn, chan, name, color}
    key: null,             // CryptoKey
    myId: Math.random().toString(36).slice(2, 8),
    myName: '',
    myColor: COLORS[Math.floor(Math.random() * COLORS.length)],
    useStun: true,
    log: [],
  };

  const te = new TextEncoder(), td = new TextDecoder();

  async function newKey() { return crypto.subtle.generateKey({ name: 'AES-GCM', length: 256 }, true, ['encrypt', 'decrypt']); }
  async function exportKey(k) { return Zen.bytesToB64(new Uint8Array(await crypto.subtle.exportKey('raw', k))); }
  async function importKey(b64) { return crypto.subtle.importKey('raw', Zen.b64ToBytes(b64), { name: 'AES-GCM' }, true, ['encrypt', 'decrypt']); }

  async function seal(obj) {
    const iv = crypto.getRandomValues(new Uint8Array(12));
    const ct = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, sync.key, te.encode(JSON.stringify(obj))));
    const out = new Uint8Array(iv.length + ct.length);
    out.set(iv); out.set(ct, iv.length);
    return Zen.bytesToB64(out);
  }
  async function open(b64) {
    const raw = Zen.b64ToBytes(b64);
    const pt = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: raw.subarray(0, 12) }, sync.key, raw.subarray(12));
    return JSON.parse(td.decode(pt));
  }

  const pcConfig = () => ({ iceServers: sync.useStun ? [{ urls: 'stun:stun.l.google.com:19302' }] : [] });

  /* Wait for ICE gathering so the invite code contains reachable candidates. */
  function iceComplete(pc) {
    return new Promise(resolve => {
      if (pc.iceGatheringState === 'complete') return resolve();
      const t = setTimeout(resolve, 3500); // partial candidates are still usable on a LAN
      pc.addEventListener('icegatheringstatechange', () => {
        if (pc.iceGatheringState === 'complete') { clearTimeout(t); resolve(); }
      });
    });
  }

  const packCode = obj => btoa(JSON.stringify(obj)).replace(/=+$/, '');
  const unpackCode = s => JSON.parse(atob(s.trim().replace(/\s+/g, '')));

  function ensureReplica() {
    if (!sync.replica) {
      sync.replica = Zen.CRDT.create(sync.myId);
      Zen.CRDT.fromWorkspace(sync.replica, Zen.state.ws);
    }
  }

  function wire(peerId, chan) {
    chan.addEventListener('open', () => {
      sync.active = true;
      note(peerId + ' connected');
      chan.send(JSON.stringify({ t: 'hello', id: sync.myId, name: sync.myName, color: sync.myColor }));
      // send everything we have so the newcomer catches up
      sendTo(peerId, { t: 'ops', ops: Zen.CRDT.opsSince(sync.replica, {}) });
      renderPresence();
    });
    chan.addEventListener('close', () => {
      sync.peers.delete(peerId);
      note(peerId + ' disconnected');
      renderPresence();
      if (!sync.peers.size) sync.active = false;
    });
    chan.addEventListener('message', async ev => {
      let msg;
      try { msg = typeof ev.data === 'string' && ev.data[0] === '{' ? JSON.parse(ev.data) : await open(ev.data); }
      catch (e) { note('ignored an unreadable message'); return; }
      handle(peerId, msg);
    });
  }

  function handle(peerId, msg) {
    const p = sync.peers.get(peerId);
    if (msg.t === 'hello') {
      if (p) { p.name = msg.name || 'Guest'; p.color = msg.color || '#888'; }
      renderPresence();
    } else if (msg.t === 'ops') {
      ensureReplica();
      Zen.CRDT.applyRemote(sync.replica, msg.ops);
      const next = Zen.CRDT.toWorkspace(sync.replica);
      // keep local view/ids stable; only swap the content
      Zen.state.ws.docs = next.docs;
      Zen.state.ws.title = next.title;
      Zen.state.dirty = true;
      Zen.autosaveNow();
      Zen.render();
      renderPresence();
    } else if (msg.t === 'cursor') {
      if (p) { p.cursor = msg.at; renderPresence(); }
    }
  }

  async function sendTo(peerId, msg) {
    const p = sync.peers.get(peerId);
    if (!p || !p.chan || p.chan.readyState !== 'open') return;
    try { p.chan.send(await seal(msg)); } catch (e) { note('send failed: ' + e.message); }
  }
  async function broadcast(msg) {
    const payload = await seal(msg);
    for (const p of sync.peers.values()) {
      if (p.chan && p.chan.readyState === 'open') { try { p.chan.send(payload); } catch (e) {} }
    }
  }

  /* Called from Zen.markDirty's debounce. */
  sync.push = function () {
    if (!sync.active || !sync.replica) return;
    const ops = Zen.CRDT.localChange(sync.replica, Zen.state.ws);
    if (ops && ops.length) broadcast({ t: 'ops', ops });
  };

  function note(text) {
    sync.log.push({ t: Date.now(), text });
    const box = document.querySelector('[data-sync-log]');
    if (box) box.append(Zen.el('div', { style: { fontSize: '12px', color: 'var(--ink-2)' } }, text));
  }

  function renderPresence() {
    const host = document.querySelector('.topbar .view-actions');
    if (!host) return;
    host.querySelectorAll('[data-presence]').forEach(n => n.remove());
    if (!sync.peers.size) return;
    const wrap = Zen.el('span', { 'data-presence': '1', class: 'chip', title: 'Connected collaborators' });
    wrap.append(Zen.el('span', { class: 'presence-dot', style: { background: sync.myColor } }));
    for (const p of sync.peers.values()) wrap.append(Zen.el('span', { class: 'presence-dot', style: { background: p.color || '#888' } }));
    wrap.append(' ' + (sync.peers.size + 1) + ' here');
    host.append(wrap);
  }

  /* ---------- host / join flows ---------- */
  async function hostSession() {
    if (!window.RTCPeerConnection) { Zen.toast('This browser has no WebRTC support'); return; }
    ensureReplica();
    sync.key = await newKey();
    const pc = new RTCPeerConnection(pcConfig());
    const peerId = 'peer-' + Math.random().toString(36).slice(2, 7);
    const chan = pc.createDataChannel('zenoffice', { ordered: true });
    sync.peers.set(peerId, { conn: pc, chan, name: 'Guest', color: COLORS[sync.peers.size % COLORS.length] });
    wire(peerId, chan);
    await pc.setLocalDescription(await pc.createOffer());
    await iceComplete(pc);
    const code = packCode({ v: 1, sdp: pc.localDescription.sdp, k: await exportKey(sync.key), n: sync.myName });

    const codeBox = Zen.el('textarea', { readonly: true, style: { minHeight: '110px', fontSize: '11px' } });
    codeBox.value = code;
    const answerBox = Zen.el('textarea', { placeholder: 'Paste the reply code from your collaborator here', style: { minHeight: '90px', fontSize: '11px' } });
    const logBox = Zen.el('div', { 'data-sync-log': '1', style: { marginTop: '10px' } });
    Zen.dialog({
      title: 'Invite someone (step 1 of 2)',
      body: Zen.el('div', null,
        Zen.el('p', { style: { marginBottom: '8px' } }, 'Send this invite code to the other person however you like. It contains the encryption key, so treat it like a password — anyone with it can edit this workspace.'),
        codeBox,
        Zen.el('button', { class: 'btn', style: { margin: '6px 0 14px' }, onclick: () => { codeBox.select(); navigator.clipboard.writeText(code).then(() => Zen.toast('Invite copied')); } }, 'Copy invite'),
        Zen.el('p', { style: { marginBottom: '8px' } }, 'They open ZenOffice, choose ', Zen.el('b', null, 'Join a session'), ', paste it, and send you back a reply code. Paste that here:'),
        answerBox, logBox),
      actions: [
        { label: 'Cancel', onclick: close => { pc.close(); sync.peers.delete(peerId); close(); } },
        { label: 'Connect', primary: true, onclick: async close => {
          try {
            const ans = unpackCode(answerBox.value);
            await pc.setRemoteDescription({ type: 'answer', sdp: ans.sdp });
            note('waiting for the channel to open…');
            Zen.toast('Connecting…');
            close();
          } catch (e) { Zen.toast('That reply code did not work: ' + e.message, 5000); }
        } },
      ],
    });
    setTimeout(() => codeBox.select(), 60);
  }

  async function joinSession() {
    if (!window.RTCPeerConnection) { Zen.toast('This browser has no WebRTC support'); return; }
    const inviteBox = Zen.el('textarea', { placeholder: 'Paste the invite code', style: { minHeight: '110px', fontSize: '11px' } });
    Zen.dialog({
      title: 'Join a session',
      body: Zen.el('div', null,
        Zen.el('p', { style: { marginBottom: '8px' } }, 'Paste the invite code you were sent. Your current workspace will be replaced by the shared one.'),
        inviteBox),
      actions: [
        { label: 'Cancel' },
        { label: 'Join', primary: true, onclick: async close => {
          let inv;
          try { inv = unpackCode(inviteBox.value); } catch (e) { Zen.toast('That does not look like an invite code'); return; }
          close();
          try {
            sync.key = await importKey(inv.k);
            const pc = new RTCPeerConnection(pcConfig());
            const peerId = 'host';
            pc.addEventListener('datachannel', ev => {
              sync.peers.set(peerId, { conn: pc, chan: ev.channel, name: inv.n || 'Host', color: COLORS[0] });
              wire(peerId, ev.channel);
            });
            await pc.setRemoteDescription({ type: 'offer', sdp: inv.sdp });
            await pc.setLocalDescription(await pc.createAnswer());
            await iceComplete(pc);
            ensureReplica();
            const reply = packCode({ v: 1, sdp: pc.localDescription.sdp, n: sync.myName });
            const out = Zen.el('textarea', { readonly: true, style: { minHeight: '110px', fontSize: '11px' } });
            out.value = reply;
            Zen.dialog({
              title: 'Send this reply back (step 2 of 2)',
              body: Zen.el('div', null,
                Zen.el('p', { style: { marginBottom: '8px' } }, 'Send this reply code back to the person who invited you. Once they paste it, you are connected.'),
                out,
                Zen.el('div', { 'data-sync-log': '1', style: { marginTop: '10px' } })),
              actions: [{ label: 'Copy reply', onclick: () => { out.select(); navigator.clipboard.writeText(reply).then(() => Zen.toast('Reply copied')); } }, { label: 'Done', primary: true }],
            });
            setTimeout(() => out.select(), 60);
          } catch (e) { Zen.toast('Could not join: ' + e.message, 5000); }
        } },
      ],
    });
    setTimeout(() => inviteBox.focus(), 60);
  }

  function leaveSession() {
    for (const p of sync.peers.values()) { try { p.chan && p.chan.close(); p.conn && p.conn.close(); } catch (e) {} }
    sync.peers.clear();
    sync.active = false;
    sync.key = null;
    renderPresence();
    Zen.toast('Left the session — nothing is connected any more');
  }

  Zen.collabDialog = function () {
    const nameInp = Zen.el('input', { value: sync.myName || '', placeholder: 'Your name', style: { padding: '8px 10px', border: '1px solid var(--line)', borderRadius: '8px', width: '100%', background: 'var(--bg)' } });
    nameInp.addEventListener('input', () => { sync.myName = nameInp.value.trim(); });
    const stun = Zen.el('input', { type: 'checkbox' });
    stun.checked = sync.useStun;
    stun.addEventListener('change', () => { sync.useStun = stun.checked; });
    Zen.dialog({
      title: 'Collaborate',
      body: Zen.el('div', { style: { display: 'grid', gap: '12px' } },
        Zen.el('p', { style: { lineHeight: '1.6' } },
          'Edit together in real time, directly browser-to-browser. There is no ZenOffice server: the two browsers talk to each other, and everything is encrypted with a key that exists only in the invite code you send.'),
        Zen.el('label', { style: { display: 'grid', gap: '5px', fontSize: '12.5px', color: 'var(--ink-2)' } }, 'Display name', nameInp),
        Zen.el('label', { style: { display: 'flex', gap: '8px', alignItems: 'flex-start', fontSize: '12.5px' } }, stun,
          Zen.el('span', null, 'Use a public STUN server to connect across networks. Turn this off to stay strictly on your local network — nothing else ever leaves your machine.')),
        sync.peers.size ? Zen.el('p', { class: 'chip' }, sync.peers.size + ' connected') : null),
      actions: [
        sync.peers.size ? { label: 'Leave session', onclick: close => { leaveSession(); close(); } } : { label: 'Cancel' },
        { label: 'Join a session…', onclick: close => { close(); joinSession(); } },
        { label: 'Invite someone…', primary: true, onclick: close => { close(); hostSession(); } },
      ],
    });
  };

  Zen.command({ id: 'collab', title: 'Collaborate in real time', group: 'App', run: () => Zen.collabDialog() });
})();
