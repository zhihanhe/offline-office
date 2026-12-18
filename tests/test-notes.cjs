/* Exercise the offline UI with independent synthetic exports, including
   archive traversal, malicious markup and a second file with the same name. */
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { execFileSync } = require('node:child_process');
const { pathToFileURL } = require('node:url');
const { chromium } = require('playwright');

(async () => {
  const dir = fs.mkdtempSync(path.join(__dirname, '.run-'));
  let browser;
  try {
    execFileSync('python3', [path.join(__dirname, 'make-notes.py'), dir]);
    const fixture = file => path.join(dir, file);
    const read = file => fs.readFileSync(fixture(file));
    browser = await chromium.launch({ executablePath: process.env.CHROME || undefined });
    const ctx = await browser.newContext({ offline: true, viewport: { width: 1366, height: 864 } });
    const network = [], errors = [];
    ctx.on('request', req => { if (/^https?:/.test(req.url())) network.push(req.url()); });
    ctx.on('page', p => p.on('pageerror', err => errors.push(err.message)));
    ctx.setDefaultTimeout(6000);
    const page = await ctx.newPage();
    await page.goto(pathToFileURL(path.resolve(__dirname, '../offline-office.html')).href);
    const button = (name, p = page) => p.getByRole('button', { name, exact: true });
    const nav = name => page.locator('.library-nav').getByTitle(name, { exact: true });
    const modal = page.locator('dialog.migration');
    const scan = async (source, files, book) => {
      await nav('批量迁移').click();
      await button(source).click();
      if (book) await page.getByLabel('统一指定笔记本').fill(book);
      const chooser = page.waitForEvent('filechooser');
      const folder = typeof files === 'string';
      await button(folder ? '选择文件夹' : '选择文件').click();
      const input = await chooser;
      if (!folder && ['Evernote', '有道云笔记'].includes(source)) {
        assert.equal(await input.element().getAttribute('accept'), source === 'Evernote' ? '.enex' : '.note');
      }
      await input.setFiles(folder ? fixture(files) : files.map(fixture));
      await modal.getByText('核对迁移内容').waitFor();
      return modal.innerText();
    };
    const confirm = async n => {
      await button('迁移 ' + n + ' 份文件').click();
      await modal.getByText('迁移完成').waitFor();
    };
    const download = async (name, file, p = page) => {
      const saved = p.waitForEvent('download');
      await button(name, p).click();
      await (await saved).saveAs(fixture(file));
      return read(file);
    };
    const imported = p => p.evaluate(() => Zen.state.ws.docs.filter(d => d.note));
    const cancel = async () => { await page.keyboard.press('Escape'); await modal.waitFor({ state: 'hidden' }); };
    const enex = ['周末计划.enex'];
    const start = await page.evaluate(() => Zen.serialize());
    const preview = await scan('Evernote', enex);
    assert.match(preview, /2 个笔记本 · 2 个标签 · 4 个附件/);
    for (const warning of ['加密片段', '未找到本地附件', '附件数据损坏', '未下载联网资源']) assert.ok(preview.includes(warning));
    assert.equal(await page.evaluate(() => Zen.serialize()), start);
    await cancel();
    // The quick-open picker also routes a single bundle through review.
    const picker = page.waitForEvent('filechooser');
    await button('导入文件').click();
    await (await picker).setFiles(enex.map(fixture));
    await confirm(3);
    const report = JSON.parse(await download('下载报告', 'report.json'));
    assert.equal(report.completed, true);
    assert.deepEqual(report.files[0].tags, ['户外', '旅行']);
    assert.equal(report.files[0].attachments[0].name, '民宿预订.pdf');
    assert.equal(report.files[0].attachments[0].data, undefined);
    assert.equal(report.files[1].warnings.length, 4);
    await button('查看文件').click();
    const [one, two, three] = await imported(page);
    assert.equal(one.note.notebook, '周末计划');
    assert.equal(one.note.updated, '2026-01-12T07:45:00Z');
    assert.equal(one.note.sourceUrl, 'https://offline.invalid/trip');
    assert.equal(two.note.notebook, '旅行手记');
    assert.equal(two.name, '去山里住两天 (2)');
    assert.equal(three.note.attachments[0].name, '收据.pdf');
    assert.ok(one.blocks[0].runs.some(r => r.bold && r.text === '青溪镇'));
    assert.deepEqual(one.blocks.filter(b => b.kind === 'todo').map(b => b.checked), [true, false]);
    assert.equal(one.blocks.find(b => b.kind === 'table').rows[1][1], '青溪茶园');
    assert.equal(one.blocks.find(b => b.kind === 'image').attachment, 1);
    assert.equal(one.blocks.at(-1).text, '傍晚回镇上吃饭。');
    assert.equal(await page.locator('.k-image img').evaluate(img => img.naturalWidth), 1);
    assert.deepEqual(await download('下载附件 民宿预订.pdf', 'trip.bin'), read('ticket.bin'));
    assert.deepEqual(await download('下载附件 路线.png', 'trip.png'), read('pixel.bin'));
    await page.keyboard.press('Control+z');
    assert.equal(await page.evaluate(() => Zen.serialize()), start);
    await page.keyboard.press('Control+Shift+z');
    await nav('周末计划').click();
    assert.equal(await page.locator('.doc-row').count(), 2);
    await button('#户外').click();
    assert.equal(await page.locator('.doc-row').count(), 1);
    await nav('旅行').click();
    assert.equal(await page.locator('.doc-row').count(), 2);
    await page.locator('.file-title').getByText('去山里住两天 (2)', { exact: true }).click();
    assert.equal(await page.locator('.doc-page script, .doc-page a[href^="javascript:"]').count(), 0);
    assert.match((await download('下载附件 加密片段-1.xml', 'crypt.xml')).toString(), /YXNkZg==/);
    await nav('全部文件').click();
    for (const q of ['民宿预订.pdf', '山雀', '#户外', '旅行手记']) {
      await page.getByRole('searchbox').fill(q);
      assert.equal(await page.locator('.doc-row').count(), 1);
    }
    await page.getByRole('searchbox').clear();
    assert.match(await scan('Evernote', enex), /已选 0 · 跳过 3/);
    assert.equal(await button('迁移 0 份文件').isDisabled(), true);
    await cancel();
    assert.match(await scan('Evernote', enex, '我的周末'), /1 个笔记本/);
    assert.equal(await modal.locator('.book-preview').filter({ hasText: '我的周末' }).count(), 3);
    await cancel();
    const broken = await scan('Evernote', ['损坏.enex', '实体.enex']);
    assert.match(broken, /失败 2/);
    assert.match(broken, /自定义实体/);
    await cancel();
    const unsupported = ['旧格式.ynt', '改名.ynote', '普通.zip', '普通.html', '普通.md'];
    for (const source of ['有道云笔记', 'Evernote', 'Notion']) {
      const rejected = await scan(source, [...unsupported, source === 'Evernote' ? '笔记样本/工作/随笔.note' : '周末计划.enex']);
      assert.match(rejected, /已选 0/);
      assert.equal(await button('迁移 0 份文件').isDisabled(), true);
      await cancel();
    }
    const invalid = await scan('有道云笔记', ['不明版本.note', '其他.note']);
    assert.match(invalid, /失败 2/);
    await cancel();
    const generic = await scan('本地文件', unsupported);
    assert.match(generic, /已选 2/); // HTML and Markdown through ordinary document import only
    assert.doesNotMatch(generic, /有道云笔记|Evernote ·/);
    await cancel();
    const folder = await scan('有道云笔记', '笔记样本');
    assert.match(folder, /已选 1/);
    assert.match(folder, /笔记样本\/工作/);
    await confirm(1);
    await button('查看文件').click();
    const all = await imported(page);
    assert.equal(all.length, 4);
    const xml = all.find(d => d.name === '书店访谈');
    assert.deepEqual(xml.note.tags, ['访谈', '读书']);
    assert.equal(xml.blocks[1].runs[0].bold, true);
    assert.equal(xml.blocks[2].kind, 'number');
    assert.equal(xml.blocks[3].rows[1][1], '街角');
    assert.equal(xml.blocks[4].kind, 'image');
    assert.equal(JSON.stringify(xml.blocks).includes('not-body'), false);
    assert.equal(Buffer.from(xml.note.attachments[1].data, 'base64').toString(), 'work');
    assert.equal(await page.evaluate(() => !!window.BAD), false);
    await page.locator('.dblock .txt').first().fill('改过的标题');
    await page.evaluate(() => { window.showSaveFilePicker = undefined; });
    await download('保存', '保存的工作区.html');
    const saved = await ctx.newPage();
    await saved.goto(pathToFileURL(fixture('保存的工作区.html')).href);
    const restored = await imported(saved);
    assert.equal(restored.length, 4);
    assert.equal(restored.find(d => d.name === xml.name).blocks[0].text, '改过的标题');
    assert.deepEqual(restored.find(d => d.name === one.name).note, one.note);
    await saved.locator('.file-title').getByText(one.name, { exact: true }).click();
    await saved.setViewportSize({ width: 390, height: 844 });
    assert.equal(await saved.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true);
    assert.deepEqual(await download('下载附件 民宿预订.pdf', 'reopened.bin', saved), read('ticket.bin'));
    assert.deepEqual(network, []);
    assert.deepEqual(errors, []);
    console.log('Offline notes passed: ENEX, .note XML, rejected unverified formats, local documents, preview, duplicates, tags, attachments, undo, mobile, save/reopen, no HTTP.');
  } finally {
    await browser?.close();
    fs.rmSync(dir, { recursive: true, force: true });
  }
})().catch(e => { console.error(e); process.exitCode = 1; });
