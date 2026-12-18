/* Runs only in the isolated world of the selected Youdao tab. All requests
   are read-only and use fixed endpoints on that tab's origin. */
async function readYoudao(request) {
  if (location.origin !== 'https://note.youdao.com' || !location.pathname.startsWith('/web/'))
    return { error: 'page' };
  const valid = id => typeof id === 'string' && /^[\w-]{1,160}$/.test(id);
  const { op, id, version, last, job } = request;
  if (!valid(job) || (op !== 'root' && globalThis.woodboxRead !== job)) return { error: 'page' };
  if (op === 'end') { delete globalThis.woodboxRead; return { done: true }; }
  if (op === 'root') globalThis.woodboxRead = job;
  else if (!valid(id)) return { error: 'page' };
  const root = op === 'root' || op === 'verify';
  const api = '/yws/api/personal/';
  const limit = 24 * 1024 * 1024;
  let route, method, params, form;
  if (root) {
    route = 'file'; method = 'getByPath';
    form = { path: '/', entire: 'true', purge: 'false' };
  } else if (op === 'list') {
    route = 'file/' + id; method = 'listPageByParentId';
    params = { all: 'true', f: 'true', len: '100', sort: '1', isReverse: 'false' };
    if (valid(last)) params.lastId = last;
  } else if (op === 'children') {
    route = 'file/' + id; method = 'listEntireByParentId';
    form = { fileId: id, dirOnly: 'false', f: 'true' };
  } else if (op === 'file') {
    route = 'sync'; method = 'download';
    form = { fileId: id, version: Number.isSafeInteger(version) && version > 0 ? version : -1 };
    if (request.convert) Object.assign(form, { convert: 'true', editorType: '1', editorVersion: 'new-json-editor' });
  } else if (op === 'resource') {
    route = 'resource/' + id; method = 'getResource';
  } else return { error: 'page' };
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 30000);
  try {
    // Session cookies stay under browser control. No cookie value or signed
    // resource URL is sent to the extension or a receiving workspace.
    if (!globalThis.cookieStore?.get) return { error: 'browser' };
    const csrf = (await cookieStore.get('YNOTE_CSTK'))?.value;
    if (!csrf) return { error: 'login' };
    const url = new URL(api + route, location.origin);
    if (op === 'resource' && Number.isSafeInteger(version) && version >= 0) {
      url.pathname = '/yws/res/' + version + '/' + id;
    } else {
      url.search = new URLSearchParams({ method, ...params, keyfrom: 'web', sev: 'j1', cstk: csrf });
    }
    const reply = await fetch(url, {
      method: form ? 'POST' : 'GET', body: form ? new URLSearchParams({ ...form, cstk: csrf }) : undefined,
      mode: 'same-origin', credentials: 'same-origin', cache: 'no-store', referrerPolicy: 'no-referrer',
      redirect: 'error', signal: controller.signal,
    });
    if (!reply.ok) return { error: ({ 401: 'login', 403: 'denied', 404: 'missing', 429: 'rate' })[reply.status] || 'server' };
    let mime = (reply.headers.get('content-type') || '').split(';')[0].toLowerCase().trim();
    if (Number(reply.headers.get('content-length')) > limit) return { error: 'large' };
    const stream = reply.body?.getReader(), parts = [];
    let size = 0;
    if (!stream) return { error: 'empty' };
    for (;;) {
      const { done, value } = await stream.read();
      if (done) break;
      size += value.byteLength;
      if (size > limit) { await stream.cancel(); return { error: 'large' }; }
      parts.push(value);
    }
    if (!size) return { error: 'empty' };
    const blob = new Blob(parts);
    const head = (await blob.slice(0, 2048).text()).trimStart();
    const html = mime === 'text/html' || mime === 'application/xhtml+xml';
    // A MIME label by itself does not mean that the session has expired.
    // Never render an HTML challenge or treat it as a note or attachment.
    if (/^(?:<!doctype\s+html\b|<(?:html|head|body|script|form|meta|title)\b)/i.test(head))
      return { error: root ? 'login' : 'html' };
    const errorResponse = data => (data?.errorCode && data.errorCode !== '0') || data?.error ||
      (data?.code && data.code !== '0' && data?.message);
    if (root || op === 'list' || op === 'children') {
      let data;
      try { data = JSON.parse(await blob.text()); } catch { return { error: html ? 'login' : 'format' }; }
      if (errorResponse(data)) return { error: 'server' };
      const count = n => Number.isSafeInteger(n) && n >= 0 ? n : null;
      if (root) return valid(data?.fileEntry?.id)
        ? { id: data.fileEntry.id, fileNum: count(data.fileEntry.fileNum), dirNum: count(data.fileEntry.dirNum) }
        : { error: 'format' };
      const rows = op === 'children' && Array.isArray(data) ? data : data?.entries;
      if (!Array.isArray(rows)) return { error: 'format' };
      const yes = v => v === true || v === 1 || v === 'true' || v === '1';
      const entries = rows.map(entry => {
        const f = entry?.fileEntry;
        if (!valid(f?.id) || typeof f.name !== 'string' || typeof f.dir !== 'boolean') return null;
        const resources = entry.fileMeta?.resources;
        const ignore = f.id === 'HUBDIR' ? '系统目录' :
          yes(f.deleted) || yes(f.erased) ? '已删除' :
          f.public_key || f.entryProps?.public_key || (f.dir && f.name === '接收到的分享' && f.domain === 0)
            ? '分享区内容' : '';
        return {
          id: f.id, name: f.name, dir: f.dir, domain: f.domain, version: f.version,
          fileNum: count(f.fileNum), dirNum: count(f.dirNum), ignore,
          locked: yes(f.encrypted) || yes(f.entryProps?.encrypted) || yes(entry.otherProp?.inEncryptedFolder),
          tags: typeof f.tags === 'string' ? f.tags.split(',') : [],
          created: f.createTimeForSort || f.createTime, updated: f.modifyTimeForSort || f.modifyTime,
          resources: Array.isArray(resources) ? resources.map(r => ({
            id: r?.resourceId, version: r?.version, name: r?.fileName || r?.name,
          })) : [],
        };
      });
      return { entries, count: count(data.count) };
    }
    let data;
    if (head.startsWith('{') && (html || size < 1048576)) {
      try { data = JSON.parse(await blob.text()); } catch {}
      if (errorResponse(data)) return { error: 'server' };
    }
    if (html) {
      const note = data?.document || data?.[1] || data;
      const bulb = (String(note?.[2]) === '1' && Array.isArray(note?.[5])) ||
        (note?.type === 'document' && Array.isArray(note.nodes));
      const board = data?.type === 'excalidraw' && Array.isArray(data.elements);
      const xml = /^(?:<\?xml[^>]*>\s*)?<note(?:\s|>)/i.test(head);
      const bytes = new Uint8Array(await blob.slice(0, 8).arrayBuffer());
      const binary = head.startsWith('%PDF-') || (bytes[0] === 137 && head.slice(1, 4) === 'PNG') ||
        (bytes[0] === 255 && bytes[1] === 216 && bytes[2] === 255);
      if (!bulb && !board && !xml && !binary) return { error: 'html' };
      mime = xml ? 'application/xml' : binary ? 'application/octet-stream' : 'application/json';
    }
    const encoded = await new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(reader.result.split(',')[1]);
      reader.onerror = reject;
      reader.readAsDataURL(blob);
    });
    return { data: encoded, size, mime };
  } catch { return { error: controller.signal.aborted ? 'timeout' : 'network' }; }
  finally { clearTimeout(timer); }
}
