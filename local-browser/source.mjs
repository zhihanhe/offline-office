import { readFileSync } from 'node:fs';
import { randomBytes, createHash } from 'node:crypto';
import { Browser, installed } from './browser.mjs';
import { mac } from './mac.mjs';

const load = name => readFileSync(new URL('../extension/' + name, import.meta.url), 'utf8');
const capture = load('capture.js'), board = load('board.js'), youdao = load('youdao-read.js');
const hosts = JSON.parse(load('sources.json'));
const starts = { youdao: 'https://note.youdao.com/web/', evernote: 'https://www.evernote.com/client/web', notion: 'https://www.notion.so/' };
const matches = {
  youdao: /^https:\/\/note\.youdao\.com\/web\/(?:[?#]|$)/i,
  evernote: /^https:\/\/(?:www\.|app\.)?evernote\.com\/(?:client\/web|shard|notes?|Home\.action)(?:[/?#]|$)/i,
  notion: /^https:\/\/(?:(?:www\.|app\.)?notion\.(?:com|so)|(?:[a-z0-9-]+\.)?notion\.site)\//i,
};
const key = () => randomBytes(18).toString('hex');
export function allowed(provider, url) {
  if (!Object.hasOwn(matches, provider) || typeof url !== 'string' || !matches[provider].test(url)) return false;
  try {
    const parsed = new URL(url);
    return parsed.protocol === 'https:' && !parsed.username && !parsed.password && !parsed.port &&
      !/(?:^|\/)(?:login|sign[-_]?in|auth|password|oauth|sign[-_]?up|settings|join)(?:[/?#.]|$)/i.test(parsed.pathname + parsed.hash);
  } catch { return false; }
}

// Expressions come exclusively from packaged readers. Never interpolate a
// supplied script, tab URL, selector or network destination into executable code.
export function expression(tab, request, images) {
  const hash = createHash('sha256').update(tab.url).digest('hex');
  const provider = tab.provider;
  let code;
  if (request) {
    code = youdao + '\nreturn readYoudao(' + JSON.stringify(request) + ');';
  } else {
    code = capture + '\n' + board + '\n' +
      'const note=await captureNote(' + JSON.stringify(provider) + ',' + JSON.stringify(hosts[provider]) +
      ',' + JSON.stringify(images ? key() : null) + ');\n' + boardResult;
  }
  return '(async()=>{\n' +
    'const start=location.href, digest=await crypto.subtle.digest("SHA-256",new TextEncoder().encode(start));\n' +
    'if(Array.from(new Uint8Array(digest), b=>b.toString(16).padStart(2,"0")).join("")!==' + JSON.stringify(hash) +
    ' || location.href!==start || document.querySelector("input[type=password]")) return {error:"changed"};\n' +
    'const value=await (async()=>{\n' + code + '\n})();\n' +
    'return location.href===start ? value : {error:"changed"};\n})()';
}

const boardResult = String.raw`
if (location.origin === 'https://note.youdao.com' && (note.whiteboard || note.boardCanvas)) {
  const route = location.hash.split('?')[0];
  if (/^#\/file\/[\w-]+\/excalidraw\/[\w-]+\/?$/i.test(route)) {
    try {
      const raw = currentBoard(route);
      if (typeof raw !== 'string' || new TextEncoder().encode(raw).length > 12 * 1024 * 1024) return note;
      const scene = JSON.parse(raw);
      if (scene?.type === 'excalidraw' && Array.isArray(scene.elements) &&
          scene.elements.some(e => e && !e.isDeleted && Number.isFinite(e.x) && Number.isFinite(e.y))) {
        return { provider: 'youdao', url: location.origin + location.pathname + route, title: note.title || '有道白板',
          notebook: '', tags: [], parents: [], selection: false, missing: 0, html: '', board: raw };
      }
    } catch { /* retain the visible preview */ }
  }
}
return note;`;

function validRead(req) {
  const valid = str => typeof str === 'string' && /^[\w-]{1,160}$/.test(str);
  if (!req || !valid(req.job) || !['root','verify','list','children','file','resource','end'].includes(req.op) ||
      (!['root', 'end'].includes(req.op) && !valid(req.id))) throw Error('invalid');
  return { op: req.op, id: valid(req.id) ? req.id : undefined, job: req.job, last: valid(req.last) ? req.last : '',
    version: Number.isSafeInteger(req.version) ? req.version : undefined, convert: req.convert === true };
}

export class Source {
  #options;
  #handles = new Map();
  #windows = new Map();
  constructor(options = {}) {
    this.#options = { tools: installed(), existing: process.platform === 'darwin', mac,
      launch: (binary, url) => new Browser(binary, url), ...options };
  }
  info() {
    const choices = Object.keys(this.#options.tools);
    return { fresh: choices, existing: this.#options.existing ? [...choices, 'safari'] : [],
      opened: [...this.#windows].filter(([, b]) => !b.closed).map(([name]) => name) };
  }
  async close(browser) {
    const win = this.#windows.get(browser);
    this.#windows.delete(browser);
    for (const [id, tab] of this.#handles) if (tab.browser === browser && tab.mode === 'fresh') this.#handles.delete(id);
    if (win) await win.close();
  }
  async shutdown() {
    await Promise.all([...this.#windows.keys()].map(name => this.close(name)));
    this.#handles.clear();
  }
  async action({ op, browser, mode, provider, handle, request }) {
    if (op === 'release') {
      this.#handles.clear();
      return {};
    }
    if (op === 'open' || op === 'list' || op === 'close') {
      if (!['fresh', 'existing'].includes(mode) || !this.info()[mode].includes(browser) || !Object.hasOwn(starts, provider)) throw Error('invalid');
      if (op === 'close' && mode === 'fresh') { await this.close(browser); return {}; }
      const win = this.#windows.get(browser);
      if (op === 'open' && mode === 'fresh') {
        if (!win || win.closed) {
          const opened = this.#options.launch(this.#options.tools[browser], starts[provider]);
          this.#windows.set(browser, opened);
          await opened.list();
        } else {
          await win.send('Target.createTarget', { url: starts[provider] });
        }
        return {};
      }
      if (op !== 'list') throw Error('invalid');
      if (mode === 'fresh' && (!win || win.closed)) throw Error('closed');
      const found = mode === 'fresh' ? await win.list() : await this.#options.mac(browser, matches[provider].source);
      this.#handles.clear();
      const tabs = [];
      for (const t of found) {
        if (!allowed(provider, t.url)) continue;
        const id = key(), host = new URL(t.url).hostname;
        this.#handles.set(id, { ...t, provider, browser, mode, expires: Date.now() + 600000 });
        tabs.push({ handle: id, host, title: String(t.title || host).replace(/https?:\/\/\S+/g, host).slice(0, 130),
          board: provider === 'youdao' && /\/excalidraw\//i.test(new URL(t.url).hash) });
      }
      return { tabs };
    }
    const tab = this.#handles.get(handle);
    if (!tab || tab.expires < Date.now()) throw Error('changed');
    if (op === 'show') {
      if (tab.mode === 'existing') return this.#options.mac(tab.browser, matches[tab.provider].source, tab, null);
      const win = this.#windows.get(tab.browser);
      if (!win || win.closed) throw Error('closed');
      await win.show(tab);
      return {};
    }
    const batch = op === 'youdao';
    if ((!batch && op !== 'clip') || (batch && tab.provider !== 'youdao')) throw Error('invalid');
    const read = batch ? validRead(request) : null;
    if (read?.op === 'root') tab.job = read.job;
    if (read && read.job !== tab.job) throw Error('changed');
    if (read?.op === 'end') delete tab.job;
    const fresh = tab.mode === 'fresh';
    const code = expression(tab, read, fresh);
    let data;
    if (fresh) {
      const win = this.#windows.get(tab.browser);
      if (!win || win.closed) throw Error('closed');
      data = await win.read(tab, code, !batch);
    } else data = await this.#options.mac(tab.browser, matches[tab.provider].source, tab, code);
    if (data?.error === 'changed') throw Error('changed');
    if (data == null || typeof data !== 'object') throw Error('invalid');
    tab.expires = Date.now() + 600000;
    if (batch) return data;
    if (data.error) return { error: String(data.error).slice(0, 200) };
    if (data.provider !== tab.provider || !allowed(tab.provider, data.url) || new URL(data.url).origin !== new URL(tab.url).origin ||
        typeof data.html !== 'string' || data.html.length > 16 * 1024 * 1024) throw Error('changed');
    delete data.imageSlots;
    return data;
  }
}
