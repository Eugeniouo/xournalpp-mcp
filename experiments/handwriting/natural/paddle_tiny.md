# PP-OCRv6 Tiny Cyrillic on the frozen Russian pages (#48)

One source-only, local CPU experiment following #50. The two exact models were manually downloaded for the experiment. The installed MCP server, its dependencies, API, search and release are untouched.

## Sources, weight terms and uncertainty

| Artifact | Pinned source | Terms |
| --- | --- | --- |
| PP-OCRv6 Tiny detector ONNX | [PaddlePaddle/PP-OCRv6_tiny_det_onnx, 2ba1506c0380b8f0b03dd142459aac66d4421f6c](https://huggingface.co/PaddlePaddle/PP-OCRv6_tiny_det_onnx/tree/2ba1506c0380b8f0b03dd142459aac66d4421f6c) | Published model card declares Apache-2.0. That artifact repository has no standalone LICENSE or NOTICE; the linked [PaddleOCR upstream LICENSE](https://github.com/PaddlePaddle/PaddleOCR/blob/5cf92330404ea5860077b488557bdce2268e980e/LICENSE) is Apache 2.0 (SHA-256 `3840c5c0c61c294264d2dd77b8777be6ddd90121ef4e0e64abcd22edea581d6e`). No standalone root NOTICE was listed in PaddleOCR upstream. |
| PP-OCRv6 Tiny Cyrillic recognition ONNX | [metrika-labs/PP-OCRv6_tiny_rec_cyrillic_onnx, 4160cc72a088ecdd542aef41b7d6209169b8fe02](https://huggingface.co/metrika-labs/PP-OCRv6_tiny_rec_cyrillic_onnx/tree/4160cc72a088ecdd542aef41b7d6209169b8fe02) | Model card and included [LICENSE](https://huggingface.co/metrika-labs/PP-OCRv6_tiny_rec_cyrillic_onnx/blob/4160cc72a088ecdd542aef41b7d6209169b8fe02/LICENSE) declare Apache 2.0; LICENSE SHA-256 `7cee4a0f79107556a3e2db609b15655d07925497ecea3b66c21f43b58ef1616e`. [NOTICE](https://huggingface.co/metrika-labs/PP-OCRv6_tiny_rec_cyrillic_onnx/blob/4160cc72a088ecdd542aef41b7d6209169b8fe02/NOTICE) credits PaddlePaddle's PP-OCRv6, Metrika Labs' Cyrillic training and contributor vladlinv; SHA-256 `5a4a4b6c9e20d1a1be7e3a8ae6d0de82e7bbdd983d3c49404fc70c7b0e2e97e5`. |

The recognition card explicitly targets Russian handwriting and Cyrillic print, qualifies difficult cursive, and describes a 27-million-example mixture of real scans and synthetic data. It does not provide enough item-level training provenance to rule out overlap with our Russian dataset. The [HWR200 repository](https://huggingface.co/datasets/AntiplagiatCompany/HWR200/tree/366a882a2b8d043d437126d2878bd3812ec55a94) declares Apache-2.0, and Metrika's card cites examples from it. HWR200 was not downloaded or tested and should not be described as an independent holdout. The existing school-notebook dataset is [MIT as declared by its card](https://huggingface.co/datasets/ai-forever/school_notebooks_RU/tree/a10cd26104f054dc116a9dbc4a29c34b494eb9ae). No model/data files or third-party implementation code are redistributed here.

| Checked file | SHA-256 |
| --- | --- |
| detector inference.onnx | `193bab7a04fca699a6c82e6abb5b81bdb28177f0abd4062552b04908dafb19f8` |
| detector inference.yml | `3ac018be6f97499a08faa3bbdeb33640968d9307f6736d152902747a9f259593` |
| recognizer inference.onnx | `865649b6bdf99456597646dcca5dcc04f1cda1e66e54dde46f65a2b3b0a1cc15` |
| recognizer inference.yml | `ffacf98f1bf3341a06ec2054d34361c4838026ae40644b8cff3b117833dd16a9` |

Both ONNX hashes matched Hugging Face's pinned LFS metadata. Model card SHA-256: detector `f48628931a5dc994ce5c67e32c94d71b4a7e96b8c5c1b00663284999c3c566bc`, recognizer `5d293e68e707a65660ccd08e09867e16ebbf6aff9209f687b1978674a6d49b29`.

## Method, fixed before recognition

Reuse the exact eight `ru-01`–`ru-08` whole-page PNGs of [#50](README.md), with the same NFKC/lowercase substring matching function, 18 positive queries, 27 expected query–page pairs and six negatives. [inputs.json](inputs.json) and [queries.json](queries.json) remained unchanged (SHA-256 `837318f96af073e5e09cd1e0e0f2f7ddb79dc45e32dc1e29d81ecf83dc5fc34b` and `e60d78b416905b01ff4d1977cc7d157cd8a503d297cb3b8a55d027ef40254ab2`). The evaluator checks image hashes, then uses only whole-page pixels. It loads the answer map after recognition. The exact pre-inference script hash is `4310b9deff1297c2012748337bf8cef106bd8b611c9f95ea429f5605a7821fce`.

- Detector input `x`, dynamic NCHW BGR, divide by 255, normalize with the YAML's means (.485, .456, .406) and standard deviations (.229, .224, .225). Keep the #50 page resolution (longest side 2400), round both dimensions to multiples of 32. Output is (N, 1, H, W) probability map. Use YAML DB thresholds .2/.4, unclip 1.4, max contours 3000. Original local DB-style postprocessing scores and expands minimum-area rectangles, then perspective-crops detected boxes. This is a fixed transparent implementation, not a claim of parity with PaddleOCR's full pipeline. No orientation model, ground-truth box or confidence-selected query is used.
- Recognition input `x` dynamic NCHW BGR, height 48. Aspect-preserving resize, normalize by /127.5 − 1, zero pad. Padded width max(640, ceil(1.5 × aspect × 48)) per the model card's dynamic ratio example, capped at the YAML's 3200. Geometrically rotate a tall crop (H/W ≥1.5). A synthetic input (1,3,48,640) yielded (1,80,852) probabilities summing to one; actual output classes 852 match 850 distinct YAML characters plus CTC blank (index 0) and space. Verified all 66 Russian upper/lowercase letters including Ё/ё. Decode greedy CTC (collapse consecutive repeat, remove blank); no lexicon correction or recall tuning.
- Independent printed Cyrillic synthetic whole-page sanity check `ЗАПИСЬ ЁЖИК` passed both terms in a single detected box before the eight-page run. It is a preprocessor/dictionary check, not handwriting validation. No diagnostics on labeled crops were performed: the detector clearly returned text candidates on all eight pages.

## Reproduce locally

The exact #50 image preparation commands are in [the previous report](README.md). Use its existing eight PNGs or recreate them from the pinned public sources. Python 3.12.14, ONNX Runtime 1.32.0, OpenCV 5.1.0 (opencv-python-headless 5.1.0.95), NumPy 2.5.5, PyYAML 6.0.4, Pillow 13.0.0, CPU Intel Xeon Platinum 8573C. Use an isolated experiment environment; there are no changes to MCP dependency files.

```sh
python -m venv /tmp/paddle-tiny-venv
/tmp/paddle-tiny-venv/bin/pip install onnxruntime==1.32.0 opencv-python-headless==5.1.0.95 \
  numpy==2.5.5 PyYAML==6.0.4 Pillow==13.0.0
```

Review model terms above, then **manually** fetch both exact files in each model directory.

```sh
mkdir -p /tmp/paddle-tiny/{det,rec}
for file in inference.onnx inference.yml; do
  curl -fL "https://huggingface.co/PaddlePaddle/PP-OCRv6_tiny_det_onnx/resolve/2ba1506c0380b8f0b03dd142459aac66d4421f6c/$file" \
    -o "/tmp/paddle-tiny/det/$file"
  curl -fL "https://huggingface.co/metrika-labs/PP-OCRv6_tiny_rec_cyrillic_onnx/resolve/4160cc72a088ecdd542aef41b7d6209169b8fe02/$file" \
    -o "/tmp/paddle-tiny/rec/$file"
done
/tmp/paddle-tiny-venv/bin/python experiments/handwriting/natural/paddle_tiny.py \
  --images /tmp/natural-ocr/pages/images --model-dir /tmp/paddle-tiny \
  --output /tmp/paddle-tiny/observed.json
```

The evaluator never downloads weights or images. It checks both ONNX/YAML hashes and all eight input hashes, uses CPUExecutionProvider with two intra-op threads and one inter-op thread, disables HF online access and telemetry, and writes query/page outcomes only. It does not save recognized text. The synthetic font is DejaVu Sans (SHA-256 `57f73e11f51999432bf7ab22ce55b6f945d5eca1bf824404cfa9ec2e3718c84e`).

## Observed results (2026-12-14)

| Engine, unchanged #50 Russian sample | Correct pairs / 27 | False pairs | Missed pairs | Wall / CPU seconds |
| --- | ---: | ---: | ---: | ---: |
| Tesseract 5.5.0 (#50) | 0 | 0 | 27 | 6.13 / 5.96 |
| Indra 1.2.0 (#50) | 0 | 0 | 27 | 13.40 / 47.59 |
| PP-OCRv6 Tiny detector + Metrika Tiny Cyrillic | 2 | 0 | 25 | 14.78 / 28.58 |

Only `осень` on ru-06 and `летом` on ru-05 were retrieved. `летом` on ru-07 and all other expected pairs were missed. All six negative queries returned no pages, as did any unexpected positive-query page. Exact queries 7/24, recall 7.4%. The small fixed query set is not evidence of broad precision.

| Page | Detected boxes | Nonempty recognition | Detection wall / CPU (s) | Recognition wall / CPU (s) |
| --- | ---: | ---: | ---: | ---: |
| ru-01 | 24 | 24 | 1.326 / 2.427 | .585 / 1.262 |
| ru-02 | 46 | 46 | 2.565 / 4.537 | 1.081 / 2.304 |
| ru-03 | 44 | 42 | 1.017 / 1.832 | 1.344 / 2.894 |
| ru-04 | 41 | 40 | 1.198 / 2.169 | .583 / 1.285 |
| ru-05 | 26 | 25 | .746 / 1.321 | .351 / .779 |
| ru-06 | 43 | 40 | .696 / 1.233 | .533 / 1.172 |
| ru-07 | 42 | 42 | .687 / 1.227 | .482 / 1.054 |
| ru-08 | 41 | 39 | .853 / 1.525 | .736 / 1.558 |
| Total | 307 | 298 | 9.088 / 16.272 | 5.694 / 12.307 |

Model startup .191 s wall / .316 s CPU. No page failures, empty pages, skipped boxes or recognition exceptions. There were nine empty box predictions. [paddle_tiny_observed.json](paddle_tiny_observed.json) records every exact query result, page-level counts and timing. Detected-box counts do not establish correct line boundaries or segmentation recall. These results measure this specific configuration, not upper-bound model quality. The detector did not fail globally, so no additional crop diagnostics or model search were attempted.

**Decision:** stop pursuing this exact Tiny configuration for live product search. It improves the previous zero Russian hits only marginally, and still misses 92.6% of the expected pairs. A fresh independently sourced Russian handwriting corpus, with training-overlap review, should precede further model evaluation or any opt-in product decision. No default-search or sidecar implementation is warranted by this run.
