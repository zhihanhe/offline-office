/* Run after a simulated Youdao import using the installed ZIP. All site and
   note requests are served by the parent test's isolated fixture routes. */
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

exports.run = async function ({ ctx, lib, ext, safari, start, source, byId }) {
  const address = 'https://box.test/#d=d-guide';
  const second = 'https://box.test/family/?box=2#d=d-guide';
  const page = await ctx.newPage(), other = await ctx.newPage();
  const inbox = () => lib.evaluate(() => Zen.state.ws.docs);
  const data = tab => tab.evaluate(() => Zen.state.ws);
  const load = async (tab, url) => {
    await tab.goto(url);
    await tab.waitForSelector('.library-nav');
  };
  await load(page, address);
  await load(other, second);
  // This sibling starts at the same storage revision as page. It may not
  // overwrite a newer copy, even when its own editor is still open.
  const sibling = await ctx.newPage();
  await load(sibling, 'https://box.test/?extensions=1#d=d-guide');
  const original = await data(page);
  // Force multiple IPC chunks and an IndexedDB record beyond localStorage.
  await lib.evaluate(() => {
    const attachment = { name: '大附件.bin', mime: 'application/octet-stream', size: 5 * 1024 * 1024 };
    attachment.data = btoa('x'.repeat(attachment.size));
    Zen.state.ws.docs.find(d => d.note?.youdao?.id === 'p0').note.attachments.push(attachment);
  });
  const saved = await inbox();
  const notes = ws => ws.docs.filter(d => d.note);
  const originalCount = notes(original).length;
  const action = async tab => {
    await tab.bringToFront();
    const { targetInfos } = await cdp.send('Target.getTargets', { filter: [{ type: 'tab' }] });
    const targetId = targetInfos.find(t => t.url === tab.url()).targetId;
    await cdp.send('Extensions.triggerAction', { id: new URL(lib.url()).hostname, targetId });
  };
  let cdp;
  if (!safari) cdp = await ctx.browser().newBrowserCDPSession();
  else {
    // Simulate only the native Safari scripting transport and toolbar.
    const injection = fs.readFileSync(path.join(ext, 'target.js'), 'utf8').split('async function contactBox')[0];
    await lib.exposeFunction('boxRequest', (tab, msg) => (tab === 3 ? page : other).evaluate(
      '(' + injection.slice(injection.indexOf('async function woodboxTab')) + ')(' + JSON.stringify(msg) + ')'));
    await lib.evaluate(() => {
      const original = browser.scripting.executeScript;
      browser.scripting.executeScript = async input => input.target.tabId === 2 ? original(input) :
        [{ result: await boxRequest(input.target.tabId, input.args[0]) }];
      browser.tabs.update = async () => ({});
    });
  }
  const connect = async tab => {
    const previous = await lib.locator('dialog[open]').elementHandles();
    await tab.bringToFront();
    if (!safari) await action(tab);
    else {
      await lib.evaluate(async tabId => {
        const { key } = await contactBox(tabId, { op: 'connect' });
        await enqueue({ destination: { tabId, key, at: Date.now() } });
        window.wake({ type: 'open-inbox' }, { id: 'test' }, () => {});
      }, tab === page ? 3 : 4);
    }
    for (const dialog of previous) await dialog.waitForElementState('hidden');
    await lib.waitForFunction(url => document.querySelector('dialog[open] .box-destination code')?.textContent === url, tab.url());
  };
  const existing = () => lib.getByRole('button', { name: '导入收件箱已有笔记' }).click();
  const sent = async pattern => {
    await lib.locator('.delivery-status').filter({ hasText: pattern }).waitFor();
    await lib.waitForFunction(() => !document.querySelector('dialog[aria-busy="true"]'));
  };
  await connect(page);
  assert.deepEqual(await data(page), original, 'selecting a tab does not send any notes');
  if (process.env.TARGET_SCREEN) await lib.screenshot({ path: process.env.TARGET_SCREEN + '-target.png' });
  await existing();
  await sent(/目标页新增 39 篇/);
  assert.equal(page.url(), address);
  assert.match(await page.locator('.toast').innerText(), /新增 39 篇/);
  assert.equal(await page.evaluate(() => {
    const bytes = atob(Zen.state.ws.docs.find(d => d.note?.youdao?.id === 'p0').note.attachments.at(-1).data);
    return bytes === 'x'.repeat(5 * 1024 * 1024);
  }), true);
  assert.equal(notes(await data(other)).length, originalCount);
  const delivered = await data(page);
  assert.deepEqual(delivered.docs.slice(-original.docs.length), original.docs);
  assert.equal(notes(delivered).length, 39 + originalCount);
  assert.deepEqual(delivered.youdaoFolders, await lib.evaluate(() => Zen.state.ws.youdaoFolders));
  assert.deepEqual(delivered.docs.find(d => d.note?.youdao?.id === 'asset').note.attachments, byId('asset').note.attachments);
  assert.doesNotMatch(JSON.stringify(delivered), /DO_NOT_SAVE|SYNTHETIC/);
  assert.deepEqual(saved, await inbox());
  assert.equal(await page.locator('.yd-tree .nav-item').count(), 4);
  if (process.env.TARGET_SCREEN) await page.screenshot({ path: process.env.TARGET_SCREEN + '-app.png' });
  await page.evaluate(() => {
    Zen.state.ws.docs.find(d => d.note?.youdao?.id === 'asset').name = '网页中已修改';
    Zen.markDirty();
    Zen.history.flushPending();
  });
  await existing();
  await sent(/目标页新增 0 篇 · 重复 39 篇/);
  await page.reload();
  await page.locator('.yd-tree').waitFor();
  const restored = await data(page);
  assert.equal(restored.docs.length, delivered.docs.length);
  assert.ok(restored.docs.some(d => d.name === '网页中已修改'));
  assert.ok(!(await inbox()).some(d => d.name === '网页中已修改'));
  await existing();
  await sent(/目标页已关闭、刷新/);
  assert.deepEqual(await data(page), restored);
  if (!safari) {
    await connect(sibling);
    await existing();
    await sent(/另一个标签页已保存更新/);
    assert.deepEqual(await data(sibling), original);
  }
  await sibling.close();
  await connect(other);
  await start();
  await sent(/目标页新增 7 篇/);
  assert.equal(notes(await data(other)).length, 7 + originalCount, 'only files in this run');
  assert.deepEqual(await data(page), restored);
  assert.equal(other.url(), second);
  await other.reload();
  await other.locator('.yd-tree').waitFor();
  assert.equal(notes(await data(other)).length, 7 + originalCount);
  assert.equal((await data(other)).youdaoFolders.length, 4);
  await connect(other);
  await other.evaluate(() => { Zen.state.ws = structuredClone(Zen.state.ws); });
  await existing();
  await sent(/目标页已关闭、刷新/);
  assert.equal(notes(await data(other)).length, 7 + originalCount);
  if (!safari) {
    await connect(other);
    await lib.getByRole('button', { name: '接收下一篇笔记' }).click();
    await source.evaluate(() => {
      document.body.innerHTML = '<h1 class="note-title">单篇测试</h1><div class="ProseMirror"><p>追加到指定目标</p></div>';
    });
    await action(source);
    await other.waitForFunction(() => Zen.state.ws.docs.some(d => d.name === '单篇测试'));
    assert.ok(!(await data(page)).docs.some(d => d.name === '单篇测试'));
  }
  console.log('PASS targeted import: explicit tab, existing inbox, editor route, duplicate suppression, reload, stale target, scoped re-import');
};
