"""Synthetic exports. Generate binary archives independently of the application."""
import base64
import gzip
import hashlib
import json
import struct
import sys
from pathlib import Path
from zipfile import ZIP_DEFLATED, ZipFile

root = Path(sys.argv[1])
png = base64.b64decode('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==')
ticket = b'%PDF-1.5\nTrip reservation\x00\xff\n%%EOF'
(root / 'ticket.bin').write_bytes(ticket)
(root / 'pixel.bin').write_bytes(png)


def md5(data):
    return hashlib.md5(data, usedforsecurity=False).hexdigest()


def resource(data, name, mime):
    return f'''<resource><data encoding="base64">
{base64.encodebytes(data).decode()}</data><mime>{mime}</mime>
<resource-attributes><file-name>{name}</file-name></resource-attributes></resource>'''


(root / '周末计划.enex').write_text(f'''<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE en-export SYSTEM "https://offline.invalid/evernote-export.dtd">
<en-export application="Evernote">
<note><title>去山里住两天</title>
<content><![CDATA[<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE en-note SYSTEM "http://offline.invalid/enml2.dtd">
<en-note>
<div>周六一早坐车到<b>青溪镇</b>，沿溪边的小路走到山脚。</div>
<h2>出门前</h2><div><en-todo checked="true"/>订好山脚下的民宿</div>
<div><en-todo/>带上水壶、雨衣和望远镜</div>
<h2>沿途停靠</h2><table><tr><th>时间</th><th>地点</th></tr><tr><td>09:30</td><td>青溪茶园</td></tr></table>
<div><en-media type="image/png" hash="{md5(png)}"/></div>
<en-media type="application/pdf" hash="{md5(ticket)}"/>
<div>傍晚回镇上吃饭。</div>
</en-note>]]></content><created>20260110T071000Z</created><updated>20260112T074500Z</updated>
<tag>户外</tag><tag>旅行</tag><tag>旅行</tag>
<note-attributes><author>小禾</author><source-url>https://offline.invalid/trip</source-url></note-attributes>
{resource(ticket, '民宿预订.pdf', 'application/pdf')}{resource(png, '路线.png', 'image/png')}</note>
<note><title>去山里住两天</title><notebook>旅行手记</notebook><tag>旅行</tag>
<content><![CDATA[<en-note><div>见到了山雀。</div><img src="https://offline.invalid/tracker">
<script>window.BAD=true</script><a href="javascript:alert(1)">原文</a>
<en-crypt cipher="AES" length="128">YXNkZg==</en-crypt>
<en-media type="image/png" hash="missing"/></en-note>]]></content>
<resource><data encoding="base64">!!!</data></resource></note>
<note><title>留存收据</title><content><![CDATA[<en-note/>]]></content>
{resource(ticket, '收据.pdf', 'application/pdf')}</note>
</en-export>''', encoding='utf-8')
(root / '损坏.enex').write_text('<en-export><note>')
(root / '实体.enex').write_text('<!DOCTYPE en-export [<!ENTITY e SYSTEM "file:///etc/hosts">]><en-export/>')
(root / '未知.ynt').write_bytes(b'not a zip')
folder = root / '有道导出'
a, b = folder / '工作', folder / '读书'
(a / '附件').mkdir(parents=True)
(b / '附件').mkdir(parents=True)
(a / '附件' / '书签.png').write_bytes(png)
(a / '附件' / '笔记.txt').write_bytes(b'work')
(b / '附件' / '笔记.txt').write_bytes(b'books')
(a / '随笔.note').write_text('''<?xml version="1.0" encoding="UTF-8"?>
<note xmlns="http://note.youdao.com" schema-version="1.0.3">
<head><title>书店访谈</title><tags><tag>访谈</tag><tag>读书</tag></tags><list id="a" type="ordered"/></head>
<body><heading level="2"><coId>not-body</coId><text>旧书的去处</text></heading>
<para><text>第一间书店</text><inline-styles><bold><from>0</from><to>3</to><value>true</value></bold></inline-styles></para>
<list-item list-id="a" level="1"><text>先到书店</text></list-item>
<table><content>{"widths":[50,50],"cells":[{"value":"店名"},{"value":"位置"},{"value":"三余"},{"value":"街角"}]}</content></table>
<image><source>附件/书签.png</source><text>书签</text></image>
<attachment><source>附件/笔记.txt</source><file-name>笔记.txt</file-name></attachment></body></note>''', encoding='utf-8')
(b / '读后感.md').write_text('''---
title: 读书摘记
tags:
  - 读书
  - 暖春
---
# 散步
晴天去公园看书。
[笔记](附件/%E7%AC%94%E8%AE%B0.txt)
![花](https://offline.invalid/rose.png)
![缺失的照片](附件/没有照片.png)
''', encoding='utf-8')
(b / '原文.html').write_text('''<html><head><title>摘录</title><meta name="keywords" content="诗,夜晚"></head>
<body><div>明月照山林</div><a href="附件/笔记.txt">笔记</a>
<img src="https://offline.invalid/pixel" onerror="window.BAD=true"></body></html>''', encoding='utf-8')
compressed = {'2': '1', '3': 'uid', '4': {'version': 1}, '__compress__': True, 'title': '冬天的细节',
              '5': [{'6': 'h', '4': {'l': 'h2'}, '5': [{'2': '2', '7': [{'8': '写下第一场雪', '9': [{'2': 'b'}]}]}]},
                    {'6': 'td', '4': {'c': True}, '5': [{'7': [{'8': '拍照'}]}]},
                    {'6': 'at', '4': {'hf': '附件/笔记.txt', 'fn': '笔记.txt'}}]}
(b / '日记.ynote').write_bytes(gzip.compress(json.dumps(compressed).encode()))
(b / '日记.ynote.json').write_text('{"notebook":"日记", "tags":["冬日"]}', encoding='utf-8')


def wide(text):
    return struct.pack('<I', len(text)) + text.encode('utf-16le')


with ZipFile(root / '春游.ynt', 'w', ZIP_DEFLATED) as z:
    key = md5(png).upper()
    z.writestr('Notes/ABC/Info', wide('小路.note\x00extra'))
    z.writestr('Notes/ABC/Content', wide(f'<p>一路都是花</p><img src="note://{key}"/>'))
    z.writestr('Notes/ABC/Resources/R1/Info', wide(key + '\x00花.png\x00more'))
    z.writestr('Notes/ABC/Resources/R1/Content', png)
    z.writestr('Notes/ABC/Resources/R2/Info', wide(md5(ticket) + '\x00车票.pdf\x00more'))
    z.writestr('Notes/ABC/Resources/R2/Content', ticket)
with ZipFile(root / '有道.zip', 'w', ZIP_DEFLATED) as z:
    for path in folder.rglob('*'):
        if path.is_file():
            z.write(path, path.relative_to(folder))
with ZipFile(root / '越界.zip', 'w', ZIP_DEFLATED) as z:
    z.writestr('../evil.note', '<p>bad</p>')

ever = root / '阅读清单'
(ever / '摘记.resources').mkdir(parents=True)
(ever / '摘记.resources' / '书单.pdf').write_bytes(ticket)
(ever / '摘记.resources' / '归档.zip').write_bytes((root / '春游.ynt').read_bytes())
(ever / '摘记.html').write_text(
    '<html><head><title>摘记</title><meta name="en-tags" content="春天,阅读"></head>'
    '<body><div>春季书单</div><a href="摘记.resources/归档.zip">归档</a><a href="摘记.resources/书单.pdf"><img alt="书单" src="icon.png"></a></body></html>',
    encoding='utf-8')
