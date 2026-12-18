/* Reproducible checks on pinned third-party data. No third-party code is
   executed. Only the --fetch option downloads fixtures, before browser launch. */
const fs = require('node:fs');
const path = require('node:path');
const { execFileSync } = require('node:child_process');
const { createHash } = require('node:crypto');
const { pathToFileURL } = require('node:url');
const assert = require('node:assert/strict');
const { chromium } = require('playwright');
const samples = require('./import-samples.json');
const digest = bytes => createHash('sha256').update(bytes).digest('hex');
const fromAttachment = a => digest(Buffer.from(a.data, 'base64'));
const dir = fs.mkdtempSync(path.join(__dirname, '.run-'));
const file = name => path.join(dir, name);

async function run() {
  const names = samples.map(s => path.basename(s.path));
  for (const [i, s] of samples.entries()) {
    const dest = file(names[i]);
    if (process.argv.includes('--fetch')) {
      const url = 'https://raw.githubusercontent.com/' + s.repo + '/' + s.ref + '/' + s.path;
      execFileSync('curl', ['-fsSL', '--proto', '=https', '--retry', '2', '--max-time', '35', url, '-o', dest]);
    } else if (process.env.SAMPLE_DIR) fs.copyFileSync(path.join(process.env.SAMPLE_DIR, names[i]), dest);
    else throw Error('Provide SAMPLE_DIR or pass --fetch to retrieve the public fixtures');
    assert.equal(digest(fs.readFileSync(dest)), s.sha256, 'Unexpected fixture contents: ' + names[i]);
  }
  const expected = JSON.parse(execFileSync('python3', [path.join(__dirname, 'inspect-samples.py'), dir]));
  const b = await chromium.launch({ executablePath: process.env.CHROME || undefined });
  const errors = [], network = [];
  try {
    const ctx = await b.newContext({ offline: true });
    ctx.setDefaultTimeout(15000);
    ctx.on('request', r => { if (/^https?:/.test(r.url())) network.push(r.url()); });
    ctx.on('page', p => p.on('pageerror', e => errors.push(e.message)));
    async function read(source, inputs, count) {
      const p = await ctx.newPage();
      await p.goto(pathToFileURL(process.env.SITE_HTML || path.resolve(__dirname, '../offline-office.html')).href);
      await p.locator('.move-in').click();
      const dialog = p.locator('dialog.migration');
      await dialog.getByRole('button', { name: source, exact: true }).click();
      const picker = p.waitForEvent('filechooser');
      await dialog.getByRole('button', { name: '选择文件', exact: true }).click();
      await (await picker).setFiles(inputs.map(file));
      await dialog.getByText('核对迁移内容').waitFor();
      if (source === 'Evernote') {
        // The Joplin fixture contains the same "Ambiguous note" twice.
        assert.match(await dialog.locator('[role=status]').innerText(), /已选 10 · 跳过 1/);
        await dialog.getByLabel('全选可读文件').click();
      }
      const summary = await dialog.locator('[role=status]').innerText();
      console.log(source, inputs.join(', '), summary.slice(0, 100));
      assert.match(summary, new RegExp('已选 ' + count + ' · 跳过 0 · 失败 0'));
      await dialog.getByRole('button', { name: '迁移 ' + count + ' 份文件', exact: true }).click();
      await dialog.getByText('迁移完成').waitFor();
      const docs = () => p.evaluate(() => Zen.state.ws.docs.filter(d => d.note));
      const original = await docs();
      assert.equal(original.length, count);
      fs.writeFileSync(file('out.html'), await p.evaluate(() => Zen.buildFileString()));
      await p.goto(pathToFileURL(file('out.html')).href);
      assert.deepEqual(await docs(), original);
      await p.close();
      return original;
    }
    const enex = names.filter(n => n.endsWith('.enex'));
    const docs = await read('Evernote', enex, 11);
    for (const name of enex) {
      const got = docs.filter(d => d.importSource.path === name);
      assert.deepEqual(got.map(d => ({
        title: d.name.replace(/ \(2\)$/, ''), tags: d.note.tags, files: d.note.attachments.map(fromAttachment),
      })), expected[name]);
    }
    assert.ok(docs.some(d => d.blocks.some(b => b.kind === 'image') && d.blocks.some(b => /Plain content/.test(b.text))));
    assert.ok(docs.some(d => d.blocks.some(b => /Note with PDF attachment/.test(b.text))));

    const [note] = await read('有道云笔记', ['test.note'], 1);
    assert.equal(note.note.provider, 'youdao');
    assert.match(note.blocks.map(b => b.text).join(''), /一级标题.*二级标题.*三级标题.*无序列表/);
    assert.ok(note.blocks.some(b => b.runs?.some(r => r.bold)));
    assert.equal(note.note.attachments.length, 0);
    assert.ok(note.blocks.some(b => b.text?.includes('未下载联网资源')));

    const html = await read('Notion', ['notion-testspace.zip'], 4);
    const root = html.find(d => d.name === 'Notion-Testspace');
    assert.deepEqual(root.note.notion.parents, []);
    for (const child of html.filter(d => d !== root)) {
      assert.deepEqual(child.note.notion.parents, [{ name: root.name, key: root.note.notion.key }]);
    }
    const files = html.find(d => d.name === 'Attachment Tests').note.attachments;
    assert.equal(files.length, 5);
    assert.deepEqual(Object.fromEntries(files.map(f => [f.name, fromAttachment(f)])), expected['notion-testspace.zip']);

    const md = await read('Notion', ['Notion.Test.Export.zip'], 279);
    assert.equal(md.filter(d => d.type === 'doc').length, 278);
    assert.ok(md.find(d => d.name === 'Getting Started on Mobile').blocks.some(b => /Welcome to Notion/.test(b.text)));
    const table = md.find(d => d.name === 'Habit Tracker');
    assert.equal(table.note.notion.rows, 269);
    assert.equal(table.note.notion.columns, 5);
    assert.equal(table.sheets.length, 2);
    for (const [tab, rows] of expected['Notion.Test.Export.zip'].entries()) {
      const sheet = table.sheets[tab];
      rows.forEach((row, r) => row.forEach((v, c) => assert.equal(sheet.cells[r + ',' + c]?.v ?? '', v)));
    }
    const [post] = await read('Notion', ['all_md_files.zip'], 1);
    assert.equal(post.name, 'Blog Post');
    const nested = await read('Notion', ['multi_part_zip.zip'], 91);
    assert.equal(nested.filter(d => d.type === 'sheet').length, 12);
    assert.deepEqual(nested.find(d => d.name === 'My projects').note.notion.parents.map(p => p.name),
      ['Design', 'Design Portfolio']);
    assert.deepEqual(network, []);
    assert.deepEqual(errors, []);
    console.log('Passed: public sample imports, attachment digests, CSV values, save/reopen, no network');
  } finally { await b.close(); }
}
run().catch(e => { console.error(e); process.exitCode = 1; }).finally(() => fs.rmSync(dir, { recursive: true, force: true }));
