// Chromium runs a service worker. Safari loads the same files as a nonpersistent page.
if (typeof importScripts === 'function') importScripts('sources.js', 'capture.js', 'shared.js');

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
  const note = await readNoteTab(tab, true);
  try { await enqueue(note); }
  catch { return showInbox('无法写入收件箱，请检查浏览器储存空间后重试。'); }
  await showInbox();
}

webext.action.onClicked.addListener(moveNote);
