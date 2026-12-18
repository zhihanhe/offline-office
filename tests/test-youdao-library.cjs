/* Opt-in, anonymous fixtures. The browser is never connected to a real account.
   Pre-grant Youdao on a disposable copy of the released Chromium ZIP. */
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { pathToFileURL } = require('node:url');
const { execFileSync } = require('node:child_process');
const { createHash } = require('node:crypto');
const { chromium, webkit } = require('playwright');
const safari = process.argv.includes('--webkit');
const dir = fs.mkdtempSync(path.join(__dirname, '.run-'));
const origin = 'https://note.youdao.com';
const sample = require('./import-samples.json').find(s => s.path === 'test/test.note');
function fixture(name, sha256) {
  let file = path.join(dir, name);
  if (process.env.WHOLE_DIR) file = path.join(process.env.WHOLE_DIR, name);
  else if (process.argv.includes('--fetch')) {
    const uri = 'https://raw.githubusercontent.com/' + sample.repo + '/' + sample.ref + '/test/' + name;
    execFileSync('curl', ['-fsSL', '--proto', '=https', '--retry', '2', '--max-time', '30', uri, '-o', file]);
  } else throw Error('Set WHOLE_DIR or pass --fetch for the pinned public samples');
  const raw = fs.readFileSync(file);
  assert.equal(createHash('sha256').update(raw).digest('hex'), sha256);
  return raw;
}
const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M/wHwAF/gL+XyV55QAAAABJRU5ErkJggg==', 'base64');
const pdf = Buffer.from('%PDF-1.4\nFictional test file\n%%EOF');
const ref = id => origin + '/yws/res/8/' + id + '?cstk=DO_NOT_SAVE';
const file = (id, name, extra = {}, resources = []) => ({
  fileEntry: { id, name, dir: false, version: 8, tags: '资料,春季', ...extra },
  fileMeta: { resources, private: 'DO_NOT_SAVE' },
});
const folder = (id, name) => file(id, name, { dir: true });
const pages = {
  ROOT: [folder('work', '工作'), folder('empty', '空文件夹'), file('x', '文档.note'),
    file('locked', '上锁.note', { entryProps: { encrypted: 'true' } }), file('gone', '已删除', { deleted: true })],
  work: [folder('trip', '旅行'), file('j', '文档.note'), file('failed', '无权访问.note')],
  trip: [file('asset', '行程单.note', {}, [{ resourceId: 'att', name: '票据.pdf', version: 8 },
    { resourceId: 'side', name: '额外附件.txt', version: 8 }]), file('markdown', '计划.md'),
    file('binary', '资料.pdf'), file('xml', '清单.note'), file('bad', '外部图片.note')],
  empty: [],
};
const note = rows => JSON.stringify({ 2: '1', __compress__: true, 5: rows });
const para = text => ({ 5: [{ 2: '2', 7: [{ 8: text }] }] });
const entries = {
  asset: note([para('核对原件'), { 6: 'a', 4: { fn: '票据.pdf', re: ref('att') } },
    { 6: 'im', 4: { fn: '车站.png', u: ref('photo') } }]),
  markdown: '# 路线\n[车票.pdf](' + ref('att') + ')',
  xml: '<note xmlns="http://note.youdao.com" schema-version="1.0.3"><body><para><text>第一天</text></para>' +
    '<attach><filename>清单.pdf</filename><resource>' + ref('att') + '</resource></attach></body></note>',
  binary: pdf,
  bad: note([{ 6: 'im', 4: { u: 'https://example.org/private.png?secret=DO_NOT_SAVE' } },
    { 6: 'a', 4: { fn: '丢失.pdf', re: ref('missing') } },
    { 6: 'im', 4: { u: origin + '/yws/api/personal/file?method=delete' } }]),
};
async function run() {
  entries.j = fixture('test.json', 'c63107610a74531ff2d21a4205dd86b541875a3bf91cec09f0769e4d2728d004');
  entries.x = fixture('test.note', sample.sha256);
  const ext = path.join(dir, 'extension');
  const downloads = process.env.ZIP_DIR || path.join(__dirname, '../downloads');
  const prefix = safari ? 'xiaomuxiang-safari-' : 'xiaomuxiang-chromium-';
  const archive = fs.readdirSync(downloads).filter(n => n.startsWith(prefix) && n.endsWith('.zip')).sort().at(-1);
  execFileSync('unzip', ['-q', path.join(downloads, archive), '-d', ext]);
  const config = path.join(ext, 'manifest.json');
  const m = JSON.parse(fs.readFileSync(config));
  assert.deepEqual(m.permissions, ['activeTab', 'scripting']);
  assert.ok(!m.host_permissions && !m.content_scripts);
  m.host_permissions = m.optional_host_permissions.filter(s => s.includes('youdao'));
  m.optional_host_permissions = m.optional_host_permissions.filter(s => !s.includes('youdao'));
  fs.writeFileSync(config, JSON.stringify(m));
  const ctx = safari ? await (await webkit.launch()).newContext() : await chromium.launchPersistentContext('', {
    executablePath: process.env.EXT_BROWSER || chromium.executablePath(), headless: true,
    ignoreDefaultArgs: ['--disable-extensions'],
    args: ['--enable-unsafe-extension-debugging', '--disable-extensions-except=' + ext, '--load-extension=' + ext],
  });
  const violations = [], requested = [];
  let mode = 'normal', lib;
  try {
    ctx.setDefaultTimeout(13000);
    ctx.on('page', page => page.on('pageerror', e => violations.push(e.message)));
    await ctx.route('**/*', async route => {
      const req = route.request(), url = new URL(req.url());
      if (!/^https?:/.test(url.protocol)) return route.continue();
      if (safari && url.origin === 'https://inbox.test' && /^\/[\w.-]+$/.test(url.pathname))
        return route.fulfill({ path: path.join(ext, url.pathname) });
      const reject = () => { violations.push(req.method() + ' ' + url.pathname); return route.abort(); };
      if (url.origin === 'https://box.test' && req.isNavigationRequest()) {
        return route.fulfill({ path: process.env.SITE_HTML || path.join(__dirname, '../offline-office.html'),
          contentType: 'text/html; charset=utf-8' });
      }
      if (url.origin !== origin || url.search.includes('DO_NOT_SAVE')) return reject();
      if (url.pathname === '/web/') return route.fulfill({ contentType: 'text/html', body: '<article>DO_NOT_SAVE</article>' });
      const method = url.searchParams.get('method'), form = new URLSearchParams(req.postData());
      const post = req.method() === 'POST';
      requested.push(url.pathname + ':' + (method || '') + ':' + (form.get('fileId') || ''));
      if (method && (url.searchParams.get('cstk') !== 'SYNTHETIC' || post && form.get('cstk') !== 'SYNTHETIC')) return reject();
      if (method === 'getByPath' && post && form.get('path') === '/' && form.get('purge') === 'false') {
        if (mode === 'expired') return route.fulfill({ status: 401 });
        return route.fulfill({ json: { fileEntry: { id: 'ROOT' } } });
      }
      const list = /^\/yws\/api\/personal\/file\/(\w+)$/.exec(url.pathname);
      if (list && method === 'listPageByParentId' && !post && Object.hasOwn(pages, list[1])) {
        const all = mode === 'many' ? Array.from({ length: 31 }, (_, i) => file('p' + i, '旅行清单-' + i + '.note')) :
          mode === 'slow' ? [file('a1', '第一篇.note'), file('a2', '第二篇.note')] : pages[list[1]];
        const last = url.searchParams.get('lastId');
        const offset = all.findIndex(e => e.fileEntry.id === last) + 1;
        return route.fulfill({ json: { entries: all.slice(offset, offset + 2), count: all.length } });
      }
      if (method === 'download' && post && url.pathname === '/yws/api/personal/sync') {
        const id = form.get('fileId');
        if (id === 'failed') return route.fulfill({ status: 403 });
        if (mode === 'slow' || mode === 'many') {
          if (id === 'a2') await new Promise(resolve => setTimeout(resolve, 650));
          return route.fulfill({ body: note([para(id)]), contentType: 'application/json' });
        }
        if (!Object.hasOwn(entries, id)) return reject();
        return route.fulfill({ contentType: 'application/octet-stream', body: entries[id] });
      }
      if (!post && !url.search && url.pathname.startsWith('/yws/res/8/')) {
        const id = url.pathname.split('/').at(-1);
        if (id === 'missing') return route.fulfill({ status: 404 });
        const data = { photo: png, att: pdf, side: Buffer.from('local') }[id];
        if (data) return route.fulfill({ body: data, contentType: id === 'photo' ? 'image/png' : 'application/octet-stream' });
      }
      return reject();
    });
    const source = await ctx.newPage();
    await source.goto(origin + '/web/');
    lib = await ctx.newPage();
    if (safari) {
      // Only mock Safari's extension transport. The Youdao reader itself
      // runs inside the WebKit fixture, including its Cookie Store API.
      const script = fs.readFileSync(path.join(ext, 'youdao-read.js'), 'utf8');
      await lib.exposeFunction('sendRequest', args => source.evaluate('(' + script + ')(' + JSON.stringify(args[0]) + ')'));
      await lib.addInitScript(() => {
        window.browser = {
          runtime: { id: 'test', onMessage: { addListener(fn) { window.wake = fn; } } },
          tabs: { getCurrent: async () => ({ id: 1 }), query: async () => [{ id: 2 }] },
          permissions: { getAll: async () => ({ origins: [] }), request: async () => true, remove: async () => true },
          scripting: { executeScript: async ({ args }) => [{ result: await window.sendRequest(args) }] },
        };
      });
      await lib.goto('https://inbox.test/library.html');
    } else {
      const worker = ctx.serviceWorkers()[0] || await ctx.waitForEvent('serviceworker');
      await lib.goto('chrome-extension://' + new URL(worker.url()).hostname + '/library.html');
    }
    const open = () => lib.getByRole('button', { name: '从网页迁移', exact: true }).click();
    const start = () => lib.getByRole('button', { name: '一键迁移有道全库' }).click();
    const close = () => lib.locator('dialog').getByRole('button', { name: '关闭' }).click();
    const status = text => lib.locator('dialog [role=status]').getByText(text).waitFor();
    const docs = () => lib.evaluate(() => Zen.state.ws.docs);
    await open();
    assert.deepEqual(requested, []);
    await start();
    await status(/请先在同一窗口登录/);
    assert.deepEqual(requested, []);
    await ctx.addCookies([{ url: origin, name: 'YNOTE_CSTK', value: 'SYNTHETIC', secure: true }]);
    mode = 'expired';
    await start();
    await status(/请先在同一窗口登录/);
    assert.deepEqual(await docs(), []);
    mode = 'normal';
    await start();
    await status(/迁移结束/);
    const result = await docs();
    console.log(ctx.browser().version(), await lib.locator('.yd-counts').innerText());
    assert.equal(result.length, 7);
    assert.doesNotMatch(JSON.stringify(result), /SYNTHETIC|DO_NOT_SAVE/);
    const byId = id => result.find(d => d.note.youdao.id === id);
    assert.ok(byId('j').blocks.some(b => b.kind === 'h1' && b.text === '一级标题'));
    assert.ok(byId('x').blocks.some(b => b.kind === 'h1' && b.text === '一级标题'));
    assert.notEqual(byId('j').name, byId('x').name);
    assert.deepEqual(byId('asset').note.youdao.parents, ['ROOT', 'work', 'trip']);
    assert.deepEqual(byId('asset').note.tags, ['资料', '春季']);
    assert.equal(byId('asset').importSource.path, '有道云笔记/我的文件夹/工作/旅行/行程单.note');
    const bytes = n => Buffer.from(n.data, 'base64');
    assert.deepEqual(byId('asset').note.attachments.map(a => a.name), ['票据.pdf', '车站.png', '额外附件.txt']);
    assert.deepEqual(byId('asset').note.attachments.map(bytes), [pdf, png, Buffer.from('local')]);
    for (const id of ['xml', 'markdown', 'binary']) assert.deepEqual(bytes(byId(id).note.attachments[0]), pdf);
    assert.ok(byId('bad').note.youdao.issues.length);
    assert.match(await lib.locator('dialog ol').innerText(), /没有读取权限/);
    const event = lib.waitForEvent('download');
    await lib.getByRole('button', { name: '保存迁移报告' }).click();
    const report = JSON.parse(fs.readFileSync(await (await event).path(), 'utf8'));
    assert.equal(report.folders, 4);
    assert.equal(report.failed, 1);
    assert.equal(report.skipped, 1);
    assert.equal(report.excluded, 1);
    assert.doesNotMatch(JSON.stringify(report), /DO_NOT_SAVE|SYNTHETIC/);
    if (process.env.WHOLE_SCREEN) await lib.screenshot({ path: process.env.WHOLE_SCREEN + '-report.png' });
    await close();
    await lib.locator('.yd-tree').getByRole('button', { name: '空文件夹', exact: true }).click();
    assert.equal(await lib.locator('.doc-row').count(), 0);
    await lib.locator('.yd-tree').getByRole('button', { name: '旅行', exact: true }).click();
    assert.equal(await lib.locator('.doc-row').count(), 5);
    await lib.locator('.doc-row').filter({ hasText: '行程单' }).click();
    if (process.env.WHOLE_SCREEN) await lib.screenshot({ path: process.env.WHOLE_SCREEN + '-tree.png' });
    await lib.evaluate(() => { Zen.currentDoc().name = '本机修订'; Zen.markDirty(); });
    await lib.waitForFunction(() => !Zen.state.dirty);
    await open(); requested.length = 0;
    await start(); await status(/迁移结束/);
    assert.equal((await docs()).length, 7);
    assert.equal(requested.filter(q => q.endsWith(':asset')).length, 0);
    assert.ok((await docs()).some(d => d.name === '本机修订'));
    await close(); await lib.reload();
    await lib.locator('.yd-tree').waitFor();
    const saved = path.join(dir, 'offline.html');
    fs.writeFileSync(saved, await lib.evaluate(() => Zen.buildFileString()));
    const offline = await ctx.newPage();
    await offline.goto(pathToFileURL(saved).href);
    await offline.locator('.yd-tree').waitFor();
    assert.deepEqual(await offline.evaluate(() => Zen.state.ws.docs), await docs());
    assert.equal(await offline.locator('.yd-tree .nav-item').count(), 4);
    await lib.bringToFront();
    mode = 'slow';
    await open();
    await start();
    await lib.getByText(/我的文件夹 .* 第二篇.note/).waitFor();
    await lib.getByRole('button', { name: '停止采集' }).click();
    await status(/已停止/);
    assert.equal((await docs()).length, 8);
    assert.ok((await docs()).some(d => d.name === '第一篇'));
    assert.ok(!(await docs()).some(d => d.name === '第二篇'));
    await lib.reload();
    await lib.locator('.yd-tree').waitFor();
    assert.equal((await docs()).length, 8);
    mode = 'many';
    await open();
    await start();
    await status(/迁移完成/);
    const many = await docs();
    assert.equal(many.length, 39);
    assert.equal(new Set(many.map(d => d.note.youdao.id)).size, 39);
    await lib.reload();
    await lib.locator('.yd-tree').waitFor();
    assert.deepEqual(await docs(), many);
    assert.equal(source.url(), origin + '/web/');
    if (process.argv.includes('--target')) {
      mode = 'normal';
      await require('./extension-target.cjs').run({ ctx, lib, ext, safari, start, source, byId });
    }
    assert.deepEqual(violations, []);
    console.log('PASS library: auth, pagination, folder tree, file bytes, locks, errors, report, deduplication, local edits and offline persistence');
  } catch (e) {
    console.error(violations, requested.slice(-6));
    if (lib) console.error((await lib.locator('body').innerText({ timeout: 500 }).catch(() => '')).slice(-530));
    throw e;
  } finally { if (safari) await ctx.browser().close(); else await ctx.close(); }
}
run().catch(e => { console.error(e); process.exitCode = 1; }).finally(() => fs.rmSync(dir, { recursive: true, force: true }));
