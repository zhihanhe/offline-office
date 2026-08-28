#!/bin/sh
# ZenOffice build: concatenate src sections into a single self-contained HTML file.
# No npm, no bundler. Usage: ./build.sh [out]
set -e
cd "$(dirname "$0")"
OUT="${1:-zenoffice.html}"
TMP="$OUT.tmp"
MAX_BYTES=943718   # 900 KB (the built file now carries a full demo deck as content)

JS_FILES="
src/20-core.js
src/21-history.js
src/22-commands.js
src/23-find.js
src/24-shell.js
src/25-live.js
src/26-session.js
src/30-home.js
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
src/95-crdt.js
src/96-sync.js
src/97-ai.js
src/98-templates.js
src/90-boot.js
"

{
  cat src/00-head.html
  cat src/01-data.html
  printf '<style>\n'
  cat src/10-styles.css
  [ -f src/11-styles-v2.css ] && cat src/11-styles-v2.css
  printf '</style>\n'
  printf '</head>\n<body>\n<div id="app"></div>\n<script>\n'
  for f in $JS_FILES; do
    if [ -f "$f" ]; then
      printf '\n/* ==== %s ==== */\n' "$f"
      cat "$f"
    fi
  done
  printf '</script>\n</body>\n</html>\n'
} > "$TMP"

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
