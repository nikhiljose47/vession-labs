# ADR 0138: P01-P08 scene-plan layer connected to the four-stage Create journey

Status: accepted for experimental use, 2026-12-15. Additive; no opcode, schema, golden or wire change.

## What changed
* `scenePlan` (P01) is an authoring layer lowered by `planToLesson` to a normal `schemaVersion: 1` lesson. Recipes (P03 diagrams, P05 layered
  places and walker, P06 promo, P04 cutout figure), transitions, shadows, 2.5D layered camera and narration cues (P07) expand before checking.
  Exports use `tools/video/export.mjs` (music mixing and ducking added at export only). P02 adds a descriptor projection, an exact resolver and a
  quarantine import (`tools/assets2d-import.mjs`, status pending-approval). Node-only import checks live in `apps/site/assets2d-import.mjs`.
* P08: route `native25d` (`apps/site/sceneroute.mjs`, `journey.js`, `quick.js`, `create-capabilities.mjs`). Stage 2 reports gaps and a Workshop
  request draft; Stage 3 prompt comes from `EXPANDER_CAPABILITIES`; the reply goes through `checkScenePlan`; Stage 4 compiles and exports via the existing
  jobs. One story, one revision store; the 2D template route and the 3D routes are unchanged.

## Limits / not run
Browser UI run, touch/devices, real AI exchange, long-form from this route, listening review, rights and teacher review, Kenney import,
revision pinning of 2D assets. A walking figure with a camera pan exceeds the 24-key plane cap. Recipe edits do not yet mark narration stale.
