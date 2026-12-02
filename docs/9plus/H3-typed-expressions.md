# H3 — Typed variables, unit arithmetic, bounded expression DAG

Implements the H3 primitives called out in
[`HIGH-MODEL-HANDOFF.md`](HIGH-MODEL-HANDOFF.md): typed numeric variables with
units, deterministic evaluation order, finite arithmetic, and cycle detection,
all as an **additive, wire-neutral** module. The 14 expression ops are
unchanged; this layer sits beside them.

## What landed

[`packages/protocol/src/types.ts`](../../packages/protocol/src/types.ts) — a
pure module exporting:

- `UNITS` — a bounded enum of the ten units every known authored simulation
  needs (`length-mm`, `time-ms`, `angle-tenths`, `velocity-mm-per-ms`,
  `acceleration-mm-per-ms2`, `frequency-hz`, `ratio`, `count`, `angle-deg`,
  `dimensionless`). A unit is a plain string, so new entries do not renumber
  the old ones and an unknown unit is reported rather than silently accepted.
- `PROPERTY_EXPECTED_UNITS` — the expected unit for each bindable property
  (`X/Y/RADIUS/...` → `length-mm`, `ROTATION_TENTHS` → `angle-tenths`, etc.).
  Lets a validator check a binding's expression without inspecting the target
  object type.
- `combineAdd / combineMul / combineDiv` — the unit arithmetic rules. Add and
  subtract need matching units; multiply and divide follow the usual
  dimensional analysis (`length / time = velocity`, `velocity / time =
  acceleration`, `length * frequency = velocity`, …). Everything else that is
  not in the table is reported as a mismatch rather than approximated.
- `inferExpressionUnit(expr, variableUnits)` — walks a protocol expression
  tree and returns `{ok: true, unit}` or `{ok: false, reason}`. Shares the
  depth-16 / 128-node bounds with `evaluateExpression`, so any expression that
  evaluates safely also type-checks in bounded time. Trig is defined to return
  `ratio` (its argument is degrees, result 0..1000 milli); `SCENE_TIME` is
  `time-ms`; `sqrt` is defined only for `length-mm` / `dimensionless` /
  `ratio`.
- `topologicalOrder(nodes, dependenciesOf, maxEdgesPerNode?)` — a
  general-purpose bounded cycle detector / topological sort over arbitrary
  keys. Deterministic (input order breaks ties); reports one offending cycle
  by its walk order; charges the per-node work budget; refuses a node whose
  out-degree exceeds the cap (a pathological input cannot hang the
  validator). H1 (integrator), H2 (joint chains), H4 (circuit topology) and
  H5 (truss topology) all need this primitive; it ships now once.

Tests: [`packages/protocol/test/types.test.ts`](../../packages/protocol/test/types.test.ts) —
23 vitest cases cover units, combinators, inference over every op, structural
bounds, and DAG determinism / cycle shapes / edge-cap refusal.

`npm run check` passes with the new module.

## What did NOT land in this slice

**Hoisting `unit` onto the wire** (into `IrSimVariable`, say). That is the
real wire change the handoff gestures at. It requires:

- an ADR under `docs/decisions/0046-typed-variables.md`
- a new capability name (candidate: `types1`), appended to `CAPABILITIES`
- a codec extension — the simplest additive encoding is an optional trailing
  `unitStringId` slot on each variable tuple; absent means `dimensionless`
- validator derivation of `types1` from any non-dimensionless unit
- a golden regeneration decision for existing fixtures, which will now carry
  an absent unit field (benign if the codec reads a trailing absent slot as
  dimensionless; byte-level if it does not)
- real-browser verification that nothing shifts in the manifest

That change is deliberately held: it touches goldens and needs owner sign-off.
This slice gives the inference and DAG primitives their first users (H1–H5)
without committing to the wire shape, so the two decisions do not have to
land together.

**Derived variables** (`v := f(w, x)` lowered to `SET_VAR` at tick 0 in
topological order). Also wire-adjacent. The `topologicalOrder` primitive is
in place; the authoring-source extension and lowering step is not. Owner
can decide the shape and the compiler change separately.

**Chart / gauge point-sampling bound.** The handoff asks for "chart/gauge
bindings sample a bounded number of points." The current `graphElement` in
[`packages/runtime/src/render/elements.ts`](../../packages/runtime/src/render/elements.ts)
already samples at most 1024 strided points per series
(`rawCount <= 1_000_000`, `stride = max(1, ceil((rawCount - 1) / 1023))`),
so the bound exists. It is not yet linked to the new unit inference — a
future step would use `inferExpressionUnit` on the series expression to
reject a type mismatch at authoring time.

## How a reviewer uses this

```ts
import { inferExpressionUnit, PROPERTY_EXPECTED_UNITS, topologicalOrder } from '@vession/protocol';

// Example: check a binding's expression against its target's expected unit.
const variableUnits = new Map([[1, 'length-mm'], [2, 'time-ms']] as const);
const r = inferExpressionUnit(binding.expr, variableUnits);
if (!r.ok) report('expression', r.reason);
else if (r.unit !== PROPERTY_EXPECTED_UNITS[binding.propertyId]) {
  report('binding', `expected ${PROPERTY_EXPECTED_UNITS[binding.propertyId]}, got ${r.unit}`);
}
```

```ts
// Example: order derived variables before SET_VAR lowering.
const order = topologicalOrder(vars, (v) => dependencies(v));
if (!order.ok) report('cycle', `derived variables form a cycle: ${order.cycle.join(' -> ')}`);
```

## Why this holds the spec line

- No wire change. No opcode, section, style flag, palette or golden changed.
- No `eval`, no `Function`, no arbitrary expressions. The unit inference is a
  bounded recursive walk over the same tree `evaluateExpression` walks, with
  the same caps.
- Pure and deterministic: identical input gives identical output across runs
  and platforms (input order fixes the DAG tie-break).
- Scores stay reviewer-owned. This module says mismatch / no-mismatch; it
  never grades a lesson.
