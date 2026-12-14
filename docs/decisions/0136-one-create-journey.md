# ADR 0136: One Create journey over one story (unified Create)

Status: accepted for experimental use, 2026-12-14. Amends ADR 0131 (CF03.5 production) and ADR 0135 (Create UX) additively.

## Decision

The nine-purpose Create page (`/create/<purpose>`, `apps/site/quick.js`) has one four-stage journey for every kind of video. Stage 1
develops ONE structured story, stored as the existing CF03.5 production document (`local/cf035/project/<id>.json`, served by the
already-mounted `/api/c35`, same origin, Console token). No new store, schema version, runtime, opcode, clock or renderer.

* **Story** (additive fields, schemaVersion stays 1): `brief.original` (the person's idea, verbatim, never changed by a reply),
  `brief.requestedSeconds` (as asked; a length over 1200 s or under 10 s is refused, never clamped), `brief.purpose`, `execution`
  (route), `logline`, `objective`, `claims`, `bible.locations[id]`, `bible.characters[id].identity`, and per scene `participants`,
  `events`, `narration`, `caption`, `entry`, `exit`, `continuity`, `transition`. All are optional; older replies and productions are
  valid unchanged. The stage-1 digest includes the new fields only when present, so productions saved before keep their digests.
* **Budgets are separate**: `LIMITS.planSeconds` (1200) bounds a planned story; `LIMITS.seconds` (300) stays the compile budget and
  `validate()` reports BUDGET. Each route's real budget is shown before choosing (native 2D 300 s, object 3D 300 s, character baker
  20–230 s, Blender 900 frames = 30 s at 30 fps).
* **Routes** are chosen in Stage 2 from a live report (`lessons/catalog/create-capabilities.mjs`, `GET /api/c35/capabilities`) derived
  from the consumers: the story catalogue tiers, the CF04 lowering tables, the local files the baker reads, the approved asset listing,
  the built mechanism lessons and Blender's presence. Unavailable routes and 2.5D/hybrid are listed with the reason.
  * `native2d`: `apps/site/story.mjs` `storyTo2D` derives the ordinary Create project (source map `sc → story:<sceneId>`); the existing
    look, scene and export steps follow. Re-derivation keeps the 2D choices of story scenes whose digest did not change.
  * `object3d`: `objectProduction` builds a Production (ADR 0128) with one approved pinned object (`/api/external-pin`) and one shot per
    story scene (typed view/move/caption only); existing compile and export jobs; Blender only for an eligible subset.
  * `character3d`: the CF03.5 stage prompts and CF04 jobs; `/api/c04/start` refuses productions set to a browser-side route.
* An accepted story's title and words also become the Create draft's, so every route's draft is saved and listed.

## Effects

Wire format, opcodes, goldens: none. Capability catalogue: two `routing` entries (experimental). Console: two site files served, and
`cj-` (Create journey object) refs export with the pinned-asset folder.

## Limits and NOT RUN

The character route is unavailable on the integration machine because its local assets were lost (see the handoff); it was not run end
to end. No real external AI was used: all replies in the proofs are labelled fixtures. Human review, devices, screen readers: NOT RUN.
