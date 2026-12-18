// Chromium runs a service worker. Safari loads the same files as a nonpersistent page.
if (typeof importScripts === 'function') importScripts('sources.js', 'capture.js', 'board.js', 'shared.js', 'target.js');

async function showInbox(error) {
  try {
    const tabId = await webext.runtime.sendMessage({ type: 'open-inbox', error });
    if (Number.isInteger(tabId)) {
      const tab = await webext.tabs.update(tabId, { active: true });
      if (tab?.windowId != null && webext.windows?.update) {
        try { await webext.windows.update(tab.windowId, { focused: true }); } catch {}
      }
      return;
    }
  } catch { /* First launch or an editor that was just closed. */ }
  await webext.tabs.create({ url: webext.runtime.getURL('library.html' + (error ? '?storage=failed' : '')) });
}

async function moveNote(tab) {
  let note;
  if (!sourceOf(tab.url) && tab.id != null) {
    let box = await contactBox(tab.id, { op: 'connect' });
    // Chromium may deliver a toolbar click just before granting activeTab.
    // Retry on this same document only, without sending any note data.
    if (!box) {
      await new Promise(resolve => setTimeout(resolve, 180));
      const current = await webext.tabs.get(tab.id).catch(() => null);
      if (current?.url && current.url === tab.url) box = await contactBox(tab.id, { op: 'connect' });
    }
    if (box?.key) note = { destination: { key: box.key, tabId: tab.id, windowId: tab.windowId, at: Date.now() } };
    else if (box?.error) note = { error: box.error };
    else if (tab.url?.startsWith('file:')) note = { error: '请确认这是新版小木箱，并在扩展详情中允许访问文件网址。' };
  }
  if (!note) note = { ...await readNoteTab(tab, true), sourceWindow: tab.windowId };
  try { await enqueue(note); }
  catch { return showInbox('无法写入收件箱，请检查浏览器储存空间后重试。'); }
  await showInbox();
}

webext.action.onClicked.addListener(moveNote);
