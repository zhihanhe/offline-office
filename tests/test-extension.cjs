/* Exercise the released ZIP and the native MV3 action in Chrome for Testing
   or Edge. All navigation is fulfilled from synthetic fixtures in this process. */
const assert = require('node:assert/strict');
const path = require('node:path');
const fs = require('node:fs');
const { execFileSync } = require('node:child_process');
const { pathToFileURL } = require('node:url');
const { chromium, webkit } = require('playwright');

const png = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M/wHwAF/gL+XyV55QAAAABJRU5ErkJggg==';
const fixtures = [
  ['https://www.evernote.com/client/web?token=SECRET', '<input id="qa-NOTE_EDITOR_TITLE" value="读书札记">' +
    '<div class="notebook-name">周末读书</div><div class="note-tags"><span class="tag">书摘</span></div>' +
    '<iframe srcdoc="<body id=tinymce contenteditable=true><p>第一行 <strong>重点</strong></p>' +
    '<p><input type=checkbox checked>完成</p><img alt=封面.png src=' + png + '>' +
    '<a download=笔记.txt href=data:text/plain;base64,YWJj>笔记.txt</a></body>"></iframe>'],
  ['https://note.youdao.com/web/?token=SECRET', '<h1 class="note-title">项目排期</h1>' +
    '<span class="note-tag">工作</span><div class="note-folder-name">项目组</div>' +
    '<div class="ProseMirror"><nav>SECRET</nav><h2>安排</h2><ol><li>写周报</li></ol><p hidden>SECRET</p>' +
    '<a href="https://unit.test/a.pdf?token=SECRET" download>附件.pdf</a>' +
    '<img alt="未加载"><a href="javascript:alert(1)">链接</a>' +
    '<div style="display:none">SECRET</div><button>SECRET</button><input value="SECRET"></div>'],
  ['https://team.notion.site/Journal-11111111111111111111111111111111?token=SECRET',
    '<div class="notion-topbar-breadcrumb" role="navigation"><a href="/Root-00000000000000000000000000000000">生活</a></div>' +
    '<div class="notion-page-block"><div contenteditable>春日手账</div></div>' +
    '<div class="notion-page-content"><div class="notion-header-block"><div>清单</div></div>' +
    '<div class="notion-bulleted_list-block"><div>散步</div></div><p>湖边</p></div>'],
  ['https://www.notion.so/Tasks-22222222222222222222222222222222', '<h1>任务库</h1>' +
    '<div class="notion-page-content"><div role="grid"><div role="row"><div role="columnheader">日期</div>' +
    '<div role="columnheader">任务</div></div><div role="row"><div role="cell">001</div>' +
    '<div role="cell">=2+2</div></div></div></div>'],
  ['https://www.evernote.com.invalid/notebook', '<article>SECRET</article>'],
  ['https://note.youdao.com/web/login', '<form><input type="password" value="SECRET"></form>'],
  ['https://note.youdao.com/web/unknown', '<p id="selection">单独选中的文字</p><p>SECRET</p>'],
];
const hosted = 'https://offline.test/';
const dir = fs.mkdtempSync(path.join(__dirname, '.run-'));
const unpack = platform => {
  const d = path.join(dir, platform);
  const downloads = process.env.ZIP_DIR || path.join(__dirname, '../downloads');
  const name = fs.readdirSync(downloads).filter(s => s.startsWith('xiaomuxiang-' + platform + '-') && s.endsWith('.zip')).sort().at(-1);
  execFileSync('unzip', ['-q', path.join(downloads, name), '-d', d]);
  const m = JSON.parse(fs.readFileSync(path.join(d, 'manifest.json')));
  assert.equal(m.manifest_version, 3);
  assert.deepEqual(m.permissions, ['activeTab', 'scripting']);
  assert.ok(!m.content_scripts && !m.host_permissions && !m.externally_connectable && !m.web_accessible_resources);
  assert.ok(m.optional_host_permissions.every(item => /^https:\/\/\*\.(?:evernote\.com|note\.youdao\.com|notion\.(?:so|com|site))\/\*$/.test(item)));
  if (platform === 'safari') assert.equal(m.background.persistent, false);
  for (const f of [...Object.values(m.icons), ...m.background.scripts || [m.background.service_worker]]) assert.ok(fs.statSync(path.join(d, f)).size);
  return { d, name };
};

async function run() {
  const webKit = process.argv.includes('--webkit');
  const chrome = unpack('chromium'), safari = unpack('safari');
  const pregranted = process.argv.includes('--batch');
  const youdaoNote = process.argv.includes('--youdao') && require('./youdao-note.cjs').prepare(dir);
  if (pregranted) {
    // In a separate disposable test profile, model a user who has already
    // granted this provider. The shipped ZIP must never include this grant.
    const file = path.join(chrome.d, 'manifest.json');
    const m = JSON.parse(fs.readFileSync(file));
    const host = youdaoNote ? 'note.youdao.com' : 'notion.';
    m.host_permissions = m.optional_host_permissions.filter(s => s.includes(host));
    m.optional_host_permissions = m.optional_host_permissions.filter(s => !s.includes(host));
    fs.writeFileSync(file, JSON.stringify(m));
  }
  const ctx = webKit ? await (await webkit.launch()).newContext() :
    await chromium.launchPersistentContext('', {
      executablePath: process.env.EXT_BROWSER || chromium.executablePath(), headless: true,
      ignoreDefaultArgs: ['--disable-extensions'],
      args: ['--enable-unsafe-extension-debugging', '--disable-extensions-except=' + chrome.d, '--load-extension=' + chrome.d],
    });
  const errors = [], traffic = [];
  try {
    const browser = ctx.browser();
    console.log('Engine', browser.version(), webKit ? 'WebKit, simulated extension APIs' : 'MV3 toolbar');
    ctx.on('page', p => {
      p.on('pageerror', err => errors.push(err.message));
      p.on('console', msg => { if (/Content Security Policy/i.test(msg.text())) errors.push(msg.text()); });
    });
    ctx.setDefaultTimeout(7500);
    const board = process.argv.includes('--board') && require('./youdao-board.cjs').prepare(dir);
    await ctx.route('**/*', r => {
      const url = r.request().url();
      if (!/^https?:/.test(url)) return r.continue();
      if (url.startsWith(hosted)) {
        const pathName = new URL(url).pathname;
        if (pathName === '/') return r.fulfill({ path: process.env.SITE_HTML || path.resolve(__dirname, '../offline-office.html'), contentType: 'text/html; charset=utf-8' });
        if (webKit && /^\/[\w.-]+$/.test(pathName)) return r.fulfill({ path: path.join(safari.d, pathName) });
      }
      if (board && url.startsWith('https://note.youdao.com/')) return board.serve(r);
      if (youdaoNote && youdaoNote.handles(url)) return youdaoNote.serve(r);
      const fixture = fixtures.find(([u]) => u === url);
      if (!fixture) { traffic.push(url); return r.abort(); }
      return r.fulfill({ body: '<!doctype html><meta charset="utf-8"><nav>SECRET</nav>' + fixture[1], contentType: 'text/html; charset=utf-8' });
    });
    const site = await ctx.newPage();
    await site.goto(hosted + '?extensions=1');
    for (const b of ['Chrome', 'Edge', 'Safari']) {
      await site.getByRole('button', { name: b, exact: true }).click();
      const href = await site.locator('.extension-download a').getAttribute('href');
      assert.equal(href, 'https://raw.githubusercontent.com/zhihanhe/offline-office/main/downloads/' + (b === 'Safari' ? safari : chrome).name);
      if (b === 'Safari') assert.match(await site.locator('dialog').innerText(), /24 小时/);
      else assert.equal(await site.locator('dialog code').innerText(), b.toLowerCase() + '://extensions');
    }
    await site.setViewportSize({ width: 360, height: 700 });
    assert.ok(await site.locator('dialog').evaluate(d => d.scrollWidth === d.clientWidth));
    await site.keyboard.press('Escape');
    await site.locator('.nav-toggle').click();
    await site.getByRole('button', { name: '浏览器扩展' }).click();
    await site.getByRole('button', { name: '关闭', exact: true }).click();
    await site.goto(hosted + '?extensions=youdao#d=d-guide');
    const web = site.locator('dialog.web-migration[open]');
    await web.getByRole('heading', { name: '一键迁移有道全库' }).waitFor();
    assert.ok(await web.evaluate(d => d.scrollWidth === d.clientWidth));
    await web.getByRole('button', { name: 'Notion', exact: true }).click();
    assert.match(await web.locator('h3').innerText(), /Notion/);
    await site.keyboard.press('Escape');
    await site.setViewportSize({ width: 1360, height: 800 });
    await site.getByRole('button', { name: '从网页迁移', exact: true }).click();
    assert.equal(await web.locator('h3').innerText(), '一键迁移有道全库');
    await site.close();
    const source = await ctx.newPage();
    const data = async page => page.evaluate(() => Zen.state.ws.docs);
    const show = async index => {
      await source.bringToFront();
      await source.goto(fixtures[index][0]);
      if (index === 6) await source.evaluate(() => getSelection().selectAllChildren(document.getElementById('selection')));
    };
    let library, press;
    if (webKit) {
      // Native Safari installation/signing needs a Mac. Exercise the *packaged*
      // Safari scripts and editor in WebKit, mocking only the extension bridge.
      const capture = fs.readFileSync(path.join(safari.d, 'capture.js'), 'utf8');
      library = await ctx.newPage();
      if (board) await library.exposeFunction('readBoardFrame', (func, args) =>
        source.evaluate('(' + func + ')(...' + JSON.stringify(args) + ')'));
      await library.addInitScript(() => {
        window.browser = {
          runtime: { id: 'test', onMessage: { addListener(fn) { window.wake = fn; } } },
          scripting: { executeScript: async ({ func, args }) => [{ result: await window.readBoardFrame(String(func), args) }] },
          tabs: { getCurrent: async () => ({ id: 2 }) }, permissions: { getAll: async () => ({ origins: [] }) },
        };
      });
      await library.goto(hosted + 'library.html');
      await library.waitForFunction(() => typeof window.wake === 'function');
      press = async () => {
        const [key, hosts] = await library.evaluate(url => [sourceOf(url), noteHosts[sourceOf(url)]], source.url());
        const clip = board ? await library.evaluate(url => readNoteTab({ id: 1, url }), source.url()) :
          key ? await source.evaluate('(' + capture + ')(' + JSON.stringify(key) + ',' + JSON.stringify(hosts) + ')') : { error: '不支持此网站' };
        await library.evaluate(async clip => { await enqueue(clip); window.wake({ type: 'open-inbox' }, { id: 'test' }, () => {}); }, clip);
      };
    } else {
      const sw = ctx.serviceWorkers()[0] || await ctx.waitForEvent('serviceworker');
      const id = new URL(sw.url()).hostname;
      const cdp = await browser.newBrowserCDPSession();
      press = async () => {
        await source.bringToFront();
        const { targetInfos } = await cdp.send('Target.getTargets', { filter: [{ type: 'tab' }] });
        const targetId = targetInfos.find(t => t.url === source.url()).targetId;
        await cdp.send('Extensions.triggerAction', { id, targetId });
      };
    }

    if (youdaoNote) {
      await youdaoNote.check(source, press, library, pregranted);
      assert.deepEqual(traffic, []);
      assert.deepEqual(errors, []);
      console.log('PASS Youdao Bulb v0/v1, visible title and body, retries, inactive editors, duplicate, offline reopen' +
        (pregranted ? ', batch' : ''));
      return;
    }
    if (board) {
      await board.check(source, press, library);
      assert.deepEqual(traffic, []);
      assert.deepEqual(errors, []);
      console.log('PASS Youdao Excalidraw editor, scene export, shape/text edits, deduplication, offline reopen, editor round-trip and PNG fallback');
      return;
    }
    for (let index = 0; index < 4; index++) {
      await show(index);
      const created = !library && ctx.waitForEvent('page');
      await press();
      if (created) library = await created;
      await library.waitForFunction(n => window.Zen?.state.ws?.docs.length === n && !Zen.state.dirty, index + 1);
      const docs = await data(library);
      console.log('Captured', docs[0].name, docs[0].note.provider);
      assert.doesNotMatch(JSON.stringify(docs), /SECRET|javascript:|<script/i);
    }
    if (pregranted) {
      // Keep the database tab open, add a different page from the same
      // provider plus a different platform. Only the first two are in scope.
      const page = await ctx.newPage(), other = await ctx.newPage();
      await page.goto(fixtures[2][0]);
      await page.locator('.notion-page-block div').fill('批量收下的笔记');
      await other.goto(fixtures[1][0]);
      await other.locator('.note-title').evaluate(el => el.textContent = '不会收下');
      await library.bringToFront();
      await library.getByRole('button', { name: '从网页迁移', exact: true }).click();
      await library.locator('dialog').getByRole('button', { name: 'Notion', exact: true }).click();
      await library.locator('dialog [role=status]').getByText(/新增 1 篇 · 重复 1 篇/).waitFor();
      const batch = await data(library);
      assert.equal(batch.length, 5);
      assert.equal(batch[0].name, '批量收下的笔记');
      assert.ok(!batch.some(d => d.name === '不会收下'));
      assert.deepEqual(traffic, []);
      assert.deepEqual(errors, []);
      console.log('PASS batch collection on pre-granted host scope');
      return;
    }
    const [db, notion, youdao, evernote] = await data(library);
    assert.equal(evernote.name, '读书札记');
    assert.equal(evernote.note.notebook, '周末读书');
    assert.deepEqual(evernote.note.tags, ['书摘']);
    assert.ok(evernote.blocks.some(b => b.kind === 'todo' && b.checked));
    assert.equal(evernote.note.attachments.length, 2);
    assert.equal(evernote.note.attachments[1].data, 'YWJj');
    assert.deepEqual(youdao.note.tags, ['工作']);
    assert.equal(youdao.note.clip.missing, 2);
    assert.equal(notion.note.notion.parents[0].name, '生活');
    assert.ok(notion.blocks.some(b => b.kind === 'bullet' && b.text === '散步'));
    assert.equal(db.type, 'sheet');
    assert.ok(db.sheets[0].cells['1,1'].literal);
    assert.equal(db.sheets[0].cells['1,1'].v, '=2+2');
    await press();
    await library.getByText(/这篇笔记已经迁入/).waitFor();
    assert.equal((await data(library)).length, 4);
    for (const index of [4, 5]) {
      await show(index); await press();
      await library.locator('dialog.extensions').waitFor();
      await library.getByRole('button', { name: '关闭', exact: true }).click();
      assert.equal((await data(library)).length, 4);
    }
    await show(6); await press();
    await library.waitForFunction(() => Zen.state.ws.docs.length === 5 && !Zen.state.dirty);
    const selected = (await data(library))[0];
    assert.ok(selected.note.clip.selection);
    assert.equal(selected.blocks[0].text, '单独选中的文字');
    await library.evaluate(() => { Zen.state.ws.docs[0].name = '本机更名'; Zen.markDirty(); });
    await library.waitForFunction(() => !Zen.state.dirty);
    await library.reload();
    await library.waitForFunction(() => window.Zen?.state.ws?.docs[0]?.name === '本机更名');
    const file = path.join(dir, 'saved.html');
    const standalone = await library.evaluate(() => Zen.buildFileString());
    assert.ok(!standalone.includes('src="library.js"') && !standalone.includes('SECRET'));
    fs.writeFileSync(file, standalone);
    const offline = await ctx.newPage();
    await offline.goto(pathToFileURL(file).href);
    await offline.waitForFunction(() => window.Zen?.state.ws?.docs.length === 5);
    assert.equal((await data(offline)).at(-1).note.attachments[1].data, 'YWJj');
    if (!webKit) {
      // A cold toolbar start must reopen the existing inbox for this exact
      // page without needing a manifest grant for the destination host.
      await library.close();
      await source.goto(hosted + '#d=d-guide');
      await source.locator('.library-nav').waitFor();
      const original = await data(source);
      const created = ctx.waitForEvent('page');
      await press();
      library = await created;
      const send = library.getByRole('button', { name: '导入收件箱已有笔记' });
      await send.waitFor();
      assert.deepEqual(await data(source), original);
      await send.click();
      await library.locator('.delivery-status').filter({ hasText: /目标页新增 5 篇/ }).waitFor();
      const copied = (await data(source)).filter(d => d.note);
      assert.equal(copied.length, 5);
      assert.equal(copied.find(d => d.type === 'sheet').sheets[0].cells['1,1'].v, '=2+2');
      assert.equal(copied.find(d => d.note.provider === 'evernote').note.attachments[1].data, 'YWJj');
      assert.deepEqual(copied.find(d => d.note.provider === 'notion' && d.type === 'doc').note.notion.parents, notion.note.notion.parents);
      assert.equal(source.url(), hosted + '#d=d-guide');
      assert.doesNotMatch(JSON.stringify(copied), /SECRET|javascript:|<script/i);
      console.log('PASS cold inbox, scoped transfer to the active tab, all three providers');
    }
    assert.deepEqual(traffic, []);
    assert.deepEqual(errors, []);
    console.log('PASS install UI, source scope, frames, attachment bytes, tags, hierarchy, sheet, duplicates, selection, IndexedDB, standalone HTML, zero remote requests');
  } catch (err) {
    console.error(errors, traffic);
    for (const p of ctx.pages()) console.error(p.url().slice(0, 80), (await p.locator('body').innerText({timeout: 500}).catch(() => '')).slice(-230));
    throw err;
  } finally {
    if (webKit) await ctx.browser().close();
    else await ctx.close();
  }
}
run().catch(e => { console.error(e); process.exitCode = 1; }).finally(() => fs.rmSync(dir, { recursive: true, force: true }));
