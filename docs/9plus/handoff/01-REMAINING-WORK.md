# Vession 9+ upgrade: what is done, what is left (handoff, 2026-12-02)

Repo: `C:\tmp\vession-labs`, branch `main`, HEAD `c711579`. **Nothing is committed.** About 77 files are changed or new (list: `git-status-snapshot.txt`). The original task package (`00-START-HERE.md` … `11-QUALITY-RELEASE.md`, in the owner's Downloads folder `Vession_9Plus_Subject_Upgrade`) is the specification. Read `AGENTS.md` first; its rules override everything here.

**Honesty rule that applies to all of it:** no subject is scored or called "9+" or "verified". Every lesson below is PROVISIONAL. A verified 9+ needs outside reviewers, a real touch device and a real model run (R11 hard gates), which no agent here could supply.

Most recent `npm run check`: **EXIT 1** at `npm test`, with 17 loader/rollback failures (`NETWORK_FAILED` / “Could not reach the lesson server”), 929 passed and 1 skipped. Typecheck and lint passed first. The reference-lesson suite passed 51/51. Independent audit, CLI smoke, catalog, registry and release-gate checks passed; evidence was regenerated and its check passed.

---

## 1. Done so far

| Stage | State | Evidence |
|---|---|---|
| R01 stabilize | PARTIAL | Player dropped time-driven geometry, ignored group opacity, mishandled group highlight/focus: all reproduced and fixed. `knowledge/capabilities.json` is now derived from code (`node tools/quality/sync-capabilities.mjs`). See `R01-stabilization.md`. |
| R02 visual objects | PARTIAL (small slice) | `extended.clipShape` (key 13, capability `vector3`, ADR 0044). Catalog manifest and checker (`tools/quality/catalog-manifest.mjs`, `lessons/catalog/manifest.json`). SVG converter tests (27) now run in `npm run check`. See `R02-visual-objects.md`. |
| R03 motion/simulation | PARTIAL | `extended.pivotX/pivotY` (keys 14/15, capability `rig1`), browser-checked. Other agent added **tested but unwired** solver libraries (below). |
| R04 interaction/layout | NOT STARTED | Only phone-width (375 px) checks of the reference lessons were done. |
| R05-R09 subject lessons | 10 of 11 subjects have ONE v0.1 lesson | table below; all drafts are PROVISIONAL |
| R10 caretaker/authoring | NOT STARTED | `lessons/reference/*.mjs` generators are authoring helpers, not Caretaker recipes. No held-out model run. |
| R11 release | NOT STARTED | Other agent built tooling only: `tools/quality/release-gate.mjs`, `benchmark-runner.mjs`, `capability-evidence.mjs`; no scoring, no device benchmarks, no release package. |

### Reference lessons (authoring-time route, source in `lessons/reference/`)

Each lesson: generator `lessons/reference/build-*.mjs` computes numbers, verifies embedded expressions against an independent calculation, writes `schemaVersion: 1` JSON. Compiled copies are in git-ignored `local/reference/`. All were also driven in real Chromium at 375 px width.

| Subject | Lesson | gzip B | What it covers | Main limit |
|---|---|---|---|---|
| Civil | `civil-beam-reactions` | 1,882 | beam, movable point load, reactions, max moment (vs `solveBeam`) | no shear/moment diagram, truss, hydrostatics |
| Electrical | `electrical-parallel-dc` | 2,134 | parallel resistors, branch currents, Req (vs `solveDC`) | DC parallel only |
| Physics | `physics-projectile` | 2,360 | launch animation (one linear piece per 0.1 s tick) + 13-dot trajectory explorer | no drag, energy plot; verified vs analytic formulas, not the integrator |
| Mathematics | `math-circle-chords` | 1,942 | radius + central angle, d and L, L=2√(r²−d²) | circles only; no algebra/matrices/calculus |
| Statistics | `stats-distribution` | 3,350 | dot plot, histogram, box plot linked; mean/median/Q1/Q3/s/σ | one data set; no sampling/CI/regression |
| AI | `ai-forward-pass` | 2,432 | 2-2-1 ReLU network forward pass, one editable weight | no training, loss, softmax, attention |
| Astronomy | `astronomy-kepler-orbits` | 2,011 | T²=a³, circular orbits, time scrub | circular only; table values need a primary-source check |

The newer provisional lessons are `chemistry-balancing`, `geography-water-cycle` and `medicine-blood-flow`; their generator/source files are in `lessons/reference/`. They use current schema features and cite OpenStax, USGS and NIH material. The blood-flow lesson is a qualitative schematic only. Payload sizes have not been recorded; all three still need real-browser review, and chemistry/medicine need expert review.

Regression net: `packages/player/test/reference-lessons.test.ts` compiles, size-checks and plays every file in `lessons/reference/`, and drives every simulation variable to min/max/initial asserting no simulation error. Current result: 51/51 tests passed.

### New engine/tooling added (all uncommitted)
Protocol/runtime/authoring: `clipShape`, `pivotX/pivotY`, group opacity, group highlight, FOCUS relation, `geometryOf(object, sampled)`. Other agent: `runtime/src/{integrator,circuit,statics,kinematics,path-morph}.ts`, `protocol/src/types.ts` (typed variables, bounded DAG). Tools: `tools/quality/{sync-capabilities,catalog-manifest,capability-evidence,release-gate,benchmark-runner}.mjs`. New npm scripts in `check`: `test:catalog`, `catalog:check`, `registry:check`, `evidence:check`, `test:release-gate`.

---

## 2. What is left

### 2a. Lessons (v0.1, one per subject): 1 subject remains
- **History** (timeline, routes, source analysis): wait for H-F's sourced timeline/evidence policy before adding timeline or map data. No dates or historical claims are invented.
- Chemistry, medicine and geography now have provisional starter lessons. Each needs real-browser review; chemistry and medicine also need qualified subject review. The medicine lesson is qualitative and includes no clinical values or advice.

### 2b. Depth the specification asks for (not v0.1)
- 3 distinct reference lessons per subject plus 1 held-out brief per subject (spec R05-R09, R11): currently 10 starter lessons total against 33 subject lessons plus 11 held-out briefs required.
- At least one full **15-minute** lesson per subject (R11 gate). Current lessons are 41–65 seconds. No 15-minute lesson of this kind exists.
- Object-first interaction: all lessons use sliders. Dragging the real object (load, ring, planet, weight) is not implemented for these lessons (`DRAG_PARAM` is untested).
- Missing chart pieces: scatter, categorical bar, line chart helper, heatmap, regression, seeded samplers.

### 2c. Stage work not started or partial
- R01: pointer drag after zoom/resize in a real browser; `DRAG_PARAM` tests; status scheme for `knowledge/interaction-capabilities.json` (it still files IMPLEMENTED items under `notAvailable`; `AGENTS.md` says resize/2D rotate are deferred while the registry says implemented). Audit items 6–10 not re-examined.
- R02: compound paths/arcs, runtime symbols, named layers, line joins, level-of-detail variants, camera follow, crop windows, scene transitions, hash-cached assets, licences for the 14 catalog entries (all have **no licence or provenance field**; owner decision), reviewed assets.
- R04: viewport matrix (360×800, 800×360, 768×1024, 1440×900), keyboard route, reduced motion, accessible names, touch targets, real touch device.
- R10: capability contracts, subject recipes, Caretaker feedback loop demo, held-out authoring runs with a real model (not available so far).
- R11: scoring, benchmarks on a real desktop + mid-range phone, 3× repeats, cold/warm byte accounting, `FINAL-REPORT.md`, `capability-evidence.json` rows, release candidate, Angular integration test.
- **ADRs/reports batched for the end** (owner's choice): ADR for pivot (`rig1`) is not written; ADR 0044 (clipShape) exists. Stage reports R03–R11 and `FINAL-REPORT.md` not written. Wire changes still require an ADR per `AGENTS.md`.

### 2d. Cannot be done by an agent
Qualified reviewers (medicine, chemistry, civil, others), a real touch phone, screen-reader pass, a real model run for held-out authoring (R10), licences for catalog art, any production deploy.

---

## 3. Facts learned that will save the next agent time

1. **Bound sizes must stay positive.** A simulation binding that drives a size (rect height/width, circle radius) to 0 or below fails the WHOLE simulation at runtime ("Bound size must remain positive and within range"); the validator and `evalReal` do not catch it. Clamp with `max(1, …)`. The reference-lessons test now catches it.
2. **Custom bindings use `templateId: 5`** (unused by the player). Templates 1 and 4 draw their own diagram when they have 2+ variables; template 2 draws a slope/intercept preview.
3. **Expression language** (milli arithmetic): ops const, var, add, sub, mul, div, sqrt, sin, cos (degrees), min, max, abs, scene time, remainder. **No exp, ln, pow, inverse trig.** Depth ≤ 16, nodes ≤ 128 per binding. Integer-valued sliders make step indicators exact.
4. Geometry values in lesson source must be **integers**; bound values are rounded to the board's integer pixels (≤ 0.5–0.7 px error seen).
5. A rect cannot be ADDed with zero height. Events must be ordered by tick (`lib.mjs lesson()` now sorts).
6. `policy: 1` (pause for Continue) freezes the scene clock, so scene-time bindings freeze; interactive lessons use variable-driven (not time-driven) motion.
7. Diagram text is part of a scaled board: use font sizes 26–34 logical or it is about 7 px on a phone. Even so, it is 8–12 px at 375 px width.
8. Regenerate generated files after changes: `SCHEMA_WRITE=1 npx vitest run packages/authoring/test/schema.test.ts` (published JSON Schema), `node tools/quality/capability-evidence.mjs` (whenever a test file is added), `node tools/quality/sync-capabilities.mjs`, `node tools/quality/catalog-manifest.mjs`.
9. jsdom cannot paint or hit-test. Real-browser checks used `npm run demo` (port 4173, loopback) and imported `packages/*/dist` modules in the page; compiled lessons are served from `local/reference/*.ves` (allow-listed in `tools/quality/serve-demo.mjs`).
10. After switching the browser pane to the phone preset, screenshots can be cropped until the page is reloaded.

## 4. Suggested order for the remaining Sonnet-class work
1. Chemistry and medicine lessons (with reviewer flags), geography water-cycle/plate-tectonics cross-sections.
2. Second and third lessons for each subject from the same generators (statistics: sampling + regression; AI: gradient descent; astronomy: seasons).
3. R04 matrix and keyboard/reduced-motion pass.
4. R10 recipes/contracts and R11 report assembly once the high-model items land.

## 5. Commit titles (owner has not asked for a commit yet; rule: only commit when asked, message via `git commit -F`)
Single: `Add 9+ capability upgrade: player fixes, clip and pivot features, solvers, reference lessons`.
Or split into: (1) `Fix player time-driven geometry, group opacity, highlight and focus; derive capability registry`; (2) `Add clipShape and pivot extended styles with catalog manifest (capabilities vector3, rig1)`; (3) `Add statics, circuit, integrator, kinematics and path-morph solvers with release-gate tooling`; (4) `Add reference lessons and chart toolkit for civil, electrical, physics, maths, statistics, AI and astronomy`.
