# ADR 0075 — World state and cross-engine coupling (F05)

**Status:** implemented, experimental, uncommitted. **Date:** 2026-12-06.

## What changed
The core is `packages/runtime/src/world/` (`contract.ts` = former `world.ts` plus the F04 contract part of `adapters.ts`; `coordinator.ts`; `driver.ts`), exported as `@vession/runtime/world` and NOT from the runtime barrel. `tools/build/src/foundation/world.ts` re-exports it; `adapters.ts` keeps `AdapterHost`, route and unavailable/mock adapters; proofs are in `world-proof.ts`. One implementation, no copy:
- Conventions: right-handed, +Y up, +Z object-forward, m/kg/s/rad, quaternion order `xyzw`, gravity (0,-9.81,0). Unit crossings use
  `unitBoundary(scale)`; there is no global metres-to-pixels ratio.
- `WorldGraph`: parent-relative local transforms, derived world transforms, flat records load as roots, missing parents and cycles
  rejected, depth <= 32, <= `MAX_OBJECTS`; reparent only by explicit event, world pose preserved by default.
- `Ownership`: per-node, per-field (`pose`, `skeleton`, `deformation`); `hierarchy` is always coordinator-owned; conflicting claims
  and family/field mismatches rejected; transfer is a coordinator event.
- `WorldCoordinator`: events -> authored targets -> dependency order -> adapters -> one anchor constraint pass -> validate -> atomic
  commit. One-way dependencies (`reads` passed as step input), dependency cycles rejected at construction, unsupported constraint
  kinds (`contact`, `joint-limit`) rejected.
- Seeking: no clock of its own (the host supplies integer ticks, i.e. `PlaybackController`). Checkpoints every 1 s of ticks
  (default 60 Hz), tick-0 baseline permanent, bytes bounded; replay and catch-up bounded and explicit; snapshots carry version, seed,
  asset revisions, ownership, inputs, hierarchy and adapter snapshots; non-deterministic or step-less stateful adapters fail seek.
- Interfaces only: `WorldRegion`, `Fidelity`, `identityLost`. Contract-only `HUMAN_RUBIK_CONTRACT`, status UNSUPPORTED.

## Runtime integration (2026-12-06, experimental)
- `PlayerOptions.loadWorld` (host opt-in, like `loadGpu`, ADR 0065) and `onWorld`. The player calls `driver.sync(controller tick)` from `draw()`, so
  frames, seeks and restarts all go through the existing PlaybackController clock; the driver advances <= 8 ticks, otherwise seeks. No timer.
- `createRotationDriver()` is the one demonstration (analytic rotation, anchor, derived tag). Demo: `?world=1`.
- Audit exception (narrowest): `tools/quality/check-boundaries.mjs` `SUBPATH_ONLY` lets build-tools import exactly `@vession/runtime/world`
  (declared dependency, lockfile updated). Runtime never imports build-tools. No existing permitted path reached the runtime.

## Wire / version / capability effect
None. No opcode, lesson, golden, schema or capability-registry change; build tooling only.

## Limits
Only the analytic rigid rotation adapter is real; stateful seeking is exercised with a labelled mock. No iterative or two-way
solver, no contact, no articulated or deformable playback, no streaming. Adapter outputs are world-space; a parented node written by
an adapter needs an `anchor` intent. Not native lesson-driven support: the host must pass `loadWorld`; lessons cannot request it. Pause, destroy, `<vession-player>` element, touch and devices NOT RUN. Unit tests are owed.

## Verification
`npm run vession -- foundation world-proof`: 29 checks PASS. `tsc -b` clean, `npm run audit` PASS. Headless Chrome on the demo: no world request without the option; with `?world=1` seek, away-and-back, restart and live playback PASS. `npm run check`, lint, devices: NOT RUN.
