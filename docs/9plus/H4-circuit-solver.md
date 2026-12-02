# H4 — Educational circuit solver

Implements the H4 primitives in [`HIGH-MODEL-HANDOFF.md`](HIGH-MODEL-HANDOFF.md).
Same wire-neutral pattern as H1–H3. Not SPICE: this module solves the small
DC and first-order-transient cases a class-9 lesson needs, refuses complex
cases rather than guessing, and raises readable `CircuitError`s instead of
returning NaN.

## What landed

[`packages/runtime/src/circuit.ts`](../../packages/runtime/src/circuit.ts) —
pure, DOM-free, deterministic:

**Modified Nodal Analysis (DC)**
- `solveDC(components)` — resistors, voltage sources, current sources,
  switches. Returns `{nodeVoltages, branchCurrents, warnings}`.
- `solveLinear(A, b)` — Gaussian elimination with partial pivoting, pivot
  tolerance `1e-12`. Deterministic: ties broken by row index. Raises
  `CircuitError('singular matrix')` on degenerate systems.
- `kclResiduals(components, solution)` — per-node KCL residual for the
  acceptance tests. Max residual under a declared tolerance is the KCL
  acceptance.

**RC step response (closed form)**
- `rcStep({R, C, V, V0})` returns a sampler for
  `V_C(t) = V_f + (V_0 − V_f)·exp(−t/τ)`, τ = RC.
- `rcTimeConstant(R, C)` = `R·C`.

**AC phasor (single-branch series RLC at one ω)**
- `acSeriesRLC({R, L, C, ω})` → `{impedanceMagnitudeOhms, phaseRadians, reactanceOhms}`.
- `resonantOmega(L, C)` = `1/√(LC)`.

**Topology validation (before MNA runs)**
- Empty netlist, missing ground, self-shorts, non-positive resistors, too
  many nodes / components (MAX_NODES=32, MAX_COMPONENTS=64) → readable error.
- Floating subgraphs (a node unreachable from ground through closed
  components) → `CircuitError` with the offending node id.

**Conventional current direction**
- A branch current `i` is positive when it flows from the component's
  `from` to `to`. KCL: sum of currents flowing OUT equals zero.
- The acceptance test verifies this: in a series pair, I_R1 and I_R2
  carry the same positive value.

## Tests

[`packages/runtime/test/circuit.test.ts`](../../packages/runtime/test/circuit.test.ts)
— 31/31 pass.

**DC networks (the three named in the handoff)**
- **Series** — 10 V → 100 Ω → 200 Ω → GND. Hand-solved: V(mid) = 10·200/300.
  KCL residuals at every node under 1e-6.
- **Parallel** — 10 V → (100 Ω || 200 Ω). Branch currents 0.1 A and 0.05 A;
  V = 10 V on both resistors. KCL at the live node under 1e-6.
- **Wheatstone bridge (balanced)** — 100/100/200/200 arms, 1 MΩ galvanometer
  between midpoints. V(mid1) = V(mid2) = 5 V; galvanometer current under
  1e-6 A; every-node KCL residual under 1e-6.

**Switches and current sources**
- Open switch isolates a branch; solver confirms the expected voltage
  divider (5·1000/1100).
- Current source into a 50 Ω resistor gives V = I·R = 100 V.

**Error cases (all raise `CircuitError`, no NaN)**
- Empty netlist, no ground, self-shorts, non-positive resistor, floating
  subgraph, short-circuited voltage sources, too many nodes.

**Transient**
- τ = R·C exact.
- V_C(0) = 0 (default IC); V_C(τ)/V_f = 1 − 1/e ≈ 0.6321 to 3 decimal
  places (the pedagogical "63.2 %"); V_C(5τ) within 1 % of V_f.
- Non-zero IC: discharge to 36.8 % at τ.
- Negative t clamps to 0 (seek backward safe, no NaN).

**AC phasor**
- At resonance, reactance = 0, |Z| = R, phase = 0.
- Above resonance: phase > 0 (inductive). Below: phase < 0 (capacitive).
- ω ≤ 0 raises.

**Reservations**
- `CIRCUIT_TEMPLATE_IDS` (15–17) do not collide with existing (1–5), H1
  (6–10), or H2 (11–14).

## What did NOT land

**Runtime wire integration.** Same pattern as the prior slices:
- `SimTemplate` entries 15..17 in `packages/protocol/src/objects.ts`.
- Capability `circuit1` on `CAPABILITIES`, derived from use.
- `docs/decisions/0048-circuit-templates.md` — ADR covering the netlist
  schema on the wire, how component values map to authoring units
  (ohms, farads, henries as plain SI doubles — same as this module),
  and which lesson visuals each template drives (node voltages → label
  text, branch currents → arrow lengths, impedance → a complex-plane
  dot).
- Validator entries: the same topology checks this module runs, but at
  authoring time with source-position diagnostics.
- A derived-sampling pass in `render/plan.ts` that calls `solveDC` once
  per SIM_START (DC is time-independent) and `rcStep` / `acSeriesRLC`
  on every tick (both O(1) per sample).

**Non-linear components and transient integration.** Diodes, BJTs, MOSFETs,
transformers, coupled inductors, hazardous mains advice, and general
transient integration are all out of scope and will stay so. A lesson
that needs one of those must use a passive alternative and record the
gap (per AGENTS.md). Spec compliance here is deliberately narrow.

## Why this holds the spec line

- No wire change. No opcode / section / style flag / palette / golden
  touched.
- No `eval`, no `Function`, no `Math.random`, no `Date.now`. Every
  output is a pure function of the inputs.
- Pure and deterministic across runs and platforms; Gaussian elimination
  is stable for the small (≤ 32-node) networks the solver accepts and
  the partial-pivoting rule is byte-identical regardless of input
  permutation ties (we break ties by row index).
- Pairs with H3 for lesson-visible quantities: voltages as `ratio` or
  `dimensionless`, currents as `dimensionless`, time as `time-ms` when
  a transient is on a scene clock.
- Scores stay reviewer-owned. The solver says "the residual at this
  node is X"; whether that counts as a teaching pass is the reviewer's
  call.
