# H-B integrator independent review — 2026-12-02

## Unit derivation (written before implementation changes)

This standalone API now explicitly chooses one coordinate unit = one metre, so a
`Milli` length is one millimetre. Positive y is down, gravity is positive down.
There is no screen-coordinate conversion in this library.

| Public input/output | Physical unit / integer scale |
|---|---|
| `x0Milli`, `y0Milli`, `pivotXMilli`, `pivotYMilli`, `lengthMilli`, `floorYMilli`, `amplitudeMilli`, spring `x0Milli` | integer mm = metres × 1000 |
| `vx0MilliPerMs`, `vy0MilliPerMs`, `v0MilliPerMs` | integer mm/ms = m/s (coarse legacy input) |
| legacy `gMilliPerMs2`, `aMilliPerMs2` | integer mm/ms² = m/s² ÷ 1000 |
| new `gMicroMilliPerMs2`, `aMicroMilliPerMs2` | integer millionths of mm/ms² = m/s² × 1000 |
| `durationMs`, query time, returned `tMs`, `STEP_MS` | ms; duration integer, queries may be fractional |
| `kMilliPerMs` (drag) | integer 0.001/ms = 1/s; acceleration = −(k/1000) v |
| spring `kMilliPerMs2` | legacy integer stiffness in 1000 N/m; name is misleading, retained for standalone callers |
| spring `mMilli` | integer grams = kg × 1000; thus k/m has unit ms⁻² |
| spring `phaseMilli` | integer milliradians |
| `initialAngleTenths` | integer tenths of a degree, restricted to ±150 (small-angle model) |
| `restitution` | integer parts per thousand, dimensionless |
| drag `stepMs` | integer ms, 1..10, fixed per sampler (default 10) |
| `Sample.xMilli`, `yMilli` | floating-point mm, no integer quantization |
| `Sample.vxMilli`, `vyMilli` | floating-point mm/ms, no integer quantization |
| `MAX_STEPS`, `CHECKPOINT_EVERY`, candidate template IDs | dimensionless counts/identifiers, no wire allocation |

9.81 m/s² × 1000 mm/m ÷ (1000 ms/s)² = 0.00981 mm/ms².
The old integer field rounds this to zero (−100%); rounding up to 1 produces
1000 m/s² (+10093.68%). The older claim that legacy g=10 is about 1.9% high
was dimensionally incorrect: it means 10000 m/s² (+101836.80%).
The new field stores 9810 exactly as an integer, divides once by 1000000, and
represents 9.81 m/s² to double precision. Its half-quantum error is at most
0.0005 m/s² (0.00510% of Earth gravity). Legacy fields retain their literal
mm/ms² meaning; exactly one old/new field must be supplied. This changes no wire.

## Independent reference derivations

Integrating constant acceleration in SI gives v=v₀+at and displacement equal
to the area under that velocity line: v₀t+at²/2. For an upward launch with
speed u and angle α, the equal-height return is T=2u sin(α)/g, range is
u² sin(2α)/g, and height above launch is u² sin²(α)/(2g). Here vy₀ is negative.
Braking with acceleration opposite v stops at |v₀/a| and travels signed
v₀²/(2|a|); a=0 has no stop and an initially stationary object stays stopped.

Hooke's law m ẍ=−kx gives angular frequency sqrt(k/m), period 2π sqrt(m/k),
and conserved energy (m v²+k displacement²)/2. Tests use SI energy and
quarter-period landmarks plus finite differences, rather than copying the sampler.

The small-angle torque equation θ̈=−(g/L)θ gives period 2π sqrt(L/g).
The downwards bob geometry is (L sinθ,L cosθ), with velocities
(L cosθ θ̇,−L sinθ θ̇). This is the linear angular model, not the nonlinear
pendulum: at 15° the physical period correction is about θ₀²/16 = 0.43%.

For linear drag, the integrating factor exp(λt) applied to v̇+λv=g gives
vx=vx₀ exp(−λt), vy=g/λ+(vy₀−g/λ)exp(−λt).
Displacement is the time integral of these velocities. Independent SI reference
tests exercise weak, moderate and near-limit drag. The 10 ms symplectic Euler
method is first-order; its guard λh≤1 prevents velocity sign oscillation but
does not guarantee accuracy near the limit. No acceleration rounding is valid.

A floor impact solves d=vΔt+gΔt²/2. Restitution makes outgoing speed e times
incoming speed and kinetic energy e² times incoming energy. After a bounce with
upward speed u, floor-to-floor flight takes P=2u/g. Successive flight durations
are P,eP,e²P,…; elapsed time after n flights is P(1−eⁿ)/(1−e).
This geometric sum permits bounded evaluation of multiple impacts in one step.
At its finite inelastic accumulation time P/(1−e), the ideal ball rests.
For e=1 flights repeat modulo P and must never become resting contact.

## Findings and corrections

1. The old projectile documentation had the opposite y sign to the implemented
   motion. Equations and documentation now use positive y down consistently.
2. The old scale mixed physical mm with scene milli-units. The explicit unit
   contract above settles the standalone interpretation; H-A needs board mapping.
3. Rounding every drag acceleration to an integer could erase Earth-scale forces
   and weak drag. All evolution and outputs now use unrounded IEEE-754 doubles.
4. Off-tick queries formerly returned the preceding tick's state under the
   requested timestamp. Full canonical steps plus one uncached partial step now
   reach the requested instant. Drag uses the same first-order update for that
   remainder; its velocity is the method's approximate velocity, not an exact
   derivative of a continuous interpolating polynomial. Bounce uses exact
   ballistic/event evolution for the remainder.
5. Linear interpolation of impact time and rounded impact velocities were
   inaccurate. The bounce now solves the ballistic event and skips complete
   repeated flights using a geometric sum. An elastic second impact is never
   replaced by resting contact. Restitution zero rests immediately; nonzero
   inelastic restitution rests at the ideal Zeno accumulation time.
6. Downward initial floor contact reflects immediately, including at t=0;
   stationary contact rests; upward contact launches. Samples at an impact are
   post-impact (right-continuous). To handle accumulated floating error, events
   within `32*Number.EPSILON*max(1, currentTimeMs, stepMs)` of a step endpoint
   are snapped to that endpoint (at most about 1.07e-8 ms at maximum duration).
7. Every sampler rejects nonfinite query times; all finite times clamp to
   [0,duration]. All durations are integer 1..1500000 ms. Numeric paths require
   ceil(duration/stepMs) ≤150000; this also applies to zero-drag delegation.
8. All ordinary integer inputs are restricted to ±10000000; positive lengths,
   mass and stiffness to 1..10000000. Angle, restitution and steps have their
   narrower bounds. A conservative position/velocity/acceleration envelope
   rejects trajectories above `Number.MAX_SAFE_INTEGER/16` before sampling.
   Each evolved state is checked against that same finite magnitude bound.
   In bouncing, v²+2g*d initially stays ≤5e14 under these caps (d≤2e7 mm);
   dissipative/elastic impacts do not increase mechanical energy. Thus no
   integer-derived discriminant exceeds 2^53. Fractional dynamics and square
   roots are explicitly floating arithmetic, not claimed exact integers.
9. Inputs are copied at construction and returned samples never expose cached
   objects. Query order and caller mutation cannot change trajectories.

## Independent error and tolerance results

The SI launch reference is the 12-16-20 m/s triangle with vy=-16 m/s and
g=9.81 m/s². Its flight time is 32/9.81 s, range is 384/9.81 m, and apex
height is 256/19.62 m. Tests assert those independent landmarks to 1e-8 mm
(return height), 1e-10 m (range/apex), and energy to 1e-9 J/kg. Braking
at ±20 m/s with opposing 4 m/s² stops in 5 s, 50 m from start, with exactly
zero speed thereafter. Initial-rest and zero-acceleration cases are separate.

Spring reference: k=1000 N/m, m=1000 kg, A=2 m, period=2π s, energy=2000 J.
Across 10949 samples at 137 ms spacing through 25 minutes, measured maximum
relative energy error was **6.661338147750939e-16**, below 1e-12. Numerical
central differences independently verify velocity at nonzero phase to 1e-8
mm/ms. Pendulum uses L=1 m, 10° amplitude, T=2π/sqrt(9.81) s, rod length
checked to 1e-9 mm, both velocities to 1e-8 mm/ms by central differences.
These tolerances verify the stated models; they do not remove the pendulum's
physical small-angle approximation error.

Drag reference uses the SI integrating-factor solution above at one relaxation
time t=1/λ for each coefficient. Euclidean position/velocity errors:

| λ (s⁻¹) | query (ms) | fixed step (ms) | position error (m) | velocity error (m/s) |
|---|---|---|---|---|
| 1 | 1000 | 10 | 0.127873294 | 0.052574450 |
| 1 | 1000 | 5 | 0.063859884 | 0.026232277 |
| 1 | 1000 | 2 | 0.025525584 | 0.010479776 |
| 1 | 1000 | 1 | 0.012759734 | 0.005237703 |
| 10 | 100 | 10 | 0.095505259 | 0.399248960 |
| 10 | 100 | 5 | 0.047163368 | 0.195320681 |
| 10 | 100 | 2 | 0.018728053 | 0.077137554 |
| 10 | 100 | 1 | 0.009341474 | 0.038406993 |
| 100 | 10 | 10 | 0.126920745 | 7.386491740 |
| 100 | 10 | 5 | 0.051626122 | 2.366850172 |
| 100 | 10 | 2 | 0.018926972 | 0.807147144 |
| 100 | 10 | 1 | 0.009222317 | 0.385528573 |

Tests use the analytic Euler displacement-bias magnitude
`hSeconds*hypot(vx0,vy0-g/λ)` as the position bound and
`0.4*λ*hSeconds*hypot(vx0,vy0-g/λ)` as the velocity bound at t=1/λ.
The latter covers λh≤1 at that timestamp (its maximum ratio is 1/e).
Reducing h from 10 to 1 ms must reduce each error below 15% of the 10 ms
error. Off-tick SI probes also check first-order error bounds. The data
confirm first-order convergence, not uniformly high scientific accuracy.
**The stability guard is sufficient for monotonic decay, insufficient as an
accuracy gate.** The near-limit 10 ms transient is unsuitable for an accurate
lesson. H-A must define its allowed error/step policy or select another method.

Bounce reference: a 4.905 m drop hits after 1 s at 9.81 m/s; e=0.8 yields
7.848 m/s upward and 0.64 energy ratio, checked to 1e-9 mm/ms and 1e-9 ratio.
An independent successive-event loop (no logarithmic inversion) checks e=0.1,
0.5, 0.8, 0.999 at multiple fractional times to 1e-9 mm/mm-per-ms. Elastic
motion with a 2 ms floor-to-floor period verifies five impacts per 10 ms step
and a nonzero continuing velocity. Elastic energy over 25 minutes is bounded
to 1e-8 relative in tests. Initial contact, zero gravity, restitution zero,
partial final steps, above/below-floor initialization and post-impact samples
are covered. A very small state can lose representable height against a huge
floor coordinate; double precision is not an arbitrary-precision contact model.

## Work, determinism and measurement

Full steps always originate from canonical checkpoints, spaced 100 steps apart.
Fractional samples are not checkpoint seeds. Cold first access to maximum time
builds 150000 steps and 1501 checkpoint states. Warm queries require at most
99 full steps plus one partial step. Each bounce step has constant-count
arithmetic (including geometric flight skipping); there is no collision loop.
At 1 ms fixed drag steps the same work cap limits duration to 150000 ms.

Each of the six sampler families is tested with fresh 30/60/144 Hz query
histories, comparing exact objects at shared integer and fractional timestamps,
then traversing them backward. Repeated queries and mutated input/returned
objects are also checked. This establishes exact repeatability in this Node
engine; cross-JavaScript-engine transcendental bit equality is **NOT RUN**.

Measured using `node local/hb-integrator-before/measure.mjs` after the build:
Windows, Node v22.23.1, npm 12.1.0, Intel i7-1165G7 @ 2.80 GHz. Five fresh
samplers per kind, max duration 1500000 ms, default 10 ms step; each warm value
is a mean of 100 queries at 1499995.5 ms. These ran alongside targeted checks,
so the timings are observations, not isolated device budgets.

| Kind | cold seek ms (five runs) | warm mean ms (five runs) |
|---|---|---|
| drag | 46.159, 53.8568, 44.8960, 56.0640, 43.0174 | 0.072089, 0.039384, 0.048029, 0.026690, 0.033113 |
| bounce | 88.9924, 88.1247, 89.2154, 77.8530, 83.4189 | 0.062467, 0.035493, 0.054335, 0.057077, 0.042395 |

## Migration, compatibility and H-A blockers

No opcodes, capability declarations, protocol shape, goldens, lessons,
`simulation.ts` or runtime entry-point exports changed. This is a standalone
API behavior revision, with these migration costs before playback integration:

- Choose exactly one gravity/acceleration scale; use fine 9810 for Earth
  gravity. Do not silently reinterpret legacy integers as realistic gravity.
- Samples are floating values; a later rendering adapter must explicitly choose
  board scaling and final quantization. Old per-sample rounding is removed.
- All durations now obey a hard bound, gravity is nonnegative, pendulum angle
  is limited to ±15°, and arithmetic envelopes may reject formerly accepted
  large inputs. Initial downward floor contact now reflects immediately at t=0.
- The velocity input's 1 m/s integer quantum and spring stiffness's 1000 N/m
  quantum are deliberately documented legacy limitations. H-A must select
  appropriate physical parameter scales rather than copy these names blindly.
- H-A needs a stated drag accuracy policy; λh≤1 alone cannot approve a lesson.
  Smaller fixed steps preserve deterministic seek but reduce allowed duration
  under the same 150000-step work ceiling. Do not make steps frame-dependent.

## Commands and status

Worktree: `C:/tmp/vession-labs`, branch `main`, HEAD at start
`c71157968e449959f8dc9865f73ae379a33df5f9`. No concurrent worker was started;
there was no new worktree, merge, commit, staging, push, publishing or deployment.
The four existing edited files were copied before editing under
`local/hb-integrator-before/`. The focused patch is relative to those exact
files (including pre-existing unstaged fixes), not relative to HEAD or index.

| Exact command | Actual result |
|---|---|
| `npx vitest run packages/runtime/test/integrator.test.ts` (before changes) | EXIT 0, 1 file, 27 passed, 391 ms total |
| `npx vitest run packages/runtime/test/integrator.test.ts` (first expanded run) | EXIT 1, 58 passed, 2 failed: SI drag tolerance assumption and exact-impact floating boundary; both corrected with analytic justification |
| `npx vitest run packages/runtime/test/integrator.test.ts` (final) | EXIT 0, 1 file, 65 passed, 633 ms total, 155 ms test time |
| `npm run typecheck` | EXIT 0; `tsc -b && tsc -p tsconfig.test.json`, no diagnostics |
| `npm run lint` | EXIT 0; `eslint .`, no diagnostics |
| `npm run audit` | EXIT 0: Boundary audit PASSED (9 packages: angular-adapter, authoring, codec, player, protocol, runtime, test-fixtures, build-tools, caretaker) |
| `node local/hb-integrator-before/measure.mjs` | EXIT 0; error, energy and bounded-work results above; full output in local measurements.json |
| `git diff --check -- packages/runtime/src/integrator.ts packages/runtime/test/integrator.test.ts docs/9plus/H1-integrator.md docs/9plus/PROGRESS.md` | EXIT 0; only Git's existing PROGRESS.md CRLF-to-LF warning |
| `npm run check` | **NOT RUN** by explicit owner instruction for this follow-up |

Historical results are unchanged: the previous partial review reported 27
integrator tests plus passing typecheck/lint/audit; an earlier full run had 17
loopback loader/rollback failures (929 passed, 1 skipped). Those are historical
results, not a rerun or an explanation for any new failure.

**Integrator portion of H-B: PASS as an independently reviewed standalone
library with the stated numerical model limits. H-B overall: PARTIAL.**
Circuits, statics, kinematics, path morph and typed expressions are NOT REVIEWED
by this change. H-A remains blocked pending those reviews and its separate
unit/precision/accuracy design, ADR, validation and playback integration evidence.
Full repository check, browser/device tests, actual player clock/pause/restart,
wire integration, authored lesson review, cross-engine equality, allocation/heap
profiling and production readiness are **NOT RUN**. No subject score is claimed.
