# ADR 0140: composed scenes, one generic attachment, semantic coverage and a human-approved 2D picture store in Create

Status: accepted for experimental use, 2026-12-15. Additive; no opcode, schema, golden, palette or wire change. 3D is untouched (frozen).

## What changed
* `apps/site/compose.mjs`: original typed component recipes (landscape, road, building, tree, foliage, stall, fruit-basket, fountain, balloon, kite, gate, bridge,
  bench) registered with the existing expander. Each returns normal rect/ellipse objects and tracks, so `checkScenePlan`, `planToLesson`, the compiler and the exporter
  are unchanged. Wide planes carry `span` only in layered 2.5D; lines are drawn as thin turned rects so they survive camera zoom.
* `apps/site/attach.mjs`: one attachment mechanism (`attach: { to, anchor, dx, dy, from, until }`) usable on any component or object. It follows the parent's position
  between stated frames, then holds. Missing parent, cycles, a parent that scales or rotates, a different plane and an undeclared picture anchor are refused. `show:
  { from, until }` makes a component enter and leave (a hand-over is two components, one leaving and one entering: a cut, not an animated hand-over).
* `apps/site/place.mjs` and `sceneNeeds()` (`sceneroute.mjs`): coverage is read by meaning. A place is built from components, a prop from a component, an animal from an
  approved picture of that species only, a person from the existing cutout rig; a still picture is never counted as walking or eating (that needs the person's explicit
  "stills" choice). Anything else is a visible gap with the scene numbers and a copyable image brief; nothing is substituted. The old fixed presets are gone.
* `science.mjs` lever: computed moments plus a `stage` parameter (setup, effort, load, balance, full) so a lesson can teach one part at a time.
* Stage 2/3 UI (`journey.js`): gaps grouped by scene with Add picture and Copy image instructions, a Wide/Tall choice that is carried into the plan prompt, the plan
  check and the export, and "Improve this scene" (one scene replaced; every other scene must be byte-identical by digest).
* Pictures: `tools/assets2d-sheet.mjs` writes one review sheet; `tools/assets2d-approve.mjs` is a **human-only** step that writes `local/assets2d/approved.json`;
  `GET /api/assets2d` serves it; a person can also add a project-local own cutout that is never promoted. No agent approved anything.
* Limits raised: `SCENE_LIMITS.objects` 120 and `tracks` 600 (a composed fair scene is about 270 tracks).

## Not run / limits
Nothing is approved in the library yet. Three acceptance films were produced through the Create page in a real browser with replies written by the coding assistant
(engineering smoke, not a real AI exchange). Pointer, touch, keyboard-only, screen-reader and device checks; human art and teaching review. The dog is a still bull-terrier
cutout (CC0 source page; owner confirmation of the rights is pending), not a walking dog. Geometry of AI-drawn shapes is not machine-checked.
