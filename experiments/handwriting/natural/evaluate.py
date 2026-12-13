"""Compare offline engines on the exact same frozen public full-page PNGs."""

import argparse
import hashlib
import json
import os
import re
import resource
import statistics
import subprocess
import time
import unicodedata
from pathlib import Path

HERE = Path(__file__).resolve().parent
TESSDATA = {
    "eng.traineddata": "7d4322bd2a7749724879683fc3912cb542f19906c83bcc1a52132556427170b2",
    "rus.traineddata": "e16e5e036cce1d9ec2b00063cf8b54472625b9e14d893a169e2b0dedeb4df225",
}


def digest(path):
    with path.open("rb") as file:
        return hashlib.file_digest(file, "sha256").hexdigest()


def normalize(text):
    return unicodedata.normalize("NFKC", text).lower()


def verify_folder(folder, expected, strict=False):
    if strict and {p.name for p in folder.iterdir()} != set(expected):
        raise ValueError("Model directory must contain exactly the manually pinned runtime files")
    for name, expected_hash in expected.items():
        if digest(folder / name) != expected_hash:
            raise ValueError(f"Wrong digest for {name}")


def cpu_children():
    usage = resource.getrusage(resource.RUSAGE_CHILDREN)
    return usage.ru_utime + usage.ru_stime


def tesseract(path, language, tessdata, threads):
    wall, cpu = time.perf_counter(), cpu_children()
    try:
        run = subprocess.run(
            ["tesseract", str(path), "stdout", "--tessdata-dir", str(tessdata),
             "-l", {"ru": "rus", "en": "eng"}[language], "--oem", "1", "--psm", "3"],
            env={**os.environ, "OMP_THREAD_LIMIT": str(threads)},
            capture_output=True, text=True, timeout=90,
        )
        text, error = run.stdout, "" if run.returncode == 0 else f"return code {run.returncode}"
    except subprocess.TimeoutExpired:
        text, error = "", "timeout at 90 seconds"
    return {"text": text, "error": error, "wall_s": time.perf_counter()-wall, "cpu_s": cpu_children()-cpu}


def indra(converter, path):
    wall, cpu = time.perf_counter(), time.process_time()
    try:
        pages = list(converter.convert(path))
        if len(pages) != 1:
            raise ValueError("Expected one whole page")
        _, page = pages[0]
        text = "\n".join(line.text for line in page.lines)
        error = page.note if page.source == "error" else ""
        lines = len(page.lines)
    except Exception as exc:
        text, error, lines = "", type(exc).__name__ + ": " + str(exc), 0
    return {"text": text, "error": error, "lines": lines,
            "wall_s": time.perf_counter()-wall, "cpu_s": time.process_time()-cpu}


def score(expected, records, method):
    tp = fp = fn = exact = 0
    query_rows = {}
    for query, wanted in expected.items():
        actual = sorted(p["id"] for p in records if normalize(query) in normalize(p[method]["text"]))
        extras = sorted(set(actual) - set(wanted))
        missed = sorted(set(wanted) - set(actual))
        tp += len(set(actual) & set(wanted))
        fp += len(extras)
        fn += len(missed)
        exact += actual == wanted
        query_rows[query] = {"expected": wanted, "actual": actual, "false": extras, "missed": missed}
    times = [p[method] for p in records]
    return {
        "tp": tp, "fp": fp, "fn": fn, "precision": tp/(tp+fp) if tp+fp else None,
        "recall": tp/(tp+fn) if tp+fn else None, "exact_queries": exact,
        "queries": len(expected), "negative_query_false_pairs": sum(len(row["false"]) for row in query_rows.values()
                                                                   if not row["expected"]),
        "failed_pages": [p["id"] for p in records if p[method]["error"]],
        "blank_pages": [p["id"] for p in records if not p[method]["text"].strip()],
        "wall_s_total": sum(t["wall_s"] for t in times), "cpu_s_total": sum(t["cpu_s"] for t in times),
        "wall_s_median": statistics.median(t["wall_s"] for t in times), "rows": query_rows,
    }


def public_summary(report):
    """Keep only scores, timings, errors as flags, and script/character counts."""
    result = {k: v for k, v in report.items() if k != "pages"}
    result["pages"] = []
    for page in report["pages"]:
        item = {k: page[k] for k in ("id", "language")}
        for engine in ("tesseract", "indra"):
            record = page[engine]
            item[engine] = {k: v for k, v in record.items() if k not in ("text", "error")}
            item[engine]["error"] = bool(record["error"]) or None
            item[engine]["characters"] = len(record["text"].strip())
            item[engine]["cyrillic_letters"] = len(re.findall("[А-Яа-яЁё]", record["text"]))
            item[engine]["latin_letters"] = len(re.findall("[A-Za-z]", record["text"]))
        result["pages"].append(item)
    return result


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--images", type=Path, required=True)
    parser.add_argument("--model-dir", type=Path, required=True)
    parser.add_argument("--tessdata-dir", type=Path, required=True)
    parser.add_argument("--output", type=Path, required=True, help="New local results JSON; recognized text stays local")
    parser.add_argument("--summary-output", type=Path, help="Optional new JSON without recognized text")
    args = parser.parse_args()
    if args.summary_output:
        args.summary_output.touch(exist_ok=False)
    args.output.touch(exist_ok=False)
    verify_folder(args.model_dir, json.loads((HERE / "model-sha256.json").read_text()), strict=True)
    verify_folder(args.tessdata_dir, TESSDATA)
    # Neither recognizer receives reference text, annotations, crops or query terms.
    # Inputs.json is image provenance; queries.json is not loaded until all inference is finished.
    manifest = json.loads((HERE / "inputs.json").read_text())
    assert len(manifest) == 32
    for page in manifest:
        assert digest(args.images / (page["id"] + ".png")) == page["input_sha256"]

    os.environ["HF_HUB_OFFLINE"] = "1"
    os.environ["HF_HUB_DISABLE_TELEMETRY"] = "1"
    import onnxruntime as ort
    ort.disable_telemetry_events()
    import indra_ocr

    threads = 2
    wall, cpu = time.perf_counter(), time.process_time()
    converter = indra_ocr.load(path=args.model_dir, threads=threads, mode="ocr", math=False,
                               providers=["CPUExecutionProvider"], furniture=True)
    startup = {"wall_s": time.perf_counter()-wall, "cpu_s": time.process_time()-cpu}
    records = []
    for page in manifest:
        path = args.images / (page["id"] + ".png")
        record = {"id": page["id"], "language": page["language"],
                  "tesseract": tesseract(path, page["language"], args.tessdata_dir, threads),
                  "indra": indra(converter, path)}
        assert digest(path) == page["input_sha256"]
        records.append(record)
        print(page["id"], "Tesseract", round(record["tesseract"]["wall_s"], 2),
              "Indra", round(record["indra"]["wall_s"], 2),
              "errors", bool(record["tesseract"]["error"]), bool(record["indra"]["error"]), flush=True)

    expected = json.loads((HERE / "queries.json").read_text())
    metrics = {lang: {method: score(queries, [p for p in records if p["language"] == lang], method)
                      for method in ("tesseract", "indra")} for lang, queries in expected.items()}
    report = {"indra_version": indra_ocr.__version__, "onnxruntime_version": ort.__version__,
              "tesseract_version": subprocess.check_output(["tesseract", "--version"], text=True).splitlines()[0],
              "cpu_threads": threads, "indra_startup": startup, "pages": records, "metrics": metrics,
              "inputs_sha256": digest(HERE / "inputs.json"), "queries_sha256": digest(HERE / "queries.json")}
    args.output.write_text(json.dumps(report, ensure_ascii=False, indent=2) + "\n")
    if args.summary_output:
        args.summary_output.write_text(json.dumps(public_summary(report), ensure_ascii=False, indent=2) + "\n")
    print(json.dumps({lang: {method: {k: v for k, v in m.items() if k != "rows"}
                             for method, m in methods.items()} for lang, methods in metrics.items()}, indent=2))


if __name__ == "__main__":
    main()
