#!/usr/bin/env python3
"""Generate encrypted-PDF fixtures for tests/browser/test-pdf-crypto.html.

Needs pikepdf (which bundles qpdf). Reproduce with:
    python3 -m venv venv && ./venv/bin/pip install pikepdf
    ./venv/bin/python tests/browser/gen-pdf-crypto-cases.py

Writes tests/browser/pdf-crypto-cases.json:  for every encrypted variant it
records the raw /Encrypt dictionary, the first /ID element, and, per object,
the ciphertext taken straight out of the file next to the plaintext qpdf
itself produces.  The browser harness must reproduce the plaintext.
"""
import base64, json, os, random, re, sys

import pikepdf
from pikepdf import Array, Dictionary, Name, Pdf, Permissions, Stream, String

HERE = os.path.dirname(os.path.abspath(__file__))
OUT_DIR = os.path.join(HERE, "_pdfs")

TRICKY = r"Zen (crypto) \ title \xe4\xf6\xfc"   # parens + backslash + high bytes


# --------------------------------------------------------------------------- #
# a minimal PDF value parser, enough for /Encrypt dicts and object headers
# --------------------------------------------------------------------------- #
WS = b" \t\r\n\f\x00"
DELIM = b"()<>[]{}/%"


class Parser:
    def __init__(self, buf, pos=0):
        self.b = buf
        self.p = pos

    def skip_ws(self):
        while self.p < len(self.b):
            c = self.b[self.p:self.p + 1]
            if c in WS:
                self.p += 1
            elif c == b"%":
                while self.p < len(self.b) and self.b[self.p:self.p + 1] not in b"\r\n":
                    self.p += 1
            else:
                return

    def name(self):
        self.p += 1
        s = b""
        while self.p < len(self.b):
            c = self.b[self.p:self.p + 1]
            if c in WS or c in DELIM:
                break
            if c == b"#":
                s += bytes([int(self.b[self.p + 1:self.p + 3], 16)])
                self.p += 3
            else:
                s += c
                self.p += 1
        return {"name": s.decode("latin-1")}

    def lit_string(self):
        self.p += 1
        depth, out = 1, bytearray()
        while self.p < len(self.b) and depth:
            c = self.b[self.p:self.p + 1]
            if c == b"\\":
                n = self.b[self.p + 1:self.p + 2]
                m = {b"n": 10, b"r": 13, b"t": 9, b"b": 8, b"f": 12}
                if n in m:
                    out.append(m[n])
                    self.p += 2
                elif n.isdigit():
                    oct_m = re.match(rb"[0-7]{1,3}", self.b[self.p + 1:self.p + 4])
                    out.append(int(oct_m.group(0), 8) & 0xFF)
                    self.p += 1 + len(oct_m.group(0))
                elif n in b"\r\n":
                    self.p += 2
                    if self.b[self.p - 1:self.p] == b"\r" and self.b[self.p:self.p + 1] == b"\n":
                        self.p += 1
                else:
                    out += n
                    self.p += 2
            elif c == b"(":
                depth += 1
                out += c
                self.p += 1
            elif c == b")":
                depth -= 1
                if depth:
                    out += c
                self.p += 1
            else:
                out += c
                self.p += 1
        return {"b64": base64.b64encode(bytes(out)).decode()}

    def hex_string(self):
        self.p += 1
        h = ""
        while self.p < len(self.b) and self.b[self.p:self.p + 1] != b">":
            c = self.b[self.p:self.p + 1].decode("latin-1")
            if c in "0123456789abcdefABCDEF":
                h += c
            self.p += 1
        self.p += 1
        if len(h) % 2:
            h += "0"
        return {"b64": base64.b64encode(bytes.fromhex(h)).decode()}

    def value(self):
        self.skip_ws()
        c = self.b[self.p:self.p + 1]
        if c == b"/":
            return self.name()
        if c == b"(":
            return self.lit_string()
        if self.b[self.p:self.p + 2] == b"<<":
            self.p += 2
            d = {}
            while True:
                self.skip_ws()
                if self.b[self.p:self.p + 2] == b">>":
                    self.p += 2
                    break
                if self.b[self.p:self.p + 1] != b"/":
                    self.p += 1
                    continue
                k = self.name()["name"]
                d[k] = self.value()
            return {"dict": d}
        if c == b"<":
            return self.hex_string()
        if c == b"[":
            self.p += 1
            arr = []
            while True:
                self.skip_ws()
                if self.b[self.p:self.p + 1] == b"]":
                    self.p += 1
                    break
                arr.append(self.value())
            return arr
        if self.b[self.p:self.p + 4] == b"true":
            self.p += 4
            return True
        if self.b[self.p:self.p + 5] == b"false":
            self.p += 5
            return False
        if self.b[self.p:self.p + 4] == b"null":
            self.p += 4
            return None
        m = re.match(rb"[+-]?(\d+\.?\d*|\.\d+)", self.b[self.p:self.p + 32])
        if not m:
            self.p += 1
            return None
        self.p += len(m.group(0))
        num = float(m.group(0))
        if num.is_integer() and num >= 0:
            save = self.p
            self.skip_ws()
            m2 = re.match(rb"(\d+)\s+R(?![a-zA-Z0-9])", self.b[self.p:self.p + 24])
            if m2:
                self.p += len(m2.group(0))
                return {"ref": [int(num), int(m2.group(1))]}
            self.p = save
        return int(num) if num.is_integer() else num


def objects_in(data):
    """-> {objnum: (gen, body_start_offset)} for every 'n g obj' in the file."""
    found = {}
    for m in re.finditer(rb"(\d+)\s+(\d+)\s+obj\b", data):
        if m.start() and data[m.start() - 1:m.start()].isalnum():
            continue
        found[int(m.group(1))] = (int(m.group(2)), m.end())
    return found


def read_obj(data, start):
    """Parse one object body; return (value, raw_stream_bytes|None)."""
    p = Parser(data, start)
    val = p.value()
    p.skip_ws()
    if data[p.p:p.p + 6] != b"stream":
        return val, None
    p.p += 6
    if data[p.p:p.p + 1] == b"\r":
        p.p += 1
    if data[p.p:p.p + 1] == b"\n":
        p.p += 1
    ln = val.get("dict", {}).get("Length")
    if isinstance(ln, int):
        end = p.p + ln
    else:
        end = data.index(b"endstream", p.p)
        while end > p.p and data[end - 1:end] in b"\r\n":
            end -= 1
    return val, data[p.p:end]


# --------------------------------------------------------------------------- #
# fixture construction
# --------------------------------------------------------------------------- #
def build_source(path):
    pdf = Pdf.new()
    font = pdf.make_indirect(Dictionary(Type=Name.Font, Subtype=Name.Type1, BaseFont=Name.Helvetica))
    lines = [f"BT /F1 11 Tf 40 {750 - i * 17} Td (ZENOFFICE CRYPTO LINE {i:03d} abcdefghijklmnopqrstuvwxyz) Tj ET"
             for i in range(40)]
    content = pdf.make_indirect(Stream(pdf, "\n".join(lines).encode()))
    page = pdf.make_indirect(Dictionary(
        Type=Name.Page, MediaBox=Array([0, 0, 612, 792]),
        Resources=Dictionary(Font=Dictionary(F1=font)), Contents=content))
    pdf.pages.append(pikepdf.Page(page))
    # a binary stream whose length is deliberately not a multiple of 16
    rnd = random.Random(1234)
    blob = bytes(rnd.randrange(256) for _ in range(1003))
    holder = pdf.make_indirect(Stream(pdf, blob))
    holder.stream_dict[Name.Type] = Name("/ZenBlob")
    # strings of assorted lengths, including one that spans several AES blocks
    pdf.Root[Name.ZenStrings] = pdf.make_indirect(Dictionary(
        Short=String(b"hi"),
        Tricky=String(TRICKY.encode("latin-1")),
        Long=String(("A long ZenOffice string that runs past a single AES block boundary " * 2).encode()),
        Blob=String(bytes(range(1, 200))),
    ))
    pdf.Root[Name.ZenBlobRef] = holder
    with pdf.open_metadata() as meta:
        meta["dc:title"] = "ZenOffice crypto fixture"
    pdf.save(path, compress_streams=False,
             object_stream_mode=pikepdf.ObjectStreamMode.disable, linearize=False)
    return path


def make_case(name, src, out, password_to_try, enc_kwargs, expect):
    pikepdf.open(src).save(
        out, encryption=pikepdf.Encryption(**enc_kwargs), compress_streams=False,
        object_stream_mode=pikepdf.ObjectStreamMode.disable, linearize=False)
    data = open(out, "rb").read()

    m = re.search(rb"/Encrypt\s+(\d+)\s+(\d+)\s+R", data)
    assert m, "no /Encrypt reference in " + out
    enc_num = int(m.group(1))
    objs = objects_in(data)
    enc_dict, _ = read_obj(data, objs[enc_num][1])

    mid = re.search(rb"/ID\s*\[\s*<([0-9A-Fa-f]*)>", data)
    id0 = base64.b64encode(bytes.fromhex(mid.group(1).decode())).decode() if mid else None

    # qpdf itself gives us the expected plaintext for every object
    ref = pikepdf.open(out, password=password_to_try if password_to_try is not None else "")
    items = []
    for num, (gen, start) in sorted(objs.items()):
        if num == enc_num:
            continue                                   # /Encrypt is never encrypted
        val, raw = read_obj(data, start)
        d = val.get("dict", {}) if isinstance(val, dict) else {}
        typ = d.get("Type", {}).get("name") if isinstance(d.get("Type"), dict) else None
        if typ in ("XRef", "ObjStm"):
            continue
        try:
            live = ref.get_object(num, gen)
        except Exception:
            continue
        if raw is not None:
            pt = bytes(live.read_raw_bytes())
            clear = typ == "Metadata" and expect.get("encryptMetadata") is False
            items.append({"kind": "metadata" if clear else "stream", "obj": num, "gen": gen,
                          "ct": base64.b64encode(raw).decode(), "pt": base64.b64encode(pt).decode()})
        for k, v in d.items():
            if isinstance(v, dict) and "b64" in v:
                try:
                    pv = bytes(live.get("/" + k))
                except Exception:
                    continue
                items.append({"kind": "string", "obj": num, "gen": gen, "key": k,
                              "ct": v["b64"], "pt": base64.b64encode(pv).decode()})
    for i in items:
        same = i["ct"] == i["pt"]
        if (i["kind"] == "metadata") != same:
            raise AssertionError(
                f"{name}: obj {i['obj']} kind={i['kind']} but ct==pt is {same} "
                "(a 'stream'/'string' item must really be encrypted; 'metadata' must not be)")
    assert any(i["kind"] == "stream" for i in items), "no stream items for " + name
    assert any(i["kind"] == "string" for i in items), "no string items for " + name
    case = {"name": name, "file": os.path.basename(out), "password": password_to_try,
            "id0": id0, "enc": enc_dict, "items": items}
    case.update(expect)
    return case


def main():
    os.makedirs(OUT_DIR, exist_ok=True)
    src = build_source(os.path.join(OUT_DIR, "source.pdf"))
    all_allowed = dict(accessibility=True, extract=True, modify_annotation=True,
                       modify_assembly=True, modify_form=True, modify_other=True,
                       print_lowres=True, print_highres=True)
    locked = dict(accessibility=True, extract=True, modify_annotation=False,
                  modify_assembly=False, modify_form=False, modify_other=False,
                  print_lowres=False, print_highres=False)
    locked_perms = {"print": False, "modify": False, "copy": True, "annotate": False,
                    "fillForms": False, "extract": True, "assemble": False, "printHighRes": False}

    cases = []
    def add(*a, **kw):
        cases.append(make_case(*a, **kw))

    # --- R=2, 40-bit RC4 -----------------------------------------------------
    add("R2-rc4-40-user", src, os.path.join(OUT_DIR, "r2.pdf"), "userpw",
        dict(owner="ownerpw", user="userpw", R=2, aes=False, metadata=False, allow=Permissions(**all_allowed)),
        {"expect": "ok", "v": 1, "r": 2, "cfStm": "V2", "ownerOnly": False, "authAs": "user"})
    add("R2-rc4-40-owner", src, os.path.join(OUT_DIR, "r2.pdf"), "ownerpw",
        dict(owner="ownerpw", user="userpw", R=2, aes=False, metadata=False, allow=Permissions(**all_allowed)),
        {"expect": "ok", "v": 1, "r": 2, "cfStm": "V2", "ownerOnly": False, "authAs": "owner"})

    # --- R=3, 128-bit RC4 ----------------------------------------------------
    add("R3-rc4-128-user", src, os.path.join(OUT_DIR, "r3.pdf"), "userpw",
        dict(owner="ownerpw", user="userpw", R=3, aes=False, metadata=False, allow=Permissions(**all_allowed)),
        {"expect": "ok", "v": 2, "r": 3, "cfStm": "V2", "ownerOnly": False, "authAs": "user"})
    add("R3-rc4-128-owner", src, os.path.join(OUT_DIR, "r3.pdf"), "ownerpw",
        dict(owner="ownerpw", user="userpw", R=3, aes=False, metadata=False, allow=Permissions(**all_allowed)),
        {"expect": "ok", "v": 2, "r": 3, "cfStm": "V2", "ownerOnly": False, "authAs": "owner"})

    # --- R=4, RC4 via crypt filter ------------------------------------------
    add("R4-rc4-cf-user", src, os.path.join(OUT_DIR, "r4rc4.pdf"), "userpw",
        dict(owner="ownerpw", user="userpw", R=4, aes=False, metadata=False, allow=Permissions(**all_allowed)),
        {"expect": "ok", "v": 4, "r": 4, "cfStm": "V2", "encryptMetadata": False,
         "ownerOnly": False, "authAs": "user"})

    # --- R=4, AESV2 ----------------------------------------------------------
    add("R4-aesv2-user", src, os.path.join(OUT_DIR, "r4aes.pdf"), "userpw",
        dict(owner="ownerpw", user="userpw", R=4, aes=True, allow=Permissions(**all_allowed)),
        {"expect": "ok", "v": 4, "r": 4, "cfStm": "AESV2", "ownerOnly": False, "authAs": "user"})
    add("R4-aesv2-owner", src, os.path.join(OUT_DIR, "r4aes.pdf"), "ownerpw",
        dict(owner="ownerpw", user="userpw", R=4, aes=True, allow=Permissions(**all_allowed)),
        {"expect": "ok", "v": 4, "r": 4, "cfStm": "AESV2", "ownerOnly": False, "authAs": "owner"})

    # --- R=4, AESV2, /EncryptMetadata false ---------------------------------
    add("R4-aesv2-nometa", src, os.path.join(OUT_DIR, "r4nometa.pdf"), "userpw",
        dict(owner="ownerpw", user="userpw", R=4, aes=True, metadata=False,
             allow=Permissions(**all_allowed)),
        {"expect": "ok", "v": 4, "r": 4, "cfStm": "AESV2", "encryptMetadata": False,
         "ownerOnly": False, "authAs": "user"})

    # --- owner-password-only (write protection): empty user password ---------
    add("R4-aesv2-owner-only", src, os.path.join(OUT_DIR, "r4owneronly.pdf"), "",
        dict(owner="ownerpw", user="", R=4, aes=True, allow=Permissions(**locked)),
        {"expect": "ok", "v": 4, "r": 4, "cfStm": "AESV2", "ownerOnly": True,
         "authAs": "empty-user", "perms": locked_perms})
    add("R6-aesv3-owner-only", src, os.path.join(OUT_DIR, "r6owneronly.pdf"), "",
        dict(owner="ownerpw", user="", R=6, allow=Permissions(**locked)),
        {"expect": "ok", "v": 5, "r": 6, "cfStm": "AESV3", "ownerOnly": True,
         "authAs": "empty-user", "perms": locked_perms})

    # --- R=6, AES-256 --------------------------------------------------------
    add("R6-aesv3-user", src, os.path.join(OUT_DIR, "r6.pdf"), "userpw",
        dict(owner="ownerpw", user="userpw", R=6, allow=Permissions(**all_allowed)),
        {"expect": "ok", "v": 5, "r": 6, "cfStm": "AESV3", "ownerOnly": False, "authAs": "user"})
    add("R6-aesv3-owner", src, os.path.join(OUT_DIR, "r6.pdf"), "ownerpw",
        dict(owner="ownerpw", user="userpw", R=6, allow=Permissions(**all_allowed)),
        {"expect": "ok", "v": 5, "r": 6, "cfStm": "AESV3", "ownerOnly": False, "authAs": "owner"})
    add("R6-aesv3-unicode", src, os.path.join(OUT_DIR, "r6uni.pdf"), "pässwörd-Ünïcode-☃",
        dict(owner="ownerpw", user="pässwörd-Ünïcode-☃", R=6, allow=Permissions(**all_allowed)),
        {"expect": "ok", "v": 5, "r": 6, "cfStm": "AESV3", "ownerOnly": False, "authAs": "user"})

    # --- refusals: wrong / missing user password ----------------------------
    for base, r, aes in (("r3.pdf", 3, False), ("r4aes.pdf", 4, True), ("r6.pdf", 6, None)):
        src_case = next(c for c in cases if c["file"] == base)
        cases.append({"name": f"R{r}-wrong-password", "file": base, "password": "not-the-password",
                      "id0": src_case["id0"], "enc": src_case["enc"], "items": [],
                      "expect": "fail", "reason": "wrong password"})
        cases.append({"name": f"R{r}-no-password", "file": base, "password": "",
                      "id0": src_case["id0"], "enc": src_case["enc"], "items": [],
                      "expect": "fail", "reason": "user password required"})

    out = os.path.join(HERE, "pdf-crypto-cases.json")
    with open(out, "w") as f:
        json.dump({"cases": cases}, f)
    print(f"wrote {out}: {len(cases)} cases, {os.path.getsize(out)} bytes")
    for c in cases:
        print(f"  {c['name']:<24} {c['expect']:<5} items={len(c['items'])}")


if __name__ == "__main__":
    main()
