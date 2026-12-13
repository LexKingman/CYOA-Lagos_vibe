# Manuscript reconciliation — V6

**Comparison baseline:** Library copy `Of_Gold_and_Kin_V6_Project_Backup(1).json`, version 6, integrated from `Story Story o (3).pdf` (347 PDF pages; 205 source passages; updated 7 December 2026).

**Working branch:** `review/codex-work`

## Structural comparison

- Latest manuscript source passages: 205.
- Story source nodes: 211.
- Missing source passage IDs in the application story: none.
- Additional application nodes not present in the V6 passage index: `page-52`, `page-346`, `page-348`, `page-350`, `page-352`, and `page-353`.
- Four source passage titles were still generic in the application and have now been corrected: Page 7, Page 36, Page 141, and Page 283.
- Page 54 contained the manuscript instruction “Open Page 40 to continue” as prose only. It now has an explicit terminal link to Page 40.

The six additional nodes have been retained rather than deleted: they contain application-specific continuations/branch expansions that are not represented as separate numbered passages in the V6 index. Their authorship and intended routing should be confirmed during the next editorial pass.

## Route reconciliation

| Page | V6 manuscript index | Application branch | Assessment |
|---|---|---|---|
| 21 | GAME OVER / return to Page 1 | Terminal link to Page 1 | Aligned |
| 51 | GAME OVER / return to Page 1 | Continues to added Page 52 debrief, then GAME OVER | Expanded application route; confirm intended treatment |
| 54 | Continue to Page 40 | Now has terminal link to Page 40 | Corrected |
| 75 | Page 81 or Page 83 | Page 81 or added Page 346 | Confirm whether Page 346 intentionally replaces Page 83 |
| 97 | Page 104 | Pages 104, 350, and 352 | Two additional branch choices; confirm they are intentional |
| 185 | No explicit destination extracted | Continues to added Page 348 | Application continuation; confirm intended treatment |

Do not automatically replace the expanded application routes with the PDF parser's extracted links. The V6 extraction is conservative and may miss clickable links or split labels.

## V6 audit flags checked against the application

The V6 project's 13 open extraction flags were checked against the current branch:

- Pages 24, 69, 134, 144, 178, 189, 217, 220, 244, and 291 are explicitly marked `gameover` in the application.
- Page 166 has an explicit continuation to Page 167.
- Page 185 now continues to Page 348.
- Page 167 is an epilogue reached through Page 166's continuation.

These are therefore not missing application routes. The V6 flags describe what the PDF text extractor could not confidently read; they are not proof that the application is missing a route.

## Text comparison requiring editorial review

A token-overlap comparison flagged 14 passages for closer wording review: Pages 3, 17, 20, 47, 55, 62, 67, 75, 89, 99, 100, 137, 180, and 294. The PDF extraction contains page furniture, split lines, and formatting artefacts, so these scores are triage signals, not a basis for overwriting the cleaner application prose.

The full editorial reconciliation still needs a page-by-page check against the rendered PDF, especially for those 14 passages and the route differences listed above. No passage prose was bulk-replaced from extracted text.

## Media checker

`scripts/check-media.mjs` now reads the act source filenames from `src/story/meta.json`, matching `scripts/build-story.mjs`. It therefore checks `Lagos_thriller.json` rather than assuming files named `act-1.json`, `act-2.json`, etc. It also validates cue anchor indices and volume/once fields. Runtime verification is still required by running `npm run check:media` in the project environment.
