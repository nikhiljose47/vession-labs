# 0099 — I10/I15: execute action plans through real adapters; draw particles from a recording (experimental)

**Change.** `tools/build/src/foundation/action-exec.ts` runs a planned sequence through the grasp/IK, cube-state or vehicle adapters and judges it
from solved results; plan windows are retimed to the adapter and revalidated. `evaluateEmitter` can also report each particle's spawn number.
`build-valve-spray-demo.mjs` records the I10 solver as small solids in a `deformcache1` asset, driven by the same wheel angle the hands turn.
Planner defaults changed to what the adapters execute: hand wheel 120 degrees, cube layer 180 degrees.

**Why.** Reuses the existing renderer and selective loading; playback needs no particle module, solver or planner.

**Wire, version, capability.** None.

**Limits.** An illustration, not a fluid model. At most 10 s per recording, so the demo uses two scenes. The spray takes the object's material.
No live particle input. Only the valve, cube, abstract cube and vehicle sequences have executors; others are refused. The cube is a prepared
two-turn scramble, not a solver. A free rigid body carried in a hand is not demonstrated.

**Evidence.** `tools/build/test/action-exec.test.ts`; build-script checks; route trace; headless software-WebGL screenshots.
**NOT RUN.** Devices, real GPU, human review.
