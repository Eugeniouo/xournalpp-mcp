# Mixed-page handwriting search benchmark (#48)

This source-only experiment measures whether local recognition can find words on a mixed XOPP page before the user knows the page number. It does not change the MCP search, server tools, installers, notebook files, or permissions.

## Reproduce

From the repository root, build the real stdio server with Node.js 22.13+:

```sh
npm ci
npm run build
```

Use Python with Pillow and NumPy; install the local Tesseract executable, English traineddata and DejaVu Sans separately using the system package manager. The observed environment below used Python 3.12.14, Pillow 13.0.0 and NumPy 2.5.5. Run against a new output directory:

```sh
python experiments/handwriting/benchmark.py --output /tmp/mixed-htr-ocr
```

The optional December 7 SimpleHTR model can be evaluated using an explicitly supplied directory containing only the expected `model.onnx` and `config.json` files. Install ONNX Runtime separately if desired (observed 1.32.0). This experiment only reads local files and does not download anything:

```sh
python experiments/handwriting/benchmark.py \
  --output /tmp/mixed-htr-both --model-dir /path/to/local-model
```

Use `--font` and `--tessdata-dir` if the system paths differ. The default paths are Debian's DejaVuSans.ttf and Tesseract 5 tessdata directory. The output directory must be new. It contains only generated synthetic notes, composite and ink PNGs, the query list, and `results.json` with all decoded candidates, boxes, OCR confidences, exact page hits, false/missed pages, hashes and timings. The server's temporary bridge is removed after the real SDK/stdio search.

The optional model source is [SimpleHTR, revision cfcf130462184ddf0a31d414d3f55fd428a12f70](https://huggingface.co/PellelNitram/xournalpp-htr-simple-htr/tree/cfcf130462184ddf0a31d414d3f55fd428a12f70), model card license MIT. The local files must match SHA-256:

- `model.onnx` — `9dd7990130954fd4190ab14cfdb58455485e4843f8b829f4598a00b54023ced0`
- `config.json` — `078b04d5d1b5471470f934544f5dcf9b8bb6fe767b0d1d5d9b9be8fb8baf7951`

The model card identifies IAM handwriting as training data. The linked [dataset repository](https://huggingface.co/datasets/PellelNitram/xournalpp_htr_IAM_DB) returned HTTP 401 for anonymous metadata access on 2026-12-12. Upstream's project is GPL-2.0. This repository includes only original benchmark code and trajectories, with no external HTR code, models, weights, data or fonts. The Tesseract engine and Debian English fast traineddata package declare Apache-2.0. Model evaluation does not establish broader redistribution rights.

## Corpus and inference

`fixture.py` generates one three-page gzip XOPP from original pen trajectories with deterministic jitter, varying letter scale/slant and spacing. No handwriting font is used for ink. The fixture includes a repeated PEN on page 1, multiple words per page, neighboring formulas, arrows, a triangle and a graph, and positioned native typed text. Page 3 includes a constructed joined lower-case sample, `loop`; it is not a human handwriting recording.

The frozen `expected.json` contains transcripts and 18 exact query-to-page expectations, including six negative queries. It is read only after the recognizers finish; the MCP server receives the query strings only.

- **Typed MCP baseline** calls the actual compiled server's `search_notebooks` via stdout/stdin using the generated root.
- **Tesseract** reads the entire composite page bitmap with `--psm 11 -l eng`, including ink, typed text and drawings. No text regions or answer boxes are supplied.
- **Optional SimpleHTR** reads the full native-ink bitmap. An original geometry-only row/column projection groups ink into candidates from occupied pixels and fixed gap rules. It includes drawings and formulas. Each inferred candidate is resized/centered for the single-word ONNX model, then CTC greedy decoded. Native typed content continues to come from MCP's actual typed-text search. No answer words, known stroke groupings, or ground truth crop boxes are used during inference.

The renderer handles only the synthetic solid white pages, pen polylines and positioned text using Pillow at three pixels per point. It does not reproduce all Xournal++ rendering features. No native Xournal++ executable was available on the research machine. This is a whole-page synthetic test, with real MCP stdio search, and not a test on real handwriting or PDFs. All XOPP bytes are verified unchanged after recognition and search.

Queries use the same NFKC/lowercase substring semantics as current MCP search for these English strings. Results count unique query–page pairs, not occurrences. For a hypothetical local recognized-text lookup, take the union of inferred hits with the actual typed baseline. The typed path retains its own provenance. This experiment does not import sidecars into MCP or mutate its results.

## Observed result (2026-12-12)

Two runs on x86-64 Intel Xeon Platinum 8573C, CPU inference, Tesseract 5.5.0 (Debian 5.5.0-1+b1), English tessdata-fast package 1:4.1.0-2, Node 24.22.3 and the MCP server 0.6.0 at main `5cbb77e994e08b203bd88e4e29a29313864a9ac9`. Both yielded identical generated notebook bytes, decoded candidates, boxes, OCR confidences and query-page results. The second run adds explicit traineddata path and index timing; inference rules and frozen expectation/fixture sources are unchanged.

| Method | Correct pairs (16 expected) | Extra pairs | Missed pairs | Precision | Recall | Exact queries (18) | Ink-only pairs (10 expected) |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| Typed MCP | 6 | 0 | 10 | 100% | 37.5% | 12 | 0/10 |
| Tesseract + typed | 15 | 0 | 1 | 100% | 93.75% | 17 | 9/10 |
| SimpleHTR + typed | 13 | 0 | 3 | 100% | 81.25% | 15 | 7/10 |

| Query | Expected | Typed MCP | Tesseract + typed | SimpleHTR + typed |
| --- | --- | --- | --- | --- |
| pen | 1, 3 | — | 1, 3 | 1, 3 |
| net | 1, 2 | — | 1, 2 | 2 |
| ten | 1, 2 | — | 1, 2 | 1, 2 |
| map | 2, 3 | — | 2, 3 | 2, 3 |
| ohm | 2 | — | 2 | — |
| loop | 3 | — | — | — |
| control, alpha (each) | 1 | 1 | 1 | 1 |
| voltage, index (each) | 2 | 2 | 2 | 2 |
| legend, beta (each) | 3 | 3 | 3 | 3 |
| ghost, planet, pot, hen, red, rat (each) | — | — | — | — |

Decoded text (including noise from non-word ink):

| Page | Tesseract whole-page | SimpleHTR inferred ink candidates |
| --- | --- | --- |
| 1 | `CONTROL ALPHA PEN NET —> TEN PEN V=I` | `PEN DET ' TEn PrN VIS` |
| 2 | `VOLTAGE INDEX NET MAP Z\\ V=I OHM TEN —?` | `NET MAP a VIS OrM TEn '` |
| 3 | `G MAP PEN —> boop \|` | `MAP PEN ' hoop Ie` |

Tesseract found both distinct PEN occurrences on page 1; SimpleHTR recognized the first but read the second as `PrN`. Page-level retrieval does not measure occurrence recall. Tesseract missed the page 3 typed label, which the typed baseline retained. Although the fixed negative queries produced no extra matches (18 negative query–page pairs), recognition of a formula as `VIS` or connected ink as `boop`/`hoop` illustrates possible false positives for other queries. These are post-hoc examples and do not change the frozen score.

Time in milliseconds, measured on the second run (per-page recognition includes subprocess execution for Tesseract; each uses one CPU inference thread):

| Page | Synthetic rendering | Tesseract | HTR segmentation | HTR model/preprocessing |
| --- | ---: | ---: | ---: | ---: |
| 1 | 31.18 | 395.32 | 4.61 | 36.88 |
| 2 | 34.03 | 369.19 | 2.57 | 39.58 |
| 3 | 4.62 | 238.67 | 3.06 | 27.44 |
| Total | 69.83 | 1003.17 | 10.24 | 103.90 |

MCP connection startup 343.91 ms and median actual query 3.20 ms (first run 293.93 and 2.55 ms). HTR model startup 98.71 ms (first run 64.52 ms). First run recognition totals: 909.32 ms Tesseract and 111.00 ms HTR including segmentation. The second run's in-memory normalized text map preparation took 0.019 ms for OCR and 0.0025 ms for HTR. Median local lookup was 0.0017 and 0.0014 ms, respectively; these are three-page in-memory timings, not persistent index or MCP latency.

Frozen and runtime hashes:

- Fixture source `d429e47cfcaace174b233cbf6481448fa51ad69bc2b4a947dc6165a471cc6f90`
- Expectations `2008afa92088608b24d4108d0de571e1cd9b365de2af1cb51ea3b1be026d7c90`
- Generated XOPP (Python 3.12.14, gzip mtime=0) `f6e269241cdc3048a2b6de9d923175d36e54b6c1eca05e245280bba92c304e45`
- English traineddata `7d4322bd2a7749724879683fc3912cb542f19906c83bcc1a52132556427170b2`
- DejaVu Sans `57f73e11f51999432bf7ab22ce55b6f945d5eca1bf824404cfa9ec2e3718c84e`

## Decision and limits

This demonstrates automatic search on deliberately simple mixed pages, but the joined sample fails in both pipelines, and the sample has only 11 synthetic word instances. Natural print, cursive, variable pressure, multi-column layouts, ink over PDFs, complex mathematical notation and non-English scripts remain untested. SimpleHTR's training provenance and the rights to redistribute derived weights require additional review. A source-only benchmark with reproducible negative cases is warranted; the observed result does not support committing a recognition dependency, product sidecar or release claim yet. A future independent, clearly licensed natural-handwriting corpus and larger negative-query set should precede an optional SHA-bound read-only sidecar, with exact typed/inferred provenance, stale-entry rejection and existing root restrictions.
