/* Convert a validated browser capture into a regular migration row. */
(function () {
  const N = Zen.notes;
  const notionKey = url => 'p-' + (new URL(url).pathname.match(/([a-f0-9]{32})\/?$/i)?.[1].toLowerCase() || encodeURIComponent(url));

  async function convert(clip) {
    const provider = N.providers[clip.provider];
    const title = clip.title || provider + ' 网页笔记';
    const d = N.draft(clip.provider, provider + '/' + (N.filename(title) || '网页笔记') + '.html', clip.notebook || provider);
    d.name = title;
    d.note.tags = clip.tags;
    d.note.sourceUrl = clip.url;
    d.note.clip = { selection: clip.selection, missing: clip.missing };
    if (clip.board && clip.provider === 'youdao') {
      const bytes = new TextEncoder().encode(clip.board);
      Zen.board.parse(bytes);
      d.path = d.path.slice(0, -5) + '.excalidraw';
      N.attach(d, bytes, title + '.excalidraw', 'application/json');
      d.note.clip.board = true;
      return N.finish(d, bytes.length);
    }
    if (clip.whiteboard) d.note.clip.whiteboard = true;
    if (clip.provider === 'notion') {
      const key = notionKey(clip.url);
      d.note.notion = { key, parents: clip.parents.map(p => ({ key: notionKey(p.url), name: p.name })).filter(p => p.key !== key) };
    }
    await N.html(d, clip.html);
    d.note.clip.missing += d.warnings.size;
    if (d.note.notion && d.blocks.length === 1 && d.blocks[0].kind === 'table') {
      const { rows, header } = d.blocks[0];
      const sheet = Zen.csv.rowsToSheet(rows, d.name).sheets[0];
      for (const cell of Object.values(sheet.cells)) cell.literal = true;
      sheet.frozenRows = header ? 1 : 0;
      d.sheets = [sheet];
      d.note.notion.rows = rows.length - sheet.frozenRows;
      d.note.notion.columns = Math.max(...rows.map(row => row.length));
    }
    return N.finish(d, clip.html.length);
  }
  Zen.convertClip = convert;
})();
