# 0081 Skinned character playback (skin3d)

Status: accepted for experimental use, 2026-12-06 (KAI approval recorded for AM04/AM05). Not released.

## What changed
- New capability `skin3d`, derived from content: `MODEL` version 3 (`[asset, fitUm, triangles, joints]`) and `SPATIAL_TRACK` op 12 `CLIP` (`[clip, speedMilli, mode, offsetMs]`, mode 0 hold / 1 loop). No new opcode; no section change; existing lessons and goldens are unchanged (version 1 and 2 models still reject skins and animations).
- `checkSkinnedGlb` (runtime) validates one skin, joints <= 128, hierarchy, finite transforms, inverse bind matrices, four influences, joint indices and weights, clip channels (translation, rotation, scale; LINEAR or STEP), times and counts.
- The optional `@vession/gpu3d` adapter (ADR 0065) skins with Three.js; no CPU skinning, no second clock. Pose = `clipLocalTime(sceneTick)`; the mixer is never advanced by itself. Root translation is dropped at load (in place).
- Budgets: validation ceiling 128 joints; skinned profile 40 mobile / 80 desktop, above which a labelled schematic bone-line view is drawn; per scene 8 skinned models, 256 joints, shared GPU triangle budget.
- Private character library (rig profile, action library, resolver) lives in `knowledge/characters/` and `tools/build/src/character/`; the wire carries integers only.

## Why
AM04/AM05 need articulated humans and machines that play from the lesson clock and seek deterministically.

## Limits / NOT RUN
No IK, retargeting, blending, contact or grip solving. Reduced motion shows the clip start pose. Devices, touch, screen readers, mobile speed and a human review of deformation are NOT RUN. Registry/evidence edits are in this branch for core to merge (AM01 ownership rule). Full `npm run check` NOT RUN.
