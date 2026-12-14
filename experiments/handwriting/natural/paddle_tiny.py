"""Offline PP-OCRv6 Tiny detector + Cyrillic recognizer on the unchanged #50 Russian pages.

Only read explicitly provided local model files and whole-page PNGs. Output includes
retrieval metrics but no recognized page text or image data.
"""

import argparse
import json
import math
import os
import statistics
import time
from pathlib import Path

import cv2
import numpy as np
import yaml
from PIL import Image, ImageDraw, ImageFont

from evaluate import digest, normalize, score

HERE = Path(__file__).resolve().parent
INPUTS_SHA = "837318f96af073e5e09cd1e0e0f2f7ddb79dc45e32dc1e29d81ecf83dc5fc34b"
QUERIES_SHA = "e60d78b416905b01ff4d1977cc7d157cd8a503d297cb3b8a55d027ef40254ab2"
PINNED = {
    "det/inference.onnx": "193bab7a04fca699a6c82e6abb5b81bdb28177f0abd4062552b04908dafb19f8",
    "det/inference.yml": "3ac018be6f97499a08faa3bbdeb33640968d9307f6736d152902747a9f259593",
    "rec/inference.onnx": "865649b6bdf99456597646dcca5dcc04f1cda1e66e54dde46f65a2b3b0a1cc15",
    "rec/inference.yml": "ffacf98f1bf3341a06ec2054d34361c4838026ae40644b8cff3b117833dd16a9",
}
THREADS = 2
MAX_WIDTH = 3200


def ordered_corners(box):
    """Order a rotated rectangle top-left, top-right, bottom-right, bottom-left."""
    left, right = sorted(box, key=lambda p: (p[0], p[1]))[:2], sorted(box, key=lambda p: (p[0], p[1]))[2:]
    tl, bl = sorted(left, key=lambda p: p[1])
    tr, br = sorted(right, key=lambda p: p[1])
    return np.array([tl, tr, br, bl], dtype=np.float32)


def rectangle_score(probability, corners):
    x, y, w, h = cv2.boundingRect(corners)
    left, top = max(x, 0), max(y, 0)
    right, bottom = min(x+w, probability.shape[1]), min(y+h, probability.shape[0])
    if right <= left or bottom <= top:
        return 0.0
    mask = np.zeros((bottom-top, right-left), dtype=np.uint8)
    polygon = np.round(corners - [left, top]).astype(np.int32)
    cv2.fillConvexPoly(mask, polygon, 1)
    return cv2.mean(probability[top:bottom, left:right], mask=mask)[0]


def decode_boxes(probability, config, original_size):
    """DB-style threshold, scored rectangles, geometric outward expansion.

    Expand a min-area rectangle by area/perimeter * unclip_ratio on each side.
    This produces the bounding rectangle of its uniform outward offset.
    """
    mask = (probability > config["thresh"]).astype(np.uint8)
    contours, _ = cv2.findContours(mask, cv2.RETR_LIST, cv2.CHAIN_APPROX_SIMPLE)
    boxes = []
    for contour in contours[:config["max_candidates"]]:
        center, (width, height), angle = cv2.minAreaRect(contour)
        if min(width, height) < 3:
            continue
        corners = cv2.boxPoints((center, (width, height), angle))
        if rectangle_score(probability, corners) < config["box_thresh"]:
            continue
        distance = width * height / (2 * (width+height)) * config["unclip_ratio"]
        expanded = ordered_corners(cv2.boxPoints((center, (width+2*distance, height+2*distance), angle)))
        if min(width+2*distance, height+2*distance) < 5:
            continue
        original_width, original_height = original_size
        expanded *= [original_width / probability.shape[1], original_height / probability.shape[0]]
        expanded = np.clip(expanded, [0, 0], [original_width-1, original_height-1]).astype(np.float32)
        boxes.append(expanded)
    return sorted(boxes, key=lambda box: (float(box[:, 1].mean()), float(box[:, 0].mean())))


def crop_line(image, box):
    width = max(1, round(max(np.linalg.norm(box[1]-box[0]), np.linalg.norm(box[2]-box[3]))))
    height = max(1, round(max(np.linalg.norm(box[3]-box[0]), np.linalg.norm(box[2]-box[1]))))
    if width < 2 or height < 2:
        return None
    destination = np.float32([[0, 0], [width-1, 0], [width-1, height-1], [0, height-1]])
    matrix = cv2.getPerspectiveTransform(box, destination)
    crop = cv2.warpPerspective(image, matrix, (width, height), flags=cv2.INTER_CUBIC,
                               borderMode=cv2.BORDER_REPLICATE)
    if height / width >= 1.5:
        crop = cv2.rotate(crop, cv2.ROTATE_90_COUNTERCLOCKWISE)
    return crop


class TinyPipeline:
    def __init__(self, model_dir):
        os.environ["HF_HUB_OFFLINE"] = "1"
        os.environ["HF_HUB_DISABLE_TELEMETRY"] = "1"
        import onnxruntime as ort

        ort.disable_telemetry_events()
        cv2.setNumThreads(THREADS)
        options = ort.SessionOptions()
        options.intra_op_num_threads = THREADS
        options.inter_op_num_threads = 1
        options.log_severity_level = 3
        start, cpu = time.perf_counter(), time.process_time()
        for filename, wanted in PINNED.items():
            if digest(model_dir / filename) != wanted:
                raise ValueError(f"Wrong hash: {filename}")
        self.det_config = yaml.safe_load((model_dir / "det/inference.yml").read_text())
        self.rec_config = yaml.safe_load((model_dir / "rec/inference.yml").read_text())
        self.det = ort.InferenceSession(str(model_dir / "det/inference.onnx"), options,
                                       providers=["CPUExecutionProvider"])
        self.rec = ort.InferenceSession(str(model_dir / "rec/inference.onnx"), options,
                                       providers=["CPUExecutionProvider"])
        dictionary = self.rec_config["PostProcess"]["character_dict"]
        assert len(dictionary) == len(set(dictionary)) == 850 and " " not in dictionary
        russian = set("АБВГДЕЁЖЗИЙКЛМНОПРСТУФХЦЧШЩЪЫЬЭЮЯабвгдеёжзийклмнопрстуфхцчшщъыьэюя")
        assert russian <= set(dictionary)
        self.labels = [""] + dictionary + [" "]
        assert self.rec.get_outputs()[0].shape[-1] == len(self.labels) == 852
        assert self.rec.get_inputs()[0].shape[1:3] == [3, 48]
        self.startup = {"wall_s": time.perf_counter()-start, "cpu_s": time.process_time()-cpu}
        self.ort_version = ort.__version__

    def detect(self, image):
        height, width = image.shape[:2]
        # The #50 input already has its longest side <=2400. Retain that resolution,
        # rounding each side to a multiple of 32 for the detector's stride.
        target = (max(32, round(width/32)*32), max(32, round(height/32)*32))
        resized = cv2.resize(image, target, interpolation=cv2.INTER_LINEAR).astype(np.float32) / 255
        mean = np.array([.485, .456, .406], dtype=np.float32)
        std = np.array([.229, .224, .225], dtype=np.float32)
        tensor = np.ascontiguousarray(((resized-mean)/std).transpose(2, 0, 1)[None])
        output, = self.det.run(None, {self.det.get_inputs()[0].name: tensor})
        assert output.ndim == 4 and output.shape[:2] == (1, 1)
        return decode_boxes(output[0, 0], self.det_config["PostProcess"], (width, height))

    def recognize(self, crop):
        height, width = crop.shape[:2]
        ratio = width / height
        # Metrika's example uses H=48, max(640/48, 1.5*aspect) for padded width.
        # Cap pathological widths at the model YAML's advertised 3200 maximum.
        padded_width = min(MAX_WIDTH, max(640, math.ceil(1.5 * ratio * 48)))
        resized_width = min(padded_width, max(1, math.ceil(48 * ratio)))
        resized = cv2.resize(crop, (resized_width, 48), interpolation=cv2.INTER_LINEAR)
        normalized = resized.astype(np.float32).transpose(2, 0, 1) / 127.5 - 1
        tensor = np.zeros((1, 3, 48, padded_width), dtype=np.float32)
        tensor[0, :, :, :resized_width] = normalized
        output, = self.rec.run(None, {self.rec.get_inputs()[0].name: tensor})
        assert output.ndim == 3 and output.shape[0] == 1 and output.shape[-1] == len(self.labels)
        assert np.isfinite(output).all() and np.allclose(output.sum(axis=-1), 1, atol=1e-4)
        indices = output[0].argmax(axis=-1)
        return "".join(self.labels[index] for i, index in enumerate(indices)
                       if index and (i == 0 or index != indices[i-1]))

    def page(self, image):
        wall, cpu = time.perf_counter(), time.process_time()
        boxes = self.detect(image)
        detection = {"wall_s": time.perf_counter()-wall, "cpu_s": time.process_time()-cpu}
        wall, cpu = time.perf_counter(), time.process_time()
        lines, errors, skipped = [], 0, 0
        for box in boxes:
            try:
                crop = crop_line(image, box)
                if crop is None:
                    skipped += 1
                else:
                    lines.append(self.recognize(crop))
            except Exception:
                errors += 1
        recognition = {"wall_s": time.perf_counter()-wall, "cpu_s": time.process_time()-cpu}
        return {
            "text": "\n".join(lines), "boxes": len(boxes), "recognized_boxes": sum(bool(x.strip()) for x in lines),
            "skipped_boxes": skipped, "recognition_errors": errors,
            "detector": detection, "recognizer": recognition,
            "error": f"{errors} recognition errors" if errors else "",
            "wall_s": detection["wall_s"] + recognition["wall_s"],
            "cpu_s": detection["cpu_s"] + recognition["cpu_s"],
        }


def sanity(pipeline, font_path):
    """Independent printed Cyrillic sample, not from the evaluation corpus."""
    image = Image.new("RGB", (900, 200), "white")
    font = ImageFont.truetype(str(font_path), 64)
    ImageDraw.Draw(image).text((45, 45), "ЗАПИСЬ ЁЖИК", font=font, fill="black")
    result = pipeline.page(cv2.cvtColor(np.asarray(image), cv2.COLOR_RGB2BGR))
    # Synthetic, known text only; no outcome strings from real pages are exported.
    assert result["boxes"] > 0 and not result["error"]
    assert "запись" in normalize(result["text"]) and "ёжик" in normalize(result["text"]), result["text"]
    return {"expected": "ЗАПИСЬ ЁЖИК", "matched": True, "boxes": result["boxes"],
            "font_sha256": digest(font_path)}


def run(args):
    assert digest(HERE / "inputs.json") == INPUTS_SHA
    assert digest(HERE / "queries.json") == QUERIES_SHA
    manifest = [p for p in json.loads((HERE / "inputs.json").read_text()) if p["language"] == "ru"]
    assert [p["id"] for p in manifest] == [f"ru-{i:02}" for i in range(1, 9)]
    for page in manifest:
        assert digest(args.images / (page["id"] + ".png")) == page["input_sha256"]

    pipeline = TinyPipeline(args.model_dir)
    control = sanity(pipeline, args.font)
    print("Synthetic Cyrillic control passed", control, flush=True)
    records = []
    for page in manifest:
        path = args.images / (page["id"] + ".png")
        image = cv2.imread(str(path), cv2.IMREAD_COLOR)
        assert image is not None and list(image.shape[:2][::-1]) == page["input_size"]
        result = pipeline.page(image)
        assert digest(path) == page["input_sha256"]
        records.append({"id": page["id"], "paddle": result})
        print(page["id"], "boxes", result["boxes"], "non-empty", result["recognized_boxes"],
              "det", round(result["detector"]["wall_s"], 3), "rec", round(result["recognizer"]["wall_s"], 3),
              "errors", result["recognition_errors"], flush=True)

    # Same function and frozen query semantics as #50. No answers before inference.
    expected = json.loads((HERE / "queries.json").read_text())["ru"]
    assert sum(map(len, expected.values())) == 27 and sum(not hits for hits in expected.values()) == 6
    metrics = score(expected, records, "paddle")
    stages = {stage: {k + "_total": sum(p["paddle"][stage][k] for p in records) for k in ("cpu_s", "wall_s")}
              for stage in ("detector", "recognizer")}
    stages["boxes_total"] = sum(p["paddle"]["boxes"] for p in records)
    stages["recognized_boxes_total"] = sum(p["paddle"]["recognized_boxes"] for p in records)
    empty = [p["id"] for p in records if not p["paddle"]["text"].strip()]
    report = {
        "input_manifest_sha256": INPUTS_SHA, "queries_sha256": QUERIES_SHA, "model_hashes": PINNED,
        "onnxruntime_version": pipeline.ort_version, "opencv_version": cv2.__version__,
        "numpy_version": np.__version__, "threads": THREADS, "alphabet_size": len(pipeline.labels),
        "startup": pipeline.startup, "sanity": control, "stages": stages, "metrics": metrics,
        "empty_pages": empty, "pages": [{"id": p["id"], **{k: v for k, v in p["paddle"].items() if k != "text"}}
                                        for p in records],
    }
    args.output.write_text(json.dumps(report, ensure_ascii=False, indent=2) + "\n")
    print(json.dumps({k: v for k, v in metrics.items() if k != "rows"}, indent=2))


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("--images", type=Path, required=True)
    parser.add_argument("--model-dir", type=Path, required=True)
    parser.add_argument("--output", type=Path, required=True)
    parser.add_argument("--font", type=Path, default=Path("/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf"))
    args = parser.parse_args()
    args.output.touch(exist_ok=False)
    run(args)
