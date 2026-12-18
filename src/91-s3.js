/* Minimal S3 REST client. No credential store, redirect handling or background work.
   Signing follows AWS SigV4 for S3 (no dot-segment normalization or double encoding). */
(function () {
  const utf8 = s => new TextEncoder().encode(s);
  const hex = bytes => Array.from(new Uint8Array(bytes), b => b.toString(16).padStart(2, '0')).join('');
  const digest = async data => hex(await crypto.subtle.digest('SHA-256', data));
  async function mac(key, text) {
    const k = await crypto.subtle.importKey('raw', key, { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
    return crypto.subtle.sign('HMAC', k, utf8(text));
  }
  const encode = s => encodeURIComponent(s).replace(/[!'()*]/g, c => '%' + c.charCodeAt(0).toString(16).toUpperCase());

  function destination(cfg, key) {
    let url;
    try { url = new URL(cfg.endpoint); } catch { throw new Error('请输入完整的 S3 服务地址。'); }
    const local = ['localhost', '127.0.0.1'].includes(url.hostname);
    if (url.protocol !== 'https:' && !(local && url.protocol === 'http:'))
      throw new Error('请使用 HTTPS，只有本机服务可使用 HTTP。');
    if (url.username || url.password || !/^https?:\/\/[^/?#\\@\s]+\/?$/i.test(cfg.endpoint))
      throw new Error('服务地址只需协议、主机和端口，请单独填写桶名。');
    if (!/^[a-z0-9][a-z0-9.-]{1,61}[a-z0-9]$/.test(cfg.bucket) || cfg.bucket.includes('..'))
      throw new Error('请检查存储桶名称，应为 3–63 位小写字母、数字、点或连字符。');
    if (!/^[a-z0-9-]+$/.test(cfg.region)) throw new Error('请检查区域名称。');
    if (cfg.virtual) {
      if (local || /^[\d.]+$/.test(url.hostname)) throw new Error('本机或 IP 地址请使用路径式寻址。');
      url.hostname = cfg.bucket + '.' + url.hostname;
    }
    if (key != null && (!key || /[\x00-\x1f\x7f]/.test(key) || key.split('/').some(p => p === '.' || p === '..') || utf8(key).length > 1024))
      throw new Error('请填写有效的对象键，不支持控制字符、独立的 . 或 .. 路径段，最长 1024 字节。');
    const base = cfg.virtual ? '' : '/' + cfg.bucket;
    const path = key == null ? base || '/' : base + '/' + key.split('/').map(encode).join('/');
    return { host: url.host, origin: url.origin, path };
  }

  async function sign(cfg, { key, query = {}, body, overwrite = false }, now = new Date()) {
    if (!globalThis.crypto?.subtle) throw new Error('浏览器不支持 Web Crypto，请使用新版浏览器打开本地 HTML。');
    const { host, origin, path } = destination(cfg, key);
    if (!cfg.access || !cfg.secret || /[^\x21-\x7e]/.test(cfg.access + cfg.secret + (cfg.token || '')))
      throw new Error('请检查 Access Key、Secret Key 和临时令牌。');
    const method = body == null ? 'GET' : 'PUT';
    if (method === 'PUT' && !key) throw new Error('上传需要对象键。');
    const search = Object.keys(query).sort().map(k => encode(k) + '=' + encode(query[k])).join('&');
    const stamp = now.toISOString().replace(/[:-]|\.\d{3}/g, '');
    const day = stamp.slice(0, 8);
    const payload = await digest(body == null ? new Uint8Array() : await body.arrayBuffer());
    const headers = { host, 'x-amz-date': stamp, 'x-amz-content-sha256': payload };
    if (cfg.token) headers['x-amz-security-token'] = cfg.token;
    if (body) {
      headers['content-type'] = body.type || 'application/octet-stream';
      if (!overwrite) headers['if-none-match'] = '*';
    }
    const names = Object.keys(headers).sort();
    const signed = names.join(';');
    const canonical = [method, path, search, names.map(n => n + ':' + headers[n] + '\n').join(''), signed, payload].join('\n');
    const scope = day + '/' + cfg.region + '/s3/aws4_request';
    const toSign = ['AWS4-HMAC-SHA256', stamp, scope, await digest(utf8(canonical))].join('\n');
    let signingKey = utf8('AWS4' + cfg.secret);
    for (const part of scope.split('/')) signingKey = await mac(signingKey, part);
    const signature = hex(await mac(signingKey, toSign));
    headers.authorization = 'AWS4-HMAC-SHA256 Credential=' + cfg.access + '/' + scope +
      ', SignedHeaders=' + signed + ', Signature=' + signature;
    delete headers.host; // the browser sets Host, including non-default ports
    return { url: origin + path + (search ? '?' + search : ''), headers, method };
  }

  async function request(cfg, options, signal) {
    const { url, headers, method } = await sign(cfg, options);
    let res;
    try {
      res = await fetch(url, {
        method, headers, body: options.body, signal, cache: 'no-store',
        credentials: 'omit', redirect: 'error', referrerPolicy: 'no-referrer',
      });
    } catch (err) {
      if (signal?.aborted) throw err;
      throw new Error('无法连接。请检查网络、地址、区域、证书和桶的 CORS 设置。上传中断时请先核对远端对象。');
    }
    if (!res.ok) {
      const code = /<Code>([A-Za-z0-9_-]+)<\/Code>/.exec(await res.text())?.[1];
      const hint = {
        400: '请检查区域、寻址方式和请求参数。',
        403: '请检查凭据、权限、区域及系统时间。',
        404: '找不到存储桶或对象，请检查对象键及大小写。',
        409: '写入冲突，请核对远端对象后重试。',
        412: '对象已存在，未覆盖。请换一个对象键，或明确允许覆盖。',
        501: '服务可能不支持条件写入。请先确认对象键再决定是否允许覆盖。',
      }[res.status];
      throw new Error('HTTP ' + res.status + (code ? ' · ' + code : '') + ' ' + (hint || '请求失败。'));
    }
    return res;
  }

  async function list(cfg, prefix, token, signal) {
    const query = { 'list-type': '2', 'max-keys': '50', prefix };
    if (token) query['continuation-token'] = token;
    const response = await request(cfg, { query }, signal);
    const xml = new DOMParser().parseFromString(await response.text(), 'application/xml');
    if (xml.documentElement.localName !== 'ListBucketResult') throw new Error('未收到 S3 对象列表，请检查是否使用了 API 地址。');
    const get = (n, name) => n.getElementsByTagNameNS('*', name)[0]?.textContent || '';
    return {
      next: get(xml, 'NextContinuationToken'),
      files: Array.from(xml.getElementsByTagNameNS('*', 'Contents'), n => ({
        key: get(n, 'Key'), size: Number(get(n, 'Size')),
      })),
    };
  }

  Zen.s3 = { destination, sign, list,
    get: async (cfg, key, signal) => (await request(cfg, { key }, signal)).blob(),
    put: (cfg, key, body, overwrite, signal) => request(cfg, { key, body, overwrite }, signal),
  };
})();
