# Human interaction handoff (I06/I07 -> I08 and I11)

Status: experimental, ADR 0089, contract version 1. Code: `packages/runtime/src/world/{rig,ik,grasp,interact,recipes}.ts` (reached only through `@vession/runtime/world`).

## What an interaction is
`InteractionSpec` is **data** (no functions): `version`, `id`, `rig`, `objects` (object -> part -> `AnchorMotion`), `tasks` (`GraspTask[]`), `roles` (task -> `GraspRoleDef`), `outcome` (plain words for the learner).
- `AnchorMotion` is `fixed` (pos, rot) or `orbit` (centre, unit axis, rest offset, piecewise-linear `[tick, degrees]` keys, `followRot`). The keys are the same linear angle as the lesson's `SPIN` track, so the hand follows what the picture shows (tested against `cubeRecipe`).
- `GraspTask` carries effector, arm bones, object and **part** (never the object centre), role `primary|secondary`, six ordered whole ticks `start < align < contact < attach < release < end`, standoff, `gripQ`, tolerance (metres), `onUnreachable` (`clamp|fail|release`), flex limits and pole.
- `GraspRoleDef` names the finger preset (`open|flat|pinch|rim|power`, authored curl in radians) and the finger and thumb bones.

## For I08 (validation)
- `validateInteraction(rig, spec)` returns every problem; call it at the compile gate. It refuses: wrong contract version or rig; unknown object, part, bone, effector or finger bone; non-unit axis or non-increasing keys; times not whole and increasing; a tolerance outside (0, 0.1) m; the same arm or effector driven twice at once; two primaries on one object; a secondary with no covering primary.
- Not yet checked (I08 to add inside the one validator, no second call site): that anchors match real scene objects, that the rig scale can reach the anchors at all, and that two interactions do not target one object.

## For I11 (coordination)
- `attachIntents(spec)` lists the I02 transaction intents the interaction implies, sorted by tick: `{tick, kind: attach|release, task, object, part, effector, owner}`. B only **follows** the committed object frame; it never writes A. Anchor frames at a tick come from `evaluateInteraction(...).anchors`.
- `humanInteractionDriver(rig, spec, base)` has the `createDriver` shape of ADR 0075 (`sync(tick)` returns bone transforms keyed `<rig>.<bone>` plus `<object>.<part>` anchors). `articulatedAdapter` is the `ArticulatedAdapter` form (analytic: stateless, so a seek is a re-evaluation).
- Per-tick report (`GraspReport`): phase, target, achieved, error (m), reachable, withinTolerance, joint violations, ownership (`none|B-follows-A`), grip. Unreachable policy `fail` yields phase `failed` with a reason and the arm keeps its base pose.

## For I15 (baking)
`bakeInteraction(rig, spec, base, {fromTick, toTick, step})` returns absolute local rotations per joint (`rest * delta`), at most 4096 keys. `tools/build/src/character/glb.ts` `rigToGlb(spec, {clip})` writes the figure with the clip as a glTF animation, which the existing `MODEL` v3 + `CLIP` track plays (`lessons/catalog/build-human-ops-demo.mjs`). A baked lesson needs no solver and no new opcode.

## Pose presets and limits
Finger presets: open 0/0, flat 0.15/0.1, pinch 0.8/0.8, rim 1.1/0.7, power 1.4/1.0 (fingers/thumb curl). Limits that stay true: two-bone and swing-only aim; no finger physics, balance, foot planting, twist control, collision with the object body; the hand returns to the base pose between regrips; rigs are matched by role and rest orientation, not by arbitrary anatomy.
