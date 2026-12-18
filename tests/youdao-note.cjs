/* Use the public editors as local test fixtures only. No login, real note
   URL or private API. All browser requests are fulfilled locally or blocked. */
const assert = require('node:assert/strict');
const { execFileSync } = require('node:child_process');
const { createHash } = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const { pathToFileURL } = require('node:url');
const assets = require('./youdao-note-assets.json');
const origin = 'https://note.youdao.com';
const url = i => origin + '/web/#/file/recent/note/WEB-SAMPLE-' + i + '/';
const parent = `<!doctype html><meta charset="utf-8"><title>有道云笔记</title>
  <style>iframe{position:absolute;inset:70px 5px;width:96%;height:600px;opacity:0;z-index:-1}
    #bulb-editor.cache-editor-show { opacity:1; z-index:auto }
  </style>
  <div class="note-title">UNRELATED_TITLE</div><article>UNRELATED_LIST</article>
  <top-title hidden><input class="top-input" type="text" value="周末游记"></top-title>
  <iframe class="cache-bulb-editor-v0 cache-editor-show" id="bulb-editor" src="/newEditor/bulb.html?disable-cache-tag=1"></iframe>
  <iframe class="cache-bulb-editor-v1" src="/newEditorV1/bulb.html?disable-cache-tag=1"></iframe>
  <iframe style="opacity:1;left:-3000px" srcdoc="<div class=CodeMirror-code>UNRELATED_MARKDOWN</div>"></iframe>`;

exports.prepare = dir => {
  const files = new Map();
  for (const [resource, hash] of Object.entries(assets)) {
    const u = new URL(resource);
    const name = u.pathname.slice(1);
    const file = path.join(process.env.YOUDAO_DIR || dir, name);
    if (!process.env.YOUDAO_DIR) {
      if (!process.argv.includes('--fetch')) throw Error('Provide YOUDAO_DIR or use --youdao --fetch');
      fs.mkdirSync(path.dirname(file), { recursive: true });
      execFileSync('curl', ['-gfsSL', '--proto', '=https', '--max-time', '30', '--retry', '1', resource, '-o', file]);
    }
    assert.equal(createHash('sha256').update(fs.readFileSync(file)).digest('hex'), hash, 'Editor asset changed: ' + name);
    files.set(u.origin + u.pathname, file);
  }
  const handles = url => [origin, 'https://cdn.note.youdao.com', 'https://sentry2.lx.netease.com'].includes(new URL(url).origin);
  function serve(route) {
    const u = new URL(route.request().url());
    // The third-party fixture attempts telemetry on startup. Never send it.
    if (u.hostname === 'sentry2.lx.netease.com') return route.abort();
    if (u.pathname === '/web/') return route.fulfill({ contentType: 'text/html; charset=utf-8', body: parent });
    const file = files.get(u.origin + u.pathname);
    if (file) return route.fulfill({ path: file });
    // Do not load the separate apps that the V1 editor preloads for drawings.
    if (['/mindmap/', '/drawio/', '/excalidraw/index.html'].includes(u.pathname)) return route.fulfill({ status: 204 });
    throw Error('Unexpected resource: ' + u.pathname);
  }

  async function check(source, press, library, batch) {
    const ctx = source.context();
    await source.goto(url(0));
    const frames = source.frames().filter(f => f.url().includes('/bulb.html'));
    assert.equal(frames.length, 2);
    for (const frame of frames) {
      await frame.waitForFunction(() => window.editorApi && document.querySelector('[data-block-type]'));
      // Initialize an empty editor in the test host. Enter the note by keyboard.
      await frame.evaluate(() => {
        window.editorApi.setContent('', undefined, { pageMode: 0, isReadOnly: false, shouldShowCatalogByUser: false });
      });
    }
    const body = source.frameLocator('#bulb-editor').locator('.bulb-editor-inner');
    await source.frameLocator('#bulb-editor').getByPlaceholder('无标题笔记').fill('春日出游');
    // The Linux WebKit runner doesn't deliver CJK composition to Bulb's
    // custom keyboard handler. Use physical keys there, with Chinese titles.
    const webkit = !!library;
    const [firstLine, secondLine, bold] = webkit ? ['Lake', 'Sunset', 'Binoculars'] :
      ['第一站去湖边', '第二站看日落', '带上望远镜'];
    async function typeNote(line) {
      const paragraph = body.locator('[data-block-type]').first();
      // V1 can initially show the empty note prompt instead of its caret.
      for (let i = 0; i < 3; i++) {
        await paragraph.click({ position: { x: 8, y: 9 } });
        await source.waitForTimeout(150);
        if (await body.evaluate(el => el.ownerDocument.activeElement.matches('textarea, #shadow-root'))) break;
      }
      await source.keyboard.type(line, {delay:15});
      await source.keyboard.press('Enter');
      await source.keyboard.type('07:30 ');
      await source.keyboard.press(webkit ? 'Meta+b' : 'Control+b');
      await source.keyboard.type(bold, {delay:15});
      await source.keyboard.press(webkit ? 'Meta+b' : 'Control+b');
      await body.getByText(bold, { exact: true }).first().waitFor();
    }
    const docs = () => library.evaluate(() => Zen.state.ws.docs);
    const captured = n => library.waitForFunction(count => window.Zen?.state.ws?.docs.length === count &&
      !Zen.state.dirty && !document.querySelector('dialog[open]'), n);
    const created = !library && ctx.waitForEvent('page');
    await press();
    if (created) library = await created;
    await library.getByText(/当前有道笔记没有可读取的正文/).waitFor();
    assert.deepEqual(await docs(), []);
    async function collect() {
      await library.bringToFront();
      if (!await library.locator('dialog[open]').count())
        await library.getByRole('button', { name: '从网页迁移', exact: true }).click();
      await library.locator('dialog').getByRole('button', { name: '有道云笔记', exact: true }).click();
    }
    if (batch) {
      await collect();
      await library.locator('dialog [role=status]').getByText(/找到 1 个有道云笔记标签页，均未迁入/).waitFor();
      await library.locator('dialog li').getByText(/没有可读取的正文/).waitFor();
    }
    // Leave the original failure open. A toolbar retry must dismiss it.
    await source.bringToFront();
    await typeNote(firstLine);
    // Simulate a slow mount. The sidebar and Markdown editor are already
    // present, but the source note should only become readable after the wait.
    await source.evaluate(() => {
      const frame = document.getElementById('bulb-editor');
      frame.classList.remove('cache-editor-show');
      setTimeout(() => frame.classList.add('cache-editor-show'), 450);
    });
    await press();
    await captured(1);
    const [one] = await docs();
    assert.equal(one.name, '春日出游');
    assert.equal(one.note.sourceUrl, url(0));
    assert.deepEqual(one.blocks.map(b => b.text), [firstLine, '07:30 ' + bold]);
    assert.ok(one.blocks[1].runs.some(r => r.bold && r.text === bold));
    // Switch without reloading the parent. The previous frame still has text.
    await source.bringToFront();
    await source.evaluate(next => {
      const first = document.getElementById('bulb-editor');
      first.removeAttribute('id');
      first.classList.remove('cache-editor-show');
      document.querySelector('top-title').hidden = false;
      const second = document.querySelector('.cache-bulb-editor-v1');
      second.id = 'bulb-editor';
      second.classList.add('cache-editor-show');
      location.href = next;
    }, url(1));
    await typeNote(secondLine);
    if (batch) {
      await collect();
      await library.locator('dialog [role=status]').getByText(/新增 1 篇 · 重复 0 篇/).waitFor();
      await collect();
      await library.locator('dialog [role=status]').getByText(/1 篇笔记都已迁入过/).waitFor();
      await library.getByRole('button', { name: '关闭', exact: true }).click();
    } else await press();
    await captured(2);
    const [two, previous] = await docs();
    assert.deepEqual(previous, one);
    assert.equal(two.name, '周末游记');
    assert.equal(two.note.sourceUrl, url(1));
    assert.deepEqual(two.blocks.map(b => b.text), [secondLine, '07:30 ' + bold]);
    assert.ok(two.blocks[1].runs.some(r => r.bold && r.text === bold));
    assert.doesNotMatch(JSON.stringify([one, two]), /UNRELATED|disable-cache-tag|默认字体/);
    if (process.env.YOUDAO_SCREEN) await library.screenshot({ path: process.env.YOUDAO_SCREEN });
    await press();
    await library.getByText(/这篇笔记已经迁入/).waitFor();
    assert.equal((await docs()).length, 2);
    // Moving to a different note while waiting must cancel the old request.
    await source.bringToFront();
    await source.evaluate(next => {
      const frame = document.getElementById('bulb-editor');
      frame.classList.remove('cache-editor-show');
      setTimeout(() => {
        location.href = next;
        frame.classList.add('cache-editor-show');
      }, 500);
    }, url(2));
    await press();
    await library.getByText(/读取时切换了有道笔记/).waitFor();
    assert.deepEqual(await docs(), [two, one]);
    const file = path.join(dir, 'youdao.html');
    fs.writeFileSync(file, await library.evaluate(() => Zen.buildFileString()));
    const offline = await ctx.newPage();
    await offline.goto(pathToFileURL(file).href);
    assert.deepEqual(await offline.evaluate(() => Zen.state.ws.docs), [two, one]);
  }
  return { handles, serve, check };
};
