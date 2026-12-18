#!/bin/sh
# 小木箱 build: concatenate src sections into a single self-contained HTML file.
# No npm, no bundler. Usage: ./build.sh [out]
set -e
cd "$(dirname "$0")"
OUT="${1:-offline-office.html}"
TMP="$OUT.tmp"
MAX_BYTES=943718   # 0.9 MiB for the application and example documents

JS_FILES="
src/20-core.js
src/21-history.js
src/22-commands.js
src/23-find.js
src/24-shell.js
src/25-live.js
src/26-session.js
src/27-migration.js
src/28-migrate-ui.js
src/29-site-preview.js
src/30-home.js
src/31-notes.js
src/32-enex.js
src/33-youdao.js
src/34-note-files.js
src/35-note-view.js
src/35-board.js
src/35-board-editor.js
src/36-notion.js
src/37-notion-content.js
src/38-notion-view.js
src/39-extensions.js
src/39-receive.js
src/40-slides.js
src/41-slides-extras.js
src/42-slides-paint.js
src/50-docs.js
src/51-docs-extras.js
src/60-sheets.js
src/61-sheets-extras.js
src/62-sheets-funcs.js
src/70-pdf.js
src/71-pdf-crypto.js
src/72-pdf-render.js
src/73-pdf-annots.js
src/80-zip.js
src/81-export-pptx.js
src/82-export-docx.js
src/83-export-xlsx.js
src/84-export-pdf.js
src/85-unzip.js
src/86-import-xlsx.js
src/87-import-docx.js
src/88-import-pptx.js
src/89-import-text.js
src/91-s3.js
src/92-s3-dialog.js
src/95-crdt.js
src/96-sync.js
src/97-ai.js
src/98-templates.js
src/99-mobile.js
src/90-boot.js
"

{
  cat src/00-head.html
  printf '<!--\n'
  cat LICENSE
  printf '\n-->\n'
  cat src/01-data.html
  printf '<style>\n'
  cat src/10-styles.css
  [ -f src/11-styles-v2.css ] && cat src/11-styles-v2.css
  cat src/12-workspace.css
  cat src/13-library.css
  cat src/14-notes.css
  cat src/15-notion.css
  cat src/16-extensions.css
  cat src/17-board.css
  cat src/18-mobile.css
  printf '</style>\n'
  printf '</head>\n<body>\n<div id="app"></div>\n<script>\n'
  for f in $JS_FILES; do
    if [ ! -f "$f" ]; then echo "Missing $f" >&2; exit 1; fi
    printf '\n/* ==== %s ==== */\n' "$f"
    if [ "$f" = src/35-board.js ]; then
      printf '/* Rough.js 4.6.6\n'
      cat vendor/roughjs/LICENSE
      printf '\n*/\n(function () {\n'
      cat vendor/roughjs/rough.js
      printf '\nZen.boardInk = rough;\n})();\n'
    fi
    cat "$f"
  done
  printf '</script>\n</body>\n</html>\n'
} > "$TMP"

# Only the bundled script may execute. Use the exact bytes between its tags.
node - "$TMP" <<'JS'
const fs = require('node:fs');
const file = process.argv[2];
const html = fs.readFileSync(file, 'utf8').replace(/\r\n?/g, '\n');
if (html.includes('\0')) throw new Error('A literal NUL would change the script hash during HTML parsing');
const svgUrl = filename => {
  const svg = fs.readFileSync(filename, 'utf8').replace(/\r\n?/g, '\n');
  return 'data:image/svg+xml;base64,' + Buffer.from(svg).toString('base64');
};
const script = html.slice(html.indexOf('<script>\n') + 8, html.lastIndexOf('</script>'));
new (require('node:vm').Script)(script);
const hash = require('node:crypto').createHash('sha256').update(script).digest('base64');
fs.writeFileSync(file, html.replace('BUNDLE_HASH', hash)
  .replace('WOODBOX_ICON', svgUrl('src/woodbox.svg'))
  .replace('GUIDE_COVER', svgUrl('src/guide-cover.svg')));
JS

# Guard: no stray </script> inside the JS bundle (would truncate the app).
if awk '/<\/script>/' "$TMP" | grep -Ev "id=.zenoffice-data." | grep -qv '^</script>$'; then
  echo "ERROR: stray </script> found inside a JS section" >&2; exit 1
fi

# Guard: the data block's opening tag must be unique (self-save splices on it).
n=$(grep -c '<script type="application/json" id="zenoffice-data">' "$TMP" || true)
if [ "$n" != "1" ]; then
  echo "ERROR: data block opening tag appears $n times (must be exactly 1)" >&2; exit 1
fi

SIZE=$(wc -c < "$TMP" | tr -d ' ')
if [ "$SIZE" -gt "$MAX_BYTES" ]; then
  echo "ERROR: build is $SIZE bytes, over the $MAX_BYTES budget" >&2; exit 1
fi

mv "$TMP" "$OUT"
echo "$OUT: $SIZE bytes ($((SIZE * 100 / MAX_BYTES))% of budget)"
