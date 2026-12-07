# 0118 — AD07 manipulation on the 65-joint humanoid (experimental)

**Changed.** `tools/build/src/character/manipulation.ts` (offline authoring): hand holds on top of planted walking, provisional finger
presets clamped to the rig's joint limits, and reusable cube-turn, door-open and carry/place actions. Planner: `open-door` action and
`door` targets for reach/grasp/release; carry distance bound raised to 3 m. `cubeRecipe({ turns })` animates several faces by nesting one
`SPIN` group per turn. Demo: `tools/manipulation/build.mjs`.

**Why.** AD07 needs reusable human and robot manipulation without a second planner, solver or format.

**Wire, version, capability.** None. Existing objects and tracks only; playback is baked and needs no solver. No registry change.

**Limits.** Owner decisions (2026-12-07): 5 mm tolerance at the palm grip point; fingertip contact and anatomy unverified; motion is
kinematic (no force, balance, latch or collision); objects are released at rest; the cube solution is the inverse of a known scramble, not a
solver; a cubie may take part in at most 5 turns. Placements are tuned for this male body: another body must be re-checked. Planning
records are synthetic; new action records are private drafts.

**NOT RUN.** Devices, hardware-GPU performance, human review, female or mobile bodies, live AD03 dynamics.
