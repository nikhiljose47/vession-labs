# ADR 0021 — E04: automated capture, objective review and the VQI report

**Status:** accepted (implementation); verification deferred to Phase F.

`npm run caretaker -- review --lesson ID [--source PATH] [--baseline PATH] [--scores FILE]`

## Decisions

1. **Drive an installed browser directly, no dependency.** `cdp.ts` launches a private headless
   Chrome or Edge (found in the usual install paths, or `VESSION_BROWSER`) and speaks the DevTools
   protocol over Node's built-in WebSocket: navigate, resize, evaluate, screenshot, close. No
   Playwright and no browser download. The browser is started with a host-resolver rule that maps
   every name except `127.0.0.1` to nothing, so a lesson under review cannot make a network request.
   `doctor` reports whether a browser is found (NOT RUN, not FAIL, when absent: only `review`
   capture needs one).
2. **A harness, not Studio.** `harness/review.html` and `harness.js` mount one lesson with the real
   player and expose exact-tick `seek`, a semantic `snapshot` and a `measure` function. A random-port
   loopback server (`harness-server.ts`, Host-checked, fixed allowlist) serves them with the lesson
   bytes from memory.
3. **What is captured.** Five viewports: 320×568, 390×844, 768×1024, 1366×768, 1920×1080 (spec 04
   section 5). Every scene's first and last tick at all five; the tick each reveal, animation, camera
   move, question or clear *settles* at two (390×844 and 1366×768), at most 8 per scene and 150
   captures in all, thinned and reported when exceeded. Full-page PNGs named
   `scene-t<tick>-<w>x<h>.png`, plus a JSON trace per capture (objects, text, rectangles and every
   measurement) under `evidence/`.
4. **What is measured, and what fails.** FAIL: horizontal overflow, a circle whose rendered width and
   height differ by more than 1%, text below WCAG AA contrast against white (4.5:1, or 3:1 when
   large), any console or page error, a lesson that does not load. **Warnings only**, listed as open
   issues: diagram text under 12 CSS px, body text under 14 px, objects extending past the board.
   Spec 04 asks for a zoom or description in those cases rather than a hard failure, and clipping
   has legitimate causes (strokes, in-flight animation).
5. **Findings are kept apart.** `report.json` gains `findings` (automated, human, model-judged) and
   `report.md` prints them separately. Only the automated list is ever filled by the tool.
6. **Objective coverage is a pointer, not a judgement.** It reports which scenes share most of an
   objective's key words, reading only real string fields (titles, text objects, edits, explanations,
   narration), never bare numbers. Whether an objective is actually taught stays with a human.
7. **VQI is never computed from tests.** `vqi.ts` holds the seven weighted dimensions of spec 08
   section 4. Scores come only from a human-filled scorecard (`--scores`). A score counts only if its
   evaluator is `human`; an AI evaluator's score is recorded as a suggestion and the index stays
   NOT RUN. The index is a number only when every dimension has a human score. The suggested gate
   (index at least 80, every dimension at least 3, accuracy at least 4, zero blockers, no failed
   automated check) is applied only then. Automated results are attached to dimensions as
   *evidence*, never as a score.
8. **Baseline and history.** `--baseline` compares compiled size, counts and error count against
   another source (no render comparison). The report also lists any check whose status changed since
   the previous review of the same lesson.
9. **Reports.** Gates stay honest: device benchmarks and model-judged review are always NOT RUN;
   the decision is BLOCKED on any failure or when capture could not run. The review also checks
   that two compiles of the same source give identical bytes.

## Verified by hand

On `circle-starter`: 30 captures in about 12 seconds, all five viewports, valid screenshots and
traces, and a clean shutdown (the temporary browser profile is deleted). The measurements found a
real issue: diagram labels "O" and "radius" render at 8 to 9 px at 390 px width, reported as
warnings. A deliberately faint lesson (`#CCCCCC` text, ratio 1.61) failed the contrast check and
the run exited 1; a malformed lesson stopped at compile. An all-human scorecard produced VQI 80
(gate PASS) and an AI evaluator's pedagogy score left the index NOT RUN. Edge's launcher exiting
with code 0 after handing off to the real browser was found and handled while testing.

## Not built

The "open a local review UI" step of spec 07 (Studio already previews and records feedback, but
`review` does not launch it), rendered side-by-side baseline comparison, a model-judged review
(an adapter `review` method exists in the interface but no provider implements it), and any
device-level performance measurement.

## Deferred to Phase F (NOT RUN)

No automated tests. NOT RUN: the checks against known-good and known-bad fixtures as regressions,
the contrast and clipping measurements on SVG text with transforms or opacity, Chrome (only Edge
was exercised), macOS and Linux browser discovery, behaviour when a lesson hangs the page, a
15-minute lesson run (capture count, time and disk use), and reduced-motion or 200% zoom captures.
