// Exercise the actual pipe and local UI, with a synthetic HTTPS origin for
// every note and attachment. No live accounts, extension or real user profile.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { execFileSync } = require('node:child_process');
const { X509Certificate, createHash } = require('node:crypto');
const https = require('node:https');
const { chromium } = require('playwright');
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'woodbox-test-'));
const screenshot = process.env.LOCAL_SHOTS;
const root = process.env.LOCAL_DIR || path.resolve(__dirname, '../local-browser');
const mod = key => import(path.join(root, key + '.mjs'));

const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M/wHwAF/gL+XyV55QAAAABJRU5ErkJggg==', 'base64');
const whiteboard = JSON.stringify({ type: 'excalidraw', version: 2, elements: [
  { id: 'box', type: 'rectangle', x: 30, y: 10, width: 90, height: 120 },
  { id: 'ball', type: 'ellipse', x: 200, y: 50, width: 70, height: 40 },
], appState: {}, files: {} });
const row = (id, name, extra = {}, resources = []) => ({
  fileEntry: { id, name, version: 1, dir: false, tags: '读书,草稿', ...extra }, fileMeta: { resources },
});
const tree = {
  ROOT: [row('note1', '第一篇.note'), row('dir', '读书', { dir: true, fileNum: 2, dirNum: 0 })],
  dir: [row('note2', '第二篇.note', {}, [{ resourceId: 'pdf', name: '附件.pdf', version: 2 }]),
    row('board', '测试白板.excalidraw')],
};
const note = text => JSON.stringify({ 2: '1', 5: [{ 5: [{ 2: '2', 7: [{ 8: text }] }] }] });
const files = { note1: note('第一篇里的正文'), note2: note('第二篇里的正文'), board: whiteboard };
const yd = 'https://note.youdao.com/web/';
const tabURL = yd + '#/file/recent/excalidraw/board/';
const not = 'https://www.notion.so/Tasks-22222222222222222222222222222222';
let denied = false, permissionDenied = false;
const served = [];
function fixture(req, res) {
  const u = new URL(req.url, 'https://' + req.headers.host);
  const send = (type, body, status = 200) => {
    res.writeHead(status, { 'Content-Type': type, 'Cache-Control': 'public, max-age=400' });
    res.end(body);
  };
  const html = text => send('text/html; charset=utf-8', '<meta charset=utf-8>' + text);
  const json = data => send('application/json', JSON.stringify(data));
  if (u.host === 'note.youdao.com') {
    if (u.pathname === '/web/') {
      res.setHeader('Set-Cookie', 'YNOTE_CSTK=TEST_ONLY; Secure; Path=/; SameSite=Strict');
      return html('<title>我的测试白板</title><input type=text value="草稿.excalidraw"><iframe src="/excalidraw/index.html"></iframe>');
    }
    if (u.pathname === '/excalidraw/index.html') return html('<canvas class="excalidraw__canvas"></canvas>' +
      '<script>window.editorApi={getContent:()=>JSON.stringify(' + whiteboard + ')}</script>');
    if (u.pathname.startsWith('/yws/')) {
      served.push(u.pathname);
      if (u.pathname === '/yws/res/2/pdf') return send('application/pdf', '%PDF-1.4\nfixture\n%%EOF');
      const method = u.searchParams.get('method');
      if (u.searchParams.get('cstk') !== 'TEST_ONLY') return send('text/plain', '', 403);
      if (method === 'getByPath') return json({ fileEntry: { id: 'ROOT', fileNum: 1, dirNum: 1 } });
      if (method === 'listPageByParentId') {
        const entries = tree[u.pathname.split('/').at(-1)];
        return json({ entries, count: entries.length });
      }
      if (method === 'download') {
        let post = '';
        req.on('data', d => post += d);
        req.on('end', () => {
          const id = new URLSearchParams(post).get('fileId');
          if (denied && id === 'note2') return send('text/plain', '', 403);
          send('application/json', files[id]);
        });
        return;
      }
    }
  }
  if (u.host === 'www.evernote.com') return html('<title>书摘</title><h1 class="note-title">书摘</h1><div class="notebook-name">周末</div>' +
    '<div class="note-content">第一条摘录<img src="https://static.example.test/pic.png?secret=DO_NOT_SAVE" alt="封面">' +
    '<a href="https://example.test/book.pdf?secret=DO_NOT_SAVE" download>未加载.pdf</a><div hidden>DO_NOT_SAVE</div></div>');
  if (u.host === 'static.example.test') return send('image/png', png);
  if (u.host === 'www.notion.so') {
    if (u.pathname === '/login') return html('<input type=password>');
    return html('<title>日程</title><h1>日程</h1><div class="notion-page-content"><div role="grid"><div role="row">' +
      '<div role="columnheader">日期</div><div role="columnheader">任务</div></div><div role="row">' +
      '<div role="cell">001</div><div role="cell">=1+1</div></div></div></div>');
  }
  return send('text/plain', 'DO_NOT_SAVE', 404);
}

async function run() {
  const { Source, allowed } = await mod('source');
  const { macCommand } = await mod('mac');
  const { Browser } = await mod('browser');
  const { serve } = await mod('server');
  for (const url of ['https://note.youdao.com.evil.org/web/', 'http://note.youdao.com/web/',
    'https://note.youdao.com/web/login', 'https://note.youdao.com@evil.org/web/']) assert(!allowed('youdao', url));
  assert(!allowed('notion', 'https://www.notion.so/login'));
  assert(!allowed('evernote', 'https://evernote.com.invalid/client/web'));
  const crt = path.join(tmp, 'test.pem'), pk = path.join(tmp, 'test.key');
  execFileSync('openssl', ['req','-x509','-newkey','rsa:2048','-nodes','-subj','/CN=test.invalid',
    '-keyout',pk,'-out',crt,'-days','1'], { stdio: 'ignore' });
  const cert = fs.readFileSync(crt);
  const pin = createHash('sha256').update(new X509Certificate(cert).publicKey.export({ type: 'spki', format: 'der' })).digest('base64');
  const fake = https.createServer({ key: fs.readFileSync(pk), cert }, fixture);
  await new Promise(resolve => fake.listen(0, '127.0.0.1', resolve));
  const flags = ['--headless','--no-sandbox','--no-proxy-server','--disable-background-networking',
    '--host-resolver-rules=MAP * 127.0.0.1:' + fake.address().port + ', EXCLUDE localhost, EXCLUDE 127.0.0.1',
    '--ignore-certificate-errors-spki-list=' + pin];
  const binary = process.env.LOCAL_CHROME || chromium.executablePath();
  const client = await chromium.launch();
  let app, pipe;
  const errors = [];
  const dir = path.join(tmp, 'data');
  try {
    const macPage = await client.newPage();
    await macPage.route('**/*', r => r.fulfill({ body: '<title>阅读</title><div class="note-content">已打开的笔记</div>', contentType: 'text/html; charset=utf-8' }));
    const ever = 'https://www.evernote.com/client/web?secret=DO_NOT_SAVE';
    await macPage.goto(ever);
    const macTab = { url: ever, title: '已打开的笔记', id: '1', windowId: '2' };
    // Verify the exact synchronous page-world command used by Apple Events.
    // The actual macOS permission dialog and osascript require a Mac.
    const readMac = async (browser, match, tab, code) => {
      if (permissionDenied) throw Error('permission');
      if (!tab) return [macTab, { ...macTab, id: '2', url: 'https://example.org/' }];
      const cmd = macCommand(tab, code);
      assert.equal(await macPage.evaluate(cmd.start), 'ok');
      let raw = '';
      for (let n = 0; n < 40; n++) {
        const data = await macPage.evaluate(cmd.next);
        if (data === 'wait') { await macPage.waitForTimeout(30); continue; }
        raw += data.slice(1);
        if (data[0] === '=') break;
      }
      await macPage.evaluate(cmd.clear);
      return JSON.parse(raw);
    };
    const long = '稿'.repeat(262134) + '🐈'.repeat(193000);
    assert.equal((await readMac('chrome', '', macTab, 'Promise.resolve({text:' + JSON.stringify(long) + '})')).text, long);
    const source = new Source({ tools: { chrome: binary }, existing: true, mac: readMac,
      launch: (bin, url) => pipe = new Browser(bin, url, flags) });
    app = await serve({ port: 0, source, dir });
    const headers = { 'Content-Type': 'application/json', Origin: app.origin, 'X-Woodbox': app.url.split('#key=')[1] };
    const post = (path, data, h = {}) => fetch(app.origin + path, { method: 'POST', headers: { ...headers, ...h }, body: JSON.stringify(data) });
    const api = async payload => (await post('/source', payload)).json();
    assert.equal((await post('/start', {}, { 'X-Woodbox': 'wrong' })).status, 403);
    assert.equal((await post('/source', {}, { Origin: 'https://example.org' })).status, 403);
    assert.equal((await fetch(app.origin + '/source')).status, 404);
    assert.equal((await api({ op: 'eval', script: '1' })).code, 'changed');
    assert.equal((await api({ op: 'open', browser: 'chrome', mode: 'fresh', provider: 'unknown' })).code, 'invalid');
    const list = async (provider, mode = 'fresh') => (await api({ op: 'list', mode, browser: 'chrome', provider })).tabs;
    const existing = await list('evernote', 'existing');
    assert.equal(existing.length, 1);
    assert(!JSON.stringify(existing).includes('DO_NOT_SAVE'));
    const handle = existing[0].handle;
    assert.match((await api({ op: 'clip', handle })).html, /已打开的笔记/);
    assert.equal((await api({ op: 'youdao', handle, request: { op: 'root' } })).code, 'invalid');
    await macPage.evaluate(() => location.hash = 'different');
    assert.equal((await api({ op: 'clip', handle })).code, 'changed');
    console.log('OK · authorization, domain filter, Apple Events expression, chunking and navigation guard');
    const page = await client.newPage({ viewport: { width: 1260, height: 850 } });
    page.setDefaultTimeout(7500);
    page.on('pageerror', e => errors.push(e.message));
    page.on('console', msg => { if (msg.type() === 'error' && !/Failed to load resource/.test(msg.text())) errors.push(msg.text().slice(0, 180)); });
    await page.goto(app.url);
    const dlg = page.locator('dialog.local-panel[open]');
    const click = text => dlg.getByRole('button', { name: text, exact: typeof text === 'string' }).click();
    const shot = async name => { if (screenshot) await page.screenshot({ path: path.join(screenshot, name + '.png') }); };
    const docs = () => page.evaluate(() => Zen.state.ws.docs);
    const done = async () => { await dlg.locator('.local-actions').getByText('查看资料库').waitFor(); };
    const waitForTab = async url => {
      for (let n = 0; n < 60; n++) {
        const tab = (await pipe.list()).find(t => t.url === url && t.title && !t.title.startsWith('http'));
        if (tab) return tab;
        await page.waitForTimeout(100);
      }
      throw Error('Browser fixture unavailable');
    };
    try {
      await dlg.waitFor(); await shot('local-entry');
      permissionDenied = true;
      await click('查找已打开的标签页');
      await dlg.getByText(/浏览器未允许读取正文/).waitFor();
      await click('改用独立窗口');
      permissionDenied = false;
      await waitForTab(yd);
      await page.evaluate(() => window.dispatchEvent(new Event('focus')));
      await dlg.getByText('我的测试白板').waitFor();
      await click('定位');
      await shot('local-scope');
      assert.equal(served.length, 0);
      await click('一键迁移有道全库');
      await click('停止迁移');
      await done();
      assert.match(await dlg.innerText(), /已停止/);
      await click('继续迁移'); await click('我已登录，查找标签页');
      await click('一键迁移有道全库');
      await done();
      await shot('local-result');
      const notes = await docs();
      assert.equal(notes.length, 3);
      assert.match(JSON.stringify(notes), /第二篇里的正文/);
      assert.equal(notes.find(d => d.name === '第二篇').note.notebook, '我的文件夹 / 读书');
      assert.equal(notes.find(d => d.name === '第二篇').note.attachments[0].name, '附件.pdf');
      assert.equal(notes.filter(d => d.note.attachments.some(a => a.name.endsWith('.excalidraw'))).length, 1);
      assert.match(await dlg.innerText(), /可编辑白板 1/);
      assert.equal((await page.evaluate(() => Zen.state.ws.youdaoFolders)).length, 2);
      const before = served.filter(url => url.endsWith('/sync')).length;
      await click('继续迁移'); await click('我已登录，查找标签页'); await click('一键迁移有道全库'); await done();
      assert.equal((await docs()).length, 3);
      assert.equal(served.filter(url => url.endsWith('/sync')).length, before);
      console.log('OK · Youdao 2 notes, editable board, folder, attachment and no duplicate downloads');
      await click('继续迁移');
      const makeTab = async url => {
        const { targetId } = await pipe.send('Target.createTarget', { url });
        return targetId;
      };
      await makeTab(tabURL); await waitForTab(tabURL); await page.waitForTimeout(300);

      await click('指定笔记');
      await click('我已登录，查找标签页');
      await click('全选 2 篇');
      assert.equal(await dlg.getByRole('checkbox', { checked: true }).count(), 2);
      await click('取消全选');
      assert.equal(await dlg.getByRole('checkbox', { checked: true }).count(), 0);
      const current = await list('youdao');
      const scene = await api({ op: 'clip', handle: current.find(t => t.board).handle });
      assert.equal(JSON.parse(scene.board).elements[0].type, 'rectangle');
      await makeTab(ever); await waitForTab(ever); await page.waitForTimeout(250);
      await click('Evernote'); await click('我已登录，查找标签页'); await click('迁移所选 1 篇'); await done();
      const clipped = (await docs()).find(d => d.name === '书摘');
      assert.equal(clipped.note.attachments.length, 1);
      assert.equal(clipped.note.clip.missing, 1);
      assert.match(await dlg.innerText(), /1 项图片、附件或嵌入内容未保存/);
      await click('继续迁移');
      await makeTab(not); await waitForTab(not);
      await makeTab('https://www.notion.so/login');
      await makeTab('https://www.notion.so.other.test/login');
      await click('Notion'); await click('我已登录，查找标签页'); await click('迁移所选 1 篇'); await done();
      assert.equal((await docs()).find(d => d.name === '日程').type, 'sheet');
      // A denied file on a later version must be counted explicitly. All
      // originals, including the previous local copy, remain available.
      tree.dir[0].fileEntry.version = 2;
      denied = true;
      await click('继续迁移'); await click('有道云笔记'); await click('我已登录，查找标签页');
      await dlg.getByRole('radio').first().check();
      await click('一键迁移有道全库'); await done();
      assert.match(await dlg.innerText(), /失败 1/);
      assert.match(await dlg.innerText(), /没有读取权限/);
      assert.equal((await docs()).length, 5);
      await click('关闭独立窗口');
      await dlg.getByText('独立窗口已关闭').waitFor();
      await click('查看资料库');
      assert.equal(pipe.closed, true);
      console.log('OK · selected board, rendered image, missing attachment warning, Notion table, isolation');
      await page.evaluate(() => { Zen.state.ws.title = '编辑之后'; Zen.markDirty(); Zen.history.flushPending(); });
      await page.waitForFunction(() => !Zen.state.dirty);
      await page.evaluate(() => Zen.undo());
      await page.waitForFunction(() => !Zen.state.dirty && Zen.state.ws.title === '本地资料库');
      const html = await page.evaluate(() => Zen.buildFileString());
      assert(!html.includes('DO_NOT_SAVE') && !html.includes('TEST_ONLY') && !html.includes('/local.js') &&
        !html.includes(headers['X-Woodbox']) && !html.includes('X-Woodbox'));
      const saved = path.join(tmp, 'saved.html');
      fs.writeFileSync(saved, html);
      const standalone = await client.newPage();
      await standalone.goto(require('node:url').pathToFileURL(saved).href);
      assert.equal(await standalone.evaluate(() => Zen.state.ws.docs.length), 5);
      await page.reload();
      await page.waitForFunction(() => Zen.state.ws?.docs.length === 5);
      assert.equal((await post('/save', { revision: 0, ws: { docs: [] } })).status, 400);
      const state = JSON.parse(fs.readFileSync(path.join(dir, 'workspace.json')));
      assert.equal(state.ws.docs.length, 5);
      assert(!JSON.stringify(state).includes('DO_NOT_SAVE'));
      assert.deepEqual(errors, []);
      console.log('OK · persistence, stale write rejection, portable offline HTML, no signed URLs or session keys');
    } catch (err) {
      console.log((await dlg.innerText({ timeout: 500 }).catch(() => '')).slice(-730), served, errors);
      await shot('local-error');
      throw err;
    }
  } finally {
    await app?.stop();
    await client.close();
    fake.close();
  }
}
run().catch(e => { console.error(e.message.slice(0, 400), e.stack.split('\n').slice(-5)); process.exitCode = 1; })
  .finally(() => fs.rmSync(tmp, { recursive: true, force: true }));
