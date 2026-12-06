"""Check the native export used by Obsidian Xournalpp 1.2.1 on synthetic saved revisions."""
import gzip
import subprocess
import sys
import tempfile
from pathlib import Path


def page(label):
    return f"""<page width="300" height="300">
    <background type="solid" color="white" style="plain"/><layer>
    <stroke tool="pen" color="black" width="2">30 40 100 60 130 35</stroke>
    <text font="Sans" size="16" x="30" y="90" color="black">{label}</text>
    </layer></page>"""


def run(executable):
    with tempfile.TemporaryDirectory(prefix="Synthetic vault ") as directory:
        root = Path(directory)
        source = root / "Lecture A.xopp"
        pdf = source.with_suffix(".pdf")
        temporary = pdf.with_suffix(".pdf.tmp")
        note = root / "Index.md"
        embed = b"![[Lecture A.pdf]]\n"
        note.write_bytes(embed)
        first_image = None
        for labels in (["Slope A"], ["Slope A", "Tangent B"], ["Slope A"]):
            xml = '<xournal creator="Xournal++" fileversion="4"><title>Lecture</title>'
            saved = gzip.compress((xml + "".join(map(page, labels)) + "</xournal>").encode())
            source.write_bytes(saved)
            subprocess.run([executable, f"--create-pdf={temporary}", source], check=True)
            temporary.replace(pdf)
            extracted = subprocess.check_output(["pdftotext", "-layout", pdf, "-"]).decode()
            pages = extracted.split("\f")
            assert [text.strip() for text in pages] == [*labels, ""], extracted
            prefix = root / "first"
            subprocess.run(["pdftoppm", "-f", "1", "-l", "1", "-singlefile", "-r", "72",
                            pdf, prefix], check=True)
            rendered = prefix.with_suffix(".ppm").read_bytes()
            if first_image is None:
                first_image = rendered
            assert rendered == first_image, "Original page rendering changed"
            assert source.read_bytes() == saved and note.read_bytes() == embed
            print("Verified PDF pages:", ", ".join(labels))


if __name__ == "__main__":
    run(sys.argv[1])
