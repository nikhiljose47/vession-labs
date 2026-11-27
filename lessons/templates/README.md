# Visual teaching templates (v0.5)

Ten sample lessons in the existing `schemaVersion: 1` format (no second format, no template engine). Copy one, replace the
content, keep the structure. Each is one scene, 2-5 narration cues with `audio: null` (so `vession audio plan` and `generate` work),
`locale: en-IN`, view `[600, 360]`. The content is sample material with maths checked by hand; **all ten pass
`vession validate` (schema, validator, compile; 2026-11-27)**, but none has been rendered or listened to, so layout and overlap are
unchecked. Run `npm run vession -- validate lessons/templates/<name>.json` after editing.

| Template | Pattern | Slots to replace |
|---|---|---|
| `geometric-construction` | Stage-by-stage compass and ruler construction (perpendicular bisector) | Points, radii, labels, steps |
| `mathematical-derivation` | One equation block revealed by `SET_TEXT` (sum of 1 to n) | Each line of the derivation and its note |
| `worked-numerical-example` | Diagram plus formula, substitution, result with units (rectangle area and perimeter) | Dimensions, formula, working |
| `scientific-process` | Boxes and arrows in order (water cycle) | Stage names, descriptions, number of stages |
| `scientific-labeled-diagram` | Shapes with leader lines and labels, camera zoom (plant cell) | Parts, labels, zoom target |
| `graph-explanation` | Axes, plotted points, line, slope (y = 2x) | Function, scale, points |
| `side-by-side-comparison` | `LAYOUT` 3 compare regions (correct versus incorrect) | The two cases and the reason |
| `historical-timeline` | Proportional line with dated points | Events, dates, x positions (keep scale equal) |
| `concept-demonstration` | `MORPH` shows a change (radius and circumference) | The quantity that changes, start and end |
| `chapter-summary` | Recap points and one check question | Points, question, answer key |

Rules: keep ticks non-decreasing, `NARRATE` at the cue's `startTick`, cue windows ascending and non-overlapping, ids unique, labels
inside the view. Dates and facts in the timeline are illustrative: verify against the supplied source before use. Rules for
quality are in `docs/visual/`; teaching rules are in `docs/teaching/`. Lessons authored from these go in `local/lessons/` until reviewed.
