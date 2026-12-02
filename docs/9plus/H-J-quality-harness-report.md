# H-J — Quality and release harness review

Scope: `tools/quality/{release-gate,capability-evidence,benchmark-runner}.mjs` and their tests. Player, protocol,
authoring schema and physics were not touched. Nothing committed, pushed or approved.

## Defects fixed

**Release gate** (`release-gate.mjs`)
- Input errors (bad JSON, bad rubric) exited with an uncaught exception, code 1 = indistinguishable from FAIL. Now exit 2 with a message.
- `--out <dir>` placed before the file made the directory the "input file". Arguments are now parsed by flag.
- Blank evidence (`[""]`), blank evaluators and non-string blockers verified a row. Now rejected at load.
- Evidence references with schemes other than http(s) (`javascript:`, `file:`, `data:`) are rejected.
- A row now carries `reasons` for why it is NOT VERIFIED. Local evidence paths must exist (checked against cwd, then the rubric's folder); a missing file is NOT VERIFIED. Without the existence check the report says "NO (not checked)".
- Spec 08 §4 "human educator owns correctness and learning review": `accuracy` and `pedagogy` verified only with `human-educator`.
- An unfilled template (`example.lesson`, runtime `unknown`) could pass; a new `identified` gate fails it.
- Reports are no longer overwritten (spec 08 §5 "keep failed runs"); `--force` opts in. Git dirty state is recorded.
- Markdown report: newline or `|` in blockers/ids could inject headings or break the table.

Checked and correct: weights sum to 100, weighted arithmetic (all contributions are integers), thresholds (VQI ≥ 80, each ≥ 3, accuracy ≥ 4, zero blockers), null = NOT VERIFIED, AI suggestion cannot carry a score.

**Capability evidence** (`capability-evidence.mjs`)
- Matching only finds references. A bare-substring fallback counted words like `math`, `graph`, `focus` in prose. Removed: the rule is now a whole quoted token (`'x'`, `"x"`, `` `x` ``), and statuses are `referenced` / `unreferenced` instead of `covered` / `uncovered`. The file carries a `rule` and a `disclaimer`. A name in a test is **not** proof the test ran, passed, or exercises the capability.
- `generatedAt` removed (a clock in the output); output is deterministic (sorted walk, each file read once).
- Stale check also refuses a stale `packages/protocol/dist` (disagrees with `knowledge/capabilities.json`) and gives a clear error when dist is missing. Paths are forward-slash on every OS.
- Result on this tree: 23 of 28 capabilities referenced; unreferenced: audio-tts, model3d, interaction2, vector2, assemblies (same five as before).

**Benchmark runner** (`benchmark-runner.mjs`)
- Flags were forwarded **without their values** (`--seeks 30` became `--seeks`, so bench-browser read a lesson path as the number). Fixed.
- Only a text log was captured; failures were written as if successful. Now reads bench-browser's JSON, records failed runs, exits 1 on any failed run, partial run or page error.
- One run per lesson, one browser for all lessons, "cold" not defined. Now N runs (default 3, max 20), each a fresh process and browser profile; per-lesson median and worst across runs, with `n` per metric. Missing metrics are `n: 0`, never zero.
- Payload: raw, gzip(9) and brotli(11) bytes with SHA-256, computed in-process (the old gzip child process silently reported `null` on failure).
- Reports are not overwritten; early, clear errors for non-`.ves` or out-of-repo lessons.

## Tests added (31 total, all passing)

`tools/quality/test/release-gate.test.mjs` (16: 7 new), `capability-evidence.test.mjs` (6), `benchmark-runner.test.mjs` (9). They use hand-made inputs and temp trees; no browser, no timing.

## Reproducible measurement procedure

Compile the lesson first (`npm run build`, then `npm run vession -- compile ...`), keep it inside the repository.

Desktop (software raster, loopback):
```powershell
npm run build
node tools/quality/benchmark-runner.mjs <lesson.ves> --out reports/<runId>/bench-desktop --runs 3 --play-seconds 60 --seeks 100
```
Record from `benchmark.json`: payload (raw/gzip/brotli bytes), `mountToFirstFrameMs`, `frameIntervalMs.p50/p95/p99/max`, `fps`, `framesOver33ms`, `seekMs.p50/p95`, `heapGrowthMb`, each as median and worst of 3 runs. Spec 08 §3 asks for 5 repetitions; use `--runs 5` for a release candidate. Full 15-minute real-time playback must be run at least once separately (`--play-seconds 900`).

Mid-range phone: **NOT RUN, and the runner cannot do it.** Procedure for a person: serve the built demo on the local network from a trusted machine, open the lesson on the device in a fresh browser profile, run three cold loads, and capture frame intervals, seek latency and heap with the browser's remote-debugging performance tools. Write down device model, CPU, OS, browser version, viewport, network and sample counts. Do not estimate from desktop numbers.

## Not run / remaining limitations

- NOT RUN: real browser benchmark of any release lesson, phone or throttled measurement, warm reload, audio drift, GPU frame rate, transferred bytes, browser version, forced-GC heap. The only runner execution was a 2-run smoke on `golden/v1/minimal.ves` (429 bytes, 2 s playback, 5 seeks) to confirm the plumbing; it is not a benchmark result.
- `bench-browser.mjs` (not in this task's ownership) computes percentiles by nearest rank and reads heap without GC; seek p95 with 30 samples is weak. It also serves no-store, so warm is not measurable without changing it.
- The runner finds bench-browser's result file by parsing its `Written:` line. A structured `--json-out` flag in bench-browser would be sturdier.
- Evaluator identity is checked only as non-empty text (a missing `(role)` suffix is a warning). The gate cannot detect that a "human" name is really a model; the reviewer must.
- Rubric scores, educator judgment, device measurements and release approval remain human-owned; nothing here fills or implies them.

## Integration notes (shared files, not edited)

- `package.json`: `test:release-gate` runs only `release-gate.test.mjs`. Suggest `node --test tools/quality/test/*.test.mjs`.
- `docs/9plus/R11-release-gates.md`: still says `covered`/`uncovered` and `generatedAt`; update to `referenced`/`unreferenced`.
- `knowledge/capability-evidence.json` already matches the new tool (`rule: quoted-name-reference-v2`); `evidence:check` passes.
