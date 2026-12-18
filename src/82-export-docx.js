/* Export doc -> .docx (OOXML, hand-built). */
(function () {
  const X = Zen.xesc;
  const XMLH = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n';
  const W = 'xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"';

  function runXml(r, relFor) {
    const props = [];
    if (r.bold) props.push('<w:b/>');
    if (r.italic) props.push('<w:i/>');
    if (r.underline) props.push('<w:u w:val="single"/>');
    if (r.strike) props.push('<w:strike/>');
    if (r.color) props.push('<w:color w:val="' + Zen.hex6(r.color, '111827') + '"/>');
    if (r.code) props.push('<w:rFonts w:ascii="Courier New" w:hAnsi="Courier New"/><w:shd w:val="clear" w:fill="F3F4F6"/>');
    if (r.sz) props.push('<w:sz w:val="' + r.sz + '"/><w:szCs w:val="' + r.sz + '"/>');
    const rPr = props.length ? '<w:rPr>' + props.join('') + '</w:rPr>' : '';
    const parts = String(r.text ?? '').split('\n');
    const inner = parts.map((t, i) => (i ? '<w:br/>' : '') + '<w:t xml:space="preserve">' + X(t) + '</w:t>').join('');
    const run = '<w:r>' + rPr + inner + '</w:r>';
    if (r.link && relFor && !/^notion-page:/.test(r.link)) {
      const rId = relFor(r.link);
      return '<w:hyperlink r:id="' + rId + '"><w:r><w:rPr><w:color w:val="4F46E5"/><w:u w:val="single"/>' + props.filter(p => !p.startsWith('<w:color') && !p.startsWith('<w:u ')).join('') + '</w:rPr>' + inner + '</w:r></w:hyperlink>';
    }
    return run;
  }

  function blockRuns(b) {
    return (Array.isArray(b.runs) && b.runs.length) ? b.runs : [{ text: b.text || '' }];
  }

  async function imageInfo(src) {
    return new Promise(resolve => {
      const im = new Image();
      im.onload = () => resolve({ w: im.width, h: im.height, im });
      im.onerror = () => resolve(null);
      im.src = src;
    });
  }

  Zen.exporters.docx = async function (doc) {
    const rels = [];
    const media = [];
    let relN = 0;
    const relFor = url => {
      relN++;
      const id = 'rIdH' + relN;
      rels.push('<Relationship Id="' + id + '" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/hyperlink" Target="' + X(url) + '" TargetMode="External"/>');
      return id;
    };

    const body = [];
    let numListActive = false;
    for (const b of doc.blocks || []) {
      if (b.kind === 'h1' || b.kind === 'h2' || b.kind === 'h3') {
        const sz = { h1: 56, h2: 44, h3: 34 }[b.kind]; // half-points
        body.push('<w:p><w:pPr><w:spacing w:before="240" w:after="120"/></w:pPr>' +
          blockRuns(b).map(r => runXml(Object.assign({ bold: true, sz }, r, { bold: true, sz }), relFor)).join('') + '</w:p>');
      } else if (b.kind === 'quote') {
        body.push('<w:p><w:pPr><w:pBdr><w:left w:val="single" w:sz="16" w:space="8" w:color="4F46E5"/></w:pBdr><w:ind w:left="360"/></w:pPr>' +
          blockRuns(b).map(r => runXml(Object.assign({ italic: true, color: '#6b7280' }, r), relFor)).join('') + '</w:p>');
      } else if (b.kind === 'code') {
        const lines = String(b.text || '').split('\n');
        body.push('<w:p><w:pPr><w:shd w:val="clear" w:fill="F3F4F6"/><w:spacing w:after="120"/></w:pPr>' +
          runXml({ text: lines.join('\n'), code: true, sz: 20 }) + '</w:p>');
      } else if (b.kind === 'bullet' || b.kind === 'number') {
        const numId = b.kind === 'bullet' ? 1 : 2;
        body.push('<w:p><w:pPr><w:numPr><w:ilvl w:val="0"/><w:numId w:val="' + numId + '"/></w:numPr></w:pPr>' +
          blockRuns(b).map(r => runXml(r, relFor)).join('') + '</w:p>');
      } else if (b.kind === 'todo') {
        const box = b.checked ? '☑' : '☐';
        body.push('<w:p>' + runXml({ text: box + ' ' }) + blockRuns(b).map(r => runXml(Object.assign({}, r, b.checked ? { strike: true, color: '#6b7280' } : {}), relFor)).join('') + '</w:p>');
      } else if (b.kind === 'pagebreak') {
        body.push('<w:p><w:r><w:br w:type="page"/></w:r></w:p>');
      } else if (b.kind === 'callout') {
        body.push('<w:p><w:pPr><w:shd w:val="clear" w:fill="EEF2FF"/><w:pBdr>' +
          '<w:left w:val="single" w:sz="18" w:space="6" w:color="4F46E5"/></w:pBdr><w:ind w:left="240"/><w:spacing w:before="120" w:after="120"/></w:pPr>' +
          runXml({ text: (b.icon || '💡') + '  ' }) + blockRuns(b).map(r => runXml(r, relFor)).join('') + '</w:p>');
      } else if (b.kind === 'toc') {
        body.push('<w:p><w:pPr><w:spacing w:after="120"/></w:pPr>' + runXml({ text: b.title || 'Contents', bold: true, sz: 32 }) + '</w:p>');
        for (const h of (doc.blocks || []).filter(x => ['h1', 'h2', 'h3'].includes(x.kind) && (x.text || '').trim())) {
          const lvl = +h.kind[1];
          body.push('<w:p><w:pPr><w:ind w:left="' + ((lvl - 1) * 360) + '"/></w:pPr>' + runXml({ text: h.text }) + '</w:p>');
        }
      } else if (b.kind === 'divider') {
        body.push('<w:p><w:pPr><w:pBdr><w:bottom w:val="single" w:sz="6" w:space="1" w:color="D1D5DB"/></w:pBdr></w:pPr></w:p>');
      } else if (b.kind === 'table') {
        const rows = (b.rows || []).map((row, ri) =>
          '<w:tr>' + row.map(cell =>
            '<w:tc><w:tcPr><w:tcW w:w="0" w:type="auto"/>' + (b.header && ri === 0 ? '<w:shd w:val="clear" w:fill="F3F4F6"/>' : '') + '</w:tcPr>' +
            '<w:p>' + runXml({ text: cell, bold: b.header && ri === 0 }) + '</w:p></w:tc>').join('') + '</w:tr>').join('');
        body.push('<w:tbl><w:tblPr><w:tblStyle w:val="TableGrid"/><w:tblW w:w="0" w:type="auto"/>' +
          '<w:tblBorders><w:top w:val="single" w:sz="4" w:color="D1D5DB"/><w:left w:val="single" w:sz="4" w:color="D1D5DB"/><w:bottom w:val="single" w:sz="4" w:color="D1D5DB"/><w:right w:val="single" w:sz="4" w:color="D1D5DB"/><w:insideH w:val="single" w:sz="4" w:color="D1D5DB"/><w:insideV w:val="single" w:sz="4" w:color="D1D5DB"/></w:tblBorders></w:tblPr>' +
          rows + '</w:tbl><w:p/>');
      } else if (b.kind === 'image') {
        const src = b.src || Zen.notes?.imageSource(doc, b);
        if (!src) continue;
        let info = Zen.dataUrlBytes(src);
        if (info) {
          const dims = await imageInfo(src) || { w: 600, h: 400 };
          // Store a broadly supported PNG for vector artwork and other browser image formats.
          if (info.ext === 'svg' || info.ext === 'bin') {
            if (!dims.im || !dims.w || !dims.h) continue;
            const canvas = document.createElement('canvas');
            const scale = Math.min(1, 4096 / Math.max(dims.w, dims.h));
            canvas.width = Math.max(1, Math.round(dims.w * scale));
            canvas.height = Math.max(1, Math.round(dims.h * scale));
            canvas.getContext('2d').drawImage(dims.im, 0, 0, canvas.width, canvas.height);
            info = Zen.dataUrlBytes(canvas.toDataURL('image/png'));
          }
          media.push({ name: 'media/image' + (media.length + 1) + '.' + info.ext, bytes: info.bytes });
          relN++;
          const rId = 'rIdI' + relN;
          rels.push('<Relationship Id="' + rId + '" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/image" Target="' + media[media.length - 1].name + '"/>');
          const maxW = 5943600; // 6.5in in EMU
          let cx = dims.w * 9525, cy = dims.h * 9525;
          if (cx > maxW) { cy = Math.round(cy * maxW / cx); cx = maxW; }
          const n = media.length;
          body.push('<w:p><w:r><w:drawing><wp:inline distT="0" distB="0" distL="0" distR="0" xmlns:wp="http://schemas.openxmlformats.org/drawingml/2006/wordprocessingDrawing">' +
            '<wp:extent cx="' + cx + '" cy="' + cy + '"/><wp:docPr id="' + n + '" name="Image ' + n + '"/>' +
            '<a:graphic xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main"><a:graphicData uri="http://schemas.openxmlformats.org/drawingml/2006/picture">' +
            '<pic:pic xmlns:pic="http://schemas.openxmlformats.org/drawingml/2006/picture">' +
            '<pic:nvPicPr><pic:cNvPr id="' + n + '" name="Image ' + n + '"/><pic:cNvPicPr/></pic:nvPicPr>' +
            '<pic:blipFill><a:blip r:embed="' + rId + '" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"/><a:stretch><a:fillRect/></a:stretch></pic:blipFill>' +
            '<pic:spPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="' + cx + '" cy="' + cy + '"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom></pic:spPr>' +
            '</pic:pic></a:graphicData></a:graphic></wp:inline></w:drawing></w:r></w:p>');
          if (b.caption) body.push('<w:p><w:pPr><w:jc w:val="center"/></w:pPr>' + runXml({ text: b.caption, color: '#6b7280', sz: 18 }) + '</w:p>');
        }
      } else { // p and anything unknown
        body.push('<w:p><w:pPr><w:spacing w:after="120"/></w:pPr>' + blockRuns(b).map(r => runXml(r, relFor)).join('') + '</w:p>');
      }
    }

    const documentXml = XMLH +
      '<w:document ' + W + ' xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">' +
      '<w:body>' + body.join('') +
      '<w:sectPr><w:pgSz w:w="12240" w:h="15840"/><w:pgMar w:top="1440" w:right="1440" w:bottom="1440" w:left="1440"/></w:sectPr>' +
      '</w:body></w:document>';

    const numberingXml = XMLH + '<w:numbering ' + W + '>' +
      '<w:abstractNum w:abstractNumId="1"><w:multiLevelType w:val="singleLevel"/>' +
      '<w:lvl w:ilvl="0"><w:numFmt w:val="bullet"/><w:lvlText w:val="•"/><w:lvlJc w:val="left"/><w:pPr><w:ind w:left="720" w:hanging="360"/></w:pPr></w:lvl></w:abstractNum>' +
      '<w:abstractNum w:abstractNumId="2"><w:multiLevelType w:val="singleLevel"/>' +
      '<w:lvl w:ilvl="0"><w:start w:val="1"/><w:numFmt w:val="decimal"/><w:lvlText w:val="%1."/><w:lvlJc w:val="left"/><w:pPr><w:ind w:left="720" w:hanging="360"/></w:pPr></w:lvl></w:abstractNum>' +
      '<w:num w:numId="1"><w:abstractNumId w:val="1"/></w:num>' +
      '<w:num w:numId="2"><w:abstractNumId w:val="2"/></w:num></w:numbering>';

    const stylesXml = XMLH + '<w:styles ' + W + '>' +
      '<w:docDefaults><w:rPrDefault><w:rPr><w:rFonts w:ascii="Helvetica" w:hAnsi="Helvetica"/><w:sz w:val="22"/><w:szCs w:val="22"/></w:rPr></w:rPrDefault>' +
      '<w:pPrDefault><w:pPr><w:spacing w:line="276" w:lineRule="auto"/></w:pPr></w:pPrDefault></w:docDefaults></w:styles>';

    const entries = [
      { name: '[Content_Types].xml', data: XMLH + '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">' +
        '<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>' +
        '<Default Extension="xml" ContentType="application/xml"/>' +
        '<Default Extension="png" ContentType="image/png"/>' +
        '<Default Extension="jpg" ContentType="image/jpeg"/>' +
        '<Default Extension="gif" ContentType="image/gif"/>' +
        '<Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/>' +
        '<Override PartName="/word/numbering.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.numbering+xml"/>' +
        '<Override PartName="/word/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.styles+xml"/>' +
        '</Types>' },
      { name: '_rels/.rels', data: XMLH + '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' +
        '<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/></Relationships>' },
      { name: 'word/document.xml', data: documentXml },
      { name: 'word/numbering.xml', data: numberingXml },
      { name: 'word/styles.xml', data: stylesXml },
      { name: 'word/_rels/document.xml.rels', data: XMLH + '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' +
        '<Relationship Id="rIdNum" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/numbering" Target="numbering.xml"/>' +
        '<Relationship Id="rIdSty" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/>' +
        rels.join('') + '</Relationships>' },
    ];
    for (const m of media) entries.push({ name: 'word/' + m.name, data: m.bytes });
    return { name: doc.name + '.docx', blob: await Zen.zip(entries) };
  };
})();
