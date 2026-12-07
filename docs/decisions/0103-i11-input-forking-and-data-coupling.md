# 0103 — I11: input forking, checkpoint bounds and coupling built from data (experimental)

**Change.** In `world/coordinator.ts`: seeking alters no history; a user input accepted after a move back drops the old branch's later user
inputs and keeps authored events; one tick applies authored events first, then user inputs. Checkpoints are also taken at ownership changes,
capped at 64, thinned (tick 0 never evicted) and validated against the event history up to their tick. `world/coupling.ts` builds rigid,
articulated and optional cloth coupling (A -> B -> C) from a data declaration, with no host adapter code.

**Why.** Owner (KAI) decisions of 2026-12-07.

**Wire, version, capability.** None. `vession.coupling1` is an in-memory declaration, not a lesson asset. Carrying it in `.ves` needs a
versioned, capability-gated asset kind owned by core.

**Limits.** I11 stays PARTIAL: canonical playback cannot yet declare coupling. One-way only; arms follow a rigid body's position, not its
rotation; an unreachable target stops the tick.

**Evidence.** `packages/runtime/test/world-coupling.test.ts`. **NOT RUN.** Browser, devices, human review.
