# ADR 0089 — Deterministic rig, retarget and IK in the runtime (I06/I07)

Status: accepted, experimental. Date 2026-12-06. Owner decision (2026-12-06): IK and retargeting are solved deterministically in `packages/runtime`
(DOM-free, a pure function of the tick, identical after any seek); Three.js in `@vession/gpu3d` only draws the resulting bone transforms; no CCDIK or other pose
logic in gpu3d; the vector fallback shows the same pose; `SkeletonUtils` cloning stays as it is.

## Decision
- New modules under `@vession/runtime/world` (never the barrel): `rig.ts` (semantic `RigSpec`, validation, forward kinematics, joint limits, role-keyed clips,
  shortest-arc blending, rest-aligned retargeting), `ik.ts` (analytic two-bone with pole vector and elbow-flex limit, bounded CCD with per-joint clamps) and
  `grasp.ts` (reach/grasp tasks as a phase schedule, report per tick). An `articulatedAdapter` exposes them as an `ArticulatedAdapter` (analytic mode: no state, seek is re-evaluation).
- A pose is a local rotation DELTA from the rest pose per bone (identity = neutral pose), plus an optional root translation. Retargeting maps by semantic role through the
  world-aligned rest orientation of each bone, so differing rest axes and limb lengths are handled; root translation is scaled by the hip-height ratio and root motion is
  either `in-place` or `extract` (never both).
- Unreachable targets are reported (`reachable: false`, residual, policy `clamp` | `fail` | `release`); bones are never stretched. Limits are enforced and violations are logged.
- Bone transforms are numbers (`Transform`), keyed `<rigId>.<boneId>`; the renderer reads committed state only (ADR 0075). Object frames come from the core
  (I02 ownership): B follows a committed object frame and never writes A state.
- Private fixtures (original procedural humanoid in two proportions, a 4-DOF robot arm, idle and reach clips) live in `tools/build/src/character/rigs.ts`
  (development only). No unlicensed mocap or model is used.

## Wire / version / capability effect
None. No opcode, MODEL version, schema, golden or registry change. Playback of a solved pose in a lesson is by existing keys (baking is I15) or by the world driver.

## Limits (declared; do not exceed)
Two-bone and CCD only: no whole-body optimisation, balance, finger physics (grip presets are authored scalars), twist control about a bone axis, or foot planting beyond
authored base poses and `extract`/`in-place` root policy. Rig-to-rig transfer is by role and is not claimed for arbitrary anatomy.
NOT RUN / NOT DONE: gpu3d and vector drawing of solved bone transforms from the world path, baking into a playable lesson, visual review, devices, `npm run check`.

## Owed
Vitest for rig validation, retarget, IK, limits and grasp phases; registry entry only when a capability is added (none yet).

## Completion (2026-12-07, KAI approval)
- **GPU path.** `@vession/gpu3d` gained `setBonePose(asset, pose)` (absolute local joint rotations, applied after the clip pose; the existing skin3d renderer and its schematic bone-line fallback are reused). `VessionPlayer.setBonePose` forwards it; the player now syncs the world BEFORE drawing the GPU picture so a host pose is for the same tick. No wire, opcode, schema, golden or registry change.
- **Interactions** are data (`InteractionSpec`, contract v1, `docs/interaction/human-interaction-handoff.md`): a cube hold-turn-regrip-turn-release and a two-hand valve turn, finger grip by authored preset. The hand arm is solved by wrist target with a separate swing-only hand aim.
- **Baking (I15):** `bakeInteraction` plus `rigToGlb(..., {clip})` give a portable clip played by `CLIP`.
- **Verified:** `tools/build/test/human-interaction.test.ts` (22 tests), proof `i06-i07-proof.mjs`, and a real Edge run of `apps/demo/human.html` (live and baked, cube and valve, seeks repeat). NOT RUN: touch, phone, screen reader, speed, human visual review, a real-model GLB.
- **Deferred to Advanced:** finger physics, balance, foot planting.
