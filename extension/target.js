/* Injected into the top document only following an activeTab click. The key
   stays in the extension's isolated world. Navigating or reloading revokes it.
   No external messages, content scripts at startup or host grants are needed. */
async function woodboxTab(msg) {
  if (top !== self || !isSecureContext || !['https:', 'http:', 'file:'].includes(location.protocol) ||
      !document.querySelector('meta[name="application-name"][content="小木箱"]')) return null;
  const url = new URL(location.href);
  if (url.username || url.password) return null;
  const path = location.href.split('#')[0];
  const link = globalThis.__woodboxLink;
  if (msg.op !== 'connect' && (!link || link.key !== msg.key || link.path !== path)) return null;

  function request(op, json = '') {
    return new Promise(resolve => {
      const reply = 'woodbox-response-' + crypto.randomUUID();
      const finish = event => {
        clearTimeout(timer);
        document.removeEventListener(reply, finish);
        try { resolve(JSON.parse(event.detail)); } catch { resolve(null); }
      };
      const timer = setTimeout(finish, op === 'append' ? 60000 : 1500);
      document.addEventListener(reply, finish);
      document.dispatchEvent(new CustomEvent('woodbox-inbox-v1', {
        detail: JSON.stringify({ op, reply, workspace: link?.workspace }) + '\n' + json,
      }));
    });
  }
  if (msg.op === 'connect') {
    const info = await request('probe');
    if (!info?.workspace) return { error: '此页还不能接收笔记，请先保存资料并打开新版小木箱。' };
    const key = crypto.randomUUID();
    globalThis.__woodboxLink = { key, path, workspace: info.workspace };
    return { key };
  }
  if (msg.op === 'check') {
    const info = await request('probe');
    if (info?.workspace !== link.workspace) return null;
    return { address: location.href, error: info.error };
  }
  if (msg.op !== 'part') return null;
  if (!msg.index) link.parts = [];
  if (link.parts?.length !== msg.index) return null;
  link.parts.push(msg.text);
  if (!msg.last) return { ok: true };
  const json = link.parts.join('');
  delete link.parts;
  const info = await request('probe');
  if (info?.workspace !== link.workspace) return null;
  if (info.error) return { error: info.error };
  return request('append', json);
}

async function contactBox(tabId, msg) {
  try {
    const [frame] = await webext.scripting.executeScript({
      target: { tabId }, func: woodboxTab, args: [msg],
    });
    return frame?.result;
  } catch { return null; }
}

const lostBox = '目标页已关闭、刷新或切换了工作区。笔记保留在收件箱，请回到目标页重新点扩展图标。';
async function checkBox(target) {
  const reply = await contactBox(target.tabId, { op: 'check', key: target.key });
  if (!reply?.address) throw Error(lostBox);
  if (reply.error) throw Error(reply.error);
  return reply.address;
}

// Bound each browser IPC message, including a single note with a large image.
// No settings, workspace history, editor state or source session are sent.
async function sendToBox(target, docs, folders, progress) {
  await checkBox(target);
  const result = { added: 0, duplicates: 0, folders: 0 };
  let group = [], size = 0, done = 0;
  async function send() {
    const json = JSON.stringify({ docs: group, folders, last: done + group.length === docs.length,
      previous: { added: result.added, duplicates: result.duplicates } });
    let reply;
    for (let start = 0, index = 0; start < json.length; index++) {
      let end = Math.min(start + 512 * 1024, json.length);
      if (end < json.length && /[\uD800-\uDBFF]/.test(json[end - 1])) end--;
      reply = await contactBox(target.tabId, { op: 'part', key: target.key, index,
        text: json.slice(start, end), last: end === json.length });
      if (!reply?.ok) throw Error(reply?.error || lostBox);
      start = end;
    }
    for (const field of Object.keys(result)) {
      if (!Number.isSafeInteger(reply[field]) || reply[field] < 0) throw Error(lostBox);
      result[field] += reply[field];
    }
    done += group.length;
    progress?.(done, docs.length);
    group = [];
    folders = [];
    size = 0;
  }
  for (const doc of docs) {
    group.push(doc);
    size += JSON.stringify(doc).length;
    if (group.length >= 25 || size >= 6 * 1024 * 1024) await send();
  }
  if (group.length || folders.length) await send();
  return result;
}
