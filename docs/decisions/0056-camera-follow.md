# 0056 — Camera follow (opcode 0x22 CAMERA_FOLLOW)

- Status: accepted (initial slice). Date: 2026-12-02.
- Wire impact: additive. New opcode `CAMERA_FOLLOW = 0x22` (arity 5: region, objectId, zoomPermille, durationTicks, easing) and capability `camera2`, derived from use. `CAMERA` and `RESET_CAMERA` are unchanged; lessons not using it are byte-identical.

**What.** The camera eases from where it was (including a half-finished earlier move) to the followed object's live centre and zoom over `durationTicks`, then keeps that object centred, including while it is moved by ANIMATE or PATH_FOLLOW. Centre is the object's pivot plus its sampled translation. It is sampled from state at the tick, so a seek is exact (verified in Chromium: the followed circle stayed at offset 0 at ticks 30, 60 and 95 while 2x zoom held). Zoom is 1000..8000 like `CAMERA`; the followed object must be a root (not a group child). `RESET_CAMERA` or a later `CAMERA` ends the follow.

**Limits.** Reduced motion shows the object's start centre, with no tracking. A `CAMERA` issued during a follow starts from the object's static start centre, not its live position, so it can jump. Rotation of the followed object is ignored. Not an AI or physics camera; no smoothing or look-ahead.

**NOT RUN.** Touch and device checks; group children; 3D camera.
