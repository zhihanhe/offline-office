"""Publish the standalone editor and the two MV3 archives with the standard library."""
from pathlib import Path
import hashlib
import json
import re
import subprocess
import zipfile

HERE = Path(__file__).resolve().parent
ROOT = HERE.parent
OUT = ROOT / "downloads"
OUT.mkdir(exist_ok=True)
subprocess.run([str(ROOT / "build.sh")], cwd=ROOT, check=True)
app = (ROOT / "offline-office.html").read_text(encoding="utf-8")
version = re.search(r"const version = '(\d+\.\d+\.\d+)';", (ROOT / "src/39-extensions.js").read_text()).group(1)
sources = json.loads((HERE / "sources.json").read_text())
origins = ["https://*." + host + "/*" for hosts in sources.values() for host in hosts]

# A self-save writes the unmodified, hashed standalone application. Only the
# extension page itself uses external, packaged scripts under the MV3 CSP.
head, script = app.split("<script>\n", 1)
script, _ = script.split("/* ==== src/90-boot.js ==== */", 1)
head = re.sub(r"script-src 'sha256-[^']+'", "script-src 'self'", head)
head = re.sub(r'<script type="application/json" id="zenoffice-data">.*?</script>', "", head, flags=re.S)
head = head.replace("小木箱 · 离线资料库", "小木箱 · 浏览器收件箱")
shared = ["sources.js", "capture.js", "board.js", "shared.js", "target.js"]
youdao = ["youdao-read.js", "youdao-content.js", "youdao-all.js"]
scripts = [*shared, "app.js", "template.js", *youdao, "convert.js", "library.js"]
html = head + "".join(f'<script src="{name}"></script>\n' for name in scripts) + "</body>\n</html>\n"
icons = {str(n): f"icons/{n}.png" for n in [16, 32, 48, 64, 96, 128, 256, 512]}
files = {name: (HERE / name).read_bytes() for name in (
    "capture.js", "board.js", "shared.js", "target.js", "convert.js", "library.js", *youdao, *icons.values()
)}
# An unpacked in-place upgrade can leave Chromium's old worker registration
# alive across a restart even though getManifest() shows the new version.
background = f"background-{version}.js"
files.update({
    background: (HERE / "background.js").read_bytes(),
    "library.html": html.encode(),
    "template.js": ("window.__ZEN_SRC__ = " + json.dumps(app, ensure_ascii=False) + ";\n").encode(),
    "sources.js": ("const noteHosts = " + json.dumps(sources) + ";\n").encode(),
    "app.js": script.encode(),
    "LICENSE": (ROOT / "LICENSE").read_bytes(),
})
for name, data in files.items():
    if name.endswith(".js"):
        subprocess.run(["node", "--check"], input=data, check=True)

sums = []


def package(name, entries):
    path = OUT / name
    with zipfile.ZipFile(path, "w") as z:
        for filename, data in sorted(entries.items()):
            info = zipfile.ZipInfo(filename, date_time=(2026, 1, 1, 0, 0, 0))
            info.external_attr = 0o100644 << 16
            z.writestr(info, data, compress_type=zipfile.ZIP_DEFLATED, compresslevel=9)
    sums.append(f"{hashlib.sha256(path.read_bytes()).hexdigest()}  {path.name}\n")
    print(path.name, path.stat().st_size, "bytes")


# A raw HTML file on GitHub is served as text/plain. A ZIP downloads directly
# and must only contain the public editor, never a saved local workspace.
package("xiaomuxiang-offline.zip", {"小木箱.html": (ROOT / "offline-office.html").read_bytes()})
for platform in ("chromium", "safari"):
    manifest = {
        "manifest_version": 3,
        "name": "小木箱搬家助手",
        "description": "在小木箱页选择导入目标，在笔记页保存当前笔记。支持手动迁移有道个人文件夹。网页功能试用中，未在真实登录账号下验证。",
        "version": version,
        "icons": icons,
        "action": {"default_title": "选择小木箱目标页或迁移当前笔记", "default_icon": icons},
        "permissions": ["activeTab", "scripting"],
        "optional_host_permissions": origins,
        "background": ({"scripts": [*shared, background], "persistent": False}
                       if platform == "safari" else {"service_worker": background}),
        "content_security_policy": {"extension_pages": "script-src 'self'; object-src 'none'"},
    }
    if platform == "chromium":
        manifest["minimum_chrome_version"] = "102"
    files["manifest.json"] = (json.dumps(manifest, ensure_ascii=False, indent=2) + "\n").encode()
    package(f"xiaomuxiang-{platform}-{version}.zip", files)
(OUT / "SHA256SUMS").write_text("".join(sums))
