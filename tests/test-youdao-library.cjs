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
const fresh = process.argv.includes('--three');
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
  if (fresh) {
    pages.ROOT = [file('x', '第一篇.note', { domain: 0 }), file('j', '第二篇.note', { domain: 0 }),
      file('board', '白板.excalidraw', { domain: 1 })];
    entries.board = JSON.stringify({ type: 'excalidraw', version: 2, elements: [
      { id: 'box', type: 'rectangle', x: -380, y: -80, width: 180, height: 236, boundElements: [{ type: 'text', id: 'text' }] },
      { id: 'text', type: 'text', text: '草稿', x: -320, y: 22, width: 60, height: 30, fontSize: 24, containerId: 'box', textAlign: 'center' },
      { id: 'ball', type: 'ellipse', x: -45, y: -30, width: 200, height: 180, strokeWidth: 4 },
      { id: 'deleted', type: 'rectangle', x: 99000, y: 99000, width: 100, height: 200, isDeleted: true },
    ], appState: { viewBackgroundColor: '#fff' }, files: {} });
  }
  const ext = path.join(dir, 'extension');
  const legacy = fresh && process.env.CASE === 'upgrade';
  const downloads = legacy ? path.join(__dirname, '../downloads') : process.env.ZIP_DIR || path.join(__dirname, '../downloads');
  const prefix = safari ? 'xiaomuxiang-safari-' : 'xiaomuxiang-chromium-';
  const archive = legacy ? prefix + '1.2.1.zip' : fs.readdirSync(downloads).filter(n => n.startsWith(prefix) && n.endsWith('.zip')).sort().at(-1);
  execFileSync('unzip', ['-q', path.join(downloads, archive), '-d', ext]);
  // Seed the real old site's database using its original HTML and old MV3 package.
  let oldSite = legacy && JSON.parse(fs.readFileSync(path.join(ext, 'template.js'), 'utf8')
    .trim().slice('window.__ZEN_SRC__ = '.length, -1));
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
        if (oldSite) return route.fulfill({ body: oldSite, contentType: 'text/html; charset=utf-8' });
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
        if (requested.some(item => item.endsWith('download:x'))) {
          if (mode === 'timeout') return route.fulfill({ status: 401 });
          if (mode === 'switched') return route.fulfill({ json: { fileEntry: { id: 'OTHER' } } });
        }
        return route.fulfill({ json: { fileEntry: { id: 'ROOT', ...(fresh ? { fileNum: 3 } : {}) } } });
      }
      const list = /^\/yws\/api\/personal\/file\/(\w+)$/.exec(url.pathname);
      if (list && method === 'listEntireByParentId' && post && Object.hasOwn(pages, list[1])) {
        assert.equal(form.get('fileId'), list[1]);
        assert.equal(form.get('dirOnly'), 'false');
        return route.fulfill({ json: pages[list[1]] });
      }
      if (list && method === 'listPageByParentId' && !post && Object.hasOwn(pages, list[1])) {
        if (mode === 'short') return route.fulfill({ json: { entries: pages.ROOT.slice(0, 1), count: 1 } });
        const all = mode === 'many' ? Array.from({ length: 31 }, (_, i) => file('p' + i, '旅行清单-' + i + '.note')) :
          mode === 'slow' ? [file('a1', '第一篇.note'), file('a2', '第二篇.note')] : pages[list[1]];
        const last = url.searchParams.get('lastId');
        const offset = all.findIndex(e => e.fileEntry.id === last) + 1;
        return route.fulfill({ json: { entries: all.slice(offset, offset + 2), count: all.length } });
      }
      if (method === 'download' && post && url.pathname === '/yws/api/personal/sync') {
        const id = form.get('fileId');
        if (fresh) {
          if (['timeout', 'denied', 'switched'].includes(mode) && id === 'x') return route.fulfill({ status: 401 });
          if (mode === 'retry' && id !== 'board') return route.fulfill({ status: 401 });
          if (mode === 'html' && id === 'j') return route.fulfill({ contentType: 'text/html', body:
            '<!doctype html><html><form><input type=password>DO_NOT_SAVE</form></html>' });
          if (mode === 'short' && id === 'j') return route.fulfill({ json: { document: { type: 'document',
            nodes: [{ type: 'block', name: 'paragraph', nodes: [{ type: 'text', leaves: [{ text: '补全正文' }] }] }] } } });
          assert.ok(Object.hasOwn(entries, id));
          return route.fulfill({ contentType: 'text/html; charset=UTF-8', body: entries[id] });
        }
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
    if (fresh) {
      if (safari) throw Error('--three uses the Chromium toolbar');
      const worker = ctx.serviceWorkers()[0] || await ctx.waitForEvent('serviceworker');
      const id = new URL(worker.url()).hostname;
      const cdp = await ctx.browser().newBrowserCDPSession();
      const target = await ctx.newPage();
      const root = 'https://box.test/';
      const openTarget = async () => {
        await target.bringToFront();
        const { targetInfos } = await cdp.send('Target.getTargets', { filter: [{ type: 'tab' }] });
        const targetId = targetInfos.find(t => t.url === target.url()).targetId;
        const created = !lib && ctx.waitForEvent('page');
        await cdp.send('Extensions.triggerAction', { id, targetId });
        if (created) lib = await created;
        await lib.locator('.box-destination code').filter({ hasText: target.url() }).waitFor();
      };
      await ctx.addCookies([{ url: origin, name: 'YNOTE_CSTK', value: 'SYNTHETIC', secure: true }]);
      mode = process.env.CASE || 'normal';
      await target.goto(root + '?extensions=youdao#d=d-guide');
      await target.locator('.library-nav').waitFor();
      await openTarget();
      assert.equal(await lib.getByRole('button', { name: '导入收件箱已有笔记' }).isVisible(), false);
      assert.deepEqual(requested, []);
      const migrate = async () => {
        await lib.getByRole('button', { name: '一键迁移有道全库', exact: true }).click();
        await lib.waitForFunction(() => !document.querySelector('dialog[aria-busy=true]') &&
          document.querySelector('.yd-counts')?.textContent);
        console.log(mode, (await lib.locator('dialog [role=status]').innerText()),
          await lib.locator('.yd-counts').innerText(), await lib.locator('.delivery-status').innerText());
      };
      await migrate();
      if (mode === 'retry') {
        assert.match(await lib.locator('.yd-counts').innerText(), /发现 3.*新增 1.*失败 2.*未处理 0/);
        assert.match(await lib.locator('.delivery-status').innerText(), /目标页新增 1 篇/);
        mode = 'recovered';
        await migrate();
        assert.match(await lib.locator('.yd-counts').innerText(), /发现 3.*新增 2.*重复 1.*失败 0/);
        assert.match(await lib.locator('.delivery-status').innerText(), /目标页新增 2 篇.*重复 1 篇/);
      }
      const docs = await lib.evaluate(() => Zen.state.ws.docs);
      const interrupted = ['timeout', 'switched'].includes(mode);
      const expected = interrupted ? 0 : ['denied', 'html'].includes(mode) ? 2 : 3;
      assert.equal(docs.length, expected);
      assert.equal(await lib.locator('.yd-results li').count(), 3);
      assert.match(await lib.locator('.yd-results summary').innerText(), new RegExp(expected + ' / 3'));
      if (mode === 'denied' || mode === 'html') {
        assert.equal(await lib.locator('.yd-results li').filter({ hasText: '失败' }).count(), 1);
        assert.equal(await lib.locator('.yd-results li').filter({ hasText: '新增' }).count(), 2);
        assert.ok(await lib.locator('.yd-results').evaluate(el => el.open));
      }
      assert.doesNotMatch(JSON.stringify(docs), /DO_NOT_SAVE|SYNTHETIC/);
      if (interrupted) {
        assert.match(await lib.locator('dialog [role=status]').innerText(), mode === 'timeout' ? /登录已失效/ : /账号已切换/);
        assert.equal(requested.filter(item => item.includes('download:')).length, 1);
        assert.match(await lib.locator('.yd-counts').innerText(), /发现 3.*失败 1.*未处理 2/);
      } else {
        const board = docs.find(d => d.note.youdao.id === 'board');
        assert.equal(Buffer.from(board.note.attachments[0].data, 'base64').toString(), entries.board);
        assert.ok(board.note.youdao.original);
        if (!legacy && mode !== 'recovered') assert.match(await lib.locator('.yd-counts').innerText(), /白板 1.*仅存原件 0/);
        if (mode === 'short') assert.ok(docs.find(d => d.note.youdao.id === 'j').blocks.some(b => b.text === '补全正文'));
        if (mode === 'normal') {
          assert.ok(docs.filter(d => d.note.youdao.id !== 'board').every(d => d.blocks.some(b => b.text === '一级标题')));
          await migrate();
          assert.match(await lib.locator('.yd-counts').innerText(), /新增 0.*重复 3/);
        }
        await target.goto(root + '#d=d-guide');
        await target.locator('.yd-tree').waitFor();
        const output = await target.evaluate(() => Zen.state.ws.docs.filter(d => d.note?.youdao));
        assert.equal(output.length,expected);
        assert.equal(target.url(), root + '#d=d-guide');
        assert.doesNotMatch(JSON.stringify(output),/DO_NOT_SAVE|SYNTHETIC/);
        if (legacy) {
          const openBoard = async () => {
            await target.locator('.doc-row').filter({ hasText: '白板.excalidraw' }).first().click();
            await target.locator('.note-heading').filter({ hasText: '白板.excalidraw' }).waitFor();
          };
          await openBoard();
          await target.waitForFunction(() => location.hash === '#d=' + Zen.currentDoc().id);
          assert.equal(await target.locator('.board-view').count(), 0);
          const issued = requested.length;
          oldSite = '';
          await target.reload();
          await target.locator('.board-view').waitFor();
          assert.match(await target.locator('.board-bar').innerText(), /3 个元素/);
          if (process.env.PREVIEW_SCREEN) await target.screenshot({ path: process.env.PREVIEW_SCREEN });
          const edit = () => target.getByRole('button', { name: '编辑白板', exact: true }).click();
          await edit();
          const stage = target.locator('.board-stage canvas');
          const box = await stage.boundingBox();
          const camera = await stage.evaluate((canvas, raw) => Zen.board.fit(
            JSON.parse(raw).elements.filter(e => !e.isDeleted), canvas.clientWidth, canvas.clientHeight
          ), entries.board);
          const position = (x,y) => [box.x + camera.x + x * camera.z, box.y + camera.y + y * camera.z];
          await target.mouse.move(...position(-350, -70));
          await target.mouse.down();
          await target.mouse.move(...position(-370, -50), { steps: 4 });
          await target.mouse.up();
          await target.mouse.dblclick(...position(-300, 40));
          const text = target.locator('.board-stage textarea');
          assert.equal(await text.inputValue(), '草稿');
          await text.fill('定稿');
          await text.press('Enter');
          await target.getByRole('button', {name:'保存白板'}).click();
          await target.waitForFunction(() => Zen.state.saveStatus.includes('已存到本浏览器'));
          await target.reload();
          await target.locator('.board-view').waitFor();
          const current = await target.evaluate(() => Zen.currentDoc().note.attachments[0]);
          assert.equal(Buffer.from(current.data, 'base64').toString(), entries.board);
          const [rectangle, label, ellipse, deleted] = current.boardElements;
          assert.equal(label.text, '定稿');
          assert.equal(label.containerId, rectangle.id);
          assert.equal(label.x + label.width / 2, rectangle.x + rectangle.width / 2);
          assert.ok(Math.abs(rectangle.x + 400) < 1);
          assert.deepEqual(ellipse, JSON.parse(entries.board).elements[2]);
          assert.equal(deleted.isDeleted, true);
          assert.equal(requested.length, issued);
          await target.setViewportSize({ width: 360, height: 680 });
          if (await target.locator('.library-list').isVisible()) await openBoard();
          await edit();
          assert.ok(await target.locator('.board-editor').evaluate(d => d.scrollWidth === d.clientWidth && d.scrollHeight === d.clientHeight));
          await target.getByRole('button', { name: '取消', exact: true }).click();
          assert.ok(await target.evaluate(() => {
            const c = document.querySelector('.board-view canvas');
            return c.getBoundingClientRect().right <= innerWidth;
          }));
          console.log('PASS website upgrade with a stored 1.2.1 board, bound text, edits, reload, mobile and no source access');
        }
      }
      assert.deepEqual(violations, []);
      console.log('PASS fresh install, two notes and one board:', mode);
      return;
    }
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
    assert.match(await lib.locator('dialog > ol').innerText(), /没有读取权限/);
    const event = lib.waitForEvent('download');
    await lib.getByRole('button', { name: '保存迁移报告' }).click();
    const report = JSON.parse(fs.readFileSync(await (await event).path(), 'utf8'));
    assert.equal(report.folders, 4);
    assert.equal(report.failed, 1);
    assert.equal(report.skipped, 1);
    assert.equal(report.excluded, 1);
    assert.equal(report.items.length, report.found);
    assert.equal(report.items.filter(item => item.status === '新增').length, report.added);
    assert.equal(report.items.filter(item => item.status === '失败').length, 1);
    assert.equal(report.items.filter(item => item.status === '跳过').length, 1);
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
