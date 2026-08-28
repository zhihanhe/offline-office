'use strict';
/* CRDT layer: op-based replication so several browsers editing one workspace
   converge with no server authority.
   Rules (all order-independent, dup-safe):
   - scalars: last-writer-wins register, (lamport, siteId) — higher wins.
   - record existence (docs/slides/elements/blocks/tabs/cells): LWW alive flag
     with tombstones. A delete beats CONCURRENT field edits (edits never touch
     the flag); only an explicitly later re-add (e.g. undo) resurrects.
   - list order: fractional position keys ('~pos' register), ties broken by id.
   - doc-block text: RGA — one node per UTF-16 unit, unique id (site#counter),
     tombstoned deletes, siblings sorted by (lamport, site, counter) desc.
   Seeding via fromWorkspace is deterministic (pseudo-site '!', lamport 0) so
   replicas seeded from the same JSON share identity for every char/pos.
   The app keeps mutating plain Zen.state.ws; localChange() diffs that against
   the replica and emits ops (linear prefix/suffix diff for text). */
(function () {
  const SEP = '\u0001';               // objKey = parentKey SEP list SEP id
  const SEED = '!';                   // seed pseudo-site; loses every tie
  const DIG = '0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz';

  /* ---------- small helpers ---------- */
  const rnd = () => Math.random().toString(36).slice(2, 10) + Math.random().toString(36).slice(2, 6);
  const cloneV = v => (v === null || typeof v !== 'object') ? v : JSON.parse(JSON.stringify(v));
  const jeq = (a, b) => a === b || JSON.stringify(a) === JSON.stringify(b);
  const childKey = (par, list, id) => par + SEP + list + SEP + id;
  function levelOf(key) {             // name of the list this object lives in
    if (!key) return '';
    const j = key.lastIndexOf(SEP);
    return key.slice(key.lastIndexOf(SEP, j - 1) + 1, j);
  }
  function expLists(level, obj) {     // structural child lists per level
    if (level === '') return ['docs'];
    if (level === 'docs') {
      const t = obj && obj.type;
      return t === 'slides' ? ['slides'] : t === 'doc' ? ['blocks'] : t === 'sheet' ? ['sheets'] : [];
    }
    if (level === 'slides') return ['elements'];
    if (level === 'sheets') return ['cells'];
    return [];
  }

  /* fractional key strictly between a and b ('' = min, null = max).
     Never returns a key with a trailing '0', so any key can be a bound. */
  function mid(a, b) {
    let p = '';
    for (let i = 0; ; i++) {
      const ca = i < a.length ? DIG.indexOf(a[i]) : 0;
      const cb = (b !== null && i < b.length) ? DIG.indexOf(b[i]) : 62;
      if (cb - ca > 1) return p + DIG[(ca + cb) >> 1];
      p += DIG[ca];
      if (cb - ca === 1) b = null;    // lower-bound the rest of a only
    }
  }
  /* deterministic evenly spread seed keys: fixed width, last digit never '0' */
  function keyWidth(n) { let w = 1, cap = 61; while (cap < n) { w++; cap *= 62; } return w; }
  function seedKey(i, w) {
    let s = DIG[(i % 61) + 1]; i = Math.floor(i / 61);
    for (let k = 1; k < w; k++) { s = DIG[i % 62] + s; i = Math.floor(i / 62); }
    return s;
  }

  /* ---------- replica ---------- */
  function create(siteId) {
    return {
      site: siteId || rnd(),
      clock: 0,                       // lamport
      seq: 0,                         // per-site op counter
      cnt: 0,                         // per-site char counter (all RGAs)
      objs: new Map(),                // objKey -> record
      kids: new Map(),                // parentKey -> Map(list -> [objKey])
      seen: new Set(),                // 'site:seq' of applied ops
      vec: {},                        // site -> contiguous applied seq
      log: [],                        // applied ops (incl. relayed), apply order
      pending: [],                    // buffered not-yet-causally-ready ops
    };
  }

  function ensureObj(rep, key) {
    let o = rep.objs.get(key);
    if (!o) {
      o = { id: '', alive: null, F: {}, T: {} };   // F: field->reg, T: field->rga
      if (key) {
        const j = key.lastIndexOf(SEP), i = key.lastIndexOf(SEP, j - 1);
        o.id = key.slice(j + 1);
        const par = key.slice(0, i), list = key.slice(i + 1, j);
        let m = rep.kids.get(par); if (!m) rep.kids.set(par, m = new Map());
        let a = m.get(list); if (!a) m.set(list, a = []);
        a.push(key);
      }
      rep.objs.set(key, o);
    }
    return o;
  }

  const wins = (L, s, reg) => !reg || L > reg.L || (L === reg.L && s > reg.s);
  const aliveOf = o => !!(o && o.alive && o.alive.v);
  const posV = o => (o.F['~pos'] ? String(o.F['~pos'].v) : '');

  /* ---------- RGA (per text field) ---------- */
  function ensureRga(o, f) {
    let r = o.T[f];
    if (!r) o.T[f] = r = { nodes: new Map(), root: [], txt: '', vis: null, dirty: true };
    return r;
  }
  function rgaInsert(r, id, parId, ch, L, s, c) {
    if (r.nodes.has(id)) return;
    const n = { ch, L, s, c, del: false, kids: [] };
    r.nodes.set(id, n);
    const sib = parId ? r.nodes.get(parId).kids : r.root;
    let k = 0;                        // siblings desc by (L, s, c): newer first
    while (k < sib.length) {
      const m = r.nodes.get(sib[k]);
      if (m.L > L || (m.L === L && (m.s > s || (m.s === s && m.c > c)))) k++; else break;
    }
    sib.splice(k, 0, id);
    r.dirty = true;
  }
  function rgaRender(r) {
    if (!r.dirty && r.vis) return;
    const out = [], ids = [], st = [];
    for (let i = r.root.length - 1; i >= 0; i--) st.push(r.root[i]);
    while (st.length) {
      const id = st.pop(), n = r.nodes.get(id);
      if (!n.del) { out.push(n.ch); ids.push(id); }
      for (let i = n.kids.length - 1; i >= 0; i--) st.push(n.kids[i]);
    }
    r.txt = out.join(''); r.vis = ids; r.dirty = false;
  }

  /* ---------- apply one op; false = causally not ready yet ---------- */
  function applyOp(rep, op) {
    const dk = op.s + ':' + op.q;
    if (rep.seen.has(dk)) return true;
    if (op.t === 'set') {
      const o = ensureObj(rep, op.o), r = o.F[op.f];
      if (wins(op.L, op.s, r)) o.F[op.f] = { v: op.v, L: op.L, s: op.s };
    } else if (op.t === 'add' || op.t === 'del') {
      const o = ensureObj(rep, op.o);
      if (wins(op.L, op.s, o.alive)) o.alive = { v: op.t === 'add', L: op.L, s: op.s };
    } else if (op.t === 'tins') {
      const o = ensureObj(rep, op.o), r = ensureRga(o, op.f);
      if (op.par && !r.nodes.has(op.par)) return false;
      let par = op.par || null;
      for (let i = 0; i < op.str.length; i++) {
        const id = op.s + '#' + (op.c0 + i);
        rgaInsert(r, id, par, op.str[i], op.L, op.s, op.c0 + i);
        par = id;                     // chain: a typed run stays contiguous
      }
    } else if (op.t === 'tdel') {
      const o = rep.objs.get(op.o), r = o && o.T[op.f];
      if (!r) return false;
      for (const id of op.ids) if (!r.nodes.has(id)) return false;
      for (const id of op.ids) { const n = r.nodes.get(id); if (!n.del) { n.del = true; r.dirty = true; } }
    } // unknown op types: record as seen, apply nothing
    rep.seen.add(dk);
    rep.log.push(op);
    if (op.L > rep.clock) rep.clock = op.L;
    while (rep.seen.has(op.s + ':' + ((rep.vec[op.s] || 0) + 1))) rep.vec[op.s] = (rep.vec[op.s] || 0) + 1;
    return true;
  }

  function applyRemote(rep, ops) {
    let queue = ops.concat(rep.pending);
    rep.pending = [];
    for (;;) {
      const defer = []; let prog = false;
      for (const op of queue) {
        if (rep.seen.has(op.s + ':' + op.q)) continue;         // duplicate
        if (applyOp(rep, op)) prog = true; else defer.push(op);
      }
      if (!prog || !defer.length) {
        const m = new Map();
        for (const op of defer) m.set(op.s + ':' + op.q, op);  // dedup buffer
        rep.pending = [...m.values()];
        return;
      }
      queue = defer;
    }
  }

  /* ---------- materialize plain workspace ---------- */
  function buildObj(rep, key) {
    const o = rep.objs.get(key), level = levelOf(key), out = {};
    if (key && level !== 'cells') out.id = o.id;
    for (const f of Object.keys(o.F).sort()) {
      if (f.charCodeAt(0) === 126 /* ~ */ || o.F[f].v === undefined) continue;
      out[f] = cloneV(o.F[f].v);
    }
    for (const f of Object.keys(o.T).sort()) { const r = o.T[f]; rgaRender(r); out[f] = r.txt; }
    if (level === 'blocks' && Array.isArray(out.runs)) {
      let s = ''; for (const rn of out.runs) s += (rn && rn.text) || '';
      if (s !== (out.text || '')) delete out.runs;   // merged text invalidated runs
    }
    const km = rep.kids.get(key);
    for (const l of expLists(level, out).sort()) {
      const live = [];
      for (const ck of (km && km.get(l)) || []) { const c = rep.objs.get(ck); if (aliveOf(c)) live.push([ck, c]); }
      if (l === 'cells') {
        live.sort((a, b) => a[1].id < b[1].id ? -1 : 1);
        const cells = {};
        for (const [ck, c] of live) cells[c.id] = buildObj(rep, ck);
        out.cells = cells;
      } else {
        live.sort((a, b) => {
          const pa = posV(a[1]), pb = posV(b[1]);
          return pa < pb ? -1 : pa > pb ? 1 : (a[1].id < b[1].id ? -1 : 1);
        });
        out[l] = live.map(([ck]) => buildObj(rep, ck));
      }
    }
    return out;
  }
  function toWorkspace(rep) { ensureObj(rep, ''); return buildObj(rep, ''); }

  /* ---------- deterministic seeding (no ops; all replicas must seed the
     identical workspace object to share char/pos identity) ---------- */
  function fromWorkspace(rep, ws) {
    rep.objs = new Map(); rep.kids = new Map(); rep.seen = new Set();
    rep.vec = {}; rep.log = []; rep.pending = [];
    seedObj(rep, '', ws);
    return rep;
  }
  function seedObj(rep, key, obj) {
    const o = ensureObj(rep, key), level = levelOf(key);
    if (key) o.alive = { v: true, L: 0, s: SEED };
    const lists = expLists(level, obj), isBlock = level === 'blocks';
    for (const f of Object.keys(obj)) {
      if ((f === 'id' && key !== '') || f.startsWith('__') || f.startsWith('~')) continue;
      if (lists.includes(f) || (isBlock && f === 'text')) continue;
      o.F[f] = { v: cloneV(obj[f]), L: 0, s: SEED };
    }
    if (isBlock && typeof obj.text === 'string') {
      const r = ensureRga(o, 'text');
      let par = null;
      for (let i = 0; i < obj.text.length; i++) { const id = SEED + '#' + i; rgaInsert(r, id, par, obj.text[i], 0, SEED, i); par = id; }
    }
    for (const l of lists) {
      if (l === 'cells') {
        const cs = obj.cells || {};
        for (const k of Object.keys(cs)) seedObj(rep, childKey(key, 'cells', k), cs[k]);
      } else {
        const arr = obj[l] || [], w = keyWidth(arr.length);
        let n = 0;
        for (const it of arr) {
          if (!it || it.id == null) continue;
          const ck = childKey(key, l, String(it.id));
          if (rep.objs.has(ck)) continue;             // duplicate id: first wins
          seedObj(rep, ck, it);
          rep.objs.get(ck).F['~pos'] = { v: seedKey(n++, w), L: 0, s: SEED };
        }
      }
    }
  }

  /* ---------- local diff -> ops ---------- */
  function localChange(rep, nextWs) {
    const base = toWorkspace(rep);
    const ops = [];
    const emit = op => { op.s = rep.site; op.q = ++rep.seq; op.L = ++rep.clock; applyOp(rep, op); ops.push(op); };
    diffObj(rep, emit, '', base, nextWs);
    return ops;
  }

  function diffObj(rep, emit, key, oldO, newO) {
    const level = levelOf(key);
    const lists = expLists(level, newO || oldO);
    const isBlock = level === 'blocks';
    const names = new Set([...(oldO ? Object.keys(oldO) : []), ...Object.keys(newO)]);
    for (const f of names) {
      if ((f === 'id' && key !== '') || f.startsWith('__') || f.startsWith('~')) continue;
      if (lists.includes(f) || (isBlock && f === 'text')) continue;
      const ov = oldO ? oldO[f] : undefined, nv = newO[f];
      if (!jeq(ov, nv)) emit({ t: 'set', o: key, f, v: cloneV(nv) });
    }
    if (isBlock) diffText(rep, emit, key, oldO ? oldO.text : undefined, newO.text);
    for (const l of lists) {
      if (l === 'cells') diffCells(rep, emit, key, (oldO && oldO.cells) || {}, newO.cells || {});
      else diffList(rep, emit, key, l, (oldO && oldO[l]) || [], newO[l] || []);
    }
  }

  /* linear prefix/suffix diff on the rendered RGA text */
  function diffText(rep, emit, key, oldT, newT) {
    if (typeof oldT !== 'string') oldT = undefined;
    if (typeof newT !== 'string') newT = undefined;
    if (oldT === newT) return;
    if (newT === undefined) newT = '';              // app dropped the field: empty it
    if (oldT === undefined) {                       // fresh block: creates the RGA
      emit({ t: 'tins', o: key, f: 'text', par: '', c0: (rep.cnt += newT.length) - newT.length, str: newT });
      return;
    }
    const rec = rep.objs.get(key), r = rec.T.text;
    rgaRender(r);
    const ol = oldT.length, nl = newT.length, mn = Math.min(ol, nl);
    let p = 0; while (p < mn && oldT[p] === newT[p]) p++;
    let sfx = 0; while (sfx < mn - p && oldT[ol - 1 - sfx] === newT[nl - 1 - sfx]) sfx++;
    if (ol - sfx > p) emit({ t: 'tdel', o: key, f: 'text', ids: r.vis.slice(p, ol - sfx) });
    const ins = newT.slice(p, nl - sfx);
    if (ins) {
      const c0 = rep.cnt; rep.cnt += ins.length;
      emit({ t: 'tins', o: key, f: 'text', par: p > 0 ? r.vis[p - 1] : '', c0, str: ins });
    }
  }

  function diffCells(rep, emit, tabKey, oldC, newC) {
    for (const k of new Set([...Object.keys(oldC), ...Object.keys(newC)])) {
      const ck = childKey(tabKey, 'cells', k), ov = oldC[k], nv = newC[k];
      if (nv == null) { if (ov != null) emit({ t: 'del', o: ck }); continue; }
      if (ov == null) {
        const existed = rep.objs.has(ck);           // tombstoned: diff vs stored state
        emit({ t: 'add', o: ck });
        diffObj(rep, emit, ck, existed ? buildObj(rep, ck) : undefined, nv);
      } else if (!jeq(ov, nv)) diffObj(rep, emit, ck, ov, nv);
    }
  }

  /* longest strictly-pos-increasing chain keeps its keys; the rest get fresh
     fractional keys — an insert never renumbers neighbours */
  function stableSet(items) {                       // items: [{id, p}] desired order
    const n = items.length, best = new Array(n).fill(0), prev = new Array(n).fill(-1);
    let bi = -1;
    for (let i = 0; i < n; i++) {
      if (items[i].p === null) continue;
      best[i] = 1;
      for (let j = 0; j < i; j++)
        if (items[j].p !== null && items[j].p < items[i].p && best[j] + 1 > best[i]) { best[i] = best[j] + 1; prev[i] = j; }
      if (bi < 0 || best[i] > best[bi]) bi = i;
    }
    const out = new Set();
    while (bi >= 0) { out.add(items[bi].id); bi = prev[bi]; }
    return out;
  }

  function diffList(rep, emit, parKey, list, oldArr, newArr) {
    const oldById = new Map();
    for (const it of oldArr) if (it && it.id != null && !oldById.has(it.id)) oldById.set(it.id, it);
    const items = [], seenIds = new Set();
    for (const it of newArr) { if (!it || it.id == null || seenIds.has(it.id)) continue; seenIds.add(it.id); items.push(it); }
    for (const id of oldById.keys()) if (!seenIds.has(id)) emit({ t: 'del', o: childKey(parKey, list, String(id)) });
    const curPos = id => {
      const o = rep.objs.get(childKey(parKey, list, String(id)));
      return (o && oldById.has(id) && o.F['~pos']) ? String(o.F['~pos'].v) : null;
    };
    const stable = stableSet(items.map(it => ({ id: it.id, p: curPos(it.id) })));
    let last = '';
    for (let i = 0; i < items.length; i++) {
      const it = items[i], ck = childKey(parKey, list, String(it.id)), kept = oldById.has(it.id);
      const p = curPos(it.id);
      if (kept && stable.has(it.id) && p !== null && p > last) last = p;
      else {
        let bound = null;
        for (let j = i + 1; j < items.length; j++) {
          const q = curPos(items[j].id);
          if (stable.has(items[j].id) && q !== null && q > last) { bound = q; break; }
        }
        last = mid(last, bound);
        emit({ t: 'set', o: ck, f: '~pos', v: last });
      }
      if (kept) diffObj(rep, emit, ck, oldById.get(it.id), it);
      else {
        const existed = rep.objs.has(ck);           // resurrection (e.g. undo)
        emit({ t: 'add', o: ck });
        diffObj(rep, emit, ck, existed ? buildObj(rep, ck) : undefined, it);
      }
    }
  }

  /* ---------- public API ---------- */
  Zen.CRDT = {
    create,
    fromWorkspace,
    toWorkspace,
    localChange,
    applyRemote,
    encodeOps: ops => JSON.stringify(ops),          // compact JSON for the wire
    decodeOps: s => JSON.parse(s),
    stateVector: rep => Object.assign({}, rep.vec), // site -> contiguous seq
    opsSince: (rep, sv) => rep.log.filter(op => op.q > (sv[op.s] || 0)),
  };
})();
