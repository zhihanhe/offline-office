# ZenOffice v2 — Design

**Date:** 2026-08-05
**Builds on:** `2026-08-05-zenoffice-design.md` (v1, tagged `v1`)
**Requested scope:** OOXML import, real-time collaboration, richer editors, PDF annotation,
encrypted-PDF support, PDF write-protection removal, plus suggested additions.

## Size budget

v1 is 199 KB. v2 adds parsers, a PDF renderer and a CRDT. Hard budget: **≤ 700 KB** for the built
file, still one file, still zero dependencies, still `file://`-openable. Every phase reports size.

## Phases

Each phase ships independently and leaves the file working. Order is dependency-driven: the
foundation touches all editors, so it lands first and everything after inherits it.

### Phase 1 — Foundation (all editors benefit)

- **Undo/redo** — the missing primitive in v1. Central `Zen.history`: snapshot-based (structured
  clone of the active document before each mutation), coalescing rapid same-kind edits (typing,
  dragging) within 400 ms. `Cmd/Ctrl+Z` / `Shift+Cmd/Ctrl+Z`, depth 100, per-document stacks.
  Replaces the current bare `Zen.markDirty()` calls with `Zen.mutate(doc, fn, {coalesce})`.
- **Command palette** — `Cmd/Ctrl+K`: fuzzy search over every command (create/open documents,
  formatting, insert, export, toggle theme, run AI actions). Commands become a registry so the
  palette, menus and keyboard shortcuts all read from one source.
- **Dark mode** — the CSS is already variable-driven; add `[data-theme]` + `prefers-color-scheme`
  and a toggle. Document *content* (slide backgrounds, doc pages) stays light — only chrome themes,
  so exports never change.
- **Find & replace** — `Cmd/Ctrl+F`: searches the active document (all blocks / all cells / all
  slides+elements) and optionally the whole workspace; replace-all is one undo step.
- **Autosave hardening** — snapshot version history in the file: last N=20 named/timestamped
  workspace snapshots kept inside the JSON (`"history"`), restorable from a dialog. Bounded by a
  size cap so the file cannot grow unbounded.

### Phase 2 — Import (completes the round-trip)

Parsers over the ZIP reader (new: **unzip** — local-header + central-directory walk,
`DecompressionStream('deflate-raw')`), mapping OOXML into our JSON model. Fidelity target is
*structure and content*, not byte-perfect layout: what an AI or a human needs to keep working.

- **.xlsx** — sharedStrings, inline strings, numbers, booleans, formulas (`<f>`), multiple sheets,
  column widths, bold/italic/colors/fills from `styles.xml`, number formats mapped to our `format`.
- **.docx** — paragraphs → blocks (heading styles → `h1`-`h3`, `numPr` → bullet/number, `pStyle`
  Quote → quote), runs → our `runs` (bold/italic/underline/strike/color/hyperlinks via rels),
  tables → `table`, embedded images → `image` blocks as data URLs.
- **.pptx** — slides → `slides`, `p:sp` text bodies → `text` elements (position/size from `a:xfrm`
  in EMU, font size/bold/italic/color/alignment), `p:pic` → `image`, autoshapes → `shape`
  (rect/roundRect/ellipse/line mapped; others fall back to rect), slide background colors.
- **Lightweight formats** — `.csv`/`.tsv` → sheet, `.md` → doc (headings/lists/quote/code/tables),
  `.txt` → doc, images → new one-slide deck or doc block. Export counterparts for `.csv` and `.md`.
- Unknown/unsupported constructs are **reported, not silently dropped**: an import report dialog
  lists what came through and what didn't.

### Phase 3 — PDF engine (the largest piece)

Annotation requires *seeing* the page, and the browser's native viewer cannot be overlaid — so v2
renders PDF pages itself.

- **Decryption** — standard security handler: RC4 (40/128-bit) and AES-128/256 (`AESV2`/`AESV3`)
  via WebCrypto (AES-CBC) plus a small MD5/RC4 implementation (WebCrypto has no MD5/RC4).
  - With a **user password**: prompt, derive the key, decrypt strings/streams.
  - **Owner-password-only files** (open freely but flag "no editing/printing"): compute the key from
    the empty user password and drop `/Encrypt` on save — i.e. **write-protection removal**. This is
    what `qpdf --decrypt` and Preview do; it is for documents the user already has open access to.
  - Explicitly **not** building: password guessing/brute-force or any bypass of a password the user
    doesn't have. If a user password is required and unknown, we say so and stop.
- **Page renderer** — content-stream interpreter → canvas: graphics state stack, transforms, paths
  (`m l c v y re h`), fill/stroke (`f F f* B b S s`, even-odd/nonzero), clipping (`W n`), color
  spaces (DeviceGray/RGB/CMYK, Indexed, ICCBased→n-component fallback), `Do` XObjects (Form and
  Image: DCTDecode via `Image`, FlateDecode raw + PNG predictors, `ImageMask`), inline images (`BI`),
  text (`BT/ET`, `Tf Td TD Tm T* TJ Tj ' "`, `Tc Tw Tz TL Ts Tr`) drawn with canvas fonts mapped
  from the standard 14 + embedded font descriptors, using real glyph widths so spacing is right, and
  `ToUnicode`/encoding tables so text is correct. Shading/patterns/transparency groups degrade to
  flat fills. **Honest failure**: unrenderable pages show a notice with a "open in browser viewer"
  fallback, never a blank page pretending to be the document.
- **Text extraction** — falls out of the renderer: find-in-PDF, text selection, and PDF → doc
  ("extract text into an editable Doc").
- **Annotations** — highlight, underline, strikeout, sticky note, freehand ink, text box, plus
  rectangle/arrow; stored in our JSON (`annotations`) so they're editable forever, **and** written
  as real PDF `/Annot` objects on export so Acrobat/Preview see them.
- **Page ops (v1) kept**, plus: insert blank page, extract page range to a new document, crop,
  add page numbers/watermark text.
- **Form fields** — fill in existing AcroForm text fields and checkboxes (read `/AcroForm`, render
  widgets, write values + appearance streams). Signature fields are out of scope.

### Phase 4 — Richer editors

- **Slides** — multi-select (shift-click, marquee), align/distribute, snapping guides,
  group/ungroup, speaker notes + presenter view (notes, timer, next-slide preview), slide
  layouts/templates + theme palettes, transitions, image crop, element opacity/shadow, tables on
  slides, connectors, z-order panel.
- **Docs** — comments/annotations, table of contents block, callouts, columns, footnotes, page
  breaks and headers/footers (export-visible), word count, spell-check on, image resize/alignment,
  nested lists (Tab/Shift-Tab), code block syntax highlighting (own tiny tokenizer, JS/JSON/HTML/
  CSS/Python/shell), charts in docs (reuse the renderer).
- **Sheets** — charts from ranges, conditional formatting, sort/filter, freeze panes, data
  validation, merged cells, row/column insert/delete/hide, autofill (drag handle with series
  detection), formula autocomplete with signature hints, named ranges, ~40 more functions
  (date/time, text, statistical, `SUMPRODUCT`, `INDEX`/`MATCH`, `XLOOKUP`, `SUMIFS`/`COUNTIFS`),
  cross-document references. Move recalc to a dependency graph with dirty-marking (v1 recomputes
  everything; fine at 100×26, not at 10k rows).
- **Print** — proper `@media print` for each editor so Cmd+P is usable.

### Phase 5 — Collaboration

- **CRDT** — per-document operation-based CRDT with Lamport-timestamped, site-id-tagged ops.
  Slides/sheets are maps of records (last-writer-wins per field, add/remove sets with tombstones);
  doc text uses RGA (per-character IDs) so concurrent typing merges. Convergence property-tested
  (random op interleavings across simulated sites, assert identical final state).
- **Transport** — WebRTC data channels where possible; otherwise a tiny relay (WebSocket) that only
  ever sees ciphertext. Session key generated client-side, stored in the file, shared via the invite
  link fragment; AES-GCM per message. Presence: cursors, selections, participant list.
- **Offline mode** — a switch that hard-blocks all network use, on by default until the user starts
  a session. Nothing leaves the machine otherwise.
- The relay is ~50 lines and ships as a separate optional file (`relay.js`, run it yourself or use
  none and stay peer-to-peer). The suite itself remains a single file.

### Phase 6 — AI inside the file (suggested addition)

The strongest missing piece given the project's premise: today AI editing means leaving the app.

- **AI panel** (`Cmd/Ctrl+J`) — bring-your-own-key (Anthropic/OpenAI/Ollama/LM Studio endpoints;
  key stored in localStorage, never in the shared file, never sent anywhere but the chosen endpoint).
  Prompts get the current document's JSON as context; the model returns a JSON patch that is
  **previewed as a diff** and applied as one undo step.
- **Local-model default** — Ollama/llama.cpp at `localhost` so the offline promise holds.
- Offline/no-key users keep the v1 copy-paste round-trip, which stays first-class.

### Other suggestions worth doing (cheap, high value)

- **Templates gallery** on Home (pitch deck, report, invoice, budget, project plan) as JSON seeds.
- **Password-protect the file itself** — optional AES-GCM encryption of the JSON block with a
  passphrase, so a shared `.html` isn't readable by whoever finds it.
- **Drag & drop + clipboard images** anywhere (drop a `.pptx` on Home to import, paste a screenshot
  into a slide).
- **Mobile/touch** — the editors are desktop-only today; touch drag/resize and a responsive layout.
- **Accessibility** — focus order, ARIA roles/labels, full keyboard operation of every editor.
- **PWA install + file handlers** — `manifest` in-file so the browser can register ZenOffice as a
  handler for `.pptx`/`.docx`/`.xlsx`/`.pdf`. Works only when served over http(s); documented.
- **i18n scaffolding** — strings table; ship English + German (user's locale).

## Architecture changes

- `src/` gains: `21-history.js`, `22-commands.js`, `23-find.js`, `85-unzip.js`,
  `86-import-xlsx.js`, `87-import-docx.js`, `88-import-pptx.js`, `89-import-text.js`,
  `71-pdf-crypto.js`, `72-pdf-render.js`, `73-pdf-annots.js`, `74-pdf-forms.js`,
  `41-slides-extras.js`, `51-docs-extras.js`, `61-sheets-extras.js`, `62-sheets-charts.js`,
  `95-crdt.js`, `96-sync.js`, `97-ai.js`, `98-templates.js`.
- `build.sh` stays `cat`, gains a size-budget check that fails the build over 700 KB.
- Tests grow: `tests/test-import.mjs` (round-trip our exports back through our importers and assert
  the model matches), `tests/test-pdf.mjs` (crypto vectors, renderer smoke over generated PDFs),
  `tests/test-crdt.mjs` (property-based convergence), plus the headless-Chrome harness promoted from
  scratch files into `tests/browser/`.

## Round-trip as the import test

Our exporters already produce valid `.pptx`/`.docx`/`.xlsx`. The strongest importer test is
export → import → compare against the original JSON model, asserting content equality (text,
structure, formulas, styles) even where geometry is approximate. Externally-authored files are then
tested separately with fixtures generated by whatever Office/LibreOffice is available.

## Explicitly out of scope for v2

- Byte-perfect OOXML round-trip preservation (genoffice's block-anchor patching of the original XML).
  We parse into our own model; re-exporting rewrites the file. Documented, because it means an
  imported deck loses constructs we don't model.
- Native OOXML charts (still exported as images), SmartArt, animations/transitions in exported pptx,
  macros, digital signatures, PDF signature fields, Acrobat-grade text reflow editing.
