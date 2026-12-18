/* Minimal ZIP reader (counterpart to 80-zip.js) for OOXML import. */
(function () {
  const dv = b => new DataView(b.buffer, b.byteOffset, b.byteLength);
  Zen.inflate = async function (bytes, format, maxBytes = Infinity) {
    const stream = new Blob([bytes]).stream().pipeThrough(new DecompressionStream(format));
    if (!Number.isFinite(maxBytes)) return new Uint8Array(await new Response(stream).arrayBuffer());
    // Count actual output as it arrives, even for a false central directory size.
    const reader = stream.getReader(), chunks = [];
    let length = 0;
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      length += value.length;
      if (length > maxBytes) {
        await reader.cancel();
        throw new Error('解压后文件过大，请分批迁移。');
      }
      chunks.push(value);
    }
    const result = new Uint8Array(length);
    let offset = 0;
    for (const chunk of chunks) { result.set(chunk, offset); offset += chunk.length; }
    return result;
  };

  /* bytes -> Map(name -> Uint8Array), read via the central directory. */
  Zen.unzip = async function (bytes, limits) {
    const d = dv(bytes);
    // locate End Of Central Directory (scan back over the max comment length)
    let eocd = -1;
    for (let i = bytes.length - 22; i >= Math.max(0, bytes.length - 22 - 65535); i--) {
      if (d.getUint32(i, true) === 0x06054b50) { eocd = i; break; }
    }
    if (eocd < 0) throw new Error('not a ZIP file (no end-of-central-directory record)');
    let count = d.getUint16(eocd + 10, true);
    let cdOffset = d.getUint32(eocd + 16, true);
    // ZIP64 end-of-central-directory locator sits just before the EOCD
    if (cdOffset === 0xFFFFFFFF || count === 0xFFFF) {
      const loc = eocd - 20;
      if (loc >= 0 && d.getUint32(loc, true) === 0x07064b50) {
        const z64 = Number(d.getBigUint64(loc + 8, true));
        if (d.getUint32(z64, true) === 0x06064b50) {
          count = Number(d.getBigUint64(z64 + 32, true));
          cdOffset = Number(d.getBigUint64(z64 + 48, true));
        }
      }
    }
    if (limits && count > limits.entries) throw new Error('备份包内文件过多，请分批迁移。');
    let remaining = limits?.bytes ?? Infinity;
    const out = new Map();
    let p = cdOffset;
    const dec = new TextDecoder();
    for (let i = 0; i < count; i++) {
      if (limits?.cancelled?.()) throw new Error('已取消检查。');
      if (p + 46 > bytes.length) throw new Error('ZIP 目录不完整。');
      if (d.getUint32(p, true) !== 0x02014b50) throw new Error('ZIP 目录损坏。');
      const flags = d.getUint16(p + 8, true);
      const crc = d.getUint32(p + 16, true);
      const method = d.getUint16(p + 10, true);
      let csize = d.getUint32(p + 20, true);
      const nameLen = d.getUint16(p + 28, true);
      const extraLen = d.getUint16(p + 30, true);
      const commentLen = d.getUint16(p + 32, true);
      let localOff = d.getUint32(p + 42, true);
      const nameBytes = bytes.subarray(p + 46, p + 46 + nameLen);
      let name = dec.decode(nameBytes);
      if (limits) {
        if ((flags & 1) || ![0, 8].includes(method)) throw new Error('备份包已加密或压缩方式不支持，请先在本机解压。');
        if (!(flags & 0x800) && name.includes('\ufffd')) name = new TextDecoder('gb18030').decode(nameBytes);
        name = name.replace(/\\/g, '/').replace(/^(\.\/)+/, '');
        if (/^(\/|[a-z]:)|(^|\/)\.\.(\/|$)|\0/i.test(name) || out.has(name))
          throw new Error('备份包包含越界或重复路径。');
      }
      // ZIP64 extra field for oversized entries
      if (csize === 0xFFFFFFFF || localOff === 0xFFFFFFFF) {
        let e = p + 46 + nameLen;
        const end = e + extraLen;
        while (e + 4 <= end) {
          const hid = d.getUint16(e, true), hsz = d.getUint16(e + 2, true);
          if (hid === 0x0001) {
            let q = e + 4;
            const usizeIs64 = d.getUint32(p + 24, true) === 0xFFFFFFFF;
            if (usizeIs64) q += 8;
            if (csize === 0xFFFFFFFF) { csize = Number(d.getBigUint64(q, true)); q += 8; }
            if (localOff === 0xFFFFFFFF) localOff = Number(d.getBigUint64(q, true));
            break;
          }
          e += 4 + hsz;
        }
      }
      p += 46 + nameLen + extraLen + commentLen;
      if (name.endsWith('/')) continue; // directory entry
      // read the local header to find where the data actually starts
      if (d.getUint32(localOff, true) !== 0x04034b50) {
        if (limits) throw new Error('备份包缺少文件头。');
        continue;
      }
      const lNameLen = d.getUint16(localOff + 26, true);
      const lExtraLen = d.getUint16(localOff + 28, true);
      const start = localOff + 30 + lNameLen + lExtraLen;
      const raw = bytes.subarray(start, start + csize);
      try {
        if (raw.length !== csize || (method === 0 && raw.length > remaining)) throw new Error('文件不完整或解压后过大。');
        const data = method === 8 ? await Zen.inflate(raw, 'deflate-raw', remaining) : raw.slice();
        if (limits && Zen.crc32(data) !== crc) throw new Error('文件校验失败。');
        remaining -= data.length;
        out.set(name, data);
      } catch (e) {
        throw new Error('could not decompress "' + name + '": ' + e.message);
      }
    }
    if (!out.size) throw new Error('ZIP archive contains no readable entries');
    return out;
  };

  const td = new TextDecoder();
  Zen.zipText = (files, name) => {
    const b = files.get(name);
    return b ? td.decode(b) : null;
  };
  /* Parse an OOXML part into a Document; throws with the part name on failure. */
  Zen.zipXml = function (files, name) {
    const txt = Zen.zipText(files, name);
    if (txt == null) return null;
    const doc = new DOMParser().parseFromString(txt, 'application/xml');
    const err = doc.querySelector('parsererror');
    if (err) throw new Error('malformed XML in ' + name);
    return doc;
  };
  /* Namespace-agnostic helpers: OOXML prefixes vary between producers. */
  Zen.xTag = (el, local) => {
    const out = [];
    if (!el) return out;
    for (const n of el.getElementsByTagName('*')) if (n.localName === local) out.push(n);
    return out;
  };
  Zen.xFirst = (el, local) => Zen.xTag(el, local)[0] || null;
  Zen.xKids = (el, local) => {
    const out = [];
    if (!el) return out;
    for (const n of el.children) if (n.localName === local) out.push(n);
    return out;
  };
  Zen.xAttr = function (el, local) {
    if (!el) return null;
    for (const a of el.attributes) if (a.localName === local) return a.value;
    return null;
  };
  /* Resolve a relationship id via a _rels part. */
  Zen.relTargets = function (files, relsPath) {
    const map = new Map();
    let doc = null;
    try { doc = Zen.zipXml(files, relsPath); } catch (e) { return map; }
    if (!doc) return map;
    for (const r of Zen.xTag(doc, 'Relationship')) {
      map.set(r.getAttribute('Id'), { target: r.getAttribute('Target'), type: r.getAttribute('Type') || '', mode: r.getAttribute('TargetMode') || '' });
    }
    return map;
  };
  /* Resolve an OOXML relative target ("../media/x.png") against a part path. */
  Zen.resolvePart = function (basePart, target) {
    if (!target) return null;
    if (target.startsWith('/')) return target.slice(1);
    const baseDir = basePart.includes('/') ? basePart.slice(0, basePart.lastIndexOf('/')) : '';
    const parts = (baseDir ? baseDir.split('/') : []);
    for (const seg of target.split('/')) {
      if (seg === '.' || seg === '') continue;
      if (seg === '..') parts.pop();
      else parts.push(seg);
    }
    return parts.join('/');
  };
  Zen.bytesToDataUrl = function (bytes, path) {
    const ext = (path || '').split('.').pop().toLowerCase();
    const mime = { png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', gif: 'image/gif',
      bmp: 'image/bmp', svg: 'image/svg+xml', webp: 'image/webp', tiff: 'image/tiff', emf: '', wmf: '' }[ext];
    if (!mime) return null; // EMF/WMF etc. cannot be shown in a browser
    return 'data:' + mime + ';base64,' + Zen.bytesToB64(bytes);
  };
  Zen.EMU = 9525; // EMU per CSS pixel
})();
