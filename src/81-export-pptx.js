/* Export slides doc -> .pptx (OOXML, hand-built, no libraries). */
(function () {
  const EMU = px => Math.round(px * 9525);
  const X = Zen.xesc;
  const XMLH = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n';
  const NS = 'xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main"';

  async function rasterize(src, w, h) { // any image/chart source -> PNG bytes at 2x
    return new Promise(resolve => {
      const im = new Image();
      im.onload = () => {
        const cv = document.createElement('canvas');
        cv.width = Math.max(1, Math.round(w * 2));
        cv.height = Math.max(1, Math.round(h * 2));
        cv.getContext('2d').drawImage(im, 0, 0, cv.width, cv.height);
        resolve(Zen.dataUrlBytes(cv.toDataURL('image/png')).bytes);
      };
      im.onerror = () => resolve(null);
      im.src = src;
    });
  }

  function runProps(el) {
    const sz = Math.round((el.fontSize || 28) * 75); // px -> pt*100 (1px = 0.75pt)
    const font = el.font === 'serif' ? 'Georgia' : el.font === 'mono' ? 'Courier New' : 'Helvetica';
    return '<a:rPr lang="en-US" sz="' + sz + '"' + (el.bold ? ' b="1"' : '') + (el.italic ? ' i="1"' : '') + ' dirty="0">' +
      '<a:solidFill><a:srgbClr val="' + Zen.hex6(Zen.paintSolid(el.color, '#111827'), '111827') + '"/></a:solidFill>' +
      '<a:latin typeface="' + X(font) + '"/></a:rPr>';
  }

  function textSp(el, id) {
    const algn = el.align === 'center' ? 'ctr' : el.align === 'right' ? 'r' : 'l';
    const paras = String(el.text ?? '').split('\n').map(line =>
      '<a:p><a:pPr algn="' + algn + '"/>' +
      (line ? '<a:r>' + runProps(el) + '<a:t>' + X(line) + '</a:t></a:r>' : '<a:endParaRPr lang="en-US"/>') +
      '</a:p>').join('');
    return '<p:sp><p:nvSpPr><p:cNvPr id="' + id + '" name="Text ' + id + '"/><p:cNvSpPr txBox="1"/><p:nvPr/></p:nvSpPr>' +
      '<p:spPr><a:xfrm' + (el.rotate ? ' rot="' + Math.round(el.rotate * 60000) + '"' : '') + '><a:off x="' + EMU(el.x) + '" y="' + EMU(el.y) + '"/><a:ext cx="' + EMU(el.w) + '" cy="' + EMU(el.h) + '"/></a:xfrm>' +
      '<a:prstGeom prst="rect"><a:avLst/></a:prstGeom><a:noFill/></p:spPr>' +
      '<p:txBody><a:bodyPr wrap="square" anchor="t"><a:noAutofit/></a:bodyPr><a:lstStyle/>' + paras + '</p:txBody></p:sp>';
  }

  /* Solid or gradient fill as OOXML. */
  function fillXml(paint, fallback) {
    if (Zen.isGradient && Zen.isGradient(paint)) {
      const g = paint.gradient;
      const stops = (g.stops || []).map(s =>
        '<a:gs pos="' + Math.round(Math.max(0, Math.min(1, s[1] == null ? 0 : s[1])) * 100000) + '">' +
        '<a:srgbClr val="' + Zen.hex6(s[0], '4F46E5') + '"/></a:gs>').join('');
      if (g.type === 'radial') {
        return '<a:gradFill rotWithShape="1"><a:gsLst>' + stops + '</a:gsLst>' +
          '<a:path path="circle"><a:fillToRect l="50000" t="50000" r="50000" b="50000"/></a:path></a:gradFill>';
      }
      // OOXML angle is clockwise from the positive x axis, in 60000ths of a degree
      const ang = Math.round((((g.angle == null ? 135 : g.angle) - 90 + 360) % 360) * 60000);
      return '<a:gradFill rotWithShape="1"><a:gsLst>' + stops + '</a:gsLst><a:lin ang="' + ang + '" scaled="0"/></a:gradFill>';
    }
    return '<a:solidFill><a:srgbClr val="' + Zen.hex6(typeof paint === 'string' ? paint : null, fallback) + '"/></a:solidFill>';
  }

  function shapeSp(el, id) {
    if (el.shape === 'line' || el.shape === 'arrow') {
      const w = Math.max(1, Math.round((el.strokeWidth || 3) * 9525));
      return '<p:cxnSp><p:nvCxnSpPr><p:cNvPr id="' + id + '" name="Line ' + id + '"/><p:cNvCxnSpPr/><p:nvPr/></p:nvCxnSpPr>' +
        '<p:spPr><a:xfrm><a:off x="' + EMU(el.x) + '" y="' + EMU(el.y + el.h / 2) + '"/><a:ext cx="' + EMU(el.w) + '" cy="0"/></a:xfrm>' +
        '<a:prstGeom prst="line"><a:avLst/></a:prstGeom>' +
        '<a:ln w="' + w + '"><a:solidFill><a:srgbClr val="' + Zen.hex6(el.fill, '111827') + '"/></a:solidFill>' +
        (el.shape === 'arrow' ? '<a:tailEnd type="triangle"/>' : '') + '</a:ln></p:spPr></p:cxnSp>';
    }
    const PRST = { ellipse: 'ellipse', triangle: 'triangle', diamond: 'diamond', hexagon: 'hexagon', star: 'star10' };
    const prst = PRST[el.shape] || (el.radius ? 'roundRect' : 'rect');
    const stroke = el.strokeWidth
      ? '<a:ln w="' + Math.round(el.strokeWidth * 9525) + '"><a:solidFill><a:srgbClr val="' + Zen.hex6(el.stroke, '111827') + '"/></a:solidFill></a:ln>'
      : '<a:ln><a:noFill/></a:ln>';
    return '<p:sp><p:nvSpPr><p:cNvPr id="' + id + '" name="Shape ' + id + '"/><p:cNvSpPr/><p:nvPr/></p:nvSpPr>' +
      '<p:spPr><a:xfrm' + (el.rotate ? ' rot="' + Math.round(el.rotate * 60000) + '"' : '') + '><a:off x="' + EMU(el.x) + '" y="' + EMU(el.y) + '"/><a:ext cx="' + EMU(el.w) + '" cy="' + EMU(el.h) + '"/></a:xfrm>' +
      '<a:prstGeom prst="' + prst + '">' + (prst === 'roundRect' ? '<a:avLst><a:gd name="adj" fmla="val ' + Math.round(Zen.clamp(el.radius / Math.min(el.w, el.h), 0, 0.5) * 100000) + '"/></a:avLst>' : '<a:avLst/>') + '</a:prstGeom>' +
      fillXml(el.fill, '4F46E5') + stroke + '</p:spPr>' +
      '<p:txBody><a:bodyPr/><a:lstStyle/><a:p><a:endParaRPr lang="en-US"/></a:p></p:txBody></p:sp>';
  }

  /* Native OOXML table so PowerPoint/Keynote get real, editable cells. */
  function tableFrame(el, id) {
    const rows = el.rows || [];
    const nc = Math.max(1, ...rows.map(r => r.length));
    const colW = Math.round(EMU(el.w) / nc);
    const rowH = Math.round(EMU(el.h) / Math.max(1, rows.length));
    const sz = Math.round((el.fontSize || 20) * 75);
    const cellXml = (text, header, ci, ri) => {
      const txtColor = header
        ? ((Array.isArray(el.colColors) && el.colColors[ci]) || el.headerColor || el.color)
        : (ci === 0 && el.firstColColor ? el.firstColColor : el.color);
      const bold = header || (ci === 0 && el.firstColBold);
      // gradients degrade to their first stop: OOXML table cells take a flat fill
      let cellFill = '<a:noFill/>';
      if (header && el.headerFill) cellFill = '<a:solidFill><a:srgbClr val="' + Zen.hex6(Zen.paintSolid(el.headerFill, '#334155'), '334155') + '"/></a:solidFill>';
      else if (!header && el.zebra && (ri - (el.header ? 1 : 0)) % 2 === 1) cellFill = '<a:solidFill><a:srgbClr val="' + Zen.hex6(Zen.paintSolid(el.zebra, '#0f172a'), '0F172A') + '"/></a:solidFill>';
      else if (el.fill) cellFill = '<a:solidFill><a:srgbClr val="' + Zen.hex6(Zen.paintSolid(el.fill, '#0f172a'), '0F172A') + '"/></a:solidFill>';
      return '<a:tc><a:txBody><a:bodyPr/><a:lstStyle/><a:p><a:r>' +
        '<a:rPr lang="en-US" sz="' + sz + '"' + (bold ? ' b="1"' : '') + '>' +
        '<a:solidFill><a:srgbClr val="' + Zen.hex6(txtColor, '111827') + '"/></a:solidFill></a:rPr>' +
        '<a:t>' + X(text ?? '') + '</a:t></a:r></a:p></a:txBody><a:tcPr marL="91440" marR="91440">' + cellFill + '</a:tcPr></a:tc>';
    };
    const trs = rows.map((row, ri) =>
      '<a:tr h="' + rowH + '">' +
      Array.from({ length: nc }, (_, ci) => cellXml(row[ci], el.header && ri === 0, ci, ri)).join('') +
      '</a:tr>').join('');
    return '<p:graphicFrame><p:nvGraphicFramePr><p:cNvPr id="' + id + '" name="Table ' + id + '"/>' +
      '<p:cNvGraphicFramePr><a:graphicFrameLocks noGrp="1"/></p:cNvGraphicFramePr><p:nvPr/></p:nvGraphicFramePr>' +
      '<p:xfrm><a:off x="' + EMU(el.x) + '" y="' + EMU(el.y) + '"/><a:ext cx="' + EMU(el.w) + '" cy="' + EMU(el.h) + '"/></p:xfrm>' +
      '<a:graphic><a:graphicData uri="http://schemas.openxmlformats.org/drawingml/2006/table">' +
      '<a:tbl><a:tblPr firstRow="' + (el.header ? 1 : 0) + '"/><a:tblGrid>' +
      Array.from({ length: nc }, () => '<a:gridCol w="' + colW + '"/>').join('') +
      '</a:tblGrid>' + trs + '</a:tbl></a:graphicData></a:graphic></p:graphicFrame>';
  }

  function picSp(el, id, rId) {
    return '<p:pic><p:nvPicPr><p:cNvPr id="' + id + '" name="Picture ' + id + '"/><p:cNvPicPr/><p:nvPr/></p:nvPicPr>' +
      '<p:blipFill><a:blip r:embed="' + rId + '"/><a:stretch><a:fillRect/></a:stretch></p:blipFill>' +
      '<p:spPr><a:xfrm><a:off x="' + EMU(el.x) + '" y="' + EMU(el.y) + '"/><a:ext cx="' + EMU(el.w) + '" cy="' + EMU(el.h) + '"/></a:xfrm>' +
      '<a:prstGeom prst="rect"><a:avLst/></a:prstGeom></p:spPr></p:pic>';
  }

  const THEME = XMLH + '<a:theme xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" name="Zen">' +
    '<a:themeElements><a:clrScheme name="Zen">' +
    '<a:dk1><a:srgbClr val="111827"/></a:dk1><a:lt1><a:srgbClr val="FFFFFF"/></a:lt1>' +
    '<a:dk2><a:srgbClr val="334155"/></a:dk2><a:lt2><a:srgbClr val="F4F5F7"/></a:lt2>' +
    '<a:accent1><a:srgbClr val="4F46E5"/></a:accent1><a:accent2><a:srgbClr val="22C55E"/></a:accent2>' +
    '<a:accent3><a:srgbClr val="F59E0B"/></a:accent3><a:accent4><a:srgbClr val="EF4444"/></a:accent4>' +
    '<a:accent5><a:srgbClr val="06B6D4"/></a:accent5><a:accent6><a:srgbClr val="A855F7"/></a:accent6>' +
    '<a:hlink><a:srgbClr val="4F46E5"/></a:hlink><a:folHlink><a:srgbClr val="7C3AED"/></a:folHlink></a:clrScheme>' +
    '<a:fontScheme name="Zen"><a:majorFont><a:latin typeface="Helvetica"/><a:ea typeface=""/><a:cs typeface=""/></a:majorFont>' +
    '<a:minorFont><a:latin typeface="Helvetica"/><a:ea typeface=""/><a:cs typeface=""/></a:minorFont></a:fontScheme>' +
    '<a:fmtScheme name="Office"><a:fillStyleLst><a:solidFill><a:schemeClr val="phClr"/></a:solidFill><a:solidFill><a:schemeClr val="phClr"/></a:solidFill><a:solidFill><a:schemeClr val="phClr"/></a:solidFill></a:fillStyleLst>' +
    '<a:lnStyleLst><a:ln w="6350"><a:solidFill><a:schemeClr val="phClr"/></a:solidFill></a:ln><a:ln w="12700"><a:solidFill><a:schemeClr val="phClr"/></a:solidFill></a:ln><a:ln w="19050"><a:solidFill><a:schemeClr val="phClr"/></a:solidFill></a:ln></a:lnStyleLst>' +
    '<a:effectStyleLst><a:effectStyle><a:effectLst/></a:effectStyle><a:effectStyle><a:effectLst/></a:effectStyle><a:effectStyle><a:effectLst/></a:effectStyle></a:effectStyleLst>' +
    '<a:bgFillStyleLst><a:solidFill><a:schemeClr val="phClr"/></a:solidFill><a:solidFill><a:schemeClr val="phClr"/></a:solidFill><a:solidFill><a:schemeClr val="phClr"/></a:solidFill></a:bgFillStyleLst></a:fmtScheme>' +
    '</a:themeElements></a:theme>';

  const EMPTY_TREE = '<p:spTree><p:nvGrpSpPr><p:cNvPr id="1" name=""/><p:cNvGrpSpPr/><p:nvPr/></p:nvGrpSpPr>' +
    '<p:grpSpPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="0" cy="0"/><a:chOff x="0" y="0"/><a:chExt cx="0" cy="0"/></a:xfrm></p:grpSpPr>';

  Zen.exporters.pptx = async function (doc) {
    const entries = [];
    const slides = doc.slides || [];
    const mediaFiles = []; // {path, bytes}
    let mediaN = 0;

    const slideXmls = [];
    for (const slide of slides) {
      let shapes = '', rels = '', id = 2, relN = 1;
      const slideRels = ['<Relationship Id="rIdLayout" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/slideLayout" Target="../slideLayouts/slideLayout1.xml"/>'];
      for (const el of slide.elements || []) {
        if (el.kind === 'text') shapes += textSp(el, id++);
        else if (el.kind === 'shape') shapes += shapeSp(el, id++);
        else if (el.kind === 'table') shapes += tableFrame(el, id++);
        else if (el.kind === 'image' || el.kind === 'chart') {
          let bytes = null, ext = 'png';
          if (el.kind === 'chart') {
            const cv = document.createElement('canvas');
            cv.width = el.w * 2; cv.height = el.h * 2;
            const ctx = cv.getContext('2d');
            ctx.scale(2, 2);
            ctx.fillStyle = '#ffffff00';
            Zen.drawChart(ctx, el.w, el.h, el);
            bytes = Zen.dataUrlBytes(cv.toDataURL('image/png')).bytes;
          } else if (el.src) {
            const info = Zen.dataUrlBytes(el.src);
            if (info && (info.ext === 'png' || info.ext === 'jpg' || info.ext === 'gif')) { bytes = info.bytes; ext = info.ext; }
            else bytes = await rasterize(el.src, el.w, el.h);
          }
          if (!bytes) continue;
          mediaN++;
          const path = 'ppt/media/image' + mediaN + '.' + ext;
          mediaFiles.push({ path, bytes });
          const rId = 'rIdM' + relN++;
          slideRels.push('<Relationship Id="' + rId + '" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/image" Target="../media/image' + mediaN + '.' + ext + '"/>');
          shapes += picSp(el, id++, rId);
        }
      }
      const bg = '<p:bg><p:bgPr>' + fillXml(slide.background, 'FFFFFF') + '<a:effectLst/></p:bgPr></p:bg>';
      slideXmls.push({
        xml: XMLH + '<p:sld ' + NS + '><p:cSld>' + bg + EMPTY_TREE + shapes + '</p:spTree></p:cSld><p:clrMapOvr><a:masterClrMapping/></p:clrMapOvr></p:sld>',
        rels: XMLH + '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' + slideRels.join('') + '</Relationships>',
      });
    }

    // package parts
    const ct = [XMLH + '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">',
      '<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>',
      '<Default Extension="xml" ContentType="application/xml"/>',
      '<Default Extension="png" ContentType="image/png"/>',
      '<Default Extension="jpg" ContentType="image/jpeg"/>',
      '<Default Extension="gif" ContentType="image/gif"/>',
      '<Override PartName="/ppt/presentation.xml" ContentType="application/vnd.openxmlformats-officedocument.presentationml.presentation.main+xml"/>',
      '<Override PartName="/ppt/slideMasters/slideMaster1.xml" ContentType="application/vnd.openxmlformats-officedocument.presentationml.slideMaster+xml"/>',
      '<Override PartName="/ppt/slideLayouts/slideLayout1.xml" ContentType="application/vnd.openxmlformats-officedocument.presentationml.slideLayout+xml"/>',
      '<Override PartName="/ppt/theme/theme1.xml" ContentType="application/vnd.openxmlformats-officedocument.theme+xml"/>'];
    slides.forEach((_, i) => ct.push('<Override PartName="/ppt/slides/slide' + (i + 1) + '.xml" ContentType="application/vnd.openxmlformats-officedocument.presentationml.slide+xml"/>'));
    ct.push('</Types>');
    entries.push({ name: '[Content_Types].xml', data: ct.join('') });

    entries.push({
      name: '_rels/.rels',
      data: XMLH + '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' +
        '<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="ppt/presentation.xml"/></Relationships>',
    });

    const presRels = ['<Relationship Id="rIdMaster" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/slideMaster" Target="slideMasters/slideMaster1.xml"/>'];
    const sldIds = [];
    slides.forEach((_, i) => {
      presRels.push('<Relationship Id="rIdS' + (i + 1) + '" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/slide" Target="slides/slide' + (i + 1) + '.xml"/>');
      sldIds.push('<p:sldId id="' + (256 + i) + '" r:id="rIdS' + (i + 1) + '"/>');
    });
    entries.push({
      name: 'ppt/presentation.xml',
      data: XMLH + '<p:presentation ' + NS + '><p:sldMasterIdLst><p:sldMasterId id="2147483648" r:id="rIdMaster"/></p:sldMasterIdLst>' +
        '<p:sldIdLst>' + sldIds.join('') + '</p:sldIdLst>' +
        '<p:sldSz cx="12192000" cy="6858000"/><p:notesSz cx="6858000" cy="9144000"/></p:presentation>',
    });
    entries.push({
      name: 'ppt/_rels/presentation.xml.rels',
      data: XMLH + '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' + presRels.join('') + '</Relationships>',
    });
    entries.push({
      name: 'ppt/slideMasters/slideMaster1.xml',
      data: XMLH + '<p:sldMaster ' + NS + '><p:cSld>' + EMPTY_TREE + '</p:spTree></p:cSld>' +
        '<p:clrMap bg1="lt1" tx1="dk1" bg2="lt2" tx2="dk2" accent1="accent1" accent2="accent2" accent3="accent3" accent4="accent4" accent5="accent5" accent6="accent6" hlink="hlink" folHlink="folHlink"/>' +
        '<p:sldLayoutIdLst><p:sldLayoutId id="2147483649" r:id="rId1"/></p:sldLayoutIdLst></p:sldMaster>',
    });
    entries.push({
      name: 'ppt/slideMasters/_rels/slideMaster1.xml.rels',
      data: XMLH + '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' +
        '<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/slideLayout" Target="../slideLayouts/slideLayout1.xml"/>' +
        '<Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/theme" Target="../theme/theme1.xml"/></Relationships>',
    });
    entries.push({
      name: 'ppt/slideLayouts/slideLayout1.xml',
      data: XMLH + '<p:sldLayout ' + NS + ' type="blank"><p:cSld>' + EMPTY_TREE + '</p:spTree></p:cSld><p:clrMapOvr><a:masterClrMapping/></p:clrMapOvr></p:sldLayout>',
    });
    entries.push({
      name: 'ppt/slideLayouts/_rels/slideLayout1.xml.rels',
      data: XMLH + '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' +
        '<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/slideMaster" Target="../slideMasters/slideMaster1.xml"/></Relationships>',
    });
    entries.push({ name: 'ppt/theme/theme1.xml', data: THEME });
    slideXmls.forEach((s, i) => {
      entries.push({ name: 'ppt/slides/slide' + (i + 1) + '.xml', data: s.xml });
      entries.push({ name: 'ppt/slides/_rels/slide' + (i + 1) + '.xml.rels', data: s.rels });
    });
    for (const m of mediaFiles) entries.push({ name: m.path, data: m.bytes });

    return { name: doc.name + '.pptx', blob: await Zen.zip(entries) };
  };
})();
