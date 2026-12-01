# ADR 0036 — Scene time in simulation bindings, and the derived simulation layer

Date: 2026-12-01
Status: Accepted
Supersedes nothing. Extends ADR 0010 (C01 simulation evaluation).
Design note: [`docs/b01-continuous-motion-design.md`](../b01-continuous-motion-design.md) (B01-a).

## Context

Continuous motion is currently authored as a staircase of absolute `SET_GEOM` events — 156 of 220
events in `immersive-05-two-link-robot-arm`, 165 of 226 in `immersive-07-piston-ideal-gas-pressure`
(counted, 2026-12-01). The bounded expression evaluator of ADR 0010 can already describe such motion
in closed form, but it has no notion of time: a binding can only change when a `SET_VAR`, an
`INTERACT` or a reset changes a variable.

Adding time to it is not just a new operator. `recalculate()` in `packages/runtime/src/simulation.ts`
writes bound output into `state.objects[].geom` and `.style.rotation` — persistent scene state that
`cloneSceneState` copies into seek snapshots. A tick-dependent value written there would be captured
by a snapshot: a snapshot taken at tick 100 and reused as the base for tick 137 would render tick
100's geometry, and seek would disagree with playback.

## Decision

**1. Two new expression ops.**

| Op | Name | Operands | Meaning |
|---|---|---|---|
| 12 | `SCENE_TIME` | 0 | Scene-local playback time in milli ticks, clamped to `[0, sceneDuration]` |
| 13 | `MOD` | 2 | Non-negative remainder; a positive divisor is required |

Op 12 makes a sawtooth or a ramp expressible; op 13 bounds it into a period without a loop
construct, and ops 7/8 (`sin`/`cos`) already give oscillation. No other language change: the same
depth and node caps, the same milli units, no eval, no author-supplied code.

**2. Op 12 is accepted only in a simulation binding.** `checkExpr` takes `allowTime`, true only from
`checkSimulations`. A graph plot expression (`validate/geometry.ts`) has no clock and rejects it at
validation. `evaluateExpression` takes `timeMilli` as an optional third argument; where it is absent,
op 12 raises `ExpressionError` rather than defaulting to zero, so no caller can evaluate a
time-dependent binding against an implied clock by accident.

**3. Bound output splits into two layers.**

* *Persistent* (unchanged): `SimulationState.values` — authored initials, `SET_VAR`, student input.
  Replayed by the reducer, cloned into snapshots. Bindings that do not read scene time keep writing
  into `object.geom` exactly as before.
* *Derived* (new): `sampleSimulations(state, tick)` evaluates every binding that reads scene time, on
  top of the persistent geometry, and returns an overlay map. It mutates nothing. `buildRenderPlan`
  computes it once per plan and passes it to `sampleObject`, which applies it **before** tracks — so
  an authored `ANIMATE` still wins over a time-driven binding on the same property.

Time-dependence is detected statically by `readsSceneTime(expr)` (op 12 anywhere in the AST), both in
the reducer, which skips such bindings, and in capability derivation.

**4. Capability `motion2`.** Derived when any binding reads scene time. A player built before this
change would raise an expression error and freeze the object at its baseline, so the lesson must not
negotiate as playable there. A simulation with no time-dependent binding still declares `simulations`
alone and plays anywhere. `motion2` is the umbrella for all of B01; B01-b and B01-c extend it rather
than adding further strings.

**5. A failed derived evaluation is skipped, not recorded.** `state.simulationError` is persistent and
sampling must not write to state, so an unevaluable time-driven binding leaves that object at its
persistent geometry for that frame. Authoring-time validation is where such an expression is caught.

## Consequences

* Seek needs no new reconstruction logic. Persistent values come from replay, time comes from the
  tick argument, and the derived layer is a pure function of the two — which is why `sampleObject`
  at a fractional tick and a seek to that tick give the same frame by construction.
* No snapshot can contain a tick-dependent value, so the snapshot budget and cache are unaffected.
* No existing lesson changes: no current binding reads scene time, so every existing simulation takes
  the unchanged persistent path and compiles to the same bytes.
* Wire compatibility: no opcode, style flag, palette or section layout changed. The expression AST
  gains two ops, which an older player rejects as unknown — hence the capability string.
* The same derived layer is what C03 (projected assemblies) will need for orientation; it is deliberately
  written as a general overlay rather than something specific to geometry.

## Alternatives rejected

* **Re-run `recalculate()` every frame.** Makes snapshot contents tick-dependent, breaks seek, and puts
  a state write in the render path.
* **A `driver` field on a simulation variable** (period, phase, mode). More wire surface than two AST
  ops, and it would have introduced a second motion vocabulary beside the expression language.
* **Wall-clock time.** Not deterministic, not seekable; the brief and spec 05 both require lesson time.

## Verification

`npx vitest run packages/runtime/test/{b01-scene-time,c01-expr,sim-end}.test.ts` — PASS (12 tests),
plus `npx tsc -p tsconfig.json --noEmit` — PASS. Full `npm run check`: see the task report.
Rendered-in-a-browser confirmation of a reauthored lesson: **NOT RUN** — no lesson uses op 12 yet.
