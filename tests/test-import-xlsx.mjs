/* Round-trip + external-file test for Zen.importers.xlsx.
   The importer needs DOMParser/DecompressionStream, so the actual assertions run
   in headless Chrome: this script builds a test page, launches Chrome and greps
   the ZENTEST console output (see tests/test-export.mjs for the Node-side twin). */
import { readFileSync, writeFileSync, mkdirSync, existsSync } from 'fs';
import { spawnSync } from 'child_process';

const SRC = new URL('../src/', import.meta.url).pathname;
const HERE = new URL('.', import.meta.url).pathname;
const WORK = '/tmp/zen-import-xlsx-test';
mkdirSync(WORK, { recursive: true });

/* 1. externally-produced fixture (hand-built OOXML — python stdlib only) */
let extB64 = null;
const py = spawnSync('python3', [HERE + 'make-external-xlsx.py', WORK + '/external.xlsx'], { encoding: 'utf8' });
if (py.status === 0) extB64 = readFileSync(WORK + '/external.xlsx').toString('base64');
else console.log('SKIP external fixture (python3 failed):', (py.stderr || py.error || '').toString().trim());

/* 2. test page */
const pageJs = `
let nTests = 0, nFail = 0;
function eq(name, got, want) {
  nTests++;
  const ok = JSON.stringify(got) === JSON.stringify(want);
  if (!ok) nFail++;
  console.log('ZENTEST ' + (ok ? 'PASS ' : 'FAIL ') + name +
    (ok ? '' : ' got=' + JSON.stringify(got) + ' want=' + JSON.stringify(want)));
}
async function main() {
  try {
    /* ---- round trip through our own exporter ---- */
    const doc = { id: 'd1', type: 'sheet', name: 'RT', sheets: [
      { id: 't1', name: 'Alpha', rows: 100, cols: 26, colWidths: { 2: 160, 4: 92 }, cells: {
        '0,0': { v: 'Hello world' },
        '0,1': { v: '42' },
        '0,2': { v: '3.5' },
        '1,0': { v: '=SUM(B1:C1)' },
        '1,1': { v: 'TRUE', style: { bold: true } },
        '1,2': { v: 'note', style: { italic: true } },
        '2,0': { v: 'both', style: { bold: true, italic: true } },
        '2,1': { v: '=Beta!A1&" x"' },
      } },
      { id: 't2', name: 'Beta', rows: 100, cols: 26, colWidths: {}, cells: { '0,0': { v: 'base' } } },
    ] };
    const { blob } = await Zen.exporters.xlsx(doc);
    const bytes = new Uint8Array(await blob.arrayBuffer());
    const { doc: rt, report } = await Zen.importers.xlsx(bytes, 'RT.xlsx');
    eq('rt.report.ok', report.ok, true);
    eq('rt.report.notes', report.notes, []);
    eq('rt.docName', rt.name, 'RT');
    eq('rt.sheetNames', rt.sheets.map(s => s.name), ['Alpha', 'Beta']);
    const a = rt.sheets[0];
    eq('rt.values', ['0,0', '0,1', '0,2', '1,1', '1,2', '2,0'].map(k => a.cells[k] && a.cells[k].v),
      ['Hello world', '42', '3.5', 'TRUE', 'note', 'both']);
    eq('rt.formula1', a.cells['1,0'].v, '=SUM(B1:C1)');
    eq('rt.formula2', a.cells['2,1'].v, '=Beta!A1&" x"');
    eq('rt.bold', (a.cells['1,1'].style || {}).bold, true);
    eq('rt.italic', (a.cells['1,2'].style || {}).italic, true);
    eq('rt.boldItalic', a.cells['2,0'].style, { bold: true, italic: true });
    eq('rt.noStyle', a.cells['0,0'].style === undefined, true);
    eq('rt.colWidths', a.colWidths, { 2: 160, 4: 92 });
    eq('rt.dims', [a.rows, a.cols], [100, 26]);
    eq('rt.beta', rt.sheets[1].cells['0,0'].v, 'base');

    /* ---- garbage bytes must throw, not return an empty doc ---- */
    let threw = null;
    try { await Zen.importers.xlsx(new Uint8Array([1, 2, 3, 4]), 'junk.xlsx'); }
    catch (e) { threw = e.message; }
    eq('badfile.throws', /not a readable .xlsx/.test(threw || ''), true);

    /* ---- externally-produced workbook ---- */
    const EXT_B64 = ${JSON.stringify(extB64)};
    if (EXT_B64) {
      const eb = Uint8Array.from(atob(EXT_B64), ch => ch.charCodeAt(0));
      const { doc: ed, report: er } = await Zen.importers.xlsx(eb, 'external.xlsx');
      eq('ext.sheets', ed.sheets.map(s => s.name), ['Data', 'Calc']);
      const D = ed.sheets[0].cells;
      eq('ext.sst', [D['0,0'].v, D['0,1'].v, D['0,2'].v], ['Hello', 'Rich Text', 'Plain']);
      eq('ext.boldRed', D['0,2'].style, { bold: true, color: '#ff0000' });
      eq('ext.italicTheme', D['0,3'].style, { italic: true, color: '#4472c4' });
      eq('ext.nums', [D['1,0'].v, D['1,1'].v, D['1,2'].v, D['1,3'].v], ['42', '3.14', 'TRUE', '#DIV/0!']);
      eq('ext.numberFmt', (D['1,1'].style || {}).format, 'number');
      eq('ext.date', [D['2,0'].v, (D['2,0'].style || {}).format], ['2024-01-01', 'date']);
      eq('ext.percent', [D['2,1'].v, (D['2,1'].style || {}).format], ['0.25', 'percent']);
      eq('ext.currency', [D['2,2'].v, (D['2,2'].style || {}).format], ['99.5', 'currency']);
      eq('ext.inline', D['3,0'].v, 'Inline!');
      eq('ext.align', (D['3,1'].style || {}).align, 'center');
      eq('ext.bgRgb', (D['3,2'].style || {}).bg, '#ffff00');
      eq('ext.bgIndexed', (D['3,3'].style || {}).bg, '#008000');
      eq('ext.sharedFormulas', [D['4,1'].v, D['4,2'].v, D['4,3'].v], ['=A5*2', '=B5*2', '=C5*2']);
      eq('ext.formulas', [D['5,0'].v, D['5,1'].v], ['=SUM(A2:A5)', '=CONCAT("a","b")']);
      eq('ext.colWidths', ed.sheets[0].colWidths, { 1: 140, 2: 140 });
      eq('ext.crossSheet', ed.sheets[1].cells['0,0'].v, '=Data!A2*2');
      eq('ext.notes', er.notes.slice().sort(),
        ['1 image was not imported', '1 pivot table was not imported', '2 charts were not imported']);
      /* imported formulas must actually evaluate in our engine */
      const vals = Zen.evalSheetDoc(ed);
      eq('ext.eval.shared', [vals.get('0:4,1'), vals.get('0:4,2'), vals.get('0:4,3')], [2, 4, 8]);
      eq('ext.eval.cross', vals.get('1:0,0'), 84);
    } else {
      console.log('ZENTEST SKIP external workbook (python3 fixture unavailable)');
    }
  } catch (e) {
    nFail++;
    console.log('ZENTEST FAIL exception ' + String(e && e.stack || e).replace(/\\n/g, ' | '));
  }
  console.log('ZENTEST DONE pass=' + (nTests - nFail) + ' fail=' + nFail);
}
main();
`;

const tag = (src) => '<scr' + 'ipt src="file://' + src + '"></scr' + 'ipt>';
const html = ['<!DOCTYPE html><html><head><meta charset="utf-8"><title>xlsx import test</title></head><body>',
  ...['20-core.js', '60-sheets.js', '80-zip.js', '83-export-xlsx.js', '85-unzip.js', '86-import-xlsx.js'].map(f => tag(SRC + f)),
  '<scr' + 'ipt>' + pageJs + '</scr' + 'ipt>',
  '</body></html>'].join('\n');
const page = WORK + '/test.html';
writeFileSync(page, html);

/* 3. run in headless Chrome */
const CHROME = process.env.CHROME || '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
if (!existsSync(CHROME)) { console.error('Chrome not found at', CHROME, '- set $CHROME'); process.exit(1); }
const res = spawnSync(CHROME, [
  '--headless=new', '--disable-gpu', '--no-first-run', '--user-data-dir=' + WORK + '/profile',
  '--enable-logging=stderr', '--virtual-time-budget=20000', '--dump-dom', 'file://' + page + '?test=1',
], { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024, timeout: 30000 }); // Chrome can hang around after the page is done; stderr is still collected

const lines = (res.stderr || '').split('\n')
  .map(l => { const m = /ZENTEST .*/.exec(l); return m && m[0].replace(/", source:.*$/, ''); })
  .filter(Boolean);
for (const l of lines) console.log(l);
const done = lines.find(l => l.startsWith('ZENTEST DONE'));
const fails = lines.filter(l => l.startsWith('ZENTEST FAIL'));
if (!done) { console.error('no ZENTEST DONE marker — page did not finish. Chrome exit:', res.status); process.exit(1); }
if (fails.length || !/fail=0$/.test(done)) { console.error('FAILED'); process.exit(1); }
console.log('OK');
