"""Run whole-page OCR/optional offline word HTR and real stdio search on synthetic XOPP."""

import argparse
import csv
import gzip
import hashlib
import io
import itertools
import json
import os
import statistics
import subprocess
import time
import unicodedata
import xml.etree.ElementTree as ET
from pathlib import Path

import numpy as np
from PIL import Image, ImageDraw, ImageFont

from fixture import build_fixture

HERE = Path(__file__).resolve().parent
SCALE = 3
MODEL_HASH = "9dd7990130954fd4190ab14cfdb58455485e4843f8b829f4598a00b54023ced0"
CONFIG_HASH = "078b04d5d1b5471470f934544f5dcf9b8bb6fe767b0d1d5d9b9be8fb8baf7951"


def elapsed(start):
    return (time.perf_counter() - start) * 1000


def digest(path):
    return hashlib.sha256(path.read_bytes()).hexdigest()


def normalize(text):
    return unicodedata.normalize("NFKC", text).lower()


def render(page, font_path):
    """Render only the fixture's white paper, solid pen strokes and positioned text."""
    start = time.perf_counter()
    size = tuple(round(float(page.attrib[a]) * SCALE) for a in ("width", "height"))
    composite = Image.new("RGB", size, "white")
    ink = Image.new("L", size, 255)
    for element in page.findall("./layer/*"):
        if element.tag == "stroke":
            points = [round(float(v) * SCALE) for v in element.text.split()]
            width = max(1, round(float(element.attrib["width"]) * SCALE))
            color = element.attrib["color"][:7]
            ImageDraw.Draw(composite).line(points, fill=color, width=width, joint="curve")
            ImageDraw.Draw(ink).line(points, fill=0, width=width, joint="curve")
        elif element.tag == "text":
            font = ImageFont.truetype(str(font_path), round(float(element.attrib["size"]) * SCALE))
            pos = tuple(round(float(element.attrib[a]) * SCALE) for a in ("x", "y"))
            ImageDraw.Draw(composite).text(pos, element.text, fill=element.attrib["color"][:7], font=font)
        else:
            raise ValueError(f"Unexpected synthetic fixture element {element.tag}")
    return composite, ink, elapsed(start)


def ocr_page(path, tessdata_dir):
    start = time.perf_counter()
    tsv = subprocess.check_output(
        ["tesseract", str(path), "stdout", "--tessdata-dir", str(tessdata_dir),
         "-l", "eng", "--psm", "11", "tsv"],
        env={**os.environ, "OMP_THREAD_LIMIT": "1"}, text=True, timeout=30,
        stderr=subprocess.DEVNULL,
    )
    words = []
    for row in csv.DictReader(io.StringIO(tsv), delimiter="\t"):
        if row["level"] == "5" and row["text"].strip():
            words.append({"text": row["text"].strip(), "confidence": float(row["conf"]),
                          "box": [int(row[k]) for k in ("left", "top", "width", "height")]})
    return {"words": words, "ms": elapsed(start), "text": " ".join(w["text"] for w in words)}


def bands(mask, allowed_gap):
    """Merge occupied coordinates separated by at most the given blank gap."""
    indices = np.flatnonzero(mask)
    if not len(indices):
        return []
    starts = [int(indices[0])]
    ends = []
    for previous, current in zip(indices[:-1], indices[1:]):
        if current - previous - 1 > allowed_gap:
            ends.append(int(previous) + 1)
            starts.append(int(current))
    ends.append(int(indices[-1]) + 1)
    return list(zip(starts, ends))


def candidates(ink):
    """Page-wide projections, using only pixel geometry, with no answer boxes."""
    pixels = np.asarray(ink) < 128
    for top, bottom in bands(pixels.any(axis=1), allowed_gap=8 * SCALE):
        row = pixels[top:bottom]
        for left, right in bands(row.any(axis=0), allowed_gap=max(8, round(.45 * (bottom-top)))):
            sub = row[:, left:right]
            ys, xs = np.where(sub)
            box = [left + int(xs.min()), top + int(ys.min()), left + int(xs.max()) + 1, top + int(ys.max()) + 1]
            yield box, ink.crop(tuple(box))


class SimpleHTR:
    def __init__(self, model_dir):
        import onnxruntime as ort

        model = model_dir / "model.onnx"
        config = model_dir / "config.json"
        if digest(model) != MODEL_HASH or digest(config) != CONFIG_HASH:
            raise ValueError("Use the explicitly pinned model and config documented in README; no automatic download.")
        self.charset = json.loads(config.read_text())["charset"]
        ort.disable_telemetry_events()
        options = ort.SessionOptions()
        options.intra_op_num_threads = 1
        start = time.perf_counter()
        self.session = ort.InferenceSession(str(model), options, providers=["CPUExecutionProvider"])
        self.startup_ms = elapsed(start)
        self.version = ort.__version__

    def page(self, ink):
        start = time.perf_counter()
        crops = list(candidates(ink))
        segmentation_ms = elapsed(start)
        words = []
        start = time.perf_counter()
        for box, crop in crops:
            crop.thumbnail((128, 32), Image.Resampling.LANCZOS)
            canvas = Image.new("L", (128, 32), 255)
            canvas.paste(crop, ((128-crop.width)//2, (32-crop.height)//2))
            tensor = np.asarray(canvas, dtype=np.float32)[None, None] / 255 - .5
            scores, = self.session.run(None, {self.session.get_inputs()[0].name: tensor})
            text = "".join(self.charset[k] for k, _ in itertools.groupby(scores[:, 0].argmax(1))
                           if k < len(self.charset))
            words.append({"box": box, "text": text})
        return {"words": words, "segmentation_ms": segmentation_ms, "recognition_ms": elapsed(start),
                "text": " ".join(w["text"] for w in words)}


def hits(query, pages):
    return sorted(page for page, text in pages.items() if normalize(query) in text)


def score(expected, actual):
    tp = fp = fn = 0
    rows = {}
    for query, wanted in expected.items():
        found = actual[query]
        extra = sorted(set(found) - set(wanted))
        missed = sorted(set(wanted) - set(found))
        tp += len(set(found) & set(wanted))
        fp += len(extra)
        fn += len(missed)
        rows[query] = {"expected": wanted, "actual": found, "false_pages": extra, "missed_pages": missed}
    return {"tp": tp, "fp": fp, "fn": fn,
            "precision": tp/(tp+fp) if tp+fp else None, "recall": tp/(tp+fn) if tp+fn else None,
            "exact_queries": sum(row["actual"] == row["expected"] for row in rows.values()),
            "queries": rows}


def lookup(pages, queries, baseline):
    result, times = {}, []
    for query in queries:
        start = time.perf_counter()
        result[query] = sorted(set(hits(query, pages)) | set(baseline[query]))
        times.append(elapsed(start))
    return result, statistics.median(times)


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--output", required=True, type=Path, help="New directory for synthetic notes and results")
    parser.add_argument("--font", type=Path, default=Path("/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf"))
    parser.add_argument("--tessdata-dir", type=Path, default=Path("/usr/share/tesseract-ocr/5/tessdata"))
    parser.add_argument("--model-dir", type=Path, help="Optional existing local pinned ONNX/config, never downloaded")
    args = parser.parse_args()
    args.output.mkdir()  # Must be a new directory. Never scan existing notes.
    root = args.output / "notes"
    root.mkdir()
    path = root / "mixed-notes.xopp"
    build_fixture(path)
    original = digest(path)

    model = SimpleHTR(args.model_dir) if args.model_dir else None
    pages = ET.fromstring(gzip.decompress(path.read_bytes())).findall("page")
    outcomes = {}
    for number, page in enumerate(pages, 1):
        composite, ink, render_ms = render(page, args.font)
        png = args.output / f"page-{number}.png"
        composite.save(png)
        ink.save(args.output / f"ink-{number}.png")
        outcomes[number] = {"render_ms": render_ms, "ocr": ocr_page(png, args.tessdata_dir)}
        if model:
            outcomes[number]["htr"] = model.page(ink)

    # Load frozen answers only after recognition has finished. The MCP baseline receives queries only.
    expected = json.loads((HERE / "expected.json").read_text())
    assert len(expected["pages"]) == len(pages)
    assert all([el.text for el in page.findall(".//text")] == wanted["typed"]
               for page, wanted in zip(pages, expected["pages"]))
    queries = expected["queries"]
    queries_path = args.output / "queries.json"
    queries_path.write_text(json.dumps(list(queries)))
    baseline = json.loads(subprocess.check_output(
        ["node", str(HERE / "baseline.mjs"), str(root), str(queries_path)], text=True, timeout=60))
    actual_baseline = {}
    for query, data in baseline["results"].items():
        assert all(m["notebook"] == "1:" + expected["notebook"] and m["match"] == "typed_text"
                   for m in data["matches"]), data
        actual_baseline[query] = sorted(m["page"] for m in data["matches"])

    handwriting = {
        q: wanted for q, wanted in queries.items()
        if wanted and not any(normalize(q) in normalize(" ".join(page["typed"])) for page in expected["pages"])
    }
    methods = {"typed_mcp": score(queries, actual_baseline)}
    methods["typed_mcp"]["handwriting_only"] = score(handwriting, actual_baseline)
    for engine in ("ocr", "htr"):
        if engine not in outcomes[1]:
            continue
        start = time.perf_counter()
        texts = {n: normalize(page[engine]["text"]) for n, page in outcomes.items()}
        index_ms = elapsed(start)
        matches, lookup_ms = lookup(texts, queries, actual_baseline)
        methods[engine + "_plus_typed"] = score(queries, matches)
        methods[engine + "_plus_typed"]["median_lookup_ms"] = lookup_ms
        methods[engine + "_plus_typed"]["index_ms"] = index_ms
        methods[engine + "_plus_typed"]["handwriting_only"] = score(handwriting, matches)
    assert digest(path) == original
    report = {
        "fixture_sha256": original, "font_sha256": digest(args.font),
        "eng_traineddata_sha256": digest(args.tessdata_dir / "eng.traineddata"),
        "tesseract_version": subprocess.check_output(["tesseract", "--version"], text=True).splitlines()[0],
        "pillow_version": Image.__version__, "numpy_version": np.__version__,
        "htr": {"startup_ms": model.startup_ms, "onnxruntime": model.version, "model_sha256": MODEL_HASH} if model else None,
        "baseline": baseline, "pages": outcomes, "methods": methods,
    }
    (args.output / "results.json").write_text(json.dumps(report, indent=2) + "\n")
    print(json.dumps({name: {k: v for k, v in info.items() if k not in ("queries", "handwriting_only")}
                      for name, info in methods.items()}, indent=2))


if __name__ == "__main__":
    main()
