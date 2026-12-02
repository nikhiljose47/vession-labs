# H1 — standalone deterministic integrator

Current independent review: [HB-integrator-review.md](HB-integrator-review.md).
That report is authoritative for units, equations, tolerances, measurements,
commands, migration and limitations. This is a standalone library: no solver
was wired into playback, exported through the runtime entry point, or assigned
a wire capability by this change.

## Current implementation

- Projectile and signed braking: constant-acceleration analytic solutions.
- Spring: undamped harmonic oscillator; floating position and velocity preserve
  energy without integer rounding at each sample.
- Pendulum: linear small-angle angular motion, circular bob geometry and both
  Cartesian velocity components. Amplitudes limited to ±15 degrees.
- Drag: first-order symplectic Euler, fixed 10 ms default. Optional integer
  `stepMs` in 1..10 is fixed for the lifetime of a sampler, not frame-driven.
  The guard λh≤1 assures monotonic stability, not scientific accuracy.
- Bouncing: fixed-step checkpoint traversal with exact ballistic collision
  events inside each step. Geometric sums handle arbitrarily many impacts
  within a step without an unbounded event loop; elastic rebounds remain elastic.
- Checkpoint construction is canonical and independent of query order. A
  partial step is computed to the actual requested time and never cached.
  First distant access builds up to 150000 steps; warm access needs at most
  99 full steps and one remainder. There are at most 1501 checkpoints.
- All samplers reject nonfinite times, clamp finite times, copy parameters,
  bound duration and arithmetic, and throw `IntegratorError` on invalid input.

## Units and migration before H-A

Positions are mm and velocities mm/ms (numerically m/s); positive y is down.
Legacy `gMilliPerMs2` means literal integer mm/ms². Earth gravity is
0.00981 mm/ms², unrepresentable in that field. New `gMicroMilliPerMs2: 9810`
represents it; divide the fine integer by 1000000 for mm/ms² or by 1000 for
m/s². Braking has the corresponding signed `aMicroMilliPerMs2` field.
Exactly one legacy/fine acceleration field is required. Old fields are not
silently reinterpreted. Samples retain double precision instead of rounding.

Legacy spring names remain for standalone callers: `mMilli` is grams and
`kMilliPerMs2` has scale 1000 N/m. This coarse stiffness scale and the integer
1 m/s velocity inputs must be explicitly considered in H-A's parameter design.
Physical coordinates still need a separate physical-to-board scale in H-A.
There is no wire migration in this change; full behavior migration is in the report.

## Evidence and scope

Current focused verification is recorded in the review report. Historical
original H1 evidence reported 22 tests; the later partial review reported
27 tests plus passing typecheck, lint and boundary audit. These are historical
results, not a claim about the current test count. The historical full check
had 17 loopback loader/rollback failures. Full `npm run check` remains NOT RUN
for this follow-up by the owner's instruction.

Independent tests now cover SI projectile landmarks/energy, signed braking,
spring period/derivatives/25-minute energy, pendulum period/geometry/derivatives,
drag SI error and step-size convergence, bounce event/energy/repeated-impact
references, fractional queries, parameter bounds and actual distinct cadence
histories. No browser, device, playback-clock or authored lesson evidence is
claimed by these standalone tests. Exact same-engine equality is tested;
cross-engine transcendental bit equality is not established.

The integrator portion of H-B is reviewed with documented approximation limits.
H-B overall remains PARTIAL: circuits, statics, kinematics, path morph and typed
expressions still need independent review. H-A still needs its separate design,
accuracy policy, ADR, validators, wire compatibility and player/browser evidence.
