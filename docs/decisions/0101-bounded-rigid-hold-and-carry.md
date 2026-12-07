# ADR 0101 — Bounded rigid solver: holding, carry and release (I04/I11, experimental)

**Solver validity (I04).** In-house, no new dependency. Spheres and axis-aligned boxes; dynamic bodies translate only (no contact torque or rolling);
hinge and slider are one-degree-of-freedom bodies that do not collide; fixed step with bounded substeps; at most 64 bodies and 16 constraints.
No engineering load-rating or safety claim.

**Change.** A dynamic body given `<id>.hold` = 1 with a target moves like a kinematic body; on release it keeps the velocity of its last held step.
A target faster than `maxSpeed` is refused. `RIGID_SOLVER_VERSION` is 2 (snapshots carry the held flag). `carry.ts` records pick up, carry and release
with the hand following the committed grip point, through a new additive `path` anchor in the interaction contract.

**Wire, capability.** None. The demo bakes into existing tracks and a skinned clip.

**Limits.** A held body does not collide with static bodies; one hand; authored path; recording, not live interaction; no finger physics.

**Verified later (2026-12-07).** `world-carry.test.ts` (hold, carry), `world-solvers.test.ts` (fall, contact, budget refusal); `carry` plays in headless browsers (`i16-browser.mjs`).

**NOT RUN.** Devices, human review.
