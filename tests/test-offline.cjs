/* Browser regression suite. No external services. Requires Playwright for tests only. */
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { pathToFileURL } = require('node:url');
const { chromium } = require('playwright');
const app = pathToFileURL(path.resolve(__dirname, '../offline-office.html')).href;

(async () => {
  const dir = fs.mkdtempSync(path.join(__dirname, '.run-'));
  const browser = await chromium.launch({ executablePath: process.env.CHROME || undefined });
  try {
    const ctx = await browser.newContext({ offline: true });
    const errors = [], network = [];
    ctx.on('request', req => { if (/^https?:/.test(req.url())) network.push(req.url()); });
    ctx.on('page', p => p.on('pageerror', error => errors.push(error.message)));
    const page = await ctx.newPage();
    ctx.setDefaultTimeout(7000);
    const button = name => page.getByRole('button', { name, exact: true });
    const home = () => page.locator('.logo').click();
    await page.goto(app);
    assert.equal(await page.title(), '小木箱 · 离线资料库');
    assert.equal(await page.locator('.download-app').count(), 0);
    assert.equal(await page.locator('.library-nav .logo').innerText(), '小木箱');
    assert.equal(await page.locator('.library-nav .box-mark').evaluate(img => img.naturalWidth), 64);
    assert.equal(await page.locator('.doc-row').count(), 4);
    await page.locator('.home-search input').fill('预算');
    assert.equal(await page.locator('.doc-row').count(), 1);
    await page.locator('.home-search input').clear();

    // Exercise the actual editors, including a PDF annotation and a formula.
    await page.locator('.doc-row .ic.sheet').click();
    assert.equal(await page.locator('td[data-r="6"][data-c="2"]').innerText(), '9250');
    await home();
    await page.locator('.doc-row .ic.slides').click();
    await page.locator('.stage').waitFor();
    await page.waitForFunction(() => document.querySelector('.stage').style.transform);
    const box = await page.locator('.stage').boundingBox();
    assert.ok(box.x + box.width <= page.viewportSize().width);
    await button('+ 新建幻灯片').click();
    assert.equal(await page.locator('.slide-thumb').count(), 4);
    await home();
    await page.locator('.doc-row .ic.pdf').click();
    await page.waitForFunction(() => document.querySelector('canvas')?.width > 300);
    const pdf = await page.evaluate(async () => {
      const d = Zen.currentDoc();
      d.annotations.push({ kind: 'note', x: 64, y: 72, page: 0, text: '批注', color: '#ff8000' });
      const bytes = new Uint8Array(await (await Zen.exportFile(d, 'pdf-file')).blob.arrayBuffer());
      const text = new TextDecoder().decode(bytes);
      return [(await Zen.PDF.parse(bytes)).pages.length, text.includes('/Annots'), /feff62796ce8/i.test(text)];
    });
    assert.deepEqual(pdf, [2, true, true]);
    await home();

    const formats = await page.evaluate(async () => {
      const out = [];
      for (const [i, target] of [[0, 'docx'], [1, 'xlsx'], [2, 'pptx'], [0, 'md'], [1, 'csv'], [0, 'pdf'], [2, 'pdf']]) {
        const { name, blob } = await Zen.exportFile(Zen.state.ws.docs[i], target);
        if (target === 'pdf') {
          const bytes = new Uint8Array(await blob.arrayBuffer());
          if (i === 0 && !new TextDecoder().decode(bytes).includes('/ToUnicode')) throw Error('missing glyph mapping');
          out.push((await Zen.PDF.parse(bytes)).pages.length > 0);
        } else {
          const { doc } = await Zen.parseFile(new File([blob], name));
          if (target === 'docx' && !doc.blocks.some(b => b.kind === 'image' && b.src.startsWith('data:image/png')))
            throw Error('missing DOCX cover image');
          out.push(doc.type);
        }
      }
      return out;
    });
    assert.deepEqual(formats, ['doc', 'sheet', 'slides', 'doc', 'sheet', true, true]);
    console.log('Editors, PDF annotations, formula and document round-trips passed.');

    await page.locator('.library-nav .create').click();
    await page.getByRole('button', { name: '新建文档', exact: true }).click();
    const text = '离线 <' + '/script> 文档 & 123';
    await page.locator('.dblock .txt').first().fill(text);
    await home();
    await page.evaluate(() => Zen.saveVersion('离线版本'));
    await button('S3').click();
    await page.locator('[name=secret]').fill('FAKE_SECRET_TEST');
    await page.locator('[name=access]').fill('FAKE_ACCESS_TEST');
    await page.locator('dialog summary').click();
    await page.locator('[name=token]').fill('FAKE_TOKEN_TEST');
    await button('上传至 S3').click();
    await button('关闭').click();
    await page.waitForSelector('dialog', { state: 'detached' });
    await page.evaluate(() => { window.showSaveFilePicker = undefined; });
    const downloaded = page.waitForEvent('download');
    await page.keyboard.press('Control+s');
    const file = path.join(dir, 'saved.html');
    const download = await downloaded;
    assert.equal(download.suggestedFilename(), '小木箱.html');
    await download.saveAs(file);
    assert.doesNotMatch(fs.readFileSync(file, 'utf8'), /FAKE_.*_TEST/);
    assert.doesNotMatch(await page.evaluate(() => JSON.stringify(localStorage)), /FAKE_.*_TEST/);
    // The single-file importer must keep data and version history without running any bundled script.
    const compatibility = await page.evaluate(async () => {
      const source = Zen.buildFileString();
      const snapshot = Zen.serialize();
      const saved = new File([source], '旧工作区.html');
      const { workspace } = await Zen.parseFile(saved);
      const row = await Zen.migration.inspect({ path: saved.name, file: saved });
      const probe = '<script type="application/json" id="zenoffice-data">{"docs":[]}</script>' +
        '<script>window.scriptRan=true</script><p>Should not be imported</p>';
      const empty = await Zen.parseFile(new File([probe], '旧版.htm'));
      return [workspace.docs.at(-1).blocks[0].text, workspace.versions[0].label, row.skip,
        empty.workspace.docs.length, !window.scriptRan, snapshot === Zen.serialize()];
    });
    assert.deepEqual(compatibility, [text, '离线版本', '工作区 HTML 需单独导入，避免整库替换。', 0, true, true]);
    const other = await ctx.newPage();
    await other.goto(pathToFileURL(file).href);
    assert.deepEqual(await other.evaluate(() => [Zen.state.ws.docs.at(-1).blocks[0].text, Zen.state.ws.versions[0].label]), [text, '离线版本']);
    assert.equal(await other.evaluate(async () => {
      const before = Zen.serialize();
      for (const data of [{ docs: [] }, { docs: [{ type: 'doc', blocks: [] }, null] }]) {
        try { await Zen.parseFile(new File([JSON.stringify(data)], 'test.json')); } catch {}
      }
      return before === Zen.serialize();
    }), true);
    await other.locator('.library-nav .create').click();
    await other.getByRole('button', { name: '新建表格', exact: true }).click();
    await other.locator('.logo').click();
    await other.getByRole('button', { name: '版本历史' }).click();
    await other.getByRole('button', { name: '恢复', exact: true }).click();
    await other.locator('.overlay').last().getByRole('button', { name: '恢复', exact: true }).click();
    assert.equal(await other.locator('.doc-row').count(), 5);
    assert.equal(await other.locator('.overlay').count(), 0);
    await other.keyboard.press('Control+z');
    assert.equal(await other.locator('.doc-row').count(), 6);
    await other.keyboard.press('Control+Shift+z');
    assert.equal(await other.locator('.doc-row').count(), 5);

    // Same-origin local windows share CRDT operations via BroadcastChannel.
    await page.evaluate(() => Zen.collabDialog());
    await button('创建会话').click();
    const invite = await page.locator('.dialog input').inputValue();
    await button('关闭').click();
    await other.evaluate(() => Zen.collabDialog());
    await other.locator('.dialog input').fill(invite);
    await other.getByRole('button', { name: '加入', exact: true }).click();
    await other.waitForFunction(() => Zen.sync.active);
    await other.locator('.library-nav .create').click();
    await other.getByRole('button', { name: '新建文档', exact: true }).click();
    await page.waitForFunction(() => Zen.state.ws.docs.length === 6);
    await other.locator('.logo').click();
    await page.evaluate(() => Zen.collabDialog());
    await button('退出协作').click();
    await other.waitForFunction(() => !Zen.sync.active);
    await other.close();
    await page.evaluate(() => { Zen.state.ws.docs.pop(); Zen.markDirty(); Zen.goHome(); });
    assert.deepEqual(network, []);
    assert.deepEqual(errors, []);
    console.log('Offline edit, save, reopen, snapshots and credential isolation passed. Zero HTTP requests.');

    // Handled entirely by Playwright. Only manual S3 operations may touch this origin.
    await ctx.setOffline(false);
    const objects = new Map();
    const endpoint = 'https://s3.office.test';
    const key = "资料/报告 !&+#%.json";
    await ctx.route('**/*', async route => {
      const req = route.request(), url = new URL(req.url());
      if (url.origin !== endpoint) return route.abort();
      const headers = { 'access-control-allow-origin': '*' };
      const name = decodeURIComponent(url.pathname.slice('/bucket/'.length));
      if (req.method() === 'PUT') {
        if (objects.has(name) && req.headers()['if-none-match'] === '*') return route.fulfill({ status: 412, headers });
        objects.set(name, req.postDataBuffer());
        return route.fulfill({ status: 200, headers });
      }
      if (url.searchParams.has('list-type')) {
        const next = url.searchParams.get('continuation-token');
        const xml = next === 'next+=' ? '<Contents><Key>下一页.xlsx</Key><Size>14</Size></Contents>' :
          '<Contents><Key>' + key.replace('&', '&amp;') + '</Key><Size>99</Size></Contents><NextContinuationToken>next+=</NextContinuationToken>';
        return route.fulfill({ headers, body: '<ListBucketResult xmlns="http://s3.amazonaws.com/doc/2006-03-01/">' + xml + '</ListBucketResult>' });
      }
      return route.fulfill({ headers, body: objects.get(name) || '', status: objects.has(name) ? 200 : 404 });
    });
    const fill = (name, value) => page.locator('dialog [name=' + name + ']').fill(value);
    const waitStatus = text => page.locator('dialog [role=status]').filter({ hasText: text }).waitFor();
    const credentials = async () => {
      await button('S3').click();
      assert.equal(await page.locator('[name=secret]').inputValue(), '');
      await fill('endpoint', endpoint);
      await fill('access', 'FAKE_ACCESS_TEST');
      await fill('secret', 'FAKE_SECRET_TEST');
      await fill('bucket', 'bucket');
    };
    await credentials();
    await button('上传至 S3').click();
    await page.selectOption('dialog [name=source]', '');
    await fill('key', key);
    assert.deepEqual(network, []);
    await button('确认上传').click();
    await waitStatus('上传完成');
    assert.equal(JSON.parse(objects.get(key)).versions[0].label, '离线版本');
    assert.doesNotMatch(objects.get(key).toString(), /FAKE_.*_TEST/);
    await button('确认上传').click();
    await waitStatus('412');
    await button('从 S3 导入').click();
    await fill('key', '资料/');
    await button('浏览').click();
    await button('下一页 →').click();
    await page.locator('.s3-results').getByText('下一页.xlsx').waitFor();
    await button('浏览').click();
    await page.locator('.s3-results button').first().click();
    assert.equal(await page.locator('[name=key]').inputValue(), key);
    await button('导入到本地').click();
    await button('追加文档').click();
    assert.equal(await page.locator('.doc-row').count(), 10);
    await credentials();
    await button('上传至 S3').click();
    await page.selectOption('dialog [name=source]', '1');
    await fill('key', '报告.xlsx');
    await button('确认上传').click();
    await waitStatus('上传完成');
    assert.equal(objects.get('报告.xlsx').subarray(0, 2).toString(), 'PK');
    await button('从 S3 导入').click();
    await button('导入到本地').click();
    await page.locator('.grid').waitFor();
    assert.equal(await page.evaluate(() => Zen.currentDoc().name), '报告');
    assert.equal(await page.locator('td[data-r="6"][data-c="2"]').innerText(), '9250');
    assert.ok(network.every(url => new URL(url).origin === endpoint));
    assert.deepEqual(errors, []);
    console.log('Mock S3 list, pagination, conditional PUT, import, and XLSX round-trip passed.');
  } finally {
    await browser.close();
    fs.rmSync(dir, { recursive: true, force: true });
  }
})().catch(err => { console.error(err); process.exitCode = 1; });
