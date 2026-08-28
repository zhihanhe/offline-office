/* Node tests for ZenOffice logic modules (formula engine, zip, pdf writer+parser). */
import { readFileSync, writeFileSync } from 'fs';

const SRC = new URL('../src/', import.meta.url).pathname;

// ---- DOM stubs sufficient for module top-levels ----
const measureCtxStub = {
  font: '',
  measureText: s => ({ width: String(s).length * 6 }),
  fillStyle: '#000000',
};
global.document = {
  createElement: () => ({
    getContext: () => measureCtxStub,
    toDataURL: () => 'data:image/png;base64,',
    width: 0, height: 0,
  }),
  createElementNS: () => ({ setAttribute() {}, innerHTML: '', style: {} }),
  addEventListener() {},
  getElementById: () => null,
  querySelector: () => null,
  querySelectorAll: () => [],
  documentElement: { outerHTML: '' },
  body: { append() {} },
};
global.window = { addEventListener() {} };
try { global.navigator = {}; } catch (e) { /* node >=21 exposes a getter-only navigator */ }
global.localStorage = { getItem: () => null, setItem() {}, removeItem() {} };
global.requestAnimationFrame = () => {};
global.Image = class { set src(v) { this.onerror && this.onerror(); } };

const load = f => (0, eval)(readFileSync(SRC + f, 'utf8'));
load('20-core.js');
const Zen = global.Zen = window.Zen;
load('60-sheets.js');
load('70-pdf.js');
load('80-zip.js');
load('84-export-pdf.js');

let pass = 0, fail = 0;
const t = (name, cond) => { if (cond) pass++; else { fail++; console.error('FAIL:', name); } };
const eq = (name, a, b) => { if (JSON.stringify(a) === JSON.stringify(b)) pass++; else { fail++; console.error('FAIL:', name, '→ got', JSON.stringify(a), 'want', JSON.stringify(b)); } };

// ================= formula engine =================
function sheetDoc(cells, extra) {
  return { sheets: [{ name: 'Sheet1', rows: 20, cols: 10, cells }, ...(extra ? [{ name: 'Data', rows: 20, cols: 10, cells: extra }] : [])] };
}
function ev(cells, key, extra) {
  return Zen.evalSheetDoc(sheetDoc(cells, extra)).get('0:' + key);
}
eq('literal number', ev({ '0,0': { v: '42' } }, '0,0'), 42);
eq('addition', ev({ '0,0': { v: '=1+2*3' } }, '0,0'), 7);
eq('parens', ev({ '0,0': { v: '=(1+2)*3' } }, '0,0'), 9);
eq('power', ev({ '0,0': { v: '=2^10' } }, '0,0'), 1024);
eq('unary minus', ev({ '0,0': { v: '=-5+10' } }, '0,0'), 5);
eq('percent', ev({ '0,0': { v: '=50%' } }, '0,0'), 0.5);
eq('div by zero', ev({ '0,0': { v: '=1/0' } }, '0,0'), { err: '#DIV/0!' });
eq('cell ref', ev({ '0,0': { v: '10' }, '0,1': { v: '=A1*2' } }, '0,1'), 20);
eq('abs ref', ev({ '0,0': { v: '10' }, '0,1': { v: '=$A$1+5' } }, '0,1'), 15);
eq('SUM range', ev({ '0,0': { v: '1' }, '1,0': { v: '2' }, '2,0': { v: '3' }, '0,1': { v: '=SUM(A1:A3)' } }, '0,1'), 6);
eq('AVERAGE', ev({ '0,0': { v: '2' }, '1,0': { v: '4' }, '0,1': { v: '=AVERAGE(A1:A2)' } }, '0,1'), 3);
eq('MIN/MAX', ev({ '0,0': { v: '5' }, '1,0': { v: '9' }, '0,1': { v: '=MAX(A1:A2)-MIN(A1:A2)' } }, '0,1'), 4);
eq('COUNT ignores text', ev({ '0,0': { v: 'x' }, '1,0': { v: '7' }, '0,1': { v: '=COUNT(A1:A2)' } }, '0,1'), 1);
eq('COUNTA', ev({ '0,0': { v: 'x' }, '1,0': { v: '7' }, '0,1': { v: '=COUNTA(A1:A3)' } }, '0,1'), 2);
eq('IF true', ev({ '0,0': { v: '=IF(1>0,"yes","no")' } }, '0,0'), 'yes');
eq('IF false', ev({ '0,0': { v: '=IF(1<0,"yes","no")' } }, '0,0'), 'no');
eq('AND/OR/NOT', ev({ '0,0': { v: '=IF(AND(TRUE,NOT(FALSE),OR(FALSE,TRUE)),1,0)' } }, '0,0'), 1);
eq('ROUND', ev({ '0,0': { v: '=ROUND(3.14159,2)' } }, '0,0'), 3.14);
eq('MOD', ev({ '0,0': { v: '=MOD(10,3)' } }, '0,0'), 1);
eq('CONCAT &', ev({ '0,0': { v: '=CONCAT("a","b") & "c"' } }, '0,0'), 'abc');
eq('string fns', ev({ '0,0': { v: '=UPPER(LEFT("hello",2)) & LEN("xyz")' } }, '0,0'), 'HE3');
eq('MID', ev({ '0,0': { v: '=MID("abcdef",2,3)' } }, '0,0'), 'bcd');
eq('IFERROR', ev({ '0,0': { v: '=IFERROR(1/0,"safe")' } }, '0,0'), 'safe');
eq('COUNTIF gt', ev({ '0,0': { v: '1' }, '1,0': { v: '5' }, '2,0': { v: '9' }, '0,1': { v: '=COUNTIF(A1:A3,">4")' } }, '0,1'), 2);
eq('SUMIF', ev({ '0,0': { v: '1' }, '1,0': { v: '5' }, '2,0': { v: '9' }, '0,1': { v: '=SUMIF(A1:A3,">4")' } }, '0,1'), 14);
eq('SUMIF with sum range', ev({ '0,0': { v: 'a' }, '1,0': { v: 'b' }, '0,1': { v: '10' }, '1,1': { v: '20' }, '0,2': { v: '=SUMIF(A1:A2,"b",B1:B2)' } }, '0,2'), 20);
eq('VLOOKUP exact', ev({ '0,0': { v: 'apple' }, '0,1': { v: '3' }, '1,0': { v: 'pear' }, '1,1': { v: '7' }, '0,2': { v: '=VLOOKUP("pear",A1:B2,2,FALSE)' } }, '0,2'), 7);
eq('cross-sheet ref', ev({ '0,0': { v: '=Data!A1*2' } }, '0,0', { '0,0': { v: '21' } }), 42);
eq('cycle detection', ev({ '0,0': { v: '=B1' }, '0,1': { v: '=A1' } }, '0,0'), { err: '#CYCLE!' });
eq('bad formula', ev({ '0,0': { v: '=SUM((' } }, '0,0'), { err: '#ERROR!' });
eq('unknown fn', ev({ '0,0': { v: '=NOPE(1)' } }, '0,0'), { err: '#NAME?' });
eq('comparison', ev({ '0,0': { v: '=IF("a"="A",1,0)' } }, '0,0'), 1);
eq('numeric string coercion', ev({ '0,0': { v: ' 42 ' }, '0,1': { v: '=A1+1' } }, '0,1'), 43);
eq('empty cell as 0', ev({ '0,1': { v: '=A1+5' } }, '0,1'), 5);
eq('format percent', Zen.formatCellValue(0.256, { format: 'percent' }), '25.6%');
eq('format currency', Zen.formatCellValue(1234.5, { format: 'currency' }), '$1,234.50');

// ================= zip =================
const zipBlob = await Zen.zip([
  { name: 'hello.txt', data: 'Hello, ZenOffice! '.repeat(50) },
  { name: 'dir/data.bin', data: new Uint8Array([1, 2, 3, 4, 5]) },
]);
const zipBytes = new Uint8Array(await zipBlob.arrayBuffer());
writeFileSync('/tmp/zen-test.zip', zipBytes);
t('zip has EOCD', zipBytes.length > 22);

// ================= pdf writer + parser round trip =================
const w = Zen.PdfWriter();
const pg1 = w.addPage(612, 792);
pg1.text(72, 72, 'Hello PDF page one', { size: 14, bold: true });
pg1.rect(72, 100, 100, 40, '4F46E5');
const pg2 = w.addPage(612, 792);
pg2.text(72, 72, 'Page two (with parens) and \\ backslash', { size: 11 });
const pdfBytes = w.build();
writeFileSync('/tmp/zen-test.pdf', pdfBytes);
t('pdf header', String.fromCharCode(...pdfBytes.slice(0, 5)) === '%PDF-');

const parsed = await Zen.PDF.parse(pdfBytes);
eq('pdf parse page count', parsed.pages.length, 2);

// page ops: reverse order + rotate page 1 by 90
const rebuilt = Zen.PDF.build([
  { src: parsed, page: parsed.pages[1], rotateDelta: 0 },
  { src: parsed, page: parsed.pages[0], rotateDelta: 90 },
]);
writeFileSync('/tmp/zen-test-rebuilt.pdf', rebuilt);
const reparsed = await Zen.PDF.parse(rebuilt);
eq('rebuilt page count', reparsed.pages.length, 2);
const rot = reparsed.resolve(reparsed.pages[1].dict.Rotate);
eq('rotate applied', rot, 90);

// merge: original + rebuilt = 4 pages
const merged = Zen.PDF.build(
  parsed.pages.map(p => ({ src: parsed, page: p, rotateDelta: 0 }))
    .concat(reparsed.pages.map(p => ({ src: reparsed, page: p, rotateDelta: 0 }))));
const mparsed = await Zen.PDF.parse(merged);
eq('merged page count', mparsed.pages.length, 4);

// doc -> pdf layout (uses stubbed canvas measure — checks structure only)
const docPdf = await Zen.exporters.pdf({
  type: 'doc', name: 'T',
  blocks: [
    { kind: 'h1', text: 'Title' },
    { kind: 'p', text: 'Body text with some words to wrap around the page and more and more.' },
    { kind: 'bullet', text: 'item one' },
    { kind: 'table', header: true, rows: [['A', 'B'], ['1', '2']] },
    { kind: 'code', text: 'let x = 1;\nconsole.log(x);' },
  ],
});
const docPdfBytes = new Uint8Array(await docPdf.blob.arrayBuffer());
writeFileSync('/tmp/zen-doc.pdf', docPdfBytes);
const docParsed = await Zen.PDF.parse(docPdfBytes);
t('doc pdf parses, ≥1 page', docParsed.pages.length >= 1);

// sheet -> pdf
const sheetPdf = await Zen.exporters.pdf({
  type: 'sheet', name: 'S',
  sheets: [{ name: 'X', rows: 10, cols: 5, colWidths: {}, cells: { '0,0': { v: 'Item', style: { bold: true } }, '1,0': { v: 'A' }, '1,1': { v: '5' }, '2,1': { v: '=B2*2' } } }],
});
const sheetPdfBytes = new Uint8Array(await sheetPdf.blob.arrayBuffer());
writeFileSync('/tmp/zen-sheet.pdf', sheetPdfBytes);
t('sheet pdf parses', (await Zen.PDF.parse(sheetPdfBytes)).pages.length >= 1);

console.log('\n' + pass + ' passed, ' + fail + ' failed');
process.exit(fail ? 1 : 0);
