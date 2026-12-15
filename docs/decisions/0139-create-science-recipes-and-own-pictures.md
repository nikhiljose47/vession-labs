# ADR 0139: science recipes, own shapes, own pictures and explicit simple drawings in the Create scene-plan route

Status: accepted for experimental use, 2026-12-15. Additive; no opcode, schema, golden, palette or wire change. 3D is untouched.

## What changed
* `apps/site/science.mjs`: four recipes registered with the existing expander (`line-graph`, `circuit-solved`, `displacement-path`, `key-points`).
  Every shown number is computed from the recipe's own inputs (Ohm's law, trapezoid area, slope, Pythagoras); a compass word is given only within 5 degrees of
  an axis, otherwise the true angle ("53 degrees north of east"). They appear in the Stage 3 prompt automatically.
* `apps/site/pictures.mjs`: "my own pictures" for illustrated stories. One picture per scene, uploaded through the existing `/api/image-upload` store; the person
  declares rights and that the picture shows the scene; `illustratedPlan` builds a normal 2.5D scene plan (slow camera, fades, caption cues from the story's own
  words) that goes through the unchanged `checkScenePlan` and `planToLesson`. A scene without a confirmed picture blocks the plan. Nothing is substituted.
  A replaced picture resets only that scene.
* Stage 2/3 (`journey.js`, `sceneroute.mjs`): an explicit choice to draw places and props that have no approved picture as simple original shapes (character and
  action gaps still stop the route); the plan prompt now documents the original-shape objects and tracks from `sceneCapabilities()`; a place is matched to an
  approved library picture only when the story names the picture's whole label ("Winter forest" is never offered for "forest"); the offered pictures are ranked by
  the story's words and the cap is 80.
* Fixes found by running the page in a real browser: the site allow-list (`SITE_FILE`) did not serve the new modules; `quick.js` read a `const` before
  initialisation on resume (`typeof J` in the temporal dead zone); picture rows did not redraw after a change; thumbnails need the token-carrying fetch.
* `tools/film/film-run.mjs`: the joiner no longer passes `-shortest` (it clipped the final picture frame) and refuses a joined film whose frame count differs
  from its parts. Regression test `tools/film/test/join.test.ts`.

## Not run / limits
No real external AI exchange for these routes: the Stage 1 and Stage 3 replies in the browser runs were written by the coding assistant and are not live-AI
verification. Touch, keyboard-only, 360 px, screen-reader and offline checks; human teaching, art and listening review; the geometry of an AI-drawn shape is not
machine-checked. Kenney and Bioicons files are quarantined (`pending-approval`) and are not in the approved library. Narration is deferred.
