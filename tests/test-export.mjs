/* Generate pptx/docx/xlsx from the demo workspace in Node (canvas stubbed) and write to /tmp. */
import { readFileSync, writeFileSync } from 'fs';
const SRC = new URL('../src/', import.meta.url).pathname;

const ctxStub = { font: '', fillStyle: '#000000', measureText: s => ({ width: String(s).length * 6 }),
  scale() {}, clearRect() {}, fillRect() {}, fillText() {}, beginPath() {}, moveTo() {}, lineTo() {},
  stroke() {}, fill() {}, arc() {}, closePath() {}, save() {}, restore() {}, ellipse() {}, rect() {}, drawImage() {}, translate() {}, rotate() {} };
global.document = {
  createElement: () => ({ getContext: () => ctxStub, toDataURL: () => 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', width: 0, height: 0 }),
  createElementNS: () => ({ setAttribute() {}, innerHTML: '', style: {} }),
  addEventListener() {}, getElementById: () => null, querySelector: () => null, querySelectorAll: () => [],
  documentElement: { outerHTML: '' }, body: { append() {} },
};
global.window = { addEventListener() {} };
global.localStorage = { getItem: () => null, setItem() {}, removeItem() {} };
global.requestAnimationFrame = () => {};
global.Image = class { set src(v) { setTimeout(() => this.onerror && this.onerror()); } };

const load = f => (0, eval)(readFileSync(SRC + f, 'utf8'));
load('20-core.js');
global.Zen = window.Zen;
load('40-slides.js');
load('42-slides-paint.js');
load('60-sheets.js');
load('80-zip.js');
load('81-export-pptx.js');
load('82-export-docx.js');
load('83-export-xlsx.js');

const dataHtml = readFileSync(SRC + '01-data.html', 'utf8');
const json = dataHtml.slice(dataHtml.indexOf('>') + 1, dataHtml.lastIndexOf('</script')).trim();
const ws = JSON.parse(json);
const byType = t => ws.docs.find(d => d.type === t);

for (const [type, target] of [['slides', 'pptx'], ['doc', 'docx'], ['sheet', 'xlsx']]) {
  const doc = byType(type);
  const { name, blob } = await Zen.exporters[target](doc);
  const bytes = new Uint8Array(await blob.arrayBuffer());
  const out = '/tmp/zen-export.' + target;
  writeFileSync(out, bytes);
  console.log('wrote', out, bytes.length, 'bytes (from', JSON.stringify(name) + ')');
}
