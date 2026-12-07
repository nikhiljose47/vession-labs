# 0108 — Offline motion capture to draft clips (AD08)

**Status:** experimental, local only; not approved. **Date:** 2026-12-07.

## What changed
`tools/capture/` (contributor tool, never shipped): `extract.py` (MediaPipe pose, optional hand points) writes
`vession.landmarks/1` with source digest, rights, tool and model version, fps and coordinate convention; `capture.mjs` gates
confidence, fills short gaps, smooths, applies manual corrections (drop, rotate, mirror, ground), retargets by semantic role to
`humanoid-ubc65`, and writes a role-keyed clip, a skinned preview GLB, a contact sheet, a preview lesson and a private DRAFT record.

    python -m venv local/capture/venv && local/capture/venv/Scripts/pip install -r tools/capture/requirements.txt
    # models: storage.googleapis.com/mediapipe-models (pose_landmarker_full, hand_landmarker, float16/1) into local/capture/
    local/capture/venv/Scripts/python -I tools/capture/extract.py VIDEO RIGHTS.json local/capture/x.landmarks.json
    node tools/capture/capture.mjs clip local/capture/x.landmarks.json NAME [--corrections FILE]

## Rights
The Pose model card (BlazePose GHUM 3D) states Apache License 2.0; identity recognition and surveillance are out of its scope.
The hand model's Apache-2.0 was read only from a Hugging Face mirror of Google's card. Real proof clip: Wikimedia Commons
"Squat - exercise demonstration video" by FitnessScape, CC BY 3.0; no consent from the person is recorded, so no training use.
Videos stay in git-ignored `local/`.

## Wire, version and capability effect
None. Playback uses the existing `skin3d` `MODEL` version 3 and `CLIP` track. No camera or model loads in any player route.

## Limits
Estimated landmarks, depth not metric; limb twist and fingers not retargeted; in place only; the preview body is box limbs, not
the licensed humanoid mesh (not present on this machine); joint clamps are authoring limits, not anatomy. `rig-map.json` aliases
the pre-AD05 role names and the aliases should be removed after AD05 merges.

## NOT RUN
Human review of the motion, hand retargeting, integration with AD05, devices. The `--demo-review` publish is automated on a
throwaway store and is not a review.
