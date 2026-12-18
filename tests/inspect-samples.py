"""Read expected values independently of the application's parsers.
The caller verifies all fixture digests before running this helper."""
import base64
import csv
import hashlib
import io
import json
from pathlib import Path
import sys
import xml.etree.ElementTree as ET
from zipfile import ZipFile

directory = Path(sys.argv[1])
digest = lambda data: hashlib.sha256(data).hexdigest()
expected = {}
for item in json.loads(Path(__file__).with_name("import-samples.json").read_text()):
    name = Path(item["path"]).name
    file = directory / name
    if name.endswith(".enex"):
        export = ET.parse(file).getroot()
        assert export.tag == "en-export" and export.get("application") == "Evernote"
        expected[name] = [
            dict(title=n.findtext("title"), tags=[t.text for t in n.findall("tag")],
                 files=[digest(base64.b64decode(r.text)) for r in n.findall("resource/data")])
            for n in export.findall("note")
        ]
    if name == "notion-testspace.zip" or name == "Notion.Test.Export.zip":
        with ZipFile(file) as outer:
            part, = outer.namelist()
            with ZipFile(io.BytesIO(outer.read(part))) as z:
                if name == "notion-testspace.zip":
                    expected[name] = {Path(k).name: digest(z.read(k)) for k in z.namelist() if k.endswith(".jpg")}
                else:
                    def table(k):
                        return list(csv.reader(io.StringIO(z.read(k).decode("utf-8-sig"))))
                    expected[name] = [table(k) for k in sorted(
                        (k for k in z.namelist() if k.endswith(".csv")), key=lambda k: not k.endswith("_all.csv")
                    )]
print(json.dumps(expected))
