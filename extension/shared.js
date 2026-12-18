/* Shared by the extension's background and its own editor page only. */
const webext = globalThis.browser || chrome;
const sourceOf = url => {
  try {
    const u = new URL(url);
    if (u.protocol !== 'https:' || u.username || u.password) return;
    return Object.keys(noteHosts).find(key => noteHosts[key].some(h => u.hostname === h || u.hostname.endsWith('.' + h)));
  } catch {}
};
const openNoteHint = '请在 Evernote、Notion 或有道云笔记打开笔记，然后点击工具栏的小木箱。';
// Only for a Youdao board the user chose to migrate. The editor's export
// function is exposed in the page world. No extension state is passed to it.
function currentBoard(expectedRoute) {
  if (location.origin !== 'https://note.youdao.com' || location.pathname !== '/web/' ||
      location.hash.split('?')[0] !== expectedRoute) return null;
  const frames = [...document.querySelectorAll('iframe')].filter(frame => {
    try {
      const rect = frame.getBoundingClientRect();
      const doc = frame.contentDocument;
      return rect.width && rect.height && rect.right > 0 && rect.bottom > 0 && rect.left < innerWidth &&
        rect.top < innerHeight && (!frame.checkVisibility || frame.checkVisibility({ checkOpacity: true, checkVisibilityCSS: true })) &&
        doc?.location.origin === location.origin && /^\/excalidraw\/(?:index\.html)?$/i.test(doc.location.pathname) &&
        doc.querySelector('canvas.excalidraw__canvas');
    } catch { return false; }
  });
  if (frames.length !== 1) return null;
  const raw = frames[0].contentWindow.editorApi?.getContent?.();
  return typeof raw === 'string' && raw.length <= 12 * 1024 * 1024 ? raw : null;
}
async function exportBoard(tab, note) {
  const url = new URL(tab.url), route = url.hash.split('?')[0];
  if (url.origin !== 'https://note.youdao.com' || url.pathname !== '/web/' ||
      !/^#\/file\/[\w-]+\/excalidraw\/[\w-]+\/?$/i.test(route)) return note;
  try {
    const [frame] = await webext.scripting.executeScript({
      target: { tabId: tab.id }, world: 'MAIN', func: currentBoard, args: [route],
    });
    // Treat the result as untrusted data, never as code, HTML or a URL.
    const raw = frame?.result;
    if (typeof raw !== 'string' || new TextEncoder().encode(raw).length > 12 * 1024 * 1024) return note;
    const scene = JSON.parse(raw);
    if (scene?.type !== 'excalidraw' || !Array.isArray(scene.elements) ||
        !scene.elements.some(e => e && !e.isDeleted && Number.isFinite(e.x) && Number.isFinite(e.y))) return note;
    return { provider: 'youdao', url: url.origin + url.pathname + route, title: note.title || '有道白板',
      notebook: '', tags: [], parents: [], selection: false, missing: 0, html: '', board: raw };
  } catch { return note; } // A browser without page-world support can still take a PNG.
}
async function readNoteTab(tab, activeClick = false) {
  const provider = sourceOf(tab.url);
  if (!provider || tab.id == null) return { error: openNoteHint };
  try {
    const frames = await webext.scripting.executeScript({
      target: { tabId: tab.id }, func: captureNote, args: [provider, noteHosts[provider]],
    });
    const note = frames[0]?.result;
    if (provider === 'youdao' && (note?.whiteboard || note?.boardCanvas)) return exportBoard(tab, note);
    if (note?.error || (note?.provider === provider && sourceOf(note.url) === provider && typeof note.html === 'string')) return note;
  } catch {
    // A toolbar invocation during navigation can precede activeTab becoming
    // available to scripting. Retry once on the same page with the same grant.
    if (activeClick) {
      await new Promise(resolve => setTimeout(resolve, 180));
      const current = await webext.tabs.get(tab.id).catch(() => null);
      if (current?.url === tab.url) return readNoteTab(current);
    }
  }
  return { error: '无法访问该页面，请允许访问当前网站，并在笔记加载完成后重试。' };
}

// The worker may terminate before the editor loads. Persist each clip before
// waking the editor. Remove it only in the transaction saving the new workspace.
function transact(stores, mode, fn) {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open('woodbox-inbox', 1);
    req.onupgradeneeded = () => {
      req.result.createObjectStore('pending', { autoIncrement: true });
      req.result.createObjectStore('library');
    };
    req.onerror = () => reject(req.error);
    req.onsuccess = () => {
      const db = req.result;
      try {
        const tx = db.transaction(stores, mode);
        let result;
        tx.oncomplete = () => resolve(result?.result);
        tx.onabort = () => reject(tx.error);
        result = fn(tx);
      } catch (err) { reject(err); }
      finally { db.close(); }
    };
  });
}
const enqueue = note => transact(['pending'], 'readwrite', tx => tx.objectStore('pending').add(note));
const readWorkspace = () => transact(['library'], 'readonly', tx => tx.objectStore('library').get('current'));
const nextNote = () => transact(['pending'], 'readonly', tx => tx.objectStore('pending').openCursor());
function persistWorkspace(ws, key) {
  return transact(['library', 'pending'], 'readwrite', tx => {
    tx.objectStore('library').put(ws, 'current');
    if (key != null) tx.objectStore('pending').delete(key);
  });
}
