/* PDF standard security handler — decryption only (PDF 32000-1 §7.6, PDF 2.0 §7.6.4).

   SCOPE, DELIBERATELY LIMITED: we decrypt a file when the user supplies the
   correct password, and we handle the everyday "owner password only" case — a
   file that opens with the EMPTY user password but carries no-print / no-edit
   flags — so a decrypted copy can be saved. That is exactly what `qpdf --decrypt`
   and macOS Preview do for documents the user can already open.
   There is NO password guessing, brute force or dictionary search in here, and
   no way past a user password the user does not know: a wrong password returns
   {ok:false, needsPassword:true} and we stop. Do not add one. */
(function () {
  /* ---------- byte helpers ---------- */
  const latin1 = bytes => {
    let s = '';
    const CH = 0x8000;
    for (let i = 0; i < bytes.length; i += CH) s += String.fromCharCode.apply(null, bytes.subarray(i, i + CH));
    return s;
  };
  const enc = s => {
    const out = new Uint8Array(s.length);
    for (let i = 0; i < s.length; i++) out[i] = s.charCodeAt(i) & 0xff;
    return out;
  };
  const cat = parts => {
    let n = 0;
    for (const p of parts) n += p.length;
    const out = new Uint8Array(n);
    let o = 0;
    for (const p of parts) { out.set(p, o); o += p.length; }
    return out;
  };
  const eqBytes = (a, b) => {
    if (a.length !== b.length) return false;
    let d = 0;
    for (let i = 0; i < a.length; i++) d |= a[i] ^ b[i];
    return d === 0;
  };
  const le32 = n => {
    const b = new Uint8Array(4);
    new DataView(b.buffer).setInt32(0, n | 0, true);
    return b;
  };

  /* ---------- MD5 (RFC 1321) — WebCrypto has none ---------- */
  const MD5_S = [7, 12, 17, 22, 7, 12, 17, 22, 7, 12, 17, 22, 7, 12, 17, 22,
    5, 9, 14, 20, 5, 9, 14, 20, 5, 9, 14, 20, 5, 9, 14, 20,
    4, 11, 16, 23, 4, 11, 16, 23, 4, 11, 16, 23, 4, 11, 16, 23,
    6, 10, 15, 21, 6, 10, 15, 21, 6, 10, 15, 21, 6, 10, 15, 21];
  const MD5_K = (() => {
    const k = new Int32Array(64);
    for (let i = 0; i < 64; i++) k[i] = (Math.abs(Math.sin(i + 1)) * 4294967296) | 0;
    return k;
  })();
  function md5(msg) {
    const len = msg.length;
    const nBlocks = ((len + 8) >> 6) + 1;
    const buf = new Uint8Array(nBlocks * 64);
    buf.set(msg);
    buf[len] = 0x80;
    const dv = new DataView(buf.buffer);
    dv.setUint32(nBlocks * 64 - 8, (len << 3) >>> 0, true);
    dv.setUint32(nBlocks * 64 - 4, Math.floor(len / 536870912), true);
    let a0 = 0x67452301 | 0, b0 = 0xefcdab89 | 0, c0 = 0x98badcfe | 0, d0 = 0x10325476 | 0;
    const M = new Int32Array(16);
    for (let blk = 0; blk < nBlocks; blk++) {
      for (let i = 0; i < 16; i++) M[i] = dv.getInt32(blk * 64 + i * 4, true);
      let A = a0, B = b0, C = c0, D = d0;
      for (let i = 0; i < 64; i++) {
        let F, g;
        if (i < 16) { F = (B & C) | (~B & D); g = i; }
        else if (i < 32) { F = (D & B) | (~D & C); g = (5 * i + 1) & 15; }
        else if (i < 48) { F = B ^ C ^ D; g = (3 * i + 5) & 15; }
        else { F = C ^ (B | ~D); g = (7 * i) & 15; }
        F = (F + A + MD5_K[i] + M[g]) | 0;
        A = D; D = C; C = B;
        const r = MD5_S[i];
        B = (B + ((F << r) | (F >>> (32 - r)))) | 0;
      }
      a0 = (a0 + A) | 0; b0 = (b0 + B) | 0; c0 = (c0 + C) | 0; d0 = (d0 + D) | 0;
    }
    const out = new Uint8Array(16), ov = new DataView(out.buffer);
    ov.setInt32(0, a0, true); ov.setInt32(4, b0, true); ov.setInt32(8, c0, true); ov.setInt32(12, d0, true);
    return out;
  }

  /* ---------- RC4 (symmetric: same routine encrypts and decrypts) ---------- */
  function rc4(key, data) {
    const S = new Uint8Array(256);
    for (let i = 0; i < 256; i++) S[i] = i;
    let j = 0, t;
    for (let i = 0; i < 256; i++) {
      j = (j + S[i] + key[i % key.length]) & 255;
      t = S[i]; S[i] = S[j]; S[j] = t;
    }
    const out = new Uint8Array(data.length);
    let i = 0;
    j = 0;
    for (let k = 0; k < data.length; k++) {
      i = (i + 1) & 255;
      j = (j + S[i]) & 255;
      t = S[i]; S[i] = S[j]; S[j] = t;
      out[k] = data[k] ^ S[(S[i] + S[j]) & 255];
    }
    return out;
  }

  /* ---------- AES + SHA-2 via WebCrypto ---------- */
  const ZERO16 = new Uint8Array(16);
  function subtle() {
    const c = (typeof crypto !== 'undefined') && crypto.subtle;
    if (!c) throw new Error('crypto.subtle unavailable — PDF decryption needs a secure context (https:// or localhost)');
    return c;
  }
  const sha = async (bits, bytes) => new Uint8Array(await subtle().digest('SHA-' + bits, bytes));

  /* AES-CBC decrypt with NO padding removal. WebCrypto always validates+strips
     PKCS#7, so we append one block engineered to decrypt to a full 0x10 pad
     block: WebCrypto strips exactly that block and every real block survives. */
  async function aesCbcNoPad(keyBytes, iv, ct) {
    if (ct.length === 0) return new Uint8Array(0);
    if (ct.length % 16) throw new Error('AES ciphertext is not a multiple of 16 bytes');
    const k = await subtle().importKey('raw', keyBytes, { name: 'AES-CBC' }, false, ['encrypt', 'decrypt']);
    const tail = new Uint8Array(16);
    for (let i = 0; i < 16; i++) tail[i] = ct[ct.length - 16 + i] ^ 0x10;
    // one raw block encryption: CBC with a zero IV over a single block == ECB
    const extra = new Uint8Array(await subtle().encrypt({ name: 'AES-CBC', iv: ZERO16 }, k, tail));
    const full = new Uint8Array(ct.length + 16);
    full.set(ct);
    full.set(extra.subarray(0, 16), ct.length);
    return new Uint8Array(await subtle().decrypt({ name: 'AES-CBC', iv }, k, full));
  }
  /* AES-CBC encrypt with no padding (algorithm 2.B): drop the pad block WebCrypto adds. */
  async function aesCbcEncNoPad(keyBytes, iv, pt) {
    const k = await subtle().importKey('raw', keyBytes, { name: 'AES-CBC' }, false, ['encrypt']);
    const out = new Uint8Array(await subtle().encrypt({ name: 'AES-CBC', iv }, k, pt));
    return out.subarray(0, pt.length);
  }
  /* PDF stream/string form: 16-byte IV prefix, PKCS#5-padded body. */
  async function aesDecrypt(keyBytes, data) {
    if (data.length === 0) return data;
    if (data.length < 16) throw new Error('AES data too short to hold an IV');
    const out = await aesCbcNoPad(keyBytes, data.subarray(0, 16), data.subarray(16));
    const n = out.length ? out[out.length - 1] : 0;
    if (n >= 1 && n <= 16 && n <= out.length) {
      let ok = true;
      for (let i = out.length - n; i < out.length; i++) if (out[i] !== n) ok = false;
      if (ok) return out.subarray(0, out.length - n);
    }
    return out; // sloppy producer: keep the bytes rather than mangle them
  }

  /* ---------- password padding / encoding ---------- */
  const PAD = new Uint8Array([
    0x28, 0xBF, 0x4E, 0x5E, 0x4E, 0x75, 0x8A, 0x41, 0x64, 0x00, 0x4E, 0x56, 0xFF, 0xFA, 0x01, 0x08,
    0x2E, 0x2E, 0x00, 0xB6, 0xD0, 0x68, 0x3E, 0x80, 0x2F, 0x0C, 0xA9, 0xFE, 0x64, 0x53, 0x69, 0x7A]);
  function padPassword(pw) { // Algorithm 2 step (a); pw is a latin1/PDFDoc string
    const b = new Uint8Array(32);
    const n = Math.min(pw.length, 32);
    for (let i = 0; i < n; i++) b[i] = pw.charCodeAt(i) & 0xff;
    b.set(PAD.subarray(0, 32 - n), n);
    return b;
  }
  function utf8Password(pw) { // R5/R6: UTF-8, truncated to 127 bytes (SASLprep not applied)
    const b = new TextEncoder().encode(pw);
    return b.length > 127 ? b.subarray(0, 127) : b;
  }

  /* ---------- key derivation, revisions 2-4 ---------- */
  function fileKeyLegacy(padded, O, P, id, r, n, encryptMetadata) {
    const parts = [padded, O.subarray(0, 32), le32(P), id];
    if (r >= 4 && !encryptMetadata) parts.push(new Uint8Array([0xff, 0xff, 0xff, 0xff]));
    let h = md5(cat(parts));
    if (r >= 3) for (let i = 0; i < 50; i++) h = md5(h.subarray(0, n));
    return h.slice(0, n);
  }
  function userValueLegacy(key, id, r) { // Algorithm 4 (r=2) / 5 (r>=3)
    if (r === 2) return rc4(key, PAD);
    let h = md5(cat([PAD, id]));
    h = rc4(key, h);
    for (let i = 1; i <= 19; i++) {
      const k2 = new Uint8Array(key.length);
      for (let j = 0; j < key.length; j++) k2[j] = key[j] ^ i;
      h = rc4(k2, h);
    }
    return h; // 16 bytes, compared against U[0..16] for r>=3
  }
  /* Algorithm 7 in reverse: the OWNER password the user typed unwraps /O into
     the padded user password. Spec-prescribed, not an attack. */
  function paddedUserFromOwner(ownerPw, O, r, n) {
    let h = md5(padPassword(ownerPw));
    if (r >= 3) for (let i = 0; i < 50; i++) h = md5(h);
    const key = h.subarray(0, n);
    if (r === 2) return rc4(key, O);
    let data = O;
    for (let i = 19; i >= 0; i--) {
      const k2 = new Uint8Array(n);
      for (let j = 0; j < n; j++) k2[j] = key[j] ^ i;
      data = rc4(k2, data);
    }
    return data;
  }

  /* ---------- key derivation, revisions 5-6 (AES-256) ---------- */
  async function hash2B(pw, salt, udata, r) { // algorithm 2.B (r=6); plain SHA-256 for r=5
    let k = await sha(256, cat([pw, salt, udata]));
    if (r === 5) return k;
    let e = new Uint8Array([0]);
    for (let i = 0; i < 64 || e[e.length - 1] > i - 32; i++) {
      const unit = cat([pw, k, udata]);
      const k1 = new Uint8Array(unit.length * 64);
      for (let j = 0; j < 64; j++) k1.set(unit, j * unit.length);
      e = await aesCbcEncNoPad(k.subarray(0, 16), k.subarray(16, 32), k1);
      let sum = 0;
      for (let j = 0; j < 16; j++) sum += e[j];
      const mod = sum % 3;
      k = await sha(mod === 0 ? 256 : mod === 1 ? 384 : 512, e);
    }
    return k.slice(0, 32);
  }

  /* ---------- per-object key, V<5 (Algorithm 1) ---------- */
  function objectKey(fileKey, objNum, gen, isAes) {
    const ext = new Uint8Array(fileKey.length + 5 + (isAes ? 4 : 0));
    ext.set(fileKey);
    let i = fileKey.length;
    ext[i++] = objNum & 0xff; ext[i++] = (objNum >> 8) & 0xff; ext[i++] = (objNum >> 16) & 0xff;
    ext[i++] = gen & 0xff; ext[i++] = (gen >> 8) & 0xff;
    if (isAes) { ext[i++] = 0x73; ext[i++] = 0x41; ext[i++] = 0x6c; ext[i++] = 0x54; } // "sAlT"
    return md5(ext).subarray(0, Math.min(fileKey.length + 5, 16));
  }

  /* ---------- /P permission bits (table 22) ---------- */
  function permissionsOf(P) {
    const p = (P === undefined || P === null) ? -1 : (P | 0);
    const bit = n => (p & (1 << (n - 1))) !== 0;
    return {
      print: bit(3), modify: bit(4), copy: bit(5), annotate: bit(6),
      fillForms: bit(9), extract: bit(10), assemble: bit(11), printHighRes: bit(12),
    };
  }

  /* ---------- the handler ---------- */
  async function open(encDict, idArray, password, resolve) {
    if (!encDict) return null;
    const rv = v => {
      let n = 0;
      while (v && v.ref) {
        if (!resolve) throw new Error('/Encrypt holds an indirect value; pass a resolve() to Zen.PdfCrypto.open');
        if (++n > 32) throw new Error('/Encrypt reference loop');
        v = resolve(v);
      }
      return v;
    };
    const d = rv(encDict).dict || rv(encDict);
    if (!d || typeof d !== 'object') throw new Error('/Encrypt is not a dictionary');

    const nameOf = v => (v && v.name !== undefined) ? v.name : null;
    const numOf = (v, dflt) => (typeof v === 'number' ? v : dflt);
    const bytesOf = v => (v && v.str !== undefined) ? enc(v.str) : new Uint8Array(0);

    const filter = nameOf(rv(d.Filter));
    if (filter !== 'Standard') {
      return { ok: false, unsupported: true, reason: 'unsupported security handler /' + (filter || '?') };
    }
    const V = numOf(rv(d.V), 0);
    const R = numOf(rv(d.R), V >= 5 ? 6 : (V < 2 ? 2 : 3));
    const P = numOf(rv(d.P), -1) | 0;
    const O = bytesOf(rv(d.O)), U = bytesOf(rv(d.U));
    const OE = bytesOf(rv(d.OE)), UE = bytesOf(rv(d.UE));
    const encryptMetadata = rv(d.EncryptMetadata) !== false;
    const id = idArray ? enc(idArray) : new Uint8Array(0);

    /* key length in bits; some files put bytes in /Length, some omit it entirely */
    let keyBits = numOf(rv(d.Length), 0);
    const CF = (rv(d.CF) || {}).dict || {};
    const cfEntry = nm => {
      if (!nm || nm === 'Identity') return { cfm: 'Identity', bits: 0 };
      const fd = (rv(CF[nm]) || {}).dict;
      if (!fd) throw new Error('crypt filter /' + nm + ' missing from /CF');
      let bits = numOf(rv(fd.Length), 0);
      if (bits && bits < 40) bits *= 8;
      return { cfm: nameOf(rv(fd.CFM)) || 'None', bits };
    };
    let stmF, strF;
    if (V >= 4) {
      stmF = cfEntry(nameOf(rv(d.StmF)) || 'Identity');
      strF = cfEntry(nameOf(rv(d.StrF)) || 'Identity');
      if (!keyBits) keyBits = stmF.bits || strF.bits || 128;
    } else {
      const bits = V === 1 ? 40 : (keyBits || 40);
      stmF = strF = { cfm: 'V2', bits };
      keyBits = bits;
    }
    if (keyBits < 40) keyBits *= 8;
    for (const f of [stmF, strF]) {
      if (!['Identity', 'None', 'V2', 'AESV2', 'AESV3'].includes(f.cfm)) throw new Error('unsupported crypt filter method /' + f.cfm);
    }
    const n = V >= 5 ? 32 : Math.max(5, Math.min(16, keyBits >> 3));

    /* ----- authenticate. Try the EMPTY user password first: if it opens, the
       file has no user password (owner-restrictions only) and the file key we
       get is the same one any password would yield. ----- */
    let fileKey = null, authAs = null, ownerOnly = false, permsVerified = null;

    if (V >= 5 || R >= 5) {
      if (U.length < 48 || O.length < 48) throw new Error('malformed /U or /O for AES-256 (need 48 bytes)');
      if (R !== 5 && R !== 6) throw new Error('unsupported revision R=' + R + ' for V=5');
      const tryUser = async pw => {
        const h = await hash2B(pw, U.subarray(32, 40), new Uint8Array(0), R);
        if (!eqBytes(h, U.subarray(0, 32))) return null;
        const ik = await hash2B(pw, U.subarray(40, 48), new Uint8Array(0), R);
        if (UE.length !== 32) throw new Error('/UE must be 32 bytes');
        return aesCbcNoPad(ik, ZERO16, UE);
      };
      const tryOwner = async pw => {
        const u48 = U.subarray(0, 48);
        const h = await hash2B(pw, O.subarray(32, 40), u48, R);
        if (!eqBytes(h, O.subarray(0, 32))) return null;
        const ik = await hash2B(pw, O.subarray(40, 48), u48, R);
        if (OE.length !== 32) throw new Error('/OE must be 32 bytes');
        return aesCbcNoPad(ik, ZERO16, OE);
      };
      fileKey = await tryUser(utf8Password(''));
      if (fileKey) { authAs = 'empty-user'; ownerOnly = true; }
      else if (password) {
        const pw = utf8Password(password);
        fileKey = await tryUser(pw);
        if (fileKey) authAs = 'user';
        else { fileKey = await tryOwner(pw); if (fileKey) authAs = 'owner'; }
      }
      /* /Perms is an AES-256-ECB'd copy of P — a free integrity check on the key */
      const permsRaw = bytesOf(rv(d.Perms));
      if (fileKey && permsRaw.length === 16) {
        const pd = await aesCbcNoPad(fileKey, ZERO16, permsRaw);
        permsVerified = pd[9] === 0x61 && pd[10] === 0x64 && pd[11] === 0x62; // "adb"
        if (permsVerified) {
          const pp = new DataView(pd.buffer, pd.byteOffset).getInt32(0, true);
          if (pp !== P) throw new Error('/Perms disagrees with /P — file tampered with');
        }
      }
    } else {
      if (R < 2 || R > 4) throw new Error('unsupported revision R=' + R);
      if (U.length < 16) throw new Error('malformed /U (need 32 bytes)');
      const tryPadded = padded => {
        const k = fileKeyLegacy(padded, O, P, id, R, n, encryptMetadata);
        const want = userValueLegacy(k, id, R);
        const got = R === 2 ? U.subarray(0, 32) : U.subarray(0, 16);
        return eqBytes(want.subarray(0, got.length), got) ? k : null;
      };
      fileKey = tryPadded(padPassword(''));
      if (fileKey) { authAs = 'empty-user'; ownerOnly = true; }
      else if (password) {
        fileKey = tryPadded(padPassword(password));
        if (fileKey) authAs = 'user';
        else if (O.length >= 32) {
          fileKey = tryPadded(paddedUserFromOwner(password, O.subarray(0, 32), R, n));
          if (fileKey) authAs = 'owner';
        }
      }
    }

    if (!fileKey) {
      return password
        ? { ok: false, needsPassword: true, reason: 'wrong password' }
        : { ok: false, needsPassword: true, reason: 'user password required' };
    }

    /* ----- decryption ----- */
    const decrypt = async (f, bytes, objNum, gen) => {
      if (!bytes || bytes.length === 0) return bytes || new Uint8Array(0);
      if (f.cfm === 'Identity' || f.cfm === 'None') return bytes;
      if (f.cfm === 'AESV3') return aesDecrypt(fileKey, bytes);
      if (V >= 5) throw new Error('crypt filter /' + f.cfm + ' is invalid for V=5');
      if (!Number.isInteger(objNum)) throw new Error('decrypt needs an object number for V<5');
      const k = objectKey(fileKey, objNum, gen || 0, f.cfm === 'AESV2');
      return f.cfm === 'AESV2' ? aesDecrypt(k, bytes) : rc4(k, bytes);
    };

    const isName = (v, nm) => v && v.name === nm;
    /* Convenience: deep-decrypt a parsed object value (70-pdf.js value format).
       Streams that are never encrypted (/XRef, and /Metadata when
       EncryptMetadata is false) are passed through untouched. */
    const decryptValue = async (val, objNum, gen) => {
      if (val === null || typeof val !== 'object') return val;
      if (val.ref || val.name !== undefined) return val;
      if (val.str !== undefined) return { str: latin1(await decrypt(strF, enc(val.str), objNum, gen)) };
      if (Array.isArray(val)) {
        const out = [];
        for (const v of val) out.push(await decryptValue(v, objNum, gen));
        return out;
      }
      if (val.stream) {
        const sd = {};
        for (const [k, v] of Object.entries(val.stream.dict)) sd[k] = await decryptValue(v, objNum, gen);
        const t = val.stream.dict.Type;
        const skip = isName(t, 'XRef') || (!encryptMetadata && isName(t, 'Metadata'));
        return { stream: { dict: sd, bytes: skip ? val.stream.bytes : await decrypt(stmF, val.stream.bytes, objNum, gen) } };
      }
      if (val.dict) {
        const dd = {};
        for (const [k, v] of Object.entries(val.dict)) dd[k] = await decryptValue(v, objNum, gen);
        return { dict: dd };
      }
      return val;
    };

    return {
      ok: true,
      key: fileKey,
      v: V,
      r: R,
      p: P,
      keyBits: n * 8,
      perms: permissionsOf(P),
      ownerOnly,          // true when the EMPTY user password opens it (restrictions only)
      authAs,             // 'empty-user' | 'user' | 'owner'
      encryptMetadata,
      permsVerified,      // R5/6 only: /Perms cross-check result, else null
      cfStm: stmF.cfm,
      cfStr: strF.cfm,
      decryptStream: (bytes, objNum, gen) => decrypt(stmF, bytes, objNum, gen),
      decryptString: async (s, objNum, gen) => latin1(await decrypt(strF, enc(s), objNum, gen)),
      decryptValue,
    };
  }

  Zen.PdfCrypto = {
    open,
    permissionsOf,
    _: { md5, rc4, aesDecrypt, aesCbcNoPad, aesCbcEncNoPad, hash2B, objectKey, fileKeyLegacy, userValueLegacy, padPassword, PAD },
  };
})();
