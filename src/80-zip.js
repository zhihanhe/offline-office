/* Minimal ZIP writer (for .pptx/.docx/.xlsx). Deflates via CompressionStream
   when available, otherwise stores uncompressed. */
(function () {
  const CRC_TABLE = (() => {
    const t = new Uint32Array(256);
    for (let n = 0; n < 256; n++) {
      let c = n;
      for (let k = 0; k < 8; k++) c = (c & 1) ? (0xEDB88320 ^ (c >>> 1)) : (c >>> 1);
      t[n] = c >>> 0;
    }
    return t;
  })();
  function crc32(bytes) {
    let c = 0xFFFFFFFF;
    for (let i = 0; i < bytes.length; i++) c = CRC_TABLE[(c ^ bytes[i]) & 0xFF] ^ (c >>> 8);
    return (c ^ 0xFFFFFFFF) >>> 0;
  }

  Zen.crc32 = crc32;

  async function deflateRaw(bytes) {
    if (typeof CompressionStream === 'undefined') return null;
    try {
      const cs = new CompressionStream('deflate-raw');
      const resp = new Response(new Blob([bytes]).stream().pipeThrough(cs));
      return new Uint8Array(await resp.arrayBuffer());
    } catch (e) { return null; }
  }

  const te = new TextEncoder();

  /* entries: [{name: 'path/in/zip.xml', data: Uint8Array|string}] -> Blob */
  Zen.zip = async function (entries) {
    const now = new Date();
    const dosTime = ((now.getHours() << 11) | (now.getMinutes() << 5) | (now.getSeconds() >> 1)) & 0xFFFF;
    const dosDate = (((now.getFullYear() - 1980) << 9) | ((now.getMonth() + 1) << 5) | now.getDate()) & 0xFFFF;
    const chunks = [];
    const central = [];
    let offset = 0;
    const push = b => { chunks.push(b); offset += b.length; };
    const u16 = v => new Uint8Array([v & 255, (v >> 8) & 255]);
    const u32 = v => new Uint8Array([v & 255, (v >> 8) & 255, (v >> 16) & 255, (v >>> 24) & 255]);

    for (const e of entries) {
      const nameB = te.encode(e.name);
      const data = typeof e.data === 'string' ? te.encode(e.data) : e.data;
      const crc = crc32(data);
      let stored = data, method = 0;
      const deflated = await deflateRaw(data);
      if (deflated && deflated.length < data.length) { stored = deflated; method = 8; }
      const localOffset = offset;
      push(u32(0x04034b50));
      push(u16(20)); push(u16(0)); push(u16(method));
      push(u16(dosTime)); push(u16(dosDate));
      push(u32(crc)); push(u32(stored.length)); push(u32(data.length));
      push(u16(nameB.length)); push(u16(0));
      push(nameB);
      push(stored);
      central.push({ nameB, method, crc, csize: stored.length, usize: data.length, localOffset });
    }
    const cdStart = offset;
    for (const c of central) {
      push(u32(0x02014b50));
      push(u16(20)); push(u16(20)); push(u16(0)); push(u16(c.method));
      push(u16(dosTime)); push(u16(dosDate));
      push(u32(c.crc)); push(u32(c.csize)); push(u32(c.usize));
      push(u16(c.nameB.length)); push(u16(0)); push(u16(0));
      push(u16(0)); push(u16(0)); push(u32(0));
      push(u32(c.localOffset));
      push(c.nameB);
    }
    const cdSize = offset - cdStart;
    push(u32(0x06054b50));
    push(u16(0)); push(u16(0));
    push(u16(central.length)); push(u16(central.length));
    push(u32(cdSize)); push(u32(cdStart));
    push(u16(0));
    return new Blob(chunks, { type: 'application/zip' });
  };

  Zen.xesc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&apos;' }[c]));
  /* Normalize any CSS color to RRGGBB (no #) via canvas. */
  const colCanvas = document.createElement('canvas').getContext('2d');
  Zen.hex6 = function (color, fallback) {
    if (!color) return fallback || '000000';
    colCanvas.fillStyle = '#000';
    colCanvas.fillStyle = color;
    const v = colCanvas.fillStyle;
    if (/^#[0-9a-f]{6}$/i.test(v)) return v.slice(1).toUpperCase();
    const m = /^rgba?\((\d+),\s*(\d+),\s*(\d+)/.exec(v);
    if (m) return [m[1], m[2], m[3]].map(n => (+n).toString(16).padStart(2, '0')).join('').toUpperCase();
    return fallback || '000000';
  };
  /* data URL -> {bytes, ext, mime} */
  Zen.dataUrlBytes = function (src) {
    const m = /^data:([^;,]+)?(;base64)?,(.*)$/s.exec(src);
    if (!m) return null;
    const mime = m[1] || 'application/octet-stream';
    const bytes = m[2] ? Zen.b64ToBytes(m[3]) : new TextEncoder().encode(decodeURIComponent(m[3]));
    const ext = mime === 'image/png' ? 'png' : mime === 'image/jpeg' ? 'jpg' : mime === 'image/gif' ? 'gif' : mime === 'image/svg+xml' ? 'svg' : 'bin';
    return { bytes, ext, mime };
  };
})();
