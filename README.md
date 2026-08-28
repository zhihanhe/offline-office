# ZenOffice

**A full office suite that lives in one HTML file.** Slides, Docs, Sheets and PDF in
~710 KB, with zero dependencies and zero installs. Download `zenoffice.html`, double-click it,
and it runs in any modern browser, fully offline. No build step, no npm, no server, no account.

Your documents live *inside* the file as plain JSON, so an AI assistant can write a deck and
you open the file and edit it.

Inspired by [bento](https://github.com/nyblnet/bento) (one self-rewriting file, plain-JSON data)
and [genoffice](https://github.com/genspark-ai/genoffice) (AI-native office suite).

![The slides editor](docs/screenshots/slides.jpg)

<table>
<tr>
<td width="50%"><img src="docs/screenshots/home.png" alt="Document overview"></td>
<td width="50%"><img src="docs/screenshots/sheet.png" alt="The spreadsheet editor"></td>
</tr>
</table>

## Try it

```
git clone https://github.com/marcsigmund/zenoffice.git
open zenoffice/zenoffice.html            # or just double-click it
```

That is the whole setup. `build.sh` only matters if you want to change the source.

The file ships with a 15-slide deck that explains the idea, built in ZenOffice itself.
Open it and press **Present**:

![The bundled deck](docs/screenshots/deck.jpg)

## Vibe-sliding

Your documents live *inside* the file as plain JSON, right under a comment that documents the
whole schema. So an AI can write a deck and you open the file and polish it.

**1 — With a coding agent** (Claude Code, Codex, Cursor). Point it at the file and talk:

```
claude "in zenoffice.html, add a 12-slide deck pitching our Series A —
  problem, solution, market, traction (bar chart), team, ask.
  Midnight theme, one bold sentence per slide, speaker notes throughout."
```

It edits the JSON block; reload the file and the deck is there. Then iterate:
*"slide 4 is too wordy"*, *"make the chart a line chart"*, *"add a slide before the ask about pricing"*.

**2 — With any chatbot.** Click **AI → Copy workspace JSON**, paste it into the chat with your
request, then **AI → Paste JSON from AI** to apply what comes back.

**3 — From inside the app.** Press `⌘/Ctrl+J`, add a key (Claude, OpenAI, or a local Ollama /
LM Studio endpoint) and ask right there. You get a **diff preview** first, then the changes land
**like a collaborator's**: slide by slide, in place, without moving you off the slide you are on.
The slide being written is locked with a badge, and clicking anywhere — or pressing Stop or
`⌘Z` — takes control back instantly and leaves the rest unapplied.

**If an agent edits the file while you have it open**, you do not have to reload: `⌘K → "Watch the
file for agent edits"` re-reads it and offers to merge the changes in live, keeping your place.

**And if you do reload**, ZenOffice puts you back exactly where you were — same document, same
slide, same cell — and tells you what changed in the file while you were away: the changed slides
get a marker in the rail, and it jumps you straight to the first one. The position rides in the URL
hash (`#d=<doc>&s=<slide>`), so it also survives being sent to someone else, and it still works if
the browser blocks `localStorage`.

What makes the output good: say the slide count and the arc, ask for charts explicitly, name a look
("dark navy, one bold sentence per slide, no bullet soup"), then iterate one slide at a time.
Save a version snapshot (`⌘K → Save a version snapshot`) before a big AI rewrite.

## What's in it

| | |
|---|---|
| **Slides** | Multi-select, marquee, alignment guides & snapping, align/distribute, group, rotate, z-order, tables, 8 shape types, images, 5 chart types, **gradients & glow**, **entrance animations + slide transitions**, 6 themes, 7 layouts, speaker notes, **presenter view** (notes + timer + next-slide preview on a second window), full-screen present mode |
| **Docs** | Block editor: headings, lists (nested with Tab), to-dos, quotes, code with **syntax highlighting**, tables, images, callouts, dividers, **table of contents**, page breaks; bold/italic/underline/strike/link/colour; markdown shortcuts; **comments**, outline sidebar, word count |
| **Sheets** | ~150 functions (SUMIFS, XLOOKUP, INDEX/MATCH, financial, date/time, statistical, text), cross-sheet refs, cycle detection, **charts from ranges**, conditional formatting, sort & filter, freeze panes, **autofill with series detection**, formula autocomplete, row/column ops, multi-sheet, TSV clipboard interop |
| **PDF** | Real **page renderer** (own content-stream interpreter — no pdf.js), selectable text layer, **annotations** (highlight, sticky note, text box, freehand ink, rectangle, arrow) written as genuine `/Annot` objects with appearance streams, page reorder/rotate/delete/merge, **encrypted PDF support** (RC4-40/128, AES-128, AES-256), **write-protection removal**, extract text → editable Doc |
| **Import** | `.pptx`, `.docx`, `.xlsx`, `.pdf`, `.csv`, `.tsv`, `.md`, `.txt`, `.html`, `.json`, images — drag & drop anywhere |
| **Export** | Real `.pptx`, `.docx`, `.xlsx` (hand-built OOXML), `.pdf` (own writer), `.md`, `.csv` |
| **Collaboration** | Real-time editing over **peer-to-peer WebRTC** with a copy-paste invite — no server anywhere. A CRDT merges concurrent edits (character-level for text); everything on the wire is AES-GCM encrypted with a key that exists only in the invite |
| **Everywhere** | Undo/redo, command palette (`⌘K`), find & replace across the workspace, dark mode, version snapshots stored in the file, templates gallery, self-saving file (`⌘S`), localStorage backup |

## Saving

`⌘/Ctrl+S` rewrites the file itself via the File System Access API (Chrome/Edge), or downloads a
fresh copy elsewhere. Every edit is also backed up to localStorage, and the file keeps up to 20
named version snapshots inside itself.

## Honest limitations

- **Import is structural, not pixel-perfect.** We parse OOXML into our own model, so re-exporting
  rewrites the file; constructs we don't model (SmartArt, animations, pivot tables, native charts)
  are reported in an import summary rather than silently dropped.
- **PDF rendering** handles the common cases well (text with real glyph widths, paths, images,
  form XObjects, shadings as gradients). Embedded fonts with custom encodings and no `ToUnicode`
  map can show wrong glyphs; a page that can't be interpreted says so instead of rendering blank.
- **PDF editing** is annotations + page operations, not Acrobat-style text reflow.
- **Write-protection removal** applies to PDFs you can already open (owner-password restrictions),
  the same thing `qpdf --decrypt` does. There is no password cracking, by design.
- **Collaboration** needs both browsers online at the same time; the invite handshake is manual
  copy-paste (that's the price of having no server). A public STUN server is used to connect across
  networks and can be switched off to stay strictly local.
- **Native OOXML charts** are exported as images; slide tables export as real editable tables.

## How it is built

No bundler and no dependencies, on purpose: `build.sh` concatenates the files in `src/` into
one HTML file and checks two invariants (the embedded data block stays unique, and no stray
`</script>` can truncate the app). Everything below runs on a stock Node install.

```
./build.sh                     # cat src/* -> zenoffice.html (+ size budget & safety guards)
node tests/test-logic.mjs      # formula engine, zip, PDF writer/parser        (44 assertions)
node tests/test-sheet-funcs.mjs# the function library                          (263 assertions)
node tests/test-crdt.mjs       # property-based convergence           (300 randomized trials)
node tests/test-import-xlsx.mjs# xlsx round-trip + external fixtures           (35 assertions)
node tests/test-export.mjs     # writes .pptx/.docx/.xlsx to /tmp for inspection
```

Browser-level suites run in headless Chrome against the built file; see `tests/browser/`.

`src/` layout: `00` head + AI schema guide · `01` data block · `10/11` styles · `20` core ·
`21` history · `22` commands · `23` find · `24` shell · `30` home · `40/41` slides ·
`50/51` docs · `60/61/62` sheets · `70–73` PDF (parse, crypto, render, annotate) ·
`80–84` zip + exporters · `85–89` unzip + importers · `95/96` CRDT + sync · `97` AI · `98` templates ·
`90` boot.
