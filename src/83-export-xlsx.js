/* Export sheet -> .xlsx (OOXML, hand-built, inline strings). */
(function () {
  const X = Zen.xesc;
  const XMLH = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n';

  function usedRange(tab) {
    let maxR = -1, maxC = -1;
    for (const key of Object.keys(tab.cells || {})) {
      const cl = tab.cells[key];
      if (!cl || (cl.v == null || cl.v === '') && !cl.style) continue;
      const [r, c] = key.split(',').map(Number);
      if (r > maxR) maxR = r;
      if (c > maxC) maxC = c;
    }
    return { maxR, maxC };
  }

  Zen.exporters.xlsx = async function (doc) {
    const tabs = doc.sheets || [];
    const values = Zen.evalSheetDoc(doc);

    /* styles: index 0 normal, 1 bold, 2 italic, 3 bold+italic */
    const stylesXml = XMLH + '<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">' +
      '<fonts count="4">' +
      '<font><sz val="11"/><name val="Helvetica"/></font>' +
      '<font><b/><sz val="11"/><name val="Helvetica"/></font>' +
      '<font><i/><sz val="11"/><name val="Helvetica"/></font>' +
      '<font><b/><i/><sz val="11"/><name val="Helvetica"/></font></fonts>' +
      '<fills count="2"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill></fills>' +
      '<borders count="1"><border><left/><right/><top/><bottom/><diagonal/></border></borders>' +
      '<cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>' +
      '<cellXfs count="4">' +
      '<xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/>' +
      '<xf numFmtId="0" fontId="1" fillId="0" borderId="0" xfId="0" applyFont="1"/>' +
      '<xf numFmtId="0" fontId="2" fillId="0" borderId="0" xfId="0" applyFont="1"/>' +
      '<xf numFmtId="0" fontId="3" fillId="0" borderId="0" xfId="0" applyFont="1"/></cellXfs>' +
      '<cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles></styleSheet>';

    const sheetXmls = tabs.map((tab, ti) => {
      const { maxR, maxC } = usedRange(tab);
      const cols = Object.entries(tab.colWidths || {}).map(([c, px]) =>
        '<col min="' + (Number(c) + 1) + '" max="' + (Number(c) + 1) + '" width="' + (Math.round(px / 7 * 100) / 100) + '" customWidth="1"/>').join('');
      const rows = [];
      for (let r = 0; r <= maxR; r++) {
        const cells = [];
        for (let c = 0; c <= maxC; c++) {
          const cl = (tab.cells || {})[r + ',' + c];
          if (!cl || cl.v == null || cl.v === '') continue;
          const ref = Zen.colName(c) + (r + 1);
          const st = cl.style || {};
          const s = (st.bold ? 1 : 0) + (st.italic ? 2 : 0);
          const sAttr = s ? ' s="' + s + '"' : '';
          const rawV = String(cl.v);
          if (cl.literal) {
            cells.push('<c r="' + ref + '"' + sAttr + ' t="inlineStr"><is><t xml:space="preserve">' + X(rawV) + '</t></is></c>');
          } else if (rawV[0] === '=') {
            const v = values.get(ti + ':' + r + ',' + c);
            let cached = '';
            let tAttr = '';
            if (typeof v === 'number' && isFinite(v)) cached = '<v>' + v + '</v>';
            else if (typeof v === 'boolean') { tAttr = ' t="b"'; cached = '<v>' + (v ? 1 : 0) + '</v>'; }
            else if (typeof v === 'string' && v !== '') { tAttr = ' t="str"'; cached = '<v>' + X(v) + '</v>'; }
            cells.push('<c r="' + ref + '"' + sAttr + tAttr + '><f>' + X(rawV.slice(1)) + '</f>' + cached + '</c>');
          } else if (/^[-+]?(\d+\.?\d*|\.\d+)([eE][+-]?\d+)?$/.test(rawV.trim())) {
            cells.push('<c r="' + ref + '"' + sAttr + '><v>' + parseFloat(rawV) + '</v></c>');
          } else if (/^(true|false)$/i.test(rawV.trim())) {
            cells.push('<c r="' + ref + '"' + sAttr + ' t="b"><v>' + (/^true$/i.test(rawV.trim()) ? 1 : 0) + '</v></c>');
          } else {
            cells.push('<c r="' + ref + '"' + sAttr + ' t="inlineStr"><is><t xml:space="preserve">' + X(rawV) + '</t></is></c>');
          }
        }
        if (cells.length) rows.push('<row r="' + (r + 1) + '">' + cells.join('') + '</row>');
      }
      const dim = maxR >= 0 ? 'A1:' + Zen.colName(Math.max(0, maxC)) + (maxR + 1) : 'A1';
      return XMLH + '<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">' +
        '<dimension ref="' + dim + '"/>' +
        (cols ? '<cols>' + cols + '</cols>' : '') +
        '<sheetData>' + rows.join('') + '</sheetData></worksheet>';
    });

    const wbSheets = tabs.map((tab, i) =>
      '<sheet name="' + X((tab.name || 'Sheet' + (i + 1)).slice(0, 31)) + '" sheetId="' + (i + 1) + '" r:id="rIdW' + (i + 1) + '"/>').join('');
    const wbRels = tabs.map((_, i) =>
      '<Relationship Id="rIdW' + (i + 1) + '" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet' + (i + 1) + '.xml"/>').join('') +
      '<Relationship Id="rIdSty" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/>';

    const ct = [XMLH + '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">',
      '<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>',
      '<Default Extension="xml" ContentType="application/xml"/>',
      '<Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>',
      '<Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>'];
    tabs.forEach((_, i) => ct.push('<Override PartName="/xl/worksheets/sheet' + (i + 1) + '.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>'));
    ct.push('</Types>');

    const entries = [
      { name: '[Content_Types].xml', data: ct.join('') },
      { name: '_rels/.rels', data: XMLH + '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' +
        '<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/></Relationships>' },
      { name: 'xl/workbook.xml', data: XMLH + '<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">' +
        '<sheets>' + wbSheets + '</sheets></workbook>' },
      { name: 'xl/_rels/workbook.xml.rels', data: XMLH + '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' + wbRels + '</Relationships>' },
      { name: 'xl/styles.xml', data: stylesXml },
    ];
    sheetXmls.forEach((x, i) => entries.push({ name: 'xl/worksheets/sheet' + (i + 1) + '.xml', data: x }));
    return { name: doc.name + '.xlsx', blob: await Zen.zip(entries) };
  };
})();
