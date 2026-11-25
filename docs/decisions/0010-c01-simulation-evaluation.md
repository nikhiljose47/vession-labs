# ADR 0010: C01 simulation evaluation

## Status

Accepted for the current implementation.

## Context

The protocol already defines a bounded expression AST, simulation variable limits, bindable
properties and validation for activation, object references and authored `SET_VAR` values. The
runtime previously retained simulation variables without evaluating their bindings. C01 needs
to make those validated inputs visible as deterministic geometry and numeric updates, and give
learners native accessible controls.

## Decision

- Evaluate AST operations 0–11 directly with no dynamic code. Inputs and outputs use milli
  units; multiplication/division preserve that scale, square root and trig return milli values,
  and trig arguments are degrees expressed in milli degrees. Results are rounded to the nearest
  integer milli value.
- On activation, snapshot each bound object's base geometry and rotation. Recompute active
  bindings from those baselines in stable lesson order. Stage every result and validate integer,
  coordinate and positive-size constraints before committing any geometry, rotation or variable
  value. A domain/range error leaves the previous visual and variable values intact and is exposed
  to the player as an accessible status message.
- Clamp and snap player input to the authored variable range and step. The native range control
  supports keyboard input. Policy 1 pauses when activated and requires Continue; policy 2 pauses
  when the learner first changes a value. Policy 0 remains read-only.
- Render graph AST series using the authored positive x step, with no more than 1024 samples per
  series. Invalid function samples break the line into separate segments.
- Keep the wire format and protocol version unchanged. The existing validator remains the source
  of lesson shape, reference, activation and authored event validation.

## Amendment: what geometry does after SIM_END (owner decision, 2026-11-25)

Spec 05 §4 says only that `SIM_END(reset)` "either restores initial or freezes last valid
authored state". The owner chose: **bound objects keep their last simulated value.**

- Without reset, geometry freezes at the last value the simulation produced.
- With reset, the variables return to their authored initial values first, and geometry freezes at
  what those values produce. It does not roll back to the geometry authored before the simulation:
  a circle authored with radius 200 and bound to a radius variable starting at 39 ends at 39.
- The object is released: later `SET_GEOM` and the like apply normally, and the activation
  baseline is discarded. A later `SIM_START` takes its new baseline from the frozen geometry.
- Authors who want the original geometry back after a simulation say so explicitly, with
  `SET_GEOM`, rather than relying on `SIM_END`.

This was already the reducer's behaviour; it is now a decision, pinned by
`packages/runtime/test/sim-end.test.ts`. The runtime-versus-verifier cross-check
(`agreement.test.ts`) still ignores the geometry of simulation-bound objects, because the
verifier models no simulations; that is a limit of the verifier, not of this decision.

## Consequences

The runtime now evaluates simulations during replay as well as from user controls, so snapshots
include the resulting geometry and active values. The player renders user-driven changes locally;
no network or authored executable content is introduced. Template-specific drag behavior and a
comprehensive Phase C verification gate remain later work.

## Verification performed

Focused C01 expression, reducer and graph-render tests passed (61 tests), and `npm run typecheck`
passed. The full repository check and Phase B/Phase C verification gates were not run.
