import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';

const script = readFileSync(new URL('../src/29-site-preview.js', import.meta.url), 'utf8');
function load({ protocol = 'https:', marker = true, dirty = false, hidden = false, same = false } = {}) {
  const calls = [], handlers = {};
  const state = { calls, removed: false, reloaded: false };
  const tag = { content: 'a'.repeat(64), dataset: {}, remove() { state.removed = true; } };
  const window = {
    Zen: { state: { dirty, ws: {} }, el: (name, attrs, ...children) => ({ name, attrs, children }) },
    document: { hidden, querySelector: selector => selector.startsWith('meta') && marker ? tag : null,
      body: { append(node) { state.notice = node; } }, addEventListener() {} },
    location: { protocol, reload() { state.reloaded = true; } },
    setInterval(fn, interval) { state.tick = fn; state.interval = interval; return 1; },
    clearInterval() {}, addEventListener(name, fn) { handlers[name] = fn; },
    fetch: async (url, options) => {
      calls.push([url, options]);
      return { ok: true, json: async () => ({ version: (same ? 'a' : 'b').repeat(64) }) };
    },
    performance, AbortSignal,
  };
  state.input = () => handlers.input();
  runInNewContext(script, window);
  return state;
}
assert.equal(load({ marker: false }).tick, undefined);
assert.equal(load({ protocol: 'file:' }).tick, undefined);
const idle = load();
assert.equal(idle.removed, true);
assert.equal(idle.interval, 20000);
await idle.tick();
assert.equal(idle.reloaded, true);
assert.equal(idle.calls[0][0], '/_version');
assert.equal(idle.calls[0][1].body, undefined);
assert.equal(idle.calls[0][1].referrerPolicy, 'no-referrer');
assert.equal(idle.calls[0][1].mode, 'same-origin');
const same = load({ same: true });
await same.tick();
assert.equal(same.reloaded, false);
assert.equal(same.notice, undefined);
const hidden = load({ hidden: true });
await hidden.tick();
assert.equal(hidden.calls.length, 0);
for (const dirty of [true, false]) {
  const active = load({ dirty });
  if (!dirty) active.input();
  await active.tick();
  assert.equal(active.reloaded, false);
  assert.equal(active.notice.children[1].attrs.target, '_blank');
}
console.log('Preview update checks passed. File mode, idle, hidden, edited and unchanged states verified.');
