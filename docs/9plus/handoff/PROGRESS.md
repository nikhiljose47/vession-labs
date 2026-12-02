# 9+ upgrade — resumable progress record

Package: `C:\Users\Admin\Downloads\Vession_9Plus_Subject_Upgrade\` (R01–R11). Rule: no score or gate is claimed without evidence; nothing here is a 9+ claim.

Start state (2026-12-02): `git status --short` = `?? docs/audit-2026-12-02-capability-audit.md` only. The `VESSION_*.md` deletions mentioned in the brief were not present. HEAD `c711579`. Nothing committed or pushed.

| Stage | Status | Evidence | Next action |
|---|---|---|---|
| R01 Stabilize | **PARTIAL** — defects 1, 2, group highlight/focus fixed and tested; registry 1 derived from code | `R01-stabilization.md` | Real pointer tests (drag after zoom/resize, DRAG_PARAM); registry 2 status scheme; compiled-lesson browser pass |
| R02 Visual objects | **PARTIAL (small slice)** — clip shape (ADR 0044, `vector3`), catalog manifest+checker, converter tests in `check`, reuse proof | `R02-visual-objects.md` | Licences for 14 entries (owner); compound paths, symbols, LOD, camera follow/transitions; reviewed assets |
| R03 Motion/simulation | **PARTIAL** — author-set pivot (`rig1`, keys 14/15) done and browser-checked | `HIGH-MODEL-HANDOFF.md` | Sonnet: rolling-wheel helper, flow helpers. Opus (handoff): integrator, joints/IK, typed-variable DAG, path morph |
| R04 Interaction/layout | NOT STARTED | – | Viewport matrix, touch device (needs hardware) |
| R05–R09 Subjects | NOT STARTED | – | Depend on R02–R04; need independent reviewers |
| R10 Authoring/Caretaker | NOT STARTED | – | Held-out runs need a real model |
| R11 Quality/release | NOT STARTED | – | Mandatory last; no subject is scored |

## External dependencies (cannot be satisfied by this agent)

Qualified reviewers (medicine, chemistry, civil engineering, others), a real touch device, a representative phone, and a real model run for held-out authoring. Without them, no subject can reach VERIFIED ≥9.

## Commands run

| Command | Result |
|---|---|
| `npm run check` (baseline, tree partly edited mid-run) | EXIT 0; 51 files / 726 tests passed; audit and smoke PASSED |
| `npm run check` (after fix, first try) | **EXIT 2** — typecheck error in my new test; fixed |
| `npx vitest run packages/player/test/r01-evaluation-order.test.ts` | 8/8 pass; 6/6 fail on original source |
| `node tools/quality/sync-capabilities.mjs --check` | matches |
| Browser run | see R01 report |
| `npm run check` (final) | see below |

## Final check on this tree

`npm run check`: **EXIT 0**. 53 test files passed, 1 skipped; 735 tests passed, 1 skipped (baseline was 51 files / 726 tests: +2 files, +9 tests). Boundary audit PASSED, CLI smoke PASSED. Typecheck and lint clean. The one skipped file/test was already skipped in the baseline.

## R02 check

`npm run check`: EXIT 0. 55 files / 743 tests passed (1 skipped), audit and smoke PASSED, 27 converter tests, catalog check 0 errors / 23 warnings, registry check matches. Real-browser clip run: one, see R02 report.

## Batch 1 check (pivot)

`npm run check`: EXIT 0. 56 files / 748 tests passed (1 skipped), audit, smoke, 27 converter tests, catalog check (0 errors, 23 warnings) and registry check all pass. One earlier run failed because the published JSON Schema was stale; regenerated per AGENTS.md. Real-browser pivot run: one. ADRs for clipShape (written) and pivot (not yet written) are batched for the end per the owner.

## Handoff merge check (high-model work, same tree, uncommitted)

`npm run check` incl. new `evidence:check` and `test:release-gate`: EXIT 0, 62 files / 895 tests (1 skipped). New pure modules `runtime/src/{integrator,circuit,statics,kinematics,path-morph}.ts` and `protocol/src/types.ts` are **tested libraries only: not exported from `runtime/src/index.ts`, not used by authoring, validator or player.** Integrator header states runtime integration is a later step (`physics1`, ADR). Spot checks by the Sonnet session: `solveBeam` exact vs hand calc (point load: 7/3 N, peak moment 21000; UDL: 10/10, 25000). Projectile NOT verified by me (my check was mis-scaled); observed that integer `gMilliPerMs2` cannot represent 9.81 m/s² at mm scale (g=10 is ~1.9% high). `capability-evidence.json`: 18 of 23 capabilities covered; uncovered: audio-tts, model3d, interaction2, vector2, assemblies.

## v0.1 reference lessons (authoring-time route)

Route chosen: generators in `lessons/reference/` call the tested solvers when the lesson is built, verify the embedded expressions against them at several states, and emit plain `schemaVersion: 1`. No new wire format.

| Subject | Lesson | Status |
|---|---|---|
| Civil engineering | `civil-beam-reactions` (`build-civil-beam.mjs`) | DONE for v0.1, PROVISIONAL: 3,347 B raw / ~1.9 KB gzip, 49 s; 2 MCQs with rationale; sim sliders for load position and size. Expressions verified vs `solveBeam` at 6 build states and 15 live browser states (RA/RB/M); phone-width (375) check: no clipping, no text overlaps. NOT RUN: real touch, expert review, shear/moment diagrams, truss, hydrostatics |
| Electrical, Physics, Mathematics, Statistics, AI, Astronomy, Chemistry, Medicine, Geography, History | – | NOT STARTED |

Regression net: `packages/player/test/reference-lessons.test.ts` compiles, size-checks and plays every source in `lessons/reference/`. `npm run check` EXIT 0: 63 files / 900 tests. `capability-evidence.json` regenerated (it is stale whenever a test file is added). Demo server now also serves `local/reference/*.ves` (loopback only, git-ignored).

### Update: 4 of 11 subjects have a v0.1 lesson (all PROVISIONAL)

| Subject | Lesson | Raw / gzip B | Evidence (real Chromium, 375 px phone width) | Known limits |
|---|---|---|---|---|
| Civil | `civil-beam-reactions` | 3,363 / 1,882 | 15 states vs `solveBeam` | no shear/moment diagram, truss, hydrostatics |
| Electrical | `electrical-parallel-dc` | 3,923 / 2,134 | 27 states vs `solveDC` (I1, I2, I, Req, V) | DC parallel only: no RC/AC, series, open/short cases; arrows tiny at low current |
| Physics | `physics-projectile` | 6,581 / 2,360 | 20 states vs analytic R, H, T; 13 trajectory dots; launch animation at 8 times, incl. backward seek | dots/ball within 0.72 px (0.10 m): board pixel rounding + ms truncation; no energy plot, no drag; vs analytic, not the integrator (its integer g cannot hold 9.8) |
| Mathematics | `math-circle-chords` | 3,943 / 1,942 | 15 states: d, L, L=2sqrt(r^2-d^2) from displayed numbers, endpoints on circle (<=0.55 px) | circle chords only; no algebra/matrices/calculus yet; student sets angle, not d, because the language has no inverse trig |

Each lesson: 2 MCQs with rationale, 1 predict-then-test simulation (policy 1), assumptions stated. Template 5 (unused by the player) is used for custom bindings. Every sweep also checked clipping and label overlaps; fixes made: tiny arrows, label/arrow collisions, label clipping, readout stacking, small phone text (fonts 30-34). Bounding-box overlap test has false positives for labels beside their own points.
Not done for any of them: real touch device, expert review, drag-on-object interaction (sliders only), keyboard/screen-reader pass, any 15-minute lesson.
`npm run check`: EXIT 0, 63 files / 912 tests. Remaining subjects: statistics, AI, geography, history (need chart toolkit), astronomy, chemistry, medicine.

### Update: chart toolkit v0 + statistics lesson (5 of 11 subjects have a v0.1 lesson, all PROVISIONAL)

Toolkit (authoring time, compiles to existing lines/rects/circles/text; no wire change): `lessons/reference/stats.mjs` (reference statistics with stated conventions: Tukey-hinge quartiles, sample SD n-1 vs population SD n), `charts.mjs` (number line, histogram bars with bindings, box-plot geometry, integer-bin indicator). NOT yet built: scatter, bar chart with categories, heatmap, line chart helper (the existing GRAPH object covers expression/sampled lines), regression, seeded samplers.

| Subject | Lesson | Raw / gzip B | Evidence (real Chromium, 375 px width) | Limits |
|---|---|---|---|---|
| Statistics | `stats-distribution` | 9,255 / 3,350 | 40 positions of the movable value vs `stats.mjs`: mean, median, Q1, Q3, both SDs, ring, mean/median lines, 8 bar heights, box plot, whiskers; max drawing error 0.44 px; no sim error, no clipping, no text overlaps | one data set of 9; no seeded sampling, confidence intervals or regression yet (lessons 2-3); dragging the ring on the board not implemented (slider) |

Findings: (1) the engine rejects any bound size (rect height/width) that reaches 0 and the whole simulation then fails with "Bound size must remain positive and within range" -- generator verification does not catch it, so `reference-lessons.test.ts` now drives every simulation variable to min, max and initial and asserts no `.vp-simulation-error` (mutation-checked against a deliberately bad lesson). Empty histogram bins keep a 1 px bar plus a count label. (2) Floating labels for two close markers cannot avoid crossing each other; legend text in the readouts replaced them. (3) Integer-valued sliders make step-function indicators exact; fractional steps would not be.
`npm run check`: EXIT 0, 63 files / 921 tests. Remaining lessons: AI, astronomy, chemistry, medicine, geography, history.

### Update: AI lesson (6 of 11 subjects have a v0.1 lesson, all PROVISIONAL)

| Subject | Lesson | Raw / gzip B | Evidence (real Chromium, 375 px width) | Limits |
|---|---|---|---|---|
| AI | `ai-forward-pass` | 4,855 / 2,432 | 45 input/weight states vs an independent forward pass (z1, h1, z2, h2, out, x1, x2, all 5 node radii); worked-example values appear in order over time; backward seek restores them; no sim error, clipping or text overlaps. Generator verified 1,089 states and that every bound radius stays positive | 2-2-1 network, one editable weight, ReLU + linear output; weights are authored, not trained; no gradient descent, confusion matrix, attention/softmax, heatmap (lessons 2-3 need those); sliders not drag; edge thickness and fill cannot be bound, so weight is shown by numbers only; phone text about 9-10 px |

Teaching content: shows a ReLU node switching off (the failure case), states inference is not training, and that the output is a number, not a probability. Layout fixes found by the sweep: z/h label spacing (box height ~40 units at font 28). Viewport-emulation artifact: right after switching to the phone preset, screenshots can show the page cropped on the right; reloading fixes it (not a lesson defect).
`npm run check`: EXIT 0, 63 files / 926 tests. Remaining lessons: astronomy, chemistry, medicine, geography, history (maps/timeline data pipeline not built).

### Update: astronomy lesson (7 of 11 subjects have a v0.1 lesson, all PROVISIONAL)

| Subject | Lesson | Raw / gzip B | Evidence (real Chromium, 375 px width) | Limits |
|---|---|---|---|---|
| Astronomy | `astronomy-kepler-orbits` | 3,739 / 2,011 | 36 (distance, time) states vs independent formulas: a, T, T^2, a^3, speed ratio, time readouts, Earth and planet positions (max 0.49 px = board-pixel rounding), orbit radius; closing legend/assumption lines checked for clipping/overlap; generator also verified 48 states incl. angles beyond 360 deg and a 5-row planetary-period table (law within 1%) | circular orbits only (not elliptical, no eccentricity, no Kepler 2nd law); no seasons/eclipses/HR diagram (lessons 2-3); planetary table values are from the standard textbook table and MUST be re-checked against a primary source (e.g. NASA fact sheet) by a reviewer; no true-vs-schematic scale toggle (distances to scale, bodies not, stated); phone readout text about 8-10 px; slider not drag |

Shared helper change: `lib.mjs lesson()` now stable-sorts each scene's events by tick (the same ordering error occurred twice). Evidence-file reminder: regenerate `knowledge/capability-evidence.json` (`node tools/quality/capability-evidence.mjs`) whenever a test file is added.
`npm run check`: EXIT 0, 63 files / 931 tests. Remaining lessons: chemistry, medicine, geography, history.
