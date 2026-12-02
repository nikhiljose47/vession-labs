# H-B standalone library review — 2026-12-02

Worktree `C:/tmp/vession-labs`, branch `main`; existing index and working-tree
changes retained. No concurrent worker, staging, commit, push or release. Before
editing, the eleven relevant existing files and index listing were copied into
`local/hb-solvers-before/`. This report describes standalone review, not H-A.
Integrator findings remain in [HB-integrator-review.md](HB-integrator-review.md).
The existing C01 expression test was additionally copied before its test-only edit.

## 1. Circuit solver

Units: SI Ω, V, A, F, H, seconds and rad/s, IEEE-754 doubles. Branch current
is positive from `from` to `to`, including a voltage source (a supplying source
normally has negative current). MNA stamps conductances into nodal KCL and
adds equations Vfrom−Vto=source for voltage constraints. Closed switches now
use exact zero-voltage MNA constraints; the old 1e-9 Ω substitute introduced
conditioning and cancellation errors. Parallel redundant ideal sources or
switch loops with undetermined branch currents are rejected as singular,
even if their voltages could otherwise be assigned. Current sources do not
provide a voltage-reference path for connectivity checks.

Independent bridge reference: source=12 V; left top/bottom=1/2 Ω; right
top/bottom=2/1 Ω; bridge=1 Ω. KCL gives 2.5Va−Vb=12 and −Va+2.5Vb=6,
so Va=48/7 V, Vb=36/7 V, bridge current=12/7 A, source current=−60/7 A.
Tests check these to 1e-10, independent loop voltage sums and node current
sums to 1e-10, and total signed power to 1e-9 W. A floating voltage-source
supernode with Va−Vb=3, Va/2+Vb/4=0 yields Va=1 V, Vb=−2 V and Isource=−0.5 A.
Reversing the source terminals and voltage sign preserves node voltages.

RC derives from C dVc/dt=(Vs−Vc)/R, giving τ=RC and half-gap decay after
τ ln2. Tests use R=2000 Ω,C=0.001 F, V0=2 V, Vs=10 V: τ=2 s, V(τ ln2)=6 V,
initial slope=4 V/s. `expm1` preserves short-time charging, initial voltage is
validated, and parameters are captured rather than read from a mutable object.
AC series impedance is R+j(ωL−1/(ωC)); ω=2,L=3,C=1/4,R=3 gives Z=3+j4 Ω,
|Z|=5 Ω, phase=0.9272952180016122 rad. A capacitive mirror verifies its sign;
ideal zero impedance is rejected because its phase is undefined. This is a
steady-state single-branch phasor model, not a transient RLC simulator.

Confirmed defects fixed: absolute pivot cutoff falsely rejected small nonsingular
SI coefficients; missing finite matrix/tolerance/output checks; RC initial-value
and product checks; mutable RC parameters; unchecked resonance/AC derived values;
closed-switch conditioning; KCL checks silently inventing missing zero currents.
Linear systems are row-equilibrated, limited to 96 unknowns, use relative pivot
threshold 1e-12 and a backward-residual gate 1e-8 times the sum of absolute row
terms plus |rhs|. Ill-conditioned systems may be refused rather than assigned
false precision. Component magnitudes ≤1e150; positive R/C/ω/L as applicable
are ≥1e-150. Overflow is a CircuitError; this is not arbitrary-precision SPICE.
Original limits remain 32 nodes and 64 components. Numerical rank deficiency
cannot universally distinguish inconsistent from redundant ideal constraints.

Circuit checkpoint: circuit and existing statics focused suites EXIT 0,
64 tests passed. Consolidated verification appears at the end of this report.

## 2. Statics solver

Explicit convention: beam distances and section x are mm; point forces and
reactions N, UDL intensity N/mm, moment N·mm. Positive loads point down;
reactions up; positive moment sagging. Truss coordinates mm, fx/fy and forces N,
y up, positive member force tension. Truss lengths appear only in direction
ratios, so uniform coordinate scaling preserves forces. No deflection/material
law is computed. Support lift-off is not modeled: signed reactions are algebraic
pin/roller equilibrium, including uplift, not unilateral-contact feasibility.

Beam equations: Rright=[ΣPa+Σw(b−a)(a+b)/2]/L; Rleft=ΣP+Σw(b−a)−Rright.
Shear is Rleft minus included loads; point loads at x are included, while the
right support reaction is excluded at x=L (internal-section convention).
Moment sums each included force times its lever arm. M'=V, and V is affine
between load boundaries, so the true peak occurs at a boundary or a V=0 root.
The old 200-point grid could miss that root. It is replaced with exact interval
roots, also for overlapping/signed UDLs; work is bounded by 32 loads.

Independent examples: L=10 mm, P=2 N at 2 mm, w=3 N/mm throughout gives
Rleft=16.6 N, Rright=15.4 N. After x=2, V=14.6−3x and
M=14.6x+4−1.5x², hence xpeak=73/15 mm and Mpeak=4+14.6²/6 Nmm.
Tests require 1e-12 mm and 1e-11 Nmm, exposing the old off-grid approximation.
L=6000 mm, P=12 N at 2000 mm and w=0.002 N/mm over [3000,6000] gives
Rright=8.5 N,Rleft=9.5 N; central differences verify M'=V to 1e-7 N.

Triangle with base 10 mm, height 5sqrt3 mm, apex load 100 N down: each
inclined member is −100/sqrt3 N (compression), bottom=50/sqrt3 N tension,
vertical reactions=50 N. Rotating everything 90° and using a horizontal roller
preserves member forces. Five-member square A(0,0),B(10,0),C(10,10),D(0,10),
brace DB, load at D=(60,−100) N: Ax=−60,Ay=40,By=60 N;
AB=60, BC=CD=0, DA=−40, DB=−60sqrt2 N. Tests check every member and reaction
to 1e-9 N, rather than relying on symmetry or the solver's own residual.

Confirmed defects fixed: missed beam extrema; returned beam functions reading
mutable load objects; unknown support kinds/normals accepted as rollers;
duplicated reaction components overwriting each other; unbounded support/load
lists and finite-but-extreme geometry. Scalar inputs have magnitude ≤1e9,
positive beam/member lengths ≥1e-9; arithmetic stays finite under these caps.
Limits: 24 joints,48 members,48 loads,24 supports. Too few/many unknowns are
refused; count equality still needs nonsingular geometry. A collinear triangle
is tested as unstable. Indeterminate structures remain unsupported, not guessed.
Statics checkpoint: EXIT 0, 30 focused tests passed.

## 3. Kinematics

Positions/link lengths are coordinate milli-units (choose a physical scale in
H-A), input/output joint angles tenths of a degree, rigid-frame rotations radians.
y down with positive rotation towards +y. Transform algebra is Rp*Rc and
tp+Rp*tc; hinge translation is pivot−R*pivot. Tests independently apply composed
frames point by point and verify preserved pivot and point-to-pivot distance.
Gear pairs multiply ±Ndriver/Ndriven; external meshes reverse, internal preserve
direction. Counts are integers 1..1e6; signs must be ±1. At most 32 links/pairs.

Crank tip=(r cosθ,r sinθ); the positive slider branch solves the rod circle at
y=0, x=r cosθ+sqrt((L−|r sinθ|)(L+|r sinθ|)). Tests verify rod length to
1e-8 coordinate units, stroke bounds and periodicity through four revolutions,
including negative angles and rod only 0.0001 longer than crank. Dead centres
x=L±r and quarter-turn x=100sqrt15 for r=100,L=400 are hand references.
Full-rotation model requires L>r; L=r is excluded for toggle singularities,
not because every configuration is impossible. L<r partial-angle motion is
outside this model.

IK uses the rod triangle: cosB=(d²−L1²−L2²)/(2L1L2),
A=atan2(y,x)−atan2(L2 sinB,L1+L2 cosB). Both branches are tested across a full
annulus and angle sweep, including exactly folded/extended and nearly singular
configurations. Forward endpoint error <1e-7 units with 30000/20000-unit links.
Independent 0.1° joint rounding in the old implementation violated that
constraint; outputs now retain fractional tenths, with quantization left to a
future adapter. At coincident target with equal links, the canonical solution
is A=0,B=branch*180°. At other singular boundaries the positional solution is
returned; no claim of a unique inverse or finite Jacobian is made.

Confirmed defects fixed: unchecked frame inputs/results, invalid mesh/IK branch
signs, unsafe gear products/counts, inaccurate IK quantization and an overly
generous reachability tolerance. Boundaries now allow 64 machine epsilons times
total arm length; points meaningfully outside the annulus fail. Scalars/results
are bounded to ±1e9, positive lengths ≥1e-9, IK link ratio ≤1e9. These restrictions
prevent nonfinite geometry and explicitly exclude unresolved extreme scales.
Separate same-engine sweeps are repeatable; cross-engine transcendental bit
identity is not established. Kinematics checkpoint: EXIT 0, 28 tests passed.

## 4. Path morph and flow

Coordinates use one consistent caller-chosen linear unit, phase is dimensionless
cycles, morph t dimensionless [0,1] (finite values outside clamp). Length is the
sum of Euclidean segment lengths. Curves are first flattened with 32 uniform
parameter intervals per Bézier, then sampled by cumulative arc length. This is
a polyline approximation, not exact curve arc length or a universal error bound.
Independent quadratic x=100t,y=200t(1−t) has length
50sqrt5+25asinh2; the flattened value is shorter and within 0.05 coordinate units.
A symmetric cubic's midpoint is checked independently at (1.5,2.25).
The 3+4 right-angle path gives exact seven-unit length and unit-spaced samples.

Morph interpolation is per corresponding point, with exact t=0/1 endpoints
(fixed cancellation at large coordinate ratios) and convex coordinate bounds.
Both sides must have matching count and closure. This establishes a compatible
polyline representation, not semantic correspondence, winding preservation,
absence of intermediate self-intersection or guaranteed pedagogical quality.

Confirmed defects fixed: multiple Move subpaths silently joined by artificial
lines; excess command operands and nonfinite coordinates accepted; disconnected
flow joints accepted; loop flag failed to enforce closure; zero-length segments
and unbounded dot/command counts; malformed direct morph input. Only one
subpath is supported; Close must end it. Joined segments must share the exact
endpoint; loops close explicitly. Open-chain particles intentionally wrap from
end to start (a discontinuity at reset, not a continuous closed trajectory).
Closed triangle perimeter 12 checks exact particle landmarks and continuity at
joins/seam within 3e-7 units for ±1e-8 phase perturbations.

Bounds: coordinate magnitude ≤1e9; 1024 input commands (at most 32737 flattened
points), 4..1024 morph points, 128 flow segments, 8192 total flow points,
2..1024 points per segment and 1..1024 particles. Returned data is newly
allocated. No new wire commands or renderer behavior were introduced.
Path/flow checkpoint: EXIT 0, 27 tests passed.

## 5. Typed expressions and dependency graphs

This is annotation/inference over the existing evaluator, not a new numeric
evaluator, a typed wire shape or a runtime domain-proof system. All numeric
AST values are milli quantities: a physical/named value q is stored as 1000q;
multiply divides by 1000, divide multiplies by 1000, and final evaluation rounds
to integer milli. `length-mm` remains the legacy label for coordinate length;
its physical-to-board interpretation is not decided here. Numeric reference:
1500/2000 with fixed-point division yields 750 (1.5/2=0.75), and multiplying
that by 2000 yields 1500. Infer velocity from length/time and length from
velocity*time without introducing an implicit scale change.

Confirmed unit defects fixed:
- sqrt(length) is not length: the unavailable half-power dimension is rejected.
- Hz times length is per second, not per millisecond. That combination is
  rejected; new metadata-only `frequency-per-ms` explicitly composes with
  the existing per-ms velocity/acceleration units. Reciprocal time-ms uses it.
- SIN/COS must traverse and validate their operands and require degree values
  (or an untyped degree literal), not raw tenths or arbitrary lengths. The
  evaluator consumes milli degrees: 90000 gives sin90°=1000 milli. Ratio denotes
  a dimensionless factor, not a proof that the value lies within [0,1000].
- Binding expression angles are degrees, converted by the existing binding
  adapter to target tenths; the property unit map previously mislabeled inputs
  as tenths. Metadata corrected without touching that adapter.
- Existing SCENE_TIME supplies milli ticks (one tick=100 ms), not milli ms.
  Its annotation is now the metadata-only `time-ticks`; 1234 represents
  1.234 ticks=123.4 ms. No conversion was inserted into playback or the wire.

Unknown variables/units fail instead of silently becoming dimensionless.
Exact arity uses the existing validator's EXPR_ARITY table; constants/ids must
be safe integers; all branches are visited within the existing depth=16,
node=128 budgets. Deep/cyclic trig subtrees and a 129-node tree are rejected;
a 127-node tree passes. Runtime division-by-zero, sqrt domain and overflow
checks remain in the existing evaluator; type inference alone cannot prove
value ranges or nonzero divisors. It does not convert unit scales; H-A needs
an explicit policy for physical, board, degree and tick conversions. No new
expression operations, protocol validators, schema or wire semantics changed.

Graph traversal is dependency-first deterministic DFS: every declared dependency
precedes its consumer, with input/dependency enumeration order breaking ties.
An independently evaluated diamond yields total=14 from input=3, left=2*input,
right=input+5; reverse-listed inputs still evaluate once in valid order.
Missing graph keys and duplicate nodes now fail rather than disappear. Callback
failures and malformed results become structured failures. At most 512 nodes,
0..128 edges per node (default32); recursion/work are therefore bounded, with
512-deep reverse traversal tested. Cycles preserve the explicit cycle path;
noncycle failures include `reason` so limit/unknown-key errors are distinguishable.
No topological sort is itself a value evaluator or a solver for cyclic systems.

## Verification and remaining work

Focused baseline (before changes):
`npx vitest run packages/runtime/test/circuit.test.ts packages/runtime/test/statics.test.ts packages/runtime/test/kinematics.test.ts packages/runtime/test/path-morph.test.ts packages/protocol/test/types.test.ts`
— EXIT 0, 5 files,125 tests passed (611 ms).

After each bounded library change, its focused tests and `npm run typecheck`,
`npm run lint`, `npm run audit` were run. All exited 0. Circuit was also tested
with statics because statics depends on its linear solver. Final combined command:

```text
npx vitest run packages/runtime/test/circuit.test.ts packages/runtime/test/statics.test.ts packages/runtime/test/kinematics.test.ts packages/runtime/test/path-morph.test.ts packages/protocol/test/types.test.ts packages/runtime/test/c01-expr.test.ts packages/runtime/test/integrator.test.ts
```

Actual output: **EXIT 0; Test Files 7 passed (7); Tests 221 passed (221)**;
duration 2.29 s, test time 622 ms. Environment: Windows, Node v22.23.1/npm12.1.0.

| Suite | Passing tests |
|---|---|
| circuit | 39 |
| statics | 30 |
| kinematics | 28 |
| path morph / flow | 27 |
| typed units / DAG | 27 |
| numeric expression references | 5 |
| existing integrator regressions | 65 |

| Command | Actual final result |
|---|---|
| `npm run typecheck` | EXIT 0; `tsc -b && tsc -p tsconfig.test.json`, no diagnostics |
| `npm run lint` | EXIT 0; `eslint .`, no diagnostics |
| `npm run audit` | EXIT 0; Boundary audit PASSED,9 packages: angular-adapter,authoring,codec,player,protocol,runtime,test-fixtures,build-tools,caretaker |
| `git diff --check` | EXIT 0; only pre-existing PROGRESS.md CRLF-to-LF warning |
| Compare `git ls-files --stage` with saved initial listing | Exact match: existing staged work preserved |
| `npm run check` | **NOT RUN**; deferred by owner until overall final verification |

**H-B standalone reviews: complete/PASS within the explicitly bounded models.**
This includes the earlier independently reviewed integrator, whose historical
27/65-test results and 17-failure loopback full-check baseline are unchanged.
It does not certify all Vession 9+ tasks, accurate behavior outside the stated
models or a production release. No lesson, opcode, capability, schema, golden,
`simulation.ts` or playback evaluator arithmetic was changed by this follow-up.
Protocol changes are confined to the standalone metadata/inference helper and
its tests; existing lesson bytes and rendering paths are untouched.

The overall 9+ upgrade remains **PARTIAL**. H-A implementation remains blocked.
**Exact next task:** write the H-A prerequisite design that decides the accepted
drag error/step policy under the work ceiling and physical-to-board mapping,
including velocity/stiffness precision, degree/tenths and tick/ms conversions.
Then design the separate additive wire/validator ADR before wiring any solver.
No approval question is required just to prepare that design; commits/deployment
and release approval remain the owner's decisions.

NOT RUN: full repository check; mounted-player solver integration; browser,
touch/stylus, screen-reader/device checks; cross-engine numerical repeatability;
new performance/heap profiling for these five modules; qualified teaching review;
other H-C..H-J tasks; release verification. They are separate evidence gates,
not substitutes for the analytic references used here. No subject score is assigned.
