# ADR 0066 — Spatial camera move and focus tracks

**Status:** local candidate, not approved for production. **Date:** 2026-12-03.

**Change.** Two new `SPATIAL_TRACK` operations; no new opcode or section. `CAMERA_MOVE` (6, target 0):
`[eyeX,eyeY,eyeZ, targetX,targetY,targetZ, lens]`. `CAMERA_FOCUS` (7, target = spatial object):
`[offsetX,offsetY,offsetZ, dirX,dirY,dirZ, distance, lens, follow]`. Units as ADR 0061. The projection stays
the scene camera's. Camera tracks, including ORBIT, may not overlap.

**Labels and cutaway.** `LABEL_PLACE` (8, instant): `[boardXPermille, boardYPermille, anchorX, anchorY, anchorZ]`,
anchor in the object's frame; capability `label3d`. `CUT` (9): `[nx,ny,nz, offsetFrom, offsetTo]`, removes
points with `n . p > offset` (world) from one object; capability `cutaway3d`. The cut is open, not capped.
The vector renderer now also honours material opacity (amends ADR 0063; no wire change).

**Compatibility.** Wire stays 1.0. A lesson using either operation derives capability `camera3d`, so a player
without it refuses it. Lessons without them compile and play as before; no golden changed.

**Rendering order.** In the DIAGRAM region 2D objects now draw above 3D in both renderers (the GPU renderer
already did). A mixed 2D/3D lesson looks different in the vector renderer. There is no 2D/3D depth interleave.

**Limits.** The 2D overlay follows the 2D board camera, not the 3D camera. Spatial labels keep off approximate
boxes of 2D text, rectangles, circles and lines only. A pinned anchor turns with its object. Vector depth limits of ADR 0063
still apply. VSI/1 cannot author the new operations.

**Owed / NOT RUN.** Tests for validation, evaluation, seek, old-player refusal and layering; full `npm run
check`; touch, devices, screen readers; human review.
