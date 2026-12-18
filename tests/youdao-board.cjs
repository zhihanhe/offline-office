/* Run only with --board. Reproduce the public Youdao editor in a synthetic
   parent, with no account, cookies or requests to a private note. */
const { execFileSync } = require('node:child_process');
const { createHash } = require('node:crypto');
const path = require('node:path');
const fs = require('node:fs');
const assert = require('node:assert/strict');
const { pathToFileURL } = require('node:url');
const assets = require('./youdao-board-assets.json');
const base = 'https://note.youdao.com/excalidraw/';
const url = 'https://note.youdao.com/web/#/file/recent/excalidraw/WEB-LOCAL-TEST/';
const parent = '<!doctype html><meta charset="utf-8"><input value="画布样本.excalidraw">' +
  '<div class="ProseMirror">UNRELATED_EDITOR</div>' +
  '<iframe style="width:96%;height:600px;border:none" src="/excalidraw/index.html?readonly=false&amp;platform=web"></iframe>';

exports.prepare = dir => {
  const files = new Map();
  for (const [name, hash] of Object.entries(assets)) {
    let file;
    if (process.env.BOARD_DIR) file = path.join(process.env.BOARD_DIR, name);
    else if (process.argv.includes('--fetch')) {
      file = path.join(dir, path.basename(name));
      const resource = base + name + (name === 'index.html' ? '?readonly=false&platform=web' : '');
      execFileSync('curl', ['-gfsSL', '--proto', '=https', '--max-time', '25', '--retry', '1', resource, '-o', file]);
    } else throw Error('Provide BOARD_DIR or use --board --fetch for the pinned public editor');
    assert.equal(createHash('sha256').update(fs.readFileSync(file)).digest('hex'), hash, 'Unrecognized editor asset: ' + name);
    files.set(name, file);
  }
  function serve(route) {
    const u = new URL(route.request().url());
    if (u.pathname === '/web/') return route.fulfill({ contentType: 'text/html; charset=utf-8', body: parent });
    const file = files.get(decodeURIComponent(u.pathname).replace(/^\/excalidraw\//, ''));
    return file ? route.fulfill({ path: file }) : route.abort();
  }
  async function check(source, press, library) {
    const ctx = source.context();
    await source.goto(url);
    const board = source.frameLocator('iframe');
    const canvas = board.locator('canvas.excalidraw__canvas');
    await canvas.waitFor();
    const created = !library && ctx.waitForEvent('page');
    await press();
    if (created) library = await created;
    await library.getByText(/当前白板没有可见图形/).waitFor();
    assert.equal(await library.evaluate(() => Zen.state.ws.docs.length), 0);
    await library.getByRole('button', { name: '关闭', exact: true }).click();
    await source.bringToFront();
    const box = await canvas.boundingBox();
    const mouse = source.mouse, key = source.keyboard;
    await mouse.click(box.x + 220, box.y + 250);
    for (const [tool, x] of [['2', 260], ['4', 610]]) {
      await key.press(tool);
      await mouse.move(box.x + x, box.y + 180);
      await mouse.down();
      await mouse.move(box.x + x + 165, box.y + 365, { steps: 12 });
      await mouse.up();
      await key.press('Escape');
    }
    await key.press('8');
    await mouse.click(box.x + 300, box.y + 260);
    await key.insertText('12345');
    await key.press('Control+Enter');
    await key.press('Escape');
    await mouse.click(box.x + 180, box.y + 400);
    await mouse.move(5, 5);
    await source.waitForTimeout(300);
    const pixels = await canvas.evaluate(el => {
      const ctx = el.getContext('2d');
      const ratio = el.width / el.getBoundingClientRect().width;
      return [[252, 170, 185, 205], [600, 170, 190, 205], [282, 226, 120, 83]].map(rect => {
        const buf = ctx.getImageData(...rect.map(v => Math.round(v * ratio))).data;
        return buf.filter((value, i) => i % 4 === 0 && value < 150 && buf[i + 3] > 120).length;
      });
    });
    console.log('Drawn ink', pixels);
    assert.ok(pixels.every(n => n > 20), 'missing drawing or text');
    const original = await canvas.evaluate(el => el.toDataURL());
    const api = source.frames().find(f => f.url().startsWith(base));
    const scene = await api.evaluate(() => window.editorApi.getContent());
    const native = JSON.parse(scene);
    assert.deepEqual(native.elements.map(e => e.type), ['rectangle', 'ellipse', 'text']);
    await press();
    await library.locator('.board-view canvas').waitFor();
    await library.waitForFunction(() => Zen.state.ws.docs.length === 1 && !Zen.state.dirty);
    const initial = await library.evaluate(() => Zen.currentDoc());
    assert.equal(initial.note.sourceUrl, url);
    assert.equal(initial.note.attachments[0].name, '画布样本.excalidraw');
    assert.equal(Buffer.from(initial.note.attachments[0].data, 'base64').toString(), scene);
    assert.ok(!JSON.stringify(initial).includes('UNRELATED_EDITOR'));
    assert.match(await library.locator('.board-bar').innerText(), /3 个元素/);
    // The rectangle, ellipse and text must have ink at their respective positions.
    const ink = await library.locator('.board-view canvas').evaluate(c => {
      const ctx = c.getContext('2d');
      return [[110,170,75,440],[1220,170,125,440],[195,330,240,125]].map(rect =>
        ctx.getImageData(...rect).data.filter((value,i) => i%4 === 0 && value < 150).length);
    });
    console.log('Imported ink', ink);
    assert.ok(ink.every(n => n > 20));
    if (process.env.BOARD_SCREEN) await library.screenshot({ path: process.env.BOARD_SCREEN });
    await library.getByRole('button', { name: '编辑白板', exact: true }).click();
    const stage = library.locator('.board-stage canvas');
    const rect = await stage.boundingBox();
    const transform = await stage.evaluate((c, items) => Zen.board.fit(items, c.clientWidth, c.clientHeight), native.elements);
    const at = (x,y) => [rect.x + transform.x + x*transform.z, rect.y + transform.y + y*transform.z];
    const text = library.locator('.board-stage textarea');
    await library.mouse.dblclick(...at(322, 263));
    assert.equal(await text.inputValue(), '12345');
    await text.fill('改字 678');
    await text.press('Enter');
    await library.mouse.move(...at(700, 275));
    await library.mouse.down();
    await library.mouse.move(...at(657, 240), { steps: 6 });
    await library.mouse.up();
    await library.getByRole('button', { name: '撤销白板操作' }).click();
    await library.getByRole('button', { name: '重做白板操作' }).click();
    await library.getByRole('button', { name: '箭头', exact: true }).click();
    await library.mouse.move(...at(430, 300));
    await library.mouse.down();
    await library.mouse.move(...at(550, 270), { steps: 5 });
    await library.mouse.up();
    await library.getByRole('button', { name: '保存白板' }).click();
    await library.waitForFunction(() => !Zen.state.dirty && Zen.currentDoc().note.attachments[0].boardElements?.length === 4);
    const fileOf = p => p.evaluate(() => Zen.currentDoc().note.attachments[0]);
    const edited = await fileOf(library);
    assert.equal(edited.data, initial.note.attachments[0].data);
    const [rectangle, ellipse, label, arrow] = edited.boardElements;
    assert.deepEqual(rectangle, native.elements[0]);
    assert.equal(label.text, '改字 678');
    assert.equal(label.originalText, label.text);
    assert.ok(Math.abs(ellipse.x - 567) < 2 && Math.abs(ellipse.y - 145) < 2);
    assert.equal(arrow.type, 'arrow');
    const pending = library.waitForEvent('download');
    await library.getByRole('button', { name: '导出 .excalidraw' }).click();
    const download = await pending;
    const exported = fs.readFileSync(await download.path(), 'utf8');
    assert.deepEqual(JSON.parse(exported), { ...native, elements: edited.boardElements });
    // Confirm repeat capture of the original keeps the edited copy.
    await press();
    await library.getByText(/这篇笔记已经迁入/).waitFor();
    await library.reload();
    await library.locator('.board-view canvas').waitFor();
    assert.deepEqual(await fileOf(library), edited);
    const editFile = path.join(dir, 'edited.html');
    fs.writeFileSync(editFile, await library.evaluate(() => Zen.buildFileString()));
    const local = await ctx.newPage();
    await local.goto(pathToFileURL(editFile).href);
    await local.locator('.board-view canvas').waitFor();
    assert.deepEqual(await fileOf(local), edited);
    // Disable scene export only in the synthetic page to verify the PNG fallback.
    await api.evaluate(() => {
      window.savedEditorExport = window.editorApi.getContent;
      window.editorApi.getContent = undefined;
    });

    await press();
    await library.waitForFunction(() => Zen.state.ws.docs.length === 2 && !Zen.state.dirty);
    await library.getByText(/有道白板快照/).waitFor();
    const doc = await library.evaluate(() => Zen.currentDoc());
    assert.ok(!JSON.stringify(doc).includes('UNRELATED_EDITOR'));
    assert.equal(doc.name, '画布样本 (2)');
    assert.equal(doc.note.sourceUrl, url);
    assert.equal(doc.note.clip.whiteboard, true);
    assert.equal(doc.note.attachments[0].name, '画布样本.png');
    assert.equal(doc.blocks[0].kind, 'image');
    const image = 'data:image/png;base64,' + doc.note.attachments[0].data;
    const match = await library.evaluate(async ([original, image]) => {
      async function decode(src) {
        const img = new Image(); img.src = src; await img.decode();
        const c = document.createElement('canvas');
        c.width = img.naturalWidth; c.height = img.naturalHeight;
        const ctx = c.getContext('2d'); ctx.drawImage(img, 0, 0);
        return ctx.getImageData(0, 0, c.width, c.height).data;
      }
      const a = await decode(original), b = await decode(image);
      return a.length === b.length && a.every((value, i) => value === b[i]);
    }, [original, image]);
    assert.ok(match, 'drawing changed');
    await press();
    await library.getByText(/这篇笔记已经迁入/).waitFor();
    const file = path.join(dir, 'board.html');
    fs.writeFileSync(file, await library.evaluate(() => Zen.buildFileString()));
    const offline = await ctx.newPage();
    await offline.goto(pathToFileURL(file).href);
    const docs = await offline.evaluate(() => Zen.state.ws.docs);
    assert.ok(docs.some(d => d.note.clip.whiteboard));
    await offline.evaluate(id => Zen.open(id), doc.id);
    await offline.locator('.dblock img').first().waitFor();
    // Load the exported edit back into the public editor, still fully offline.
    await api.evaluate(data => {
      window.editorApi.getContent = window.savedEditorExport;
      window.editorApi.setContent(data);
    }, exported);
    await api.waitForFunction(() => JSON.parse(window.editorApi.getContent()).elements.length === 4);
    const restored = await api.evaluate(() => JSON.parse(window.editorApi.getContent()).elements);
    assert.equal(restored.find(e => e.type === 'text').text, label.text);
    assert.ok(Math.abs(restored.find(e => e.type === 'ellipse').x - ellipse.x) < 1);
    assert.ok(restored.some(e => e.type === 'arrow'));
  }
  return { serve, check };
};
