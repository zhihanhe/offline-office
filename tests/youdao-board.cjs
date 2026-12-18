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
    await press();
    await library.waitForFunction(() => Zen.state.ws.docs.length === 1 && !Zen.state.dirty);
    await library.getByText(/有道白板快照/).waitFor();
    const doc = await library.evaluate(() => Zen.state.ws.docs[0]);
    assert.ok(!JSON.stringify(doc).includes('UNRELATED_EDITOR'));
    assert.equal(doc.name, '画布样本');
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
    if (process.env.BOARD_SCREEN) await library.screenshot({ path: process.env.BOARD_SCREEN });
    await press();
    await library.getByText(/这篇笔记已经迁入/).waitFor();
    const file = path.join(dir, 'board.html');
    fs.writeFileSync(file, await library.evaluate(() => Zen.buildFileString()));
    const offline = await ctx.newPage();
    await offline.goto(pathToFileURL(file).href);
    const docs = await offline.evaluate(() => Zen.state.ws.docs);
    assert.deepEqual(docs, [doc]);
    await offline.locator('.dblock img').first().waitFor();
  }
  return { serve, check };
};
