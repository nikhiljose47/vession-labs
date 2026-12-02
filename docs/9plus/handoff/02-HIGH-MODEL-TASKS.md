# Tasks for a stronger model (Opus-class), updated 2026-12-02

Supersedes the earlier `docs/9plus/HIGH-MODEL-HANDOFF.md` list (items H1–H7 there were completed as libraries by another agent; this file lists what is still open, plus new items found since). Use a separate git worktree, run `npm run check` before and after, report real output, never commit/push/deploy without the owner, never regenerate a golden to pass a test.

## Ground rules (from `AGENTS.md`, non-negotiable)
- Wire changes are **additive** and gated by a **new capability name** appended to `CAPABILITIES` (`packages/protocol/src/capabilities.ts`), derived from use in `validate/capabilities.ts`, so older players refuse with `UNSUPPORTED_CAPABILITY`. Never change or reuse an opcode, style flag, palette, section layout or golden.
- No `eval`, `Function`, `Math.random`, `Date.now`; state is a pure function of lesson + seed + the one scene clock. Seek, pause, replay, different frame rates must agree.
- One validator (`packages/protocol/src/validate/`); authoring only resolves names. Update `knowledge/interaction-capabilities.json` and `docs/external-authoring/authoring-reference.md` in the same change; regenerate the JSON Schema and evidence file (see commands in `01-REMAINING-WORK.md` §3).
- Tests must go through the mounted player (patterns: `packages/player/test/r01-*.test.ts`, `r02-*.test.ts`, `r03-pivot.test.ts`, `reference-lessons.test.ts`) and a real-browser check for anything visual or pointer-based.
- Report anything unrun as NOT RUN. Do not claim a pass you did not run.

## Parallel execution guide

Use a separate Git worktree for every concurrent worker. Do not let two workers edit the same checkout. Each worker should return a focused patch, actual `npm run check` output, and a list of NOT RUN items; do not commit, merge, push, or publish without the owner.

| Batch | Tasks | Dependency / overlap |
|---|---|---|
| A: independent review/design | H-B solver review, H-C compatibility review, H-F data-pipeline design, H-J harness review, H-H 15-minute payload strategy | Can start in parallel in separate worktrees. H-F must deliver its source/timeline policy before history or map lessons are built. |
| B: runtime math | H-D expression operators, H-E safe positive-size binding rule | Separate worktrees are possible, but these touch related protocol/validator/runtime code; integrate sequentially and rerun checks. Agree on ADRs and capability names before coding. |
| C: player/rendering | H-G real-object drag, H-I renderer features | Keep separate worktrees and integrate sequentially; both may touch player/rendering and need real-browser evidence. Device-only claims remain NOT RUN without hardware. |
| D: solver integration | H-A | Start after H-B reports solver correctness and units; otherwise player integration may encode an incorrect model. |

**Handoff packet:** give the other agent this file, `01-REMAINING-WORK.md`, `PROGRESS.md`, `AGENTS.md`, and only the relevant H1-H7.1 reports under `docs/9plus/`. H-A through H-J here are open assignments. The H1-H7.1 reports document existing libraries and evidence.

**Human gates:** qualified subject review, real touch-device and screen-reader checks, catalog-license decisions, held-out model authoring, and owner release approval cannot be delegated to a coding model. Keep them NOT RUN until people or devices provide evidence.

---

## H-A. Wire the solver libraries into the player (v0.2)  — highest value
**State:** `packages/runtime/src/{integrator,circuit,statics,kinematics,path-morph}.ts` and `packages/protocol/src/types.ts` are tested libraries (many unit tests pass) but are **not exported from `runtime/src/index.ts` and used by nothing**. Each file's header lists candidate template ids/capability names held for an ADR (for example `physics1`).
**Do:** design and implement, per solver, the smallest wire shape (new `SimTemplate` ids or binding operators + capability), validator rules, authoring syntax, player integration, ADR, registry/doc updates. Interactive lessons then read results at runtime instead of baking numbers at build time. Preserve checkpointed, seek-exact evaluation (never integrate by frame count).
**Acceptance:** an old player refuses with `UNSUPPORTED_CAPABILITY`; seek-back/pause/restart/30-60-144 Hz agree within a stated tolerance; bounded cost at max parameters; invalid parameters give a diagnostic, not NaN; at least one reference lesson rebuilt on it and checked in a real browser.

## H-B. Independent review and correction of the other agent's solvers
For the integrator portion, use `04-HB-INTEGRATOR-NUMERICAL-REVIEW.md`, which includes the latest partial fixes and verification. The remaining solver reviews still belong to H-B.
I only spot-checked `solveBeam` (exact on a point load and a uniform load). Not reviewed: integrator, circuit (`solveDC`, RC, AC), kinematics, path-morph, `types.ts`.
**Known defect/limit:** the integrator takes integer `gMilliPerMs2`, so 9.81 m/s² is not representable at mm scale (g=10 is ~1.9 % high). A projectile check I attempted was mis-scaled, so the projectile integrator is **unverified by me**. Decide a finer unit/rational representation; verify projectile range `v²sin2θ/g`, energy with drag off, braking distance `v²/2a`, spring period, pendulum small-angle period; independently re-derive circuit KCL/KVL residuals on series/parallel/bridge; truss method of joints on 3- and 5-member hand-solved cases; crank-slider rod-length invariant over a full cycle.

## H-C. Review the wire/rendering changes I made
- `clipShape` (key 13, `vector3`, `docs/decisions/0044-…md`): deleting the clip target later is not validated (renders unclipped); the clip window ignores the shape's own translate/scale/rotate animations; `clipShape` wins over `clipInset`. Check seek/snapshot behaviour and old-lesson bytes.
- `pivotX/pivotY` (keys 14/15, `rig1`): both-or-neither rule; **ADR not written**. Anchors that follow a hinged object, dragging and touch were not tested.
- **Behaviour change for old lessons:** group opacity was previously ignored and is now honoured (isolated group alpha); FOCUS now dims the topmost unrelated node once. Decide whether this needs a versioned/gated rollout.

## H-D. Add missing expression operators (blocks several subjects)
The expression language (14 ops, milli arithmetic) has **no exp, ln/log10, pow, or inverse trig**. Needed by: AI (softmax, sigmoid, cross-entropy, gradient descent on a loss surface), statistics (normal density, sampling distributions), chemistry (pH = −log10[H⁺], titration curves, equilibrium), astronomy (angle from distance, elliptical orbits via Kepler's equation), maths (inverse functions). **Design** bounded, deterministic ops with explicit domain/overflow rules, a capability gate, validator checks and fixed-point precision strategy (milli is too coarse for exp/log). Keep depth ≤16 / nodes ≤128 or justify raising them.

## H-E. Make the "bound size must stay positive" rule safe
Today one binding that reaches size ≤ 0 kills the whole simulation at runtime and nothing at compile time warns (generator verification and `validate` pass). Options: compile-time interval analysis of binding expressions over the variable ranges (report a diagnostic), or runtime clamping with a defined behaviour, or allowing zero-size draws. Pick one, implement, add tests. Chart bars (empty bins) and resizable parts depend on it.

## H-F. Map, timeline and evidence data pipeline (geography, history)
Design only first (needs an ADR): offline vector map assets with projection metadata, region lookup, legend/scale/date/source, licensed geodata, **disputed-boundary policy**, size budget (<100 KB typical lesson), timeline with date ranges and uncertainty, linked map-time layers, evidence/causal graph. No fabricated geodata; every claim cites a dated reference. Then a minimal implementation using existing primitives where possible. Content correctness needs human reviewers.

## H-G. Object-first interaction: dragging the real object
All reference lessons use sliders. Implement and test dragging the real object bound to a variable (load on a beam, ring on a number line, planet on an orbit, a weight). `DRAG_PARAM` exists but has **no test** and no browser evidence. Must work with zoom, resize, rotation/letterboxing, keyboard equivalent, reduced motion, and touch (device needed for touch claims). jsdom cannot hit-test: use the real browser and report touch as NOT RUN unless a device is available.

## H-H. 15-minute lessons and payload strategy
R11 needs a representative full 15-minute lesson per subject under 100,000 compressed bytes, playable end to end with seeking. Current lessons are 41–65 s (2–3.4 KB gzip). Design how long lessons are composed (scene reuse, shared asset catalogue, pacing, question placement) and measure bytes/min, object/event counts, frame intervals, seek latency, memory growth over repeated replay (protocol in spec R11). Do not substitute a synthetic fixture for a rich lesson.

## H-I. Remaining R02/R04 renderer features
Compound paths and arcs in paths, reusable runtime symbols/instances, named layers, line joins, level-of-detail variants, camera follow, crop windows, scene transitions, aligned multi-line derivations (ADR 0041, typesetting engine decision), colour/opacity tween. Each is a renderer/wire design with compatibility implications.

## H-J. R11 harness review
Review `tools/quality/{release-gate,benchmark-runner,capability-evidence}.mjs` and design the scoring record: evidence-linked rubric rows, hard gates, reviewer identities, unknown = NOT VERIFIED, weighted result computed by the tool. **Scores must never be filled by a model.** Define the device benchmark procedure (reference desktop + mid-range phone, 3 runs, median/worst).

---

## Not solvable by any model (people/devices)
Qualified subject reviewers (medicine, chemistry, civil, others) and a visual/UX reviewer; a real touch phone and screen-reader pass; a real model run for held-out authoring (R10); licence/provenance decision for the 14 catalog entries; approval of anything that publishes or deploys.

## Return protocol
When done, report to the Sonnet session: worktree/branch, capability names added, files changed, `npm run check` output, what was verified in a real browser (command, browser version, viewport), everything NOT RUN, and any change that alters how an existing lesson renders. Sonnet then merges the registry/docs, reruns the full check, rebuilds the reference lessons on the new features, and writes the batched ADRs and final report.
