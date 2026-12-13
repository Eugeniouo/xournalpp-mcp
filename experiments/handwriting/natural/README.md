# Natural-page bilingual OCR comparison (#48)

A single bounded follow-up to the mixed synthetic-page benchmark. This experiment reads **public** whole-page images locally. It does not add OCR, dependencies, sidecars, API changes or model downloads to the Xournal++ MCP server or its installers.

## Sources and terms reviewed before inference

| Material | Pinned source | Terms and scope |
| --- | --- | --- |
| Russian evaluation data | [ai-forever/school_notebooks_RU, a10cd26104f054dc116a9dbc4a29c34b494eb9ae](https://huggingface.co/datasets/ai-forever/school_notebooks_RU/tree/a10cd26104f054dc116a9dbc4a29c34b494eb9ae) | Card declares MIT. Original photographed Russian school notebooks and COCO word/line annotations. |
| English evaluation data | [GNHK original](https://github.com/GoodNotes/GNHK-dataset), [page-level repack 0189a76ad06a7df77f21b1fb6fb1fd12414b00f3](https://huggingface.co/datasets/radhakrishnadeshpande/gnhk-pagelevel/tree/0189a76ad06a7df77f21b1fb6fb1fd12414b00f3) | Original CC BY 4.0; the repack retains the license, image filenames and original word annotations. Credit Alex W. C. Lee, Jonathan Chung and Marco Lee, *GNHK: A Dataset for English Handwriting in the Wild*, ICDAR 2021. Our only image transformation is the normalization below. |
| Tesseract | [tesseract](https://github.com/tesseract-ocr/tesseract), [tessdata_fast 4.1.0](https://github.com/tesseract-ocr/tessdata_fast/tree/4.1.0) | Engine/English Debian package declare Apache-2.0; Russian traineddata explicitly obtained from the Apache-licensed upstream tag. |
| Indra OCR code | [datalab-to/indra 61cf7753860cfcf845773a03945183db1b306b8b](https://github.com/datalab-to/indra/tree/61cf7753860cfcf845773a03945183db1b306b8b), installed indra-ocr 1.2.0 | Code Apache-2.0; CPU ONNX pipeline. |
| Indra weights | [model card and separate LICENSE, 63b51193da18e1ca1e9ca225475904c1ddfdd6a8](https://huggingface.co/datalab-to/indra-ocr/tree/63b51193da18e1ca1e9ca225475904c1ddfdd6a8) | Modified OpenRAIL-M; permits research use, with commercial/competitive restrictions. No weights or transcriptions redistributed. Model license SHA-256 `b6be9042dce439368b606444256cd97624a97c67dfae33957b87c3a0b461ae03`. Training corpus and its separate licenses are not documented in sufficient detail in the card; no assertion of redistribution suitability. |

Indra's public description advertises handwriting and over 80 languages, including Russian and Latin languages. Its [detailed language notes](https://github.com/datalab-to/indra/blob/61cf7753860cfcf845773a03945183db1b306b8b/README.md#languages) specifically identify Latin-script handwriting in the main recognizer; Cyrillic is listed for OCR generally. It therefore does **not** establish a direct claim of reliable Russian cursive recognition. This experiment tests that practical gap instead of treating the broad claims as evidence. The result is a research-only comparison, not a validated Russian-handwriting backend or a product licensing recommendation. No second candidate or model tuning was attempted.

## Frozen inputs

- **8 Russian pages:** first eight test images in numeric image-id order, IDs 0–7, including consecutive photographs `2013.jpg`–`2016.jpg` and `2039.jpg`–`2042.jpg`. The annotation SHA-256 is `5f79f099af410328ce563a424faac3c69170fcd42f89d9d0c65f02a3ffc46018`. The 2,877,174,569-byte ZIP's published SHA-256 is `1c9158f66c9d26412d1e1118dd3bc2d1f9eac1eacc3553b95567d7db65bdb9dc`. We fetched only bounded public HTTP ranges for the ZIP central directory and eight members, verified response ranges and ZIP CRCs, and computed member SHA-256. We did not download/hash the entire archive.
- **24 English pages:** first 24 rows of the pinned repack's test parquet (172 total rows), SHA-256 `0394cdaad9ef1254c752dd5a0c016784041af3c58d29ee537a8869b6c8e48922`. The full 303,716,780-byte parquet was downloaded and hash-checked. The selected pages all happen to have the `eng_AF_` filename prefix; this is not a regionally representative GNHK sample.

[inputs.json](inputs.json) records source filenames, IDs/rows, ZIP offsets/CRC where applicable, SHA-256 of the actual original image bytes, original/canonical dimensions, canonical PNG SHA-256, and a reference transcript hash. Both engines received the exact same whole-page PNG, EXIF-normalized RGB, longest side at most 2400 pixels with Lanczos resizing, with no segmentation supplied by the dataset.

Annotations were used only to freeze retrieval expectations. For Russian, concatenate labeled pupil words and comments (COCO categories 0–2; omit paper and duplicate line annotations); for English, use original readable word annotations of handwriting (H) or print (P), omitting percent-marked special tokens. Positive queries are ordinary non-identifying terms present in handwritten labels, while expected pages include both handwriting and readable printed words. Negatives are confirmed absent from all selected reference pages. The query semantics use NFKC and lowercase substring matching as in the existing notebook search; no language correction, fuzzy matching, answer boxes or transcripts are used for recognition. Unannotated text and incomplete transcriptions can affect the measured false-hit count.

[queries.json](queries.json) was frozen before inference: 18 Russian positive terms (27 expected query–page pairs) and six negatives, 25 English positive terms (30 pairs) and six negatives. All eight Russian pages and 23 English pages have a positive query; the remaining English page has no selected non-identifying positive term. The manifest hash `837318f96af073e5e09cd1e0e0f2f7ddb79dc45e32dc1e29d81ecf83dc5fc34b` and query hash `e60d78b416905b01ff4d1977cc7d157cd8a503d297cb3b8a55d027ef40254ab2` were recorded before the first recognition and remained unchanged.

## Reproduce locally

Use the separate experiment environment. The actual run used Python 3.12.14, indra-ocr 1.2.0, ONNX Runtime 1.32.0, PyArrow 26.0.1, OpenCV 5.1.0, Pillow 13.0.0, NumPy 2.5.5, Tesseract 5.5.0 (Debian package 5.5.0-1+b1), x86-64 Intel Xeon Platinum 8573C. Install Tesseract 5 and a Python venv separately; this repository has no dependency change.

```sh
python -m venv /tmp/natural-ocr-venv
/tmp/natural-ocr-venv/bin/pip install indra-ocr==1.2.0 onnxruntime==1.32.0 \
  pyarrow==26.0.1 opencv-python-headless==5.1.0.95 Pillow==13.0.0 numpy==2.5.5
```

If a platform's OpenCV wheel uses a different build suffix, use the corresponding 5.1.0 package and record it. The Python scripts require Python 3.12+ on Linux for the measured CPU accounting.

Manually obtain the two pinned annotation/table files into a scratch directory outside the checkout:

```sh
mkdir -p /tmp/natural-ocr
curl -fL 'https://huggingface.co/datasets/ai-forever/school_notebooks_RU/resolve/a10cd26104f054dc116a9dbc4a29c34b494eb9ae/annotations_test.json' \
  -o /tmp/natural-ocr/ru-annotations.json
curl -fL 'https://huggingface.co/datasets/radhakrishnadeshpande/gnhk-pagelevel/resolve/0189a76ad06a7df77f21b1fb6fb1fd12414b00f3/data/test-00000-of-00001.parquet' \
  -o /tmp/natural-ocr/gnhk-test.parquet
/tmp/natural-ocr-venv/bin/python experiments/handwriting/natural/prepare.py \
  --ru-annotations /tmp/natural-ocr/ru-annotations.json \
  --gnhk-parquet /tmp/natural-ocr/gnhk-test.parquet \
  --fetch-ru-members --output /tmp/natural-ocr/pages
```

The explicit `--fetch-ru-members` flag downloads only the required public ZIP ranges. Alternatively pass `--ru-zip /path/to/pinned/images.zip` for fully local preparation. The script verifies all frozen image/reference hashes and query expectations before the recognizer runs. `references.json` stays separate from the inference input directory.

After reviewing the **model LICENSE** above, manually download the 21 named non-math runtime files in [model-sha256.json](model-sha256.json) from the pinned Indra revision into an empty local directory. The blobs and license match the official v1.2.0 tag `a04fa100e778192aa54d040a983983c6d3ee4ce5`. This explicit command is an optional research setup step, separate from the evaluator and installer:

```sh
mkdir -p /tmp/natural-ocr/models /tmp/natural-ocr/tessdata
python -c 'import json; print("\n".join(json.load(open("experiments/handwriting/natural/model-sha256.json"))))' |
  while IFS= read -r name; do
    curl -fL "https://huggingface.co/datalab-to/indra-ocr/resolve/63b51193da18e1ca1e9ca225475904c1ddfdd6a8/$name" \
      -o "/tmp/natural-ocr/models/$name" || exit 1
  done
cp /usr/share/tesseract-ocr/5/tessdata/eng.traineddata /tmp/natural-ocr/tessdata/
curl -fL 'https://raw.githubusercontent.com/tesseract-ocr/tessdata_fast/4.1.0/rus.traineddata' \
  -o /tmp/natural-ocr/tessdata/rus.traineddata
/tmp/natural-ocr-venv/bin/python experiments/handwriting/natural/evaluate.py \
  --images /tmp/natural-ocr/pages/images --model-dir /tmp/natural-ocr/models \
  --tessdata-dir /tmp/natural-ocr/tessdata --output /tmp/natural-ocr/results.json \
  --summary-output /tmp/natural-ocr/observed.json
```

The evaluator checks every model, traineddata and image hash before processing, provides an explicit model directory, disables HF online access/telemetry, and never downloads anything. Tesseract uses `--oem 1 --psm 3 -l rus` or `-l eng`; Indra uses auto script routing, CPU, mode OCR, no math, furniture included. Both request two CPU threads. Query answers are loaded only after all images have been recognized. Indra's process CPU time includes all internal threads, so it may exceed twice wall time despite the requested thread count. The raw results contain recognized public-page text and remain local; the repository contains only aggregate/query-page outcomes, timings and hashes.

## Observed results, 2026-12-13

| Language | Engine | Correct query-page pairs | Extra pages | Missed | Recall | Exact queries | Blank pages | Wall / CPU total (s) |
| --- | --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| Russian (8) | Tesseract | 0/27 | 0 | 27 | 0% | 6/24 | 4 | 6.13 / 5.96 |
| Russian (8) | Indra 1.2.0 | 0/27 | 0 | 27 | 0% | 6/24 | 0 | 13.40 / 47.59 |
| English (24) | Tesseract | 4/30 | 0 | 26 | 13.3% | 8/31 | 4 | 31.11 / 25.39 |
| English (24) | Indra 1.2.0 | 22/30 | 0 | 8 | 73.3% | 23/31 | 0 | 16.44 / 58.71 |

No inference exceptions/timeouts occurred. All 12 fixed negative queries had no page hits. Precision is undefined when the method returns zero matches, and 100% for the nonempty English hits on this small frozen query set; this is not a broad false-positive estimate. [observed.json](observed.json) contains exact expected/found/false/missed page lists for every query and per-page CPU/wall timings, blank/character counts and errors. Indra startup was 3.42 s wall / 11.69 s CPU.

In Russian, Tesseract produced only 65 Cyrillic letters over all eight pages; Indra produced 332 Cyrillic and 4,276 Latin letters. This is script confusion and not successful Cyrillic transcription. In English, Tesseract retained only `business` (en-11), `fields` (en-17), `wisdom` (en-21) and `computer` (en-23). Indra found 22 pairs but missed `methods`, `awesome`, `programming`, `resources`, `proposal`, `repository`, `computer` on en-20, and `opportunities`. The benchmark intentionally records retrieval rather than claiming character/word error rates for incomplete or layout-dependent page transcripts.

**Conclusion:** on these real photographs the strong synthetic-page Tesseract result did not generalize. Indra helped English retrieval but found none of the expected Russian handwritten terms. Its broad language/handwriting description is insufficient to infer support for Russian cursive, and its separate weight terms are unsuitable for automatic shipping decisions. The small fixed sample, limited region/writer selection, downsampling and fixed untuned pipelines prevent claims about other texts or models. The evidence supports a reproducible negative report for Russian and a qualified English comparison, with no product recognizer, sidecar or default-search changes.

No raw pages, full reference transcripts, models or recognized text are included in this PR. All inference ran locally on the cited public datasets; product MCP entry points were untouched. A future candidate with explicit Russian handwriting claims and clearer provenance needs its own frozen evaluation.
