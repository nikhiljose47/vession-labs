# 0132 - CF03.5 motion baker and multi-character assembler (experimental)

Status: accepted for experimental use, 2026-12-12. No wire, opcode, palette, golden or schema change; no new renderer, clock or runtime code.

**What.** Build-time scripts that turn plan DATA into ordinary skinned clips and an ordinary Production:
`lessons/catalog/cf035-motion.mjs` (baker), `cf035-assemble.mjs` (worlds, actors, objects, cameras -> Production -> lesson), `build-cf035-delivery.mjs`
(bake / compose / render), `cf035-delivery-plan.mjs` and `cf035-story-b-plan.mjs` (two stories as data), `build-cf035-branch.mjs` (obstacle asset).
The baker reuses the CF02.5 tools (`openRig`, two-bone IK, surfaces, `write`) and the CF02.5 emotion table. It adds: route walking with the actor's own
clip as the gait (stride phase locked to distance, so feet do not slide), a stride-phase choice that keeps planted feet off an obstacle plus a foot lift
(step-over), grips (sides / underneath / lid press / lid slide) with a contact-fitting loop that moves the hand until fingers and palm are 0 to 6 mm from the
box, a knock gesture, look-at, emotes, object poses blended between holders (handover) and emitted as ordinary MOVE/ROTATE tracks. One baked clip set per actor
is played by ordinary CLIP tracks. Nothing is story-specific: both films use the same code and differ only in data.

**Playback limits found and respected (not changed).** A clip may not exceed 120 s and a model may hold 400 000 keyframes: one actor timeline is written as
several clips of one file, and joints whose translation never leaves rest get no translation channel (`write(..., { prune, append })`, additive options of the
CF02.5 writer). The 60 MB asset budget is met by writing Priya only for the stretch where she appears.

**Capability effect.** `knowledge/story-capabilities.json`: knock, carry-parcel, pack-parcel, step-over, hand-over, joy-reaction are `experimental` (stills and
clips viewed by the author at 1080p; no person has approved them); street is `visually-verified`; open-door stays `missing`.

**Limits.** Box-shaped objects only; step-over on straight paths; handover with the two characters face to face; the parcel never opens; doors never open; turns
happen in place (feet do not step); no footstep or knock audio; films are silent. Contact is measured in the baker (see the run report), not by a physics engine.
Characters use the VRoid skeleton of the CF02 Maya rig. Touch, devices and a human review of motion quality are NOT RUN.

**Owed.** Human viewing of the films; listening/sound design; a device run; wider characters than the VRoid rig.
