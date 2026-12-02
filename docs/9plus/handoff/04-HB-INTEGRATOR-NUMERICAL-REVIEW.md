# H-B follow-up: independent integrator accuracy and units review

## Objective

Complete the integrator portion of H-B before any solver is wired into lesson playback. Independently derive the equations, settle the physical-unit precision, correct defects in the standalone library, and add tests against independent analytic references. Do not treat the existing implementation or its tests as proof of correctness.

## Current state

- Work is on `main` with a large staged/unstaged Vession change set. A new Git worktree contains only committed files, so it will NOT automatically contain the existing solver code or the recent unstaged fixes. Before starting a concurrent worker, provide it a verified snapshot containing the staged changes, unstaged changes and untracked files, then apply that snapshot in its separate worktree. Preserve the current checkout. Return only the worker's focused changes relative to that snapshot. Do not commit merely to transfer the changes without the owner's permission.
- Relevant files: `packages/runtime/src/integrator.ts`, `packages/runtime/test/integrator.test.ts`, `docs/9plus/H1-integrator.md`, `docs/9plus/PROGRESS.md`, and H-B in `docs/9plus/handoff/02-HIGH-MODEL-TASKS.md`.
- Recent standalone fixes added a hard numeric-step limit, a drag stability bound, floor initialization checks, inelastic rest behavior, negative-gravity rejection for the pendulum, and both pendulum velocity components.
- Reported verification for those changes: 27 integrator tests, typecheck, lint and boundary audit passed. The full `npm run check` was NOT RUN by owner request; an earlier full run had 17 loopback loader/rollback failures. Do not rewrite these historical results.
- The full H-B review is still incomplete. In particular, integer `gMilliPerMs2` cannot represent Earth gravity (9.81 m/s²) accurately in the current millimetre/millisecond convention.

## Required review

1. **Write down the unit derivation first.** For every public input/output, state the physical unit and integer scale. Explicitly convert `9.81 m/s²` into the integrator's coordinate/time units and quantify the current rounding error. Choose and document a representation that can carry this value to an appropriate stated tolerance. The choice may be a finer fixed-point scale or another deterministic representation; explain its arithmetic and compatibility cost. This is a standalone library, not a wire-format task.
2. **Closed-form motion:** independently check projectile position, velocity, time of flight, range and maximum height; braking stop time and distance; spring period, position, velocity and long-horizon energy drift; pendulum period, bob position and both velocity components. Check signs and dimensional consistency, not only code-vs-code equality.
3. **Numeric motion:** compare linear-drag projectile trajectories with the analytic constant-gravity/linear-drag solution for representative weak, moderate and near-limit drag. State the error versus step size and test whether the stability guard is sufficient. For bouncing, cover impact time/velocity, restitution energy, initial contact, zero gravity, repeated impacts, and a trajectory that could hit the floor twice within one integration step. Ensure the implementation does not silently turn an elastic second impact into a resting ball.
4. **Sampling semantics and bounds:** decide what a sample requested between 10 ms integration ticks means. The returned `tMs` must not imply a position/velocity sampled at a different instant without documented semantics. Check finite sample-time validation for every sampler, duration bounds, checkpoint construction, repeated/backward seeks, and maximum work. First access to a distant checkpoint may build all prior checkpoints; document and measure that bounded cost.
5. **Numeric safety:** add bounds or safe arithmetic checks where finite integer inputs can overflow JavaScript's exact integer range or produce non-finite outputs. Invalid inputs must fail with `IntegratorError`, never return NaN/Infinity.

## Acceptance evidence

- A unit table and derivations in the implementation report, including the exact scale chosen for gravity and conversions to/from m/s².
- Independent analytic reference tests with stated tolerances. Avoid duplicating the implementation formula as the test oracle.
- Drag/bounce error and edge-case tests, including sample times not divisible by `STEP_MS` and repeated collision within one step.
- Exact deterministic repeatability for the same query order, backward seek and 30/60/144 Hz query schedules at common timestamps.
- Targeted command results for `npx vitest run packages/runtime/test/integrator.test.ts`, typecheck, lint and boundary audit. The full `npm run check` remains **NOT RUN** for this handoff unless the owner separately asks for it; preserve the 17-failure baseline as historical context.
- Update H1 and the current progress record with findings and remaining limitations. Do not mark all of H-B complete: circuits, statics, kinematics, path-morph and typed expressions still require independent review.

## Guardrails

- Do not wire the integrator into `simulation.ts`, change opcodes or capability declarations, add a `physics1` wire shape, regenerate goldens, or author a lesson. Those are H-A and need a separate design/ADR after this review.
- Do not change unrelated files or restage the owner's existing work. Do not commit, merge, push, publish or deploy.
- Preserve the existing fixed-step and deterministic-seek intent. If a unit or behavior change will affect future lesson parameters, document the migration before H-A begins.
- Treat this task as a numerical review, not a subject score. Browser/device review is not a substitute for the analytic evidence above.

## Return format

Return the worktree/branch, focused diff, unit table, independent reference derivations, error/tolerance results, exact commands and outputs, and all NOT RUN items. State explicitly whether the integrator portion of H-B passes, fails, or remains partial, and list any issue that must block H-A.
