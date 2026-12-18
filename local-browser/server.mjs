// The web UI never receives a browser endpoint. It may request only fixed
// migration operations using a per-launch secret and short-lived tab handles.
import { createServer } from 'node:http';
import { randomBytes } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { mkdir, writeFile, readFile, rename, unlink } from 'node:fs/promises';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { Source } from './source.mjs';

function assets() {
  const load = file => readFileSync(new URL(file, import.meta.url), 'utf8');
  const template = load('../offline-office.html');
  const [head, code] = template.split('<script>\n', 2);
  const marker = '/* ==== src/90-boot.js ==== */';
  if (!code?.includes(marker)) throw Error('请先构建主应用。');
  const shell = head.replace(/script-src 'sha256-[^']+'/, "script-src 'self'")
    .replace(/connect-src [^;]+;/, "connect-src 'self' https: http://localhost:* http://127.0.0.1:*;")
    .replace(/<script type="application\/json" id="zenoffice-data">.*?<\/script>/s, '')
    .replace('小木箱 · 离线资料库', '小木箱 · 本地版')
    .replace('</head>', '<style>' + load('local.css') + '</style></head>');
  const scripts = [
    code.split(marker)[0].replace("if (!Zen.inbox) tree.append(item('浏览器扩展'", "if (!Zen.inbox) tree.append(item('本地连接'")
      .replaceAll('从网页迁移（电脑扩展）', '从网页迁移'),
    'window.__ZEN_SRC__=' + JSON.stringify(template),
    ...['convert.js','youdao-content.js','youdao-all.js'].map(name => load('../extension/' + name)),
    load('panel.js'), load('editor.js'),
  ];
  return new Map([
    ['/', ['text/html', shell + '<script src="/local.js"></script></body></html>']],
    ['/local.js', ['text/javascript', scripts.join('\n;\n')]],
  ]);
}

const messages = {
  invalid: '无法识别该操作，请刷新本地版。',
  changed: '笔记已切换、关闭或选择已过期。请刷新列表后重新勾选。',
  closed: '独立窗口已关闭或未能启动，请重新打开。',
  notRunning: '浏览器尚未运行，请先打开并登录笔记网页版。',
  browser: '浏览器未返回笔记。请等页面加载完成，刷新列表再试。',
  timeout: '浏览器响应超时，请检查页面和授权弹窗后重试。',
  permission: '浏览器未允许读取正文。请按下方提示授权，或改用独立窗口。',
  conflict: '另一页已经更新资料库。请先保存 HTML 副本，再刷新本页。',
  store: '无法读写本地资料库。请检查磁盘空间和目录权限，已有资料不会被覆盖。',
  large: '本地资料库单次写入上限为 256 MiB。请立即保存 HTML 备份。',
  expired: '本次连接已结束。请使用启动窗口中的新链接重新打开。',
  busy: '正在读取笔记，请稍后再试。',
};
const max = 256 * 1024 * 1024;
async function input(req, limit) {
  let length = 0;
  const chunks = [];
  for await (const chunk of req) {
    length += chunk.length;
    if (length > limit) throw Error('large');
    chunks.push(chunk);
  }
  return JSON.parse(Buffer.concat(chunks).toString('utf8'));
}

export async function serve({ port = 47831, dir = join(homedir(), '.xiaomuxiang'), source = new Source() } = {}) {
  const staticFiles = assets();
  const token = randomBytes(32).toString('hex');
  const file = join(dir, 'workspace.json');
  let revision = 0, workspace = null, origin, busy = false;
  await mkdir(dir, { recursive: true, mode: 0o700 });
  try {
    const previous = JSON.parse(await readFile(file, 'utf8'));
    if (!Array.isArray(previous.ws.docs) || !Number.isSafeInteger(previous.revision)) throw Error();
    workspace = previous.ws;
    revision = previous.revision;
  } catch (e) { if (e.code !== 'ENOENT') throw Error(messages.store); }

  let writes = Promise.resolve();
  async function persist({ revision: prev, ws }) {
    if (prev !== revision) throw Error('conflict');
    if (!ws || !Array.isArray(ws.docs)) throw Error('invalid');
    const tmp = file + '.' + randomBytes(12).toString('hex') + '.tmp';
    try {
      await writeFile(tmp, JSON.stringify({ revision: revision + 1, ws }), { mode: 0o600, flag: 'wx', flush: true });
      await rename(tmp, file);
    } catch {
      await unlink(tmp).catch(() => {});
      throw Error('store');
    }
    workspace = ws;
    return { revision: ++revision };
  }

  const server = createServer(async (req, res) => {
    const send = (status, body, type = 'application/json') => {
      res.writeHead(status, { 'Content-Type': type + '; charset=utf-8', 'Cache-Control': 'no-store',
        'Content-Security-Policy': "frame-ancestors 'none'; object-src 'none'; base-uri 'none'; form-action 'none'",
        'Cross-Origin-Resource-Policy': 'same-origin', 'Cross-Origin-Opener-Policy': 'same-origin',
        'Referrer-Policy': 'no-referrer', 'X-Frame-Options': 'DENY', 'X-Content-Type-Options': 'nosniff' });
      res.end(type === 'application/json' ? JSON.stringify(body) : body);
    };
    if ('http://' + req.headers.host !== origin || !req.socket.remoteAddress?.startsWith('127.0.0.1')) return send(403, {});
    if (req.method === 'GET' && staticFiles.has(req.url)) {
      const [type, text] = staticFiles.get(req.url);
      return send(200, text, type);
    }
    if (req.method !== 'POST' || !['/start','/save','/source'].includes(req.url)) return send(404, {});
    if (req.headers.origin !== origin || req.headers['x-woodbox'] !== token ||
        (req.headers['sec-fetch-site'] && req.headers['sec-fetch-site'] !== 'same-origin') ||
        req.headers['content-type'] !== 'application/json') return send(403, { message: messages.expired });
    try {
      const data = await input(req, req.url === '/save' ? max : 4096);
      if (req.url === '/start') return send(200, { revision, ws: workspace, browsers: source.info() });
      if (req.url === '/save') {
        const result = writes.then(() => persist(data));
        writes = result.catch(() => {});
        return send(200, await result);
      }
      if (busy) throw Error('busy');
      busy = true;
      try { return send(200, await source.action(data)); }
      finally { busy = false; }
    } catch (e) {
      const code = Object.hasOwn(messages, e.message) ? e.message : 'invalid';
      send(400, { code, message: messages[code] });
    }
  });
  await new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(port, '127.0.0.1', resolve);
  });
  origin = 'http://127.0.0.1:' + server.address().port;
  return {
    url: origin + '/#key=' + token, origin,
    async stop() {
      const ended = new Promise(resolve => server.close(resolve));
      await source.shutdown();
      await ended;
      await writes;
    },
  };
}
