/* Node tests for the CRDT layer (src/95-crdt.js).
   Usage: node tests/test-crdt.mjs [masterSeed]  — seed printed on every run. */
import { readFileSync } from 'fs';

const SRC = new URL('../src/', import.meta.url).pathname;

// ---- DOM stubs sufficient for module top-levels (same as test-logic.mjs) ----
global.document = {
  createElement: () => ({ getContext: () => ({}), toDataURL: () => '', width: 0, height: 0 }),
  createElementNS: () => ({ setAttribute() {}, innerHTML: '', style: {} }),
  addEventListener() {},
  getElementById: () => null,
  querySelector: () => null,
  querySelectorAll: () => [],
  documentElement: { outerHTML: '' },
  body: { append() {} },
};
global.window = { addEventListener() {} };
try { global.navigator = {}; } catch (e) { /* node >=21: getter-only */ }
global.localStorage = { getItem: () => null, setItem() {}, removeItem() {} };
global.requestAnimationFrame = () => {};

const load = f => (0, eval)(readFileSync(SRC + f, 'utf8'));
load('20-core.js');
const Zen = global.Zen = window.Zen;
load('95-crdt.js');
const C = Zen.CRDT;

let pass = 0, fail = 0;
const t = (name, cond, extra) => {
  if (cond) pass++;
  else { fail++; console.error('FAIL:', name, extra === undefined ? '' : extra); }
};

// canonical stringify (key-order independent) for equivalence checks
function sortk(x) {
  if (Array.isArray(x)) return x.map(sortk);
  if (x && typeof x === 'object') { const o = {}; for (const k of Object.keys(x).sort()) o[k] = sortk(x[k]); return o; }
  return x;
}
const canon = x => JSON.stringify(sortk(x));

// ---- seeded PRNG (mulberry32) ----
function mulberry32(a) {
  return function () {
    a |= 0; a = a + 0x6D2B79F5 | 0;
    let t = Math.imul(a ^ a >>> 15, 1 | a);
    t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t;
    return ((t ^ t >>> 14) >>> 0) / 4294967296;
  };
}
function rng(seed) {
  const f = mulberry32(seed);
  return { f, int: n => Math.floor(f() * n), pick: a => a[Math.floor(f() * a.length)], chance: p => f() < p };
}

const MASTER = process.argv[2] ? Number(process.argv[2]) : (Date.now() % 1000000);
console.log('master seed:', MASTER, '(rerun: node tests/test-crdt.mjs ' + MASTER + ')');

// ---- seed workspace for randomized trials ----
function seedWs() {
  return {
    zenoffice: 1, id: 'ws-t', title: 'Trial',
    docs: [
      { id: 'd1', type: 'slides', name: 'Deck', slides: [
        { id: 's1', background: '#ffffff', elements: [
          { id: 'e1', kind: 'text', x: 80, y: 60, w: 400, h: 80, text: 'Hello', fontSize: 40, bold: true, color: '#111827', align: 'left' },
          { id: 'e2', kind: 'shape', shape: 'rect', x: 40, y: 200, w: 200, h: 100, fill: '#4f46e5', radius: 8 },
        ] },
        { id: 's2', background: '#eeeeee', elements: [
          { id: 'e3', kind: 'text', x: 100, y: 100, w: 500, h: 60, text: 'Second slide', fontSize: 28, color: '#334155' },
        ] },
        { id: 's3', background: '#dddddd', elements: [] },
      ] },
      { id: 'd2', type: 'doc', name: 'Doc', blocks: [
        { id: 'b1', kind: 'h1', text: 'Title of the doc' },
        { id: 'b2', kind: 'p', text: 'The quick brown fox jumps over the lazy dog' },
        { id: 'b3', kind: 'p', text: 'Second paragraph with some words in it' },
        { id: 'b4', kind: 'bullet', text: 'item one' },
      ] },
      { id: 'd3', type: 'sheet', name: 'Sheet', sheets: [
        { id: 't1', name: 'Sheet1', rows: 20, cols: 8, colWidths: {}, cells: {
          '0,0': { v: 'Item', style: { bold: true } }, '1,0': { v: '2' }, '1,1': { v: '=A2*2' },
        } },
      ] },
    ],
  };
}

// ---- random mutations, applied to a plain ws object in place ----
const LETTERS = 'abcdefghij mnop';
function rstr(r, max) { let s = ''; const n = 1 + r.int(max); for (let i = 0; i < n; i++) s += LETTERS[r.int(LETTERS.length)]; return s; }
function mutate(ws, r, uid) {
  const deck = ws.docs.find(d => d.type === 'slides');
  const doc = ws.docs.find(d => d.type === 'doc');
  const tab = (ws.docs.find(d => d.type === 'sheet') || {}).sheets?.[0];
  const which = r.int(14);
  if (which === 0) ws.title = 'T' + r.int(1000);
  else if (which === 1 && doc) {          // edit block text at a random position
    const b = r.pick(doc.blocks.filter(b => typeof b.text === 'string'));
    if (!b) return;
    if (r.chance(0.5)) { const i = r.int(b.text.length + 1); b.text = b.text.slice(0, i) + rstr(r, 8) + b.text.slice(i); }
    else { const i = r.int(b.text.length + 1); b.text = b.text.slice(0, i) + b.text.slice(i + 1 + r.int(4)); }
  }
  else if (which === 2 && doc) doc.blocks.splice(r.int(doc.blocks.length + 1), 0, { id: uid('b'), kind: r.pick(['p', 'h2', 'bullet']), text: rstr(r, 20) });
  else if (which === 3 && doc && doc.blocks.length) doc.blocks.splice(r.int(doc.blocks.length), 1);
  else if (which === 4 && doc && doc.blocks.length > 1) { const b = doc.blocks.splice(r.int(doc.blocks.length), 1)[0]; doc.blocks.splice(r.int(doc.blocks.length + 1), 0, b); }
  else if (which === 5 && deck) deck.slides.splice(r.int(deck.slides.length + 1), 0, { id: uid('s'), background: '#ababab', elements: [{ id: uid('e'), kind: 'text', x: 10, y: 10, w: 100, h: 40, text: rstr(r, 10), fontSize: 20 }] });
  else if (which === 6 && deck && deck.slides.length) deck.slides.splice(r.int(deck.slides.length), 1);
  else if (which === 7 && deck && deck.slides.length > 1) { const s = deck.slides.splice(r.int(deck.slides.length), 1)[0]; deck.slides.splice(r.int(deck.slides.length + 1), 0, s); }
  else if (which === 8 && deck) {         // tweak a scalar field on an element
    const sl = r.pick(deck.slides.filter(s => s.elements.length));
    if (!sl) return;
    const el = r.pick(sl.elements);
    const f = r.pick(['x', 'y', 'w', 'fontSize', 'color']);
    el[f] = f === 'color' ? r.pick(['#111111', '#b91c1c', '#4f46e5']) : r.int(800);
  }
  else if (which === 9 && deck) {
    const sl = r.pick(deck.slides);
    if (sl) sl.elements.push({ id: uid('e'), kind: 'shape', shape: 'ellipse', x: r.int(500), y: r.int(500), w: 80, h: 80, fill: '#22c55e' });
  }
  else if (which === 10 && deck) {
    const sl = r.pick(deck.slides.filter(s => s.elements.length));
    if (sl) sl.elements.splice(r.int(sl.elements.length), 1);
  }
  else if (which === 11 && tab) tab.cells[r.int(6) + ',' + r.int(4)] = { v: r.pick(['1', '2', 'hi', '=A1+1', String(r.int(100))]) };
  else if (which === 12 && tab) { const ks = Object.keys(tab.cells); if (ks.length) delete tab.cells[r.pick(ks)]; }
  else if (which === 13) { const d = r.pick(ws.docs); if (d) d.name = 'N' + r.int(100); }
}

// deliver ops to a replica: shuffled, with duplicates, in random-size batches,
// through the encode/decode wire
function deliver(rep, ops, r) {
  let stream = ops.slice();
  for (const op of ops) if (r.chance(0.3)) stream.push(op);       // duplicates
  for (let i = stream.length - 1; i > 0; i--) { const j = r.int(i + 1); const x = stream[i]; stream[i] = stream[j]; stream[j] = x; }
  while (stream.length) {
    const batch = stream.splice(0, 1 + r.int(8));
    C.applyRemote(rep, C.decodeOps(C.encodeOps(batch)));
  }
}

// ================= 1. property-based convergence =================
const TRIALS = 300;
let trialsPassed = 0;
for (let trial = 0; trial < TRIALS; trial++) {
  const seed = MASTER + trial * 7919;
  const r = rng(seed);
  const ws0 = seedWs();
  const reps = [0, 1, 2].map(i => C.fromWorkspace(C.create('site' + i), ws0));
  let uidN = 0;
  const opsBy = [[], [], []];
  for (let i = 0; i < 3; i++) {
    const uid = p => p + '-r' + i + '-' + (uidN++);
    const rounds = 3 + r.int(6);
    for (let k = 0; k < rounds; k++) {
      const ws = C.toWorkspace(reps[i]);
      mutate(ws, r, uid);
      opsBy[i].push(...C.localChange(reps[i], ws));
    }
  }
  if (trial % 5 === 4) {
    // exchange via stateVector/opsSince gossip (every ordered pair, twice)
    for (let round = 0; round < 2; round++)
      for (let i = 0; i < 3; i++) for (let j = 0; j < 3; j++) {
        if (i === j) continue;
        C.applyRemote(reps[i], C.opsSince(reps[j], C.stateVector(reps[i])));
      }
  } else {
    for (let i = 0; i < 3; i++) deliver(reps[i], opsBy[(i + 1) % 3].concat(opsBy[(i + 2) % 3]), r);
  }
  const outs = reps.map(rep => JSON.stringify(C.toWorkspace(rep)));
  const ok = outs[0] === outs[1] && outs[1] === outs[2] && reps.every(rep => rep.pending.length === 0);
  if (ok) trialsPassed++;
  else {
    fail++;
    console.error('FAIL: convergence trial', trial, 'seed', seed);
    console.error('  A:', outs[0].slice(0, 400));
    console.error('  B:', outs[1].slice(0, 400));
    console.error('  C:', outs[2].slice(0, 400));
    console.error('  pending:', reps.map(rep => rep.pending.length));
  }
}
t('property convergence: ' + trialsPassed + '/' + TRIALS + ' randomized trials', trialsPassed === TRIALS);

// ================= 2. concurrent text editing =================
{
  const ws0 = seedWs();
  const A = C.fromWorkspace(C.create('siteA'), ws0);
  const B = C.fromWorkspace(C.create('siteB'), ws0);
  const orig = 'The quick brown fox jumps over the lazy dog';
  // A types "very " char-by-char at position 4 (one localChange per keystroke)
  const opsA = [];
  for (let i = 0; i < 5; i++) {
    const ws = C.toWorkspace(A);
    const b = ws.docs[1].blocks[1];
    b.text = b.text.slice(0, 4 + i) + 'very '[i] + b.text.slice(4 + i);
    opsA.push(...C.localChange(A, ws));
  }
  // B types "BIG " char-by-char at position 10 of the original, concurrently
  const opsB = [];
  for (let i = 0; i < 4; i++) {
    const ws = C.toWorkspace(B);
    const b = ws.docs[1].blocks[1];
    b.text = b.text.slice(0, 10 + i) + 'BIG '[i] + b.text.slice(10 + i);
    opsB.push(...C.localChange(B, ws));
  }
  const r = rng(42);
  deliver(A, opsB, r);
  deliver(B, opsA, r);
  const ta = C.toWorkspace(A).docs[1].blocks[1].text;
  const tb = C.toWorkspace(B).docs[1].blocks[1].text;
  t('concurrent text: converged', ta === tb, JSON.stringify([ta, tb]));
  t('concurrent text: length exact (no loss/dup)', ta.length === orig.length + 5 + 4, ta);
  t('concurrent text: "very " intact once', ta.split('very ').length === 2, ta);
  t('concurrent text: "BIG " intact once', ta.split('BIG ').length === 2, ta);
  // original text survives as a subsequence
  let i = 0; for (const ch of ta) if (ch === orig[i]) i++;
  t('concurrent text: original preserved in order', i === orig.length, ta);
}

// ================= 3. delete/edit conflict =================
{
  const ws0 = seedWs();
  const A = C.fromWorkspace(C.create('siteA'), ws0);
  const B = C.fromWorkspace(C.create('siteB'), ws0);
  // A deletes slide s2; B concurrently edits an element inside s2
  const wa = C.toWorkspace(A);
  wa.docs[0].slides = wa.docs[0].slides.filter(s => s.id !== 's2');
  const opsA = C.localChange(A, wa);
  const wb = C.toWorkspace(B);
  wb.docs[0].slides.find(s => s.id === 's2').elements[0].color = '#ff0000';
  const opsB = C.localChange(B, wb);
  C.applyRemote(A, opsB);
  C.applyRemote(B, opsA);
  const oa = JSON.stringify(C.toWorkspace(A)), ob = JSON.stringify(C.toWorkspace(B));
  t('delete/edit: identical outcome', oa === ob);
  t('delete/edit: delete wins (s2 gone)', !C.toWorkspace(A).docs[0].slides.some(s => s.id === 's2'));
}

// ================= 4. idempotence =================
{
  const ws0 = seedWs();
  const A = C.fromWorkspace(C.create('siteA'), ws0);
  const B = C.fromWorkspace(C.create('siteB'), ws0);
  const wa = C.toWorkspace(A);
  wa.title = 'Changed';
  wa.docs[1].blocks[0].text = 'New title text';
  wa.docs[0].slides.splice(1, 0, { id: 'sX', background: '#123456', elements: [] });
  const ops = C.localChange(A, wa);
  C.applyRemote(B, ops);
  const once = JSON.stringify(C.toWorkspace(B));
  C.applyRemote(B, ops);
  C.applyRemote(B, C.decodeOps(C.encodeOps(ops)));
  t('idempotence: reapplying a batch changes nothing', JSON.stringify(C.toWorkspace(B)) === once);
}

// ================= 5. round trip on the demo data =================
{
  const html = readFileSync(SRC + '01-data.html', 'utf8');
  const m = html.match(/<script[^>]*id="zenoffice-data"[^>]*>([\s\S]*?)<\/script>/);
  t('demo data block found', !!m);
  const demo = JSON.parse(m[1]);
  const A = C.fromWorkspace(C.create('siteA'), demo);
  t('round trip: fromWorkspace -> toWorkspace equals demo data', canon(C.toWorkspace(A)) === canon(demo));
  // and the round-tripped output is stable under a second replica
  const B = C.fromWorkspace(C.create('siteB'), demo);
  t('round trip: two seeded replicas byte-identical', JSON.stringify(C.toWorkspace(A)) === JSON.stringify(C.toWorkspace(B)));
}

// ================= extras: stateVector / opsSince =================
{
  const ws0 = seedWs();
  const A = C.fromWorkspace(C.create('siteA'), ws0);
  const B = C.fromWorkspace(C.create('siteB'), ws0);
  const wa = C.toWorkspace(A);
  wa.title = 'SV test';
  const ops = C.localChange(A, wa);
  const missing = C.opsSince(A, C.stateVector(B));
  t('opsSince returns exactly the missing ops', missing.length === ops.length);
  C.applyRemote(B, missing);
  t('after catch-up nothing is missing', C.opsSince(A, C.stateVector(B)).length === 0);
  t('after catch-up replicas agree', JSON.stringify(C.toWorkspace(A)) === JSON.stringify(C.toWorkspace(B)));
}

console.log('\n' + pass + ' passed, ' + fail + ' failed (' + TRIALS + ' randomized convergence trials)');
process.exit(fail ? 1 : 0);
