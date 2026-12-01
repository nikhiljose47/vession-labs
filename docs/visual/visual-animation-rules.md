# Visual animation rules (V03, V07, V09, V13)

Only existing operations. "Example" means a shipped lesson or template uses it; "documented" means it is in the authoring
reference but no shipped example exists, so run `vession validate` before relying on it.

| Need | Operation | Status |
|---|---|---|
| Draw a stroke or text in | `ADD` then `REVEAL` (mode 0 stroke, 1 text, 2 fade) | Example |
| Emphasise now | `HIGHLIGHT` (id, color, width, duration) | Example |
| Change text in place | `SET_TEXT` | Example |
| Show or hide | `SET_VISIBLE` | Example |
| Move or grow a shape smoothly | `MORPH` to the same type and point count; `ANIMATE` property 1-4 | Documented (template `concept-demonstration` uses MORPH) |
| Dim the rest, isolate | `FOCUS` (id or null) | Documented |
| Zoom | `CAMERA`, `RESET_CAMERA` | Template `scientific-labeled-diagram` |
| Keep a label attached | `ANCHOR` | Example |
| Student-driven change | `SIM_START` simulations (templates 1-5), `INTERACT` | Existing; read `knowledge/interaction-capabilities.json` |

## Equations (V07)
Reveal one meaningful transformation at a time with `SET_TEXT` on the region-3 block, in step with the narration for that step.
Show a substitution by replacing the symbol with its number, highlight (`HIGHLIGHT` the block) the step that matters, and explain
cancellation in one sentence. Keep one notation. Do not animate trivial arithmetic. Compare two methods in the two compare
regions, not in one block. `formula` is a readable text fallback; typeset mathematics is not available.

## Demonstrations (V09)
Prefer a demonstration when it makes the idea visible: resize a circle (`MORPH`), sweep an angle (`MORPH` an `arc`), move a point
(`ANIMATE` property 1), plot a graph point by point, run a template simulation (circle and chord, coordinate graph, number
classification, triangle angle, primitive 3D). Motion and projected solids (`ANIMATE`, `REVEAL`, `primitive3d` cube, cuboid, sphere, cylinder, cone, pyramid) also follow the Motion with purpose rules in
[`../caretaker/teaching-and-ofi-policy.md`](../caretaker/teaching-and-ofi-policy.md). **Unsupported or deferred:** free resize, rotate and pinch of student objects,
freehand input, equation manipulation, wave or physical-motion engines, chemical-reaction animation, biological process
animation. For these author a sequential, static alternative (stages, labelled states) and record the gap. Never imply a missing feature.

## Rules
- Each animation has a teaching reason; at most one moving thing at a time; no looping or flashing.
- Two animations may not overlap on the same property of one object, and none may run past its scene.
- Every intermediate state is mathematically valid (a circle stays a circle: uniform change only).
- Reuse objects (`SET_GEOM`, `MORPH`, `SET_VISIBLE`) instead of re-adding them.

## Size (V13)
Target `.ves` under 100 KB without audio, vector over raster, no stored frames, few objects. Report an exception with the measured
size instead of cutting needed content.
