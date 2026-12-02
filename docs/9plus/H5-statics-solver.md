# H5 — Bounded statics solver

Implements the H5 primitives in [`HIGH-MODEL-HANDOFF.md`](HIGH-MODEL-HANDOFF.md).
Same wire-neutral pattern as the other handoff slices.

## What landed

[`packages/runtime/src/statics.ts`](../../packages/runtime/src/statics.ts) —
pure, DOM-free, deterministic:

**Simply-supported beam**
- `solveBeam({lengthMm, pointLoads, distributedLoads})` → `{reactionLeft,
  reactionRight, shearAt(x), momentAt(x), peakMoment}`.
- Reactions come from the two global equilibrium equations (ΣF_y = 0 and
  ΣM about the left support = 0); both have closed forms for point and
  uniform loads. Shear and moment are closed-form plus a running sum over
  loads to the left of x.
- `peakMoment` is sampled on 200 interior grid points plus every load
  position (where M is non-smooth). Bounded cost; deterministic.
- Validation: span > 0, loads inside span, distributed-load region has
  positive width, `MAX_BEAM_LOADS = 32`.

**Method-of-joints truss**
- `solveTruss({joints, members, supports, loads})` → `{memberForces,
  reactions, maxResidual}`. Positive member force = tension.
- Supports: `pin` (two reaction components) or `roller` (default vertical
  reaction, optional horizontal).
- Determinacy check: `2j = m + r`. Mismatch raises `StaticsError` naming
  the offending counts — "mechanism" for too few unknowns, "statically
  indeterminate" for too many.
- Reuses [`solveLinear`](../../packages/runtime/src/circuit.ts) from H4 for
  Gaussian elimination with partial pivoting. A singular equilibrium
  matrix is reported as "likely a mechanism".
- Validation: unique joint ids, finite geometry, supports and loads
  reference existing joints, zero-length members rejected,
  `MAX_TRUSS_JOINTS = 24`, `MAX_TRUSS_MEMBERS = 48`.

**Educational assumptions, stated explicitly in the source header** —
rigid members, ideal pins, linear elasticity, small deformations, static
loads, exaggerated deflection in any visual, **no design-approval use**.

## Tests

[`packages/runtime/test/statics.test.ts`](../../packages/runtime/test/statics.test.ts)
— 25/25 pass. All hand-solved reference answers.

**Beam**
- Point load at midspan: R_left = R_right = P/2, M_max = P·L/4 at midspan,
  M = 0 at both ends, shear jumps from +P/2 to −P/2 across the load.
- Uniform load over the whole span: R_left = R_right = w·L/2, M_max = w·L²/8.
- End-load case (point at x = L): reactions 0 and P; moment identically
  zero (load is absorbed by the support).
- Errors: load outside span, degenerate distributed region, non-positive
  length.

**Truss**
- 3-member equilateral triangle, vertical P at the apex: residual under
  1e-9, R_Ay + R_By = P, R_Ax = 0, inclined members symmetric, chords in
  compression, bottom chord in tension — all signs match a pencil-and-
  paper method-of-joints run.
- 5-member braced square panel (`A, B, C, D` + `DB` diagonal), vertical
  load at D: residual under 1e-9, vertical reactions sum to P, every
  member force finite.
- Errors: unbraced four-bar square raises "mechanism", over-braced truss
  raises "indeterminate", zero-length member raises, duplicate joint id
  raises.

**Reservations**
- `STATICS_TEMPLATE_IDS` (18, 19) do not collide with existing (1–5), H1
  (6–10), H2 (11–14), or H4 (15–17).

## What did NOT land

**Runtime wire integration.** Same pattern as the prior slices:
- `SimTemplate` entries 18, 19 in `packages/protocol/src/objects.ts`.
- Capability `statics1` on `CAPABILITIES`, derived from use.
- `docs/decisions/0049-statics-templates.md` — ADR covering the netlist /
  loading schema on the wire, which lesson visuals each template drives
  (shear diagram → polyline, moment diagram → polyline, truss member
  force → colour-coded line with a numeric label), and the "exaggerated
  deflection must be labelled" rule from the handoff.
- Validator entries: the same topology checks this module runs, but at
  authoring time with source-position diagnostics.
- A derived-sampling pass in `render/plan.ts` that calls `solveBeam`
  once per SIM_START (static; the shear/moment samplers are O(1) per
  x).

**Deflection and FEM.** Rigid-body equilibrium is the whole scope here.
A beam deflection shown on screen must be an exaggerated visual with an
explicit label, computed from the elementary beam formula (`y = w·x²·
(3L − x)/(6·E·I)` for a cantilever, say); building that into this
module was explicitly left out.

## Why this holds the spec line

- No wire change. No opcode / section / style flag / palette / golden
  touched.
- No `eval`, no `Function`, no `Math.random`, no `Date.now`. Every
  output is a pure function of the inputs.
- Pure and deterministic across runs and platforms.
- Uses H4's linear solver for consistency; the two modules share
  numerical behaviour and failure modes.
- Pairs with H3 for lesson-visible quantities and H1 for any
  pedagogical motion that drives the statics diagram.
- Scores stay reviewer-owned. The solver reports `maxResidual`; whether
  the diagram counts as a correct teaching artefact is a reviewer's
  call. No pass/fail judgement is baked in.
