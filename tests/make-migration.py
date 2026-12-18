"""Build a folder of independent Office examples for the browser migration test."""
from pathlib import Path
import sys

from docx import Document
from openpyxl import Workbook
from openpyxl.chart import BarChart, Reference
from pptx import Presentation


folder = Path(sys.argv[1])
project = folder / '城市阅读'
meeting = folder / '会议记录'
for parent in (project, meeting):
    parent.mkdir(parents=True, exist_ok=True)

for parent, body in [(project, '开放两座社区书屋，周六举办读书会。'), (meeting, '确认本周的志愿者名单。')]:
    doc = Document()
    doc.add_heading('活动安排', level=1)
    doc.add_paragraph(body)
    doc.save(parent / '活动安排.docx')
(project / '活动安排副本.docx').write_bytes((project / '活动安排.docx').read_bytes())

book = Workbook()
sheet = book.active
sheet.title = '采购清单'
for row in [('类别', '金额'), ('书籍', 3400), ('展架', 1100), ('合计', '=SUM(B2:B3)')]:
    sheet.append(row)
chart = BarChart()
chart.add_data(Reference(sheet, min_col=2, min_row=2, max_row=3))
sheet.add_chart(chart, 'D3')
book.create_sheet('备注')['A1'] = '财务复核'
book.save(project / '项目预算.xlsx')

deck = Presentation()
slide = deck.slides.add_slide(deck.slide_layouts[0])
slide.shapes.title.text = '读书会筹备进度'
slide.placeholders[1].text = '第一季度'
slide.notes_slide.notes_text_frame.text = '核对活动场地'
deck.save(meeting / '季度汇报.pptx')

(meeting / '旧记录.doc').write_bytes(b'Legacy document')
(meeting / '损坏的附件.docx').write_bytes(b'Damaged document')
