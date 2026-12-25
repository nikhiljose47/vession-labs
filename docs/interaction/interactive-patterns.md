# Interactive patterns and academic profiles (I02, I03, I04, I08, I09, I13)

Patterns built from the four `INTERACT` modes, questions and existing simulation templates. All keep geometry and maths valid because the
student's movement is a visual offset only, and the lesson states the relationship in words.

## Geometry (I02)
- **Move a point:** `DRAG_MOVE` a small circle with `bounds` along a segment or arc and `flags` 2 or 4 to lock an axis. Narrate the
  invariant afterwards (AC + CB = AB). Labels do not follow a dragged point (no anchor follows an offset), so label fixed points only.
- **Radius and diameter:** `TAP_SELECT` the radius among unlabeled lines; `DRAG_DROP` a word onto a line (needs snap 40-60).
- **Compare shapes:** two drawn shapes at a shared scale, `TAP_SELECT` the one that answers a question.
- **Longest chord:** `CHORD_DRAG` the chord itself (target the circle, `snap` a small tolerance, blocking + persist), then `MORPH` it to the diameter.
- **Explore a solid:** `ROTATE_SOLID` a cube or sphere; `snap` 90 requires a quarter turn, `0` is optional exploration.
- **Change lengths and angles:** there are no free resize or rotate handles. Bind the length or angle to a simulation variable and use `DRAG_PARAM`, use the circle-chord or triangle-angle simulation
  (`SIM_START`, two variables), or an authored `MORPH`, and state what changed.

## Mathematics (I03)
- **Choose the wrong step:** worked lines as separate `diagramText` objects; `TAP_SELECT` the mistake; the next cue corrects it with `SET_TEXT`.
- **Complete a term or value:** numeric question (kind 3) after the working has been shown; give the cancel-first hint in narration.
- **Valid method or step:** choice question (kind 1) with explanation covering each distractor.
- **Predict a result:** narrate the prediction prompt, `TAP_REVEAL` a covered box, then explain in the next cue.
- **Not available:** dragging terms in an equation, symbolic checking. The author supplies every correct answer; checking is by rule only.

## Science (I04)
- Identify a structure: `TAP_SELECT` or `TAP_REVEAL` on a labelled-diagram part (or a transparent hotspot over an image).
- Compare processes: two staged diagrams side by side; choose with a question.
- Explore a variable: the allowlisted simulation templates only (circle-chord, coordinate graph, number classification, triangle angle,
  primitive 3D); everything else is an authored sequence. No experiment, motion or wave engine exists; report the gap.

## Discovery (I08)
Predict (narration), act or reveal (one object, one action), compare (next cue), state the principle (text and narration). One bounded activity.

## Academic interaction profiles (I09; ids from `audio profile list`)
| Level | Interaction style |
|---|---|
| `below-class-6` | One tap or one drag, big targets, concrete objects, wording a child can follow, no childish presentation |
| `class-6-8` | Guided exploration, direct manipulation, conceptual choice questions |
| `class-9-10` | Reasoning steps, find-the-mistake, predictions, numeric problem solving |
| `class-11-12` | Relationship exploration with simulations, analytical questions |
| `undergraduate` | Technical exploration, conceptual relationships, few but richer interactions |
| `competitive` | Efficient reasoning, misconception spotting, exam-style problems (no invented exam facts) |
| `revision` | Quick recall taps and checks |

## Templates (I13): `lessons/templates/interactive/`
| Template | Pattern | Mode |
|---|---|---|
| `drag-and-observe` | Drag a point along a segment | `DRAG_MOVE`, bounds, x only |
| `select-diagram-component` | Tap the radius | `TAP_SELECT`, blocking |
| `predict-and-reveal` | Predict, tap to reveal | `TAP_REVEAL` |
| `complete-math-step` | Complete a substitution | numeric question, blocking |
| `identify-misconception` | Tap the wrong step | `TAP_SELECT`, blocking |
| `compare-two-objects` | Tap the larger circle | `TAP_SELECT`, blocking |
| `guided-problem-solving` | Drag pi into the formula, then compute | `DRAG_DROP` then numeric question |
| `scientific-observation` | Tap the vacuole | `TAP_REVEAL` |
| `concept-reinforcement` | Drag words onto lines | two `DRAG_DROP` |
| Explore a variable | Reuse `lessons/fixtures/geometry-explorers.json` and `graph-classification.json` (existing simulations) | `SIM_START` |
