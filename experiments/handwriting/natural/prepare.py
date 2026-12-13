"""Prepare public, pinned whole-page inputs and local reference transcripts."""

import argparse
import hashlib
import io
import json
import re
import subprocess
import tempfile
import unicodedata
import zipfile
from pathlib import Path

from PIL import Image, ImageOps
import pyarrow.parquet as pq

RU_REV = "a10cd26104f054dc116a9dbc4a29c34b494eb9ae"
RU_URL = f"https://huggingface.co/datasets/ai-forever/school_notebooks_RU/resolve/{RU_REV}/images.zip"
RU_ZIP_SIZE = 2877174569
RU_ZIP_SHA = "1c9158f66c9d26412d1e1118dd3bc2d1f9eac1eacc3553b95567d7db65bdb9dc"
RU_ANNOT_SHA = "5f79f099af410328ce563a424faac3c69170fcd42f89d9d0c65f02a3ffc46018"
EN_REV = "0189a76ad06a7df77f21b1fb6fb1fd12414b00f3"
EN_PARQUET_SHA = "0394cdaad9ef1254c752dd5a0c016784041af3c58d29ee537a8869b6c8e48922"
MAX_SIDE = 2400


def file_sha(path):
    with open(path, "rb") as source:
        return hashlib.file_digest(source, "sha256").hexdigest()


def sha(data):
    return hashlib.sha256(data).hexdigest()


def normalize(text):
    return unicodedata.normalize("NFKC", text).lower()


class RangeZip(io.RawIOBase):
    """Bounded random reads of the specific public ZIP, without downloading 2.88 GB."""

    def __init__(self):
        self.position = 0

    def tell(self):
        return self.position

    def readable(self):
        return True

    def seekable(self):
        return True

    def seek(self, offset, whence=0):
        origin = (0, self.position, RU_ZIP_SIZE)[whence]
        self.position = origin + offset
        if self.position < 0:
            raise OSError("Negative ZIP position")
        return self.position

    def read(self, n=-1):
        if n < 0:
            n = RU_ZIP_SIZE - self.position
        n = min(n, RU_ZIP_SIZE - self.position)
        if n <= 0:
            return b""
        if n > 16 * 1024 * 1024:
            raise ValueError("A ZIP range exceeds the experiment's 16 MiB bound")
        start = self.position
        end = start + n - 1
        with tempfile.TemporaryDirectory() as temp:
            headers = Path(temp) / "headers"
            data = subprocess.check_output([
                "curl", "-fsSL", "--retry", "2", "--max-filesize", str(n),
                "--range", f"{start}-{end}", "--dump-header", str(headers), RU_URL,
            ], timeout=120)
            content_ranges = re.findall(r"(?im)^content-range:\s*bytes\s+(\d+)-(\d+)/(\d+)\s*$",
                                        headers.read_text(errors="replace"))
            if (not content_ranges or tuple(map(int, content_ranges[-1])) != (start, end, RU_ZIP_SIZE)
                    or len(data) != n):
                raise OSError("Server failed to return the requested pinned ZIP range")
        self.position += n
        return data


def save_page(directory, page_id, data, provenance, transcript, handwritten):
    target = directory / (page_id + ".png")
    with Image.open(io.BytesIO(data)) as image:
        rgb = ImageOps.exif_transpose(image).convert("RGB")
        original_size = list(rgb.size)
        rgb.thumbnail((MAX_SIDE, MAX_SIDE), Image.Resampling.LANCZOS)
        rgb.save(target)
        size = list(rgb.size)
    return {"id": page_id, **provenance, "source_sha256": sha(data), "input_sha256": file_sha(target),
            "source_size": original_size, "input_size": size, "reference_sha256": sha(transcript.encode("utf8")),
            "reference": transcript, "handwritten": handwritten}


def translation(ann):
    return ann.get("attributes", {}).get("translation") or ""


def prepare_russian(annotations, archive, output):
    if file_sha(annotations) != RU_ANNOT_SHA:
        raise ValueError("Russian annotation hash differs from pinned test split")
    dataset = json.loads(annotations.read_text())
    result = []
    with zipfile.ZipFile(archive) as z:
        by_basename = {}
        for info in z.infolist():
            by_basename.setdefault(Path(info.filename).name, []).append(info)
        for n, image in enumerate(sorted(dataset["images"], key=lambda i: i["id"])[:8], 1):
            entries = by_basename[image["file_name"]]
            if len(entries) != 1 or entries[0].file_size > 16 * 1024 * 1024:
                raise ValueError("Ambiguous or oversized source image")
            info = entries[0]
            ann = [a for a in dataset["annotations"] if a["image_id"] == image["id"]
                   and a["category_id"] in (0, 1, 2)]
            # Word annotations include pupil text, comments and teacher comments.
            reference = " ".join(translation(a) for a in ann)
            result.append(save_page(output, f"ru-{n:02}", z.read(info),
                                    {"language": "ru", "source": info.filename, "image_id": image["id"],
                                     "zip_offset": info.header_offset, "zip_crc32": f"{info.CRC:08x}"},
                                    reference, reference))
    return result


def prepare_english(parquet, output):
    if file_sha(parquet) != EN_PARQUET_SHA:
        raise ValueError("English test parquet hash differs from pinned source")
    result = []
    file = pq.ParquetFile(parquet)
    for i, row in enumerate(next(file.iter_batches(batch_size=24)).to_pylist()):
        words = json.loads(row["annotations"])
        readable = [w for w in words if w["type"] in ("H", "P") and "%" not in w["text"]]
        reference = " ".join(w["text"] for w in readable)
        handwritten = " ".join(w["text"] for w in readable if w["type"] == "H")
        result.append(save_page(output, f"en-{i+1:02}", row["image"]["bytes"],
                                {"language": "en", "source": row["filename"], "test_row": i},
                                reference, handwritten))
    return result


def verify_references(pages):
    """Verify page provenance and the frozen expectations independently of recognition."""
    here = Path(__file__).resolve().parent
    manifest = [{k: v for k, v in p.items() if k not in ("reference", "handwritten")} for p in pages]
    assert manifest == json.loads((here / "inputs.json").read_text())
    expected = json.loads((here / "queries.json").read_text())
    for language, queries in expected.items():
        subset = [p for p in pages if p["language"] == language]
        for query, wanted in queries.items():
            actual = [p["id"] for p in subset if normalize(query) in normalize(p["reference"])]
            ink = [p["id"] for p in subset if normalize(query) in normalize(p["handwritten"])]
            assert actual == wanted and bool(ink) == bool(wanted), (language, query, actual, wanted)


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--ru-annotations", required=True, type=Path)
    parser.add_argument("--gnhk-parquet", required=True, type=Path)
    source = parser.add_mutually_exclusive_group(required=True)
    source.add_argument("--ru-zip", type=Path, help="Local pinned entire images.zip")
    source.add_argument("--fetch-ru-members", action="store_true", help="Explicitly fetch only public ZIP ranges")
    parser.add_argument("--output", required=True, type=Path)
    args = parser.parse_args()
    args.output.mkdir()
    images = args.output / "images"
    images.mkdir()
    if args.ru_zip and file_sha(args.ru_zip) != RU_ZIP_SHA:
        raise ValueError("Russian ZIP hash differs from pinned source")
    archive = args.ru_zip if args.ru_zip else RangeZip()
    pages = prepare_russian(args.ru_annotations, archive, images) + prepare_english(args.gnhk_parquet, images)
    assert len(pages) == 32
    verify_references(pages)
    (args.output / "references.json").write_text(json.dumps(pages, ensure_ascii=False, indent=2) + "\n")
    print("Prepared", len(pages), "whole-page images; annotations remain in separate local references.json")


if __name__ == "__main__":
    main()
