# 9+ upgrade — resumable progress record

## H-A spring and pendulum slice (2026-12-02, main)

Templates 8/9 now play bounded harmonic spring and small-angle pendulum through
the existing scene clock, simulation overlay and renderer. Independent gates
`spring1` / `pendulum1`; wire 1.0 and schemaVersion 1 unchanged (ADR 0046).
Focused verification: **190 tests passed in 10 files**, typecheck/build, lint,
boundary audit (9 packages), schema and capability record checks PASS. Compiler
hash and existing goldens unchanged; none regenerated. Browser attempt failed
to connect to Edge; fallback browser timed out on loopback. Visual verification,
touch, screen readers, physical devices and human review **NOT RUN**. Full
`npm run check` explicitly deferred by owner. Unreviewed native draft under
`local/lessons/spring-pendulum-playback.json`. No dynamic rod/deforming spring,
damping or coupling; pendulum limited to ±15 degrees. H-A remains **PARTIAL**;
braking, bounce and other solver integrations remain separate tasks. No commit,
push, deployment or approval. Details and changed files:
`docs/9plus/HA-spring-pendulum-playback.md`.

## H-A first slice: projectile playback (2026-12-02, main)

Implementation and automated acceptance complete within ADR 0045's restricted
domain. This supersedes the earlier projectile blocker below, not the remaining
H-A work. H-C through H-J remain separate. No commit, push, deployment or approval.

- Template 6, derived `projectile1`; wire 1.0/schemaVersion 1 retained. Existing
  lowerer and five-slot simulation records reused unchanged. Gravity plus optional
  linear drag, one root circle, fixed parameters, at most 10 s. Integer m/s
  velocities and integer 1/s drag (0..10) only; fractional coefficients excluded.
- Independent analytic sampler review: SI references, all allowed drag integers,
  velocity/gravity corners, fractional times, tiny z and both sides of z=.001.
  Tolerances: position 1e-5 mm, velocity 1e-8 m/s. Whole-domain envelope and
  small-z truncation analysis in ADR 0045; output rounding <=.5 board unit per
  component plus numerical error. Changed decay to exp(-z), avoiding subtraction
  from one in the velocity tail. No numeric stepping or trajectory cache.
- Mounted compiled lessons cover pause, fractional time, backward/forward seek,
  restart, freeze/reset, duration hold, DELETE, and 30/60/144 Hz histories.
  Cold and cached snapshot sampling each uses one expm1 call with drag;
  tested snapshot cache <16384 bytes. This is bounded-work evidence, not latency.
- Old-runtime support list rejects the manifest with UNSUPPORTED_CAPABILITY
  before downloading lesson bytes. Existing pinned circle compiler hash and
  both codec golden builders/round trips pass without fixture regeneration.
- Unreviewed native draft: `local/lessons/projectile-playback.json` (git-ignored).
  Compile: `npm run vession -- compile local/lessons/projectile-playback.json --out local/reference/projectile-playback.ves`:
  EXIT 0, no diagnostics, 1175 bytes, SHA-256
  `460c47e7d62c24963a3b7f726b06839c740cab90babefb851f8c392fd5959483`.

Changed files for this slice: `packages/protocol/src/{capabilities,index,objects,projectile}.ts`,
`packages/protocol/src/validate/{capabilities,scene,sections}.ts`,
`packages/authoring/src/schema.ts`, `packages/authoring/schema/lesson.schema.json`,
`packages/runtime/src/{integrator,reducer,simulation,state}.ts`,
`packages/runtime/test/ha-projectile-numerics.test.ts`, `packages/player/src/player.ts`,
`packages/player/test/ha-projectile.test.ts`, `knowledge/{capabilities,capability-evidence,interaction-capabilities}.json`,
`docs/decisions/0045-projectile-playback.md`, authoring reference and this entry.

Final focused command (EXIT 0; **10 files, 178 tests passed**):
`npx vitest run packages/player/test/ha-projectile.test.ts packages/runtime/test/ha-projectile-numerics.test.ts packages/runtime/test/integrator.test.ts packages/runtime/test/sim-end.test.ts packages/runtime/test/b01-scene-time.test.ts packages/player/test/r01-evaluation-order.test.ts packages/authoring/test/compile.test.ts packages/authoring/test/schema.test.ts packages/authoring/test/capabilities-registry.test.ts packages/codec/test/golden.test.ts`.
One earlier run failed because the new rectangle rejection test omitted its fifth
geometry field; corrected the fixture, then reran the entire focused command.
`npm run build`, `npm run typecheck`, `npm run lint`, `npm run audit`: EXIT 0;
audit PASSED, 9 packages. Schema regenerated only after changing schema.ts via
`SCHEMA_WRITE=1 npx vitest run packages/authoring/test/schema.test.ts`: 12 passed.
`node tools/quality/sync-capabilities.mjs --check`,
`node tools/quality/capability-evidence.mjs --check`, `git diff --check`: EXIT 0.
Initial/final `git ls-files --stage` listings identical; all existing staged work preserved.

Browser attempt: `node local/ha-browser.mjs`, EXIT 1, "could not connect to the browser"
at the CDP WebSocket connection. Installed Edge 158.0.4370.45; intended viewport
1280x900, not reached or measured. **Visual check NOT RUN**, no screenshot evidence.
Also **NOT RUN**: full `npm run check` (owner deferred), touch, physical devices,
screen readers, cross-engine repeatability, educator/teaching review and release checks.
No collision, landing, adjustable parameters, additional solvers or production-readiness claim.

## Remaining H-B standalone reviews completed (2026-12-02, main)

Current report: [`HB-standalone-review.md`](HB-standalone-review.md), including
equations, units, independent references, tolerances, input/work bounds and limits.
The historical H1-H6 reports and checkpoints below are superseded for current
behavior by this report and `HB-integrator-review.md`; historical command results
remain unchanged.

Completed in bounded sequence: circuit (scale-aware linear solve, exact closed
switch, RC/AC checks), statics (exact beam peaks, immutable samplers, support and
load validation), kinematics (unrounded IK, full-range constraints, numeric checks),
path morph/flow (strict topology, connected/closed flow, finite/work bounds), typed
expressions/DAG (strict recursive checks, corrected degree/tick/frequency metadata,
dimensional arithmetic, bounded dependency-first traversal with missing-key errors).

Final focused run: **7 files,221 tests passed**, including 65 existing integrator
tests; typecheck,lint and boundary audit all EXIT 0 (9 packages). Before changes,
the five requested standalone suites passed 125 tests. All per-library focused
runs and targeted checks passed. `git diff --check` EXIT 0; index listing exactly
matches the pre-review snapshot. Full `npm run check`: **NOT RUN**, deferred by
owner until overall final verification. No staging, commit,push,deploy or release.

H-B standalone review is **complete/PASS within documented model limits**.
The overall 9+ upgrade is still **PARTIAL**. H-A has NOT started and stays blocked
until an explicit prerequisite design settles integrator drag accuracy/step budget,
physical-to-board mapping and parameter precision, including degree/tenths and
tick/ms conversion. That design is the exact next task, followed by the separate
wire/validator ADR and integration evidence. Existing playback arithmetic and lesson
bytes were not changed. Browser/device and full-system verification remain NOT RUN.

## Independent integrator follow-up (2026-12-02, main)

Integrator portion of H-B: standalone review passed with the approximation limits in
[`HB-integrator-review.md`](HB-integrator-review.md). Gravity now has an explicit fine
integer scale (`gMicroMilliPerMs2: 9810` = 9.81 m/s²), signed braking has the matching
acceleration field, outputs retain floating precision, and off-tick sampling computes
the actual requested instant. Bounce events use ballistic roots and geometric impact
trains, including multiple elastic impacts in one step and true inelastic accumulation.
Inputs, duration, arithmetic, initial contact and mutable caller data are bounded.

Current integrator suite: 65 tests passed. Targeted typecheck, lint and boundary audit
results and bounded-work measurements are recorded in the report. Full `npm run check`
is NOT RUN for this follow-up by owner instruction. The earlier 27-test review and
17-failure loopback baseline below remain historical evidence, unchanged.

H-B overall remains PARTIAL: circuits, statics, kinematics, path morph and typed
expressions require independent review. H-A is still blocked on those reviews and its
separate unit/board mapping, precision and accuracy policy, validation and wire ADR.
The drag λh≤1 guard is stable but allows large errors near the limit; H-A must not
advertise that limit as accurate. No playback, protocol, capability, golden or lesson
changes were made. No commit, staging, push or deployment was performed.

## Integrator review checkpoint (2026-12-02, main)

Historical partial checkpoint, superseded by the follow-up above:

H-B remains PARTIAL. Reviewed and amended the standalone numeric integrator: reject durations exceeding 150,000 fixed steps instead of silently allowing excessive work on a late seek; reject unstable drag coefficients and invalid floor initial conditions; settle the ball on an inelastic floor; reject negative pendulum gravity and return both bob velocity components. No protocol, authored lessons, or player integration changed. Targeted integrator tests: 27 passed; typecheck, lint and boundary audit passed. Full `npm run check` after this change: NOT RUN, deferred by owner; baseline was 929 passed, 17 failed, 1 skipped because loopback connections returned EACCES.

For the resumed agent: H-B is not complete. Independently verify the projectile, energy, spring and pendulum units and tolerances, drag/bounce accuracy, all other solvers and the typed DAG. Gravity at millimetre scale cannot represent 9.81 m/s² accurately in the current integer acceleration unit. Numeric integration quantizes samples to 10 ms and first access to a distant checkpoint can require all earlier steps; do not claim every seek takes only 100 steps. H-A player integration remains blocked on solver review, validation, capability/ADR design, mounted-player tests and browser evidence.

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

### Resume check (2026-12-02)

The current working tree includes the untracked astronomy generator and lesson source. Verification in this environment:

| Command | Result |
|---|---|
| `npm run check` | **EXIT 1** during `npm test`: 17 failures in `f-loader.test.ts` and `f-rollback.test.ts`; all fail at local HTTP fetch with `NETWORK_FAILED` / “Could not reach the lesson server”. 914 passed, 1 skipped. Later check stages did not run. |
| `npx vitest run packages/player/test/reference-lessons.test.ts` | EXIT 0: 36/36 passed (includes every reference lesson currently in the tree). |
| `npm run audit` | EXIT 0: 9 packages checked. |
| `npm run lint` | EXIT 0. |
| `npm run catalog:check` | EXIT 0: 14 entries, 0 errors, 23 warnings (primarily missing licence/provenance). |
| `npm run registry:check` / `npm run evidence:check` | EXIT 0: both generated records match. |
| `npm run smoke` | EXIT 0. |

### Update: chemistry lesson (8 of 11 subjects have a v0.1 lesson, all PROVISIONAL)

| Subject | Lesson | Automated evidence | Limits |
|---|---|---|---|
| Chemistry | `chemistry-balancing` | The H2 + O2 → H2O count example compiles and plays in the mounted-player suite; slider min/max/initial and backward-seek checks pass. Balanced form is 2 H2 + O2 → 2 H2O (4 H and 2 O atoms on each side). Source: OpenStax Chemistry 2e §4.1. | Short single-example lesson; no real-browser layout review, chemistry educator review, molecule-level animation, or other chemistry topic. Provisional only. |

`npm run build` EXIT 0; `node lessons/reference/build-chemistry-balancing.mjs` EXIT 0; `npx vitest run packages/player/test/reference-lessons.test.ts` EXIT 0, 41/41 tests. Real-browser preview was attempted at `http://127.0.0.1:4173/?lesson=chemistry-balancing` but the browser timed out connecting; browser review is NOT RUN. The remaining v0.1 subjects were medicine, geography and history. Expert review, touch-device review, model-held-out authoring and catalog licensing remain human gates; do not mark the upgrade complete or score it 9+.

Post-change `npm run check`: **EXIT 1** at `npm test`; 17 loader/rollback failures with `NETWORK_FAILED` / “Could not reach the lesson server”, 919 passed and 1 skipped. Typecheck and lint ran first; remaining check stages after tests did not run.

### Update: geography and medicine lessons (10 of 11 subjects have a v0.1 lesson, all PROVISIONAL)

| Subject | Lesson | Automated evidence | Main limits |
|---|---|---|---|
| Geography | `geography-water-cycle` | USGS-sourced process labels; lesson suite tests compile, simulate stage min/max/initial, and seek backward. | One simplified water route; no map/geodata; real-browser review NOT RUN. |
| Medicine | `medicine-blood-flow` | NIH-sourced qualitative sequence body → right heart → lungs → left heart → body; lesson suite tests compile, simulate stage min/max/initial, and seek backward. | Simplified grouped chambers; no valves, clinical measurements, diagnosis or treatment advice; medical expert and real-browser review NOT RUN. |

`npm run build` EXIT 0; both generators EXIT 0; `npx vitest run packages/player/test/reference-lessons.test.ts` EXIT 0, 51/51 tests. History remains for the subject starter set; the H-F handoff should settle a sourced timeline/evidence model before writing it. Post-change `npm run check` was run: EXIT 1 with 17 loader/rollback failures (`NETWORK_FAILED` / "Could not reach the lesson server"), 929 passed and 1 skipped. Typecheck and lint passed first; remaining stages were checked separately.

### Delegation checkpoint (2026-12-02)

Current starter set: 10 of 11 subjects, all PROVISIONAL. Remaining starter lesson: History, pending H-F's source/timeline/evidence design. New lesson files: chemistry balancing, geography water cycle and qualitative medicine blood flow. Their player regression checks pass; their real-browser checks are NOT RUN. Chemistry and medicine also need qualified review.

High-model task assignments H-A through H-J and a safe parallel-work plan are in `docs/9plus/handoff/02-HIGH-MODEL-TASKS.md` and `03-PARALLEL-EXECUTION.md`. Use a separate Git worktree per concurrent agent. H-A waits for H-B; H-D/H-E and H-G/H-I need sequential integration because their code areas overlap. No commits or pushes were made. The large staged/unstaged changes present at session start remain in the working tree.


### H-A braking/bounce slice — 2026-12-02

Implemented templates 7/10 via existing simulation, derived overlay, renderer and
clock. Independent gates braking1/bounce1; wire 1.0, schemaVersion 1. Signed
braking stops without reversing; vertical bounce supports impact/rest contact,
zero gravity and bounded constant-cost geometric impact trains. ADR 0047 records
fixed units/ranges, envelopes, rounding and limits. Native draft is unreviewed.
217 focused tests/11 files passed; build/typecheck, lint and 9-package boundary
audit passed. Three compiler fixture hashes plus all five golden-file hashes
unchanged. Full check owner-deferred. Browser review NOT RUN: local URL connection
timed out; no browser version/viewport measured. Device, performance and human
reviews NOT RUN. See HA-braking-bounce-playback.md for commands and file list.
H-A remains PARTIAL. Remaining solver integrations and H-C through H-J are separate;
this slice makes no completion claim for them. No commit/push/deploy/approval.
