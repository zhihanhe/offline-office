#!/usr/bin/env python3
"""Build an externally-produced .xlsx fixture (not from our exporter) for the import tests.

Exercises: sharedStrings incl. rich runs, inline strings, booleans, error cells,
t="str", shared formulas, numFmts (percent/date/custom number/custom currency),
rgb/theme/indexed colors, fills, alignment, custom column widths, and dummy
chart/media/pivot parts so the import report counts them.
"""
import sys
import zipfile

H = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n'
NS = 'xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"'

sheet1 = H + '<worksheet ' + NS + '>' + \
    '<cols><col min="2" max="3" width="20" customWidth="1"/></cols>' + \
    '<sheetData>' + \
    '<row r="1">' + \
    '<c r="A1" t="s"><v>0</v></c>' + \
    '<c r="B1" t="s"><v>1</v></c>' + \
    '<c r="C1" t="s" s="1"><v>2</v></c>' + \
    '<c r="D1" t="s" s="2"><v>2</v></c>' + \
    '</row>' + \
    '<row r="2">' + \
    '<c r="A2"><v>42</v></c>' + \
    '<c r="B2" s="6"><v>3.14</v></c>' + \
    '<c r="C2" t="b"><v>1</v></c>' + \
    '<c r="D2" t="e"><v>#DIV/0!</v></c>' + \
    '</row>' + \
    '<row r="3">' + \
    '<c r="A3" s="5"><v>45292</v></c>' + \
    '<c r="B3" s="4"><v>0.25</v></c>' + \
    '<c r="C3" s="7"><v>99.5</v></c>' + \
    '</row>' + \
    '<row r="4">' + \
    '<c r="A4" t="inlineStr"><is><t>Inline!</t></is></c>' + \
    '<c r="B4" s="8"><v>7</v></c>' + \
    '<c r="C4" s="3" t="s"><v>0</v></c>' + \
    '<c r="D4" s="9"><v>5</v></c>' + \
    '</row>' + \
    '<row r="5">' + \
    '<c r="A5"><v>1</v></c>' + \
    '<c r="B5"><f t="shared" ref="B5:D5" si="0">A5*2</f><v>2</v></c>' + \
    '<c r="C5"><f t="shared" si="0"/><v>4</v></c>' + \
    '<c r="D5"><f t="shared" si="0"/><v>8</v></c>' + \
    '</row>' + \
    '<row r="6">' + \
    '<c r="A6"><f>SUM(A2:A5)</f><v>43</v></c>' + \
    '<c r="B6" t="str"><f>CONCAT(&quot;a&quot;,&quot;b&quot;)</f><v>ab</v></c>' + \
    '</row>' + \
    '</sheetData></worksheet>'

sheet2 = H + '<worksheet ' + NS + '><sheetData>' + \
    '<row r="1"><c r="A1"><f>Data!A2*2</f><v>84</v></c></row>' + \
    '</sheetData></worksheet>'

styles = H + '<styleSheet ' + NS + '>' + \
    '<numFmts count="2">' + \
    '<numFmt numFmtId="164" formatCode="#,##0.00"/>' + \
    '<numFmt numFmtId="165" formatCode="[$€-407] #,##0.00"/>' + \
    '</numFmts>' + \
    '<fonts count="3">' + \
    '<font><sz val="11"/></font>' + \
    '<font><b/><color rgb="FFFF0000"/><sz val="11"/></font>' + \
    '<font><i/><color theme="4"/><sz val="11"/></font>' + \
    '</fonts>' + \
    '<fills count="4">' + \
    '<fill><patternFill patternType="none"/></fill>' + \
    '<fill><patternFill patternType="gray125"/></fill>' + \
    '<fill><patternFill patternType="solid"><fgColor rgb="FFFFFF00"/></patternFill></fill>' + \
    '<fill><patternFill patternType="solid"><fgColor indexed="17"/></patternFill></fill>' + \
    '</fills>' + \
    '<borders count="1"><border/></borders>' + \
    '<cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>' + \
    '<cellXfs count="10">' + \
    '<xf numFmtId="0" fontId="0" fillId="0" borderId="0"/>' + \
    '<xf numFmtId="0" fontId="1" fillId="0" borderId="0" applyFont="1"/>' + \
    '<xf numFmtId="0" fontId="2" fillId="0" borderId="0" applyFont="1"/>' + \
    '<xf numFmtId="0" fontId="0" fillId="2" borderId="0" applyFill="1"/>' + \
    '<xf numFmtId="9" fontId="0" fillId="0" borderId="0" applyNumberFormat="1"/>' + \
    '<xf numFmtId="14" fontId="0" fillId="0" borderId="0" applyNumberFormat="1"/>' + \
    '<xf numFmtId="164" fontId="0" fillId="0" borderId="0" applyNumberFormat="1"/>' + \
    '<xf numFmtId="165" fontId="0" fillId="0" borderId="0" applyNumberFormat="1"/>' + \
    '<xf numFmtId="0" fontId="0" fillId="0" borderId="0" applyAlignment="1"><alignment horizontal="center"/></xf>' + \
    '<xf numFmtId="0" fontId="0" fillId="3" borderId="0" applyFill="1"/>' + \
    '</cellXfs></styleSheet>'

sst = H + '<sst ' + NS + ' count="3" uniqueCount="3">' + \
    '<si><t>Hello</t></si>' + \
    '<si><r><rPr><b/></rPr><t>Rich</t></r><r><t xml:space="preserve"> Text</t></r></si>' + \
    '<si><t>Plain</t></si>' + \
    '</sst>'

R = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships'
workbook = H + '<workbook ' + NS + ' xmlns:r="' + R + '">' + \
    '<sheets>' + \
    '<sheet name="Data" sheetId="1" r:id="rId1"/>' + \
    '<sheet name="Calc" sheetId="2" r:id="rId2"/>' + \
    '</sheets></workbook>'

wb_rels = H + '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' + \
    '<Relationship Id="rId1" Type="' + R + '/worksheet" Target="worksheets/sheet1.xml"/>' + \
    '<Relationship Id="rId2" Type="' + R + '/worksheet" Target="worksheets/sheet2.xml"/>' + \
    '<Relationship Id="rId3" Type="' + R + '/styles" Target="styles.xml"/>' + \
    '<Relationship Id="rId4" Type="' + R + '/sharedStrings" Target="sharedStrings.xml"/>' + \
    '</Relationships>'

root_rels = H + '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' + \
    '<Relationship Id="rId1" Type="' + R + '/officeDocument" Target="xl/workbook.xml"/>' + \
    '</Relationships>'

CT = 'application/vnd.openxmlformats-officedocument.spreadsheetml'
content_types = H + '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">' + \
    '<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>' + \
    '<Default Extension="xml" ContentType="application/xml"/>' + \
    '<Default Extension="png" ContentType="image/png"/>' + \
    '<Override PartName="/xl/workbook.xml" ContentType="' + CT + '.sheet.main+xml"/>' + \
    '<Override PartName="/xl/worksheets/sheet1.xml" ContentType="' + CT + '.worksheet+xml"/>' + \
    '<Override PartName="/xl/worksheets/sheet2.xml" ContentType="' + CT + '.worksheet+xml"/>' + \
    '<Override PartName="/xl/styles.xml" ContentType="' + CT + '.styles+xml"/>' + \
    '<Override PartName="/xl/sharedStrings.xml" ContentType="' + CT + '.sharedStrings+xml"/>' + \
    '</Types>'

parts = {
    '[Content_Types].xml': content_types,
    '_rels/.rels': root_rels,
    'xl/workbook.xml': workbook,
    'xl/_rels/workbook.xml.rels': wb_rels,
    'xl/styles.xml': styles,
    'xl/sharedStrings.xml': sst,
    'xl/worksheets/sheet1.xml': sheet1,
    'xl/worksheets/sheet2.xml': sheet2,
    # unreferenced dummies the importer must count but not import
    'xl/charts/chart1.xml': H + '<chartSpace/>',
    'xl/charts/chart2.xml': H + '<chartSpace/>',
    'xl/pivotTables/pivotTable1.xml': H + '<pivotTableDefinition/>',
    'xl/media/image1.png': b'\x89PNG\r\n\x1a\n',
}

out = sys.argv[1] if len(sys.argv) > 1 else 'external.xlsx'
with zipfile.ZipFile(out, 'w', zipfile.ZIP_DEFLATED) as z:
    for name, data in parts.items():
        z.writestr(name, data)
print('wrote', out)
