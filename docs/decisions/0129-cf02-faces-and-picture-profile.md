# ADR 0129: facial shape targets in clips, and the CF02 picture profile

Status: experimental (CF02, 2026-12-11).

## What changed
- A skinned model's clip may animate `weights` of a mesh with 1 to 64 shape targets (`SKIN_LIMITS.morphTargets`). Values must be
  finite and within -1..2, one per target per key. Joint channels are checked as before.
- The opt-in host picture profile (`video --surfaces <dir>`) gained `key` (clamped), `flat` (painted unlit art: no tone mapping,
  contact shading or shadow floor), `sky` (HDR as backdrop), rounded box edges, floor and wall surface slots and one texture per map.
- The asset store accepts models up to 64 MB only when a store asks (`maxGlbBytes`); `exportPinned` writes published assets only.

## Why
Faces could not change expression, and the demonstrations needed an illustrated look and an outdoor sky.

## Effect
No opcode, wire layout, lesson schema or golden changes. A lesson using a face clip is refused by older players. The profile is
never lesson data; without it the picture is unchanged. Blender is used for asset preparation and comparison only, not as a renderer.

## Limits
One merged clip per model plays; no runtime expression control, inverse kinematics or lip sync: poses and faces are baked into the
clip. Pointer, touch and device behaviour are not involved and were not tested.
