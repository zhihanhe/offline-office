/* Run node tests/test-mobile.cjs [--webkit]. All pages are local fixtures.
   Chromium also drives OS-style scroll, horizontal swipe and pinch gestures. */
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { chromium, webkit } = require('playwright');
const wk = process.argv.includes('--webkit');
const html = fs.readFileSync(process.env.SITE_HTML || path.join(__dirname, '../offline-office.html'));
const start = 'https://phone.test/';
const width = Number(process.env.MOBILE_WIDTH || 390);
const height = width < 350 ? 568 : 844;

(async () => {
  const browser = await (wk ? webkit : chromium).launch(wk ? {} : { executablePath: process.env.EXT_BROWSER || undefined });
  try {
    const context = await browser.newContext({ viewport: { width, height }, isMobile: true, hasTouch: true, deviceScaleFactor: 2 });
    const network = [], errors = [];
    await context.route('**/*', r => {
      const url = r.request().url();
      if (url.startsWith("file:")) return r.continue();
      if (url === start) return r.fulfill({ body: html, contentType: 'text/html; charset=utf-8' });
      if (process.env.SITE_HTML && url === start + '_version') return r.abort();
      network.push(url);
      return r.abort();
    });
    context.setDefaultTimeout(6000);
    const p = await context.newPage();
    p.on('pageerror', e => { errors.push(e.message); console.error('pageerror', e.message); });
    const $ = css => p.locator(css);
    const btn = name => p.getByRole('button', { name, exact: true });
    const tap = css => $(css).tap();
    const first = () => $('.file-name').first().tap();
    const open = type => tap('.file-name .ic.' + type);
    const back = async () => { await tap('.back-list'); await $('.mobile-dock').waitFor(); };
    const within = async (...css) => {
      for (const selector of css) {
        const box = await $(selector).first().boundingBox();
        const { width, height } = p.viewportSize();
        assert.ok(box && box.x >= -1 && box.x + box.width <= width + 1 && box.y >= -1 && box.y + box.height <= height + 1,
          selector + ' outside viewport ' + JSON.stringify(box));
      }
      assert.ok(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
    };
    const cdp = wk ? null : await context.newCDPSession(p);
    const touch = (type, ...points) => cdp.send('Input.dispatchTouchEvent', { type,
      touchPoints: points.map(([x,y], id) => ({x,y,id: id + 1})) });
    const swipe = async (selector, x0, y0, x1, y1) => {
      const b = await $(selector).boundingBox();
      const point = t => [b.x + b.width * (x0 + t * (x1 - x0)), b.y + b.height * (y0 + t * (y1 - y0))];
      await touch('touchStart', point(0));
      for (let i = 1; i <= 6; i++) {
        await touch('touchMove', point(1 - (1 - i / 6) ** 2));
        if (selector === '.grid-scroll') await p.waitForTimeout(35);
      }
      if (selector === '.grid-scroll') await p.waitForTimeout(75);
      await touch('touchEnd');
    };
    await p.goto(start);
    await $('.mobile-dock').waitFor();
    await within('.mobile-dock', '.home-search', '.nav-toggle');
    const search = p.getByRole('searchbox');
    for (const [q, type] of [['断网', 'doc'], ['场地', 'sheet'], ['PROJECT REVIEW', 'slides']]) {
      await search.fill(q);
      assert.ok(await $('.file-name .ic.' + type).count() > 0, 'search ' + q);
      assert.ok(await $('.snippet mark').count() > 0);
    }
    await search.fill('断网');
    await first();
    await within('.reader-tools', '.mobile-mode', '.back-list', '.save');
    const heading = $('.doc-page .txt').first();
    await heading.tap();
    assert.equal(await heading.evaluate(t => t.isContentEditable), false);
    await btn('查找').tap();
    await $('.mobile-find input').fill('迁移');
    assert.equal(await $('.found-block').count(), 1);
    await btn('关闭查找').tap();
    await tap('.mobile-more');
    await within('.mobile-sheet');
    await $('.mobile-sheet').getByRole('button',{ name: '加入收藏', exact: true }).tap();
    await p.goBack();
    await $('.mobile-dock').waitFor();
    assert.equal(await search.inputValue(), '断网');
    await btn('收藏').tap();
    assert.equal(await $('.doc-row').count(), 1);
    await first();
    await tap('.mobile-mode');
    assert.equal(await heading.evaluate(t => t.isContentEditable), true);
    await heading.fill('手机上的小木箱');
    await p.waitForFunction(() => document.querySelector('[data-act=undo]:enabled'));
    await tap('[data-act=undo]');
    assert.equal(await heading.innerText(), '这是你的小木箱');
    await tap('[data-act=redo]');
    assert.equal(await heading.innerText(), '手机上的小木箱');
    await tap('.mobile-done');
    assert.equal(await heading.innerText(), '手机上的小木箱');
    await btn('切换').tap();
    await btn('活动预算与支出明细').tap();
    await within('.formula-bar', '.mobile-mode', '.sheet-tabs');
    await tap('.grid td[data-r="1"][data-c="1"]');
    const address = $('.cellref'), formula = $('.formula-bar input');
    assert.equal(await address.innerText(), 'B2');
    await tap('.mobile-mode');
    await formula.fill('=2+3');
    await tap('.mobile-done');
    assert.equal(await $('.grid td.sel').innerText(), '5');
    await tap('.mobile-mode');
    await btn('选区').tap();
    await tap('.grid td[data-r="3"][data-c="1"]');
    assert.equal(await address.innerText(), 'B2:B4');
    await tap('.mobile-done');
    if (cdp) {
      await p.evaluate(() => { window.stopped = false; document.querySelector(".grid-scroll").addEventListener("scrollend", () => { window.stopped = true; }, { once:true }); });
      await swipe('.grid-scroll', .6, .84, .6, .2);
      await p.waitForFunction(() => window.stopped && document.querySelector('.grid-scroll').scrollTop > 20);
      assert.equal(await address.innerText(), 'B2:B4');
    }
    await back();
    await btn('最近').tap();
    assert.equal(await $('.doc-row').count(), 2);
    assert.equal(await $('.file-title .nm').first().innerText(), '活动预算与支出明细');
    await btn('文件').tap();
    await open('slides');
    await within('.stage', '.slide-rail', '.reader-tools');
    assert.ok((await $('.stage').boundingBox()).width >= width - 22);
    if (cdp) await swipe('.stage-wrap', .8, .5, .18, .51);
    else await btn('下一张').tap();
    assert.equal(await $('.slide-number').innerText(), '2 / 3');
    await btn('上一张').tap();
    assert.equal(await $('.slide-number').innerText(), '1 / 3');
    await tap('.mobile-mode');
    await $('.slide-transcript button').first().tap();
    await $('.dialog textarea').fill('第一季度');
    await btn('应用').tap();
    await tap('.mobile-done');
    assert.equal(await $('.slide-transcript p').first().innerText(), '第一季度');
    await btn('放映').tap();
    assert.equal(await $('.present-hud').innerText(), '1 / 3');
    await $('.slide-hud button').nth(1).tap();
    assert.equal(await $('.present-hud').innerText(), '2 / 3');
    await btn('退出放映').tap();
    await back();
    await open('pdf');
    await p.waitForFunction(() => document.querySelector('.page-jump')?.textContent === '1/2');
    await back();
    // Repeat the two sample pages to exercise the bounded, on-demand PDF renderer.
    await p.evaluate(async () => {
      const pdf = Zen.state.ws.docs.find(d => d.type === 'pdf');
      const src = await Zen.PDF.parse(Zen.b64ToBytes(pdf.data), '');
      pdf.data = Zen.bytesToB64(Zen.PDF.build(Array.from({length:12}, (_, i) => ({
        src, page: src.pages[i % src.pages.length], rotateDelta: 0,
      }))));
    });
    await open('pdf');
    const paper = '.pdf-scroll > div:first-child';
    await $('.pdf-ready').waitFor();
    await p.waitForFunction(() => document.querySelector('.pdf-scroll > div')?.page?.ready);
    await within('.reader-tools', '.page-jump', '.mobile-mode');
    assert.ok(await p.evaluate(() => document.querySelectorAll('.pdf-scroll > div > canvas[width="0"]').length >= 4));
    const originalWidth = (await $(paper).boundingBox()).width;
    assert.ok(originalWidth > width - 28 && originalWidth <= width);
    await btn('放大').tap();
    assert.ok((await $(paper).boundingBox()).width > originalWidth);
    await btn('适宽').tap();
    assert.equal((await $(paper).boundingBox()).width, originalWidth);
    await tap('.mobile-mode');
    await tap('button[title="文本框"]');
    await $(paper).tap({ position: { x: 75, y: 83 } });
    await $('.dialog textarea').fill('本页批注');
    await btn('添加').tap();
    await tap('.mobile-done');
    const annot = await p.evaluate(() => Zen.currentDoc().annotations[0]);
    assert.equal(annot.text, '本页批注');
    assert.ok(Math.abs(annot.x * originalWidth / 540 - 75) < 3);
    const jump = async n => {
      await tap('.page-jump');
      await $('.dialog input').fill(String(n));
      await btn('跳转').tap();
      await p.waitForFunction(n => document.querySelector('.page-jump').textContent === n + '/12' &&
        document.querySelector('.pdf-scroll').children[n-1].page.ready, n);
    };
    await jump(12);
    await p.waitForFunction(() => !document.querySelector('.pdf-scroll > div').page.ready);
    await jump(1);
    assert.ok(await p.evaluate(() => {
      const canvas = document.querySelector('.pdf-scroll canvas:nth-of-type(2)');
      return canvas.getContext('2d').getImageData(0,0,canvas.width,canvas.height).data.some(n => n);
    }), 'annotation redrawn after returning to the page');
    await p.setViewportSize({width: 844, height: 390});
    await p.waitForFunction(() => document.querySelector('.pdf-scroll > div')?.clientWidth > 800);
    await within('.reader-tools', '.topbar');
    await p.setViewportSize({width, height});
    await p.waitForFunction(() => document.querySelector('.pdf-scroll > div')?.clientWidth < innerWidth);
    await back();
    await tap('.mobile-dock .create');
    await btn('新建文档').tap();
    await within('.mobile-tools', '.mobile-done');
    await heading.fill('随手记');
    await tap('.mobile-done');
    await back();
    await btn('导入').tap();
    await btn('批量迁移').tap();
    await within('.migration');
    await btn('关闭迁移').tap();
    // Many entries make loss of scroll position on re-render visible.
    await p.evaluate(() => {
      const board = Zen.newDoc('doc'), elements = [
        { id:'r', type:'rectangle', x:0, y:0, width:200, height:140 },
        { id:'t', type:'text', text:'书签', x:80, y:60, width:40, height:20, fontSize:16, containerId:'r' },
      ];
      const bytes = new TextEncoder().encode(JSON.stringify({type:'excalidraw',elements}));
      board.name = '测试图';
      board.note = { notebook:'笔记', provider:'youdao', tags:[], attachments:[
        { name:'图.excalidraw', mime:'application/json', data:Zen.bytesToB64(bytes), size:bytes.length },
      ] };
      Zen.state.ws.docs.push(...Array.from({length:25},()=>Zen.newDoc('doc')), board);
      Zen.render();
    });
    const list = $('.doc-list');
    const before = await list.evaluate(n => { n.scrollTop = n.scrollHeight; return n.scrollTop; });
    await $('.file-name').last().tap();
    await btn('编辑白板').tap();
    await within('.board-editor', '.board-tools', '.board-zoom');
    const canvas = $('.board-stage canvas');
    if (cdp) {
      const box = await canvas.boundingBox();
      const x = box.x + box.width / 2, y = box.y + box.height / 2;
      const percent = $('.board-zoom [title="适应画布"]');
      const initial = parseFloat(await percent.innerText());
      await btn('画笔').tap();
      await touch('touchStart', [x-38,y]);
      await touch('touchMove', [x-45,y+8]);
      await touch('touchStart', [x-45,y+8], [x+45,y]);
      await touch('touchMove', [x-92,y], [x+92,y]);
      await touch('touchEnd');
      assert.ok(parseFloat(await percent.innerText()) > 1.8 * initial);
      assert.ok(await btn('撤销白板操作').isDisabled(), 'pinch must not leave ink');
      await btn('显示全部图形').tap();
      await btn('选择与移动').tap();
    }
    await canvas.tap();
    await btn('改文字').tap();
    await $('.board-stage textarea').fill('改好的书签');
    await btn('保存白板').tap();
    await $('.board-editor').waitFor({state:'detached'});
    assert.equal(await p.evaluate(() => Zen.currentDoc().note.attachments[0].boardElements[1].text), '改好的书签');
    await back();
    assert.equal(await list.evaluate(n => n.scrollTop), before);
    const contents = await p.evaluate(() => JSON.parse(Zen.serialize()).docs);
    assert.equal(contents[0].blocks[0].text, '手机上的小木箱');
    assert.equal(contents[1].sheets[0].cells['1,1'].v, '=2+3');
    assert.equal(contents[4].blocks[0].text, '随手记');
    // Exercise the download path used on phones with no native file picker.
    await p.evaluate(() => { delete window.showSaveFilePicker; });
    const download = p.waitForEvent('download');
    await tap('.library-save');
    const saved = await download;
    const restored = await context.newPage();
    const temp = fs.mkdtempSync(path.join(require('node:os').tmpdir(), 'woodbox-mobile-'));
    try {
      const file = path.join(temp, 'saved.html');
      await saved.saveAs(file);
      await restored.goto(require('node:url').pathToFileURL(file).href);
      await restored.locator('.mobile-dock').waitFor();
      assert.deepEqual(await restored.evaluate(() => JSON.parse(Zen.serialize()).docs), contents);
    } finally {
      await restored.close();
      fs.rmSync(temp, { recursive:true, force:true });
    }
    const link = await context.newPage();
    await link.goto(start + '#d=d-guide');
    // The draft takes precedence over an incoming deep link on a narrow screen.
    await link.getByRole('button', {name:'忽略', exact:true}).tap();
    await link.goto(start);
    await link.reload();
    await link.goto(start + '#d=d-guide');
    await link.reload();
    await link.locator('.reader-tools').waitFor();
    await link.locator('.back-list').tap();
    await link.locator('.mobile-dock').waitFor();
    assert.deepEqual(errors, []);
    assert.deepEqual(network, []);
    console.log((wk ? 'WebKit' : 'Chromium') + ' mobile ' + width + ' passed: search, history, touch editing, spreadsheet, slides, PDF, board, import and no external requests.');
  } finally { await browser.close(); }
})().catch(e => { console.error(e); process.exitCode = 1; });
