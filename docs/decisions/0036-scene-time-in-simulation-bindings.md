# ADR 0036 — Scene time in simulation bindings, and the derived simulation layer

Date: 2026-12-01
Status: Accepted
Supersedes nothing. Extends ADR 0010 (C01 simulation evaluation).
Design note: [`docs/b01-continuous-motion-design.md`](../b01-continuous-motion-design.md) (B01-a).

## Context

Continuous motion is authored as staircases of absolute `SET_GEOM` events. The bounded expression evaluator of ADR 0010 can describe such motion in closed form, but a binding has no notion of time: it changes only when a `SET_VAR`, an `INTERACT` or a reset changes a variable.

Time cannot simply be added as an operator. `recalculate()` writes bound output into `state.objects[].geom` and `.style.rotation`, which `cloneSceneState` copies into seek snapshots. A tick-dependent value written there would be captured: a snapshot taken at tick 100 and reused for tick 137 would render tick 100's geometry.

## Decision

**1. Two new expression ops.**

| Op | Name | Operands | Meaning |
|---|---|---|---|
| 12 | `SCENE_TIME` | 0 | Scene-local playback time in milli ticks, clamped to `[0, sceneDuration]` |
| 13 | `MOD` | 2 | Non-negative remainder; a positive divisor is required |

The same depth and node caps, the same milli units, and no `eval` or author-supplied code.

**2. Op 12 is accepted only in a simulation binding.** `checkExpr` takes `allowTime`, which is true only from `checkSimulations`. A graph plot expression has no clock and rejects it. `evaluateExpression` takes `timeMilli` as an optional third argument. Where it is absent, op 12 raises `ExpressionError` rather than defaulting to zero, so no caller can evaluate against an implied clock by accident.

**3. Bound output splits into two layers.**

- *Persistent* (unchanged): `SimulationState.values` holds authored initials, `SET_VAR` and student input. It is replayed by the reducer and cloned into snapshots. Bindings that do not read scene time keep writing into `object.geom` exactly as before.
- *Derived* (new): `sampleSimulations(state, tick)` evaluates every binding that reads scene time, over the persistent geometry, and returns an overlay map. It mutates nothing. `buildRenderPlan` computes it once per plan and `sampleObject` applies it **before** tracks, so an authored `ANIMATE` still wins over a time-driven binding on the same property.

Time-dependence is detected statically by `readsSceneTime(expr)`, both in the reducer, which skips such bindings, and in capability derivation.

**4. Capability `motion2`** is derived when any binding reads scene time. A player built before this change would freeze the object, so such a lesson must not negotiate as playable there. A simulation with no time-dependent binding still declares `simulations` alone. `motion2` is the umbrella for all of B01.

**5. A failed derived evaluation is skipped, not recorded.** `state.simulationError` is persistent, and sampling must not write to state. An unevaluable time-driven binding leaves its object at the persistent geometry for that frame. Authoring-time validation is where such an expression is caught.

## Consequences

- Seek needs no new reconstruction logic. Persistent values come from replay, time comes from the tick argument, and the derived layer is a pure function of the two.
- No snapshot can contain a tick-dependent value.
- No existing lesson changes; none reads scene time.
- No opcode, style flag, palette or section layout changed. Ops 12 and 13 are unknown to older players, hence the capability string.
- The derived layer is written as a general overlay. C03 (projected assemblies) will reuse it for orientation.

## Alternatives rejected

Re-running `recalculate()` every frame (tick-dependent snapshots, state writes in render); a `driver` field on variables (a second motion vocabulary); wall-clock time (not deterministic or seekable).

## Verification

The scene-time, expression and simulation-end runtime tests pass, and the TypeScript check passes. **NOT RUN:** browser rendering of a reauthored lesson, since no lesson uses op 12 yet.
