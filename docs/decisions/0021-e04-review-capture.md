# ADR 0021 — E04: automated capture, objective review and the VQI report

**Status:** accepted (implementation); verification deferred to Phase F.

`npm run caretaker -- review --lesson ID [--source PATH] [--baseline PATH] [--scores FILE]`

## Decision

1. **Drive an installed browser directly, no dependency.** `cdp.ts` launches a private headless Chrome or Edge and speaks the DevTools protocol over Node's built-in WebSocket. The browser runs with a host-resolver rule that maps every name except `127.0.0.1` to nothing, so a lesson under review cannot make a network request. `doctor` reports a missing browser as NOT RUN, not FAIL.
2. **A harness, not Studio.** A harness page mounts one lesson with the real player and exposes exact-tick `seek`, a semantic `snapshot` and `measure`. A random-port loopback server, Host-checked with a fixed allowlist, serves it.
3. **What is captured.** Five viewports: 320×568, 390×844, 768×1024, 1366×768, 1920×1080. Every scene's first and last tick at all five, plus settle ticks at 390×844 and 1366×768, at most 8 per scene and 150 captures in all. Excess is thinned and reported. Each capture has a full-page PNG and a JSON trace under `evidence/`.
4. **What fails.** FAIL: horizontal overflow, a circle whose rendered width and height differ by more than 1%, text below WCAG AA contrast against white (4.5:1, or 3:1 when large), any console or page error, and a lesson that does not load. **Warnings only**, listed as open issues: diagram text under 12 CSS px, body text under 14 px, objects extending past the board.
5. **Findings are kept apart.** `report.json` has `findings` (automated, human, model-judged). Only the automated list is filled by the tool.
6. **Objective coverage is a pointer, not a judgement.** It reports which scenes share key words with an objective, reading only real string fields. Whether an objective is taught stays with a human.
7. **VQI is never computed from tests.** The seven weighted dimensions of spec 08 section 4 take scores only from a human-filled scorecard. Only evaluator `human` counts. An AI evaluator's score is a recorded suggestion and the index stays NOT RUN. The index is a number only when every dimension has a human score. The suggested gate (index at least 80, every dimension at least 3, accuracy at least 4, zero blockers, no failed automated check) is applied only then. Automated results attach to dimensions as evidence, never as a score.
8. **Baseline and history.** `--baseline` compares compiled size, counts and error count against another source. The report lists checks whose status changed since the previous review.
9. **Gates stay honest.** Device benchmarks and model-judged review are always NOT RUN. The decision is BLOCKED on any failure or when capture could not run. The review checks that two compiles of the same source give identical bytes.

## Consequences

- Not built: opening a review UI, rendered side-by-side baseline comparison, model-judged review, and device-level performance measurement.
- NOT RUN (Phase F): regressions against known-good and known-bad fixtures, contrast and clipping on SVG text with transforms or opacity, Chrome (only Edge was exercised), macOS and Linux browser discovery, a lesson that hangs the page, a 15-minute lesson run, and reduced-motion or 200% zoom captures.
