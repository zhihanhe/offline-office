# ZenOffice — Design

**Date:** 2026-08-05
**Status:** Approved for autonomous build (user set this as a /goal directive; design decisions made and documented in lieu of interactive brainstorming).

## Goal

A full office suite that lives in **one HTML file** (`zenoffice.html`), inspired by
[bento](https://github.com/nyblnet/bento) and [genoffice](https://github.com/genspark-ai/genoffice):

- Slides (PowerPoint/Google Slides), Docs (Word/Google Docs), Sheets (Excel/Google Sheets), PDF viewing + editing.
- Runs 100% locally, offline, zero installs, zero external dependencies (no CDN — must work from `file://`).
- AI-first: the document data is plain JSON embedded in the file so Claude/ChatGPT/Codex can generate
  or edit a workspace by editing the JSON block directly, or via copy/paste round-trip in a chat.
- Export to real `.pptx`, `.docx`, `.xlsx`, and `.pdf` files — generated in pure JS in the browser.
- The file saves itself (bento-style): update its own JSON block and rewrite via the
  File System Access API, with download fallback + localStorage autosave.

## Architecture

### Single file, built from modular source

- `src/` holds plain JS/CSS/HTML section files; `build.sh` concatenates them into `zenoffice.html`.
  No npm, no bundler — `cat` is the build system. The deliverable is the single built file.
- The file layout (top to bottom):
  1. `<!-- ZENOFFICE AI GUIDE -->` — an HTML comment documenting the JSON schema so any AI opening
     the file knows exactly how to create/edit documents.
  2. `<script type="application/json" id="zenoffice-data">` — the workspace JSON (the only part an
     AI needs to touch).
  3. Styles, then all app code in `<script>` sections.

### Workspace model (the JSON block)

```json
{
  "zenoffice": 1,
  "title": "My Workspace",
  "docs": [
    { "id": "d1", "type": "slides", "name": "Pitch",  "slides": [ { "id": "s1", "background": "#fff", "elements": [
        { "id": "e1", "kind": "text", "x": 80, "y": 60, "w": 1120, "h": 120, "text": "Title",
          "fontSize": 54, "bold": true, "color": "#111", "align": "center" },
        { "id": "e2", "kind": "shape", "shape": "rect|ellipse|line|arrow", "fill": "#4f46e5", ... },
        { "id": "e3", "kind": "image", "src": "data:...", ... },
        { "id": "e4", "kind": "chart", "chart": "bar|line|pie", "labels": [...], "series": [...] } ] } ] },
    { "id": "d2", "type": "doc", "name": "Notes", "blocks": [
        { "id": "b1", "kind": "h1|h2|h3|p|quote|code|bullet|number|todo|divider|image|table", "text": "…",
          "runs?": [{ "text": "…", "bold": true, "italic": true, "color": "#…", "link": "…" }] } ] },
    { "id": "d3", "type": "sheet", "name": "Budget", "sheets": [ { "id": "t1", "name": "Sheet1",
        "cols": 26, "rows": 100, "colWidths": {"0": 120}, "cells": { "0,0": { "v": "=SUM(B1:B9)", "style": {…} } } } ] },
    { "id": "d4", "type": "pdf", "name": "Contract", "data": "base64…", "annotations": [...] }
  ]
}
```

Slides use a fixed 1280×720 coordinate space. Sheet cells are keyed `"row,col"`; `v` holds the raw
input (formula strings start with `=`). Doc blocks hold plain `text` plus optional styled `runs`.

### Editors

- **Home** — document list, create/rename/delete/duplicate, import (.pdf, images), export buttons, save.
- **Slides** — DOM-rendered 1280×720 stage; select/drag/resize/rotate elements; text/shape/image/chart
  elements; slide list sidebar with reorder; inline text editing; fullscreen present mode with keyboard nav;
  dependency-free canvas charts (bar/line/pie), bento-style.
- **Docs** — block-based contenteditable editor; markdown-ish shortcuts (`# `, `- `, `1. `, `> `, ```` ``` ````);
  bold/italic/underline/strike/link/color via toolbar; blocks serialize back to JSON runs.
- **Sheets** — virtualized-enough grid (default 100×26, growable); keyboard nav, range selection, fill,
  copy/paste (TSV interop with Excel/Sheets); formula engine: numbers/strings/booleans, `+ - * / ^ % & = <> < > <= >=`,
  cell refs `A1`, absolute `$A$1`, ranges `A1:B9`, cross-sheet `Sheet2!A1`, functions:
  SUM AVERAGE MIN MAX COUNT COUNTA IF AND OR NOT ROUND ABS SQRT POWER MOD CONCAT/CONCATENATE LEN UPPER
  LOWER TRIM LEFT RIGHT MID TODAY NOW IFERROR COUNTIF SUMIF VLOOKUP. Dependency-ordered recalc with
  cycle detection (`#CYCLE!`).
- **PDF** — stored as base64 in the JSON; **viewing** via the browser's native PDF viewer (`<iframe>` on a
  blob URL — Chrome/Edge/Firefox/Safari desktop all ship one; zero-dependency); **editing** = page
  operations (reorder, rotate, delete, merge two PDFs) implemented with a minimal pure-JS PDF object
  parser/writer (xref tables + xref streams, `DecompressionStream('deflate-raw')` for FlateDecode,
  PNG predictor support). If a given PDF defeats the mini-parser, fail loud and keep the original intact.
  Full content-level PDF editing (à la Acrobat text reflow) is explicitly out of scope — that is pdf.js +
  years of work; page ops + viewing + our own PDF *export* is the honest v1.

### Export (pure JS, no libraries)

- **ZIP writer** — local file headers + central directory + CRC32; entries deflated via
  `CompressionStream('deflate-raw')` (falls back to STORE where unavailable). This is the container
  for all three OOXML formats.
- **.pptx** — minimal but valid OOXML: presentation.xml, slide masters/layouts, one slide XML per
  slide; text boxes, shapes, images (PNG re-encode via canvas when needed), charts exported as
  rendered PNG images (native OOXML charts are out of scope v1).
- **.docx** — document.xml with paragraphs/runs mapped from blocks (headings, lists, bold/italic/…,
  tables, images).
- **.xlsx** — worksheets with inline strings + numbers; formulas exported as formulas (`<f>`); column
  widths; multiple sheets.
- **.pdf** — own minimal PDF writer (Helvetica/WinAnsi text, rects, lines, images via DCT/JPEG or
  Flate/PNG raw); used for "Export PDF" of slides (one page per slide), docs, and sheets.
- **Import** v1: PDF and images only. pptx/docx/xlsx *import* is out of scope v1 (documented).

### Persistence

1. Boot: snapshot the file's own HTML (`document.documentElement.outerHTML` before first render).
2. Save: splice current JSON into the snapshot's data block → write via `showSaveFilePicker`
   (Chromium) or trigger a download of `zenoffice.html` elsewhere.
3. Autosave every edit to `localStorage` (keyed by workspace id); on open, if localStorage is newer
   than the embedded JSON, offer to restore.

### Collaboration

v1 = share the file (it is self-contained), plus per-document comments stored in the JSON.
Real-time CRDT sync (bento's approach) is explicitly out of scope for v1 — it needs a relay server
and a fuzz-tested CRDT; the file format leaves room (`"comments"`, stable ids everywhere).

### Testing

- Formula engine + ZIP/CRC32 + OOXML/PDF writers get a headless test page (`tests.html` sharing the
  same src modules) run via node/browser during the build.
- Exports verified by opening produced files: unzip + xmllint sanity checks in the build, and a real
  open-in-app check (macOS `open` with Keynote/Numbers/Pages or LibreOffice if present).
- Editor smoke-tested in Chrome via browser automation.

## Trade-offs considered

1. **Embed pdf.js / SheetJS / JSZip via vendoring** — rejected: balloons the file to multiple MB,
   license/update churn, against the "small file, no dependencies" spirit. Both references prove
   the dependency-free route works.
2. **One file per document type** (bento is slides-only) — rejected: the user wants one file that is
   the whole office; a workspace array costs little and matches the ask.
3. **contenteditable for slides text vs. canvas rendering** — chose DOM/contenteditable (simpler,
   accessible, crisp text); canvas only for charts and thumbnails.
