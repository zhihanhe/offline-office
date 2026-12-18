"""Package the local branch using only public files on a fixed allowlist."""
from pathlib import Path
import argparse
import hashlib
import subprocess
import tarfile
import zipfile

ROOT = Path(__file__).resolve().parent.parent
parser = argparse.ArgumentParser()
parser.add_argument('--mac-runtime', type=Path, help='Directory with both official v24.24.0 darwin tarballs')
parser.add_argument('--out', type=Path, default=ROOT / 'downloads')
args = parser.parse_args()
args.out.mkdir(exist_ok=True)
MAC = {
    'arm64': 'a729e07b7a04780eaf657544ab0a6d6c25a64a06f835cbc4caf50d9fe4126e14',
    'x64': '584e8ea7a28ae61bd74d550c23883026b6febf7c0def35588a0ff62128875272',
}
files = ['offline-office.html', 'LICENSE', '启动小木箱.command', 'local-browser/README.md']
files += ['local-browser/' + name for name in (
    'start.mjs', 'server.mjs', 'source.mjs', 'browser.mjs', 'mac.mjs', 'mac.js', 'local.css', 'panel.js', 'editor.js')]
files += ['extension/' + name for name in (
    'sources.json', 'capture.js', 'board.js', 'convert.js', 'youdao-read.js', 'youdao-content.js', 'youdao-all.js')]
if not args.mac_runtime:
    files += ['start.cmd', 'start.sh']
name = 'xiaomuxiang-local-mac' if args.mac_runtime else 'xiaomuxiang-local-browser'
out = args.out / (name + '.zip')
app = ROOT / 'offline-office.html'
if subprocess.check_output(['git', 'show', 'HEAD:offline-office.html'], cwd=ROOT) != app.read_bytes():
    raise SystemExit('The public offline template has changed. Verify it before packaging.')
for file in files:
    if file.endswith(('.js', '.mjs')):
        subprocess.run(['node', '--check', str(ROOT / file)], check=True)


def add(archive, path, data, executable=False):
    if path not in {'使用说明.md', '启动小木箱.command', 'start.cmd', 'start.sh'}:
        path = 'app/' + path
    info = zipfile.ZipInfo('小木箱本地版/' + path, date_time=(2026, 1, 1, 0, 0, 0))
    info.create_system = 3
    info.external_attr = (0o100755 if executable else 0o100644) << 16
    archive.writestr(info, data, compress_type=zipfile.ZIP_DEFLATED, compresslevel=6)


with zipfile.ZipFile(out.with_suffix('.tmp'), 'w') as z:
    for file in sorted(files):
        add(z, '使用说明.md' if file.endswith('README.md') else file, (ROOT / file).read_bytes(), file.endswith(('.command', '.sh')))
    if args.mac_runtime:
        for chip, digest in MAC.items():
            stem = 'node-v24.24.0-darwin-' + chip
            path = args.mac_runtime / (stem + '.tar.gz')
            if hashlib.sha256(path.read_bytes()).hexdigest() != digest:
                raise SystemExit('Unexpected Node.js archive hash for ' + chip)
            with tarfile.open(path, 'r:gz') as tar:
                add(z, 'runtime/' + chip + '/node', tar.extractfile(stem + '/bin/node').read(), True)
                add(z, 'runtime/' + chip + '/LICENSE', tar.extractfile(stem + '/LICENSE').read())
out.with_suffix('.tmp').replace(out)
checksum = hashlib.sha256(out.read_bytes()).hexdigest()
out.with_suffix('.sha256').write_text(f'{checksum}  {out.name}\n')
print(out, out.stat().st_size, checksum)
