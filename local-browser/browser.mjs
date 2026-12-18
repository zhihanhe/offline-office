// One visible, temporary browser. DevTools is a private pipe to our child
// process, never a listening port or a connection to a regular profile.
import { spawn } from 'node:child_process';
import { existsSync, mkdtempSync } from 'node:fs';
import { rm } from 'node:fs/promises';
import { join } from 'node:path';
import { homedir, tmpdir } from 'node:os';
import { StringDecoder } from 'node:string_decoder';

export function installed() {
  const paths = {};
  if (process.platform === 'darwin') {
    for (const [key, app] of Object.entries({ chrome: 'Google Chrome', edge: 'Microsoft Edge' })) {
      paths[key] = ['/Applications', join(homedir(), 'Applications')].map(p => join(p, app + '.app/Contents/MacOS', app));
    }
  } else if (process.platform === 'win32') {
    const dirs = [process.env.PROGRAMFILES, process.env['PROGRAMFILES(X86)'], process.env.LOCALAPPDATA].filter(Boolean);
    paths.chrome = dirs.map(p => join(p, 'Google/Chrome/Application/chrome.exe'));
    paths.edge = dirs.map(p => join(p, 'Microsoft/Edge/Application/msedge.exe'));
  } else {
    paths.chrome = ['/usr/bin/google-chrome-stable', '/usr/bin/google-chrome', '/usr/bin/chromium', '/usr/bin/chromium-browser'];
    paths.edge = ['/usr/bin/microsoft-edge-stable', '/usr/bin/microsoft-edge'];
  }
  return Object.fromEntries(Object.entries(paths).map(([k, choices]) => [k, choices.find(existsSync)]).filter(([, v]) => v));
}

export class Browser {
  #pending = new Map();
  #count = 0;
  #closed = false;
  constructor(binary, firstURL, extra = []) {
    const dir = mkdtempSync(join(tmpdir(), 'woodbox-'));
    const child = this.child = spawn(binary, ['--remote-debugging-pipe', '--user-data-dir=' + dir,
      '--no-first-run', '--no-default-browser-check', '--disable-sync', '--disable-background-networking',
      ...extra, firstURL], { stdio: ['ignore', 'ignore', 'ignore', 'pipe', 'pipe'] });
    this.finished = new Promise(resolve => {
      child.once('close', async () => {
        this.#fail();
        try { await rm(dir, { recursive: true, force: true, maxRetries: 6, retryDelay: 250 }); }
        catch { console.warn('临时浏览器目录清理失败，请关闭独立窗口后删除 ' + dir); }
        resolve();
      });
    });
    child.on('error', () => this.#fail());
    const [, , , input, output] = child.stdio;
    input.on('error', () => this.#fail());
    output.on('error', () => this.#fail());
    output.on('end', () => this.#fail());
    const decoder = new StringDecoder('utf8');
    let buffer = '';
    output.on('data', chunk => {
      const incoming = decoder.write(chunk);
      let start = 0, at;
      while ((at = incoming.indexOf('\0', start)) !== -1) {
        const line = buffer + incoming.slice(start, at);
        buffer = '';
        start = at + 1;
        let packet;
        try { packet = JSON.parse(line); } catch { continue; }
        const pending = this.#pending.get(packet.id);
        if (!pending) continue;
        clearTimeout(pending.timer);
        this.#pending.delete(packet.id);
        if (packet.error) pending.reject(new Error('browser'));
        else pending.resolve(packet.result);
      }
      buffer += incoming.slice(start);
      if (buffer.length > 64 * 1024 * 1024) this.child.kill();
    });
  }

  #fail() {
    this.#closed = true;
    for (const { timer, reject } of this.#pending.values()) { clearTimeout(timer); reject(new Error('closed')); }
    this.#pending.clear();
  }

  get closed() { return this.#closed; }

  send(method, params = {}, sessionId, ms = 15000) {
    if (this.closed) return Promise.reject(new Error('closed'));
    return new Promise((resolve, reject) => {
      const id = ++this.#count;
      const timer = setTimeout(() => { this.#pending.delete(id); reject(new Error('timeout')); }, ms);
      this.#pending.set(id, { resolve, reject, timer });
      this.child.stdio[3].write(JSON.stringify({ id, sessionId, method, params }) + '\0');
    });
  }

  async list() {
    const { targetInfos } = await this.send('Target.getTargets', { filter: [{ type: 'page' }] });
    return targetInfos.filter(t => t.type === 'page' && !t.subtype)
      .map(({ targetId, title, url }) => ({ id: targetId, title, url }));
  }

  async check(tab) {
    const { targetInfo } = await this.send('Target.getTargetInfo', { targetId: tab.id });
    if (targetInfo.type !== 'page' || targetInfo.url !== tab.url) throw Error('changed');
  }

  async show(tab) {
    await this.check(tab);
    await this.send('Target.activateTarget', { targetId: tab.id });
  }

  async read(tab, expression, images) {
    await this.check(tab);
    const { sessionId } = await this.send('Target.attachToTarget', { targetId: tab.id, flatten: true });
    try {
      const result = await this.send('Runtime.evaluate',
        { expression, returnByValue: true, awaitPromise: true }, sessionId, 45000);
      if (result.exceptionDetails || !result.result.value) throw Error('changed');
      const data = result.result.value;
      if (images && data.imageSlots?.length) await this.#images(data, sessionId);
      await this.check(tab);
      return data;
    } finally {
      await this.send('Target.detachFromTarget', { sessionId }).catch(() => {});
    }
  }

  // Only already rendered <img> nodes from the selected note are eligible.
  // Intersect them with Chromium's image resource list. No network fallback.
  async #images(clip, session) {
    const resource = new Map();
    try {
      await this.send('Page.enable', {}, session);
      const { frameTree } = await this.send('Page.getResourceTree', {}, session);
      for (const r of frameTree.resources) {
        if (r.type === 'Image' && /^https:\/\//.test(r.url) && r.contentSize > 0 && r.contentSize < 8 * 1024 * 1024 &&
            /^image\/(png|gif|jpeg|webp)$/.test(r.mimeType)) resource.set(r.url, { ...r, frameId: frameTree.frame.id });
      }
      for (const { src, slot } of clip.imageSlots.slice(0, 40)) {
        const r = resource.get(src);
        if (!r || !/^woodbox-[a-f0-9]+-\d+$/.test(slot)) continue;
        try {
          const file = await this.send('Page.getResourceContent', { frameId: r.frameId, url: r.url }, session, 3000);
          if (!file.base64Encoded || !file.content || clip.html.length + file.content.length > 16 * 1024 * 1024) continue;
          const prefix = { 'image/png': 'iVBORw0KGgo', 'image/jpeg': '/9j/', 'image/gif': 'R0lGOD', 'image/webp': 'UklGR' };
          if (!file.content.startsWith(prefix[r.mimeType]) || !/^[A-Za-z0-9+/]+=*$/.test(file.content)) continue;
          const next = clip.html.replace(slot, 'data:' + r.mimeType + ';base64,' + file.content);
          if (next !== clip.html) { clip.html = next; clip.missing--; }
        } catch { /* Keep the placeholder and report the missing image. */ }
      }
    } catch { /* No resources available. */ }
    for (const { slot, label } of clip.imageSlots) {
      if (/^woodbox-[a-f0-9]+-\d+$/.test(slot)) {
        clip.html = clip.html.replace('<img src="' + slot + '" alt="' + label + '">', () => '〔图片未保存 · ' + label + '〕');
      }
    }
    delete clip.imageSlots;
  }

  async close() {
    if (!this.closed) await this.send('Browser.close', {}, undefined, 1000).catch(() => {});
    const force = setTimeout(() => this.child.kill(), 2500);
    try { await this.finished; } finally { clearTimeout(force); }
  }
}
