/* Only serialized into the isolated world of the explicitly selected Youdao
   tab. There is deliberately no general URL, method or headers argument. */
async function readYoudao(request) {
  if (location.origin !== 'https://note.youdao.com' || !location.pathname.startsWith('/web/'))
    return { error: 'page' };
  const valid = id => typeof id === 'string' && /^[\w-]{1,160}$/.test(id);
  const { op, id, version, last, job } = request;
  const root = op === 'root';
  if (!valid(job) || (!root && (!valid(id) || globalThis.woodboxRead !== job))) return { error: 'page' };
  if (root) globalThis.woodboxRead = job; // a reload must not silently resume a previous run
  if (op === 'end') { delete globalThis.woodboxRead; return { done: true }; }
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
  } else if (op === 'file') {
    route = 'sync'; method = 'download';
    form = { fileId: id, version: Number.isSafeInteger(version) && version > 0 ? version : -1 };
    if (request.convert) Object.assign(form, { convert: 'true', editorType: '1' });
  } else if (op === 'resource') {
    route = 'resource/' + id; method = 'getResource';
  } else return { error: 'page' };
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 30000);
  try {
    // Request just the site's anti-CSRF value. Session cookies stay under
    // browser control. No cookie value or signed URL returns to the inbox.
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
    const mime = (reply.headers.get('content-type') || '').split(';')[0].toLowerCase().trim();
    if (mime === 'text/html') return { error: 'login' };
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
    const blob = new Blob(parts);
    if (root || op === 'list') {
      let data;
      try { data = JSON.parse(await blob.text()); } catch { return { error: 'format' }; }
      if (data?.errorCode || data?.error) return { error: 'server' };
      if (root) return valid(data?.fileEntry?.id) ? { id: data.fileEntry.id } : { error: 'format' };
      if (!Array.isArray(data?.entries)) return { error: 'format' };
      // Keep only file metadata. In particular do not copy share keys, signed
      // resource URLs, owner profiles or account details from the listing.
      const yes = v => v === true || v === 1 || v === 'true';
      const entries = data.entries.map(entry => {
        const f = entry?.fileEntry;
        if (!valid(f?.id) || typeof f.name !== 'string' || typeof f.dir !== 'boolean') return null;
        const resources = entry.fileMeta?.resources;
        return {
          id: f.id, name: f.name, dir: f.dir, domain: f.domain, version: f.version,
          ignore: f.id === 'HUBDIR' || yes(f.deleted) || yes(f.erased) || !!f.public_key ||
            (f.dir && f.name === '接收到的分享' && f.domain === 0),
          locked: yes(f.encrypted) || yes(f.entryProps?.encrypted),
          tags: typeof f.tags === 'string' ? f.tags.split(',') : [],
          created: f.createTimeForSort || f.createTime, updated: f.modifyTimeForSort || f.modifyTime,
          resources: Array.isArray(resources) ? resources.map(r => ({
            id: r?.resourceId, version: r?.version, name: r?.fileName || r?.name,
          })) : [],
        };
      });
      return { entries, count: Number.isSafeInteger(data.count) ? data.count : null };
    }
    if (!size) return { error: 'empty' };
    const head = (await blob.slice(0, 500).text()).trim();
    if (/^(?:<!doctype html|<html\b)/i.test(head)) return { error: 'login' };
    if (/^\{/.test(head) && size < 1048576) {
      let data;
      try { data = JSON.parse(await blob.text()); } catch {}
      if (data?.errorCode || data?.error || (data?.code && data?.message)) return { error: 'server' };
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
