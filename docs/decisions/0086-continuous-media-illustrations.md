# 0086 — Continuous-media illustrations (AM07)

Status: accepted by KAI 2026-12-06; implemented, experimental. Wire: none. Capabilities: none added (uses `particles3d`, ADR 0068).

## What changed
- `packages/authoring/src/media3d.ts` adds `mediaEmitter` (airflow, falling water, steam) and `assertMediaBudget`. A versioned recipe is
  validated and lowered to the existing seeded `SPATIAL_EMIT` emitter windows through `coupledEmitters`. Every particle is a pure function
  of (emitter, seed, scene tick), so seek, restart and replay need no state and no new clock.
- Each build returns a words-first approximation label ("Illustration of…, not a measured flow / simulation"); authors must show it. Nothing
  here is a fluid field, flow rate, pressure or temperature.
- Budgets: 200 particles per emitter, 1200 per scene, 12 emitters, 10 s lifetime (the real runtime limits); the low tier halves density.
  The desktop 512 / mobile 128 tiers are proposed budgets to measure, not measured capacity.

## Why
AM07 asks for bounded airflow, water and steam visuals with repeatable seek. The existing particle opcode already gives deterministic,
seeded, bounded emission, so a recipe layer is enough; a fluid solver or flow-field cache would add a runtime engine the phase does not need.

## Tests and evidence
`packages/authoring/test/media3d.test.ts` (labels, peak and low-tier counts, determinism, 11 rejected recipes, scene and mobile budgets,
duplicate emitters). `docs/amateur/examples/am07-check.mjs` 22/22 and the headless Chrome check (air tube; water and rising steam drawn and
seeked, 0 console errors) were recorded in AM07.

## Limits and NOT RUN
No cached flow field (optional, deferred to Intermediate by KAI); no coupling with rigid or deformable objects. Hardware GPU, mobile
frame time, touch and screen readers NOT RUN.
