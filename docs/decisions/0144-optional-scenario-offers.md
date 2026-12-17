# 0144. Optional scenario offers (OFFER opcode, capability branchoffer1)

Status: accepted (experimental), 2026-12-18. Governs Teacher V3 optional scenarios.

## What changed
- New opcode `OFFER` (0x2a): `[offerId, targetSceneId, label 1..4, windowTicks, maxVisits 1..3]`, capability `branchoffer1` (depends on `branches`).
- Validator: main scene only; unique id; window inside the scene and non-overlapping; no blocking question or INTERACT inside a window; target is off-playlist and holds no BRANCH, OFFER or blocking question.
- Runtime: `PlaybackController.startOffer` reuses the branch machinery (frozen main frame, branch clock, visit counts). Offers return to PLAYING or PAUSED/READY as they were; wrong-answer branches are unchanged.
- Player: top-right button in the window, close x, bottom-right Continue, example progress, Escape, seek disabled inside, `offer` client event. Reserved rows exist only in lessons that contain an OFFER.
- Authoring: `OFFER` event in schema 1 (`offer, scene, label, window, maxVisits`). Teacher site: a second reply (`coachScenarioVersion` 1, bound by `baseRequestId` and `baseDigest`) is merged into ONE compiled source by `apps/site/scenario.mjs`.
- Subtitle default travels as the source reference `vession:captions=off` (no wire change; older players ignore it and show captions as before).

## Why
The wrong-answer branch is tied to a question; offers are optional, student-initiated and need exact restoration.

## Compatibility
Old players refuse the unknown opcode or the missing capability (`UNSUPPORTED_VERSION` / `UNSUPPORTED_CAPABILITY`). Goldens and existing opcodes are unchanged.

## NOT RUN
Touch, stylus, physical devices, screen readers; a real AI scenario reply; owner approval of Teacher 2 / Student 2 art; MP4 export of an enhanced lesson (an offer is not part of a linear video); new unit tests for the validator and controller (owed).
