# ADR 0010: C01 simulation evaluation

## Status

Accepted for the current implementation.

## Context

The protocol already defines a bounded expression AST, variable limits and binding validation. C01 makes those validated inputs visible as deterministic geometry and numeric updates, with native accessible controls.

## Decision

- Evaluate AST operations 0–11 directly, with no dynamic code. Values are milli units: multiply and divide preserve scale, square root and trig return milli values, and trig arguments are milli degrees. Results round to the nearest integer milli value.
- On activation, snapshot each bound object's base geometry and rotation. Recompute bindings from those baselines in stable lesson order. **Stage every result and validate** integer, coordinate and positive-size constraints before committing any geometry, rotation or variable. A domain or range error leaves previous values intact and shows an accessible status message.
- Clamp and snap player input to the authored range and step. Native range controls support keyboard input. Policy 1 pauses on activation and requires Continue. Policy 2 pauses on the learner's first change. Policy 0 is read-only.
- Graph AST series use the authored positive x step, with at most 1,024 samples per series. Invalid samples break the line into segments.
- The wire format and protocol version are unchanged. The existing validator remains the source of shape, reference and activation checks.

## Amendment: geometry after SIM_END (owner decision, 2026-11-25)

Spec 05 §4 allows either restore or freeze. The owner chose: **bound objects keep their last simulated value.**

- Without reset, geometry freezes at the last simulated value.
- With reset, variables return to their authored initial values first, and geometry freezes at what those produce. It does not roll back to the pre-simulation geometry.
- The object is then released: later `SET_GEOM` applies normally, and a later `SIM_START` takes its baseline from the frozen geometry.
- Authors who want the original geometry back say so with `SET_GEOM`.

Pinned by `packages/runtime/test/sim-end.test.ts`.

## Consequences

Replay evaluates simulations as well as user controls. No network or authored executable content is introduced. The comprehensive Phase C gate remains later work.

## Verification

Focused C01 tests and typecheck passed. The full repository check and the Phase B and C gates were NOT RUN.
