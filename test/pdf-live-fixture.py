"""Generate two distinguishable PDF pages and disposable linked XOPP files."""
import gzip
from pathlib import Path
import sys
from xml.sax.saxutils import quoteattr

root = Path(sys.argv[1]).resolve()
root.mkdir()
outside = root.parent / "outside.pdf"
pdf = root / "paper.pdf"
objects = [
    b"<< /Type /Catalog /Pages 2 0 R >>",
    b"<< /Type /Pages /Kids [3 0 R 4 0 R] /Count 2 >>",
    b"<< /Type /Page /Parent 2 0 R /MediaBox [0 0 400 500] /Resources <<>> /Contents 5 0 R >>",
    b"<< /Type /Page /Parent 2 0 R /MediaBox [0 0 400 500] /Resources <<>> /Contents 6 0 R >>",
]
for color in ("1 0 0", "0 0 1"):
    stream = (color + " rg 20 330 100 150 re f\n").encode()
    objects.append(b"<< /Length %d >>\nstream\n" % len(stream) + stream + b"endstream")
data = bytearray(b"%PDF-1.4\n")
offsets = [0]
for i, obj in enumerate(objects, 1):
    offsets.append(len(data))
    data.extend(b"%d 0 obj\n" % i + obj + b"\nendobj\n")
xref = len(data)
data.extend(b"xref\n0 7\n0000000000 65535 f \n")
for offset in offsets[1:]:
    data.extend(b"%010d 00000 n \n" % offset)
data.extend(b"trailer\n<< /Size 7 /Root 1 0 R >>\nstartxref\n%d\n%%%%EOF\n" % xref)
pdf.write_bytes(data)
outside.write_bytes(data)

for name, path in (("A", pdf), ("B", outside)):
    xml = ('<?xml version="1.0" standalone="no"?>\n'
           '<xournal creator="Xournal++" fileversion="4"><title>PDF test</title>')
    for p in (1, 2):
        link = ' domain="absolute" filename=' + quoteattr(str(path)) if p == 1 else ""
        xml += (f'<page width="400" height="500"><background type="pdf"{link} pageno="{p}"/>'
                '<layer name="Annotations"><stroke tool="pen" color="#000000ff" width="2">'
                '180 180 200 200</stroke></layer></page>')
    with gzip.open(root / (name + ".xopp"), "wb") as f:
        f.write((xml + "</xournal>").encode())
