# H-A physics playback prerequisites — proposed policy

Status: design proposal, 2026-12-02. This document changes no runtime, wire format or capability. H-A remains blocked until its validator, error checks, wire decision and player evidence are implemented. See `HB-integrator-review.md` for measured solver limits.

## Physical coordinates and board mapping

Keep solver coordinates in millimetres, with positive x right and positive y down. Author an explicit finite origin `(bx, by)` in logical board units, physical origin `(px, py)` in mm, and positive uniform scale `s` in logical units per mm. Map `boardX = bx + s * (xMm - px)` and `boardY = by + s * (yMm - py)`. If authored physics uses y-up, convert its position, velocity and acceleration signs together before entering the solver; gravity becomes positive downward. Do not change the model to fit the canvas: viewport transforms and zoom occur after this mapping. Report physical values in physical units, not board units. A scale change changes presentation only.

Example: origin `(400, 300)`, physical origin `(0, 0)`, `s = 0.05` logical units/mm: `(2000, -1000)` mm maps to `(500, 250)`. This example is a calculation, not a renderer measurement. Validate finite scale and coordinates and reject mapped values outside the actual protocol/runtime limits. Keep floating precision through evaluation and map once; quantize only at the existing output boundary, with any displayed rounding stated. Layout clipping and out-of-range motion need explicit diagnostics rather than silent rescaling.

## Clock, angle and parameter precision

- Scene tick = 100 ms. For a scene-local fractional tick `t`, query at `100*t` ms; speed controls affect the playback clock, not the physics parameters. Pause, seek and replay query the same scene clock. No frame-count integration or second clock.
- Protocol angles use tenths of a degree, clockwise on the screen; `degrees = tenths/10`, radians = `degrees * pi/180`. Convert y-up/counter-clockwise angles consistently when mapping to y-down. Expression bindings already use degrees and the existing binding conversion; do not apply the conversion twice.
- Standalone position fields are integer mm, velocity inputs integer mm/ms (numerically m/s), and fine acceleration input is m/s² times 1000: Earth gravity is `9810`, representing `0.00981 mm/ms²`. Current drag `kMilliPerMs` is an integer in s^-1; `stepMs` is an integer from 1 to 10 ms. Preserve these scales explicitly in any future validator and authoring contract, and reject ambiguous legacy/fine acceleration combinations. Solver outputs remain floating point until the established display boundary.
- Spring and other solver parameters use their documented individual scales; do not assume the drag/projectile scales apply to every library. Choose any finer velocity, drag or mapping encoding only in the separate H-A wire ADR, with range and quantization-error analysis. Reject values that cannot be represented within the chosen accuracy budget.

## Drag accuracy and work policy

The existing first-order method's `lambda * step <= 1` check is a stability guard, not an accuracy guarantee. The independent review measured velocity error of 7.386491740 m/s at lambda = 100 s^-1, step = 10 ms, after 10 ms; this combination must not be presented as an accurate physical result.

For the first H-A implementation, use the analytical constant-gravity, linear-drag solution as the reference for a fixed parameter set; k = 0 uses the gravity-only limit. Prefer a bounded analytical playback implementation with numerically stable small-k handling and explicit overflow/domain checks. If retaining the existing numeric sampler instead, H-A must choose the fixed step before playback, respect `ceil(durationMs/stepMs) <= 150000`, and reject the configuration unless a conservative error bound covers the whole declared time interval and the accepted parameter ranges. Sampling a few times alone does not prove this bound. Never select a step per rendered frame.

For the initial educational profile, propose acceptance limits of **0.5 logical board unit position error** and **max(0.01 m/s, 1% of a declared reference speed) velocity error** over the declared interval. These are engineering targets, not measured capabilities. The reference speed must be positive, finite and declared by the lesson; specify whether vector error or component error is used, and use the same convention in evidence. Include parameter quantization, solver and mapping errors in the budget. If a bound cannot be established or the work limit is exceeded, reject the configuration with an actionable diagnostic; do not silently clamp or claim accuracy. An author can choose a slower, shorter or differently scaled example, or a passive explanation.

Test the full accepted parameter boundaries and intermediate states against an independent analytical solution, including zero/near-zero drag, the largest accepted coefficient, fractional times, reverse seeking and shared timestamps across 30/60/144 Hz query histories. Verify the bound conservatively, not by examples alone. Measure cold and warm seek work separately. Cross-browser numerical agreement and real-device performance remain NOT RUN until measured.

## H-A handoff

1. Review this proposal against actual protocol and runtime behavior; write a separate wire/validator ADR with capability/version decision before changing the format. Candidate template identifiers in standalone modules are not allocations.
2. Specify per-template parameter domains, mapping, rounding, overflow handling, accuracy evidence and bounded cost. Add compiler and semantic validation without executing authored expressions.
3. Integrate one bounded solver slice at a time into the existing player and clock. Check old lesson bytes and capability rejection, mounted-player seek/pause/restart, and real-browser rendering. Do not advertise the feature before the registry matches working code and its evidence.

No subject scores or production-readiness claims follow from this proposal.
