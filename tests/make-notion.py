"""Synthetic Notion exports created without using the application's ZIP or CSV writer."""
import base64
import csv
import io
import sys
from pathlib import Path
from urllib.parse import quote
from zipfile import ZipFile, ZIP_DEFLATED

root = Path(sys.argv[1])
png = base64.b64decode('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==')
receipt = b'%PDF-1.5\nJuly travel plan\x00\xff\n%%EOF'
(root / 'receipt.bin').write_bytes(receipt)


def zipped(entries):
    buffer = io.BytesIO()
    with ZipFile(buffer, 'w', ZIP_DEFLATED) as archive:
        for key, value in entries.items():
            archive.writestr(key, value)
    return buffer.getvalue()


def records(rows):
    text = io.StringIO()
    csv.writer(text).writerows(rows)
    return text.getvalue().encode('utf-8-sig')


def named(title, index):
    return f'{title} {index:032x}'


home = named('夏日旅行', 1)
day = named('山谷漫步', 2)
lake = named('湖边露营', 3)
db = named('行程清单', 4)
item = named('青溪茶园', 5)
memo = named('出发准备', 6)
data = [
    ['名称', '状态', '日期', '预算', '票号', '附件', '备注'],
    ['青溪茶园', '已预约', '2026-07-06', '320', '00047', f'预订.pdf ({quote(db + "/预订.pdf")})', '第一站, 茶园\n带上相机'],
    ['山间木屋', '待确认', '2026-07-07', '580', '01234', '', '=1+2'],
    ['湖畔集市', '待出发', '2026-07-08', '90', '88888', '', '在入口等候'],
]
# Deliberately put descendants first. A GUID or encoded relative path can identify the same target.
entries = {
    f'{home}/{db}/{item}.md': f'# 青溪茶园\n\n带上兑换码。\n\n[回到行程](../{quote(db)}.csv)',
    f'{home}/{db}/预订.pdf': receipt,
    f'{home}/{db}_all.csv': records(data),
    f'{home}/{db}.csv': records(data[:2]),
    f'{home}/{day}/{memo}.md': '# 出发准备\n\n- [x] 备好药品\n- [ ] 带水',
    f'{home}/{day}/路线.png': png,
    f'{home}/{day}/资料.txt': b'valley',
    f'{home}/{day}.md': f'# 山谷漫步\n\n![路线]({quote(day + "/路线.png")})\n\n[资料]({quote(day + "/资料.txt")})\n\n'
                        f'[准备](https://www.notion.so/abc-{6:032x}?from=export)',
    f'{home}/{lake}/资料.txt': b'lake',
    f'{home}/{lake}.md': f'# 湖边露营\n\n[资料]({quote(lake + "/资料.txt")})\n\n![水面](https://offline.invalid/lake.jpg)'
                         '\n\n[失效页面](Unpublished%20page.md)\n\n[缺失附件](missing.pdf)',
    f'{home}.md': '# 夏日旅行\n\n和朋友去山里避暑，留一天给湖边的晚风。\n\n'
                  '## 三天的安排\n\n'
                  f'第一天去 [山谷漫步]({quote(home + "/" + day + ".md")})，顺路看看茶园。\n\n'
                  f'最后一天去 [湖边露营]({quote(home + "/" + lake + ".md")})。\n\n'
                  f'所有预订放在 [行程清单]({quote(home + "/" + db + ".csv")})。\n\n'
                  '## 随身带好\n\n- [x] 身份证和车票\n- [ ] 驱蚊水和遮阳帽\n- [ ] 移动电源',
}
(root / 'Notion.zip').write_bytes(zipped(entries))
parts = {f'ExportBlock-{7:032x}-Part-{i + 1}.zip': zipped(dict(list(entries.items())[i::2])) for i in range(2)}
(root / '导出分卷.zip').write_bytes(zipped(parts))
for name, payload in parts.items():
    (root / name).write_bytes(payload)
for key, value in entries.items():
    path = root / '整份导出' / key
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_bytes(value.encode() if isinstance(value, str) else value)

html = {
    '书单.html': '''<!DOCTYPE html><html><head><title>书单</title></head>
      <body><article class="page" id="00000000-0000-0000-0000-00000000000a"><h1 class="page-title">书单</h1>
      <p>书架上有一本<a href="书单/%E6%97%A5%E8%AE%B0.html">日记</a>。</p>
      <figure class="collection"><figcaption>借阅记录</figcaption>
      <table class="collection-content"><thead><tr><th>标题</th><th>类型</th><th>附件</th></tr></thead>
      <tbody><tr><td><a href="书单/日记.html">日记</a></td><td><span class="selected-value">散文</span>
      <span class="selected-value">旅行</span></td><td><a href="书单/封面.pdf">扫描件</a></td></tr></tbody></table></figure>
      <script>window.fixtureInjected=true</script><img src="https://offline.invalid/a" onerror="window.fixtureInjected=true">
      </article></body></html>''',
    '书单/日记.html': '<h1 class="page-title">日记</h1><p>翻到第十页。</p><a href="../书单.html">上级</a>',
    '书单/封面.pdf': receipt,
    '库存.html': '<article class="page"><h1 class="page-title">库存</h1><table class="collection-content">'
               '<tr><th>书名</th><th>数量</th></tr><tr><td>山水</td><td>3</td></tr></table></article>',
}
(root / '网页.zip').write_bytes(zipped(html))
(root / '坏包.zip').write_bytes(zipped({'../escape.md': 'must not be imported'}))
(root / '附录.zip').write_bytes(zipped({'手册 000000000000000000000000000000ca.md': '# 手册\n\n[下载素材](手册/附件/素材.zip)',
                                      '手册/附件/素材.zip': zipped({'不是页面.md': '原样保留'})}))

(root / '部分损坏.zip').write_bytes(zipped({'预约 000000000000000000000000000000cb_all.csv': 'Name,Date\n"Café,event',
                                           '预约 000000000000000000000000000000cb.csv': records([['Name', 'Date'], ['咖啡馆', '周六']])}))
