# ADR 0088 — I05 vehicle family, puzzle inverse/anchor helpers, and I04 rigid solver status

Status: accepted, experimental. Date 2026-12-06. Owner decisions: no Rapier; in-house solver; one clock (2026-12-06).

## What changed
- `packages/authoring/src/vehicle3d.ts` (authoring only): a bounded low-speed kinematic-bicycle vehicle. `vehicleModel` is a closed-form pure function of the tick
  (piecewise-constant acceleration and steering, rolling without slip, per-wheel path lengths, Ackermann steer angles, speed <= 8 m/s, |steer| <= 40 degrees).
  `vehicleRecipe` draws an original low/high-tier car (steer and spin pivot groups, six zero-geometry anchor groups for driver seat, steering wheel, both doors and
  both ground contacts, a ground-proxy box) and lowers the drive to existing `SPATIAL_TRACK` MOVE/ROTATE keys chosen per segment from stated tolerances.
  A scene may hold 512 tracks and rotate 3600 degrees, so a long drive is split into `window`s (scene tick = model tick - from).
- `cube3d.ts`: `invertMove(s)`, `verifyScrambleInverse` (proves a supplied sequence plus its inverse; NOT a solver) and `cubeGraspAnchors` (rotating vs stationary layer,
  face centre, boundary states, has-part preconditions) for I07/I11.
- Mechanism family unchanged: `gearPair` and `crankSliderMachine` already existed and are reused (analytic, no solver); proven against independent formulas.
- I04 (`world/rigid.ts`) was merged from worktree `i04-rigid` into main as files (no commits existed there).

## Wire / version / capability effect
None. No opcode, generator, schema, golden or registry change.

## Limits (declared)
Vehicle: no traction, suspension, load transfer, crash or traffic; chord keys (worst position error 3.2 mm, wheel angle 0.40 deg in the proof plan); steering is a step between
segments (shown as a one-tick ramp); no collision between mechanism parts (schematic). Visual dead-reckoning of cube grasp is not modelled; no student-driven cube turning.
NOT RUN: browser/visual review, `npm run check`, device checks.

## Owed
Vitest for vehicle3d, the cube helpers and the I04 solver; I04 ADR (solver validity: AABB boxes and spheres, translation-only dynamic bodies); registry/evidence unchanged.

## Amendment 2026-12-07: private assembly recipes
`tools/build/src/foundation/assembly-recipes.ts` registers gear pair, crank-slider, vehicle and cube with roles, parameter ranges, constraints, tiers, collision
proxies, anchors and evidence; it expands through the existing helpers and emits draft knowledge records only. No wire, runtime or capability change.
Tiers: gears and crank-slider have one drawing tier; the crank-slider has a proxy for its bed only. `tools/build/test/assembly-recipes.test.ts` (3 tests) covers
the acceptance arithmetic. Still owed: wider vehicle3d and cube-helper tests, I04 solver tests and ADR. NOT RUN: browser/visual review, full `npm run check`.
