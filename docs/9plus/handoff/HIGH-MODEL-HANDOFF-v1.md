# Handoff: tasks for a stronger model (Opus-class)

Give this file to the other agent. Each task is independent unless noted. Run it in its **own git worktree**, run `npm run check` before and after, and report the real output. Then come back to the Sonnet session, which continues with everything not listed here.

## Ground rules (from `AGENTS.md`, non-negotiable)

- Preserve wire compatibility: never change or reuse an opcode, style flag, palette, section layout or golden. New features are **additive** and gated by a **new capability name** appended to `CAPABILITIES` (`packages/protocol/src/capabilities.ts`), derived from use in `validate/capabilities.ts`, so an older player refuses with `UNSUPPORTED_CAPABILITY`.
- No `eval`, no `Function`, no arbitrary expressions, no `Math.random`/`Date.now`. Everything is a pure function of the lesson, the seed and the **one scene clock**. Seek, pause, replay and different frame rates must give the same state.
- Validation lives in `packages/protocol/src/validate/`; the authoring layer only resolves names to ids. Never duplicate a rule.
- Tests must go **through the mounted player** (see `packages/player/test/r01-evaluation-order.test.ts`, `r02-clip-shape.test.ts`, `r03-pivot.test.ts` for the pattern: compile source with `@vession/authoring`, `mountPlayer`, `player.seek(seconds)`, read the DOM). jsdom cannot paint or hit-test: add a real-browser check for anything visual or pointer-based (`npm run demo`, then import the built `packages/*/dist` in the page).
- Never claim a pass you did not run. Report anything unrun as NOT RUN. Do not commit, push or deploy.
- Wire changes need an ADR (`docs/decisions/00NN-*.md`). The owner wants ADRs and reports batched at the end, so **write the ADR text but keep it short**, and update `knowledge/interaction-capabilities.json` and `docs/external-authoring/authoring-reference.md` in the same change (the registry must equal the code; `npm run registry:check` guards `capabilities.json`).

## Already done (do not redo; build on it)

- R01: player evaluation order fixed; group opacity, highlight, focus; `knowledge/capabilities.json` derived by `tools/quality/sync-capabilities.mjs`.
- R02: `extended.clipShape` (key 13, capability `vector3`); catalog manifest/checker (`tools/quality/catalog-manifest.mjs`).
- R03 (partial): **author-set pivot** `extended.pivotX/pivotY` (keys 14/15, capability `rig1`), one shared helper `pivotOverride` used by drawing (`render/elements.ts`) and the plan (`pivotOf` in `render/plan.ts`).
- Existing building blocks: scene-time expressions in simulation bindings (ADR 0036), `ANIMATE_REPEAT`, `PATH_FOLLOW`, seeded `EMIT` particles, assemblies with a parent hierarchy and static angles, anchors (`layout/anchors.ts`), `crankSliderBindings`/`gearPath` helpers in `lessons/catalog/motion.mjs`.

## H1. Bounded deterministic integrator template  (R03, R06)

**Need:** gravity, linear drag, spring, constant acceleration, and a small bounded collision (floor/wall bounce) for projectile, pendulum-as-numeric, spring-mass and braking lessons.
**Design constraints:** a *simulation template* or binding operator, not a general physics solver. Fixed step (e.g. 1/100 s of scene time), a hard iteration cap, state checkpoints so seeking to tick *t* costs a bounded number of steps and is **identical to playing to *t***. Never integrate by frame count. Closed-form models stay closed-form (preferred where they exist).
**Where:** `packages/runtime/src/simulation.ts`, `expr.ts` (14 ops, depth 16, 128 nodes today), `packages/protocol` template ids and validation, derived pass in `render/plan.ts` (`sampleSimulations`).
**Acceptance:** sampled positions within a stated tolerance of the analytic ideal (projectile range `v²sin2θ/g`, energy conserved with drag off, constant-deceleration stopping distance `v²/2a`); identical state after seek-backward, pause, restart and at 30/60/144 Hz stepping; bounded cost with maximum parameters; invalid parameters rejected with a diagnostic; document assumptions and units.

## H2. Joint chains, linkages, gear ratios, bounded IK  (R03)

**Need:** hinge (revolute) and slider (prismatic) joints, rigid links of fixed length, gear ratios, crank-slider with the **connecting-rod length invariant**, and optionally 2-link IK for a robot arm, with singular and unreachable configurations rejected gracefully.
**Builds on:** `pivotOverride` (done), group rotation, anchors, assemblies. Child rendering and picking **must use identical world transforms** (the plan already routes both through the same DOM; keep it so).
**Decide first:** compile-time lowering to existing ops where possible (preferred, cheapest on the wire) versus a new binding operator. Justify in the ADR.
**Acceptance:** gear train phase and ratio exact over a full revolution; rod length invariant within 1e-6 over a full crank cycle; dragging a handle changes the model safely and a backward seek restores authored values; unreachable IK target gives a clear error, not NaN.

## H3. Typed variables and a bounded expression DAG with units  (R03)

Typed numeric variables with units, ranges and defaults; dependency graph validation (cycle detection), deterministic evaluation order, finite arithmetic, bounded size. Extend, do not replace, the existing 14-op integer-milli expression language. Acceptance: cycle and unit-mismatch diagnostics; chart/gauge bindings sample a bounded number of points.

## H4. Educational circuit solver  (R06)

Bounded modified-nodal-analysis for passive linear DC networks (resistors, ideal sources, switch) plus first-order RC step response and a sinusoidal AC phasor model. Validate topology (ports connected, ground present), detect open, short and singular networks with explanatory diagnostics. **Not SPICE-grade; no hazardous wiring advice.** Must run at authoring/validation time or as a bounded analytic model at playback; no arbitrary code.
**Acceptance:** Kirchhoff current and voltage residuals under a declared tolerance on at least 3 known networks (series, parallel, bridge with a hand-solved answer); RC time constant `RC` and 63.2 % at one time constant; conventional-current direction.

## H5. Bounded statics solver  (R09)

Determinate simply-supported beam (reactions, shear and moment diagrams for point and distributed loads) and a small determinate truss by method of joints (member forces with tension/compression sign). Reject unstable, indeterminate or singular systems with explanatory feedback. Equilibrium residuals under a declared tolerance; independent hand-computed reference cases (symmetric beam, end-load case, a 3-member and a 5-member truss). Educational assumptions stated (ideal pins, linear elasticity, static load); no design-approval claims; exaggerated deflection must be labelled.

## H6. Compatible path morph and multi-segment flow  (R03, R07)

Topology alignment, bounds, interpolation and failure behaviour for pumping/elastic motion (heart, lungs, diaphragm); flow along connected paths with direction, phase, speed and spacing; continuity where the model requires it. Today MORPH needs identical topology and flow is imitated with `PATH_FOLLOW` dots.

## H7. Review of the two wire changes already made, then the release gates  (R11)

1. Independently review `clipShape` (ADR text in `docs/decisions/0044-clip-shape-extended-style.md`) and `pivotX/pivotY`: capability gating, validator completeness (for example deleting a clip target later), seek/snapshot interaction, and anything that could break an old lesson's bytes.
2. Build the R11 scoring and gate harness: evidence-linked rubric rows, hard gates, a `capability-evidence.json` generator, and a benchmark runner (cold/warm bytes, frame intervals, seek latency, memory growth). **Scores must never be filled by a model**; the harness only records evidence and reviewer identities and computes the weighted result and gate status. Unknown means `NOT VERIFIED`.

## Not model-solvable (need people or devices)

Qualified subject reviewers (medicine, chemistry, civil, others), a real touch phone, a real model run for held-out authoring, and a licence decision for the 14 catalog entries (all currently have no licence or provenance field).

## Return protocol

When finished, tell the Sonnet session: the branch/worktree, the capability names added, files changed, the `npm run check` output, what was run in a real browser, and everything NOT RUN. The Sonnet session will then merge the findings into the registry, run the full check, and continue with the subject lessons.
