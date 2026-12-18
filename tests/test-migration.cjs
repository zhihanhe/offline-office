/* Real browser, real file picker, independent Office writers. No network or test credentials. */
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { execFileSync } = require('node:child_process');
const { pathToFileURL } = require('node:url');
const { createHash } = require('node:crypto');
const { chromium } = require('playwright');

(async () => {
  const dir = fs.mkdtempSync(path.join(__dirname, '.run-'));
  let browser;
  try {
    const folder = path.join(dir, '迁移样例');
    execFileSync('python3', [path.join(__dirname, 'make-migration.py'), folder]);
    const original = path.join(folder, '城市阅读/活动安排.docx');
    const hash = file => createHash('sha256').update(fs.readFileSync(file)).digest('hex');
    const sourceHash = hash(original);
    browser = await chromium.launch({ executablePath: process.env.CHROME || undefined });
    const ctx = await browser.newContext({ offline: true, viewport: { width: 1366, height: 864 } });
    const network = [], errors = [];
    ctx.on('request', r => { if (/^https?:/.test(r.url())) network.push(r.url()); });
    ctx.on('page', p => p.on('pageerror', err => errors.push(err.message)));
    ctx.setDefaultTimeout(8000);
    const page = await ctx.newPage();
    await page.goto(pathToFileURL(path.resolve(__dirname, '../offline-office.html')).href);
    const button = name => page.getByRole('button', { name, exact: true });
    const nav = name => page.locator('.library-nav').getByTitle(name, { exact: true });
    const modal = page.locator('dialog.migration');
    const check = name => page.getByRole('checkbox', { name, exact: true });
    const scan = async (files = folder) => {
      await nav('批量迁移').click();
      const picker = page.waitForEvent('filechooser');
      await button(files === folder ? '选择文件夹' : '选择文件').click();
      await (await picker).setFiles(files);
      await modal.getByText('核对迁移内容').waitFor();
    };
    const download = async (buttonName, file) => {
      const saved = page.waitForEvent('download');
      await button(buttonName).click();
      await (await saved).saveAs(path.join(dir, file));
    };
    const count = () => page.evaluate(() => Zen.state.ws.docs.length);
    // File menus must not displace their row. Clicking the page margin must not add a block.
    const before = await page.evaluate(() => Zen.serialize());
    await page.locator('.doc-page').click({ position: { x: 4, y: 3 } });
    assert.equal(await page.evaluate(() => Zen.serialize()), before);
    const first = page.locator('.doc-row').first();
    const bounds = await first.boundingBox();
    await first.locator('[title="更多操作"]').click();
    await first.locator('.menu').waitFor();
    assert.deepEqual(await first.boundingBox(), bounds);
    await first.locator('[title="更多操作"]').click();
    await scan();
    assert.match(await modal.getByRole('status').innerText(), /共 7 份 · 已选 4 · 跳过 2 · 失败 1 · 需核对 2/);
    const duplicate = '迁移样例/城市阅读/活动安排副本.docx';
    assert.equal(await check(duplicate).isChecked(), false);
    assert.equal(await check('迁移样例/会议记录/旧记录.doc').isDisabled(), true);
    assert.equal(await check('迁移样例/会议记录/损坏的附件.docx').isDisabled(), true);
    assert.match(await modal.innerText(), /将命名为「活动安排 \(2\)」/);
    await modal.locator('select').selectOption('issues');
    assert.equal(await modal.locator('.migration-row').count(), 2);
    assert.match(await modal.innerText(), /1 个图表未导入/);
    await modal.locator('select').selectOption('all');
    await check(duplicate).check();
    assert.match(await modal.innerText(), /保留副本/);
    await button('恢复默认').click();
    await page.keyboard.press('Escape');
    assert.equal(await page.evaluate(() => Zen.serialize()), before);

    await scan();
    await button('迁移 4 份文件').click();
    await modal.getByText('迁移完成').waitFor();
    await download('下载报告', 'report.json');
    const report = JSON.parse(fs.readFileSync(path.join(dir, 'report.json')));
    assert.equal(report.completed, true);
    assert.equal(report.files.length, 7);
    assert.equal(report.files.filter(r => r.result === '已迁移').length, 4);
    assert.equal(report.files.find(r => r.source === duplicate).result, '重复');
    assert.equal(report.files.find(r => r.source === duplicate).sha256, sourceHash);
    assert.equal(report.files.find(r => r.target === '项目预算').warnings.length, 1);
    assert.ok(report.files.every(r => !r.source.includes(dir)));
    await button('查看文件').click();
    const imported = await page.evaluate(() => Zen.state.ws.docs.filter(d => d.importSource));
    const find = name => imported.find(d => d.name === name);
    assert.equal(imported.length, 4);
    assert.equal(find('活动安排').importSource.sha256, sourceHash);
    assert.equal(find('活动安排 (2)').blocks[1].text, '确认本周的志愿者名单。');
    assert.equal(find('项目预算').sheets[0].cells['3,1'].v, '=SUM(B2:B3)');
    assert.equal(find('项目预算').sheets[1].cells['0,0'].v, '财务复核');
    assert.equal(find('季度汇报').slides[0].notes, '核对活动场地');
    assert.equal(find('季度汇报').slides[0].elements[0].text, '读书会筹备进度');
    await page.keyboard.press('Control+z');
    assert.equal(await page.evaluate(() => Zen.serialize()), before);
    await page.keyboard.press('Control+Shift+z');
    assert.equal(await count(), 8);

    await nav('迁移样例/城市阅读').click();
    assert.equal(await page.locator('.doc-row').count(), 2);
    await page.locator('.file-title').getByText('项目预算').click();
    assert.equal(await page.locator('td[data-r="3"][data-c="1"]').innerText(), '4500');
    await button('专注编辑').click();
    assert.equal(await page.locator('.library-list').isVisible(), false);
    await button('展开文件列表').click();
    await button('加入收藏').click();
    await nav('我的收藏').click();
    assert.equal(await page.locator('.doc-row').count(), 1);
    await nav('已导入').click();
    await page.getByRole('searchbox').fill('会议记录/');
    assert.equal(await page.locator('.doc-row').count(), 2);
    await nav('全部文件').click();

    // Re-import against the workspace, keep a duplicate on purpose, and save through the modal.
    await scan([original]);
    assert.equal(await button('迁移 0 份文件').isDisabled(), true);
    await check('活动安排.docx').check();
    await button('迁移 1 份文件').click();
    await page.evaluate(() => { window.showSaveFilePicker = undefined; });
    await download('保存工作区', 'saved.html');
    const saved = await ctx.newPage();
    await saved.goto(pathToFileURL(path.join(dir, 'saved.html')).href);
    assert.deepEqual(await saved.evaluate(() => {
      const docs = Zen.state.ws.docs;
      return [docs.length, docs[0].name, docs.find(d => d.favorite).name,
        docs.find(d => d.name === '活动安排').importSource.path, new Set(docs.map(d => d.id)).size];
    }), [9, '活动安排 (3)', '项目预算', '迁移样例/城市阅读/活动安排.docx', 9]);
    assert.equal(hash(original), sourceHash);

    // Mixed drop. Workspace JSON cannot silently replace data. Remote HTML images stay offline.
    await page.evaluate(() => {
      const transfer = new DataTransfer();
      for (const [name, contents] of [
        ['workspace.json', Zen.serialize()], ['记录.csv', '名称,数量\n书,42'], ['~$草稿.docx', 'lock'],
        ['测试.html', '<p>本机</p><img src="https://offline.invalid/photo.png">'], ['空.txt', ''],
        ['错误.json', JSON.stringify({ type: 'doc', blocks: [{ kind: 'p', runs: [null] }] })],
      ]) transfer.items.add(new File([contents], name));
      window.dispatchEvent(new DragEvent('drop', { dataTransfer: transfer, cancelable: true }));
    });
    await modal.getByText('核对迁移内容').waitFor();
    assert.match(await modal.innerText(), /已选 2 · 跳过 2 · 失败 2/);
    assert.match(await modal.innerText(), /工作区 JSON 需单独导入/);
    assert.match(await modal.innerText(), /跳过外部图片链接/);
    await button('关闭迁移').click();
    assert.equal(await count(), 9);
    // A directory reader may return more than one page of entries. Cancelling a scan is non-mutating.
    const paths = await page.evaluate(async () => {
      const dir = { isDirectory: true, name: '资料', createReader() {
        const groups = ['甲.md', '乙.txt'];
        return { readEntries(ok) {
          const name = groups.shift();
          ok(name ? [{ isFile: true, name, file: resolve => resolve(new File([name], name)) }] : []);
        } };
      } };
      const source = Zen.migration.dropped({ items: [{ kind: 'file', webkitGetAsEntry: () => dir }] });
      const out = [];
      for await (const item of source.items) out.push(item.path);
      return out;
    });
    assert.deepEqual(paths, ['资料/甲.md', '资料/乙.txt']);
    await page.evaluate(() => Zen.openMigration(Array.from({ length: 500 }, (_, i) => new File(['条目 ' + i], i + '.txt'))));
    await button('关闭迁移').click();
    assert.equal(await count(), 9);
    await page.setViewportSize({ width: 390, height: 844 });
    await button('返回列表').click();
    await button('展开导航').click();
    await nav('已导入').click();
    assert.equal(await page.locator('.doc-row').count(), 5);
    await page.locator('.doc-row').first().locator('.file-name').click();
    assert.equal(await page.locator('.editor-pane').isVisible(), true);
    assert.deepEqual(errors, []);
    assert.deepEqual(network, []);
    console.log('Offline migration passed: Office content, reports, paths, conflicts, cancel, undo/redo, reopen, mobile, zero HTTP requests.');
  } finally {
    if (browser) await browser.close();
    fs.rmSync(dir, { recursive: true, force: true });
  }
})().catch(e => { console.error(e); process.exitCode = 1; });
